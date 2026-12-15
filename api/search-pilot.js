import {websiteMailReady, websiteMailSender, createWebsiteMailTransport} from './contact.js';
import {createHmac, timingSafeEqual} from 'node:crypto';
import {getCache} from '@vercel/functions';
import {createListingReadCache} from '../lib/listing-read-cache.mjs';
import {createBulkPageReader} from '../lib/bulk-page-reader.mjs';
import {amenityFields,publicAmenityMask} from '../lib/amenity-catalog.mjs';
import {recordProviderFailure} from '../lib/provider-failure-diagnostic.mjs';

export const fields = ['ListingKey','ListingId','UnparsedAddress','City','MLSAreaMajor','Address_co_Community2','SubdivisionName','PropertyType','StandardStatus','ListPrice','BedroomsTotal','BathroomsTotalDecimal','BathroomsFull','Latitude','Longitude','General_sp_Description_co_AC_sp_SqFt','General_sp_Description_co_Primary_sp_View','General_sp_Description_co_Seller_sp_Financing_sp_Offered','ListOfficeName','PublicRemarks','InternetAddressDisplayYN','InternetEntireListingDisplayYN','ModificationTimestamp','General_sp_Description_co_Construction','General_sp_Description_co_Lot_sp_M2','General_sp_Description_co_Total_sp_M2','General_sp_Description_co_AC_sp_M2'];
const sign = (value, key) => createHmac('sha256', key).update(value).digest('base64url');
const communityFields=['Address_co_Community2','General_sp_Description_co_Community3','Location_sp_Taxes_sp_Legal_co_Community4'];
// Scheduled refresh verification only: independently enumerate public identities
// without fetching a second copy of property details or media.
export const inventoryKeyFields=['ListingKey','StandardStatus','InternetEntireListingDisplayYN','PropertyType'];
// The worker must enumerate the entire eligible set before inferring withdrawals.
function isInventoryIndex(query) {
  if(Array.isArray(query.mode)&&query.mode.includes('inventory-index'))throw new Error('Ambiguous inventory mode');
  if(query.mode!=='inventory-index')return false;
  if(Object.keys(query).some(name=>name!=='mode'&&name!=='cursor')||
     (Object.hasOwn(query,'cursor')&&(typeof query.cursor!=='string'||!query.cursor)))throw new Error('Invalid index query');
  return true;
}
export function buildRequest(endpoint, query) {
  const index=isInventoryIndex(query), inventoryKeys=query.mode==='inventory-keys';
  const url=new URL(endpoint), light=query.mode==='inventory'||inventoryKeys||index;
  const gallery=query.mode==='gallery';
  if(inventoryKeys&&(query.group!==undefined||query.keys!==undefined))throw new Error('Inventory verification requires all public listings');
  if(gallery&&(typeof query.keys!=='string'||!/^\d{1,40}$/.test(query.keys)))throw new Error('Gallery requires one listing');
  let filter="StandardStatus eq 'Active' and InternetEntireListingDisplayYN ne false and PropertyType ne 'Reservations Only'";
  if(query.group!==undefined){
    if(!light)throw new Error('Invalid group');
    const groups={budget:'ListPrice lt 250000',mid:'ListPrice ge 250000 and ListPrice lt 500000',upper:'ListPrice ge 500000 and ListPrice lt 1000000',other:'ListPrice ge 1000000 or ListPrice eq null'};
    if(!Object.hasOwn(groups,query.group))throw new Error('Invalid group');
    filter+=` and (${groups[query.group]})`;
  }
  if(query.keys!==undefined){
    if(typeof query.keys!=='string')throw new Error('Invalid keys');
    const keys=query.keys.split(',');
    if(!keys.length||keys.length>24||keys.some(k=>!/^\d{1,40}$/.test(k)))throw new Error('Invalid keys');
    // The query orders its result by MLS fields. Equivalent requested key
    // sets should share the same detail cache entry in every display order.
    const uniqueKeys=[...new Set(keys)].sort();
    filter+=` and (${uniqueKeys.map(k=>`ListingKey eq '${k}'`).join(' or ')})`;
  }
  url.searchParams.set('$filter',filter);
  if(index)url.searchParams.set('$select','ListingKey,ModificationTimestamp');
  else if(!gallery)url.searchParams.set('$select',inventoryKeys?inventoryKeyFields.join(','):[...new Set([...(light?fields.filter(k=>k!=='PublicRemarks'):fields),...communityFields.slice(1),...(query.mode==='inventory'?amenityFields:[])])].join(','));
  if(!light)url.searchParams.set('$expand',gallery?'Media':'Media($top=1)');
  url.searchParams.set('$top',light?'1000':gallery?'1':'24');
  url.searchParams.set('$count','true');
  url.searchParams.set('$orderby',light?'ListingKey asc':'ModificationTimestamp desc');
  return url;
}
export function encodeCursor(url, key, expires = Date.now()+15*60*1000) {
  const body=Buffer.from(JSON.stringify({url,expires})).toString('base64url');
  return `${body}.${sign(body,key)}`;
}
export function decodeCursor(cursor, key, endpoint) {
  if(typeof cursor!=='string'||cursor.length>12000)throw new Error('Invalid cursor');
  const [body,signature,...extra]=cursor.split('.');
  const expected=Buffer.from(sign(body||'',key)), supplied=Buffer.from(signature||'');
  if(extra.length||expected.length!==supplied.length||!timingSafeEqual(expected,supplied))throw new Error('Invalid cursor');
  const data=JSON.parse(Buffer.from(body,'base64url').toString());
  const url=new URL(data.url), base=new URL(endpoint);
  if(!Number.isFinite(data.expires)||data.expires<Date.now()||url.origin!==base.origin||url.pathname!==base.pathname||url.username||url.password)throw new Error('Invalid cursor');
  return url;
}

