import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {defaults,locationOptions,changeLocation,filterListings,searchEntryFilters,legacyZoneCities,mapFitPoints,coordinates,ALL_CABO_LOCATIONS,CABO_CORRIDORS} from '../public/bir-pilot-search.mjs';

const listing=(id,City,area,community,subdivision,extra={})=>({ListingKey:id,ListingId:'26-'+id,StandardStatus:'Active',PropertyType:'Condos',City,MLSAreaMajor:area,Address_co_Community2:community,SubdivisionName:subdivision,ListPrice:450000,BedroomsTotal:2,BathroomsTotalDecimal:2,General_sp_Description_co_Primary_sp_View:'Ocean',General_sp_Description_co_Construction:'Completed',Latitude:23.07,Longitude:-109.7,...extra});
const rows=[
 listing('1','San Jose del Cabo','SJD-East','El Encanto & Laguna','El Encanto'),
 listing('2','San Jose del Cabo','SJD-North','SJD North-W of 1','Monte Real'),
 listing('3','Cabo San Lucas','CSL-Beach & Marina','Pedregal CSL','Cascadas'),
 listing('4','Cabo Corridor','CSL Cor-Inland','El Tezal-East','Vista Vela'),
 listing('5','San Jose Corridor','SJD Corr-Oceanside','Palmilla','Villas'),
 listing('6','Pacific','Pacific North','Todos Santos','Las Tunas'),
 listing('7','La Paz','La Paz City','La Paz City','Centro'),
];
const app=await readFile(new URL('../public/bir-pilot-app.mjs',import.meta.url),'utf8');
const functionSource=name=>{const match=app.match(new RegExp('function '+name+'\\([^\\n]*\\)\\{[\\s\\S]*?\\n\\}'));assert.ok(match,'Production function '+name+' is present');return match[0];};

test('Zone choices contain actual MLS zones and neither former combined choice',()=>{
 const choices=locationOptions(rows,defaults(),'City');
 assert.deepEqual(choices,[...new Set(rows.map(p=>p.City))].sort());
 for(const scope of [ALL_CABO_LOCATIONS,CABO_CORRIDORS]){
  assert.ok(!choices.includes(scope));
  assert.ok(!locationOptions(rows,{...defaults(),City:scope},'City').includes(scope));
 }
});

test('legacy combined links keep their original inventory and lower-filter scope',()=>{
 for(const [query,cities]of [['all-cabo',['Cabo San Lucas','San Jose del Cabo','Cabo Corridor','San Jose Corridor']],['corridor',['Cabo Corridor','San Jose Corridor']]]){
  const f=searchEntryFilters({zone:query,type:'condos'});
  assert.deepEqual(filterListings(rows,f).map(p=>p.ListingKey),rows.filter(p=>cities.includes(p.City)).map(p=>p.ListingKey));
  assert.deepEqual(locationOptions(rows,f,'MLSAreaMajor'),rows.filter(p=>cities.includes(p.City)).map(p=>p.MLSAreaMajor).sort());
  assert.deepEqual(legacyZoneCities(f.City),cities);
 }
 const copy=legacyZoneCities(ALL_CABO_LOCATIONS);copy.pop();
 assert.equal(legacyZoneCities(ALL_CABO_LOCATIONS).length,4);
});

