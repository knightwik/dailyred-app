// The first-launch address carries a private source in its fragment only.
// Keep it out of GitHub requests, saved stats and the public manifest.
const handoff = new URL('__phone_handoff__/',location.href);
const key = 'dailyred_launch';
const phone = /iPhone|iPod|iPad/.test(navigator.userAgent) ||
  (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1);
export const inSafari = phone && !navigator.standalone && !matchMedia('(display-mode:standalone)').matches;
const valid = value => /^https:\/\/[a-z0-9-]+\.trycloudflare\.com\/[a-f0-9]{64}\/$/.test(value);

function setTicket(value) {
  // Safari copies cookies when adding a web app. Use a narrow, worker-only
  // path so normal page, asset and update requests never send this ticket.
  document.cookie = key+'='+encodeURIComponent(value)+'; Path='+handoff.pathname+
    '; Max-Age='+(value ? 1800 : 0)+'; Secure; SameSite=Strict';
}

export function launchSource() {
  if(!location.hash.startsWith('#open=')) return '';
  const value = new URLSearchParams(location.hash.slice(1)).get('open');
  history.replaceState(null,'',location.pathname+location.search);
  if(!valid(value)) return '';
  if(inSafari) {
    try { setTicket(value); } catch {}
  }
  return value;
}

export async function homeScreenSource() {
  if(inSafari || !phone || !navigator.serviceWorker.controller) return '';
  const frame = document.createElement('iframe');
  frame.hidden = true;
  let timer;
  try {
    const value = await new Promise(resolve=>{
      timer=setTimeout(()=>resolve(''),1500);
      frame.onload=()=>{
        try {
          const cookie = frame.contentDocument.cookie.split('; ').find(item=>item.startsWith(key+'='));
          resolve(cookie ? decodeURIComponent(cookie.slice(key.length+1)) : '');
        } catch { resolve(''); }
      };
      frame.src = handoff.href;
      document.body.append(frame);
    });
    if(valid(value)){
      setTicket('');
      return value;
    }
  } finally {
    clearTimeout(timer);
    frame.remove();
  }
  return '';
}
