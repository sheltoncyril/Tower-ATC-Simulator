import { ReplayPlayer, ReplayRecorder } from '../sim/replay';
import { AIRPORTS } from '../sim/airports';
import { AIRLINES } from '../sim/fleet';
import { type Aircraft, COMMAND_KEYS, COMMAND_LABELS, type Command, type CommandKind, Game, OPS_CALLSIGN, OPS_SPOKEN, type RadioMsg } from '../sim/game';
import { Autoplay } from '../bot/autoplay';
import { KT_PER_MS, dirFromHeading } from '../sim/geom';
import { LEVELS, type LevelDef, levelById } from '../sim/levels';
import { ROLE_NAMES, type Role, positionFor, roleCan } from '../sim/roles';
import { RELAY_URL, customRelayError, loadCustomRelay, relayForcedByUrl, saveCustomRelay } from '../net/ice';
import { PeerLink } from '../net/peer';
import { SnapDecoder, SnapEncoder } from '../net/delta';
import { SnapBuffer } from '../net/smooth';
import type { NetMsg } from '../net/protocol';
import { RoleSwap, otherRole } from '../net/roleswap';
import { debrief } from '../sim/debrief';
import { parseCommand } from '../sim/phraseology';
import { type Suggestion, suggest } from '../sim/suggest';
import { type SaveData, isSave, makeSave, restoreSave } from '../sim/save';
import { tutorialSteps } from '../sim/tutorial';
import { DEVICE_DEFAULT, Sound, VARIED, VOLUME_STEP, clampVolume } from './audio';
import { type GuideTab, commandTitle, guideHtml, penaltiesHtml, wireGuide } from './guide';
import { Canvas2DRenderer, shortStatus } from './renderer';
import { BrowserSpeechInput, type SpeechInput } from './voice';
import { pickRadius, pinchStep, type Pt } from './gestures';
import { applyDisplayStyle, canvasRatio, DISPLAY_STYLES, type DisplayStyle, isDisplayStyle } from './theme';
import { whisperPrompt } from './wav';
import { WhisperServerSpeechInput } from './whisper';
import { COMMIT, VERSION, compatibleVersions, versionLabel } from '../version';
import { type DiagRow, type DiagSection, FpsMeter, type RelayProbe, bytes, candidateSummary, deployOrigin, formatReport, probeRelay, recentErrors, redact, storageRows, webglInfo } from './diagnostics';

const RELEASES_URL = 'https://github.com/sheltoncyril/Tower-ATC-Simulator/releases';

const SPEEDS = [0, 1, 2, 4, 8];
/** Multiplayer: the host sends a snapshot this often, 10 a second (ms); the guest smooths in between... */
const SNAP_MS = 100; // (checked with 8 ms slack, so a 60 Hz frame clock does not stretch it)
/** ...unless this many bytes are still waiting to go out on the link. */
const SNAP_BACKLOG = 64 * 1024;
/** ...and the whole snapshot, not just changes, this often (ms). */
const KEYFRAME_MS = 10_000;
const BEST_KEY = 'tower-atc-best';

interface Best {
  score: number;
  stars: number;
}

const SAVE_KEY = 'tower-atc-save';
/** The build a save must come from: another build may simulate differently and could not replay it. */
const SAVE_BUILD = versionLabel(true);

function loadSave(): SaveData | null {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY) ?? 'null');
    return isSave(s) ? s : null;
  } catch {
    return null;
  }
}

function clearSave(): void {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch {
    /* storage unavailable */
  }
}

function loadBest(): Record<string, Best> {
  try {
    return JSON.parse(localStorage.getItem(BEST_KEY) ?? '{}');
  } catch {
    return {};
  }
}

function saveBest(levelId: string, b: Best): void {
  const all = loadBest();
  const cur = all[levelId];
  if (!cur || b.score > cur.score) all[levelId] = b;
  try {
    localStorage.setItem(BEST_KEY, JSON.stringify(all));
  } catch {
    /* storage unavailable */
  }
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, html?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
};

async function copyText(text: string, status: HTMLElement): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    status.textContent = 'Copied.';
  } catch {
    status.textContent = 'Select the code and copy it manually.';
  }
}

