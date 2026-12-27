// A date in the player's time zone, e.g. "2026-10-11".
export function today(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

// The day's team seed: a hash (FNV-1a) of the date, never 0.
export function dailySeed(date) {
  let hash = 0x811c9dc5;
  for (const ch of `dailyred:${date}`) {
    hash ^= ch.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash || 1;
}

export async function copySeed(seed){const text=String(seed);if(navigator.clipboard?.writeText){try{await navigator.clipboard.writeText(text);return;}catch{}}const input=document.createElement('textarea');input.value=text;input.style.cssText='position:fixed;top:0;left:0;width:1px;height:1px;opacity:0';input.readOnly=true;document.body.append(input);input.select();input.setSelectionRange(0,text.length);const copied=document.execCommand('copy');input.remove();if(!copied)throw Error('Clipboard unavailable. Seed: '+text);}
