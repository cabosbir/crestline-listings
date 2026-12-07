import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {defaults,regionalRows,filterListings,locationOptions,changeLocation,searchEntryFilters,validSnapshot,regionalPageRows,regionalPageLink,regionalFilterLink,PACIFIC_SEARCH_PATH,TODOS_SANTOS_GROUP} from '../public/bir-pacific-search.mjs';
import {renderPacificMlsPage,createPacificHandler} from '../api/pacific-mls-page.js';

const now=Date.parse('2026-12-07T18:00:00Z');
const listing=(key,community='Pescadero/Cerritos',extra={})=>({ListingKey:String(key),ListingId:'26-'+key,StandardStatus:'Active',InternetEntireListingDisplayYN:true,PropertyType:'Condos',City:'Pacific',MLSAreaMajor:'Pacific South',Address_co_Community2:community,SubdivisionName:'Subdivision '+key,ListPrice:400000,BedroomsTotal:2,BathroomsTotalDecimal:2,General_sp_Description_co_Primary_sp_View:'Ocean',General_sp_Description_co_Construction:'Completed',ModificationTimestamp:'2026-12-07T15:00:00Z',...extra});
const snapshot=rows=>({complete:true,total:rows.length,results:rows,fetchedAt:new Date(now-60000).toISOString()});
const template='<html><head><meta name="robots" content="index,follow"><link rel="canonical" href="<!--BIR_PACIFIC_CANONICAL-->"></head><body><p><!--BIR_MLS_COUNT--></p><p><!--BIR_MLS_COVERAGE--></p><!--BIR_MLS_TIMESTAMP--><main id="regional-results"><!--BIR_MLS_CARDS--></main><!--BIR_PACIFIC_PAGINATION--></body></html>';
const rows=[listing(1),listing(2,'Todos Santos',{City:'La Paz',MLSAreaMajor:'Pacific North'}),listing(3,'Todos Santos North',{City:'La Paz',MLSAreaMajor:'Pacific North',PropertyType:'Land'}),listing(4,'El Tezal-West'),listing(5,'Pescadero/Cerritos',{InternetEntireListingDisplayYN:false}),listing(6,'Todos Santos',{StandardStatus:'Pending'}),listing(7,'Todos Santos North',{PropertyType:'Reservations Only'}),listing(8,'Pescadero/Cerritos',{PropertyType:'Commercial'}),listing(9,'Todos Santos',{PropertyType:'Fractional'})];

