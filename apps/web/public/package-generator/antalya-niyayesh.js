/* Two Antalya layouts from the supplied agency artworks. The crop boxes exclude variable content entirely. */
(function () {
  'use strict';
  const { dateSlot, nightsAndDays, cardMoney, roundedCardMoney, crops, money, legs, captureServices } = window.PackagePosterArtwork;
  const pairedTemplates = ['antalya-niyayesh', 'antalya-jahan'];
  function fareText(card, label) {
    if (unavailable(card?.value)) return '';
    const { value, unit } = roundedCardMoney(card);
    return esc(label) + ' <b><bdi dir="ltr">' + esc(value) + '</bdi></b> ' + esc(unit);
  }

  // Resort areas advertised by the hotels, used only for missing Antalya districts.
  const resortAreas = [
    [/^cender(?: hotel)?$/, 'Işıklar'],
    [/^(?:aydinbey queens palace|ic hotels santai family resort|(?:the )?land of legends kingdom)(?: |$)/, 'Belek'],
    [/^(?:concorde de ?luxe resort|miracle resort hotel|nirvana cosmopolitan|delphin imperial)(?: |$)/, 'Lara'],
  ];
  function hotelArea(hotel) {
    const city = String(hotel.city || '').trim();
    if (/^(?:kundu|کوندو)$/iu.test(city)) return 'Lara';
    if (!/^(?:[-–—]|antalya|[اآ]نتالیا)?$/iu.test(city)) return city;
    const name = String(hotel.hotel || '').toLowerCase().normalize('NFD')
      .replace(/\p{M}/gu, '').replace(/ı/g, 'i').replace(/['’`]/g, '').replace(/[^a-z]+/g, ' ').trim();
    return resortAreas.find(([pattern]) => pattern.test(name))?.[1] || city;
  }

  const common = {
    hotelArea,
    title: 'آنتالیا',
    externalImage: true,
    minFont: 9,
    fixedCardSlots: true,
    charterFooter: true,
    pairedTemplates,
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
    width: 1000, height: 1500, rows: 32, minRows: 0, maxRows: 50, dynamicRows: true,
    color: '#062b60', font: 16,
    body: [51, 238, 892, 1055],
    headerBox: [51, 194, 892, 44],
    date: [515, 128, 120, 45],
    durationBox: [384, 132, 125, 33],
    titleBox: [536, 40, 134, 64],
    servicesBox: [51, 1298, 892, 23],
    servicesFrame: true,
    columns: [32.6, 8, 26.7, 10.6, 11, 11.1],
    referenceColumns: ['hotel', 'service', 'room', 'double', 'single', 'child'],
    columnFonts: {hotel: 15, service: 14, room: 14},
  };
  const jahan = {
    ...common,
    label: 'آنتالیا · جهان باستان · چارتر',
    style: 'antalya-jahan',
    currencyPrefix: true,
    image: 'assets/antalya-jahan-paired-reference.png',
    width: 1072, height: 1401, artworkHeight: 1467, rows: 32, minRows: 31, maxRows: 32,
    color: '#071c45', font: 18,
    body: [151, 248, 895, 669],
    headerBox: [151, 215, 895, 33],
    durationBox: [161, 974, 201, 57],
    date: [183, 162, 170, 43],
    titleBox: [395, 4, 348, 141],
    servicesBox: [550, 1162, 427, 88],
    columns: [29.9, 13, 14, 14.1, 15, 14],
    referenceColumns: ['hotel', 'city', 'service', 'double', 'single', 'child'],
    columnFonts: {hotel: 18, service: 17, city: 17},
  };

  const nMoney = { commission: [112, 1363, 104, 39], adult: [315, 1358, 138, 45], small: [808, 1351, 139, 53] };
  const nSchedule = [477, 1328, 226, 73];
  const nChildCard = [734, 1324, 227, 82];
  // The reference artwork uses the same baby face for both child fares.
  niyayesh.childBedHeader = () => place('poster-child-bed', [928, 201, 30, 31],
    '<svg aria-hidden="true" width="30" height="31" viewBox="0 0 32 32" fill="#fff" stroke="#119ca7" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<rect width="32" height="32" stroke="none"/>' +
    '<path d="M2 5v22m28 0v-6H2m14 0v-9h8a6 6 0 0 1 6 6v3"/>' +
    '<circle cx="9" cy="13" r="5"/><path d="M8 8q0-4 3-3M7 12h.1M11 12h.1M8 15q1 1 2 0"/>' +
    '</svg>');
  const nInstagram = [51, 1425, 166, 62];
  niyayesh.artworkLayers = ({ data, title, edits, header, airlineBox }) => crops(niyayesh, [
    niyayesh.body, niyayesh.date, niyayesh.durationBox,
    [111, 1361, 105, 43], [319, 1358, 125, 44], nChildCard, nSchedule,
    ...(header ? [niyayesh.headerBox] : []), ...(airlineBox ? [airlineBox] : []),
    ...(data ? [niyayesh.servicesBox, nInstagram] : []),
    ...(title ? [niyayesh.titleBox] : []), ...edits.filter(Array.isArray),
  ]);
  niyayesh.captureServices = captureServices;
  niyayesh.footer = (cards, date, schedule) => {
    const [out, back] = legs(date, schedule);
    const lines = [
      ['رفت', out], ['برگشت', back],
    ].filter(([, leg]) => leg.day || leg.clock).map(([label, leg]) =>
      esc(label + ' ' + leg.day) + ' <bdi dir="ltr">' + esc(leg.clock) + '</bdi>');
    const fares = [fareText(cards.infant, 'هزینه نوزاد'), fareText(cards.childFlight, cards.childFlight?.label)].filter(Boolean);
    const childIcon = '<div class="poster-child-icon" aria-hidden="true">' +
      '<svg viewBox="0 0 64 64" width="56" height="56" fill="white">' +
      '<circle cx="32" cy="33" r="24"/>' +
      '<circle cx="8" cy="35" r="4"/><circle cx="56" cy="35" r="4"/>' +
      '<path fill="#129aaa" d="M12 30a20 20 0 0 1 40 0q-10-2-15-12-5 9-14 10l3-6q-6 6-14 8Z"/>' +
      '<g fill="#129aaa"><circle cx="24" cy="35" r="2.6"/><circle cx="40" cy="35" r="2.6"/></g>' +
      '<path d="M25 43q7 8 14 0" fill="none" stroke="#129aaa" stroke-width="3.2" stroke-linecap="round"/></svg></div>';
    return place('poster-child-card', nChildCard, childIcon + '<span>کودک بدون تخت</span>') +
      Object.entries(nMoney).map(([key, box]) => money(cards, key, box)).join('') +
      place('poster-schedule', nSchedule, lines.map((line) => '<div class="poster-leg">' + line + '</div>').join('') + fares.map((line) => '<div class="poster-extra-fare">' + line + '</div>').join('')) +
      place('poster-instagram', nInstagram, '<span class="poster-instagram-icon" aria-hidden="true"></span><span lang="fa" dir="rtl">اینستاگرام</span><bdi dir="ltr">@niyayeshseir.co</bdi>');
  };

  const jMoney = { adult: [393, 974, 189, 56], small: [607, 974, 202, 56], commission: [844, 974, 195, 56] };
  const jBand = [250, 1056, 556, 53];
  const jOut = [224, 1157, 254, 31], jBack = [224, 1232, 254, 31];
  const jInfant = [152, 1278, 383, 44];
  const hasInfant = cards => /[1-9]/.test(latin(cards.infant?.value || ''));
  jahan.withCards = cards => hasInfant(cards) ? jahan : { ...jahan, height: jahan.height - 48, footerShift: 48 };
  jahan.captureServices = captureServices;
  jahan.artworkLayers = ({ title, edits, header, airlineBox, footerShift = 0 }) => {
    const layers = crops(jahan, [
    ...(footerShift ? [[0, 1281, jahan.width, footerShift]] : []),
    jahan.body, [749, 1, 243, 181], [212, 165, 112, 37],
    [162, 976, 199, 48], ...Object.values(jMoney),
    jBand, [249, 1154, 231, 35], [249, 1230, 231, 36],
    [550, 1162, 423, 32], [550, 1194, 493, 57],
    ...(header ? [jahan.headerBox] : []), ...(airlineBox ? [airlineBox] : []),
    ...(title ? [jahan.titleBox] : []), ...edits.filter(Array.isArray).map(([x,y,w,h]) => [x,y >= 1281 ? y + footerShift : y,w,h]),
    ]);
    if (footerShift) for (const layer of layers) {
      if (layer.box[1] < 1329) continue;
      layer.sourceY = layer.box[1];
      layer.box[1] -= footerShift;
    }
    if (!airlineBox && !edits.some(box => box[0] === 749 && box[1] === 1))
      layers.push({key:'airline',box:[749,1,243,181],crop:true,src:jahan.image,zoom:1.07});
    return layers;
  };
  jahan.footer = (cards, date, schedule, data) => {
    const [out, back] = legs(date, schedule);
    const flight = (leg, box) => place('poster-flight', box, '<bdi>' + esc(leg.day) + '</bdi> <bdi dir="ltr">' + esc(leg.clock || '—') + '</bdi>');
    const infant = hasInfant(cards) ? fareText(cards.infant, 'هزینه نوزاد') : '';
    const childFlight = fareText(cards.childFlight, cards.childFlight?.label);
    return place('poster-date-fill', [212, 165, 112, 37], '') + Object.entries(jMoney).map(([key, box]) => money(cards, key, box)).join('') +
      place('poster-band', jBand, esc($('title').value + ' ' + dateSlot(date) + (data?.airline ? ' - ' + data.airline : ''))) +
      flight(out, jOut) + flight(back, jBack) +
      (infant ? place('poster-infant-fare', jInfant, '<span>' + infant + '</span>') : '') +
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
