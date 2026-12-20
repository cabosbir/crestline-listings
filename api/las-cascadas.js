import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {storedSnapshot, snapshotCacheHeaders} from './search-pilot.js';
import {currentRows, filterRows} from '../public/bir-property-pages.mjs';
import {listingCard} from '../public/bir-listing-card.mjs';
import {cascadasComparison, cascadasPlanLinks, cascadasMarketSummary} from '../public/bir-cascadas-market.mjs';
import * as spanishProperties from '../public/bir-property-pages-es.mjs';
import * as spanishLand from '../public/bir-development-land-es.mjs';
import '../public/bir-pacific-guide.mjs';
import * as condos from '../public/bir-condos.mjs';
import * as homes from '../public/bir-homes.mjs';
import * as land from '../public/bir-land.mjs';
import * as oceanCondos from '../public/bir-ocean-condos.mjs';
import * as oceanHomes from '../public/bir-ocean-homes.mjs';
const legacyEngines={condos:{read:condos.eligibleCondos,filter:condos.filterCondos},homes:{read:homes.eligibleHomes,filter:homes.filterHomes},land:{read:land.eligibleLand,filter:land.filterLand},oceanCondos:{read:oceanCondos.eligibleCondos,filter:oceanCondos.filterCondos},oceanHomes:{read:oceanHomes.eligibleHomes,filter:oceanHomes.filterHomes}};

export const pagePath='/las-cascadas-de-pedregal-condos-for-sale.html';
const templatePath=join(process.cwd(),'templates',pagePath.slice(1));
const cascadasUnavailable='We cannot confirm current availability right now. Please ask Don for the latest Las Cascadas listings or try again shortly.';
const noListings='There are no current public MLS listings in this Cascadas selection. Ask Don about other available condos, including any private offerings.';
let templatePromise;
const loadTemplate=()=>templatePromise??=readFile(templatePath,'utf8').catch(error=>{templatePromise=null;throw error;});

// The browser can start the original image before the rest of the guide's
// modules have loaded. Reuse the single gallery response in the dialog.
// Only a matching public record can supply a photo URL. There is no user
// input inside this script and no persistent storage of listing information.
const guideModules=["bir-listing-card.mjs","bir-cascadas-market.mjs","bir-property-sort.mjs","bir-property-scopes.mjs","bir-collection-utils.mjs","bir-property-details.mjs","bir-inventory-time.mjs"]
 .map(file=>'<link rel="modulepreload" href="/'+file+'">').join('');
const earlyPhoto=`<script>
(()=>{
 const hint=document.currentScript.previousElementSibling;
 const id=hint?.dataset.birGallery||hint?.dataset.birPending;
 if(!id||id!==new URL(location.href).searchParams.get('property')||!window.AbortSignal?.timeout)return;
 const key=new URL(hint.href).searchParams.get('keys');
 hint.startedAt=performance.now();
 hint.galleryData=fetch(hint.href,{priority:'high',signal:AbortSignal.timeout(20000)})
  .then(r=>r.ok?r.json():null).catch(()=>null);
 hint.galleryData.then(data=>{
  const listing=data?.results?.[0];
  if(!listing||listing.ListingId!==id||listing.ListingKey!==key||
     listing.InternetEntireListingDisplayYN!==true||listing.StandardStatus!=='Active'||
     listing.PropertyType!==hint.dataset.kind||(listing.PropertyType!=='Land'&&listing.General_sp_Description_co_Construction!=='Completed'))return;
  const src=listing.Media?.[0]?.MediaURL;
  if(typeof src!=='string'||!src.startsWith('https://cdn.photos.sparkplatform.com/'))return;
  const first=document.createElement('link');
  first.rel='preload';first.as='image';first.fetchPriority='high';first.href=src;
  document.head.append(first);
 });
})();
</script>`;

