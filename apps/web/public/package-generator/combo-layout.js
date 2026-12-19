'use strict';

// Coordinates refer to the supplied 1086 × 1448 artwork. Fit the middle band to a fixed 9:16 story.
window.ComboLayout = (() => {
  const max = 10;
  const destination = 'کوالالامپور + سنگاپور';
  const airline = 'ایران ایرتور';
  const defaultFields = {
    title: destination, subtitle: 'KUALA LUMPUR + SINGAPORE', date: '۱۲ دی',
    airline, duration: '۷ شب و ۸ روز', services: 'صبحانه  •  تور لیدر  •  بیمه مسافرتی',
    flight: '155,000,000', flightUnit: 'تومان', commission: '12,000,000', commissionUnit: 'تومان',
  };
  const samples = [
    ['LAZDANA', 'IBIS BUDGET IMPERIAL', 3, '770', 300, 142],
    ['PACIFIC EXPRESS CENTRAL', 'IBIS STYLES ALBERT', 3, '840', 469, 141],
    ['J HOTEL BY DORSETT', 'ROYAL NEWTON', 4, '850', 632, 129],
    ['IMPIANA', 'V LAVENDER', 4, '890', 788, 123],
    ['IMPIANA', 'GRAND PACIFIC', 4, '930', 935, 124],
  ];
  function geometry(count) {
    if (!Number.isInteger(count) || count < 1 || count > max) throw RangeError('Invalid combination count');
    const body = 1271;
    return { width: 1080, height: 1920, body, footer: 290 + body, pitch: body / count };
  }
  function seed() {
    return samples.map(([first, second, stars, price, top, height]) => ({
      first, second, stars: String(stars), price, unit: 'USD', crop: [213, top, 335, height],
    }));
  }
  function draw(canvas, art, fields, rows, logo) {
    const { width, height, body, footer, pitch } = geometry(rows.length);
    canvas.width = width;
    canvas.height = height;
    const c = canvas.getContext('2d');
    c.scale(width / 1086, height / (footer + 370));
    const ink = '#071334';
    const gold = '#ffdf74';
    const gradient = (y, h, colors) => {
      const g = c.createLinearGradient(0, y, 0, y + h);
      colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color));
      return g;
    };
    const ice = (y, h) => gradient(y, h, ['#e1f1ff', '#fff', '#d2e8fc']);
    const blue = (y, h) => gradient(y, h, ['#317ab1', '#00366b', '#00244d', '#021634']);
    function box(x, y, w, h, radius, fill, border, shadow = false) {
      c.save();
      c.beginPath();
      c.roundRect(x, y, w, h, radius);
      if (shadow) {
        c.shadowOffsetY = 5;
        c.shadowBlur = 12;
        c.shadowColor = '#0861ae80';
      }
      c.fillStyle = fill;
      c.fill();
      if (border) {
        c.shadowColor = 'transparent';
        c.strokeStyle = border;
        c.lineWidth = 2;
        c.stroke();
      }
      c.restore();
    }
    function text(value, x, y, w, size, color = ink, align = 'center') {
      const rtl = /[\u0600-\u06ff]/.test(value);
      c.direction = rtl ? 'rtl' : 'ltr';
      c.font = '900 ' + size + 'px ' + (rtl ? '"Vazirmatn Variable", sans-serif' : 'Arial, sans-serif');
      c.fillStyle = color;
      c.textBaseline = 'middle';
      c.textAlign = align;
      c.fillText(value, x, y, w);
    }
    function photo(img, x, y, w, h) {
      const scale = Math.max(w / img.width, h / img.height);
      c.drawImage(img, (img.width - w / scale) / 2, (img.height - h / scale) / 2,
        w / scale, h / scale, x, y, w, h);
    }
    c.drawImage(art, 0, 0, 1086, 290, 0, 0, 1086, 290);
    c.drawImage(art, 0, 1078, 1086, 370, 0, footer, 1086, 370);
    c.fillStyle = ice(290, body);
    c.fillRect(0, 290, 1086, body);
    // Anchor the Merlion at the footer, without stretching buildings on long banners.
    const extra = body - 788;
    c.fillStyle = gradient(290, extra, ['#1179d7', '#05488f', '#1179d7']);
    c.fillRect(0, 290, 199, extra);
    c.fillStyle = ice(290, body);
    c.beginPath();
    c.moveTo(115, 290);
    c.bezierCurveTo(275, 290 + extra / 3, 5, 290 + extra * 2 / 3, 115, 290 + extra);
    c.lineTo(199, 290 + extra);
    c.lineTo(199, 290);
    c.fill();
    c.drawImage(art, 0, 290, 199, 788, 0, footer - 788, 199, 788);
    if (fields.title !== destination || fields.subtitle !== defaultFields.subtitle) {
      box(380, 80, 450, 103, 3, '#f6faff');
      text(fields.title, 605, fields.subtitle ? 119 : 135, 434, 50);
      text(fields.subtitle, 605, 168, 425, 21, '#465164');
    }
    if (fields.date !== defaultFields.date) {
      box(164, 202, 306, 68, 34, blue(202, 68), '#fff');
      c.save();
      c.globalCompositeOperation = 'screen';
      c.drawImage(art, 201, 207, 63, 54, 185, 207, 63, 54);
      c.restore();
      text(fields.date, 350, 238, 195, 40, '#fff');
    }
    if (fields.airline !== airline || logo) {
      box(838, 4, 240, 185, 8, ice(4, 185));
      if (logo) {
        const s = Math.min(214 / logo.width, 160 / logo.height);
        c.drawImage(logo, 958 - logo.width * s / 2, 96 - logo.height * s / 2, logo.width * s, logo.height * s);
      } else text(fields.airline, 958, 100, 215, 32);
      box(659, 209, 328, 51, 10, '#f5faff');
      text(fields.airline ? 'با پرواز ' + fields.airline : '—', 823, 237, 315, 36);
    }

    function photos(row, x, y, w, h) {
      c.save();
      c.beginPath();
      c.roundRect(x, y, w, h, Math.min(34, h / 4));
      c.clip();
      if (row.crop) {
        const [sx, sy, sw, sh] = row.crop;
        const scale = Math.max(w / sw, h / sh);
        c.drawImage(art, sx + (sw - w / scale) / 2, sy + (sh - h / scale) / 2,
          w / scale, h / scale, x, y, w, h);
      } else {
        const mid = x + w / 2;
        const skew = Math.min(w * 0.1, h * 0.24);
        for (const [j, image] of [row.left, row.right].entries()) {
          c.save();
          c.beginPath();
          c.moveTo(mid + skew, y);
          c.lineTo(mid - skew, y + h);
          c.lineTo(j ? x + w : x, y + h);
          c.lineTo(j ? x + w : x, y);
          c.closePath();
          c.clip();
          if (image) photo(image, j ? mid - skew : x, y, w / 2 + skew, h);
          else {
            box(x, y, w, h, 0, blue(y, h));
            text((j ? row.second : row.first).slice(0, 2).toUpperCase(), mid + (j ? 1 : -1) * w / 4, y + h / 2, w / 3, Math.min(w / 6, h / 2), '#bcdeff');
          }
          c.restore();
        }
        c.strokeStyle = '#fff';
        c.lineWidth = 5;
        c.beginPath();
        c.moveTo(mid + skew, y);
        c.lineTo(mid - skew, y + h);
        c.stroke();
      }
      c.restore();
    }
    function price(row, x, y, scale) {
      c.save();
      c.translate(x, y);
      c.scale(scale, scale);
      box(-99, -49, 198, 98, 29, blue(-49, 98), '#fff', true);
      const short = row.price.length <= 3 && row.unit.length <= 3;
      text(row.price, short ? -29 : 0, short ? 5 : -11, short ? 105 : 178, short ? 59 : 42, gold);
      text(row.unit, short ? 59 : 0, short ? 12 : 30, short ? 52 : 169, 23, '#fff');
      c.restore();
    }
    rows.forEach((row, i) => {
      const cy = 290 + pitch * (i + 0.5);
      const h = pitch - Math.min(30, pitch * 0.09);
      const top = cy - h / 2;
      const stars = row.stars.split('/').map(n => /^[1-5]$/.test(n.trim()) ? '★'.repeat(+n) : n.trim()).join(' / ');
      box(203, top, 861, h, Math.min(40, h / 4), ice(top, h), '#fff', true);
      if (rows.length === 1) {
        text(fields.title, 633, top + 102, 755, 54);
        photos(row, 224, top + 190, 819, 380);
        text(row.first + ' +', 633, top + 670, 780, 54);
        text(row.second, 633, top + 748, 780, 54);
        text(stars, 633, top + 852, 750, 54, '#e5a200');
        price(row, 633, top + 1060, 2.4);
        return;
      }
      const stacked = rows.length <= 3;
      const detail = stacked ? Math.min(h * 0.43, 230) : h;
      const center = top + h - detail / 2;
      if (stacked) photos(row, 215, top + 12, 837, h - detail - 12);
      else {
        const ph = Math.min(h - 18, 220);
        photos(row, 214, cy - ph / 2, 332, ph);
      }
      const left = stacked ? 233 : 565;
      const available = (stacked ? 765 : 827) - left;
      const line = Math.min(detail * 0.211, stacked ? 49 : 42);
      const fontSize = Math.min(line * 0.93, stacked ? 37 : 29);
      text(row.first + ' +', left, center - 1.5 * line, available, fontSize, ink, 'left');
      text(row.second, left, center - 0.5 * line, available, fontSize, ink, 'left');
      text(stars, left, center + 0.5 * line, available, fontSize, '#df9d00', 'left');
      const locationY = center + 1.5 * line;
      c.save();
      c.globalCompositeOperation = 'multiply';
      c.drawImage(art, 565, 400, 23, 30, left, locationY - 13, 20, 26);
      c.restore();
      text(fields.title, left + 27, locationY, available - 29, fontSize * 0.85, ink, 'left');
      box(stacked ? 777 : 836, center - 1.5 * line, 2, 3 * line, 0, ink);
      price(row, stacked ? 922 : 952, center, stacked ? 1.23 : 1);
    });
    if (fields.duration !== defaultFields.duration || fields.services !== defaultFields.services) {
      box(264, footer + 12, 775, 50, 16, '#f8fcff');
      text(fields.duration, 390, footer + 39, 238, 24);
      box(520, footer + 18, 2, 36, 0, ink);
      const services = fields.services.trim().replace(/\s+/g, ' ');
      if (services.length <= 46) text(services, 780, footer + 39, 492, 23);
      else {
        const half = Math.ceil(services.length / 2);
        const split = services.indexOf(' ', half);
        const end = split < 0 ? half : split;
        text(services.slice(0, end), 780, footer + 26, 490, 19);
        text(services.slice(end), 780, footer + 50, 490, 19);
      }
    }
    if (fields.flight !== defaultFields.flight || fields.flightUnit !== defaultFields.flightUnit ||
        fields.commission !== defaultFields.commission || fields.commissionUnit !== defaultFields.commissionUnit) {
      box(163, footer + 89, 426, 161, 52, ice(footer + 89, 161), '#79b5e3', true);
      box(620, footer + 89, 425, 161, 52, blue(footer + 89, 161), gold, true);
      for (const [key, x, label, color] of [['flight', 376, 'نرخ پرواز', ink], ['commission', 832, 'کمیسیون', '#fff']]) {
        text(label, x, footer + 117, 355, 32, color);
        text(fields[key] || '—', x, footer + 176, 388, 57, key === 'flight' ? ink : gold);
        text(fields[key + 'Unit'], x, footer + 225, 358, 29, color);
      }
    }
  }
  return { max, geometry, draw, seed, defaultFields };
})();
