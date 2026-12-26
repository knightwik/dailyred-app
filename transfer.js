const section=document.querySelector('.match-history');
const actions=document.createElement('div');
actions.style.cssText='display:flex;gap:8px;flex-wrap:wrap;margin:12px 0';
const note=document.createElement('p');
note.setAttribute('role','status');
function button(label,handler){
  const el=document.createElement('button');
  el.className='button button-quiet';
  el.type='button';
  el.style.cssText='font:600 13px system-ui;padding:10px;border:1px solid #89779e;min-height:44px';
  el.textContent=label;
  el.onclick=handler;
  actions.append(el);
}
button('Copy backup',async()=>{
  const keys=['stats','match-history','speed','volume','muted','landscape-touch'];
  const data=Object.fromEntries(keys.map(key=>[key,localStorage.getItem('dailyred-'+key)]));
  const text=JSON.stringify({format:'dailyred-1',data});
  try {
    await navigator.clipboard.writeText(text);
    note.textContent='Backup copied. Paste it into Notes.';
  } catch {window.prompt('Copy your Daily Red backup',text);}
});
button('Update or restore',()=>location.assign('./?setup=1'));
section.querySelector('h2').after(actions,note);
