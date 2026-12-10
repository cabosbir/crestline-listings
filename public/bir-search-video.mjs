import {mountVideoPlayer} from './bir-video-player.mjs?v=20261210';
const mediaRoot='/videos/bir-mls-search-guide-20261204';
const endingAt=149.079;

function connectEnding(video,ending,startsAt=endingAt){
 const update=()=>{ending.hidden=!(video.ended||video.currentTime>=startsAt);};
 for(const event of ['timeupdate','seeked','ended'])video.addEventListener(event,update);
 ending.querySelector('[data-video-replay]')?.addEventListener('click',()=>{
  ending.hidden=true;video.currentTime=0;video.play().catch(()=>{});
 });
}

function connectModal(openerId,lesson){
 const opener=document.getElementById(openerId);
 if(!opener||typeof HTMLDialogElement==='undefined'||typeof HTMLDialogElement.prototype.showModal!=='function')return;
 let dialog,video,ending,returnFocus,scrollPosition,playerControls;
 const scrollRoot=document.documentElement;
 const aside=document.querySelector('.layout>aside');
 const create=()=>{
  dialog=document.createElement('dialog');dialog.id=lesson.id+'-dialog';
  dialog.className='bir-search-video-dialog';dialog.setAttribute('aria-labelledby',lesson.id+'-title');
  dialog.innerHTML='<div class="bir-video-modal-bar"><h2 id="'+lesson.id+'-title">'+lesson.title+'</h2><button type="button" class="bir-video-back" data-video-close autofocus>Back to MLS search</button></div><div class="bir-video-stage"><video controls playsinline preload="none"></video><section class="bir-video-ending" hidden aria-label="Return to your property search"><h2>Ready to start your custom search?</h2><button type="button" class="bir-video-button" data-video-close>Back to MLS search</button><button type="button" class="bir-video-replay" data-video-replay>Watch again</button></section></div><p class="bir-video-note">Your selected filters stay in place. '+lesson.links+'</p>';
  video=dialog.querySelector('video');ending=dialog.querySelector('.bir-video-ending');
  video.setAttribute('aria-label',lesson.title);video.poster=lesson.mediaRoot+'.jpg';
  const source=document.createElement('source');source.src=lesson.mediaRoot+'.mp4';source.type='video/mp4';video.append(source);
  const track=document.createElement('track');track.kind='captions';track.srclang='en';track.label='English';track.src=lesson.mediaRoot+'.vtt';video.append(track);
  const back=dialog.querySelector('.bir-video-modal-bar [data-video-close]');back.textContent='← Back to videos';
  const primary=dialog.querySelector('.bir-video-ending .bir-video-button');primary.textContent='Start my MLS search →';
  playerControls=mountVideoPlayer(dialog.querySelector('.bir-video-stage'),{backAction:back,primaryAction:primary});
  dialog.querySelectorAll('[data-video-close]').forEach(button=>button.addEventListener('click',async()=>{await playerControls?.exit();dialog.close();}));
  dialog.addEventListener('close',()=>{
   video.pause();playerControls?.exit();
   document.body.style.overflow=scrollPosition.overflow;
   scrollRoot.style.scrollBehavior=scrollPosition.scrollBehavior;
   returnFocus?.focus({preventScroll:true});
   window.scrollTo({left:scrollPosition.x,top:scrollPosition.y,behavior:'instant'});
   if(aside)aside.scrollTop=scrollPosition.aside;
  });
  dialog.addEventListener('cancel',()=>{video.pause();playerControls?.exit();});
  connectEnding(video,ending,lesson.endingAt);document.body.append(dialog);
 };
 opener.setAttribute('aria-haspopup','dialog');opener.setAttribute('aria-controls',lesson.id+'-dialog');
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

connectModal('bir-search-video-open',{
 id:'bir-search-video',title:'How to use BIR’s MLS search',mediaRoot,endingAt,
 links:'<a href="/how-to-use-cabo-mls-search.html" target="_blank" rel="noopener">Open the video guide and transcript in a new tab</a> · <a href="/search-like-a-broker-cabo-condos.html" target="_blank" rel="noopener">Next lesson: Search Like a Broker — condos up to $500K</a>'
});
connectModal('bir-broker-video-open',{
 id:'bir-broker-video',title:'Search Like a Broker: Cabo condos up to $500K',
 mediaRoot:'/videos/search-like-a-broker-cabo-condos-20261206',endingAt:291.292,
 links:'<a href="/search-like-a-broker-cabo-condos.html" target="_blank" rel="noopener">Open Search Like a Broker and its transcript in a new tab</a>'
});

const watchVideo=document.getElementById('bir-search-guide-video');
const watchEnding=document.getElementById('bir-search-guide-ending');
if(watchVideo&&watchEnding){
 connectEnding(watchVideo,watchEnding);
 document.querySelectorAll('[data-video-time]').forEach(link=>link.addEventListener('click',()=>{
  const time=Number(link.dataset.videoTime);if(Number.isFinite(time)){watchVideo.currentTime=time;watchVideo.play().catch(()=>{});}
 }));
}

