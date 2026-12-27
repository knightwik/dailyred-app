const VERSION = 'v31';
const status = document.getElementById('offline-status');
const retry = document.getElementById('offline-retry');
let preparing = false;
let hideTimer;
function showUpdateNotice() {
  const now = Date.now();
  let notice;
  try {
    notice = JSON.parse(localStorage.getItem('dailyred-offline-notice') || 'null');
    if (notice?.version !== VERSION) {
      notice = { version: VERSION, until: now + 10000 };
      localStorage.setItem('dailyred-offline-notice', JSON.stringify(notice));
    }
  } catch { notice = {version: VERSION, until: now + 10000}; }
  clearTimeout(hideTimer);
  status.textContent = 'App saved offline';
  status.hidden = notice.until <= now;
  if (!status.hidden) hideTimer = setTimeout(() => { status.hidden = true; }, notice.until - now);
}
const updatePanel=document.getElementById('app-update'),updateButton=document.getElementById('app-update-button'),updateText=document.getElementById('app-update-text'),updateProgress=document.getElementById('app-update-progress');
let registration,availableWorker,applying=false;
function offerUpdate(){availableWorker=registration?.waiting||availableWorker;if(!availableWorker)return;updatePanel.hidden=false;updateText.textContent='Update available';updateButton.hidden=false;updateButton.disabled=false;}
navigator.serviceWorker?.addEventListener('message',event=>{if(event.data?.type!=='dailyred-update')return;const data=event.data;if(applying){updatePanel.hidden=false;updateProgress.hidden=false;updateProgress.max=data.total;updateProgress.value=data.done;updateText.textContent=data.error?'Download failed — try again':data.done===data.total?'Applying update…':`Updating ${Math.floor(data.done/data.total*100)}%`;if(data.error){applying=false;updateButton.disabled=false;}}else if(!navigator.serviceWorker.controller){status.hidden=false;status.textContent=data.error?'Offline download failed':`Downloading offline app: ${data.done}/${data.total} files`;}});
navigator.serviceWorker?.addEventListener('controllerchange',()=>{if(applying)location.reload();});
updateButton.onclick=()=>{const worker=registration?.waiting||availableWorker;if(worker&&worker.state==='installed'){applying=true;clearTimeout(hideTimer);updateButton.disabled=true;updateText.textContent='Downloading update…';updateProgress.hidden=false;worker.postMessage({type:'download-update'});}else location.reload();};
function watch(worker){if(!worker)return;const check=()=>{if(worker.state==='installed'&&navigator.serviceWorker.controller){availableWorker=worker;offerUpdate();}if(worker.state==='redundant'&&worker===availableWorker){applying=false;updateButton.disabled=false;updateText.textContent='Update failed — try again';}};worker.addEventListener('statechange',check);check();}
async function checkUpdates(){try{const current=await navigator.serviceWorker.getRegistration();if(!current)return;registration=current;registration.addEventListener('updatefound',()=>watch(registration.installing));await registration.update();watch(registration.installing);offerUpdate();}catch{}}
async function prepare(){
 if(preparing)return;preparing=true;retry.hidden=true;
 try{
 if(!isSecureContext||!('serviceWorker'in navigator))throw Error('Open the secure installation link to enable offline play.');
 registration=await navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'});
 registration.addEventListener('updatefound',()=>watch(registration.installing));watch(registration.installing);offerUpdate();
 await navigator.serviceWorker.ready;status.dataset.ready='true';showUpdateNotice();
 }catch(error){status.hidden=false;status.textContent=error.message;retry.hidden=false;}finally{preparing=false;}
}
retry.addEventListener('click',prepare);document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkUpdates();});window.addEventListener('online',checkUpdates);prepare();
