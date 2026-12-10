import {amenityDefinitions,validateAmenityCatalog} from './bir-amenities.mjs';
export function selectedAmenities(filters={}){return amenityDefinitions.some(({key})=>filters[key]==='yes');}
export function amenityEntryFilters(hash=''){
 const params=new URLSearchParams(hash.replace(/^#/,''));
 return Object.fromEntries(amenityDefinitions.filter(({key})=>params.get(key)==='yes').map(({key})=>[key,'yes']));
}
export function amenityLinkHash(filters={}){
 const params=new URLSearchParams();
 for(const {key}of amenityDefinitions)if(filters[key]==='yes')params.set(key,'yes');
 return params.size?'#'+params.toString():'';
}
export function mountAmenityFilters(after,{onReady,onError}={}){
 const group=document.createElement('fieldset');group.className='bir-amenity-filters';
 group.style.cssText='margin:18px 0 10px;padding:0;border:0;min-width:0';
 const legend=document.createElement('legend');legend.textContent='AMENITIES';legend.style.cssText='font-size:14px;font-weight:700;padding:0';
 group.append(legend);
 const selects=[];
 for(const {key,label}of amenityDefinitions){
  const title=document.createElement('label');title.htmlFor=key;title.textContent=label;
  const select=document.createElement('select');select.id=select.name=key;select.disabled=true;
  select.append(new Option('Any',''),new Option('Yes — listed in MLS','yes'));selects.push(select);
  group.append(title,select);
  if(key==='pickleball'){
   const note=document.createElement('small');note.id='pickleball-coverage-note';note.className='hint';
   note.textContent='Includes both “Pickle Ball Court” and “Pickleball Court” entries used in MLS.';
   select.setAttribute('aria-describedby',note.id);group.append(note);
  }
 }
 const note=document.createElement('small');note.className='hint';note.textContent='Uses the amenities reported in MLS. Confirm pet rules and amenity access with your agent.';group.append(note);
 const status=document.createElement('p');status.className='hint';status.setAttribute('role','status');group.append(status);
 const retry=document.createElement('button');retry.type='button';retry.textContent='Retry amenity filters';retry.hidden=true;group.append(retry);
 after.after(group);
 let catalog=null,pending=null;
 const available=()=>{try{if(catalog)validateAmenityCatalog(catalog);return !!catalog;}catch{return false;}};
 function sync(){for(const select of selects)select.disabled=!available();}
 async function load(){
  if(available()){sync();return catalog;}
  if(pending)return pending;
  status.textContent='Loading amenity options…';retry.hidden=true;sync();
  pending=(async()=>{
   const response=await fetch('/api/search-amenities',{signal:AbortSignal.timeout(30000)});
   if(!response.ok)throw Error('Amenities unavailable');
   const body=await response.text();
   if(body.length>1000000)throw Error('Amenities unavailable');
   catalog=validateAmenityCatalog(JSON.parse(body));
   sync();status.textContent=Date.now()-Date.parse(catalog.fetchedAt)>=300000?'Using the last verified amenity update. Confirm details with your agent.':'';
   onReady?.(catalog);return catalog;
  })().catch(error=>{
   catalog=null;sync();status.textContent='Amenity options are temporarily unavailable. The other search filters still work.';retry.hidden=false;onError?.(error);return null;
  }).finally(()=>{pending=null;});
  return pending;
 }
 retry.onclick=()=>load();
 return {load,sync,available};
}

