import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {eligibleCondos,filterCondos,condoGridMarkup} from '../public/bir-ocean-condos.mjs';
import * as collection from '../public/bir-collection-utils.mjs';
import {priceSortButton} from '../public/bir-property-sort.mjs';
import {snapshotResponseTime} from '../public/bir-inventory-time.mjs';
import {renderListings} from '../api/las-cascadas.js';

const template=readFileSync(new URL('../templates/ocean-view-condos-cabo-san-lucas.html',import.meta.url),'utf8');
const source=readFileSync(new URL('../public/bir-ocean-condos.mjs',import.meta.url),'utf8');
const now=Date.parse('2026-12-03T21:00:00Z');
const row=(id,changes={})=>({ListingKey:String(id),ListingId:'26-'+id,StandardStatus:'Active',InternetEntireListingDisplayYN:true,PropertyType:'Condos',General_sp_Description_co_Construction:'Completed',General_sp_Description_co_Primary_sp_View:id%2?'Ocean':'Marina',City:'Cabo San Lucas',MLSAreaMajor:'CSL-Beach & Marina',Address_co_Community2:'Pedregal CSL',SubdivisionName:'Example',UnparsedAddress:'Condo '+id,ListPrice:200000+id*10000,BedroomsTotal:id%3+1,BathroomsTotalDecimal:2,ListOfficeName:'Example office',...changes});
const data=results=>({complete:true,total:results.length,results,fetchedAt:new Date(now-30000).toISOString()});
const fixtures=[...Array.from({length:37},(_,i)=>row(i+1)),row(90,{StandardStatus:'Pending'}),row(91,{InternetEntireListingDisplayYN:false}),row(92,{General_sp_Description_co_Construction:'Pre-Construction'}),row(93,{City:'Cabo Corridor'}),row(94,{PropertyType:'Houses'}),row(95,{General_sp_Description_co_Primary_sp_View:'City'})];
const snapshot=data(fixtures);
const articles=html=>[...html.matchAll(/<article\b([^>]*)>([\s\S]*?)<\/article>/g)].filter(m=>/class="ov-card"/.test(m[1])).map(m=>({hidden:/\bhidden\b/.test(m[1]),mls:m[1].match(/data-mls="([^"]+)"/)?.[1],html:m[0]}));
const card=r=>`<article class="ov-card" data-mls="${r.mls}"><a href="/ocean-view-condos-cabo-san-lucas.html?condo=${r.mls}#condos">Details</a></article>`;

test('all eligible condo links remain after rendering, with twelve visible and unchanged server selection',()=>{
 const selected=filterCondos(eligibleCondos(snapshot,now));
 const html=condoGridMarkup(selected,12,card);
 assert.equal(selected.length,37);
 assert.equal(articles(html).length,37);
 assert.equal(articles(html).filter(x=>!x.hidden).length,12);
 for(const r of selected)assert.ok(html.includes(`href="/ocean-view-condos-cabo-san-lucas.html?condo=${r.mls}#condos"`));
 assert.doesNotMatch(html,/condo=26-9[0-5]#/);
 const server=renderListings(template,snapshot,now);
 assert.deepEqual(server.rows.map(x=>x.mls),selected.map(x=>x.mls));
 assert.equal(articles(server.html).length,37);
 assert.match(template,/#ov-grid \.ov-card\[hidden\]\{display:none!important\}/);
 assert.match(template,/src="\/bir-ocean-condos\.mjs\?v=20261203-retained"/);
 assert.equal(condoGridMarkup([],12,card),'');
});

// Execute the real component render and event handlers with controlled services.
// The small DOM double records the markup and images without adding a test dependency.
function browserHarness(initial=snapshot){
 class Element{
  constructor(value=''){this.value=value;this.hidden=false;this.textContent='';this.listeners={};this.innerHTML='';}
  addEventListener(type,fn){this.listeners[type]=fn;}
  replaceChildren(){this.innerHTML='';}
 }
 const defaults={'ov-price':'all','ov-beds':'0','ov-view':'','ov-sort':'price-desc','ov-area':'Cabo San Lucas','ov-mls-area':'','ov-mls-community':'','ov-subdivision':''};
 const elements=Object.fromEntries(Object.entries(defaults).map(([id,value])=>[id,new Element(value)]));
 for(const id of ['ov-grid','ov-status','ov-more','ov-empty','ov-filters','condo-shortlist'])elements[id]=new Element();
 const grid=elements['ov-grid'];
 let markup='',anchors=new Map();
 Object.defineProperty(grid,'innerHTML',{get:()=>markup,set:value=>{markup=value;anchors=new Map(articles(value).map(c=>[c.mls,{image:c.html.includes('<img ')?{}:null,span:{textContent:''},querySelector(tag){return tag==='img'?this.image:this.span;},replaceChildren(img){this.image=img;}}]));}});
 grid.querySelector=selector=>anchors.get(selector.match(/data-mls="([^"]+)"/)?.[1])||null;
 elements['condo-shortlist'].querySelector=()=>new Element();
 const document={hidden:false,querySelector:selector=>elements[selector.slice(1)],createElement:tag=>({tag}),listeners:{},addEventListener(type,fn){this.listeners[type]=fn;}};
 const requests=[],details=[],timers=[],intervals=[];
 let current=initial,failPhotos=false;
 const locationChoices=()=>Object.fromEntries(collection.COLLECTION_LOCATION_FIELDS.map(([key,id])=>[key,elements[id].value]));
 const context={...collection,document,Intl,URL,Date,Map,Set,Number,String,Error,performance:{now:()=>0},AbortSignal:{timeout:()=>undefined},priceSortButton,snapshotResponseTime,
  setupPriceSort:()=>{},restoreCollectionFilters:()=>{},rememberCollectionFilters:()=>{},
  setupCollectionLocations:()=>({choices:locationChoices,refresh(){},change(){},reset(){for(const [,id] of collection.COLLECTION_LOCATION_FIELDS.slice(1))elements[id].value='';}}),
  condoDetailsHref:mls=>'/ocean-view-condos-cabo-san-lucas.html?condo='+mls+'#condos',
  setupCondoDetails:()=>({update:rows=>details.push(rows.map(x=>x.mls))}),
  setTimeout:(fn,delay)=>{timers.push({fn,delay});return timers.length;},clearTimeout:()=>{},setInterval:fn=>intervals.push(fn),
  fetch:async url=>{
   requests.push(url);
   if(url.includes('mode=snapshot'))return {ok:true,headers:new Headers({date:new Date(now).toUTCString()}),json:async()=>current};
   if(failPhotos)throw Error('Photo service unavailable');
   const keys=new URL(url,'https://example.test').searchParams.get('keys').split(',');
   return {ok:true,json:async()=>({results:fixtures.filter(x=>keys.includes(x.ListingKey)).map(x=>({...x,Media:[{MediaURL:'https://images.example.test/'+x.ListingKey+'.jpg'}]}))})};
  }
 };
 vm.runInNewContext(source.replace(/^import .*;\r?$/gm,'').replace(/^export \{.*\};\r?$/gm,'').replace(/^export /gm,''),context);
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 return {elements,requests,details,timers,flush,anchors:()=>anchors,cards:()=>articles(grid.innerHTML),
  photos:()=>requests.filter(x=>x.includes('?keys=')).map(x=>new URL(x,'https://example.test').searchParams.get('keys').split(',')),
  more:async()=>{elements['ov-more'].listeners.click();await flush();},
  change:async(id,value)=>{elements[id].value=value;elements['ov-filters'].listeners.change({target:elements[id]});await flush();},
  reset:async()=>{for(const [id,value] of Object.entries(defaults))elements[id].value=value;elements['ov-filters'].listeners.reset();timers.filter(x=>x.delay===0).at(-1).fn();await flush();},
  refresh:async(value)=>{current=value;intervals[0]();await flush();},
  failPhotos:()=>{failPhotos=true;}
 };
}

test('component retains ordinary links, Show more reveals twelve at a time, and only visible photos are requested',async()=>{
 const page=browserHarness();await page.flush();
 assert.equal(page.cards().length,37);
 assert.equal(page.cards().filter(x=>!x.hidden).length,12);
 assert.equal(page.elements['ov-more'].textContent,'Show 12 more condos');
 assert.match(page.elements['ov-status'].innerHTML,/37 matching condos · Showing 12/);
 for(const c of page.cards())assert.equal((c.html.match(new RegExp('href="/ocean-view-condos-cabo-san-lucas.html\\?condo='+c.mls+'#condos"','g'))||[]).length,3);
 assert.deepEqual(page.photos(),[Array.from({length:12},(_,i)=>String(37-i))]);
 assert.equal([...page.anchors().values()].filter(x=>x.image).length,12);
 for(const a of page.anchors().values())if(a.image)assert.equal(a.image.loading,'lazy');
 await page.more();
 assert.equal(page.cards().length,37);
 assert.equal(page.cards().filter(x=>!x.hidden).length,24);
 assert.deepEqual(page.photos()[1],Array.from({length:12},(_,i)=>String(25-i)));
 await page.more();await page.more();
 assert.equal(page.cards().filter(x=>!x.hidden).length,37);
 assert.equal(page.elements['ov-more'].hidden,true);
 assert.equal(new Set(page.photos().flat()).size,37);
});

test('filters, sorting and reset govern retained cards as well as visible cards',async()=>{
 const page=browserHarness();await page.flush();await page.more();
 await page.change('ov-price','0-500000');
 assert.equal(page.cards().length,29);
 assert.equal(page.cards().filter(x=>!x.hidden).length,12);
 await page.change('ov-sort','price-asc');
 assert.deepEqual(page.cards().map(x=>x.mls),Array.from({length:29},(_,i)=>'26-'+(i+1)));
 await page.change('ov-beds','3');await page.change('ov-view','Marina');
 assert.deepEqual(page.cards().map(x=>x.mls),['26-2','26-8','26-14','26-20','26-26']);
 assert.equal(page.elements['ov-more'].hidden,true);
 await page.change('ov-subdivision','No matching subdivision');
 assert.equal(page.cards().length,0);assert.equal(page.elements['ov-empty'].hidden,false);
 await page.reset();
 assert.equal(page.cards().length,37);assert.equal(page.cards().filter(x=>!x.hidden).length,12);
 assert.equal(page.elements['ov-empty'].hidden,true);
});

test('fresh inventory replaces all retained cards and failed or expired inventory removes stale links',async()=>{
 const page=browserHarness();await page.flush();
 await page.refresh(data([row(60)]));
 assert.deepEqual(page.cards().map(x=>x.mls),['26-60']);
 assert.equal(page.elements['ov-more'].hidden,true);
 await page.refresh({...snapshot,complete:false});
 assert.equal(page.cards().length,0);
 assert.match(page.elements['ov-status'].textContent,/cannot confirm current condo availability/);
 await page.refresh(snapshot);
 assert.equal(page.cards().length,37);
 page.timers.filter(x=>x.delay>0).at(-1).fn();
 assert.equal(page.cards().length,0);
 assert.match(page.elements['ov-status'].textContent,/availability check has expired/);
 assert.equal(page.details.at(-1).length,0);
});

test('photo failure leaves the complete retained selection and detail links available',async()=>{
 const page=browserHarness();page.failPhotos();await page.flush();
 assert.equal(page.cards().length,37);
 assert.equal(page.cards().filter(x=>!x.hidden).length,12);
 assert.equal([...page.anchors().values()].filter(x=>x.image).length,0);
 assert.match(page.cards().at(-1).html,/href="\/ocean-view-condos-cabo-san-lucas.html\?condo=26-1#condos"/);
 assert.equal(page.anchors().get('26-37').span.textContent,'Open photos & details');
});
