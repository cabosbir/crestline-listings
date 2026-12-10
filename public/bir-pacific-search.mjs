import {amenityLinkHash} from './bir-amenity-ui.mjs';
import {defaults as baseDefaults, changeLocation as baseChangeLocation, locationOptions as baseLocationOptions, filterListings as baseFilterListings, searchEntryFilters as baseEntryFilters} from './bir-pilot-search.mjs';
export {locationFields, coordinates, convertSizeUnits, HOMES_CONDOS_LAND} from './bir-pilot-search.mjs';

export const PACIFIC_SEARCH_PATH='/cerritos-pescadero-todos-santos-mls-search.html';
export const TODOS_SANTOS_GROUP='Todos Santos + Todos Santos North';
export const PACIFIC_COMMUNITIES=Object.freeze(['Pescadero/Cerritos','Todos Santos','Todos Santos North']);
const communities=new Set(PACIFIC_COMMUNITIES);
export const defaults=baseDefaults;

// Keep the complete statewide inventory in the app for Saved & Compare. Apply
// this scope only to search matches and filter choices, never to saved records.
export function regionalRows(rows){
 return rows.filter(p=>communities.has(p.Address_co_Community2)&&p.PropertyType!=='Reservations Only'&&p.StandardStatus==='Active'&&p.InternetEntireListingDisplayYN!==false);
}
export function filterListings(rows,filters){
 const f={...filters,City:'',MLSAreaMajor:''};
 let eligible=regionalRows(rows);
 if(f.Address_co_Community2===TODOS_SANTOS_GROUP){
  eligible=eligible.filter(p=>['Todos Santos','Todos Santos North'].includes(p.Address_co_Community2));
  f.Address_co_Community2='';
 }
 return baseFilterListings(eligible,f);
}
export function changeLocation(filters,field,value){
 return {...baseChangeLocation(filters,field,value),City:'',MLSAreaMajor:''};
}
export function locationOptions(rows,filters,field){
 const eligible=regionalRows(rows),f={...filters,City:'',MLSAreaMajor:''};
 if(field==='Address_co_Community2'){
  const existing=new Set(eligible.map(p=>p.Address_co_Community2));
  return ['Pescadero/Cerritos',TODOS_SANTOS_GROUP,'Todos Santos','Todos Santos North'].filter(value=>value===TODOS_SANTOS_GROUP?[...existing].some(v=>v.startsWith('Todos Santos')):existing.has(value));
 }
 if(f.Address_co_Community2===TODOS_SANTOS_GROUP){
  return baseLocationOptions(eligible.filter(p=>['Todos Santos','Todos Santos North'].includes(p.Address_co_Community2)),{...f,Address_co_Community2:''},field);
 }
 return baseLocationOptions(eligible,f,field);
}
export function searchEntryFilters(query={}){
 const base=baseEntryFilters(query);
 const types={commercial:'Commercial',fractional:'Fractional',multifamily:'MultiFamily'};
 const f={...base,City:'',MLSAreaMajor:'',Address_co_Community2:communities.has(query.community)||query.community===TODOS_SANTOS_GROUP?query.community:''};
 if(Object.hasOwn(types,String(query.type||'').toLowerCase()))f.PropertyType=types[String(query.type).toLowerCase()];
 else if(!f.PropertyType&&typeof query.type==='string'&&query.type.length<=80)f.PropertyType=query.type;
 if(typeof query.q==='string'&&query.q.length<=1000)f.query=query.q;
 if(typeof query.subdivision==='string'&&query.subdivision.length<=150)f.SubdivisionName=query.subdivision;
 for(const key of ['minPrice','maxPrice','beds','baths','minLot','maxLot','minTotal','maxTotal','minAC','maxAC'])if(typeof query[key]==='string'&&/^\d+(?:\.\d+)?$/.test(query[key])&&Number.isFinite(Number(query[key])))f[key]=query[key];
 if(query.areaUnit==='m2')f.areaUnit='m2';
 if(typeof query.view==='string'&&query.view.length<=200)f.view=query.view;
 if(typeof query.construction==='string'&&query.construction.length<=100)f.construction=query.construction;
 if(query.financing==='1')f.financing=true;
 return f;
}
export function validSnapshot(data,now=Date.now()){
 const age=now-Date.parse(data?.fetchedAt);
 if(data?.complete!==true||!Array.isArray(data.results)||!Number.isSafeInteger(data.total)||data.total!==data.results.length||new Set(data.results.map(p=>p.ListingKey)).size!==data.total||data.results.some(p=>!p.ListingKey)||!Number.isFinite(age)||age< -60000||age>=3600000)throw Error('Current complete inventory unavailable');
 return data;
}
export function regionalPageRows(data,query={},now=Date.now()){
 validSnapshot(data,now);
 return filterListings(data.results,searchEntryFilters(query)).sort((a,b)=>String(b.ModificationTimestamp||'').localeCompare(String(a.ModificationTimestamp||''))||String(a.ListingKey).localeCompare(String(b.ListingKey)));
}
export function requestedPage(query={}){
 const value=query.page;
 return typeof value==='string'&&/^[1-9]\d{0,5}$/.test(value)?Number(value):1;
}
export function regionalPageLink(query={},page=1){
 const fields=['type','community','subdivision','mls','q','minPrice','maxPrice','beds','baths','minLot','maxLot','minTotal','maxTotal','minAC','maxAC','areaUnit','view','construction','financing'];
 const params=new URLSearchParams();
 for(const key of fields)if(typeof query[key]==='string'&&query[key].length<=1000&&query[key])params.set(key,query[key]);
 if(page>1)params.set('page',String(page));
 return PACIFIC_SEARCH_PATH+(params.size?'?'+params.toString():'');
}
export function regionalFilterLink(filters){
 const query={type:filters.PropertyType==='Homes, condos & land'?'homes-condos-land':filters.PropertyType,community:filters.Address_co_Community2,subdivision:filters.SubdivisionName,q:filters.query};
 for(const key of ['minPrice','maxPrice','beds','baths','minLot','maxLot','minTotal','maxTotal','minAC','maxAC','areaUnit','view','construction'])if(filters[key]!==undefined)query[key]=String(filters[key]);
 if(filters.financing)query.financing='1';
 if(query.areaUnit==='ft2')delete query.areaUnit;
 return regionalPageLink(query)+amenityLinkHash(filters);
}

