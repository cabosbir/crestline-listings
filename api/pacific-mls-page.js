import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {PACIFIC_SEARCH_PATH,regionalRows,regionalPageRows,requestedPage,regionalPageLink} from '../public/bir-pacific-search.mjs';

const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=n=>Number.isFinite(n)&&n>0?'$'+Math.round(n).toLocaleString('en-US')+' USD':'Price on request';
const canonicalBase='https://www.bircabo.com'+PACIFIC_SEARCH_PATH;
const pageSize=24;
const noStore={'Cache-Control':'no-store','Vercel-CDN-Cache-Control':'no-store'};

function listingCard(p){
 const href='/property-search.html?mls='+encodeURIComponent(p.ListingId);
 const name=p.InternetAddressDisplayYN===false?'Property · address on request':p.UnparsedAddress||p.SubdivisionName||'Property details';
 const lot=Number(p.General_sp_Description_co_Lot_sp_M2);
 const facts=p.PropertyType==='Land'?(lot>0?lot.toLocaleString('en-US')+' m² lot':'Lot size on request'):(p.BedroomsTotal==null?'Bedrooms on request':p.BedroomsTotal+' bedrooms')+' · '+((p.BathroomsTotalDecimal??p.BathroomsFull)==null?'Baths on request':(p.BathroomsTotalDecimal??p.BathroomsFull)+' bathrooms');
 return '<article class="card" data-mls="'+esc(p.ListingId)+'"><div class="photo-placeholder">Open photos and details</div><div class="content"><h2><a href="'+esc(href)+'">'+esc(name)+'</a></h2><strong>'+money(p.ListPrice)+'</strong><p>'+esc(p.PropertyType)+' · '+esc(p.General_sp_Description_co_Construction||'')+'</p><p>'+esc(facts)+'</p><p>'+esc(p.Address_co_Community2)+' · MLS '+esc(p.ListingId)+'</p><p>Listing office: '+esc(p.ListOfficeName||'MLS BCS participant')+'</p><a href="'+esc(href)+'">Photos and details →</a></div></article>';
}
function pagination(query,page,pages){
 if(pages<=1)return '';
 const links=[];
 if(page>1)links.push('<a rel="prev" href="'+esc(regionalPageLink(query,page-1))+'#regional-results">Previous page</a>');
 for(let n=1;n<=pages;n++)links.push(n===page?'<span aria-current="page">'+n+'</span>':'<a href="'+esc(regionalPageLink(query,n))+'#regional-results" aria-label="Results page '+n+'">'+n+'</a>');
 if(page<pages)links.push('<a rel="next" href="'+esc(regionalPageLink(query,page+1))+'#regional-results">Next page</a>');
 return '<nav class="regional-pagination" aria-label="Regional listing result pages">'+links.join(' ')+'</nav>';
}
export function renderPacificMlsPage(template,data,now=Date.now(),req={}){
 const query=req.query||{};
 let invalidPage=query.page!==undefined&&(typeof query.page!=='string'||! /^[1-9]\d{0,5}$/.test(query.page));
 let rows=[],page=requestedPage(query),pages=1,count='We cannot confirm current availability right now. Please try again shortly or ask BIR for help.',timestamp='',cards='',pager='';
 let coverage='Cerritos/Pescadero, Todos Santos and Todos Santos North. All publicly available property types are included. Private and off-market listings are outside this search.';
 if(data){
  rows=regionalPageRows(data,query,now);pages=Math.max(1,Math.ceil(rows.length/pageSize));invalidPage ||= page>pages;page=Math.min(page,pages);
  const first=(page-1)*pageSize,visible=rows.slice(first,first+pageSize),checked=new Date(data.fetchedAt);
  count=rows.length.toLocaleString('en-US')+' matching properties'+(rows.length?' · Showing '+(first+1)+'–'+(first+visible.length):'');
  timestamp='Availability checked <time datetime="'+checked.toISOString()+'">'+checked.toLocaleString('en-US',{timeZone:'America/Mazatlan',year:'numeric',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})+' Cabo time</time>.'+(now-checked.getTime()>=1800000?' Listings were last checked at least 30 minutes ago. Please confirm prices and availability with BIR.':'');
  coverage='<strong>'+regionalRows(data.results).length.toLocaleString('en-US')+' active public listings across Cerritos/Pescadero, Todos Santos and Todos Santos North.</strong> '+timestamp+' Private and off-market listings are outside the public search.';
  cards=visible.map(listingCard).join('');
  pager=pagination(query,page,pages);
 }
 const hasFilters=Object.entries(query).some(([k,v])=>!['page','bir_internal'].includes(k)&&typeof v==='string'&&v);
 const canonical=canonicalBase+(!hasFilters&&page>1?'?page='+page:'');
 let html=template.replace('<!--BIR_MLS_COVERAGE-->',()=>coverage).replace('<!--BIR_MLS_COUNT-->',()=>count).replace('<!--BIR_MLS_TIMESTAMP-->',()=>timestamp).replace('<!--BIR_MLS_CARDS-->',()=>cards).replace('<!--BIR_PACIFIC_PAGINATION-->',()=>pager).replaceAll('<!--BIR_PACIFIC_CANONICAL-->',()=>canonical);
 html=html.replace(/(<link\b[^>]*rel="canonical"[^>]*href=")[^"]*(")/,(_,start,end)=>start+canonical+end);
 if(invalidPage)html=html.replace(/<meta\b[^>]*name="robots"[^>]*>/,'<meta name="robots" content="noindex,follow">');
 return {html,rows,page,pages,status:data?200:503,headers:{...noStore,...(invalidPage?{'X-Robots-Tag':'noindex, follow'}:{}),...(!data?{'Retry-After':'60'}:{})}};
}
let pendingTemplate;
const loadTemplate=()=>pendingTemplate??=readFile(join(process.cwd(),'templates','pacific-mls-search.html'),'utf8').catch(error=>{pendingTemplate=null;throw error;});
let inventoryLoader;
async function loadInventory(){inventoryLoader??=(await import('./community-listings.js')).createCommunityInventory();return inventoryLoader();}
export function createPacificHandler({load=loadInventory,template=loadTemplate,now=Date.now}={}){
 return async(req,res)=>{
  res.setHeader('Content-Type','text/html; charset=utf-8');res.setHeader('X-Content-Type-Options','nosniff');
  for(const [key,value]of Object.entries(noStore))res.setHeader(key,value);
  if(!['GET','HEAD'].includes(req.method)){res.setHeader('Allow','GET, HEAD');return res.status(405).end();}
  let source;try{source=await template();}catch{return res.status(503).send('This page is temporarily unavailable. Please try again shortly.');}
  let result;try{result=renderPacificMlsPage(source,await load(),now(),req);}catch{result=renderPacificMlsPage(source,null,now(),req);}
  for(const [key,value]of Object.entries(result.headers))res.setHeader(key,value);
  res.status(result.status);return req.method==='HEAD'?res.end():res.send(result.html);
 };
}
export default createPacificHandler();
