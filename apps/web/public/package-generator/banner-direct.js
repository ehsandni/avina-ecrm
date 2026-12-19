'use strict';
window.BannerDirect = (() => {
  const ids = [
    'istanbul_promo',
    'antalya_13',
    'antalya_gold',
    'pink',
    'square',
  ];
  let api,
    bar,
    pages,
    selected,
    all = false,
    previous,
    upload;
  const q = (id) => document.getElementById(id);
  function prepare(templates) {
    for (const key of Object.keys(templates))
      if (!ids.includes(key)) delete templates[key];
    templates.pink.label = 'بنر کوش‌آداسی';
    const plane = templates.antalya_13;
    plane.logos = { agency: [951, 1282, 134, 106] };
    plane.slots = plane.slots.filter((s) => s.key !== 'designLabel');
    for (const s of plane.slots) {
      const r = {
        agencyName: [686, 1298, 235, 70],
        phone: [24, 1296, 272, 68],
        agentName: [322, 1296, 292, 68],
        terms: [50, 1361, 875, 32],
        rateCaption: [32, 717, 1058, 47],
        city: [148, 53, 828, 185],
      }[s.key];
      if (r) s.r = r;
      if (s.key === 'terms') s.size = 19;
    }
    plane.fields.terms = '';
    plane.fields.agencyName = 'جهان باستان';
    const gold = templates.antalya_gold;
    for (const c of gold.cards) {
      c.name = [466, c.frame[1] + 4, 215, 47];
      c.service = [466, c.frame[1] + 49, 215, 29];
      c.price = [689, c.frame[1] + 10, 183, 64];
    }
  }
  function istanbul(m, p, start, count, price, icon) {
    const page = document.createElement('article');
    page.className = 'banner-page direct-istanbul';
    page.style.cssText =
      'width:1024px;height:1536px;--banner-primary:' +
      m.primary +
      ';--banner-accent:' +
      m.accent;
    const f = m.fields;
    function box(cls, r, html) {
      const el = document.createElement('div');
      el.className = cls;
      const [x, y, w, h] = r;
      el.style.cssText =
        'position:absolute;left:' +
        x +
        'px;top:' +
        y +
        'px;width:' +
        w +
        'px;height:' +
        h +
        'px';
      el.innerHTML = html;
      page.append(el);
      return el;
    }
    function text(key, r, size, value = f[key], cls = '') {
      const el = box(
        'ib-text ' + cls,
        r,
        '<span data-fit style="font-size:' +
          size +
          'px">' +
          esc(value ?? '') +
          '</span>',
      );
      el.dataset.bannerSection = key;
      return el;
    }
    box(
      'ib-coast',
      [0, 0, 1024, 650],
      '<img src="' + (m.background || p.image) + '" alt="Istanbul">',
    );
    box('ib-sky', [0, 0, 1024, 500], '');
    for (const [key, r] of Object.entries(p.logoBoxes)) {
      const el = box('ib-logo', r, '');
      el.dataset.logo = key;
      if (!m.show[key]) continue;
      if (m.logos[key])
        el.innerHTML = '<img alt="" src="' + m.logos[key] + '">';
      else
        el.style.background =
          'url(istanbul-banner.png) -' +
          r[0] +
          'px -' +
          r[1] +
          'px / 1024px auto';
    }
    text('english', [246, 20, 532, 125], 91, f.english, 'ib-english');
    text('city', [230, 142, 564, 134], 103);
    text('offer', [764, 244, 237, 86], 43, f.offer, 'ib-orange');
    text('tagline', [42, 273, 691, 68], 31);
    text('date', [168, 362, 243, 69], 31, f.date, 'ib-chip');
    text('duration', [416, 362, 191, 69], 28, f.duration ?? '۳ شب', 'ib-chip');
    text('airline', [612, 362, 249, 69], 29, f.airline, 'ib-chip');
    for (let j = 0; j < count; j++) {
      const i = start + j,
        h = m.hotels[i],
        x = 24 + j * 248;
      const card = box('ib-card', [x, 608, 232, 381], '');
      card.dataset.bannerHotel = i;
      const photo = box('ib-photo', [x + 3, 611, 226, 249], '');
      photo.dataset.bannerHotel = i;
      if (h.photo)
        photo.innerHTML =
          '<img alt="" src="' +
          h.photo +
          '" style="object-position:' +
          h.photoX +
          '% ' +
          h.photoY +
          '%">';
      else if (!m.sourceId && !h.photoRemoved && Number(h.id.split('-')[1]) < 4)
        photo.style.background =
          'url(istanbul-banner.png) -' +
          p.cards[Number(h.id.split('-')[1])].photo[0] +
          'px -612px / 1024px auto';
      else photo.innerHTML = icon('hotel');
      text('hotelName', [x + 5, 862, 222, 39], 25, h.name).dataset.bannerHotel =
        i;
      text(
        'hotelService',
        [x + 5, 902, 222, 28],
        19,
        '★'.repeat(Math.min(5, Math.max(0, Number(h.stars) || 0))) +
          ' ' +
          (h.service || ''),
        'ib-stars',
      ).dataset.bannerHotel = i;
      text(
        'hotelPrice',
        [x + 6, 931, 220, 51],
        30,
        price(h.price, h.unit),
        'ib-ink',
      ).dataset.bannerHotel = i;
    }
    for (const [i, k] of ['flight', 'child', 'commission'].entries()) {
      const x = 24 + i * 329;
      box('ib-card', [x, 1021, 318, 137], '');
      text(
        k + 'Label',
        [x + 9, 1031, 300, 46],
        25,
        f[k + 'Label'] ?? 'کودک بدون تخت',
      );
      text(
        k,
        [x + 9, 1080, 300, 66],
        33,
        price(f[k], f[k + 'Unit']),
        'ib-amount',
      );
    }
    for (const [i, k] of ['outboundTime', 'returnTime'].entries()) {
      const x = 525 - i * 500;
      text(
        k + 'Label',
        [x + 236, 1192, 230, 62],
        28,
        f[k + 'Label'] ?? (i ? 'ساعت برگشت' : 'ساعت رفت'),
        'ib-chip',
      );
      text(k, [x, 1192, 226, 62], 32, f[k], 'ib-ink');
    }
    for (let i = 0; i < 4; i++)
      text(
        'feature' + (i + 1),
        [24 + i * 246, 1290, 237, 83],
        23,
        undefined,
        'ib-chip',
      );
    box('ib-footer', [0, 1410, 1024, 126], '');
    text('phone', [36, 1430, 295, 84], 34, f.phone, 'ib-contact');
    text('address', [350, 1420, 632, 106], 23, f.address, 'ib-contact');
    return page;
  }
  function decorate(page, m, design) {
    if (design === 'antalya_13') {
      const footer = document.createElement('div');
      footer.className = 'plane-footer';
      page.append(footer);
    }
    const logoKeys =
      design === 'antalya_13' ? ['agency'] : ['agency', 'airline'];
    page
      .querySelectorAll('.reference-logo,.banner-logo,.collection-logo')
      .forEach((el, i) => (el.dataset.logo = logoKeys[i]));
    for (const el of page.querySelectorAll('[data-banner-section]')) {
      const key = el.dataset.bannerSection;
      const index = el.closest('[data-banner-hotel]')?.dataset.bannerHotel;
      const target = el.querySelector('[data-fit]') || el;
      const id = index == null ? key : m.hotels[index].id + ':' + key;
      el.dataset.editId = id;
      el.tabIndex = 0;
      const style = { ...m.direct?.all, ...m.direct?.[id] };
      for (const [prop, val] of Object.entries(style))
        target.style.setProperty(prop, val, 'important');
      if (style['text-align']) {
        target.style.width = '100%';
        target.style.minWidth = '0';
      }
      for (const child of target.querySelectorAll('b,small')) {
        for (const prop of [
          'font-family',
          'font-style',
          'font-weight',
          'color',
        ])
          if (style[prop])
            child.style.setProperty(prop, 'inherit', 'important');
      }
      if (selected?.id === id && !all && previous === design)
        el.classList.add('direct-selected');
    }
  }

  const labels = {
    name: 'نام هتل',
    stars: 'ستاره',
    price: 'قیمت',
    unit: 'ارز',
    service: 'خدمات',
    city: 'شهر',
    offer: 'پیشنهاد',
    flight: 'قیمت پرواز',
    child: 'کودک بدون تخت',
    airline: 'ایرلاین',
    commission: 'کمیسیون',
    date: 'تاریخ',
    phone: 'تلفن',
    address: 'آدرس',
    duration: 'مدت اقامت',
    agentName: 'کارشناس',
    agencyName: 'آژانس',
    terms: 'توضیحات',
    tagline: 'متن معرفی',
    english: 'نام لاتین',
    outboundTime: 'ساعت رفت',
    returnTime: 'ساعت برگشت',
    rateCaption: 'شرح نرخ',
  };
  function refresh(design) {
    if (previous !== design) {
      previous = design;
      selected = null;
      q('directPrimary').value = api.model().primary;
      q('directAccent').value = api.model().accent;
      all = false;
      q('directDesign').value = design;
      q('directFields').replaceChildren();
      q('directFields').hidden = true;
    }
    bar.querySelector('[data-all]').setAttribute('aria-pressed', String(all));
    q('directTools').disabled = !(selected?.id || all);
    q('directImage').hidden = !selected;
    q('directHotel').hidden = selected?.index == null;
    q('directRemove').hidden = selected?.index == null;
    q('directClear').hidden = !(selected?.image || selected?.index != null);
    q('directBackground').hidden =
      selected?.image === 'background' || selected?.image === 'hero';
    q('directImage').textContent =
      selected?.index != null
        ? 'عکس هتل'
        : selected?.image?.startsWith('logo')
          ? 'تغییر لوگو'
          : 'تغییر زمینه';
  }
  function controls() {
    const m = api.model(),
      target = selected?.index == null ? m.fields : m.hotels[selected.index],
      host = q('directFields');
    host.replaceChildren();
    host.hidden = true;
    if (!selected || !target) return;
    const key = selected.key;
    let keys = key ? [key] : [];
    if (selected.index != null)
      keys =
        key === 'hotelPrice'
          ? ['price', 'unit']
          : key === 'hotelService'
            ? ['stars', 'service']
            : ['name', 'stars', 'service', 'price', 'unit'];
    else if (['commission', 'flight', 'child'].includes(key))
      keys = [
        key,
        key + 'Unit',
        ...(api.design() === 'square' || api.design() === 'pink'
          ? [key + 'Label']
          : []),
      ];
    else if (
      key === 'airline' &&
      ['pink', 'antalya_gold'].includes(api.design())
    )
      keys = ['airline', 'flight', 'flightUnit', 'flightLabel'];
    else if (key === 'tagline' && api.design() === 'square')
      keys = ['tagline', 'airline'];
    for (const k of keys) {
      const label = document.createElement('label');
      label.textContent =
        labels[k] ||
        (k.endsWith('Unit')
          ? 'ارز'
          : k.endsWith('Label')
            ? 'عنوان'
            : k.startsWith('feature')
              ? 'خدمات'
              : 'متن');
      const units = k === 'unit' || k.endsWith('Unit');
      const input = document.createElement(units ? 'select' : 'input');
      if (units)
        for (const unit of new Set(
          ['تومان', 'ریال', '$', '€', target[k]].filter(Boolean),
        ))
          input.add(new Option(unit, unit));
      const locked = !!target.price?.parts && ['price', 'unit'].includes(k);
      input.disabled = locked;
      input.value =
        locked && k === 'price'
          ? PackagePricingBridge.bannerPrice(target.price)
          : (target[k] ??
            (api.design() === 'istanbul_promo' ? selected.text : ''));
      input.dir = 'auto';
      input.dataset.field = k;
      input.addEventListener('input', () => {
        target[k] = input.value;
        if (selected.index != null) target.dirty = true;
        else m.dirty[k] = true;
        api.render();
      });
      label.append(input);
      host.append(label);
    }
    host.hidden = !keys.length;
  }
  function select(el) {
    const area = el.closest('[data-edit-id]'),
      hotel = el.closest('[data-banner-hotel]'),
      logo = el.closest('[data-logo]');
    const index = hotel ? Number(hotel.dataset.bannerHotel) : undefined;
    all = false;
    selected = {
      index,
      id: area?.dataset.editId,
      key: area?.dataset.bannerSection,
      text: area?.textContent,
      image: logo
        ? 'logo:' + logo.dataset.logo
        : hotel
          ? 'hotel'
          : !area
            ? api.design() === 'antalya_13'
              ? 'hero'
              : 'background'
            : null,
    };
    pages
      .querySelectorAll('.direct-selected')
      .forEach((e) => e.classList.remove('direct-selected'));
    (area || logo || hotel)?.classList.add('direct-selected');
    controls();
    refresh(api.design());
    q('directTools').disabled = !area;
    if (area) {
      const css = getComputedStyle(area.querySelector('[data-fit]') || area);
      q('directSize').value = Math.round(parseFloat(css.fontSize));
      q('directFont').value = css.fontFamily.split(',')[0].replace(/["']/g, '');
      q('directColor').value =
        '#' +
        css.color
          .match(/\d+/g)
          .slice(0, 3)
          .map((n) => Number(n).toString(16).padStart(2, '0'))
          .join('');
      for (const b of bar.querySelectorAll('[data-prop]'))
        b.setAttribute(
          'aria-pressed',
          String(css.getPropertyValue(b.dataset.prop) === b.dataset.value),
        );
      const first = q('directFields').querySelector('input:not(:disabled)');
      first?.focus({ preventScroll: true });
      first?.select();
    } else q('directImage').click();
  }
  function style(prop, val) {
    if (api.busy() || (!all && !selected?.id)) return;
    const m = api.model();
    m.direct ??= {};
    if (all) for (const item of Object.values(m.direct)) delete item[prop];
    const dst = (m.direct[all ? 'all' : selected.id] ??= {});
    if (val) dst[prop] = val;
    else delete dst[prop];
    api.render();
    if (prop === 'font-family') document.fonts.ready.then(api.render);
  }
  function mount(context) {
    api = context;
    pages = q('bannerPages');
    bar = document.createElement('div');
    bar.className = 'direct-bar';
    bar.innerHTML = `<div class="direct-line"><select id="directDesign" aria-label="طرح بنر"></select><button data-add>＋ افزودن هتل</button><button id="directBackground">عکس زمینه</button><input id="directPrimary" type="color" aria-label="رنگ اصلی" title="رنگ اصلی"><input id="directAccent" type="color" aria-label="رنگ مکمل" title="رنگ مکمل"><button id="directImage"></button><button id="directClear">حذف / بازنشانی تصویر</button><button id="directHotel">جزئیات هتل</button><button id="directRemove">حذف هتل</button><input type="file" id="directFile" hidden accept="image/png,image/jpeg,image/webp"><button data-all>انتخاب همهٔ متن‌ها</button></div>
 <div class="direct-line" id="directFields" hidden></div>
 <fieldset class="direct-line" id="directTools" disabled><select id="directFont" aria-label="فونت"><option value="">فونت قالب</option></select><input id="directSize" aria-label="اندازه فونت" type="number" min="10" max="200" title="اندازه فونت"><input aria-label="رنگ متن" id="directColor" type="color">
 <button data-prop="font-weight" data-value="700" aria-label="ضخیم"><b>B</b></button><button data-prop="font-style" data-value="italic" aria-label="مورب"><i>I</i></button><button data-prop="text-decoration-line" data-value="underline" aria-label="زیرخط"><u>U</u></button>
 <button data-prop="text-align" data-value="right">راست‌چین</button><button data-prop="text-align" data-value="center">وسط‌چین</button><button data-prop="text-align" data-value="left">چپ‌چین</button><button data-reset>بازنشانی سبک</button></fieldset>`;
    const toolbar = api.workspace.querySelector('.preview-area .toolbar');
    toolbar.after(bar);
    for (const id of ids)
      q('directDesign').add(new Option(BANNER_TEMPLATES[id].label, id));
    for (const k of ['Primary', 'Accent'])
      q('direct' + k).oninput = (e) => {
        api.model()[k.toLowerCase()] = e.target.value;
        api.render();
      };
    q('directBackground').onclick = () => {
      upload = {
        image: api.design() === 'antalya_13' ? 'hero' : 'background',
        model: api.model(),
      };
      q('directFile').value = '';
      q('directFile').click();
    };
    q('directDesign').onchange = async (e) => {
      await api.chooseDesign(e.target.value);
      q('directDesign').value = api.design();
    };
    for (const [name, value] of new Map([
      ['ب نازنین', 'B Nazanin'],
      ['تاهوما', 'Tahoma'],
      ['Arial', 'Arial'],
      ...Array.from(q('globalFont').options, (o) => [
        o.textContent,
        o.value,
      ]).filter((o) => o[1]),
    ]))
      q('directFont').add(new Option(name, value));
    const header = document.querySelector('.app-header');
    const reposition = () =>
      bar.style.setProperty(
        '--direct-top',
        getComputedStyle(header).position === 'sticky'
          ? header.offsetHeight + 'px'
          : '0px',
      );
    new ResizeObserver(reposition).observe(header);
    reposition();
    q('directFont').onchange = (e) =>
      style(
        'font-family',
        e.target.value
          ? JSON.stringify(e.target.value) + ',Tahoma,sans-serif'
          : '',
      );
    q('directSize').oninput = (e) => {
      if (e.target.validity.valid && e.target.value)
        style('font-size', e.target.value + 'px');
    };
    q('directColor').oninput = (e) => style('color', e.target.value);
    function selectAll() {
      all = true;
      selected = null;
      controls();
      refresh(api.design());
      api.render();
      q('directFont').value = '';
      q('directSize').value = '';
      bar
        .querySelectorAll('[data-prop]')
        .forEach((b) => b.setAttribute('aria-pressed', 'false'));
    }
    bar.querySelector('[data-all]').onclick = selectAll;
    bar.querySelector('[data-add]').onclick = () => api.openHotel();
    bar.querySelector('[data-reset]').onclick = () => {
      const m = api.model();
      if (all) m.direct = {};
      else if (m.direct) delete m.direct[selected.id];
      api.render();
    };
    for (const btn of bar.querySelectorAll('[data-prop]'))
      btn.onclick = () => {
        const prop = btn.dataset.prop,
          on = btn.getAttribute('aria-pressed') !== 'true';
        for (const other of bar.querySelectorAll('[data-prop="' + prop + '"]'))
          other.setAttribute('aria-pressed', String(other === btn && on));
        style(
          prop,
          on
            ? btn.dataset.value
            : {
                'font-weight': '400',
                'font-style': 'normal',
                'text-decoration-line': 'none',
              }[prop] || '',
        );
      };
    q('directHotel').onclick = () => api.openHotel(selected.index);
    q('directRemove').onclick = () => {
      const m = api.model();
      m.hotels.splice(selected.index, 1);
      previous = null;
      api.render();
    };
    q('directImage').onclick = () => {
      upload = { ...selected, model: api.model() };
      q('directFile').value = '';
      q('directFile').click();
    };
    function assign({ model: m, index, image }, src) {
      if (index != null) {
        Object.assign(m.hotels[index], {
          photo: src,
          dirty: true,
          photoRemoved: !src,
        });
      } else if (image?.startsWith('logo:')) {
        const k = image.slice(5);
        m.show[k] = !!src;
        m.logos[k] = src;
      } else if (image === 'hero') m.hero = src;
      else m.background = src;
      api.render();
    }
    q('directClear').onclick = () =>
      assign({ ...selected, model: api.model() }, '');
    q('directFile').onchange = (e) => {
      const file = e.target.files[0],
        dest = upload;
      if (file) api.track(api.imageFile(file).then((src) => assign(dest, src)));
    };
    pages.addEventListener(
      'click',
      (e) => {
        if (!api.busy() && e.target.closest('.banner-page')) {
          e.stopImmediatePropagation();
          select(e.target);
        }
      },
      true,
    );
    pages.addEventListener(
      'keydown',
      (e) => {
        if (
          ['Enter', ' '].includes(e.key) &&
          e.target.closest('[data-edit-id]')
        ) {
          e.preventDefault();
          e.stopImmediatePropagation();
          select(e.target);
        }
      },
      true,
    );
    document.addEventListener('keydown', (e) => {
      if (
        !api.workspace.hidden &&
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === 'a' &&
        !e.target.closest('input,textarea,select,dialog,[contenteditable]')
      ) {
        e.preventDefault();
        selectAll();
      }
    });
  }
  return { mount, decorate, prepare, refresh, istanbul };
})();