test('region is exact community union across Pacific South, North and La Paz; only public active rows',()=>{
 assert.deepEqual(regionalRows(rows).map(p=>p.ListingKey),['1','2','3','8','9']);
 assert.equal(rows.length,9,'scope must not mutate global inventory used by saved properties');
});
test('default and cleared filters include every regional property type, price and construction stage',()=>{
 const all=[...rows,listing(10,'Todos Santos',{PropertyType:'MultiFamily',ListPrice:2000000,General_sp_Description_co_Construction:'Pre-Construction'})];
 assert.equal(filterListings(all,defaults()).length,6);
 assert.ok(filterListings(all,defaults()).some(p=>p.PropertyType==='MultiFamily'));
 assert.ok(!filterListings(all,defaults()).some(p=>p.ListingKey==='4'));
});
test('Todos Santos group includes North and La Paz rows without depending on Zone/Area labels',()=>{
 const varied=[...rows,listing(11,'Todos Santos North',{City:'La Paz',MLSAreaMajor:'Other'})];
 assert.deepEqual(filterListings(varied,{...defaults(),Address_co_Community2:TODOS_SANTOS_GROUP}).map(p=>p.ListingKey),['2','3','9','11']);
});
test('regional location options never offer a community or subdivision outside the region',()=>{
 assert.deepEqual(locationOptions(rows,defaults(),'Address_co_Community2'),['Pescadero/Cerritos',TODOS_SANTOS_GROUP,'Todos Santos','Todos Santos North']);
 assert.deepEqual(locationOptions(rows,{...defaults(),Address_co_Community2:TODOS_SANTOS_GROUP},'SubdivisionName'),['Subdivision 2','Subdivision 3','Subdivision 9']);
});
test('changing location clears subdivision, preserves other buyer criteria and ignores zone restrictions',()=>{
 const next=changeLocation({...defaults(),City:'Pacific',MLSAreaMajor:'Pacific South',Address_co_Community2:'Pescadero/Cerritos',SubdivisionName:'Subdivision 1',maxPrice:'500000',view:'Ocean'},'Address_co_Community2',TODOS_SANTOS_GROUP);
 assert.equal(next.SubdivisionName,'');assert.equal(next.City,'');assert.equal(next.MLSAreaMajor,'');assert.equal(next.maxPrice,'500000');assert.equal(next.view,'Ocean');
});
test('entry filters cannot escape region; price, construction, view and all types work',()=>{
 const f=searchEntryFilters({zone:'all-cabo',community:'El Tezal-West',type:'commercial',maxPrice:'500000',construction:'Completed',view:'Ocean'});
 assert.equal(f.City,'');assert.equal(f.Address_co_Community2,'');assert.equal(f.PropertyType,'Commercial');
 assert.deepEqual(filterListings(rows,f).map(p=>p.ListingKey),['8']);
});
test('regional share links preserve buyer filters and region without relying on named-account search storage',()=>{
 const original={...defaults(),PropertyType:'Condos',Address_co_Community2:TODOS_SANTOS_GROUP,SubdivisionName:'Cascadas del Sol',beds:'2',baths:'2',view:'Ocean|Oceanfront',minPrice:'350000',maxPrice:'600000',construction:'Completed',areaUnit:'m2',minLot:'100',financing:true,query:'26-123,26-456'};
 const url=new URL(regionalFilterLink(original),'https://www.bircabo.com');
 assert.equal(url.pathname,PACIFIC_SEARCH_PATH);
 assert.deepEqual(searchEntryFilters(Object.fromEntries(url.searchParams)),original);
});
test('regional link preserves additional construction status and up to 50 MLS numbers',()=>{
 const original={...defaults(),construction:'Under Construction',query:Array.from({length:50},(_,i)=>'26-'+(10000+i)).join(',')};
 assert.ok(original.query.length>200);
 assert.deepEqual(searchEntryFilters(Object.fromEntries(new URL(regionalFilterLink(original),'https://www.bircabo.com').searchParams)),original);
});
test('snapshots reject incomplete, stale, duplicate and future rows rather than publish misleading current inventory',()=>{
 const good=snapshot(rows);assert.equal(validSnapshot(good,now),good);
 for(const bad of [{...good,complete:false},{...good,total:1},{...good,fetchedAt:new Date(now-3600000).toISOString()},{...good,fetchedAt:new Date(now+120000).toISOString()},{...good,results:[rows[0],rows[0]],total:2}])assert.throws(()=>validSnapshot(bad,now));
});
test('SSR pagination shows a disjoint second slice and crawlable links beyond 24',()=>{
 const many=snapshot(Array.from({length:61},(_,i)=>listing(100+i)));
 const a=renderPacificMlsPage(template,many,now),b=renderPacificMlsPage(template,many,now,{query:{page:'2'}}),c=renderPacificMlsPage(template,many,now,{query:{page:'3'}});
 assert.equal(a.pages,3);assert.equal(b.page,2);assert.equal(c.page,3);
 assert.equal((a.html.match(/<article/g)||[]).length,24);assert.equal((b.html.match(/<article/g)||[]).length,24);assert.equal((c.html.match(/<article/g)||[]).length,13);
 assert.match(b.html,/Showing 25–48/);assert.match(b.html,/aria-current="page">2/);assert.match(b.html,/\?page=3#regional-results/);
 const ids=x=>[...x.matchAll(/data-mls="([^"]+)"/g)].map(m=>m[1]);
 assert.equal(new Set([...ids(a.html),...ids(b.html),...ids(c.html)]).size,61);
 assert.match(b.html,new RegExp('href="https://www.bircabo.com'+PACIFIC_SEARCH_PATH.replaceAll('.','\\.')+'\\?page=2"'));
});
test('filtered pagination retains criteria but canonicalizes to the combined page',()=>{
 const r=renderPacificMlsPage(template,snapshot(Array.from({length:30},(_,i)=>listing(100+i))),now,{query:{page:'2',type:'condos'}});
 assert.match(r.html,/type=condos#regional-results/);
 assert.ok(r.html.includes('href="https://www.bircabo.com'+PACIFIC_SEARCH_PATH+'"'));
});
test('invalid and out-of-range pages are noindex and canonicalize to a valid page',()=>{
 for(const page of ['0','-2','hello','999','02',['2','3']]){
  const result=renderPacificMlsPage(template,snapshot(rows),now,{query:{page}});
  assert.equal(result.headers['X-Robots-Tag'],'noindex, follow');assert.match(result.html,/content="noindex,follow"/);assert.equal(result.page,1);
 }
});
test('SSR protects hidden addresses and escapes listing-origin text',()=>{
 const r=renderPacificMlsPage(template,snapshot([listing(1,'Todos Santos',{InternetAddressDisplayYN:false,UnparsedAddress:'SECRET STREET',ListOfficeName:'<script>alert(1)</script>'})]),now);
 assert.ok(!r.html.includes('SECRET STREET'));assert.ok(!r.html.includes('<script>'));assert.ok(r.html.includes('&lt;script&gt;'));
});
test('SSR uses snapshot checked time and deterministic default ordering',()=>{
 const sorted=regionalPageRows(snapshot([listing(2),listing(1)]),{},now);
 assert.deepEqual(sorted.map(p=>p.ListingKey),['1','2']);
 const r=renderPacificMlsPage(template,snapshot(rows),now);
 assert.ok(r.html.includes(new Date(now-60000).toISOString()));assert.ok(!r.html.includes(new Date(now).toISOString()));
});
const response=()=>({headers:{},setHeader(k,v){this.headers[k]=v;},status(n){this.code=n;return this;},send(v){this.body=v;return this;},end(){this.ended=true;return this;}});
test('handler serves GET/HEAD and refuses writes; failure is temporary 503 instead of empty 200',async()=>{
 const handler=createPacificHandler({load:async()=>snapshot(rows),template:async()=>template,now:()=>now});
 const get=response();await handler({method:'GET',query:{}},get);assert.equal(get.code,200);assert.match(get.body,/matching properties/);
 const head=response();await handler({method:'HEAD',query:{}},head);assert.equal(head.code,200);assert.equal(head.body,undefined);
 const post=response();await handler({method:'POST'},post);assert.equal(post.code,405);
 const fail=createPacificHandler({load:async()=>{throw Error('upstream');},template:async()=>template,now:()=>now});
 const bad=response();await fail({method:'GET',query:{}},bad);assert.equal(bad.code,503);assert.equal(bad.headers['Retry-After'],'60');assert.match(bad.body,/cannot confirm current availability/);
});
test('regional app retains global favorite inventory, disables unsafe named-region saves and preserves page N',async()=>{
 const app=await readFile(new URL('../public/bir-pacific-app.mjs',import.meta.url),'utf8');
 assert.ok(app.includes("const region=regionalRows(rows)"));assert.ok(app.includes('rows=data.results;'));
 assert.ok(app.includes("bir-saved-properties-v1"));assert.ok(!app.includes('rows=regionalRows'));
 assert.ok(!app.includes('getFilters:'));assert.ok(!app.includes('applyFilters:'));
 assert.ok(!app.includes('mode=first'));assert.ok(app.includes('shown=Math.min(requestedPage('));
 assert.ok(app.includes("filterListings(rows,filters)"));assert.ok(app.includes("new Option(id==='Address_co_Community2'?'All three areas'"));
});
