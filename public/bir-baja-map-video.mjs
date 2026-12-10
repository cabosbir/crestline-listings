const video=document.getElementById('bir-baja-guide-video');
const ending=document.getElementById('bir-baja-guide-ending');
if(video&&ending){
 const endingAt=Number(video.dataset.endingAt);
 const update=()=>{ending.hidden=!(video.ended||(Number.isFinite(endingAt)&&video.currentTime>=endingAt));};
 for(const event of ['timeupdate','seeked','ended','play'])video.addEventListener(event,update);
 ending.querySelector('[data-video-replay]')?.addEventListener('click',()=>{ending.hidden=true;video.currentTime=0;video.play().catch(()=>{});});
 document.querySelectorAll('[data-video-time]').forEach(link=>link.addEventListener('click',()=>{const time=Number(link.dataset.videoTime);if(Number.isFinite(time)&&time>=0){video.currentTime=time;video.play().catch(()=>{});}}));
}


// Close only this lesson tab; never navigate or alter the buyer’s original search.
document.querySelectorAll('[data-baja-return]').forEach(link=>link.addEventListener('click',event=>{
 if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
 event.preventDefault();
 let fromMls=false;
 try{const source=new URL(document.referrer);fromMls=source.origin===window.location.origin&&source.pathname==='/property-search.html';}catch{}
 if(!fromMls){window.location.assign(link.href);return;}
 // Only a lesson opened from this site's MLS page should close its tab.
 window.close();
 // Direct visits may not be script-closable; keep the normal MLS link usable.
 window.setTimeout(()=>window.location.assign(link.href),180);
}));
