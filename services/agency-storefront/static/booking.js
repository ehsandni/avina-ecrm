import {
  api,
  icon,
  esc,
  el,
  run,
  live,
  waiting,
  day,
  money,
  rial,
  toman,
  fa,
  feedback,
  notice,
  digits,
  field,
  toBank,
  brand,
} from './ui.js';
const date = (value) => value.slice(0, 10);
const stamp = (value) =>
  day(value) + ' · <bdi>' + esc(value.slice(11, 16)) + '</bdi>';
const route = (p) => esc(p.from) + ' به ' + esc(p.to);
const option = (id, title) =>
  '<option value="' + esc(id) + '">' + esc(title) + '</option>';
const integer = (amount) => String(amount).replace(/\.0+$/, '');
function exact(value) {
  const [whole, fraction = ''] = String(value).split('.');
  const tail = fraction
    .replace(/0+$/, '')
    .replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);
  return fa(whole) + (tail ? '٫' + tail : '');
}
function roomPrice(room) {
  if (room.amount != null) return toman(integer(room.amount));
  return room.nativePrices
    .map((p) =>
      p.currencyCode === 'IRR'
        ? rial(p.amount)
        : exact(p.amount) + ' ' + p.currencyCode,
    )
    .join(' + ');
}
function currentRoom(r) {
  const sums = r.nativePrices?.filter((p) => p.currencyCode !== 'IRR') || [];
  if (!sums.length) return '';
  const shown = r.nativePrices
    .map((p) =>
      p.currencyCode === 'IRR'
        ? rial(p.amount)
        : '<bdi>' + esc(exact(p.amount)) + ' ' + esc(p.currencyCode) + '</bdi>',
    )
    .join(' + ');
  return '<small class="room-original">' + shown + '</small>';
}
function exchangeDetails(exchange) {
  if (!exchange) return '';
  const row = (part) => `<div class="exchange-row">
    <strong><bdi>${esc(exact(part.amount))} ${esc(part.currencyCode)}</bdi></strong>
    <div>نرخ فروش هر واحد ${esc(exact(part.rate))} ریال</div>
    <div>معادل ${rial(part.rial)}</div></div>`;
  return `<section class="exchange" aria-label="تبدیل ارز">
    <strong>نرخ تبدیل ارز</strong>
    ${exchange.parts.map(row).join('')}
    ${exchange.nativeRial === '0' ? '' : '<div>بخش ریالی سفر ' + rial(exchange.nativeRial) + '</div>'}
    <small>با شروع پرداخت، این نرخ برای همین سفارش ثابت می‌ماند.</small>
    </section>`;
}
const empty = (message) =>
  '<div class="panel box empty">' +
  icon('ticket', 32) +
  '<p>' +
  esc(message) +
  '</p></div>';