/** Inline SVG icons (stroke-based, inherit currentColor). No emoji in the UI. */
const svg = (d: string, extra = '') => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${extra}>${d}</svg>`;
const ICON = {
  tower: svg('<path d="M9 21h6M10 21l1-11h2l1 11M7 10h10l-1.5-4h-7zM12 6V3"/>'),
  chevron: svg('<path d="M9 6l6 6-6 6"/>'),
  back: svg('<path d="M15 6l-6 6 6 6"/>'),
  pause: svg('<path d="M8 5v14M16 5v14"/>', ' stroke-width="3"'),
  play: svg('<path d="M7 5l12 7-12 7z" fill="currentColor"/>'),
  mic: svg('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  minus: svg('<path d="M5 12h14"/>'),
  recentre: svg('<circle cx="12" cy="12" r="7"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>'),
  replay: svg('<path d="M4 12a8 8 0 103-6.2M4 4v4h4"/>'),
  check: svg('<path d="M5 12l5 5 9-10"/>'),
  alert: svg('<path d="M12 3l10 18H2zM12 10v4M12 17.5v.5"/>'),
  cube: svg('<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5"/>'),
  send: svg('<path d="M4 12l16-8-6 16-2.5-6.5z"/>'),
  down: svg('<path d="M12 5v14M6 13l6 6 6-6"/>'),
  help: svg('<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 114 2c-1 .6-1.5 1.2-1.5 2.5M12 17v.5"/>'),
  info: svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>'),
  legend: svg('<rect x="3" y="4" width="5" height="4" rx="1"/><rect x="3" y="10" width="5" height="4" rx="1"/><rect x="3" y="16" width="5" height="4" rx="1"/><path d="M11 6h10M11 12h10M11 18h10"/>'),
  sound: svg('<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 8.5a5 5 0 010 7M19 6a8.5 8.5 0 010 12"/>'),
  soundLow: svg('<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 8.5a5 5 0 010 7"/>'),
  soundOff: svg('<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M17 9.5l5 5M22 9.5l-5 5"/>'),
  sliders: svg('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>'),
  bot: svg('<rect x="5" y="8" width="14" height="11" rx="2"/><path d="M12 8V4M9.5 13v1M14.5 13v1M2.5 12v3M21.5 12v3"/><circle cx="12" cy="3.5" r=".8" fill="currentColor"/>'),
  copy: svg('<rect x="9" y="9" width="11" height="11" rx="1.5"/><path d="M5 15V5a1 1 0 011-1h10"/>'),
};

/** Difficulty as a 4-step meter rather than a colour, so colour stays reserved for traffic and safety. */
const DIFF_STEPS: Record<LevelDef['difficulty'], number> = { Tutorial: 1, Easy: 1, Medium: 2, Hard: 3, Expert: 4 };
const diffMeter = (d: LevelDef['difficulty']) =>
  `<span class="diff-meter" aria-hidden="true">${[1, 2, 3, 4].map((i) => `<i${i <= DIFF_STEPS[d] ? ' class="on"' : ''}></i>`).join('')}</span>`;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);


/** The lazily loaded 3D view module: one shared load, retried after a failure. */
let tower3dModule: Promise<typeof import('./tower3d')> | null = null;

export function loadTower3D(): Promise<typeof import('./tower3d')> {
  if (!tower3dModule) {
    tower3dModule = import('./tower3d');
    tower3dModule.catch(() => (tower3dModule = null));
  }
  return tower3dModule;
}

/** Starts loading the 3D view in the background once the browser is idle; failures wait for the button. */
function prefetchTower3D(): void {
  const go = () => void loadTower3D().catch(() => undefined);
  if ('requestIdleCallback' in window) window.requestIdleCallback(go, { timeout: 5000 });
  else setTimeout(go, 2000);
}

export class App {
  private root: HTMLElement;
  game: Game | null = null;
  renderer: Canvas2DRenderer | null = null;
  private selected: string | null = null;
  private hover: string | null = null;
  private speedIdx = 1;
  /** The speed to go back to after a pause. */
  private resumeIdx = 1;
  private lastFrame = 0;
  private logCount = 0;
  private stripSig = '';
  private sound = new Sound();
  private speech: SpeechInput = new BrowserSpeechInput();
  /** Speech backend: the browser's recogniser, or a Whisper server on the player's machine. */
  private voice: { engine: 'browser' | 'whisper'; url: string } = { engine: 'browser', url: 'http://127.0.0.1:8080/inference' };
  private raf = 0;
  /** Display style: the default modern look or the optional 8-bit one. */
  private style: DisplayStyle = 'modern';
  private resizeObs: ResizeObserver | null = null;
  /** Radio messages that arrived while the phone layout showed the Strips tab. */
  private unread = 0;
  /** The radio log follows new messages until the player scrolls back; then it holds still and counts what they missed. */
  private logFollow = true;
  private logMissed = 0;
  private endShown = false;
  /** Last frame's answer to "is the clock stopped?", so the radio is cut once when it stops. */
  private radioStopped = false;
  /** The last two minutes, for the after-shift replay. */
  private rec = new ReplayRecorder(0.5, 120);
  /** While watching a replay: the real (finished) game and the end card to return to. */
  private replay: { player: ReplayPlayer; orig: Game; endHtml: string; scrubbing: boolean } | null = null;
  private tutorialShownIdx = -1;
  /** Which controller position this player works (solo does both). */
  private role: Role = 'solo';
  /** Multiplayer session: the host simulates and streams snapshots; the guest mirrors them. */
  /** The last multiplayer session, so either side can bring the other back after the link is lost. */
  private lastSession: { mode: 'host' | 'guest'; levelId: string; hostRole: Role; guestRole: Role } | null = null;
  /** The link dropped and WebRTC is trying to recover it. */
  private linkShaky = false;
  /** A request to swap Tower and Ground, either way (src/net/roleswap.ts). */
  private swap = new RoleSwap();
  private net: { mode: 'host' | 'guest'; link: PeerLink; sentLog: number; lastSnap: number; guestRole: Role; snaps?: SnapBuffer; enc?: SnapEncoder; dec?: SnapDecoder; lastKey?: number } | null = null;
  private dom!: {
    canvas: HTMLCanvasElement;
    map: HTMLElement;
    strips: HTMLElement;
    log: HTMLElement;
    input: HTMLInputElement;
    feedback: HTMLElement;
    popup: HTMLElement;
    top: HTMLElement;
    tutorial: HTMLElement;
    overlay: HTMLElement;
    mic: HTMLButtonElement;
    home: HTMLElement;
    inbound: HTMLElement;
    logJump: HTMLElement;
    pause: HTMLElement;
  };

  constructor(root: HTMLElement) {
    this.root = root;
    // Browser Back from a shift goes to the menu (the shift is kept); Forward goes back to it.
    window.addEventListener('popstate', (e) => {
      const toGame = (e.state as { screen?: string } | null)?.screen === 'game';
      if (!toGame && this.game) this.showMenu(true);
      else if (toGame && !this.game && this.suspended) this.start(this.suspended.level, this.suspended);
      else if (toGame && !this.game) history.back();
    });
    // Save the shift when the tab is hidden or closed, not only every few seconds.
    const flush = () => this.autosave(true);
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flush();
    });
    const saved = localStorage.getItem('tower-atc-settings');
    if (saved) {
      try {
        const s = JSON.parse(saved);
        this.sound.muted = !!s.muted;
        this.sound.voices = !!s.voices;
        this.sound.volume = clampVolume(s.volume, 1);
        if (typeof s.pilotVoice === 'string') this.sound.pilotVoice = s.pilotVoice;
        if (isDisplayStyle(s.style)) this.style = s.style;
        if (s.voice?.engine === 'whisper' || s.voice?.engine === 'browser') this.voice = { engine: s.voice.engine, url: String(s.voice.url || this.voice.url) };
      } catch {
        /* ignore */
      }
    }
    applyDisplayStyle(this.style);
    this.makeSpeech();
    this.showMenu();
  }

  /** The Pilot voice choices: varied, the device default, then each English voice on this device. */
  private pilotVoiceOptions(): string {
    const cur = this.sound.pilotVoice;
    const english = speechSynthesis
      .getVoices()
      .filter((v) => v.lang.toLowerCase().startsWith('en'))
      .sort((a, b) => a.name.localeCompare(b.name));
    const opt = (value: string, label: string) => `<option value="${esc(value)}" ${cur === value ? 'selected' : ''}>${esc(label)}</option>`;
    // A saved voice this device does not have yet (voices still loading) stays selectable.
    const missing = cur !== VARIED && cur !== DEVICE_DEFAULT && !english.some((v) => v.name === cur) ? opt(cur, cur) : '';
    return opt(VARIED, 'Varied (each aircraft its own)') + opt(DEVICE_DEFAULT, 'Device default') + english.map((v) => opt(v.name, `${v.name} (${v.lang})`)).join('') + missing;
  }

  /** Shows a settings volume slider's value beside it. */
  private showVolume(range: HTMLInputElement): void {
    const pct = Math.round(this.sound.volume * 100);
    range.setAttribute('aria-valuetext', `${pct} per cent`);
    range.style.setProperty('--fill', `${pct}%`);
    const out = range.parentElement?.querySelector('output');
    if (out) out.textContent = `${pct}%`;
  }

  private saveSettings(): void {
    this.storeSettings();
    this.makeSpeech();
  }

  /** Writes the settings without restarting voice input (changes made during a shift). */
  private storeSettings(): void {
    localStorage.setItem('tower-atc-settings', JSON.stringify({ muted: this.sound.muted, volume: this.sound.volume, voices: this.sound.voices, pilotVoice: this.sound.pilotVoice, voice: this.voice, style: this.style }));
  }

  private makeSpeech(): void {
    this.speech.stop();
    this.speech =
      this.voice.engine === 'whisper'
        ? new WhisperServerSpeechInput(this.voice.url, () => {
            const g = this.game;
            if (!g) return '';
            const taxiways = [...new Set(g.airport.edges.map((e) => e.name).filter((n) => n && !n.startsWith('_')))].slice(0, 20);
            return whisperPrompt(g.aircraft.map((a) => a.spoken), [g.arrEnd.name, g.depEnd.name], taxiways);
          })
        : new BrowserSpeechInput();
  }

  // ---------------------------------------------------------------------------
  // Menu
  // ---------------------------------------------------------------------------

  private stopAudio(): void {
    this.sound.hush();
    this.speech.stop();
  }

  /** The shift left for the menu: Continue goes straight back to it, no rebuild needed. */
  private suspended: Game | null = null;

  showMenu(fromHistory = false): void {
    // The menu is one step back in the browser history from the game, so the browser's Back button
    // and the Menu button do the same thing (and Forward returns to the shift).
    if (!fromHistory && this.game && history.state?.screen === 'game') {
      history.back();
      return;
    }
    // Leaving the shift ends any chance to bring a lost partner back into it.
    if (!this.net) this.lastSession = null;
    this.autosave(true);
    const g = this.game;
    this.suspended = g && !this.net && !this.replay && !g.over && !g.won ? g : null;
    this.net?.link.close();
    this.net = null;
    this.role = 'solo';
    cancelAnimationFrame(this.raf);
    this.stopAudio();
    this.resizeObs?.disconnect();
    this.resizeObs = null;
    this.renderer = null;
    this.tower3d?.dispose();
    this.tower3d = null;
    this.game = null;
    window.onkeydown = null;
    const best = loadBest();
    this.root.innerHTML = '';
    const menu = el('div', 'menu');
    menu.innerHTML = `
      <header class="menu-bar">
        <div class="brand">${ICON.tower}<span>Tower ATC Simulator</span></div>
        <span class="spacer"></span>
        <span class="meta">LOCAL CONTROL</span>
      </header>
      <div class="menu-body">
        <main>
          <div class="menu-intro">
            <h1>Work the tower at real airports.</h1>
            <p>Clear aircraft to land and take off, taxi them safely and handle emergencies. One serious incident ends your shift.</p>
          </div>
          <div class="resume-slot"></div>
          <div class="section-head"><h2>Choose your shift</h2><span>${LEVELS.length} shifts</span></div>
          <div class="levels"></div>
        </main>
        <aside class="side">
          <section class="panel howto">
            <h2>How to play</h2>
            <div class="panel-body">
              <button class="btn primary guide-open" type="button" data-guide>${ICON.help}<span>New to air traffic control? Read the beginner's guide</span></button>
              <ul>
                <li><b>Click an aircraft</b> (or its strip) to see the instructions you can give it. Each has a keyboard shortcut.</li>
                <li>Or <b>type real phraseology</b> in the radio box: <code>SWA123 runway 27 cleared to land</code>. It suggests as you type: start a callsign, then pick an instruction (<kbd>↑</kbd> <kbd>↓</kbd>, <kbd>Tab</kbd> fills in, <kbd>Enter</kbd> sends). Short forms work too: <code>ctl</code>, <code>cto</code>, <code>luaw</code>, <code>ga</code>.</li>
                <li><span class="legend arr"></span><b>Arrivals</b> need a landing clearance before about 1 NM (US) or decision altitude (elsewhere), then a taxi instruction to their gate. Outside the US, clear the next arrival only once the one ahead has crossed the threshold, and send it around if the runway won't be clear in time.</li>
                <li><b>Distances</b> for arrivals are nautical miles to the runway threshold, the same on the strip, the inbound list, the data tag and the arrow at the map edge. Off-screen aircraft that are not on final show miles from the airport.</li>
                <li><span class="legend dep"></span><b>Departures</b> need taxi, then line up and wait / cleared for takeoff.</li>
                <li>Taxi routes stop at <b>hold lines</b> before any runway. Give a crossing clearance only when the runway is free.</li>
                <li><span class="legend em"></span><b>Emergencies</b> (MAYDAY / PAN) need priority: keep the runway clear for them.</li>
              </ul>
            </div>
          </section>
          <section class="panel pen">
            <h2>Penalties</h2>
            <div class="panel-body">
              ${penaltiesHtml()}
            </div>
          </section>
          <section class="panel settings">
            <h2>Settings</h2>
            <div class="panel-body">
              <label class="switch">Sound <input type="checkbox" id="opt-sound" ${this.sound.muted ? '' : 'checked'}></label>
              <label class="volume-field">Volume <input type="range" class="range" id="opt-volume" min="0" max="100" step="${VOLUME_STEP * 100}" value="${Math.round(this.sound.volume * 100)}" style="--fill: ${Math.round(this.sound.volume * 100)}%" aria-valuetext="${Math.round(this.sound.volume * 100)} per cent"><output for="opt-volume">${Math.round(this.sound.volume * 100)}%</output></label>
              <label class="switch">Pilot voices (text-to-speech) <input type="checkbox" id="opt-voices" ${this.sound.voices ? 'checked' : ''}></label>
              ${'speechSynthesis' in window ? `<label class="field">Pilot voice <select id="opt-pilot-voice">${this.pilotVoiceOptions()}</select></label><div class="voice-note"><span>Varied gives each aircraft its own voice, pace and accent from the voices on this device. If a voice clicks or pops, pick another one here.</span><button class="btn sm" type="button" id="opt-voice-test">Hear a sample</button></div>` : ''}
              <label class="field">Display style <select id="opt-style">
                ${(Object.keys(DISPLAY_STYLES) as DisplayStyle[]).map((k) => `<option value="${k}" ${this.style === k ? 'selected' : ''}>${DISPLAY_STYLES[k]}</option>`).join('')}
              </select></label>
              <label class="field">Voice input <select id="opt-engine">
                <option value="browser" ${this.voice.engine === 'browser' ? 'selected' : ''}>Browser speech recognition</option>
                <option value="whisper" ${this.voice.engine === 'whisper' ? 'selected' : ''}>Local Whisper server (private, offline)</option>
              </select></label>
              <label class="field whisper-url ${this.voice.engine === 'whisper' ? '' : 'hidden'}">Whisper endpoint <input id="opt-whisper" type="url" value="${esc(this.voice.url)}" spellcheck="false"></label>
              <p class="storage-note">Settings, best scores and a shift in progress are kept in this browser only.</p>
              <button class="btn sm" type="button" id="opt-reset">Reset progress</button>
            </div>
          </section>
          <section class="panel mp">
            <h2>Multiplayer <span class="tag info exp">Experimental</span></h2>
            <div class="panel-body">
              <p>Two controllers, one airport, as in a real tower: one works <b>Tower</b> (runways, landings, takeoffs, crossings), the other <b>Ground</b> (taxiing). Peer to peer: no account and no server, you swap two codes in any chat app.</p>
              <div class="mp-btns"><button class="btn" data-mp="host">Host a shift</button><button class="btn" data-mp="join">Join a shift</button></div>
            </div>
          </section>
        </aside>
      </div>
      <footer class="menu-foot">
        <span>Airport layouts are simplified for gameplay and are not for real-world navigation.</span>
        <button class="btn ghost sm info-btn" type="button" data-info title="Version, connection and debugging info">${ICON.info}<span>Game info</span></button>
        <a class="version" href="${RELEASES_URL}" target="_blank" rel="noopener" title="Release notes">${versionLabel(true)}</a>
      </footer>`;
    const list = menu.querySelector('.levels')!;
    for (const lv of LEVELS) {
      const ap = AIRPORTS[lv.airport]();
      const b = best[lv.id];
      const card = el('button', `level-card diff-${lv.difficulty.toLowerCase()}`);
      card.innerHTML = `
        <span class="lc-id"><span class="icao">${lv.airport}</span><span class="diff">${diffMeter(lv.difficulty)}${lv.difficulty}</span></span>
        <span class="lc-main">
          <span class="lc-title">${esc(lv.title)}</span>
          <span class="lc-ap">${esc(ap.name)} · ${esc(ap.city)}</span>
          <span class="lc-blurb">${esc(lv.blurb)}</span>
        </span>
        <span class="lc-meta">
          <span class="lc-rwy"><span><small>ARR</small>${lv.arrivalRunway}</span><span><small>DEP</small>${lv.departureRunway}</span></span>
          <span class="lc-tags"><span class="tag">${lv.tutorial ? 'Guided' : `${lv.goal} flights`}</span><span class="tag">${esc(lv.weather.label)}</span>${lv.emergencies?.length ? '<span class="tag em">Emergencies</span>' : ''}</span>
          <span class="lc-best${b ? ' played' : ''}">${b ? `Best ${Math.round(b.score)} <span class="rating" role="img" aria-label="${b.stars} of 3 stars">${'★'.repeat(b.stars)}<span>${'★'.repeat(3 - b.stars)}</span></span>` : 'Not flown yet'}</span>
        </span>
        <span class="lc-go">${ICON.chevron}</span>`;
      card.onclick = () => this.start(lv);
      list.appendChild(card);
    }
    this.root.appendChild(menu);
    (menu.querySelector('#opt-sound') as HTMLInputElement).onchange = (e) => {
      this.sound.muted = !(e.target as HTMLInputElement).checked;
      this.saveSettings();
    };
    const vol = menu.querySelector('#opt-volume') as HTMLInputElement;
    vol.oninput = () => {
      this.sound.volume = +vol.value / 100;
      this.showVolume(vol);
    };
    vol.onchange = () => this.saveSettings();
    (menu.querySelector('#opt-voices') as HTMLInputElement).onchange = (e) => {
      this.sound.voices = (e.target as HTMLInputElement).checked;
      this.saveSettings();
    };
    const pilotSel = menu.querySelector<HTMLSelectElement>('#opt-pilot-voice');
    if (pilotSel) {
      pilotSel.onchange = () => {
        this.sound.pilotVoice = pilotSel.value;
        this.saveSettings();
        this.sound.preview();
      };
      // Some browsers list their voices only after a moment.
      speechSynthesis.addEventListener?.('voiceschanged', () => {
        if (pilotSel.isConnected) pilotSel.innerHTML = this.pilotVoiceOptions();
      });
    }
    const voiceTest = menu.querySelector<HTMLButtonElement>('#opt-voice-test');
    if (voiceTest) voiceTest.onclick = () => this.sound.preview();
    const style = menu.querySelector('#opt-style') as HTMLSelectElement;
    style.onchange = () => {
      if (!isDisplayStyle(style.value)) return;
      this.style = style.value;
      applyDisplayStyle(this.style);
      this.saveSettings();
    };
    const engine = menu.querySelector('#opt-engine') as HTMLSelectElement;
    engine.onchange = () => {
      this.voice.engine = engine.value as 'browser' | 'whisper';
      menu.querySelector('.whisper-url')!.classList.toggle('hidden', this.voice.engine !== 'whisper');
      this.saveSettings();
    };
    (menu.querySelector('#opt-whisper') as HTMLInputElement).onchange = (e) => {
      this.voice.url = (e.target as HTMLInputElement).value.trim();
      this.saveSettings();
    };
    this.renderResume(menu);
    const reset = menu.querySelector('#opt-reset') as HTMLButtonElement;
    reset.onclick = () => {
      // Two presses: nothing to undo this with.
      if (reset.dataset.armed !== '1') {
        reset.dataset.armed = '1';
        reset.textContent = 'Press again to erase best scores and the saved shift';
        return;
      }
      try {
        localStorage.removeItem(BEST_KEY);
      } catch {
        /* storage unavailable */
      }
      clearSave();
      this.showMenu();
    };
    (menu.querySelector('[data-mp=host]') as HTMLElement).onclick = () => this.showHostDialog();
    (menu.querySelector('[data-mp=join]') as HTMLElement).onclick = () => this.showJoinDialog();
    (menu.querySelector('[data-info]') as HTMLElement).onclick = () => this.showInfo();
    (menu.querySelector('[data-guide]') as HTMLElement).onclick = () => this.showMenuGuide();
  }

  /** The beginner's guide from the menu, before any shift (examples use San Diego's runway 27). */
  private showMenuGuide(): void {
    const d = this.menuDialog('guide-dialog', 'help', guideHtml({ icao: false, arr: '27', dep: '27' }), 'Close');
    const card = d.querySelector('.card') as HTMLElement;
    wireGuide(card);
    card.querySelector<HTMLElement>('[role=tab][aria-selected=true]')?.focus();
  }

  /** "Continue your shift" card at the top of the menu when a shift was left unfinished. */
  private renderResume(menu: HTMLElement): void {
    const slot = menu.querySelector('.resume-slot') as HTMLElement;
    const live = this.suspended;
    const save: SaveData | null = live ? makeSave(live, SAVE_BUILD) : loadSave();
    const level = live?.level ?? (save && LEVELS.find((l) => l.id === save.levelId));
    if (!save || !level) return;
    const ap = AIRPORTS[level.airport]();
    const stale = save.build !== SAVE_BUILD;
    const mins = Math.floor(save.t / 60);
    slot.innerHTML = `
      <section class="resume panel" aria-label="Shift in progress">
        <div class="rs-text">
          <h2>${stale ? 'Unfinished shift from an older version' : 'Continue your shift'}</h2>
          <p><b>${level.airport}</b> ${esc(level.title)} · ${esc(ap.name)} · ${mins} min in · ${save.completed}/${level.goal} flights · score ${Math.round(save.score)}</p>
          ${stale ? '<p class="rs-note">The game has been updated since, so this shift cannot be picked up where you left it.</p>' : ''}
        </div>
        <div class="rs-btns">
          ${stale ? '' : '<button class="btn primary" type="button" data-rs="continue">Continue</button>'}
          <button class="btn" type="button" data-rs="restart">Start over</button>
          <button class="btn ghost" type="button" data-rs="discard">Discard</button>
        </div>
      </section>`;
    const cont = slot.querySelector('[data-rs=continue]') as HTMLButtonElement | null;
    if (cont) cont.onclick = () => this.start(level, live ?? save);
    (slot.querySelector('[data-rs=restart]') as HTMLElement).onclick = () => this.start(level);
    (slot.querySelector('[data-rs=discard]') as HTMLElement).onclick = () => {
      clearSave();
      this.suspended = null;
      slot.innerHTML = '';
    };
  }

  private lastSave = 0;

  /** Keep the shift in progress (solo only) so it can be continued after a reload or a closed tab. */
  private autosave(force = false): void {
    const g = this.game;
    if (!g || this.net || this.replay) return;
    // A shift the bot played (any part of) is a demo: it is not kept to continue later.
    if (g.over || g.won || this.autoplay) return clearSave();
    const now = performance.now();
    if (!force && now - this.lastSave < 5000) return;
    this.lastSave = now;
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(makeSave(g, SAVE_BUILD)));
    } catch {
      /* storage full or unavailable: the shift just won't be resumable */
    }
  }

  // ---------------------------------------------------------------------------
  // Multiplayer setup
  // ---------------------------------------------------------------------------

  /** A modal dialog over the menu: the menu goes inert, Escape or the close button shuts it, focus returns. */
  private menuDialog(cls: string, cardCls: string, html: string, closeLabel: string, onClose: () => void = () => {}): HTMLElement {
    this.root.querySelector('.menu-dialog')?.remove();
    const d = el('div', `overlay menu-dialog ${cls}`, `<div class="card ${cardCls}" role="dialog" aria-modal="true" aria-labelledby="${cls}-title">${html}<button class="btn ghost" data-mpx="close">${closeLabel}</button></div>`);
    d.querySelector('h2')?.setAttribute('id', `${cls}-title`);
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const behind = this.root.querySelector('.menu');
    behind?.setAttribute('inert', '');
    this.root.appendChild(d);
    d.querySelector<HTMLElement>('select, textarea, .btn.primary')?.focus();
    d.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') (d.querySelector('[data-mpx=close]') as HTMLElement).click();
    });
    const obs = new MutationObserver(() => {
      if (d.isConnected) return;
      behind?.removeAttribute('inert');
      if (opener?.isConnected) opener.focus();
      obs.disconnect();
    });
    obs.observe(this.root, { childList: true });
    (d.querySelector('[data-mpx=close]') as HTMLElement).onclick = () => {
      d.remove();
      onClose();
    };
    return d;
  }

  private mpDialog(html: string): HTMLElement {
    return this.menuDialog('mp-dialog', 'mp-card', html, 'Cancel', () => {
      // Leaving setup (or a reconnect that never connected) ends that half-made link.
      if (!this.game || (this.net && !this.net.link.open)) {
        this.net?.link.close();
        this.net = null;
      }
    });
  }

  /**
   * Host a new shift, or with `resume`, bring a partner into the shift that is running: back in with
   * the positions they had, or (no roles given) into a solo shift for the first time.
   */
  private showHostDialog(resume?: { hostRole?: Role; guestRole?: Role }): void {
    if (!PeerLink.supported()) return void this.mpDialog('<h2>Multiplayer</h2><p>This browser does not support WebRTC data channels.</p>');
    const levels = LEVELS.filter((l) => !l.tutorial);
    const back = !!resume?.hostRole;
    const d = this.mpDialog(`
      <h2>${back ? 'Invite your partner back' : resume ? 'Invite a partner' : 'Host a shift'}</h2>
      ${back ? `<p>The shift keeps running while you reconnect. Your partner rejoins as ${ROLE_NAMES[resume!.guestRole ?? 'tower']}.</p>` : ''}
      ${resume && !back ? '<p>Your shift keeps running while you connect. Your partner joins it as it is now and works the other position. They choose <b>Join a shift</b> on their menu.</p>' : ''}
      <label${resume ? ' class="hidden"' : ''}>Shift <select class="mp-level">${levels.map((l) => `<option value="${l.id}">${esc(l.airport)} · ${esc(l.title)}</option>`).join('')}</select></label>
      <label${back ? ' class="hidden"' : ''}>You work <select class="mp-role"><option value="tower">Tower (runways)</option><option value="ground">Ground (taxiways)</option></select></label>
      <button class="btn primary" data-mpx="invite">Create invite code</button>
      <div class="mp-step hidden" data-step="2">
        <p><b>1.</b> Send this invite code to your partner:</p>
        <textarea class="mp-code" readonly rows="3"></textarea>
        <button class="btn" data-mpx="copy">Copy invite</button>
        <p><b>2.</b> Paste the reply code they send back:</p>
        <textarea class="mp-reply" rows="3" placeholder="ATC1.…"></textarea>
        <button class="btn primary" data-mpx="connect">Connect</button>
      </div>
      ${relaySettingsHtml()}
      <p class="mp-status muted">The codes include your network address, so share them only with the person you are playing with.</p>`);
    const status = d.querySelector('.mp-status') as HTMLElement;
    wireRelaySettings(d);
    (d.querySelector('[data-mpx=invite]') as HTMLButtonElement).onclick = async (e) => {
      (e.target as HTMLButtonElement).disabled = true;
      status.textContent = 'Creating invite…';
      try {
        const { link, invite } = await PeerLink.host();
        const level = resume && this.game ? this.game.level : levelById((d.querySelector('.mp-level') as HTMLSelectElement).value);
        const hostRole = resume?.hostRole ?? ((d.querySelector('.mp-role') as HTMLSelectElement).value as Role);
        const guestRole: Role = resume?.guestRole ?? (hostRole === 'tower' ? 'ground' : 'tower');
        this.net = { mode: 'host', link, sentLog: 0, lastSnap: 0, guestRole, enc: new SnapEncoder() };
        (d.querySelector('.mp-code') as HTMLTextAreaElement).value = invite;
        d.querySelector('[data-step="2"]')!.classList.remove('hidden');
        status.textContent = withNote('Waiting for the reply code…', link.ice.note);
        link.onState = (st) => {
          if (st === 'open') {
            d.remove();
            link.onState = (s) => this.onLinkState(s);
            this.role = hostRole;
            this.lastSession = { mode: 'host', levelId: level.id, hostRole, guestRole };
            if (resume && this.game) this.resumeAsHost(back);
            else this.start(level);
            this.reportLinkPath();
          } else if (st === 'closed') this.onNetClosed();
        };
      } catch (err) {
        status.textContent = `Could not create an invite: ${(err as Error).message}`;
      }
    };
    (d.querySelector('[data-mpx=copy]') as HTMLElement).onclick = () => void copyText((d.querySelector('.mp-code') as HTMLTextAreaElement).value, status);
    (d.querySelector('[data-mpx=connect]') as HTMLElement).onclick = async () => {
      try {
        status.textContent = 'Connecting…';
        await this.net!.link.accept((d.querySelector('.mp-reply') as HTMLTextAreaElement).value);
      } catch (err) {
        status.textContent = (err as Error).message;
      }
    };
  }

  private showJoinDialog(): void {
    if (!PeerLink.supported()) return void this.mpDialog('<h2>Multiplayer</h2><p>This browser does not support WebRTC data channels.</p>');
    const d = this.mpDialog(`
      <h2>Join a shift</h2>
      <p><b>1.</b> Paste the invite code from the host:</p>
      <textarea class="mp-invite" rows="3" placeholder="ATC1.…"></textarea>
      <button class="btn primary" data-mpx="reply">Create reply code</button>
      <div class="mp-step hidden" data-step="2">
        <p><b>2.</b> Send this reply code back to the host, then wait here:</p>
        <textarea class="mp-code" readonly rows="3"></textarea>
        <button class="btn" data-mpx="copy">Copy reply</button>
      </div>
      ${relaySettingsHtml()}
      <p class="mp-status muted">The codes include your network address, so share them only with the person you are playing with.</p>`);
    const status = d.querySelector('.mp-status') as HTMLElement;
    wireRelaySettings(d);
    (d.querySelector('[data-mpx=reply]') as HTMLButtonElement).onclick = async (e) => {
      try {
        (e.target as HTMLButtonElement).disabled = true;
        status.textContent = 'Creating reply…';
        const { link, reply } = await PeerLink.join((d.querySelector('.mp-invite') as HTMLTextAreaElement).value);
        this.net = { mode: 'guest', link, sentLog: 0, lastSnap: 0, guestRole: 'solo', snaps: new SnapBuffer(), dec: new SnapDecoder() };
        (d.querySelector('.mp-code') as HTMLTextAreaElement).value = reply;
        d.querySelector('[data-step="2"]')!.classList.remove('hidden');
        status.textContent = withNote('Waiting for the host to connect…', link.ice.note);
        link.onMessage = (m) => this.onNetMessage(m);
        link.onState = (st) => {
          if (st === 'open') {
            status.textContent = 'Connected. Waiting for the host to start…';
            link.onState = (s) => this.onLinkState(s);
          } else if (st === 'closed') this.onNetClosed();
        };
      } catch (err) {
        (e.target as HTMLButtonElement).disabled = false;
        status.textContent = (err as Error).message;
      }
    };
    (d.querySelector('[data-mpx=copy]') as HTMLElement).onclick = () => void copyText((d.querySelector('.mp-code') as HTMLTextAreaElement).value, status);
  }

  private onNetMessage(m: NetMsg): void {
    const net = this.net;
    if (!net) return;
    if (net.mode === 'guest') {
      if (m.t === 'welcome') {
        this.root.querySelector('.mp-dialog')?.remove();
        this.role = m.role;
        this.lastSession = { mode: 'guest', levelId: m.levelId, hostRole: m.hostRole, guestRole: m.role };
        // A fresh game either way: on a rejoin the host's first snapshot brings the whole shift back.
        this.start(levelById(m.levelId));
        // (The radio log is the host's, so say this outside it.)
        if (m.resume) this.feedback(`Joined the shift in progress. You work ${ROLE_NAMES[m.role]}, in step with the host.`, 'ok');
        this.reportLinkPath();
        if (!m.version || !compatibleVersions(m.version, VERSION)) {
          const host = m.version ? `v${m.version}` : 'an older version';
          this.game?.sys(`The host runs game ${host} and you run ${versionLabel()}. Reload both pages to get the same version, or the game may not stay in step.`, 'warn');
        }
      } else if (m.t === 'snap' && this.game) {
        // A host that stamps its snapshots gets smooth playback; an older one is mirrored as it lands.
        if (m.w !== undefined && net.snaps) net.snaps.push(m.s, m.w, performance.now());
        else this.game.applySnapshot(m.s);
      } else if (m.t === 'snapd' && net.dec && net.snaps) {
        // Decode even before the game starts: every delta builds on the one before.
        net.snaps.push(net.dec.decode(m.d), m.w, performance.now());
      } else if (m.t === 'result' && this.game) {
        this.feedback(m.r.ok ? `✓ ${m.r.message}` : m.r.message, m.r.ok ? 'ok' : 'bad');
      } else if (m.t === 'roles' && this.game) {
        // The host swapped the positions: it decides, the guest follows.
        this.swap.settled();
        this.closeSwapPrompt();
        if (this.lastSession) this.lastSession = { ...this.lastSession, hostRole: m.hostRole, guestRole: m.role };
        this.setRole(m.role);
      } else if (m.t === 'swapAsk') {
        this.onSwapAsk();
      } else if (m.t === 'swapAnswer' && !m.ok) {
        this.swap.settled();
        this.feedback('Your partner wants to keep the positions as they are.', 'bad');
      }
      return;
    }
    // Host: commands from the guest, applied with the guest's role.
    if (m.t === 'cmd' && this.game) {
      const r = this.game.issue(m.cmd, net.guestRole);
      net.link.send({ t: 'result', r, callsign: m.cmd.callsign });
    } else if (m.t === 'swapAsk') {
      this.onSwapAsk();
    } else if (m.t === 'swapAnswer') {
      // Only an open request of the host's own can be answered; a late or stray answer changes nothing.
      if (!this.swap.asking) return;
      this.swap.settled();
      if (m.ok) this.applySwap();
      else this.feedback('Your partner wants to keep the positions as they are.', 'bad');
    }
  }

  // ---------------------------------------------------------------------------
  // Swapping Tower and Ground (src/net/roleswap.ts): either side asks, the other agrees, the host swaps.
  // ---------------------------------------------------------------------------

  /** Ask the partner to swap positions. */
  requestSwap(): void {
    const net = this.net;
    if (!net?.link.open || !this.game) return void this.feedback('Swapping positions needs a connected partner.', 'bad');
    if (!this.swap.ask(performance.now())) {
      return void this.feedback(this.swap.asking ? 'Already asked: waiting for your partner to answer.' : 'Your partner asked first: answer their request.', 'bad');
    }
    net.link.send({ t: 'swapAsk' });
    this.feedback(`Asked your partner to swap: you would work ${ROLE_NAMES[otherRole(this.role)]}. Waiting for their answer…`, 'info');
    this.refreshPartnerPanels();
  }

  /** The partner asks to swap. */
  private onSwapAsk(): void {
    const net = this.net;
    if (!net || !this.game) return;
    const what = this.swap.incoming(performance.now());
    if (what === 'crossed') {
      // Both asked at once: that is a yes from each side. The host makes it so.
      if (net.mode === 'host') this.applySwap();
      return;
    }
    if (what !== 'prompt') return;
    const d = this.menuDialog(
      'swap-dialog',
      'mp-card',
      `<h2>Swap positions?</h2>
      <p>Your partner asks to swap. You would work <b>${ROLE_NAMES[otherRole(this.role)]}</b> and they would take <b>${ROLE_NAMES[this.role]}</b>. Every flight stays where it is.</p>
      <button class="btn primary" data-mpx="accept">Swap positions</button>`,
      'Keep my position',
      () => this.answerSwap(false),
    );
    (d.querySelector('[data-mpx=accept]') as HTMLElement).onclick = () => {
      d.remove();
      this.answerSwap(true);
    };
    // It pops up mid-shift: hold focus on the card, so an Enter meant for the radio box answers nothing.
    const card = d.querySelector('.card') as HTMLElement;
    card.tabIndex = -1;
    card.focus();
  }

  /** Answer the partner's request (Escape, the close button or a timeout all say no). */
  private answerSwap(ok: boolean): void {
    const net = this.net;
    if (!this.swap.answer() || !net) return;
    if (net.mode === 'guest') net.link.send({ t: 'swapAnswer', ok });
    else if (ok) this.applySwap();
    else net.link.send({ t: 'swapAnswer', ok: false });
  }

  private closeSwapPrompt(): void {
    this.root.querySelector('.swap-dialog')?.remove();
  }

  /** Host: swap the two positions and tell the guest. */
  private applySwap(): void {
    const net = this.net;
    const g = this.game;
    if (net?.mode !== 'host' || !g) return;
    this.swap.reset();
    this.closeSwapPrompt();
    const hostRole = net.guestRole;
    net.guestRole = this.role;
    if (this.lastSession) this.lastSession = { ...this.lastSession, hostRole, guestRole: net.guestRole };
    net.link.send({ t: 'roles', role: net.guestRole, hostRole });
    g.sys('Tower and Ground swapped positions. Each flight keeps its frequency: whoever works that position now answers it.', 'good');
    this.setRole(hostRole);
  }

  /** The frequency label beside the radio box follows this player's position. */
  private updateFreq(): void {
    const freq = this.root.querySelector('.freq');
    if (freq && this.game) freq.textContent = this.role === 'ground' ? 'GND' : `TWR ${freqFor(this.game.airport.icao)}`;
  }

  /**
   * The multiplayer controls for a running shift: invite a partner into a solo shift, bring a lost
   * one back (or start the link over when it misbehaves), and ask to swap positions. Shown in the
   * in-game Multiplayer dialog; any element carrying `.partner-sec` is kept up to date.
   */
  private partnerSectionHtml(): string {
    const g = this.game;
    if (!g) return '';
    const net = this.net;
    const s = this.lastSession;
    const ended = g.over || g.won || !!this.replay;
    const partner = net ? (net.mode === 'host' ? net.guestRole : otherRole(this.role)) : s ? (s.mode === 'host' ? s.guestRole : s.hostRole) : null;
    let status: string;
    const btns: string[] = [];
    if (net?.link.open) {
      status = `Connected${this.linkShaky ? ', reconnecting…' : ''}. You work <b>${ROLE_NAMES[this.role]}</b>, your partner <b>${ROLE_NAMES[partner ?? 'solo']}</b>.`;
      btns.push(`<button class="btn primary" type="button" data-partner="swap"${this.swap.asking || ended ? ' disabled' : ''}>${this.swap.asking ? 'Swap asked, waiting…' : `Swap: I work ${ROLE_NAMES[otherRole(this.role)]}`}</button>`);
      btns.push(`<button class="btn" type="button" data-partner="restart">${net.mode === 'host' ? 'Reconnect with a new code' : 'Rejoin with a new code'}</button>`);
    } else if (s) {
      status = `Your partner (${ROLE_NAMES[partner ?? 'solo']}) is not connected. You are working both positions.`;
      btns.push(`<button class="btn primary" type="button" data-partner="reconnect"${ended ? ' disabled' : ''}>${s.mode === 'host' ? 'Invite them back' : 'Rejoin the host'}</button>`);
    } else {
      status = 'You are working Tower and Ground on your own.';
      const why = g.level.tutorial ? 'Not during the tutorial.' : ended ? 'This shift is over.' : !PeerLink.supported() ? 'This browser does not support WebRTC.' : '';
      btns.push(`<button class="btn primary" type="button" data-partner="invite"${why ? ' disabled' : ''}>Invite a partner into this shift</button>`);
      if (why) status += ` <span class="muted">${why}</span>`;
    }
    return `<p class="partner-status">${status}</p><div class="partner-btns">${btns.join('')}</div>`;
  }

  /** Fill and wire a container for the multiplayer controls. */
  private mountPartnerSection(box: HTMLElement): void {
    box.classList.add('partner-sec');
    box.innerHTML = box.dataset.html = this.partnerSectionHtml();
    box.onclick = (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-partner]');
      if (!b || b.disabled) return;
      this.partnerAction(b.dataset.partner!);
    };
  }

  private refreshPartnerPanels(): void {
    this.root.querySelectorAll<HTMLElement>('.partner-sec').forEach((box) => {
      const html = this.partnerSectionHtml();
      if (box.dataset.html === html) return;
      box.innerHTML = html;
      box.dataset.html = html;
    });
  }

  private partnerAction(what: string): void {
    const s = this.lastSession;
    if (what === 'swap') return this.requestSwap();
    this.root.querySelector('.partner-dialog')?.remove();
    // The next step is a dialog of its own: put the quick settings away.
    this.toggleVolumePop(false);
    if (what === 'invite') return this.showHostDialog({});
    if (what === 'restart' && this.net) {
      // Start the link over: drop this one quietly (the partner sees it end and is offered a rejoin).
      const net = this.net;
      net.link.onState = () => {};
      net.link.close();
      this.net = null;
      this.linkShaky = false;
      this.swap.reset();
      this.role = 'solo';
      this.stripSig = '';
      this.updateFreq();
      this.game?.sys('Link to the other controller closed to reconnect. You are working both positions meanwhile.', 'warn');
    }
    if (!s) return;
    if (s.mode === 'host') this.showHostDialog({ hostRole: s.hostRole, guestRole: s.guestRole });
    else this.showJoinDialog();
  }

  /** The in-game Multiplayer dialog (the position badge in the top bar opens it). */
  showPartnerDialog(): void {
    // A swap request on screen is answered first.
    if (!this.game || this.swap.prompting) return;
    const d = this.menuDialog('partner-dialog', 'mp-card', '<h2>Multiplayer</h2><div class="partner-box"></div>', 'Close');
    this.mountPartnerSection(d.querySelector('.partner-box') as HTMLElement);
    d.querySelector<HTMLElement>('.partner-box .btn:not([disabled])')?.focus();
  }

  /** This player now works `role`: redraw everything that depends on it. */
  private setRole(role: Role): void {
    if (role === this.role) return;
    this.role = role;
    this.stripSig = '';
    if (this.dom?.popup) this.dom.popup.dataset.sig = '';
    this.updateFreq();
    this.feedback(`You now work ${ROLE_NAMES[role]}${role === 'tower' ? ' (runways)' : role === 'ground' ? ' (taxiways)' : ''}.`, 'ok');
    this.refreshPartnerPanels();
  }

  /** Tell the player whether the link is direct or relayed (a relay adds a little delay). */
  private reportLinkPath(): void {
    const link = this.net?.link;
    if (!link) return;
    void link.path().then((p) => {
      if (p === 'relay') this.game?.sys('Connected to the other controller through the relay (a firewall blocked a direct link).');
      else if (p === 'direct') this.game?.sys('Connected directly to the other controller.');
    });
  }

  /** A connected link wobbles: say so, and say when it is back. */
  private onLinkState(st: 'connecting' | 'open' | 'interrupted' | 'closed'): void {
    if (st === 'closed') return this.onNetClosed();
    // The guest's radio log is the host's copy, so the guest hears about its link outside it.
    const say = (text: string, good: boolean) =>
      this.net?.mode === 'guest' ? this.feedback(text, good ? 'ok' : 'bad') : this.game?.sys(text, good ? 'good' : 'warn');
    if (st === 'interrupted' && !this.linkShaky) {
      this.linkShaky = true;
      say('Connection to the other controller interrupted. Reconnecting…', false);
    } else if (st === 'open' && this.linkShaky) {
      this.linkShaky = false;
      // Snapshots held up by the gap arrive in a burst: judge the link afresh from here.
      this.net?.snaps?.resetTiming();
      say('Connection to the other controller restored.', true);
    }
  }

  /** The link is gone: offer to bring the other controller back into this shift. */
  private showLostDialog(): void {
    const s = this.lastSession;
    if (!s) return;
    const host = s.mode === 'host';
    const d = this.mpDialog(`
      <h2>Connection lost</h2>
      <p>${host ? 'The shift keeps running and you are working both positions. Create a new invite code to bring your partner back in.' : 'You are working both positions on your own copy for now. Ask the host for a new invite code, then rejoin their shift.'}</p>
      <button class="btn primary" data-mpx="again">${host ? 'Invite again' : 'Rejoin'}</button>`);
    (d.querySelector('[data-mpx=close]') as HTMLElement).textContent = 'Keep playing solo';
    (d.querySelector('[data-mpx=again]') as HTMLElement).onclick = () => {
      if (host) this.showHostDialog({ hostRole: s.hostRole, guestRole: s.guestRole });
      else this.showJoinDialog();
    };
  }

  /** Host: the partner is back. Send the running shift over from scratch. */
  private resumeAsHost(back = true): void {
    const net = this.net;
    const g = this.game;
    if (!net || !g) return;
    // Deltas build on what the guest holds: start over from a full snapshot and the whole radio log.
    net.enc = new SnapEncoder();
    net.lastKey = undefined;
    net.sentLog = 0;
    net.lastSnap = 0;
    net.link.onMessage = (m) => this.onNetMessage(m);
    this.stripSig = '';
    net.link.send({ t: 'welcome', levelId: g.level.id, role: net.guestRole, hostRole: this.role, version: VERSION, resume: true });
    this.swap.reset();
    this.stripSig = '';
    this.updateFreq();
    g.sys(back ? `${ROLE_NAMES[net.guestRole]} is back on frequency.` : `A second controller joined the shift and works ${ROLE_NAMES[net.guestRole]}. You work ${ROLE_NAMES[this.role]}.`, 'good');
    this.refreshPartnerPanels();
  }

  private onNetClosed(): void {
    if (!this.net) return;
    const hadRelay = this.net.link.ice.relay !== 'none';
    this.net = null;
    this.linkShaky = false;
    this.swap.reset();
    this.closeSwapPrompt();
    this.root.querySelector('.partner-dialog')?.remove();
    if (this.game) {
      this.feedback('Connection to the other controller lost. You are now working both positions.', 'bad');
      this.game.sys('Connection to the other controller lost. You are working both positions until you reconnect.', 'warn');
      this.role = 'solo';
      this.stripSig = '';
      this.updateFreq();
      if (this.lastSession && !this.game.over && !this.game.won) this.showLostDialog();
    } else {
      const st = this.root.querySelector('.mp-dialog .mp-status');
      if (st)
        st.textContent = hadRelay
          ? 'Connection failed even through the relay. Check that both of you pasted the newest codes, then try again (each code works once).'
          : 'Connection failed. A firewall is probably blocking a direct link and no relay was available. Try again in a minute, or add your own relay under "Connection settings".';
    }
  }

  // ---------------------------------------------------------------------------
  // Game screen
  // ---------------------------------------------------------------------------

  start(level: LevelDef, resume?: SaveData | Game): void {
    this.stopAudio();
    this.tower3d?.dispose();
    this.tower3d = null;
    this.suspended = null;
    if (history.state?.screen !== 'game') history.pushState({ screen: 'game' }, '');
    let restored: { game: Game; ok: boolean } | null = null;
    if (resume instanceof Game) restored = { game: resume, ok: true };
    else if (resume && !this.net) restored = restoreSave(level, resume);
    if (restored) {
      this.game = restored.game;
    } else {
      this.game = new Game(level, level.seed + Math.floor(Math.random() * 100000));
      if (level.tutorial) this.game.startTutorial(tutorialSteps());
      if (!this.net) clearSave();
    }
    // Fetch the 3D view's code early, while this page's release is still the live one, so the
    // button still works if a new release replaces the files mid-shift.
    prefetchTower3D();
    // Fixed 1/60 s steps: smooth on screen, and a shift can be rebuilt exactly from its save.
    this.game.stepDt = 1 / 60;
    if (this.net) {
      const net = this.net;
      net.sentLog = 0;
      net.link.onMessage = (m) => this.onNetMessage(m);
      if (net.mode === 'host') net.link.send({ t: 'welcome', levelId: level.id, role: net.guestRole, hostRole: this.role, version: VERSION });
    } else {
      this.role = 'solo';
    }
    this.selected = null;
    // A continued shift starts paused, so nothing happens before you have looked around.
    this.speedIdx = restored ? 0 : 1;
    this.logCount = 0;
    this.stripSig = '';
    this.endShown = false;
    this.tutorialShownIdx = -1;
    this.autoplay = null;
    this.autoplayOn = false;
    this.rec = new ReplayRecorder(0.5, 120);
    this.replay = null;
    this.buildGameDom();
    if (restored) {
      this.feedback(
        restored.ok ? 'Shift continued where you left it. Paused: press Space to go on.' : 'Shift continued, but it did not rebuild exactly as saved. Paused: press Space to go on.',
        restored.ok ? 'info' : 'bad',
      );
    }
    this.lastSave = performance.now();
    this.lastFrame = performance.now();
    this.fps.reset();
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  private buildGameDom(): void {
    const g = this.game!;
    this.root.innerHTML = '';
    const wrap = el('div', `game${this.net?.mode === 'guest' ? ' guest' : ''}`);
    wrap.innerHTML = `
      <header class="topbar">
        <button class="btn ghost" data-act="menu" title="Back to menu">${ICON.back}<span class="lbl">Menu</span></button>
        <span class="tb-sep"></span>
        <div class="tb-title"><b>${g.airport.icao}</b> <span>${esc(g.level.title)}</span></div>
        <div class="tb-stats"><span class="tb-ro"></span><span class="tb-mp"></span></div>
        <span class="tb-sep"></span>
        <div class="speed seg" role="group" aria-label="Simulation speed">
          ${SPEEDS.map((s, i) => `<button class="btn spd" data-speed="${i}" title="${s === 0 ? 'Pause (Space)' : `${s}x speed (${i})`}" aria-label="${s === 0 ? 'Pause' : `${s} times speed`}">${s === 0 ? ICON.pause : `${s}×`}</button>`).join('')}
        </div>
        ${this.autoplayAllowed() ? `<button class="btn ghost ap-btn" data-act="autoplay" aria-pressed="false" title="Autoplay: let the bot run the tower while you watch (Shift + A). The shift then doesn't count for best scores." aria-label="Autoplay">${ICON.bot}<span class="lbl">Autoplay</span></button>` : ''}
        <button class="btn ghost qs-btn" data-act="quick" aria-expanded="false" aria-controls="quick-settings" title="Quick settings: sound, volume, pilot voices, display (, and . change the volume, Shift + M mutes)" aria-label="Quick settings">${ICON.sliders}<span class="lbl">Settings</span></button>
        <button class="btn ghost tv" data-act="tower3d" title="Experimental: 3D view from the tower cab (follows the selected aircraft)">${ICON.cube}<span class="tv-label">3D view</span></button>
        <button class="btn ghost icon" data-act="info" title="Game info and diagnostics (I)" aria-label="Game info">${ICON.info}</button>
        <button class="btn ghost guide-btn" data-act="help" title="Beginner's guide: what everything means (?)" aria-label="Guide">${ICON.help}<span class="lbl">Guide</span></button>
      </header>
      <div class="quick-settings hidden" id="quick-settings" role="group" aria-labelledby="qs-title">
        <h2 class="qs-title" id="qs-title">Quick settings</h2>
        <div class="qs-sections">
          <section class="qs-sec" data-qs="sound" aria-label="Sound">
            <label class="switch">Sound <input type="checkbox" class="qs-sound"></label>
            <div class="vp-row">
              <span class="vp-icon" aria-hidden="true"></span>
              <input type="range" class="range vp-range" min="0" max="100" step="${VOLUME_STEP * 100}" aria-label="Volume">
              <output class="vp-val"></output>
            </div>
            <label class="switch">Pilot voices <input type="checkbox" class="vp-voices"></label>
          </section>
          <section class="qs-sec" data-qs="display" aria-label="Display">
            <label class="field qs-style">Display style <select class="qs-style-sel">
              ${(Object.keys(DISPLAY_STYLES) as DisplayStyle[]).map((k) => `<option value="${k}">${DISPLAY_STYLES[k]}</option>`).join('')}
            </select></label>
          </section>
          ${this.autoplayAllowed() ? `<section class="qs-sec" data-qs="autoplay" aria-label="Autoplay">
            <label class="switch" title="Let the bot run the tower while you watch (Shift + A). The shift then doesn't count for best scores.">Autoplay <input type="checkbox" class="qs-autoplay"></label>
          </section>` : ''}
          <section class="qs-sec" data-qs="multiplayer" aria-label="Multiplayer">
            <h3 class="qs-sub">Multiplayer</h3>
            <div class="qs-partner"></div>
          </section>
        </div>
        <p class="vp-keys"><kbd>,</kbd> <kbd>.</kbd> volume · <kbd>Shift</kbd> + <kbd>M</kbd> sound on / off · <kbd>Esc</kbd> close</p>
      </div>
      <h1 class="sr-only">${g.airport.icao} tower: ${esc(g.level.title)}</h1>
      <main class="main">
        <div class="map">
          <canvas role="img" aria-label="Airport surface map. The flight strips list the same traffic."></canvas>
          <div class="popup hidden" role="group"></div>
          <div class="tutorial hidden" role="status" aria-live="polite"></div>
          <div class="pause-scrim hidden" aria-hidden="true"></div>
          <div class="pause-card hidden" role="group" aria-labelledby="pause-title" aria-describedby="pause-desc">
            <div class="pc-head">${ICON.pause}<h2 id="pause-title">Paused</h2></div>
            <p id="pause-desc">The clock is stopped. No aircraft will move until you resume.</p>
            <button class="btn primary" data-act="resume">${ICON.play}Resume</button>
            <p class="pc-keys"><kbd>Space</kbd> <kbd>Enter</kbd> or <kbd>Esc</kbd> to resume</p>
          </div>
          <div class="autoplay-banner hidden" role="status">${ICON.bot}<span><b>Autoplay</b> <span class="ap-long">The bot is working the tower. This shift won't count for best scores.</span><span class="ap-short">The bot has the tower.</span></span><button class="btn sm" data-act="autoplay">Take over</button></div>
          <div class="sr-only announce" aria-live="polite"></div>
          <div class="tower3d hidden"><div class="t3-label">Tower view (experimental) · follows the selected aircraft</div></div>
          <div class="metar"></div>
          <div class="zoom"><button class="btn" data-act="zoomin" title="Zoom in" aria-label="Zoom in">${ICON.plus}</button><button class="btn" data-act="zoomout" title="Zoom out" aria-label="Zoom out">${ICON.minus}</button><button class="btn" data-act="recentre" title="Back to the airport (Home)" aria-label="Back to the airport">${ICON.recentre}</button></div>
          <div class="inbound" role="group" aria-label="Inbound aircraft"></div>
          <button class="btn home-pill hidden" data-act="home" title="Back to the airport (Home)">${ICON.recentre}<span>Back to airport</span></button>
          <button class="btn map-key" data-act="mapkey" title="What the symbols and colours on the map mean">${ICON.legend}<span>Map key</span></button>
        </div>
        <aside class="strips" id="panel-strips" role="tabpanel" aria-labelledby="tab-strips" aria-label="Flight strips"></aside>
      </main>
      <nav class="mtabs" role="tablist" aria-label="Panels">
        <button type="button" role="tab" id="tab-strips" aria-controls="panel-strips" data-tab="strips" class="on" aria-selected="true">Strips <span class="mt-badge" title="Flights waiting for you"></span></button>
        <button type="button" role="tab" id="tab-radio" aria-controls="panel-radio" data-tab="radio" aria-selected="false" tabindex="-1">Radio <span class="mt-badge" title="New messages"></span></button>
      </nav>
      <footer class="radio">
        <div class="log" id="panel-radio" role="log" aria-label="Radio log (Page Up / Page Down to scroll, End for the latest)" aria-live="polite" tabindex="0"></div>
        <button type="button" class="btn log-jump hidden" data-act="logjump" title="Jump to the latest messages (End)">${ICON.down}<span>Latest</span></button>
        <form class="tx">
          <span class="freq">${this.role === 'ground' ? 'GND' : `TWR ${freqFor(g.airport.icao)}`}</span>
          <input type="text" aria-label="Radio instruction" placeholder="Type an instruction, e.g. ${AIRLINES[g.level.airlines[0]]?.icao ?? 'SWA'}123 runway ${g.arrEnd.name} cleared to land  (Enter to focus)" autocomplete="off" spellcheck="false" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="tx-suggest" />
          <ul class="suggest hidden" id="tx-suggest" role="listbox" aria-label="Suggested instructions"></ul>
          <button class="btn icon mic" type="button" title="Speak an instruction (V)" aria-label="Speak an instruction">${ICON.mic}</button>
          <button class="btn primary send" type="submit" aria-label="Transmit">${ICON.send}<span class="lbl">Transmit</span></button>
          <div class="feedback" role="status" aria-live="polite"></div>
        </form>
      </footer>
      <div class="overlay hidden"></div>`;
    this.root.appendChild(wrap);
    const q = <T extends HTMLElement>(s: string) => wrap.querySelector(s) as T;
    this.dom = {
      canvas: q('canvas'),
      map: q('.map'),
      strips: q('.strips'),
      log: q('.log'),
      input: q('.tx input'),
      feedback: q('.feedback'),
      popup: q('.popup'),
      top: q('.tb-stats'),
      tutorial: q('.tutorial'),
      overlay: q('.overlay'),
      mic: q('.mic'),
      home: q('.home-pill'),
      inbound: q('.inbound'),
      logJump: q('.log-jump'),
      pause: q('.pause-card'),
    };
    this.dom.log.addEventListener('scroll', () => this.onLogScroll(), { passive: true });
    this.logFollow = true;
    this.logMissed = 0;
    this.metarSig = '';
    this.updateMetar();
    this.renderer = new Canvas2DRenderer(this.dom.canvas);
    this.onResize();
    this.frameAirport();
    this.resizeObs?.disconnect();
    // The map's box changes with window size, rotation and layout (tabs, panels): follow the box, not the window.
    this.resizeObs = new ResizeObserver(() => this.onResize());
    this.resizeObs.observe(this.dom.map);
    this.bindInput(wrap);
    this.dom.top.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('[data-reconnect]')) this.showLostDialog();
      else if ((e.target as HTMLElement).closest('[data-partner-open]')) this.showPartnerDialog();
    });
    if (!this.speech.available()) this.dom.mic.style.display = 'none';
    if (window.matchMedia('(max-width: 700px)').matches) this.dom.input.placeholder = 'Type an instruction';
    this.unread = 0;
  }

  /** The home view: the airport plus the last couple of miles of final. */
  private homeView(): { center: Pt; radius: number } {
    const g = this.game!;
    const back = dirFromHeading(g.arrEnd.heading);
    const r = g.airport.view.radius;
    return { center: { x: g.airport.view.center.x - back.x * r * 0.3, y: g.airport.view.center.y - back.y * r * 0.3 }, radius: r * 1.1 };
  }

  /** Frame the airport at once (new game, resize). */
  private frameAirport(): void {
    const v = this.homeView();
    this.renderer!.cam.fit(v.center, v.radius);
  }

  /** Glide back to the home view (button, Home key, deselecting while away). */
  private goHome(): void {
    const cam = this.renderer!.cam;
    const v = this.homeView();
    cam.animateTo(v.center, cam.fitScale(v.radius));
  }

  /** Is the airport out of sight? Its centre off-screen, or zoomed so far out it is a speck. */
  private awayFromAirport(): boolean {
    const g = this.game;
    const cam = this.renderer?.cam;
    if (!g || !cam) return false;
    if (cam.target) return false;
    const v = this.homeView();
    return !cam.inView(g.airport.view.center, 24) || cam.scale < cam.fitScale(v.radius) * 0.25;
  }

  /** Clear the selection. If the view had wandered off with the aircraft, come back to the airport. */
  private deselect(): void {
    this.selected = null;
    this.hidePopup();
    if (this.awayFromAirport()) this.goHome();
  }

  private onResize(): void {
    if (!this.renderer) return;
    const r = this.dom.map.getBoundingClientRect();
    const keep = { ...this.renderer.cam.center };
    const oldScale = this.renderer.cam.scale;
    this.renderer.resize(r.width, r.height, canvasRatio(this.style, window.devicePixelRatio));
    this.tower3d?.resize();
    this.renderer.cam.center = keep;
    this.renderer.cam.scale = oldScale;
  }

  private bindInput(wrap: HTMLElement): void {
    const cv = this.dom.canvas;
    let drag: { x: number; y: number; moved: boolean } | null = null;
    // Active pointers, for two-finger pinch zoom and pan on touch screens.
    const pointers = new Map<number, Pt>();
    cv.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = cv.getBoundingClientRect();
      this.renderer!.cam.zoomAt({ x: e.clientX - r.left, y: e.clientY - r.top }, e.deltaY < 0 ? 1.15 : 1 / 1.15);
      this.hidePopup();
    }, { passive: false });
    cv.addEventListener('pointerdown', (e) => {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      // A second finger turns the gesture into a pinch: it is never a tap.
      drag = pointers.size === 1 ? { x: e.clientX, y: e.clientY, moved: false } : drag && { ...drag, moved: true };
      cv.setPointerCapture(e.pointerId);
    });
    cv.addEventListener('pointermove', (e) => {
      const r = cv.getBoundingClientRect();
      const prev = pointers.get(e.pointerId);
      if (prev && pointers.size === 2) {
        const other = [...pointers.entries()].find(([id]) => id !== e.pointerId)![1];
        const cur = { x: e.clientX, y: e.clientY };
        const p = pinchStep(prev, other, cur, other);
        const cam = this.renderer!.cam;
        cam.zoomAt({ x: p.mid.x - r.left, y: p.mid.y - r.top }, p.factor);
        cam.stop();
        cam.center.x -= p.pan.x / cam.scale;
        cam.center.y += p.pan.y / cam.scale;
        pointers.set(e.pointerId, cur);
        this.hidePopup();
        return;
      }
      if (prev) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (drag) {
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        if (drag.moved || Math.abs(dx) + Math.abs(dy) > (e.pointerType === 'mouse' ? 4 : 8)) {
          drag.moved = true;
          const cam = this.renderer!.cam;
          cam.stop();
          cam.center.x -= dx / cam.scale;
          cam.center.y += dy / cam.scale;
          drag.x = e.clientX;
          drag.y = e.clientY;
          this.hidePopup();
        }
      } else if (this.game && e.pointerType === 'mouse') {
        const ac = this.renderer!.pick(this.game, e.clientX - r.left, e.clientY - r.top);
        const veh = !ac && this.renderer!.pickVehicle(this.game, e.clientX - r.left, e.clientY - r.top);
        this.hover = ac?.callsign ?? (veh ? OPS_CALLSIGN : null);
        cv.style.cursor = ac || veh ? 'pointer' : 'grab';
      }
    });
    const release = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pointers.size === 0) drag = null;
    };
    cv.addEventListener('pointerup', (e) => {
      const r = cv.getBoundingClientRect();
      if (drag && !drag.moved && pointers.size === 1 && this.game) {
        const ac = this.renderer!.pick(this.game, e.clientX - r.left, e.clientY - r.top, pickRadius(e.pointerType));
        if (ac) this.select(ac.callsign, true);
        else if (this.renderer!.pickVehicle(this.game, e.clientX - r.left, e.clientY - r.top, pickRadius(e.pointerType))) this.select(OPS_CALLSIGN, true);
        else this.deselect();
      }
      release(e);
    });
    cv.addEventListener('pointercancel', release);
    // Commands fire on pointerdown: strips re-render often and a click could be lost in between.
    wrap.addEventListener('pointerdown', (e) => {
      const t = (e.target as HTMLElement).closest('[data-cmd]') as HTMLElement | null;
      if (!t || e.button !== 0) return;
      e.preventDefault();
      this.command(t.dataset.cs!, t.dataset.cmd as CommandKind, t.dataset.arg || undefined, t.dataset.via ? t.dataset.via.split(',') : undefined, t.dataset.runway || undefined);
    });
    wrap.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest('[data-cmd],[data-speed],[data-act],[data-strip],[data-tab],[data-inbound]') as HTMLElement | null;
      if (!t) return;
      if (t.dataset.inbound) {
        this.focusAircraft(t.dataset.inbound);
        return;
      }
      if (t.dataset.cmd) {
        // Pointer presses already ran on pointerdown; detail 0 means Enter or Space on a focused button.
        if (e.detail === 0) this.command(t.dataset.cs!, t.dataset.cmd as CommandKind, t.dataset.arg || undefined, t.dataset.via ? t.dataset.via.split(',') : undefined, t.dataset.runway || undefined);
        return;
      }
      if (t.dataset.tab) {
        this.showTab(t.dataset.tab as 'strips' | 'radio');
      } else if (t.dataset.speed) {
        this.speedIdx = +t.dataset.speed;
      } else if (t.dataset.act === 'menu') {
        this.showMenu();
      } else if (t.dataset.act === 'autoplay') {
        this.toggleAutoplay();
      } else if (t.dataset.act === 'quick') {
        this.toggleVolumePop();
      } else if (t.dataset.act === 'zoomin' || t.dataset.act === 'zoomout') {
        const cam = this.renderer!.cam;
        cam.zoomAt({ x: cam.w / 2, y: cam.h / 2 }, t.dataset.act === 'zoomin' ? 1.3 : 1 / 1.3);
      } else if (t.dataset.act === 'recentre' || t.dataset.act === 'home') {
        this.goHome();
      } else if (t.dataset.act === 'tower3d') {
        void this.toggleTower3D();
      } else if (t.dataset.act === 'logjump') {
        this.logToEnd();
      } else if (t.dataset.act === 'help') {
        this.showHelp();
      } else if (t.dataset.act === 'mapkey') {
        this.showHelp('map');
      } else if (t.dataset.act === 'guide' && t.dataset.page) {
        this.showHelp(t.dataset.page as GuideTab);
      } else if (t.dataset.act === 'info') {
        this.showInfo();
      } else if (t.dataset.act === 'retry') {
        this.start(this.game!.level);
      } else if (t.dataset.act === 'replay') {
        this.enterReplay();
      } else if (t.dataset.act === 'replayexit') {
        this.exitReplay();
      } else if (t.dataset.act === 'replayplay') {
        if (this.replay?.player.done) this.replay.player.seek(this.replay.player.start);
        this.speedIdx = this.speedIdx === 0 ? 1 : 0;
      } else if (t.dataset.act === 'resume') {
        this.resume();
      } else if (t.dataset.act === 'close') {
        this.closeOverlay();
      } else if (t.dataset.act === 'next') {
        this.game?.advanceTutorial();
        // Reading steps pause the clock (see updateTutorial); carry on once the player is ready.
        if (this.speedIdx === 0) this.speedIdx = 1;
      } else if (t.dataset.act === 'nextlevel') {
        const i = LEVELS.indexOf(this.game!.level);
        this.start(LEVELS[Math.min(LEVELS.length - 1, i + 1)]);
      } else if (t.dataset.strip) {
        this.select(t.dataset.strip, false);
      }
    });
    wrap.querySelector('.mtabs')?.addEventListener('keydown', (e) => {
      const k = (e as KeyboardEvent).key;
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(k)) return;
      e.preventDefault();
      e.stopPropagation();
      const tab = k === 'ArrowLeft' || k === 'Home' ? 'strips' : 'radio';
      this.showTab(tab);
      wrap.querySelector<HTMLElement>(`[data-tab="${tab}"]`)?.focus();
    });
    const form = wrap.querySelector('form')!;
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      this.submitRadio();
    });
    const input = this.dom.input;
    input.addEventListener('input', () => {
      this.suggIdx = -1;
      this.refreshSuggest();
    });
    input.addEventListener('focus', () => this.refreshSuggest());
    input.addEventListener('blur', () => this.hideSuggest());
    input.addEventListener('keydown', (e) => this.onSuggestKey(e));
    const list = wrap.querySelector('.suggest') as HTMLElement;
    // Keep focus in the field while picking with the mouse or a finger.
    list.addEventListener('mousedown', (e) => e.preventDefault());
    list.addEventListener('click', (e) => {
      const li = (e.target as HTMLElement).closest('[data-i]') as HTMLElement | null;
      if (li) this.pickSuggestion(Number(li.dataset.i), true);
    });
    this.dom.mic.onclick = () => this.listen();
    this.wireVolume(wrap);
    wrap.querySelector<HTMLInputElement>('.qs-autoplay')?.addEventListener('change', (e) => this.toggleAutoplay((e.target as HTMLInputElement).checked));
    this.mountPartnerSection(wrap.querySelector('.qs-partner') as HTMLElement);
    window.onkeydown = (e) => this.onKey(e);
  }

  private tower3d: { update(g: Game, sel: string | null, c: (a: Aircraft) => string): void; resize(): void; dispose(): void } | null = null;

  private tower3dLoading = false;

  private async toggleTower3D(): Promise<void> {
    const box = this.root.querySelector('.tower3d') as HTMLElement;
    const btn = this.root.querySelector('[data-act=tower3d]') as HTMLElement;
    if (this.tower3dLoading) return;
    if (this.tower3d) {
      this.tower3d.dispose();
      this.tower3d = null;
      box.classList.add('hidden');
      btn.classList.remove('on');
      btn.setAttribute('aria-pressed', 'false');
      return;
    }
    this.tower3dLoading = true;
    const game = this.game;
    let mod: typeof import('./tower3d');
    try {
      mod = await loadTower3D();
    } catch {
      // Almost always a new release went live after this page loaded: the 3D code has a new file
      // name, so the old one is gone. Say so instead of leaving a button that does nothing.
      this.feedback('The 3D view could not load: the game was updated since this page opened. Reload the page to use it.', 'bad');
      return;
    } finally {
      this.tower3dLoading = false;
    }
    const { Tower3DView } = mod;
    if (this.game !== game || !box.isConnected || this.tower3d) return;
    if (!Tower3DView.supported()) {
      this.feedback('3D view needs WebGL, which this browser does not support.', 'bad');
      return;
    }
    box.classList.remove('hidden');
    btn.classList.add('on');
    btn.setAttribute('aria-pressed', 'true');
    this.tower3d = new Tower3DView(box);
  }

  /** Phone layout: switch the shared panel between the strip bay and the radio log. */
  private showTab(tab: 'strips' | 'radio'): void {
    const wrap = this.root.querySelector('.game');
    if (!wrap) return;
    wrap.classList.toggle('tab-radio', tab === 'radio');
    wrap.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => {
      const on = b.dataset.tab === tab;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
    });
    if (tab === 'radio') {
      this.unread = 0;
      this.setBadge('radio', '');
      this.logToEnd();
    }
  }

  /** True when the radio log shows its last line (a few pixels of slack for rounding). */
  private logAtEnd(): boolean {
    const log = this.dom.log;
    return log.scrollHeight - log.scrollTop - log.clientHeight < 16;
  }

  /** The player scrolled the radio log: back at the end it follows new messages again. */
  private onLogScroll(): void {
    // A hidden log (phone, Strips tab) reports no size: leave its state alone.
    if (!this.dom.log.clientHeight) return;
    const atEnd = this.logAtEnd();
    if (atEnd === this.logFollow) return;
    this.logFollow = atEnd;
    if (atEnd) this.logMissed = 0;
    this.updateLogJump();
  }

  /** Shows the latest radio messages and follows new ones again. */
  private logToEnd(): void {
    this.dom.log.scrollTop = this.dom.log.scrollHeight;
    this.logFollow = true;
    this.logMissed = 0;
    this.updateLogJump();
  }

  /** Page Up / Page Down move the radio log by most of a screen. */
  private scrollLog(dir: 1 | -1): void {
    const log = this.dom.log;
    // Phone layout on the Strips tab: show the radio first.
    const tabs = this.root.querySelector<HTMLElement>('.game:not(.tab-radio) .mtabs');
    if (!log.clientHeight && tabs && getComputedStyle(tabs).display !== 'none') return this.showTab('radio');
    log.scrollTop += dir * Math.max(40, log.clientHeight - 40);
    this.onLogScroll();
  }

  private updateLogJump(): void {
    const b = this.dom.logJump;
    b.classList.toggle('hidden', this.logFollow);
    const text = this.logMissed ? `${Math.min(this.logMissed, 99)} new` : 'Latest';
    const span = b.querySelector('span');
    if (span && span.textContent !== text) span.textContent = text;
    b.setAttribute('aria-label', this.logMissed ? `${this.logMissed} new radio messages: jump to the latest` : 'Jump to the latest radio messages');
  }

  private setBadge(tab: 'strips' | 'radio', text: string): void {
    const b = this.root.querySelector(`[data-tab="${tab}"] .mt-badge`);
    if (b && b.textContent !== text) b.textContent = text;
  }

  private listen(): void {
    const mic = this.dom.mic;
    if (mic.classList.contains('on')) {
      this.speech.stop();
      return;
    }
    mic.classList.add('on');
    this.feedback(
      this.voice.engine === 'whisper'
        ? 'Recording… press the mic (or V) again when you have finished speaking.'
        : 'Listening… say e.g. "Southwest one two three, runway two seven, cleared to land"',
      'info',
    );
    this.speech.listen(
      (text) => {
        this.dom.input.value = text;
        this.transmit(text);
      },
      (msg) => this.feedback(msg, 'bad'),
      () => mic.classList.remove('on'),
    );
  }

  private onKey(e: KeyboardEvent): void {
    if (!this.game) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (!this.dom.overlay.classList.contains('hidden')) {
      if (e.key === 'Escape' && !this.endShown) this.closeOverlay();
      return;
    }
    // A dialog over the shift (multiplayer, a swap request) has the keyboard: no instructions behind it.
    if (this.root.querySelector('.menu-dialog')) return;
    const typing = document.activeElement === this.dom.input;
    // Enter and Space belong to whichever button, tab or field has focus.
    const onControl = document.activeElement instanceof HTMLElement && document.activeElement !== document.body && document.activeElement.matches('button, select, textarea, a, [role=tab]');
    if (onControl && (e.key === 'Enter' || e.key === ' ')) return;
    // The pause card: Space, Enter or Esc resumes (Space is handled with the speed keys below).
    if (this.pauseCardShown() && !this.volumePopOpen() && (e.key === 'Escape' || (e.key === 'Enter' && !typing))) {
      e.preventDefault();
      this.resume();
      return;
    }
    if (e.key === 'Escape') {
      if (this.volumePopOpen()) return this.toggleVolumePop(false, true);
      if (typing) this.dom.input.blur();
      this.deselect();
      return;
    }
    // Page Up / Page Down scroll back through the radio log, even while typing; End (below) returns to the latest.
    if (e.key === 'PageUp' || e.key === 'PageDown') {
      e.preventDefault();
      this.scrollLog(e.key === 'PageUp' ? -1 : 1);
      return;
    }
    if (typing) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      this.dom.input.focus();
      return;
    }
    if (e.key === '?') {
      this.showHelp();
      return;
    }
    // Volume: , and . (also < and >) step it down and up; Shift + M mutes. Letters alone stay for instructions.
    if (e.key === ',' || e.key === '<' || e.key === '.' || e.key === '>') {
      e.preventDefault();
      this.nudgeVolume(e.key === ',' || e.key === '<' ? -1 : 1);
      return;
    }
    if (e.shiftKey && (e.key === 'A' || e.key === 'a') && this.autoplayAllowed()) {
      e.preventDefault();
      this.toggleAutoplay();
      return;
    }
    if (e.shiftKey && (e.key === 'M' || e.key === 'm')) {
      e.preventDefault();
      this.toggleMute();
      return;
    }
    if ((e.key === 'i' || e.key === 'I') && !this.root.querySelector('.menu-dialog')) {
      e.preventDefault();
      this.showInfo();
      return;
    }
    if (e.key === 'Home') {
      e.preventDefault();
      this.goHome();
      return;
    }
    if (e.key === 'End' && !(document.activeElement instanceof HTMLElement && document.activeElement.matches('[role=tab]'))) {
      e.preventDefault();
      this.logToEnd();
      return;
    }
    if ((e.key === 'v' || e.key === 'V') && this.speech.available()) {
      e.preventDefault();
      this.listen();
      return;
    }
    if (e.key === ' ') {
      e.preventDefault();
      if (this.speedIdx === 0) this.resume();
      else this.speedIdx = 0;
      return;
    }
    // Down / ] and Up / [ step through the aircraft in strip order. Tab stays free for moving focus.
    const arrowsBusy = document.activeElement instanceof HTMLElement && document.activeElement.matches('[role=tab], select, input, textarea, .log');
    const step = e.key === ']' || (e.key === 'ArrowDown' && !arrowsBusy) ? 1 : e.key === '[' || (e.key === 'ArrowUp' && !arrowsBusy) ? -1 : 0;
    if (step) {
      e.preventDefault();
      // The inspection vehicle's strip comes first, then the aircraft.
      const list = [...(this.game.inspection ? [OPS_CALLSIGN] : []), ...this.sortedAircraft().map((a) => a.callsign)];
      if (!list.length) return;
      const i = list.indexOf(this.selected ?? '');
      const next = list[i < 0 ? (step > 0 ? 0 : list.length - 1) : (i + step + list.length) % list.length];
      this.focusAircraft(next);
      return;
    }
    // Left / Right choose which runway exit R assigns, or the intersection T taxis a departure to;
    // Shift + Left / Right the taxi route.
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !arrowsBusy && this.selected) {
      const ac = this.game.byCallsign(this.selected);
      const dir = e.key === 'ArrowRight' ? 1 : -1;
      const rws = ac ? this.runwayChoices(ac) : [];
      if (ac && e.shiftKey && rws.length > 1) {
        e.preventDefault();
        const names = rws.map((r) => r.name);
        const cur = Math.max(0, names.indexOf(this.pickedRunway(ac)));
        this.runwayPick = names[(cur + dir + names.length) % names.length];
        this.dom.popup.dataset.sig = '';
        this.stripSig = '';
        return;
      }
      const routes = ac && this.game.available(ac).includes('taxi') ? this.routeChoices(ac) : [];
      if (ac && e.shiftKey && routes.length > 1) {
        e.preventDefault();
        const keys = routes.map((r) => r.via.join(','));
        const cur = Math.max(0, keys.indexOf(this.pickedRoute(ac)));
        this.routePick = keys[(cur + dir + keys.length) % keys.length];
        this.dom.popup.dataset.sig = '';
        this.stripSig = '';
        return;
      }
      // A taxiing aircraft: Left / Right pick the taxiway O holds it short of (Shift + Left / Right
      // when the plain arrows already pick a departure's runway entry).
      const holds = ac && this.game.available(ac).includes('holdShortOf') ? this.game.holdShortOptions(ac) : [];
      const entries = ac ? this.entryChoices(ac) : [];
      const entryArrows = !!ac && (entries.length > 0 || (ac.phase === 'taxi' && !!ac.entry));
      if (ac && holds.length && e.shiftKey === entryArrows) {
        e.preventDefault();
        const cur = Math.max(0, holds.indexOf(this.pickedHoldShort(ac) ?? ''));
        this.holdShortPick = holds[(cur + dir + holds.length) % holds.length];
        this.dom.popup.dataset.sig = '';
        return;
      }
      if (ac && entryArrows) {
        e.preventDefault();
        const names = ['', ...entries.map((x) => x.name)];
        const cur = Math.max(0, names.indexOf(this.pickedEntry(ac)));
        this.entryPick = names[(cur + dir + names.length) % names.length];
        this.routePick = null;
        this.dom.popup.dataset.sig = '';
        this.stripSig = '';
        return;
      }
      const choices = ac ? this.exitChoices(ac) : [];
      const n = choices.length;
      if (ac && n) {
        e.preventDefault();
        const cur = Math.max(0, choices.findIndex((c) => c.name === this.pickedExit(ac)));
        this.exitPick = choices[(cur + (e.key === 'ArrowRight' ? 1 : -1) + n) % n].name;
        this.dom.popup.dataset.sig = '';
        return;
      }
      return;
    }
    if (e.key === '+' || e.key === '=' || e.key === '-') {
      const cam = this.renderer!.cam;
      cam.zoomAt({ x: cam.w / 2, y: cam.h / 2 }, e.key === '-' ? 1 / 1.3 : 1.3);
      return;
    }
    if (/^[0-4]$/.test(e.key)) {
      this.speedIdx = +e.key;
      return;
    }
    if (this.selected === OPS_CALLSIGN) {
      const key = e.key.toUpperCase();
      const kind = this.game.opsAvailable().find((k) => COMMAND_KEYS[k] === key);
      if (kind && roleCan(this.role, kind)) {
        e.preventDefault();
        this.command(OPS_CALLSIGN, kind);
      }
      return;
    }
    const ac = this.selected ? this.game.byCallsign(this.selected) : null;
    if (ac) {
      const key = e.key.toUpperCase();
      // A letter may serve two instructions that never apply at once (Y: behind traffic, line up / push back).
      const withKey = (Object.keys(COMMAND_KEYS) as CommandKind[]).filter((k) => COMMAND_KEYS[k] === key);
      const kind = withKey.find((k) => this.game!.available(ac).includes(k)) ?? withKey[0];
      // An emergency on final: L / A give it the runway picked with Shift + Left / Right.
      const rw = (kind === 'clearLand' || kind === 'continueApproach') && this.runwayChoices(ac).length > 1 ? this.pickedRunway(ac) : undefined;
      if (kind && rw && rw !== ac.runway.name && roleCan(this.role, kind)) {
        e.preventDefault();
        return this.command(ac.callsign, kind, rw);
      }
      // After a runway change: T re-taxis a departure to the runway picked with Shift + Left / Right.
      const dep = kind === 'taxi' && ac.kind === 'departure' && this.runwayChoices(ac).length > 1 ? this.pickedRunway(ac) : undefined;
      if (dep && dep !== ac.runway.name && roleCan(this.role, 'taxi')) {
        e.preventDefault();
        return this.command(ac.callsign, 'taxi', undefined, undefined, dep);
      }
      if (kind && this.game.available(ac).includes(kind) && roleCan(this.role, kind)) {
        e.preventDefault();
        if (kind === 'taxi') return this.command(ac.callsign, kind, this.taxiIntersection(ac, this.pickedEntry(ac)), this.taxiVia(ac));
        const arg = kind === 'exitVia' ? this.pickedExit(ac) : kind === 'holdShortOf' ? this.pickedHoldShort(ac) : undefined;
        this.command(ac.callsign, kind, arg);
      } else if (kind === 'lineUpBehind' && roleCan(this.role, kind)) {
        // Y with no conditional line-up possible: say why instead of doing nothing.
        const why = this.game.lineUpBehindUnavailable(ac);
        if (why) {
          e.preventDefault();
          this.feedback(why, 'info');
        }
      }
    }
  }

  private select(cs: string, popup: boolean): void {
    if (this.selected !== cs) {
      this.exitPick = null;
      this.holdShortPick = null;
      this.entryPick = null;
      this.routePick = null;
      this.runwayPick = null;
    }
    this.selected = cs;
    this.sound.click();
    if (popup) this.showPopup(cs);
    else this.hidePopup();
    // Centre the map on aircraft selected from the strip bay if off-screen.
    const ac = this.game?.byCallsign(cs);
    if (ac && this.renderer && !popup) {
      const s = this.renderer.cam.toScreen(ac.pos);
      if (s.x < 0 || s.y < 0 || s.x > this.renderer.cam.w || s.y > this.renderer.cam.h) this.renderer.cam.animateTo(ac.pos, this.renderer.cam.scale);
    }
  }

  private showPopup(cs: string): void {
    this.dom.popup.dataset.cs = cs;
    this.dom.popup.classList.remove('hidden');
    this.updatePopup();
  }

  private hidePopup(): void {
    this.dom.popup.classList.add('hidden');
    delete this.dom.popup.dataset.cs;
  }

  private updatePopup(): void {
    const cs = this.dom.popup.dataset.cs;
    const g = this.game!;
    if (!cs) return;
    if (cs === OPS_CALLSIGN) return this.updateOpsPopup();
    const ac = g.byCallsign(cs);
    if (!ac) return this.hidePopup();
    const avail = g.available(ac).filter((k) => roleCan(this.role, k));
    // An emergency that can still be given another runway always shows the runway choice (with L).
    const cmds = this.runwayChoices(ac).length > 1 && roleCan(this.role, 'clearLand') && !avail.includes('clearLand') ? ['clearLand' as CommandKind, ...avail] : avail;
    const holds = cmds.includes('holdShortOf') ? g.holdShortOptions(ac) : [];
    // Explain a missing "line up behind" where the player would look for it (conditional.ts).
    const noLub = roleCan(this.role, 'lineUpBehind') ? g.lineUpBehindUnavailable(ac) : null;
    const sig = `${cs}|${cmds.join(',')}|${g.statusText(ac)}|${holds.join(',')}|${noLub ?? ''}`;
    if (this.dom.popup.dataset.sig !== sig) {
      this.dom.popup.dataset.sig = sig;
      this.dom.popup.setAttribute('aria-label', `Instructions for ${ac.spoken}`);
      const announce = this.root.querySelector('.announce');
      if (announce) announce.textContent = `${ac.spoken}, ${g.statusText(ac)}. ${cmds.length ? cmds.map((k) => `${COMMAND_KEYS[k]}: ${this.cmdLabel(ac, k)}`).join(', ') : 'No instruction needed.'}`;
      this.dom.popup.innerHTML = `
        <div class="pp-head" style="color:${this.renderer!.colorFor(ac)}">${ac.callsign} <span>${esc(ac.spoken)}</span></div>
        <div class="pp-status">${esc(g.statusText(ac))}</div>
        ${cmds.length ? cmds.map((k) => (k === 'clearLand' && this.runwayChoices(ac).length > 1 ? this.runwayButtons(ac) : k === 'exitVia' ? this.exitButtons(ac) : k === 'holdShortOf' && holds.length > 1 ? this.holdShortButtons(ac) : k === 'taxi' ? this.taxiButtons(ac, `<button class="btn cmd cmd-${k}" data-cs="${cs}" data-cmd="${k}" title="${esc(commandTitle(k))}">${this.cmdLabel(ac, k)}<kbd>${COMMAND_KEYS[k]}</kbd></button>`) : `<button class="btn cmd cmd-${k}" data-cs="${cs}" data-cmd="${k}" title="${esc(commandTitle(k))}">${this.cmdLabel(ac, k)}<kbd>${COMMAND_KEYS[k]}</kbd></button>`)).join('') : '<div class="pp-none">No instruction needed right now.</div>'}${noLub ? `<div class="pp-why" role="note"><b>Line up behind</b> not available: ${esc(noLub)}</div>` : ''}`;
    }
    const s = this.renderer!.cam.toScreen(ac.pos);
    const pw = 220;
    const x = Math.min(Math.max(8, s.x + 24), this.renderer!.cam.w - pw - 8);
    const y = Math.min(Math.max(8, s.y + 18), this.renderer!.cam.h - this.dom.popup.offsetHeight - 8);
    this.dom.popup.style.left = `${x}px`;
    this.dom.popup.style.top = `${y}px`;
  }

  /** The instruction popup for the runway inspection vehicle. */
  private updateOpsPopup(): void {
    const g = this.game!;
    const insp = g.inspection;
    if (!insp) return this.hidePopup();
    const cmds = g.opsAvailable().filter((k) => roleCan(this.role, k));
    const sig = `${OPS_CALLSIGN}|${cmds.join(',')}|${g.opsStatus()}`;
    if (this.dom.popup.dataset.sig !== sig) {
      this.dom.popup.dataset.sig = sig;
      this.dom.popup.setAttribute('aria-label', `Instructions for ${OPS_SPOKEN}`);
      const announce = this.root.querySelector('.announce');
      if (announce) announce.textContent = `${OPS_SPOKEN}, ${g.opsStatus()}. ${cmds.length ? cmds.map((k) => `${COMMAND_KEYS[k]}: ${this.opsLabel(k)}`).join(', ') : 'No instruction needed.'}`;
      this.dom.popup.innerHTML = `
        <div class="pp-head" style="color:var(--warn)">${OPS_CALLSIGN} <span>${OPS_SPOKEN} · airport operations</span></div>
        <div class="pp-status">${esc(g.opsStatus())}</div>
        ${cmds.length ? cmds.map((k) => `<button class="btn cmd cmd-${k}" data-cs="${OPS_CALLSIGN}" data-cmd="${k}">${this.opsLabel(k)}<kbd>${COMMAND_KEYS[k]}</kbd></button>`).join('') : '<div class="pp-none">No instruction needed right now.</div>'}`;
    }
    const s = this.renderer!.cam.toScreen(insp.pos);
    const pw = 220;
    this.dom.popup.style.left = `${Math.min(Math.max(8, s.x + 24), this.renderer!.cam.w - pw - 8)}px`;
    this.dom.popup.style.top = `${Math.min(Math.max(8, s.y + 18), this.renderer!.cam.h - this.dom.popup.offsetHeight - 8)}px`;
  }

  /** Button wording for the inspection vehicle, in the region's phraseology. */
  private opsLabel(k: CommandKind): string {
    const g = this.game!;
    const rw = g.inspection ? g.activeName.get(g.inspection.runwayId) ?? '' : '';
    const insp = g.inspection;
    const at = insp && insp.progress === 0 && insp.from > 1 ? ` at ${insp.fromName}` : '';
    if (k === 'opsEnter') return g.icao ? `Enter runway ${rw}${at}` : `Proceed on runway ${rw}${at}`;
    if (k === 'opsHold') return `Hold short of ${rw}`;
    return g.icao ? `Vacate runway ${rw}` : `Exit runway ${rw}`;
  }

  /** The inspection vehicle's strip, at the top of the bay while an inspection is under way. */
  private opsStripHtml(): string {
    const g = this.game!;
    const insp = g.inspection;
    if (!insp) return '';
    const cmds = g.opsAvailable().filter((k) => roleCan(this.role, k));
    const needs = insp.state === 'request' && cmds.length > 0;
    const rw = g.activeName.get(insp.runwayId) ?? '';
    const cls = ['strip', 'vehicle', needs ? 'needs' : '', this.selected === OPS_CALLSIGN ? 'sel' : ''].join(' ');
    const wait = insp.state === 'request' || insp.state === 'held' ? Math.floor(g.t - insp.since) : -1;
    return `<h2>Vehicles <span>1</span></h2><div class="${cls}" data-strip="${OPS_CALLSIGN}">
      <div class="s-row"><button type="button" class="s-cs" data-strip="${OPS_CALLSIGN}" aria-label="${OPS_SPOKEN}, ${esc(g.opsStatus())}">${OPS_CALLSIGN}</button><span class="s-type">VEH</span>${needs ? '<span class="s-act" title="Airport operations are waiting for you to let them onto the runway">Action</span>' : ''}<span class="s-rwy">${esc(rw)}</span>${this.role !== 'solo' ? '<span class="s-pos tower">TWR</span>' : ''}<span class="s-em s-insp">${insp.reason === 'birdStrike' ? 'BIRD CHECK' : 'FOD CHECK'}</span></div>
      <div class="s-row s-sub"><span>${esc(g.opsStatus())}</span><span class="s-info">${wait > 30 ? `<span class="${wait > 90 ? 'late' : ''}">${wait}s</span>` : ''}</span></div>
      ${cmds.length ? `<div class="s-cmds">${cmds.map((k) => `<button class="btn cmd sm cmd-${k}" data-cs="${OPS_CALLSIGN}" data-cmd="${k}" title="${esc(commandTitle(k))}">${this.opsLabel(k)}</button>`).join('')}</div>` : ''}
    </div>`;
  }

  /**
   * Which exit R assigns, by name (an index would point at another exit as early ones become unreachable).
   * null: the exit already assigned, else the one closest to the gate. Left / Right move it.
   */
  private exitPick: string | null = null;

  /** Taxiway picked with Left / Right for O (hold short of); null = the nearest. */
  private holdShortPick: string | null = null;

  /** The taxiway O would hold the selected aircraft short of now. */
  private pickedHoldShort(ac: Aircraft): string | undefined {
    const opts = this.game!.holdShortOptions(ac);
    return this.holdShortPick && opts.includes(this.holdShortPick) ? this.holdShortPick : opts[0];
  }

  /** One small button per taxiway the aircraft can still hold short of. The picked one carries the O key. */
  private holdShortButtons(ac: Aircraft): string {
    const picked = this.pickedHoldShort(ac);
    const btns = this.game!.holdShortOptions(ac)
      .map((t) => `<button class="btn sm cmd cmd-holdShortOf${t === picked ? ' picked' : ''}" data-cs="${ac.callsign}" data-cmd="holdShortOf" data-arg="${esc(t)}" title="Hold short of ${esc(t)}">${esc(t)}${t === picked ? `<kbd>${COMMAND_KEYS.holdShortOf}</kbd>` : ''}</button>`)
      .join('');
    const shift = this.entryChoices(ac).length > 0 || (ac.phase === 'taxi' && !!ac.entry);
    return `<div class="pp-exits" role="group" aria-label="Hold short of a taxiway"><span>Hold short <kbd>${shift ? '⇧' : ''}←→</kbd></span>${btns}</div>`;
  }

  /** Usable exits in the order the pilot meets them. */
  private exitChoices(ac: Aircraft): { name: string; side: 'left' | 'right'; firm: boolean }[] {
    return this.game!.exitOptions(ac).filter((e) => e.valid && e.reachable);
  }

  /** The exit R would assign now. */
  private pickedExit(ac: Aircraft): string | undefined {
    const choices = this.exitChoices(ac);
    if (!choices.length) return undefined;
    const usable = (n: string | null | undefined) => (n && choices.some((c) => c.name === n) ? n : undefined);
    return usable(this.exitPick) ?? usable(ac.assignedExit) ?? usable(this.game!.suggestedExit(ac)) ?? choices[0].name;
  }

  /** Intersection choice for T: '' = full length, null = as cleared (full length at the stand). Left / Right move it. */
  private entryPick: string | null = null;

  /** Taxi route choice for T, as its via list joined with commas; null = the shortest. Shift + Left / Right move it. */
  private routePick: string | null = null;

  /** Intersections this departure can be sent to now (enough runway, reachable without a U-turn). */
  private entryChoices(ac: Aircraft): { name: string; tora: number }[] {
    return this.game!.taxiEntryOptions(ac);
  }

  private pickedEntry(ac: Aircraft): string {
    const names = this.entryChoices(ac).map((e) => e.name);
    if (this.entryPick !== null && (this.entryPick === '' || names.includes(this.entryPick))) return this.entryPick;
    return ac.phase === 'taxi' ? ac.entry?.name ?? '' : '';
  }

  /** The Command.intersection for a pick. A new clearance while taxiing always says which (full length or where). */
  private taxiIntersection(ac: Aircraft, pick: string): string | undefined {
    if (ac.phase === 'taxi') return pick || 'FULL';
    return pick || undefined;
  }

  private routeChoices(ac: Aircraft): { via: string[]; label: string }[] {
    if (ac.kind === 'departure' && ac.phase !== 'taxi' && !(ac.phase === 'holding' && ac.waitReason === 'stand')) return [];
    return this.game!.routeOptions(ac, this.pickedEntry(ac) || 'FULL');
  }

  private pickedRoute(ac: Aircraft): string {
    const keys = this.routeChoices(ac).map((r) => r.via.join(','));
    return this.routePick !== null && keys.includes(this.routePick) ? this.routePick : keys[0] ?? '';
  }

  /** The via list to send: only when a route other than the shortest was picked. */
  private taxiVia(ac: Aircraft): string[] | undefined {
    const keys = this.routeChoices(ac).map((r) => r.via.join(','));
    const r = this.pickedRoute(ac);
    return r && r !== keys[0] ? r.split(',') : undefined;
  }

  private hasTaxiChoices(ac: Aircraft): boolean {
    return this.entryChoices(ac).length > 0 || this.routeChoices(ac).length > 1 || (ac.phase === 'taxi' && !!ac.entry);
  }

  /**
   * Taxi buttons: full length or an intersection (FAA 3-9-10 ¶2, ICAO / SERA 1.4.10 m, p), and the route when
   * there is a real choice (FAA 3-7-2 ¶1, ICAO 12.3.4.7 "TAXI VIA"). For an aircraft already taxiing they issue a
   * new clearance from where it is.
   */
  private entryButtons(ac: Aircraft): string {
    const g = this.game!;
    const ft = (m: number) => (g.icao ? `${Math.floor(m / 10) * 10} m` : `${Math.floor((m * 3.28084) / 50) * 50} ft`);
    const taxiing = ac.phase === 'taxi';
    const entry = this.pickedEntry(ac);
    const route = this.pickedRoute(ac);
    const via = this.taxiVia(ac)?.join(',') ?? '';
    const current = ac.entry?.name ?? '';
    const key = (on: boolean) => (on ? `<kbd>${COMMAND_KEYS.taxi}</kbd>` : '');
    let html = '';
    if (ac.kind === 'departure') {
      const opts = [{ name: '', label: 'Full length', title: 'Full length' }, ...this.entryChoices(ac).map((e) => ({ name: e.name, label: e.name, title: `Intersection ${e.name}: ${ft(e.tora)} available` }))];
      const btns = opts
        .map((o) => {
          const cls = `${o.name === entry ? ' picked' : ''}${taxiing && o.name === current ? ' assigned' : ''}`;
          return `<button class="btn sm cmd cmd-taxi${cls}" data-cs="${ac.callsign}" data-cmd="taxi" data-arg="${esc(this.taxiIntersection(ac, o.name) ?? '')}" data-via="${esc(via)}" title="${esc(o.title)}${taxiing && o.name === current ? ' (current clearance)' : ''}">${esc(o.label)}${key(o.name === entry)}</button>`;
        })
        .join('');
      html += `<div class="pp-exits pp-entry" role="group" aria-label="${taxiing ? 'New taxi clearance' : 'Taxi'} to runway ${ac.runway.name}, full length or from an intersection"><span>${taxiing ? 'New clearance' : 'Taxi to'} ${ac.runway.name} <kbd>←→</kbd></span>${btns}</div>`;
    }
    const routes = this.routeChoices(ac);
    if (routes.length > 1 || (ac.kind === 'arrival' && routes.length)) {
      const btns = routes
        .map((r, i) => {
          const k = r.via.join(',');
          return `<button class="btn sm cmd cmd-taxi${k === route ? ' picked' : ''}" data-cs="${ac.callsign}" data-cmd="taxi" data-arg="${esc(ac.kind === 'departure' ? this.taxiIntersection(ac, entry) ?? '' : '')}" data-via="${esc(i === 0 ? '' : k)}" title="${esc(`Taxi via ${r.label}`)}">via ${esc(r.via.join(' '))}${ac.kind === 'arrival' ? key(k === route) : ''}</button>`;
        })
        .join('');
      html += `<div class="pp-exits pp-route" role="group" aria-label="Taxi route"><span>Route ${routes.length > 1 ? '<kbd>⇧←→</kbd>' : ''}</span>${btns}</div>`;
    }
    return html;
  }

  /** Which runway L gives an emergency on final; null = the one the crew asked for, else its current one. */
  private runwayPick: string | null = null;

  /**
   * Runways an emergency on final may be given (14 CFR 91.3, 7110.65 10-1-2): its current one, the one the
   * crew asked for, then the rest, longest first. Empty when it can no longer change runway.
   */
  private runwayChoices(ac: Aircraft): { name: string; length: number }[] {
    const g = this.game!;
    if (ac.kind === 'departure') return g.departureRunwayOptions(ac).map((name) => ({ name, length: 0 }));
    if (!g.canSwitchRunway(ac)) return [];
    const opts = g.landingRunwayOptions(ac).filter((o) => o.ok || o.name === ac.runway.name);
    const rank = (n: string) => (n === ac.runway.name ? 0 : n === ac.requestRunway ? 1 : 2);
    return opts.sort((a, b) => rank(a.name) - rank(b.name) || b.length - a.length).map((o) => ({ name: o.name, length: o.length }));
  }

  private pickedRunway(ac: Aircraft): string {
    const names = this.runwayChoices(ac).map((r) => r.name);
    if (this.runwayPick && names.includes(this.runwayPick)) return this.runwayPick;
    if (ac.requestRunway && names.includes(ac.requestRunway)) return ac.requestRunway;
    // A departure after a runway change: the new runway unless the crew asked to keep theirs.
    if (ac.kind === 'departure' && names.length > 1) return names.find((n) => n !== ac.runway.name) ?? ac.runway.name;
    return ac.runway.name;
  }

  /**
   * "Depart from" buttons after a runway change: re-taxi a departure to the new runway, or back to the old one
   * if the crew accepts its tailwind. The picked one carries the T key; the assigned one is shown, not sent.
   */
  private departureRunwayButtons(ac: Aircraft): string {
    const picked = this.pickedRunway(ac);
    const btns = this.runwayChoices(ac)
      .map((r) => {
        const mine = r.name === ac.runway.name;
        const cls = `${r.name === picked && !mine ? ' picked' : ''}${mine ? ' assigned' : ''}`;
        const note = r.name === ac.requestRunway ? (mine ? ', the crew asks to keep it' : ', requested by the crew') : mine ? ', current runway' : '';
        return `<button class="btn sm cmd cmd-taxi${cls}" data-cs="${ac.callsign}" data-cmd="taxi" data-runway="${esc(r.name)}"${mine ? ' disabled' : ''} title="${esc(`Runway ${r.name}, taxi${note}`)}">${esc(r.name)}${r.name === ac.requestRunway ? '*' : ''}${r.name === picked && !mine ? `<kbd>${COMMAND_KEYS.taxi}</kbd>` : ''}</button>`;
      })
      .join('');
    const req = ac.requestRunway ? ` · crew ${ac.requestRunway === ac.runway.name ? 'asks to keep' : 'asks for'} ${esc(ac.requestRunway)}` : '';
    return `<div class="pp-exits pp-runway" role="group" aria-label="Re-taxi to runway, after the runway change${req}"><span>Depart from <kbd>⇧←→</kbd>${req}</span>${btns}</div>`;
  }

  /** Taxi buttons for an aircraft: the runway choice after a runway change, then intersections and routes. */
  private taxiButtons(ac: Aircraft, plain: string): string {
    const runways = ac.kind === 'departure' && this.runwayChoices(ac).length > 1 ? this.departureRunwayButtons(ac) : '';
    // At the holding point the only taxi instruction is to the other runway.
    if (runways && ac.phase === 'holding' && ac.waitReason === 'holdingPoint') return runways;
    return runways + (this.hasTaxiChoices(ac) ? this.entryButtons(ac) : plain);
  }

  /** "Land on" buttons, one per runway the emergency can use. The picked one carries the L key. */
  private runwayButtons(ac: Aircraft): string {
    const g = this.game!;
    const picked = this.pickedRunway(ac);
    const len = (m: number) => (g.icao ? `${Math.round(m / 10) * 10} m` : `${Math.round((m * 3.28084) / 100) * 100} ft`);
    const btns = this.runwayChoices(ac)
      .map((r) => {
        const cls = `${r.name === picked ? ' picked' : ''}${r.name === ac.runway.name ? ' assigned' : ''}`;
        const note = r.name === ac.requestRunway ? ', requested by the crew' : r.name === ac.runway.name ? ', current runway' : '';
        return `<button class="btn sm cmd cmd-clearLand${cls}" data-cs="${ac.callsign}" data-cmd="clearLand" data-arg="${esc(r.name)}" title="${esc(`Runway ${r.name}, cleared to land (${len(r.length)}${note})`)}">${esc(r.name)}${r.name === ac.requestRunway ? '*' : ''}${r.name === picked ? `<kbd>${COMMAND_KEYS.clearLand}</kbd>` : ''}</button>`;
      })
      .join('');
    const req = ac.requestRunway ? ` · crew asks for ${esc(ac.requestRunway)}` : '';
    return `<div class="pp-exits pp-runway" role="group" aria-label="Cleared to land on runway, any suitable runway for an emergency${req}"><span>Land on <kbd>⇧←→</kbd>${req}</span>${btns}</div>`;
  }

  /** One small button per usable runway exit (FAA 3-10-9 a / ICAO 1.4.20 e). The picked one carries the R key. */
  private exitButtons(ac: Aircraft): string {
    const picked = this.pickedExit(ac);
    const btns = this.exitChoices(ac)
      .map((e) => `<button class="btn sm cmd cmd-exitVia${e.name === picked ? ' picked' : ''}${e.name === ac.assignedExit ? ' assigned' : ''}" data-cs="${ac.callsign}" data-cmd="exitVia" data-arg="${esc(e.name)}" aria-pressed="${e.name === ac.assignedExit}" title="${e.side === 'left' ? 'Left' : 'Right'} turn-off${e.firm ? ', needs firm braking (if able)' : ''}${e.name === ac.assignedExit ? ' (assigned)' : ''}">${esc(e.name)}${e.name === picked ? `<kbd>${COMMAND_KEYS.exitVia}</kbd>` : ''}</button>`)
      .join('');
    return `<div class="pp-exits" role="group" aria-label="Assign a runway exit"><span>Exit <kbd>←→</kbd></span>${btns}</div>`;
  }

  private cmdLabel(ac: Aircraft, k: CommandKind): string {
    const g = this.game!;
    switch (k) {
      case 'clearLand':
        return `Cleared to land ${this.runwayChoices(ac).length > 1 ? this.pickedRunway(ac) : ac.runway.name}`;
      case 'cross': {
        const r = g.nextCrossing(ac);
        return `Cross runway ${r ? g.activeName.get(r) : ''}`;
      }
      case 'taxi':
        if (ac.phase === 'taxi' && !g.icao) return 'New taxi clearance';
        if (ac.kind === 'arrival') return 'Taxi to gate';
        if (ac.entry && ac.waitReason !== 'stand') return `Taxi to ${ac.runway.name} at ${ac.entry.name}`;
        if (ac.waitReason === 'runway') return `Vacate, taxi to ${ac.runway.name}`;
        return `Taxi to runway ${ac.runway.name}`;
      case 'lineUp':
        return `Line up and wait ${ac.runway.name}`;
      case 'lineUpBehind':
        return `Behind ${g.conditionTrafficFor(ac)?.callsign ?? 'traffic'}, line up and wait behind`;
      case 'clearTakeoff':
        return `Cleared for takeoff ${ac.runway.name}`;
      case 'cancelTakeoff':
        return ac.phase === 'takeoff' ? (g.icao ? 'STOP immediately' : 'Cancel takeoff clearance (rolling)') : 'Cancel takeoff clearance';
      case 'alertFire':
        return 'Alert fire services';
      case 'holdShortOf':
        return `Hold short of ${this.pickedHoldShort(ac) ?? 'taxiway'}`;
      case 'pushbackBehind':
        return `Behind ${g.pushCrossingTraffic(ac)?.callsign ?? 'traffic'}, push back approved`;
      case 'follow':
      case 'giveWay':
      case 'behind': {
        const t = g.suggestions(ac).traffic ?? 'traffic';
        return k === 'follow' ? `Follow ${t}` : k === 'giveWay' ? `Give way to ${t}` : `Behind ${t}`;
      }
      case 'continueApproach':
        return g.icao ? 'Continue approach' : 'Continue';
      case 'exitVia': {
        const e = g.suggestedExit(ac);
        return e ? `Exit at ${e}` : 'Assign exit';
      }
      case 'expedite':
        if (ac.phase === 'landing') return g.icao ? 'Expedite vacating' : 'Exit without delay';
        if (ac.crossCleared.size) return g.icao ? 'Expedite crossing' : 'Cross without delay';
        return g.icao ? 'Expedite taxi' : 'Taxi without delay';
      default:
        return COMMAND_LABELS[k];
    }
  }

  private command(cs: string, kind: CommandKind, taxiway?: string, via?: string[], runway?: string): void {
    if (this.replay) return this.replayRefuse();
    const cmd: Command = !taxiway
      ? { callsign: cs, kind }
      : kind === 'taxi'
        ? { callsign: cs, kind, intersection: taxiway }
        : kind === 'clearLand' || kind === 'continueApproach'
          ? { callsign: cs, kind, runway: taxiway }
          : { callsign: cs, kind, taxiway };
    if (via?.length) cmd.via = via;
    if (runway) cmd.runway = runway;
    if (this.net?.mode === 'guest') {
      this.net.link.send({ t: 'cmd', cmd });
      this.sound.click();
      this.dom.popup.dataset.sig = '';
      return;
    }
    const r = this.game!.issue(cmd, this.role);
    this.sound.click();
    this.feedback(r.ok ? `✓ ${r.message}` : r.message, r.ok ? 'ok' : 'bad');
    this.dom.popup.dataset.sig = '';
  }

  /** Radio box autocomplete (src/sim/suggest.ts): what is listed, and the row picked with the arrows (-1: none). */
  private sugg: Suggestion[] = [];

  private suggIdx = -1;

  private suggAt = 0;

  private suggOpen(): boolean {
    return this.sugg.length > 0 && document.activeElement === this.dom.input;
  }

  private refreshSuggest(): void {
    const list = this.root.querySelector('.suggest') as HTMLElement | null;
    if (!list || !this.game) return;
    const focused = document.activeElement === this.dom.input;
    const prev = this.suggIdx >= 0 ? this.sugg[this.suggIdx]?.text : undefined;
    this.sugg = focused && !this.replay ? suggest(this.dom.input.value, this.game, { selected: this.selected ?? undefined, role: this.role }) : [];
    // Traffic moves on: keep the arrow pick on the same row if it is still offered.
    this.suggIdx = prev ? this.sugg.findIndex((s) => s.text === prev) : -1;
    const sig = this.sugg.map((s) => s.text).join('|') + this.suggIdx;
    if (list.dataset.sig === sig) return;
    list.dataset.sig = sig;
    list.classList.toggle('hidden', !this.sugg.length);
    this.dom.input.setAttribute('aria-expanded', String(this.sugg.length > 0));
    const active = Math.max(this.suggIdx, 0);
    list.innerHTML = this.sugg
      .map((s, i) => `<li role="option" id="sg-${i}" data-i="${i}" class="${i === active ? 'active' : ''}${s.complete ? '' : ' cs'}" aria-selected="${i === active}"><b>${esc(s.callsign)}</b><span>${s.complete ? esc(s.label) : ''}</span><em>${esc(s.hint)}</em></li>`)
      .join('');
    if (this.sugg.length) this.dom.input.setAttribute('aria-activedescendant', `sg-${active}`);
    else this.dom.input.removeAttribute('aria-activedescendant');
  }

  private hideSuggest(): void {
    this.sugg = [];
    this.suggIdx = -1;
    const list = this.root.querySelector('.suggest') as HTMLElement | null;
    if (!list) return;
    list.classList.add('hidden');
    list.dataset.sig = '';
    this.dom.input.setAttribute('aria-expanded', 'false');
    this.dom.input.removeAttribute('aria-activedescendant');
  }

  /** Put a suggestion in the box; a complete one is transmitted when `send` is set. */
  private pickSuggestion(i: number, send: boolean): void {
    const s = this.sugg[i];
    if (!s) return;
    this.dom.input.value = s.text;
    if (send && s.complete) this.transmit(s.text);
    this.suggIdx = -1;
    this.refreshSuggest();
  }

  /** Up / Down move through the list, Tab fills the box with the highlighted row, Esc closes the list. */
  private onSuggestKey(e: KeyboardEvent): void {
    if (!this.suggOpen()) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      const n = this.sugg.length;
      const cur = this.suggIdx < 0 ? (e.key === 'ArrowDown' ? -1 : 0) : this.suggIdx;
      this.suggIdx = (cur + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
      this.refreshSuggest();
    } else if (e.key === 'Tab' && !e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      this.pickSuggestion(Math.max(this.suggIdx, 0), false);
    } else if (e.key === 'Escape' && this.dom.input.value) {
      // First Esc closes the list; the next one leaves the field (onKey).
      e.preventDefault();
      e.stopPropagation();
      this.hideSuggest();
    }
  }

  /**
   * Enter: a row picked with the arrows is sent (or, for a callsign, filled in). Otherwise the typed text is
   * sent as it is when it makes sense; when it does not (an abbreviation such as "ctl"), the top
   * suggestion is sent, so short forms expand into full phraseology.
   */
  private submitRadio(): void {
    const text = this.dom.input.value;
    if (this.suggOpen() && this.suggIdx >= 0) return this.pickSuggestion(this.suggIdx, true);
    if (this.game && text.trim() && this.suggOpen() && !parseCommand(text, this.game, this.selected ?? undefined).ok) return this.pickSuggestion(0, true);
    this.transmit(text);
    this.refreshSuggest();
  }

  private transmit(text: string): void {
    if (!this.game || !text.trim()) return;
    if (this.replay) return this.replayRefuse();
    const p = parseCommand(text, this.game, this.selected ?? undefined);
    if (!p.ok) {
      this.feedback(p.error, 'bad');
      this.sound.bad();
      return;
    }
    if (this.net?.mode === 'guest') {
      if (!roleCan(this.role, p.command.kind)) {
        this.feedback(`"${COMMAND_LABELS[p.command.kind]}" is not your job: you are working ${ROLE_NAMES[this.role]}.`, 'bad');
        return;
      }
      this.net.link.send({ t: 'cmd', cmd: p.command });
      this.dom.input.value = '';
      this.selected = p.command.callsign;
      return;
    }
    const r = this.game.issue(p.command, this.role);
    this.feedback(r.ok ? `✓ ${r.message}` : r.message, r.ok ? 'ok' : 'bad');
    if (r.ok) {
      this.dom.input.value = '';
      this.selected = p.command.callsign;
    }
  }

  private feedback(msg: string, tone: 'ok' | 'bad' | 'info'): void {
    this.dom.feedback.textContent = msg;
    this.dom.feedback.className = `feedback ${tone}`;
  }

  private overlayOpener: HTMLElement | null = null;

  /**
   * Shows the overlay as a modal dialog: the game behind it becomes inert, focus moves to
   * the dialog's main button, and closing returns focus to where it was.
   * Call it before or after filling the overlay: the dialog is wired up once the content is in.
   */
  private openOverlay(): void {
    this.toggleVolumePop(false);
    const o = this.dom.overlay;
    if (o.classList.contains('hidden')) this.overlayOpener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    o.classList.remove('hidden');
    this.setGameInert(true);
    queueMicrotask(() => {
      const card = o.querySelector<HTMLElement>('.card');
      if (!card || o.classList.contains('hidden')) return;
      card.setAttribute('role', 'dialog');
      card.setAttribute('aria-modal', 'true');
      const h = card.querySelector('h2');
      if (h) {
        h.id ||= 'dialog-title';
        card.setAttribute('aria-labelledby', h.id);
      }
      (card.querySelector<HTMLElement>('.btn.primary') ?? card.querySelector<HTMLElement>('button'))?.focus();
    });
  }

  // ---------------------------------------------------------------------------
  // Quick settings (top bar button and its panel: sound, volume, voices, display) and volume keys
  // ---------------------------------------------------------------------------

  /** Hides the panel again after a key press showed it. */
  private volFlash = 0;
  /** True while the panel is shown only because a key changed the volume. */
  private volFlashing = false;

  private volumePopOpen(): boolean {
    const pop = this.root.querySelector('.quick-settings');
    return !!pop && !pop.classList.contains('hidden') && !this.volFlashing;
  }

  private wireVolume(wrap: HTMLElement): void {
    const range = wrap.querySelector<HTMLInputElement>('.vp-range')!;
    range.oninput = () => {
      this.sound.volume = +range.value / 100;
      if (this.sound.volume > 0 && this.sound.muted) this.sound.muted = false;
      this.syncVolume();
    };
    range.onchange = () => this.storeSettings();
    const sound = wrap.querySelector<HTMLInputElement>('.qs-sound')!;
    sound.onchange = () => {
      if (sound.checked === this.sound.muted) this.toggleMute(false);
    };
    const voices = wrap.querySelector<HTMLInputElement>('.vp-voices')!;
    voices.onchange = () => {
      this.sound.voices = voices.checked;
      if (!voices.checked) this.sound.hush();
      this.storeSettings();
    };
    const style = wrap.querySelector<HTMLSelectElement>('.qs-style-sel')!;
    style.value = this.style;
    style.onchange = () => {
      if (!isDisplayStyle(style.value)) return;
      this.style = style.value;
      applyDisplayStyle(this.style);
      this.storeSettings();
      this.onResize();
    };
    // A press anywhere else closes the panel.
    wrap.addEventListener('pointerdown', (e) => {
      if (!this.volumePopOpen()) return;
      if ((e.target as HTMLElement).closest('.quick-settings, .qs-btn')) return;
      this.toggleVolumePop(false);
    });
    this.syncVolume();
  }

  private toggleVolumePop(open = !this.volumePopOpen(), refocus = false): void {
    const pop = this.root.querySelector<HTMLElement>('.quick-settings');
    const btn = this.root.querySelector<HTMLElement>('.qs-btn');
    if (!pop || !btn) return;
    clearTimeout(this.volFlash);
    this.volFlashing = false;
    pop.classList.remove('flash');
    pop.classList.toggle('hidden', !open);
    btn.setAttribute('aria-expanded', String(open));
    btn.classList.toggle('on', open);
    if (open) pop.querySelector<HTMLElement>('.qs-sound')?.focus();
    else if (refocus || pop.contains(document.activeElement)) btn.focus();
  }

  /** Sound on / off (Shift + M or the panel's switch). */
  private toggleMute(flash = true): void {
    this.sound.muted = !this.sound.muted;
    // Turning sound on with the volume right down would still be silent: bring it back to half.
    if (!this.sound.muted && this.sound.volume <= 0) this.sound.volume = 0.5;
    if (this.sound.muted) this.sound.hush();
    this.storeSettings();
    this.syncVolume(flash);
  }

  private nudgeVolume(dir: 1 | -1): void {
    if (this.sound.muted && dir > 0) this.sound.muted = false;
    this.sound.volume = this.sound.volume + dir * VOLUME_STEP;
    this.storeSettings();
    this.syncVolume(true);
  }

  /** Brings the button, panel and screen-reader note in line with the sound settings. */
  private syncVolume(announce = false): void {
    const s = this.sound;
    const pct = Math.round(s.volume * 100);
    const icon = s.silent ? ICON.soundOff : s.volume < 0.5 ? ICON.soundLow : ICON.sound;
    const btn = this.root.querySelector<HTMLElement>('.qs-btn');
    if (btn) {
      // The button shows the sliders, or a crossed-out speaker while nothing can be heard.
      btn.innerHTML = `${s.silent ? ICON.soundOff : ICON.sliders}<span class="lbl">Settings</span>`;
      btn.setAttribute('aria-label', `Quick settings${s.muted ? ', sound off' : s.silent ? ', volume 0' : ''}`);
      btn.classList.toggle('muted', s.silent);
    }
    const pop = this.root.querySelector<HTMLElement>('.quick-settings');
    if (!pop) return;
    const range = pop.querySelector<HTMLInputElement>('.vp-range')!;
    if (range.value !== String(pct)) range.value = String(pct);
    range.setAttribute('aria-valuetext', `${pct} per cent${s.muted ? ', sound off' : ''}`);
    range.style.setProperty('--fill', `${pct}%`);
    pop.classList.toggle('is-muted', s.muted);
    pop.querySelector('.vp-val')!.textContent = `${pct}%`;
    pop.querySelector('.vp-icon')!.innerHTML = icon;
    pop.querySelector<HTMLInputElement>('.qs-sound')!.checked = !s.muted;
    pop.querySelector<HTMLInputElement>('.vp-voices')!.checked = s.voices;
    if (!announce) return;
    const note = this.root.querySelector('.announce');
    if (note) note.textContent = s.muted ? 'Sound off' : `Volume ${pct} per cent`;
    // A key press shows the panel for a moment, so the change is visible, then hides it again.
    if (pop.classList.contains('hidden') || this.volFlashing) {
      clearTimeout(this.volFlash);
      this.volFlashing = true;
      pop.classList.remove('hidden');
      pop.classList.add('flash');
      this.volFlash = window.setTimeout(() => {
        this.volFlashing = false;
        pop.classList.add('hidden');
        pop.classList.remove('flash');
      }, 1400);
    }
  }

  private closeOverlay(): void {
    this.dom.overlay.classList.add('hidden');
    this.setGameInert(false);
    if (this.overlayOpener?.isConnected) this.overlayOpener.focus();
    this.overlayOpener = null;
  }

  private setGameInert(on: boolean): void {
    for (const sel of ['.topbar', '.main', '.mtabs', '.radio']) this.root.querySelector(sel)?.toggleAttribute('inert', on);
  }

  // ---------------------------------------------------------------------------
  // Info and diagnostics
  // ---------------------------------------------------------------------------

  private fps = new FpsMeter();
  private relayProbe: RelayProbe | 'running' | null = null;
  private infoTimer = 0;

  /** Version, hosting, connection, performance and storage, for debugging and bug reports. Key I in a shift. */
  showInfo(): void {
    const body = `
      <h2>Game info</h2>
      <p class="info-lede">For debugging and bug reports. Passwords, relay credentials and network addresses are never shown or copied.</p>
      <div class="info-actions">
        <button class="btn primary" type="button" data-info-act="copy">${ICON.copy}Copy diagnostics</button>
        <button class="btn" type="button" data-info-act="relay" title="Asks the relay for credentials once (it allows 10 a minute)">Test relay</button>
        <span class="info-status" role="status" aria-live="polite"></span>
      </div>
      <textarea class="info-text hidden" readonly rows="8" aria-label="Diagnostics text"></textarea>
      <div class="info-sections"></div>`;
    let card: HTMLElement;
    if (this.game) {
      // A solo shift waits while you read, as with help; a shared one cannot.
      if (!this.net) this.speedIdx = 0;
      this.dom.overlay.innerHTML = `<div class="card info">${body}<button class="btn ghost" data-act="close">Close</button></div>`;
      this.openOverlay();
      card = this.dom.overlay.querySelector('.card.info') as HTMLElement;
    } else {
      card = this.menuDialog('info-dialog', 'info', body, 'Close').querySelector('.card') as HTMLElement;
    }
    const status = card.querySelector('.info-status') as HTMLElement;
    const refresh = async () => {
      const sections = await this.infoSections();
      const box = card.querySelector('.info-sections');
      if (box?.isConnected) box.innerHTML = renderSections(sections);
      return sections;
    };
    (card.querySelector('[data-info-act=copy]') as HTMLElement).onclick = async () => {
      const text = redact(formatReport(await refresh()));
      try {
        await navigator.clipboard.writeText(text);
        status.textContent = 'Copied. Paste it into your bug report.';
      } catch {
        const ta = card.querySelector('.info-text') as HTMLTextAreaElement;
        ta.value = text;
        ta.classList.remove('hidden');
        ta.focus();
        ta.select();
        status.textContent = 'Copying is blocked here: the text is selected below, press Ctrl+C (Cmd+C on a Mac).';
      }
    };
    const relayBtn = card.querySelector('[data-info-act=relay]') as HTMLButtonElement;
    relayBtn.onclick = async () => {
      relayBtn.disabled = true;
      this.relayProbe = 'running';
      status.textContent = 'Testing the relay…';
      void refresh();
      this.relayProbe = await probeRelay(RELAY_URL);
      status.textContent = this.relayProbe.ok ? `Relay answered in ${this.relayProbe.ms} ms.` : `Relay test failed: ${this.relayProbe.error}.`;
      relayBtn.disabled = false;
      void refresh();
    };
    void refresh();
    clearInterval(this.infoTimer);
    // Live values (frame rate, round trip) refresh every second while the screen is open.
    this.infoTimer = window.setInterval(() => {
      if (!card.isConnected || card.closest('.hidden')) clearInterval(this.infoTimer);
      else void refresh();
    }, 1000);
  }

  private async infoSections(): Promise<DiagSection[]> {
    const g = this.game;
    const yes = (b: boolean, warn = true): Pick<DiagRow, 'value' | 'tone'> => ({ value: b ? 'yes' : 'no', tone: b ? undefined : warn ? 'warn' : undefined });
    const sections: DiagSection[] = [];

    sections.push({
      title: 'Build',
      rows: [
        { label: 'Version', value: versionLabel() },
        { label: 'Commit', value: COMMIT || 'unknown' },
        { label: 'Build', value: import.meta.env.DEV ? 'development' : 'production' },
      ],
    });

    const forced = relayForcedByUrl();
    sections.push({
      title: 'Hosting',
      rows: [
        { label: 'Address', value: location.origin === 'null' ? location.protocol : location.origin },
        { label: 'Served by', value: deployOrigin(location) },
        { label: 'Relay-only test mode', value: forced ? 'on (?relay=force)' : 'off', tone: forced ? 'warn' : undefined },
        { label: 'Online', ...yes(navigator.onLine) },
        { label: 'Page open for', value: duration(performance.now() / 1000) },
      ],
    });

    const net = this.net;
    const mp: DiagRow[] = [
      { label: 'Mode', value: net ? (net.mode === 'host' ? 'Hosting' : 'Joined') : 'Solo' },
      { label: 'Your position', value: ROLE_NAMES[this.role] },
      { label: 'WebRTC support', ...yes(PeerLink.supported()) },
    ];
    if (net) {
      const d = await net.link.diagnostics();
      const ice = net.link.ice;
      const pathTxt = d.path === 'relay' ? 'via relay' : d.path === 'direct' ? 'direct' : 'not known yet';
      mp.push(
        { label: 'Partner position', value: net.mode === 'host' ? ROLE_NAMES[net.guestRole] : this.role === 'tower' ? 'Ground' : this.role === 'ground' ? 'Tower' : 'unknown' },
        { label: 'Connection', value: `${d.connectionState} (ICE ${d.iceState}, channel ${d.channelState})`, tone: d.connectionState === 'connected' ? 'ok' : d.connectionState === 'failed' ? 'bad' : 'warn' },
        { label: 'Connection type', value: pathTxt, tone: d.path === 'unknown' ? 'warn' : undefined },
        { label: 'Relay offered', value: ice.relay === 'game' ? 'game relay' : ice.relay === 'custom' ? 'your own relay' : 'none (direct only)', tone: ice.relay === 'none' ? 'warn' : undefined },
        { label: 'Paths allowed', value: d.policy === 'relay' ? 'relay only (forced)' : 'all' },
        { label: 'Selected pair', value: d.localType ? `${d.localType} to ${d.remoteType ?? '?'} over ${d.protocol ?? '?'}${d.relayProtocol ? `, to relay over ${d.relayProtocol}` : ''}` : 'none yet' },
        { label: 'Round trip', value: d.rttMs !== undefined ? `${d.rttMs} ms` : 'not measured yet', tone: d.rttMs !== undefined && d.rttMs > 250 ? 'warn' : undefined },
        { label: 'Data sent / received', value: `${bytes(d.bytesSent ?? 0)} / ${bytes(d.bytesReceived ?? 0)}` },
        { label: 'Send queue', value: bytes(net.link.buffered) },
        { label: 'Your candidates', value: candidateSummary(d.localCandidates) },
        { label: 'Partner candidates', value: candidateSummary(d.remoteCandidates) },
      );
      if (ice.note) mp.push({ label: 'Note', value: ice.note });
    }
    sections.push({ title: 'Multiplayer', rows: mp });

    const p = this.relayProbe;
    const custom = loadCustomRelay();
    sections.push({
      title: 'Relay',
      rows: [
        { label: 'Game relay', value: new URL(RELAY_URL).host },
        {
          label: 'Last test',
          value: !p ? 'not tested (press Test relay)' : p === 'running' ? 'testing…' : p.ok ? `reachable, ${p.ms} ms, ${p.turnServers} TURN addresses (${p.transports?.join(', ')})` : `failed: ${p.error}${p.status ? ` (HTTP ${p.status})` : ''}, ${p.ms} ms`,
          tone: p && p !== 'running' ? (p.ok ? 'ok' : 'bad') : undefined,
        },
        { label: 'Your own relay', value: custom ? 'set (address and password kept in this browser)' : 'not set' },
      ],
    });

    const f = this.fps.stats();
    const perf: DiagRow[] = [
      { label: 'Frame rate', value: g && f ? `${f.fps.toFixed(0)} fps` : g ? 'measuring…' : 'only measured during a shift', tone: f && f.fps < 30 ? 'warn' : undefined },
    ];
    if (g && f) perf.push({ label: 'Frame time', value: `avg ${f.avgMs.toFixed(1)} ms, p95 ${f.p95Ms.toFixed(1)} ms, worst ${f.worstMs.toFixed(0)} ms` });
    if (g && this.renderer) {
      perf.push({ label: 'Map canvas', value: `${this.dom.canvas.width} × ${this.dom.canvas.height} px` });
      perf.push({ label: 'Aircraft', value: String(g.aircraft.length) });
    }
    const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    if (mem) perf.push({ label: 'JS memory', value: bytes(mem.usedJSHeapSize) });
    perf.push({ label: 'CPU threads', value: String(navigator.hardwareConcurrency ?? 'unknown') });
    const dm = (navigator as unknown as { deviceMemory?: number }).deviceMemory;
    if (dm) perf.push({ label: 'Device memory', value: `${dm} GB or more` });
    sections.push({ title: 'Performance', rows: perf });

    if (g) {
      sections.push({
        title: 'Shift',
        rows: [
          { label: 'Shift', value: `${g.level.id} (${g.airport.icao}, ${g.level.title})` },
          { label: 'Seed', value: String(g.seed) },
          { label: 'Sim time', value: `${duration(g.t)} (${g.stepCount} steps)` },
          { label: 'Speed', value: SPEEDS[this.speedIdx] === 0 ? 'paused' : `${SPEEDS[this.speedIdx]}×` },
          { label: 'Instructions given', value: String(g.inputs.length) },
          { label: 'Score / flights', value: `${Math.round(g.score)} / ${g.completed} of ${g.level.goal}` },
          { label: 'State', value: this.replay ? 'watching replay' : g.over ? 'ended (incident)' : g.won ? 'complete' : 'in progress' },
          { label: '3D view', value: this.tower3d ? 'open' : 'closed' },
        ],
      });
    }

    const save = loadSave();
    const saveRows: DiagRow[] = [
      {
        label: 'Saved shift',
        value: save ? `${save.levelId}, ${duration(save.t)} in, saved ${new Date(save.savedAt).toLocaleString()}` : 'none',
      },
    ];
    if (save) saveRows.push({ label: 'Saved by', value: save.build === SAVE_BUILD ? `${save.build} (this build, can continue)` : `${save.build} (older build, cannot continue)`, tone: save.build === SAVE_BUILD ? undefined : 'warn' });
    saveRows.push({ label: 'Best scores', value: `${Object.keys(loadBest()).length} shifts` });
    saveRows.push({ label: 'Settings', value: `${DISPLAY_STYLES[this.style]} style, sound ${this.sound.muted ? 'off' : 'on'}, voices ${this.sound.voices ? 'on' : 'off'}, voice input ${this.voice.engine}` });
    let ls: Storage | undefined;
    try {
      ls = localStorage;
    } catch {
      ls = undefined;
    }
    saveRows.push(...storageRows(ls));
    sections.push({ title: 'Saved data', rows: saveRows });

    const gl = webglInfo();
    const w = window as unknown as Record<string, unknown>;
    sections.push({
      title: 'Browser',
      rows: [
        { label: 'Browser', value: navigator.userAgent },
        { label: 'Language', value: navigator.language },
        { label: 'Window', value: `${innerWidth} × ${innerHeight} at ${devicePixelRatio}x, screen ${screen.width} × ${screen.height}` },
        { label: 'Touch', value: navigator.maxTouchPoints > 0 ? `yes (${navigator.maxTouchPoints} points)` : 'no' },
        { label: '3D view (WebGL)', value: gl.version === 'none' ? 'not supported' : `${gl.version}${gl.renderer ? `, ${gl.renderer}` : ''}`, tone: gl.version === 'none' ? 'warn' : undefined },
        { label: 'Code compression', ...yes(typeof CompressionStream !== 'undefined') },
        { label: 'Speech recognition', ...yes(!!(w.SpeechRecognition || w.webkitSpeechRecognition), false) },
        { label: 'Pilot voices', ...yes('speechSynthesis' in window, false) },
        { label: 'Clipboard', ...yes(!!navigator.clipboard, false) },
      ],
    });

    const errs = recentErrors();
    sections.push({
      title: 'Recent errors',
      rows: errs.length ? errs.map((e) => ({ label: new Date(e.at).toLocaleTimeString(), value: e.message, tone: 'bad' as const })) : [{ label: 'Errors', value: 'none since the page opened', tone: 'ok' }],
    });
    return sections;
  }

  /** The beginner's guide, open at `tab`. A solo shift pauses while it is open. */
  private showHelp(tab: GuideTab = this.guideTab): void {
    this.guideTab = tab;
    if (!this.net) this.speedIdx = 0;
    const g = this.game!;
    this.openOverlay();
    this.dom.overlay.innerHTML = `
      <div class="card help">
        ${guideHtml({ icao: g.icao, arr: g.arrEnd.name, dep: g.depEnd.name, metar: g.metar }, tab)}
        <button class="btn primary" data-act="close">Back to the tower</button>
      </div>`;
    const card = this.dom.overlay.querySelector('.card') as HTMLElement;
    wireGuide(card);
    // Remember the page for next time (? reopens where you were).
    card.querySelector('[role=tablist]')?.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-gtab]');
      if (t) this.guideTab = t.dataset.gtab as GuideTab;
    });
    card.querySelector('[role=tablist]')?.addEventListener('focusin', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-gtab]');
      if (t) this.guideTab = t.dataset.gtab as GuideTab;
    });
    // After openOverlay's own focus (on the close button): start on the page's tab instead.
    queueMicrotask(() => card.querySelector<HTMLElement>('[role=tab][aria-selected=true]')?.focus());
  }

  private guideTab: GuideTab = 'start';

  // ---------------------------------------------------------------------------
  // Frame loop
  // ---------------------------------------------------------------------------

  private frame(now: number): void {
    const g = this.game;
    if (!g || !this.renderer) return;
    const dtReal = Math.min(0.1, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    this.fps.tick(now);
    const guest = this.net?.mode === 'guest';
    if (this.swap.prompting && this.swap.promptExpired(now)) {
      this.closeSwapPrompt();
      this.net?.link.send({ t: 'swapAnswer', ok: false });
      this.feedback('The swap request timed out, so you keep your position.', 'info');
    }
    // The guest plays the host's snapshots back smoothly (src/net/smooth.ts).
    if (this.net?.mode === 'guest' && this.net.snaps && !this.replay) this.net.snaps.step(g, now, dtReal * 1000);
    if (this.replay) {
      if (!this.replay.scrubbing) this.replay.player.advance(dtReal * SPEEDS[this.speedIdx]);
      if (this.replay.player.done && this.speedIdx !== 0) this.speedIdx = 0;
      this.updateReplayBar();
    } else {
      if (!guest && !g.over && !g.won) {
        if (this.autoplayOn && this.autoplay) this.autoplay.advance(dtReal * SPEEDS[this.speedIdx]);
        else g.advance(dtReal * SPEEDS[this.speedIdx]);
      }
      this.rec.record(g);
    }
    // Ten compact snapshots a second (src/net/delta.ts), only over an open link: a delta that is
    // never delivered would leave the guest's copy missing fields. If the link (a slow relay, say) has not sent the last ones yet, skip
    // this one rather than queue it: a queue only makes the guest's picture later and later. The
    // next snapshot still carries every radio message since the last one sent.
    if (this.net?.mode === 'host' && this.net.link.open && now - this.net.lastSnap >= SNAP_MS - 8 && this.net.link.buffered < SNAP_BACKLOG) {
      this.net.lastSnap = now;
      const s = g.snapshot(this.net.sentLog);
      // A keyframe every few seconds (about 2 MB an hour at a busy airport) as a safety net.
      const key = now - (this.net.lastKey ?? -Infinity) >= KEYFRAME_MS;
      if (key) this.net.lastKey = now;
      this.net.link.send(this.net.enc ? { t: 'snapd', d: this.net.enc.encode(s, key), w: now } : { t: 'snap', s, w: now });
      this.net.sentLog = g.log.length;
    }
    if (this.selected && !g.byCallsign(this.selected) && !(this.selected === OPS_CALLSIGN && g.inspection)) this.selected = null;
    this.renderer.cam.step(dtReal);
    this.autosave();
    this.updateInbound();
    // Traffic changes what makes sense: refresh the open list a few times a second.
    if (document.activeElement === this.dom.input && now - this.suggAt > 300) {
      this.suggAt = now;
      this.refreshSuggest();
    }
    this.dom.home.classList.toggle('hidden', !this.awayFromAirport());
    this.renderer.draw(g, { selected: this.selected, hover: this.hover, now });
    this.updateTop();
    this.updateStrips();
    this.cutRadioWhenStopped();
    this.updateLog();
    this.updateTutorial();
    this.updatePauseCard();
    this.updateAutoplay();
    if (!this.dom.popup.classList.contains('hidden')) this.updatePopup();
    this.tower3d?.update(g, this.selected, (a) => this.renderer!.colorFor(a));
    if ((g.over || g.won) && !this.endShown) this.showEnd();
    this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  private metarSig = '';

  /** METAR, ATIS letter, live wind and runway wind components, LVP and wet runway flags. */
  private updateMetar(): void {
    const g = this.game!;
    const el = this.root.querySelector<HTMLElement>('.metar');
    if (!el) return;
    const w = g.windNow();
    const comp = (name: string, hdg: number) => {
      const c = g.wx.components(hdg, { ...g.wx.state, windDir: w.windDir, windKt: w.windKt, gustKt: w.gustKt });
      const head = Math.round(c.head);
      const cross = Math.round(Math.abs(c.cross));
      const tail = head < 0;
      return `<span class="rc${tail && -head >= 5 ? ' bad' : ''}${cross >= 20 ? ' warn' : ''}"><b>${name}</b> ${tail ? `tail ${-head}` : `head ${head}`} · x ${cross}${cross ? (c.cross > 0 ? 'R' : 'L') : ''}</span>`;
    };
    const s = g.wx.state;
    const insp = g.inspection;
    const sig = `${g.metar}|${w.windDir}|${w.windKt}|${w.gustKt}|${s.wet}|${g.wx.lvp}|${insp?.runwayId}|${insp?.state}|${g.runwayChange?.state}|${g.arrEnd.name}`;
    if (sig === this.metarSig) return;
    this.metarSig = sig;
    const runways = g.arrEnd === g.depEnd ? comp(g.arrEnd.name, g.arrEnd.heading) : `${comp(g.arrEnd.name, g.arrEnd.heading)} ${comp(g.depEnd.name, g.depEnd.heading)}`;
    el.innerHTML = `<div class="m-row"><span class="atis" title="Current ATIS information">${g.wx.atisLetter}</span><code class="m-code">${esc(g.metar)}</code><button type="button" class="btn ghost sm m-decode" data-act="guide" data-page="weather" title="This weather report and wind box in plain words">Decode</button></div>
      <div class="m-row">Wind <b>${String(w.windDir).padStart(3, '0')}/${w.windKt}${w.gustKt ? `G${w.gustKt}` : ''}</b> ${runways}${g.wx.lvp ? ' <span class="lvp">LVP</span>' : ''}${s.wet ? ' <span class="wet">runway wet</span>' : ''}</div>
      <div class="m-row m-cfg">Land <b>${g.arrEnd.name}</b> · Depart <b>${g.depEnd.name}</b> · ${esc(s.label)}</div>${this.notamHtml()}`;
  }

  /** Closures in force: taxiways closed by NOTAM and a runway closed for inspection. */
  private notamHtml(): string {
    const g = this.game!;
    const items: string[] = [];
    const insp = g.inspection;
    if (insp) {
      const r = g.airport.runways.find((x) => x.id === insp.runwayId);
      const name = r ? r.ends.map((e) => e.name).join('/') : insp.runwayId;
      const on = g.vehicleOnRunway();
      items.push(
        `<span class="tag em" title="${on ? 'Ops 1 is on the runway' : 'Closed until inspected: no line-ups, take-offs, landings or crossings. Ops 1 is waiting for you to let it on.'}">RWY ${esc(name)} CLOSED · ${on ? 'INSPECTING' : 'OPS 1 WAITING'}</span>`,
      );
    }
    const rc = g.runwayChange;
    if (rc?.state === 'planned') items.push(`<span class="tag warn" title="Tailwind on ${esc(rc.from.arrival)}: finish its traffic, then the change takes effect">RWY CHANGE TO ${esc(rc.to.arrival)} PENDING</span>`);
    for (const t of g.closedTaxiways) items.push(`<span class="tag warn" title="Closed by NOTAM">TWY ${esc(t)} CLOSED</span>`);
    return items.length ? `<div class="m-row m-notam">${items.join(' ')}</div>` : '';
  }

  private updateTop(): void {
    const g = this.game!;
    this.updateMetar();
    const clock = g.clock;
    const hh = String(Math.floor(clock / 3600) % 24).padStart(2, '0');
    const mm = String(Math.floor(clock / 60) % 60).padStart(2, '0');
    const ss = String(Math.floor(clock) % 60).padStart(2, '0');
    const html = `<span class="ro clock"><small>Local</small><b>${hh}:${mm}:${ss}</b></span>
      <span class="ro"><small>Score</small><b class="${g.score < 0 ? 'neg' : ''}">${Math.round(g.score)}</b></span>
      <span class="ro"><small>Flights</small><b>${g.completed}<i>/${g.level.tutorial ? '3' : g.level.goal}</i></b></span>
      <span class="ro ga" title="Go-arounds"><small>Go-arounds</small><b>${g.stats.goArounds}</b></span>`;
    // Kept apart from the ticking numbers: a button rebuilt every frame would swallow clicks.
    const mp = `${this.role !== 'solo' ? `<button type="button" class="role-badge" data-partner-open title="Your position. Multiplayer: swap positions or reconnect">${ROLE_NAMES[this.role]}${this.net ? (this.linkShaky ? ' (reconnecting…)' : '') : ' (offline)'}</button>` : ''}${
      !this.net && this.lastSession && !g.over && !g.won ? '<button class="role-badge" data-reconnect title="Bring the other controller back into this shift">Reconnect</button>' : ''
    }`;
    const ro = this.dom.top.querySelector('.tb-ro') as HTMLElement;
    if (ro.dataset.html !== html) {
      ro.innerHTML = html;
      ro.dataset.html = html;
    }
    const mpBox = this.dom.top.querySelector('.tb-mp') as HTMLElement;
    // Compare with what was written, not innerHTML: the browser spells attributes back differently.
    if (mpBox.dataset.html !== mp) {
      mpBox.innerHTML = mp;
      mpBox.dataset.html = mp;
    }
    this.refreshPartnerPanels();
    this.root.querySelectorAll<HTMLElement>('[data-speed]').forEach((b) => {
      const on = +b.dataset.speed! === this.speedIdx;
      if (b.classList.contains('on') === on && b.hasAttribute('aria-pressed')) return;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
  }

  private sortedAircraft(): Aircraft[] {
    const g = this.game!;
    const order = (a: Aircraft) => {
      if (g.isAirborne(a)) return a.kind === 'arrival' ? 0 : 3;
      if (a.kind === 'departure') return 2;
      return 1;
    };
    return [...g.aircraft]
      .filter((a) => a.phase !== 'parked')
      .sort((a, b) => order(a) - order(b) || (a.phase === 'final' && b.phase === 'final' ? a.finalDist - b.finalDist : a.id - b.id));
  }

  private inboundSig = '';

  /**
   * Arrivals on final as a column of callsign buttons on the map's left edge: a dot a few pixels
   * wide miles out on final is hard to hit, a labelled button is not. Pressing one selects the
   * aircraft, opens its instructions and brings it into view.
   */
  private updateInbound(): void {
    const g = this.game!;
    const list = g.aircraft.filter((a) => a.kind === 'arrival' && (a.phase === 'final' || a.phase === 'goaround')).sort((a, b) => (a.phase === 'final' ? a.finalDist : 1e9) - (b.phase === 'final' ? b.finalDist : 1e9));
    const bottom = this.renderer!.minimapSize();
    const sig = `${bottom}|${this.selected}|${list.map((a) => `${a.callsign}:${a.phase === 'final' ? (a.finalDist / 1852).toFixed(1) : 'GA'}:${a.landingCleared}:${!!a.emergency}`).join(',')}`;
    if (sig === this.inboundSig) return;
    this.inboundSig = sig;
    const el = this.dom.inbound;
    el.style.bottom = bottom ? `calc(${bottom + 12}px + var(--s-2))` : '';
    el.innerHTML = list
      .slice(0, 8)
      .map((a) => {
        const where = a.phase === 'final' ? `${(a.finalDist / 1852).toFixed(1)}` : 'G/A';
        const cls = ['btn', 'ib', a.landingCleared ? 'clr' : 'wait', a.emergency ? 'emerg' : '', this.selected === a.callsign ? 'sel' : ''].join(' ');
        const state = a.landingCleared ? 'cleared to land' : 'no landing clearance yet';
        return `<button type="button" class="${cls}" data-inbound="${a.callsign}" aria-label="${esc(a.spoken)}, ${where} miles, ${state}"><b>${a.callsign}</b><span>${where}</span></button>`;
      })
      .join('');
  }

  /** Select an aircraft with its instructions open, gliding to it if it is off-screen. */
  private focusAircraft(cs: string): void {
    const insp = this.game?.inspection;
    if (cs === OPS_CALLSIGN && insp && this.renderer) {
      if (!this.renderer.cam.inView(insp.pos, 40)) this.renderer.cam.animateTo(insp.pos, this.renderer.cam.scale);
      this.select(cs, true);
      return;
    }
    const ac = this.game?.byCallsign(cs);
    if (!ac || !this.renderer) return;
    if (!this.renderer.cam.inView(ac.pos, 40)) this.renderer.cam.animateTo(ac.pos, this.renderer.cam.scale);
    this.select(cs, true);
  }

  private updateStrips(): void {
    const g = this.game!;
    const list = this.sortedAircraft();
    const rows = list.map((ac) => {
      // "Negative" stays in the popup and on the N key: on every strip it would just be clutter.
      // Hold short of a taxiway and expedite are offered on every moving aircraft: popup and keys only.
      const cmds = g.available(ac).filter((k) => roleCan(this.role, k) && k !== 'correctReadback' && k !== 'holdShortOf' && k !== 'expedite' && k !== 'exitVia');
      const taxiWait = g.needsTaxiInstruction(ac);
      const holdingForAtc = ac.phase === 'holding' && g.standWaitingForAtc(ac);
      const needs = cmds.length > 0 && (holdingForAtc || (ac.phase === 'final' && !ac.landingCleared) || !!ac.waitingCross || taxiWait || (ac.phase === 'lined' && !ac.takeoffCleared));
      const wait = holdingForAtc || ac.waitingCross || taxiWait || ac.phase === 'lined' ? Math.floor(ac.waitTime) : -1;
      // Wake turbulence stopwatch for departures waiting behind a heavy or super.
      const wakeLeft = ac.kind === 'departure' && !g.isAirborne(ac) && ac.phase !== 'takeoff' ? Math.ceil(g.wakeWait(ac).seconds) : 0;
      // Its runway is closed for an inspection (and it is not a departure already lined up before the call).
      const closed = ((ac.kind === 'departure' && !g.isAirborne(ac) && ac.phase !== 'parked' && ac.phase !== 'takeoff') || ac.phase === 'final') && g.runwayClosed(ac.runwayId, ac);
      return { ac, cmds, needs, wait, wakeLeft, closed, status: g.statusText(ac) };
    });
    const insp = g.inspection;
    const opsSig = insp ? `OPS|${insp.state}|${g.opsStatus()}|${this.selected === OPS_CALLSIGN}|${Math.floor((g.t - insp.since) / 5)};` : '';
    const sig = opsSig + rows.map((r) => `${r.ac.callsign}|${r.cmds.join(',')}|${r.status}|${r.needs}|${r.wait >= 0 ? Math.floor(r.wait / 5) : ''}|${this.selected === r.ac.callsign}|${r.ac.phase === 'final' ? Math.round(r.ac.finalDist / 185) : ''}|${r.wakeLeft}|${r.closed}|${this.selected === r.ac.callsign ? `${this.entryPick}/${this.routePick}/${this.runwayPick}` : ''}`).join(';');
    // Compare against rendered content too: the first frame of a quiet shift has an empty signature.
    if (sig === this.stripSig && this.dom.strips.childElementCount) return;
    this.stripSig = sig;
    const group = (title: string, items: typeof rows) =>
      items.length
        ? `<h2>${title} <span>${items.length}</span></h2>` +
          items
            .map(({ ac, cmds, needs, wait, wakeLeft, closed, status }) => {
              const cls = ['strip', ac.kind, ac.emergency ? 'emerg' : '', needs ? 'needs' : '', this.selected === ac.callsign ? 'sel' : ''].join(' ');
              const info = g.isAirborne(ac)
                ? `${String(Math.round((ac.alt * 3.28084) / 100)).padStart(3, '0')} · ${Math.round(ac.speed * KT_PER_MS)}kt`
                : shortStatus(g, ac);
              return `<div class="${cls}" data-strip="${ac.callsign}">
                <div class="s-row"><button type="button" class="s-cs" data-strip="${ac.callsign}" aria-label="${esc(ac.spoken)}, ${esc(status)}">${ac.callsign}</button><span class="s-type">${ac.type.icao}/${ac.type.wake}</span>${needs ? '<span class="s-act" title="This flight is waiting for an instruction from you">Action</span>' : ''}<span class="s-rwy">${ac.runway.name}</span>${this.role !== 'solo' ? `<span class="s-pos ${positionFor(g, ac)}">${positionFor(g, ac) === 'tower' ? 'TWR' : 'GND'}</span>` : ''}${ac.emergency ? `<span class="s-em">${ac.emergency === 'medical' || ac.emergency === 'bird' ? 'PAN PAN' : 'MAYDAY'}</span>` : ''}${closed ? `<span class="s-em s-closed" title="Runway ${esc(ac.runway.name)} is closed for an inspection: do not clear this flight onto it">RWY CLOSED</span>` : ''}${wakeLeft > 0 ? `<span class="s-wake" title="Wake turbulence interval still to run">WAKE ${Math.floor(wakeLeft / 60)}:${String(wakeLeft % 60).padStart(2, '0')}</span>` : ''}</div>
                <div class="s-row s-sub"><span>${esc(status)}</span><span class="s-info">${info}${wait >= 0 && wait > 30 ? ` · <span class="${wait > 90 ? 'late' : ''}">${wait}s</span>` : ''}</span></div>
                ${cmds.length ? `<div class="s-cmds">${cmds.map((k) => (k === 'taxi' ? this.taxiButtons(ac, `<button class="btn cmd sm cmd-${k}" data-cs="${ac.callsign}" data-cmd="${k}" title="${esc(commandTitle(k))}">${this.cmdLabel(ac, k)}</button>`) : k === 'clearLand' && this.runwayChoices(ac).length > 1 ? this.runwayButtons(ac) : `<button class="btn cmd sm cmd-${k}" data-cs="${ac.callsign}" data-cmd="${k}" title="${esc(commandTitle(k))}">${this.cmdLabel(ac, k)}</button>`)).join('')}</div>` : ''}
              </div>`;
            })
            .join('')
        : '';
    const air = rows.filter((r) => g.isAirborne(r.ac) && r.ac.kind === 'arrival');
    const ground = rows.filter((r) => !g.isAirborne(r.ac));
    const dep = rows.filter((r) => g.isAirborne(r.ac) && r.ac.kind === 'departure');
    // Strips are rebuilt as HTML: keep keyboard focus on the same control across the rebuild.
    const focused = document.activeElement instanceof HTMLElement && this.dom.strips.contains(document.activeElement) ? document.activeElement : null;
    const refocus = focused ? (focused.dataset.cmd ? `[data-cs="${focused.dataset.cs}"][data-cmd="${focused.dataset.cmd}"]` : focused.dataset.page ? '.strip-key' : `button[data-strip="${focused.dataset.strip}"]`) : null;
    const waiting = rows.filter((r) => r.needs).length + (insp?.state === 'request' ? 1 : 0);
    this.setBadge('strips', waiting ? String(waiting) : '');
    this.dom.strips.innerHTML =
      (this.opsStripHtml() + group('Arrivals', air) + group('On the ground', ground) + group('Departed', dep) || '<div class="empty"><div class="empty-strip"></div><p>No traffic yet. A strip appears here for every flight that calls you.</p></div>') +
      `<button type="button" class="btn ghost sm strip-key" data-act="guide" data-page="strips">${ICON.help}<span>What do strips mean?</span></button>`;
    if (refocus) this.dom.strips.querySelector<HTMLElement>(refocus)?.focus();
  }

  private updateLog(): void {
    const g = this.game!;
    const log = this.dom.log;
    if (g.log.length < this.logCount) {
      // A replay was scrubbed backwards: rebuild the recent log quietly.
      log.innerHTML = '';
      this.logFollow = true;
      this.logMissed = 0;
      this.updateLogJump();
      this.logCount = Math.max(0, g.log.length - 300);
    }
    if (this.logCount === g.log.length) return;
    const quiet = !!this.replay && (this.replay.scrubbing || g.log.length - this.logCount > 2 || this.speedIdx === 0);
    // A hidden log (phone, Strips tab) can't be scrolled back: it catches up when shown.
    const follow = this.logFollow || !log.clientHeight;
    while (this.logCount < g.log.length) {
      const m = g.log[this.logCount++];
      log.appendChild(this.logLine(m));
      if (!follow && m.who !== 'sys') this.logMissed++;
      if (m.who === 'pilot' && !this.root.querySelector('.game.tab-radio')) this.unread++;
      if (quiet) continue;
      if (m.who === 'pilot') {
        const urgent = m.tone === 'emergency' && /MAYDAY|PAN PAN|rejecting/.test(m.text);
        // A soft beep announces each call, as before v0.14.0 (the squelch click that replaced it was too harsh).
        if (urgent) this.sound.emergency();
        else this.sound.call();
        // Paused or ended: the call is in the log, but the frequency stays quiet.
        if (!this.clockStopped()) this.sound.say(m.text, urgent, undefined, { callsign: m.callsign, icao: g.icao });
      }
      if (m.who === 'sys' && m.tone === 'bad') g.over ? this.sound.crash() : this.sound.bad();
    }
    this.setBadge('radio', this.unread ? String(Math.min(this.unread, 99)) : '');
    // Keep the last 300 lines. While the player reads back, trimming the top must not move what they see.
    let trimmed = 0;
    while (log.childElementCount > 300 && log.firstElementChild) {
      if (!follow) trimmed += (log.firstElementChild as HTMLElement).offsetHeight;
      log.firstElementChild.remove();
    }
    if (follow) log.scrollTop = log.scrollHeight;
    else {
      if (trimmed) log.scrollTop -= trimmed;
      this.updateLogJump();
    }
  }

  private logLine(m: RadioMsg): HTMLElement {
    const line = el('div', `msg ${m.who} ${m.tone ?? ''}`);
    const clock = (this.game?.level.startHour ?? 14) * 3600 + m.t;
    const ts = `${String(Math.floor(clock / 3600) % 24).padStart(2, '0')}:${String(Math.floor(clock / 60) % 60).padStart(2, '0')}`;
    const who = m.who === 'atc' ? (m.by === 'ground' ? 'GND' : 'TWR') : m.who === 'pilot' ? m.callsign ?? '' : '•';
    line.innerHTML = `<span class="ts">${ts}</span><span class="who">${esc(who)}</span><span class="txt">${esc(m.text)}</span>`;
    if (m.callsign) {
      line.dataset.strip = m.callsign;
      line.style.cursor = 'pointer';
    }
    return line;
  }

  /**
   * True while nothing should be heard from the frequency: the player paused, or the shift has ended.
   * A tutorial step that stops the clock while the player reads is not a pause: the call it is about
   * still plays.
   */
  private clockStopped(): boolean {
    const g = this.game!;
    if (g.over || g.won) return true;
    const step = g.level.tutorial ? g.tutorial[g.tutorialIndex] : undefined;
    return this.speedIdx === 0 && !step?.manual;
  }

  /**
   * Pausing or ending the shift silences the frequency at once: the call being spoken stops, the
   * queued ones are dropped (they are in the radio log). A resumed shift
   * speaks only calls made after it resumed, so nothing stale plays.
   */
  private cutRadioWhenStopped(): void {
    const stopped = this.clockStopped();
    if (stopped && !this.radioStopped) this.sound.hush();
    this.radioStopped = stopped;
  }

  /** The bot playing this shift, once autoplay has been switched on (it stays, so the shift is marked as a demo). */
  private autoplay: Autoplay | null = null;
  private autoplayOn = false;

  /** Autoplay is a solo demo: not in multiplayer (two people share the tower), the tutorial or a replay. */
  private autoplayAllowed(): boolean {
    return !!this.game && !this.net && !this.game.level.tutorial;
  }

  /** Hand the tower to the bot, or take it back. Its instructions go out on the radio like typed ones. */
  private toggleAutoplay(on = !this.autoplayOn): void {
    const g = this.game;
    if (!g || !this.autoplayAllowed() || this.replay || g.over || g.won) return;
    if (on && !this.autoplay) {
      this.autoplay = new Autoplay(g);
      clearSave();
    }
    this.autoplayOn = on;
    if (on && this.speedIdx === 0) this.resume();
    this.feedback(on ? 'Autoplay on: the bot is working the tower. Shift + A or Take over to play yourself.' : 'You have the tower. Autoplay is off.', 'info');
    this.updateAutoplay();
  }

  private updateAutoplay(): void {
    const on = this.autoplayOn && !this.replay && !this.endShown;
    const banner = this.root.querySelector('.autoplay-banner');
    if (banner && banner.classList.contains('hidden') === on) banner.classList.toggle('hidden', !on);
    const box = this.root.querySelector<HTMLInputElement>('.qs-autoplay');
    if (box && box.checked !== this.autoplayOn) box.checked = this.autoplayOn;
    const btn = this.root.querySelector('.ap-btn');
    if (btn && btn.getAttribute('aria-pressed') !== String(this.autoplayOn)) {
      btn.setAttribute('aria-pressed', String(this.autoplayOn));
      btn.classList.toggle('on', this.autoplayOn);
    }
  }

  /** Back to the speed the player paused from. */
  private resume(): void {
    this.speedIdx = this.resumeIdx || 1;
  }

  private pauseCardShown(): boolean {
    return !this.dom.pause.classList.contains('hidden');
  }

  /**
   * A paused shift says so plainly: a card over the map that the player dismisses to resume. Not shown where
   * something else already explains the stop: a replay (its own play button), a tutorial step waiting for
   * Next, the end of the shift, a dialog on top, or a multiplayer guest (the host keeps the clock).
   */
  private updatePauseCard(): void {
    const g = this.game!;
    if (this.speedIdx !== 0) this.resumeIdx = this.speedIdx;
    const step = g.level.tutorial ? g.tutorial[g.tutorialIndex] : undefined;
    const show =
      this.speedIdx === 0 && !this.replay && !g.over && !g.won && !this.endShown && this.net?.mode !== 'guest' && !step?.manual && this.dom.overlay.classList.contains('hidden');
    if (show === this.pauseCardShown()) return;
    this.dom.pause.classList.toggle('hidden', !show);
    this.root.querySelector('.pause-scrim')?.classList.toggle('hidden', !show);
    const a = document.activeElement;
    if (show) {
      // Take the focus unless the player is typing an instruction (they may plan while paused).
      if (!a || a === document.body || (a instanceof HTMLElement && a.matches('[data-speed], [data-act=close]'))) (this.dom.pause.querySelector('[data-act=resume]') as HTMLElement).focus();
    } else if (a && this.dom.pause.contains(a)) {
      (a as HTMLElement).blur();
    }
  }

  private updateTutorial(): void {
    const g = this.game!;
    const box = this.dom.tutorial;
    if (!g.level.tutorial || !g.tutorial.length || g.won) {
      box.classList.add('hidden');
      return;
    }
    if (this.tutorialShownIdx === g.tutorialIndex && box.dataset.text === g.tutorial[g.tutorialIndex]?.text) return;
    this.tutorialShownIdx = g.tutorialIndex;
    const step = g.tutorial[g.tutorialIndex];
    if (!step) return;
    box.dataset.text = step.text;
    box.classList.remove('hidden');
    // A step that only asks the player to read pauses the clock, so a novice never falls behind while reading.
    if (step.manual && !this.net) this.speedIdx = 0;
    box.innerHTML = `<div class="tut-step">Step ${g.tutorialIndex + 1} of ${g.tutorial.length}</div><p>${esc(step.text)}</p><div class="tut-actions">${step.manual ? `<button class="btn primary sm" data-act="next">Next${ICON.chevron}</button>` : ''}<button class="btn ghost sm" data-act="guide" data-page="${step.guide ?? 'start'}">${ICON.help}Open the guide</button></div>`;
  }

  private showEnd(): void {
    const g = this.game!;
    this.endShown = true;
    this.hidePopup();
    const stars = g.stars();
    // A shift the bot played (any part of) shows its score but never counts as the player's best.
    if (!g.over && !this.autoplay) saveBest(g.level.id, { score: Math.round(g.score), stars });
    const ap = this.autoplay ? '<p class="muted ap-note">Autoplay played this shift, so it does not count for best scores.</p>' : '';
    if (g.won) this.sound.good();
    const avgDelay = g.completed ? Math.round(g.stats.totalDelay / g.completed) : 0;
    const isLast = LEVELS.indexOf(g.level) === LEVELS.length - 1;
    this.openOverlay();
    if (this.net?.mode === 'guest') {
      this.dom.overlay.innerHTML = `<div class="card end ${g.over ? 'bad' : 'good'}">
          <div class="end-status">${g.over ? ICON.alert : ICON.check}${g.over ? 'Serious incident' : 'Shift complete'}</div>
          <h2>${g.over ? esc(g.over.reason) : 'Shift complete'}</h2>
          ${g.over ? `<p>${esc(g.over.detail)}</p>` : `<p>Team score <b>${Math.round(g.score)}</b> of ${g.maxScore} possible.</p>`}
          ${this.statsHtml(avgDelay)}
          <p class="muted">The host can start another shift; you will join it automatically.</p>
          <div class="end-actions"><button class="btn" data-act="menu">Leave</button>${this.replayButton()}<button class="btn ghost" data-act="close">Look at the map</button></div>
        </div>`;
      return;
    }
    this.dom.overlay.innerHTML = g.over
      ? `<div class="card end bad">
          <div class="end-status">${ICON.alert}Serious incident · shift ended</div>
          <h2>${esc(g.over.reason)}</h2>
          <p>${esc(g.over.detail)}</p>
          <p class="muted">Your shift has been ended and the incident is under investigation.</p>${ap}
          ${this.statsHtml(avgDelay)}
          <div class="end-actions"><button class="btn primary" data-act="retry">Try again</button><button class="btn" data-act="menu">Menu</button>${this.replayButton()}<button class="btn ghost" data-act="close">Look at the map</button></div>
        </div>`
      : `<div class="card end good">
          <div class="end-status">${ICON.check}${g.level.tutorial ? 'Tutorial complete' : 'Shift complete'}</div>
          <h2>${esc(g.level.title)}</h2>
          <div class="end-score"><b>${Math.round(g.score)}</b><span>of ${g.maxScore} possible</span><span class="stars" role="img" aria-label="${stars} of 3 stars"><small aria-hidden="true">${stars} of 3 stars</small>${[0, 1, 2].map((i) => `<i${i < stars ? '' : ' class="off"'}></i>`).join('')}</span></div>${ap}
          ${this.statsHtml(avgDelay)}
          <div class="end-actions">${isLast ? '' : `<button class="btn primary" data-act="nextlevel">Next shift${ICON.chevron}</button>`}<button class="btn" data-act="retry">Play again</button><button class="btn" data-act="menu">Menu</button>${this.replayButton()}</div>
        </div>`;
  }

  // ---------------------------------------------------------------------------
  // Replay of the last two minutes
  // ---------------------------------------------------------------------------

  private replayButton(): string {
    const secs = Math.round(this.rec.end - this.rec.start);
    if (this.rec.frames.length < 4 || secs < 5) return '';
    return `<button class="btn" data-act="replay" title="Watch what happened in the last ${secs >= 90 ? 'two minutes' : `${secs} seconds`}">${ICON.replay}Replay last ${secs >= 90 ? '2 min' : `${secs} s`}</button>`;
  }

  private enterReplay(): void {
    if (this.replay || !this.game || this.rec.frames.length < 2) return;
    const orig = this.game;
    const player = new ReplayPlayer(orig, this.rec.frames);
    this.replay = { player, orig, endHtml: this.dom.overlay.innerHTML, scrubbing: false };
    this.game = player.mirror;
    this.closeOverlay();
    this.hidePopup();
    this.selected = null;
    this.speedIdx = 1;
    this.dom.log.innerHTML = '';
    this.logToEnd();
    this.logCount = Math.max(0, player.mirror.log.length - 40);
    this.stripSig = '';
    this.metarSig = '';
    const bar = el(
      'div',
      'replay-bar',
      `<span class="rp-tag">REPLAY</span>
       <button class="btn icon" data-act="replayplay" title="Play / pause (Space)" aria-label="Play or pause">${ICON.pause}</button>
       <input type="range" min="${player.start}" max="${player.end}" step="0.1" value="${player.start}" aria-label="Replay position" />
       <span class="rp-time"></span>
       <button class="btn primary" data-act="replayexit">Back to results</button>`,
    );
    const range = bar.querySelector('input') as HTMLInputElement;
    range.addEventListener('input', () => {
      if (!this.replay) return;
      this.replay.scrubbing = true;
      this.replay.player.seek(+range.value);
    });
    range.addEventListener('change', () => {
      if (this.replay) this.replay.scrubbing = false;
    });
    this.dom.map.appendChild(bar);
    this.root.querySelector('.game')?.classList.add('replaying');
  }

  private updateReplayBar(): void {
    const r = this.replay;
    const bar = this.dom.map.querySelector('.replay-bar');
    if (!r || !bar) return;
    const p = r.player;
    const range = bar.querySelector('input') as HTMLInputElement;
    if (!r.scrubbing) range.value = String(p.t);
    const left = Math.max(0, Math.round(p.end - p.t));
    (bar.querySelector('.rp-time') as HTMLElement).textContent = `${this.clockText(p.t)} · ${left ? `${left}s to the end` : 'end'}`;
    const pp = bar.querySelector('[data-act="replayplay"]') as HTMLElement;
    const icon = this.speedIdx === 0 ? 'play' : 'pause';
    if (pp.dataset.icon !== icon) {
      pp.dataset.icon = icon;
      pp.innerHTML = ICON[icon];
    }
  }

  private exitReplay(): void {
    const r = this.replay;
    if (!r) return;
    this.replay = null;
    this.game = r.orig;
    this.dom.map.querySelector('.replay-bar')?.remove();
    this.root.querySelector('.game')?.classList.remove('replaying');
    this.dom.log.innerHTML = '';
    this.logToEnd();
    this.logCount = Math.max(0, r.orig.log.length - 60);
    this.stripSig = '';
    this.metarSig = '';
    this.selected = null;
    this.speedIdx = 1;
    this.dom.overlay.innerHTML = r.endHtml;
    this.openOverlay();
  }

  private replayRefuse(): void {
    this.feedback('This is a replay: instructions are off. Press "Back to results" to leave it.', 'bad');
  }

  private clockText(t: number): string {
    const c = (this.game?.level.startHour ?? 14) * 3600 + t;
    return `${String(Math.floor(c / 3600) % 24).padStart(2, '0')}:${String(Math.floor(c / 60) % 60).padStart(2, '0')}`;
  }

  private statsHtml(avgDelay: number): string {
    const g = this.game!;
    const pens = g.scoreEvents.filter((e) => e.points < 0);
    const lessons = debrief(g.scoreEvents);
    return `<div class="end-stats">
      <div><b>${g.stats.arrivals}</b><span>arrivals</span></div>
      <div><b>${g.stats.departures}</b><span>departures</span></div>
      <div><b>${g.stats.goArounds}</b><span>go-arounds</span></div>
      <div><b>${g.stats.separationLosses}</b><span>separation losses</span></div>
      <div><b>${avgDelay}s</b><span>avg wait</span></div>
    </div>
    ${lessons.length ? `<div class="debrief"><h3>Debrief: what to work on</h3>${lessons.slice(0, 3).map((l) => `<div class="lesson"><b>${esc(l.title)}</b> <span class="neg">${Math.round(l.points)}</span>${l.count > 1 ? ` <span class="muted">×${l.count}</span>` : ''}<p>${esc(l.tip)}</p></div>`).join('')}</div>` : ''}
    ${pens.length ? `<details><summary>${pens.length} penalt${pens.length === 1 ? 'y' : 'ies'}</summary><ul class="pens">${pens.map((p) => `<li><span class="muted">${this.clockText(p.t)}</span> <b>${Math.round(p.points)}</b> ${esc(p.reason)}</li>`).join('')}</ul></details>` : ''}`;
  }
}

function freqFor(icao: string): string {
  return ({ KSAN: '118.300', KLGA: '118.700', KLAX: '120.950', OMDB: '118.750', VOBL: '124.450', EGLL: '118.505', EIDW: '118.605', EGKK: '124.230', EDDF: '119.905', LFPG: '119.250', EDDM: '118.705', WSSS: '118.600' } as Record<string, string>)[icao] ?? '118.100';
}

function duration(sec: number): string {
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h} h ${m} min` : m ? `${m} min ${s % 60} s` : `${s % 60} s`;
}

