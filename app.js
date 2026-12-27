import {today, dailySeed, copySeed} from "./daily.js";
import {prepareGame} from "./local-game.js";
import { Nostalgist } from './vendor/nostalgist.js';
import { loadGameFiles } from './game-files.js';
import { injectConfig, parseSeed } from './rom-config.js';
import { createGameLink, PHASE, RESULT } from './game-link.js';
import { createPartyReader, createTeamPanel } from './team.js';
import { createLandscapeTouch } from './touch-controls.js';
import { manageEmulatorPerformance } from './emulator-performance.js';


const $ = (id) => document.getElementById(id);
const app = document.querySelector('.app');
const screen = $('screen');
const ui = {
  play: $('play'),
  practiceOptions: $('practice-options'),
  todayTeam: $('practice-team-today'),
  randomTeam: $('practice-team-random'),
  restartPractice: $('practice-restart'),
  back: $('back-daily'),
  retry: $('retry'),
  fullscreen: $('fullscreen'),
  team: $('team'),
  speed: $('speed'),speed4:$('speed4'),seedCopy:$('seed-copy'),desktopSeedCopy:$('seed-copy-desktop'),
  touch: $('touch-mode'),
  loadingText: $('loading-text'),
  loadingDetail: $('loading-detail'),
  meter: $('meter'),
  errorText: $('error-text'),
};

// Only the current run is held in memory. Remove records from earlier releases.
try {
  localStorage.removeItem('dailyred-stats');
  localStorage.removeItem('dailyred-match-history');
} catch {}
const params = new URLSearchParams(location.search);
let practiceSeed = parseSeed(params.get('seed'));
let practiceRandom = practiceSeed === null && params.get('practice') === 'random';
let gameAvailable = false;
let currentSeed = null;
let emu = null;
let readGame = null;
let pollTimer = null;
let starting = false;
let readParty = null;
function savedSpeed(){try{const rate=Number(localStorage.getItem('dailyred-speed'));return [2,4].includes(rate)?rate:1;}catch{return 1;}}
let speedMultiplier=savedSpeed();
let performanceControl = null;
const teamDialog = $('team-dialog');
const renderTeam = createTeamPanel(teamDialog);

// RetroArch opens a Web Audio context for each emulator and never closes it,
// so a restart would leave one running (and browsers cap how many a page can
// have). Track the contexts the emulator creates and close them on exit.
const audioContexts = [];
const volume = $('volume'), mute = $('mute');
let muted = false;
try {
  const saved = Number(localStorage.getItem('dailyred-volume'));
  if (saved > 0 && saved <= 100) volume.value = saved;
  muted = localStorage.getItem('dailyred-muted') === 'true';
} catch {}
let previousVolume = volume.valueAsNumber;
function updateAudio() {
  const level = muted ? 0 : volume.valueAsNumber / 100;
  for (const ctx of audioContexts) {
    ctx.output.gain.setTargetAtTime(level, ctx.currentTime, 0.012);
  }
  mute.setAttribute('aria-pressed', String(muted));
  mute.title = muted ? 'Unmute' : 'Mute';
  volume.setAttribute('aria-valuetext', volume.value + '%' + (muted ? ' (muted)' : ''));
  try {
    localStorage.setItem('dailyred-volume', String(previousVolume));
    localStorage.setItem('dailyred-muted', String(muted));
  } catch {}
}
volume.addEventListener('input', () => {
  muted = volume.valueAsNumber === 0;
  if (!muted) previousVolume = volume.valueAsNumber;
  updateAudio();
});
volume.addEventListener('keydown', event => event.stopPropagation());
onClick(mute, () => {
  muted = !muted;
  if (!muted) volume.value = previousVolume;
  updateAudio();
});
updateAudio();
const NativeAudioContext = window.AudioContext;
if (NativeAudioContext) {
  window.AudioContext = class extends NativeAudioContext {
    constructor(...args) {
      super(...args);
      this.output = this.createGain();
      this.output.gain.value = muted ? 0 : volume.valueAsNumber / 100;
      this.output.connect(super.destination);
      audioContexts.push(this);
    }
    // All RetroArch buffers feed the same gain, including after a restart.
    get destination() { return this.output ?? super.destination; }
  };
}

