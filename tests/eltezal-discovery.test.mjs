import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {currentRows,filterRows,listingGridMarkup} from '../public/bir-property-pages.mjs';
import {listingCard} from '../public/bir-listing-card.mjs';
import {renderListings} from '../api/las-cascadas.js';

const template=readFileSync(new URL('../templates/el-tezal-real-estate.html',import.meta.url),'utf8');
const config=JSON.parse(template.match(/<script id="bir-page-config" type="application\/json">([\s\S]*?)<\/script>/)[1]);
const now=Date.parse('2026-12-01T18:00:00Z');
const row=(id,overrides={})=>({ListingKey:String(id),ListingId:'26-'+id,StandardStatus:'Active',InternetEntireListingDisplayYN:true,PropertyType:'Condos',General_sp_Description_co_Construction:'Completed',City:'Cabo Corridor',Address_co_Community2:'El Tezal-East',SubdivisionName:'Example',UnparsedAddress:'Condo '+id,ListPrice:200000+id*10000,BedroomsTotal:2,BathroomsTotalDecimal:2,ListOfficeName:'Example office',...overrides});
const data=results=>({complete:true,total:results.length,results,fetchedAt:new Date(now-30000).toISOString()});
const snapshot=data([...Array.from({length:37},(_,i)=>row(i+1)),row(90,{StandardStatus:'Pending'}),row(91,{InternetEntireListingDisplayYN:false}),row(92,{General_sp_Description_co_Construction:'Pre-Construction'})]);
const selected=filterRows(currentRows(snapshot,config,now));
const card=x=>listingCard(x,{href:'/el-tezal-real-estate.html?property='+x.mls+'#properties'});
const cards=html=>html.match(/<article\b[^>]*>/g)||[];

test('El Tezal retains every eligible link after rendering while displaying twelve cards',()=>{
 const html=listingGridMarkup(selected,12,card,config.retainListingCards);
 assert.equal(cards(html).length,37);
 assert.equal(cards(html).filter(x=>!x.includes(' hidden ')).length,12);
 for(const r of selected)assert.ok(html.includes('href="/el-tezal-real-estate.html?property='+r.mls+'#properties"'));
 assert.doesNotMatch(html,/property=26-9[012]/);
 assert.equal(cards(listingGridMarkup(selected,24,card,true)).filter(x=>!x.includes(' hidden ')).length,24);
 assert.equal(cards(listingGridMarkup(selected,48,card,true)).filter(x=>!x.includes(' hidden ')).length,37);
});

test('filters and sorting still govern both visible and expandable inventory',()=>{
 const filtered=filterRows(selected,{price:'0-350000',sort:'price-asc'});
 const html=listingGridMarkup(filtered,12,card,true);
 assert.equal(cards(html).length,14);
 assert.ok(html.indexOf('property=26-1#')<html.indexOf('property=26-14#'));
 assert.doesNotMatch(html,/property=26-15#/);
 assert.equal(listingGridMarkup([],12,card,true),'');
});

test('guides without the explicit opt-in retain their existing twelve-card rendering',()=>{
 assert.equal(cards(listingGridMarkup(selected,12,card)).length,12);
 assert.equal(cards(listingGridMarkup(selected,24,card,false)).length,24);
 const dir=new URL('../templates/',import.meta.url);
 for(const name of readdirSync(dir).filter(x=>x.endsWith('.html')&&!["el-tezal-real-estate.html","condos-for-sale-cerritos-beach.html","houses-villas-for-sale-cerritos-beach.html","land-for-sale-cerritos-beach.html","houses-villas-for-sale-todos-santos.html","land-for-sale-todos-santos.html"].includes(x))){
  assert.doesNotMatch(readFileSync(new URL(name,dir),'utf8'),/"retainListingCards"\s*:\s*true/);
 }
});

test('initial HTML and refreshed cards use the same fresh inventory, with no fixed snapshot',()=>{
 const first=renderListings(template,snapshot,now);
 assert.equal((first.html.match(/class="ov-card"/g)||[]).length,37);
 assert.match(first.html,/datetime="2026-12-01T17:59:30.000Z"/);
 assert.deepEqual(first.rows.map(x=>x.mls),selected.map(x=>x.mls));
 const next=data([row(50,{ListPrice:321000})]);
 const second=renderListings(template,next,now);
 assert.match(second.html,/\$321,000 USD/);
 assert.doesNotMatch(second.html,/property=26-1#/);
 assert.throws(()=>currentRows({...snapshot,fetchedAt:new Date(now-3600000).toISOString()},config,now));
 assert.doesNotMatch(renderListings(template,null,now).html,/class="ov-card"/);
});
