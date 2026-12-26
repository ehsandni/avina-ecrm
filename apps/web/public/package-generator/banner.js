'use strict';
// Each banner design keeps its edits; CRM Excel imports seed tourism designs once per source.
const renderPackageAfterBanner=render;
window.BannerEditor=(()=>{
 BannerDirect.prepare(BANNER_TEMPLATES);
 const models={},jobs=new Set();let design='square',category='tourism',active=false,busy=false,reference=false,draft=null,fontSerial=0,photoSerial=0,assetError='';
 let pricingSource,pricingModel;
 const lastDesign={tourism:'square',visa:'visa_services',installment:'installment_01'};
 const get=id=>document.getElementById(id),P=()=>BANNER_TEMPLATES[design];
 const defaults=()=>({primary:P().primary||'#00245d',accent:P().accent||(design==='pink'?'#ffdaeD':'#ffe9e5'),agency:P().collectionLayout||P().visaLayout||P().referenceLayout||P().installmentLayout||design==='square'});
 function model(){const m=models[design]||=( {fields:{slogan:'Good\nHolidays\nBrighter\nPeople',...P().fields},hotels:structuredClone(P().hotels).map((h,i)=>({...h,id:'hotel-'+i,dirty:false})),next:P().hotels.length,columns:{},dirty:{},layoutDirty:true,logos:location.protocol==='file:'?{}:{agency:'/brand/jahan-bastan-transparent.png'},show:{agency:defaults().agency,airline:true},scale:{agency:100,airline:100},background:'',aligns:{},fonts:{all:'',title:'',hotel:'',price:'',footer:''},sizes:{title:100,hotel:100,price:100,footer:100},primary:defaults().primary,accent:defaults().accent} );if(pricingSource!==state.data){pricingSource=state.data;pricingModel=window.PackagePricingBridge?.bannerModel(state.data);}const imported=pricingModel;if(imported&&category==='tourism'&&m.sourceId!==imported.sourceId){m.fields={...Object.fromEntries(Object.keys(m.fields).map(k=>[k,''])),...imported.fields};m.hotels=structuredClone(imported.hotels);m.next=m.hotels.length;m.dirty=Object.fromEntries(Object.keys(m.fields).map(k=>[k,true]));m.layoutDirty=true;m.sourceId=imported.sourceId;m.show.airline=false;}return m;}
 const icon=(name,color='currentColor')=>{const paths={calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 2v6M17 2v6M3 10h18M7 14h2m3 0h2m3 0h1M7 18h2m3 0h2"/>',plane:'<path d="m2 15 8-4V3q2-4 4 0v8l8 4v3l-8-2v4l3 2H7l3-2v-4l-8 2Z"/>',phone:'<path d="M6 3 3 5q-1 9 7 14 6 4 9 1l2-3-6-4-2 3q-4-2-5-5l3-2Z"/>',pin:'<path d="M12 23S3 13 3 9a9 9 0 0 1 18 0c0 4-9 14-9 14Z"/><circle cx="12" cy="9" r="3"/>',hotel:'<path d="M3 22h18M5 22V3h10v19M15 10h5v12M8 7h1m2 0h1M8 11h1m2 0h1M8 15h1m2 0h1M9 22v-4h3v4"/>',shield:'<path d="m12 2 9 4v7q0 6-9 10-9-4-9-10V6Z"/><path d="m7 12 4 4 6-8"/>',headset:'<path d="M3 14v-2a9 9 0 0 1 18 0v2M3 13H1v7h5v-7Zm18 0h2v7h-5v-7ZM19 20q0 3-7 3"/>',coins:'<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14c0 4 18 4 18 0V5M3 10c0 4 18 4 18 0M3 15c0 4 18 4 18 0"/>'};return `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${paths[name]||paths.hotel}</svg>`;};
 const currencyOptions=(value='تومان')=>['تومان','ریال','$','€'].map(v=>`<option value="${v}"${v===value?' selected':''}>${({$:'دلار ($)','€':'یورو (€)'})[v]||v}</option>`).join('');
 const input=(key,label,max=100)=>`<label>${label}<input data-banner-field="${key}" maxlength="${max}"></label>`;
 const amount=(key,label)=>`<div class="two"><label>${label}<input data-banner-field="${key}" dir="ltr" inputmode="decimal" maxlength="35"></label><label>ارز<select data-banner-field="${key}Unit">${currencyOptions()}</select></label></div>`;
 const fontSelect=(key,label)=>`<div class="two"><label>${label}<select data-banner-font="${key}"></select></label>${key==='all'?'':`<label>اندازه ٪<input data-banner-size="${key}" type="number" min="55" max="150" value="100"></label>`}</div>`;
 const workspace=document.createElement('main');workspace.id='bannerWorkspace';workspace.hidden=true;
 workspace.innerHTML=`<aside class="controls banner-controls"><section><h2><span>۰۱</span> قالب بنر</h2><div class="banner-category-tabs" role="group" aria-label="دستهٔ بنر"><button type="button" data-banner-category="tourism" aria-pressed="true">گردشگری</button><button type="button" data-banner-category="visa" aria-pressed="false">ویزا</button><button type="button" data-banner-category="installment" aria-pressed="false">اقساطی</button></div><label>طرح بنر<select id="bannerDesign">${Object.entries(BANNER_TEMPLATES).filter(([,p])=>(p.category||'tourism')===category).map(([id,p])=>`<option value="${id}">${esc(p.label)}</option>`).join('')}</select></label><div id="bannerTemplateChoices" class="banner-template-choices" data-html2canvas-ignore>${Object.entries(BANNER_TEMPLATES).map(([id,p])=>`<button type="button" data-banner-design="${id}" aria-label="انتخاب ${esc(p.label)}"><img decoding="async" alt=""><span>${esc(p.label)}</span></button>`).join('')}</div><p class="muted" id="bannerTemplateHint">اطلاعات بنر را دستی وارد کن؛ هر قالب فرم مخصوص خودش را دارد.</p></section>
 <section><h2><span>۰۲</span> شهر و سفر</h2>${input('offer','تیتر پیشنهاد')}${input('city','نام شهر',85)}${input('english','نام لاتین شهر')}${input('country','زیرعنوان لاتین')}${input('slogan','شعار لاتین (بنر عمودی)',120)}${input('dateLabel','عنوان تاریخ')}${input('date','تاریخ حرکت',65)}${input('airline','نام ایرلاین')}${input('tagline','متن معرفی / پرواز',130)}${input('commissionLabel','عنوان کمیسیون')}${amount('commission','مبلغ کمیسیون')}${input('flightLabel','عنوان نرخ پرواز')}${amount('flight','مبلغ پرواز')}${input('cta','متن رزرو و اطلاعات بیشتر',110)}${input('signoff','متن پایانی',120)}</section>
 <section><h2><span>۰۳</span> هتل‌ها</h2><button id="bannerAddHotel" class="wide-button primary">＋ افزودن هتل</button><p id="bannerHotelCount" class="muted"></p><div id="bannerHotels"></div></section>
 <section><h2><span>۰۴</span> عکس زمینه و لوگوها</h2><label>عکس زمینه<input id="bannerBackground" type="file" accept="image/png,image/jpeg,image/webp"></label><button id="bannerBackgroundReset" class="wide-button">عکس زمینهٔ نمونه</button><small class="muted">برای بهترین نتیجه، عکس زمینه بدون نوشته انتخاب کن.</small>${['agency','airline'].map(k=>`<label>لوگوی ${k==='agency'?'آژانس':'ایرلاین'}<input data-banner-logo="${k}" type="file" accept="image/png,image/jpeg,image/webp"></label><label class="layer-switch"><input data-banner-show="${k}" type="checkbox"> نمایش لوگوی ${k==='agency'?'آژانس':'ایرلاین'}</label><label>اندازهٔ لوگو<input data-banner-scale="${k}" type="range" min="30" max="100" value="100"></label><button data-banner-logo-reset="${k}" class="wide-button">لوگوی اصلی ${k==='agency'?'آژانس':'ایرلاین'}</button>`).join('')}</section>
 <section><h2><span>۰۵</span> متن، فونت و چینش</h2><details class="global-alignment-option"><summary>تنظیم اختیاری چینش کل بنر</summary><label>چینش کل بنر<select id="bannerGlobalAlign">${TextAlignment.options("چینش اصلی قالب")}</select></label></details><label>بخش موردنظر برای چینش<select id="bannerAlignSection"></select></label><label>چینش این بخش<select id="bannerSectionAlign">${TextAlignment.options()}</select></label><button id="bannerAlignReset" class="wide-button" type="button">بازگرداندن چینش‌های اصلی</button><small class="muted">چینش هر بخش مستقل است. چینش نام، خدمات و قیمت یک هتل را از فرم همان هتل هم می‌توانی تغییر بدهی.</small>${fontSelect('all','فونت کل بنر')}${fontSelect('title','عنوان شهر')}${fontSelect('hotel','نام و خدمات هتل')}${fontSelect('price','قیمت‌ها')}${fontSelect('footer','متن پایین')}<label>افزودن فایل فونت<input id="bannerFontUpload" type="file" accept=".ttf,.otf,.woff,.woff2"></label><div class="two"><label>رنگ اصلی<input id="bannerPrimary" type="color"></label><label>رنگ مکمل<input id="bannerAccent" type="color"></label></div><button id="bannerStyleReset" class="wide-button">فونت، رنگ و چینش اصلی نمونه</button></section>
 <section><h2><span>۰۶</span> تماس و خدمات</h2>${input('phone','تلفن',45)}<label>آدرس<textarea data-banner-field="address" rows="3" maxlength="240"></textarea></label>${[1,2,3,4,5].map(i=>`<label>خدمات ${fa(i)}<textarea data-banner-field="feature${i}" rows="2" maxlength="100"></textarea></label>`).join('')}<p class="muted">فیلدهای خدمات متناسب با قالب انتخابی نمایش داده می‌شوند.</p></section>
 </aside><section class="preview-area"><div class="toolbar"><div><h1>پیش‌نمایش بنر</h1><p id="bannerSummary"></p></div><div class="actions"><button id="bannerReference">نمایش مرجع</button><button type="button" id="bannerExcel">Excel چارتری</button><button id="bannerPNG">PNG</button><button id="bannerPDF" class="primary">PDF</button></div><p id="bannerStatus" class="download-status" role="status" aria-live="polite"></p></div><div class="tip">روی کارت هتل در پیش‌نمایش بزن تا فرم ویرایش باز شود. افزودن و حذف هتل، چیدمان و تعداد صفحات را خودکار تنظیم می‌کند.</div><div id="bannerPages"></div><footer class="hint">بدون اینترنت و API · عکس‌ها و فونت‌های واردشده در همین صفحه نگه داشته می‌شوند؛ پیش از بستن خروجی بگیر.</footer></section>`;
 workspace.querySelector('[data-banner-field="flight"]').closest('.two').insertAdjacentHTML('afterend',amount('child','کودک بدون تخت')+input('outboundTime','ساعت رفت',20)+input('returnTime','ساعت برگشت',20));
 document.body.append(workspace);
 const cardBar=get('columnBar').cloneNode(true);
 cardBar.disabled=false;
 for(const element of [cardBar,...cardBar.querySelectorAll('[id]')])element.id='banner-'+element.id;
 get('bannerPages').before(cardBar);
 const cardEditor=createColumnEditor(get('bannerPages'),'banner-');
 function styleHotelColumns(page,styles){
  for(const field of page.querySelectorAll('[data-banner-section^="hotel"]')){
   const key=field.dataset.bannerSection, node=field.querySelector('[data-fit]');
   if(!node)continue;
   field.dataset.column=key;
   const style=styles[key];
   if(!style)continue;
   if(style.font)node.style.setProperty('font-family','"'+style.font+'",Tahoma,Arial,sans-serif','important');
   if(style.size)node.style.fontSize=style.size+'px';
   if(style.color)node.style.color=style.color;
   if(style.align){TextAlignment.apply(field,style.align);TextAlignment.apply(node,style.align);}
   cardEditor.applyEmphasis(node,style);
  }
 }
 function syncHotelColumns(m,host){
  if(reference||category!=='tourism'||!m.hotels.length)return cardEditor.sync(null);
  const items=alignmentSections().filter(([key])=>key.startsWith('hotel')).map(([key,label])=>{
   const node=host.querySelector('[data-column="'+key+'"] [data-fit]');
   const css=node&&getComputedStyle(node);
   return {key,label,style:{size:parseFloat(css?.fontSize),weight:css?.fontWeight,...m.columns[key]}};
  });
  cardEditor.sync({id:design,items,fonts:workspace.querySelector('[data-banner-font="hotel"]'),update(key,patch){
   if(busy)return;
   if(patch)m.columns[key]={...m.columns[key],...patch};
   else delete m.columns[key];
   render();
  }});
 }
 // A closed gallery should not fetch every full-resolution thumbnail. In
 // particular, avoid putting megabytes of data URLs in a single HTML string.
 const thumbnails='IntersectionObserver' in window ? new IntersectionObserver(entries=>{
  for(const entry of entries){
   if(!entry.isIntersecting)continue;
   const button=entry.target;
   button.querySelector('img').src=BANNER_TEMPLATES[button.dataset.bannerDesign].image;
   thumbnails.unobserve(button);
  }
 }) : null;
 for(const button of workspace.querySelectorAll('[data-banner-design]')){
  if(thumbnails)thumbnails.observe(button);
  else button.querySelector('img').src=BANNER_TEMPLATES[button.dataset.bannerDesign].image;
 }
 const dialog=document.createElement('dialog');dialog.id='hotelDialog';dialog.innerHTML=`<form id="hotelForm"><div class="hotel-dialog-head"><h2 id="hotelDialogTitle">اطلاعات هتل</h2><button type="button" id="hotelCancel" aria-label="بستن فرم هتل">✕</button></div><div class="hotel-dialog-grid"><div><div id="hotelImagePreview" class="hotel-image-preview">عکس هتل</div><label>بارگذاری عکس هتل<input id="hotelPhoto" type="file" accept="image/png,image/jpeg,image/webp"></label><div class="two"><label>جای افقی عکس<input id="hotelPhotoX" type="range" min="0" max="100" value="50"></label><label>جای عمودی عکس<input id="hotelPhotoY" type="range" min="0" max="100" value="50"></label></div><button type="button" id="hotelPhotoRemove" class="wide-button">حذف عکس</button></div><div><label>نام هتل<input id="hotelName" maxlength="120" required dir="auto"></label><div class="two"><label>تعداد ستاره<select id="hotelStars"><option value="">بدون ستاره</option>${[1,2,3,4,5].map(n=>`<option value="${n}">${n} ★</option>`).join('')}</select></label><label>خدمات<textarea id="hotelService" rows="3" maxlength="220" placeholder="UALL / ALL / BB" dir="auto"></textarea></label></div><div class="hotel-align-controls">${[["Name","نام هتل"],["Service","ستاره و خدمات"],["Price","قیمت و ارز"]].map(([key,label])=>`<label>چینش ${label}<select id="hotel${key}Align">${TextAlignment.options("پیروی از تنظیمات بنر")}</select></label>`).join("")}</div><label>قیمت<input id="hotelPrice" maxlength="45" dir="ltr" placeholder="مثلاً 1,020 یا 139,000,000"></label><label>ارز<select id="hotelUnit"><option value="">انتخاب ارز…</option>${currencyOptions()}</select></label><p class="muted">قیمت صفر حفظ می‌شود. مبلغ خالی با «—» نمایش داده می‌شود. نماد €، $، تومان یا ریال کنار قیمت قرار می‌گیرد.</p><p id="hotelDialogStatus" role="status" aria-live="polite"></p></div></div><div class="hotel-dialog-actions"><button type="submit" id="hotelSave" class="primary">ذخیرهٔ هتل</button><button type="button" id="hotelCancelBottom">انصراف</button></div></form>`;document.body.append(dialog);
 function syncFields(){
  const p=P(),keys=p.installmentLayout?new Set(Object.keys(p.fields)):p.collectionLayout?new Set(Object.keys(p.fields)):p.visaLayout?new Set(VisaBanner.fieldDefinitions().map(([key])=>key)):p.referenceLayout?new Set([...Object.keys(p.slots),'flight','flightLabel','flightUnit','commissionUnit',...(p.slots.child?['childUnit']:[])]):new Set(['offer','city','english','country','date','airline','tagline','commissionLabel','commission','commissionUnit','flightLabel','flight','flightUnit','phone','address',...(design==='pink'?['slogan','feature1','feature2','feature3','feature4']:[])]);
  for(const field of workspace.querySelectorAll('[data-banner-field]')){
   let host=field.closest('.field-with-alignment')||field.closest('label');
   const pair=field.closest('.two');if(pair)host=pair.closest('.banner-rate-alignment')||pair;
   host.hidden=!keys.has(field.dataset.bannerField);
  }
  for(const button of workspace.querySelectorAll('[data-banner-design]')){button.hidden=(BANNER_TEMPLATES[button.dataset.bannerDesign].category||'tourism')!==category;button.setAttribute('aria-pressed',String(button.dataset.bannerDesign===design));}
  workspace.classList.toggle('visa-mode',!!p.visaLayout);workspace.classList.toggle('installment-mode',!!p.installmentLayout);workspace.querySelector('.preview-area .tip').textContent=p.visaLayout?'روی ردیف کشور بزن تا نام، پرچم، توضیحات، قیمت‌ها و تخفیف‌ها را ویرایش کنی.':p.installmentLayout?`روی هر ${p.itemLabel||'کارت'} بزن تا نام، عکس، توضیحات و قیمت آن را ویرایش کنی.`:'روی کارت هتل در پیش‌نمایش بزن تا فرم ویرایش باز شود.';get('bannerAddHotel').closest('section').hidden=!!p.visaLayout;VisaBanner.sync(!!p.visaLayout,model());
  workspace.querySelector('[data-banner-field=city]').closest('label').firstChild.textContent=p.visaLayout||p.installmentLayout?'عنوان اصلی':'نام شهر';workspace.querySelector('[data-banner-font=hotel]').closest('label').firstChild.textContent=p.visaLayout?'کشورها و توضیحات':p.installmentLayout?'نام و توضیحات کارت‌ها':'نام و خدمات هتل';
  get('bannerTemplateHint').textContent=model().sourceId&&category==='tourism'?'هتل‌ها و قیمت‌ها از اکسل فروش وارد شده‌اند؛ عکس هتل را می‌توانید اضافه کنید.':p.visaLayout?'کشورها، توضیحات و نرخ‌ها را از فرم کشور ویرایش کن؛ تخفیف برای هر نرخ جداست.':p.installmentLayout?'متن‌ها، شرایط اقساط، کارت‌ها، عکس‌ها و لوگوهای این قالب همگی قابل ویرایش‌اند.':'اطلاعات بنر گردشگری را دستی وارد کن؛ از افزودن هتل برای عکس و قیمت استفاده کن.';TourismCollection.sync(p);InstallmentBanners.sync(p,model());
 }
 function status(text,error=false){get('bannerStatus').textContent=text;get('bannerStatus').classList.toggle('error',error);}
 function fontOptions(){const opts=[...get('globalFont').options].filter(o=>o.value).map(o=>[o.value,o.textContent]);for(const el of workspace.querySelectorAll('[data-banner-font]')){const value=model().fonts[el.dataset.bannerFont];el.replaceChildren(new Option('فونت اصلی / پیروی از کل بنر',''),...opts.map(([v,t])=>new Option(t,v)),...[...document.querySelectorAll('style[data-banner-font-family]')].map(s=>new Option(s.dataset.fontName,s.dataset.bannerFontFamily)));el.value=value;}}
 function sync(){syncFields();const m=model();for(const e of workspace.querySelectorAll('[data-banner-field]'))e.value=m.fields[e.dataset.bannerField]??'';for(const k of ['agency','airline']){workspace.querySelector(`[data-banner-show="${k}"]`).checked=m.show[k];workspace.querySelector(`[data-banner-scale="${k}"]`).value=m.scale[k];}for(const e of workspace.querySelectorAll('[data-banner-size]'))e.value=m.sizes[e.dataset.bannerSize];get('bannerPrimary').value=m.primary;get('bannerAccent').value=m.accent;get('bannerDesign').value=design;syncAlignment();fontOptions();hotelList();}

 function alignmentSections(){if(P().installmentLayout)return InstallmentBanners.definitions(P());if(P().collectionLayout)return TourismCollection.definitions(P());if(P().visaLayout)return VisaBanner.fieldDefinitions();if(P().referenceLayout)return [...Object.keys(P().slots).map(key=>[key,({city:'نام شهر',offer:'تیتر پیشنهاد',date:'تاریخ حرکت',dateLabel:'عنوان تاریخ',english:'نام لاتین شهر',country:'زیرعنوان لاتین',airline:'ایرلاین و نرخ پرواز',commission:'مبلغ و ارز کمیسیون',commissionLabel:'عنوان کمیسیون',tagline:'متن معرفی',cta:'متن رزرو',signoff:'متن پایانی',phone:'تلفن',address:'آدرس'})[key]||(key.startsWith('feature')?'خدمات '+fa(key.slice(7)):key)]),['hotelName','نام همهٔ هتل‌ها'],['hotelService','ستاره و خدمات هتل‌ها'],['hotelPrice','قیمت و ارز هتل‌ها']];return [
  ['offer','تیتر پیشنهاد'],['city','نام شهر'],['date','تاریخ حرکت'],['english','نام لاتین شهر'],['country','زیرعنوان لاتین'],
  ...(design==='pink'?[['slogan','شعار لاتین'],['airline','ایرلاین و نرخ پرواز']]:[]),
  ['commission','کمیسیون (عنوان، مبلغ و ارز)'],...(design==='square'?[['flight','نرخ پرواز (عنوان، مبلغ و ارز)']]:[]),
  ['tagline',design==='square'?'متن پرواز و ایرلاین':'متن معرفی'],['hotelName','نام همهٔ هتل‌ها'],
  ...(design==='square'?[['hotelService','ستاره و خدمات هتل‌ها']]:[]),['hotelPrice','قیمت و ارز هتل‌ها'],
  ['phone','تلفن فوتر'],['address','آدرس فوتر'],...(design==='pink'?[1,2,3,4].map(i=>['feature'+i,'خدمات '+fa(i)]):[])
 ];}
 function syncAlignment(){const selector=get('bannerAlignSection'),prev=selector.value;selector.replaceChildren(...alignmentSections().map(([k,t])=>new Option(t,k)));if([...selector.options].some(o=>o.value===prev))selector.value=prev;get('bannerGlobalAlign').value=model().aligns.all||'';get('bannerSectionAlign').value=document.getElementById('bannerAlignAll')?.checked?model().aligns.all||'':model().aligns[selector.value]||'';}
 function alignmentChanged(){reference=false;get('bannerReference').textContent='نمایش مرجع';render();}
 function applyAlignment(page){const m=model();for(const el of page.querySelectorAll('[data-banner-section]')){
  const key=el.dataset.bannerSection,hotel=el.closest('[data-banner-hotel]'),h=hotel?m.hotels[Number(hotel.dataset.bannerHotel)]:null;
  const value=h?.aligns?.[key.replace('hotel','')]||m.aligns[key]||m.aligns.all;TextAlignment.apply(el,value);
 }}
 get('bannerGlobalAlign').addEventListener('input',()=>{model().aligns.all=get('bannerGlobalAlign').value;alignmentChanged();});
 get('bannerAlignSection').addEventListener('change',()=>{if(document.getElementById('bannerAlignAll'))document.getElementById('bannerAlignAll').checked=false;get('bannerSectionAlign').value=model().aligns[get('bannerAlignSection').value]||'';});
 get('bannerSectionAlign').addEventListener('input',()=>{const value=get('bannerSectionAlign').value;if(document.getElementById('bannerAlignAll')?.checked){model().aligns.all=value;get('bannerGlobalAlign').value=value;}else model().aligns[get('bannerAlignSection').value]=value;alignmentChanged();});
 get('bannerAlignReset').addEventListener('click',()=>{model().aligns={};for(const h of model().hotels)h.aligns={};syncAlignment();alignmentChanged();});
 function hotelList(){if(P().visaLayout){VisaBanner.list(model());return;}const m=model(),item=P().installmentLayout?(P().itemLabel||'کارت'):'هتل',plural=P().installmentLayout?(P().itemPlural||'کارت'):'هتل';get('bannerHotelCount').textContent=`${fa(m.hotels.length)} ${plural} · حداکثر ${fa(P().capacity)} ${plural} در هر صفحه`;get('bannerHotels').innerHTML=m.hotels.map((h,i)=>`<div class="banner-hotel-summary"><button class="banner-hotel-open" data-edit-hotel="${i}">${h.photo?`<img src="${h.photo}" alt="">`:'<span class="hotel-thumbnail-placeholder">＋</span>'}<span><b>${esc(h.name||item+' جدید')}</b><small>${esc(String(h.price??'').trim()?price(h.price,h.unit):(h.service||'بدون قیمت'))}</small></span></button><div class="hotel-order"><button data-move-hotel="${i}" data-step="-1" ${i===0?'disabled':''} aria-label="انتقال ${item} به قبل">↑</button><button data-move-hotel="${i}" data-step="1" ${i===m.hotels.length-1?'disabled':''} aria-label="انتقال ${item} به بعد">↓</button><button data-delete-hotel="${i}" aria-label="حذف ${item} ${esc(h.name)}">حذف</button></div></div>`).join('');}
 function normalizedAmount(value){const s=latin(value).trim().replace(/[٬,\s]/g,'').replace(/٫/g,'.');if(/^\d{1,3}(\.\d{3})+$/.test(s))return Number(s.replace(/\./g,''));return /^\d+(\.\d{1,2})?$/.test(s)?Number(s):null;}
 function price(value,unit){if(value&&typeof value==='object'&&Array.isArray(value.parts))return window.PackagePricingBridge.bannerPrice(value);if(String(value??'').trim()==='')return '—';const n=normalizedAmount(value),v=n===null?String(value):new Intl.NumberFormat('en-US',{maximumFractionDigits:2}).format(n);return ['$','€'].includes(unit)?unit+' '+v:v+(unit?' '+unit:'');}
 function restored(){const m=model();return Object.values(m.aligns).some(Boolean)||!!m.background||Object.keys(m.dirty).length>0||m.layoutDirty||m.hotels.length!==P().capacity||m.hotels.some(h=>h.dirty)||Object.keys(m.logos).length>0||m.show.agency!==defaults().agency||!m.show.airline||m.scale.agency!==100||m.scale.airline!==100||Object.values(m.fonts).some(Boolean)||Object.values(m.sizes).some(s=>s!==100)||m.primary!==defaults().primary||m.accent!==defaults().accent;}
 function changed(key,group='all'){const m=model();return restored()||!!m.dirty[key]||!!m.fonts.all||!!m.fonts[group]||m.sizes[group]!==undefined&&m.sizes[group]!==100||m.primary!==defaults().primary||m.accent!==defaults().accent;}
 function typeStyle(group,size){const m=model(),font=m.fonts[group]||m.fonts.all;return `font-size:${size*(m.sizes[group]||100)/100}px;${font?`font-family:'${esc(font)}',Tahoma,Arial,sans-serif;`:''}`;}
 function box(cls,rect,html,attrs=''){const section=cls.includes('square-date')||cls.includes('pink-date')?'date':cls.includes('pink-airline')?'airline':cls.includes('pink-commission')?'commission':'';if(section)attrs+=` data-banner-section="${section}"`;const [x,y,w,h]=rect;return `<div class="${cls}" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px" ${attrs}>${html}</div>`;}
 function textBox(key,rect,size,group='all',cls='',content){return box('banner-text '+cls,rect,`<span data-fit style="${typeStyle(group,size)}">${content??esc(model().fields[key])}</span>`,`data-banner-section="${key}"`);}
 function cleanHero(){return restored();}
 function cleanPatch(rect){const p=P(),[x,y]=rect;return box('banner-clean-region',rect,`<img src="${BANNER_BACKGROUNDS[design]}" alt="" style="position:absolute;left:${-x}px;top:${-y}px;width:${p.width}px;height:${p.height}px">`);}
 function hero(){const m=model(),f=m.fields;let html='';
  if(design==='square'){
   if(cleanHero()||changed('offer','title'))html+=textBox('offer',[501,208,247,57],37,'title','banner-offer',esc(f.offer));
   if(cleanHero())html+=textBox('city',[353,274,544,117],87,'title','banner-city city-square');
   if(cleanHero()||changed('date'))html+=box('banner-pill square-date',[406,394,430,67],`<i>${icon('calendar')}</i><span data-fit style="${typeStyle('all',35)}">${esc(prettyFa(f.date))}</span>`);
   if(changed('english')&&(f.english!==P().fields.english||model().aligns.english||model().aligns.all&&f.english))html+=textBox('english',[280,361,180,28],22,'all','banner-extra-latin');
   if(changed('country')&&(f.country!==P().fields.country||model().aligns.country||model().aligns.all&&f.country))html+=textBox('country',[807,367,180,25],15,'all','banner-extra-latin');
  }else{
   if(cleanHero())html+=textBox('slogan',[99,203,132,129],24,'all','banner-slogan');
   if(cleanHero()||changed('offer','title'))html+=textBox('offer',[387,68,309,72],39,'title','banner-offer');
   if(cleanHero())html+=textBox('city',[270,148,542,127],84,'title','banner-city city-pink');
   if(cleanHero()||changed('english'))html+=textBox('english',[329,278,350,37],32,'all','banner-latin');
   if(cleanHero()||changed('country'))html+=textBox('country',[500,318,190,18],14,'all','banner-country');
   if(cleanHero()||changed('tagline'))html+=textBox('tagline',[910,277,186,76],22,'all','banner-tagline');
   if(cleanHero()||changed('date'))html+=box('banner-pill pink-date',[168,357,235,53],`<i>${icon('calendar')}</i><span data-fit style="${typeStyle('all',30)}">${esc(prettyFa(f.date))}</span>`);
   if(cleanHero()||changed('airline')||changed('flight','price')||changed('flightUnit')||changed('flightLabel'))html+=box('banner-pill pink-airline',[414,357,234,53],`<i>${icon('plane')}</i><span data-fit style="${typeStyle('all',f.flight?19:30)}">${esc(f.airline)}${f.flight?'<small>'+esc(f.flightLabel+': '+price(f.flight,f.flightUnit))+'</small>':''}</span>`);
   if(cleanHero()||changed('commission','price')||changed('commissionUnit')||changed('commissionLabel'))html+=box('banner-pill pink-commission',[657,357,282,53],`<i>${icon('coins')}</i><span data-fit style="${typeStyle('price',19)}">${esc(f.commissionLabel+': '+price(f.commission,f.commissionUnit))}</span>`);
  }
  return html;
 }
 function footer(){const f=model().fields;let html='';
  if(design==='square'){
   for(const [key,rect] of [['commission',[136,944,487,57]],['flight',[635,944,487,57]]])if(changed(key,'price')||changed(key+'Label')||changed(key+'Unit'))html+=box('banner-pill square-rate',rect,`<span data-fit style="${typeStyle('price',32)}">${esc(f[key+'Label'])}: <b dir="ltr">${esc(price(f[key],f[key+'Unit']))}</b></span>`,`data-banner-section="${key}"`);
   if(changed('tagline','footer')||changed('airline'))html+=textBox('tagline',[460,1025,610,46],30,'footer','banner-footer-text',`${icon('plane')} ${esc(f.tagline===P().fields.tagline?'پرواز با '+f.airline:f.tagline)}`);
   if(changed('phone','footer'))html+=textBox('phone',[548,1079,557,51],47,'footer','banner-footer-text footer-phone');
   if(changed('address','footer'))html+=textBox('address',[533,1134,656,86],32,'footer','banner-footer-text');
  }else{
   const xs=[80,324,572,814],icons=['plane','hotel','shield','headset'];for(let i=0;i<4;i++)if(changed('feature'+(i+1),'footer'))html+=box('banner-feature',[xs[i],1090,229,84],`<i>${icon(icons[i])}</i><span data-fit style="${typeStyle('footer',21)}">${esc(f['feature'+(i+1)])}</span>`,`data-banner-section="feature${i+1}"`);
   if(changed('phone','footer'))html+=textBox('phone',[106,1272,211,47],32,'footer','banner-footer-text footer-phone');
   if(changed('address','footer'))html+=textBox('address',[351,1270,714,48],24,'footer','banner-footer-text');
  }return html;
 }
 function logos(){const m=model(),p=P();let html='';for(const k of ['agency','airline']){const originally=k==='airline'||design==='square',dirty=m.logos[k]||m.scale[k]!==100||m.show[k]!==originally||restored();if(!dirty)continue;const rect=p.logoBoxes[k],src=m.logos[k]||p.logos[k];if(!m.background&&!cleanHero()&&(k!=='airline'||design!=='square'))html+=cleanPatch(rect);if(!m.show[k]){if(k==='airline'&&design==='square')html+=box('banner-logo logo-on-footer',rect,'');continue;}html+=box('banner-logo '+(k==='airline'&&design==='square'?'logo-on-footer':''),rect,m.show[k]?`<img src="${src}" alt="لوگوی ${k==='agency'?'آژانس':'ایرلاین'}" style="max-width:${m.scale[k]}%;max-height:${m.scale[k]}%">`:'');}return html;}
 function cardHTML(h,index,rect){const m=model(),isPink=design==='pink',num=index+1;return box('banner-hotel-card '+(isPink?'hotel-pink':'hotel-square'),rect,`<div class="banner-hotel-photo">${h.photo?`<img src="${h.photo}" alt="عکس ${esc(h.name)}" style="object-position:${h.photoX??50}% ${h.photoY??50}%">`:`<div class="no-hotel-photo">${icon('hotel')}<span>عکس هتل</span></div>`}</div><div class="banner-hotel-info"><div class="banner-hotel-name" data-banner-section="hotelName"><span data-fit style="${typeStyle('hotel',isPink?21:32)}">${esc((isPink?num+'. ':'')+h.name)}</span></div>${!isPink?`<div class="banner-hotel-service" data-banner-section="hotelService"><span data-fit style="${typeStyle('hotel',27)}"><b>${esc(h.stars?h.stars+' ★':'')}</b> ${esc(h.service)}</span></div>`:''}<div class="banner-hotel-price" data-banner-section="hotelPrice"><span data-fit style="${typeStyle('price',isPink?33:50)}">${esc(price(h.price,isPink&&!['$','€','ISO'].includes(h.unit)?'':h.unit))}${isPink&&!['$','€','ISO'].includes(h.unit)&&String(h.price).trim()?`<small style="${typeStyle('price',21)}">${esc(h.unit)}</small>`:''}</span></div></div>`,`data-banner-hotel="${index}" role="button" tabindex="0" aria-label="ویرایش ${esc(h.name)}"`);}
 function layout(count){const [x,y,w,h]=P().grid,cols=count===1?1:2,rows=Math.ceil(count/cols),gap=design==='pink'?14:17,cardW=(w-gap*(cols-1))/cols,cardH=Math.min((h-gap*(rows-1))/Math.max(1,rows),design==='pink'?235:300),totalH=rows*cardH+(rows-1)*gap,top=y+(h-totalH)/2;return Array.from({length:count},(_,i)=>{const row=Math.floor(i/cols),lastCount=count-row*cols<cols?count-row*cols:cols,offset=(w-(lastCount*cardW+(lastCount-1)*gap))/2;return [x+offset+i%cols*(cardW+gap),top+row*(cardH+gap),cardW,cardH];});}
 function staticLayout(){const [x,y,w,h]=P().grid,gap=design==='pink'?14:17,rows=P().capacity/2;return Array.from({length:P().capacity},(_,i)=>[x+(i%2)*(w+gap)/2,y+Math.floor(i/2)*(h+gap)/rows,(w-gap)/2,(h-gap*(rows-1))/rows]);}
 function makePage(start,count,total){const p=P(),source=model();
  // Materialize the editable hotel fields on artwork that normally shows a static card.
  const styled=Object.keys(source.columns).length>0;
  const m=styled?{...source,layoutDirty:true}:source;
  if(design==='istanbul_promo')return BannerDirect.istanbul(m,p,start,count,price,icon);
  if(design==='antalya_gold')return ReferenceBanners.render({p,m:{...m,background:m.background||BANNER_REFERENCE_CLEAN_IMAGES[design]},design,start,count,total,typeStyle,price,icon,applyAlignment});
  if(p.installmentLayout)return InstallmentBanners.render({p,m,design,start,count,total,typeStyle,price,applyAlignment});if(p.collectionLayout)return TourismCollection.render({p,m,design,start,count,total,typeStyle,price,applyAlignment});if(p.visaLayout)return VisaBanner.render({p,m,start,typeStyle,applyAlignment});if(p.referenceLayout)return ReferenceBanners.render({p,m,design,start,count,total,typeStyle,price,icon,applyAlignment});const page=document.createElement('article');page.className='banner-page '+design+(cleanHero()?' restored-hero':'');page.style.cssText=`width:${p.width}px;height:${p.height}px;--banner-primary:${m.primary};--banner-accent:${m.accent};`;let html=`<img class="banner-base" src="${m.background||(restored()?BANNER_BACKGROUNDS[design]:p.image)}" alt="زمینهٔ بنر">`;
  // Clean scenery is one continuous layer, preventing rectangular seams between edits.
  if(restored()){html+=box('banner-custom-shade',[0,0,p.width,design==='pink'?425:489],'');if(design==='square')html+=box('banner-custom-footer',[0,1010,1254,244],`<div class="footer-divider"></div><i class="footer-call">${icon('phone')}</i><i class="footer-location">${icon('pin')}</i>`);else{html+=box('banner-custom-features',[0,1080,1122,137],'');html+=box('banner-custom-contact',[30,1252,1062,83],`<i>${icon('phone')}</i>`);}}
  html+=hero()+footer()+logos();
  const tidy=source.layoutDirty||m.hotels.length!==p.capacity||!!m.background,rects=tidy?layout(count):staticLayout();
  const rebuild=styled||tidy||m.hotels.some(h=>h.dirty)||changed('hotel','hotel')||changed('price','price');
  if(rebuild){const [x,y,w,h]=p.grid;/* Background is already clean beneath the hotel grid. */}
  for(let j=0;j<count;j++){const i=start+j,h=m.hotels[i];if(rebuild)html+=cardHTML(h,i,rects[j]);else html+=box('banner-hotel-hit',rects[j],'',`data-banner-hotel="${i}" role="button" tabindex="0" aria-label="ویرایش ${esc(h.name)}"`);}
  if(total>1)html+=`<span class="banner-page-number">${fa(start/p.capacity+1)} / ${fa(total)}</span>`;page.innerHTML=html;applyAlignment(page);return page;
 }
 function fit(page){let ok=true;for(const el of page.querySelectorAll('[data-fit]')){let size=parseFloat(el.style.fontSize)||24;el.style.display='block';const parent=el.parentElement,cs=getComputedStyle(parent),width=parent.clientWidth-parseFloat(cs.paddingLeft)-parseFloat(cs.paddingRight),height=parent.clientHeight-parseFloat(cs.paddingTop)-parseFloat(cs.paddingBottom);const exceeds=()=>el.scrollWidth>Math.min(width,el.clientWidth)+2||el.scrollHeight>height+2;for(let n=0;n<240&&exceeds()&&size>10;n++){size-=.5;el.style.fontSize=size+'px';}if(exceeds())ok=false;}return VisaBanner.fit(page)&&ok;}
 function reason(){const m=model();if(jobs.size)return 'در حال آماده‌سازی عکس یا فونت…';if(P().visaLayout)return VisaBanner.reason(m);if(P().installmentLayout)return InstallmentBanners.reason(P(),m);if(!m.hotels.length)return 'با «افزودن هتل» اولین کارت را بساز.';const unnamed=m.hotels.findIndex(h=>!h.name.trim());if(unnamed>=0)return `نام هتل ${fa(unnamed+1)} را وارد کن.`;const unknown=m.hotels.findIndex(h=>String(h.price).trim()&&!h.unit);if(unknown>=0)return `ارز قیمت هتل ${fa(unknown+1)} را انتخاب کن.`;return '';}
 function render(){return ScrollPosition.keep(()=>renderContents());}
 function renderContents(){if(!active)return;const p=P(),host=get('bannerPages');host.replaceChildren();const scale=Math.min(1,Math.max(1,host.clientWidth-4)/p.width),m=model(),count=p.visaLayout?VisaBanner.count(m):m.hotels.length,total=Math.max(1,Math.ceil(count/p.capacity));let fits=true;
  if(reference){const img=new Image();img.src=p.image;img.className='reference-image';img.alt='مرجع اصلی بنر';host.append(img);}else for(let n=0;n<total;n++){const page=makePage(n*p.capacity,Math.min(p.capacity,count-n*p.capacity),total),wrap=document.createElement('div'),zoom=document.createElement('div');page.classList.toggle('crm-sale-prices',!!m.sourceId);
 styleHotelColumns(page,m.columns);
 BannerDirect.decorate(page,m,design,n*p.capacity);
 let pageEvent;
 for(const card of page.querySelectorAll('[data-banner-hotel]')){
  const hotel=m.hotels[Number(card.dataset.bannerHotel)];
  if(!hotel?.eventKind)continue;
  pageEvent=hotel.eventKind;
  addHotelEventIcon(card.querySelector('[data-banner-section="hotelName"]'),hotel.eventKind,28);
 }
 if(m.sourceId)for(const el of page.querySelectorAll('[data-banner-section]')){const key=el.dataset.bannerSection;if(['flight','commission'].includes(key)&&!m.fields[key]&&!m.fields[key+'Label'])el.remove();}if(pageEvent){
  const height=Math.round(p.width*.05),ratio=1-height/p.height;
  const layout=page.cloneNode(false);
  layout.classList.add('event-layout');
  layout.style.cssText+=';position:absolute;top:0;left:0;transform-origin:top center;transform:scale('+ratio+')';
  layout.append(...page.childNodes);
  page.append(layout);
  renderHotelEventLegend(page,pageEvent,[0,p.height-height,p.width,height],Math.round(height*.53));
 }
 wrap.className='page-wrap';wrap.style.cssText=`width:${p.width*scale}px;height:${p.height*scale+24}px`;zoom.className='page-scale';zoom.style.transform=`scale(${scale})`;zoom.append(page);wrap.append(zoom);host.append(wrap);fits=fit(page)&&fits;}
  BannerDirect.refresh(design);
  get('bannerSummary').textContent=`${p.label} · ${fa(count)} ${p.visaLayout?'کشور':p.installmentLayout?(p.itemPlural||'کارت'):'هتل'} · ${fa(total)} صفحه`;const why=reason()||(!fits?'متنی در کادر جا نمی‌شود؛ طول متن یا اندازهٔ فونت را کمتر کن.':'');get('bannerExcel').hidden=category!=='tourism';get('bannerExcel').disabled=busy||!model().hotels.length;get('bannerPNG').disabled=get('bannerPDF').disabled=busy||!!why;if(!busy)status(assetError||why||'آمادهٔ خروجی PNG و PDF',!!assetError||!!why&&!jobs.size);hotelList();
 }
 function setMode(mode){if(busy||state.busy||window.StickerEditor?.busy)return;active=mode==='banner';get('packageWorkspace').hidden=mode!=='package';workspace.hidden=!active;get('packageMode').setAttribute('aria-pressed',String(mode==='package'));get('bannerMode').setAttribute('aria-pressed',String(active));window.StickerEditor?.setActive(mode==='sticker');if(active){sync();render();document.fonts.ready.then(()=>{if(active)render();});}else if(mode==='package')window.requestAnimationFrame(renderPackageAfterBanner);}
 // File inputs are decoded locally and normalized to PNG, keeping transparent logos.
 async function imageFile(file){if(!file)return '';if(!/^image\/(png|jpeg|webp)$/.test(file.type)||file.size>20*1024*1024)throw Error('عکس PNG، JPG یا WebP تا ۲۰ مگابایت انتخاب کن.');const src=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(Error('عکس خوانده نشد.'));r.readAsDataURL(file);});const im=new Image();im.src=src;await im.decode();if(!im.naturalWidth||im.naturalWidth>20000||im.naturalHeight>20000)throw Error('ابعاد عکس مناسب نیست.');const c=document.createElement('canvas'),s=Math.min(1,2400/Math.max(im.naturalWidth,im.naturalHeight));c.width=Math.round(im.naturalWidth*s);c.height=Math.round(im.naturalHeight*s);c.getContext('2d').drawImage(im,0,0,c.width,c.height);return c.toDataURL('image/png');}
 function track(p){assetError='';jobs.add(p);get('hotelSave').disabled=true;render();p.catch(e=>{assetError=e.message||'فایل خوانده نشد.';status(assetError,true);get('hotelDialogStatus').textContent=e.message;}).finally(()=>{jobs.delete(p);get('hotelSave').disabled=jobs.size>0;render();}).catch(()=>{});return p;}
 function photoPreview(){const host=get('hotelImagePreview');host.innerHTML=draft?.photo?`<img src="${draft.photo}" alt="پیش‌نمایش عکس هتل" style="object-position:${draft.photoX??50}% ${draft.photoY??50}%">`:'عکس هتل';}
 function openHotel(index){return ScrollPosition.keep(()=>openHotelContents(index));}
 function openHotelContents(index){if(busy)return;const m=model();draft=index===undefined?{name:'',price:'',unit:'تومان',stars:P().installmentLayout?'':'5',service:P().installmentLayout?'':'UALL',photo:'',photoX:50,photoY:50,id:'hotel-'+m.next++}:structuredClone(m.hotels[index]);draft.index=index;draft.aligns||={};for(const key of ['Name','Service','Price'])get('hotel'+key+'Align').value=draft.aligns[key]||'';get('hotelDialogTitle').textContent=index===undefined?'افزودن هتل':'ویرایش هتل '+fa(index+1);for(const [id,key] of [['hotelName','name'],['hotelPrice','price'],['hotelUnit','unit'],['hotelStars','stars'],['hotelService','service'],['hotelPhotoX','photoX'],['hotelPhotoY','photoY']])get(id).value=draft[key]??'';const salePrice=!!draft.price?.parts;get('hotelPrice').readOnly=salePrice;get('hotelPrice').value=salePrice?price(draft.price):draft.price;get('hotelUnit').disabled=salePrice;get('hotelPhoto').value='';get('hotelDialogStatus').textContent=salePrice?'قیمت از اکسل فروش خوانده شده است؛ برای تغییر مبلغ، قیمت فروش را ویرایش کنید.':'';photoPreview();TourismCollection.openHotel(P(),draft);InstallmentBanners.openHotel(P(),draft);dialog.showModal();get('hotelName').focus({preventScroll:true});}
 function closeHotel(){return ScrollPosition.keep(()=>closeHotelContents());}
 function closeHotelContents(){TourismCollection.closeHotel();InstallmentBanners.closeHotel();photoSerial++;draft=null;dialog.close();}
 get('hotelForm').addEventListener('submit',e=>{e.preventDefault();if(!draft||jobs.size)return;for(const [id,key] of [['hotelName','name'],['hotelPrice','price'],['hotelUnit','unit'],['hotelStars','stars'],['hotelService','service']])if(!draft.price?.parts||!['price','unit'].includes(key))draft[key]=get(id).value.trim();if(draft.price&&!draft.price.parts&&normalizedAmount(draft.price)===null){get('hotelDialogStatus').textContent='قیمت را فقط به‌صورت عدد وارد کن؛ ارز از فهرست انتخاب می‌شود.';return;}if(draft.price&&!draft.unit){get('hotelDialogStatus').textContent='ارز قیمت را انتخاب کن.';return;}for(const key of ['Name','Service','Price'])draft.aligns[key]=get('hotel'+key+'Align').value;TourismCollection.saveHotel(P(),draft);const m=model(),index=draft.index;delete draft.index;draft.dirty=true;if(index===undefined){m.hotels.push(draft);m.layoutDirty=true;}else m.hotels[index]=draft;closeHotel();reference=false;get('bannerReference').textContent='نمایش مرجع';render();});
 get('hotelPhoto').addEventListener('change',e=>{const serial=++photoSerial,target=draft,file=e.target.files[0];track((async()=>{const src=await imageFile(file);if(draft!==target||serial!==photoSerial)return;draft.photo=src;draft.photoRemoved=false;photoPreview();})());});
 for(const [id,key] of [['hotelPhotoX','photoX'],['hotelPhotoY','photoY']])get(id).addEventListener('input',e=>{if(draft){draft[key]=Number(e.target.value);photoPreview();}});
 get('hotelPhotoRemove').addEventListener('click',()=>{photoSerial++;draft.photo='';draft.photoRemoved=true;get('hotelPhoto').value='';photoPreview();});for(const id of ['hotelCancel','hotelCancelBottom'])get(id).addEventListener('click',closeHotel);dialog.addEventListener('cancel',closeHotel);
 get('bannerHotels').addEventListener('click',e=>{const b=e.target.closest('button');if(!b||busy)return;if(b.dataset.editHotel!==undefined)openHotel(+b.dataset.editHotel);if(b.dataset.deleteHotel!==undefined){model().hotels.splice(+b.dataset.deleteHotel,1);model().layoutDirty=true;render();}if(b.dataset.moveHotel!==undefined){const i=+b.dataset.moveHotel,j=i+(+b.dataset.step),a=model().hotels;if(j>=0&&j<a.length){[a[i],a[j]]=[a[j],a[i]];model().layoutDirty=true;render();}}});
 get('bannerPages').addEventListener('click',e=>{const target=e.target.closest('[data-banner-hotel]');if(target)openHotel(+target.dataset.bannerHotel);});get('bannerPages').addEventListener('keydown',e=>{if(['Enter',' '].includes(e.key)&&e.target.dataset.bannerHotel!==undefined){e.preventDefault();openHotel(+e.target.dataset.bannerHotel);}});
 workspace.addEventListener('input',e=>{const t=e.target,m=model();assetError='';if(t.dataset.bannerField){m.fields[t.dataset.bannerField]=t.value;m.dirty[t.dataset.bannerField]=true;}else if(t.dataset.bannerFont)m.fonts[t.dataset.bannerFont]=t.value;else if(t.dataset.bannerSize){const n=Number(t.value);if(n<55||n>150)return;m.sizes[t.dataset.bannerSize]=n;}else if(t.dataset.bannerShow)m.show[t.dataset.bannerShow]=t.checked;else if(t.dataset.bannerScale)m.scale[t.dataset.bannerScale]=Number(t.value);else return;reference=false;get('bannerReference').textContent='نمایش مرجع';render();});
 for(const id of ['bannerPrimary','bannerAccent'])get(id).addEventListener('input',e=>{model()[id==='bannerPrimary'?'primary':'accent']=e.target.value;render();});
 workspace.addEventListener('change',e=>{const t=e.target;if(t.dataset.bannerLogo){const target=model(),k=t.dataset.bannerLogo;track((async()=>{target.logos[k]=await imageFile(t.files[0]);target.show[k]=true;sync();})());}});
 workspace.addEventListener('click',e=>{const b=e.target.closest('[data-banner-logo-reset]');if(b){const k=b.dataset.bannerLogoReset;if(k==='agency'&&location.protocol!=='file:')model().logos[k]='/brand/jahan-bastan-transparent.png';else delete model().logos[k];model().scale[k]=100;model().show[k]=k==='airline'||defaults().agency;sync();render();}});
 get('bannerBackground').addEventListener('change',e=>{const target=model();track((async()=>{target.background=await imageFile(e.target.files[0]);})());});get('bannerBackgroundReset').addEventListener('click',()=>{model().background='';get('bannerBackground').value='';render();});
 get('bannerStyleReset').addEventListener('click',()=>{model().aligns={};for(const h of model().hotels)h.aligns={};model().fonts={all:'',title:'',hotel:'',price:'',footer:''};model().sizes={title:100,hotel:100,price:100,footer:100};model().primary=defaults().primary;model().accent=defaults().accent;sync();render();});
 get('bannerFontUpload').addEventListener('change',e=>track((async()=>{const file=e.target.files[0];if(!file)return;if(!/\.(ttf|otf|woff2?)$/i.test(file.name)||file.size>20*1024*1024)throw Error('فایل فونت TTF، OTF، WOFF یا WOFF2 تا ۲۰ مگابایت انتخاب کن.');const family='BannerFont'+(++fontSerial),face=new FontFace(family,await file.arrayBuffer());await face.load();const src=await new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(r.result);r.onerror=rej;r.readAsDataURL(file);});const css=document.createElement('style');css.dataset.bannerFontFamily=family;css.dataset.fontName=file.name;css.textContent=`@font-face{font-family:'${family}';src:url('${src}');font-style:normal;font-weight:100 900;font-display:block}`;document.head.append(css);await document.fonts.load(`20px '${family}'`);model().fonts.all=family;fontOptions();})()));
 get('packageMode').addEventListener('click',()=>setMode('package'));get('bannerMode').addEventListener('click',()=>setMode('banner'));get('bannerDesign').addEventListener('change',e=>chooseDesign(e.target.value));get('bannerAddHotel').addEventListener('click',()=>openHotel());
 let designRequest=0;
 async function chooseDesign(id){
  const next=BANNER_TEMPLATES[id];
  if(busy||!next)return;
  const request=++designRequest;
  if(next.collectionLayout&&!window.TOURISM_COLLECTION_ASSETS){
   get('bannerTemplateHint').textContent='در حال بارگذاری عکس‌های قالب…';
   try{await track(window.PackageGeneratorModeLoader.loadCollectionPhotos());}
   catch{
    if(request===designRequest){
     get('bannerDesign').value=design;
     get('bannerTemplateHint').textContent='عکس‌ها بارگذاری نشدند. برای تلاش دوباره طرح را انتخاب کنید.';
    }
    return;
   }
   if(request!==designRequest||busy||!active)return;
  }
  ScrollPosition.keep(()=>{const alignScope=document.getElementById('bannerAlignAll');if(alignScope)alignScope.checked=false;design=id;category=P().category||'tourism';lastDesign[category]=id;get('bannerDesign').replaceChildren(...Object.entries(BANNER_TEMPLATES).filter(([,p])=>(p.category||'tourism')===category).map(([key,p])=>new Option(p.label,key)));for(const button of workspace.querySelectorAll('[data-banner-category]'))button.setAttribute('aria-pressed',String(button.dataset.bannerCategory===category));reference=false;get('bannerReference').textContent='نمایش مرجع';sync();render();});}
 workspace.querySelector('.banner-category-tabs').addEventListener('click',event=>{const button=event.target.closest('[data-banner-category]');if(button)chooseDesign(lastDesign[button.dataset.bannerCategory]);});
 get('bannerTemplateChoices').addEventListener('click',e=>{const b=e.target.closest('[data-banner-design]');if(!b||busy)return;get('bannerDesign').value=b.dataset.bannerDesign;get('bannerDesign').dispatchEvent(new Event('change',{bubbles:true}));});
 get('bannerReference').addEventListener('click',()=>{reference=!reference;get('bannerReference').textContent=reference?'بازگشت به بنر':'نمایش مرجع';render();});
 async function exportBanner(type,publish=false){if(busy)return;reference=false;get('bannerReference').textContent='نمایش مرجع';render();if(get('banner'+type.toUpperCase()).disabled)return;busy=true;const controls=[...workspace.querySelectorAll('input,select,textarea,button'),get('packageMode'),get('bannerMode')],was=controls.map(c=>c.disabled);controls.forEach(c=>c.disabled=true);const p=P(),pages=[...get('bannerPages').querySelectorAll('.banner-page:not(.event-layout)')],name=['بنر',model().fields.city||p.label,model().fields.date].filter(Boolean).join(' ').replace(/[<>:"/\\|?*\x00-\x1f]/g,'-').trim().slice(0,100),pdf=type==='pdf'?new jspdf.jsPDF({unit:'pt',format:[p.width*.75,p.height*.75],orientation:'portrait',compress:true}):null,images=[],stage=document.createElement('div');stage.style.cssText='position:absolute;left:0;top:0;z-index:-5;direction:ltr';document.body.append(stage);
  try{await Promise.all([...jobs]);await document.fonts.ready;for(let i=0;i<pages.length;i++){status(`ساخت ${type.toUpperCase()}؛ صفحهٔ ${fa(i+1)} از ${fa(pages.length)}…`);const page=pages[i].cloneNode(true);page.classList.add('exporting');stage.replaceChildren(page);await Promise.all([...page.querySelectorAll('img')].map(im=>im.decode()));fit(page);const canvas=await html2canvas(page,{scale:2,backgroundColor:'#fff',logging:false,windowWidth:Math.max(1440,p.width),width:p.width,height:p.height,scrollX:0,scrollY:0});if(pdf){if(i)pdf.addPage([p.width*.75,p.height*.75]);pdf.addImage(canvas.toDataURL('image/jpeg',.98),'JPEG',0,0,p.width*.75,p.height*.75);}else{const blob=await new Promise(r=>canvas.toBlob(r,'image/png'));if(!blob)throw Error('ساخت تصویر ناموفق بود.');images.push(new Uint8Array(await blob.arrayBuffer()));}canvas.width=canvas.height=0;}
   if(publish)await window.PackageDailyPublisher.publishPages(images,name);else if(pdf){
    if(!window.RubiMobileOutput?.available()||!window.RubiMobileOutput.open([{name:name+'.pdf',blob:pdf.output('blob')}]))pdf.save(name+'.pdf');
   }else if(images.length>1&&window.RubiMobileOutput?.available()&&window.RubiMobileOutput.open(
    images.map((bytes,i)=>({name:name+'-'+(i+1)+'.png',blob:new Blob([bytes],{type:'image/png'})})))) {
    reportPackageExport('banner',true);status('فایل آماده شد.');return;
   }else if(images.length===1)download(new Blob(images,{type:'image/png'}),name+'.png');else download(new Blob([fflate.zipSync(Object.fromEntries(images.map((b,i)=>[name+'-'+(i+1)+'.png',b])),{level:0})],{type:'application/zip'}),name+'-PNG.zip');if(!publish)reportPackageExport('banner',true);status(publish?'پکیج به پکیج‌های روز ارسال شد.':'فایل آماده شد.');
  }catch(e){if(!publish)reportPackageExport('banner',false);status('خروجی ساخته نشد: '+e.message,true);}finally{stage.remove();busy=false;controls.forEach((c,i)=>c.disabled=was[i]);}
 }
 get('bannerExcel').addEventListener('click',()=>{
  try{CharterExport.banner(model(),state.data,state.cards);reportPackageExport('charter',true);}
  catch(error){reportPackageExport('charter',false);status(error.message,true);}
 });
 window.PackageDailyPublisher?.register('bannerPNG',()=>exportBanner('png',true));get('bannerPNG').addEventListener('click',()=>exportBanner('png'));get('bannerPDF').addEventListener('click',()=>exportBanner('pdf'));let resize;window.addEventListener('resize',()=>{clearTimeout(resize);resize=setTimeout(render,160);});
 VisaBanner.mount({workspace,model,render,track,imageFile,busy:()=>busy});
 TourismCollection.mount({workspace,model,render,track,imageFile});
 InstallmentBanners.mount({workspace,model,render,track,imageFile});
 BannerDirect.mount({workspace,model,render,chooseDesign,openHotel,track,imageFile,busy:()=>busy,design:()=>design});
 return {render,setMode,importPricing:()=>{if(active){sync();render();}},alignmentDefinitions:alignmentSections,getAlignment:key=>model().aligns[key]||'',setAlignment:(key,value)=>{
  if(busy||!['','left','center','right'].includes(value)||!alignmentSections().some(([k])=>k===key))return;model().aligns[key]=value;get('bannerSectionAlign').value=model().aligns[get('bannerAlignSection').value]||'';alignmentChanged();
 },getHotelAlignment:(index,key)=>model().hotels[index]?.aligns?.[key]||'',setHotelAlignment:(index,keys,value)=>{
  if(busy||!['','left','center','right'].includes(value))return;const h=model().hotels[index];if(!h)return;h.aligns||={};for(const key of Array.isArray(keys)?keys:[keys])if(['Name','Service','Price','Description','RoomType'].includes(key))h.aligns[key]=value;h.dirty=true;alignmentChanged();
 },get design(){return design;},get active(){return active;}};
})();
