import test from 'node:test';
import assert from 'node:assert/strict';
import handler, {buildRequest,encodeCursor,publicInventoryListing} from '../api/search-pilot.js';

const base='https://example.invalid/reso', endpoint=base+'/Property';
const index={mode:'inventory-index'};
const stamp='2026-12-15T09:18:22.1234567-07:00';
const first={ListingKey:'1234567891011121314151617',ModificationTimestamp:stamp};
const second={ListingKey:'22',ModificationTimestamp:'2026-12-15T16:18:22Z'};

function setup(t,respond){
  const key='test-only-'+t.name;
  const env={FLEXMLS_API_KEY:key,FLEXMLS_BASE_URL:base};
  for(const [name,value] of Object.entries(env)){
    const previous=process.env[name];
    process.env[name]=value;
    t.after(()=>{if(previous===undefined)delete process.env[name];else process.env[name]=previous;});
  }
  const requests=[];
  t.mock.method(globalThis,'fetch',async input=>{
    const url=new URL(input);
    requests.push(url);
    return respond(url,requests.length);
  });
  const run=async query=>{
    const res={headers:{},setHeader(name,v){this.headers[name]=v;},status(code){this.code=code;return this;},json(data){this.data=data;}};
    await handler({method:'GET',query},res);
    return res;
  };
  return {key,requests,run};
}

test('the index uses the same public filter with just two fields and no expansions',()=>{
  const params=buildRequest(endpoint,index).searchParams;
  assert.equal(params.get('$filter'),buildRequest(endpoint,{mode:'inventory'}).searchParams.get('$filter'));
  assert.equal(params.get('$select'),'ListingKey,ModificationTimestamp');
  assert.equal(params.has('$expand'),false);
  assert.equal(params.get('$top'),'1000');
  assert.equal(params.get('$orderby'),'ListingKey asc');
  assert.equal(params.get('$count'),'true');
  for(const extra of [{group:'budget'},{keys:'1'},{source:'refresh'},{$filter:'true'},{cursor:''},{cursor:['x']}]){
    assert.throws(()=>buildRequest(endpoint,{...index,...extra}));
  }
});

test('only the two index fields leave the API and signed cursors work only in the same mode',async t=>{
  const next=endpoint+'?$skiptoken=123';
  const {run,key,requests}=setup(t,(_,n)=>Response.json(n===1?
    {value:[{...first,PrivateRemarks:'private',ListPrice:1,Media:[]}],'@odata.count':2,'@odata.nextLink':next}:
    {value:[second]}));
  const page=await run(index);
  assert.equal(page.code,200);
  assert.equal(page.headers['Cache-Control'],'no-store');
  assert.deepEqual(page.data.results,[first]);
  assert.equal(page.data.received,1);
  assert.equal(page.data.total,2);
  const cursor=page.data.next;
  assert.ok(cursor);
  for(const query of [
    {cursor},{mode:'inventory',cursor},{mode:'gallery',keys:'1',cursor},{mode:'inventory-keys',cursor},
    {...index,cursor:encodeCursor(next,key)},{...index,cursor:cursor+'x'},{...index,cursor,keys:'1'},
    {...index,cursor,group:'mid'},{...index,extra:'anything'},{mode:['inventory-index','inventory']}
  ])assert.equal((await run(query)).code,400);
  assert.equal(requests.length,1);
  const last=await run({...index,cursor});
  assert.equal(last.code,200);
  assert.equal(requests[1].href,next);
  assert.deepEqual(last.data.results,[second]);
  assert.equal(last.data.next,null);
  assert.equal(last.data.total,null);
  await run(index);
  assert.equal(requests.length,3,'a finished index must not serve as the next refresh');
});

test('invalid or nonpublic rows and incomplete index pages fail as a whole',async t=>{
  let body;
  const {run}=setup(t,()=>Response.json(body));
  for(const bad of [
    {ListingKey:7},{ListingKey:''},{ListingKey:'1.2'},{ListingKey:'1'.repeat(41)},
    {ModificationTimestamp:'2026-02-30T11:15:00Z'},{ModificationTimestamp:null},
    {ModificationTimestamp:'2026-12-15T16:18:22'},{ModificationTimestamp:'yesterday'},
    {StandardStatus:'Withdrawn'},{InternetEntireListingDisplayYN:false},{PropertyType:'Reservations Only'}
  ]){
    body={value:[first,{...second,...bad}]};
    const res=await run(index);
    assert.equal(res.code,502);
    assert.equal(res.data.results,undefined);
  }
  for(body of [{value:Array(1001).fill(first)},{value:[first],'@odata.nextLink':''},
    {value:[],'@odata.nextLink':'?page=2'},{value:[first],'@odata.nextLink':'https://other.invalid/Property'}]){
    assert.equal((await run(index)).code,502);
  }
});

test('a refused index page respects Retry-After and does not repeat the request',async t=>{
  const {run,requests}=setup(t,()=>new Response('{}',{status:429,headers:{'Retry-After':'300'}}));
  const firstAttempt=await run(index),again=await run(index);
  assert.equal(firstAttempt.code,429);
  assert.equal(firstAttempt.headers['Retry-After'],'300');
  assert.equal(again.code,429);
  assert.equal(again.headers['X-BIR-Provider-Cooldown'],'active');
  assert.equal(requests.length,1);
});

test('changed batches still load the exact full public inventory projection with amenities',async t=>{
  const record={...first,StandardStatus:'Active',InternetEntireListingDisplayYN:true,PropertyType:'Condos',
    ListPrice:420000,Unit_sp_Details_co_Pet_sp_Friendly:'Yes',PrivateRemarks:'private',
    Common_sp_Amenities_co_Common_sp_Amenities:['Gym','Tennis Court','Pickle Ball Court']};
  const {run,requests}=setup(t,()=>Response.json({value:[record],'@odata.count':1}));
  const result=await run({mode:'inventory',keys:first.ListingKey+',22'});
  assert.equal(result.code,200);
  const params=requests[0].searchParams;
  assert.equal(params.get('$select'),buildRequest(endpoint,{mode:'inventory'}).searchParams.get('$select'));
  assert.equal(params.has('$expand'),false);
  assert.ok(params.get('$filter').includes("ListingKey eq '"+first.ListingKey+"' or ListingKey eq '22'"));
  assert.deepEqual(result.data.results,[publicInventoryListing(record)]);
  assert.equal(result.data.results[0].BIRAmenities,15);
  assert.equal(result.data.results[0].PrivateRemarks,undefined);
  assert.equal(result.data.results[0].ModificationTimestamp,stamp);
  assert.equal((await run({mode:'inventory',keys:Array(25).fill('22').join(',')})).code,400);
  assert.equal(requests.length,1);
});
