const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=value=>Number.isFinite(value)&&value>0?new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0}).format(value)+' USD':'Price on request';
const safeImage=value=>{try{const u=new URL(value);return u.protocol==='https:'?u.href:'';}catch{return '';}};

// Request smaller renditions only from the public Spark photo CDN.
// The main gallery and its retry control always use the original MediaURL.
export function previewUrl(original,size='320x240'){
 const m=/^https:\/\/cdn\.photos\.sparkplatform\.com\/([\w-]+)\/([\w-]+\.(?:jpe?g|webp|png))$/i.exec(original);
 return m?'https://cdn.resize.sparkplatform.com/'+m[1]+'/'+size+'/true/'+m[2]:original;
}
export function previewFallback(img,original){
 if(img.src===original)return;
 img.onerror=()=>{img.onerror=null;img.src=original;};
}

export function propertyDetailsHref(mls){
 const url=new URL(location.href);url.searchParams.set('property',mls);url.hash=document.querySelector('#ov-grid')?'properties':'properties';return url.pathname+url.search+url.hash;
}

export function setupPropertyDetails({completedOnly=false,returnLabel='Back to your results',onDismiss,acceptInitial}={}){
 let rows=[],dialog,active='',photos=[],photoIndex=0,requestNumber=0,controller,origin,scrollBefore=0,overflowBefore='',pending='';
 const anchor=document.querySelector('#ov-grid')?'properties':'properties';
 const isOpen=()=>Boolean(dialog?.open);
 function create(){
  if(dialog)return;
  dialog=document.createElement('dialog');dialog.className='cd-dialog';dialog.setAttribute('aria-labelledby','cd-title');
  dialog.innerHTML=`<div class="cd-panel"><header class="cd-header"><button type="button" class="cd-back">← ${esc(returnLabel)}</button><span>Baja International Realty · Property details</span></header><div class="cd-content"><h2 id="cd-title">Property details</h2><div id="cd-body" aria-live="polite"></div></div></div>`;
  document.body.append(dialog);
  dialog.querySelector('.cd-back').addEventListener('click',close);
  dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
  dialog.addEventListener('click',event=>{if(event.target===dialog)close();});
  dialog.addEventListener('keydown',event=>{if(!photos.length||/INPUT|TEXTAREA|SELECT/.test(event.target.tagName))return;if(event.key==='ArrowLeft'||event.key==='ArrowRight'){event.preventDefault();showPhoto(photoIndex+(event.key==='ArrowLeft'?-1:1));}});
 }
 // On a verified direct visit the main image gets the first use of the
 // connection. A slow or missing image must never block the results list.
 let firstDone,firstDeadline;
 function afterFirstPhoto(callback){
  if(!isOpen()||firstDone)return callback();
  firstDone=callback;
  firstDeadline=setTimeout(finishFirst,3500);
 }
 function finishFirst(){
  if(!firstDone)return;
  clearTimeout(firstDeadline);
  const done=firstDone;firstDone=null;
  void done();
  if(isOpen()&&photos.length)setupThumbs();
 }
 let photoTimer,thumbObserver;
 function stopThumbs(){
  thumbObserver?.disconnect();
  thumbObserver=undefined;
 }
 function setupThumbs(){
  const strip=dialog.querySelector('.cd-thumbs');
  const loadThumb=img=>{
   const original=photos[Number(img.dataset.index)]?.url;
   if(!original)return;
   const small=previewUrl(original);
   if(small!==original)previewFallback(img,original);
   img.src=small;
  };
  if(typeof IntersectionObserver==='function'){
   thumbObserver=new IntersectionObserver((entries,observer)=>{
    if(observer!==thumbObserver)return;
    for(const entry of entries)if(entry.isIntersecting){
     observer.unobserve(entry.target);loadThumb(entry.target);
    }
   },{root:strip,rootMargin:'0px 130px'});
  }
  for(const button of dialog.querySelectorAll('[data-photo]')){
   const img=button.querySelector('img');
   if(thumbObserver)thumbObserver.observe(img);else loadThumb(img);
  }
 }
 function resetPhoto(){
  clearTimeout(photoTimer);
  const img=dialog?.querySelector('.cd-main-photo');
  if(img)img.onload=img.onerror=null;
 }
 function dismiss(){
  stopThumbs();resetPhoto();
  requestNumber++;controller?.abort();active='';pending='';photos=[];finishFirst();
  if(!isOpen())return;
  dialog.close();document.body.style.overflow=overflowBefore;window.scrollTo({top:scrollBefore,behavior:'instant'});
  const target=origin?.isConnected?origin:document.querySelector(`[data-property-details="${origin?.dataset?.homeDetails||''}"]`);
  target?.focus({preventScroll:true});
  onDismiss?.();
 }
 function close(){
  if(history.state?.birPropertyOverlay){history.back();return;}
  const url=new URL(location.href);url.searchParams.delete('property');url.hash=anchor;history.replaceState(history.state,'',url);dismiss();
 }
 function inquiry(row,title){
  const url=new URL(propertyDetailsHref(row.mls),location.href);url.searchParams.delete('bir_internal');
  const message=`Hello Don, I am interested in ${title} (MLS ${row.mls}). Please send current details or help arrange a showing.\n${url.href}`;
  return `<section class="cd-contact"><h3>Interested in this property?</h3><p>Ask Don for current details, compare it with your favorites, or arrange a showing.</p><div class="cd-actions"><a class="button" href="https://wa.me/526241296245?text=${encodeURIComponent(message)}" target="_blank" rel="noopener">WhatsApp Don ↗</a><a class="cd-email" href="mailto:don@bircabo.com?subject=${encodeURIComponent(title+' · MLS '+row.mls)}&body=${encodeURIComponent(message)}">Email Don</a><a class="cd-email" href="tel:+526241296245">Call Don</a></div></section>`;
 }
 function showPhoto(index){
  if(!photos.length||!isOpen())return;photoIndex=(index+photos.length)%photos.length;
  resetPhoto();
  const photo=photos[photoIndex],stage=dialog.querySelector('.cd-photo-stage');
  const status=stage.querySelector('.cd-progress'),message=stage.querySelector('[role="status"]'),retry=stage.querySelector('.cd-retry');
  const position=`${photoIndex+1} of ${photos.length}`;
  const img=document.createElement('img');
  img.className='cd-main-photo';img.width=1200;img.height=800;img.fetchPriority='high';
  img.alt=`${dialog.querySelector('#cd-title').textContent} — photo ${position}`;
  img.style.visibility='hidden';
  stage.querySelector('.cd-main-photo').replaceWith(img);
  status.hidden=false;retry.hidden=true;status.classList.add('cd-waiting');
  message.textContent=`Loading photo ${position}…`;
  photoTimer=setTimeout(()=>{
   message.textContent=`Photo ${position} is still loading…`;
   retry.hidden=false;
  },10000);
  img.onload=()=>{
   resetPhoto();img.style.visibility='visible';status.hidden=true;message.textContent='';finishFirst();
  };
  img.onerror=()=>{
   resetPhoto();status.classList.remove('cd-waiting');
   message.textContent=`Photo ${position} couldn’t load.`;retry.hidden=false;finishFirst();
  };
  img.src=photo.url;
  dialog.querySelector('.cd-photo-count').textContent=`Photo ${photoIndex+1} of ${photos.length}`;
  dialog.querySelector('.cd-caption').textContent=photo.caption;
  for(const button of dialog.querySelectorAll('[data-photo]'))button.setAttribute('aria-current',Number(button.dataset.photo)===photoIndex?'true':'false');
 }
 function render(row,listing){
  const privateAddress=listing.InternetAddressDisplayYN===false,title=privateAddress?'Property details':row.name;
  dialog.querySelector('#cd-title').textContent=title;
  photos=(Array.isArray(listing.Media)?listing.Media:[]).map(x=>({url:safeImage(x.MediaURL),caption:String(x.caption||'')})).filter(x=>x.url);
  const facts=[];const lot=listing.General_sp_Description_co_Lot_sp_M2;if(row.kind==='Land'&&Number.isFinite(lot)&&lot>0)facts.push(`${lot.toLocaleString('en-US')} m² lot`);const beds=listing.BedroomsTotal,baths=listing.BathroomsTotalDecimal??listing.BathroomsFull;
  if(row.kind!=='Land'&&beds!=null)facts.push(`${beds} ${beds===1?'bedroom':'bedrooms'}`);if(row.kind!=='Land'&&baths!=null)facts.push(`${baths} ${baths===1?'bathroom':'bathrooms'}`);
  const sqft=listing.General_sp_Description_co_AC_sp_SqFt;if(Number.isFinite(sqft)&&sqft>0)facts.push(`${Math.round(sqft).toLocaleString('en-US')} sq ft interior`);
  const view=listing.General_sp_Description_co_Primary_sp_View;if(view)facts.push(`${view} view`);
  const construction=listing.General_sp_Description_co_Construction;if(construction)facts.push(`Construction: ${construction}`);
  const gallery=photos.length?`<section class="cd-gallery" aria-label="Property photos"><div class="cd-photo-stage"><img class="cd-main-photo" alt="" width="1200" height="800"><div class="cd-progress" hidden><span role="status"></span><button type="button" class="cd-retry" hidden>Retry photo</button></div></div><div class="cd-photo-controls"><button type="button" class="cd-previous" aria-label="Previous property photo" ${photos.length<2?'disabled':''}>← Previous</button><span class="cd-photo-count" aria-live="polite"></span><button type="button" class="cd-next" aria-label="Next property photo" ${photos.length<2?'disabled':''}>Next →</button></div><p class="cd-caption"></p><div class="cd-thumbs" aria-label="Choose a property photo">${photos.map((p,i)=>`<button type="button" data-photo="${i}" aria-label="View photo ${i+1}" aria-current="false"><img data-index="${i}" alt="" width="96" height="64" loading="lazy" decoding="async" fetchpriority="low"></button>`).join('')}</div></section>`:'<p>Ask Don for current property photos.</p>';
  const remarks=privateAddress?'':String(listing.PublicRemarks||'');
  dialog.querySelector('#cd-body').innerHTML=`<p class="cd-price">${esc(money(listing.ListPrice))}</p><p class="cd-location">${privateAddress?'Address available on request':esc(listing.UnparsedAddress||listing.City||'')}</p><ul class="cd-facts">${facts.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>${gallery}${remarks?`<section class="cd-description"><h3>Listing description</h3><p>${esc(remarks)}</p></section>`:''}${inquiry(row,title)}<p class="cd-disclosure">MLS ${esc(row.mls)} · Listing office: ${esc(listing.ListOfficeName||'MLS BCS participant')}<br>Listing details and description supplied by the listing office through MLS BCS. Information is deemed reliable but not guaranteed. Prices and availability may change; confirm details with Don.</p>`;
  if(photos.length){dialog.querySelector('.cd-retry').addEventListener('click',()=>showPhoto(photoIndex));showPhoto(0);if(!firstDone)setupThumbs();dialog.querySelector('.cd-previous').addEventListener('click',()=>showPhoto(photoIndex-1));dialog.querySelector('.cd-next').addEventListener('click',()=>showPhoto(photoIndex+1));for(const button of dialog.querySelectorAll('[data-photo]'))button.addEventListener('click',()=>showPhoto(Number(button.dataset.photo)));}
 }
 async function open(row,push=false){
  create();stopThumbs();resetPhoto();controller?.abort();controller=new AbortController();const thisRequest=++requestNumber;active=row.mls;pending='';
  if(!isOpen()){origin=document.activeElement;scrollBefore=window.scrollY;overflowBefore=document.body.style.overflow;document.body.style.overflow='hidden';dialog.showModal();}
  if(push)history.pushState({...history.state,birPropertyOverlay:true},'',propertyDetailsHref(row.mls));
  dialog.querySelector('#cd-title').textContent=row.name;dialog.querySelector('#cd-body').innerHTML='<p class="cd-progress cd-waiting" role="status">Loading photos and property details…</p>';dialog.scrollTop=0;photos=[];
  try{
   // Pending lookups are consumed only after the normal results check
   // has matched this same listing and its key. Do not reuse on a later visit.
   const hint=document.querySelector(row.initial?'link[data-bir-gallery]':'link[data-bir-pending]');
   const matches=hint&&(hint.dataset.birGallery||hint.dataset.birPending)===row.mls&&
    new URL(hint.href).searchParams.get('keys')===row.key;
   const early=matches&&(row.initial||performance.now()-hint.startedAt<30000)&&hint.galleryData;
   let data;
   if(early){
    delete hint.galleryData;
    data=await early;
   }else{
    const response=await fetch('/api/search-pilot?mode=gallery&keys='+encodeURIComponent(row.key),{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(20000)])});
    if(!response.ok)throw Error('unavailable');
    data=await response.json();
   }
   const listing=data?.results?.find(x=>x.ListingId===row.mls&&x.ListingKey===row.key);
   if(thisRequest!==requestNumber)return;
   if(!listing||listing.StandardStatus!=='Active'||listing.InternetEntireListingDisplayYN===false||listing.PropertyType!==row.kind||(completedOnly&&row.kind!=='Land'&&listing.General_sp_Description_co_Construction!=='Completed'))throw Error('unavailable');
   if((row.initial||early)&&acceptInitial&&!acceptInitial(listing))throw Error('unavailable');
   render(row,listing);
   if(!photos.length)finishFirst();
  }catch{
   if(thisRequest!==requestNumber)return;
   finishFirst();
   dialog.querySelector('#cd-title').textContent='Current property details';dialog.querySelector('#cd-body').innerHTML=`<p role="status">We cannot confirm this property’s current details right now. Ask Don for an update, or return to your selection.</p>${inquiry(row,'Property MLS '+row.mls)}`;
  }
 }
 function sync(){
  const mls=new URL(location.href).searchParams.get('property');
  if(!mls){dismiss();return;}
  const row=rows.find(x=>x.mls===mls);if(row&&active!==mls)open(row);else if(!row)pending=mls;
 }
 document.addEventListener('click',event=>{
  const link=event.target.closest('a[data-property-details]');if(!link||event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
  const row=rows.find(x=>x.mls===link.dataset.propertyDetails);if(!row)return;event.preventDefault();open(row,true);
 });
 window.addEventListener('popstate',sync);
 return {isOpen,afterFirstPhoto,update(nextRows){rows=nextRows;if(active&&!rows.some(row=>row.mls===active)){dismiss();}if(!active||pending)sync();}};
}
