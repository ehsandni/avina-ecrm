/* Two Antalya layouts from the supplied agency artworks. The crop boxes exclude variable content entirely. */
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

  const money = (cards, key, box) => {
    const {value, unit} = cardMoney(cards[key]);
    return place('poster-money poster-' + key + ' value-' + key, box, '<b>' + esc(value) + '</b><small>' + esc(unit) + '</small>');
  };
  function legs(date, schedule) {
    const dates = date.match(/\d{4}-\d{2}-\d{2}/g) || [];
    const lines = schedule.trim().split('\n');
    return [0, 1].map((i) => {
      const line = lines[i] || '';
      const clock = latin(line).match(/\b\d{2}:\d{2}\b/)?.[0] || '';
      const day = line.match(/\d{4}-\d{2}-\d{2}/)?.[0] || dates[i];
      return { day: dateSlot(day), clock };
    });
  }
  function fareText(card, label) {
    if (unavailable(card?.value)) return '';
    const { value, unit } = cardMoney(card);
    return esc(label) + ' <b><bdi dir="ltr">' + esc(value) + '</bdi></b> ' + esc(unit);
  }

  const common = {
    title: 'آنتالیا',
    externalImage: true,
    minFont: 9,
    fixedCardSlots: true,
    charterFooter: true,
    pairedAntalya: true,
    posterDate: dateSlot,
    posterDuration: nightsAndDays,
    cardSlots: [
      { key: 'commission', label: 'کمیسیون' },
      { key: 'adult', label: 'نرخ پرواز' },
      { key: 'small', label: 'کودک بدون تخت' },
      { key: 'childFlight', label: 'پرواز کودک با تخت' },
      { key: 'infant', label: 'نوزاد' },
    ],
  };
  const niyayesh = {
    ...common,
    label: 'آنتالیا · نیایش سیر · چارتر',
    style: 'antalya-niyayesh',
    image: 'assets/antalya-niyayesh-paired-reference.png',
    width: 1000, height: 1500, rows: 32, minRows: 32, maxRows: 32,
    color: '#062b60', font: 16,
    body: [51, 238, 892, 1055],
    headerBox: [51, 194, 892, 44],
    date: [515, 128, 120, 45],
    durationBox: [384, 132, 125, 33],
    titleBox: [536, 40, 134, 64],
    servicesBox: [58, 1300, 875, 19],
    columns: [32.6, 8, 26.7, 10.6, 11, 11.1],
    referenceColumns: ['hotel', 'service', 'room', 'double', 'single', 'child'],
    columnFonts: {hotel: 15, service: 14, room: 14},
  };
  const jahan = {
    ...common,
    label: 'آنتالیا · جهان باستان · چارتر',
    style: 'antalya-jahan',
    image: 'assets/antalya-jahan-paired-reference.png',
    width: 1072, height: 1467, rows: 32, minRows: 31, maxRows: 32,
    color: '#071c45', font: 18,
    body: [151, 248, 895, 669],
    headerBox: [151, 215, 895, 33],
    durationBox: [161, 974, 201, 57],
    date: [183, 162, 170, 43],
    titleBox: [395, 4, 348, 141],
    servicesBox: [564, 1164, 410, 85],
    columns: [29.9, 13, 14, 14.1, 15, 14],
    referenceColumns: ['hotel', 'city', 'service', 'double', 'single', 'child'],
    columnFonts: {hotel: 18, service: 17, city: 17},
  };

  const nMoney = { commission: [112, 1363, 104, 39], adult: [315, 1358, 138, 45], small: [808, 1351, 139, 53] };
  const nSchedule = [480, 1337, 222, 58];
  niyayesh.artworkLayers = ({ title, edits }) => crops(niyayesh, [
    niyayesh.body, niyayesh.date, niyayesh.durationBox,
    [111, 1361, 105, 43], [319, 1358, 125, 44], nMoney.small, nSchedule,
    ...(title ? [niyayesh.titleBox] : []), ...edits.filter(Array.isArray),
  ]);
  niyayesh.footer = (cards, date, schedule) => {
    const [out, back] = legs(date, schedule);
    const lines = [
      ['رفت', out], ['برگشت', back],
    ].filter(([, leg]) => leg.day || leg.clock).map(([label, leg]) =>
      esc(label + ' ' + leg.day) + ' <bdi dir="ltr">' + esc(leg.clock) + '</bdi>');
    const fares = [fareText(cards.infant, 'هزینه نوزاد'), fareText(cards.childFlight, cards.childFlight?.label)].filter(Boolean);
    return Object.entries(nMoney).map(([key, box]) => money(cards, key, box)).join('') +
      place('poster-schedule', nSchedule, [...lines, ...fares].map((line) => '<div>' + line + '</div>').join(''));
  };

  const jMoney = { adult: [393, 974, 189, 56], small: [607, 974, 202, 56], commission: [844, 974, 195, 56] };
  const jBand = [250, 1056, 556, 53];
  const jOut = [224, 1157, 254, 31], jBack = [224, 1232, 254, 31];
  const jInfant = [151, 1278, 384, 44];
  jahan.captureServices = (page) => {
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
  jahan.artworkLayers = ({ title, edits }) => crops(jahan, [
    jahan.body, [212, 165, 112, 37],
    [162, 976, 199, 48], ...Object.values(jMoney),
    jBand, [249, 1154, 231, 35], [249, 1230, 231, 36],
    [550, 1162, 423, 32], [550, 1194, 493, 57],
    ...(title ? [jahan.titleBox] : []), ...edits.filter(Array.isArray),
  ]);
  jahan.footer = (cards, date, schedule) => {
    const [out, back] = legs(date, schedule);
    const flight = (leg, box) => place('poster-flight', box, '<bdi>' + esc(leg.day) + '</bdi> <bdi dir="ltr">' + esc(leg.clock || '—') + '</bdi>');
    const infant = fareText(cards.infant, 'هزینه نوزاد');
    const childFlight = fareText(cards.childFlight, cards.childFlight?.label);
    return place('poster-date-fill', [212, 165, 112, 37], '') + Object.entries(jMoney).map(([key, box]) => money(cards, key, box)).join('') +
      place('poster-band', jBand, esc($('title').value + ' ' + dateSlot(date) + ' - ایران ایرتور')) +
      flight(out, jOut) + flight(back, jBack) +
      (infant ? place('poster-infant', jInfant, '<span>' + infant + '</span>') : '') +
      (childFlight ? place('poster-supplements', [562, 1250, 472, 19], childFlight) : '');
  };
  for (const [poster, boxes, notes] of [[niyayesh, nMoney, nSchedule], [jahan, jMoney, jBand]]) {
    poster.cardSlots = common.cardSlots.map((slot) => ({
      ...slot, box: boxes[slot.key] || (poster === jahan && slot.key === 'infant' ? jInfant : notes),
    }));
  }
  window.TEMPLATES[niyayesh.style] = niyayesh;
  window.TEMPLATES[jahan.style] = jahan;
  window.AntalyaPosters = { templates: [niyayesh.style, jahan.style], cardMoney };
})();