function setState(state) {
  app.dataset.state = state;
  const playing = state === 'playing';
  const title = state === 'title';
  const ready = title && gameAvailable;
  $('team-choices').hidden = $('custom-seed-form').hidden = !ready;
  $('local-files').hidden = !title || gameAvailable;
  ui.practiceOptions.hidden = !playing;
  const choices = title ? $('team-choices') : ui.practiceOptions;
  choices.append(ui.todayTeam, ui.randomTeam);
  ui.todayTeam.hidden = title ? !practiceRandom && practiceSeed === null : currentSeed === dailySeed(today());
  ui.randomTeam.hidden = title && practiceRandom;
  ui.restartPractice.hidden = !playing;
  ui.back.hidden = !(playing || state === 'error');
  ui.fullscreen.hidden = !playing || !document.fullscreenEnabled;
  ui.fullscreen.disabled = ui.fullscreen.hidden;
  $('sound-controls').hidden = !(playing || title);
  ui.team.hidden = !playing;
  ui.team.disabled = !playing || !readParty?.();
  ui.speed4.hidden = ui.speed4.disabled = !playing;
  ui.seedCopy.disabled = ui.desktopSeedCopy.hidden = !playing;
  document.querySelector('.speed-controls').hidden = !playing;
  ui.speed.hidden = !playing;
  ui.speed.disabled = !playing;
  touchControls?.refresh();
}

// --- Title card ------------------------------------------------------------------

function renderTitle(result = '') {
  ui.play.textContent = practiceRandom ? 'Random team' : practiceSeed !== null ? 'Play seed ' + practiceSeed : 'Today’s team';
  $('menu-title').textContent = result || 'Daily Red';
  $('menu-title').hidden = !result && !document.querySelector('.red-sprite').hidden;
}

// --- Running the game --------------------------------------------------------------

const megabytes = (n) => (n / 1048576).toFixed(1);

function checkBrowser() {
  if (typeof WebAssembly !== 'object' || typeof DecompressionStream !== 'function') {
    throw new Error("This browser can't run the game. Use a recent version of Chrome, Edge, Firefox or Safari.");
  }
}

function stopEmulator() {
  touchControls.reset();
  performanceControl?.stop();
  performanceControl = null;
  if (teamDialog.open) teamDialog.close();
  readParty = null;

  clearInterval(pollTimer);
  pollTimer = null;
  readGame = null;
  if (emu) {
    try {
      emu.exit();
    } catch (err) {
      console.warn('Emulator exit failed', err);
    }
    emu = null;
  }
  for (const ctx of audioContexts.splice(0)) ctx.close().catch(() => {});
}

function randomSeed() {
  const value = new Uint32Array(1);
  do { crypto.getRandomValues(value); } while (!value[0] || value[0] === currentSeed);
  return value[0];
}