// Only explicitly approved property-fact categories leave the server.
// A gallery request loads one record; the full inventory stays lightweight.
export function propertyDetails(row) {
 const groups=new Map();
 const add=(group,label,value)=>{
  if(value===null||value===undefined||value===''||typeof value==='object'&&!Array.isArray(value))return;
  if(Array.isArray(value)){if(value.some(v=>typeof v!=='string'&&typeof v!=='number'))return;value=value.join(', ');}
  if(typeof value!=='string'&&typeof value!=='number'&&typeof value!=='boolean')return;
  if(typeof value==='string'&&(!value.trim()||/^\*+$/.test(value)))return;
  if(!groups.has(group))groups.set(group,[]);
  const list=groups.get(group);if(!list.some(x=>x.label===label))list.push({label,value:typeof value==='boolean'?(value?'Yes':'No'):value});
 };
 const standard={BedroomsTotal:'Bedrooms',BathroomsTotalDecimal:'Bathrooms (total)',BathroomsFull:'Full bathrooms',BathroomsHalf:'Half bathrooms',YearBuilt:'Year built',LotSizeSquareMeters:'Lot size (m²)',LotSizeSquareFeet:'Lot size (sq ft)',LotSizeAcres:'Lot size (acres)',LotSizeDimensions:'Lot dimensions',LivingArea:'Living area',LivingAreaUnits:'Living area units',BuildingAreaTotal:'Building area',BuildingAreaUnits:'Building area units',Stories:'Stories',GarageSpaces:'Garage spaces',CarportSpaces:'Carport spaces',Furnished:'Furnished',ArchitecturalStyle:'Style',ConstructionMaterials:'Construction materials',Cooling:'Cooling',Heating:'Heating',Appliances:'Appliances',PoolFeatures:'Pool',PatioAndPorchFeatures:'Patios and decks',WaterSource:'Water',Sewer:'Sewer',Utilities:'Utilities',View:'Views',AssociationFee:'HOA fee',AssociationFeeFrequency:'HOA fee frequency',AssociationAmenities:'Community amenities'};
 for(const [key,label] of Object.entries(standard)){
  const unitKey=key==='BuildingAreaTotal'?'BuildingAreaUnits':key==='LivingArea'?'LivingAreaUnits':null;
  const units=unitKey&&typeof row[unitKey]==='string'?row[unitKey].trim():'';
  const unitLabel=/^(square feet|sq\.?\s*ft|sqft|ft2|ft²)$/i.test(units)?'sq ft':/^(square meters|sq\.?\s*m|sqm|m2|m²)$/i.test(units)?'m²':units;
  add('Property facts',unitKey?label+' ('+(unitLabel||'unit not supplied')+')':label,row[key]);
 }
 const categories=new Set(['Amenities','Common Amenities','Appliances','Devices','Road Type','Title','Electricity','Water','Sewage','HOA Info','Construction','Const.','Flooring','Flooring Types']);
 const general=new Set(['Construction','Total SqFt','Total M2','AC M2','AC SqFt','Decks/Patios M2','Decks/Patios SqFt','Lot M2','Lot Dimensions','Total Bedrooms','FullBaths','Full Baths','1/2Baths','1/2 Bath','Year Built','Furnished','Style','Primary View','Secondary View','Garage Stalls','Carport','Mstr Plan Community','Seller Financing Offered?','Seller Financing Offered','Ocean Front Meters']);
 const decode=s=>s.replaceAll('_sp_',' ').replaceAll('_co_',':').replaceAll('_sl_','/').replaceAll('_fs_','/').replaceAll('_qm_','?').replaceAll('_dot_','.');
 for(const [key,value] of Object.entries(row)){
  if(!key.includes('_co_')||/private|confidential|showing|lockbox|password|contact|agent|office|owner/i.test(key))continue;
  const [encodedGroup,...parts]=key.split('_co_'),group=decode(encodedGroup),label=decode(parts.join('_co_'));
  if(group==='General Description'){
   // Spark encodes punctuation in custom field names. Only accept the
   // already-approved deck/patio area labels, including slash variants.
   const deck=/^Decks(?:\/|_[a-z]+_|\s)?Patios\s*(M2|SqFt)$/i.exec(label);
   const canonical=deck?'Decks/Patios '+(deck[1].toLowerCase()==='m2'?'M2':'SqFt'):label;
   if(general.has(canonical)){
    const aliases={'Total Bedrooms':'Bedrooms',FullBaths:'Full bathrooms','Full Baths':'Full bathrooms','1/2Baths':'Half bathrooms','1/2 Bath':'Half bathrooms','Decks/Patios M2':'Deck / patio area (m²)','Decks/Patios SqFt':'Deck / patio area (sq ft)'};
    add('Property facts',aliases[canonical]||canonical,value);
   }
  }
  else if(categories.has(group)&&label.length<100){
   if(value===false||value===null||value==='')continue;
   add(group,label,value);
  }
 }
 return [...groups].map(([heading,items])=>({heading,items}));
}

