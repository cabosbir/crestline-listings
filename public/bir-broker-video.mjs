const video=document.getElementById('bir-broker-guide-video');
const ending=document.getElementById('bir-broker-guide-ending');
if(video&&ending){
 const endingAt=Number(video.dataset.endingAt);
 const update=()=>{ending.hidden=!(video.ended||(Number.isFinite(endingAt)&&video.currentTime>=endingAt));};
 for(const event of ['timeupdate','seeked','ended','play'])video.addEventListener(event,update);
 ending.querySelector('[data-video-replay]')?.addEventListener('click',()=>{ending.hidden=true;video.currentTime=0;video.play().catch(()=>{});});
 document.querySelectorAll('[data-video-time]').forEach(link=>link.addEventListener('click',()=>{const time=Number(link.dataset.videoTime);if(Number.isFinite(time)&&time>=0){video.currentTime=time;video.play().catch(()=>{});}}));
}
