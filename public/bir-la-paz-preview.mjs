import { snapshotResponseTime } from './bir-inventory-time.mjs';

// Only read the site's saved visitor inventory when a guide visitor requests it.
export function laPazListings(data, scope, age) {
  if (!data || data.complete !== true || !Array.isArray(data.results) ||
      data.results.length !== data.total || new Set(data.results.map(p => p.ListingKey)).size !== data.total ||
      !Number.isFinite(age) || age < -60000 || age >= 3600000) throw Error('Inventory unavailable');
  return data.results.filter(p => p.City === 'La Paz' &&
    (scope === 'zone' || (scope === 'city' && p.MLSAreaMajor === 'La Paz City')) &&
    p.StandardStatus === 'Active' && p.InternetEntireListingDisplayYN !== false &&
    p.PropertyType !== 'Reservations Only' && /^[\d-]{3,20}$/.test(p.ListingId))
    .sort((a,b) => (a.ListPrice > 0 ? a.ListPrice : Infinity) - (b.ListPrice > 0 ? b.ListPrice : Infinity) ||
      String(a.ListingId).localeCompare(String(b.ListingId)));
}

export function mountPreview(doc) {
  const choices = doc.getElementById('paz-choices');
  const buttons = [...choices.querySelectorAll('[data-paz]')];
  const list = doc.getElementById('paz-list');
  const more = doc.getElementById('paz-more');
  const count = doc.getElementById('paz-count');
  const price = new Intl.NumberFormat('en-US', {style:'currency',currency:'USD',maximumFractionDigits:0});
  let cached, pending, scope, limit, request = 0;
  async function getCopy() {
    const start = performance.now();
    const response = await fetch('/api/search-pilot?mode=snapshot', {signal:AbortSignal.timeout(15000)});
    if (!response.ok) throw Error('No copy');
    const data = await response.json();
    const age = snapshotResponseTime(response.headers, performance.now()-start) - Date.parse(data.fetchedAt);
    return {data,age,readAt:performance.now()};
  }
  async function show(next, extend = false) {
    const ticket = ++request;
    scope = next;
    buttons.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.paz === scope)));
    count.textContent = 'Checking La Paz listings…';
    const oldSize = extend ? list.childElementCount : 0;
    if (!extend) list.replaceChildren();
    more.hidden = true;
    try {
      if (!cached || performance.now()-cached.readAt > 60000) {
        pending ??= getCopy().finally(() => { pending = null; });
        cached = await pending;
      }
      if (ticket !== request) return;
      const age = cached.age + performance.now()-cached.readAt;
      const rows = laPazListings(cached.data,scope,age);
      limit = Math.min(rows.length, oldSize+12);
      const name = scope === 'city' ? 'La Paz City' : 'La Paz zone including the city';
      const label = rows.length ? 'Showing '+limit+' of '+rows.length+' listings, lowest price first (USD).' : 'No matching listings found.';
      count.textContent = name+' · '+label+(age>=1800000?' Update delayed. Confirm availability with BIR.':'');
      list.replaceChildren();
      for (const p of rows.slice(0,limit)) {
        const a = doc.createElement('a');
        const detail = doc.createElement('span');
        a.href = '/property-search.html?mls='+encodeURIComponent(p.ListingId);
        a.textContent = (p.ListPrice>0 ? price.format(p.ListPrice) : 'Ask for price')+' · '+(p.PropertyType || 'Property')+' →';
        detail.textContent = [p.MLSAreaMajor,p.Address_co_Community2,'MLS '+p.ListingId].filter(Boolean).join(' · ');
        a.append(detail);
        list.append(a);
      }
      more.hidden = limit >= rows.length;
      if (extend) list.children[oldSize]?.focus();
    } catch {
      if (ticket !== request) return;
      cached = null;
      list.replaceChildren();
      count.textContent = 'Unable to load the preview. Open the full MLS filters below and choose La Paz under Zone.';
    }
  }
  buttons.forEach(b => b.addEventListener('click', () => show(b.dataset.paz)));
  more.addEventListener('click', () => show(scope,true));
  choices.hidden = false;
}
if (typeof document !== 'undefined') mountPreview(document);
