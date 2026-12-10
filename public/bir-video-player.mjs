// Full-screen the player and its navigation together, not the video alone.
export function mountVideoPlayer(stage,{backAction,primaryAction}={}){
 const video=stage?.querySelector('video');
 if(!video||stage.closest('.bir-video-player'))return null;
 const css='/bir-video-player.css?v=20261210';
 if(!document.querySelector('link[data-bir-video-player]')){
  const link=document.createElement('link');link.rel='stylesheet';link.href=css;link.dataset.birVideoPlayer='';document.head.append(link);
 }
 const player=document.createElement('div');player.className='bir-video-player';
 stage.before(player);player.append(stage);
 const actions=document.createElement('div');actions.className='bir-video-player-actions';actions.setAttribute('role','group');actions.setAttribute('aria-label','Video navigation');
 for(const action of [backAction,primaryAction])if(action)actions.append(action);
 const expand=document.createElement('button');expand.type='button';expand.className='bir-video-back bir-video-expand';expand.textContent='Full screen';expand.setAttribute('aria-expanded','false');
 actions.append(expand);player.append(actions);
 video.controlsList?.add('nofullscreen');video.classList.add('bir-video-with-navigation');
 const ending=stage.querySelector('.bir-video-ending');
 // The same search action remains below the picture in both sizes.
 ending?.querySelectorAll('.bir-video-button').forEach(action=>action.remove());
 const play=document.createElement('button');play.type='button';play.className='bir-video-center-play';play.setAttribute('aria-label','Play video');
 if(video.id)play.setAttribute('aria-controls',video.id);
 play.innerHTML='<svg viewBox="0 0 40 48" aria-hidden="true" focusable="false"><path d="M2 2L38 24L2 46Z"/></svg>';
 stage.append(play);
 const syncPlay=()=>{play.hidden=!video.paused||video.ended||(ending&&!ending.hidden);};
 play.addEventListener('click',()=>{video.play().then(syncPlay).catch(syncPlay);video.focus({preventScroll:true});});
 for(const event of ['play','pause','ended','timeupdate','seeked','emptied','error'])video.addEventListener(event,syncPlay);
 if(ending)new MutationObserver(syncPlay).observe(ending,{attributes:true,attributeFilter:['hidden']});
 syncPlay();
 let expanded=false,previousOverflow='',previousFocus=null,returningFromNative=false;
 const actualFullscreen=()=>document.fullscreenElement===player||document.webkitFullscreenElement===player;
 const syncExpand=()=>{const active=expanded||actualFullscreen();expand.textContent=active?'Exit full screen':'Full screen';expand.setAttribute('aria-expanded',String(active));};
 const expandInPage=()=>{
  if(!expanded){previousFocus=document.activeElement;previousOverflow=document.body.style.overflow;document.body.style.overflow='hidden';expanded=true;player.classList.add('bir-video-expanded');}
  syncExpand();expand.focus({preventScroll:true});
 };
 const exit=async()=>{
  if(actualFullscreen())try{await (document.exitFullscreen?.()??document.webkitExitFullscreen?.());}catch{}
  if(expanded){expanded=false;player.classList.remove('bir-video-expanded');document.body.style.overflow=previousOverflow;previousFocus?.focus({preventScroll:true});}
  syncExpand();
 };
 expand.addEventListener('click',async()=>{
  if(expanded||actualFullscreen()){await exit();return;}
  previousFocus=document.activeElement;
  try{
   const request=player.requestFullscreen||player.webkitRequestFullscreen;
   if(!request)throw new Error('Use expanded player');
   await request.call(player);syncExpand();
  }catch{
   // iPhone and restricted embeds can expand inside the page with both links.
   expandInPage();
  }
 });
 const keepNavigation=async()=>{
  if(returningFromNative)return;
  const nativeVideo=document.fullscreenElement===video||document.webkitFullscreenElement===video||video.webkitDisplayingFullscreen;
  if(!nativeVideo){syncExpand();return;}
  returningFromNative=true;
  const wasPlaying=!video.paused;
  try{
   if(document.fullscreenElement===video)await document.exitFullscreen();
   else if(document.webkitFullscreenElement===video)await document.webkitExitFullscreen();
   else video.webkitExitFullscreen?.();
  }catch{}
  // Browsers that retain a native video-only icon (including Firefox) use the
  // expanded page player, keeping the buyer's navigation alongside the video.
  expandInPage();
  if(wasPlaying&&video.paused)video.play().catch(()=>{});
  returningFromNative=false;
 };
 for(const event of ['fullscreenchange','webkitfullscreenchange'])document.addEventListener(event,keepNavigation);
 video.addEventListener('webkitbeginfullscreen',keepNavigation);
 player.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&expanded){event.preventDefault();event.stopPropagation();exit();}
  if(event.key==='Tab'&&expanded){
   const items=[...player.querySelectorAll('a[href],button,video[controls]')].filter(node=>!node.hidden&&!node.disabled&&node.getClientRects().length);
   const first=items[0],last=items.at(-1);
   if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
   else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
  }
 });
 // Some mobile browsers can still enter their OS video-only player. Return to
 // the page when that video ends so both navigation actions are available.
 video.addEventListener('ended',()=>{if(video.webkitDisplayingFullscreen)video.webkitExitFullscreen?.();if(document.fullscreenElement===video)document.exitFullscreen?.().catch(()=>{});});
 return {player,exit};
}
