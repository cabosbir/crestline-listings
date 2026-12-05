// A scalar value keeps existing saved searches and filter events compatible.
export function mountPrimaryView(select) {
  const doc=select.ownerDocument;
  const field=doc.createElement('input');field.type='hidden';field.id=select.id;field.name=select.name;field.value=select.value;
  const box=doc.createElement('div');box.className='bir-primary-view';
  const toggle=doc.createElement('button');toggle.type='button';toggle.id='primary-view-toggle';toggle.disabled=true;
  toggle.setAttribute('aria-expanded','false');toggle.setAttribute('aria-controls','primary-view-options');
  const panel=doc.createElement('div');panel.id='primary-view-options';panel.className='bir-primary-view-panel';panel.hidden=true;panel.setAttribute('role','group');panel.setAttribute('aria-label','Primary view choices');
  const hint=doc.createElement('p');hint.id='primary-view-help';hint.className='hint';hint.textContent='Choose one or more. Matches any selected view.';toggle.setAttribute('aria-describedby',hint.id);
  const clear=doc.createElement('button');clear.type='button';clear.className='bir-primary-view-clear';clear.textContent='Any view / Clear choices';
  const done=doc.createElement('button');done.type='button';done.className='bir-primary-view-clear';done.textContent='Done';done.setAttribute('aria-label','Done choosing primary views');
  const choices=doc.createElement('div');choices.className='bir-primary-view-choices';panel.append(clear,choices,done);box.append(field,toggle,panel,hint);
  const label=doc.querySelector('label[for="'+select.id+'"]');if(label)label.htmlFor=toggle.id;
  select.replaceWith(box);
  const css=doc.createElement('style');css.textContent='.bir-primary-view{position:relative}.bir-primary-view>button{display:block;width:100%;text-align:left;min-height:44px;padding:10px 30px 10px 10px;border:1px solid #b4c5c3;color:#183d49;position:relative;overflow-wrap:anywhere}.bir-primary-view>button:after{content:"⌄";position:absolute;right:10px;top:10px}.bir-primary-view>button:disabled{background:#f1f3f1;color:#82918f;cursor:not-allowed}.bir-primary-view-panel{border:1px solid #b4c5c3;border-radius:5px;background:white;margin-top:5px;padding:6px}.bir-primary-view-panel[hidden]{display:none!important}.bir-primary-view-clear{width:100%;font-size:14px;min-height:44px}.bir-primary-view-choices{max-height:264px;overflow-y:auto;overscroll-behavior:contain}.bir-primary-view-choices label{display:flex;align-items:center;gap:10px;min-height:44px;margin:0;padding:8px;font-size:16px;font-weight:400;cursor:pointer}.bir-primary-view-choices label:hover{background:#edf4f1}.bir-primary-view-choices input[type=checkbox]{width:18px;height:18px;flex:none;accent-color:#12666a}.bir-primary-view .hint{font-size:12px;line-height:1.4;margin:5px 0 0;color:#526663}.bir-primary-view-choices input:focus-visible{outline:3px solid #d79a38;outline-offset:3px}';doc.head.append(css);
  let values=[];
  const selected=()=>new Set(field.value?field.value.split('|'):[]);
  function close(){panel.hidden=true;toggle.setAttribute('aria-expanded','false');}
  function sync(){
    const chosen=selected();
    // Keep a saved choice visible even if today's inventory has none of it.
    const available=[...new Set([...values,...chosen])].filter(Boolean);
    choices.replaceChildren();
    for(const value of available){
      const row=doc.createElement('label'),check=doc.createElement('input'),text=doc.createElement('span');check.type='checkbox';check.value=value;check.checked=chosen.has(value);text.textContent=value;row.append(check,text);choices.append(row);
      check.addEventListener('input',event=>{event.stopPropagation();const next=selected();if(check.checked)next.add(value);else next.delete(value);field.value=[...next].join('|');updateSummary();field.dispatchEvent(new Event('input',{bubbles:true}));});
    }
    updateSummary();
  }
  function updateSummary(){const chosen=[...selected()];toggle.textContent=chosen.length?chosen.join(', '):'Any';}
  toggle.addEventListener('click',()=>{panel.hidden=!panel.hidden;toggle.setAttribute('aria-expanded',String(!panel.hidden));});
  clear.addEventListener('click',()=>{field.value='';sync();field.dispatchEvent(new Event('input',{bubbles:true}));close();toggle.focus();});
  done.addEventListener('click',()=>{close();toggle.focus();});
  box.addEventListener('keydown',event=>{if(event.key==='Escape'&&!panel.hidden){event.preventDefault();close();toggle.focus();}});
  // This inline disclosure stays open while using scrollbars or moving focus.
  // Close only through the explicit controls, Escape, reset or saved-search restore.
  sync();
  return {sync,close,setOptions(next){values=next;sync();}};
}