test('Zone, Area, Community and Subdivision still narrow correctly while buyer filters survive',()=>{
 const buyer={...defaults(),PropertyType:'Condos',maxPrice:'500000',beds:'2',baths:'2',view:'Ocean|Oceanfront',construction:'Completed'};
 let f=changeLocation({...buyer,MLSAreaMajor:'old',Address_co_Community2:'old',SubdivisionName:'old'},'City','San Jose del Cabo');
 assert.equal(f.MLSAreaMajor,'');assert.equal(f.Address_co_Community2,'');assert.equal(f.SubdivisionName,'');
 assert.deepEqual(locationOptions(rows,f,'MLSAreaMajor'),['SJD-East','SJD-North']);
 f=changeLocation(f,'MLSAreaMajor','SJD-East');
 assert.deepEqual(locationOptions(rows,f,'Address_co_Community2'),['El Encanto & Laguna']);
 f=changeLocation(f,'Address_co_Community2','El Encanto & Laguna');
 assert.deepEqual(locationOptions(rows,f,'SubdivisionName'),['El Encanto']);
 f=changeLocation(f,'SubdivisionName','El Encanto');
 assert.deepEqual(filterListings(rows,f).map(p=>p.ListingKey),['1']);
 f=changeLocation(f,'City','Cabo San Lucas');
 assert.deepEqual(locationOptions(rows,f,'MLSAreaMajor'),['CSL-Beach & Marina']);
 assert.equal(f.MLSAreaMajor,'');assert.equal(f.Address_co_Community2,'');assert.equal(f.SubdivisionName,'');
 for(const key of ['PropertyType','maxPrice','beds','baths','view','construction'])assert.equal(f[key],buyer[key]);
 assert.deepEqual(filterListings(rows,f).map(p=>p.ListingKey),['3']);
});

