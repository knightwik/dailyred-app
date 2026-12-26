import {launchSource,homeScreenSource,inSafari} from './handoff.js';
const source = launchSource();
const manual = new URLSearchParams(location.search).has('setup');
const $ = id => document.getElementById(id);
const start = $('start'), code = $('code'), status = $('status'), progress = document.querySelector('progress');
const folder = $('folder');
$('local').hidden = !('webkitdirectory' in folder);
const root = new URL('./',location.href);
const pointer = new URL('active-install',root).href;
const prefix = 'dr-files:' + root.pathname + ':';
const keys = ['stats','match-history','speed','volume','muted','landscape-touch'];
$('manual').hidden = !manual;
let storage, installed, release;
async function prepare(){
  if(!navigator.serviceWorker || !window.caches) throw Error('Use a regular Safari or Chrome window with storage enabled.');
  await navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'});
  await navigator.serviceWorker.ready;
  if(!navigator.serviceWorker.controller) await new Promise(resolve=>navigator.serviceWorker.addEventListener('controllerchange',resolve,{once:true}));
  storage = await caches.open('dr-install:' + root.pathname);
  installed = await (await storage.match(pointer))?.text();
  release = await (await fetch('./release.json',{cache:'no-store'})).json();
  if(installed){
    const cache = await caches.open(installed);
    const complete = (await cache.keys()).length >= release.files.length && await cache.match(new URL('index.html',root).href);
    if(complete && !manual) return location.reload();
    if(complete) {
      $('heading').textContent = 'Update or restore';
      $('hint').textContent = 'Paste a new private link to update the files, or a backup to restore your record. Updates keep your current stats.';
      $('back').hidden = false;
      start.textContent = 'Apply';
    } else {
      installed = null;
      $('hint').textContent = 'Some files are missing. Select the game files again to repair them. Your stats stay on this device.';
    }
  }
  if(!manual){
    const address = source || await homeScreenSource();
    if(address){
      start.disabled = false;
      code.value = address;
      return apply(true);
    }
    status.textContent = 'Open your private launch link once on this device to load Daily Red.';
    $('recover').hidden=false;
    return;
  }
  status.textContent = '';
  start.disabled = false;
}
prepare().catch(()=>{status.textContent='Could not open Daily Red. Check your connection and reopen the app.'; $('recover').hidden=manual;});

function checkedData(data){
  const invalid = ()=>{throw Error('Invalid backup. Copy the transfer again.');};
  const result = {};
  for(const key of keys){
    const raw = data[key];
    if(raw==null) continue;
    if(typeof raw!=='string') invalid();
    if(key==='stats'){
      const s=JSON.parse(raw);
      if(!s || !['wins','losses','winStreak','dayStreak'].every(k=>Number.isSafeInteger(s[k]) && s[k]>=0) ||
         ![null,'won','lost'].includes(s.lastResult) || s.pending!=null ||
         (s.lastPlayed!==null && !/^\d{4}-\d{2}-\d{2}$/.test(s.lastPlayed))) invalid();
      result[key]=JSON.stringify({wins:s.wins,losses:s.losses,winStreak:s.winStreak,dayStreak:s.dayStreak,lastPlayed:s.lastPlayed,lastResult:s.lastResult,pending:null});
    } else if(key==='match-history'){
      const history=JSON.parse(raw);
      if(!Array.isArray(history)||history.length>10) invalid();
      const team = list=>{
        if(!Array.isArray(list)||list.length>6) invalid();
        return list.map(m=>{
          if(!Number.isInteger(m.id)||m.id<0||m.id>65535) invalid();
          return {id:m.id,fainted:!!m.fainted,shiny:!!m.shiny};
        });
      };
      result[key]=JSON.stringify(history.map(run=>{
        if(!Number.isInteger(run.seed)||run.seed<1||run.seed>4294967295||!['won','lost'].includes(run.result)) invalid();
        return {id:String(run.id).slice(0,100),time:Number(run.time)||0,seed:run.seed,practice:!!run.practice,result:run.result,player:team(run.player),enemy:team(run.enemy)};
      }));
    } else {
      if(key==='speed'?!['1','2','4'].includes(raw):key==='volume'?!/^(100|[1-9]?\d)$/.test(raw):!['true','false'].includes(raw)) invalid();
      result[key]=raw;
    }
  }
  return result;
}
function localFiles(){
  if(!folder.files.length) return null;
  const files = new Map();
  for(const file of folder.files){
    const path = file.webkitRelativePath;
    const split = path.indexOf('/');
    if(split < 1) throw Error('Select the web folder with its subfolders.');
    files.set(path.slice(split+1),file);
  }
  if(release.files.some(([path])=>!files.has(path))) throw Error('Select the complete DailyRed web folder, including game and vendor.');
  return files;
}