export function publicListing(row,fullPhotos=false,includeReservations=false) {
  if(row.StandardStatus!=='Active'||row.InternetEntireListingDisplayYN===false||(!includeReservations&&row.PropertyType==='Reservations Only'))return null;
  const result=Object.fromEntries(fields.filter(k=>k in row && row[k]!==null && row[k]!==undefined && row[k]!=='').map(k=>[k,row[k]]));
  // Preserve a verified stored mask; never interpret a missing mask as zero.
  if(Number.isInteger(row.BIRAmenities)&&row.BIRAmenities>=0&&row.BIRAmenities<=15)result.BIRAmenities=row.BIRAmenities;
  // Keep the verified corridor area in its zone when a listing has an inconsistent City.
  if(result.MLSAreaMajor==='CSL-Corr. Oceanside'&&result.City==='Cabo San Lucas')result.City='Cabo Corridor';
  result.Address_co_Community2=communityFields.map(k=>row[k]).find(v=>typeof v==='string'&&v.trim()&&!/^\*+$/.test(v))||null;
  if(typeof result.UnparsedAddress==='string'){
    // Repair UTF-8 accents that the MLS sometimes supplies as Latin-1 text.
    result.UnparsedAddress=result.UnparsedAddress.replace(/[\u00c2\u00c3][\u0080-\u00bf]/g, pair =>
      Buffer.from(pair,'latin1').toString('utf8'));
  }
  if(row.InternetAddressDisplayYN===false){
    result.UnparsedAddress='Address available on request';
    result.Latitude=null;result.Longitude=null;
  }
  const photos=Array.isArray(row.Media)?row.Media.filter(m=>(!m.MediaCategory||m.MediaCategory==='Photo')&&(!m.Permission||(Array.isArray(m.Permission)?m.Permission.includes('Public'):m.Permission==='Public'))&&typeof m.MediaURL==='string'&&m.MediaURL.startsWith('https://')).sort((a,b)=>(Number(a.Order)||0)-(Number(b.Order)||0)):[];
  result.Media=(fullPhotos?photos:photos.slice(0,1)).map(m=>({MediaURL:m.MediaURL,caption:typeof m.ShortDescription==='string'?m.ShortDescription:''}));
  if(fullPhotos)result.PropertyDetails=propertyDetails(row);
  return result;
}
export function publicInventoryKey(row) {
  const clean=publicListing(row);
  return clean?Object.fromEntries(inventoryKeyFields.filter(k=>Object.hasOwn(clean,k)).map(k=>[k,clean[k]])):null;
}
function inventoryIndexEntry(row) {
  const {ListingKey,ModificationTimestamp}=row??{};
  // Retain the original timestamp and fractional precision for comparison.
  // Date.parse alone normalizes impossible dates such as February 30.
  if(typeof ListingKey!=='string'||!/^\d{1,40}$/.test(ListingKey)||
     typeof ModificationTimestamp!=='string'||!/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,12})?(?:Z|[+-]\d\d:\d\d)$/.test(ModificationTimestamp)||
     !Number.isFinite(Date.parse(ModificationTimestamp))||
     new Date(ModificationTimestamp.slice(0,10)).toISOString().slice(0,10)!==ModificationTimestamp.slice(0,10)||
     (row.StandardStatus!==undefined&&row.StandardStatus!=='Active')||row.InternetEntireListingDisplayYN===false||
     row.PropertyType==='Reservations Only')throw new Error('Invalid inventory index entry');
  return {ListingKey,ModificationTimestamp};
}
// The scheduled inventory pass collects amenity facts alongside each listing.
// This eliminates the separate provider traversal without publishing raw fields.
export function publicInventoryListing(row) {
  const clean=publicListing(row);
  return clean?{...clean,BIRAmenities:publicAmenityMask(row)}:null;
}
// Carry provider throttling through the refresh worker without exposing response bodies.
export function retrySeconds(value, fallback=30, now=Date.now()) {
  const text=String(value??'').trim();
  const seconds=/^\d+$/.test(text)?Number(text):text?Math.ceil((Date.parse(text)-now)/1000):NaN;
  return Number.isFinite(seconds)&&seconds>0?Math.min(86400,Math.ceil(seconds)):fallback;
}
// Cache only a complete, validated public snapshot. Never cache partial results.
export function createInventoryCache(load, now=Date.now) {
  let cached=null,pending=null,retryAt=0;
  return async()=>{
    if(cached&&now()-cached.savedAt<60000)return cached.data;
    if(pending)return pending;
    if(now()<retryAt)throw Object.assign(new Error('Inventory cooling down'),{retryAfter:Math.max(1,Math.ceil((retryAt-now())/1000))});
    pending=Promise.resolve().then(load).then(data=>{cached={data,savedAt:now()};retryAt=0;return data;}).catch(error=>{retryAt=now()+retrySeconds(error?.retryAfter,30)*1000;throw error;}).finally(()=>{pending=null;});
    return pending;
  };
}
// Keep the producer, stored-copy reader and PROS consumer on the same bounded limit.
// Snapshot responses use native streaming; this is not the buffered Vercel limit.
export const INVENTORY_MAX_BYTES=12000000;

