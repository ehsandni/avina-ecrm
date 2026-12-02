import { createHash, timingSafeEqual } from 'node:crypto';

export const runtime = 'nodejs';
const serviceUrl = 'http://127.0.0.1:4300/internal/seo/compose';
const inputLimit = 192 * 1024;
const cacheHeaders = { 'Cache-Control': 'private, no-store' };
const fail = (status: number, error: string) =>
  Response.json({ error }, { status, headers: cacheHeaders });
const digest = (header: string) => createHash('sha256').update(header).digest();
class TooLarge extends Error {}

async function readJson(
  body: ReadableStream<Uint8Array> | null,
  signal: AbortSignal,
  limit: number,
) {
  if (!body) throw new SyntaxError();
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  const cancel = () => {
    void reader.cancel().catch(() => undefined);
  };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    for (;;) {
      signal.throwIfAborted();
      const { value, done } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        cancel();
        throw new TooLarge();
      }
      chunks.push(value);
    }
    return JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)),
    ) as unknown;
  } finally {
    signal.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
}

export async function POST(request: Request) {
  const secret = process.env.SEO_MODEL_TOKEN;
  if (!secret || secret.length < 32) return fail(503, 'unconfigured');
  if (request.headers.has('origin')) return fail(403, 'server_only');
  if (
    !timingSafeEqual(
      digest(request.headers.get('authorization') ?? ''),
      digest('Bearer ' + secret),
    )
  )
    return fail(401, 'unauthorized');
  if (
    request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !==
    'application/json'
  )
    return fail(415, 'json_required');
  if (Number(request.headers.get('content-length')) > inputLimit)
    return fail(413, 'too_large');
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(185000)]);
  let input;
  try {
    input = await readJson(request.body, signal, inputLimit);
  } catch (e) {
    return signal.aborted
      ? fail(408, 'timeout')
      : e instanceof TooLarge
        ? fail(413, 'too_large')
        : fail(400, 'invalid_json');
  }
  try {
    const response = await fetch(serviceUrl, {
      method: 'POST',
      cache: 'no-store',
      redirect: 'error',
      signal,
      headers: {
        authorization: 'Bearer ' + secret,
        'content-type': 'application/json',
      },
      body: JSON.stringify(input),
    });
    const data = await readJson(response.body, signal, 128 * 1024);
    return Response.json(data, {
      status: response.status,
      headers: cacheHeaders,
    });
  } catch {
    return signal.aborted
      ? fail(504, 'timeout')
      : fail(502, 'upstream_unavailable');
  }
}
