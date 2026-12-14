/* Canonical charter sale workbook. All amounts use exact decimal units. */
(function (root) {
  'use strict';
  const unavailable = (value) =>
    /^(?:null|n\/?a|—|-)?$/i.test(String(value ?? '').trim());
  const decimal = (n) => {
    const fraction = String(n % 10000n)
      .padStart(4, '0')
      .replace(/0+$/, '');
    return String(n / 10000n) + (fraction ? '.' + fraction : '');
  };
  function money(cell) {
    if (cell?.missing) throw Error('نتیجهٔ فرمول در اکسل ذخیره نشده است.');
    if (!cell || unavailable(cell.value) || cell.error) return [];
    const result = new Map();
    const raw = String(cell.value)
      .replace(/[۰-۹]/g, (c) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c))
      .replace(/[٠-٩]/g, (c) => '٠١٢٣٤٥٦٧٨٩'.indexOf(c))
      .replace(/[,،٬\s]/g, '')
      .replace(/٫/g, '.');
    for (const part of raw.split('+')) {
      const format = (cell.format || '').replace(/\[\$([^\]\-]*)(?:-[^\]]*)?\]/g, '$1');
      const explicit = /USD|EUR|TRY|IRR|IRT|دلار|یورو|لیر|تومان|ریال|[$€₺﷼]/i.test(part);
      const hints = part + ' ' + (explicit ? '' : format);
      const found = [
        /USD|دلار|\$/i.test(hints) && 'USD',
        /EUR|یورو|€/i.test(hints) && 'EUR',
        /TRY|لیر|₺/i.test(hints) && 'TRY',
      ].filter(Boolean);
      if (found.length > 1) throw Error('ارز قیمت در اکسل مبهم است.');
      const currencyCode = found[0] || 'IRR';
      const value = part.replace(
        /USD|EUR|TRY|IRR|IRT|دلار|یورو|لیر|تومان|ریال|[$€₺﷼]/gi,
        '',
      );
      if (!/^\d{1,20}(?:\.\d{1,4})?$/.test(value))
        throw Error('مبلغ قیمت معتبر نیست.');
      const [whole, fraction = ''] = value.split('.');
      const units = BigInt(whole) * 10000n + BigInt(fraction.padEnd(4, '0'));
      const factor =
        currencyCode === 'IRR' && !/IRR|ریال|﷼/i.test(hints) ? 10n : 1n;
      result.set(
        currencyCode,
        (result.get(currencyCode) || 0n) + units * factor,
      );
    }
    return [...result].map(([currencyCode, n]) => ({
      currencyCode,
      amount: decimal(n),
    }));
  }
  function add(...arrays) {
    const sums = new Map();
    for (const part of arrays.flat()) {
      const [whole, fraction = ''] = part.amount.split('.');
      sums.set(
        part.currencyCode,
        (sums.get(part.currencyCode) || 0n) +
          BigInt(whole) * 10000n +
          BigInt(fraction.padEnd(4, '0')),
      );
    }
    return [...sums].map(([currencyCode, n]) => ({
      currencyCode,
      amount: decimal(n),
    }));
  }
  function read(cells, headers, rows, headerRow, merges) {
    const normalized = (value) =>
      String(value).trim().toLowerCase().replace(/\s+/g, ' ');
    const names = headers.map((h) => normalized(h.label));
    if (!names.includes('hotel_name')) return null;
    const fields = new Map(headers.map((h) => [normalized(h.label), h.col]));
    const required = [
      'hotel_name',
      'room',
      'service',
      'dbl',
      'sgl',
      'chd w bed',
      'child no bed',
      'infant',
      'flight per person',
      'flight child w bed',
    ];
    if (
      required.some((key) => !fields.has(key)) ||
      new Set(names).size !== names.length
    )
      throw Error('ستون‌های قالب اکسل چارتر کامل و یکتا باشند.');
    const expanded = new Map(cells),
      occupied = new Set();
    for (const range of merges) {
      const match = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(range);
      if (!match || Number(match[2]) <= headerRow) continue;
      if (match[1] !== match[3])
        throw Error('ادغام افقی در جدول چارتر مجاز نیست.');
      const first = Number(match[2]),
        last = Number(match[4]);
      if (last - first > 500)
        throw Error('محدوده ادغام اکسل بیش از حد بزرگ است.');
      for (let n = first; n <= last; n++) {
        const ref = match[1] + n;
        if (
          occupied.has(ref) ||
          (n !== first && String(cells.get(ref)?.value ?? '').trim())
        )
          throw Error('محدوده ادغام سلول‌ها معتبر نیست.');
        occupied.add(ref);
        expanded.set(ref, cells.get(match[1] + first));
      }
    }
    const get = (key, n) => expanded.get(fields.get(key) + n);
    const groups = [],
      dates = new Set();
    const keys = [
      ['double', 'dbl'],
      ['single', 'sgl'],
      ['extra', 'extra'],
      ['child', 'chd w bed'],
      ['small', 'child no bed'],
      ['infant', 'infant'],
    ];
    for (const n of rows.filter((n) => n > headerRow)) {
      const hotel = String(get('hotel_name', n)?.value ?? '').trim();
      if (!hotel) continue;
      const date = String(get('departure_date', n)?.value ?? '').trim();
      if (date) dates.add(date);
      const adult = money(get('flight per person', n)),
        childFlight = money(get('flight child w bed', n));
      const child = childFlight.length ? childFlight : adult;
      const prices = {};
      for (const [key, column] of keys) {
        const base = money(get(column, n));
        if (!base.length) continue;
        const noFlight =
          String(get('add_flight_' + column, n)?.value ?? '').toLowerCase() ===
            'no' ||
          key === 'infant' ||
          (key === 'small' && base.every((p) => p.currencyCode === 'IRR'));
        prices[key] = {
          parts: add(
            base,
            noFlight ? [] : key === 'child' || key === 'small' ? child : adult,
          ),
        };
      }
      if (!Object.keys(prices).length) continue;
      if (
        new Set(
          Object.values(prices).flatMap((price) =>
            price.parts
              .filter((part) => part.currencyCode !== 'IRR')
              .map((part) => part.currencyCode),
          ),
        ).size > 1
      )
        throw Error('استفاده هم‌زمان از چند ارز خارجی در یک ردیف مجاز نیست.');
      groups.push({
        hotels: [
          {
            hotel,
            room: String(get('room', n)?.value ?? ''),
            service: String(get('service', n)?.value ?? ''),
            city: String(get('loc', n)?.value ?? ''),
            stars: '',
          },
        ],
        prices,
      });
    }
    if (!groups.length || groups.length > 500)
      throw Error('ردیف قیمت معتبر در اکسل چارتر یافت نشد.');
    if (dates.size > 1)
      throw Error('برای خروجی، فایل یک بازهٔ پرواز را انتخاب کنید.');
    const priceKeys = keys
      .map(([key]) => key)
      .filter((key) => groups.some((g) => g.prices[key]));
    const data = {
      groups,
      priceKeys,
      hasRoom: true,
      template: 'antalya-niyayesh',
      sheetName: 'قیمت تور',
      cards: {},
      date: [...dates][0] || '',
      duration: '',
      title: 'آنتالیا',
      notes: '',
      services: '',
      stays: '',
      adjustments: '',
      warnings: [],
      saleTableOnly: true,
      tableOutput: true,
      priceLabels: { small: 'کودک بدون تخت', infant: 'نوزاد' },
    };
    const commissions = rows
      .filter(
        (n) =>
          n > headerRow && String(get('hotel_name', n)?.value ?? '').trim(),
      )
      .map((n) => money(get('commission', n)));
    if (
      commissions.length &&
      new Set(commissions.map((x) => JSON.stringify(x))).size === 1 &&
      commissions[0].length === 1
    )
      data.cards.commission = {
        label: 'کمیسیون',
        value: commissions[0][0].amount,
        unit:
          commissions[0][0].currencyCode === 'IRR'
            ? '﷼'
            : commissions[0][0].currencyCode === 'EUR'
              ? '€'
              : '$',
      };
    return separate(data);
  }

  function separate(data) {
    const keys = data.priceKeys,
      cards = { ...data.cards };
    if (!cards.small && cards.childNoBed) cards.small = { ...cards.childNoBed };
    delete cards.childNoBed;
    const destinations = {
      double: 'adult',
      single: 'adult',
      extra: 'adult',
      child: 'childFlight',
      small: 'small',
      infant: 'infant',
    };
    const labels = {
      adult: 'نرخ پرواز',
      childFlight: 'پرواز کودک با تخت',
      small: 'کودک بدون تخت',
      infant: 'نوزاد',
    };
    const common = new Map();
    for (const key of keys) {
      if (key === 'small' && data.showNoBedInTable) continue;
      const prices = data.groups
        .filter((g) => g.prices[key]?.parts?.length)
        .map((g) => g.prices[key].parts);
      const values = prices.map((parts) =>
        parts.filter((p) => p.currencyCode === 'IRR').map((p) => p.amount).join('+') || '0',
      );
      if (!values.length) continue;
      const target = destinations[key];
      if (new Set(values).size > 1)
        throw Error(
          'نرخ ریالی هتل‌ها متفاوت است؛ برای این قالب یک گروه با نرخ پرواز یکسان انتخاب کنید.',
        );
      if (common.has(target) && common.get(target) !== values[0])
        throw Error('نرخ ریالی دبل و سینگل برای کادر پرواز یکسان نیست.');
      common.set(target, values[0]);
      if (values[0] !== '0')
        cards[target] = { label: labels[target], value: values[0], unit: '﷼' };
      if (key === 'infant' && values[0] === '0' && !cards.infant) {
        const [fare] = prices[0];
        if (fare && prices.every((parts) => parts.length === 1 && parts[0].currencyCode === fare.currencyCode && parts[0].amount === fare.amount)) {
          const unit = { IRR: '﷼', EUR: '€', USD: '$', TRY: '₺' }[fare.currencyCode] || fare.currencyCode;
          cards.infant = { label: labels.infant, value: fare.amount, unit };
        }
      }
    }
    if (common.get('childFlight') === '0' && common.get('adult') !== '0')
      cards.childFlight = { label: 'پرواز کودک با تخت', value: '0', unit: '﷼' };
    const separatedNoBed = new Set();
    if (data.showNoBedInTable && keys.includes('small')) {
      for (const group of data.groups) {
        const price = group.prices.small;
        const fare = price?.includedChildFlightIrr;
        if (!fare || !price.parts.some((part) => part.currencyCode !== 'IRR') ||
          !price.parts.some((part) => part.currencyCode === 'IRR' && part.amount === fare)) continue;
        cards.childFlight ??= { label: 'هزینه پرواز کودک', value: fare, unit: '﷼' };
        if (cards.childFlight.value === fare && ['﷼', 'ریال'].includes(cards.childFlight.unit)) {
          cards.childFlight = { ...cards.childFlight, label: 'هزینه پرواز کودک' };
          separatedNoBed.add(price);
        }
      }
    }
    if (!separatedNoBed.size && cards.childFlight?.value === cards.adult?.value)
      delete cards.childFlight;
    for (const card of Object.values(cards))
      if (card.unit === 'ریال') card.unit = '﷼';
    const groups = data.groups.map((group) => ({
      ...group,
      prices: Object.fromEntries(
        keys.map((key) => [
          key,
          {
            ...group.prices[key],
            parts: (group.prices[key]?.parts || []).filter(
              (p) => p.currencyCode !== 'IRR' || (key === 'small' && data.showNoBedInTable && !separatedNoBed.has(group.prices[key])),
            ),
          },
        ]),
      ),
    }));
    const priceKeys = keys.filter((key) =>
      groups.some((g) => g.prices[key]?.parts?.length),
    );
    if (!priceKeys.length)
      throw Error('قیمت ارزی برای جدول این قالب وجود ندارد.');
    return { ...data, groups, priceKeys, cards, tableOutput: true };
  }

  function kuala(data) {
    const cards = structuredClone(data.cards);
    const groups = structuredClone(data.groups);
    const amounts = (keys) => groups.flatMap((group) =>
      keys.map((key) => group.prices[key]?.parts).filter((parts) => parts?.length),
    );
    const mixedRial = (parts) => parts.some((p) => p.currencyCode !== 'IRR')
      ? parts.find((p) => p.currencyCode === 'IRR')
      : undefined;
    for (const [key, label, keys] of [
      ['adult', 'هزینه پرواز بزرگسال', ['double', 'single']],
      ['childFlight', 'هزینه پرواز کودک', ['child', 'small']],
    ]) {
      const fares = amounts(keys).map(mixedRial).filter(Boolean);
      const unique = new Set(fares.map((part) => part.amount));
      if (!cards[key] && unique.size === 1)
        cards[key] = { label, value: fares[0].amount, unit: 'ریال' };
      if (cards[key]?.unit !== 'ریال') continue;
      for (const group of groups) {
        for (const priceKey of keys) {
          const price = group.prices[priceKey];
          if (price && mixedRial(price.parts)?.amount === cards[key].value)
            price.parts = price.parts.filter((part) => part.currencyCode !== 'IRR');
        }
      }
    }
    const infant = amounts(['infant']);
    const fare = infant[0]?.[0];
    if (!cards.infant && fare && infant.every((parts) => parts.length === 1 && parts[0].currencyCode === fare.currencyCode && parts[0].amount === fare.amount)) {
      cards.infant = { label: 'نوزاد', value: fare.amount, unit: { IRR: 'ریال', EUR: '€', USD: '$', TRY: '₺' }[fare.currencyCode] || fare.currencyCode };
    }
    return { ...data, groups, cards, tableOutput: true };
  }
  root.CharterPackageInput = { read, money, separate, kuala };
})(globalThis);