/** The info screen's sections as definition lists; colour only marks a problem or a pass. */
function renderSections(sections: DiagSection[]): string {
  return sections
    .map(
      (s) => `<section class="info-sec" aria-label="${esc(s.title)}"><h3>${esc(s.title)}</h3><dl>${s.rows
        .map((r) => `<dt>${esc(r.label)}</dt><dd${r.tone ? ` class="t-${r.tone}"` : ''}>${esc(r.value)}</dd>`)
        .join('')}</dl></section>`,
    )
    .join('');
}

function withNote(text: string, note?: string): string {
  return note ? `${text} ${note}` : text;
}

/** The "Connection settings" box: an optional TURN relay of the player's own, kept in this browser. */
function relaySettingsHtml(): string {
  const r = loadCustomRelay();
  return `<details class="mp-relay">
      <summary>Connection settings</summary>
      <p class="muted">The game connects you directly when it can and falls back to its own relay when a firewall blocks that. If the relay is unavailable you can enter a TURN server of your own here. It is saved in this browser only.</p>
      <label>TURN address <input class="mp-turn-urls" type="text" autocomplete="off" spellcheck="false" placeholder="turn:relay.example.com:3478" value="${esc(r?.urls ?? '')}"></label>
      <label>Username <input class="mp-turn-user" type="text" autocomplete="off" spellcheck="false" value="${esc(r?.username ?? '')}"></label>
      <label>Password <input class="mp-turn-pass" type="password" autocomplete="off" value="${esc(r?.credential ?? '')}"></label>
      <button class="btn" data-mpx="relay-save">Save</button> <button class="btn" data-mpx="relay-clear">Clear</button>
      <p class="mp-relay-status muted" aria-live="polite"></p>
    </details>`;
}

function wireRelaySettings(d: HTMLElement): void {
  const val = (c: string) => (d.querySelector(c) as HTMLInputElement).value.trim();
  const out = d.querySelector('.mp-relay-status') as HTMLElement;
  (d.querySelector('[data-mpx=relay-save]') as HTMLElement).onclick = () => {
    const r = { urls: val('.mp-turn-urls'), username: val('.mp-turn-user'), credential: val('.mp-turn-pass') };
    const err = customRelayError(r);
    if (err) out.textContent = err;
    else {
      saveCustomRelay(r);
      out.textContent = 'Saved. It is used from the next code you create.';
    }
  };
  (d.querySelector('[data-mpx=relay-clear]') as HTMLElement).onclick = () => {
    saveCustomRelay(null);
    for (const c of ['.mp-turn-urls', '.mp-turn-user', '.mp-turn-pass']) (d.querySelector(c) as HTMLInputElement).value = '';
    out.textContent = 'Cleared.';
  };
}
