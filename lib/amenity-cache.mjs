import {AMENITY_MAX_AGE_MS,validateAmenityCatalog} from '../public/bir-amenities.mjs';
import {amenityRetrySeconds} from './amenity-catalog.mjs';
const FRESH_MS=5*60*1000;
// Retain the original timestamp for at most an hour; refresh after five minutes.
// Pending callers share one refresh. A rejected refresh is never cached as data.
export function createAmenityCatalogCache({load,shared,now=Date.now,report=()=>{}}={}){
  let memory=null,pending=null,retryAt=0;
  const valid=data=>{try{return validateAmenityCatalog(data,now());}catch{return null;}};
  const age=data=>now()-Date.parse(data.fetchedAt);
  const fresh=data=>data&&age(data)<FRESH_MS;
  const save=async(name,value,ttl)=>{try{await shared?.set(name,value,{ttl});}catch{report('cache-write-unavailable');}};
  const lookup=async()=>{
    memory=valid(memory);
    if(fresh(memory))return memory;
    try{
      const stored=valid(await shared?.get('catalog'));
      if(stored&&(!memory||Date.parse(stored.fetchedAt)>Date.parse(memory.fetchedAt)))memory=stored;
    }catch{report('cache-read-unavailable');}
    return memory;
  };
  return function read(){
    if(pending)return pending.then(result=>({...result,source:result.source==='stale'?'stale':'coalesced'}));
    const operation=(async()=>{
      let data=await lookup();
      if(fresh(data))return {data,source:'cache'};
      try{
        const sharedRetry=await shared?.get('cooldown');
        if(Number.isFinite(sharedRetry)&&sharedRetry<=now()+86400000)retryAt=Math.max(retryAt,sharedRetry);
      }catch{report('cache-read-unavailable');}
      if(now()<retryAt){
        if(data)return {data,source:'stale'};
        throw Object.assign(new Error('Amenity provider cooling down'),{status:503,retryAfter:Math.max(1,Math.ceil((retryAt-now())/1000))});
      }
      try{
        const loaded=validateAmenityCatalog(await load(),now());
        // An upstream loader must not report an old catalog as a new refresh.
        if(!fresh(loaded))throw new Error('Amenity refresh is not current');
        memory=loaded;retryAt=0;
        await save('catalog',loaded,Math.max(1,Math.ceil((AMENITY_MAX_AGE_MS-Math.max(0,age(loaded)))/1000)));
        return {data:loaded,source:'provider'};
      }catch(error){
        const retryAfter=amenityRetrySeconds(error?.retryAfter,error?.status===429?300:30,now());
        retryAt=now()+retryAfter*1000;
        await save('cooldown',retryAt,retryAfter);
        report(error?.status===429?'provider-rate-limited':'provider-unavailable');
        // A racing instance may have completed while this request failed.
        data=await lookup();
        if(data)return {data,source:fresh(data)?'cache':'stale'};
        throw Object.assign(new Error('Amenity catalog unavailable'),{status:error?.status===429?429:503,retryAfter});
      }
    })();
    pending=operation;
    operation.finally(()=>{if(pending===operation)pending=null;}).catch(()=>{});
    return operation;
  };
}
