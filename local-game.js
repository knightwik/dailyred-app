// GitHub Pages hosts the frontend. A game selected in Files stays in this browser.
const bundled = document.documentElement.hasAttribute('data-bundled');
const root = new URL('./', location.href);
const media = 'dr-media:' + root.pathname;
const game = 'game/dailyred.gba.gz';
const url = path => new URL(path, root).href;
let storage;

// These builds use the RAM layout in team-reference.js. A stock ROM is incompatible.
const builds = new Set([
  '157989bc820ed1c23b54e61737b84e08fa1d1dfda1e77667dcb27603c9476456',
  '3d17085623c9defe9464aa634c6192ef59f8444bb1c08ce1025af5b9410c104d'
]);
async function supported(file) {
  if (!file || file.size > 32 * 1024 * 1024) return false;
  return builds.has(await fingerprint(file));
}
async function fingerprint(file) {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2,'0')).join('');
}

export async function readGame(path) {
  if (bundled) return fetch(path);
  const response = await storage.match(url(path));
  if (!response) throw Error('Game file missing. Reload to choose it again.');
  return response;
}

async function restore() {
  storage = await caches.open(media);
  if (await storage.match(url(game))) return true;
  // The old launcher wrote a pointer only after verifying the complete file set.
  const index = await caches.open('dr-install:' + root.pathname);
  const name = await (await index.match(url('active-install')))?.text();
  if (!name?.startsWith('dr-files:' + root.pathname + ':')) return false;
  const previous = await caches.open(name);
  const rom = await previous.match(url(game));
  if (!rom || !await supported(await rom.blob())) return false;
  storage = previous;
  return true;
}

async function artwork() {
  const image = async file => {
    const path = 'game/' + file;
    if (bundled) return path;
    const entry = await storage.match(url(path));
    return entry && URL.createObjectURL(await entry.blob());
  };
  const [title, normal, shiny] = await Promise.all(['red.png','team-sprites.png','team-sprites-shiny.png'].map(image));
  if (title) {
    const sprite = document.querySelector('.red-sprite');
    sprite.src = title;
    sprite.hidden = false;
    const heading = document.getElementById('menu-title');
    if (heading.textContent === 'Daily Red') heading.hidden = true;
  }
  if (normal) {
    const el = document.documentElement;
    el.style.setProperty('--sprites', 'url("' + normal + '")');
    el.style.setProperty('--shiny', 'url("' + (shiny || normal) + '")');
    el.classList.add('has-sprites');
  }
  return Boolean(title && normal && shiny);
}

// Read only the four known files. Never extract paths to disk or fetch a decoder.
const images = new Map([
  ['red.png','4442795842373b5045041f7207619799160edcc9e0124e19996e46401ed149f0'],
  ['team-sprites.png','ca7ccb91f0481ea6963bf6f0d9578c2d9683f60b035802c8c032e866df3eb746'],
  ['team-sprites-shiny.png','7530518b7ca2fbf1c616be1a0396f8cb659cc79df7759ed4eaf4ff9161331d8d']
]);

async function unzip(file) {
  if (file.size > 40 * 1024 * 1024) throw Error();
  const data = new DataView(await file.arrayBuffer());
  const u16 = i => data.getUint16(i,true);
  const u32 = i => data.getUint32(i,true);
  let end = file.size - 22;
  while (end >= Math.max(0,file.size-65557) && u32(end)!==0x06054b50) end--;
  if (end < 0 || u32(end)!==0x06054b50 || u16(end+10)>128) throw Error();
  let offset = u32(end+16);
  const found = new Map();
  const decoder = new TextDecoder();
  for (let n=0; n<u16(end+10); n++) {
    const i = offset;
    if (u32(i)!==0x02014b50) throw Error();
    const length = u16(i+28);
    offset += 46 + length + u16(i+30) + u16(i+32);
    const name = decoder.decode(new Uint8Array(data.buffer,i+46,length))
      .replaceAll('\\','/').replace(/^(?:\.\/)?(?:game\/)?/i,'').toLowerCase();
    const isGame = /^dailyred\.gba(?:\.gz)?$/.test(name);
    if (!isGame && !images.has(name)) continue;
    const key = isGame ? 'rom' : name;
    const local = u32(i+42), method = u16(i+10), size = u32(i+24);
    if (found.has(key) || u32(local)!==0x04034b50 || (u16(i+8)&1) ||
        ![0,8].includes(method) || size > (isGame ? 32 : 2)*1048576) throw Error();
    const start = local + 30 + u16(local+26) + u16(local+28);
    const stop = start + u32(i+20);
    if (stop > u32(end+16)) throw Error();
    let stream = file.slice(start,stop).stream();
    if (method===8) stream = stream.pipeThrough(new DecompressionStream('deflate-raw'));
    const reader = stream.getReader();
    const bytes = new Uint8Array(size);
    let used = 0;
    for (;;) {
      const {done,value} = await reader.read();
      if (done) break;
      if (used+value.length > size) { await reader.cancel(); throw Error(); }
      bytes.set(value,used);
      used += value.length;
    }
    const entry = new File([bytes],name);
    if (used!==size || (isGame ? !await supported(entry) : await fingerprint(entry)!==images.get(name))) throw Error();
    found.set(key,entry);
  }
  if (found.size!==4) throw Error();
  return [...found.values()];
}

export async function prepareGame(ready) {
  const input = document.getElementById('game-input');
  const extra = document.getElementById('art-input');
  const panel = document.getElementById('art-import');
  let installed = false;
  async function finish() {
    let complete = false;
    try { complete = await artwork(); } catch { /* Text roster remains usable. */ }
    panel.hidden = bundled || complete;
    if (!installed) ready();
    installed = true;
  }
  async function select(picker, note) {
    let files = Array.from(picker.files);
    if (!files.length) return;
    picker.disabled = true;
    note.textContent = 'Checking files…';
    try {
      const archive = files.find(file=>/\.zip$/i.test(file.name));
      if (archive) {
        try { files = await unzip(archive); }
        catch {
          note.textContent = 'Couldn’t read the full DailyRed-game.zip. Try the original ZIP.';
          return;
        }
      }
      const rom = files.find(file=>/\.gba(\.gz)?$/i.test(file.name));
      if (!archive && !installed && !await supported(rom)) {
        note.textContent = 'Choose DailyRed-game.zip or the matching Daily Red game file.';
        return;
      }
      const art = files.filter(file=>images.has(file.name) && file.size < 2097152);
      if (!art.length && installed) {
        note.textContent = 'Choose DailyRed-game.zip or a missing PNG.';
        return;
      }
      if (!installed) storage = await caches.open(media);
      for (const file of art) {
        await storage.put(url('game/'+file.name),new Response(file,{headers:{'Content-Type':'image/png'}}));
      }
      // Keep an existing installation intact. On first import, commit the ROM last.
      if (!installed) await storage.put(url(game), new Response(rom));
      note.textContent = '';
      await finish();
    } catch {
      note.textContent = 'Couldn’t save files. Check free space and site storage.';
    } finally {
      picker.value = '';
      picker.disabled = false;
    }
  }
  const note = document.getElementById('local-note');
  input.onchange = () => select(input,note);
  extra.onchange = () => select(extra,document.getElementById('art-note'));
  try {
    if (bundled || await restore()) return finish();
  } catch {
    note.textContent = 'Allow site storage and reopen the app to save your game file.';
  }
  document.getElementById('local-files').hidden = false;
}