async function startRun({ reuseSeed = false } = {}) {
  if (starting || !gameAvailable) return;
  starting = true;
  try {
    checkBrowser();
    stopEmulator();
    setState('loading');
    ui.loadingText.textContent = 'Loading game';
    ui.loadingDetail.textContent = '';
    const files = await loadGameFiles((loaded, total) => {
      ui.meter.style.width = total ? `${Math.min(100, (loaded / total) * 100)}%` : '50%';
      ui.loadingDetail.textContent = total ? `${megabytes(loaded)} of ${megabytes(total)} MB` : `${megabytes(loaded)} MB`;
    });

    const seed = reuseSeed && currentSeed !== null ? currentSeed :
      practiceRandom ? randomSeed() : practiceSeed ?? dailySeed(today());
    currentSeed = seed;
    const rom = injectConfig(files.rom, {seed, daily:true});

    ui.loadingText.textContent = 'Starting the emulator';
    ui.loadingDetail.textContent = '';
    ui.meter.style.width = '100%';

    const canvas = document.createElement('canvas');
    canvas.className = 'game-canvas';
    screen.prepend(canvas);
    emu = await Nostalgist.launch({
      core: 'mgba',
      element: canvas,
      size: { width: 720, height: 480 }, // the runtime also follows the display size
      rom: { fileName: 'dailyred.gba', fileContent: new Blob([rom]) },
      // Emscripten otherwise exits when pausing drops its keep-alive count
      // to zero. Explicit stop/exit still tears down each run.
      emscriptenModule: { noExitRuntime: true },
      resolveCoreJs: () => files.coreJs,
      resolveCoreWasm: () => files.coreWasm,
      retroarchConfig: {
        audio_mute_enable: false,
        fastforward_ratio: 0.0, // manageEmulatorPerformance supplies a yielding 2× limit
        notification_show_fast_forward: false,
        // The site never makes save states itself; uncompressed ones let the
        // debugging tools in tests/ read the game's RAM.
        savestate_file_compression: false,
        savestate_thumbnail_enable: false,
      },
    });

    readGame = createGameLink(emu, seed);
    readParty = createPartyReader(emu, seed);
    performanceControl = manageEmulatorPerformance(emu, () => {
      if (!readParty?.()) return false;
      ui.team.disabled = false;
      return true;
    });
    performanceControl.setSpeed(speedMultiplier);
    refreshSpeed();
    touchControls.attach(emu,seed);
    pollTimer = setInterval(watchGame, 500);
    setState('playing');
    wakeControls();
    if (document.hidden) pauseGame();
  } catch (err) {
    console.error(err);
    stopEmulator();
    // fetch() rejects with a TypeError when the network itself fails.
    const hint = err instanceof TypeError ? ' Check your connection and try again.' : '';
    ui.errorText.textContent = `${err?.message || err}${hint}`;
    setState('error');
  } finally {
    starting = false;
  }
}

function watchGame() {
  if (teamDialog.open || document.hidden || performanceControl?.paused) return;
  let status;
  try {
    status = readGame?.();
  } catch {
    return;
  }
  if (!status) return;
  // Check the party until generation completes; decode a fresh snapshot
  // only when Team is opened, not twice a second throughout the battle.
  if (ui.team.disabled) ui.team.disabled = !readParty?.();
  if (status.phase < PHASE.RESULT) return;
  // Return before the ROM's cumulative record screen. Never persist a result.
  const message = status.result === RESULT.WON ? 'Victory' : status.result === RESULT.LOST ? 'Defeat' : '';
  stopEmulator();
  renderTitle(message);
  setState('title');
}

// --- Toolbar ---------------------------------------------------------------------

// Buttons keep focus after a click, and Enter is the game's Start button, so
// hand focus back to the page to avoid triggering the button again.
function onClick(button, handler) {
  button.addEventListener('click', () => {
    button.blur();
    handler();
  });
}

onClick(ui.play, startRun);
onClick(ui.retry, () => startRun({ reuseSeed: true }));
function choosePractice(mode) {
  if (starting) return;
  practiceSeed = null;
  practiceRandom = mode === 'random';
  history.replaceState(null, '', '?practice=' + mode);
  startRun();
}
onClick(ui.todayTeam, () => choosePractice('today'));
onClick(ui.randomTeam, () => choosePractice('random'));
onClick(ui.restartPractice, () => startRun({ reuseSeed: true }));
onClick(ui.back, () => {
  if (starting) return;
  stopEmulator();
  practiceSeed = currentSeed = null;
  practiceRandom = false;
  history.replaceState(null, '', location.pathname);
  renderTitle();
  setState('title');
});

onClick(ui.fullscreen, () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else $('console').requestFullscreen().catch(() => {});
});