async function fetchProviderPage(url,key,signal,fetcher=fetch) {
  const response=await fetcher(url,{headers:{Authorization:`Bearer ${key}`,Accept:'application/json'},signal,redirect:'error'});
  if(!response.ok){
    await recordProviderFailure(response);
    throw Object.assign(new Error('Listing provider unavailable'),{status:response.status===429?429:502,retryAfter:retrySeconds(response.headers?.get('retry-after'),response.status===429?300:30)});
  }
  return response.json();
}

let bulkIdentity='',readBulkPage;
function bulkProviderPage(endpoint,key,url,signal) {
  signal?.throwIfAborted();
  const identity=sign(endpoint.toString(),key);
  if(identity!==bulkIdentity){
    bulkIdentity=identity;
    readBulkPage=createBulkPageReader({shared:getCache({namespace:'bir-bulk-cooldowns-v1-'+identity,keyHashFunction:value=>value}),report:reason=>console.warn('Inventory page cache',reason)});
  }
  const page=readBulkPage(sign(url.toString(),key),()=>fetchProviderPage(url,key,AbortSignal.timeout(24000)));
  if(!signal)return page;
  // A snapshot traversal owns its deadline. Expiring one waiter must not
  // cancel the same page while the scheduled worker is still using it.
  let abort;
  const cancelled=new Promise((_,reject)=>{
    abort=()=>reject(signal.reason);
    signal.addEventListener('abort',abort,{once:true});
  });
  return Promise.race([page,cancelled]).finally(()=>signal.removeEventListener('abort',abort));
}

