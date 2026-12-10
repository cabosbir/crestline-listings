import {createHmac} from 'node:crypto';

import {buildAmenitySnapshot,amenityRetrySeconds} from './amenity-catalog.mjs';
import {createAmenityCatalogCache} from './amenity-cache.mjs';
import {validateAmenityCatalog} from '../public/bir-amenities.mjs';

export function createAmenityHandler({env=process.env,fetcher=fetch,now=Date.now,sharedFactory=()=>undefined}={}){
  let identity='',read;
  return async function handler(req,res){
    res.setHeader('Cache-Control','no-store');
    if(req.method==='OPTIONS'){res.setHeader('Allow','GET, OPTIONS');return res.status(204).end();}
    if(req.method!=='GET'){res.setHeader('Allow','GET, OPTIONS');return res.status(405).json({error:'Method not allowed'});}
    const key=env.FLEXMLS_API_KEY,base=env.FLEXMLS_BASE_URL;
    if(!key||!base)return res.status(503).json({error:'Amenity filters are temporarily unavailable.'});
    try{
      const endpoint=new URL(`${base.replace(/\/$/,'')}/Property`);
      if(endpoint.protocol!=='https:'||endpoint.username||endpoint.password)throw new Error('Invalid endpoint');
      const nextIdentity=createHmac('sha256',key).update(endpoint.href).digest('hex');
      if(nextIdentity!==identity){
        let shared;
        try{shared=sharedFactory({namespace:'bir-public-amenities-v1-'+nextIdentity,keyHashFunction:value=>value});}catch{}
        read=createAmenityCatalogCache({shared,now,load:()=>buildAmenitySnapshot(endpoint,key,fetcher,now)});
        identity=nextIdentity;
      }
      const result=await read(),data=validateAmenityCatalog(result.data,now());
      const remaining=Math.max(0,300-Math.ceil((now()-Date.parse(data.fetchedAt))/1000));
      if(remaining>0){
        res.setHeader('Cache-Control','public, max-age=0, must-revalidate');
        res.setHeader('Vercel-CDN-Cache-Control',`public, s-maxage=${Math.min(300,remaining)}`);
      }
      res.setHeader('X-BIR-Amenity-Source',result.source);
      return res.status(200).json(data);
    }catch(error){
      res.setHeader('Retry-After',String(amenityRetrySeconds(error?.retryAfter,30,now())));
      return res.status(error?.status===429?429:503).json({error:'Amenity filters are temporarily unavailable. Please retry shortly.'});
    }
  };
}


