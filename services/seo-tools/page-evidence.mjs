const clean = (value) =>
  String(value || '')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, 240);

export async function inspectPages({
  site,
  siteUrl,
  pages,
  kind,
  ownPage,
  fetchPage,
  signal,
  boundedText,
}) {
  const { parseHTML } = await import('linkedom');
  const urls = [
    ...new Set(
      [siteUrl, ...pages.map((p) => p.url)].filter((u) => ownPage(site, u)),
    ),
  ].slice(0, 4);
  const rows = [];
  for (let url of urls) {
    try {
      const requestSignal = AbortSignal.any([
        signal,
        AbortSignal.timeout(6000),
      ]);
      let response;
      for (let hop = 0; hop < 4; hop++) {
        response = await fetchPage(url, {
          redirect: 'manual',
          signal: requestSignal,
        });
        if (![301, 302, 303, 307, 308].includes(response.status)) break;
        const location = response.headers.get('location');
        await response.body?.cancel();
        if (!location || hop === 3) throw new Error('UNRESOLVED_REDIRECT');
        const target = new URL(location, url).href;
        if (!ownPage(site, target)) throw new Error('OUT_OF_SCOPE_REDIRECT');
        url = target;
      }
      if (
        !response.ok ||
        !response.headers.get('content-type')?.includes('text/html')
      ) {
        await response.body?.cancel();
        continue;
      }
      const { document } = parseHTML(await boundedText(response.body, 3000000));
      const title = clean(document.querySelector('title')?.textContent);
      const h1 = [...document.querySelectorAll('h1')]
        .map((e) => clean(e.textContent))
        .filter(Boolean);
      const description = clean(
        document
          .querySelector('meta[name="description"]')
          ?.getAttribute('content'),
      );
      const robots = clean(
        [
          response.headers.get('x-robots-tag'),
          document
            .querySelector('meta[name="robots"]')
            ?.getAttribute('content'),
        ]
          .filter(Boolean)
          .join(', '),
      );
      const internal = new Map();
      for (const node of document.querySelectorAll('a[href]')) {
        try {
          const target = new URL(node.getAttribute('href'), url);
          target.hash = '';
          if (target.href !== url && ownPage(site, target.href))
            internal.set(target.href, clean(node.textContent));
        } catch {
          continue;
        }
      }
      const findings = [
        !title && 'عنوان صفحه خالی است',
        h1.length !== 1 && 'تعداد تیتر اصلی نیاز به بازبینی دارد',
        !description && 'توضیحات متا خالی است',
      ].filter(Boolean);
      let detail;
      if (kind === 'keywords')
        detail =
          'عبارت‌های موجود در عنوان و تیتر صفحه: ' +
          [title, ...h1].filter(Boolean).join('، ');
      else if (kind === 'links')
        detail = 'تعداد مقصدهای داخلی متمایز در HTML: ' + internal.size;
      else if (kind === 'monitor')
        detail =
          'صفحه پاسخ داد؛ دستور ایندکس در پاسخ: ' +
          (robots || 'دستور صریحی پیدا نشد');
      else
        detail =
          findings.join('؛ ') ||
          'عنوان، تیتر اصلی و توضیحات متا بررسی شدند و در این سه مورد ایرادی یافت نشد.';
      rows.push({
        provider: 'Rubi',
        title: title || url,
        detail,
        url,
        data: {
          engine: 'LinkeDOM',
          kind,
          status: response.status,
          robots,
          h1: h1.slice(0, 3),
          description,
          findings,
          internalLinkCount: internal.size,
          examples: [...internal].slice(0, 4),
        },
      });
    } catch (error) {
      if (signal.aborted) throw error;
    }
  }
  if (!rows.length) throw new Error('NO_READABLE_HTML');
  return rows;
}
