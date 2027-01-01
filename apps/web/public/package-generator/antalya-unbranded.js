// Daily sales poster. Only published amounts reach this frame.
const ink = '#072531',
  cream = '#fff5e3',
  gold = '#ffd282';
const { legs, dateSlot, nightsAndDays, roundedCardMoney } =
  window.PackagePosterArtwork;
async function load(src) {
  const img = new Image();
  img.src = src;
  await img.decode();
  return img;
}
function carrierMark(image) {
  const mark = document.createElement('canvas');
  const scale = Math.min(1, 500 / Math.max(image.width, image.height));
  mark.width = Math.max(1, Math.round(image.width * scale));
  mark.height = Math.max(1, Math.round(image.height * scale));
  const context = mark.getContext('2d');
  context.drawImage(image, 0, 0, mark.width, mark.height);
  const pixels = context.getImageData(0, 0, mark.width, mark.height);
  const rgba = pixels.data;
  for (let i = 0; i < rgba.length; i += 4) {
    const light = Math.min(rgba[i], rgba[i + 1], rgba[i + 2]);
    rgba[i + 3] *= Math.min(1, (255 - light) / 210);
    rgba[i] = rgba[i + 1] = rgba[i + 2] = 255;
  }
  context.putImageData(pixels, 0, 0);
  return mark;
}
const pairs = {
  'kuala-singapore-niyayesh': {
    name: 'سنگاپور',
    english: 'SINGAPORE',
    band: 0,
  },
  'kuala-penang-niyayesh': { name: 'پنانگ', english: 'PENANG', band: 1 },
  'kuala-langkawi-niyayesh': { name: 'لنکاوی', english: 'LANGKAWI', band: 2 },
};
function render(data, groups, photo, logo, page, total, panorama) {
  const pair = pairs[data.template];
  const kuala = !!pair || data.template === 'kuala-niyayesh';
  const canvas = document.createElement('canvas');
  const width = 1086,
    rowHeight = Math.max(kuala ? 21 : 0, Math.min(40, 576 / groups.length));
  const footer = 548 + Math.ceil(rowHeight * groups.length);
  canvas.width = width * 2;
  canvas.height = (footer + 324) * 2;
  const c = canvas.getContext('2d');
  c.scale(2, 2);
  const rect = (x, y, w, h, color) => {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  };
  function text(
    value,
    x,
    y,
    w,
    size,
    color = cream,
    align = 'center',
    family = 'PosterFa, Tahoma',
    weight = 700,
  ) {
    const str = String(value ?? '');
    c.direction = /[\u0600-\u06ff]/.test(str) ? 'rtl' : 'ltr';
    c.textAlign = align;
    c.textBaseline = 'middle';
    c.fillStyle = color;
    c.font = weight + ' ' + size + 'px ' + family;
    c.fillText(str, x, y, w);
  }
  function fade(x, y, dx, dy, from, to) {
    const g = c.createLinearGradient(x, y, x + dx, y + dy);
    g.addColorStop(0, from);
    g.addColorStop(1, to);
    return g;
  }
  function fare(card, x, y, w, size) {
    const { value, unit } = roundedCardMoney(card);
    text(
      value.replaceAll('.', ','),
      x,
      y,
      w,
      size,
      cream,
      'center',
      'Georgia,serif',
    );
    if (value !== '—') text(unit, x, y + size * 0.7, w, 21);
  }
  const [out, back] = legs(data.date, data.adjustments);
  const { cards } = data;
  rect(0, 0, width, 475, ink);
  c.drawImage(photo, pair ? -94 : 0, 0, width, 475);
  if (pair) {
    const layer = document.createElement('canvas');
    layer.width = width * 2;
    layer.height = 950;
    const ctx = layer.getContext('2d');
    ctx.scale(2, 2);
    const bandHeight = panorama.height / 3;
    ctx.drawImage(
      panorama,
      0,
      pair.band * bandHeight + 2,
      panorama.width,
      bandHeight - 4,
      280,
      0,
      width,
      475,
    );
    ctx.globalCompositeOperation = 'destination-in';
    const gradient = ctx.createLinearGradient(280, 0, 405, 0);
    gradient.addColorStop(0, 'transparent');
    gradient.addColorStop(1, '#000');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, 475);
    c.drawImage(layer, 0, 0, width, 475);
  }
  rect(0, 0, width, 475, fade(530, 0, 505, 0, '#00152300', '#00111ded'));
  rect(0, 0, width, 475, fade(0, 210, 0, 254, '#00131c00', '#00141de6'));
  rect(0, 0, width, 165, fade(0, 0, 0, 165, '#00111dc9', '#00111d00'));
  c.save();
  c.shadowColor = '#001523';
  c.shadowBlur = 15;
  if (logo) {
    const scale = Math.min(160 / logo.width, 96 / logo.height);
    c.save();
    c.drawImage(
      logo,
      300 - (logo.width * scale) / 2,
      68 - (logo.height * scale) / 2,
      logo.width * scale,
      logo.height * scale,
    );
    c.restore();
  }
  text(
    pair
      ? 'KUALA LUMPUR   +   ' + pair.english
      : kuala
        ? 'K U A L A   L U M P U R'
        : 'A   N   T   A   L   Y   A',
    pair ? 817 : 884,
    44,
    pair ? 450 : 330,
    25,
    gold,
    'center',
    'Georgia',
    400,
  );
  text(
    pair ? 'کوالالامپور + ' + pair.name : kuala ? 'کوالالامپور' : 'آنتالیا',
    1040,
    155,
    pair ? 500 : kuala ? 590 : 470,
    pair ? 74 : kuala ? 108 : 140,
    cream,
    'right',
    'PosterFa,Tahoma',
    900,
  );
  text(dateSlot(data.date), 1040, 250, 156, 28, cream, 'right');
  rect(868, 229, 2, 36, gold);
  text(
    nightsAndDays(data.duration),
    845,
    250,
    pair ? 375 : 320,
    26,
    cream,
    'right',
  );
  rect(38, 280, 2, 110, gold);
  text(
    kuala ? 'پرواز بزرگسال' : 'هزینه پرواز',
    55,
    296,
    282,
    24,
    cream,
    'left',
  );
  fare(cards.adult, 218, 347, 337, 60);
  if (cards.childFlight) {
    const child = roundedCardMoney(cards.childFlight);
    text(
      (kuala ? 'پرواز کودک  ' : 'پرواز کودک با تخت  ') +
        child.value +
        ' ' +
        child.unit,
      1040,
      367,
      470,
      22,
      gold,
      'right',
    );
  }
  c.restore();
  rect(32, 407, 1022, 52, '#031e29d9');
  for (const y of [407, 459]) rect(32, y, 1022, 1, '#ffffff50');
  text('✈', 82, 434, 60, 37, gold, 'center', 'Arial');
  text(data.airline, 246, 435, 260, 22);
  for (const [i, leg] of [out, back].entries()) {
    const x = 396 + i * 325;
    rect(x, 419, 1.5, 29, gold);
    text(
      (i ? 'برگشت  ' : 'رفت  ') + leg.day + '    \u2066' + leg.clock + '\u2069',
      x + 163,
      435,
      300,
      21,
    );
  }
  rect(0, 475, width, footer - 475, '#f8f1e5');
  const labels = {
    double: 'دو نفره',
    single: 'تک نفره',
    child: 'کودک با تخت',
    extra: 'تخت اضافه',
    small: 'کودک بدون تخت',
    infant: 'نوزاد',
  };
  const keys = Object.keys(labels).filter((k) => data.priceKeys.includes(k));
  const left = 30,
    priceStart = keys.length > 3 ? 574 : 644,
    pw = (1056 - priceStart) / keys.length;
  const area = priceStart - (kuala ? 202 : 206),
    service = priceStart - (kuala ? 84 : 70);
  rect(left, 492, 1026, 38, ink);
  const hotelWidth = (priceStart - 112) / 2;
  if (pair) {
    text('هتل کوالالامپور', 30 + hotelWidth / 2, 513, hotelWidth - 10, 20);
    text('هتل ' + pair.name, 30 + hotelWidth * 1.5, 513, hotelWidth - 10, 20);
    text('درجه', priceStart - 41, 513, 78, 19);
  } else {
    text('هتل', 52, 513, 270, 20, cream, 'left');
    text(kuala ? 'درجه' : 'منطقه', area, 513, 108, 19);
    text(kuala ? 'نوع اتاق' : 'خدمات', service, 513, 122, 19);
  }
  keys.forEach((key, i) =>
    text(labels[key], priceStart + (i + 0.5) * pw, 513, pw - 8, 19),
  );
  const fs = Math.min(20, rowHeight * 0.81);
  groups.forEach((g, i) => {
    const y = 530 + rowHeight * i,
      cy = y + rowHeight * 0.54;
    if (i % 2) rect(left, y, 1026, rowHeight, '#e1dbd1');
    const h = g.hotels[0];
    const print = (s, x, w, align = 'center', size = fs) =>
      text(s, x, cy, w, size, '#121b1e', align, 'Georgia, Tahoma, serif');
    if (pair) {
      for (const [index, hotel] of g.hotels.entries()) {
        const x = 30 + hotelWidth * index;
        print(hotel.hotel, x + 9, hotelWidth - 17, 'left', fs * 0.85);
        rect(x + hotelWidth, y, 1, rowHeight, '#07253122');
      }
      print(
        g.hotels.map((hotel) => hotel.stars || '—').join(' / '),
        priceStart - 41,
        74,
        'center',
        fs * 0.85,
      );
    } else {
      print(h.hotel, 52, area - (kuala ? 90 : 118), 'left', fs * 0.92);
      print(
        kuala ? h.stars || '—' : window.TEMPLATES['antalya-jahan'].hotelArea(h),
        area,
        110,
      );
      print(
        kuala
          ? h.room || h.service || '—'
          : [h.stars, h.service].filter(Boolean).join(' / '),
        service,
        kuala ? 156 : 122,
      );
    }
    keys.forEach((key, j) => {
      const x = priceStart + j * pw;
      if (key === 'double') rect(x, y, pw, rowHeight, '#dfaa4944');
      const parts = g.prices[key]?.parts ?? [];
      print(
        parts
          .map(({ amount, currencyCode }) => {
            const [main, frac] = amount.split('.');
            const number =
              main.replace(/\B(?=(\d{3})+(?!\d))/g, ',') +
              (frac ? '.' + frac : '');
            return (
              ({ USD: '$', EUR: '€', TRY: '₺' }[currencyCode] || currencyCode) +
              ' ' +
              number
            );
          })
          .join(' + ') || '—',
        x + pw / 2,
        pw - 10,
      );
    });
  });
  c.save();
  c.translate(0, footer);
  c.drawImage(
    photo,
    0,
    photo.height * 0.8,
    photo.width,
    photo.height * 0.2,
    0,
    0,
    width,
    324,
  );
  rect(0, 0, width, 324, fade(0, 0, 0, 324, '#001826a3', '#001523f2'));
  c.beginPath();
  c.roundRect(38, 25, 1010, 132, 22);
  c.fillStyle = '#061f2ce0';
  c.fill();
  c.strokeStyle = '#ffffffaa';
  c.stroke();
  rect(542, 40, 1.5, 102, gold);
  for (const [x, title, card] of [
    [291, 'هزینه نوزاد', cards.infant],
    kuala
      ? [795, 'کمیسیون', cards.commission]
      : [795, 'کودک بدون تخت', cards.small],
  ]) {
    text(title, x, 52, 470, 24, gold);
    fare(card, x, 96, 454, 51);
  }
  const services = data.services.trim().split(/\s+/),
    lines = [];
  c.font = '700 20px PosterFa,Tahoma';
  for (const word of services) {
    if (!lines.length || c.measureText(lines.at(-1) + ' ' + word).width > 960)
      lines.push(word);
    else lines[lines.length - 1] += ' ' + word;
  }
  if (data.services.trim()) {
    text('خدمات تور', 1020, 204, 154, 26, gold, 'right');
    rect(850, 185, 2, 38, gold);
  }
  const perLine = Math.ceil(lines.length / 3);
  for (let i = 0; i < lines.length; i += perLine)
    text(
      lines.slice(i, i + perLine).join(' '),
      825,
      204 + (33 * i) / perLine,
      780,
      20,
      cream,
      'right',
    );
  if (total > 1) text(page + ' / ' + total, 543, 302, 120, 18, gold);
  c.restore();
  return canvas;
}
export async function exportUnbranded(data) {
  const pair = pairs[data.template];
  const kuala = !!pair || data.template === 'kuala-niyayesh';
  if (
    (!kuala && data.template !== 'antalya-niyayesh') ||
    !data.groups.length ||
    data.groups.some((g) => g.hotels.length !== (pair ? 2 : 1))
  )
    throw Error('Unsupported destination');
  const font = new FontFace(
    'PosterFa',
    'url(/fonts/vazirmatn-arabic-wght-normal.woff2)',
    { weight: '100 900' },
  );
  document.fonts.add(await font.load());
  const photo = await load(
    kuala ? 'assets/kuala-skyline.webp' : 'assets/antalya-marina.webp',
  );
  const panorama = pair ? await load('assets/kuala-pairs.webp') : null;
  const airline =
    data.airlineLogo ||
    (window.PackageAirlineLogo.isAirtour(data.airline)
      ? 'assets/iran-airtour.png'
      : '');
  const logo =
    !kuala && airline
      ? await load(airline)
          .then(carrierMark)
          .catch(() => null)
      : null;
  const name = (
    (pair
      ? 'کوالالامپور-' + pair.name + '-'
      : kuala
        ? 'کوالالامپور-'
        : 'آنتالیا-') +
    data.date.slice(0, 60) +
    '-بدون لوگو'
  ).replace(/[\\/:*?"<>|]/g, '-');
  const files = {},
    pages = Math.ceil(data.groups.length / (kuala ? 80 : 30)),
    count = Math.ceil(data.groups.length / pages);
  for (let i = 0; i < pages; i++) {
    const canvas = render(
      data,
      data.groups.slice(i * count, (i + 1) * count),
      photo,
      logo,
      i + 1,
      pages,
      panorama,
    );
    const blob = await new Promise((resolve) =>
      canvas.toBlob(resolve, 'image/png'),
    );
    if (!blob) throw Error('PNG export');
    if (pages === 1) return { blob, name: name + '.png' };
    files[(kuala ? 'kuala-' : 'antalya-') + (i + 1) + '.png'] = new Uint8Array(
      await blob.arrayBuffer(),
    );
  }
  return {
    blob: new Blob([window.fflate.zipSync(files, { level: 0 })], {
      type: 'application/zip',
    }),
    name: name + '.zip',
  };
}

// Compatibility for already-open workbench frames.
export { exportUnbranded as exportAntalya, exportUnbranded as exportSingle };
