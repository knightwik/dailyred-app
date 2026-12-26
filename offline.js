import {launchSource} from './handoff.js';
launchSource();
const status = document.getElementById('offline-status');
status.dataset.ready='true';
status.hidden=true;
async function refresh(){
  try {
    const worker=await navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'});
    await worker.update();
  } catch { /* Offline launch uses this device's files. */ }
}
refresh();
document.addEventListener('visibilitychange',()=>{ if(!document.hidden) refresh(); });
navigator.serviceWorker.addEventListener('controllerchange',()=>{
  const panel=document.getElementById('app-update');
  panel.hidden=false;
  document.getElementById('app-update-button').onclick=()=>location.reload();
});
