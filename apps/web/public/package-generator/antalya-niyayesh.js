/* Preserve the owner's poster artwork; replace only bounded variable text. */
(function () {
  const p = window.TEMPLATES['antalya-niyayesh'] = {
    label: 'آنتالیا · نیایش سیر · چارتر', title: 'آنتالیا', style: 'antalya-niyayesh',
    image: 'assets/antalya-niyayesh-reference.png', externalImage: true,
    width: 854, height: 1280, rows: 36, maxRows: 36, minRows: 31,
    font: 16, color: '#000000', body: [48,222,755,867],
    headerBox: [48,184,755,29], titleBox: [455,39,100,49],
    date: [474,116,76,23], durationBox: [350,116,105,23],
    columns: [28.5,10.2,26.9,10.7,11.1,12.6],
    columnFonts: {hotel:12,service:13,room:12},
    referenceColumns: ['hotel','service','room','double','single','child'],
    fixedCardSlots: true, charterFooter: true,
    cardSlots: [
      {key:'commission',label:'کمیسیون',labelBox:[95,1137,87,25],box:[94,1163,91,22],unitBox:[105,1185,70,14],font:16},
      {key:'adult',label:'نرخ پرواز',labelBox:[273,1136,120,23],box:[270,1161,124,23],unitBox:[304,1184,75,14],font:18},
      {key:'small',label:'کودک بدون تخت',labelBox:[690,1130,119,24],box:[690,1154,118,25],unitBox:[715,1180,70,16],font:18},
      {key:'childFlight',label:'پرواز کودک با تخت',box:[468,1165,132,13],font:10},
      {key:'infant',label:'نوزاد',box:[468,1180,132,13],font:10},
    ],
    servicesBox: [48,1095,755,22], scheduleBox:[466,1146,134,48],
  };
  const patch = (box,fill='#fff') => ({box,src:'data:image/svg+xml;base64,'+btoa(`<svg xmlns="http://www.w3.org/2000/svg" width="${box[2]}" height="${box[3]}"><rect width="100%" height="100%" fill="${fill}"/></svg>`)});
  p.artworkLayers = ({data,title,header,edits=[]}) => {
    const layers=[{key:'background',label:'قالب اصلی نیایش سیر',box:[0,0,p.width,p.height],src:p.image}];
    const regions=[];
    if(data){
      regions.push(p.body,p.date,p.durationBox,p.scheduleBox);
      for(const s of p.cardSlots.slice(0,3))regions.push(s.box,s.unitBox);
    }
    if(title)regions.push(p.titleBox);
    if(header)regions.push(p.headerBox);
    regions.push(...edits);
    for(const [i,box] of regions.entries())layers.push({key:'text-background-'+i,label:'زمینهٔ متن',...patch(box,box===p.cardSlots[2].box||box===p.cardSlots[2].unitBox||box===p.cardSlots[2].labelBox?'#159dab':'#fff')});
    return layers;
  };
  p.footerMoney = (card) => {
    let value=String(card?.value??'').trim(),unit=card?.unit||'تومان';
    if(!value||/^(?:—|-|null|n\/?a)$/i.test(value))return {value:'—',unit:'تومان'};
    value=value.replace(/[۰-۹]/g,c=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(c)).replace(/[,٬]/g,'');
    if(/^(?:IRR|ریال|﷼)$/i.test(unit)&&/^\d+(?:\.\d+)?$/.test(value)){
      const [whole,fraction='']=value.split('.');value=(whole.length>1?whole.slice(0,-1):'0')+'.'+whole.slice(-1)+fraction;value=value.replace(/0+$/,'').replace(/\.$/,'');unit='تومان';
    }
    unit=({EUR:'€',USD:'$',TRY:'₺','یورو':'€','دلار':'$','لیر':'₺'})[unit]||unit;
    const [whole,fraction]=value.split('.');
    return {value:whole.replace(/\B(?=(\d{3})+(?!\d))/g,',')+(fraction?'.'+fraction:''),unit};
  };
  p.footer = (cards,date,schedule) => {
    let html='';
    for(const s of p.cardSlots.slice(0,3)){
      const c=p.footerMoney(cards[s.key]);
      html+=place('value-slot value-'+s.key,s.box,'<b>'+esc(c.value)+'</b>');
      html+=place('value-slot value-'+s.key,s.unitBox,'<small>'+esc(c.unit)+'</small>');
    }
    const lines=[];
    if(schedule)lines.push(esc(prettyFa(schedule)).replace(/\n/g,'<br>'));
    else if(/^\d{4}-\d{2}-\d{2}/.test(date)){
      const dates=date.match(/\d{4}-\d{2}-\d{2}/g)||[];
      lines.push('رفت: '+esc(posterDate(dates[0])));
      if(dates[1])lines.push('برگشت: '+esc(posterDate(dates[1])));
    }
    for(const s of p.cardSlots.slice(3))if(!unavailable(cards[s.key]?.value)){
      const c=p.footerMoney(cards[s.key]);lines.push('<span class="value-'+s.key+'">'+esc(window.PackageCards?.title(s)||s.label)+': <b>'+esc(c.value)+'</b> <small>'+esc(c.unit)+'</small></span>');
    }
    const text=lines.join('<br>')||'—';html+=place('charter-schedule',p.scheduleBox,'<div>'+text+'</div>').replace('style="','style="font-size:'+(text.split('<br>').length>3?9:11)+'px;');
    return html;
  };
})();
