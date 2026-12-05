import test from 'node:test';
import assert from 'node:assert/strict';
import {defaults,filterListings,changeLocation,ALL_CABO_LOCATIONS} from '../public/bir-pilot-search.mjs';
import {savedSearch} from '../public/preferences.mjs';

const row=(id,view,extra={})=>({
  ListingKey:id,ListingId:`26-${id}`,StandardStatus:'Active',InternetEntireListingDisplayYN:true,
  PropertyType:'Condos',ListPrice:450000,City:'Cabo San Lucas',MLSAreaMajor:'CSL-Beach & Marina',
  Address_co_Community2:'Pedregal CSL',SubdivisionName:'Cascadas',
  General_sp_Description_co_Construction:'Completed',General_sp_Description_co_Primary_sp_View:view,
  ...extra
});
const rows=[
  row('1','Ocean'),row('2','Arch'),row('3','Oceanfront'),row('4','City'),row('5',null),
  row('6','Ocean',{StandardStatus:'Pending'}),row('7','Arch',{InternetEntireListingDisplayYN:false}),
  row('8','Ocean',{ListPrice:600000}),row('9','Arch',{General_sp_Description_co_Construction:'Pre-Construction'}),
  row('10','Ocean',{PropertyType:'Houses'}),row('11','Arch',{City:'La Paz'}),
  row('12','Ocean',{City:'Cabo Corridor',MLSAreaMajor:'CSL Cor-Inland',Address_co_Community2:'El Tezal-West',SubdivisionName:'Other'}),
  row('13','Marina'),row('14','marina')
];
const ids=items=>items.map(item=>item.ListingKey);
const search=extra=>filterListings(rows,{...defaults(),...extra});

test('empty view keeps all public active inventory, including missing views',()=>{
  assert.deepEqual(ids(search({view:''})),['1','2','3','4','5','8','9','10','11','12','13','14']);
  assert.ok(search({view:''}).some(item=>item.General_sp_Description_co_Primary_sp_View===null));
});

test('legacy single-view values retain exact matching without substring or case changes',()=>{
  assert.deepEqual(ids(search({view:'Ocean'})),['1','8','10','12']);
  assert.deepEqual(ids(search({view:'Oceanfront'})),['3']);
  assert.deepEqual(ids(search({view:'Marina'})),['13']);
  assert.deepEqual(ids(search({view:'marina'})),['14']);
});

test('multiple views match their union once per listing and preserve inventory order',()=>{
  assert.deepEqual(ids(search({view:'Ocean|Arch'})),['1','2','8','9','10','11','12']);
  assert.deepEqual(ids(search({view:'Arch|Ocean|Arch'})),['1','2','8','9','10','11','12']);
  assert.equal(new Set(ids(search({view:'Ocean|Ocean|Arch'}))).size,7);
});

test('view choices cannot include inactive or nonpublic listings',()=>{
  const matches=search({view:'Ocean|Arch'});
  assert.ok(matches.every(item=>item.StandardStatus==='Active'&&item.InternetEntireListingDisplayYN!==false));
  assert.ok(!ids(matches).includes('6')&&!ids(matches).includes('7'));
});

test('OR views intersect with price, type, construction and location filters',()=>{
  const criteria={view:'Ocean|Arch',PropertyType:'Condos',maxPrice:'499999',construction:'Completed',City:ALL_CABO_LOCATIONS};
  assert.deepEqual(ids(search(criteria)),['1','2','12']);
  assert.deepEqual(ids(search({...criteria,City:'Cabo San Lucas',MLSAreaMajor:'CSL-Beach & Marina',Address_co_Community2:'Pedregal CSL',SubdivisionName:'Cascadas'})),['1','2']);
});

test('saved-search validation and JSON roundtrip preserve single, multi and empty selections',()=>{
  for(const view of ['','Ocean','Ocean|Arch','Ocean|Oceanfront|Arch|Marina']){
    const before={...defaults(),view,PropertyType:'Condos',maxPrice:'499999',construction:'Completed',City:ALL_CABO_LOCATIONS};
    const saved=savedSearch('Blue water',before);
    const restored=savedSearch('Blue water',JSON.parse(JSON.stringify(saved.filters))).filters;
    assert.equal(typeof restored.view,'string');
    assert.equal(restored.view,view);
    assert.deepEqual(ids(filterListings(rows,restored)),ids(filterListings(rows,before)));
  }
  assert.throws(()=>savedSearch('Invalid array',{...defaults(),view:['Ocean','Arch']}),/Invalid search filter/);
});

test('changing location preserves selected views and clears only descendant locations',()=>{
  const before={...defaults(),view:'Ocean|Arch',maxPrice:'499999',City:'Cabo San Lucas',MLSAreaMajor:'CSL-Beach & Marina',Address_co_Community2:'Pedregal CSL',SubdivisionName:'Cascadas'};
  const after=changeLocation(before,'City','Cabo Corridor');
  assert.equal(after.view,'Ocean|Arch');
  assert.equal(after.maxPrice,'499999');
  for(const key of ['MLSAreaMajor','Address_co_Community2','SubdivisionName'])assert.equal(after[key],'');
  assert.deepEqual(ids(filterListings(rows,after)),['12']);
  assert.equal(before.SubdivisionName,'Cascadas');
});

test('unknown or delimiter-only selections do not broaden to Any',()=>{
  assert.deepEqual(search({view:'Not a view'}),[]);
  assert.deepEqual(search({view:'|'}),[]);
  assert.deepEqual(ids(search({view:'Ocean|Not a view'})),['1','8','10','12']);
});
