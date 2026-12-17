/* Reference poster artwork and export helpers. */
(function () {
  'use strict';
  const dateSlot = (value) => {
    const day = value?.match(/^\d{4}-\d{2}-\d{2}/)?.[0];
    return day
      ? new Intl.DateTimeFormat('fa-IR', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(day + 'T12:00:00Z'))
      : prettyFa(value || '');
  };
  const nightsAndDays = (value) => {
    const nights = /^(\d+)\s*شب$/.exec(latin(value));
    return nights ? fa(+nights[1]) + ' شب و ' + fa(+nights[1] + 1) + ' روز' : prettyFa(value);
  };
  const cardMoney = (card) => {
    const amount = latin(String(card?.value ?? '').trim()).replace(/[,٬]/g, '');
    const unit = card?.unit || 'تومان';
    if (!/^\d+(?:\.\d+)?$/.test(amount)) return { value: '—', unit };
    if (/^(IRR|ریال|﷼)$/.test(unit)) {
      const [whole, fraction = ''] = amount.split('.');
      const tail = (whole.at(-1) + fraction).replace(/0+$/, '');
      return { value: digits(whole.slice(0, -1) || '0') + (tail ? '٫' + tail : ''), unit: 'تومان' };
    }
    const [whole, fraction] = amount.split('.');
    return { value: digits(whole) + (fraction ? '٫' + fraction : ''), unit };
  };
  const digits = (amount) => amount.replace(/\B(?=(\d{3})+(?!\d))/g, '.');

  const roundedCardMoney = (card) => {
    const { value, unit } = cardMoney(card);
    const [whole, fraction] = value.split('٫');
    return { value: fraction && /[1-9]/.test(fraction) && unit !== '٪'
      ? digits(String(BigInt(whole.replaceAll('.', '')) + 1n))
      : value, unit };
  };

  function crops(profile, holes) {
    const stops = [...new Set([0, profile.height, ...holes.flatMap(([, y, , h]) => [y, y + h])])].sort((a, b) => a - b);
    const layers = [];
    for (let i = 0; i + 1 < stops.length; i++) {
      const y = stops[i], h = stops[i + 1] - y;
      const spans = holes.filter((box) => box[1] <= y && y < box[1] + box[3]).sort((a, b) => a[0] - b[0]);
      let left = 0;
      for (const [x, , w] of [...spans, [profile.width, 0, 0]]) {
        if (x > left) layers.push({ key: 'art-' + layers.length, box: [left, y, x - left, h], crop: true, src: profile.image });
        left = Math.max(left, x + w);
      }
    }
    return layers;
  }

  const money = (cards, key, box, separator = '.', format = (value) => value) => {
    const {value, unit} = roundedCardMoney(cards[key]);
    return place('poster-money poster-' + key + ' value-' + key, box, '<b>' + esc(format(value.replaceAll('.', separator))) + '</b><small>' + esc(unit) + '</small>');
  };
  function legs(date, schedule) {
    const dates = date.match(/\d{4}-\d{2}-\d{2}/g) || [];
    const lines = schedule.trim().split('\n');
    if (!dates.length && date === lines[0] && lines[1] && /[۰-۹]/.test(date))
      return lines.slice(0, 2).map(day => ({ day, clock: '', grouped: true }));
    return [0, 1].map((i) => {
      const line = lines[i] || '';
      const clock = latin(line).match(/\b\d{2}:\d{2}\b/)?.[0] || '';
      const day = line.match(/\d{4}-\d{2}-\d{2}/)?.[0] || dates[i];
      return { day: dateSlot(day), clock };
    });
  }
  const captureServices = (page) => {
    const section = page.querySelector('.services-slot');
    const text = section?.firstChild;
    if (!text?.textContent) return;
    const range = document.createRange();
    const lines = new Map();
    for (const word of text.textContent.matchAll(/\S+/gu)) {
      const start = word.index, end = start + word[0].length;
      range.setStart(text, start);
      range.setEnd(text, end);
      const rect = range.getBoundingClientRect();
      const line = lines.get(rect.top);
      if (line) line.end = end;
      else lines.set(rect.top, { start, end, centerY: rect.top + rect.height / 2 });
    }
    const style = getComputedStyle(section);
    const frame = page.getBoundingClientRect();
    const box = section.getBoundingClientRect();
    const centerX = box.left + box.width / 2 - frame.left;
    // html2canvas draws some Persian word fragments separately. Draw each browser-wrapped line as a single string.
    section.setAttribute('data-html2canvas-ignore', '');
    return (canvas, scale) => {
      const context = canvas.getContext('2d');
      context.save();
      context.setTransform(scale, 0, 0, scale, 0, 0);
      context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      context.fillStyle = style.color;
      context.direction = 'rtl';
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      for (const { start, end, centerY } of lines.values())
        context.fillText(text.textContent.slice(start, end), centerX, centerY - frame.top);
      context.restore();
    };
  };
  window.PackagePosterArtwork = { dateSlot, nightsAndDays, cardMoney, roundedCardMoney, crops, money, legs, captureServices };
})();