export async function buildSnapshot(endpoint,key,fetcher=fetch,readPage) {
  const signal=AbortSignal.timeout(25000), rows=new Map(),seen=new Set();
  let url=buildRequest(endpoint,{mode:'inventory'}),total=null,received=0;
  const startedAt=new Date().toISOString();
  for(let page=0;url&&page<200;page++){
    const address=url.toString();
    if(seen.has(address))throw new Error('Repeated inventory page');
    seen.add(address);
    const data=readPage?await readPage(url,signal):await fetchProviderPage(url,key,signal,fetcher);
    const count=data['@odata.count']===undefined?total:data['@odata.count'];
    if(!Array.isArray(data.value)||!Number.isSafeInteger(count)||count<0||count>20000||(total!==null&&total!==count))throw new Error('Invalid inventory count');
    total=count;received+=data.value.length;
    for(const row of data.value){
      const clean=publicInventoryListing(row);
      if(!clean?.ListingKey||rows.has(clean.ListingKey))throw new Error('Invalid or repeated public listing');
      rows.set(clean.ListingKey,clean);
    }
    url=null;
    if(data['@odata.nextLink']){
      url=new URL(data['@odata.nextLink'],endpoint);
      const base=new URL(endpoint);
      if(!data.value.length||url.origin!==base.origin||url.pathname!==base.pathname||url.username||url.password)throw new Error('Invalid inventory continuation');
    }
  }
  if(url||total===null||received!==total||rows.size!==total)throw new Error('Incomplete inventory');
  const snapshot={results:[...rows.values()],total,complete:true,fetchedAt:startedAt};
  if(Buffer.byteLength(JSON.stringify(snapshot))>INVENTORY_MAX_BYTES)throw new Error('Inventory exceeds safe response size');
  return snapshot;
}
export async function storedSnapshot(fetcher=fetch,now=Date.now,timeoutMs=3500) {
  const response=await fetcher('https://inventory.bircabo.com/',{signal:AbortSignal.timeout(timeoutMs),redirect:'error',headers:{Accept:'application/json'}});
  if(!response.ok)throw new Error(`Stored inventory unavailable (HTTP ${response.status})`);
  const body=await response.text();
  if(Buffer.byteLength(body)>INVENTORY_MAX_BYTES)throw new Error('Stored inventory too large');
  const data=JSON.parse(body),age=now()-Date.parse(data.fetchedAt);
  if(data.complete!==true||!Number.isSafeInteger(data.total)||data.total<0||data.total>20000||!Array.isArray(data.results)||data.results.length!==data.total||!Number.isFinite(age)||age< -60000||age>=3600000)throw new Error('Stored inventory invalid or expired');
  const keys=new Set();
  const results=data.results.map(row=>{
    const clean=publicListing(row,false,true);
    if(!clean?.ListingKey||keys.has(clean.ListingKey))throw new Error('Stored inventory invalid');
    keys.add(clean.ListingKey);return clean;
  });
  const eligible=results.filter(row=>row.PropertyType!=='Reservations Only');
  return {results:eligible,total:eligible.length,complete:true,fetchedAt:data.fetchedAt};
}
// Reuse a validated copy during brief storage interruptions, with its original timestamp and a hard one-hour maximum. Concurrent visitors share the same work.
export function createVisitorInventory(loadStored,loadProvider,now=Date.now,report=()=>{}) {
  let cached=null,pending=null,retryAt=0;
  const age=data=>now()-Date.parse(data?.fetchedAt);
  const usable=data=>Number.isFinite(age(data))&&age(data)>=-60000&&age(data)<3600000;
  return async()=>{
    if(cached&&usable(cached.data)&&age(cached.data)<120000)return {...cached,source:'memory'};
    if(pending)return pending;
    if(now()<retryAt){
      if(cached&&usable(cached.data))return {...cached,source:'memory'};
      throw new Error('Inventory cooling down');
    }
    pending=(async()=>{
      try{
        const data=await loadStored();
        if(!usable(data))throw new Error('Stored inventory expired');
        return cached={data,source:'stored'};
      }catch(error){
        report(error);
        if(cached&&usable(cached.data)){retryAt=now()+15000;return {...cached,source:'memory'};}
        const data=await loadProvider();
        if(!usable(data))throw new Error('Inventory expired');
        return cached={data,source:'provider'};
      }
    })().catch(error=>{retryAt=now()+30000;throw error;}).finally(()=>{pending=null;});
    return pending;
  };
}
export function snapshotCacheHeaders(data,refresh,now=Date.now){
  const age=Math.max(0,Math.ceil((now()-Date.parse(data.fetchedAt))/1000));
  if(!Number.isFinite(age)||age>=3600)throw new Error('Inventory expired');
  if(refresh||age>=300)return {'Cache-Control':'no-store','Vercel-CDN-Cache-Control':'no-store'};
  const fresh=Math.max(0,120-age),stale=300-age-fresh;
  return {'Cache-Control':'public, max-age=0, must-revalidate','Vercel-CDN-Cache-Control':`public, s-maxage=${fresh}, stale-while-revalidate=${stale}`};
}
// Serialize the complete validated copy before sending headers. The JSON contract
// stays unchanged, but native writes avoid the platform's buffered response cap.
// A client never receives partial inventory marked as a successful JSON response.
export async function streamSnapshot(res,data) {
  const body=Buffer.from(JSON.stringify(data));
  if(body.length>INVENTORY_MAX_BYTES)throw new Error('Inventory exceeds safe response size');
  if(res.destroyed||res.writableEnded)return false;
  return new Promise((resolve,reject)=>{
    let offset=0,settled=false;
    const cleanup=()=>{
      res.removeListener('drain',pump);res.removeListener('finish',finished);
      res.removeListener('close',closed);res.removeListener('error',failed);
    };
    const settle=(ok,error)=>{if(settled)return;settled=true;cleanup();if(error)reject(error);else resolve(ok);};
    const finished=()=>settle(true);
    const closed=()=>settle(false);
    const failed=error=>settle(false,error);
    const pump=()=>{
      if(settled)return;
      if(res.destroyed||res.writableEnded)return closed();
      try{
        while(offset<body.length){
          const end=Math.min(offset+65536,body.length),chunk=body.subarray(offset,end);offset=end;
          const ready=res.write(chunk);if(settled)return;
          if(!ready){res.once('drain',pump);return;}
        }
        res.end();
      }catch(error){failed(error);}
    };
    res.once('finish',finished);res.once('close',closed);res.once('error',failed);
    try{
      res.status(200);res.setHeader('Content-Type','application/json; charset=utf-8');
      res.flushHeaders?.();pump();
    }catch(error){failed(error);}
  });
}
let snapshotIdentity='',getSnapshot,getVisitorInventory;
let listingIdentity='',readListings;
export default async function handler(req,res) {
  res.setHeader('Cache-Control','no-store');
  if(req.method==='OPTIONS'){res.setHeader('Allow','GET, POST, OPTIONS');return res.status(204).end();}
  if(req.method==='POST')return handleInquiry(req,res);
  if(req.method!=='GET'){res.setHeader('Allow','GET, POST');return res.status(405).json({error:'Method not allowed'});}
  if(req.query.mode==='email-check'){
    if(process.env.VERCEL_ENV!=='preview')return res.status(404).json({error:'Not found'});
    let transport;
    try{transport=await mailTransport();await transport.verify();return res.status(200).json({status:'connected',message:'The email server accepted the configured login. No message was sent.'});}
    catch(error){return res.status(200).json({status:mailErrorCode(error),message:'The email connection check failed. No message was sent.'});}
    finally{transport?.close();}
  }
  const key=process.env.FLEXMLS_API_KEY, base=process.env.FLEXMLS_BASE_URL;
  if(!key||!base)return res.status(503).json({error:'The preview listing connection is not configured.'});
  if(req.query.mode==='snapshot'){
    try{
      const endpoint=new URL(`${base.replace(/\/$/,'')}/Property`);
      if(endpoint.protocol!=='https:')throw new Error('Invalid endpoint');
      const identity=sign(endpoint.toString(),key);
      if(identity!==snapshotIdentity){
        snapshotIdentity=identity;getSnapshot=createInventoryCache(()=>buildSnapshot(endpoint,key,fetch,(url,signal)=>bulkProviderPage(endpoint,key,url,signal)));
        getVisitorInventory=createVisitorInventory(()=>storedSnapshot(),async()=>{throw Object.assign(new Error('Waiting for scheduled inventory refresh'),{retryAfter:30});},Date.now,error=>{
          // Only known categories are logged; never provider URLs or credentials.
          const reason=error?.name==='TimeoutError'?'storage-timeout':/HTTP 503/.test(error?.message)?'storage-no-current-copy':/expired/.test(error?.message)?'storage-expired':'storage-read-failed';
          console.warn('Inventory stored-copy fallback',reason);
        });
      }
      // Refresh jobs read the provider; visitors normally read the persistent copy.
      // Keep its original checked timestamp, even when the file was copied later.
      const refresh=req.query.source==='refresh';
      const {data,source}=refresh?{data:await getSnapshot(),source:'provider'}:await getVisitorInventory();
      for(const [name,value] of Object.entries(snapshotCacheHeaders(data,refresh)))res.setHeader(name,value);
      res.setHeader('X-BIR-Inventory-Source',source);
      return await streamSnapshot(res,data);
    }catch(error){
      console.error('Inventory refresh failed',error?.name,error?.message);
      // After streaming starts, terminate a broken transfer. Never append a second
      // JSON document or report a partial transfer as a complete inventory.
      if(res.headersSent||res.destroyed||res.writableEnded){if(!res.destroyed)res.destroy();return;}
      res.setHeader('Cache-Control','no-store');res.setHeader('Vercel-CDN-Cache-Control','no-store');
      res.setHeader('Retry-After',String(retrySeconds(error?.retryAfter,30)));
      return res.status(503).json({error:'Property search is temporarily unavailable. Please use the standard FLEX search.',diagnostic:process.env.VERCEL_ENV==='preview'?error?.message:undefined});
    }
  }
  let endpoint,url,index,cursorKey;
  try {
    endpoint=new URL(`${base.replace(/\/$/,'')}/Property`);
    if(endpoint.protocol!=='https:')throw new Error('Invalid endpoint');
    index=isInventoryIndex(req.query);
    // Index continuations may never cross into gallery, inventory or detail modes.
    cursorKey=index?sign('inventory-index:v1',key):key;
    if(req.query.cursor)url=decodeCursor(req.query.cursor,cursorKey,endpoint);
    else url=buildRequest(endpoint,req.query);
  } catch {return res.status(400).json({error:'This inventory request has expired or is invalid. Reload to start again.'});}
  const bulk=index||Boolean(req.query.cursor)||req.query.mode==='inventory'||req.query.mode==='inventory-keys';
  const loadPage=async({timeoutMs=24000}={})=>{
    const data=bulk?await bulkProviderPage(endpoint,key,url):await fetchProviderPage(url,key,AbortSignal.timeout(timeoutMs));
    if(!Array.isArray(data.value))throw new Error('Invalid provider response');
    if(index&&(data.value.length>1000||data['@odata.nextLink']!=null&&
       (typeof data['@odata.nextLink']!=='string'||!data['@odata.nextLink'].trim()||!data.value.length)))throw new Error('Invalid index page');
    if(req.query.mode==='gallery'&&data.value.some(row=>row['Media@odata.nextLink']))throw new Error('Incomplete photo gallery');
    let next=null;
    if(data['@odata.nextLink']){
      const nextURL=new URL(data['@odata.nextLink'],endpoint);
      if(nextURL.origin!==endpoint.origin||nextURL.pathname!==endpoint.pathname||nextURL.username||nextURL.password)throw new Error('Invalid provider continuation');
      next=encodeCursor(nextURL.toString(),cursorKey);
    }
    const total=Number(data['@odata.count']);
    const results=index?data.value.map(inventoryIndexEntry):data.value.map(row=>req.query.mode==='inventory-keys'?publicInventoryKey(row):req.query.mode==='inventory'?publicInventoryListing(row):publicListing(row,req.query.mode==='gallery')).filter(Boolean);
    return {results,received:data.value.length,total:Number.isSafeInteger(total)&&total>=0?total:null,next,fetchedAt:new Date().toISOString()};
  };
  try {
    let data;
    // Initial listings and complete galleries need the same protection as
    // keyed details. The provider URL separates their response shapes, while
    // one reader shares the queue and cooldown across all three read types.
    // Bulk reads share only a currently running request for the same URL.
    if(!bulk){
      const identity=sign(endpoint.toString(),key);
      if(identity!==listingIdentity){
        listingIdentity=identity;
        readListings=createListingReadCache({shared:getCache({namespace:'bir-public-details-v1-'+identity,keyHashFunction:value=>value}),report:reason=>console.warn('Listing data cache',reason)});
      }
      const result=await readListings(sign(url.toString(),key),loadPage);
      data=result.data;
      res.setHeader('X-BIR-Listing-Source',result.source);
    } else data=await loadPage();
    if(!bulk){
      const remaining=Math.max(0,60-Math.ceil((Date.now()-Date.parse(data.fetchedAt))/1000));
      if(remaining>0){
        const fresh=Math.min(30,remaining);
        res.setHeader('Cache-Control','public, max-age=0, must-revalidate');
        res.setHeader('Vercel-CDN-Cache-Control',`public, s-maxage=${fresh}, stale-while-revalidate=${remaining-fresh}`);
      }
    }
    return res.status(200).json(data);
  } catch(error){
    if(error?.providerCooldownActive)res.setHeader('X-BIR-Provider-Cooldown','active');
    if(error?.retryAfter)res.setHeader('Retry-After',String(error.retryAfter));
    return res.status([429,502,503].includes(error?.status)?error.status:502).json({error:'The listing provider did not finish this page. Reload to retry; partial inventory is not shown as complete.'});
  }
}

