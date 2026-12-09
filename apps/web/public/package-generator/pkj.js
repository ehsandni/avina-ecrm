/* Local XLSX import. Only the selected output worksheet is decompressed.
   Formula text is never executed; cached values and Excel number formats are used. */
(function(root){
'use strict';
const norm=v=>String(v??'').replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/[\s\u200c\u200e\u200f]+/g,'').toLowerCase();
// Excel errors are unavailable values, not a reason to reject the worksheet.
const excelError=/^#(?:VALUE!?|DIV\/0!?|REF!?|NAME\?|NUM!?|N\/A!?|NULL!?|SPILL!?|CALC!?|GETTING_DATA|FIELD!?|BLOCKED!?|CONNECT!?|UNKNOWN!?|BUSY!?|PYTHON!?)$/i;
const all=(n,t)=>Array.from(n.getElementsByTagNameNS('*',t));
function xml(b){if(!b)throw Error('ساختار فایل اکسل کامل نیست.');const d=new DOMParser().parseFromString(new TextDecoder().decode(b),'application/xml');if(all(d,'parsererror').length)throw Error('ساختار داخلی اکسل قابل خواندن نیست.');return d;}
function extract(b,names){let size=0;return fflate.unzipSync(b,{filter:f=>{if(!names.includes(f.name))return false;size+=f.originalSize;if(size>32000000)throw Error('شیت بیش از حد بزرگ است.');return true;}});}
function metadata(bytes){if(bytes.length>25000000)throw Error('حداکثر حجم اکسل ۲۵ مگابایت است.');const z=extract(bytes,['xl/workbook.xml','xl/_rels/workbook.xml.rels']);const rels=all(xml(z['xl/_rels/workbook.xml.rels']),'Relationship');return all(xml(z['xl/workbook.xml']),'sheet').map(s=>{
 const id=s.getAttribute('r:id')||s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id');const rel=rels.find(r=>r.getAttribute('Id')===id);if(!rel||rel.getAttribute('TargetMode')==='External')throw Error('ارجاع شیت معتبر نیست.');
 const target=rel.getAttribute('Target');const p=[];for(const bit of (target.startsWith('/')?target.slice(1):'xl/'+target).split('/')){if(bit==='..')p.pop();else if(bit&&bit!=='.')p.push(bit);}return {name:s.getAttribute('name'),path:p.join('/')};
});}
function choose(sheets){return sheets.find(s=>norm(s.name)==='قیمتتور')?.name||sheets.find(s=>norm(s.name)==='pkj')?.name||sheets.find(s=>norm(s.name).includes('پکیج'))?.name||(sheets.length===1?sheets[0].name:'');}
function fmtInfo(format){
 const currency=format.includes('€')?'€':(/\$\$|"\$"|\\\$|^\$/.test(format)?'$':format.includes('تومان')?'تومان':format.includes('ریال')?'ریال':'');
 const clean=format.replace(/\[[^\]]*\]|"[^"]*"|\\./g,'');const m=clean.match(/\.(0+)/);return {currency,decimals:m?m[1].length:/[0#]/.test(clean)?0:2};
}
function thailandSaleColumns(headers,cols){
 const find=f=>headers.find(h=>f(h.key))?.col;
 const last=f=>headers.filter(h=>f(h.key)).at(-1)?.col;
 const saleDouble=last(k=>['dble','double','doublerate'].includes(k));
 const saleSingle=last(k=>['single','singlerate'].includes(k));
 if(saleDouble){
  if(!saleSingle)throw Error('ستون‌های قیمت نهایی یک‌تخته و دوتخته در اکسل تایلند کامل نیستند.');
  const finalHeaders=headers.slice(headers.findIndex(h=>h.col===saleDouble)+1);
  return {
   double:saleDouble,single:saleSingle,
   child:finalHeaders.find(h=>['cwb','chdwb','chdwbed'].includes(h.key))?.col,
   small:finalHeaders.find(h=>['cnb','chdnobed','chdwithoutbed'].includes(h.key))?.col
  };
 }
 const genericDouble=last(k=>k==='dbl'||k.startsWith('dbl'));
 const genericSingle=last(k=>k==='sgl'||k.startsWith('sgl'));
 if(saleSingle&&(!genericDouble||!genericSingle||headers.findIndex(h=>h.col===saleSingle)>headers.findIndex(h=>h.col===genericDouble)))throw Error('ستون‌های قیمت نهایی یک‌تخته و دوتخته در اکسل تایلند کامل نیستند.');
 return {
  double:genericDouble||find(k=>k==='dbl')||cols.double,
  single:genericSingle||cols.single,
  child:last(k=>['wb','cwb','chd'].includes(k))||cols.child,
  small:last(k=>['nobed','nobedhkt','cnb'].includes(k))||cols.small
 };
}
function parse(bytes,options={}){
 const sheets=metadata(bytes),name=options.sheetName||choose(sheets);const selected=sheets.find(s=>s.name===name);if(!selected)throw Error('شیت خروجی را از فهرست انتخاب کن.');
 const z=extract(bytes,[selected.path,'xl/sharedStrings.xml','xl/styles.xml']);
 const strings=z['xl/sharedStrings.xml']?all(xml(z['xl/sharedStrings.xml']),'si').map(s=>all(s,'t').map(t=>t.textContent).join('')):[];
 const formats=new Map([[0,'General'],[1,'0'],[2,'0.00'],[3,'#,##0'],[4,'#,##0.00'],[5,'$#,##0'],[6,'$#,##0'],[7,'$#,##0.00'],[8,'$#,##0.00']]);let xfs=[];
 if(z['xl/styles.xml']){const style=xml(z['xl/styles.xml']);for(const n of all(style,'numFmt'))formats.set(+n.getAttribute('numFmtId'),n.getAttribute('formatCode'));const group=all(style,'cellXfs')[0];if(group)xfs=all(group,'xf').map(x=>formats.get(+x.getAttribute('numFmtId'))||'General');}
 const d=xml(z[selected.path]),cells=new Map();
 for(const c of all(d,'c')){const raw=all(c,'v')[0]?.textContent,type=c.getAttribute('t'),formula=all(c,'f').length>0;let value=raw??'';if(type==='s')value=strings[+raw]??'';else if(type==='inlineStr')value=all(c,'t').map(t=>t.textContent).join('');else if(raw!==undefined&&raw!==''&&(!type||type==='n'))value=Number(raw);const format=xfs[+(c.getAttribute('s')||0)]||'General';const error=type==='e'||typeof value==='string'&&excelError.test(value.trim());cells.set(c.getAttribute('r'),{value:error?'—':value,formula,missing:!error&&formula&&(raw===undefined||raw===''),error,errorValue:error?String(value):'',format,...fmtInfo(format)});}
 const rows=all(d,'row').map(r=>+r.getAttribute('r')).sort((a,b)=>a-b);const rowCells=r=>Array.from(cells).filter(([ref])=>+ref.replace(/\D/g,'')===r);
 const sourceHint=norm((options.fileName||'')+' '+name),thailand=['پوکت','تایلند','بانکوک','پاتایا','phuket','thailand','bangkok','pattaya','hkt','bkk'].some(key=>sourceHint.includes(key));
 const headerRow=rows.find(r=>rowCells(r).some(([,c])=>['hotel_name','نامهتل','هتل','hotel','hotelname','hkt'].includes(norm(c.value))));if(!headerRow)throw Error('ستون نام هتل در شیت انتخاب‌شده پیدا نشد.');
 const headers=rowCells(headerRow).map(([ref,c])=>({col:ref.replace(/\d/g,''),label:String(c.value),key:norm(c.value)}));const find=f=>headers.find(h=>f(h.key))?.col;
 const charter=root.CharterPackageInput?.read(cells,headers,rows,headerRow,all(d,'mergeCell').map(m=>m.getAttribute('ref')));
 if(charter)return {...charter,sheetName:name,sheetNames:sheets.map(s=>s.name)};
 const cols={hotel:find(k=>['نامهتل','هتل','hotel','hotelname','hkt'].includes(k)),room:find(k=>['roomtype','نوعاتاق'].includes(k)),city:find(k=>['شهر','city','loc','location'].includes(k)),stars:find(k=>['درجه','ستاره','stars','star'].includes(k)),service:find(k=>['خدمات','service','board'].includes(k)),double:find(k=>(k.includes('دوتخت')||k.includes('دونفره')))||find(k=>k==='dbl'),single:find(k=>(k.includes('یکتخت')||k.includes('تکتخت')))||find(k=>['sgl','sng'].includes(k)),extra:find(k=>['extra','extraperson','نفراضافه','اضافه'].includes(k)),child:find(k=>k.includes('کودک')&&(k.includes('12')||k.includes('۱۲')))||find(k=>k.includes('کودک')&&k.includes('باتخت'))||find(k=>['cwb','chdwb','chdwbed','chwbed'].includes(k)),small:find(k=>k.includes('کودک')&&!k.includes('12')&&!k.includes('۱۲')&&!k.includes('باتخت'))||find(k=>['chdnobed','chdnb','cnb','chdwithoutbed'].includes(k))};
 const airtourAntalya=!!cols.city&&!!cols.room&&/آنتالیا|antalya/.test(sourceHint)&&/ایرانایرتور|iranairtour/.test(sourceHint);
 const kualaSingapore=!!cols.small&&!cols.room&&/کوالا|kuala/.test(sourceHint)&&/سنگاپور|singapore/.test(sourceHint);
 const istanbul=/استانبول|istanbul/i.test(options.fileName||'')&&!!cols.room;
 if(istanbul&&!cols.service)cols.service=cols.room;
 if(thailand){
  Object.assign(cols,thailandSaleColumns(headers,cols));
  if(!cols.service)cols.service=cols.room||cols.stars;
 }
 const thailandCity=thailand?find(k=>k==='bkk'||k.startsWith('bkk')):'';
 if(!cols.service){const sample=rowCells(headerRow+1).find(([,c])=>/^\d\s*[*★]\s*\/?\s*(U?ALL|BB|HB|FB)/i.test(String(c.value)));if(sample)cols.service=sample[0].replace(/\d/g,'');}
 if(!cols.hotel||!cols.double||!cols.single||!cols.child||(!cols.service&&!cols.stars))throw Error('ستون‌های هتل، درجه/خدمات، DBL، SGL و کودک با تخت لازم است.');
 const priceKeys=['double','single',...(cols.extra?['extra']:[]),'child',...(cols.small?['small']:[])];const errors=[];
 function read(col,r){if(!col)return {value:'',currency:'',decimals:0};const c=cells.get(col+r)||{value:'',currency:'',decimals:0};if(c.missing)errors.push(col+r+' (نتیجهٔ فرمول ذخیره نشده)');return {...c};}
 const merges=all(d,'mergeCell').map(m=>m.getAttribute('ref'));const groups=[];let last=headerRow;
 for(const r of rows.filter(r=>r>headerRow)){
  if(r<=last)continue;const cell=cells.get(cols.hotel+r);if(!cell||(!cell.formula&&(typeof cell.value!=='string'||!cell.value.trim())))continue;
  if(PackageSummary.kind(cell.value))continue;
  if(!priceKeys.some(k=>{const c=cells.get(cols[k]+r);return c&&(c.value!==''||c.formula);}))continue;
   const merge=merges.find(m=>m.split(':')[0]===cols.double+r);let end=merge?+merge.split(':')[1].replace(/\D/g,''):r;
   if(thailand&&!merge){for(let next=r+1;next<=Math.min(r+3,rows.at(-1));next++){const nextHotel=cells.get(cols.hotel+next),hasPrice=priceKeys.some(k=>{const value=cells.get(cols[k]+next);return value&&(value.value!==''||value.formula);});if(!nextHotel||typeof nextHotel.value!=='string'||!nextHotel.value.trim()||hasPrice)break;end=next;}}
   if(end-r>10)throw Error('ادغام ردیف‌های هتل پشتیبانی نمی‌شود.');
  const hotels=[];for(let hr=r;hr<=end;hr++){const hotel={};for(const key of ['hotel','room','city','stars','service'])hotel[key]=String(read(cols[key],hr).value).trim();if(thailandCity){const bkk=String(read(thailandCity,hr).value).trim();if(bkk)hotel.hotel=[hotel.hotel,bkk].filter(Boolean).join(' + ');}if(cols.service&&cols.service===cols.stars){const combined=hotel.stars.match(/^(.+?[*★])\s*\/\s*(.+)$/);if(combined){hotel.stars=combined[1].trim();hotel.service=combined[2].trim();}else hotel.service='';}if(hotel.hotel)hotels.push(hotel);}
   if(kualaSingapore&&hotels.length===1){
   const h=hotels[0],names=h.hotel.split(/\r?\n/).map(value=>value.trim()).filter(Boolean);
   if(names.length===2){
    const stars=h.stars.split(/\r?\n/);
    hotels.splice(0,1,...names.map((hotel,i)=>({...h,hotel,stars:stars[i]?.trim()||'',city:i===0?'کوالالامپور':'سنگاپور'})));
   }
  }
  const prices=Object.fromEntries(priceKeys.map(k=>[k,read(cols[k],r)]));if(hotels.length)groups.push({hotels,prices,sourceRow:r});last=end;
 }
 if(errors.length)throw Error('اکسل را محاسبه و ذخیره کن و دوباره وارد کن. سلول‌های نیازمند بررسی در '+name+': '+[...new Set(errors)].slice(0,8).join('، '));
 if(!groups.length)throw Error('ردیف هتل و قیمت نهایی پیدا نشد.');if(groups.length>300)throw Error('حداکثر ۳۰۰ گزینه پشتیبانی می‌شود.');
 const footer=rows.filter(r=>r>last||r<headerRow).flatMap(r=>rowCells(r).filter(([,c])=>!c.error&&typeof c.value==='string'&&c.value.trim()).map(([ref,c])=>({text:c.value.trim(),ref,header:r<headerRow})));
 const sidebar=new Map();
 if(airtourAntalya){
  const lastTableColumn=headers.filter(h=>Object.values(cols).includes(h.col)).at(-1).col;
  const columnIndex=col=>Array.from(col).reduce((n,c)=>n*26+c.charCodeAt(0)-64,0);
  for(const [ref,cell] of cells)if(columnIndex(ref.replace(/\d/g,''))>columnIndex(lastTableColumn))sidebar.set(ref,cell);
 }
 const summary=airtourAntalya?PackageSummary.read(sidebar,rows,0,0,merges):PackageSummary.read(cells,rows,headerRow,last,merges);
 const cards=summary.cards,notes=[],adjustments=[],dateRegex=/[0-9۰-۹]+\s*(فروردین|اردیبهشت|خرداد|تیر|مرداد|شهریور|مهر|آبان|آذر|دی|بهمن|اسفند)/;
 const flightRates=[];
 if(thailand)for(const r of rows.filter(r=>r>last)){
  const entries=rowCells(r).map(([ref,c])=>({ref,...c}));
  const dates=entries.filter(c=>typeof c.value==='string'&&dateRegex.test(c.value)&&!/(?:افزایش|تاریخ)/.test(c.value));
  const amounts=entries.filter(c=>typeof c.value==='number'&&c.value>=100000);
  if(dates.length===1&&amounts.length===1)flightRates.push({date:dates[0].value.trim(),value:amounts[0].value,unit:amounts[0].currency||'تومان',dateRef:dates[0].ref,priceRef:amounts[0].ref});
 }
 PackageSummary.splitTable(groups,priceKeys,cols,headerRow,summary);
 let date='',duration='',title='',stays='',services='';
 for(const {text,ref,header} of footer){
  const key=norm(text);if(!date&&dateRegex.test(text))date=text.match(dateRegex)[0];if(!duration&&/شب.*روز/.test(text))duration=text.match(/[(（]?[^()]*شب[^()]*روز[)）]?/)?.[0]||text;
  if(text.includes('شب')&&text.includes('+')){stays=text;continue;}
  if(summary.consumed.has(ref))continue;
  if(thailand&&/(?:قیمت\s*بلی[تط]|کودک\s*زیر\s*[۲2]\s*سال)/.test(text))continue;
  if(thailand&&/^(?:روزهای\s*پرواز|ساعت\s*(?:رفت|برگشت))/.test(text))continue;
  if(thailand&&/افزایش\s*نرخ/.test(text)){adjustments.push(text.replace(/\s+/g,' ').trim());continue;}
  if(/تاریخ\s*رفت|تاریخ\s*حرکت/.test(text)&&dateRegex.test(text)){
   adjustments.push(text.replace(/\s+/g,' ').replace(/\s+ماه(?=\s|$)/g,'').replace(/([0-9۰-۹][0-9۰-۹.,٬]*)\s+میلیون\s+تومان/g,'$1 تومان').replace(/\s*میباشد/g,' می‌باشد').trim());continue;
  }
  if(!header&&!dateRegex.test(text)&&!text.includes('شب'))notes.push(text);
 }
 const filename=(options.fileName||'').normalize('NFC');if(!date)date=(name+' '+filename).match(dateRegex)?.[0]||'';
 const detect=norm(filename+' '+name+' '+stays),combined=groups.some(g=>g.hotels.length>1),malaysia=detect.includes('کوالا')||detect.includes('kuala');
  const template=airtourAntalya?'antalya-airtour':kualaSingapore?'malaysia-singapore-azar':istanbul?(cols.extra?'istanbul-3':'istanbul-4'):malaysia?(detect.includes('لنگکاوی')||detect.includes('langkawi')?'malaysia-langkawi':detect.includes('سنگاپور')||detect.includes('singapore')?'malaysia-singapore':detect.includes('پنانگ')||detect.includes('penang')?'malaysia-penang':'malaysia-kuala'):thailand?(detect.includes('بانکوک')||detect.includes('bangkok')||detect.includes('bkk')?'thailand-bangkok-phuket':detect.includes('پاتایا')||detect.includes('pattaya')?'thailand-pattaya':'thailand-phuket'):combined?'combined':detect.includes('bodrum')||detect.includes('بدروم')?'bodrum':detect.includes('کوش')||detect.includes('kus')?'kus':detect.includes('آنتالیا')||detect.includes('antalya')?'antalya':'';
  if(combined&&!thailand&&!malaysia){const cities=[...new Set(groups.flatMap(g=>g.hotels.map(h=>h.city)).filter(Boolean))];title=cities.length?cities.join(' + '):'کوش آداسی + ازمیر';}
 if(!title)title=istanbul?'استانبول':malaysia?'مالزی':template==='thailand-bangkok-phuket'?'بانکوک + پوکت':template==='thailand-pattaya'?'پاتایا':template==='thailand-phuket'?'پوکت':template==='bodrum'?'بدروم':template==='kus'?'کوش آداسی':template==='antalya'?'آنتالیا':'';
 if(istanbul){
  duration=cols.extra?'۳ شب':'۴ شب';date=date||'۷ مهر روزانه';
  const flight=footer.find(item=>/پرواز\s*تابان/.test(item.text)&&/رفت|برگشت/.test(item.text));
  if(flight){const outward=flight.text.match(/([0-9۰-۹]{1,2}:[0-9۰-۹]{2})\s*رفت/),inward=flight.text.match(/([0-9۰-۹]{1,2}:[0-9۰-۹]{2})\s*برگشت/);cards.flightSchedule={value:[outward&&'رفت '+outward[1],inward&&'برگشت '+inward[1]].filter(Boolean).join(' | '),unit:'',label:'پرواز تابان',ref:flight.ref,automatic:true};}
 }
 if(thailand){
   if(template==='thailand-bangkok-phuket')for(const group of groups)if(group.hotels.length>1){const hotels=group.hotels,service=hotels.map(h=>[h.stars,h.service].filter(Boolean).join(' / ')).filter(Boolean).join(' + ');group.hotels=[{...hotels[0],hotel:hotels.map(h=>h.hotel).filter(Boolean).join(' + '),stars:'',service}];}
  const info=footer.find(x=>/شب.*روز/.test(x.text));
  if(info){
   const match=info.text.match(/\d+\s*شب\s*و\s*\d+\s*روز|[۰-۹]+\s*شب\s*و\s*[۰-۹]+\s*روز/);
   if(match)duration=match[0];
   services=info.text.replace(match?.[0]||'','').replace(/^\s*[،,:-]+\s*/,'').trim();
  }
  const cardFrom=(key,label,re)=>{const item=footer.find(x=>re.test(x.text));if(!item)return;const m=item.text.match(re);cards[key]={value:(m?.[1]||item.text).trim(),unit:'',label,ref:item.ref,automatic:true};summary.consumed.add(item.ref);};
  cardFrom('flightDays','روزهای پرواز',/روزهای\s*پرواز\s*(.*)$/);
  cardFrom('departureTime','ساعت رفت',/ساعت\s*رفت\s*[:：]?\s*([0-9۰-۹:]+)/);
  cardFrom('returnTime','ساعت برگشت',/ساعت\s*برگشت\s*[:：]?\s*([0-9۰-۹:]+)/);
  if(template==='thailand-pattaya'){
   const moneyCard=(key,label,re)=>{const item=footer.find(x=>re.test(x.text));if(!item)return;const raw=item.text.match(re)?.[1]||'',value=PackageSummary.money(raw);cards[key]={value:value??'',unit:'تومان',label,ref:item.ref,automatic:true};summary.consumed.add(item.ref);};
   moneyCard('ticket','قیمت بلیط',/قیمت\s*بلی[تط]\s*[:：]?\s*([0-9۰-۹.,٬]+)/);
   moneyCard('childFlight','کودک زیر ۲ سال',/کودک\s*زیر\s*[۲2]\s*سال\s*[:：]?\s*([0-9۰-۹.,٬]+)/);
   if(!cards.ticket&&cards.adult)cards.ticket={...cards.adult,label:'قیمت بلیط'};
   const increase=adjustments.find(t=>/افزایش\s*نرخ\s*[0-9۰-۹]/.test(t));
   const amount=increase?.match(/افزایش\s*نرخ\s*([0-9۰-۹.,٬]+)/)?.[1];
   if(amount)cards.adult={value:PackageSummary.money(amount),unit:'تومان',label:'افزایش نرخ',automatic:true};
  }
  if(services)services=services.replace(/،?\s*کمیسیون.*$/,'').trim();
  const commission=cards.commission;
  if(commission&&typeof commission.value==='number'&&commission.value>1000000000){const grouped=String(commission.raw||'').match(/[0-9۰-۹]+(?:[.,٬،][0-9۰-۹]{3})+/);if(grouped){commission.value=PackageSummary.money(grouped[0]);commission.unit=commission.unit||'تومان';}}
 }
 if(malaysia){
  const dates=adjustments.map(t=>t.match(/تاریخ\s*(?:رفت|حرکت)\s*([0-9۰-۹]+)\s*(فروردین|اردیبهشت|خرداد|تیر|مرداد|شهریور|مهر|آبان|آذر|دی|بهمن|اسفند)/)?.slice(1)).filter(Boolean);
  if(dates.length){const months=[...new Set(dates.map(d=>d[1]))];date=dates.map(d=>d[0]).join(' / ')+(months.length===1?' '+months[0]:' '+months.join(' / '));}
 duration=template==='malaysia-penang'?'۴ شب کوالالامپور و ۳ شب پنانگ':template==='malaysia-singapore'?'۷ شب کوالالامپور و سنگاپور':template==='malaysia-langkawi'?'۷ شب کوالالامپور + لنگکاوی':'۷ شب کوالالامپور';
  for(const card of Object.values(cards))if(!card.unit)card.unit='تومان';
  for(const g of groups){for(const h of g.hotels){h.hotel=h.hotel.replace(/\s*\+\s*/g,' + ').replace(/\s+/g,' ').trim();if(!cols.service)h.service='';}for(const k of priceKeys){const c=g.prices[k];if(c.value==='N/A')c.value='—';if(!c.currency&&!c.error&&!c.missing&&c.value!==''&&c.value!=='—')c.currency='$';}}
 }
 if(airtourAntalya){
  title='آنتالیا';
  // The file name and outbound schedule identify the departure even when a sidebar caption is stale.
  date=filename.match(dateRegex)?.[0]||date;
  const sidebarText=[...sidebar.values()].map(c=>String(c.value));
  const stay=sidebarText.map(t=>t.match(/[0-9۰-۹]+\s*شب\s*و\s*[0-9۰-۹]+\s*روز/)).find(Boolean);
  const nights=filename.match(/([0-9۰-۹]+)\s*شب/);
  duration=stay?.[0]||(nights?nights[1]+' شب':'');
  for(const key of ['adult','small','commission'])if(cards[key]&&!cards[key].unit)cards[key].unit='تومان';
  const flights=[];
  for(const r of rows){
   const values=rowCells(r).filter(([ref])=>sidebar.has(ref)).map(([,c])=>c.value);
   const label=values.find(v=>typeof v==='string'&&/^(?:ساعت\s*)?(رفت|برگشت)\s*[:：]?\s*$/.test(v.trim()));
   if(!label)continue;
   const day=values.find(v=>typeof v==='string'&&dateRegex.test(v));
   const time=values.find(v=>typeof v==='string'&&/^[0-9۰-۹]{1,2}:[0-9۰-۹]{2}/.test(v.trim())||typeof v==='number'&&v>=0&&v<1);
   const minutes=typeof time==='number'?Math.round(time*1440)%1440:null;
   const clock=minutes===null?String(time??''):String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0');
   flights.push([label.trim(),day,clock].filter(Boolean).join(' · '));
  }
  adjustments.unshift(...flights);
  services='پرواز رفت و برگشت ایران ایرتور، اقامت در هتل با خدمات درج‌شده، ترانسفر فرودگاهی، راهنمای فارسی‌زبان و بیمه مسافرتی';
  for(const group of groups)for(const key of priceKeys){
   const cell=group.prices[key];
   if(typeof cell.value==='number'&&!cell.currency)cell.currency='€';
  }
 }
 if(kualaSingapore){
  title='کوالالامپور + سنگاپور';
  const nights=[...stays.matchAll(/([0-9۰-۹]+)\s*شب/g)].map(match=>Number(match[1].replace(/[۰-۹]/g,c=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(c))));
  if(nights.length){const total=nights.reduce((sum,n)=>sum+n,0);duration=total+' شب و '+(total+1)+' روز';}
  const dateList=footer.map(item=>item.text.match(/([0-9۰-۹]+(?:\s*[-–،,]\s*[0-9۰-۹]+)+)\s*(آذر)/)).find(Boolean);
  if(dateList)date=dateList[1].split(/\s*[-–،,]\s*/).join('، ')+' '+dateList[2];
  services='ترانسفر فرودگاهی، اقامت در هتل، گشت نیم‌روزی، سیم‌کارت، بیمه مسافرتی و تور لیدر فارسی‌زبان';
  for(const item of footer){
   const match=item.text.match(/^TKT?\s+(ADL|CHD)\s*[:：]?\s*([\d۰-۹.,٬]+)\s*$/i);
   if(!match)continue;
   const child=match[1].toUpperCase()==='CHD';
   cards[child?'childFlight':'adult']={value:PackageSummary.money(match[2]),unit:'تومان',label:child?'هزینه پرواز کودک':'هزینه پرواز بزرگسال',ref:item.ref,automatic:true};
  }
 }
 if(thailand){
  for(const g of groups)for(const k of priceKeys){const c=g.prices[k];if(!c.currency&&!c.error&&!c.missing&&c.value!==''&&c.value!=='—')c.currency='$';if(typeof c.value==='number')c.decimals=0;}
  date=date.match(/فروردین|اردیبهشت|خرداد|تیر|مرداد|شهریور|مهر|آبان|آذر|دی|بهمن|اسفند/)?.[0]||date;
 }
 const errorCells=Array.from(cells).filter(([,c])=>c.error);
 const errorWarnings=errorCells.length?['سلول‌های خطادار اکسل با «—» نمایش داده می‌شوند: '+errorCells.slice(0,8).map(([ref,c])=>ref+' ('+c.errorValue+')').join('، ')+(errorCells.length>8?'، …':'')]:[];
 const currencies=[...new Set(groups.flatMap(g=>priceKeys.map(k=>g.prices[k].currency)).filter(Boolean))];
 if(template==='malaysia-kuala'||kualaSingapore){
  for(const r of rows){
   const values=rowCells(r).filter(([,cell])=>String(cell.value).trim()).map(([,cell])=>String(cell.value).trim());
   for(const [key,pattern] of Object.entries({adult:/پرواز\s*بزرگسال/,childFlight:/پرواز\s*کودک/,infant:/نوزاد/,commission:/کمیسیون/})){
    const index=values.findIndex(v=>pattern.test(v));
    if(index<0)continue;
    const amount=[values[index],values[index-1],values[index+1]].filter(Boolean)
      .map(v=>v.match(/[0-9۰-۹]+(?:[.,٬][0-9۰-۹]{3})+/)?.[0]).find(Boolean);
    if(amount)cards[key]={...cards[key],value:PackageSummary.money(amount),unit:'تومان'};
   }
   const stay=values.map(v=>v.match(/[0-9۰-۹]+\s*شب\s*و\s*[0-9۰-۹]+\s*روز/)?.[0]).find(Boolean);
   if(stay)duration=stay;
  }
 }
 return {groups,priceKeys,hasRoom:!!cols.room&&!istanbul&&!thailand,hasCity:!!cols.city,cards,flightRates,notes:istanbul||airtourAntalya||kualaSingapore?'':notes.join('\n'),adjustments:adjustments.join('\n'),services,date,duration,stays,title,template,sheetName:name,sheetNames:sheets.map(s=>s.name),currencies,warnings:[...errorWarnings,...summary.warnings.filter(w=>!malaysia&&!thailand||!w.startsWith('واحد «')),...(malaysia&&!kualaSingapore?['مدت اقامت و خدمات سفر در اکسل درج نشده‌اند؛ متن پیش‌فرض قالب قابل ویرایش است.']:[]),...(Array.from(cells.values()).some(c=>c.formula)?['نتیجهٔ ذخیره‌شدهٔ فرمول‌ها خوانده شد؛ برنامه محاسبهٔ مجدد انجام نمی‌دهد.']:[])]};
}
root.PKJ={parse,list:bytes=>metadata(bytes).map(s=>s.name),choose:names=>choose(names.map(name=>({name}))),norm,thailandSaleColumns};
})(globalThis);
