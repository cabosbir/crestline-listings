const mediaRoot='/videos/bir-mls-search-guide-20261204';
const endingAt=149.079;

function connectEnding(video,ending){
 const update=()=>{ending.hidden=!(video.ended||video.currentTime>=endingAt);};
 for(const event of ['timeupdate','seeked','ended'])video.addEventListener(event,update);
 ending.querySelector('[data-video-replay]')?.addEventListener('click',()=>{
  ending.hidden=true;video.currentTime=0;video.play().catch(()=>{});
 });
}

const opener=document.getElementById('bir-search-video-open');
if(opener&&typeof HTMLDialogElement!=='undefined'&&typeof HTMLDialogElement.prototype.showModal==='function'){
 let dialog,video,ending,returnFocus,scrollPosition;
 const scrollRoot=document.documentElement;
 const aside=document.querySelector('.layout>aside');
 const create=()=>{
  dialog=document.createElement('dialog');dialog.id='bir-search-video-dialog';
  dialog.className='bir-search-video-dialog';dialog.setAttribute('aria-labelledby','bir-search-video-title');
  dialog.innerHTML='<div class="bir-video-modal-bar"><h2 id="bir-search-video-title">How to use BIR’s MLS search</h2><button type="button" class="bir-video-back" data-video-close autofocus>Back to MLS search</button></div><div class="bir-video-stage"><video controls playsinline preload="none" aria-label="BIR MLS search walkthrough"></video><section class="bir-video-ending" hidden aria-label="Return to your property search"><h2>Ready to start your custom search?</h2><button type="button" class="bir-video-button" data-video-close>Back to MLS search</button><button type="button" class="bir-video-replay" data-video-replay>Watch again</button></section></div><p class="bir-video-note">Your selected filters stay in place. <a href="/how-to-use-cabo-mls-search.html" target="_blank" rel="noopener">Open the video guide and transcript in a new tab</a> · <a href="/search-like-a-broker-cabo-condos.html" target="_blank" rel="noopener">Next lesson: Search Like a Broker — condos up to $500K</a></p>';
  video=dialog.querySelector('video');ending=dialog.querySelector('.bir-video-ending');
  video.poster=mediaRoot+'.jpg';
  const source=document.createElement('source');source.src=mediaRoot+'.mp4';source.type='video/mp4';video.append(source);
  const track=document.createElement('track');track.kind='captions';track.srclang='en';track.label='English';track.src=mediaRoot+'.vtt';video.append(track);
  dialog.querySelectorAll('[data-video-close]').forEach(button=>button.addEventListener('click',()=>dialog.close()));
  dialog.addEventListener('close',()=>{
   video.pause();
   document.body.style.overflow=scrollPosition.overflow;
   scrollRoot.style.scrollBehavior=scrollPosition.scrollBehavior;
   returnFocus?.focus({preventScroll:true});
   window.scrollTo({left:scrollPosition.x,top:scrollPosition.y,behavior:'instant'});
   if(aside)aside.scrollTop=scrollPosition.aside;
  });
  dialog.addEventListener('cancel',()=>video.pause());
  connectEnding(video,ending);document.body.append(dialog);
 };
 opener.setAttribute('aria-haspopup','dialog');opener.setAttribute('aria-controls','bir-search-video-dialog');
 opener.addEventListener('click',event=>{
  if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
  event.preventDefault();if(!dialog)create();
  if(dialog.open)return;
  returnFocus=opener;
  scrollPosition={x:window.scrollX,y:window.scrollY,aside:aside?.scrollTop||0,overflow:document.body.style.overflow,scrollBehavior:scrollRoot.style.scrollBehavior};
  document.body.style.overflow='hidden';scrollRoot.style.scrollBehavior='auto';
  dialog.showModal();video.play().catch(()=>{});
 });
}

const watchVideo=document.getElementById('bir-search-guide-video');
const watchEnding=document.getElementById('bir-search-guide-ending');
if(watchVideo&&watchEnding){
 connectEnding(watchVideo,watchEnding);
 document.querySelectorAll('[data-video-time]').forEach(link=>link.addEventListener('click',()=>{
  const time=Number(link.dataset.videoTime);if(Number.isFinite(time)){watchVideo.currentTime=time;watchVideo.play().catch(()=>{});}
 }));
}
