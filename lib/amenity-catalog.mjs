import {AMENITY_SCHEMA_VERSION,AMENITY_MAX_BYTES,AMENITY_MAX_LISTINGS,validateAmenityCatalog} from '../public/bir-amenities.mjs';

export const amenityFields=Object.freeze([
  'ListingKey','StandardStatus','InternetEntireListingDisplayYN','PropertyType',
  'Unit_sp_Details_co_Pet_sp_Friendly','Common_sp_Amenities_co_Common_sp_Amenities',
  'Amenities_co_Amenities','InteriorFeatures','ExteriorFeatures'
]);
const normalize=value=>typeof value==='string'?value.trim().replace(/\s+/g,' ').toLowerCase():'';
const members=value=>new Set(Array.isArray(value)?value.filter(v=>typeof v==='string').map(normalize):[]);
export function publicAmenityMask(row){
  const common=members(row?.Common_sp_Amenities_co_Common_sp_Amenities);
  const amenities=members(row?.Amenities_co_Amenities);
  const inside=members(row?.InteriorFeatures),outside=members(row?.ExteriorFeatures);
  let mask=normalize(row?.Unit_sp_Details_co_Pet_sp_Friendly)==='yes'?1:0;
  if(common.has('gym')||common.has('gym- gimnasio')||inside.has('gym'))mask|=2;
  if(common.has('tennis court')||outside.has('tennis court')||outside.has('tennis court2'))mask|=4;
  if(common.has('pickle ball court')||common.has('pickleball court')||amenities.has('pickleball court'))mask|=8;
  return mask;
}
export function buildAmenityRequest(endpoint){
  const url=new URL(endpoint);
  if(url.protocol!=='https:'||url.username||url.password)throw new Error('Invalid amenity endpoint');
  url.search='';
  url.searchParams.set('$filter',"StandardStatus eq 'Active' and InternetEntireListingDisplayYN ne false and PropertyType ne 'Reservations Only'");
  url.searchParams.set('$select',amenityFields.join(','));
  url.searchParams.set('$top','1000');url.searchParams.set('$count','true');url.searchParams.set('$orderby','ListingKey asc');
  return url;
}
export function amenityRetrySeconds(value,fallback=30,now=Date.now()){
  const text=String(value??'').trim();
  const seconds=/^\d+$/.test(text)?Number(text):text?Math.ceil((Date.parse(text)-now)/1000):NaN;
  return Number.isFinite(seconds)&&seconds>0?Math.min(86400,Math.ceil(seconds)):fallback;
}
function publicRow(row){
  return row&&typeof row==='object'&&!Array.isArray(row)&&
    row.StandardStatus==='Active'&&row.InternetEntireListingDisplayYN!==false&&
    (row.InternetEntireListingDisplayYN==null||typeof row.InternetEntireListingDisplayYN==='boolean')&&
    typeof row.PropertyType==='string'&&normalize(row.PropertyType)!==''&&normalize(row.PropertyType)!=='reservations only'&&
    typeof row.ListingKey==='string'&&/^\d{1,40}$/.test(row.ListingKey);
}
export async function buildAmenitySnapshot(endpoint,key,fetcher=fetch,now=Date.now){
  const base=new URL(endpoint),signal=AbortSignal.timeout(25000),entries=new Map(),seen=new Set();
  const fetchedAt=new Date(now()).toISOString();
  let url=buildAmenityRequest(endpoint),total=null,received=0;
  for(let page=0;url&&page<200;page++){
    if(seen.has(url.href))throw new Error('Repeated amenity page');
    seen.add(url.href);
    const response=await fetcher(url,{headers:{Authorization:`Bearer ${key}`,Accept:'application/json'},signal,redirect:'error'});
    if(!response.ok)throw Object.assign(new Error('Amenity provider unavailable'),{
      status:response.status===429?429:502,
      retryAfter:amenityRetrySeconds(response.headers?.get('retry-after'),response.status===429?300:30,now())
    });
    const data=await response.json(),count=data?.['@odata.count']===undefined?total:data['@odata.count'];
    if(!Array.isArray(data?.value)||!Number.isSafeInteger(count)||count<0||count>AMENITY_MAX_LISTINGS||(total!==null&&total!==count))
      throw new Error('Invalid amenity count');
    total=count;received+=data.value.length;
    if(received>total)throw new Error('Invalid amenity total');
    for(const row of data.value){
      if(!publicRow(row)||entries.has(row.ListingKey))throw new Error('Invalid or repeated public amenity listing');
      entries.set(row.ListingKey,publicAmenityMask(row));
    }
    url=null;
    const next=data['@odata.nextLink'];
    if(next!==undefined&&next!==null&&next!==''){
      if(typeof next!=='string'||!data.value.length)throw new Error('Invalid amenity continuation');
      url=new URL(next,base);
      if(url.origin!==base.origin||url.pathname!==base.pathname||url.username||url.password)
        throw new Error('Invalid amenity continuation');
    }
  }
  if(url||total===null||received!==total||entries.size!==total)throw new Error('Incomplete amenity catalog');
  const snapshot={schemaVersion:AMENITY_SCHEMA_VERSION,fetchedAt,total,complete:true,entries:[...entries]};
  if(Buffer.byteLength(JSON.stringify(snapshot))>AMENITY_MAX_BYTES)throw new Error('Amenity catalog exceeds response limit');
  return validateAmenityCatalog(snapshot,now());
}