function refreshSpeed(){for(const [button,rate] of [[ui.speed,2],[ui.speed4,4]]){button.setAttribute('aria-pressed',String(speedMultiplier===rate));button.setAttribute('aria-label',speedMultiplier===rate?`${rate}× speed active. Return to normal speed`:`Enable ${rate}× speed`);}}
function setSpeed(rate){speedMultiplier=speedMultiplier===rate?1:rate;try{localStorage.setItem('dailyred-speed',String(speedMultiplier));}catch{}performanceControl?.setSpeed(speedMultiplier);refreshSpeed();}
onClick(ui.speed,()=>setSpeed(2));onClick(ui.speed4,()=>setSpeed(4));
for(const button of [ui.seedCopy,ui.desktopSeedCopy])onClick(button,async()=>{if(!currentSeed)return;try{await copySeed(currentSeed);button.textContent='Copied';setTimeout(()=>button.textContent='Seed',1500);}catch(error){button.textContent=String(currentSeed);}});
$('custom-seed-form').addEventListener('submit',event=>{event.preventDefault();const input=$('custom-seed'),seed=parseSeed(input.value);input.setCustomValidity(seed===null?'Enter a seed from 1 to 4294967295.':'');if(seed===null)return input.reportValidity();input.blur();event.submitter?.blur();practiceSeed=seed;practiceRandom=false;const url=new URL(location.href);url.search='?seed='+seed;history.replaceState(null,'',url);renderTitle();startRun();});
$('custom-seed').addEventListener('input',()=> $('custom-seed').setCustomValidity(''));

onClick(ui.team, () => {
  const snapshot = readParty?.();
  if (!snapshot || !emu) return;
  setDirection(null);
  for (const button of document.querySelectorAll('[data-button]')) {
    button.classList.remove('is-down');
    emu.pressUp(button.dataset.button);
  }
  pauseGame();
  renderTeam(snapshot);
  teamDialog.showModal();
  teamDialog.scrollTop = 0;
});
for (const button of teamDialog.querySelectorAll('[data-close-team]')) onClick(button, () => teamDialog.close());
let outsideTeam=false;const outside=event=>{const r=teamDialog.getBoundingClientRect();return event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom;};teamDialog.addEventListener('pointerdown',event=>outsideTeam=outside(event));teamDialog.addEventListener('click',event=>{if(outsideTeam&&outside(event))teamDialog.close();outsideTeam=false;});
teamDialog.addEventListener('close', () => {
  if (emu && !document.hidden) resumeGame();
  ui.team.focus({ preventScroll: true });
});

document.addEventListener('fullscreenchange', () => {
  ui.fullscreen.textContent = document.fullscreenElement ? 'Exit full screen' : 'Full screen';
});

// Don't let arrow keys and space scroll the page while playing.
window.addEventListener('keydown', (event) => {
  if (app.dataset.state === 'playing' && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(event.key)) {
    event.preventDefault();
  }
});

function pauseGame() {
  touchControls.cancel();
  setDirection(null);
  if (!emu) return;
  performanceControl?.pause();
}
function resumeGame() {
  if (document.hidden || teamDialog.open) return;
  performanceControl?.resume();
  resumeAudio();
}

// Stop both the core and its browser loop while hidden, including iOS
// home-screen background/page-cache transitions.
document.addEventListener('visibilitychange', () => {
  if (!emu) return;
  if (document.hidden) pauseGame();
  else resumeGame();
});
window.addEventListener('pagehide', pauseGame);
window.addEventListener('pageshow', resumeGame);

// Browsers start audio suspended unless it begins during a click; the
// emulator starts after the download, so resume it on the next interaction.
function resumeAudio() {
  if (!emu || document.hidden || teamDialog.open || performanceControl?.paused) return;
  for (const ctx of audioContexts) {
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  }
}
window.addEventListener('pointerdown', resumeAudio);
window.addEventListener('keydown', resumeAudio);

