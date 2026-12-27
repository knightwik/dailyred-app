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
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return builds.has(Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2,'0')).join(''));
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
  }
  if (normal) {
    const el = document.documentElement;
    el.style.setProperty('--sprites', 'url("' + normal + '")');
    el.style.setProperty('--shiny', 'url("' + (shiny || normal) + '")');
    el.classList.add('has-sprites');
  }
}

export async function prepareGame(ready) {
  const input = document.getElementById('game-input');
  const note = document.getElementById('local-note');
  async function finish() {
    try { await artwork(); } catch { /* Text roster is always available. */ }
    ready();
  }
  try {
    if (bundled || await restore()) return finish();
  } catch {
    note.textContent = 'Allow site storage and reopen the app to save your game file.';
  }
  document.getElementById('local-files').hidden = false;
  input.onchange = async () => {
    const files = Array.from(input.files);
    if (!files.length) return;
    input.disabled = true;
    note.textContent = 'Checking file…';
    try {
      const rom = files.find(file => /\.gba(\.gz)?$/i.test(file.name));
      if (!await supported(rom)) {
        note.textContent = 'Choose the matching Daily Red build (.gba or .gba.gz). A standard FireRed file won’t work.';
        return;
      }
      storage = await caches.open(media);
      for (const file of files) {
        if (/^(red|team-sprites(-shiny)?)\.png$/.test(file.name) && file.size < 2097152) {
          await storage.put(url('game/' + file.name), new Response(file, {headers:{'Content-Type':'image/png'}}));
        }
      }
      await storage.put(url(game), new Response(rom));
      await finish();
    } catch {
      note.textContent = 'Couldn’t save the file. Check free space and site storage, then try again.';
    } finally {
      input.value = '';
      input.disabled = false;
    }
  };
}
