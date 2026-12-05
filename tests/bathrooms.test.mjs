import test from 'node:test';
import assert from 'node:assert/strict';
import {defaults,filterListings,changeLocation} from '../public/bir-pilot-search.mjs';
import {savedSearch} from '../public/preferences.mjs';
const row=(id,extra={})=>({ListingKey:id,StandardStatus:'Active',InternetEntireListingDisplayYN:true,PropertyType:'Condos',BedroomsTotal:2,BathroomsTotalDecimal:2,City:'Cabo San Lucas',MLSAreaMajor:'CSL-Beach & Marina',Address_co_Community2:'Pedregal CSL',SubdivisionName:'Cascadas',ListPrice:450000,General_sp_Description_co_Primary_sp_View:'Ocean',General_sp_Description_co_Construction:'Completed',...extra});
const rows=[row('two'),row('half',{BathroomsTotalDecimal:2.5}),row('three',{BathroomsTotalDecimal:'3'}),row('fallback',{BathroomsTotalDecimal:null,BathroomsFull:2}),row('missing',{BathroomsTotalDecimal:null}),row('zero',{BathroomsTotalDecimal:0,BathroomsFull:3}),row('invalid',{BathroomsTotalDecimal:'unknown'}),row('one',{BathroomsTotalDecimal:1.5}),row('pending',{StandardStatus:'Pending'}),row('private',{InternetEntireListingDisplayYN:false})];
const ids=(f)=>filterListings(rows,{...defaults(),...f}).map(p=>p.ListingKey);
test('minimum bathrooms respects decimals, numeric strings and full-bath fallback',()=>{
 assert.deepEqual(ids({baths:'2'}),['two','half','three','fallback']);
 assert.deepEqual(ids({baths:'3'}),['three']);
 assert.deepEqual(ids({baths:'5'}),[]);
});
test('Any and legacy saved searches do not exclude missing bathroom data',()=>{
 assert.deepEqual(ids({}),['two','half','three','fallback','missing','zero','invalid','one']);
 const legacy=savedSearch('Existing',{beds:'2',view:'Ocean|Arch'}).filters;
 assert.equal(legacy.baths,'');assert.deepEqual(ids(legacy),ids({}));
});
test('bathroom requirement intersects with bedrooms, location, views, price and construction',()=>{
 const different=[row('match'),row('arch',{General_sp_Description_co_Primary_sp_View:'Arch'}),row('one-bed',{BedroomsTotal:1}),row('price',{ListPrice:550000}),row('city',{General_sp_Description_co_Primary_sp_View:'City'}),row('pre-sale',{General_sp_Description_co_Construction:'Pre-Construction'}),row('elsewhere',{SubdivisionName:'Other'}),row('one-bath',{BathroomsTotalDecimal:1})];
 assert.deepEqual(filterListings(different,{...defaults(),beds:'2',baths:'2',view:'Ocean|Arch',maxPrice:'500000',construction:'Completed',SubdivisionName:'Cascadas'}).map(p=>p.ListingKey),['match','arch']);
});
test('saved-search roundtrip retains bathrooms and location changes retain independent limits',()=>{
 const stored=savedSearch('Two bathrooms',{...defaults(),beds:'2',baths:2,view:'Ocean|Arch'});
 const restored=savedSearch(stored.name,JSON.parse(JSON.stringify(stored.filters))).filters;
 assert.equal(restored.baths,'2');assert.equal(restored.beds,'2');assert.equal(restored.view,'Ocean|Arch');
 assert.deepEqual(ids(restored),['two','half','three','fallback']);
 assert.equal(changeLocation(restored,'City','La Paz').baths,'2');
 assert.equal(defaults().baths,'');
 for(const baths of [-1,'bad',Infinity])assert.throws(()=>savedSearch('Invalid',{baths}));
});
