// CSS zoom scales elements, but @media and viewport units still refer to the
// browser's original layout viewport. Keep the existing breakpoints and
// declarations in sync with the corrected width, including lazy route styles.
export function scaledMedia(query: string, scale: number) {
  return query.replace(/\([^()]*\b(?:width|height)\b[^()]*\)/g, (condition) =>
    condition.replace(
      /([\d.]+)(px|r?em)\b/g,
      (_, value, unit) => String(Number(value) * scale) + unit,
    ),
  );
}

export function scaledLength(value: string, scale: number) {
  return value.replace(
    /([\d.]+)([sld]?v(?:h|w|min|max|i|b))\b/g,
    (_, size, unit) => String(Number(size) / scale) + unit,
  );
}

export function fitHandsetStyles(scale: number) {
  const restore: Array<() => void> = [];
  const applied = new WeakSet<CSSStyleSheet>();

  function applyRules(rules: CSSRuleList) {
    for (const rule of rules) {
      if (rule instanceof CSSMediaRule) {
        const original = rule.media.mediaText;
        const scaled = scaledMedia(original, scale);
        if (original !== scaled) {
          rule.media.mediaText = scaled;
          restore.push(() => {
            rule.media.mediaText = original;
          });
        }
      }
      if (
        rule instanceof CSSStyleRule &&
        /\d[sld]?v[whimb]/.test(rule.style.cssText)
      ) {
        const style = rule.style;
        for (const key of Array.from(style)) {
          const value = style.getPropertyValue(key);
          const scaled = scaledLength(value, scale);
          if (scaled === value) continue;
          const priority = style.getPropertyPriority(key);
          style.setProperty(key, scaled, priority);
          restore.push(() => style.setProperty(key, value, priority));
        }
      }
      if (
        'cssRules' in rule &&
        rule.cssRules instanceof CSSRuleList &&
        rule.cssRules.length
      ) {
        applyRules(rule.cssRules);
      }
    }
  }

  function applySheet(sheet: CSSStyleSheet) {
    if (!sheet.href || applied.has(sheet)) return;
    const url = new URL(sheet.href);
    if (
      url.origin !== location.origin ||
      !url.pathname.startsWith('/_next/static/')
    )
      return;
    // Redirects to a CDN can make an otherwise local sheet unreadable.
    // One inaccessible file must not prevent the app from hydrating.
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      return;
    }
    applied.add(sheet);
    applyRules(rules);
  }
  function onLoad({ target }: Event) {
    if (target instanceof HTMLLinkElement && target.sheet)
      applySheet(target.sheet);
  }
  for (const sheet of document.styleSheets) applySheet(sheet);
  document.addEventListener('load', onLoad, true);
  return () => {
    document.removeEventListener('load', onLoad, true);
    for (const reset of restore) reset();
  };
}