// Reuse the browser's complete-snapshot validation and exact community rules.
// No provider credentials, additional provider requests or bot-specific content.
export function renderListings(template,data,now=Date.now(),req){
 const config=JSON.parse(template.match(/<script id="bir-page-config" type="application\/json">([\s\S]*?)<\/script>/)[1]);
 const spanish=/<html\b[^>]*lang="es(?:-[^"]*)?"/.test(template),isCascadas=config.path===pagePath.slice(1);
 const route='/'+config.path;
 const spanishEngine=spanish?(template.includes('bir-development-land-es.mjs')?spanishLand:spanishProperties):null;
 const legacy=legacyEngines[config.engine];
 const select=legacy?{currentRows:(data,config,now)=>legacy.read(data,now).map(row=>({...row,kind:config.kind})),filterRows:legacy.filter}:spanishEngine||{currentRows,filterRows};
 const card=spanishEngine?.listingCardEs||listingCard;
 const unavailable=isCascadas?cascadasUnavailable:spanish?'No podemos confirmar la disponibilidad actual. Consulta a Don o vuelve a intentarlo en unos momentos.':'We cannot confirm current availability right now. Please ask Don for the latest listings or try again shortly.';
 let rows=[],status=unavailable,headers={'Cache-Control':'no-store','Vercel-CDN-Cache-Control':'no-store'};
 if(data){
  rows=select.filterRows(select.currentRows(data,config,now),{sort:config.simpleListings?'price-asc':'price-desc'});
  const checked=new Date(data.fetchedAt).toLocaleString(spanish?'es-MX':'en-US',{timeZone:'America/Mazatlan',year:'numeric',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
  const delayed=now-Date.parse(data.fetchedAt)>=1800000?(spanish?' La última consulta fue hace 30 minutos o más. Confirma los precios y la disponibilidad con Don.':' Listings were last checked at least 30 minutes ago. Please confirm prices and availability with Don.') : '';
  const count=spanish?`${rows.length} ${rows.length===1?'propiedad disponible':'propiedades disponibles'}`:`${rows.length} available ${isCascadas?(rows.length===1?'condo':'condos'):(rows.length===1?'property':'properties')}`;
  status=`${count} · ${spanish?'Disponibilidad consultada':'Availability checked'} <time datetime="${new Date(data.fetchedAt).toISOString()}">${checked} ${spanish?'hora de Cabo':'Cabo time'}</time>.${delayed}`;
  headers=snapshotCacheHeaders(data,false,()=>now);
 }
 const cards=rows.map(row=>{const rendered=card(row,{href:route+'?'+(config.detail||'property')+'='+encodeURIComponent(row.mls)+'#'+(config.anchor||'properties')});return config.detail?rendered.replaceAll('data-property-details=','data-'+config.detail+'-details='):rendered;}).join('');
 let html=template.replace('<!--BIR_LISTING_STATUS-->',()=>status).replace('<!--BIR_LISTING_CARDS-->',()=>cards);
 // An exact deep link can start its one normal gallery lookup during HTML
 // parsing. For a recent but delayed public result start just the lookup.
 // A pending link never opens a dialog without the regular snapshot check.
 const requested=req?.query?.property;
 if(data&&typeof requested==='string'&&/^\d{2}-\d{1,10}$/.test(requested)
    &&!spanish&&!legacy&&template.includes('src="/bir-property-pages.mjs')
    &&now-Date.parse(data.fetchedAt)<600000){
  const first=rows.find(row=>row.mls===requested);
  if(first&&/^\d{1,40}$/.test(first.key)&&['Condos','Houses','Land'].includes(first.kind)){
   const field=now-Date.parse(data.fetchedAt)<300000?'gallery':'pending';
   const hint=`<link rel="preconnect" href="https://cdn.photos.sparkplatform.com"><link rel="preload" as="fetch" crossorigin="anonymous" fetchpriority="high" data-bir-${field}="${requested}" data-kind="${first.kind}" href="/api/search-pilot?mode=gallery&amp;keys=${first.key}">`;
   html=html.replace('</title>',()=>'</title>'+hint+earlyPhoto+guideModules);
  }
 }
 if(isCascadas)html=html.replace('<!--BIR_CASCADAS_MARKET-->',()=>cascadasMarketSummary(data?rows:null,data?.fetchedAt,data?now-Date.parse(data.fetchedAt)>=1800000:false));
 if(isCascadas)html=html.replace('<!--BIR_CASCADAS_COMPARISON-->',()=>cascadasComparison(data?rows:null,cascadasPlanLinks(template)));
 if(data&&rows.length===0)html=html.replace(/<p\b(?=[^>]*\bid="ov-empty")[^>]*>[\s\S]*?<\/p>/,element=>element.replace(/\s+hidden(?:="[^"]*")?/, '').replace('></p>', '>'+noListings+'</p>'));
 if(!data||rows.length>0)html=html.replace(/(<p\b(?=[^>]*\bid="ov-empty")[^>]*>)[\s\S]*?<\/p>/,'$1</p>');
 return {html,headers,rows};
}

export function createHandler({load=storedSnapshot,template=loadTemplate,now=Date.now,render=renderListings}={}){
 return async(req,res)=>{
  res.setHeader('Content-Type','text/html; charset=utf-8');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Vercel-CDN-Cache-Control','no-store');
  if(!['GET','HEAD'].includes(req.method)){
   res.setHeader('Allow','GET, HEAD');return res.status(405).end();
  }
  let html;
  try{html=await template();}catch{return res.status(503).send('This page is temporarily unavailable. Please try again shortly.');}
  let result;
  try{result=render(html,await load(),now(),req);}
  catch{result=render(html,null,now(),req);}
  for(const [key,value] of Object.entries(result.headers))res.setHeader(key,value);
  res.status(200);
  return req.method==='HEAD'?res.end():res.send(result.html);
 };
}
export default createHandler();
