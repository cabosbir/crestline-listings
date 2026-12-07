(()=>{const style=document.querySelector('link[rel=stylesheet][href^="/bir-navigation.css"]');if(style)style.setAttribute('href','/bir-navigation.css?v=20261016-language');})();
(()=>{const actions=document.querySelector('.bir-header .bir-nav-actions');if(!actions||actions.querySelector('.bir-language-menu'))return;const menu=document.createElement('details');menu.className='bir-nav-group bir-language-menu';menu.lang='es';const summary=document.createElement('summary');summary.append(document.createTextNode('Español '));const arrow=document.createElement('span');arrow.setAttribute('aria-hidden','true');arrow.textContent='⌄';summary.append(arrow);const dropdown=document.createElement('div');dropdown.className='bir-nav-dropdown';for(const [label,href] of [["Comprar y vender terrenos ejidales", "/es/terrenos-ejidales-baja-california-sur.html"], ["Departamentos en Los Cabos", "/es/departamentos-en-venta-los-cabos.html"], ["Casas y villas en Los Cabos", "/es/casas-en-venta-los-cabos.html"], ["Departamentos en El Tezal", "/es/departamentos-en-venta-el-tezal.html"], ["Terrenos para desarrollo", "/es/terrenos-en-venta-los-cabos.html"], ["Terrenos en El Tezal", "/es/terrenos-en-venta-el-tezal.html"]]){const a=document.createElement('a');a.href=href;a.lang='es';a.textContent=label;dropdown.append(a);}menu.append(summary,dropdown);const account=actions.querySelector('.bir-account-link');actions.insertBefore(menu,account||actions.querySelector('.bir-menu-toggle'));})();
(()=>{const menu=document.querySelector('.bir-header .bir-nav-links');if(!menu)return;const group=Array.from(menu.querySelectorAll('.bir-nav-group')).find(el=>el.querySelector('summary')?.textContent.trim().startsWith('Properties'));const properties=group?.querySelector('.bir-nav-dropdown');if(!properties)return;const path='/las-cascadas-de-pedregal-condos-for-sale.html';let link=menu.querySelector('a[href="'+path+'"]');if(link===properties.children[4])return;if(link)link.remove();else{link=document.createElement('a');link.href=path;link.textContent='Las Cascadas de Pedregal';}properties.insertBefore(link,properties.children[4]||null);})();
(() => {
const header=document.querySelector('.bir-header');if(!header)return;
const menu=header.querySelector('.bir-nav-links'),toggle=header.querySelector('.bir-menu-toggle');
const close=()=>{menu.classList.remove('is-open');toggle.setAttribute('aria-expanded','false');header.querySelectorAll('details[open]').forEach(d=>d.open=false);};
toggle.addEventListener('click',()=>{header.querySelectorAll('details[open]').forEach(d=>d.open=false);const open=toggle.getAttribute('aria-expanded')!=='true';toggle.setAttribute('aria-expanded',String(open));menu.classList.toggle('is-open',open);});
header.querySelectorAll('details').forEach(d=>d.addEventListener('toggle',()=>{if(d.open&&d.classList.contains('bir-language-menu')){menu.classList.remove('is-open');toggle.setAttribute('aria-expanded','false');}if(d.open)header.querySelectorAll('details[open]').forEach(other=>{if(other!==d)other.open=false;});}));
header.addEventListener('click',e=>{if(e.target.closest('a'))close();});document.addEventListener('click',e=>{if(!header.contains(e.target))close();});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&header.contains(document.activeElement)){const open=header.querySelector('details[open]');if(open){open.open=false;open.querySelector('summary').focus();}else{close();toggle.focus();}}});
})();
(()=>{const menu=document.querySelector('.bir-header .bir-nav-links');if(!menu)return;for(const [label,anchor,text]of [['Buying','buying','Buying ejido land'],['Selling','selling','Selling ejido land']]){const group=[...menu.querySelectorAll('.bir-nav-group')].find(x=>x.querySelector('summary')?.textContent.trim().startsWith(label));const dropdown=group?.querySelector('.bir-nav-dropdown');const href='/ejido-land-baja-california-sur.html#'+anchor;if(!dropdown||dropdown.querySelector('a[href="'+href+'"]'))continue;const a=document.createElement('a');a.href=href;a.textContent=text;dropdown.append(a);}})();

(()=>{const group=[...document.querySelectorAll(".bir-header .bir-nav-links .bir-nav-group")].find(x=>x.querySelector("summary")?.textContent.trim().startsWith("Properties"));const dropdown=group?.querySelector(".bir-nav-dropdown");if(!dropdown)return;let after=dropdown.querySelector('a[href="/las-cascadas-de-pedregal-condos-for-sale.html"]');for(const [label,href] of [["El Tezal condos under $500K", "/el-tezal-condos-for-sale-under-500k.html"], ["Cabo San Lucas condos under $500K", "/cabo-san-lucas-condos-for-sale-under-500k.html"], ["San José condos under $750K", "/san-jose-del-cabo-condos-for-sale-under-750k.html"], ["El Tezal houses under $750K", "/el-tezal-houses-for-sale-under-750k.html"], ["San José houses & villas under $2.5M", "/san-jose-del-cabo-houses-for-sale-under-2-5-million.html"], ["San José land under $500K", "/san-jose-del-cabo-land-for-sale-under-500k.html"]]){let link=dropdown.querySelector('a[href="'+href+'"]');if(!link){link=document.createElement("a");link.href=href;link.textContent=label;if(after)after.after(link);else dropdown.append(link);}after=link;}})();

(() => {
  const properties = [...document.querySelectorAll('.bir-header .bir-nav-links .bir-nav-group')]
    .find(group => group.querySelector('summary')?.textContent.trim().startsWith('Properties'))
    ?.querySelector('.bir-nav-dropdown');
  const cascadas = properties?.querySelector('a[href="/las-cascadas-de-pedregal-condos-for-sale.html"]');
  if (!cascadas) return;
  const path = '/rolling-hills-real-estate.html';
  let rollingHills = properties.querySelector('a[href="' + path + '"]');
  if (!rollingHills) {
    rollingHills = document.createElement('a');
    rollingHills.href = path;
    rollingHills.textContent = 'Rolling Hills Estates';
  }
  if (cascadas.nextElementSibling !== rollingHills) cascadas.after(rollingHills);
})();

(() => {
  const dropdown = [...document.querySelectorAll('.bir-header .bir-nav-links .bir-nav-group')]
    .find(group => group.querySelector('summary')?.textContent.trim().startsWith('Areas & Communities'))
    ?.querySelector('.bir-nav-dropdown');
  if (!dropdown) return;
  const oldPaths = new Set([
    '/cerritos-beach-real-estate.html',
    '/el-pescadero-real-estate.html',
    '/todos-santos-real-estate.html'
  ]);
  const oldLinks = [...dropdown.querySelectorAll('a')]
    .filter(link => oldPaths.has(link.getAttribute('href')));
  const path = '/cerritos-pescadero-todos-santos-mls-search.html';
  let regional = dropdown.querySelector('a[href="' + path + '"]');
  if (!regional) {
    regional = document.createElement('a');
    regional.href = path;
    if (oldLinks.length) oldLinks[0].before(regional);
    else dropdown.append(regional);
  }
  regional.textContent = 'Cerritos, Pescadero & Todos Santos';
  oldLinks.forEach(link => link.remove());
})();
