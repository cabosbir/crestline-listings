import {matchesAmenities} from './bir-amenities.mjs';
export const locationFields = ['City', 'MLSAreaMajor', 'Address_co_Community2', 'SubdivisionName'];
export const TODOS_SANTOS_COMMUNITIES='Todos Santos + Todos Santos North';
export const ALL_CABO_LOCATIONS='All Cabo locations';
export const CABO_CORRIDORS='Tourist Corridor';
export const HOMES_CONDOS_LAND='Homes, condos & land';
const caboCities=['Cabo San Lucas','San Jose del Cabo','Cabo Corridor','San Jose Corridor'];
// Older links and saved searches may still select more than one MLS zone.
export function legacyZoneCities(value) {
  if(value===ALL_CABO_LOCATIONS)return [...caboCities];
  return value===CABO_CORRIDORS?['Cabo Corridor','San Jose Corridor']:[];
}
function matchesLocation(row,filters,key){
  if(!filters[key])return true;
  if(key==='City'&&filters[key]===ALL_CABO_LOCATIONS)return caboCities.includes(row.City);
  if(key==='City'&&filters[key]===CABO_CORRIDORS)return ['Cabo Corridor','San Jose Corridor'].includes(row.City);
  if(key==='Address_co_Community2'&&filters[key]===TODOS_SANTOS_COMMUNITIES)return row.MLSAreaMajor==='Pacific North'&&['Todos Santos','Todos Santos North'].includes(row.Address_co_Community2);
  return row[key]===filters[key];
}
export const defaults = () => ({City:'', MLSAreaMajor:'', Address_co_Community2:'', SubdivisionName:'', PropertyType:'', minPrice:'', maxPrice:'', beds:'', baths:'', view:'', financing:false, query:'', construction:'', minLot:'', maxLot:'', areaUnit:'ft2', minTotal:'', maxTotal:'', minAC:'', maxAC:'', petFriendly:'', gym:'', tennis:'', pickleball:''});
// Use the same entry selections for readable HTML and the interactive search.
export function searchEntryFilters(query={}) {
  const type=typeof query.type==='string'?query.type.toLowerCase():'';
  const zone=typeof query.zone==='string'?query.zone:'';
  const types={land:'Land',houses:'Houses',house:'Houses',homes:'Houses',condos:'Condos',condo:'Condos','homes-condos-land':HOMES_CONDOS_LAND};
  const zones={'all-cabo':ALL_CABO_LOCATIONS,'cabo-san-lucas':'Cabo San Lucas','san-jose-del-cabo':'San Jose del Cabo',corridor:CABO_CORRIDORS};
  const community=['El Tezal-East','El Tezal-West','Pedregal CSL','Pescadero/Cerritos','Todos Santos','Todos Santos North',TODOS_SANTOS_COMMUNITIES].includes(query.community)?query.community:'';
  const mls=typeof query.mls==='string'&&query.mls.split(',').length<=50&&query.mls.split(',').every(id=>/^[\d-]{3,20}$/.test(id))?query.mls:'';
  return {...defaults(),City:Object.hasOwn(zones,zone)?zones[zone]:'',PropertyType:Object.hasOwn(types,type)?types[type]:'',Address_co_Community2:community,SubdivisionName:query.subdivision==='Cascadas'?'Cascadas':'',query:mls};
}
export function changeLocation(filters, field, value) {
  const next = {...filters, [field]:value};
  const index = locationFields.indexOf(field);
  if (index < 0) throw new Error('Unknown location field');
  for (const child of locationFields.slice(index + 1)) next[child] = '';
  return next;
}
export function locationOptions(rows, filters, field) {
  const parents = locationFields.slice(0, locationFields.indexOf(field));
  const eligible=rows.filter(p=>parents.every(k=>matchesLocation(p,filters,k)));
  const values=[...new Set(eligible.map(p=>p[field]).filter(value=>value&&(field!=='City'||!legacyZoneCities(value).length)))];
  if(field==='Address_co_Community2'&&eligible.some(p=>matchesLocation(p,{Address_co_Community2:TODOS_SANTOS_COMMUNITIES},field)))values.push(TODOS_SANTOS_COMMUNITIES);
  return values.sort();
}
export function lotSquareMeters(p) {
  const value=p.General_sp_Description_co_Lot_sp_M2;
  return value!==null && value!==undefined && String(value).trim()!=='' && Number.isFinite(Number(value)) && Number(value)>0 ? Number(value) : null;
}
export function propertyAreaSquareMeters(p,kind) {
  const positive=value=>value!==null && value!==undefined && String(value).trim()!=='' && Number.isFinite(Number(value)) && Number(value)>0 ? Number(value) : null;
  if(kind==='Total')return positive(p.General_sp_Description_co_Total_sp_M2);
  return positive(p.General_sp_Description_co_AC_sp_M2) ?? (positive(p.General_sp_Description_co_AC_sp_SqFt)===null ? null : Number(p.General_sp_Description_co_AC_sp_SqFt)/10.76391041671);
}
export function matchesPropertyArea(p,f,kind) {
  const min=f['min'+kind],max=f['max'+kind];
  if(!min&&!max)return true;
  const value=kind==='Lot'?lotSquareMeters(p):propertyAreaSquareMeters(p,kind);
  if(value===null)return false;
  const bound=name=>f._areaBounds?.[name] ?? Number(f[name])/(f.areaUnit==='m2'?1:10.76391041671);
  return (!min||value>=bound('min'+kind)-1e-8)&&(!max||value<=bound('max'+kind)+1e-8);
}
export function convertSizeUnits(filters,unit) {
  const next={...filters,areaUnit:unit,_areaBounds:{...filters._areaBounds}};
  for(const name of ['minLot','maxLot','minTotal','maxTotal','minAC','maxAC']) {
    if(filters[name]===''){delete next._areaBounds[name];continue;}
    const meters=filters._areaBounds?.[name] ?? Number(filters[name])/(filters.areaUnit==='m2'?1:10.76391041671);
    next._areaBounds[name]=meters;
    next[name]=String(Math.round(meters*(unit==='m2'?1:10.76391041671)*100)/100);
  }
  return next;
}
export function filterListings(rows, f) {
  const query = String(f.query || '').trim();
  const mlsNumbers = new Set(query.toLowerCase().replace(/[‐-―−]/g, '-').split(/[,;\s]+/).filter(Boolean));
  // Keep saved filters as strings: a legacy single view or several exact MLS values.
  const primaryViews = new Set(typeof f.view === 'string' ? f.view.split('|').filter(Boolean) : []);
  return rows.filter(p => p.StandardStatus === 'Active' && p.InternetEntireListingDisplayYN !== false)
    .filter(p => locationFields.every(k => matchesLocation(p,f,k)))
    .filter(p => !f.PropertyType || (f.PropertyType===HOMES_CONDOS_LAND?['Houses','Condos','Land'].includes(p.PropertyType):p.PropertyType === f.PropertyType))
    .filter(p => !f.minPrice || (p.ListPrice != null && Number(p.ListPrice) >= Number(f.minPrice)))
    .filter(p => !f.maxPrice || (p.ListPrice != null && Number(p.ListPrice) <= Number(f.maxPrice)))
    .filter(p => !f.beds || (p.BedroomsTotal != null && Number(p.BedroomsTotal) >= Number(f.beds)))
    .filter(p => !f.baths || ((p.BathroomsTotalDecimal ?? p.BathroomsFull) != null && Number(p.BathroomsTotalDecimal ?? p.BathroomsFull) >= Number(f.baths)))
    .filter(p => matchesPropertyArea(p,f,'Total') && matchesPropertyArea(p,f,'AC'))
    .filter(p => !f.construction || p.General_sp_Description_co_Construction === f.construction)
    .filter(p => matchesPropertyArea(p,f,'Lot'))
    .filter(p => !f.view || primaryViews.has(p.General_sp_Description_co_Primary_sp_View))
    .filter(p => matchesAmenities(p,f))
    .filter(p => !f.financing || /^(yes|true)$/i.test(String(p.General_sp_Description_co_Seller_sp_Financing_sp_Offered)))
    .filter(p => !query || mlsNumbers.has(String(p.ListingId || '').trim().toLowerCase()));
}
export function coordinates(p) {
  return typeof p.Latitude === 'number' && typeof p.Longitude === 'number' && Math.abs(p.Latitude) <= 90 && Math.abs(p.Longitude) <= 180 && !(p.Latitude === 0 && p.Longitude === 0);
}
// Frame the Baja search without letting an obviously distant supplied pin zoom
// out to the world. This broad envelope affects only automatic framing: all
// matching listings and valid supplied marker coordinates remain unchanged.
export function mapFitPoints(rows) {
  return rows.filter(p=>coordinates(p)&&p.Latitude>=20&&p.Latitude<=33&&p.Longitude>=-118&&p.Longitude<=-107).map(p=>[p.Latitude,p.Longitude]);
}



