import {mountVideoPlayer} from './bir-video-player.mjs?v=20261210';

const stage=document.querySelector('.bir-video-watch-page .bir-video-stage');
const video=stage?.querySelector('video');
let openedFromVideos=new URLSearchParams(window.location.search).get('from')==='buyer-videos';
let openedFromMls=false;
try{
 const source=new URL(document.referrer);
 if(source.origin===window.location.origin){
  openedFromVideos ||= source.pathname==='/buying-property-in-cabo.html';
  openedFromMls=['/property-search.html','/cerritos-pescadero-todos-santos-mls-search.html','/el-tezal-mls-search.html'].includes(source.pathname);
 }
}catch{}
if(video){
 let back=document.querySelector('[data-back-to-videos]');
 if(!back){back=document.createElement('a');back.className='bir-video-back';back.href='/buying-property-in-cabo.html#mls-search-demo';back.dataset.backToVideos='';back.textContent='← Back to videos';}
 const primary=document.querySelector('.bir-video-watch-actions > .bir-video-button');
 mountVideoPlayer(stage,{backAction:back,primaryAction:primary});
 document.querySelectorAll('.bir-video-return-nav').forEach(nav=>{if(!nav.querySelector('a,button'))nav.remove();});
 back.addEventListener('click',event=>{
  if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
  video.pause();
  if(!openedFromVideos&&!openedFromMls)return;
  event.preventDefault();window.close();
  // Direct visits or browser restrictions retain a useful return link.
  window.setTimeout(()=>window.location.assign(back.href),180);
 });
}
// Keep the return destination when following another lesson from this page.
if(openedFromVideos){
 const lessons=new Set(['/how-to-use-cabo-mls-search.html','/search-like-a-broker-cabo-condos.html','/explore-baja-california-sur-mls-map.html','/can-americans-buy-property-in-mexico.html']);
 document.querySelectorAll('a[href]').forEach(link=>{
  const target=new URL(link.href,window.location.href);
  if(target.origin===window.location.origin&&lessons.has(target.pathname)){target.searchParams.set('from','buyer-videos');link.href=target.href;}
 });
}
