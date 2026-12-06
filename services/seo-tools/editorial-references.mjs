// Read only named, public editorial documents supplied with this brief.
const siteHosts = {
  nss: 'niyayeshseir.ir',
  'jahan-bastan': 'jahanbastan.ir',
  ghestiroo: 'ghestiroo.ir',
};

const publishers = new Map([
  ['www.unesco.org', /^\/en\/(?:iggp|articles)\//u],
  ['whc.unesco.org', /^\/en\/(?:list|tentativelists)\/\d+\/?$/u],
  [
    'ebrochures.malaysia.travel',
    /^\/en\/(?:malaysia-travel-guide|islands-and-beaches)\//u,
  ],
  ['www.consumerfinance.gov', /^\/ask-cfpb\/[a-z0-9-]+\/?$/u],
  ['europa.eu', /^\/youreurope\/citizens\/travel\/holidays\//u],
]);

function publicDocument(raw, site) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return;
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    url.search ||
    url.hash ||
    !/^\/[a-zA-Z0-9/_.,-]+$/u.test(url.pathname)
  )
    return;
  const brand =
    url.hostname === siteHosts[site] &&
    /^(?:\/(?:tours|articles|travel-guide)\/[a-z0-9-]+\/?|\/(?:guide|installments)\/?)$/u.test(
      url.pathname,
    );
  if (!brand && !publishers.get(url.hostname)?.test(url.pathname)) return;
  return {
    url: url.href,
    publisher: url.hostname.replace(/^(?:www|whc|ebrochures)\./u, ''),
  };
}

function plain(html) {
  return html
    .replace(/<[^>]+>/gu, ' ')
    .replace(
      /&(?:nbsp|amp|quot|apos|lt|gt|#39);/gu,
      (entity) =>
        ({
          '&nbsp;': ' ',
          '&amp;': '&',
          '&quot;': '"',
          '&apos;': "'",
          '&#39;': "'",
          '&lt;': '<',
          '&gt;': '>',
        })[entity],
    )
    .replace(/\s+/gu, ' ')
    .trim();
}

async function boundedBody(response, limit) {
  const reader = response.body.getReader(),
    chunks = [];
  let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > limit) {
        await reader.cancel();
        return;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function documentText(response) {
  if (
    !response.ok ||
    !response.headers.get('content-type')?.includes('text/html')
  ) {
    await response.body?.cancel();
    return;
  }
  const html = await boundedBody(response, 2 * 1024 * 1024);
  if (!html) return;
  const doc = html.replace(
    /<(script|style|nav|header|footer|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/giu,
    ' ',
  );
  const title = plain(
    doc.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/iu)?.[1] ||
      doc.match(/<title\b[^>]*>([\s\S]*?)<\/title>/iu)?.[1] ||
      '',
  );
  const main =
    doc.match(/<main\b[^>]*>([\s\S]*?)<\/main>/iu)?.[1] ||
    doc.match(/<article\b[^>]*>([\s\S]*?)<\/article>/iu)?.[1] ||
    doc;
  // Some streamed tour pages start with a short loading placeholder in main.
  const readable =
    plain(main).length >= 100
      ? main
      : doc.slice(doc.search(/<h1\b/iu) >= 0 ? doc.search(/<h1\b/iu) : 0);
  const passage = plain(
    readable.replace(/<\/(?:p|li|h[1-6]|tr|section)>/giu, '. '),
  ).slice(0, 9000);
  if (title && passage.length >= 100)
    return { title: title.slice(0, 240), passage };
}

export async function editorialReferences(
  site,
  message,
  signal,
  fetcher = fetch,
) {
  const links = [
    ...new Set(message.match(/https:\/\/[^\s<>\[\]\u060c\u061b]+/gu) || []),
  ]
    .map((raw) => publicDocument(raw, site))
    .filter(Boolean)
    .slice(0, 5);
  const documents = await Promise.all(
    links.map(async (link) => {
      try {
        const timeout = AbortSignal.timeout(12000);
        const options = {
          redirect: 'error',
          signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        };
        const identifier =
          /^https:\/\/whc\.unesco\.org\/en\/list\/(\d+)\/?$/u.exec(
            link.url,
          )?.[1];
        if (identifier) {
          const endpoint = new URL(
            'https://data.unesco.org/api/explore/v2.1/catalog/datasets/whc001/records',
          );
          endpoint.search = new URLSearchParams({
            where: 'id_no=' + identifier,
            select: 'id_no,name_en,short_description_en',
            limit: '1',
          });
          const response = await fetcher(endpoint.href, options);
          if (!response.ok) {
            await response.body?.cancel();
            return;
          }
          const data = await boundedBody(response, 128 * 1024);
          if (!data) return;
          const item = JSON.parse(data).results?.[0];
          if (
            String(item?.id_no) !== identifier ||
            !item.name_en ||
            typeof item.short_description_en !== 'string'
          )
            return;
          return {
            ...link,
            title: item.name_en,
            passage: plain(item.short_description_en),
            checkedAt: new Date().toISOString(),
          };
        }
        const response = await fetcher(link.url, options);
        const data = await documentText(response);
        if (data)
          return { ...link, ...data, checkedAt: new Date().toISOString() };
      } catch {
        signal?.throwIfAborted();
      }
    }),
  );
  return documents
    .filter(Boolean)
    .map((page, index) => ({ ...page, id: index + 1 }));
}
