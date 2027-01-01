'use strict';
const $=id=>document.getElementById(id),state={data:null,bytes:null,fileName:'',cards:{},reference:false,busy:false,importId:0,layoutError:false,templatePinned:false},artworkCache=new Map();
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fa=n=>new Intl.NumberFormat('fa-IR').format(n),latin=s=>String(s).replace(/[۰-۹]/g,c=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(c)).replace(/[٠-٩]/g,c=>'٠١٢٣٤٥٦٧٨٩'.indexOf(c)),profile=()=>{const base=TEMPLATES[$('template').value],p=window.PackageCards?.profile(base)||base;if(p?.style==='antalya-jahan'&&state.data?.groups?.some(g=>g.hotels.some(h=>h.eventKind)))return p;return p?.withCards?.(state.cards)||p;};
const TEMPLATE_COUNTRIES={
 turkey:['antalya-niyayesh','antalya-jahan','combined','kus','antalya','antalya-airtour','package-jahan-antalya-3n','package-jahan-antalya-7n','package-jahan-antalya-5n','bodrum','nss','istanbul-3','istanbul-4'],
 malaysia:['kuala-niyayesh','kuala-jahan','kuala-singapore-niyayesh','kuala-singapore-jahan','kuala-penang-niyayesh','kuala-penang-jahan','kuala-langkawi-niyayesh','kuala-langkawi-jahan','malaysia-kuala','malaysia-penang','malaysia-singapore','malaysia-singapore-azar','malaysia-langkawi','package-nss-singapore-winter','package-nss-kuala-winter','package-jahan-kuala-winter','package-jahan-kuala-bahman'],
 spain:['spain-barcelona','spain-madrid','spain-combined'],
 thailand:['thailand-phuket','thailand-bangkok-phuket','thailand-pattaya'],
 vietnam:['package-vietnam','package-vietnam-luxury'],
 china:['package-china'],
 iran:['package-kish','package-qeshm','package-mashhad']
};
function countryForTemplate(templateId){return Object.entries(TEMPLATE_COUNTRIES).find(([,templateIds])=>templateIds.includes(templateId))?.[0];}
function syncTemplateOptions(country,preferredTemplate){
 const templateIds=(TEMPLATE_COUNTRIES[country]||TEMPLATE_COUNTRIES.turkey).filter(templateId=>TEMPLATES[templateId]);
 $('template').replaceChildren(...templateIds.map(templateId=>new Option(TEMPLATES[templateId].label,templateId)));
 const selectedTemplate=templateIds.includes(preferredTemplate)?preferredTemplate:templateIds[0];$('template').value=selectedTemplate;return selectedTemplate;
}
function syncTemplateCountry(templateId){
 const country=countryForTemplate(templateId)||$('templateCountry').value;$('templateCountry').value=country;return syncTemplateOptions(country,templateId);
}
// Report only an export result to the ERP host. Standalone files keep their local status.
// The cache revision may change independently of the message protocol.
const dailyFrameVersion=new URLSearchParams(location.search).get('v')||'';
const dailyCacheFrame=window.parent!==window && /^daily-cache-v[1-9][0-9]*$/.test(dailyFrameVersion);
let dailyBlob;
function reportPackageExport(kind,ok){
 if(window.parent && window.parent!==window && window.location.origin!=='null'){
  window.parent.postMessage({type:'rubi-package-export',kind,ok,...(dailyCacheFrame?{blob:dailyBlob}:{})},window.location.origin);
 }
}
function message(t,error=false){
 $('status').textContent=t;$('status').className=error?'error':'';state.lastError=error?t:'';
 const output=$('downloadStatus');if(output){output.textContent=t;output.classList.toggle('error',error);output.hidden=!error&&!state.busy;}
 updateDownloadNotice();
}
function unavailable(v){return v===''||v==null||/^(n\/?a|#n\/a|—|-)$/i.test(String(v).trim());}
function posterDate(t){if(profile().style==='antalya-niyayesh'&&/^\d{4}-\d{2}-\d{2}/.test(t))return new Intl.DateTimeFormat('fa-IR',{day:'numeric',month:'long'}).format(new Date(t.slice(0,10)+'T12:00:00Z'));return prettyFa(t);}
function prettyFa(t){return String(t||'').replace(/([0-9۰-۹])(\p{L})/gu,'$1 $2').replace(/(\p{L})([0-9۰-۹])/gu,'$1 $2').replace(/[0-9]/g,c=>'۰۱۲۳۴۵۶۷۸۹'[c]);}
function priceText(c,separator=' + '){
 const ceilAmount=value=>{const [whole,fraction='']=value.split('.');return /[1-9]/.test(fraction)?String(BigInt(whole)+1n):whole;};
 if(c?.parts)return c.parts.length?c.parts.map(part=>{const amount=ceilAmount(part.amount).replace(/\B(?=(\d{3})+(?!\d))/g,','),symbol=({EUR:'€',USD:'$',IRR:'﷼',TRY:'₺',AED:'د.إ',GBP:'£',CNY:'¥'}[part.currencyCode]||part.currencyCode);const active=typeof profile==='function'?profile():null;
 if(active?.pairedTemplates&&part.currencyCode==='IRR'){const money=window.PackagePosterArtwork.cardMoney({value:part.amount,unit:'IRR'});return ceilAmount(money.value.replaceAll('.','').replace('٫','.')).replace(/\B(?=(\d{3})+(?!\d))/g,',')+' '+money.unit;}
 if(active?.pairedTemplates){const pretty=(active.groupCurrency===false?amount.replaceAll(',',''):amount).replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'');return active.currencyPrefix?symbol+(active.compactCurrency?'':' ')+pretty:pretty+' '+symbol;}
 return active?.charterFooter?symbol+' '+amount:amount+' '+symbol;}).join(separator):'—';
 if(!c||unavailable(c.value))return '—';let currency=c.currency||$('unit').value,v=c.value;
 if(typeof v==='string'){const found=v.match(/€|\$|تومان|ریال|یورو|دلار/);if(found)currency=found[0].replace('یورو','€').replace('دلار','$');const clean=latin(v).replace(/€|\$|تومان|ریال|یورو|دلار/g,'').trim();if(/^\d{1,3}([.,/٬]\d{3})+$/.test(clean))v=Number(clean.replace(/[.,/٬]/g,''));else if(/^\d+(\.\d+)?$/.test(clean))v=Number(clean);}
 const a=typeof v==='number'?new Intl.NumberFormat('en-US',{minimumFractionDigits:0,maximumFractionDigits:c.decimals??2}).format(Math.ceil(v)):String(v).trim();const priced=currency?(['€','$'].includes(currency)?currency+' '+a:a+' '+currency):a;return priced+(c.suffix?' '+c.suffix:'');
}
function moneyText(v){if(unavailable(v))return '—';const n=PackageSummary.money(v);if(n===null)return String(v).trim();return new Intl.NumberFormat('en-US',{maximumFractionDigits:2}).formatToParts(n).map(p=>p.type==='group'?'.':p.type==='decimal'?'٫':p.value).join('');}
function defaultServices(){if($('template').value.startsWith('istanbul-'))return 'پرواز رفت و برگشت تابان، ترانسفر فرودگاهی، گشت نیم‌روزی، پرواز داخلی، سیم‌کارت، بیمه مسافرتی، تور لیدر فارسی‌زبان، اقامت در هتل با صبحانه';return $('template').value==='nss'?'پرواز رفت و برگشت ایران ایرتور، ترانسفر فرودگاهی، راهنمای فارسی‌زبان، اقامت در هتل با خدمات درج‌شده، بیمه مسافرتی، سیم‌کارت، گشت شهری با ناهار و ترانسفر رفت و برگشت هتل بازار جواهر آنتالیا.':'پرواز رفت و برگشت ایران ایرتور، ترانسفر فرودگاهی، راهنمای فارسی‌زبان، اقامت در هتل با خدمات درج‌شده، بیمه مسافرتی';}
function columns(){
 const selected=profile();
 if(selected.pairedTemplates){
  const labels={hotel:'نام هتل',city:'منطقه',service:'خدمات',room:'نوع اتاق',stars:'ستاره',starRoom:'نوع اتاق',hotelKuala:'کوالالامپور',hotelSingapore:selected.secondDestination||'سنگاپور',hotelPair:'نام هتل',starsPair:'ستاره',double:'دوتخته',single:'یک تخت',child:'کودک با تخت',small:'کودک بدون تخت'};
  if(selected.charterFooter && selected.style.startsWith('antalya-') && state.data.priceKeys.includes('small')){
   return [...selected.referenceColumns,'small'].map((key,i)=>({key,label:labels[key],width:i===selected.columns.length?12:selected.columns[i]*.88,price:['double','single','child','small'].includes(key)}));
  }
  return selected.referenceColumns.map((key,i)=>({key,label:selected.columnLabels?.[key]||labels[key],width:selected.columns[i],price:['double','single','child','small'].includes(key)}));
 }
 const p=profile(),d=state.data,thai=p.style.startsWith('thailand-'),cols=[{key:'hotel',label:'نام هتل'}];if(p.style==='combined'||p.style==='antalya-airtour')cols.push({key:'city',label:p.style==='antalya-airtour'?'منطقه':'شهر'});if(p.style==='spain-combined')cols.push({key:'stars',label:'ستاره'});if((d.hasRoom&&p.style!=='combined'&&!thai)||p.style==='antalya')cols.push({key:'room',label:'نوع اتاق'});cols.push({key:'service',label:thai&&d.hasRoom?'درجه / اتاق':'خدمات'});
 for(const key of d.priceKeys)cols.push({key,label:d.priceLabels?.[key]||{double:'دوتخته',single:'یک تخت',extra:'اضافه',child:'کودک با تخت',small:p.style.startsWith('malaysia-')||thai?'کودک بدون تخت':'کودک ۲–۶ سال'}[key]});
 if(cols.length===p.columns.length)cols.forEach((c,i)=>c.width=p.columns[i]);else{let rem=100;for(const c of cols){if(c.key==='hotel')c.width=30;if(c.key==='room')c.width=22;if(c.key==='city')c.width=12;if(c.key==='service')c.width=12;if(c.width)rem-=c.width;}const rest=cols.filter(c=>!c.width);rest.forEach(c=>c.width=rem/rest.length);}return cols;
}
function headerBox(){return profile().headerBox||{combined:[216,271,879,37],antalya:[212,234,879,31],kus:[247,264,849,38],bodrum:[238,286,740,40],nss:[238,282,750,31]}[profile().style];}
function hasCustomTitle(){if(profile().redrawTitle)return true;if(profile().pairedTemplates)return PKJ.norm($('title').value)!==PKJ.norm(profile().title);return profile().azarPoster||window.PackageEditor?.needs('title')||PKJ.norm($('title').value)!==PKJ.norm(profile().title);}
function servicesText(){if(profile().pairedTemplates)return profile().posterServices?.($('services').value)??$('services').value;if(profile().style.startsWith('spain-')||profile().style.startsWith('istanbul-'))return $('services').value;if(window.PackageEditor?.needs('services'))return [$('services').value||((window.PackageEditor?.hasText('services'))?'':defaultServices()),$('notes').value].filter(Boolean).join('\n');return [$('services').value||($('notes').value?defaultServices():''),$('notes').value].filter(Boolean).join('\n');}
const LAYER_GEOMETRY={
 'antalya-niyayesh':{left:[0,0,1,1],agency:[742,23,208,88],airline:[54,24,158,88],footer:[43,1410,921,75]},
 'antalya-jahan':{left:[0,0,130,1330],agency:[181,9,180,144],airline:[749,1,243,181],footer:[0,1331,1072,70]},
 'kuala-niyayesh':{agency:[397,5,414,140],airline:[180,4,152,145],footer:[18,1344,989,78]},
 'kuala-jahan':{agency:[180,6,171,150],airline:[777,4,217,183],footer:[0,1366,1086,82]},
 'kuala-singapore-niyayesh':{agency:[397,5,414,140],airline:[180,4,152,145],footer:[18,1387,989,79]},
 'kuala-singapore-jahan':{agency:[180,6,171,150],airline:[780,4,225,172],footer:[0,1379,1072,61]},
 'kuala-penang-niyayesh':{agency:[397,5,414,140],airline:[180,4,152,145],footer:[18,1347,989,81]},
 'kuala-penang-jahan':{agency:[180,6,180,150],airline:[794,4,211,167],footer:[0,1378,1076,84]},
 'antalya-airtour':{agency:[158,32,170,92],airline:[838,32,170,92]},
 'malaysia-singapore-azar':{agency:[158,32,170,92],airline:[838,32,170,92]},
 combined:{left:[0,0,233,1324],agency:[239,10,154,180],airline:[916,8,176,172],footer:[0,1324,1122,78]},
 kus:{left:[0,0,258,1253],agency:[263,10,185,180],airline:[892,8,180,180],footer:[0,1253,1145,121]},
 antalya:{left:[0,0,232,1328],agency:[242,9,177,163],airline:[906,9,174,165],footer:[0,1328,1122,74]},
 bodrum:{left:[0,0,237,1445],agency:[242,10,171,185],airline:[832,10,174,184],footer:[0,1445,1024,91]},
 nss:{left:[0,0,233,1409],agency:[238,4,182,196],airline:[851,12,157,208],footer:[0,1409,1055,82]},
 'malaysia-kuala':{left:[0,0,177,1197],agency:[198,8,142,151],airline:[676,8,153,151],footer:[0,1197,854,83]},
 'malaysia-penang':{left:[0,0,185,1197],agency:[198,8,151,151],airline:[722,8,160,146],footer:[0,1197,1024,83]},
 'malaysia-singapore':{left:[0,0,194,1198],agency:[208,8,152,151],airline:[750,8,157,150],footer:[0,1198,960,82]},
 'malaysia-langkawi':{left:[0,0,145,1008],agency:[155,7,126,128],airline:[568,7,125,119],footer:[0,1008,720,72]},
 'thailand-phuket':{left:[0,0,154,1008],agency:[158,3,151,143],airline:[612,3,149,145],footer:[0,1008,771,72]},
 'thailand-bangkok-phuket':{left:[0,0,151,1008],agency:[154,3,151,143],airline:[614,3,142,145],footer:[0,1008,764,72]},
 'thailand-pattaya':{left:[0,0,137,1021],agency:[141,3,143,142],airline:[568,3,145,143],footer:[0,1021,720,59]},
 'istanbul-3':{left:[0,0,194,1352],agency:[233,8,189,188],airline:[874,8,170,197],footer:[0,1352,1092,89]},
 'istanbul-4':{left:[0,0,190,1313],agency:[232,8,190,186],airline:[867,8,175,195],footer:[0,1313,1122,89]},
 'spain-barcelona':{left:[0,0,160,1514],agency:[191,55,179,197],airline:[764,135,174,165],footer:[0,1514,948,145]},
 'spain-madrid':{left:[0,0,175,1515],agency:[192,59,180,196],airline:[765,121,173,174],footer:[0,1515,948,144]},
 'spain-combined':{left:[0,0,152,1517],agency:[190,58,180,196],airline:[767,155,171,155],footer:[0,1517,948,142]}
};
function cardValueBox(p,slot){
 if(p.azarPoster)return slot.box;
 if(!/^(malaysia|thailand)-/.test(p.style))return slot.box;
 const [x,y,w,h]=slot.box,inset=p.style.startsWith('thailand-')?1:3;return [x+inset,y+inset,w-inset*2,h-inset*2];
}
function posterAirlineBox(p){
 const data=state.data;
 if(!data?.sourceId)return;
 // The paired designs include the Airtour mark on the original background.
 if(p.pairedTemplates&&window.PackageAirlineLogo.isAirtour(data.airline))return;
 return LAYER_GEOMETRY[p.style]?.airline;
}
function staticArt(){
 const p=profile(),airlineBox=posterAirlineBox(p);
 if(p.artworkLayers)return p.artworkLayers({footerShift:p.footerShift,data:state.data,airlineBox,title:hasCustomTitle(),titleBox:p.titleBox,header:!!state.data&&(p.redrawHeader||columns().map(c=>c.key).join()!==p.referenceColumns.join()||window.PackageEditor?.customHeader()),edits:window.PackageEditor?.holes()||[]});
 if(p.azarPoster)return [];
 const holes=state.data?[p.body,p.date,...p.cardSlots.map(s=>cardValueBox(p,s))]:[];if(state.data&&p.rateLegendBox)holes.push(p.rateLegendBox);holes.push(...(window.PackageEditor?.holes()||[]),...(window.PackageCards?.holes()||[]));if(p.style==='combined'&&(state.data||$('stays').value||['stays','infant','infantLabel','infantValue','infantUnit'].some(k=>window.PackageEditor?.needs(k))))holes.push(p.staysBox,p.infantBox);if(hasCustomTitle())holes.push(p.titleBox);if(p.durationBox&&state.data)holes.push(p.durationHole||p.durationBox);if(servicesText())holes.push(p.servicesBox);if(p.notesBox&&state.data)holes.push(p.notesBox);if(p.adjustmentsBox&&state.data&&!p.style.startsWith('thailand-'))holes.push(p.adjustmentsBox);if(state.data&&(columns().length!==p.columns.length||window.PackageEditor?.customHeader()))holes.push(headerBox());
 if(p.externalImage && p.style.startsWith('malaysia-') && airlineBox)holes.push(airlineBox);
 const key=$('template').value+JSON.stringify(holes);if(artworkCache.has(key))return artworkCache.get(key);
 if(p.externalImage){
  const fillFor=box=>{
   if(p.style==='antalya-niyayesh')return '#fff';
   if(p.date&&box===p.date)return p.style.startsWith('malaysia-')?'#06265d':'#062b7d';
   if(p.headerBox&&box===p.headerBox)return '#062b7d';
   return '#fff';
  };
  const svgRect=(w,h,fill,round=0)=>`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="${round}" fill="${fill}"/></svg>`;
  const roundedCards=/^(malaysia|thailand)-/.test(p.style)?new Set(p.cardSlots.map(s=>cardValueBox(p,s).join(','))):new Set();
  const result=[{key:'background',label:'زمینهٔ قالب',box:[0,0,p.width,p.height],src:p.image},...holes.map((box,i)=>({key:'mask-'+i,label:'زمینهٔ قابل ویرایش',box,src:'data:image/svg+xml;base64,'+btoa(svgRect(box[2],box[3],fillFor(box),box===p.date?(p.style.startsWith('istanbul-')?25:/^(malaysia|thailand)-/.test(p.style)?Math.min(28,box[3]/2):0):roundedCards.has(box.join(','))?6:0))}))];
  artworkCache.set(key,result);return result;
 }
 const geo=LAYER_GEOMETRY[p.style];if(state.data?.sourceId && geo.airline)holes.push(geo.airline);const layers=[{key:'left',label:'عکس چپ و انحنا',box:geo.left},{key:'agency',label:'لوگوی آژانس',box:geo.agency},{key:'airline',label:'لوگوی ایرلاین',box:geo.airline},{key:'city',label:'عنوان شهر',box:p.titleBox},{key:'footer',label:'فوتر اصلی',box:geo.footer}];if(p.noteIconBox)layers.push({key:'noteIcon',label:'آیکون توضیحات',box:p.noteIconBox});if(p.serviceIconBox)layers.push({key:'serviceIcon',label:'آیکون خدمات',box:p.serviceIconBox});
 const full={key:'background',label:'زمینه، خطوط و سکشن‌ها',box:[0,0,p.width,p.height]};
 const result=[full,...layers].map(layer=>{
  const removed=layer.key==='background'?[...holes,...layers.map(l=>l.box)]:layer.key==='airline'&&p.durationHole?holes.filter(h=>h!==p.durationHole):layer.key==='noteIcon'?holes.filter(h=>h!==p.notesBox):layer.key==='serviceIcon'?holes.filter(h=>h!==p.servicesBox):holes;
  const rects=removed.map(([x,y,w,h])=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="black"/>`).join('');
  const [x,y,w,h]=layer.box;
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="${x} ${y} ${w} ${h}"><defs><mask id="slots" maskUnits="userSpaceOnUse" x="0" y="0" width="${p.width}" height="${p.height}"><rect width="${p.width}" height="${p.height}" fill="white"/>${rects}</mask></defs><image width="${p.width}" height="${p.height}" xlink:href="${p.image}" mask="url(#slots)"/></svg>`;
  return {...layer,src:'data:image/svg+xml;base64,'+btoa(unescape(encodeURIComponent(svg)))};
 });
 if(artworkCache.size>5)artworkCache.clear();artworkCache.set(key,result);return result;
}
function place(cls,box,html){const [x,y,w,h]=box;return `<div class="${cls}" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px">${html}</div>`;}
function edit(t,a){return `<span class="editable" contenteditable="true" role="textbox" tabindex="0" spellcheck="false" ${a}>${esc(t)}</span>`;}
function hotelLimit(){const p=profile();if(p.dynamicRows)return $('perPage').value==='auto'?p.maxRows:Math.max(1,Math.min(p.maxRows,Number($('perPage').value)||p.rows));if(p.pairedTemplates)return p.rows;return $('perPage').value==='auto'?p.rows*(p.tableColumns||1):Math.max(1,Math.min(p.maxRows||100,Number($('perPage').value)||50));}
function splitTableColumns(ids,count){
 if(count<=1)return [ids];const total=ids.reduce((sum,i)=>sum+state.data.groups[i].hotels.length,0),target=Math.ceil(total/count),parts=[];let part=[],rows=0;
 for(const i of ids){const size=state.data.groups[i].hotels.length;if(part.length&&rows+size>target&&parts.length<count-1){parts.push(part);part=[];rows=0;}part.push(i);rows+=size;}parts.push(part);while(parts.length<count)parts.push([]);return parts;
}
function addHotelEventIcon(box,kind,size){
 if(!box||!['CHRISTMAS','HALLOWEEN'].includes(kind))return;
 const art=kind==='CHRISTMAS'
 ? '<path fill="#854521" d="M13 24h6v7h-6z"/><path fill="#057549" d="M16 3 6 15h4L4 22h5l-7 6h28l-7-6h5l-6-7h4Z"/><path fill="#ffbe14" d="m16 0 2 4 5 1-4 3 1 4-4-2-4 2 1-4-4-3 5-1Z"/><circle fill="#ff4836" cx="13" cy="15" r="2"/><circle fill="#ffd546" cx="20" cy="19" r="2"/><circle fill="#ff4836" cx="12" cy="24" r="2"/>'
 : '<path fill="#358439" d="M13 11Q12 4 21 1l2 4q-6 0-5 6Z"/><rect x="1" y="7" width="30" height="23" rx="11" fill="#ec6700"/><ellipse cx="16" cy="18" rx="10" ry="12" fill="#ff9417"/><path fill="#331632" d="m10 11-4 7h8Zm12 0-4 7h8ZM6 20l5 2 2-2 3 3 3-3 2 2 5-2q-10 14-20 0"/>';
 const img=document.createElement('img');
 img.alt=kind==='CHRISTMAS'?'🎄':'🎃';
 img.className='hotel-event-icon';
 img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 32 32">'+art+'</svg>');
 if(!box.matches('[data-banner-section]'))box.style.position='relative';
 box.style.paddingRight=(size+5)+'px';
 img.style.cssText='position:absolute;right:2px;top:50%;transform:translateY(-50%);pointer-events:none;width:'+size+'px;height:'+size+'px;max-height:96%;object-fit:contain';
 box.append(img);
}
function addHotelEventLegend(page,kind,profile){
 const region=page.querySelector('.data-region');
 if(!region)return;
 const [x,y,w,h]=profile.bodyColumns?.[0]||profile.body;
 const jahan=profile.style==='antalya-jahan'&&!profile.footerShift;
 const height=jahan?43:32;
 const box=jahan?(page.querySelector('.poster-infant-fare')?[545,1278,506,height]:[151,1278,900,height]):[x,y+h-height,w,height];
 if(!jahan)region.style.height=(h-height-2)+'px';
 renderHotelEventLegend(page,kind,box,jahan?22:Math.min(18,Math.floor(w/23)));
}
function renderHotelEventLegend(page,kind,box,fontSize){
 const text=kind==='CHRISTMAS'?'هتل‌های علامت‌دار برنامهٔ کریسمس دارند':'هتل‌های علامت‌دار برنامهٔ هالووین دارند';
 page.insertAdjacentHTML('beforeend',place('event-legend',box,'<span>'+text+'</span>'));
 const legend=page.querySelector('.event-legend');
 legend.style.cssText+=';position:absolute;z-index:2;box-sizing:border-box;display:flex;align-items:center;justify-content:center;direction:rtl;border:1px solid #e1b54c;border-radius:12px;background:#fff2c9;color:#102448;font-size:'+fontSize+'px;font-weight:800;white-space:nowrap';
 addHotelEventIcon(legend.firstChild,kind,fontSize+6);
}
function rowsHTML(ids,minimumRows=profile().rows){
 const p=profile(),cols=columns();let html='';for(const i of ids){const g=state.data.groups[i],visible=p.pairRows?g.hotels.slice(0,1):g.hotels;visible.forEach((h,hi)=>{html+='<tr class="data-row">';for(const c of cols){
  if(c.price||state.data.priceKeys.includes(c.key)){if(hi===0)html+=`<td class="price" rowspan="${visible.length}">${edit(priceText(g.prices[c.key],p.style.startsWith('antalya-')&&['child','small'].includes(c.key)?'\n':undefined),`data-group="${i}" data-price="${c.key}" aria-label="${esc(c.label)}"`)}</td>`;}
  else if(c.key==='service')html+=`<td class="service">${edit((h.stars&&profile().style!=='spain-combined'?h.stars+(h.service?' / ':''):'')+h.service,`data-group="${i}" data-hotel="${hi}" data-key="service" aria-label="خدمات هتل"`)}</td>`;
  else if(p.pairRows)html+=pairedHotelCell(g.hotels,i,c);
  else if(c.key==='starRoom')html+=`<td class="starRoom">${edit([h.stars,h.room].filter(Boolean).join(' / ')||'—',`data-group="${i}" data-hotel="${hi}" data-key="room" data-star-room aria-label="${esc(c.label)}"`)}</td>`;
  else if(c.key==='hotel'&&profile().numberedHotels)html+=`<td class="hotel"><div class="poster-numbered-hotel"><span class="poster-row-number">${i+1}</span>${edit(h.hotel||'—',`data-group="${i}" data-hotel="${hi}" data-key="hotel" aria-label="${esc(c.label)}"`)}</div></td>`;
  else if(c.key==='hotel'&&profile().style.startsWith('spain-')){const p=profile(),box=p.thumbnailBoxes?.[i]||p.thumbnailBoxes?.at(-1),photo=box?`<span class="hotel-thumb" style="width:${box[2]}px;height:${box[3]}px;background-image:url('${p.image}');background-size:${p.width}px ${p.height}px;background-position:-${box[0]}px -${box[1]}px"></span>`:'';html+=`<td class="hotel"><div class="hotel-wrap">${photo}${edit(h.hotel||'—',`data-group="${i}" data-hotel="${hi}" data-key="hotel" aria-label="نام هتل"`)}</div></td>`;}
  else html+=`<td class="${c.key}">${edit((c.key==='city'&&p.hotelArea?p.hotelArea(h):h[c.key])||'—',`data-group="${i}" data-hotel="${hi}" data-key="${c.key}" aria-label="${esc(c.label)}"`)}${c.key==='hotel'&&g.hotels.length>1&&profile().style!=='combined'?`<small class="city-note">${esc(h.city)}</small>`:''}</td>`;
 }html+='</tr>';});}
 const count=p.pairRows?ids.length:ids.reduce((s,i)=>s+state.data.groups[i].hotels.length,0);for(let n=count;n<minimumRows;n++)html+='<tr class="empty-row" aria-hidden="true">'+cols.map(()=>'<td></td>').join('')+'</tr>';return html;
}
function pairedHotelCell(hotels,index,column){
 const cell=(key,hotelIndex)=>edit(hotels[hotelIndex]?.[key]||'—',`data-group="${index}" data-hotel="${hotelIndex}" data-key="${key}" aria-label="${esc(column.label)}"`);
 const wrap=(content)=>`<td class="${column.key}">${content}</td>`;
 if(column.key==='hotelKuala')return wrap(`<div class="poster-numbered-hotel"><span class="poster-row-number">${index+1}</span>${cell('hotel',0)}</div>`);
 if(column.key==='hotelSingapore')return wrap(cell('hotel',1));
 const key=column.key==='hotelPair'?'hotel':'stars';
 if(key==='hotel')return wrap(`<div class="poster-hotel-pair"><span>${cell(key,0)}&nbsp;/</span> ${cell(key,1)}</div>`);
 return wrap(`<div class="poster-joined">${cell(key,0)}<span>/</span>${cell(key,1)}</div>`);
}
function thailandSchedule(p){
 if(!state.data||!p.style.startsWith('thailand-'))return '';
 if(p.style==='thailand-pattaya'){
  const days=state.cards.flightDays?.value||'—',out=state.cards.departureTime?.value||'—',back=state.cards.returnTime?.value||'—';
  const changes=$('adjustments').value.replace(/افزایش\s*نرخ\s*([0-9۰-۹.,٬]+)\s*([0-9۰-۹]+\s*مهر\s*-\s*[0-9۰-۹]+\s*مهر)/g,(_,amount,dates)=>`${dates}: ${moneyText(amount)} تومان`).replace(/([0-9۰-۹-]+)\s*(مهر)\s*([0-9۰-۹]+)\s*میلیون\s*افزایش\s*نرخ/g,(_,dates,month,amount)=>`${dates.replace(/-/g,'، ')} ${month}: ${moneyText(Number(latin(amount))*1000000)} تومان`);
  return place('thai-increase-slot',[149,879,265,64],esc(prettyFa(changes||'—')))+place('thai-flight-info-slot',[430,879,256,64],`<span>روزهای پرواز: ${esc(prettyFa(days))}</span><span>رفت: ${esc(prettyFa(out))} | برگشت: ${esc(prettyFa(back))}</span>`);
 }
 const capacity=p.rateCount||0,all=state.data.flightRates||[],rates=all.length>capacity?all.filter((rate,i)=>all.findIndex(other=>other.date===rate.date&&other.value===rate.value)===i):all;
 const [left,top,width]=p.adjustmentsBox,y=top+(p.style==='thailand-phuket'?23:26),height=p.style==='thailand-phuket'?55:68;
 return place('thai-rate-grid',[left+4,y,width-8,height],Array.from({length:capacity},(_,i)=>{
  const rate=rates[i],price=rate?moneyText(rate.value):'—';
  return `<div class="thai-rate-slot"><span>${esc(prettyFa(rate?.date||'—'))}</span><b>${esc(price)}</b><small>${esc(rate?.unit||'')}</small></div>`;
 }).join('')).replace('style="',`style="--rate-count:${capacity};`);
}
function extraTableHeight(p,ids) {
 if(p.dynamicRows && state.data && ids?.length){
  const count=ids.reduce((sum,id)=>sum+state.data.groups[id].hotels.length,0);
  return Math.round(count*p.body[3]/p.rows)-p.body[3];
 }
 const count = state.data?.groups.length || 0;
 return p.tallTable && count > 20 ? 260 : 0;
}
function makePage(ids,num,total){
 const p=profile(),cols=state.data?columns():[],tableGroups=state.data?splitTableColumns(ids,p.tableColumns||1):[],page=document.createElement('article');page.className='package-page '+p.style;page.style.width=p.width+'px';page.style.height=(p.height+extraTableHeight(p,ids))+'px';page.style.setProperty('--table-color',$('tableColor').value);
 if(state.data&&Math.max(...tableGroups.map(group=>group.reduce((n,i)=>n+state.data.groups[i].hotels.length,0)))>p.rows)page.classList.add('dense-table');
 const extra = extraTableHeight(p,ids), tableEnd = extra ? p.body[1] + p.body[3] : 0;
 const artwork = staticArt().flatMap(layer => {
  const [x,y,w,h] = layer.box;
  if (!extra || !layer.crop) return [layer];
  // For a shorter table, remove the unused artwork band. For a taller
  // table, split the crop so that its footer portion can move intact.
  const cutStart=tableEnd+Math.min(0,extra);
  const clipped=(from,to)=>{
   const top=Math.max(y,from),bottom=Math.min(y+h,to);
   return bottom>top?[{...layer,box:[x,top,w,bottom-top],sourceY:(layer.sourceY??y)+top-y}]:[];
  };
  return [...clipped(0,cutStart),...clipped(tableEnd,Infinity)];
 });
 let html=artwork.map(layer=>{
  const [x,y,w,h]=layer.box;
  if(layer.paper)return place('poster-paper '+layer.paper,layer.box,'');
  if(layer.crop)return place('poster-art-crop',layer.box,'<img alt="" src="'+layer.src+'" style="'+(layer.zoom?'transform-origin:'+(x+w/2)+'px '+(y+h/2)+'px;transform:scale('+layer.zoom+');':'')+'left:'+(-x)+'px;top:'+(-(layer.sourceY??y))+'px;width:'+p.width+'px;height:'+(p.artworkHeight||p.height)+'px">');
  return '<img class="template-art" data-layer="'+layer.key+'" style="left:'+x+'px;top:'+y+'px;width:'+w+'px;height:'+h+'px" src="'+layer.src+'" alt="'+layer.label+'">';
 }).join('');
 if (extra > 0) {
  const [left,top,width,height] = p.body;
  const scaleY = (height+extra)/height;
  if (left > 100) {
   html += place('poster-art-crop', [0,top,left,height+extra],
    '<img alt="" src="'+p.image+'" style="left:0;top:'+(-top*scaleY)+'px;width:'+p.width+'px;height:'+((p.artworkHeight||p.height)*scaleY)+'px">');
  } else {
   html += place('poster-paper paired-table-extension'+(p.dynamicRows?' niyayesh-table-extension':''), [0,tableEnd,p.width,extra], '');
  }
 }
 const airlineBox=posterAirlineBox(p);
 if(airlineBox&&(state.data.airlineLogo||state.data.airline))
  html+=place('poster-airline-mark',airlineBox,state.data.airlineLogo?'<img alt="'+esc(state.data.airline)+'" src="'+esc(state.data.airlineLogo)+'">':esc(state.data.airline));
 if(p.azarPoster){
  const source=TEMPLATES[p.artworkSource];
  const art=LAYER_GEOMETRY[p.artworkSource];
  const crop=(key,box)=>{
   const [x,y,w,h]=art[key],scale=Math.min(box[2]/w,box[3]/h);
   const width=Math.round(w*scale),height=Math.round(h*scale);
   return place('azar-logo',[box[0]+(box[2]-width)/2,box[1],width,height],'')
    .replace('<div','<div role="img" aria-label="'+(key==='agency'?'جهان باستان':'ایران ایرتور')+'"')
    .replace('style="',`style="background-image:url('${source.image}');background-size:${source.width*scale}px ${source.height*scale}px;background-position:${-x*scale}px ${-y*scale}px;`);
  };
  const sideScale=1224/art.left[3];
  html+=`<div class="azar-side" style="background-image:url('${source.image}');background-size:${source.width*sideScale}px ${source.height*sideScale}px"></div>`;
  html+=crop('agency',LAYER_GEOMETRY[p.style].agency)+(state.data?.sourceId?'':crop('airline',LAYER_GEOMETRY[p.style].airline));
 }
 if(state.data){const boxes=p.bodyColumns||[p.body];html+=tableGroups.map((group,index)=>place(`data-region data-region-${index+1}`,boxes[index],`<table class="data-table" style="font-size:${$('fontSize').value}px" aria-label="قیمت هتل‌ها${tableGroups.length>1?'، ستون '+fa(index+1):''}"><colgroup>${cols.map(c=>`<col style="width:${c.width}%">`).join('')}</colgroup><tbody>${rowsHTML(group,p.minRows??p.rows)}</tbody></table>`)).join('');}
 if(state.data||window.PackageEditor?.needs('date'))html+=place('date-slot',p.date,esc((p.posterDate||posterDate)($('date').value)||(window.PackageEditor?.hasText('date')?'':'—')));if(p.durationBox&&(state.data||window.PackageEditor?.needs('duration')))html+=place('duration-slot',p.durationBox,esc((p.posterDuration||prettyFa)($('duration').value).replace(/[()]/g,'')));if(hasCustomTitle())html+=place('title-slot'+(p.titleClass?' '+p.titleClass:''),p.titleBox,esc($('title').value));
 if(p.style==='combined'&&(state.data||$('stays').value||['stays','infant','infantLabel','infantValue','infantUnit'].some(k=>window.PackageEditor?.needs(k)))){html+=place('stays-slot',p.staysBox,esc(prettyFa($('stays').value)));html+=place('infant-slot',p.infantBox,`<span>${esc($('infantLabel').value)}:</span> <b>${esc(moneyText($('infantValue').value))}</b> <small>${esc($('infantValue').value?$('infantUnit').value:'')}</small>`);}
 html+=window.PackageCards?.artwork()||'';
 for(const slot of p.charterFooter?[]:p.cardSlots){if(!state.data&&!window.PackageEditor?.needs('value_'+slot.key)&&!window.PackageEditor?.needs('unit_'+slot.key))continue;const c=state.cards[slot.key]||{},value=p.style.startsWith('thailand-')&&slot.key==='flightDays'?String(c.value||'').replace(/سه\s*شنبه\s*ها?\s*و\s*پنج\s*شنبه\s*ها?/,'سه‌شنبه و پنج‌شنبه').replace(/سه\s*شنبه\s*هر\s*هفته/,'هر سه‌شنبه'):moneyText(c.value);html+=place('value-slot value-'+slot.key,cardValueBox(p,slot),`${p.azarPoster&&!window.PackageCards?.active?`<span class="azar-card-label" data-section="label_${slot.key}">${esc(window.PackageCards?.title(slot)??slot.label)}</span>`:''}<b>${esc(p.style.startsWith('spain-')?prettyFa(moneyText(c.value)):value)}</b>${!unavailable(c.value)?`<small>${esc(window.PackageEditor?.hasText('unit_'+slot.key)?(c.unit??''):(c.unit??'تومان'))}</small>`:''}`);}
 if(p.charterFooter&&state.data)html+=p.footer(state.cards,$('date').value,$('adjustments').value,state.data);
 html+=thailandSchedule(p);
 if(p.servicesBox&&servicesText()){
  const copy=servicesText().replace(/\s*\n\s*/g,' · ');
  if(p.servicesFrame)html+=place('poster-services-frame',p.servicesBox,'');
  html+=place('services-slot',p.servicesBox,esc(p.style.endsWith('-jahan')?copy.replace(/\s+·\s+/g,'، '):copy));
 }
 if(p.notesBox&&state.data)html+=place('notes-slot',p.notesBox,esc($('notes').value||'—'));
 if(p.adjustmentsBox&&state.data&&!p.style.startsWith('thailand-'))html+=place('adjustments-slot',p.adjustmentsBox,esc(prettyFa($('adjustments').value)||(p.azarPoster?prettyFa($('stays').value):'')||'—'));
 if(state.data&&(!p.pairedTemplates||p.redrawHeader||p.style.startsWith('antalya-'))&&(p.azarPoster||p.redrawHeader||(p.referenceColumns?cols.map(c=>c.key).join()!==p.referenceColumns.join():cols.length!==p.columns.length)||window.PackageEditor?.customHeader()))html+=(p.headerBoxes||[headerBox()]).map(box=>place('custom-header',box,cols.map(c=>`<span data-section="header_${c.key}" style="width:${c.width}%">${esc(window.PackageEditor?.text('header_'+c.key,c.label)??c.label)}</span>`).join(''))).join('');
 else if(p.childBedHeader)html+=p.childBedHeader();
 if(p.azarPoster)html+=`<div class="azar-footer"><span>jahanbastan.ir　|　@jahanbastan.co</span></div>`;
 if(total>1)html+=`<div class="page-stamp">${fa(num)} / ${fa(total)}</div>`;page.innerHTML=html+(window.PackageEditor?.overlays()||'');
 if (extra) {
  for (const element of page.children) {
   const top = parseFloat(element.style.top);
   if (top < tableEnd || !Number.isFinite(top) || element.classList.contains('paired-table-extension')) continue;
   element.style.top = (top+extra)+'px';
  }
  const region = page.querySelector('.data-region');
  if (region) region.style.height = (p.body[3]+extra)+'px';
 }
 let pageEvent;
 for(const el of page.querySelectorAll('[data-key="hotel"][data-group][data-hotel]')){
  const h=state.data.groups[Number(el.dataset.group)]?.hotels[Number(el.dataset.hotel)];
  if(h?.eventKind)pageEvent=h.eventKind;
  addHotelEventIcon(el.closest('td'),h?.eventKind,20);
 }
 if(pageEvent)addHotelEventLegend(page,pageEvent,p);
 window.PackageEditor?.decorate(page);return page;
}
// A short pair should leave its unused line to a longer pair. Let the browser
// distribute the rows, then reduce only the hotel column if the page is full.
function fitHotelPairs(pairs){
 const region=pairs[0].closest('.data-region'), table=region.querySelector('table');
 let size=Number(pairs[0].querySelector('.editable').dataset.editorSize||profile().columnFonts.hotelPair);
 const minimum=Math.min(size,16);
 for(const pair of pairs){
  // The column editor also sets sizes directly on each editable span.
  for(const name of pair.querySelectorAll('.editable'))name.style.removeProperty('font-size');
 }
 for(;;){
  for(const pair of pairs)pair.style.fontSize=size+'px';
  if(table.offsetHeight<=region.clientHeight+1)break;
  // Only names wider than an entire column need a break within a hotel name.
  const longPairs=pairs.filter(pair=>[...pair.children].some(el=>el.offsetHeight>size+1));
  for(const pair of longPairs)pair.classList.add('wrap-names');
  if(size<=minimum||table.offsetHeight<=region.clientHeight+1)break;
  for(const pair of longPairs)pair.classList.remove('wrap-names');
  size=Math.max(minimum,size-.5);
 }
}
function fitText(page){
 const minSize=profile().minFont||8,fixedRows=page.classList.contains('antalya-niyayesh');
 if(fixedRows){
  for(const region of page.querySelectorAll('.data-region')){
   const table=region.querySelector('.data-table');
   if(table?.rows.length)table.style.setProperty('--poster-row-height',region.clientHeight/table.rows.length+'px');
  }
 }
 for(const el of page.querySelectorAll('.data-table [contenteditable]')){
  if(el.closest('.poster-hotel-pair'))continue;
  const region=el.closest('.data-region'),table=region.querySelector('table'),rowCount=table.rows.length||1,tableStyle=getComputedStyle(table),spacing=tableStyle.borderCollapse==='collapse'?0:parseFloat(tableStyle.borderSpacing.split(' ').at(-1)||0),rowHeight=(region.clientHeight-spacing*(rowCount+1))/rowCount;
  let size=Number(el.dataset.editorSize||profile().columnFonts?.[el.closest('td').className]||$('fontSize').value);if(el.closest('.room')&&!el.dataset.editorSize&&!profile().pairedTemplates)size=Math.min(size,12);el.style.fontSize=size+'px';
  const cell=el.closest('td'),style=getComputedStyle(cell),lineRatio=parseFloat(getComputedStyle(el).lineHeight)/size||1.16,note=cell.querySelector('.city-note');
  const available=(rowHeight*cell.rowSpan-parseFloat(style.paddingTop)-parseFloat(style.paddingBottom)-parseFloat(style.borderTopWidth)-parseFloat(style.borderBottomWidth)-(note?.offsetHeight||0));
  if(fixedRows)el.style.maxHeight=Math.max(0,Math.floor(available))+'px';
  size=Math.min(size,Math.max(minSize,Math.floor(available/lineRatio*4)/4));el.style.fontSize=size+'px';
  for(let n=0;n<160&&(el.scrollWidth>el.clientWidth+1||el.scrollHeight>available+1)&&size>minSize;n++){size=Math.max(minSize,size-.25);el.style.fontSize=size+'px';}
 }
 const hotelPairs = [...page.querySelectorAll('.poster-hotel-pair')];
 if(hotelPairs.length)fitHotelPairs(hotelPairs);
 const datesSlot=page.querySelector('.date-slot');
 if(datesSlot && /،| و /.test(datesSlot.textContent)){
  datesSlot.style.whiteSpace='normal';
  datesSlot.style.textWrap='balance';
  datesSlot.style.lineHeight='1.25';
 }
 for(const el of page.querySelectorAll('.poster-flight,.title-slot,.date-slot,.duration-slot,.stays-slot,.infant-slot,.services-slot,.notes-slot,.adjustments-slot,.value-slot b,.value-slot small,.editor-text,.custom-header span,.thai-rate-slot,.thai-increase-slot,.thai-flight-info-slot,.charter-schedule,.poster-band,.poster-schedule,.kuala-airline,.kuala-penang-airline,.kuala-penang-stays')){let size=parseFloat(getComputedStyle(el).fontSize);for(let n=0;n<140&&(el.scrollWidth>el.clientWidth+2||el.scrollHeight>el.clientHeight+2)&&size>9;n++){size-=1;el.style.fontSize=size+'px';}}
 for(const el of page.querySelectorAll('.poster-money b')) {
  let size=parseFloat(getComputedStyle(el).fontSize);
  while(el.scrollWidth>el.clientWidth+1&&size>12){size--;el.style.fontSize=size+'px';}
 }
 return hotelPairs.every(pair=>pair.scrollWidth<=pair.clientWidth+1)&&[...page.querySelectorAll('.data-region')].every(item=>item.querySelector('table').getBoundingClientRect().height<=item.getBoundingClientRect().height+2)&&[...page.querySelectorAll('.date-slot,.title-slot,.stays-slot,.infant-slot,.services-slot,.notes-slot,.adjustments-slot,.value-slot,.editor-text,.custom-header span,.thai-rate-grid,.thai-increase-slot,.thai-flight-info-slot,.charter-schedule,.poster-band,.poster-schedule,.kuala-airline,.kuala-penang-airline,.kuala-penang-stays')].every(e=>e.scrollWidth<=e.clientWidth+2&&e.scrollHeight<=e.clientHeight+2);
}
function unmarkedPrices(){return state.data?.groups.some(g=>Object.values(g.prices).some(c=>!unavailable(c.value)&&!c.currency&&!/€|\$|تومان|ریال|یورو|دلار/.test(String(c.value))))||false;}
function updateDownloadNotice(){
 if(profile().gallery)return;
 const notice=$('downloadNotice');if(!notice)return;
 const currencyNeeded=unmarkedPrices()&&!$('unit').value,pending=!!window.PackageEditor?.pending,reasons=[];
 if(!state.data)reasons.push(state.lastError?'فایل منبع وارد نشده است؛ پیام خطا را در همین بخش بررسی کن.':'برای دانلود، ابتدا فایل اکسل یا Word را انتخاب کن.');
 else if(state.busy)reasons.push('در حال ساخت فایل؛ چند لحظه صبر کن…');
 else if(pending)reasons.push('در حال آماده‌سازی فونت و تصاویر…');
 else{
  if(currencyNeeded)reasons.push('برای فعال شدن دانلود، واحد قیمت‌های بدون نماد را انتخاب کن.');
  if(state.layoutError)reasons.push('بخشی از متن در کادر جا نمی‌شود. اندازهٔ متن یا طول آن را کمتر کن.');
 }
 $('downloadReason').textContent=reasons.join(' ');notice.hidden=!reasons.length;
 $('downloadCurrencyLabel').hidden=!state.data||!currencyNeeded||state.busy;
 $('downloadUnit').value=$('unit').value;$('downloadUnit').disabled=state.busy||!state.data;
 $('downloadFixLayout').hidden=!state.data||!state.layoutError||state.busy;
 notice.classList.toggle('needs-input',!!state.data&&!state.busy&&(currencyNeeded||state.layoutError));
}
function showLayoutIssue(){
 const elements=[...document.querySelectorAll('.package-page .date-slot,.package-page .title-slot,.package-page .services-slot,.package-page .value-slot,.package-page .editor-text,.package-page .custom-header span')].filter(e=>e.scrollWidth>e.clientWidth+2||e.scrollHeight>e.clientHeight+2);
 for(const region of document.querySelectorAll('.data-region'))if(region.querySelector('table').getBoundingClientRect().height>region.getBoundingClientRect().height+2)elements.push(region);
 const target=elements[0];for(const el of elements)el.classList.add('layout-issue');
 if(target){target.scrollIntoView({block:'center',behavior:'smooth'});if(target.dataset.section&&[...$('textSection').options].some(o=>o.value===target.dataset.section)){$('textSection').value=target.dataset.section;$('textSection').dispatchEvent(new Event('change'));}}
}
function updateWarnings(){
 if(profile().gallery){window.PackageGallery?.render();return;}
 const warnings=[...(state.data?.warnings||[])],unknown=unmarkedPrices();

 const missing=state.data&&!state.data.saleTableOnly?profile().cardSlots.filter(s=>unavailable(state.cards[s.key]?.value)).map(s=>window.PackageCards?.title(s)??s.label):[];if(missing.length)warnings.push('این مبالغ در شیت منبع نبودند و با «—» نمایش داده می‌شوند: '+missing.join('، '));if(state.layoutError)warnings.push('بخشی از متن در فضای قالب جا نمی‌شود؛ اندازهٔ متن یا تعداد گزینه‌ها را کاهش بده.');
 $('warnings').replaceChildren(...warnings.map(t=>{const p=document.createElement('p');p.textContent=t;return p;}));const blocked=!state.data||state.busy||window.PackageEditor?.pending||state.layoutError||unknown&&!$('unit').value;$('png').disabled=blocked;$('pdf').disabled=blocked;for(const button of brandButtons)button.disabled=state.busy;updateDownloadNotice();
}
function drawCards(){return ScrollPosition.keep(()=>drawCardsContents());}
 function drawCardsContents(){
 const host=$('cards');host.replaceChildren();for(const slot of profile().cardSlots){
  const v=state.cards[slot.key]||{value:'',unit:'تومان'},label=window.PackageCards?.title(slot)??slot.label,div=document.createElement('div');div.className='card-edit';
  div.innerHTML=`<div class="card-edit-head"><label for="card-title-${slot.key}">عنوان کادر</label><button type="button" data-remove-card="${slot.key}" aria-label="حذف کادر ${esc(label)}">حذف</button></div><input id="card-title-${slot.key}" data-card-title="${slot.key}" aria-label="عنوان کادر ${esc(slot.label)}" value="${esc(label)}" maxlength="100"><div class="two"><input data-card="${slot.key}" aria-label="مبلغ ${esc(label)}" value="${esc(v.value)}" placeholder="درج نشده" dir="ltr"><select data-card-unit="${slot.key}" aria-label="واحد ${esc(label)}"><option>تومان</option><option>ریال</option><option value="€">یورو</option><option value="$">دلار</option></select></div><small>${v.ref&&state.data?'منبع: '+esc(state.data.sheetName)+'!'+esc(v.ref):'قابل تکمیل دستی'}</small>`;
  div.querySelector('[data-remove-card]').disabled=!!profile().fixedCardSlots;
  const select=div.querySelector('select'),unit=v.unit??'تومان';if(![...select.options].some(o=>o.value===unit))select.add(new Option(unit||'بدون واحد',unit));select.value=unit;host.append(div);
  if(v.normalization){const note=document.createElement('small');note.textContent='گروه‌بندی اصلاح‌شده: '+v.normalization.original+' ← '+v.normalization.corrected;div.append(note);}
 }
 window.PackageCards?.syncTitles();
}
const brandButtons=[...$('paired-png').querySelectorAll('[data-brand]')];
$('charterExcel').addEventListener('click',()=>{
 if(!state.data||state.busy)return;
 document.activeElement?.blur();
 try{CharterExport.save(state.data.groups,state.cards,$('unit').value,state.data.exportDetails);reportPackageExport('charter',true);}
 catch(error){reportPackageExport('charter',false);message(error.message,true);}
});
function syncPosterDownloadButtons(){
 $('charterExcel').disabled=!state.data?.groups?.length||state.busy;
 const current=profile(),paired=!!current.pairedTemplates;
 $('pdf').hidden=paired;
 $('paired-png').hidden=!paired;
 $('png').classList.toggle('primary',paired);
 const label=paired?'دانلود PNG':'PNG';
 if($('png').textContent!==label)$('png').textContent=label;
 for(const button of brandButtons){
  button.setAttribute('aria-pressed',String(paired&&!state.reference&&current.style.endsWith('-'+button.dataset.brand)));
 }
}
function previewBrand(brand){
 if(state.busy)return;
 const target=profile().pairedTemplates?.find(id=>id.endsWith('-'+brand));
 if(!target)return;
 document.activeElement?.blur();
 state.reference=false;
 $('reference').textContent='نمایش مرجع';
 const current=profile();
 if($('template').value!==target){
  const defaultFont=Number($('fontSize').value)===current.font;
  const defaultColor=$('tableColor').value===current.color;
  syncTemplateCountry(target);
  if(defaultFont)$('fontSize').value=profile().font;
  if(defaultColor)$('tableColor').value=profile().color;
  if(!state.data)$('title').value=profile().title;
  drawCards();
 }
 render();
}
function render(){return ScrollPosition.keep(()=>renderContents());}
 function renderContents(){
 syncPosterDownloadButtons();
 if(state.reference)window.PackageColumns.sync(null);
 if(profile().gallery){window.PackageGallery?.render();return;}window.PackageGallery?.leave();
 $('combinedFields').hidden=profile().style!=='combined';const host=$('pages');host.replaceChildren();host.classList.toggle('show-layers',!!$('showLayers')?.checked);state.layoutError=false;const p=profile();const scale=Math.min(1,Math.max(1,host.clientWidth-4)/p.width);
 $('reference').disabled=!!p.azarPoster;if(!p.azarPoster&&(state.reference||(!state.data&&!window.PackageEditor))){const img=document.createElement('img');img.src=p.referenceImage||p.image;img.className='reference-image';img.alt='مرجع '+p.label;img.style.maxWidth=p.width+'px';host.append(img);if(!state.data)$('summary').textContent='نمایش مرجع؛ برای جایگزینی قیمت‌ها اکسل یا Word را وارد کن.';updateWarnings();return;}
 if(!state.data){const page=makePage([],1,1),wrap=document.createElement('div'),zoom=document.createElement('div');wrap.className='page-wrap';wrap.style.width=p.width*scale+'px';wrap.style.height=parseFloat(page.style.height)*scale+'px';zoom.className='page-scale';zoom.style.transform=`scale(${scale})`;zoom.append(page);wrap.append(zoom);host.append(wrap);fitText(page);$('summary').textContent='پیش‌نمایش قالب؛ برای ساخت خروجی، اکسل یا Word را وارد کن.';window.PackageEditor?.sync();updateWarnings();return;}
 const chunks=[];let chunk=[],rows=0;const limit=hotelLimit();for(let i=0;i<state.data.groups.length;i++){const count=p.pairRows?1:state.data.groups[i].hotels.length;if(chunk.length&&rows+count>limit){chunks.push(chunk);chunk=[];rows=0;}chunk.push(i);rows+=count;}if(chunk.length)chunks.push(chunk);
 // Reflow groups using their actual rendered height; paired hotels remain together.
 for(let ci=0;ci<chunks.length;ci++){
  const moved=[];
  while(chunks[ci].length>1){
   const trial=makePage(chunks[ci],1,1);host.append(trial);fitText(trial);
   const fits=[...trial.querySelectorAll('.data-region')].every(region=>region.querySelector('table').getBoundingClientRect().height<=region.getBoundingClientRect().height+2);
   trial.remove();if(fits)break;moved.unshift(chunks[ci].pop());
  }
  if(moved.length){
   // Try the next sheet before creating a page just for overflow hotel pairs.
   const next=chunks[ci+1];
   if(p.pairRows&&next&&moved.length+next.length<=limit)next.unshift(...moved);
   else chunks.splice(ci+1,0,moved);
  }
 }
 chunks.forEach((ids,n)=>{const page=makePage(ids,n+1,chunks.length),wrap=document.createElement('div'),zoom=document.createElement('div');wrap.className='page-wrap';wrap.style.width=p.width*scale+'px';wrap.style.height=parseFloat(page.style.height)*scale+25+'px';zoom.className='page-scale';zoom.style.transform=`scale(${scale})`;zoom.append(page);wrap.append(zoom);const caption=document.createElement('div');caption.className='page-counter';caption.style.cssText=`position:absolute;top:${parseFloat(page.style.height)*scale}px;width:100%`;caption.textContent=`${fa(n+1)} / ${fa(chunks.length)}`;wrap.append(caption);host.append(wrap);if(!fitText(page))state.layoutError=true;});
 $('summary').textContent=`${fa(state.data.groups.length)} گزینه • ${fa(chunks.length)} صفحه • منبع: ${state.data.sheetName}`;window.PackageEditor?.sync();updateWarnings();
}
function normalizeFooterCards(){if(profile().footerMoney)for(const card of Object.values(state.cards)){const v=profile().footerMoney(card);card.value=v.value.replace(/,/g,'');card.unit=v.unit;}}
function selectTemplate(value){$('template').value=value;syncPosterDownloadButtons();if(profile().gallery){state.reference=false;if(state.data && window.PackageGallery?.reuseWorkbook(value,state.data))return;window.PackageGallery?.activate();return;}const alignScope=document.getElementById('packageAlignAll');if(alignScope)alignScope.checked=false;normalizeFooterCards();if(state.data)window.PackageCards?.includeSource(state.data.cards);else $('title').value=profile().title;$('fontSize').value=profile().font;$('tableColor').value=profile().color;drawCards();render();}
function applyData(d){state.data=d;window.ComboBanner?.importPricing(d);state.cards=window.PackageCards?.dataForImport(d.cards)||structuredClone(d.cards);state.reference=false;$('reference').textContent='نمایش مرجع';const winterTemplate={'malaysia-kuala':'package-jahan-kuala-winter','malaysia-singapore-azar':'package-nss-singapore-winter'}[d.template];
 if(!state.templatePinned && winterTemplate && /^(?:28|۲۸)\s*آذر$/.test(d.date))syncTemplateCountry(winterTemplate);
 else if(d.template&&!state.templatePinned)syncTemplateCountry(d.template);
 syncPosterDownloadButtons();
 if(window.PackageGallery?.importWorkbook($('template').value,d)){message(d.sheetName+' · '+fa(d.groups.length)+' هتل');return;}
 normalizeFooterCards();
 window.PackageCards?.includeSource(d.cards);$('title').value=d.title||profile().title;$('date').value=d.date;$('duration').value=d.duration;$('stays').value=d.stays||'';$('infantValue').value=d.cards.infant?.value??'';$('infantUnit').value=d.cards.infant?.unit??'';$('notes').value=d.notes;$('adjustments').value=d.adjustments||'';$('services').value=d.services||'';$('unit').value=d.template?.startsWith('malaysia-')||d.template?.startsWith('kuala-')||d.template?.startsWith('thailand-')?'$':d.template?.startsWith('spain-')||d.template==='antalya-airtour'?'€':'';$('fontSize').value=profile().font;$('tableColor').value=profile().color;drawCards();render();message(`${fa(d.groups.length)} گزینه و ${fa(Object.values(d.cards).filter(c=>!unavailable(c.value)).length)} کادرِ پایین صفحه از «${d.sheetName}» وارد شد؛ متن‌ها و نرخ‌ها قابل ویرایش‌اند.`);}
async function importFile(file){
 if(!file||state.busy)return;if(!/\.(xlsx|docx)$/i.test(file.name)){message('فایل XLSX یا DOCX انتخاب کن.',true);return;}state.lastError='';const id=++state.importId;window.PackageCards?.rememberCustom();state.data=null;state.reference=false;state.cards={};updateWarnings();message('در حال خواندن فایل…');
 try{const bytes=new Uint8Array(await file.arrayBuffer());if(id!==state.importId)return;state.bytes=bytes;state.fileName=file.name;
  if(/\.docx$/i.test(file.name)){$('sheet').replaceChildren(new Option('فایل Word','word'));$('sheet').value='word';$('sheet').disabled=true;$('fileinfo').textContent=file.name;applyData(WordPackage.parse(bytes,{fileName:file.name}));}
  else{const names=PKJ.list(bytes);$('sheet').replaceChildren(...names.map(n=>{const o=document.createElement('option');o.value=n;o.textContent=n;return o;}));$('sheet').disabled=false;const chosen=PKJ.choose(names);if(!chosen)throw Error('شیت خروجی را از فهرست انتخاب کن.');$('sheet').value=chosen;$('fileinfo').textContent=file.name;applyData(PKJ.parse(bytes,{sheetName:chosen,fileName:file.name}));}
 }catch(e){message(e.message||'فایل قابل خواندن نیست.',true);render();}
}
function commitEdit(el){
 if(el.dataset.group===undefined||!state.data)return;const g=state.data.groups[Number(el.dataset.group)],t=(el.closest('.poster-hotel-pair')&&!el.childElementCount?el.textContent:el.innerText).replace(/[\r\n]/g,' ').trim().slice(0,220);
 if(el.dataset.price){const c=g.prices[el.dataset.price]??=(profile().pairedTemplates?{parts:[]}:{value:'',currency:''});if(c.parts&&profile().charterFooter){try{const parts=window.CharterPackageInput.money({value:t});if(parts.length)c.parts=parts;}catch(error){message(error.message,true);}return;}if(c.parts){const tokens=latin(t).split('+').map(part=>part.trim().replace(/[,٬]/g,'').match(/^(0|[1-9]\d{0,23})(\.\d{1,2})?\s+([A-Z]{3})$/));if(tokens.every(Boolean)){c.parts=tokens.map(match=>({amount:match[1]+(match[2]||''),currencyCode:match[3]}));}return;}const currency=t.match(/€|\$|تومان|ریال|یورو|دلار/)?.[0]||'',spain=profile().style.startsWith('spain-');if(spain)c.suffix=/نرخ\s*پرواز/.test(t)?'+ نرخ پرواز':'';const clean=latin(spain?t.replace(/\+?\s*نرخ\s*پرواز/g,''):t).replace(/€|\$|تومان|ریال|یورو|دلار/g,'').replace(/[,٬]/g,'').replace(/٫/g,'.').trim();c.value=/^-?\d+(\.\d+)?$/.test(clean)?Number(clean):clean;c.currency=currency.replace('یورو','€').replace('دلار','$');if(c.decimals===0&&/\.\d/.test(clean))c.decimals=2;}
 else{const h=g.hotels[Number(el.dataset.hotel)];if(el.hasAttribute('data-star-room')){const rating=/^([1-5]\*)\s*\/\s*/.exec(t);h.stars=rating?.[1]||'';h.room=t.slice(rating?.[0].length||0);}else h[el.dataset.key]=t;if(el.dataset.key==='service'&&profile().style!=='spain-combined')h.stars='';}
}
// Formatting a column must not round-trip an untouched display price through the parser.
$('pages').addEventListener('input',e=>{if(e.target.matches('.data-table .editable'))e.target.dataset.edited='true';});
$('pages').addEventListener('focusout',e=>{if(e.target.matches('[contenteditable]')){
 if(e.target.matches('.data-table .editable')&&!e.target.dataset.edited)return;if(e.target.dataset.section&&window.PackageEditor?.commitInline(e.target))return;commitEdit(e.target);render();}});$('pages').addEventListener('keydown',e=>{if(e.target.matches('[contenteditable]')&&e.key==='Enter'&&!e.shiftKey){e.preventDefault();e.target.blur();}});$('pages').addEventListener('paste',e=>{if(e.target.matches('[contenteditable]')){e.preventDefault();document.execCommand('insertText',false,e.clipboardData.getData('text/plain'));}});
$('cards').addEventListener('input',e=>{
 const titleKey=e.target.dataset.cardTitle;if(titleKey){window.PackageEditor?.setCardText('label_'+titleKey,e.target.value);}
 else{const key=e.target.dataset.card||e.target.dataset.cardUnit;if(!key)return;const field=e.target.dataset.card?'value':'unit';state.cards[key]||={value:'',unit:'تومان'};state.cards[key][field]=e.target.value;window.PackageEditor?.setCardText(field+'_'+key,e.target.value);}
 state.reference=false;$('reference').textContent='نمایش مرجع';render();
});
$('excel').addEventListener('change',e=>importFile(e.target.files[0]));$('sheet').addEventListener('change',()=>{if(/\.docx$/i.test(state.fileName))return;try{applyData(PKJ.parse(state.bytes,{sheetName:$('sheet').value,fileName:state.fileName}));}catch(e){state.data=null;message(e.message,true);render();}});$('templateCountry').addEventListener('change',()=>{state.templatePinned=true;selectTemplate(syncTemplateOptions($('templateCountry').value));});$('template').addEventListener('change',()=>{state.templatePinned=true;selectTemplate($('template').value);});
for(const t of ['dragover','dragenter'])$('dropzone').addEventListener(t,e=>{e.preventDefault();$('dropzone').classList.add('drag');});for(const t of ['dragleave','drop'])$('dropzone').addEventListener(t,e=>{e.preventDefault();$('dropzone').classList.remove('drag');if(t==='drop')importFile(e.dataTransfer.files[0]);});
for(const key of ['title','date','duration','stays','infantLabel','infantValue','infantUnit','unit','perPage','notes','adjustments','services','fontSize','tableColor'])$(key).addEventListener('input',render);$('showLayers').addEventListener('change',render);$('resetStyle').addEventListener('click',()=>selectTemplate($('template').value));$('reference').addEventListener('click',()=>{state.reference=!state.reference;$('reference').textContent=state.reference?'بازگشت به پکیج':'نمایش مرجع';render();});let resizeTimer;window.addEventListener('resize',()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(render,150);});
function download(blob,name,direct=false){if(dailyCacheFrame){dailyBlob=blob;return;}if(!direct&&window.RubiMobileOutput?.open([{blob,name}]))return;const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
async function capturePackage(type, stage, name, scale, publish) {
 const p=profile(), pages=[...$('pages').querySelectorAll('.package-page')];
 const pdf=type==='pdf'?new jspdf.jsPDF({unit:'pt',format:[p.width*.75,parseFloat(pages[0].style.height)*.75],orientation:parseFloat(pages[0].style.height)<p.width?'landscape':'portrait',compress:true}):null;
 const files={};
 for(let i=0;i<pages.length;i++){
  message('ساخت '+type.toUpperCase()+'؛ صفحهٔ '+fa(i+1)+' از '+fa(pages.length)+'…');
  const page=pages[i].cloneNode(true);
  page.classList.add('exporting');
  page.querySelectorAll('[contenteditable]').forEach(el=>el.removeAttribute('contenteditable'));
  stage.replaceChildren(page);
  await Promise.all([...page.querySelectorAll('img')].map(img=>img.decode()));
  const paintServices=p.captureServices?.(page);
  const pageHeight=parseFloat(page.style.height);
  const canvas=await html2canvas(page,{scale,backgroundColor:'#fff',logging:false,windowWidth:Math.max(1440,p.width),width:p.width,height:pageHeight,scrollX:0,scrollY:0});
  try {
   paintServices?.(canvas,scale);
   if(pdf){
    if(i)pdf.addPage([p.width*.75,pageHeight*.75],pageHeight<p.width?'landscape':'portrait');
    const format=p.pairedTemplates?'PNG':'JPEG';
    pdf.addImage(canvas.toDataURL(format==='PNG'?'image/png':'image/jpeg',.98),format,0,0,p.width*.75,pageHeight*.75);
   }else{
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    if(!blob)throw Error('ساخت تصویر ناموفق بود.');
    files[name+(pages.length>1?'-'+(i+1):'')+'.png']=new Uint8Array(await blob.arrayBuffer());
   }
  }finally{canvas.width=0;canvas.height=0;}
 }
 if(publish)await window.PackageDailyPublisher.publishPages(Object.values(files),name);
 else if(pdf)files[name+'.pdf']=new Uint8Array(pdf.output('arraybuffer'));
 return files;
}
async function exportPackage(type,publish=false){
 if(state.busy)return;
 if(profile().gallery){if(publish)return;document.activeElement?.blur();return window.PackageGallery.exportFile(type);}
 document.activeElement?.blur();state.reference=false;$('reference').textContent='نمایش مرجع';render();if($(type).disabled)return;
 const template=type==='png'&&profile().pairedTemplates ? $('template').value : undefined;
 const name=($('title').value+' '+$('date').value).replace(/[<>:"/\\|?*\x00-\x1f]/g,'-').trim().slice(0,100)||'package';
 const stage=document.createElement('div');stage.style.cssText='position:absolute;left:0;top:0;z-index:-5;direction:ltr';document.body.append(stage);
 state.busy=true;updateWarnings();
 const controls=[...document.querySelectorAll('.controls input,.controls textarea,.controls select,.controls button,#columnBar,#reference,#downloadUnit,#downloadFixLayout')],disabledBefore=controls.map(c=>c.disabled);controls.forEach(c=>c.disabled=true);
 try{
  await window.PackageEditor?.ready();await document.fonts.ready;
  const files={};
  const brand=template?.match(/-(niyayesh|jahan)$/)?.[1];
  const outputName=brand ? name+'-'+brand : name;
  Object.assign(files,await capturePackage(type,stage,outputName,template?1:2,publish));
  if(!publish){
   const entries=Object.entries(files);
   const gallery=!dailyCacheFrame && type==='png' && entries.length>1 && window.RubiMobileOutput?.available() &&
    window.RubiMobileOutput.open(entries.map(([name,bytes])=>({name,blob:new Blob([bytes],{type:'image/png'})})));
   if(gallery) { reportPackageExport('package',true); message('خروجی آماده شد.'); return; }
   if(entries.length===1){
    const [[filename,bytes]]=entries;
    download(new Blob([bytes],{type:type==='png'?'image/png':'application/pdf'}),filename);
   }else download(new Blob([fflate.zipSync(files,{level:0})],{type:'application/zip'}),outputName+'-'+type.toUpperCase()+'.zip');
  }
  if(!publish)reportPackageExport('package',true);
  message(publish?'پکیج به پکیج‌های روز ارسال شد.':'خروجی آماده شد.');
 }catch(e){if(!publish)reportPackageExport('package',false);message('خروجی ساخته نشد: '+e.message,true);}
 finally{
  stage.remove();
  state.busy=false;controls.forEach((c,i)=>c.disabled=disabledBefore[i]);updateWarnings();
 }
}
$('downloadUnit').addEventListener('change',()=>{if(state.busy)return;$('unit').value=$('downloadUnit').value;render();});$('downloadFixLayout').addEventListener('click',showLayoutIssue);
for(const button of brandButtons)button.addEventListener('click',()=>previewBrand(button.dataset.brand));
$('png').addEventListener('click',()=>exportPackage('png'));$('pdf').addEventListener('click',()=>exportPackage('pdf'));syncTemplateOptions($('templateCountry').value,$('template').value);drawCards();render();

window.PackageDailyPublisher?.register('png',()=>exportPackage('png',true));
window.PackagePricingBridge?.connect(d=>{const importId=++state.importId;window.PackageAirlineLogo.prepare(d).then(data=>{if(importId!==state.importId)return;applyData(data);window.BannerEditor?.importPricing(data);if(data.saleTableOnly&&!data.tableOutput&&!window.ComboBanner?.active)void window.PackageGeneratorModeLoader?.showBanner();});},error=>{state.importId++;state.data=null;state.cards={};state.reference=false;render();message(error.message||'فایل قابل خواندن نیست.',true);});

// A fresh same-origin frame per file keeps the editor's active selection untouched.
if(dailyCacheFrame || (window.parent!==window && ['daily-1229','daily-antalya-1230'].includes(dailyFrameVersion))){
 let started=false;
 window.addEventListener('message',async event=>{
  if(started||event.origin!==location.origin||event.source!==window.parent||event.data?.type!=='daily-output')return;
  const {kind,data}=event.data;
  if(!['excel','niyayesh','jahan','unbranded'].includes(kind))return;
  started=true;
  try{
   const normalized=window.PackagePricingBridge.normalize(data);
   if(kind==='unbranded'){
    if(!['antalya-niyayesh','kuala-niyayesh'].includes(normalized.template))throw Error('destination');
    const {exportSingle}=await import('./antalya-unbranded.js?v=kuala-v1');
    const {blob,name}=await exportSingle(normalized);
    // The daily frame is offscreen and removed after reporting success.
    download(blob,name,true);reportPackageExport('package',true);return;
   }
   if(kind==='excel'){
    dailyBlob=CharterExport.save(normalized.groups,normalized.cards,'ISO',normalized.exportDetails,dailyCacheFrame);
    reportPackageExport('charter',true);return;
   }
   await document.fonts.ready;
   if(normalized.tableOutput){
    applyData(await window.PackageAirlineLogo.prepare(normalized));
    previewBrand(kind);
    await window.PackageEditor?.ready();await document.fonts.ready;render();
    if(!$('template').value.endsWith('-'+kind)||$('png').disabled)throw Error('template');
    await exportPackage('png');return;
   }
   await dailySaleTable(normalized,kind);
   reportPackageExport('package',true);
  }catch{reportPackageExport('package',false)}
 });
}

async function dailySaleTable(data,kind){
 const brand=kind==='jahan'?'جهان باستان':'نیایش سیر';
 const color=kind==='jahan'?'#103562':'#087b86';
 const labels={double:'دو تخته',single:'یک تخته',child:'کودک با تخت',small:'کودک بدون تخت',infant:'نوزاد',extra:'تخت اضافه'};
 const keys=Object.keys(data.groups[0].prices);
 const w=Math.max(1380,640+keys.length*210);
 const rows=data.groups.map(group=>{
  const hotels=group.hotels.flatMap(h=>[h.hotel,[h.room,h.service,h.city].filter(Boolean).join(' · ')]);
  const prices=keys.map(k=>group.prices[k]?.parts?.map(p=>p.amount+' '+p.currencyCode)??[]);
  return {hotels,prices,h:26+32*Math.max(hotels.length,...prices.map(p=>p.length))};
 });
 const pages=[[]];let height=0;
 for(const row of rows){if(height+row.h>2000){pages.push([]);height=0}pages.at(-1).push(row);height+=row.h}
 const files={};
 for(const [index,page] of pages.entries()){
 const canvas=document.createElement('canvas');canvas.width=w;canvas.height=260+page.reduce((s,r)=>s+r.h,0);
 const ctx=canvas.getContext('2d');
 function rect(y,h,c){ctx.fillStyle=c;ctx.fillRect(0,y,w,h)}
 function line(text,x,y,width,size,c='#102744',align='center'){
 ctx.fillStyle=c;ctx.font='bold '+size+'px Tahoma,Arial';ctx.textAlign=align;ctx.fillText(String(text||''),x,y,width)}
 rect(0,canvas.height,'white');rect(0,135,color);
 line(brand,36,63,320,36,'white','left');line(data.title,w-32,59,w-420,38,'white','right');
 line([data.date,data.duration,data.airline].filter(Boolean).join('   •   '),w-32,110,w-90,26,'white','right');
 rect(135,60,'#e1eef6');line('هتل و نوع اتاق',310,174,560,24);
 const center=i=>640+(w-640)*(i+.5)/keys.length;
 keys.forEach((key,i)=>line(labels[key]||key,center(i),174,200,23));
 let y=195;
 page.forEach((row,j)=>{
 rect(y,row.h,j%2?'#f0f6fa':'#fff');
 row.hotels.forEach((s,i)=>line(s,25,y+37+i*32,590,i%2?18:22,i%2?'#47617c':'#102744','left'));
 row.prices.forEach((parts,i)=>(parts.length?parts:['—']).forEach((s,k)=>line(s,center(i),y+row.h/2+8+(k-(parts.length-1)/2)*32,199,22)));
 y+=row.h;
 });
 rect(y,65,color);line(data.services||brand,w/2,y+41,w-140,22,'white');line((index+1)+'/'+pages.length,50,y+41,75,18,'white');
 const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
 files[kind+'-'+(index+1)+'.png']=new Uint8Array(await blob.arrayBuffer());
 }
 const name=data.title.replace(/[\\/:*?"<>|]/g,'-')+'-'+kind;
 if(pages.length===1)download(new Blob(Object.values(files),{type:'image/png'}),name+'.png');
 else download(new Blob([fflate.zipSync(files,{level:0})],{type:'application/zip'}),name+'.zip');
}