class OptionStub{constructor(text,value){this.text=text;this.value=value;this.disabled=false;}}
class SelectStub{
 constructor(){this.children=[];this.disabled=false;this.selected='';}
 replaceChildren(...children){this.children=children;this.selected=children[0]?.value??'';}
 prepend(child){this.children.unshift(child);}
 set value(value){this.selected=this.children.some(o=>o.value===value)?value:'';}
 get value(){return this.selected;}
}
function locationContext(filters){
 const selects=Object.fromEntries(['City','MLSAreaMajor','Address_co_Community2','SubdivisionName'].map(k=>[k,new SelectStub()]));
 const context=vm.createContext({filters,rows,legacyZoneCities,locationOptions,locationFields:['City','MLSAreaMajor','Address_co_Community2','SubdivisionName'],Option:OptionStub,$:id=>selects[id],legacyZoneNote:{hidden:true,textContent:''},document:{querySelectorAll:()=>[]}});
 const optionsSource=app.match(/function options\([^\n]+/)[0];
 vm.runInContext(optionsSource+'\n'+functionSource('syncLocations'),context);
 return {context,selects,sync:()=>vm.runInContext('syncLocations()',context)};
}

test('legacy URL and restored scopes are visible without selectable combined Zone entries',()=>{
 const {context,selects,sync}=locationContext(searchEntryFilters({zone:'corridor',type:'condos'}));
 sync();
 assert.equal(selects.City.value,'__legacy_combined__');
 assert.equal(selects.City.children[0].disabled,true);
 assert.equal(selects.City.children[0].text,'Choose one MLS zone');
 assert.ok(selects.City.children.every(o=>![ALL_CABO_LOCATIONS,CABO_CORRIDORS].includes(o.value)));
 assert.equal(context.legacyZoneNote.hidden,false);
 assert.match(context.legacyZoneNote.textContent,/Cabo Corridor, San Jose Corridor/);
 assert.equal(context.filters.City,CABO_CORRIDORS);
 // Named searches are restored through this same syncLocations path.
 context.filters={...defaults(),City:ALL_CABO_LOCATIONS,MLSAreaMajor:'SJD-East'};sync();
 assert.equal(selects.City.value,'__legacy_combined__');
 assert.equal(selects.MLSAreaMajor.value,'SJD-East');
 assert.match(context.legacyZoneNote.textContent,/Cabo San Lucas, San Jose del Cabo/);
 context.filters={...context.filters,PropertyType:'Condos',maxPrice:'500000',view:'Ocean|Oceanfront',Address_co_Community2:'El Encanto & Laguna',SubdivisionName:'El Encanto'};
 context.filters=changeLocation(context.filters,'City','Cabo San Lucas');sync();
 assert.equal(selects.City.value,'Cabo San Lucas');assert.equal(context.legacyZoneNote.hidden,true);
 for(const key of ['MLSAreaMajor','Address_co_Community2','SubdivisionName'])assert.equal(context.filters[key],'');
 assert.equal(context.filters.PropertyType,'Condos');assert.equal(context.filters.maxPrice,'500000');assert.equal(context.filters.view,'Ocean|Oceanfront');
 context.filters={...context.filters,City:ALL_CABO_LOCATIONS};sync();
 // Choosing Any differs from the disabled placeholder and clears the scope.
 context.filters=changeLocation(context.filters,'City','');sync();
 assert.equal(selects.City.value,'');assert.equal(context.legacyZoneNote.hidden,true);
 assert.ok(selects.City.children.every(o=>o.value!=='__legacy_combined__'));
 context.filters=changeLocation(context.filters,'City','San Jose del Cabo');sync();
 assert.equal(selects.City.value,'San Jose del Cabo');assert.equal(context.legacyZoneNote.hidden,true);
});

const distant=listing('4515','San Jose del Cabo','SJD-East','El Encanto & Laguna','El Encanto',{ListPrice:139000,Latitude:23.078327,Longitude:109});
test('automatic framing skips the far-east pin without changing results, coordinates or nearby pins',()=>{
 const nearbyButUnverified=listing('8','Pacific','Pacific North','Todos Santos','Example',{Latitude:23.4,Longitude:-110.1});
 const north=listing('9','Mulege','North','North','North',{Latitude:28.1,Longitude:-115.2});
 const data=Object.freeze([Object.freeze({...rows[0]}),Object.freeze({...distant}),Object.freeze(nearbyButUnverified),Object.freeze(north)]);
 assert.deepEqual(mapFitPoints(data),[[23.07,-109.7],[23.4,-110.1],[28.1,-115.2]]);
 assert.equal(filterListings(data,defaults()).length,4);
 assert.equal(data.filter(coordinates).length,4);
 assert.equal(distant.Longitude,109);
 assert.deepEqual(mapFitPoints([]),[]);
 assert.deepEqual(mapFitPoints([distant]),[]);
 assert.deepEqual(mapFitPoints([{Latitude:0,Longitude:0},{Latitude:'23',Longitude:-109.7},{Latitude:NaN,Longitude:-109.7}]),[]);
});

test('production auto-fit uses Baja points; distant-only and empty searches never fit a world extent',()=>{
 const calls=[];const context=vm.createContext({matches:[rows[0],distant],mapFitPoints,coordinates,map:{fitBounds:(...args)=>calls.push(['fit',...args]),setView:(...args)=>calls.push(['view',...args])}});
 vm.runInContext(functionSource('fitLocationMap'),context);vm.runInContext('fitLocationMap()',context);
 assert.deepEqual(calls[0][1],[[23.07,-109.7]]);assert.equal(calls[0][2].maxZoom,16);
 calls.length=0;context.matches=[distant];vm.runInContext('fitLocationMap()',context);
 assert.equal(calls[0][0],'view');assert.deepEqual(Array.from(calls[0][1]),[23.05,-109.75]);assert.equal(calls[0][2],9);
 calls.length=0;context.matches=[];vm.runInContext('fitLocationMap()',context);assert.equal(calls.length,0);
});

test('production marker rendering retains every supplied valid pin and explains the framing exclusion',()=>{
 const markers=[];const note={textContent:''};const context=vm.createContext({matches:[rows[0],distant,{...rows[0],ListingKey:'missing',Latitude:null}],coordinates,mapFitPoints,mapPrice:()=>'$139K',money:String,detailsCache:new Map(),layer:{clearLayers(){}},map:{project:([lat,lng])=>({x:lng*1000,y:lat*1000}),getZoom:()=>16},document:{createElement:()=>({})},$:()=>note,L:{divIcon:value=>value,marker:(point,options)=>{markers.push({point,options});return {addTo(){return this},on(){return this}}}}});
 vm.runInContext(functionSource('renderMap'),context);vm.runInContext('renderMap()',context);
 assert.equal(markers.length,2);assert.deepEqual(markers.map(m=>Array.from(m.point)),[[23.07,-109.7],[23.078327,109]]);
 assert.match(note.textContent,/2 of 3 matches have map coordinates/);
 assert.match(note.textContent,/1 supplied map location is outside the Baja region/);
 assert.match(note.textContent,/All matches remain in the results/);
});
