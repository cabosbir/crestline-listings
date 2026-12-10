import test from 'node:test';
import assert from 'node:assert/strict';
import {amenityDefinitions,amenityMask,hasAmenity,matchesAmenities,validateAmenityCatalog,mergeAmenities} from '../public/bir-amenities.mjs';
import {publicAmenityMask,buildAmenityRequest,buildAmenitySnapshot,amenityFields} from '../lib/amenity-catalog.mjs';
import {createAmenityCatalogCache} from '../lib/amenity-cache.mjs';
import {createAmenityHandler} from '../lib/amenity-handler.mjs';

const start=Date.parse('2026-12-10T12:00:00Z'),endpoint='https://example.test/reso/Property';
const catalog=(entries=[['1',15]],at=start)=>({schemaVersion:1,fetchedAt:new Date(at).toISOString(),total:entries.length,complete:true,entries});
const row=(key,extra={})=>({ListingKey:key,StandardStatus:'Active',InternetEntireListingDisplayYN:true,PropertyType:'Condos',...extra});
const ok=data=>({ok:true,json:async()=>data});
const response=()=>({headers:{},statusCode:0,body:null,setHeader(k,v){this.headers[k]=v;},status(n){this.statusCode=n;return this;},json(v){this.body=v;return this;},end(){return this;}});
const memoryStore=()=>{const values=new Map();return {values,get:async k=>values.get(k),set:async(k,v)=>values.set(k,v)};};

