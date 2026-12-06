/* BIR measurement v4: no names, email addresses, form text or saved properties. */
(() => {
  const domains = ['bircabo.com','caborealestatepros.com','cabo-homes.com','cabo-condos.com','cabo-land.com'];
  const own = host => domains.includes(host.replace(/^www\./,''));
  if (!own(location.hostname) || window.__birAnalytics) return;
  window.__birAnalytics = true;
  const id = 'G-9ETKPFN3KG', params = new URLSearchParams(location.search);
  let internal = params.get('bir_internal') === '1';
  try {
    if (params.has('bir_internal') && ['0','1'].includes(params.get('bir_internal'))) localStorage.setItem('bir_internal',params.get('bir_internal'));
    internal = internal || localStorage.getItem('bir_internal') === '1';
  } catch {}
  const privatePage = () => /buyer-account|auth\/|unsubscribe|alert-preferences|analytics-settings/.test(location.pathname);
  const blocked = () => internal || navigator.doNotTrack === '1' || navigator.globalPrivacyControl === true || privatePage();
  // Carry testing exclusion only between this family's five public websites.
  if (internal) {
    const mark = a => { try { const u=new URL(a.href,location.href); if(/^https?:$/.test(u.protocol)&&own(u.hostname)) {u.searchParams.set('bir_internal','1');a.href=u.href;} } catch {} };
    document.querySelectorAll('a[href]').forEach(mark);
    document.addEventListener('click',e=>{const a=e.target.closest?.('a[href]');if(a)mark(a);},true);
    const note=document.createElement('p');note.id='bir-testing-notice';note.textContent='Testing browser: visits and contact actions are excluded from Analytics.';note.style.cssText='position:fixed;bottom:0;left:0;right:0;z-index:99999;background:#183d49;color:white;padding:8px 12px;margin:0;font:12px system-ui;text-align:center;pointer-events:none';document.body.append(note);
    return;
  }
  if (blocked()) return;
  const clean = value => {try {const u=new URL(value);return /^https?:$/.test(u.protocol)?u.origin+u.pathname:'';}catch{return '';}};
  // Only our published, non-personal campaign labels are retained; other query data stays private.
  const knownCampaigns=new Set(['completed_ocean_view_20261006','completed_ocean_view_homes_20261006','mls_search_20261006']);
  const campaign=params.get('utm_source')==='facebook'&&params.get('utm_medium')==='social'&&knownCampaigns.has(params.get('utm_campaign'))
    ? {campaign_source:'facebook',campaign_medium:'social',campaign_name:params.get('utm_campaign')} : {};
  const debug=params.get('bir_debug')==='1';
  window.dataLayer=window.dataLayer||[];
  window.gtag=window.gtag||function(){window.dataLayer.push(arguments);};
  const tag=window.gtag;
  tag('set','linker',{domains,decorate_forms:false});tag('js',new Date());
  tag('config',id,{send_page_view:false,page_location:clean(location.href),page_referrer:clean(document.referrer),allow_google_signals:false,allow_ad_personalization_signals:false,...campaign,...(debug?{debug_mode:true}:{})});
  // Same-tab, recent viewing context is a sequence signal, not proof a video caused an inquiry.
  const videoKey='bir_broker_video_context_v1', videoTTL=30*60*1000;
  const videoId='search_like_a_broker', videoTitle='Search Like a Broker: Cabo Condos';
  const videoUrl='https://www.bircabo.com/search-like-a-broker-cabo-condos.html';
  const contextEvents=new Set(['mls_search_visit','mls_search_click','mls_results_view','mls_filter_change','property_filter_change','property_detail_view','contact_click','lead_form_start','generate_lead','lead_form_error']);
  let recentVideo=null;
  try {
    const saved=JSON.parse(sessionStorage.getItem(videoKey)||'null');
    if(saved&&saved.video_id===videoId&&['mls_modal','watch_page'].includes(saved.video_placement)&&['started','watching','completed'].includes(saved.video_stage)&&Number.isFinite(saved.at)&&Date.now()-saved.at>=0&&Date.now()-saved.at<videoTTL&&Number.isFinite(saved.video_watched_percent)&&saved.video_watched_percent>=0&&saved.video_watched_percent<=100) {
      recentVideo={video_id:videoId,video_placement:saved.video_placement,video_stage:saved.video_stage,video_watched_percent:saved.video_watched_percent,at:saved.at};
    }
  } catch {}
  const viewingContext=()=>{
    if(!recentVideo||Date.now()-recentVideo.at<0||Date.now()-recentVideo.at>=videoTTL)return {};
    return {video_id:videoId,video_placement:recentVideo.video_placement,video_stage:recentVideo.video_stage,video_watched_percent:recentVideo.video_watched_percent,video_context:'recent_same_tab'};
  };
  const emit=(name,details={})=>{if(blocked())return;tag('event',name,{send_to:id,site_host:location.hostname,page_location:clean(location.href),page_referrer:clean(document.referrer),...(contextEvents.has(name)?viewingContext():{}),...details,...(debug?{debug_mode:true}:{})});};

  // Native HTML5 video events: count unique content actually played, never the seek position.
  const videoStates=new WeakMap(), knownVideos=new Set();
  const brokerVideo=el=>el?.tagName==='VIDEO'&&(el.id==='bir-broker-guide-video'||!!el.closest?.('#bir-broker-video-dialog'));
  const stateFor=video=>{
    let state=videoStates.get(video);
    if(!state){state={started:false,running:false,complete:false,intervals:[],watched:0,milestones:new Set(),lastTime:video.currentTime,lastWall:performance.now(),lastSaved:0,lastViewedAt:0,placement:video.id==='bir-broker-guide-video'?'watch_page':'mls_modal'};videoStates.set(video,state);knownVideos.add(video);}
    return state;
  };
  const anchor=(video,state)=>{state.lastTime=video.currentTime;state.lastWall=performance.now();};
  const percent=(video,state)=>Number.isFinite(video.duration)&&video.duration>0?Math.min(100,100*state.watched/video.duration):0;
  const videoDetails=(video,state)=>({video_id:videoId,video_title:videoTitle,video_url:videoUrl,video_provider:'html5',video_placement:state.placement,video_duration:Number.isFinite(video.duration)?Math.round(video.duration):0,video_current_time:Math.round(video.currentTime||0),video_watched_seconds:Math.floor(state.watched),video_watched_percent:Math.floor(percent(video,state))});
  const remember=(video,state,force=false)=>{
    if(blocked()||!state.started)return;
    recentVideo={video_id:videoId,video_placement:state.placement,video_stage:state.complete?'completed':state.watched>0?'watching':'started',video_watched_percent:Math.floor(percent(video,state)),at:state.lastViewedAt};
    if(force||Date.now()-state.lastSaved>=10000){try{sessionStorage.setItem(videoKey,JSON.stringify(recentVideo));state.lastSaved=Date.now();}catch{}}
  };
  const addInterval=(state,start,end)=>{
    const merged=[];let placed=false;
    for(const interval of state.intervals){
      if(interval[1]<start){merged.push(interval);continue;}
      if(end<interval[0]){if(!placed){merged.push([start,end]);placed=true;}merged.push(interval);continue;}
      start=Math.min(start,interval[0]);end=Math.max(end,interval[1]);
    }
    if(!placed)merged.push([start,end]);
    // Bound unusual seek-heavy sessions; discarding excess fragments can only undercount.
    state.intervals=merged.slice(0,1000);state.watched=state.intervals.reduce((total,range)=>total+range[1]-range[0],0);
  };
  const sample=(video,state)=>{
    const current=video.currentTime,elapsed=(performance.now()-state.lastWall)/1000,delta=current-state.lastTime;
    if(!blocked()&&state.running&&!video.seeking&&!document.hidden&&Number.isFinite(video.duration)&&video.duration>0&&delta>0&&elapsed>0&&elapsed<=5&&delta<=elapsed*Math.max(0,video.playbackRate||1)+0.35){
      addInterval(state,Math.max(0,state.lastTime),Math.min(video.duration,current));state.lastViewedAt=Date.now();remember(video,state);
      for(const milestone of [25,50,75,90])if(percent(video,state)>=milestone&&!state.milestones.has(milestone)){state.milestones.add(milestone);remember(video,state,true);emit('video_progress',{...videoDetails(video,state),video_percent:milestone});}
    }
    anchor(video,state);
  };
  for(const type of ['playing','timeupdate','pause','ended','seeking','seeked','ratechange'])document.addEventListener(type,event=>{
    const video=event.target;if(blocked()||!brokerVideo(video))return;
    const state=stateFor(video);
    if(type==='playing'){
      if(!state.running){const first=!state.started;state.started=true;state.running=true;state.lastViewedAt=Date.now();anchor(video,state);remember(video,state,true);emit(first?'video_start':'video_resume',videoDetails(video,state));}
    } else if(type==='timeupdate')sample(video,state);
    else if(type==='pause'||type==='ended'){
      sample(video,state);state.running=false;
      if(type==='ended'&&state.started&&!state.complete&&percent(video,state)>=95){state.complete=true;remember(video,state,true);emit('video_complete',{...videoDetails(video,state),video_percent:100});}
      else remember(video,state,true);
    } else anchor(video,state);
  },true);
  document.addEventListener('visibilitychange',()=>{for(const video of knownVideos){const state=videoStates.get(video);anchor(video,state);if(document.hidden)remember(video,state,true);}});
  document.addEventListener('close',event=>{
    if(blocked()||event.target.id!=='bir-broker-video-dialog')return;
    const video=event.target.querySelector('video'),state=video&&videoStates.get(video);
    if(state?.started){sample(video,state);state.running=false;remember(video,state,true);emit('video_search_return',{...videoDetails(video,state),return_method:'modal_close'});}
  },true);
  document.addEventListener('click',event=>{
    if(blocked())return;
    const opener=event.target.closest?.('#bir-broker-video-open');
    if(opener)emit('video_button_click',{video_id:videoId,video_title:videoTitle,video_url:videoUrl,video_provider:'html5',video_placement:'mls_modal'});
    if(location.pathname==='/property-search.html'&&event.target.closest?.('.see-results-primary'))emit('mls_results_view',{entry_type:'see_results'});
    const link=event.target.closest?.('a[href]');
    if(location.pathname!=='/search-like-a-broker-cabo-condos.html'||!link)return;
    const target=new URL(link.href,location.href);
    if(target.hostname.replace(/^www\./,'')!=='bircabo.com'||target.pathname!=='/property-search.html')return;
    const video=document.getElementById('bir-broker-guide-video'),state=video&&videoStates.get(video);
    if(state?.started){sample(video,state);remember(video,state,true);emit('video_search_return',{...videoDetails(video,state),return_method:'watch_page_link'});}
  },true);
  let lastPath='';
  const page=()=>{if(location.pathname===lastPath)return;lastPath=location.pathname;if(blocked())return;emit('page_view',{page_title:document.title});if(location.pathname==='/property-search.html')emit('mls_search_visit');if(['/casa-oasis.html','/pacifico-heights.html'].includes(location.pathname))emit('property_detail_view');};
  page();
  for(const method of ['pushState','replaceState']) {const original=history[method];history[method]=function(...args){const result=original.apply(this,args);setTimeout(page,0);return result;};}
  window.addEventListener('popstate',()=>setTimeout(page,0));
  const loader=document.createElement('script');loader.async=true;loader.src='https://www.googletagmanager.com/gtag/js?id='+id;document.head.append(loader);
  document.addEventListener('click',event=>{
    const a=event.target.closest?.('a[href]');if(!a)return;
    const u=new URL(a.href,location.href);let method;
    if(u.protocol==='mailto:')method='email';else if(u.protocol==='tel:')method='phone';else if(['wa.me','api.whatsapp.com'].includes(u.hostname))method='whatsapp';else if(['/contact','/contact.html'].includes(u.pathname))method='contact_page';
    if(method)emit('contact_click',{contact_method:method});
    if(u.hostname.replace(/^www\./,'')==='bircabo.com'&&['/property-search.html','/search'].includes(u.pathname))emit('mls_search_click',{entry_type:a.closest('[data-featured-properties]')?'featured_property':'search_link'});
  },true);
  const filters=new Set(['PropertyType','query','City','MLSAreaMajor','Address_co_Community2','SubdivisionName','construction','areaUnit','minLot','maxLot','minTotal','maxTotal','minAC','maxAC','minPrice','maxPrice','beds','view','financing']);let timer;
  const started=new WeakSet();
  document.addEventListener('input',event=>{
    const field=event.target,form=field.closest?.('form');
    if(form&&form.id!=='filters'&&(['inquiry-form','inquiry-draft'].includes(form.id)||form.hasAttribute('data-bir-lead-form'))&&!started.has(form)){started.add(form);emit('lead_form_start',{form_name:form.id==='inquiry-form'?'mls_inquiry':form.getAttribute('data-bir-lead-form')==='seller_inquiry'?'seller_inquiry':'general_contact'});}
    if(!field.closest?.('#filters')||!filters.has(field.id))return;clearTimeout(timer);timer=setTimeout(()=>emit('mls_filter_change',{filter_name:field.id}),1000);
  });
  document.addEventListener('change',event=>{const field=event.target;if(field.closest?.('#ov-filters')&&['ov-price','ov-beds','ov-community','ov-kind','ov-golf','ov-area','ov-mls-area','ov-mls-community','ov-subdivision','ov-size','ov-view','ov-sort'].includes(field.id))emit('property_filter_change',{filter_name:field.id});});
  // Opening the shared inquiry dialog is interest, never a successful inquiry.
  document.addEventListener('bir-contact-open',()=>emit('contact_click',{contact_method:'inquiry_dialog',form_name:'general_contact'}));
  // Explicit success comes only from the form's successful server response.
  document.addEventListener('bir-lead-result',event=>{
    const detail=event.detail||{};
    if(!['mls_inquiry','general_contact','seller_inquiry'].includes(detail.form))return;
    if(detail.outcome==='success')emit('generate_lead',{form_name:detail.form,contact_method:'website_form'});
    else if(detail.outcome==='error')emit('lead_form_error',{form_name:detail.form});
  });
  const openStates=new WeakMap();new MutationObserver(records=>{for(const record of records){const el=record.target;const property=el.id==='listing-gallery'||el.matches?.('dialog.cd-dialog');if(!property&&el.id!=='inquiry')continue;const open=el.hasAttribute('open');if(open&&!openStates.get(el))emit(property?'property_detail_view':'contact_click',property?{}:{contact_method:'inquiry_dialog'});openStates.set(el,open);}}).observe(document.body,{subtree:true,attributes:true,attributeFilter:['open']});
})();

