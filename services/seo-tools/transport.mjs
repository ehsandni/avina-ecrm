import { randomUUID } from 'node:crypto';

const limit = 2 * 1024 * 1024;
const protocol = '2025-03-26';

export async function boundedText(stream, maxBytes = limit) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of stream ?? []) {
    const data = Buffer.from(chunk);
    bytes += data.length;
    if (bytes > maxBytes) throw new Error('RESPONSE_TOO_LARGE');
    chunks.push(data);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function rpcBody(response, id) {
  if (!response.headers.get('content-type')?.includes('text/event-stream')) {
    const message = JSON.parse(await boundedText(response.body));
    if (message.id !== id) throw new Error('MCP_RESPONSE_ID');
    return message;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '',
    total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) throw new Error('RESPONSE_TOO_LARGE');
      buffer = (buffer + decoder.decode(value, { stream: true })).replace(
        /\r\n/g,
        '\n',
      );
      let end;
      while ((end = buffer.indexOf('\n\n')) >= 0) {
        const event = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        const data = event
          .split('\n')
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trimStart())
          .join('\n');
        if (!data) continue;
        const message = JSON.parse(data);
        if (message.id === id) return message;
      }
    }
    throw new Error('MCP_RESPONSE_ID');
  } finally {
    await reader.cancel().catch(() => {});
  }
}

// Each operation owns its negotiated MCP session and its brand credential.
export async function callMcp(connection, tool, args, signal, fetcher = fetch) {
  if (!connection?.url) throw new Error('NOT_CONFIGURED');
  const headers = {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
  };
  if (connection.token) headers.authorization = 'Bearer ' + connection.token;
  const request = async (method, params, notification = false) => {
    const id = notification ? undefined : randomUUID();
    const response = await fetcher(connection.url, {
      method: 'POST',
      headers: { ...headers },
      redirect: 'error',
      signal,
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error('PROVIDER_HTTP_' + response.status);
    }
    if (method === 'initialize') {
      const session = response.headers.get('mcp-session-id');
      if (session) headers['mcp-session-id'] = session;
    }
    if (notification) {
      await response.body?.cancel();
      return;
    }
    const reply = await rpcBody(response, id);
    if (reply.error || reply.result?.isError) throw new Error('MCP_TOOL_ERROR');
    return reply.result;
  };
  try {
    const init = await request('initialize', {
      protocolVersion: protocol,
      capabilities: {},
      clientInfo: { name: 'rubi-seo', version: '1' },
    });
    headers['mcp-protocol-version'] = init.protocolVersion || protocol;
    await request('notifications/initialized', {}, true);
    const result = await request('tools/call', { name: tool, arguments: args });
    if (result?.structuredContent !== undefined)
      return result.structuredContent;
    const text = result?.content
      ?.filter((x) => x.type === 'text')
      .map((x) => x.text)
      .join('\n');
    if (typeof text !== 'string') throw new Error('MCP_EMPTY');
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  } finally {
    if (headers['mcp-session-id']) {
      await fetcher(connection.url, {
        method: 'DELETE',
        headers,
        redirect: 'error',
        signal: AbortSignal.timeout(3000),
      })
        .then((r) => r.body?.cancel())
        .catch(() => {});
    }
  }
}