const ages = { ADT: 'بزرگسال', CHD: 'کودک', INF: 'نوزاد' };
function occupants(r) {
  const names = r.children.map((b) =>
    b.maxExclusive <= 2
      ? 'نوزاد'
      : 'کودک ' + fa(b.min) + ' تا زیر ' + fa(b.maxExclusive) + ' سال',
  );
  return [r.adults ? fa(r.adults) + ' بزرگسال' : '', ...names]
    .filter(Boolean)
    .join('، ');
}
function steps(at) {
  return (
    '<ol class="steps">' +
    ['سفر', 'ترکیب مسافران', 'اطلاعات و پرداخت']
      .map(
        (title, i) =>
          `<li class="${at === i ? 'here' : at > i ? 'done' : ''}"><span>${at > i ? icon('check', 16) : fa(i + 1)}</span>${title}</li>`,
      )
      .join('') +
    '</ol>'
  );
}
function leg(plane, info) {
  return `<div class="leg"><b>${esc(info)}</b><span>${stamp(plane.departure)}</span><small>${esc(plane.carrier)} · <bdi>${esc(plane.number)}</bdi></small></div>`;
}
function docs(i, dob, category, intl) {
  const req = intl ? 'required' : '';
  const latin = 'dir="ltr" maxlength="90" autocomplete="off" ' + req;
  return `<fieldset class="traveler"><legend>مسافر ${fa(i + 1)} · ${ages[category]} · <bdi>${esc(dob)}</bdi></legend>
 <div class="grid">
  ${field('نام', 'firstName', 'required maxlength="90" autocomplete="off"')}
  ${field('نام خانوادگی', 'lastName', 'required maxlength="90" autocomplete="off"')}
  <label>جنسیت<select name="gender" required>${option('', 'انتخاب کنید') + option('F', 'زن') + option('M', 'مرد')}</select></label>
  ${field('ملیت (کد سه‌حرفی)', 'nationalityCode', 'required dir="ltr" maxlength="3"', 'IRN')}
  ${field('کد ملی' + (intl ? ' (اختیاری)' : ''), 'nationalId', 'dir="ltr" inputmode="numeric" minlength="10" maxlength="10" autocomplete="off" ' + (intl ? '' : 'required'))}
  ${
    intl
      ? field('نام روی گذرنامه', 'passportFirstName', latin) +
        field('نام خانوادگی روی گذرنامه', 'passportLastName', latin) +
        field(
          'شماره گذرنامه',
          'passportNumber',
          'required dir="ltr" autocomplete="off" minlength="4" maxlength="24"',
        ) +
        field(
          'انقضای گذرنامه (میلادی)',
          'passportExpiryDate',
          'type="date" required dir="ltr"',
        )
      : ''
  }
 </div></fieldset>`;
}
export async function book(root, me, open, signal) {
  const inventory = await api('catalog', undefined, signal);
  if (signal.aborted) return;
  if (!inventory.length) {
    root.innerHTML = empty(
      'در حال حاضر سفر قابل خریدی برای این شرکت منتشر نشده است.',
    );
    return;
  }
  let type = inventory.some((p) => p.kind === 'tour') ? 'tour' : 'ticket';
  let query = '',
    product,
    returnFlight,
    hotel,
    rooms = [],
    births = [],
    count = 1;
  const top = () => root.scrollIntoView({ block: 'start' });
  function list() {
    root.innerHTML =
      steps(0) +
      `<section class="panel box">
    <div class="filters"><div class="pair" role="group" aria-label="نوع سفر">
    ${['tour', 'ticket'].map((k) => `<button aria-pressed="${k === type}" data-kind="${k}">${k === 'tour' ? 'تور' : 'بلیت پرواز'}</button>`).join('')}</div>
    ${field('جست‌وجو', 'search', 'type="search" placeholder="مقصد، هتل یا شماره پرواز"', query)}
    ${field('از تاریخ', 'from', 'type="date" dir="ltr"')}</div>
    <div id="matches"></div></section>`;
    const results = el('#matches', root),
      search = el('[name=search]', root),
      start = el('[name=from]', root);
    for (const btn of root.querySelectorAll('[data-kind]'))
      btn.onclick = () => {
        type = btn.dataset.kind;
        query = '';
        list();
      };
    function filter() {
      query = search.value;
      const lower = digits(query.toLowerCase().trim());
      const found = inventory.filter(
        (p) =>
          p.kind === type &&
          (!start.value || date(p.outbound.departure) >= start.value) &&
          [
            p.title,
            p.from,
            p.to,
            p.outbound.number,
            ...(p.rooms || []).map((r) => r.hotel),
          ].some((v) => String(v).toLowerCase().includes(lower)),
      );
      results.innerHTML =
        found
          .map(
            (p, i) => `<article class="result">
    <div class="flight-icon">${icon(p.kind === 'tour' ? 'ticket' : 'plane')}</div>
    <div class="trip"><b>${route(p)}</b><small>${esc(p.title)}</small></div>
    <div><small>رفت</small>${stamp(p.outbound.departure)}</div>
    <div><small>${p.returning ? 'برگشت' : 'شماره پرواز'}</small>${p.returning ? stamp(p.returning.departure) : esc(p.outbound.number)}</div>
    <span class="badge">${fa(Math.min(p.outbound.capacity, p.returning?.capacity ?? p.outbound.capacity))} ظرفیت</span>
    <button class="outline" data-id="${i}">انتخاب ${icon('arrow', 17)}</button></article>`,
          )
          .join('') ||
        empty(
          type === 'tour'
            ? 'توری با این شرایط منتشر نشده است.'
            : 'پروازی با این شرایط پیدا نشد.',
        );
      for (const btn of results.querySelectorAll('[data-id]'))
        btn.onclick = () => {
          product = found[Number(btn.dataset.id)];
          returnFlight = null;
          rooms = [];
          count = 1;
          births = [];
          hotel = product.rooms?.[0]?.hotel;
          select();
          top();
        };
    }
    search.oninput = filter;
    start.oninput = filter;
    filter();
  }
  function summary() {
    const back = product.returning || returnFlight;
    return `<div class="panel journey"><div><h2>${route(product)}</h2><small>${esc(product.title)}</small></div>
  ${leg(product.outbound, 'رفت')}${back ? leg(back, 'برگشت') : ''}
  <button class="link" id="change">تغییر سفر</button></div>`;
  }
  function select() {
    root.innerHTML =
      steps(1) +
      summary() +
      `<form class="panel box stack" id="query">
    <div id="spec"></div>
    <div id="births"></div>${feedback}
    <div class="actions"><button class="primary" type="submit">استعلام قیمت و کمیسیون ${icon('arrow', 18)}</button></div></form>`;
    el('#change', root).onclick = list;
    const form = el('#query', root),
      spec = el('#spec', root);
    const isTour = product.kind === 'tour';
    function birthdays() {
      el('#births', root).innerHTML =
        '<h3>تاریخ تولد مسافران (میلادی)</h3><div class="grid">' +
        Array.from({ length: count }, (_, i) =>
          field(
            'مسافر ' + fa(i + 1),
            'birthDate',
            'type="date" required dir="ltr" max="' +
              new Date().toISOString().slice(0, 10) +
              '"',
            births[i] || '',
          ),
        ).join('') +
        '</div>';
      for (const [i, input] of [
        ...root.querySelectorAll('[name=birthDate]'),
      ].entries())
        input.oninput = () => {
          births[i] = input.value;
        };
    }
    function chooseRooms() {
      const offers = product.rooms.filter((r) => r.hotel === hotel);
      if (!rooms.length) rooms.push(offers[0]);
      let cursor = 0;
      spec.innerHTML = `<h2>هتل و اتاق‌ها</h2><div class="stack"><label>هتل<select class="hotel">${[...new Set(product.rooms.map((r) => r.hotel))].map((h) => option(h, h)).join('')}</select></label>
    ${rooms
      .map((r, i) => {
        const first = cursor + 1;
        cursor += r.adults + r.children.length;
        return `<div class="room"><label>اتاق ${fa(i + 1)} · مسافر ${fa(first)}${cursor > first ? ' تا ' + fa(cursor) : ''}
      <select class="choice" data-i="${i}">${offers.map((offer, n) => option(n, offer.room + ' · ' + occupants(offer) + ' · ' + roomPrice(offer))).join('')}</select>${currentRoom(r)}</label>
      ${rooms.length > 1 ? '<button class="link remove" type="button" data-i="' + i + '">حذف اتاق</button>' : ''}</div>`;
      })
      .join('')}
    <div><button id="add" type="button" class="outline" ${rooms.length >= 20 ? 'disabled' : ''}>${icon('plus', 17)} افزودن اتاق</button></div></div>`;
      el('.hotel', spec).value = hotel;
      el('.hotel', spec).onchange = (e) => {
        hotel = e.target.value;
        rooms = [];
        chooseRooms();
      };
      el('#add', spec).onclick = () => {
        rooms.push(offers[0]);
        chooseRooms();
      };
      for (const item of spec.querySelectorAll('.choice')) {
        const i = Number(item.dataset.i);
        item.value = String(offers.indexOf(rooms[i]));
        item.onchange = () => {
          rooms[i] = offers[Number(item.value)];
          chooseRooms();
        };
      }
      for (const item of spec.querySelectorAll('.remove'))
        item.onclick = () => {
          rooms.splice(Number(item.dataset.i), 1);
          chooseRooms();
        };
      count = cursor;
      const missing = [
        ...new Set(rooms.flatMap((room) => room.missingRates || [])),
      ];
      const blocked = missing.length > 0;
      el('[type=submit]', form).disabled = blocked;
      if (blocked) {
        const note = document.createElement('p');
        note.className = 'feedback';
        note.setAttribute('role', 'status');
        note.textContent =
          'نرخ فروش معتبر برای ' +
          missing.join('، ') +
          ' ثبت نشده است. خرید این ترکیب تا ثبت نرخ امکان‌پذیر نیست.';
        spec.append(note);
        el('#births', root).replaceChildren();
      } else birthdays();
    }
    if (isTour) chooseRooms();
    else {
      const first = product.outbound;
      const options = inventory.filter(
        (p) =>
          p.kind === 'ticket' &&
          p.outbound.from === first.to &&
          p.outbound.to === first.from &&
          p.outbound.departure > first.arrival &&
          (product.returns.includes(p.outbound.id) ||
            (product.oneWay && p.oneWay)),
      );
      spec.innerHTML = `<div class="grid two"><label>برگشت<select name="return" ${product.oneWay ? '' : 'required'}>${
        option('', product.oneWay ? 'یک‌طرفه' : 'پرواز برگشت را انتخاب کنید') +
        options
          .map((p) =>
            option(
              p.id,
              day(p.outbound.departure) +
                ' · ' +
                p.title +
                ' · ' +
                p.outbound.departure.slice(11, 16),
            ),
          )
          .join('')
      }</select></label>
     <label>تعداد مسافر<select name="count">${Array.from({ length: 30 }, (_, i) => option(i + 1, fa(i + 1) + ' نفر')).join('')}</select></label></div>`;
      form.elements.namedItem('count').value = String(count);
      form.elements.namedItem('count').onchange = (e) => {
        count = Number(e.target.value);
        birthdays();
      };
      const back = form.elements.namedItem('return');
      back.value = returnFlight?.id || '';
      back.onchange = () => {
        returnFlight = options.find((p) => p.id === back.value);
        select();
      };
      birthdays();
    }
    form.onsubmit = (e) => {
      e.preventDefault();
      const selection = {
        productIds: [product.id, ...(returnFlight ? [returnFlight.id] : [])],
        birthDates: new FormData(form).getAll('birthDate'),
      };
      let cursor = 0;
      if (isTour)
        selection.rooms = rooms.map((r) => ({
          publicationId: r.publicationId,
          roomCode: r.roomCode,
          passengerIndexes: Array.from(
            { length: r.adults + r.children.length },
            () => cursor++,
          ),
        }));
      run(
        el('[type=submit]', form),
        async () => {
          if (count > 30)
            throw new Error('برای هر قرارداد حداکثر ۳۰ مسافر انتخاب کنید.');
          const quote = await api('quote', selection, signal);
          if (!signal.aborted) {
            pay(selection, quote);
            top();
          }
        },
        root,
      );
    };
  }
  function pay(selection, quote) {
    const sufficient = BigInt(me.wallet.balance) >= BigInt(quote.net);
    root.innerHTML =
      steps(2) +
      summary() +
      `<form id="pay" autocomplete="off" class="checkout">
   <div class="panel box stack"><div class="bar"><h2>مشخصات مسافران</h2><button class="link" id="edit" type="button">ویرایش ترکیب</button></div>
    ${rooms.length ? '<p>' + esc(hotel) + ' · ' + fa(rooms.length) + ' اتاق</p>' : ''}
    ${quote.passengers.map((p, i) => docs(i, selection.birthDates[i], p.category, quote.international)).join('')}
    <h3>مشخصات قرارداد</h3>
    ${field('نشانی آژانس', 'address', 'required minlength="3" maxlength="450"') + field('کد پستی', 'postalCode', 'dir="ltr" inputmode="numeric" minlength="10" maxlength="10" required')}
    </div>
   <aside class="panel box stack invoice"><h2>صورت‌حساب</h2>
    ${exchangeDetails(quote.exchange)}
    <div class="line"><span>مبلغ سفر</span>${toman(quote.gross)}</div>
    <details><summary>کمیسیون آژانس <strong>${toman(quote.commission)}</strong></summary>
    ${quote.passengers.map((p, i) => `<small class="line">مسافر ${fa(i + 1)} · ${ages[p.category]}<span>${toman(p.commission)}</span></small>`).join('')}</details>
    <div class="net"><span>قابل پرداخت</span><div>${money(quote.net)}</div></div>
    <h3>روش پرداخت</h3>
    <label class="choice-line"><input type="radio" name="payment" value="WALLET" ${sufficient ? 'checked' : 'disabled'} required>
      <span>پرداخت از اعتبار<small>${toman(me.wallet.balance)} · ${esc(brand)}</small></span></label>
    <label class="choice-line"><input type="radio" name="payment" value="DIRECT" ${live ? (!sufficient ? 'checked' : '') : 'disabled'} required>
      <span>پرداخت مستقیم<small>${live ? 'تمام مبلغ از درگاه بانکی' : waiting}</small></span></label>
    ${sufficient ? '' : '<p>اعتبار این شرکت کافی نیست.</p><button class="link" type="button" id="charge">مشاهدهٔ کیف پول</button>'}
    ${feedback}<button class="primary" type="submit" ${live || sufficient ? '' : 'disabled'}>${sufficient ? 'پرداخت و ثبت قرارداد' : 'ادامه به درگاه'}</button>
   </aside></form>`;
    const f = el('#pay', root),
      submit = el('[type=submit]', f);
    el('#change', root).onclick = list;
    el('#edit', root).onclick = select;
    if (!sufficient) el('#charge', root).onclick = () => open('wallet');
    for (const b of f.querySelectorAll('[name=payment]'))
      b.onchange = () =>
        (submit.textContent =
          b.value === 'WALLET' ? 'پرداخت و ثبت قرارداد' : 'ادامه به درگاه');
    let key = crypto.randomUUID(),
      last = '';
    f.onsubmit = (e) => {
      e.preventDefault();
      const people = [...f.querySelectorAll('fieldset')].map((fs, i) => {
        const p = { birthDate: selection.birthDates[i] };
        for (const field of fs.querySelectorAll('input,select')) {
          let v = field.value.trim();
          if (
            ['nationalityCode', 'passportNumber', 'nationalId'].includes(
              field.name,
            )
          )
            v = digits(v).toUpperCase();
          if (v) p[field.name] = v;
        }
        return p;
      });
      const purchase = {
        quoteId: quote.quoteId,
        selection,
        people,
        address: f.elements.address.value.trim(),
        postalCode: digits(f.elements.postalCode.value.trim()),
        payment: f.elements.payment.value,
      };
      const serialized = JSON.stringify(purchase);
      if (serialized !== last) {
        key = crypto.randomUUID();
        last = serialized;
      }
      run(
        submit,
        async () => {
          const result = await api('purchase', { ...purchase, key });
          if (result.bankToken) {
            toBank(result.bankToken);
            return;
          }
          if (!result.paid)
            throw new Error(
              'نتیجه پرداخت قطعی نیست. سوابق خرید را بررسی کنید.',
            );
          root.innerHTML = `<div class="panel box final">${icon('check', 42)}<h2>قرارداد ${esc(result.contract.contractNumber)} ثبت شد</h2><p>${toman(result.amount)} از کیف پول ${esc(brand)} پرداخت شد.</p><button class="primary">مشاهدهٔ سوابق</button></div>`;
          el('.final button', root).onclick = () => open('history');
          el('#balance b').textContent = toman(
            BigInt(me.wallet.balance) - BigInt(result.amount),
          );
          me.wallet.balance = String(
            BigInt(me.wallet.balance) - BigInt(result.amount),
          );
          top();
        },
        root,
      );
    };
  }
  list();
}
