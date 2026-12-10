// Temporary preview-only capacity test. Remove this route before production.
import {publicListing,storedSnapshot,streamSnapshot} from './search-pilot.js';

export function createCapacityProbeSnapshot(now=Date.now) {
  const results=Array.from({length:10000},(_,i)=>publicListing({
    ListingKey:String(900000000000+i),ListingId:'CAPACITY-TEST-'+i,
    UnparsedAddress:'Synthetic capacity test only — not a real listing. ',
    City:'Capacity test only',PropertyType:'Condos',StandardStatus:'Active',
    InternetEntireListingDisplayYN:true,ListPrice:500000,BedroomsTotal:2
  }));
  const data={results,total:results.length,complete:true,fetchedAt:new Date(now()).toISOString()};
  const padding=8400000-Buffer.byteLength(JSON.stringify(data));
  if(padding<0)throw new Error('Probe fixture exceeds its fixed size');
  const each=Math.floor(padding/results.length),extra=padding%results.length;
  for(let i=0;i<results.length;i++)results[i].UnparsedAddress+='x'.repeat(each+(i<extra?1:0));
  return data;
}

export default async function handler(req,res) {
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Vercel-CDN-Cache-Control','no-store');
  res.setHeader('X-Robots-Tag','noindex, nofollow, noarchive');
  if(process.env.VERCEL_ENV!=='preview')return res.status(404).json({error:'Not found'});
  if(req.method!=='GET'){res.setHeader('Allow','GET');return res.status(405).json({error:'Method not allowed'});}
  try{
    const body=JSON.stringify(createCapacityProbeSnapshot());
    // Exercise the exact production parser, public-field projection and complete
    // inventory validation before using the exact production streaming helper.
    // No network, provider request, cache write or real listing is involved.
    const data=await storedSnapshot(async()=>({ok:true,text:async()=>body}));
    res.setHeader('X-BIR-Inventory-Probe','synthetic-preview-only');
    res.setHeader('X-BIR-Inventory-Bytes',String(Buffer.byteLength(JSON.stringify(data))));
    return await streamSnapshot(res,data);
  }catch{
    if(res.headersSent||res.destroyed||res.writableEnded){if(!res.destroyed)res.destroy();return;}
    return res.status(503).json({error:'Preview capacity test failed'});
  }
}