async function install(source,local){
  if(!local && !/^https:\/\/[a-z0-9-]+\.trycloudflare\.com\/[a-f0-9]{64}\/$/.test(source)) throw Error('Paste the full private link or transfer code.');
  const name = prefix + release.version + '-' + crypto.randomUUID();
  const cache = await caches.open(name);
  progress.hidden=false;
  progress.max=release.files.length;
  progress.value=0;
  const abort = new AbortController();
  const timer = setTimeout(()=>abort.abort(),120000);
  try {
    const files=[...release.files];
    const worker = async()=>{
      while(files.length){
        const [path,hash,type] = files.shift();
        let bytes;
        if(local){
          bytes=await local.get(path).arrayBuffer();
        } else {
          const response=await fetch(source+path,{credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:abort.signal,cache:'no-store'});
          if(!response.ok) throw Error('The private link is unavailable. Check that your PC is online.');
          bytes=await response.arrayBuffer();
        }
        const digest=await crypto.subtle.digest('SHA-256',bytes);
        const id=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
        if(id!==hash) throw Error('File version mismatch. Reopen the app online and try again.');
        await cache.put(new URL(path,root).href,new Response(bytes,{headers:{'Content-Type':type,'Referrer-Policy':'no-referrer'}}));
        progress.value++;
        status.textContent='Loading Daily Red · '+Math.round(100*progress.value/progress.max)+'%';
      }
    };
    await Promise.all([worker(),worker(),worker()]);
    return name;
  } catch(error) {
    abort.abort();
    await caches.delete(name);
    throw error;
  } finally { clearTimeout(timer); }
}
start.onclick = () => apply(false);
async function apply(automatic){
  start.disabled=true;
  let staged;
  try {
    const text = code.value.trim();
    const local = localFiles();
    if((!text && !local) || text.length>100000) throw Error('Paste a code or link, or choose your local web folder.');
    const packet = text.startsWith('{') ? JSON.parse(text) : {format:'dailyred-1',source:text};
    if(packet.format!=='dailyred-1') throw Error('That is not a Daily Red transfer.');
    const data=packet.data ? checkedData(packet.data) : {};
    if(!local && !packet.source && !installed) throw Error('Choose your web folder with this backup, or install from your private link first.');
    if(!automatic && inSafari && !confirm('Safari and Home Screen can have separate storage. Continue in Safari only?')) return;
    const before = Object.fromEntries(Object.keys(data).map(k=>[k,localStorage.getItem('dailyred-'+k)]));
    const replace = ['stats','match-history'].some(k=>before[k] && data[k]!==before[k]);
    if(replace && !confirm('Replace the existing Daily Red record on this device with the pasted backup?')) return;
    if(local || packet.source) staged = await install(packet.source,local);
    try {
      for(const [k,value] of Object.entries(data)) localStorage.setItem('dailyred-'+k,value);
      if(staged) await storage.put(pointer,new Response(staged));
    } catch(error) {
      for(const [k,value] of Object.entries(before)){
        if(value===null) localStorage.removeItem('dailyred-'+k);
        else localStorage.setItem('dailyred-'+k,value);
      }
      throw error;
    }
    if(staged && installed && installed.startsWith(prefix)) await caches.delete(installed).catch(()=>{});
    code.value='';
    location.replace(root.href);
  } catch(error) {
    if(staged) await caches.delete(staged);
    if(automatic) $('recover').hidden=false;
    progress.hidden=true;
    status.textContent = error instanceof SyntaxError ? 'Incomplete transfer. Copy the entire code again.' :
      error instanceof TypeError || error.name==='AbortError' ? 'Could not reach your private link. Keep the PC awake and check your connection.' : error.message;
  } finally { start.disabled=false; }
};