export function inquiryMessage(body,from){
  if(!body||typeof body!=='object'||Array.isArray(body))throw new Error('Invalid form');
  const limits={name:100,email:254,phone:50,message:3000,listingId:40,address:300};
  const values={};
  for(const [field,max] of Object.entries(limits)){
    const value=body[field]??'';
    if(typeof value!=='string'||value.length>max)throw new Error('Please shorten the form fields.');
    values[field]=value.trim();
  }
  if(!values.name||!values.message||!/^\S+@[^\s@]+\.[^\s@]+$/.test(values.email)||/[\r\n]/.test(values.email)||(values.listingId?!/^\d{2}-\d{1,10}$/.test(values.listingId):!['bircabo.com','cabo-homes.com','cabo-condos.com','cabo-land.com','caborealestatepros.com'].includes(String(body.sourceSite||'').replace(/^www\./,''))))throw new Error('Please provide your name, a valid email, and a question.');
  if(!values.listingId){const source=String(body.sourceSite).replace(/^www\./,'');return {from,to:'don@bircabo.com',replyTo:values.email,subject:`BIR website inquiry - ${source}`,text:`New website inquiry\n\nSource: ${source}\nName: ${values.name}\nEmail: ${values.email}\nPhone (optional): ${values.phone||'Not provided'}\nProperty/MLS: ${values.address||'Not specified'}\n\n${values.message}`};}
  return {from,to:'don@bircabo.com',replyTo:values.email,subject:`BIR property inquiry - MLS ${values.listingId}`,text:`New property inquiry from the BIR search preview\n\nName: ${values.name}\nEmail: ${values.email}\nPhone: ${values.phone||'Not provided'}\nMLS: ${values.listingId}\nProperty: ${values.address}\n\n${values.message}\n\nProperty reference supplied by the visitor; confirm current availability in FLEX.`};
}
async function mailTransport(){return createWebsiteMailTransport();}
export function mailErrorCode(error){
  return ['EAUTH','ECONNECTION','ETIMEDOUT','ESOCKET','EDNS','EENVELOPE','EMESSAGE','ERR_MODULE_NOT_FOUND'].includes(error?.code)?error.code:'EMAIL_SERVICE_ERROR';
}
async function deliverInquiry(message){
  const transport=await mailTransport();
  try {const result=await transport.sendMail(message);if(!result.accepted?.some(address=>String(address).toLowerCase()==='don@bircabo.com'))throw new Error('Not accepted');}
  finally {transport.close();}
}
// Preview-only abuse protection. A shared rate limiter is required before public launch.
const inquiryLimits=new Map();
export async function handleInquiry(req,res,send=deliverInquiry){
  let origin;
  try{origin=new URL(req.headers.origin);}catch{return res.status(403).json({error:'Please send your inquiry from the website.'});}
  if(origin.protocol!=='https:'||!(origin.host===req.headers.host||['cabo-homes.com','www.cabo-homes.com','cabo-condos.com','www.cabo-condos.com','cabo-land.com','www.cabo-land.com','caborealestatepros.com','www.caborealestatepros.com'].includes(origin.host)))return res.status(403).json({error:'Please send your inquiry from the website.'});
  if(!String(req.headers['content-type']||'').startsWith('application/json'))return res.status(415).json({error:'Invalid form format.'});
  if(Number(req.headers['content-length']||0)>16000)return res.status(413).json({error:'Please shorten your question.'});
  if(req.body?.website)return res.status(400).json({error:'Please reload the form and try again.'});
  if(!websiteMailReady())return res.status(503).json({error:'Online inquiries are not configured yet. Please use the email or call link below.'});
  let message;
  try{message=inquiryMessage(req.body,websiteMailSender());}catch(error){return res.status(400).json({error:error.message});}
  const now=Date.now(),ip=String(req.headers['x-forwarded-for']||'unknown').split(',')[0];
  for(const [id,value] of inquiryLimits)if(value.expires<now)inquiryLimits.delete(id);
  const bucket=inquiryLimits.get(ip)||{count:0,expires:now+600000};
  if(bucket.count>=5||inquiryLimits.size>1000)return res.status(429).json({error:'Too many attempts. Please wait a few minutes or use the email link.'});
  bucket.count++;inquiryLimits.set(ip,bucket);
  try{await send(message);return res.status(200).json({success:true});}
  catch(error){console.error('Preview inquiry failed:',mailErrorCode(error));return res.status(502).json({error:'We could not confirm your inquiry was sent. Please contact Don using the email or call link below.'});}
}