// Safari can start a selection/loupe gesture on the canvas as well as text.
// Keep native clicks on toolbar/dialog buttons and scrolling in the team panel.
const consoleElement = $('console');
for (const name of ['contextmenu', 'selectstart', 'dragstart']) {
  consoleElement.addEventListener(name, event => {
    if (matchMedia('(pointer: coarse)').matches) event.preventDefault();
  });
}
consoleElement.addEventListener('touchstart', event => {
  if (!matchMedia('(pointer: coarse)').matches) return;
  if (event.target.closest('.screen, .bezel, .pad') && !event.target.closest('button, a, input, textarea, label')) {
    event.preventDefault();
  }
}, { passive: false });

// --- Touch controls ------------------------------------------------------------

for (const button of document.querySelectorAll('[data-button]')) {
  const release = () => {
    if (!button.classList.contains('is-down')) return;
    button.classList.remove('is-down');
    emu?.pressUp(button.dataset.button);
  };
  button.addEventListener('pointerdown', (event) => {
    touchControls.cancel();
    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    if (teamDialog.open) return;
    button.classList.add('is-down');
    emu?.pressDown(button.dataset.button);
  });
  button.addEventListener('pointerup', release);
  button.addEventListener('pointercancel', release);
  button.addEventListener('lostpointercapture', release);
}

// The d-pad follows the finger, so sliding from one direction to another works.
const dpad = document.querySelector('.dpad');
let heldDirection = null;

function setDirection(next) {
  if (next === heldDirection) return;
  if (heldDirection) emu?.pressUp(heldDirection);
  if (next) emu?.pressDown(next);
  heldDirection = next;
  dpad.dataset.dir = next ?? '';
}

function directionAt(event) {
  const box = dpad.getBoundingClientRect();
  const dx = event.clientX - (box.left + box.width / 2);
  const dy = event.clientY - (box.top + box.height / 2);
  if (Math.hypot(dx, dy) < box.width * 0.12) return null;
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 'right' : 'left';
  return dy > 0 ? 'down' : 'up';
}

dpad.addEventListener('pointerdown', (event) => {
  touchControls.cancel();
  event.preventDefault();
  dpad.setPointerCapture(event.pointerId);
  if (teamDialog.open) return;
  setDirection(directionAt(event));
});
dpad.addEventListener('pointermove', (event) => {
  if (dpad.hasPointerCapture(event.pointerId)) setDirection(directionAt(event));
});
dpad.addEventListener('pointerup', () => setDirection(null));
dpad.addEventListener('pointercancel', () => setDirection(null));

// For debugging from the console and for the automated tests.
window.dailyRed = {
  get emulator() { return emu; },
  get touchMenu() { return touchControls.menu; },
  get seed(){return currentSeed;},get speed(){return speedMultiplier;},
  get paused() { return performanceControl?.paused ?? false; },
};

const touchControls = createLandscapeTouch({consoleElement,app,toggle:ui.touch,getEmulator:()=>emu,isPaused:()=>teamDialog.open||document.hidden||!!performanceControl?.paused,setDirection});
refreshSpeed();
setState("title");
prepareGame(() => {
  gameAvailable = true;
  renderTitle();
  setState('title');
});


// Only the landscape controls fade. Game gestures never reset their timer.
let fadeTimer;
const fadeMedia=matchMedia('(pointer:coarse) and (orientation:landscape) and (max-height:500px)');
function wakeControls(){
 consoleElement.classList.remove('touch-idle');clearTimeout(fadeTimer);
 if(fadeMedia.matches)fadeTimer=setTimeout(()=>consoleElement.classList.add('touch-idle'),5000);
}
consoleElement.addEventListener('pointerdown',event=>{
 if(event.target.closest('.toolbar button,.toolbar input,.pad button')||(!consoleElement.classList.contains('touch-mode')&&event.target.closest('.dpad')))wakeControls();
},true);
fadeMedia.addEventListener('change',wakeControls);wakeControls();
