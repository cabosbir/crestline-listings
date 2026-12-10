// Keep native video controls, sources, captions and existing ending behavior.
const stage=document.querySelector('.bir-video-stage');
const video=stage?.querySelector('video');
const ending=stage?.querySelector('.bir-video-ending');

if(video){
 const play=document.createElement('button');
 play.type='button';
 play.className='bir-video-center-play';
 play.setAttribute('aria-label','Play video');
 play.setAttribute('aria-controls',video.id);
 play.innerHTML='<svg viewBox="0 0 40 48" aria-hidden="true" focusable="false"><path d="M2 2L38 24L2 46Z"/></svg>';
 stage.append(play);
 const sync=()=>{play.hidden=!video.paused||video.ended||(ending&&!ending.hidden);};
 play.addEventListener('click',()=>{
  video.play().then(sync).catch(sync);
  video.focus({preventScroll:true});
 });
 for(const event of ['play','pause','ended','timeupdate','seeked','emptied','error'])video.addEventListener(event,sync);
 if(ending)new MutationObserver(sync).observe(ending,{attributes:true,attributeFilter:['hidden']});
 sync();
}

// A guide link explicitly identifies a separate lesson tab even with noreferrer.
// Never navigate the original guide or an existing MLS search.
let openedFromVideos=new URLSearchParams(window.location.search).get('from')==='buyer-videos';
try{
 const source=new URL(document.referrer);
 openedFromVideos ||= source.origin===window.location.origin&&source.pathname==='/buying-property-in-cabo.html';
}catch{}
// Keep the return destination when a viewer follows an existing next-lesson link.
if(openedFromVideos){
 const lessons=new Set(['/how-to-use-cabo-mls-search.html','/search-like-a-broker-cabo-condos.html','/explore-baja-california-sur-mls-map.html']);
 document.querySelectorAll('a[href]').forEach(link=>{
  const target=new URL(link.href,window.location.href);
  if(target.origin===window.location.origin&&lessons.has(target.pathname)){
   target.searchParams.set('from','buyer-videos');
   link.href=target.href;
  }
 });
}
document.querySelectorAll('[data-back-to-videos]').forEach(link=>link.addEventListener('click',event=>{
 if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||!openedFromVideos)return;
 event.preventDefault();
 video?.pause();
 window.close();
 // If the browser cannot close this tab, the fixed link still returns to the choices.
 window.setTimeout(()=>window.location.assign(link.href),180);
}));
