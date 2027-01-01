// Standalone generator runs offline. Keep the workbook layout aligned with floating-tour-template.ts.
globalThis.CharterExport = (() => {
  const columns = [
    'hotel_name',
    'loc',
    'room',
    'service',
    'DBL',
    'SGL',
    'CHD W BED',
    'child no bed',
    'infant',
    'flight per person',
    'flight child w bed',
    'EXTRA',
    'commission',
  ];
  const xml = (value) =>
    String(value).replace(
      /[&<>]/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c],
    );
  function row(values, n) {
    return `<row r="${n}" ht="28" customHeight="1">${values.map((v, i) => `<c r="${String.fromCharCode(65 + i)}${n}" s="${n === 1 ? 1 : 2}" t="inlineStr"><is><t>${xml(v ?? '')}</t></is></c>`).join('')}</row>`;
  }
  function workbook(groups, cards = {}, unit, details = {}) {
    const { rows, merges } = table(groups, cards, unit);
    const sheet = (data, extra = '', rtl = true) =>
      `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0" rightToLeft="${rtl ? 1 : 0}"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="14" width="23" customWidth="1"/></cols><sheetData>${data}</sheetData>${extra}</worksheet>`;

    const files = {
      '[Content_Types].xml':
        '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
      '_rels/.rels':
        '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
      'xl/workbook.xml':
        '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="قیمت تور" sheetId="1" r:id="rId1"/><sheet name="راهنما" sheetId="2" r:id="rId2"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels':
        '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
      'xl/styles.xml':
        '<?xml version="1.0"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Tahoma"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Tahoma"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF163B70"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf></cellXfs></styleSheet>',

      'xl/worksheets/sheet1.xml': sheet(
        row(columns, 1) + rows.join('') + footer(details, rows.length + 4),
        merges.length
          ? '<mergeCells count="' +
              merges.length +
              '">' +
              merges.join('') +
              '</mergeCells>'
          : '',
        false,
      ).replace(
        'min="1" max="14" width="23"',
        'min="1" max="1" width="45" customWidth="1"/><col min="2" max="13" width="26"',
      ),
      'xl/worksheets/sheet2.xml': sheet(
        guide.map((text, i) => row([text], i + 1)).join(''),
      ).replace('max="14" width="23"', 'max="1" width="140"'),
    };
    return fflate.zipSync(
      Object.fromEntries(
        Object.entries(files).map(([key, value]) => [
          key,
          fflate.strToU8(value),
        ]),
      ),
    );
  }
  const guide = [
    'نام برگه قیمت تور و عنوان ستون‌ها را تغییر ندهید.',

    'نام هتل‌ها را به ترتیب اقامت در ستون hotel_name با / یا Alt+Enter جدا کنید.',
    'قیمت کل ترکیب را یک‌بار در همان ردیف وارد کنید. نوع اتاق و خدمات این ردیف برای همهٔ اقامت‌ها استفاده می‌شود.',
    'برای اتاق یا خدمات متفاوت، هر هتل را در یک ردیف بنویسید و سلول‌های قیمت مشترک را ادغام کنید.',
    'تاریخ حرکت از بلیت نوبت چارتر خوانده می‌شود؛ ستون departure_date در فایل قدیمی نادیده گرفته می‌شود.',
    'مبلغ بدون واحد، تومان است. برای ارز از EUR یا USD یا TRY و برای ریال از IRR استفاده کنید.',
    'نمونه مبلغ چندارزی: 300 EUR + 5000000 IRR. گروه بدون قیمت را خالی بگذارید.',
    'قیمت پرواز در ستون flight per person طبق قواعد واردکننده به قیمت اقامت اضافه می‌شود؛ قیمت نهاییِ شامل پرواز را با ستون پرواز خالی وارد کنید.',
    'کمیسیون در ستون commission جدا از قیمت فروش ثبت می‌شود.',
    'ثبت نهایی فقط پس از بررسی پیش‌نمایش انجام می‌شود.',
  ];

  function money(price, unit) {
    if (price?.parts)
      return price.parts
        .map((p) => money({ value: p.amount, unit: p.currencyCode }))
        .join(' + ');
    const raw = String(price?.value ?? '').trim();
    if (/^(?:—|-|n\/?a)?$/i.test(raw)) return '';
    const currency = price.unit || price.currency || unit || 'تومان';
    const value = raw
      .replace(/[۰-۹]/g, (c) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c))
      .replace(/[,٬]/g, '')
      .replace(/٫/g, '.');
    if (!/^\d+(?:\.\d{1,4})?$/.test(value)) {
      return money({ parts: CharterPackageInput.money({ value }) });
    }
    const code =
      {
        '€': 'EUR',
        $: 'USD',
        '₺': 'TRY',
        '﷼': 'IRR',
        ریال: 'IRR',
        تومان: 'IRT',
        دلار: 'USD',
        یورو: 'EUR',
      }[currency] || currency;
    if (!['USD', 'EUR', 'TRY', 'IRR', 'IRT'].includes(code))
      throw Error('واحد نرخ در قالب چارتری پشتیبانی نمی‌شود.');
    const [whole, fraction] = value.split('.');
    const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (fraction ? '.' + fraction : '');
    return code === 'IRT' ? grouped : grouped + ' ' + ({ USD: '$', EUR: '€' }[code] || code);
  }
  function table(groups, cards, unit) {
    const rows = [],
      merges = [];
    for (const { hotels, prices } of groups) {
      const first = rows.length + 2;
      const rate = (k) => money(prices[k], unit);
      const adult = money(cards.adult);
      const child = money(cards.childFlight);
      const amounts = [
        rate('double'),
        rate('single'),
        rate('child'),
        rate('small') || money(cards.small || cards.childNoBed),
        rate('infant') || money(cards.infant),
        adult,
        child,
        rate('extra'),
        money(cards.commission),
      ];
      if (!hotels.length || (!amounts.slice(0, 5).some(Boolean) && !amounts[7]))
        throw Error('قیمت هتل را وارد کنید.');
      for (const h of hotels) {
        if (!h.hotel?.trim()) throw Error('نام هتل را وارد کنید.');
        rows.push(
          row(
            [
              h.hotel,
              h.city,
              h.room,
              [h.stars, h.service].filter(Boolean).join(' · '),
              ...(rows.length + 2 === first ? amounts : []),
            ],
            rows.length + 2,
          ),
        );
      }
      if (hotels.length > 1)
        amounts.forEach((value, i) => {
          const col = String.fromCharCode(69 + i);
          if (value)
            merges.push(
              '<mergeCell ref="' +
                col +
                first +
                ':' +
                col +
                (rows.length + 1) +
                '"/>',
            );
        });
    }
    if (!rows.length || rows.length > 2000)
      throw Error('تعداد ردیف‌های اکسل معتبر نیست.');
    return { rows, merges };
  }
  function footer(details, first) {
    const instant = (value) => {
      const date = new Date(value || '');
      return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('fa-IR', {
        timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
      }).format(date);
    };
    const startDate = new Date((details.startsOn || '') + 'T12:00:00Z');
    const start = !Number.isNaN(startDate.getTime()) ? new Intl.DateTimeFormat('fa-IR', {
      timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(startDate) : '—';
    return [
      ['تاریخ و ساعت حرکت', instant(details.outboundAt)],
      ['تاریخ و ساعت برگشت', instant(details.returningAt)],
      ['تاریخ شروع پکیج و تعداد شب', start + ' · ' + (details.nights || '—') + ' شب'],
    ].map(([label, value], i) => row(['', label, value], first + i)).join('');
  }
  function save(groups, cards, unit, details, blobOnly=false) {
    const blob = new Blob([workbook(groups, cards, unit, details)], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    if (blobOnly) return blob;
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'charter-package.xlsx';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }
  function banner(model, data, cards) {
    const linked = data?.saleTableOnly && model.sourceId === data.sourceId;
    const groups = model.hotels.map((h) => {
      const source =
        linked && /^sale-\d+$/.test(h.id)
          ? data.groups[Number(h.id.slice(5))]
          : null;
      const hotels = structuredClone(source?.hotels || [{}]);
      if (h.name !== hotels.map((x) => x.hotel).join(' / ')) {
        const names = h.name.split(' / ');
        if (names.length !== hotels.length)
          throw Error('تعداد هتل‌های ترکیب را بررسی کنید.');
        hotels.forEach((x, i) => (x.hotel = names[i]));
      }
      if (
        h.service !==
        hotels
          .map((x) => [x.room, x.service].filter(Boolean).join(' · '))
          .join(' / ')
      ) {
        const services = (h.service || '').split(' / ');
        if (services.length !== hotels.length)
          throw Error('خدمات هر هتل را جدا وارد کنید.');
        hotels.forEach((x, i) => {
          const parts = services[i].split(' · ');
          x.service = parts.pop();
          x.room = parts.join(' · ');
        });
      }
      const key = (source && data.bannerPriceKey) || 'double';
      return {
        hotels,
        prices: {
          ...source?.prices,
          [key]: h.price?.parts ? h.price : { value: h.price, unit: h.unit },
        },
      };
    });
    save(groups, linked ? cards : {}, undefined, linked ? data.exportDetails : { startsOn: '', nights: '', outboundAt: '', returningAt: '' });
  }
  return { workbook, save, banner };
})();