test('only explicit Yes and exact normalized list labels produce bits',()=>{
 assert.equal(publicAmenityMask({
  Unit_sp_Details_co_Pet_sp_Friendly:' YES ',
  Common_sp_Amenities_co_Common_sp_Amenities:[' GYM ',' Tennis  Court ','Pickle Ball Court']
 }),15);
 for(const value of [undefined,null,false,true,0,1,'No','false','yes, with approval','Pet Friendly','']){
  assert.equal(publicAmenityMask({Unit_sp_Details_co_Pet_sp_Friendly:value}),0);
 }
 for(const value of ['Gym',true,{Gym:true},['No Gym','Gym nearby','Tennis Court No','Pickleball Court proposed'],[false,null,1]]){
  assert.equal(publicAmenityMask({Common_sp_Amenities_co_Common_sp_Amenities:value}),0);
 }
});
test('both pickleball spellings, house amenities and duplicates count once',()=>{
 for(const value of ['Pickle Ball Court','Pickleball Court']){
  assert.equal(publicAmenityMask({Common_sp_Amenities_co_Common_sp_Amenities:[value]}),8);
 }
 assert.equal(publicAmenityMask({Amenities_co_Amenities:['Pickleball Court']}),8);
 assert.equal(publicAmenityMask({Common_sp_Amenities_co_Common_sp_Amenities:['Pickle Ball Court','Pickleball Court','Pickleball Court'],Amenities_co_Amenities:['Pickleball Court']}),8);
 assert.equal(publicAmenityMask({Common_sp_Amenities_co_Common_sp_Amenities:['Tennis Court']}),4);
});
test('standard gym/tennis alternatives and multifamily gym use explicit labels',()=>{
 assert.equal(publicAmenityMask({InteriorFeatures:['Gym'],ExteriorFeatures:['Tennis Court']}),6);
 assert.equal(publicAmenityMask({Common_sp_Amenities_co_Common_sp_Amenities:['Gym- Gimnasio']}),2);
 assert.equal(publicAmenityMask({PrivateRemarks:'Pet friendly gym tennis pickleball',HowToShow:'Careful of Pets'}),0);
});
test('public matching requires every selected amenity and never interprets raw fields',()=>{
 assert.deepEqual(amenityDefinitions.map(d=>d.bit),[1,2,4,8]);
 assert.equal(amenityMask({BIRAmenities:'15'}),0);
 assert.equal(amenityMask({BIRAmenities:16}),0);
 assert.equal(hasAmenity({BIRAmenities:8},'pickleball'),true);
 assert.equal(matchesAmenities({BIRAmenities:9},{petFriendly:'yes',pickleball:true}),true);
 assert.equal(matchesAmenities({BIRAmenities:8},{petFriendly:'yes',pickleball:'yes'}),false);
 assert.equal(matchesAmenities({},{}),true);
 assert.equal(matchesAmenities({Unit_sp_Details_co_Pet_sp_Friendly:'Yes'},{petFriendly:'yes'}),false);
});
test('catalog validation sanitizes extras and merges only matching inventory keys',()=>{
 const data=validateAmenityCatalog({...catalog([['1',8],['2',0]]),secret:'never public'},start);
 assert.equal(data.secret,undefined);
 const inventory=[{ListingKey:'1',City:'Cabo'},{ListingKey:'3',BIRAmenities:15}];
 const merged=mergeAmenities(inventory,data,start);
 assert.deepEqual(merged,[{ListingKey:'1',City:'Cabo',BIRAmenities:8},{ListingKey:'3'}]);
 assert.equal(inventory[1].BIRAmenities,15);
});
test('catalog validation rejects stale, partial, duplicate, oversized and invalid data',()=>{
 for(const data of [
  {...catalog(),schemaVersion:2},{...catalog(),complete:false},{...catalog(),total:2},
  catalog([['1',1],['1',2]]),catalog([['bad key',1]]),catalog([['1','1']]),
  catalog([['1',16]]),catalog([['1',-1]]),catalog([['1',1,'extra']]),
  catalog([['1',1]],start-3600000),catalog([['1',1]],start+60001),
  {...catalog(),fetchedAt:'invalid'},{...catalog(),total:20001}
 ])assert.throws(()=>validateAmenityCatalog(data,start));
 assert.doesNotThrow(()=>validateAmenityCatalog(catalog([['1',1]],start-3599999),start));
 // Even the largest supported keys at the row ceiling fit the compact budget.
 const largest=validateAmenityCatalog(catalog(Array.from({length:20000},(_,i)=>[String(i).padStart(40,'0'),15])),start);
 assert.ok(Buffer.byteLength(JSON.stringify(largest))<1000000);
});
test('provider request selects only approved public fact/privacy fields',()=>{
 const url=buildAmenityRequest(endpoint+'?untrusted=true');
 assert.deepEqual(url.searchParams.get('$select').split(','),amenityFields);
 assert.equal(url.searchParams.get('$expand'),null);
 assert.match(url.searchParams.get('$filter'),/StandardStatus eq 'Active'/);
 assert.match(url.searchParams.get('$filter'),/InternetEntireListingDisplayYN ne false/);
 assert.match(url.searchParams.get('$filter'),/PropertyType ne 'Reservations Only'/);
 assert.equal(url.searchParams.get('untrusted'),null);
 assert.throws(()=>buildAmenityRequest('http://example.test/Property'));
});
test('snapshot completes pagination and projects only keys and masks',async()=>{
 const calls=[];
 const result=await buildAmenitySnapshot(endpoint,'not-a-real-key',async(url,options)=>{
  calls.push({url:String(url),options});
  return calls.length===1?ok({'@odata.count':2,value:[row('1',{Unit_sp_Details_co_Pet_sp_Friendly:'Yes',PrivateRemarks:'private'})],'@odata.nextLink':'?page=2'}):
   ok({value:[row('2',{Amenities_co_Amenities:['Pickleball Court']})]});
 },()=>start);
 assert.deepEqual(result,catalog([['1',1],['2',8]]));
 assert.equal(calls.length,2);
 assert.equal(calls[1].options.redirect,'error');
 assert.equal(calls[0].options.headers.Authorization,'Bearer not-a-real-key');
 assert.equal(JSON.stringify(result).includes('private'),false);
});
test('privacy, inactive and reservations records invalidate a snapshot',async()=>{
 for(const record of [
  row('1',{InternetEntireListingDisplayYN:false}),row('1',{InternetEntireListingDisplayYN:'false'}),
  row('1',{StandardStatus:'Closed'}),row('1',{PropertyType:'Reservations Only'}),
  row('1',{PropertyType:null}),row('',{}),{ListingKey:'1'}
 ])await assert.rejects(buildAmenitySnapshot(endpoint,'fake',async()=>ok({'@odata.count':1,value:[record]}),()=>start));
});
test('partial/duplicate pages, changed counts and unsafe continuations are rejected',async()=>{
 for(const payload of [
  {'@odata.count':2,value:[row('1')]},
  {'@odata.count':2,value:[row('1'),row('1')]},
  {'@odata.count':1,value:[row('1')],'@odata.nextLink':'https://other.test/reso/Property'},
  {'@odata.count':1,value:[row('1')],'@odata.nextLink':'https://user:pass@example.test/reso/Property'},
  {'@odata.count':1,value:[row('1')],'@odata.nextLink':'/other'},
  {'@odata.count':1,value:[],'@odata.nextLink':'?page=2'},
  {'@odata.count':'1',value:[row('1')]}
 ])await assert.rejects(buildAmenitySnapshot(endpoint,'fake',async()=>ok(payload),()=>start));
 let calls=0;
 await assert.rejects(buildAmenitySnapshot(endpoint,'fake',async()=>++calls===1?
  ok({'@odata.count':2,value:[row('1')],'@odata.nextLink':'?page=2'}):ok({'@odata.count':3,value:[row('2')]}),()=>start));
 calls=0;
 await assert.rejects(buildAmenitySnapshot(endpoint,'fake',async()=>ok({'@odata.count':3,value:[row(String(++calls))],'@odata.nextLink':'?page=2'}),()=>start));
 assert.equal(calls,2);
});
test('provider 429 preserves retry timing without exposing provider body',async()=>{
 let consumed=false;
 await assert.rejects(buildAmenitySnapshot(endpoint,'secret',async()=>({
  ok:false,status:429,headers:{get:()=> '120'},json:async()=>{consumed=true;return {secret:'provider body'};}
 }),()=>start),error=>error.status===429&&error.retryAfter===120&&!error.message.includes('secret'));
 assert.equal(consumed,false);
});
test('cache coalesces concurrent refreshes and expires freshness at five minutes',async()=>{
 let time=start,calls=0,finish;
 const read=createAmenityCatalogCache({now:()=>time,load:()=>{calls++;return new Promise(resolve=>finish=resolve);}});
 const first=read(),second=read();
 await new Promise(resolve=>setImmediate(resolve));
 finish(catalog());
 assert.equal((await first).source,'provider');assert.equal((await second).source,'coalesced');assert.equal(calls,1);
 time=start+299999;assert.equal((await read()).source,'cache');assert.equal(calls,1);
 time=start+300000;const refresh=read();await new Promise(resolve=>setImmediate(resolve));finish(catalog([['1',8]],time));
 assert.deepEqual((await refresh).data.entries,[['1',8]]);assert.equal(calls,2);
});
test('shared cache is reused by another instance and timestamps are preserved',async()=>{
 const shared=memoryStore();let calls=0;
 const first=createAmenityCatalogCache({now:()=>start,shared,load:async()=>{calls++;return catalog();}});
 await first();
 const second=createAmenityCatalogCache({now:()=>start+1000,shared,load:async()=>{throw new Error('should not load');}});
 const result=await second();
 assert.equal(result.source,'cache');assert.equal(result.data.fetchedAt,new Date(start).toISOString());assert.equal(calls,1);
});
test('failed refresh uses bounded stale data without extending its timestamp',async()=>{
 let time=start,calls=0;
 const read=createAmenityCatalogCache({now:()=>time,load:async()=>{
  if(++calls===1)return catalog();
  throw Object.assign(new Error('secret provider url'),{status:429,retryAfter:300});
 }});
 await read();time=start+300000;
 const stale=await read();assert.equal(stale.source,'stale');assert.equal(stale.data.fetchedAt,new Date(start).toISOString());
 time+=1000;assert.equal((await read()).source,'stale');assert.equal(calls,2);
 time=start+3600000;await assert.rejects(read());assert.equal(calls,3);
});
test('cold 429 sets shared cooldown; invalid cache never becomes successful data',async()=>{
 let calls=0,time=start;const shared=memoryStore();
 const load=async()=>{calls++;throw Object.assign(new Error('private details'),{status:429,retryAfter:120});};
 const first=createAmenityCatalogCache({now:()=>time,shared,load});
 await assert.rejects(first(),error=>error.status===429&&!error.message.includes('private'));
 const second=createAmenityCatalogCache({now:()=>time,shared,load});
 await assert.rejects(second(),error=>error.retryAfter===120);assert.equal(calls,1);
 shared.values.set('catalog',{...catalog(),complete:false});
 time+=121000;await assert.rejects(second());assert.equal(calls,2);
});
test('cache outage still allows valid provider data; stale loader data is rejected',async()=>{
 const broken={get:async()=>{throw new Error('cache down');},set:async()=>{throw new Error('cache down');}};
 const read=createAmenityCatalogCache({shared:broken,now:()=>start,load:async()=>catalog()});
 assert.equal((await read()).source,'provider');
 const stale=createAmenityCatalogCache({now:()=>start,load:async()=>catalog([['1',8]],start-300000)});
 await assert.rejects(stale());
});
test('handler response is compact, cached and contains no raw fields or credentials',async()=>{
 let calls=0;
 const handler=createAmenityHandler({env:{FLEXMLS_API_KEY:'secret-key',FLEXMLS_BASE_URL:'https://example.test/reso'},now:()=>start,sharedFactory:()=>undefined,
  fetcher:async()=>{calls++;return ok({'@odata.count':1,value:[row('1',{Common_sp_Amenities_co_Common_sp_Amenities:['Pickle Ball Court'],PrivateRemarks:'do not show'})]});}});
 const first=response();await handler({method:'GET'},first);
 assert.equal(first.statusCode,200);assert.deepEqual(first.body,catalog([['1',8]]));
 assert.equal(first.headers['X-BIR-Amenity-Source'],'provider');
 assert.equal(first.headers['Vercel-CDN-Cache-Control'],'public, s-maxage=300');
 const second=response();await handler({method:'GET'},second);assert.equal(calls,1);
 assert.equal(JSON.stringify(first.body).includes('secret'),false);
 assert.equal(JSON.stringify(first.body).includes('Common_sp'),false);
});
test('handler denies mutations and returns only generic unavailable errors',async()=>{
 const handler=createAmenityHandler({env:{FLEXMLS_API_KEY:'secret-key',FLEXMLS_BASE_URL:'https://example.test/reso'},now:()=>start,
  fetcher:async()=>{throw new Error('secret-key provider response');}});
 const post=response();await handler({method:'POST'},post);assert.equal(post.statusCode,405);
 const fail=response();await handler({method:'GET'},fail);assert.equal(fail.statusCode,503);
 assert.equal(JSON.stringify(fail.body).includes('secret'),false);assert.equal(fail.headers['Cache-Control'],'no-store');
 const missing=response();await createAmenityHandler({env:{}})({method:'GET'},missing);assert.equal(missing.statusCode,503);
});
