// Only positive amenity facts are encoded. A missing bit is not a claim of absence.
export const amenityDefinitions=Object.freeze([
  Object.freeze({key:'petFriendly',label:'Pet Friendly',bit:1}),
  Object.freeze({key:'gym',label:'Gym',bit:2}),
  Object.freeze({key:'tennis',label:'Tennis court',bit:4}),
  Object.freeze({key:'pickleball',label:'Pickleball court',bit:8})
]);
export const AMENITY_SCHEMA_VERSION=1;
export const AMENITY_MAX_AGE_MS=60*60*1000;
export const AMENITY_MAX_BYTES=1000000;
export const AMENITY_MAX_LISTINGS=20000;
const validMask=value=>Number.isInteger(value)&&value>=0&&value<=15;
export function amenityMask(row){return validMask(row?.BIRAmenities)?row.BIRAmenities:0;}
export function hasAmenity(row,key){
  const definition=amenityDefinitions.find(item=>item.key===key);
  return !!definition&&(amenityMask(row)&definition.bit)!==0;
}
export function matchesAmenities(row,criteria={}){
  return amenityDefinitions.every(({key})=>!(criteria?.[key]===true||criteria?.[key]==='yes')||hasAmenity(row,key));
}
export function validateAmenityCatalog(data,now=Date.now()){
  const time=typeof now==='function'?now():now;
  const age=time-Date.parse(data?.fetchedAt);
  if(data?.schemaVersion!==AMENITY_SCHEMA_VERSION||data.complete!==true||
    !Number.isSafeInteger(data.total)||data.total<0||data.total>AMENITY_MAX_LISTINGS||
    !Array.isArray(data.entries)||data.entries.length!==data.total||
    typeof data.fetchedAt!=='string'||!Number.isFinite(age)||age< -60000||age>=AMENITY_MAX_AGE_MS)
    throw new Error('Amenity catalog is unavailable or expired');
  const keys=new Set();
  const entries=data.entries.map(entry=>{
    if(!Array.isArray(entry)||entry.length!==2||typeof entry[0]!=='string'||!/^\d{1,40}$/.test(entry[0])||!validMask(entry[1])||keys.has(entry[0]))
      throw new Error('Amenity catalog contains invalid entries');
    keys.add(entry[0]);return [entry[0],entry[1]];
  });
  const result={schemaVersion:AMENITY_SCHEMA_VERSION,fetchedAt:data.fetchedAt,total:data.total,complete:true,entries};
  if(new TextEncoder().encode(JSON.stringify(result)).length>AMENITY_MAX_BYTES)
    throw new Error('Amenity catalog exceeds response limit');
  return result;
}
export function mergeAmenities(rows,catalog,now=Date.now()){
  const {entries}=validateAmenityCatalog(catalog,now),byKey=new Map(entries);
  return rows.map(row=>{
    const {BIRAmenities:previous,...rest}=row;
    return byKey.has(row.ListingKey)?{...rest,BIRAmenities:byKey.get(row.ListingKey)}:rest;
  });
}
