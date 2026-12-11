import {AMENITY_SCHEMA_VERSION,validateAmenityCatalog} from '../public/bir-amenities.mjs';

// A reader only: the single scheduled inventory worker owns provider refreshes.
// Preserve the producer timestamp and reject old snapshots without amenity masks.
export function amenityCatalogFromInventory(snapshot,now=Date.now()){
  if(snapshot?.complete!==true||!Array.isArray(snapshot.results)||snapshot.results.length!==snapshot.total)
    throw new Error('Incomplete stored inventory');
  const entries=snapshot.results.map(row=>{
    if(row?.StandardStatus!=='Active'||row.InternetEntireListingDisplayYN===false||row.PropertyType==='Reservations Only'||
      !Number.isInteger(row.BIRAmenities)||row.BIRAmenities<0||row.BIRAmenities>15)
      throw new Error('Stored inventory has no verified amenity data');
    return [row.ListingKey,row.BIRAmenities];
  });
  return validateAmenityCatalog({schemaVersion:AMENITY_SCHEMA_VERSION,fetchedAt:snapshot.fetchedAt,total:snapshot.total,complete:true,entries},now);
}

export function createStoredAmenityHandler({loadSnapshot,now=Date.now}={}){
  let cached=null,pending=null,checkedAt=0,retryAt=0;
  const valid=()=>{try{return validateAmenityCatalog(cached,now());}catch{return null;}};
  const read=async()=>{
    const saved=valid();
    if(saved&&now()-checkedAt<60000)return {data:saved,source:'memory'};
    if(pending)return pending;
    if(now()<retryAt){if(saved)return {data:saved,source:'stale'};throw new Error('Stored inventory unavailable');}
    pending=(async()=>{
      try{
        const data=amenityCatalogFromInventory(await loadSnapshot(),now());
        cached=data;checkedAt=now();retryAt=0;
        return {data,source:'stored-inventory'};
      }catch(error){
        retryAt=now()+30000;
        const fallback=valid();
        if(fallback)return {data:fallback,source:'stale'};
        throw error;
      }
    })().finally(()=>{pending=null;});
    return pending;
  };
  return async function handler(req,res){
    res.setHeader('Cache-Control','no-store');
    if(req.method==='OPTIONS'){res.setHeader('Allow','GET, OPTIONS');return res.status(204).end();}
    if(req.method!=='GET'){res.setHeader('Allow','GET, OPTIONS');return res.status(405).json({error:'Method not allowed'});}
    try{
      const {data,source}=await read();
      const remaining=Math.max(0,300-Math.ceil((now()-Date.parse(data.fetchedAt))/1000));
      if(remaining>0&&source!=='stale'){
        res.setHeader('Cache-Control','public, max-age=0, must-revalidate');
        res.setHeader('Vercel-CDN-Cache-Control',`public, s-maxage=${Math.min(60,remaining)}`);
      }
      res.setHeader('X-BIR-Amenity-Source',source);
      return res.status(200).json(data);
    }catch{
      res.setHeader('Retry-After','30');
      return res.status(503).json({error:'Amenity filters are temporarily unavailable. Please retry shortly.'});
    }
  };
}