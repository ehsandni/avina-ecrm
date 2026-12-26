'use strict';

window.ComboBanner = (() => {
  const { max, draw, seed, defaultFields } = window.ComboLayout;
  const art = new Image();
  art.src = window.ComboArtwork;
  const ready = Promise.all([art.decode(), document.fonts.load('900 32px "Vazirmatn Variable"', 'پرواز')]);
  const root = document.createElement('main');
  root.id = 'comboWorkspace';
  root.hidden = true;
  root.innerHTML = `
    <aside class="controls">
      <section>
        <h2>ترکیب‌های هتل</h2>
        <div class="combo-count">
          <button type="button" id="comboMinus" aria-label="کاهش تعداد ترکیب">−</button>
          <output id="comboCount" aria-live="polite"></output>
          <button type="button" id="comboPlus" aria-label="افزایش تعداد ترکیب">+</button>
        </div>
        <p id="comboHint" class="muted"></p>
        <div id="comboList"></div>
        <button type="button" id="comboAdd">＋ افزودن ترکیب</button>
      </section>
      <details id="comboTravel"><summary>مشخصات سفر و خدمات</summary></details>
      <details id="comboMoney"><summary>نرخ پرواز و کمیسیون</summary></details>
    </aside>
    <div class="preview-area">
      <div class="toolbar">
        <strong>بنر ترکیبی</strong>
        <div class="actions">
          <button type="button" id="comboPDF">دانلود PDF</button>
          <button type="button" id="comboExcel">Excel چارتری</button><button type="button" id="comboPNG" class="primary">دانلود PNG</button>
        </div>
      </div>
      <p role="status" id="comboStatus"></p>
      <canvas id="comboCanvas" aria-label="پیش‌نمایش بنر ترکیبی"></canvas>
    </div>`;
  document.body.append(root);
  const canvas = $('comboCanvas');
  let fields = { ...defaultFields };
  let rows = seed();
  let source;
  let choices = [];
  let removed = [];
  let pending = 0;
  let exporting = false;
  let logo;
  const message = (value) => { $('comboStatus').textContent = value; };
  function render() {
    draw(canvas, art, fields, rows, logo);
    const invalid = rows.findIndex(row => !row.first.trim() || !row.second.trim() ||
      !row.price.trim() || row.price === '—' || !row.unit.trim());
    $('comboPNG').disabled = $('comboPDF').disabled = !!pending || exporting || invalid >= 0;
    message(invalid >= 0 ? 'نام هر دو هتل، قیمت و ارز را کامل کنید.' + ' (' + fa(invalid + 1) + ')' :
      pending ? 'در حال آماده‌سازی عکس یا فونت…' : '');
  }

  function field(parent, label, target, key, change, limit = 80) {
    const wrapper = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'text';
    input.dir = 'auto';
    input.maxLength = limit;
    input.value = target[key];
    input.dataset.field = key;
    input.addEventListener('input', () => {
      target[key] = input.value;
      change?.();
      render();
    });
    wrapper.append(label, input);
    parent.append(wrapper);
  }

  async function loadPhoto(src) {
    pending++;
    render();
    try {
      const img = new Image();
      img.src = src;
      await img.decode();
      const thumb = document.createElement('canvas');
      const scale = Math.min(1, 900 / Math.max(img.width, img.height));
      thumb.width = Math.max(1, Math.round(img.width * scale));
      thumb.height = Math.max(1, Math.round(img.height * scale));
      thumb.getContext('2d').drawImage(img, 0, 0, thumb.width, thumb.height);
      return thumb;
    } finally { pending--; }
  }

  function upload(parent, label, target, key) {
    const wrapper = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'file';
    const preview = document.createElement('canvas');
    function refreshPreview() {
      preview.hidden = !target[key];
      if (!preview.hidden) {
        preview.width = target[key].width;
        preview.height = target[key].height;
        preview.getContext('2d').drawImage(target[key], 0, 0);
      }
    }
    refreshPreview();
    input.accept = 'image/jpeg,image/png,image/webp';
    input.addEventListener('change', async () => {
      const file = input.files[0];
      if (!file) return;
      if (file.size > 20 * 1024 * 1024 || !/^image\/(jpeg|png|webp)$/.test(file.type)) {
        input.value = '';
        alert('عکس JPG، PNG یا WebP تا ۲۰ مگابایت انتخاب کنید.');
        return;
      }
      const url = URL.createObjectURL(file);
      input.disabled = true;
      try {
        const image = await loadPhoto(url);
        target.crop = null;
        target[key] = image;
        refreshPreview();
      } catch {
        input.value = '';
        alert('تصویر قابل خواندن نیست.');
      } finally {
        URL.revokeObjectURL(url);
        input.disabled = false;
        render();
      }
    });
    wrapper.append(label, preview, input);
    parent.append(wrapper);
  }

  function pair(parent) {
    const container = document.createElement('div');
    container.className = 'two';
    parent.append(container);
    return container;
  }
  function controls() {
    const travel = $('comboTravel');
    const money = $('comboMoney');
    for (const section of [travel, money]) section.replaceChildren(section.querySelector('summary'));
    field(travel, 'مقصد', fields, 'title', () => {
      if (fields.subtitle === defaultFields.subtitle && fields.title !== defaultFields.title) {
        fields.subtitle = '';
        travel.querySelector('[data-field=subtitle]').value = '';
      }
    });
    field(travel, 'عنوان انگلیسی', fields, 'subtitle');
    field(travel, 'تاریخ حرکت', fields, 'date');
    field(travel, 'ایرلاین', fields, 'airline', () => { logo = null; });
    field(travel, 'مدت سفر', fields, 'duration');
    field(travel, 'خدمات', fields, 'services');
    for (const [label, key] of [['نرخ پرواز', 'flight'], ['کمیسیون', 'commission']]) {
      const group = pair(money);
      field(group, label, fields, key, null, 24);
      field(group, 'واحد', fields, key + 'Unit', null, 12);
    }
  }

  function list(active) {
    const host = $('comboList');
    host.replaceChildren();
    $('comboCount').textContent = fa(rows.length) + ' / ' + fa(max);
    $('comboMinus').disabled = rows.length <= 1;
    $('comboPlus').disabled = $('comboAdd').disabled = rows.length >= max;
    $('comboHint').textContent = choices.length > max
      ? '۱۰ ترکیب اول نمایش داده می‌شود. از فهرست هر ردیف می‌توانید ترکیب دیگری انتخاب کنید.'
      : choices.length ? 'ترکیب‌ها از پکیج خوانده شدند.' : 'نمونهٔ قابل ویرایش جهان باستان';
    rows.forEach((row, i) => {
      const item = document.createElement('details');
      const title = document.createElement('summary');
      const rename = () => {
        title.textContent = fa(i + 1) + ' · ' + ([row.first, row.second].filter(Boolean).join(' + ') || 'ترکیب جدید');
      };
      rename();
      item.open = row === active;
      item.append(title);
      if (choices.length) {
        const select = document.createElement('select');
        select.setAttribute('aria-label', 'انتخاب ترکیب از پکیج');
        select.add(new Option('انتخاب ترکیب از پکیج', ''));
        choices.forEach((choice, n) => select.add(new Option(choice.first + ' + ' + choice.second, String(n))));
        select.value = String(row.index ?? '');
        select.addEventListener('change', () => {
          if (!select.value) return;
          removed = removed.filter(r => r.index !== +select.value);
          rows[i] = { ...choices[+select.value] };
          list(rows[i]);
        });
        item.append(select);
      }
      for (const [key, name, photoKey, photoLabel] of [
        ['first', 'هتل اول', 'left', 'عکس هتل اول'],
        ['second', 'هتل دوم', 'right', 'عکس هتل دوم'],
      ]) {
        field(item, name, row, key, () => { row.crop = null; rename(); });
        upload(item, photoLabel, row, photoKey);
      }
      field(item, 'ستاره‌ها (مثلاً ۴ یا ۴/۵)', row, 'stars', () => { row.stars = latin(row.stars); }, 9);
      const group = pair(item);
      field(group, 'قیمت', row, 'price', null, 48);
      field(group, 'ارز', row, 'unit', null, 12);
      const buttons = document.createElement('div');
      buttons.className = 'combo-tools';
      for (const [label, step] of [['↑', -1], ['↓', 1], ['حذف ترکیب', 0]]) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = label;
        if (step) btn.setAttribute('aria-label', step < 0 ? 'انتقال به بالا' : 'انتقال به پایین');
        btn.disabled = step ? !rows[i + step] : rows.length === 1;
        btn.onclick = () => {
          rows.splice(i, 1);
          if (step) rows.splice(i + step, 0, row);
          list(step ? row : null);
        };
        buttons.append(btn);
      }
      item.append(buttons);
      host.append(item);
    });
    render();
  }

  function add() {
    if (rows.length >= max) return;
    const next = choices.find(choice => !rows.some(row => row.index === choice.index));
    const row = removed.pop() || (next ? { ...next } : {
      first: '', second: '', stars: '', price: '', unit: rows.at(-1).unit,
    });
    rows.push(row);
    list(row);
    $('comboList').lastElementChild.scrollIntoView({ block: 'nearest' });
  }
  $('comboPlus').onclick = $('comboAdd').onclick = add;
  $('comboMinus').onclick = () => {
    if (rows.length <= 1) return;
    removed.push(rows.pop());
    list();
  };

  function importPricing(data) {
    source = data;
    const groups = data.groups.filter(g => g.hotels.length === 2);
    if (!groups.length) {
      fields = { ...defaultFields };
      logo = null;
      choices = [];
      rows = seed();
      removed = [];
      controls();
      list();
      return;
    }
    const { cardMoney, dateSlot, nightsAndDays } = window.PackagePosterArtwork;
    const flight = cardMoney(data.cards?.adult);
    const commission = cardMoney(data.cards?.commission);
    fields = {
      title: data.title || groups[0].hotels.map(h => h.city).filter(Boolean).join(' + '),
      subtitle: data.template === 'kuala-singapore-niyayesh' ? defaultFields.subtitle : '', date: dateSlot(data.date || ''), duration: nightsAndDays(data.duration || ''),
      airline: PackageAirlineLogo.isAirtour(data.airline) ? defaultFields.airline : data.airline || '',
      services: data.services || '', flight: flight.value.replaceAll('.', ','), flightUnit: flight.unit,
      commission: commission.value.replaceAll('.', ','), commissionUnit: commission.unit,
    };
    logo = null;
    if (data.airlineLogo && fields.airline !== defaultFields.airline) {
      const carrier = fields.airline;
      loadPhoto(data.airlineLogo).then(image => {
        if (data === source && carrier === fields.airline) logo = image;
      }).catch(() => {}).finally(render);
    }
    choices = groups.map(({ hotels, prices }, index) => {
      const rate = prices[data.bannerPriceKey || 'double'];
      const part = rate?.parts?.length === 1 ? rate.parts[0] : null;
      const stars = hotels.map(h => latin(h.stars || '').match(/[1-5]/)?.[0] || '—');
      return {
        first: hotels[0].hotel, second: hotels[1].hotel, index,
        stars: stars[0] === stars[1] ? stars[0] : stars.join('/'),
        price: part ? part.amount : rate?.parts ? PackagePricingBridge.bannerPrice(rate) : String(rate?.value ?? ''),
        unit: part ? part.currencyCode : rate?.parts?.length > 1 ? 'ترکیبی' : rate?.currency || '',
      };
    });
    rows = choices.slice(0, max).map(row => ({ ...row }));
    removed = [];
    controls();
    list();
  }

  async function output(type) {
    if (exporting || $('comboPNG').disabled) return;
    exporting = true;
    render();
    let result;
    try {
      const name = ('بنر ترکیبی ' + fields.title + ' ' + fields.date).replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').slice(0, 120);
      if (type === 'pdf') {
        const format = [canvas.width, canvas.height];
        const pdf = new jspdf.jsPDF({ unit: 'pt', format, orientation: canvas.height < canvas.width ? 'landscape' : 'portrait' });
        pdf.addImage(canvas.toDataURL('image/jpeg', 0.98), 'JPEG', 0, 0, ...format);
        download(pdf.output('blob'), name + '.pdf');
      } else {
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        if (!blob) throw Error('ساخت تصویر ناموفق بود.');
        if (type === 'publish') {
          await PackageDailyPublisher.publish(blob, name);
          result = 'پکیج ارسال شد.';
        } else download(blob, name + '.png');
      }
      if (type !== 'publish') reportPackageExport('combo', true);
    } catch (error) {
      if (type !== 'publish') reportPackageExport('combo', false);
      result = error.message || 'ساخت تصویر ناموفق بود.';
    } finally {
      exporting = false;
      render();
      if (result) message(result);
    }
  }
  $('comboExcel').onclick = () => {
    try {
      const pairs = source?.groups.filter(g => g.hotels.length === 2) || [];
      const key = source?.bannerPriceKey || 'double';
      const selected = rows.map(r => {
        const original = pairs[r.index], choice = choices[r.index];
        const hotels = [r.first, r.second].map((hotel,i) => ({...original?.hotels[i], hotel}));
        const price = choice && r.price === choice.price && r.unit === choice.unit
          ? original.prices[key] : { value:r.price, unit:r.unit };
        return { hotels, prices:{...original?.prices, [key]:price} };
      });
      CharterExport.save(selected, choices.length ? state.cards : {});
      reportPackageExport('charter', true);
    } catch (error) {
      reportPackageExport('charter', false);
      $('comboStatus').textContent = error.message;
    }
  };
  $('comboPNG').onclick = () => output('png');
  $('comboPDF').onclick = () => output('pdf');
  window.PackageDailyPublisher?.register('comboPNG', () => output('publish'));
  controls();
  return {
    ready,
    show() {
      root.hidden = false;
      if (state.data && state.data !== source) importPricing(state.data);
      list(rows[0]);
    },
    get active() { return !root.hidden; },
    importPricing,
  };
})();
