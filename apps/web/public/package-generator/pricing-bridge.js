'use strict';
// A deliberately small, sale-only boundary. No storage, requests or credentials.
window.PackagePricingBridge = {
  normalize(input) {
    const text = (value, max = 240) => {
      if (typeof value !== 'string' || value.length > max) throw Error('Invalid package text');
      return value;
    };
    if (!input || !Array.isArray(input.groups) || !input.groups.length || input.groups.length > 500) throw Error('Invalid hotel table');
    const compositionMode = input.version === 2;
    const excelMode = input.version === 3;
    const priceKeys = excelMode ? input.priceKeys : compositionMode ? ['double','single'] : ['double','single','child'];
    if(excelMode && (!Array.isArray(priceKeys) || !priceKeys.length || priceKeys.length > 6 || new Set(priceKeys).size !== priceKeys.length || priceKeys.some(key => !['double','single','extra','child','small','infant'].includes(key)))) throw Error('Invalid sale columns');
    const cards = {};
    const fields = input.priceFields ?? [];
    if (!Array.isArray(fields) || fields.length > 50) throw Error('Invalid footer prices');
    const keys = { adultFlight: 'adult', childFlight: 'childFlight', childNoBed: 'childNoBed', infantFlight: 'infant', business: 'business', commission: 'commission' };
    const seen = new Set();
    for (const field of fields) {
      const unsetNoBed = field?.kind === 'childNoBed' && field.amount === '';
      if (!field || typeof field.amount !== 'string' || typeof field.currencyCode !== 'string' || !['fixed', 'percent'].includes(field.mode) || (!unsetNoBed && !/^(0|[1-9]\d{0,19})(\.\d{1,2})?$/.test(field.amount)) || !/^[A-Z]{3}$/.test(field.currencyCode) || (field.mode !== 'percent' && field.currencyCode === 'IRR' && /\./.test(field.amount))) throw Error('Invalid footer price');
      if (field.mode === 'percent' && (field.kind !== 'commission' || Number(field.amount) > 100)) throw Error('Invalid footer percentage');
      const key = field.kind === 'custom' ? 'source_card_' + text(field.id,80) : Object.hasOwn(keys,field.kind) ? keys[field.kind] : '';
      if (!key || seen.has(key)) throw Error('Invalid footer field');
      seen.add(key);
      const label = text(field.title,120);
      if (unsetNoBed) continue;
      cards[key] = { label, value: field.amount, unit: field.mode === 'percent' ? '٪' : ({IRR:'ریال',EUR:'€',USD:'$'}[field.currencyCode] || field.currencyCode) };
    }
    const data = {
      sourceId: text(input.sourceId, 100), title: text(input.title), date: text(input.date, 1200), duration: text(input.duration),
      sheetName: 'قیمت منتشرشده پکیج', priceKeys, hasRoom: true, saleTableOnly: excelMode,
      tableOutput: ['antalya-niyayesh', 'kuala-niyayesh', 'kuala-singapore-niyayesh', 'kuala-penang-niyayesh', 'kuala-langkawi-niyayesh'].includes(input.template),
      bannerPriceKey: excelMode && priceKeys.includes(input.bannerPriceKey) ? input.bannerPriceKey : priceKeys[0],
      priceLabels: excelMode ? {small:'کودک بدون تخت',infant:'نوزاد'} : {},
      template: excelMode && input.template === 'combined' ? 'combined' : typeof input.template === 'string' && /^(?:antalya-niyayesh|kuala-niyayesh|kuala-singapore-niyayesh|kuala-penang-niyayesh|kuala-langkawi-niyayesh|antalya|kus|bodrum|istanbul-4|malaysia-(?:kuala|penang|langkawi|singapore)|thailand-(?:pattaya|phuket|bangkok-phuket))$/.test(input.template) ? input.template : '',
      showNoBedInTable: input.showNoBedInTable === true,
      airline: text(input.airline || '', 120),
      airlineLogo: typeof input.airlineLogo === 'string' && input.airlineLogo.length <= 6700000 &&
        /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(input.airlineLogo) ? input.airlineLogo : '',
      exportDetails: Object.fromEntries(['outboundAt','returningAt','startsOn','nights'].map(key => [key,text(input.exportDetails?.[key] || '',100)])), cards, publishedFooterFields: true, notes: text(input.notes || '',10000), stays: '', adjustments: text(input.adjustments || '',2500), services: text(input.services || '',2000), warnings: [],
      groups: input.groups.map(group => {
        if (!Array.isArray(group.hotels) || (excelMode ? !group.hotels.length || group.hotels.length > 10 : group.hotels.length !== 1)) throw Error('Invalid hotel');
        return {
          hotels: group.hotels.map(hotel => ({hotel:text(hotel.hotel).trim().replace(/\bde\s+luxe\b/gi,'DELUXE').toUpperCase(), ...(['CHRISTMAS','HALLOWEEN'].includes(hotel.eventKind)?{eventKind:hotel.eventKind}:{}), room:text(hotel.room,1000), service:text(hotel.service), city:text(hotel.city || ''), stars:text(hotel.stars || '',16)})),
          prices: Object.fromEntries(priceKeys.map(key => {
            const price = group.prices?.[key];
            const parts = price?.parts;
            if(excelMode && (parts === undefined || Array.isArray(parts) && !parts.length)) return [key,{value:'',currency:'',parts:[]}];
            if(compositionMode && parts === undefined) return [key,{value:'',currency:'',parts:[]}];
            if (!Array.isArray(parts) || !parts.length || parts.length > 50) throw Error('Invalid sale price');
            const validated = parts.map(part => {
              if (!(excelMode ? /^(0|[1-9]\d{0,23})(\.\d{1,4})?$/ : /^(0|[1-9]\d{0,23})(\.\d{1,2})?$/).test(part.amount) || !/^[A-Z]{3}$/.test(part.currencyCode) || (!excelMode && part.currencyCode === 'IRR' && /\./.test(part.amount))) throw Error('Invalid sale currency');
              return {amount:part.amount,currencyCode:part.currencyCode};
            });
            const nonZero = validated.filter(part => /[1-9]/.test(part.amount));
            if (new Set(nonZero.filter(part => part.currencyCode !== 'IRR').map(part => part.currencyCode)).size > 1)
              throw Error('برای هر نرخ بنر فقط یک ارز خارجی مجاز است.');
            const includedChildFlightIrr = price?.includedChildFlightIrr;
            const separateChildFlight = key === 'small' &&
              typeof includedChildFlightIrr === 'string' && /^[1-9]\d{0,19}$/.test(includedChildFlightIrr);
            return [key, {
              value:'published', currency:'ISO', parts:nonZero.length ? nonZero : validated.slice(0,1),
              ...(separateChildFlight ? { includedChildFlightIrr } : {}),
            }];
          })),
        };
      }),
    };
    if (['kuala-singapore-niyayesh', 'kuala-penang-niyayesh', 'kuala-langkawi-niyayesh'].includes(data.template) && data.groups.some((group) => group.hotels.length !== 2)) throw Error('Invalid combined hotel pair');
    if (data.template.startsWith('kuala-') && window.CharterPackageInput)
      return window.CharterPackageInput.kuala(data);
    return data.template === 'antalya-niyayesh' && window.CharterPackageInput ? window.CharterPackageInput.separate(data) : data;
  },
  bannerModel(data) {
    if (!data?.saleTableOnly) return null;
    const labels = {double:'دو تخته',single:'یک تخته',extra:'تخت اضافه',child:'کودک با تخت',small:'کودک بدون تخت',infant:'نوزاد'};
    return {
      sourceId: data.sourceId,
      fields: {city:data.title, offer:data.duration, date:data.date, tagline:labels[data.bannerPriceKey]+' · نرخ نفری', feature1:data.services},
      hotels: data.groups.map((group,index) => ({
        id:'sale-'+index, ...(group.hotels[0]?.eventKind?{eventKind:group.hotels[0].eventKind}:{}), name:group.hotels.map(h=>h.hotel).join(' / '),
        service:group.hotels.map(h=>[h.room,h.service].filter(Boolean).join(' · ')).join(' / '),
        price:{parts:structuredClone(group.prices[data.bannerPriceKey]?.parts || [])},unit:'ISO',stars:'',photo:'',dirty:true,
      })),
    };
  },
  bannerPrice(value) {
    return value.parts.map(part => {
      const [whole, fraction] = part.amount.split('.');
      const amount = whole.replace(/\B(?=(\d{3})+(?!\d))/g,',')+(fraction===undefined?'':'.'+fraction);
      return amount+' '+({IRR:'ریال',EUR:'€',USD:'$',TRY:'TRY'}[part.currencyCode] || part.currencyCode);
    }).join(' + ') || '—';
  },
  connect(apply, reject) {
    let sourceId = '';
    window.addEventListener('message', event => {
      if (event.origin !== window.location.origin || event.source !== window.parent || event.data?.type !== 'rubi-package-pricing') return;
      try {
        const data = this.normalize(event.data.data);
        if (data.sourceId === sourceId) return;
        apply(data);
        sourceId = data.sourceId;
      } catch (error) { sourceId = ''; console.error('Package pricing import failed', error); reject?.(error); }
    });
    window.addEventListener('load', () => {
      if (window.parent !== window) window.parent.postMessage({type:'rubi-package-pricing-ready'},window.location.origin);
    }, {once:true});
  },
};
