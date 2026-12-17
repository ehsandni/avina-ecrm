/* Two Kuala Lumpur posters based on the agency artwork supplied for this route. */
(function () {
  'use strict';
  const { dateSlot, nightsAndDays, crops, money, legs, captureServices } = window.PackagePosterArtwork;
  const pairedTemplates = ['kuala-niyayesh', 'kuala-jahan'];
  const combinedTemplates = ['kuala-singapore-niyayesh', 'kuala-singapore-jahan'];
  const prices = ['double', 'single', 'child', 'small'];
  const cards = {
    commission: 'کمیسیون',
    infant: 'نوزاد',
    childFlight: 'هزینه پرواز کودک',
    adult: 'هزینه پرواز بزرگسال',
  };
  const widths = (pixels) => {
    const total = pixels.reduce((sum, width) => sum + width, 0);
    return pixels.map((width) => 100 * width / total);
  };
  const withPaper = (profile, unpainted, sections) => {
    const patches = Object.entries(sections).flatMap(([paper, boxes]) => boxes.map((box) => ({ box, paper })));
    return [...crops(profile, [...unpainted, ...patches.map((patch) => patch.box)]), ...patches];
  };
  const common = {
    title: 'کوالالامپور',
    rows: 27,
    color: '#061d45',
    font: 20,
    minFont: 9,
    pairedTemplates,
    fixedCardSlots: true,
    charterFooter: true,
    currencyPrefix: true,
    compactCurrency: true,
    posterDate: dateSlot,
    posterDuration: nightsAndDays,
    captureServices,
  };

  const niyayesh = {
    ...common,
    label: 'کوالالامپور · نیایش سیر',
    style: pairedTemplates[0],
    image: 'assets/kuala-niyayesh-paired-reference.png',
    width: 1023, height: 1500,
    body: [23, 422, 978, 679],
    headerBox: [23, 383, 978, 39],
    titleBox: [270, 165, 487, 88],
    date: [144, 296, 197, 57],
    durationBox: [750, 299, 210, 52],
    servicesBox: [152, 1272, 837, 43],
    columns: widths([347, 73, 176, 91, 93, 102, 96]),
    referenceColumns: ['hotel', 'stars', 'room', ...prices],
    numberedHotels: true,
    groupCurrency: false,
    columnFonts: { hotel: 19, stars: 19, room: 19 },
  };
  const jahan = {
    ...common,
    label: 'کوالالامپور · جهان باستان',
    style: pairedTemplates[1],
    image: 'assets/kuala-jahan-paired-reference.png',
    width: 1086, height: 1448,
    body: [149, 259, 913, 692],
    headerBox: [149, 218, 913, 41],
    titleBox: [341, 24, 451, 121],
    date: [208, 169, 116, 37],
    servicesBox: [553, 1202, 428, 104],
    columns: widths([281, 179, 101, 100, 112, 140]),
    referenceColumns: ['hotel', 'starRoom', ...prices],
    redrawHeader: true,
    columnFonts: { hotel: 19, starRoom: 18 },
  };

  const nAirline = [465, 300, 168, 51];
  const nMoney = { commission: [32, 1181, 214, 59], infant: [286, 1181, 202, 59], childFlight: [528, 1181, 214, 59], adult: [772, 1181, 224, 59] };
  const jMoney = { infant: [157, 1008, 201, 60], adult: [386, 1008, 194, 60], childFlight: [614, 1008, 198, 60], commission: [838, 1008, 209, 60] };
  const jDate = [204, 169, 122, 38];
  const jBand = [226, 1094, 596, 60];
  const jOut = [219, 1175, 304, 57];
  const jBack = [219, 1249, 304, 57];

  niyayesh.artworkLayers = ({ title, edits, airlineBox }) => withPaper(niyayesh, [
    niyayesh.body,
    ...(title ? [niyayesh.titleBox] : []), ...(airlineBox ? [airlineBox] : []), ...edits.filter(Array.isArray),
  ], {
    'kuala-top-paper': [niyayesh.date, [185, 353, 106, 5], niyayesh.durationBox, nAirline],
    'kuala-money-paper': Object.values(nMoney),
    'kuala-services-paper': [niyayesh.servicesBox],
  });
  jahan.artworkLayers = ({ title, edits, airlineBox }) => crops(jahan, [
    jahan.body, jahan.headerBox, jDate, jBand, [211, 1174, 313, 59], [211, 1248, 313, 61], ...Object.values(jMoney),
    [555, 1203, 428, 32], [555, 1235, 499, 67],
    ...(title ? [jahan.titleBox] : []), ...(airlineBox ? [airlineBox] : []), ...edits.filter(Array.isArray),
  ]);

  const withServiceLabel = (value) => value ? 'خدمات: ' + value : '';
  niyayesh.posterServices = withServiceLabel;
  const flight = (leg, box, title) => place('poster-flight kuala-flight', box,
    '<strong>' + title + '</strong> <bdi>' + esc(leg.day || '—') +
    '</bdi>' + (leg.grouped ? '' : ' <bdi dir="ltr">' + esc(prettyFa(leg.clock) || '—') + '</bdi>'));
  niyayesh.footer = (values, date, schedule, data) =>
    place('kuala-airline', nAirline, esc(data.airline || '—')) +
    Object.entries(nMoney).map(([key, box]) => money(values, key, box, ',')).join('') +
    place('kuala-flight-panel', [22, 1427, 979, 52], legs(date, schedule).map((leg, index) =>
      '<div class="kuala-flight-leg"><strong>' + (index ? 'برگشت' : 'رفت') +
      '</strong><bdi class="kuala-flight-day">' + esc(leg.day || '—') + '</bdi>' +
      (leg.grouped ? '' : '<bdi class="kuala-flight-clock" dir="ltr">' + esc(prettyFa(leg.clock) || '—') + '</bdi>') +
      '</div>').join(''));

  jahan.footer = (values, date, schedule) => {
    const [outbound, returning] = legs(date, schedule);
    return place('poster-date-fill', jDate, '') +
      Object.entries(jMoney).map(([key, box]) => money(values, key, box)).join('') +
      place('poster-band', jBand, esc($('title').value + ' ' + nightsAndDays($('duration').value))) +
      flight(outbound, jOut, 'رفت') + flight(returning, jBack, 'برگشت');
  };

  const combinedNiayesh = {
    ...common,
    pairedTemplates: combinedTemplates,
    title: 'کوالالامپور + سنگاپور',
    label: 'کوالالامپور + سنگاپور · نیایش سیر',
    style: combinedTemplates[0],
    image: 'assets/kuala-singapore-niyayesh-paired-reference.png',
    width: 1023, height: 1500, rows: 23,
    body: [23, 438, 978, 699],
    headerBox: [23, 394, 978, 44],
    titleBox: [237, 177, 530, 96],
    date: [136, 318, 150, 43],
    durationBox: [654, 317, 316, 46],
    servicesBox: [152, 1313, 840, 44],
    columns: widths([291, 245, 83, 87, 87, 92, 93]),
    referenceColumns: ['hotelKuala', 'hotelSingapore', 'starsPair', ...prices],
    pairRows: true,
    groupCurrency: false,
    posterDate: (value) => (/^\d{4}-\d{2}-\d{2}/.test(value) ? 'ویژه ' : '') + dateSlot(value),
    posterServices: withServiceLabel,
    columnFonts: { hotelKuala: 19, hotelSingapore: 19, starsPair: 19 },
  };
  // One line for short hotel pairs, with the whole table height available for longer names.
  const jahanPair = {
    ...common,
    pairRows: true,
    minRows: 1,
    redrawHeader: true,
    columns: widths([440, 100, 100, 100, 125, 135]),
    referenceColumns: ['hotelPair', 'starsPair', ...prices],
    columnFonts: { hotelPair: 19, starsPair: 21 },
    columnLabels: { hotelPair: 'هتل', starsPair: 'خدمات', double: 'دو تخته', single: 'تک نفره' },
  };
  const combinedJahan = {
    ...jahanPair,
    pairedTemplates: combinedTemplates,
    title: combinedNiayesh.title,
    label: 'کوالالامپور + سنگاپور · جهان باستان',
    style: combinedTemplates[1],
    image: 'assets/kuala-singapore-jahan-paired-reference.png',
    width: 1072, height: 1440, artworkHeight: 1467, rows: 23,
    body: [147, 242, 902, 733],
    headerBox: [147, 209, 902, 33],
    titleBox: [358, 15, 412, 90],
    date: [205, 157, 125, 38],
    servicesBox: [159, 1212, 685, 134],
  };
  const cnAirline = [400, 317, 150, 46];
  const cnMoney = { commission: [32, 1223, 212, 59], infant: [284, 1223, 201, 59], childFlight: [526, 1223, 213, 59], adult: [772, 1223, 224, 59] };
  const cjMoney = { infant: [157, 1032, 198, 59], adult: [383, 1032, 198, 59], childFlight: [613, 1032, 198, 59], commission: [840, 1032, 200, 59] };
  const cjBand = [228, 1124, 606, 60];

  combinedNiayesh.artworkLayers = ({ title, edits, airlineBox }) => withPaper(combinedNiayesh, [
    combinedNiayesh.body,
    ...(title ? [combinedNiayesh.titleBox] : []), ...(airlineBox ? [airlineBox] : []), ...edits.filter(Array.isArray),
  ], {
    'kuala-top-paper': [combinedNiayesh.date, [649, 317, 322, 46], cnAirline],
    'kuala-money-paper': Object.values(cnMoney),
    'kuala-services-paper': [combinedNiayesh.servicesBox],
  });
  combinedJahan.artworkLayers = ({ title, edits, airlineBox }) => withPaper(combinedJahan, [
    combinedJahan.body, combinedJahan.headerBox, combinedJahan.date, cjBand, ...Object.values(cjMoney),
    combinedJahan.servicesBox,
    ...(title ? [combinedJahan.titleBox] : []), ...(airlineBox ? [airlineBox] : []), ...edits.filter(Array.isArray),
  ], {
    // Extend the service frame into the unused space above the contact strip.
    'singapore-services-base': [[149, 1280, 900, 74]],
  });
  combinedNiayesh.footer = (values, _date, _schedule, data) =>
    place('kuala-airline', cnAirline, esc(data.airline || '—')) +
    Object.entries(cnMoney).map(([key, box]) => money(values, key, box, ',')).join('');
  combinedJahan.footer = (values) => place('poster-date-fill', combinedJahan.date, '') +
    Object.entries(cjMoney).map(([key, box]) => money(values, key, box)).join('') +
    place('poster-band', cjBand, esc(nightsAndDays($('duration').value)));

  const penangTemplates = ['kuala-penang-niyayesh', 'kuala-penang-jahan'];
  const penangNiayesh = {
    ...combinedNiayesh, pairedTemplates: penangTemplates, rows: 21,
    title: 'کوالالامپور + پنانگ', label: 'کوالالامپور + پنانگ · نیایش سیر', style: penangTemplates[0],
    image: 'assets/kuala-penang-niyayesh-paired-reference.png',
    secondDestination: 'پنانگ', body: [24, 438, 977, 650],
    date: [135, 319, 161, 41], durationBox: [653, 319, 318, 42], servicesBox: [152, 1272, 840, 44],
    columnFonts: { hotelKuala: 14, hotelSingapore: 14, starsPair: 19 },
  };
  const penangJahan = {
    ...jahanPair, pairedTemplates: penangTemplates, rows: 21,
    title: penangNiayesh.title, label: 'کوالالامپور + پنانگ · جهان باستان', style: penangTemplates[1],
    image: 'assets/kuala-penang-jahan-paired-reference.png', width: 1076, height: 1462,
    body: [143, 332, 916, 605], headerBox: [143, 289, 916, 43], titleBox: [388, 13, 382, 95],
    date: [238, 181, 133, 41], servicesBox: [572, 1198, 413, 155],
  };
  const pnAirline = [400, 317, 149, 46];
  const pjAirline = [778, 182, 146, 39], pjNights = [475, 184, 187, 37];
  const pjStays = [380, 237, 383, 34], pjBand = [213, 1091, 663, 52];
  const pjFlightArea = [149, 1158, 407, 202];
  const pjFlights = [[151, 1160, 403, 95], [151, 1263, 403, 95]];
  const pjFlightLabels = ['پرواز رفت', 'پرواز برگشت'];
  const pnMoney = { commission: [32, 1176, 212, 62], infant: [284, 1176, 201, 62], childFlight: [526, 1176, 213, 62], adult: [772, 1176, 224, 62] };
  const pjMoney = { adult: [157, 1003, 221, 59], infant: [402, 1003, 180, 59], childFlight: [610, 1003, 211, 59], commission: [849, 1003, 202, 59] };
  penangNiayesh.artworkLayers = ({ title, edits, airlineBox }) => withPaper(penangNiayesh, [
    penangNiayesh.body, ...(title ? [penangNiayesh.titleBox] : []), ...(airlineBox ? [airlineBox] : []), ...edits.filter(Array.isArray),
  ], {
    'kuala-top-paper': [penangNiayesh.date, [648, 319, 324, 42], pnAirline],
    'kuala-money-paper': Object.values(pnMoney),
    'kuala-services-paper': [penangNiayesh.servicesBox],
  });
  penangNiayesh.footer = (values, _date, _schedule, data) =>
    place('kuala-airline', pnAirline, esc(data.airline || '—')) +
    Object.entries(pnMoney).map(([key, box]) => money(values, key, box, ',')).join('');
  penangJahan.artworkLayers = ({ title, edits, airlineBox }) => crops(penangJahan, [
    penangJahan.body, penangJahan.headerBox, penangJahan.date, pjAirline, pjNights, pjStays, pjBand,
    pjFlightArea, ...Object.values(pjMoney), penangJahan.servicesBox,
    ...(title ? [penangJahan.titleBox] : []), ...(airlineBox ? [airlineBox] : []), ...edits.filter(Array.isArray),
  ]);
  penangJahan.footer = (values, date, schedule, data) => {
    const duration = $('duration').value;
    const nights = [...latin(duration).matchAll(/(\d+)\s*شب/g)].map((match) => Number(match[1]));
    const airline = data.airline || '—';
    const flights = legs(date, schedule);
    return place('poster-date-fill', penangJahan.date, '') +
      place('poster-date-fill', pjAirline, '') + place('kuala-penang-airline', pjAirline, esc(airline)) +
      place('kuala-penang-nights', pjNights, esc(nights.length ? nightsAndDays(nights.reduce((sum, n) => sum + n, 0) + ' شب') : '—')) +
      place('kuala-penang-stays', pjStays, esc(prettyFa(duration))) +
      Object.entries(pjMoney).map(([key, box]) => money(values, key, box, ',', prettyFa)).join('') +
      place('poster-band', pjBand, esc([$('title').value, dateSlot(date), airline].filter(Boolean).join(' - '))) +
      flights.map((leg, index) => place('poster-flight penang-flight-card', pjFlights[index],
        `<span class="penang-flight-icon" aria-hidden="true"></span><div class="penang-flight-detail" dir="rtl"><strong>${pjFlightLabels[index]}</strong><div><bdi>${esc(leg.day || '–')}</bdi><span aria-hidden="true">·</span><bdi dir="ltr">${esc(prettyFa(leg.clock) || '–')}</bdi></div></div>`,
      )).join('');
  };

  for (const [poster, moneyBoxes] of [[niyayesh, nMoney], [jahan, jMoney], [combinedNiayesh, cnMoney], [combinedJahan, cjMoney], [penangNiayesh, pnMoney], [penangJahan, pjMoney]]) {
    poster.cardSlots = Object.entries(moneyBoxes).map(([key, box]) => ({ key, box, label: cards[key] }));
    window.TEMPLATES[poster.style] = poster;
  }
  // Reuse the existing brand frames (including their editable logo and footer coordinates).
  // Langkawi has its own destination strip and title, independent of the frame artwork.
  const langkawiTemplates = ['kuala-langkawi-niyayesh', 'kuala-langkawi-jahan'];
  const langkawi = { pairedTemplates: langkawiTemplates, title: 'کوالالامپور + لنکاوی', redrawTitle: true };
  window.TEMPLATES[langkawiTemplates[0]] = {
    ...niyayesh, ...langkawi, label: langkawi.title + ' · نیایش سیر',
  };
  window.TEMPLATES[langkawiTemplates[1]] = {
    ...penangJahan, ...langkawi, label: langkawi.title + ' · جهان باستان',
    referenceImage: 'malaysia-langkawi.jpg',
    artworkLayers: (options) => [
      ...penangJahan.artworkLayers({ ...options, edits: [...options.edits, [0, 620, 139, 758]] }),
      { box: [0, 620, 139, 758], paper: 'langkawi-side' },
    ],
  };
})();
