import test from 'node:test';
import assert from 'node:assert/strict';
import handler, {buildRequest,encodeCursor} from '../api/search-pilot.js';
import {createBulkPageReader} from '../lib/bulk-page-reader.mjs';
import {Writable} from 'node:stream';

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return {promise,resolve};
}

test('overlapping bulk reads share work, then a new pass reads a new page', async () => {
  const read = createBulkPageReader();
  const gate = deferred();
  let calls = 0;
  const load = async () => { calls++; await gate.promise; return calls; };
  const first = read('page',load);
  const second = read('page',load);
  gate.resolve();
  assert.deepEqual(await Promise.all([first,second]),[1,1]);
  assert.equal(await read('page',load),2);
});

test('only the refused page waits, including on another instance, and resumes at Retry-After', async () => {
  const values = new Map();
  let time = 1000;
  const shared = {get:id=>values.get(id), set:(id,value)=>values.set(id,value)};
  const options = {shared, now:()=>time};
  const first = createBulkPageReader(options), second = createBulkPageReader(options);
  const refused = Object.assign(new Error('Provider requested a pause'),{status:429,retryAfter:300});
  await assert.rejects(first('inventory',async()=>{throw refused;}),{status:429,retryAfter:300});
  time += 1001;
  let calls = 0;
  const load = async () => ++calls;
  await assert.rejects(second('inventory',load),{status:429,retryAfter:299});
  assert.equal(await second('different-page',load),1);
  time = 301000;
  assert.equal(await second('inventory',load),2);
});

test('unavailable shared storage preserves local cooldown and unrelated provider results', async () => {
  const unavailable = async () => {throw Error('Cache unavailable');};
  const read = createBulkPageReader({now:()=>1000,shared:{get:unavailable,set:unavailable}});
  await assert.rejects(read('limited',async()=>{throw Object.assign(Error('limited'),{status:429,retryAfter:31});}),{retryAfter:31});
  await assert.rejects(read('limited',()=>assert.fail('unexpected retry')),{status:429,retryAfter:31});
  await assert.rejects(read('failed',async()=>{throw Error('transport error');}),/transport error/);
  assert.equal(await read('failed',async()=>'complete'),'complete');
});

test('a slower shorter refusal preserves a longer pause recorded by another instance', async () => {
  const values = new Map(), entered=deferred(), release=deferred();
  const shared={get:id=>values.get(id),set:(id,value)=>values.set(id,value)};
  const options={shared,now:()=>1000};
  const first=createBulkPageReader(options), second=createBulkPageReader(options);
  const refuse=seconds=>Object.assign(Error('limited'),{status:429,retryAfter:seconds});
  const slower=first('page',async()=>{entered.resolve();await release.promise;throw refuse(20);});
  await entered.promise;
  await assert.rejects(second('page',async()=>{throw refuse(300);}),{retryAfter:300});
  release.resolve();
  await assert.rejects(slower,{retryAfter:20});
  await assert.rejects(createBulkPageReader(options)('page',()=>assert.fail()),{retryAfter:300,providerCooldownActive:true});
});

test('the bounded pending queue still accepts a duplicate request and recovers after completion', async () => {
  const read=createBulkPageReader(), gate=deferred();
  const requests=Array.from({length:32},(_,i)=>read(String(i),async()=>{await gate.promise;return i;}));
  await assert.rejects(read('extra',()=>assert.fail('excess call must not run')),{status:503,retryAfter:2});
  const duplicate=read('0',()=>assert.fail('duplicate call must not run'));
  gate.resolve();await Promise.all(requests);
  assert.equal(await duplicate,0);assert.equal(await read('extra',async()=>33),33);
});

test('equivalent detail batches share a query but distinct requests retain their identity and limits', () => {
  const base='https://example.com/Property';
  const url=keys=>buildRequest(base,{keys}).href;
  assert.equal(url('12,3,12'),url('3,12'));
  assert.notEqual(url('4,12'),url('3,12'));
  assert.ok(new URL(url('12,3')).searchParams.get('$orderby').includes('ModificationTimestamp'));
  assert.throws(()=>url(Array(25).fill('12').join(',')));
  assert.throws(()=>url('12,bad'));
});

function response() {
  const res = new Writable({write(chunk,encoding,done){ this.parts.push(chunk); done(); }});
  res.parts=[]; res.headers={};
  res.setHeader=(name,value)=>{res.headers[name]=value;};
  res.status=status=>{res.code=status;return res;};
  res.json=data=>{res.data=data;return res;};
  return res;
}

test('real snapshot refresh, worker and signed continuation routes obey the bulk cooldown while buyer reads continue', async t => {
  const oldKey=process.env.FLEXMLS_API_KEY, oldBase=process.env.FLEXMLS_BASE_URL;
  const key='private-test-bulk-reader', base='https://example.com/reso';
  process.env.FLEXMLS_API_KEY=key; process.env.FLEXMLS_BASE_URL=base;
  t.after(()=>{
    if(oldKey===undefined)delete process.env.FLEXMLS_API_KEY;else process.env.FLEXMLS_API_KEY=oldKey;
    if(oldBase===undefined)delete process.env.FLEXMLS_BASE_URL;else process.env.FLEXMLS_BASE_URL=oldBase;
  });
  const entered=deferred(), release=deferred();
  const record={ListingKey:'1',StandardStatus:'Active',InternetEntireListingDisplayYN:true,PrivateRemarks:'never publish'};
  const body={'@odata.count':1,value:[record]};
  const fetcher=t.mock.method(globalThis,'fetch',async url=>{
    const request=new URL(url);
    if(request.searchParams.has('$skiptoken'))return new Response('{}',{status:429,headers:{'Retry-After':'300'}});
    if(request.searchParams.get('$top')==='1000'){entered.resolve();await release.promise;}
    return Response.json(body);
  });
  const run=async query=>{const res=response();await handler({method:'GET',query},res);return res;};
  const worker=run({mode:'inventory'});
  await entered.promise;
  const snapshot=run({mode:'snapshot',source:'refresh'});
  await new Promise(done=>setImmediate(done));
  release.resolve();
  const [page,full]=await Promise.all([worker,snapshot]);
  assert.equal(page.code,200); assert.equal(full.code,200); assert.equal(fetcher.mock.callCount(),1);
  assert.equal(page.data.results[0].PrivateRemarks,undefined);
  assert.equal(JSON.parse(Buffer.concat(full.parts)).results[0].PrivateRemarks,undefined);
  await run({mode:'inventory'}); assert.equal(fetcher.mock.callCount(),2);

  const next=encodeCursor(base+'/Property?$skiptoken=1',key);
  const limited=await run({mode:'inventory',cursor:next});
  assert.equal(limited.code,429);assert.equal(limited.headers['Retry-After'],'300');
  assert.equal(limited.headers['X-BIR-Provider-Cooldown'],undefined);
  const repeat=await run({mode:'inventory',cursor:next});
  assert.equal(repeat.code,429);assert.ok(Number(repeat.headers['Retry-After'])>0);
  assert.equal(repeat.headers['X-BIR-Provider-Cooldown'],'active');
  assert.equal(fetcher.mock.callCount(),3);
  assert.equal((await run({mode:'gallery',keys:'1'})).code,200);
  assert.equal(fetcher.mock.callCount(),4);
  assert.equal((await run({mode:'inventory',cursor:'invalid'})).code,400);
  assert.equal(fetcher.mock.callCount(),4);
});
