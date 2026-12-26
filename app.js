/* Console — runs fully locally, files are never uploaded. */
(() => {
'use strict';

/* The old "All files" overview is still in the code, just hidden.
   Set this to true to bring "All" back to the top of the menu. */
const SHOW_ALL_IN_MENU = false;

/* ================= helpers ================= */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (t) => {
  if (!isFinite(t) || t < 0) t = 0;
  t = Math.floor(t);
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
};
const fmtLong = (t) => { t = Math.round(t / 60); const h = Math.floor(t / 60), m = t % 60; return h ? `${h}h ${m}m` : `${m}m`; };
const fmtSize = (b) => b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(0) + ' KB' : b < 1073741824 ? (b / 1048576).toFixed(1) + ' MB' : (b / 1073741824).toFixed(2) + ' GB';
const natural = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const extOf = (n) => { const i = n.lastIndexOf('.'); return i < 0 ? '' : n.slice(i + 1).toLowerCase(); };
const baseName = (n) => { const i = n.lastIndexOf('.'); return i <= 0 ? n : n.slice(0, i); };
const dirOf = (p) => { const i = p.lastIndexOf('/'); return i < 0 ? '' : p.slice(0, i); };
const has = (rx, s) => rx.test(s);
let JUST_REGISTERED = false;
const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } };
/* every profile has its own connected folder */
const srcKey = () => 'console-source:' + ((S.user && S.user.id) || '');
const volOf = (k) => { const n = Number(lsGet(k, '70')); return isFinite(n) ? Math.max(0, Math.min(100, n)) : 70; }; /* the volume of the player and of the video is remembered between launches */
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } };
/* set by the desktop app (preload.js); null in a normal browser */
const DESK = window.desktop || null;
if (DESK) document.documentElement.classList.add('desk');

/* dates are kept as 'YYYY', 'YYYY-MM' or 'YYYY-MM-DD' strings */
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const p2 = (n) => String(n).padStart(2, '0');
const isoDay = (ms) => { const d = new Date(ms); return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); };
const dateTs = (s) => { const p = String(s).split('-').map(Number); return Date.UTC(p[0], (p[1] || 1) - 1, p[2] || 1); };
const dateLabel = (s) => {
  const p = String(s).split('-').map(Number);
  if (!p[1]) return String(p[0]);
  if (!p[2]) return p2(p[1]) + '.' + p[0];
  return p2(p[2]) + '.' + p2(p[1]) + '.' + p[0];
};
const monthYear = (s) => { const p = String(s).split('-').map(Number); return p[1] ? MON[p[1] - 1] + ' ' + p[0] : String(p[0]); };
const dateInput = (s) => { const p = String(s).split('-'); return p[0] + '-' + (p[1] || '01') + '-' + (p[2] || '01'); };
const normDate = (v) => {
  const m = String(v || '').match(/(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/);
  return m ? m[1] + (m[2] ? '-' + m[2] + (m[3] ? '-' + m[3] : '') : '') : '';
};
const parseNum = (v) => { const m = String(v == null ? '' : v).match(/\d+/); return m ? +m[0] : null; };
const numFromName = (n) => { const m = n.match(/^\s*(\d{1,3})\s*[-._)\s]/); return m ? +m[1] : null; };
/* "01 Song (Demo).mp3" and "Song" must give the same key */
const normT = (s) => s.toLowerCase()
  .replace(/[([][^)\]]*[)\]]/g, ' ')
  .replace(/^\s*\d{1,3}\s*[-._)\s]+/, '')
  .replace(/[^\p{L}\p{N}]+/gu, '');
const RX_YEAR = /(?:^|[^0-9])((?:19|20)\d{2})(?:[^0-9]|$)/;

let toastTimer;
/* messages at the bottom are gone, except errors: those show as a small red note in the colours of the theme */
function toast() { /* success messages are intentionally silent */ }
/* the quiet copyright line on the first screens */
function addCopy(d) {
  const p = document.createElement('p'); p.className = 'copy';
  p.innerHTML = '<span>©</span> 2027 Jane Company Inc.';
  d.appendChild(p);
  /* the dialogs rebuild their content later: keep the line in place */
  const mo = new MutationObserver(() => { if (d.isConnected === false) { mo.disconnect(); return; } if (p.parentNode !== d) { mo.disconnect(); d.appendChild(p); mo.observe(d, { childList: true }); } });
  mo.observe(d, { childList: true });
}
function warn(msg) {
  const t = $('#toast');
  if (!t || !msg) return;
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
}

/* ================= storage (IndexedDB) ================= */
const idb = {
  db: null,
  open() {
    if (this.db) return Promise.resolve(this.db);
    return new Promise((res, rej) => {
      const r = indexedDB.open('music-vault', 1);
      const to = setTimeout(() => rej(new Error('Browser storage is busy')), 4000);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => { clearTimeout(to); this.db = r.result; this.db.onversionchange = () => { this.db.close(); this.db = null; }; res(r.result); };
      r.onerror = () => { clearTimeout(to); rej(r.error); };
      r.onblocked = () => { /* another old tab holds the database: the timeout above lets us go on */ };
    });
  },
  async get(k) {
    try {
      const db = await this.open();
      return await new Promise((res, rej) => {
        const q = db.transaction('kv').objectStore('kv').get(k);
        q.onsuccess = () => res(q.result);
        q.onerror = () => rej(q.error);
      });
    } catch (e) { return undefined; }
  },
  async set(k, v) {
    try {
      const db = await this.open();
      await new Promise((res, rej) => {
        const t = db.transaction('kv', 'readwrite');
        t.objectStore('kv').put(v, k);
        t.oncomplete = res;
        t.onerror = () => rej(t.error);
      });
    } catch (e) { console.warn('storage:', e); }
  }
};

/* ================= constants ================= */
const AUDIO = new Set(['mp3', 'wav', 'flac', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'aif', 'aiff']);
const VIDEO = new Set(['mp4', 'm4v', 'mov', 'webm', 'mkv', 'ogv']);
const TEXT = new Set(['txt', 'md', 'markdown', 'lrc']);
const IMAGE = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif']);
const SKIP_DIRS = new Set(['node_modules', '$RECYCLE.BIN', 'System Volume Information']);

const GROUPS = [{ id: 'music', label: 'Music' }];
const SECTIONS = [
  { id: 'home', label: 'Home', icon: 'fa-house' },
  { id: 'all', label: 'All', icon: 'fa-table-cells-large' },
  { id: 'lyrics', group: 'music', label: 'Lyrics', icon: 'fa-newspaper' },
  { id: 'demo', group: 'music', label: 'Demos', icon: 'fa-podcast' },
  { id: 'disc', group: 'music', label: 'Discography', icon: 'fa-brands fa-spotify' },
  { id: 'docs', group: 'music', label: 'Docs', icon: 'fa-folder-closed' },
  { id: 'video', group: 'music', label: 'Videos', icon: 'fa-brands fa-youtube' },
  { id: 'other', label: 'Other', icon: 'fa-folder-open' }
];
const SEC = Object.fromEntries(SECTIONS.map((s) => [s.id, s]));
/* hidden twins of two sections: Demos -> Early Demos (folder "Early Demos" inside Demos),
   Discography -> Unreleased Discography (folder "Unreleased Discography" inside Discography) */
const SECRET = { demo: { label: 'Early Demos', rx: /^early[\s_-]*demos?$/i }, disc: { label: 'Unreleased Discography', rx: /^unreleased(?:[\s_-]*discography)?$/i }, lyrics: { label: 'Unreleased Lyrics', rx: /^unreleased(?:[\s_-]*lyrics?)?$/i } };
const secLabel = (s) => (SECRET[s.id] && S.secret[s.id] ? SECRET[s.id].label : s.label);
/* folders of the old Novels menu are not shown anywhere */
const NOVEL_SECS = new Set(['n_notes', 'n_bib', 'n_docs', 'n_video']);
const groupHidden = (it) => NOVEL_SECS.has(it.section);
/* Russian lyric companions are loaded only by the translation button, never listed as separate lyrics. */
const isLyricTranslation = (it) => !!(it && it.section === 'lyrics' && /(?:\s*\(\s*(?:rus|ru|russian|рус(?:ский)?|translation|перевод)\s*\)|[-_ ]+(?:rus|ru|russian|рус(?:ский)?|translation|перевод))\s*$/i.test(String(it.title || it.name || '').replace(/\.[^.]+$/, '').trim()));
/* what the whole console shows: no hidden files, no secret folders, no sections switched off in the Engineering menu */
const visibleItem = (i) => !i.hidden && !i.secret && !groupHidden(i) && !isLyricTranslation(i);
function secretOf(it) {
  const k = SECRET[it.section];
  if (!k) return '';
  return (it.dir ? it.dir.split('/') : []).some((s) => k.rx.test(s)) ? it.section : '';
}
const GROUPED = new Set(['demo', 'lyrics', 'video']); /* lists split by album folder */
const WIDE_SECS = new Set(['docs']); /* these readers get a fixed-width panel */
/* ===== Details panel widths in px (desktop) — change the numbers here =====
   Everything else (Home, Demos, Discography, Videos...) uses the default 410px,
   which lives in style.css in the .app rule: var(--detail-w,410px). */
const HOME_DETAIL_MIN = 1700; /* the empty details panel is shown on Home only in windows at least this wide (px) */
const DETAIL_W = { lyrics: 499, docs: 929 };

/* folder-name rules (Russian and English names both work) */
const SEP = '(^|[^a-zа-яё0-9])';
const RX = {
  lyricvideo: /лирик|lyric[\s_-]*vid|lyrics?[\s_-]*video/i,
  disc: new RegExp('дискограф|discograph|альбом|album|релиз|release|сингл|single|' + SEP + 'ep($|[^a-z0-9])', 'i'),
  discContainer: /^(дискограф|discograph|releases?|релизы)/i,
  demo: new RegExp('демо|демк|demo|набросок|наброски|sketch|идеи|ideas', 'i'),
  lyrics: /текст|lyrics|слова/i,
  videoDir: /video|видео|клип/i,
  docsRoot: /^(docs?|documents?|документы?)$/i,
  docMusic: /^(music|музыка)$/i,
  docNovels: /^(novels?|романы?|книги?)$/i,
  notes: /^(notes?|заметки)$/i,
  bib: /^(bibliograph\w*|библиограф\w*|references|sources)$/i,
  novels: /^(novels?|романы?)$/i
};

/* ================= state ================= */
const S = {
  vault: false, handle: null, saved: null, desk: null, deskG: null, name: '',
  base: [], items: [], albums: [], byUid: new Map(), byPath: new Map(), uid: 1,
  idx: { byAlbumTitle: new Map(), byTitle: new Map() },
  section: 'home', query: '', sort: 'date', groupFilter: null,
  secret: {}, memo: {}, visited: new Set(), dScroll: {}, dKey: '',
  selected: null, now: null, queue: [], videoItem: null,
  meta: { favs: {}, notes: {}, dates: {}, history: [], last: '' },
  theme: lsGet('vault-theme-manual', '') || (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'),
  vol: volOf('vault-vol'),
  muted: false, vvol: volOf('vault-vvol'), vmuted: false, scanning: false
};

/* ================= classification ================= */
function autoSection(it) {
  const segs = it.dir ? it.dir.split('/') : [];
  const n = it.name;
  if (it.kind !== 'audio' && it.kind !== 'video') {
    const di = segs.findIndex((s) => RX.docsRoot.test(s));
    if (di >= 0) {
      const sub = segs[di + 1] || '';
      return 'docs';
    }
    if (segs.some((s) => RX.notes.test(s))) return 'n_notes';
    if (segs.some((s) => RX.bib.test(s))) return 'n_bib';
  }
  if (it.kind === 'audio') {
    /* the outermost folder that names a section wins ("Demos/Alpha Album" is a demo, not a release) */
    for (const s of segs) {
      if (has(RX.demo, s)) return 'demo';
      if (has(RX.disc, s)) return 'disc';
    }
    return has(RX.demo, n) ? 'demo' : 'other';
  }
  if (it.kind === 'video') {
    if (segs.some((s) => RX.novels.test(s))) return 'n_video';
    return 'video'; /* Videos / <Album> / Lyric Videos (or Videos) / file: told apart only by it.lv */
  }
  if (it.kind === 'text') return (has(RX.lyrics, it.dir) || has(RX.lyrics, n)) ? 'lyrics' : 'other';
  return 'other';
}

/* "Album / Disc I / song.mp3": a folder named Disc, Disk, CD or Диск with a number (1, 2 or I, II) inside the album folder */
const DISC_DIR = /^(?:disc|disk|cd|диск)[\s_.-]*(\d{1,2}|[ivxlc]{1,6})$/i;
function romanNum(s) {
  const v = { i: 1, v: 5, x: 10, l: 50, c: 100 }; let n = 0;
  for (let i = 0; i < s.length; i++) { const a = v[s[i]], b = v[s[i + 1]] || 0; n += a < b ? -a : a; }
  return n;
}
function discFromName(s) {
  const m = s && DISC_DIR.exec(s);
  if (!m) return null;
  const no = /^\d+$/.test(m[1]) ? parseInt(m[1], 10) : romanNum(m[1].toLowerCase());
  return no > 0 ? { name: s, no } : null;
}
function discOf(t, album) {
  const rest = t.dir && t.dir.startsWith(album.path + '/') ? t.dir.slice(album.path.length + 1).split('/')[0] : '';
  const d = discFromName(rest);
  return d || { name: '', no: undefined };
}

/* "Lyrics / Album name / song.txt": the album is the folder right after the section folder.
   A folder Disc I / Disc II inside the album folder is the disc of the song (Lyrics, Demos and Videos). */
function albumInfo(it) {
  const tries = it.section === 'lyrics' ? [RX.lyrics]
    : it.section === 'demo' ? [RX.demo]
      : it.section === 'video' ? [RX.videoDir] : [];
  const segs = it.dir ? it.dir.split('/') : [];
  for (const rx of tries) {
    const i = segs.findIndex((s) => rx.test(s));
    if (i >= 0) {
      let j = i + 1;
      if (it.section === 'lyrics' && segs[j] && SECRET.lyrics.rx.test(segs[j])) j++; /* Lyrics/Unreleased Lyrics/<album> */
      if (it.section === 'video' && segs[j] && RX.lyricvideo.test(segs[j])) j++; /* old layout Videos/Lyric Videos/<album> */
      if (j >= segs.length) return { name: '', dir: '', disc: null };
      let disc = null;
      for (let k = j + 1; k < segs.length && !disc; k++) disc = discFromName(segs[k]);
      return { name: segs[j], dir: segs.slice(0, j + 1).join('/'), disc };
    }
  }
  return { name: '', dir: '', disc: null };
}
const albumNameOf = (it) => albumInfo(it).name;

function albumKey(it) {
  const segs = it.dir ? it.dir.split('/') : [];
  const i = segs.findIndex((s) => has(RX.disc, s));
  if (i < 0) return null;
  if (RX.discContainer.test(segs[i]) || SECRET.disc.rx.test(segs[i])) {
    let j = i + 1;
    if (!SECRET.disc.rx.test(segs[i]) && segs[j] && SECRET.disc.rx.test(segs[j])) j++; /* Discography/Unreleased Discography/<album> */
    return segs.length > j ? segs.slice(0, j + 1).join('/') : null;
  }
  return segs.slice(0, i + 1).join('/');
}

function buildBase(entries) {
  const old = new Map(S.base.map((i) => [i.path, i]));
  S.base = entries.map((e) => {
    const prev = old.get(e.path);
    const same = prev && prev.size === e.file.size && prev.modified === e.file.lastModified;
    const ext = extOf(e.name);
    const kind = AUDIO.has(ext) ? 'audio' : VIDEO.has(ext) ? 'video' : TEXT.has(ext) ? 'text' : IMAGE.has(ext) ? 'image' : ext === 'pdf' ? 'pdf' : 'other';
    return {
      uid: S.uid++, path: e.path, name: e.name, ext, title: baseName(e.name), kind,
      file: e.file, size: e.file.size, modified: e.file.lastModified, dir: dirOf(e.path),
      dur: same ? prev.dur : null, vw: same ? prev.vw : 0, vh: same ? prev.vh : 0,
      text: same ? prev.text : null, thumb: same ? prev.thumb : undefined, peaks: same ? prev.peaks : null, tag: same ? prev.tag : undefined,
      metaState: same && prev.metaState >= 2 ? prev.metaState : 0, big: same ? prev.big : false,
      hidden: false, album: null, section: 'other', albumName: '', order: null, link: null, _hay: null
    };
  });
}

function classifyAll() {
  const albums = new Map();
  const imagesByDir = new Map();
  S.base.forEach((it) => {
    it.hidden = false; it.album = null; it.order = null; it.link = null;
    it.section = autoSection(it);
    const ai = albumInfo(it); it.albumName = ai.name; it.albumDir = ai.dir; it.disc = ai.disc;
    it.lv = it.kind === 'video' && has(RX.lyricvideo, it.dir + '/' + it.name);
    it.secret = secretOf(it);
    it._hay = null;
    if (it.kind === 'image') {
      it.hidden = true;
      if (!imagesByDir.has(it.dir)) imagesByDir.set(it.dir, []);
      imagesByDir.get(it.dir).push(it);
    }
  });
  S.base.forEach((it) => {
    if (it.kind === 'audio' && it.section === 'disc') {
      const key = albumKey(it);
      if (!key) return;
      let a = albums.get(key);
      if (!a) {
        a = { uid: S.uid++, kind: 'album', path: key, title: key.split('/').pop(), tracks: [], section: 'disc', ext: '', dir: dirOf(key), hidden: false, secret: '', albumName: '', _hay: null };
        albums.set(key, a);
      }
      a.tracks.push(it);
      if (it.secret) a.secret = it.secret;
      it.album = a;
      it.hidden = true;
    }
  });
  albums.forEach((a) => {
    a.tracks.forEach((t) => { const d = discOf(t, a); t.discDir = d.name; t.discNo = d.no; });
    if (a.tracks.some((t) => t.discNo)) a.tracks.forEach((t) => { if (!t.discNo) t.discNo = 0; }); /* loose songs go first, with no caption */
    a.size = a.tracks.reduce((s, t) => s + t.size, 0);
    a.modified = Math.max(...a.tracks.map((t) => t.modified));
    const imgs = imagesByDir.get(a.path) || [];
    a.cover = imgs.find((i) => /cover|обложк|folder|front|artwork|(^|[^a-z])art($|[^a-z])/i.test(i.name)) || imgs[0] || null;
  });
  S.albums = [...albums.values()];
  S.gcov = new Map(); /* the cover of an album folder inside Demos */
  S.base.forEach((it) => {
    if ((it.section !== 'demo' && it.section !== 'lyrics') || !it.albumDir || S.gcov.has(it.albumDir)) return;
    const imgs = imagesByDir.get(it.albumDir) || [];
    const c = imgs.find((i) => /cover|обложк|folder|front|artwork|(^|[^a-z])art($|[^a-z])/i.test(i.name)) || imgs[0];
    if (c) S.gcov.set(it.albumDir, c);
  });
  S.items = S.base.filter((i) => i.kind !== 'image').concat(S.albums);
  S.byUid = new Map(); S.byPath = new Map();
  S.items.forEach((i) => { S.byUid.set(i.uid, i); S.byPath.set(i.path, i); });
  applyOrdering();
}

/* ================= track numbers (from file tags) and discography links ================= */
const trackNoOf = (t) => (t.tag && t.tag.track != null ? t.tag.track : numFromName(t.name));

function sortAlbumTracks(a) {
  a.tracks.sort((x, y) => {
    const dx = x.discNo != null ? x.discNo : ((x.tag && x.tag.disc) || 1), dy = y.discNo != null ? y.discNo : ((y.tag && y.tag.disc) || 1);
    if (dx !== dy) return dx - dy;
    const nx = trackNoOf(x), ny = trackNoOf(y);
    if (nx != null && ny != null && nx !== ny) return nx - ny;
    if (nx != null && ny == null) return -1;
    if (nx == null && ny != null) return 1;
    return natural.compare(x.name, y.name);
  });
}

/* Lyrics, demos and videos get their order (and their album's date) from the Discography,
   matching by song title. */
function applyOrdering() {
  const byAlbumTitle = new Map(), byTitle = new Map();
  S.albums.forEach((a) => {
    sortAlbumTracks(a);
    const an = normT(a.title);
    a.tracks.forEach((t, i) => {
      const rec = { no: i + 1, album: a, track: t };
      const keys = [normT(t.title)];
      if (t.tag && t.tag.title) keys.push(normT(t.tag.title));
      keys.forEach((k) => {
        if (!k) return;
        byAlbumTitle.set(an + '|' + k, rec);
        if (!byTitle.has(k)) byTitle.set(k, rec);
      });
    });
  });
  S.idx = { byAlbumTitle, byTitle };
  S.items.forEach((it) => {
    if (!GROUPED.has(it.section)) return;
    const k = normT(it.title);
    const an = it.albumName ? normT(it.albumName) : '';
    const rec = (an && byAlbumTitle.get(an + '|' + k)) || byTitle.get(k) || null;
    it.link = rec ? rec.album : null;
    it.linkTrack = rec ? rec.track : null;
    it.order = rec ? rec.no : (it.section === 'video' ? null : numFromName(it.name)); /* a video with no matching song goes to the end */
  });
}

/* ---- minimal tag readers: MP3 (ID3v2/v1), FLAC, M4A/MP4, WAV ---- */
const str = (b, o, n) => String.fromCharCode(...b.subarray(o, o + n));
const u32be = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const u32le = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const syncsafe = (b, o) => ((b[o] & 127) << 21) | ((b[o + 1] & 127) << 14) | ((b[o + 2] & 127) << 7) | (b[o + 3] & 127);
const u8 = async (f, a, b) => new Uint8Array(await f.slice(a, b).arrayBuffer());

function id3Text(b) {
  if (!b.length) return '';
  const enc = b[0];
  let data = b.subarray(1), label = 'iso-8859-1';
  if (enc === 1) {
    if (data[0] === 0xFF && data[1] === 0xFE) { label = 'utf-16le'; data = data.subarray(2); }
    else if (data[0] === 0xFE && data[1] === 0xFF) { label = 'utf-16be'; data = data.subarray(2); }
    else label = 'utf-16le';
  } else if (enc === 2) label = 'utf-16be';
  else if (enc === 3) label = 'utf-8';
  return new TextDecoder(label).decode(data).replace(/\0+$/, '');
}
async function readId3v2(f, head, t) {
  const ver = head[3], flags = head[5];
  const size = syncsafe(head, 6);
  const buf = await u8(f, 10, 10 + Math.min(size, f.url ? 262144 : 16 * 1024 * 1024));
  const dv = new DataView(buf.buffer);
  let p = 0;
  if ((flags & 0x40) && ver >= 3) p = ver === 4 ? syncsafe(buf, 0) : dv.getUint32(0) + 4;
  const idLen = ver === 2 ? 3 : 4, hdr = ver === 2 ? 6 : 10;
  let tdrc = '', tyer = '';
  while (p + hdr <= buf.length) {
    const id = str(buf, p, idLen);
    if (!/^[A-Z0-9]+$/.test(id)) break;
    let fs;
    if (ver === 2) fs = (buf[p + 3] << 16) | (buf[p + 4] << 8) | buf[p + 5];
    else if (ver === 4) fs = syncsafe(buf, p + 4);
    else fs = dv.getUint32(p + 4);
    const start = p + hdr;
    if (fs <= 0 || start + fs > buf.length) break;
    if (id === 'TRCK' || id === 'TRK') t.track = parseNum(id3Text(buf.subarray(start, start + fs)));
    else if (id === 'TPOS' || id === 'TPA') t.disc = parseNum(id3Text(buf.subarray(start, start + fs)));
    else if (id === 'TIT2' || id === 'TT2') t.title = id3Text(buf.subarray(start, start + fs));
    else if (id === 'TDRC') tdrc = id3Text(buf.subarray(start, start + fs));
    else if (id === 'TYER' || id === 'TYE') tyer = id3Text(buf.subarray(start, start + fs));
    p = start + fs;
  }
  t.date = normDate(tdrc || tyer);
}
async function readId3v1(f, t) {
  if (f.size < 128) return;
  const b = await u8(f, f.size - 128, f.size);
  if (str(b, 0, 3) !== 'TAG') return;
  if (b[125] === 0 && b[126] !== 0) t.track = b[126];
  if (!t.title) t.title = new TextDecoder('iso-8859-1').decode(b.subarray(3, 33)).replace(/[\0\s]+$/, '');
}
async function readFlac(f, t) {
  let pos = 4;
  for (let i = 0; i < 40; i++) {
    const h = await u8(f, pos, pos + 4);
    if (h.length < 4) break;
    const last = h[0] & 0x80, type = h[0] & 0x7f, len = (h[1] << 16) | (h[2] << 8) | h[3];
    if (type === 4) {
      const b = await u8(f, pos + 4, pos + 4 + Math.min(len, 1 << 20));
      const dv = new DataView(b.buffer);
      let p = 4 + dv.getUint32(0, true);
      const n = dv.getUint32(p, true); p += 4;
      for (let k = 0; k < n && p + 4 <= b.length; k++) {
        const l = dv.getUint32(p, true); p += 4;
        const s = new TextDecoder().decode(b.subarray(p, p + l)); p += l;
        const eq = s.indexOf('=');
        if (eq < 0) continue;
        const key = s.slice(0, eq).toUpperCase(), val = s.slice(eq + 1);
        if (key === 'TRACKNUMBER') t.track = parseNum(val);
        else if (key === 'DISCNUMBER') t.disc = parseNum(val);
        else if (key === 'TITLE') t.title = val;
        else if (key === 'DATE' || key === 'YEAR') t.date = normDate(val);
      }
      break;
    }
    if (last) break;
    pos += 4 + len;
  }
}
async function readRiff(f, t) {
  let pos = 12;
  for (let i = 0; i < 64; i++) {
    const h = await u8(f, pos, pos + 12);
    if (h.length < 8) break;
    const id = str(h, 0, 4), len = u32le(h, 4);
    if (id === 'LIST' && h.length >= 12 && str(h, 8, 4) === 'INFO') {
      const b = await u8(f, pos + 12, pos + 8 + len);
      let p = 0;
      while (p + 8 <= b.length) {
        const sid = str(b, p, 4), sl = u32le(b, p + 4);
        const val = new TextDecoder().decode(b.subarray(p + 8, p + 8 + sl)).replace(/\0+$/, '');
        if (sid === 'ITRK' || sid === 'IPRT') t.track = parseNum(val);
        else if (sid === 'INAM') t.title = val;
        else if (sid === 'ICRD') t.date = normDate(val);
        p += 8 + sl + (sl & 1);
      }
      break;
    }
    pos += 8 + len + (len & 1);
  }
}
function walkMp4(b, s, e, t) {
  let p = s;
  while (p + 8 <= e) {
    const size = u32be(b, p), type = str(b, p + 4, 4);
    if (size < 8 || p + size > e) break;
    if (type === 'udta' || type === 'ilst') walkMp4(b, p + 8, p + size, t);
    else if (type === 'meta') walkMp4(b, p + 12, p + size, t);
    else if (type === 'trkn' || type === 'disk' || type === '©nam' || type === '©day') {
      if (p + 24 <= p + size && str(b, p + 12, 4) === 'data') {
        const pl = p + 24, end = p + size;
        if (type === 'trkn') t.track = (b[pl + 2] << 8) | b[pl + 3];
        else if (type === 'disk') t.disc = (b[pl + 2] << 8) | b[pl + 3];
        else if (type === '©nam') t.title = new TextDecoder().decode(b.subarray(pl, end));
        else t.date = normDate(new TextDecoder().decode(b.subarray(pl, end)));
      }
    }
    p += size;
  }
}
async function readMp4(f, t) {
  let pos = 0;
  for (let i = 0; i < 64; i++) {
    const h = await u8(f, pos, pos + 16);
    if (h.length < 8) break;
    let size = u32be(h, 0), hdr = 8;
    const type = str(h, 4, 4);
    if (size === 1) { size = u32be(h, 12); hdr = 16; }
    if (size === 0) size = f.size - pos;
    if (type === 'moov') {
      const b = await u8(f, pos + hdr, pos + Math.min(size, 16 * 1024 * 1024));
      /* moov -> udta -> meta -> ilst */
      let p = 0;
      while (p + 8 <= b.length) {
        const sz = u32be(b, p), ty = str(b, p + 4, 4);
        if (sz < 8) break;
        if (ty === 'udta') walkMp4(b, p + 8, Math.min(p + sz, b.length), t);
        p += sz;
      }
      break;
    }
    if (size < hdr) break;
    pos += size;
  }
}
async function readTags(it) {
  const t = { track: null, disc: null, title: '', date: '' };
  try {
    const f = it.file;
    const head = await u8(f, 0, 12);
    const s4 = str(head, 0, 4);
    if (s4.startsWith('ID3')) await readId3v2(f, head, t);
    else if (s4 === 'fLaC') await readFlac(f, t);
    else if (s4 === 'RIFF') await readRiff(f, t);
    else if (str(head, 4, 4) === 'ftyp') await readMp4(f, t);
    if (it.ext === 'mp3' && t.track == null) await readId3v1(f, t);
  } catch (e) { /* unreadable tags: fall back to file names */ }
  return t;
}
let tagRun = 0;
async function loadAllTags() {
  const run = ++tagRun;
  const list = S.base.filter((i) => i.kind === 'audio' && i.section === 'disc' && i.tag === undefined);
  if (!list.length) return;
  let idx = 0;
  const worker = async () => {
    while (idx < list.length && run === tagRun) {
      const it = list[idx++], f = it.file;
      const c = f.remote && S.dinfo && S.dinfo.tags[f.id];
      if (c && c.mod === f.lastModified) { it.tag = c.t; continue; }
      it.tag = await readTags(it);
      if (f.remote && S.dinfo) { S.dinfo.tags[f.id] = { mod: f.lastModified, t: it.tag }; dinfoSave(); }
    }
  };
  await Promise.all(Array.from({ length: S.drive ? 10 : 3 }, worker));
  if (run !== tagRun) return;
  applyOrdering();
  if (S.scanning) return; /* the preloader is still up: the final redraw happens when it closes */
  renderList();
  if (S.selected && (S.selected.kind === 'album' || GROUPED.has(S.selected.section))) refreshFacts();
  if (S.selected && S.selected.kind === 'album') renderDetail();
}

/* ================= dates ================= */
function defaultDate(it) {
  if (it.kind === 'album') {
    for (const t of it.tracks) if (t.tag && t.tag.date) return t.tag.date;
    const m = it.title.match(RX_YEAR) || it.path.match(RX_YEAR);
    if (m) return m[1];
  }
  return isoDay(it.modified);
}
/* lyrics, demos and videos take their date from the matching Discography song (own date wins, then the album's) */
function getDate(it) {
  if (S.meta.dates[it.path]) return S.meta.dates[it.path];
  if (it.link) {
    if (S.meta.dates[it.link.path]) return S.meta.dates[it.link.path];
    const t = it.linkTrack;
    if (t && t.tag && t.tag.date) return t.tag.date;
    return defaultDate(it.link);
  }
  return defaultDate(it);
}
const isDateEditable = () => true;

/* ================= list data ================= */
function haystack(it) {
  if (it._hay === null) {
    it._hay = (it.title + ' ' + it.path + ' ' + (it.text || '') + ' ' + (it.tracks ? it.tracks.map((t) => t.title).join(' ') : '')).toLowerCase();
  }
  return it._hay;
}
function filtered() {
  const q = S.query.trim().toLowerCase();
  let list = S.items.filter(visibleItem);
  if (SECRET[S.section] && S.secret[S.section]) list = S.items.filter((i) => !i.hidden && !groupHidden(i) && i.section === S.section && i.secret === S.section);
  if (S.section !== 'home' && S.section !== 'all') {
    list = list.filter((i) => i.section === S.section);
  }
  /* Keep (Rus) companion files out of the Lyrics list and search results. */
  if (S.section === 'lyrics') list = list.filter((i) => !isLyricTranslation(i));
  if (q) list = list.filter((i) => haystack(i).includes(q));
  if (S.groupFilter && S.groupFilter.section === S.section) {
    if (S.section === 'docs') {
      list = list.filter((it) => {
        const segs = (it.dir || '').split('/').filter(Boolean);
        const root = segs.findIndex((s) => RX.docsRoot.test(s));
        return (root >= 0 ? (segs[root + 1] || '') : '') === S.groupFilter.name;
      });
    } else if (S.section === 'video') {
      list = list.filter((it) => groupOf(it).album === S.groupFilter.name);
    }
  }
  return list;
}
function sortItems(list) {
  const out = list.slice();
  if (S.sort === 'date') out.sort((a, b) => dateTs(getDate(a)) - dateTs(getDate(b)) || natural.compare(a.title, b.title));
  else out.sort((a, b) => natural.compare(a.title, b.title));
  return out;
}
const trackCmp = (a, b) => {
  const x = a.order, y = b.order;
  if (x != null && y != null && x !== y) return x - y;
  if (x != null && y == null) return -1;
  if (x == null && y != null) return 1;
  if (!!a.lv !== !!b.lv) return a.lv ? 1 : -1; /* the same song: the plain video first, then its lyric video */
  return natural.compare(a.title, b.title);
};
/* groups = album folders; songs inside a group follow the discography track numbers */
function groupOf(it) {
  if (it.albumName) return { album: it.albumName, disc: it.disc || null };
  if (it.section === 'video' && it.link) { /* a video named like a song: the album (and disc) of that song in the Discography */
    const t = it.linkTrack;
    return { album: it.link.title, disc: t && t.discDir ? { name: t.discDir, no: t.discNo } : null };
  }
  return { album: '', disc: null };
}
function groupItems(list) {
  const map = new Map();
  list.forEach((it) => {
    const g = groupOf(it), k = g.album ? g.album + '\u0000' + (g.disc ? g.disc.no : 0) : '';
    if (!map.has(k)) map.set(k, { album: g.album, disc: g.disc, items: [] });
    map.get(k).items.push(it);
  });
  const named = [], none = [];
  map.forEach((g) => {
    const items = g.items;
    if (!g.album) { none.push(...items); return; }
    items.sort(trackCmp);
    let ts = null;
    for (const it of items) if (it.link) { ts = dateTs(getDate(it.link)); break; }
    if (ts === null) ts = Math.max(...items.map((it) => dateTs(getDate(it))));
    const name = g.album + (g.disc ? ' (' + g.disc.name.toUpperCase() + ')' : '');
    named.push({ name, album: g.album, discNo: g.disc ? g.disc.no : 0, items, ts, cover: S.gcov && items[0] && S.gcov.get(items[0].albumDir) });
  });
  const byAlbum = (a, b) => natural.compare(a.album, b.album) || a.discNo - b.discNo;
  named.sort(S.sort === 'date' ? (a, b) => a.ts - b.ts || byAlbum(a, b) : byAlbum);
  if (none.length) named.push({ name: '', items: sortItems(none) });
  return named;
}
/* Early Demos: one group per year */
function groupByYear(list) {
  const map = new Map();
  list.forEach((it) => { const fy = (it.dir ? it.dir.split('/') : []).find((p) => /^(19|20)\d\d$/.test(p));
    const y = fy || String(getDate(it) || '').slice(0, 4) || 'Unknown'; if (!map.has(y)) map.set(y, []); map.get(y).push(it); });
  return [...map.entries()].sort((a, b) => (S.sort === 'date' ? a[0].localeCompare(b[0]) : b[0].localeCompare(a[0]))).map(([name, items]) => ({ name, items: sortItems(items) }));
}
function docsGroups(list) {
  const rootOf = (it) => {
    const segs = (it.dir || '').split('/').filter(Boolean);
    const i = segs.findIndex((s) => RX.docsRoot.test(s));
    return i >= 0 ? (segs[i + 1] || '') : '';
  };
  const map = new Map();
  list.forEach((it) => {
    const folder = rootOf(it);
    if (!map.has(folder)) map.set(folder, []);
    map.get(folder).push(it);
  });
  return [...map.entries()]
    .sort((a, b) => natural.compare(a[0] || 'Docs', b[0] || 'Docs'))
    .map(([name, items]) => ({ name: (name || 'Docs').toUpperCase(), items: items.slice().sort((a, b) => natural.compare(a.title, b.title)) }));
}
function layout() {
  const list = filtered();
  if (S.section === 'demo' && S.secret.demo) return { groups: groupByYear(list) };
  if (S.section === 'docs') return { groups: docsGroups(list) };
  if (GROUPED.has(S.section)) return { groups: groupItems(list) };
  return { groups: [{ name: '', items: sortItems(list) }] };
}
function visible() {
  const L = layout();
  const gs = L.cols ? L.cols.flatMap((c) => c.groups) : L.groups;
  return gs.flatMap((g) => g.items);
}
/* what the label above the album title says: a release type (right click) or a genre (double click) */
const ALBUM_TYPES = ['Album', 'Single', 'EP', 'Compilation'];
const ALBUM_GENRES = ['Pop', 'Indie-Pop', 'Blues', 'Rock', 'Nu-Metal', 'Grunge', 'Post-Grunge', 'Country'];
function openTypeMenu(x, y, al, names) {
  const cur = kindLabel(al);
  openCtx(x, y, names.map((n) => ({ label: n, on: cur === n, run: () => {
    S.meta.atype = S.meta.atype || {};
    if (n === 'Album') delete S.meta.atype[al.path]; else S.meta.atype[al.path] = n;
    saveMeta(); renderList(); markSelectedRow(); renderDetail();
  } })));
}
document.addEventListener('dblclick', (e) => {
  const eb = e.target.closest && e.target.closest('#detail .eyebrow');
  if (!eb || !S.vault || !S.selected || S.selected.kind !== 'album') return;
  const r = eb.getBoundingClientRect();
  openTypeMenu(r.left, r.bottom + 4, S.selected, ALBUM_GENRES);
});
function kindLabel(it) {
  if (it.kind === 'album') return (S.meta.atype && S.meta.atype[it.path]) || 'Album';
  if (it.album) return 'Track';
  if (it.section === 'video' && it.lv) return 'Lyric Video';
  const audioish = it.kind === 'audio' ? 'Track' : 'File';
  const m = { demo: 'Demo', lyrics: 'Lyrics', disc: audioish, video: 'Video', docs: 'Document', other: audioish };
  return m[it.section] || 'File';
}
const iconOf = (it) => (SEC[it.section] || SEC.other).icon;
const isPlayable = (it) => it.kind === 'audio' || it.kind === 'album' || it.kind === 'video';
function bpmOf(it) {
  const m = it.name.match(/(\d{2,3})\s*bpm/i) || it.name.match(/bpm\s*[-_ ]?(\d{2,3})/i);
  return m ? m[1] : '';
}
function albumDur(a) {
  if (a.tracks.some((t) => t.metaState < 2)) return null;
  return a.tracks.reduce((s, t) => s + (t.dur || 0), 0);
}
function durText(it) {
  if (it.kind === 'album') { const d = albumDur(it); return d === null ? '…' : fmt(d); }
  if (it.kind === 'audio' || it.kind === 'video') return it.dur ? fmt(it.dur) : (it.metaState === 3 ? '—' : '…');
  return '';
}

/* ================= persistence ================= */
let saveTimer;
const fileUrl = (f) => (f.url ? f.url() : URL.createObjectURL(f));
const freeUrl = (u) => { if (u && String(u).startsWith('blob:')) URL.revokeObjectURL(u); };
function saveMeta() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => idb.set('meta:' + (S.metaKey || S.name), S.meta), 350);
}

/* ================= folder reading ================= */
async function walk(dir, prefix, out) {
  for await (const [name, h] of dir.entries()) {
    if (name.startsWith('.') || SKIP_DIRS.has(name)) continue;
    if (h.kind === 'directory') await walk(h, prefix + name + '/', out);
    else out.push({ path: prefix + name, name, handle: h });
  }
}

/* desktop app: a file of the chosen folder, read through the local server of the app (supports seeking) */
const DESK_MIME = { mp3: 'audio/mpeg', wav: 'audio/wav', flac: 'audio/flac', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', pdf: 'application/pdf', txt: 'text/plain', md: 'text/plain', lrc: 'text/plain' };
class DeskFile {
  constructor(base, e) {
    this.base = base; this.rel = e.p;
    this.name = e.p.slice(e.p.lastIndexOf('/') + 1);
    this.size = e.s; this.lastModified = e.m;
    this.type = DESK_MIME[extOf(this.name)] || '';
  }
  url() { return this.base + '/' + this.rel.split('/').map(encodeURIComponent).join('/'); }
  async _get(range) {
    const r = await fetch(this.url(), range ? { headers: { Range: range } } : {});
    if (r.status === 416) return null;
    if (!r.ok && r.status !== 206) throw new Error('Could not read ' + this.name);
    return r;
  }
  async text() { return (await this._get()).text(); }
  async arrayBuffer() { return (await this._get()).arrayBuffer(); }
  slice(a, b) {
    const self = this;
    return { arrayBuffer: async () => { if (a >= self.size || b <= a) return new ArrayBuffer(0); const r = await self._get('bytes=' + a + '-' + (b - 1)); return r ? r.arrayBuffer() : new ArrayBuffer(0); } };
  }
}
async function openDesk(dir) {
  S.handle = null; S.drive = null; S.source = 'local'; S.desk = { path: dir }; GD.dead = false; hideReconnect();
  setScanning(true, 'Reading folder…');
  try {
    const info = await DESK.info();
    if (!info || !info.fileBase) throw new Error('The desktop app is not ready');
    const r = await DESK.openFolder(dir);
    if (!r || !r.ok) throw new Error((r && r.message) || 'Could not open the folder');
    const entries = r.entries.map((e) => ({ path: e.p, name: e.p.slice(e.p.lastIndexOf('/') + 1), file: new DeskFile(info.fileBase, e) }));
    lsSet(srcKey(), JSON.stringify({ type: 'desk', path: dir, name: r.name }));
    await loadVault(entries, r.name, 'd:' + dir);
  } catch (e) {
    console.error(e);
    setScanning(false);
    renderList();
    warn(e.message || 'Could not open the folder');
    if (isLocked()) openSourceDialog(true);
    throw e;
  }
}

async function pickLocal() {
  if (DESK) {
    const r = await DESK.pickFolder();
    if (!r || !r.path) return 'cancel';
    try { await openDesk(r.path); return 'ok'; } catch (e) { return 'cancel'; }
  }
  if (window.showDirectoryPicker) {
    try {
      const h = await window.showDirectoryPicker({ mode: 'read' });
      await idb.set('handle', h);
      S.saved = h;
      await openHandle(h);
      return 'ok';
    } catch (e) {
      if (e && e.name !== 'AbortError') { console.error(e); warn('Could not open the folder'); }
      return 'cancel';
    }
  }
  $('#fallback').click();
  return 'pending';
}

async function openHandle(h) {
  S.handle = h; S.desk = null;
  S.source = 'local'; S.drive = null; GD.dead = false; hideReconnect();
  lsSet(srcKey(), '{"type":"local"}');
  setScanning(true, 'Reading folder…');
  try {
    const entries = [];
    await walk(h, '', entries);
    const files = [];
    for (let i = 0; i < entries.length; i += 24) {
      const chunk = entries.slice(i, i + 24);
      await Promise.all(chunk.map(async (e) => {
        try { e.file = await e.handle.getFile(); files.push(e); } catch (err) { /* skip unreadable */ }
      }));
      setScanning(true, 'Reading folder… ' + files.length);
    }
    await loadVault(files, h.name);
  } catch (e) {
    console.error(e);
    warn('Error reading the folder');
    setScanning(false);
    if (isLocked()) openSourceDialog(true);
  }
}

async function loadVault(entries, name, key) {
  entries.sort((a, b) => natural.compare(a.path, b.path));
  const prevSelected = S.selected ? S.selected.path : null;
  const prevNowPath = S.now ? S.now.path : null;
  S.name = name;
  S.metaKey = key || name;
  const stored = await idb.get('meta:' + S.metaKey);
  S.meta = Object.assign({ favs: {}, notes: {}, dates: {}, history: [], last: '' }, stored || {});
  if (!Array.isArray(S.meta.history)) S.meta.history = [];
  if (!S.meta.dates) S.meta.dates = {};
  loadQ.length = 0;
  buildBase(entries);
  classifyAll();
  if (prevNowPath) {
    const again = S.byPath.get(prevNowPath);
    if (again) { S.now = again; S.queue = S.queue.map((q) => S.byPath.get(q.path) || q); }
  }
  S.selected = (prevSelected && S.byPath.get(prevSelected)) || null; /* a fresh start shows an empty details panel */
  setStatus('Sorting your library…');
  S.dinfo = null;
  if (S.source === 'drive') {
    S.dinfo = (await idb.get('dinfo:' + S.metaKey)) || {};
    if (!S.dinfo.tags) S.dinfo.tags = {};
    if (!S.dinfo.meta) S.dinfo.meta = {};
    if (S.dinfo.v !== 2) { S.dinfo.meta = {}; S.dinfo.v = 2; }
    S.base.forEach((it) => {
      const f = it.file, m = f && f.remote && S.dinfo.meta[f.id];
      if (m && m.mod === f.lastModified && (it.kind === 'audio' || it.kind === 'video') && m.dur > 0) {
        it.dur = m.dur; if (m.vw) { it.vw = m.vw; it.vh = m.vh; } if (m.thumb) it.thumb = m.thumb; it.metaState = 2;
      }
    });
  }
  S.vault = true;
  $('#folderName').textContent = name;
  S.base.forEach((it) => { if (it.kind === 'audio' || it.kind === 'video') queueMeta(it); });
  setStatus('Loading covers and track info…');
  /* keep the preloader until covers and tags are in, so the page doesn't redraw after it opens */
  const drv = S.source === 'drive';
  const ready = Promise.all([preloadCovers(), loadAllTags(), drv ? waitMeta(30000) : null]).catch(() => {});
  await Promise.race([ready, new Promise((r) => setTimeout(r, drv ? 32000 : 12000))]);
  renderAll();
  closeDialog();
  document.body.classList.remove('locked');
  setScanning(false);
  loadAllText();
}

const PHONE = window.matchMedia('(max-width:700px)');
const isLocked = () => document.body.classList.contains('locked');
/* ---- preloader: logo, a thin bar and a changing line of text.
   The lines name what the console is preparing (they go in order, no dots, no counters). */
const LD_TEXTS = [
  'Reading your library', 'Loading song metadata', 'Preparing album covers', 'Collecting lyrics', 'Sorting demos',
  'Building the discography', 'Checking track durations', 'Organizing albums by date', 'Gathering videos and docs', 'Setting up search',
  'Preparing the player', 'Arranging your Home page'
];
const LD = { on: false, long: false, p: 0, t0: 0, iv: 0, rot: 0, i: 0, order: [], sticky: '', hideT: 0 };
function ldFill(w, instant) {
  const f = $('#ldFill');
  if (!f) return;
  if (instant) { f.style.transition = 'none'; f.style.width = w + '%'; void f.offsetWidth; f.style.transition = ''; } else f.style.width = w + '%';
}
function ldShowText() {
  const m = $('#loaderMsg');
  if (!m) return;
  m.classList.remove('show');
  setTimeout(() => {
    if (!LD.on) return;
    m.textContent = LD.sticky || LD.order[LD.i++ % LD.order.length];
    m.classList.add('show');
  }, 400);
}
function ldStart(long) {
  if (LD.hideT) LD.on = false; /* it was just finishing: start over */
  clearTimeout(LD.hideT); LD.hideT = 0;
  if (long && !LD.long) {
    LD.long = true;
    LD.order = LD_TEXTS.slice(); LD.i = 0;
    if (LD.on) { clearInterval(LD.rot); ldShowText(); LD.rot = setInterval(ldShowText, 2900); }
  }
  if (LD.on) return;
  LD.on = true; LD.p = 0; LD.t0 = performance.now();
  ldFill(0, true);
  clearInterval(LD.iv);
  LD.iv = setInterval(() => {
    const dt = performance.now() - LD.t0;
    LD.p = Math.max(LD.p, 94 * (1 - Math.exp(-dt / (LD.long ? 7000 : 800))));
    ldFill(LD.p.toFixed(1));
  }, 140);
  if (LD.long) { ldShowText(); clearInterval(LD.rot); LD.rot = setInterval(ldShowText, 2900); }
}
function ldFinish(done) {
  clearInterval(LD.iv); clearInterval(LD.rot);
  ldFill(100);
  LD.hideT = setTimeout(() => {
    LD.hideT = 0; LD.on = false; LD.long = false; LD.sticky = '';
    const m = $('#loaderMsg'); if (m) { m.classList.remove('show'); m.textContent = ''; }
    done();
  }, 420);
}
/* only a message that needs the person (e.g. "finish signing in in the browser") is shown for real */
function setStatus(msg, sticky) {
  if (!sticky) return;
  LD.sticky = msg || '';
  if (LD.on) ldShowText();
}
function setScanning(on, msg) {
  const was = S.scanning;
  S.scanning = on;
  const l = $('#loader');
  if (on) {
    ldStart(!!msg || LD.long);
    if (l) l.classList.add('on');
    return;
  }
  const finish = () => {
    if (l) l.classList.remove('on');
    if (!isLocked() && (was || !S.introShown)) { S.introShown = true; requestAnimationFrame(runIntro); }
  };
  const shown = l && l.classList.contains('on');
  if (shown && !LD.hideT) ldFinish(finish);
  else if (!shown) finish();
}
/* gentle top-to-bottom fade-in: everything on entering the site, only the list area when switching sections */
/* the whole list fades in as one smooth sweep: total spread ~0.22s however many rows there are */
function stagger(nodes) {
  const arr = [...nodes];
  const cap = Math.max(1, Math.min(arr.length - 1, 14));
  arr.forEach((n, i) => n.style.setProperty('--d', (Math.min(i, cap) / cap * 0.22).toFixed(3) + 's'));
}
function runIntro() {
  const app = $('#app');
  if (!app) return;
  stagger($('#nav').children);
  const list = $('#list');
  stagger(list.querySelector(':scope > .home') ? list.querySelector(':scope > .home').children : list.children);
  app.classList.remove('intro'); void app.offsetWidth; app.classList.add('intro');
  clearTimeout(runIntro.t);
  runIntro.t = setTimeout(() => app.classList.remove('intro'), 1800);
}
function runSwap() {
  const list = $('#list');
  if (!list) return;
  const home = list.querySelector(':scope > .home');
  stagger(home ? home.children : list.children);
  list.classList.remove('swap'); void list.offsetWidth; list.classList.add('swap');
  clearTimeout(runSwap.t);
  runSwap.t = setTimeout(() => list.classList.remove('swap'), 800);
}

async function refresh() {
  if (!S.vault) return;
  if (S.source === 'drive' && S.drive) {
    try { await openDrive(S.drive.id, true, false, true); toast('File list refreshed'); } catch (e) { /* already reported */ }
    return;
  }
  if (S.desk && DESK) { try { await openDesk(S.desk.path); toast('File list refreshed'); } catch (e) { /* already reported */ } return; }
  if (S.handle) {
    try {
      const p = await S.handle.requestPermission({ mode: 'read' });
      if (p !== 'granted') { warn('No access to the folder'); return; }
    } catch (e) { /* ignore */ }
    await openHandle(S.handle);
    toast('File list refreshed');
  } else {
    warn('Open the folder again to refresh');
  }
}

/* ================= background metadata ================= */
const loadQ = [];
let loading = 0;
function queueMeta(it) {
  if (it.metaState) return;
  it.metaState = 1;
  loadQ.push(it);
  pumpMeta();
}
/* first visit: wait until durations (and video stills) are read, so playing starts with full info */
function waitMeta(cap) {
  return new Promise((res) => {
    const t0 = Date.now();
    const total = S.base.filter((i) => (i.kind === 'audio' || i.kind === 'video') && i.metaState === 1).length;
    const tick = () => {
      const pend = S.base.filter((i) => (i.kind === 'audio' || i.kind === 'video') && i.metaState === 1).length;
      if (!pend || Date.now() - t0 > cap) { res(); return; }
      setStatus('Reading track info… ' + (total - pend) + ' / ' + total);
      setTimeout(tick, 250);
    };
    tick();
  });
}
/* ---- on-device cache for Drive: durations, video stills, tags ---- */
function dinfoSave() {
  clearTimeout(dinfoSave.t);
  dinfoSave.t = setTimeout(() => { if (S.dinfo && S.source === 'drive') idb.set('dinfo:' + S.metaKey, S.dinfo); }, 1500);
}
function cacheMeta(it) {
  if (!S.dinfo || !it.file || !it.file.remote) return;
  S.dinfo.meta[it.file.id] = { mod: it.file.lastModified, dur: it.dur, vw: it.vw || 0, vh: it.vh || 0, thumb: it.thumb || '' };
  dinfoSave();
}
/* cut off pure-black bars that are part of the video picture, and scale to a small still */
function cropBars(cv, g) {
  const w = cv.width, h = cv.height;
  const d = g.getImageData(0, 0, w, h).data;
  const dark = (x, y) => { const i = (y * w + x) * 4; return d[i] + d[i + 1] + d[i + 2] < 30; };
  const rowDark = (y) => { for (let x = 0; x < w; x += 3) if (!dark(x, y)) return false; return true; };
  const colDark = (x) => { for (let y = 0; y < h; y += 3) if (!dark(x, y)) return false; return true; };
  let t = 0, b = h - 1, l = 0, r = w - 1;
  while (t < b && rowDark(t)) t++;
  while (b > t && rowDark(b)) b--;
  while (l < r && colDark(l)) l++;
  while (r > l && colDark(r)) r--;
  let cw = r - l + 1, ch = b - t + 1;
  if (cw < w * 0.3 || ch < h * 0.3 || (cw > w * 0.97 && ch > h * 0.97)) { l = 0; t = 0; cw = w; ch = h; }
  const out = document.createElement('canvas');
  const k = Math.min(1, 240 / cw);
  out.width = Math.max(1, Math.round(cw * k)); out.height = Math.max(1, Math.round(ch * k));
  out.getContext('2d').drawImage(cv, l, t, cw, ch, 0, 0, out.width, out.height);
  return out;
}
function pumpMeta() {
  while (loading < (S.source === 'drive' ? 8 : 4) && loadQ.length) {
    const it = loadQ.shift();
    loading++;
    const el = document.createElement(it.kind === 'video' ? 'video' : 'audio');
    el.preload = it.kind === 'video' ? 'auto' : 'metadata';
    const url = fileUrl(it.file);
    let finished = false;
    const done = (ok) => {
      if (finished) return;
      finished = true;
      if (ok) { it.dur = el.duration; if (it.kind === 'video') { it.vw = el.videoWidth; it.vh = el.videoHeight; } it.metaState = 2; cacheMeta(it); }
      else it.metaState = 3;
      freeUrl(url);
      el.removeAttribute('src');
      try { el.load(); } catch (e) { /* release the media resource */ }
      loading--;
      onMeta(it);
      pumpMeta();
    };
    el.onloadedmetadata = () => {
      if (!(isFinite(el.duration) && el.duration > 0)) { done(false); return; }
      if (it.kind === 'video' && !it.thumb) {
        /* grab a still frame for the list preview */
        el.muted = true;
        try { el.currentTime = el.duration * 0.5; } catch (e) { done(true); }
      } else done(true);
    };
    el.onseeked = () => {
      if (finished || it.kind !== 'video') return;
      try {
        const sc = Math.min(1, 480 / (el.videoWidth || 480));
        const cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(el.videoWidth * sc)); cv.height = Math.max(1, Math.round(el.videoHeight * sc));
        const g = cv.getContext('2d', { willReadFrequently: true });
        g.drawImage(el, 0, 0, cv.width, cv.height);
        if (!it._thumbTry) { /* a nearly black frame: try another spot once */
          const px = g.getImageData(0, 0, cv.width, cv.height).data;
          let sum = 0;
          for (let i = 0; i < px.length; i += 16) sum += px[i] + px[i + 1] + px[i + 2];
          if (sum / (px.length / 16) / 3 < 14) { it._thumbTry = 1; el.currentTime = el.duration * 0.3; return; }
        }
        it.thumb = cropBars(cv, g).toDataURL('image/jpeg', 0.72);
      } catch (e) { /* no preview */ }
      done(true);
    };
    el.onerror = () => {
      done(false);
    };
    setTimeout(() => done(false), it.kind === 'video' ? 20000 : 10000);
    el.src = url;
  }
}
function onMeta(it) {
  updateDurUI(it);
  updateLead(it);
  if (it.album) updateDurUI(it.album);
  updateBinds();
  scheduleHome();
}
function updateLead(it) {
  if (!it.thumb) return;
  const lead = $(`#list .row[data-uid="${it.uid}"] .lead`);
  const ico = lead && lead.querySelector('.ico');
  if (!ico) return;
  const img = document.createElement('img');
  img.className = 'lead-cover'; img.alt = ''; img.src = it.thumb;
  ico.replaceWith(img);
  lead.classList.add('cv');
}
function updateDurUI(it) {
  if (it.kind === 'album') return;
  const row = $(`#list .row[data-uid="${it.uid}"] .dur`);
  if (row) row.textContent = durText(it);
}

async function ensureText(it) {
  if (it.text !== null) return it.text;
  if (it.size > 3e6) { it.big = true; it.text = ''; return ''; }
  try { it.text = await it.file.text(); } catch (e) { it.text = ''; }
  it._hay = null;
  return it.text;
}
async function loadAllText() {
  const list = S.base.filter((i) => i.kind === 'text' && i.text === null);
  let idx = 0;
  const worker = async () => { while (idx < list.length) { const it = list[idx++]; await ensureText(it); } };
  await Promise.all([worker(), worker(), worker()]);
  if (S.query || S.section === 'docs') renderList(); else scheduleHome();
}

/* ================= rendering: nav / head / list ================= */
function renderNav() {
  const counts = {};
  S.items.forEach((i) => { if (visibleItem(i)) counts[i.section] = (counts[i.section] || 0) + 1; });
  const total = S.items.filter(visibleItem).length;
  Object.keys(SECRET).forEach((k) => { if (S.secret[k]) counts[k] = S.items.filter((i) => !i.hidden && !groupHidden(i) && i.section === k && i.secret === k).length; });
  const num = (id) => (id === 'all' ? total : (counts[id] || 0));
  const btn = (s) => `<button data-sec="${s.id}" class="${S.section === s.id ? 'on' : ''}"><i class="${s.icon.startsWith('fa-brands ') ? s.icon : 'fa-solid ' + s.icon}"></i><span>${s.label}</span><span class="n">${S.vault ? num(s.id) : ''}</span></button>`;
  let html = '';
  if (SHOW_ALL_IN_MENU) html += btn(SEC.all);
  GROUPS.forEach((g) => {
    if (g.id !== 'music') html += `<div class="nav-h">${g.label}</div>`;
    SECTIONS.filter((s) => s.group === g.id && !s.hiddenNav).forEach((s) => { html += btn(s); });
  });
  $('#nav').innerHTML = html;
  /* the phone's bottom bar: Home and the sections, with the same icons */
  const tab = (id, icon, label, brand) => `<button data-sec="${id}" class="${S.section === id ? 'on' : ''}" aria-label="${label}"><i class="${brand ? 'fa-brands' : 'fa-solid'} ${icon}"></i><span>${label}</span></button>`;
  let tb = tab('home', 'fa-pied-piper', 'Home', true);
  GROUPS.forEach((g) => { SECTIONS.filter((s2) => s2.group === g.id && !s2.hiddenNav).forEach((s2) => { tb += tab(s2.id, s2.icon, s2.label); }); });
  $('#tabbar').innerHTML = tb;
}

function renderHead() {
  const s = SEC[S.section];
  const searching = S.section === 'home' && !!S.query.trim();
  const home = S.section === 'home' && !searching;
  $('#title').textContent = searching ? 'Search' : secLabel(s);
  $('#sort').hidden = home;
  applyDetailWidth();
  $$('#sort button').forEach((b) => b.classList.toggle('on', b.dataset.sort === S.sort));
}

function welcomeHtml() {
  const savedName = S.source === 'drive' && S.drive ? S.drive.name + ' (Drive)' : (S.saved ? S.saved.name : '');
  const cont = savedName ? `<button class="ghost" data-act="continue"><i class="fa-solid fa-clock-rotate-left"></i>Continue: ${esc(savedName)}</button>` : '';
  return `<div class="welcome">
    <div class="w-ico"><i class="fa-solid fa-folder-open"></i></div>
    <h2>Open Your Folder</h2>
    <p>Open a folder from this computer or from Google Drive. Your files stay in your folder or on your Drive</p>
    <div class="btns"><button class="primary" data-act="open"><i class="fa-solid fa-folder-open"></i>Choose Folder</button>${cont}</div>
    <p class="hint">${savedName ? 'Click anywhere to reopen your last folder. ' : ''}Your files can come from this computer or from Google Drive</p>
  </div>`;
}

/* a tiny picture of the first lines of a document; documents that cannot be read as text get a page icon */
function docPreviewHtml(it) {
  const t = it.kind === 'text' && !it.big && it.text ? it.text.replace(/\r/g, '').split('\n').map((l) => l.replace(/^\s*(#{1,6}|[-*>]+)\s*/, '').trim()).filter(Boolean).slice(0, 14).map((l) => l.slice(0, 40)).join('\n') : '';
  return t ? `<span class="lead-cover doc-prev"><span>${esc(t)}</span></span>` : `<span class="lead-cover doc-prev blank"><i class="fa-regular fa-file-lines"></i></span>`;
}
function rowHtml(it) {
  const playable = isPlayable(it);
  const fav = !!S.meta.favs[it.path];
  let sub = kindLabel(it);
  const bpm = it.kind === 'audio' ? bpmOf(it) : '';
  if (bpm) sub += ' · ' + bpm + ' BPM';
  const gc = (it.section === 'demo' || it.section === 'lyrics') && it.albumDir && S.gcov && S.gcov.get(it.albumDir);
  const lc = it.section === 'lyrics' && it.link && it.link.cover;
  const cov = it.kind === 'album' && it.cover ? coverUrl(it.cover) : (gc ? coverUrl(gc) : (lc ? coverUrl(lc) : (it.thumb || '')));
  const docPrev = it.section === 'docs' && !cov; /* documents: a square preview of the text, the size of a cover */
  const right = it.kind === 'album' ? it.tracks.length + ' Songs' : durText(it);
  return `<div class="row" data-uid="${it.uid}">
    ${`<div class="lead ${cov || docPrev ? 'cv' : ''}">
      ${docPrev ? docPreviewHtml(it) : cov ? `<img class="lead-cover" alt="" decoding="sync" src="${cov}">` : `<span class="ico ${playable ? 'has' : ''}"><i class="fa-solid ${iconOf(it)}"></i></span>`}
      ${playable ? '<button class="rowplay" data-act="play" aria-label="Play"><i class="fa-solid fa-play"></i></button>' : ''}
    </div>`}
    <button class="main-btn" data-act="select"><span class="t"><b>${esc(it.title)}</b><small>${esc(sub)}</small></span><span class="dur">${esc(right)}</span></button>
    <button class="star ${fav ? 'on' : ''}" data-act="fav" aria-label="Favorite"><i class="${fav ? 'fa-solid' : 'fa-regular'} fa-star"></i></button>
  </div>`;
}
const groupsHtml = (groups) => groups.map((g) => (g.name ? `<div class="grp-h"><span>${esc(g.name)}</span></div>` : '<div class="grp-none"></div>') + g.items.map(rowHtml).join('')).join('');

/* ---- home screen ---- */
let homeTimer;
function scheduleHome() {
  if (S.section !== 'home' || S.query.trim() || !S.vault) return;
  clearTimeout(homeTimer);
  homeTimer = setTimeout(() => { if (S.section === 'home' && !S.query.trim()) renderList(); }, 400);
}
const HOME_RANK = new Map();
const homeRank = (al) => { const k = al.title; if (!HOME_RANK.has(k)) HOME_RANK.set(k, Math.random()); return HOME_RANK.get(k); };
function homeHtml() {
  const albums = sortItems(S.albums.filter(visibleItem)); /* the same order as the Discography list */
  const coverOf = (al) => (al.cover ? `<img alt="" decoding="sync" src="${coverUrl(al.cover)}">` : '<i class="fa-solid fa-compact-disc"></i>');
  const grid = albums.slice(0, 12).map((al) => `<button class="alb" data-open="${al.uid}"><span class="cv">${coverOf(al)}</span><b>${esc(al.title)}</b><small>${esc(kindLabel(al))}</small></button>`).join('');
  const rows = Math.min(3, Math.ceil(Math.min(albums.length, 12) / 4));
  return `<div class="home">
    <section class="hsec home-main">
      <div class="hsec-h"><span>Discography</span></div>
      ${albums.length ? `<div class="alb-grid" data-rows="${rows}">${grid}</div>` : ''}
    </section>
  </div>`;
}

/* logo text stretches from the menu icon edge to the file-count edge */
const BRAND_MAX = 14; /* largest logo font size in px */
function fitBrand() {
  const t = $('.brand-t'), nav = $('#nav');
  if (!t || !nav) return; /* the logo is an icon only now */
  const b = nav.querySelector('button');
  const cs = b ? getComputedStyle(b) : null;
  const target = (nav.clientWidth - (cs ? parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) : 24)) * 0.8; /* a bit narrower than the menu */
  if (target <= 0) return;
  t.style.fontSize = '20px';
  const w = t.getBoundingClientRect().width;
  if (w > 0) t.style.fontSize = Math.min(BRAND_MAX, (20 * target) / w).toFixed(2) + 'px';
}
window.addEventListener('resize', fitBrand);
if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitBrand);

/* Recent: rows of equal height, as many as fit exactly into the height of the three album rows */
const REC_ROW = 68; /* same row pitch as the Discography list: 64px row + 4px gap */
const REC_GAP = 4;
function fitRecent() {
  const rec = $('.rec'), g = $('.alb-grid'), home = $('.home'), list = $('#list');
  if (home) { home.style.height = ''; home.style.minHeight = ''; }
  if (!rec || !g) return;
  if (!g.offsetHeight) return;
  const h = Math.floor(g.getBoundingClientRect().bottom - rec.getBoundingClientRect().top); /* Recent ends exactly where the albums end */
  if (h < REC_ROW) return;
  rec.style.height = h + 'px';
  const rows = [...rec.children];
  const n = Math.max(1, Math.floor((h + REC_GAP) / REC_ROW));
  /* the gap stays 4px; the rows grow a little (64px and up) so the last one ends exactly at the bottom */
  const rh = rows.length >= n ? (h - (n - 1) * REC_GAP) / n : REC_ROW - REC_GAP;
  rows.forEach((r, i) => { r.style.display = i < n ? '' : 'none'; r.style.flex = 'none'; r.style.height = rh + 'px'; });
}
if (window.ResizeObserver) new ResizeObserver(() => fitRecent()).observe($('#list'));

function renderList() {
  const el = $('#list');
  const st = el.scrollTop;
  if (!S.vault) { el._home = null; el.innerHTML = welcomeHtml(); $('#count').textContent = ''; return; }
  const totalFiles = S.items.filter(visibleItem).length;
  const searching = !!S.query.trim();
  el.classList.toggle('is-home', S.section === 'home' && !searching);
  if (S.section === 'home' && !searching) {
    $('#count').textContent = '';
    const hh = homeHtml();
    if (el._home === hh && el.querySelector(':scope > .home')) { refreshRowStates(); markSelectedRow(); return; } /* nothing changed: no redraw, no flicker */
    el._home = hh;
    el.innerHTML = hh;
    fitRecent();
    requestAnimationFrame(fitRecent); setTimeout(fitRecent, 400);
    el.scrollTop = st;
    refreshRowStates();
    markSelectedRow();
    return;
  }
  el._home = null;
  const L = layout();
  const flat = visible();
  $('#count').textContent = flat.length + '/' + totalFiles;
  if (!flat.length) {
    el.innerHTML = '';
    return;
  }
  if (L.cols) {
    const col = (c) => `<div class="col"><div class="col-h"><span>${c.title}</span><span>${c.groups.reduce((n, g) => n + g.items.length, 0)}</span></div>${groupsHtml(c.groups)}</div>`;
    const cs = L.cols.filter((c) => c.groups.some((g) => g.items.length)); /* a column with nothing in it is not shown */
    el.innerHTML = `<div class="split${cs.length === 1 ? ' one' : ''}">${cs.map(col).join('')}</div>`;
  } else el.innerHTML = groupsHtml(L.groups);
  el.scrollTop = st;
  refreshRowStates();
  markSelectedRow();
}

/* a click on empty space (not on an item, not in the details panel) empties the details panel and clears the active row */
document.addEventListener('click', (e) => {
  if (!S.selected || window.matchMedia('(max-width:1000px)').matches) return;
  const t = e.target;
  if (!t.closest || !t.closest('.main,.side')) return;
  if (t.closest('.player,.top,button,a,input,textarea,label,.row,.alb,.rrow,.mini,[data-pick],[data-open],[data-go],[data-act],.seg,.sortbar,#ctx')) return;
  S.selected = null;
  memoSel(null);
  markSelectedRow();
  renderDetail();
});

function markSelectedRow() {
  $$('#list .row').forEach((r) => r.classList.toggle('sel', !!S.selected && +r.dataset.uid === S.selected.uid));
}

function isPlaying(it) {
  if (it.kind === 'video') return !!(videoEl && S.videoItem === it && !videoEl.paused);
  return !audio.paused;
}
function isNow(it) {
  if (it.kind === 'album') return !!(S.now && S.now.album === it);
  if (it.kind === 'video') return isPlaying(it);
  return S.now === it;
}
function refreshRowStates() {
  $$('#list .row').forEach((r) => {
    const it = S.byUid.get(+r.dataset.uid);
    if (!it) return;
    const now = isNow(it);
    const playing = now && isPlaying(it);
    r.classList.toggle('now', now);
    r.classList.toggle('playing', playing);
    const ic = r.querySelector('.rowplay i');
    if (ic) ic.className = 'fa-solid ' + (playing ? 'fa-pause' : 'fa-play');
  });
}

function renderAll() {
  renderNav();
  renderHead();
  renderList();
  renderDetail();
  renderPlayer();
}

/* every section also remembers how far its list was scrolled */
const skey = () => S.section + ':' + (S.secret[S.section] || '');
function go(sec, keepQuery, secretOk, fresh) {
  if (S.vault && !S.query.trim()) { (S.scrollMemo = S.scrollMemo || {})[skey()] = $('#list').scrollTop; }
  S.section = sec;
  S.groupFilter = null;
  setMenuOpen(false);
  if (!secretOk) S.secret = {}; /* the second variants (Early Demos, Unreleased Discography) open only from the context menu */
  S.selected = null;
  restoreSel();
  renderDetail();
  if (!keepQuery) { S.query = ''; $('#search').value = ''; }
  renderNav(); renderHead(); renderList();
  const sy = (!fresh && !S.query.trim() && S.scrollMemo && S.scrollMemo[skey()]) || 0;
  $('#list').scrollTop = sy;
  if (sy) requestAnimationFrame(() => { $('#list').scrollTop = sy; });
  /* the soft fade-in plays only the first time a section is opened; coming back shows it as it was */
  const vk = skey();
  if (!S.visited.has(vk)) { S.visited.add(vk); runSwap(); }
}

/* ================= selection ================= */
function addHistory(it) {
  if (!it) return;
  const h = S.meta.history.filter((p) => p !== it.path);
  h.unshift(it.path);
  S.meta.history = h.slice(0, 20);
  saveMeta();
}
/* every section remembers its last selected item while you walk through the menu (not the second variants) */
function memoSel(it) {
  if (S.section === 'home' || S.secret[S.section]) return;
  if (it) S.memo[S.section] = it.path; else delete S.memo[S.section];
}
function restoreSel() {
  if (S.section === 'home' || S.secret[S.section] || !S.vault) return;
  const p = S.memo[S.section];
  const it = p ? S.byPath.get(p) : null;
  if (it && visible().includes(it)) S.selected = it; else delete S.memo[S.section];
}
function selectItem(it, opts) {
  S.selected = it;
  memoSel(it);
  addHistory(it);
  markSelectedRow();
  renderDetail(opts || {});
  if (window.matchMedia('(max-width:1000px)').matches) setDetailOpen(true);
}

/* the playing item gets selected (and its details open) when it is in the list you are looking at */
function selectPlaying(it) {
  const t = (it && it.album) || it;
  if (!t || S.selected === t || !visible().includes(t)) return;
  selectItem(t);
}
function rowPlay(it) {
  if (it.kind === 'video') {
    if (S.selected === it && videoEl) toggleVideo();
    else selectItem(it, { autoplay: true });
    return;
  }
  if (it.kind === 'album') {
    if (!it.tracks.length) return;
    if (isNow(it)) toggleAudio();
    else playAudioItem(it.tracks[0], it.tracks);
    selectPlaying(it);
    return;
  }
  if (S.now === it) toggleAudio();
  else playAudioItem(it, queueFor(it));
  selectPlaying(it);
}
function queueFor(it) {
  if (it.album) return it.album.tracks;
  const q = visible().filter((x) => x.kind === 'audio');
  return q.includes(it) ? q : [it];
}

/* ================= audio engine ================= */
const audio = new Audio();
audio.preload = 'auto';
let audioUrl = null;
let pendingSeek = null;
let seeking = false;

/* the slider has 20 steps; the loudness follows a curve, so each step is easy to hear */
const VOL_STEPS = 20, VOL_STEP = 100 / VOL_STEPS;
function applyVolume() {
  audio.volume = S.muted ? 0 : Math.pow(S.vol / 100, 2);
}
function applyVideoVolume() {
  if (videoEl) videoEl.volume = S.vmuted ? 0 : S.vvol / 100;
  const v = $('#vvol');
  if (v) { v.value = S.vvol; setFill(v); }
  const ic = $('#vbox [data-act="vmute"] i');
  if (ic) ic.className = 'lu ' + (S.vmuted || S.vvol === 0 ? 'lu-volume-x' : S.vvol < 40 ? 'lu-volume-1' : 'lu-volume-2');
}

function playAudioItem(it, queue, startAt) {
  addHistory(it);
  if (videoEl && !videoEl.paused) videoEl.pause();
  S.now = it; S.idle = false;
  lsSet('console-last:' + (S.user ? S.user.id : ''), it.path);
  S.queue = queue && queue.includes(it) ? queue : [it];
  freeUrl(audioUrl);
  audioUrl = fileUrl(it.file);
  pendingSeek = startAt || null;
  audio.src = audioUrl;
  applyVolume();
  audio.play().catch((err) => { if (err && err.name !== 'AbortError') warn('Could not play: ' + it.name); });
  renderPlayer();
  onPlayState();
}
function toggleAudio() {
  if (!S.now) return;
  if (S.idle) { playAudioItem(S.now, S.queue); return; }
  if (audio.paused) audio.play().catch(() => {}); else audio.pause();
}
function step(dir, auto) {
  if (!S.now) return;
  if (dir < 0 && audio.currentTime > 3) { audio.currentTime = 0; return; }
  const i = S.queue.indexOf(S.now);
  const next = S.queue[i + dir];
  if (next) { playAudioItem(next, S.queue); if (!auto) selectPlaying(next); }
  else if (auto) { audio.pause(); audio.currentTime = 0; updateTimeUI(); }
  else if (dir < 0) audio.currentTime = 0;
}
function onPlayState() {
  const playing = !audio.paused;
  const btn = $('#pplay');
  btn.classList.toggle('playing', playing);
  btn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
  $('i', btn).className = 'lu ' + (playing ? 'lu-pause' : 'lu-play');
  refreshRowStates();
  updateDetailPlayState();
}
audio.addEventListener('play', onPlayState);
audio.addEventListener('pause', onPlayState);
audio.addEventListener('ended', () => step(1, true));
audio.addEventListener('timeupdate', updateTimeUI);
audio.addEventListener('loadedmetadata', () => {
  if (S.now && (!S.now.dur || !isFinite(S.now.dur))) { S.now.dur = audio.duration; S.now.metaState = 2; updateDurUI(S.now); updateBinds(); }
  if (pendingSeek !== null) { audio.currentTime = pendingSeek; pendingSeek = null; }
  updateTimeUI();
});
audio.addEventListener('error', () => { if (S.now && audio.src) warn('Could not play: ' + S.now.name); });

function setFill(r) {
  const max = Number(r.max) || 0;
  r.style.setProperty('--p', (max > 0 ? (Number(r.value) / max) * 100 : 0) + '%');
}

/* the player is always there: the last played track, or the first track of the first album by date; no discography - no player */
function idleTrack() {
  const last = lsGet('console-last:' + (S.user ? S.user.id : ''), '');
  const t = last && S.base.find((x) => x.path === last && x.kind === 'audio' && x.file);
  if (t) return t;
  const albums = S.items.filter((i) => i.kind === 'album' && !i.hidden && !i.secret && i.tracks && i.tracks.length);
  albums.sort((a, b) => dateTs(getDate(a)) - dateTs(getDate(b)) || natural.compare(a.title, b.title));
  return albums.length ? albums[0].tracks[0] : null;
}
function renderPlayer() {
  const p = $('#player');
  if (!S.now && S.vault) {
    const t = idleTrack();
    if (t) { S.now = t; S.queue = t.album ? t.album.tracks : [t]; S.idle = true; }
  }
  const it = S.now;
  if (!it) { p.hidden = true; return; }
  p.hidden = false;
  $('#ptitle').textContent = it.title;
  const sub = $('#psub');
  sub.textContent = it.album ? it.album.title : kindLabel(it);
  sub.classList.toggle('link', !!it.album);
  const qi = S.queue.indexOf(it);
  $('#pprev').disabled = qi <= 0;
  $('#pnext').disabled = qi < 0 || qi >= S.queue.length - 1;
  const cov = $('#pcover');
  const cover = (it.album && it.album.cover) || (it.section === 'demo' && it.albumDir && S.gcov && S.gcov.get(it.albumDir)) || null;
  if (cover) cov.innerHTML = `<img alt="" decoding="sync" src="${coverUrl(cover)}">`;
  else cov.innerHTML = `<i class="lu ${it.album ? 'lu-disc-3' : ({ 'fa-microphone': 'lu-mic', 'fa-film': 'lu-film', 'fa-file': 'lu-file' }[iconOf(it)] || 'lu-music')}"></i>`;
  updateTimeUI();
  const vol = $('#pvol'); vol.value = S.vol / VOL_STEP; setFill(vol);
  fitPlayer();
}
/* the time line gets everything that is left; parts of the player drop out one by one only when it would get shorter than SEEK_MIN */
const SEEK_MIN = 110;
function fitPlayer() {
  const p = $('#player');
  if (!p || p.hidden) return;
  if (PHONE.matches) { for (let i = 1; i <= 7; i++) p.classList.remove('lv' + i); return; } /* on a phone the player has its own layout */
  for (let i = 1; i <= 7; i++) p.classList.remove('lv' + i);
  const bar = $('#pseek'), left = $('.p-left');
  left.style.maxWidth = '';
  $('.p-right').style.marginRight = '';
  const w = () => bar.getBoundingClientRect().width;
  let lv = 0;
  const add = () => { lv++; p.classList.add('lv' + lv); };
  while (lv < 2 && w() < SEEK_MIN) add(); /* current time, then total time */
  if (w() < SEEK_MIN) { /* the title block gives up exactly as much as the line needs (down to 150px) */
    lv = 3; p.classList.add('lv3');
    left.style.maxWidth = Math.max(150, left.getBoundingClientRect().width - (SEEK_MIN - w())) + 'px';
  }
  while (lv < 7 && w() < SEEK_MIN) add(); /* cover, subtitle, the whole title block, prev/next */
  centerVolume();
}
/* the speaker icon sits exactly between the end of the time line (or its total time) and the right edge of the plate */
function centerVolume() {
  const p = $('#player'), pr = $('.p-right'), ic = $('#pmute i');
  if (!p || p.hidden || !pr || !ic) return;
  pr.style.marginRight = '';
  const tt = $('#ptotal');
  let end;
  if (tt && getComputedStyle(tt).display !== 'none') { const rg = document.createRange(); rg.selectNodeContents(tt); end = rg.getBoundingClientRect().right; } /* where the digits really end */
  else end = $('#pseek').getBoundingClientRect().right;
  const g = ic.getBoundingClientRect(), pl = p.getBoundingClientRect();
  if (!g.width) return;
  const leftGap = g.left - end, rightGap = pl.right - 1 - g.right;
  pr.style.marginRight = Math.round(leftGap - rightGap) + 'px';
}
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => fitPlayer());
window.addEventListener('load', () => fitPlayer());
if (window.ResizeObserver) new ResizeObserver(() => fitPlayer()).observe($('#player'));
function openAlbum(al) {
  if (!al) return;
  const sec = al.section;
  if (S.section !== sec || !!S.secret[sec] !== !!al.secret) {
    S.secret = {}; if (al.secret) S.secret[sec] = true;
    go(sec, false, true);
  }
  selectItem(al);
  const r = document.querySelector('#list .row[data-uid="' + al.uid + '"]');
  if (r) r.scrollIntoView({ block: 'nearest' });
}
$('#psub').addEventListener('click', () => { if (S.now && S.now.album) openAlbum(S.now.album); });

function updateTimeUI() {
  const it = S.now;
  if (it) {
    const d = isFinite(audio.duration) && audio.duration ? audio.duration : (it.dur || 0);
    const c = audio.currentTime || 0;
    $('#pcur').textContent = fmt(c);
    const tot = fmt(d); if ($('#ptotal').textContent !== tot) { $('#ptotal').textContent = tot; centerVolume(); }
    const seek = $('#pseek');
    seek.max = d || 0;
    if (!seeking) { seek.value = c; }
    setFill(seek);
  }
  updateDetailTime();
  drawWave();
}

/* ================= waveform ================= */
let ac = null;
let peakChain = Promise.resolve();
function fakePeaks(it) {
  let h = 0;
  for (const c of it.name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const r = () => { h = (h * 1664525 + 1013904223) >>> 0; return h / 4294967296; };
  const out = [];
  let env = 0.5;
  for (let i = 0; i < 160; i++) {
    env += (r() - 0.5) * 0.25;
    env = Math.min(0.95, Math.max(0.25, env));
    out.push(Math.min(1, env * (0.6 + r() * 0.5)));
  }
  return out;
}
function ensurePeaks(it) {
  if (it.peaks) return Promise.resolve();
  peakChain = peakChain.then(async () => {
    if (it.peaks) return;
    if (it.size > 70e6) { it.peaks = fakePeaks(it); return; }
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      const buf = await ac.decodeAudioData(await it.file.arrayBuffer());
      const ch = buf.getChannelData(0);
      const N = 200;
      const stepSz = Math.max(1, Math.floor(ch.length / N));
      const pk = [];
      let mx = 0;
      for (let i = 0; i < N; i++) {
        let m = 0;
        const s = i * stepSz;
        const inc = Math.max(1, Math.ceil(stepSz / 256));
        for (let j = s; j < s + stepSz && j < ch.length; j += inc) { const a = Math.abs(ch[j]); if (a > m) m = a; }
        pk.push(m); if (m > mx) mx = m;
      }
      it.peaks = mx > 0 ? pk.map((v) => Math.max(0.04, v / mx)) : fakePeaks(it);
      if (!it.dur) { it.dur = buf.duration; it.metaState = 2; updateDurUI(it); updateBinds(); }
    } catch (e) { it.peaks = fakePeaks(it); }
  }).then(() => { if (S.selected === it) drawWave(); });
  return peakChain;
}
function drawWave() {
  const c = $('#wave');
  const it = S.selected;
  if (!c || !it || it.kind !== 'audio') return;
  const peaks = it.peaks || (it._fake = it._fake || fakePeaks(it));
  const dpr = window.devicePixelRatio || 1;
  const w = c.clientWidth, h = c.clientHeight;
  if (!w) return;
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
  const g = c.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const bw = 3, gap = 2;
  const n = Math.floor((w + gap) / (bw + gap));
  const dur = isFinite(audio.duration) ? audio.duration : 0;
  const ratio = S.now === it && dur ? audio.currentTime / dur : 0;
  const cs = getComputedStyle(document.documentElement);
  const on = cs.getPropertyValue('--text').trim(), off = cs.getPropertyValue('--baroff').trim();
  for (let i = 0; i < n; i++) {
    const a = Math.floor((i / n) * peaks.length);
    const b = Math.max(a + 1, Math.floor(((i + 1) / n) * peaks.length));
    let m = 0;
    for (let j = a; j < b; j++) m = Math.max(m, peaks[j]);
    const bh = Math.max(3, m * h * 0.92);
    g.fillStyle = i / n < ratio ? on : off;
    const x = i * (bw + gap), y = (h - bh) / 2;
    g.beginPath();
    if (g.roundRect) g.roundRect(x, y, bw, bh, 1.5); else g.rect(x, y, bw, bh);
    g.fill();
  }
}
function seekWave(e) {
  const c = e.target;
  const it = S.selected;
  const r = c.getBoundingClientRect();
  const ratio = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
  if (S.now === it && isFinite(audio.duration) && audio.duration) { audio.currentTime = ratio * audio.duration; updateTimeUI(); }
  else playAudioItem(it, queueFor(it), it.dur ? ratio * it.dur : null);
}

/* ================= video ================= */
let videoEl = null, videoUrl = null, pdfUrl = null;
function toggleVideo() {
  if (!videoEl) return;
  if (videoEl.paused) videoEl.play().catch(() => {}); else videoEl.pause();
}
/* full screen: the box where the browser allows it, the native player on an iPhone (it only knows the video itself) */
function toggleVideoFullscreen() {
  const box = $('#vbox'), v = videoEl;
  if (!box || !v) return;
  const cur = document.fullscreenElement || document.webkitFullscreenElement;
  if (cur) { (document.exitFullscreen || document.webkitExitFullscreen).call(document); return; }
  if (v.webkitDisplayingFullscreen && v.webkitExitFullscreen) { v.webkitExitFullscreen(); return; }
  const req = box.requestFullscreen || box.webkitRequestFullscreen;
  if (req) {
    const r = req.call(box);
    const turn = () => { try { if (screen.orientation && screen.orientation.lock && v.videoWidth > v.videoHeight) screen.orientation.lock('landscape').catch(() => {}); } catch (e) { /* ignore */ } };
    if (r && r.then) r.then(turn).catch(() => { if (v.webkitEnterFullscreen) v.webkitEnterFullscreen(); }); else turn();
  } else if (v.webkitEnterFullscreen) v.webkitEnterFullscreen();
}
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) { try { screen.orientation && screen.orientation.unlock && screen.orientation.unlock(); } catch (e) { /* ignore */ } } });
/* on a touch screen the controls appear on a tap and go away by themselves while the video plays */
const TOUCH = window.matchMedia('(hover:none),(max-width:700px)');
let vuiTimer = 0;
function showVideoUI() {
  const box = $('#vbox'); if (!box) return;
  box.classList.add('ui');
  clearTimeout(vuiTimer);
  const hide = () => {
    const b = $('#vbox'); if (!b) return;
    const seek = $('#vseek');
    if (seek && seek.dataset.drag) { vuiTimer = setTimeout(hide, 1500); return; }
    b.classList.remove('ui');
  };
  if (videoEl && !videoEl.paused) vuiTimer = setTimeout(hide, 2800);
}
function updateVideoState() {
  const box = $('#vbox');
  if (!box || !videoEl) return;
  const playing = !videoEl.paused;
  box.classList.toggle('playing', playing);
  $('.vplay i', box).className = 'lu ' + (playing ? 'lu-pause' : 'lu-play');
  refreshRowStates();
}
function setupVideo(it, autoplay) {
  videoEl = $('#vid');
  if (!videoEl) return;
  videoUrl = fileUrl(it.file);
  videoEl.src = videoUrl;
  S.videoItem = it;
  applyVideoVolume();
  const seek = $('#vseek');
  const box = $('#vbox');
  const applyAspect = () => {
    if (videoEl.videoWidth) {
      it.vw = videoEl.videoWidth; it.vh = videoEl.videoHeight;
      box.style.aspectRatio = it.vw + ' / ' + it.vh;
      box.classList.toggle('tall', it.vh > it.vw);
    }
    if (isFinite(videoEl.duration) && videoEl.duration) { it.dur = videoEl.duration; it.metaState = 2; updateDurUI(it); }
    updateBinds();
  };
  videoEl.addEventListener('loadedmetadata', applyAspect);
  videoEl.addEventListener('play', () => { if (!audio.paused) audio.pause(); updateVideoState(); });
  videoEl.addEventListener('pause', updateVideoState);
  videoEl.addEventListener('ended', updateVideoState);
  videoEl.addEventListener('timeupdate', () => {
    const d = videoEl.duration || 0;
    if (!seek.dataset.drag) { seek.value = d ? (videoEl.currentTime / d) * 1000 : 0; setFill(seek); }
    $('#vtime').textContent = fmt(videoEl.currentTime) + ' / ' + fmt(d);
  });
  videoEl.addEventListener('error', () => warn('Could not play the video. The browser may not support this format.'));
  videoEl.addEventListener('click', () => { if (TOUCH.matches) { const b = $('#vbox'); if (b.classList.contains('ui') && !videoEl.paused) { clearTimeout(vuiTimer); b.classList.remove('ui'); } else showVideoUI(); } else toggleVideo(); });
  box.addEventListener('pointerdown', (e) => { if (TOUCH.matches && e.target.closest('.vbar,.vplay')) showVideoUI(); });
  videoEl.addEventListener('play', showVideoUI);
  seek.addEventListener('pointerdown', () => { seek.dataset.drag = '1'; });
  ['pointerup', 'pointercancel', 'touchend'].forEach((ev) => seek.addEventListener(ev, () => { delete seek.dataset.drag; showVideoUI(); }));
  if (autoplay) { if (!audio.paused) audio.pause(); videoEl.play().catch(() => {}); }
}
function cleanupDetail() {
  if (videoEl) {
    try { videoEl.pause(); } catch (e) { /* ignore */ }
    videoEl.removeAttribute('src');
    try { videoEl.load(); } catch (e) { /* ignore */ }
    videoEl = null;
  }
  if (videoUrl) { freeUrl(videoUrl); videoUrl = null; }
  if (pdfUrl) { URL.revokeObjectURL(pdfUrl); pdfUrl = null; }
  S.videoItem = null;
}

/* ================= text rendering ================= */
function inlineMd(t) {
  return t
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
}
function mdHtml(src) {
  const lines = esc(src).split(/\r?\n/);
  const out = [];
  let list = false, para = [];
  const flushP = () => { if (para.length) { out.push('<p>' + inlineMd(para.join('<br>')) + '</p>'); para = []; } };
  const closeL = () => { if (list) { out.push('</ul>'); list = false; } };
  for (const ln of lines) {
    let m;
    if (/^\s*$/.test(ln)) { flushP(); closeL(); }
    else if ((m = ln.match(/^(#{1,3})\s+(.*)$/))) { flushP(); closeL(); out.push(`<h${m[1].length}>${inlineMd(m[2])}</h${m[1].length}>`); }
    else if (/^-{3,}\s*$/.test(ln)) { flushP(); closeL(); out.push('<hr>'); }
    else if ((m = ln.match(/^\s*[-*]\s+(.*)$/))) { flushP(); if (!list) { out.push('<ul>'); list = true; } out.push('<li>' + inlineMd(m[1]) + '</li>'); }
    else if ((m = ln.match(/^&gt;\s?(.*)$/))) { flushP(); closeL(); out.push('<blockquote>' + inlineMd(m[1]) + '</blockquote>'); }
    else { closeL(); para.push(ln); }
  }
  flushP(); closeL();
  return out.join('');
}
/* A translation is a separate lyrics file beside the original, e.g. "Waves (Rus).txt". */
function lyricTranslationOf(it) {
  if (!it || it.section !== 'lyrics') return null;
  const clean = (s) => String(s || '').replace(/\s*(?:\((?:rus|ru|russian|рус(?:ский)?|translation|перевод)\)|[-_ ]+(?:rus|ru|russian|рус(?:ский)?|translation|перевод))\s*$/i, '').trim();
  const key = normT(clean(it.title));
  return S.items.find((x) => x !== it && x.section === 'lyrics' && x.dir === it.dir &&
    /(?:\(\s*(?:rus|ru|russian|рус)|[-_ ](?:rus|ru|russian|рус)|translation|перевод)/i.test(x.title) &&
    normT(clean(x.title)) === key) || null;
}
const lyricTranslationState = new Map();
if (!document.getElementById('lyr-translation-style')) {
  const style = document.createElement('style'); style.id = 'lyr-translation-style';
  style.textContent = `#reader .lyr-stanza-head{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:25px;margin:0 0 7px}#reader .lyr-stanza-head .lbl{margin:0}#reader .lyr-translate{flex:0 0 auto}`;
  document.head.appendChild(style);
}
function lyricsHtml(src, canTranslate, translated) {
  const blocks = src.replace(/\r/g, '').split(/\n\s*\n/).filter((b) => b.trim());
  return blocks.map((b, index) => {
    const lines = b.split('\n'); let label = '';
    const m = lines[0].match(/^\s*\[(.+?)\]\s*$/);
    if (m) { label = `<span class="lbl">${esc(m[1])}</span>`; lines.shift(); }
    const body = lines.map((l) => esc(l)).join('<br>');
    const heading = index === 0 && canTranslate
      ? `<div class="lyr-stanza-head">${label}<button type="button" class="iconbtn sm lyr-translate${translated ? ' active' : ''}" data-act="toggle-translation" aria-label="${translated ? 'Show original lyrics' : 'Show Russian translation'}" title="${translated ? 'Show original' : 'Show translation'}"><i class="fa-solid fa-language" aria-hidden="true" style="font-family:'Font Awesome 6 Free'!important;font-weight:900!important"></i></button></div>`
      : label;
    return `<div class="stanza">${heading}${body}</div>`;
  }).join('');
}
async function fillReader(it) {
  const r = $('#reader');
  if (!r) return;
  const t = await ensureText(it);
  const r2 = $('#reader');
  if (S.selected !== it || !r2) return;
  if (it.big) { r2.innerHTML = '<p class="muted">This file is too large to preview. Use the button below to open it.</p>'; return; }
  if ((it.section === 'lyrics' || it.section === 'docs') && textDrafts.has(it.path)) { renderTextEditor(r2, it); restoreDetailScroll(it); return; }
  if (!t.trim()) { r2.innerHTML = '<p class="muted">The file is empty.</p>'; return; }
  r2.setAttribute('lang', /[Ѐ-ӿ]/.test(t) ? 'ru' : 'en'); /* lets the browser hyphenate justified text */
  if (it.section === 'lyrics') {
    const translation = lyricTranslationOf(it);
    const translated = !!(translation && lyricTranslationState.get(it.path));
    const shownText = translated ? await ensureText(translation) : t;
    if (S.selected !== it || !$('#reader')) return;
    r2.innerHTML = lyricsHtml(shownText, !!translation, translated);
    r2.dataset.copyText = shownText.replace(/\\r/g, '').split(/\\n\\s*\\n/).filter((b) => b.trim()).map((block) => {
      const lines = block.split('\\n');
      const m = lines[0].match(/^\\s*\\[(.+?)\\]\\s*$/);
      return (m ? '[' + m[1].trim() + ']\\n\\n' + lines.slice(1).join('\\n').trim() : block.trim());
    }).join('\\n\\n');
  } else if (it.ext === 'md' || it.ext === 'markdown') {
    r2.innerHTML = mdHtml(t);
    r2.dataset.copyText = t;
  } else {
    r2.innerHTML = '<div class="plain">' + esc(t) + '</div>';
    r2.dataset.copyText = t;
  }
  if (it.section === 'docs' && (it.ext === 'md' || it.ext === 'markdown')) r2.dataset.copyText = r2.innerText;
  updateBinds();
  restoreDetailScroll(it); /* the text arrives after the panel: put the reader back where it was */
}

/* ================= detail panel ================= */
/* one picture address per cover, kept for the whole session: a re-read of the folder or a refreshed Drive listing
   makes new file objects, but the cover keeps its address, so the browser never has to load it again */
const COVER_URLS = new Map();
const coverKey = (img) => (S.metaKey || S.name) + '|' + (img.file && img.file.id !== undefined ? img.file.id : img.path) + '|' + ((img.file && img.file.lastModified) || img.modified || 0);
const coverUrl = (img) => {
  const u = COVER_URLS.get(coverKey(img));
  if (u) return (img.url = u);
  img.url = img.url || fileUrl(img.file);
  if (String(img.url).startsWith('blob:') && !(img.file && img.file.remote)) COVER_URLS.set(coverKey(img), img.url);
  return img.url;
};
/* Drive covers are downloaded once and kept as blobs, so they never reload when you switch pages */
/* big covers are scaled down once (900 px is more than any place on screen needs), so every redraw decodes a small picture */
async function shrinkCover(blob) {
  try {
    const bm = await createImageBitmap(blob);
    const m = Math.max(bm.width, bm.height);
    if (m <= 900) { if (bm.close) bm.close(); return blob; }
    const k = 900 / m, cv = document.createElement('canvas');
    cv.width = Math.round(bm.width * k); cv.height = Math.round(bm.height * k);
    cv.getContext('2d').drawImage(bm, 0, 0, cv.width, cv.height);
    if (bm.close) bm.close();
    return await new Promise((r) => cv.toBlob((b) => r(b || blob), 'image/jpeg', 0.9));
  } catch (e) { return blob; }
}
async function preloadCovers() {
  const covers = new Set();
  S.albums.forEach((i) => { if (i.cover) covers.add(i.cover); });
  if (S.gcov) S.gcov.forEach((c) => covers.add(c));
  covers.forEach((c) => { const u = COVER_URLS.get(coverKey(c)); if (u) c.url = u; });
  const list = [...covers].filter((c) => c.file && (c.file.remote || c.file.rel !== undefined) && !COVER_URLS.has(coverKey(c)));
  let idx = 0;
  const worker = async () => {
    while (idx < list.length) {
      const c = list[idx++];
      const k = 'dcov2:' + S.metaKey + ':' + c.file.id;
      try {
        if (!c.file.remote) { /* desktop folder: read once, then every redraw uses the same in-memory picture */
          c.url = URL.createObjectURL(await shrinkCover(new Blob([await c.file.arrayBuffer()], { type: c.file.type || 'image/jpeg' })));
          COVER_URLS.set(coverKey(c), c.url);
          continue;
        }
        const rec = await idb.get(k);
        if (rec && rec.blob && rec.mod === c.file.lastModified) { c.url = URL.createObjectURL(rec.blob); COVER_URLS.set(coverKey(c), c.url); continue; }
        const blob = await shrinkCover(new Blob([await c.file.arrayBuffer()], { type: c.file.type || 'image/jpeg' }));
        c.url = URL.createObjectURL(blob);
        COVER_URLS.set(coverKey(c), c.url);
        idb.set(k, { mod: c.file.lastModified, blob });
      } catch (e) { /* falls back to the streamed link */ }
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
}

/* the details panel shows no table of size / type / format; only the date stays, because it can be edited and the lists are sorted by it */
function factsFor(it) {
  return `<div class="fact"><span>Date</span><b data-edit="date">${esc(dateLabel(getDate(it)))}</b></div>`;
}
function refreshFacts() {
  const it = S.selected;
  const el = $('#detail .facts');
  if (it && el) { el.innerHTML = factsFor(it); updateBinds(); }
}

function bindValue(it, k) {
  if (k === 'dur') return durText(it);
  if (k === 'res') return it.vw ? it.vw + '×' + it.vh : '…';
  if (k === 'words') {
    if (it.big) return '—';
    return it.text === null ? '…' : String((it.text.trim().match(/\S+/g) || []).length);
  }
  return '';
}
function updateBinds() {
  const it = S.selected;
  if (!it) return;
  $$('#detail [data-bind]').forEach((el) => { el.textContent = bindValue(it, el.dataset.bind); });
  updateDetailTime();
}

function mediaHtml(it) {
  if (it.kind === 'audio') {
    return `<div class="card wave-card">
      <canvas class="wave" id="wave" aria-label="Waveform. Click to seek"></canvas>
      <div class="wave-row">
        <button class="playbtn" data-act="play-sel" aria-label="Play"><i data-playicon class="fa-solid fa-play"></i></button>
        <span class="time" id="dtime"></span>
      </div>
    </div>`;
  }
  if (it.kind === 'album') {
    const cover = it.cover
      ? `<img alt="" decoding="sync" src="${coverUrl(it.cover)}">`
      : '<svg viewBox="0 0 200 200" fill="none" stroke="currentColor" stroke-width="0.8" aria-hidden="true" style="color:var(--muted)"><circle cx="100" cy="100" r="92"/><circle cx="100" cy="100" r="76"/><circle cx="100" cy="100" r="60"/><circle cx="100" cy="100" r="44"/><circle cx="100" cy="100" r="12"/></svg>';
    const trackBtn = (t, i) => `<button class="track" data-act="play-track" data-uid="${t.uid}" aria-label="Play ${esc(t.title)}"><span class="n"><span class="num">${String(i + 1).padStart(2, '0')}</span><i class="fa-solid fa-play tp"></i></span><span class="tn">${esc(t.title)}</span><span class="td" data-tdur="${t.uid}">${esc(durText(t))}</span></button>`;
    let tracks = '', last = null, k = 0;
    it.tracks.forEach((t) => {
      const dn = t.discDir || '';
      if (dn !== last) { last = dn; k = 0; if (dn) tracks += `<div class="disc-h">${esc(dn)}</div>`; } /* numbering starts again on every disc */
      tracks += trackBtn(t, k++);
    });
    return `<div class="cover">${cover}</div>
      <div class="tracks">${tracks}</div>`;
  }
  if (it.kind === 'video') {
    const tall = it.vw ? it.vh > it.vw : !!it.lv;
    const ar = it.vw ? `${it.vw} / ${it.vh}` : (tall ? '9 / 16' : '16 / 9');
    return `<div class="video ${tall ? 'tall' : ''}" id="vbox" style="aspect-ratio:${ar}">
      <video id="vid" playsinline preload="metadata"></video>
      <button class="vplay" data-act="vplay" aria-label="Play"><i class="lu lu-play"></i></button>
      <div class="vbar">
        <input type="range" id="vseek" min="0" max="1000" step="1" value="0" aria-label="Seek video">
        <span id="vtime">0:00</span>
        <button data-act="vmute" aria-label="Mute"><i class="lu lu-volume-2"></i></button>
        <input type="range" class="vvol" id="vvol" min="0" max="100" step="1" value="70" aria-label="Volume">
        <button data-act="vfs" aria-label="Fullscreen"><i class="lu lu-maximize"></i></button>
      </div>
    </div>`;
  }
  if (it.kind === 'text') return `<div class="card reader ${it.section === 'lyrics' ? 'lyr' : 'just'}" id="reader"><p class="muted">Loading…</p></div>`;
  if (it.kind === 'pdf') return '<iframe class="pdf" id="pdf" title="PDF"></iframe>';
  return `<div class="card nopreview"><i class="fa-regular fa-file"></i><div>This file type can't be previewed in the browser.</div></div>`;
}

function renderDetail(opts) {
  opts = opts || {};
  { const d0 = $('#detail'); if (d0 && S.dKey) S.dScroll[S.dKey] = d0.scrollTop; } /* every item remembers how far it was read */
  cleanupDetail();
  if (S.selected && S.selected.kind === 'album') {
    /* load this album's durations first */
    S.selected.tracks.slice().reverse().forEach((t) => {
      if (t.metaState === 0) queueMeta(t);
      const i = loadQ.indexOf(t);
      if (i > 0) { loadQ.splice(i, 1); loadQ.unshift(t); }
    });
    pumpMeta();
  }
  const el = $('#detail');
  const it = S.selected;
  if (opts.top && it) delete S.dScroll[it.path];
  S.dKey = it ? it.path : '';
  el.scrollTop = 0;
  if (!it) setDetailOpen(false);
  applyDetailWidth();
  if (!S.vault) { el.innerHTML = '<div class="d-empty"><i class="fa-solid fa-circle-info"></i><div>Select an Item to View Details</div></div>'; return; }
  if (!it) { el.innerHTML = '<div class="d-empty"><i class="fa-solid fa-hand-point-up"></i><div>Select an Item to View Details</div></div>'; return; }
  const fav = !!S.meta.favs[it.path];
  const detailAlbumCover = (it.section === 'lyrics' || it.section === 'demo')
    ? ((it.albumDir && S.gcov && S.gcov.get(it.albumDir)) || (it.section === 'lyrics' && it.link && it.link.cover) || null)
    : null;
  const detailCoverSrc = detailAlbumCover ? coverUrl(detailAlbumCover) : (it.kind === 'album' && it.cover ? coverUrl(it.cover) : (it.section === 'video' ? (it.thumb || '') : ''));
  const detailCoverHtml = detailCoverSrc
    ? `<img class="d-head-cover" alt="" decoding="sync" src="${detailCoverSrc}">`
    : '';
  el.innerHTML = `
    <div class="d-head">
      ${detailCoverHtml}
      <div class="d-title"><div class="eyebrow">${esc(kindLabel(it))}</div><h2>${esc(it.title)}</h2></div>
      <button class="iconbtn ${fav ? 'on' : ''}" data-act="fav-sel" aria-label="Favorite"><i class="${fav ? 'fa-solid' : 'fa-regular'} fa-star"></i></button>
      <button class="iconbtn drawer-close" data-act="close-detail" aria-label="Close"><i class="fa-solid fa-xmark"></i></button>
    </div>
    ${mediaHtml(it)}
`;
  updateBinds();
  if (it.kind === 'audio') { ensurePeaks(it); requestAnimationFrame(drawWave); }
  if (it.kind === 'video') setupVideo(it, opts.autoplay);
  restoreDetailScroll(it);
  if (it.kind === 'text') fillReader(it);
  if (it.kind === 'pdf') {
    it.file.arrayBuffer().then((buf) => {
      if (S.selected !== it || !$('#pdf')) return;
      pdfUrl = URL.createObjectURL(new Blob([buf], { type: 'application/pdf' }));
      $('#pdf').src = pdfUrl;
    }).catch(() => warn('Could not load the PDF'));
  }
  updateDetailPlayState();
}

function restoreDetailScroll(it) {
  const y = S.dScroll[it.path] || 0, el = $('#detail');
  if (!y || !el) return;
  el.scrollTop = y;
  requestAnimationFrame(() => { if (S.selected === it) el.scrollTop = y; });
}
function updateDetailTime() {
  const it = S.selected;
  if (!it) return;
  $$('#detail [data-tdur]').forEach((s) => { const t = S.byUid.get(+s.dataset.tdur) || S.base.find((x) => x.uid === +s.dataset.tdur); if (t) s.textContent = durText(t); });
  const el = $('#dtime');
  if (el && it.kind === 'audio') {
    const now = S.now === it;
    const d = now && isFinite(audio.duration) && audio.duration ? audio.duration : (it.dur || 0);
    el.textContent = (now ? fmt(audio.currentTime) : '0:00') + ' / ' + fmt(d);
  }
}
function updateDetailPlayState() {
  const it = S.selected;
  if (!it) return;
  const playing = it.kind === 'audio' && isNow(it) && !audio.paused;
  $$('#detail [data-playicon]').forEach((i) => { i.className = 'fa-solid ' + (playing ? 'fa-pause' : 'fa-play'); });
  const pb = $('#detail .playbtn');
  if (pb) pb.classList.toggle('playing', playing);
  $$('#detail .track').forEach((b) => {
    const cur = !!S.now && S.now.uid === +b.dataset.uid;
    b.classList.toggle('on', cur);
    $('.tp', b).className = 'fa-solid tp ' + (cur && !audio.paused ? 'fa-pause' : 'fa-play');
  });
}

/* ---- layout: no details panel on Home; fixed 914px panel for Docs, Notes and Bibliography ---- */
function setDetailOpen(on) { $('#detail').classList.toggle('open', on); $('#app').classList.toggle('detail-open', on); }
function setMenuOpen(on) { $('.side').classList.toggle('open', on); $('#app').classList.toggle('menu-open', on); fitBrand(); }
function applyDetailWidth() {
  const app = $('#app');
  const prevW = $('#detail').getBoundingClientRect().width;
  const it = S.selected;
  const home = S.section === 'home' && !S.query.trim();
  app.style.removeProperty('--detail-w'); /* one width for every section */
  document.body.classList.remove('no-detail');
}

/* ---- the date is plain text; a click turns it into an input (no visible button) ---- */
function editDate(el) {
  const it = S.selected;
  if (!it || !isDateEditable(it)) return;
  const cur = dateInput(getDate(it));
  const inp = document.createElement('input');
  inp.type = 'date'; inp.className = 'date-edit'; inp.value = cur;
  inp.setAttribute('aria-label', 'Date');
  el.replaceWith(inp);
  let timer, done = false;
  const finish = (save) => {
    if (done) return;
    done = true; clearTimeout(timer);
    if (save) {
      if (!inp.value) delete S.meta.dates[it.path];
      else if (inp.value !== cur) S.meta.dates[it.path] = inp.value;
      saveMeta();
    }
    refreshFacts();
    renderList();
    markSelectedRow();
  };
  inp.addEventListener('change', () => { clearTimeout(timer); timer = setTimeout(() => finish(true), 700); });
  inp.addEventListener('blur', () => finish(true));
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    else if (e.key === 'Escape') { e.stopPropagation(); finish(false); }
  });
  inp.focus();
  try { if (inp.showPicker) inp.showPicker(); } catch (err) { /* typing still works */ }
}

/* ================= actions ================= */
function toggleFav(it) {
  if (!it) return;
  if (S.meta.favs[it.path]) delete S.meta.favs[it.path]; else S.meta.favs[it.path] = true;
  saveMeta();
  const fav = !!S.meta.favs[it.path];
  $$(`.row[data-uid="${it.uid}"] .star`).forEach((row) => { row.classList.toggle('on', fav); $('i', row).className = (fav ? 'fa-solid' : 'fa-regular') + ' fa-star'; });
  if (S.selected === it) {
    const b = $('#detail [data-act="fav-sel"]');
    if (b) { b.classList.toggle('on', fav); $('i', b).className = (fav ? 'fa-solid' : 'fa-regular') + ' fa-star'; }
  }
  scheduleHome();
}

async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; } catch (e) {
    const ta = document.createElement('textarea');
    ta.value = t; document.body.appendChild(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (err) { /* ignore */ }
    ta.remove();
    return ok;
  }
}

function openFile(it) {
  const viewable = ['audio', 'video', 'text', 'pdf'].includes(it.kind);
  if (it.file.isDoc) {
    it.file.text().then((t) => { const u = URL.createObjectURL(new Blob([t], { type: 'text/plain' })); window.open(u, '_blank', 'noopener'); setTimeout(() => URL.revokeObjectURL(u), 60000); }).catch(() => toast('Could not open the document'));
    return;
  }
  if (it.file.url) {
    const u = it.file.url();
    if (viewable) window.open(u, '_blank', 'noopener');
    else { const a = document.createElement('a'); a.href = u; a.download = it.name; a.target = '_blank'; document.body.appendChild(a); a.click(); a.remove(); }
    return;
  }
  const type = it.kind === 'pdf' ? 'application/pdf' : it.file.type;
  const url = URL.createObjectURL(type ? new Blob([it.file], { type }) : it.file);
  if (viewable) window.open(url, '_blank', 'noopener');
  else { const a = document.createElement('a'); a.href = url; a.download = it.name; document.body.appendChild(a); a.click(); a.remove(); }
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function insertStamp() {
  const it = S.selected;
  const ta = $('#notes');
  if (!it || !ta) return;
  let stamp = '0:00';
  if (it.kind === 'video' && videoEl) stamp = fmt(videoEl.currentTime);
  else if (it.kind === 'audio' && S.now === it) stamp = fmt(audio.currentTime);
  else if (it.kind === 'album' && S.now && S.now.album === it) stamp = S.now.title + ' · ' + fmt(audio.currentTime);
  const text = '[' + stamp + '] ';
  const v = ta.value;
  const pos = ta.selectionStart != null && document.activeElement === ta ? ta.selectionStart : v.length;
  const before = v.slice(0, pos), after = v.slice(pos);
  const lead = before && !before.endsWith('\n') ? '\n' : '';
  ta.value = before + lead + text + after;
  const np = (before + lead + text).length;
  ta.focus();
  ta.setSelectionRange(np, np);
  S.meta.notes[it.path] = ta.value;
  saveMeta();
}

/* ================= events ================= */
$('#homeBtn').addEventListener('click', () => go('home'));
/* right click on the logo opens the engineering menu */
$('#homeBtn').addEventListener('contextmenu', (e) => {
  e.preventDefault();
  openCtx(e.clientX, e.clientY, [{ label: 'Engineering', icon: 'fa-screwdriver-wrench', run: openEngDialog }], true);
});
/* ================= context menu (follows the theme) ================= */
function closeCtx() { const c = $('#ctx'); if (c) c.remove(); }
function openCtx(x, y, rows, fit) {
  closeCtx();
  const m = document.createElement('div');
  m.id = 'ctx'; m.className = 'ctx'; m.setAttribute('role', 'menu');
  m.classList.toggle('plain', !rows.some((r) => r.icon && !r.up));
  m.classList.toggle('only-up', rows.every((r) => r.up));
  m.classList.toggle('fit', !!fit);
  m.innerHTML = rows.map((r, i) => `<button type="button" role="menuitem" data-i="${i}" class="${r.on ? 'on' : ''}${r.danger ? ' danger' : ''}${r.up ? ' up' : ''}${r.cls ? ' ' + r.cls : ''}${r.center ? ' ctr' : ''}${r.left ? ' lft' : ''}">${r.icon && (r.up || r.danger || r.icon === 'fa-copy') ? `<i class="fa-solid ${r.icon}"></i>` : ''}<span>${esc(r.label)}</span></button>`).join('');
  document.body.appendChild(m);
  const w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + 'px';
  m.style.top = Math.max(8, Math.min(y, innerHeight - h - 8)) + 'px';
  m.addEventListener('click', (e) => { const b = e.target.closest('button[data-i]'); if (!b) return; closeCtx(); rows[+b.dataset.i].run(); });
  m.addEventListener('contextmenu', (e) => e.preventDefault());
}
['mousedown', 'wheel', 'touchstart'].forEach((ev) => window.addEventListener(ev, (e) => { if (e.target.closest && e.target.closest('#ctx')) return; closeCtx(); }, true));
['blur', 'resize'].forEach((ev) => window.addEventListener(ev, closeCtx));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeCtx(); });
function toggleSecret(sec) {
  S.secret[sec] = !S.secret[sec];
  Object.keys(SECRET).forEach((k) => { if (k !== sec) S.secret[k] = false; });
  if (S.selected) S.selected = null;
  if (S.section === sec) { restoreSel(); renderDetail(); renderNav(); renderHead(); renderList(); $('#list').scrollTop = 0; runSwap(); } else go(sec, false, true);
}
/* the folders inside Docs and the video albums (the shorter the name, the higher), shown by a right click on Docs / Videos in the menu */
function groupNames(sec) {
  const set = new Set();
  if (sec === 'docs') {
    S.items.filter((it) => it.section === 'docs' && visibleItem(it)).forEach((it) => {
      const segs = (it.dir || '').split('/').filter(Boolean);
      const root = segs.findIndex((s) => RX.docsRoot.test(s));
      if (root >= 0 && segs[root + 1]) set.add(segs[root + 1]);
    });
  } else {
    S.items.filter((it) => it.section === 'video' && visibleItem(it)).forEach((it) => { const a = groupOf(it).album; if (a) set.add(a); });
  }
  return [...set].sort((a, b) => a.length - b.length || natural.compare(a, b));
}
function openGroup(sec, name) {
  go(sec);
  S.groupFilter = { section: sec, name };
  if (S.selected && !visible().includes(S.selected)) { S.selected = null; memoSel(null); renderDetail(); }
  renderHead(); renderList(); markSelectedRow();
  $('#list').scrollTop = 0;
}
['#nav', '#tabbar'].forEach((q) => $(q).addEventListener('contextmenu', (e) => {
  const b = e.target.closest('button[data-sec]');
  if (!b || !S.vault) return;
  const sec = b.dataset.sec, canUp = UP_SECS.has(sec) && upCanWrite();
  const grouped = sec === 'docs' || sec === 'video';
  if (!SECRET[sec] && !canUp && !grouped) return;
  const on = !!S.secret[sec];
  const pick = (want) => () => { if (want) { if (on && S.section === sec) return; S.secret[sec] = false; toggleSecret(sec); } else go(sec, true); };
  let rows = [];
  if (grouped) {
    const cur = S.groupFilter && S.groupFilter.section === sec ? S.groupFilter.name : null;
    rows = groupNames(sec).map((name) => ({ label: name, on: cur === name, run: () => openGroup(sec, name) }));
  } else if (SECRET[sec]) {
    rows = [
      { label: SEC[sec].label, on: !on, run: pick(false) },
      { label: SECRET[sec].label, on: on, run: pick(true) }
    ];
  }
  if (canUp) rows.push({ label: 'Upload', icon: 'fa-cloud', up: true, run: () => openUpload(sec) });
  if (!rows.length) return;
  e.preventDefault();
  openCtx(e.clientX, e.clientY, rows);
}));

/* ================= file actions: rename, show in folder / open in browser, delete ================= */
const FILE_ILLEGAL = /[\\/:*?"<>|\x00-\x1f]/;
const canEditFiles = () => !!((DESK && S.desk) || (S.source === 'drive' && S.drive));
const revealLabel = () => (DESK && DESK.platform === 'darwin' ? 'Show in Finder' : DESK && DESK.platform === 'win32' ? 'Show in Explorer' : 'Show in Folder');

/* a small question window in the style of the others; resolves with the typed text (or true), or null when cancelled */
const ASK_ICON = { Delete: 'fa-trash', Remove: 'fa-trash', Rename: 'fa-pen-to-square', Save: 'fa-floppy-disk', Upload: 'fa-cloud-arrow-up' };
function askDialog({ title, sub, value, ok, danger, input }) {
  return new Promise((resolve) => {
    closeDialog();
    const d = document.createElement('div');
    d.className = 'dlg ask'; d.id = 'dlg';
    d.innerHTML = `<div class="dlg-box src" role="dialog" aria-label="${esc(title)}">
      <div class="dlg-h"><div><h3>${esc(title)}</h3>${sub ? `<p class="dlg-sub">${esc(sub)}</p>` : ''}</div></div>
      ${input ? `<form class="dlg-drive" id="askF"><input id="askI" type="text" value="${esc(value || '')}" spellcheck="false" autocomplete="off" maxlength="200"></form>` : ''}
      <div class="ask-btns"><button type="button" class="ghost" data-a="no"><i class="fa-solid fa-circle-xmark"></i>Cancel</button><button type="button" class="primary${danger ? ' danger' : ''}" data-a="ok"><i class="fa-solid ${ASK_ICON[ok] || (danger ? 'fa-trash' : 'fa-check')}"></i>${esc(ok || 'OK')}</button></div>
    </div>`;
    document.body.appendChild(d);
    const done = (v) => { document.removeEventListener('keydown', onKey, true); d.remove(); resolve(v); };
    const submit = () => done(input ? $('#askI').value : true);
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(null); } else if (e.key === 'Enter' && !input) { e.preventDefault(); submit(); } };
    document.addEventListener('keydown', onKey, true);
    d.addEventListener('click', (e) => { if (e.target === d) done(null); const b = e.target.closest('[data-a]'); if (b) (b.dataset.a === 'ok' ? submit() : done(null)); });
    if (input) { $('#askF').addEventListener('submit', (e) => { e.preventDefault(); submit(); }); const i = $('#askI'); i.focus(); i.select(); }
  });
}

/* Drive needs full access for changes: asked once, after you agree */
async function gdWriteReady() {
  if (DESK) {
    const st = await DESK.google.status();
    if (st && st.write) return true;
    const yes = await askDialog({ title: 'Allow Changes on Google Drive?', sub: 'To rename or delete files, Google will ask once for full access to your Drive', ok: 'Allow' });
    if (!yes) return false;
    await DESK.google.upgrade();
    GD.token = null; GD.exp = 0;
    try { await gdToken(true); } catch (e) { warn(e.message || 'Could not get access'); return false; }
    return true;
  }
  if (GD.wrote || lsGet('console-gd-write', '') === '1') return true; /* new sign-ins already carry full access */
  const yes = await askDialog({ title: 'Allow Changes on Google Drive?', sub: 'To rename or delete files, Google will ask once for full access to your Drive', ok: 'Allow' });
  if (!yes) return false;
  lsSet('console-gd-write', '1');
  GD.token = null; GD.exp = 0; GD.consent = true;
  try { sessionStorage.removeItem('console-gtoken'); } catch (e) { /* ignore */ }
  try { await gdToken(true); GD.wrote = true; } catch (e) { warn(e.message || 'Could not get access'); return false; } finally { GD.consent = false; }
  return true;
}

function movePathMeta(from, to) {
  ['favs', 'notes', 'dates', 'atype'].forEach((k) => { const m = S.meta[k]; if (m && m[from] !== undefined) { m[to] = m[from]; delete m[from]; } });
  S.meta.history = (S.meta.history || []).map((p) => (p === from ? to : p));
  if (S.meta.last === from) S.meta.last = to;
  saveMeta();
}
function stopIfPlaying(it) { if (S.now && it && (S.now === it || S.now.path === it.path)) { try { audio.pause(); } catch (e) { /* ignore */ } } }
/* after a change the list is updated here, right away; the folder itself is read again on the next start */
function applyLocalChange(selPath) {
  classifyAll();
  S.selected = selPath ? (S.byPath.get(selPath) || null) : null;
  const m = {};
  Object.keys(S.memo).forEach((k) => { if (S.byPath.get(S.memo[k])) m[k] = S.memo[k]; });
  S.memo = m;
  renderAll();
}
const joinDir = (d, n) => (d ? d + '/' : '') + n;
async function fileRename(it) {
  const isAlbum = it.kind === 'album';
  const name = isAlbum ? it.title : it.file.name;
  const dot = isAlbum ? -1 : name.lastIndexOf('.');
  const ext = dot > 0 ? name.slice(dot) : '';
  const base = dot > 0 ? name.slice(0, dot) : name;
  const v = await askDialog({ title: isAlbum ? 'Rename Album' : 'Rename', sub: isAlbum ? 'The folder of the album gets this name.' : (ext ? 'The extension ' + ext + ' stays' : ''), value: base, ok: 'Rename', input: true });
  if (v === null) return;
  const nn = String(v).trim();
  if (!nn || FILE_ILLEGAL.test(nn) || /[. ]$/.test(nn)) { warn('That name cannot be used'); return; }
  const full = nn + ext;
  if (full === name) return;
  stopIfPlaying(it);
  try {
    let driveId = '';
    if (isAlbum) {
      const t = it.tracks.find((x) => x.dir === it.path && x.file && x.file.parent);
      driveId = t ? t.file.parent : '';
      if (!(DESK && S.desk) && !driveId) { warn('Could not find the folder on Google Drive'); return; }
    }
    if (DESK && S.desk) {
      const r = await DESK.file.rename(isAlbum ? it.path : it.file.rel, full);
      if (!r || !r.ok) { warn((r && r.message) || 'Could not rename'); return; }
    } else {
      if (!(await gdWriteReady())) return;
      const apiName = !isAlbum && it.file.isDoc ? nn : full;
      await gdFetch(GD_API + '/drive/v3/files/' + (isAlbum ? driveId : it.file.id) + '?supportsAllDrives=true', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: apiName }) });
    }
    const oldPath = it.path;
    const newPath = joinDir(dirOf(oldPath), full);
    const moved = isAlbum ? S.base.filter((x) => x.path.startsWith(oldPath + '/')) : [it];
    movePathMeta(oldPath, newPath);
    moved.forEach((x) => {
      const np = isAlbum ? newPath + x.path.slice(oldPath.length) : newPath;
      if (isAlbum) movePathMeta(x.path, np);
      x.path = np; x.dir = dirOf(np);
      if (!isAlbum) { x.name = full; x.title = baseName(full); }
      if (x.file) { if (!isAlbum) x.file.name = full; if (x.file.rel !== undefined) x.file.rel = np; }
      x._hay = null;
    });
    Object.keys(S.memo).forEach((k) => { if (S.memo[k] === oldPath) S.memo[k] = newPath; else if (isAlbum && S.memo[k].startsWith(oldPath + '/')) S.memo[k] = newPath + S.memo[k].slice(oldPath.length); });
    applyLocalChange(S.selected && (S.selected === it || S.selected.path === oldPath) ? newPath : (S.selected ? S.selected.path : ''));
  } catch (e) { warn(e.status === 403 ? 'Google Drive did not allow the change' : (e.message || 'Could not rename')); }
}
/* every removing button just says Remove */
const removeLabel = () => 'Remove';
async function fileDelete(it) {
  const isAlbum = it.kind === 'album';
  const drv = !(DESK && S.desk);
  const yes = await askDialog({
    title: 'Delete "' + (isAlbum ? it.title : it.file.name) + '"?',
    sub: (isAlbum ? 'The album folder with all its files moves to ' : 'It moves to ') + (drv ? 'the Trash of your Google Drive' : 'the Recycle Bin'),
    ok: removeLabel(it), danger: true
  });
  if (!yes) return;
  const removed = isAlbum ? S.base.filter((x) => x.path.startsWith(it.path + '/')) : [it];
  if (S.now && removed.includes(S.now)) { try { audio.pause(); } catch (e) { /* ignore */ } }
  try {
    if (!drv) {
      const r = await DESK.file.remove(isAlbum ? it.path : it.file.rel);
      if (!r || !r.ok) { warn((r && r.message) || 'Could not delete'); return; }
    } else {
      let id = isAlbum ? '' : it.file.id;
      if (isAlbum) { const t = it.tracks.find((x) => x.dir === it.path && x.file && x.file.parent); id = t ? t.file.parent : ''; }
      if (!id) { warn('Could not find the folder on Google Drive'); return; }
      if (!(await gdWriteReady())) return;
      await gdFetch(GD_API + '/drive/v3/files/' + id + '?supportsAllDrives=true', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) });
    }
    const keep = S.selected && S.selected !== it && !removed.includes(S.selected) && !(S.selected.kind === 'album' && S.selected.tracks.every((t) => removed.includes(t))) ? S.selected.path : '';
    S.base = S.base.filter((x) => !removed.includes(x));
    S.queue = S.queue.filter((x) => !removed.includes(x));
    if (S.now && removed.includes(S.now)) { S.now = null; renderPlayer(); }
    const gone = new Set(removed.map((x) => x.path).concat(isAlbum ? [it.path] : []));
    Object.keys(S.memo).forEach((k) => { if (gone.has(S.memo[k])) delete S.memo[k]; });
    applyLocalChange(keep);
  } catch (e) { warn(e.status === 403 ? 'Google Drive did not allow the change' : (e.message || 'Could not delete')); }
}
function canEditText(it) {
  return !!(it && it.kind === 'text' && it.file && canEditFiles() && !(it.file.isDoc && !(DESK && S.desk)));
}
/* Lyrics and documents are edited right in the text block of the details panel (no window), so a song can be played and stopped meanwhile.
   An unsaved text is kept per file until Save or Cancel, so it survives anything that redraws the panel. */
const textDrafts = new Map();
let textFocus = '';
async function textEditStart(it) {
  if (!canEditText(it) || (it.section !== 'lyrics' && it.section !== 'docs')) return;
  if (!(DESK && S.desk) && it.file.isDoc) { warn('Google Docs files can be edited only on Google Drive'); return; }
  const old = await ensureText(it);
  if (it.big) { warn('This file is too large to edit here'); return; }
  if (!textDrafts.has(it.path)) textDrafts.set(it.path, old);
  textFocus = it.path;
  if (S.selected !== it) selectItem(it, { top: true }); else renderDetail();
}
function renderTextEditor(r, it) {
  delete r.dataset.copyText;
  r.classList.add('editing');
  r.innerHTML = '<textarea class="lyr-ta" id="lyrTa" spellcheck="false" aria-label="Text"></textarea><div class="lyr-btns"><button type="button" class="ghost" data-lyr="cancel"><i class="fa-solid fa-circle-xmark"></i>Cancel</button><button type="button" class="primary" data-lyr="save"><i class="fa-solid fa-floppy-disk"></i>Save</button></div>';
  const ta = r.querySelector('#lyrTa');
  const fit = () => { const y = $('#detail').scrollTop; ta.style.height = 'auto'; ta.style.height = Math.max(240, ta.scrollHeight + 2) + 'px'; $('#detail').scrollTop = y; };
  ta.value = textDrafts.get(it.path) || '';
  fit();
  ta.addEventListener('input', () => { textDrafts.set(it.path, ta.value); fit(); });
  ta.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); textEditSave(it); } });
  r.querySelector('[data-lyr="cancel"]').addEventListener('click', () => { textDrafts.delete(it.path); if (S.selected === it) renderDetail(); });
  r.querySelector('[data-lyr="save"]').addEventListener('click', () => textEditSave(it));
  if (textFocus === it.path) { textFocus = ''; ta.focus({ preventScroll: true }); ta.setSelectionRange(0, 0); }
}
/* writes the new text of a file (on the computer or on Google Drive); true when it is saved */
async function saveText(it, next) {
  const drv = !(DESK && S.desk);
  try {
    const bytes = new TextEncoder().encode(next);
    if (!drv) {
      const r = await DESK.file.write(it.file.rel, bytes);
      if (!r || !r.ok) { warn((r && r.message) || 'Could not save'); return false; }
      it.file = new DeskFile(it.file.base, { p: it.file.rel, s: r.s, m: r.m });
    } else {
      if (!(await gdWriteReady())) return false;
      const r = await gdFetch(GD_UP + '/' + it.file.id + '?uploadType=media&supportsAllDrives=true&fields=' + UP_FIELDS, { method: 'PATCH', headers: { 'Content-Type': 'text/plain; charset=UTF-8' }, body: new Blob([bytes]) });
      const m = await r.json();
      it.file.size = Number(m.size) || bytes.length;
      it.file.lastModified = Date.parse(m.modifiedTime) || Date.now();
    }
    it.text = next; it.big = false; it._hay = null;
    it.size = it.file.size; it.modified = it.file.lastModified;
    return true;
  } catch (e) { warn(e.status === 403 ? 'Google Drive did not allow the change' : (e.message || 'Could not save')); return false; }
}
async function textEditSave(it) {
  const next = String(textDrafts.get(it.path) || '').replace(/\r\n?/g, '\n');
  if (next !== (it.text || '') && !(await saveText(it, next))) return; /* a failed save keeps the text in the field */
  textDrafts.delete(it.path);
  renderList(); markSelectedRow();
  if (S.selected === it) renderDetail();
}
function fileOpenOnline(it) {
  const f = it.file;
  const u = f.isDoc ? 'https://docs.google.com/document/d/' + f.id + '/edit' : 'https://drive.google.com/file/d/' + f.id + '/view';
  if (DESK) DESK.openUrl(u); else window.open(u, '_blank', 'noopener');
}
function fileMenuRows(it) {
  if (!it || !canEditFiles()) return [];
  const rows = [];
  if (it.kind === 'album') {
    rows.push({ label: 'Rename', icon: 'fa-pen-to-square', run: () => fileRename(it) });
    if (DESK && S.desk) rows.push({ label: revealLabel(), icon: 'fa-folder-open', run: () => DESK.file.reveal(it.path) });
    rows.push({ label: removeLabel(it), icon: 'fa-trash', danger: true, left: true, run: () => fileDelete(it) });
    return rows;
  }
  if (!it.file) return rows;
  const editRow = (it.section === 'docs' || it.section === 'lyrics') && canEditText(it) ? { label: 'Change', icon: 'fa-file-pen', run: () => textEditStart(it) } : null;
  if (it.section === 'lyrics' && it.linkTrack && it.linkTrack.album) rows.push({ label: 'Play', icon: 'fa-play', run: () => { const tr = it.linkTrack; if (S.now === tr) toggleAudio(); else playAudioItem(tr, tr.album.tracks); } }); /* just plays the song, nothing is opened */
  if (editRow) rows.push(editRow);
  rows.push({ label: 'Rename', icon: 'fa-pen-to-square', run: () => fileRename(it) });
  if (DESK && S.desk) rows.push({ label: revealLabel(), icon: 'fa-folder-open', run: () => DESK.file.reveal(it.file.rel) });
  rows.push({ label: removeLabel(it), icon: 'fa-trash', danger: true, run: () => fileDelete(it) });
  return rows;
}
/* the lyrics file that belongs to a song of an album */
function lyricsOf(t) {
  const list = S.items.filter((x) => x.section === 'lyrics' && visibleItem(x) && !isLyricTranslation(x));
  return list.find((x) => x.linkTrack === t) || list.find((x) => normT(x.title) === normT(t.title)) || null;
}
document.addEventListener('contextmenu', (e) => {
  const reader = e.target.closest && e.target.closest('#reader');
  if (reader && S.selected && (S.selected.section === 'lyrics' || S.selected.section === 'docs')) {
    if (reader.classList.contains('editing')) return; /* inside the field the usual keys (cut, copy, paste) are used */
    const value = reader.dataset.copyText, rows = [];
    if (value) rows.push({ label: 'Copy', icon: 'fa-copy', center: true, run: () => copyText(value) });
    if (rows.length) {
      e.preventDefault();
      openCtx(e.clientX, e.clientY, rows, true);
      return;
    }
  }
  const eb = e.target.closest && e.target.closest('#detail .eyebrow');
  if (eb && S.vault && S.selected && S.selected.kind === 'album') {
    e.preventDefault();
    openTypeMenu(e.clientX, e.clientY, S.selected, ALBUM_TYPES);
    return;
  }
  const t = e.target.closest && e.target.closest('.row,.track,.rrow,.alb');
  if (!t || !S.vault) return;
  const uid = +(t.dataset.uid || t.dataset.open || t.dataset.pick);
  const it = S.byUid.get(uid) || S.base.find((x) => x.uid === uid);
  const rows = [];
  if (t.classList.contains('track') && it && it.kind === 'audio') {
    const ly = lyricsOf(it);
    if (ly) rows.push({ label: 'Verses', icon: 'fa-newspaper', run: () => {
      S.secret = {}; go('lyrics', false, true, true); selectItem(ly, { top: true });
      const show = () => { const r = document.querySelector('#list .row[data-uid="' + ly.uid + '"]'); if (r) r.scrollIntoView({ block: 'center' }); };
      show(); requestAnimationFrame(show);
    } });
  }
  rows.push(...fileMenuRows(it));
  if (!rows.length) return;
  e.preventDefault();
  openCtx(e.clientX, e.clientY, rows);
});

function openEngDialog() {
  closeDialog();
  const n = Object.keys((S.meta && S.meta.dates) || {}).length;
  const d = document.createElement('div');
  d.className = 'dlg'; d.id = 'dlg';
  d.innerHTML = `<div class="dlg-box eng" role="dialog" aria-label="Engineering">
    <div class="dlg-h"><div><h3>Engineering</h3><p class="dlg-sub">Test tools. Dates set by hand: ${n}</p></div><button class="iconbtn sm" data-e="close" aria-label="Close"><i class="fa-solid fa-xmark"></i></button></div>
    <div class="eng-list">
      <button class="ghost" data-e="import"><i class="fa-solid fa-file-arrow-up"></i>Import Dates</button>
      <button class="ghost" data-e="export"><i class="fa-solid fa-file-arrow-down"></i>Export Dates</button>
    </div>
    <p class="eng-note">Import puts dates back by file path, so it also works after a new build or on another device. Export saves every date you changed</p>
    <input type="file" id="engFile" accept=".json,application/json" hidden>
  </div>`;
  document.body.appendChild(d);
  d.addEventListener('click', (e) => {
    if (e.target === d) { closeDialog(); return; }
    const b = e.target.closest('[data-e]');
    if (!b) return;
    const act = b.dataset.e;
    if (act === 'close') closeDialog();
    else if (act === 'import') $('#engFile').click();
    else if (act === 'export') {
      const dates = Object.assign({}, (S.meta && S.meta.dates) || {});
      const out = { app: 'dean-jane-console', kind: 'dates', version: 1, exported: new Date().toISOString(), source: S.name || '', count: Object.keys(dates).length, dates };
      const u = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = u; a.download = 'dean-jane-dates-' + new Date().toISOString().slice(0, 10) + '.json';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(u), 30000);
      toast('Exported ' + out.count + ' dates');
    }
  });
  $('#engFile').addEventListener('change', async (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!data || data.kind !== 'dates' || !data.dates || typeof data.dates !== 'object') throw new Error('bad');
      let n2 = 0, skipped = 0;
      for (const [k, v] of Object.entries(data.dates)) {
        if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) { if (!S.meta.dates) S.meta.dates = {}; S.meta.dates[k] = v; n2++; } else skipped++;
      }
      saveMeta();
      closeDialog();
      renderAll();
      toast('Imported ' + n2 + ' dates' + (skipped ? ', skipped ' + skipped : ''));
    } catch (err) { warn('That is not a dates file'); }
  });
}

['#nav', '#tabbar'].forEach((q) => $(q).addEventListener('click', (e) => {
  const b = e.target.closest('[data-sec]');
  if (!b) return;
  go(b.dataset.sec, true);
}));
$('#sort').addEventListener('click', (e) => {
  const b = e.target.closest('[data-sort]');
  if (!b) return;
  S.sort = b.dataset.sort;
  renderHead(); renderList();
});
let searchTimer;
$('#search').addEventListener('input', (e) => {
  clearTimeout(searchTimer);
  const v = e.target.value;
  searchTimer = setTimeout(() => { S.query = v; renderHead(); renderList(); }, 120);
});
$('#folderBtn').addEventListener('click', pickFolder);
$('#refreshBtn').addEventListener('click', refresh);
$('#themeBtn').addEventListener('click', () => {
  const next = S.theme === 'dark' ? 'light' : 'dark';
  const apply = () => { S.theme = next; lsSet('vault-theme-manual', next); applyTheme(); };
  if (!document.startViewTransition) { apply(); return; }
  const r = $('#themeBtn').getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  const R = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const t = document.startViewTransition(apply);
  t.ready.then(() => {
    document.documentElement.animate(
      { clipPath: ['circle(0px at ' + x + 'px ' + y + 'px)', 'circle(' + R + 'px at ' + x + 'px ' + y + 'px)'] },
      { duration: 700, easing: 'cubic-bezier(.4,0,.2,1)', pseudoElement: '::view-transition-new(root)' }
    );
  }).catch(() => {});
});

$('#list').addEventListener('click', (e) => {
  const act = e.target.closest('[data-act]');
  if (act && act.dataset.act === 'open') { pickFolder(); return; }
  if (act && act.dataset.act === 'continue') { continueSaved(); return; }
  const hp = e.target.closest('[data-hplay]');
  if (hp) { const al = S.byUid.get(+hp.dataset.hplay); if (al) rowPlay(al); return; }
  const pick = e.target.closest('[data-pick]');
  if (pick) {
    let it = S.byUid.get(+pick.dataset.pick);
    if (it && it.album) it = it.album;
    if (it) { go(it.section); selectItem(it); }
    return;
  }
  const goBtn = e.target.closest('[data-go]');
  if (goBtn) { go(goBtn.dataset.go); return; }
  const open = e.target.closest('[data-open]');
  if (open) {
    const it = S.byUid.get(+open.dataset.open);
    if (it) { go(it.section); selectItem(it); }
    return;
  }
  const row = e.target.closest('.row');
  if (!row) return;
  const it = S.byUid.get(+row.dataset.uid);
  if (!it) return;
  const a = act ? act.dataset.act : 'select';
  if (a === 'fav') toggleFav(it);
  else if (a === 'play') rowPlay(it);
  else selectItem(it);
});
$('#list').addEventListener('dblclick', (e) => {
  const row = e.target.closest('.row');
  if (!row || e.target.closest('[data-act="fav"],[data-act="play"]')) return;
  const it = S.byUid.get(+row.dataset.uid);
  if (it && isPlayable(it)) rowPlay(it);
});

const detailEl = $('#detail');
detailEl.addEventListener('click', (e) => {
  const it = S.selected;
  if (!it) return;
  if (e.target.id === 'wave') { seekWave(e); return; }
  const ed = e.target.closest('[data-edit="date"]');
  if (ed) { editDate(ed); return; }
  const b = e.target.closest('[data-act]');
  if (!b) return;
  switch (b.dataset.act) {
    case 'fav-sel': toggleFav(it); break;
    case 'play-sel': rowPlay(it); break;
    case 'play-track': {
      const t = it.tracks && it.tracks.find((x) => x.uid === +b.dataset.uid);
      if (!t) break;
      if (S.now === t) toggleAudio(); else playAudioItem(t, it.tracks);
      break;
    }
    case 'vplay': toggleVideo(); break;
    case 'vmute': S.vmuted = !S.vmuted; applyVideoVolume(); break;
    case 'vfs': toggleVideoFullscreen(); break;
    case 'stamp': insertStamp(); break;
    case 'open-file': openFile(it); break;
    case 'copy-path': copyText(S.name + '/' + it.path).then((ok) => (ok ? 0 : warn('Could not copy'))); break;
    case 'close-detail': setDetailOpen(false); break;
    case 'toggle-translation': {
      const translation = lyricTranslationOf(it);
      if (!translation) break;
      lyricTranslationState.set(it.path, !lyricTranslationState.get(it.path));
      fillReader(it);
      break;
    }
    default: break;
  }
});
detailEl.addEventListener('input', (e) => {
  const it = S.selected;
  if (!it) return;
  if (e.target.id === 'notes') {
    const v = e.target.value;
    if (v.trim()) S.meta.notes[it.path] = v; else delete S.meta.notes[it.path];
    saveMeta();
  } else if (e.target.id === 'vvol') {
    S.vvol = Number(e.target.value); S.vmuted = false; lsSet('vault-vvol', String(S.vvol)); applyVideoVolume();
  } else if (e.target.id === 'vseek' && videoEl && videoEl.duration) {
    videoEl.currentTime = (e.target.value / 1000) * videoEl.duration;
    setFill(e.target);
  }
});
window.addEventListener('resize', () => {
  if (window.innerWidth > 1000) setDetailOpen(false);
  if (window.innerWidth > 700) setMenuOpen(false);
  applyDetailWidth(); drawWave();
});
$('#menuBtn').addEventListener('click', () => setMenuOpen(!$('.side').classList.contains('open')));
$('#scrim').addEventListener('click', () => { setDetailOpen(false); setMenuOpen(false); });
/* scroll bars appear only while scrolling */
const scrollTimers = new WeakMap();
document.addEventListener('scroll', (e) => {
  const t = e.target;
  if (!(t instanceof Element)) return;
  t.classList.add('scrolling');
  clearTimeout(scrollTimers.get(t));
  scrollTimers.set(t, setTimeout(() => t.classList.remove('scrolling'), 900));
}, true);


/* player controls */
$('#pplay').addEventListener('click', toggleAudio);
$('#pprev').addEventListener('click', () => step(-1, false));
$('#pnext').addEventListener('click', () => step(1, false));
const pseek = $('#pseek');
pseek.addEventListener('pointerdown', () => { seeking = true; });
window.addEventListener('pointerup', () => { seeking = false; });
/* hover over the time line shows the second under the pointer */
(() => {
  const tip = $('#stip');
  const at = (e) => {
    const r = pseek.getBoundingClientRect(), max = Number(pseek.max) || 0;
    if (!max) { tip.classList.remove('on'); return; }
    const x = Math.min(Math.max(e.clientX - r.left, 6), r.width - 6);
    const t = Math.min(max, Math.max(0, (x - 6) / Math.max(1, r.width - 12) * max));
    tip.textContent = fmt(Math.round(t));
    tip.style.left = (r.left - tip.parentElement.getBoundingClientRect().left + x) + 'px';
    tip.classList.add('on');
  };
  pseek.addEventListener('mousemove', at);
  pseek.addEventListener('mouseleave', () => tip.classList.remove('on'));
  pseek.addEventListener('mousedown', () => tip.classList.remove('on'));
})();
/* the mouse drives the time line itself: a press anywhere on it, also right on the circle, jumps there and keeps dragging with no dead zone */
pseek.addEventListener('mousedown', (e) => {
  if (e.button !== 0 || !Number(pseek.max)) return;
  e.preventDefault();
  const apply = (ev) => {
    const r = pseek.getBoundingClientRect(), max = Number(pseek.max);
    const x = Math.min(Math.max(ev.clientX - r.left, 6), r.width - 6);
    pseek.value = String(Math.min(max, Math.max(0, (x - 6) / Math.max(1, r.width - 12) * max)));
    pseek.dispatchEvent(new Event('input'));
  };
  seeking = true; apply(e);
  const up = () => { window.removeEventListener('mousemove', apply); window.removeEventListener('mouseup', up); seeking = false; };
  window.addEventListener('mousemove', apply); window.addEventListener('mouseup', up);
});
pseek.addEventListener('input', () => { audio.currentTime = Number(pseek.value); setFill(pseek); $('#pcur').textContent = fmt(pseek.value); });
const pvol = $('#pvol');
pvol.addEventListener('input', () => { S.vol = Number(pvol.value) * VOL_STEP; S.muted = false; lsSet('vault-vol', String(S.vol)); applyVolume(); setFill(pvol); updateMuteIcon(); });
$('#pmute').addEventListener('click', () => { S.muted = !S.muted; applyVolume(); updateMuteIcon(); });
function updateMuteIcon() {
  const ic = $('#pmute i');
  ic.className = 'lu ' + (S.muted || S.vol === 0 ? 'lu-volume-x' : S.vol < 40 ? 'lu-volume-1' : 'lu-volume-2');
}

/* keyboard */
document.addEventListener('keydown', (e) => {
  const tg = e.target;
  if (tg && tg.closest && tg.closest('input,textarea,select,[contenteditable]')) {
    if (e.key === 'Escape' && tg.blur) tg.blur();
    return;
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key;
  if (k === 'Escape') { setDetailOpen(false); setMenuOpen(false); const dd = $('#dlg'); if (dd && !dd.dataset.req) closeDialog(); }
  else if (k === ' ') {
    e.preventDefault();
    if (S.selected && S.selected.kind === 'video' && videoEl) toggleVideo(); else toggleAudio();
  } else if (k === 'ArrowRight' && S.now) { audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + 5); }
  else if (k === 'ArrowLeft' && S.now) { audio.currentTime = Math.max(0, audio.currentTime - 5); }
  else if (k === 'n' || k === 'т') step(1, false);
  else if (k === 'p' || k === 'з') step(-1, false);
  else if (k === 'm' || k === 'ь') { S.muted = !S.muted; applyVolume(); updateMuteIcon(); }
  else if (k === 'f' || k === 'а') { if (S.selected) toggleFav(S.selected); }
  else if (k === '/') { e.preventDefault(); $('#search').focus(); }
  else if (k === 'ArrowDown' || k === 'ArrowUp' || k === 'j' || k === 'k') {
    if (S.section === 'home' && !S.query.trim()) return;
    e.preventDefault();
    const list = visible();
    if (!list.length) return;
    const i = list.indexOf(S.selected);
    const dir = (k === 'ArrowDown' || k === 'j') ? 1 : -1;
    const next = list[Math.min(list.length - 1, Math.max(0, (i < 0 ? (dir > 0 ? 0 : list.length - 1) : i + dir)))];
    selectItem(next);
    const row = $(`#list .row[data-uid="${next.uid}"]`);
    if (row) row.scrollIntoView({ block: 'nearest' });
  }
});

/* fallback folder input (Firefox / Safari) */
$('#fallback').addEventListener('change', async (e) => {
  const files = Array.from(e.target.files || []);
  e.target.value = '';
  if (!files.length) return;
  S.handle = null; S.desk = null;
  S.source = 'local'; S.drive = null; GD.dead = false; hideReconnect();
  lsSet(srcKey(), '{"type":"local"}');
  setScanning(true, 'Reading folder…');
  const root = files[0].webkitRelativePath.split('/')[0];
  const entries = [];
  files.forEach((f) => {
    const segs = f.webkitRelativePath.split('/').slice(1);
    if (!segs.length || segs.some((s) => s.startsWith('.') || SKIP_DIRS.has(s))) return;
    entries.push({ path: segs.join('/'), name: f.name, file: f });
  });
  await loadVault(entries, root);
});

/* drag & drop folder */
['dragenter', 'dragover'].forEach((ev) => document.addEventListener(ev, (e) => { e.preventDefault(); document.body.classList.add('dragging'); }));
document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dragging'); });
document.addEventListener('drop', async (e) => {
  e.preventDefault();
  document.body.classList.remove('dragging');
  if (DESK) {
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    const p = f ? DESK.pathOf(f) : '';
    if (!p) { warn('Drop a folder'); return; }
    openDesk(p).catch(() => {});
    return;
  }
  const item = e.dataTransfer && e.dataTransfer.items && e.dataTransfer.items[0];
  if (!item || !item.getAsFileSystemHandle) { warn('Dropping a folder works in Chrome and Edge'); return; }
  try {
    const h = await item.getAsFileSystemHandle();
    if (h && h.kind === 'directory') { await idb.set('handle', h); S.saved = h; await openHandle(h); }
    else warn('Drop a folder, not a file');
  } catch (err) { console.error(err); }
});


/* ================= Google Drive ================= */
const GD_API = lsGet('console-gapi', 'https://www.googleapis.com');
const GD_SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
const gdScope = () => 'https://www.googleapis.com/auth/drive'; /* full access from the first sign-in: no second question when files are renamed, edited or deleted */
const GD_FOLDER = 'application/vnd.google-apps.folder';
const GD_SHORT = 'application/vnd.google-apps.shortcut';
const GD_DOC = 'application/vnd.google-apps.document';
const GD = { token: null, exp: 0, pending: null, timer: null, dead: false };
try { const t = JSON.parse(sessionStorage.getItem('console-gtoken') || 'null'); if (t && t.exp > Date.now()) { GD.token = t.token; GD.exp = t.exp; } } catch (e) { /* no saved token */ }
const gdClientId = () => lsGet('console-gclient', '') || (S.deskG && S.deskG.clientId) || '';
const gdValid = () => !!GD.token && Date.now() < GD.exp;

/* ---- service worker that streams Drive files ---- */
function pushToken() {
  try {
    const c = navigator.serviceWorker && navigator.serviceWorker.controller;
    if (c && GD.token) c.postMessage({ type: 'token', token: GD.token, exp: GD.exp, api: GD_API });
  } catch (e) { /* ignore */ }
}
async function onSwMsg(e) {
  const d = e.data || {};
  if (d.type !== 'need-token' || !e.ports[0]) return;
  try { if (!GD.dead && (d.force || !gdValid())) await gdToken(false); } catch (err) { showReconnect(); }
  e.ports[0].postMessage({ token: GD.token, exp: GD.exp, api: GD_API });
}
let swReady = null;
function ensureSW() {
  const okHost = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  if (!('serviceWorker' in navigator) || !okHost) return Promise.reject(new Error('Google Drive needs https or localhost (not a file:// page)'));
  if (swReady) return swReady;
  swReady = (async () => {
    navigator.serviceWorker.addEventListener('message', onSwMsg);
    const reg = await navigator.serviceWorker.register('sw.js');
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      /* a hard reload (Ctrl+F5) leaves the page without a controller: ask the worker to take it over */
      try { const w = reg.active || (await navigator.serviceWorker.ready).active; if (w) w.postMessage({ type: 'claim' }); } catch (e) { /* ignore */ }
      await new Promise((res) => { navigator.serviceWorker.addEventListener('controllerchange', res, { once: true }); setTimeout(res, 3000); });
    }
    if (!navigator.serviceWorker.controller) throw new Error('Reload the page once (press F5) and try again');
    pushToken();
  })();
  swReady.catch(() => { swReady = null; });
  return swReady;
}

let gisP = null;
function loadGIS() {
  if (window.google && google.accounts && google.accounts.oauth2) return Promise.resolve();
  if (gisP) return gisP;
  gisP = new Promise((res, rej) => {
    const s = document.createElement('script');
    const to = setTimeout(() => { s.remove(); rej(new Error('Google sign-in did not load. Check your connection and try again')); }, 12000);
    s.src = 'https://accounts.google.com/gsi/client';
    s.onload = () => { clearTimeout(to); res(); };
    s.onerror = () => { clearTimeout(to); s.remove(); rej(new Error('Could not load Google sign-in. Check your connection or ad blocker')); };
    document.head.appendChild(s);
  });
  gisP.catch(() => { gisP = null; });
  return gisP;
}
function gdSchedule() {
  clearTimeout(GD.timer);
  GD.timer = setTimeout(() => { gdToken(false).catch(() => {}); }, Math.max(30000, GD.exp - Date.now() - 120000));
}
const GD_ERR = {
  popup_closed: 'The Google window was closed before signing in',
  popup_failed_to_open: 'The Google window was blocked. Allow pop-ups for this site and press Connect again',
  access_denied: 'Google access was denied. Add your account as a test user or publish the app',
  interaction_required: 'Google needs you to sign in again',
  immediate_failed: 'Google needs you to sign in again',
  invalid_client: 'Google rejected the Client ID. Check that it is copied exactly'
};
const gdMsg = (k, fallback) => GD_ERR[k] || fallback || 'Google sign-in failed';
function gdApply(token, expiresIn) {
  GD.token = token; GD.dead = false;
  GD.exp = Date.now() + Math.max(60, (expiresIn || 3600) - 90) * 1000;
  try { sessionStorage.setItem('console-gtoken', JSON.stringify({ token: GD.token, exp: GD.exp })); } catch (e) { /* ignore */ }
  pushToken();
  gdSchedule();
  hideReconnect();
}
/* desktop app: the long-lived sign-in is kept by the app itself, so renewing is silent and never expires on its own */
async function gdTokenDesk(interactive) {
  if (interactive && S.scanning) setStatus('Finish signing in in your browser. Press Esc to cancel', true);
  const limit = new Promise((res) => setTimeout(() => res({ ok: false, code: 'timeout', message: interactive ? 'Sign-in took too long. Try again' : 'Google sign-in needs a click' }), interactive ? 190000 : 25000));
  const r = await Promise.race([DESK.google.token(!!interactive, interactive === 'pick'), limit]);
  setStatus('', true);
  if (!r || !r.ok) throw Object.assign(new Error((r && r.message) || 'Google sign-in failed'), { quiet: !interactive || (r && r.code === 'needs_login'), code: r && r.code });
  gdApply(r.access_token, r.expires_in);
  setStatus('', true);
  return GD.token;
}
/* interactive = true opens the Google window and must be called straight from a click.
   Without a click the browser blocks that window, so a quiet attempt gets a short time limit instead of hanging. */
function gdToken(interactive) {
  if (GD.pending) return GD.pending;
  const p = DESK ? gdTokenDesk(interactive) : (async () => {
    const cid = gdClientId();
    if (!cid) throw new Error('Add your Google Client ID first');
    await loadGIS();
    return new Promise((resolve, reject) => {
      let done = false;
      const fin = (fn, v) => { if (done) return; done = true; clearTimeout(to); fn(v); };
      const to = setTimeout(() => fin(reject, Object.assign(new Error(interactive ? 'Google did not answer. Try again' : 'Google sign-in needs a click'), { quiet: !interactive })), interactive ? 180000 : 4000);
      try {
        const tc = google.accounts.oauth2.initTokenClient({
          client_id: cid,
          scope: gdScope(),
          callback: (r) => {
            if (r && r.access_token) { gdApply(r.access_token, r.expires_in); GD.wrote = true; fin(resolve, GD.token); }
            else fin(reject, new Error(gdMsg(r && r.error, r && (r.error_description || r.error))));
          },
          error_callback: (e) => fin(reject, new Error(gdMsg(e && e.type)))
        });
        tc.requestAccessToken(GD.consent ? { prompt: 'consent' } : interactive === 'pick' ? { prompt: 'select_account' } : Object.assign({ prompt: interactive ? '' : 'none' }, lsGet('console-gmail', '') ? { hint: lsGet('console-gmail', '') } : {}));
      } catch (e) { fin(reject, e); }
    });
  })();
  GD.pending = p;
  p.then(() => { GD.pending = null; }, () => { GD.pending = null; });
  return p;
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && DESK && GD.pending) DESK.google.cancel(); });
/* small button shown when the Google session ran out and could not be renewed quietly */
function showReconnect() {
  if (S.source !== 'drive') { hideReconnect(); return; } /* a local folder never needs Google */
  GD.dead = true;
  if ($('#gdBar')) return;
  const b = document.createElement('button');
  b.id = 'gdBar'; b.type = 'button'; b.className = 'gdbar';
  b.innerHTML = '<i class="fa-brands fa-google-drive"></i><span>Google session ended. Tap to reconnect</span>';
  b.addEventListener('click', async () => {
    b.disabled = true;
    try { await gdToken(true); location.reload(); }
    catch (e) { warn(e.message || 'Could not reconnect'); b.disabled = false; }
  });
  document.body.appendChild(b);
}
function hideReconnect() { const b = $('#gdBar'); if (b) b.remove(); }
async function gdFetch(url, opts, retry = true) {
  opts = opts || {};
  if (!gdValid()) {
    if (GD.dead) throw new Error('Google session ended');
    try { await gdToken(false); } catch (e) { showReconnect(); throw new Error('Google session ended'); }
  }
  const r = await fetch(url, Object.assign({}, opts, { headers: Object.assign({}, opts.headers || {}, { Authorization: 'Bearer ' + GD.token }) }));
  if (r.status === 401 && retry) { GD.token = null; try { sessionStorage.removeItem('console-gtoken'); } catch (e) { /* ignore */ } return gdFetch(url, opts, false); }
  if (!r.ok && r.status !== 206) { const e = new Error(r.status === 404 ? 'Folder not found or no access' : 'Google Drive error ' + r.status); e.status = r.status; throw e; }
  return r;
}

/* behaves like a File for the rest of the app, but reads from Drive */
class DriveFile {
  constructor(m) {
    this.id = m.id; this.name = m.name; this.mime = m.mimeType || ''; this.parent = (m.parents && m.parents[0]) || '';
    this.isDoc = this.mime === GD_DOC;
    this.size = Number(m.size) || 0;
    this.lastModified = Date.parse(m.modifiedTime) || 0;
    this.type = this.isDoc ? 'text/plain' : this.mime;
  }
  get base() { return GD_API + '/drive/v3/files/' + this.id; }
  /* same-origin address served by sw.js, which adds the sign-in and supports seeking */
  url() { return new URL('drive-file/' + this.id + '?s=' + this.size + '&t=' + encodeURIComponent(this.mime || 'application/octet-stream'), document.baseURI).href; }
  async _get(range) {
    const u = this.isDoc ? this.base + '/export?mimeType=text%2Fplain' : this.base + '?alt=media&supportsAllDrives=true';
    return gdFetch(u, range ? { headers: { Range: range } } : {});
  }
  async text() { return (await this._get()).text(); }
  async arrayBuffer() { return (await this._get()).arrayBuffer(); }
  slice(a, b) {
    const self = this;
    return { arrayBuffer: async () => (self.isDoc ? new ArrayBuffer(0) : (await self._get('bytes=' + a + '-' + (b - 1))).arrayBuffer()) };
  }
}
DriveFile.prototype.remote = true;

/* lists the children of several folders in one request (much faster than one request per folder) */
async function gdListOnce(ids) {
  const out = [];
  let page = '';
  const q = encodeURIComponent('(' + ids.map((i) => "'" + i + "' in parents").join(' or ') + ') and trashed=false');
  const fields = encodeURIComponent('nextPageToken,files(id,name,mimeType,size,modifiedTime,parents,shortcutDetails)');
  do {
    const url = GD_API + '/drive/v3/files?q=' + q + '&fields=' + fields + '&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true' + (page ? '&pageToken=' + encodeURIComponent(page) : '');
    const j = await (await gdFetch(url)).json();
    out.push(...(j.files || []));
    page = j.nextPageToken || '';
  } while (page);
  return out;
}
/* Google sometimes leaves out "parents" for folders shared with you; then ask one folder at a time so the parent is known */
async function gdListMany(ids) {
  const out = await gdListOnce(ids);
  if (ids.length > 1 && out.some((m) => !(m.parents && m.parents.length))) {
    const all = [];
    for (const id of ids) for (const m of await gdListOnce([id])) all.push(Object.assign({}, m, { parents: [id] }));
    return all;
  }
  if (ids.length === 1) out.forEach((m) => { if (!(m.parents && m.parents.length)) m.parents = [ids[0]]; });
  return out;
}
async function gdWalk(rootId, onCount) {
  const entries = [];
  const prefix = new Map([[rootId, '']]);
  let level = [rootId];
  const seen = new Set([rootId]);
  while (level.length) {
    const chunks = [];
    for (let i = 0; i < level.length; i += 25) chunks.push(level.slice(i, i + 25));
    const next = [];
    let ci = 0;
    const worker = async () => {
      while (ci < chunks.length) {
        const items = await gdListMany(chunks[ci++]);
        for (const m of items) {
          if (m.name.startsWith('.') || SKIP_DIRS.has(m.name)) continue;
          const par = (m.parents || []).find((p) => prefix.has(p));
          if (par === undefined) continue;
          const pre = prefix.get(par);
          let mm = m;
          if (m.mimeType === GD_SHORT && m.shortcutDetails) mm = Object.assign({}, m, { id: m.shortcutDetails.targetId, mimeType: m.shortcutDetails.targetMimeType || '' });
          if (mm.mimeType === GD_FOLDER) {
            if (!seen.has(mm.id)) { seen.add(mm.id); prefix.set(mm.id, pre + m.name + '/'); next.push(mm.id); }
            continue;
          }
          let name = m.name;
          if (mm.mimeType === GD_DOC) { if (!TEXT.has(extOf(name))) name += '.txt'; }
          else if ((mm.mimeType || '').startsWith('application/vnd.google-apps.')) continue; /* sheets, slides… */
          entries.push({ path: pre + name, name, file: new DriveFile(Object.assign({}, mm, { name })) });
        }
        onCount(entries.length);
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    level = next;
  }
  return entries;
}
const gdSig = (entries) => entries.map((e) => e.path + '|' + e.file.id + '|' + e.file.lastModified + '|' + e.file.size).sort().join('\n');
const gdPack = (entries) => entries.map((e) => ({ path: e.path, name: e.name, m: { id: e.file.id, parents: e.file.parent ? [e.file.parent] : [], name: e.name, mimeType: e.file.mime, size: String(e.file.size), modifiedTime: new Date(e.file.lastModified).toISOString() } }));
function gdFolderId(s) {
  s = String(s || '').trim();
  const m = s.match(/\/folders\/([\w-]{10,})/) || s.match(/[?&]id=([\w-]{10,})/);
  if (m) return m[1];
  return /^[\w-]{10,}$/.test(s) ? s : '';
}
/* explains an empty result: which Google account is signed in and what Drive returned for the folder */
async function gdWhyEmpty(id) {
  let who = '', info = '';
  try { const u = (await (await gdFetch(GD_API + '/drive/v3/about?fields=user(emailAddress)')).json()).user; if (u && u.emailAddress) { who = u.emailAddress; lsSet('console-gmail', who); } } catch (e) { /* ignore */ }
  try {
    const items = await gdListOnce([id]);
    const f = items.filter((m) => m.mimeType === GD_FOLDER).length;
    info = items.length ? 'The folder has ' + items.length + ' items (' + f + ' folders), but none are music, video or text files the console can read.' : 'Drive shows this folder as empty for this account.';
  } catch (e) { info = 'Could not read the folder.'; }
  return (who ? 'Signed in as ' + who + '. ' : '') + info + ' If this is the wrong account, press Connect and choose another.';
}
/* After an instant open from the cache, quietly check Drive and redraw only if something changed */
async function refreshDriveInBackground(id, cached) {
  try {
    if (!gdValid()) { if (GD.dead) return; await gdToken(false); }
    pushToken();
    const entries = await gdWalk(id, () => {});
    if (S.source !== 'drive' || !S.drive || S.drive.id !== id) return;
    if (gdSig(entries) === cached.sig) return;
    await idb.set('dlist:' + id, { name: cached.name, sig: gdSig(entries), entries: gdPack(entries) });
    await loadVault(entries, cached.name, 'g:' + id);
  } catch (e) { if (!gdValid()) showReconnect(); /* offline or signed out: the cached view stays */ }
}
async function openDrive(id, interactive, quiet, fresh) {
  /* the Google window must open straight from the click, before any waiting */
  let tokP = null;
  if (interactive === 'pick') { GD.token = null; GD.dead = false; try { sessionStorage.removeItem('console-gtoken'); } catch (e) { /* ignore */ } }
  if (interactive && !gdValid()) { tokP = gdToken(interactive); tokP.catch(() => {}); }
  setScanning(true, 'Connecting to Google Drive…');
  const dog = setTimeout(() => { if (S.scanning && !S.vault) { setScanning(false); if (isLocked()) openSourceDialog(true, 'This is taking too long. Check your connection and press Connect again'); } }, 60000);
  try {
    if (tokP) await tokP;
    const cached = fresh ? null : await idb.get('dlist:' + id);
    if (cached && cached.entries && cached.entries.length) {
      setStatus('Opening your library…');
      if (!gdValid() && !GD.dead) { try { await gdToken(false); } catch (e) { GD.dead = true; } }
      await ensureSW();
      S.handle = null; S.desk = null; S.source = 'drive'; S.drive = { id, name: cached.name };
      lsSet(srcKey(), JSON.stringify({ type: 'drive', id, name: cached.name }));
      const entries = cached.entries.map((e) => ({ path: e.path, name: e.name, file: new DriveFile(e.m) }));
      await loadVault(entries, cached.name, 'g:' + id);
      if (GD.dead) showReconnect(); else refreshDriveInBackground(id, cached);
      return;
    }
    if (!gdValid()) {
      if (!interactive && !DESK) throw Object.assign(new Error('Sign in to Google to open your library'), { needsClick: true });
      try { await gdToken(interactive); }
      catch (e) { if (!interactive) throw Object.assign(new Error('Sign in to Google to open your library'), { needsClick: true }); throw e; }
    }
    await ensureSW();
    pushToken();
    setStatus('Reading Google Drive…');
    const meta = await (await gdFetch(GD_API + '/drive/v3/files/' + id + '?fields=name,mimeType&supportsAllDrives=true')).json();
    if (meta.mimeType !== GD_FOLDER) throw new Error('That link is not a folder');
    const entries = await gdWalk(id, () => {});
    if (!entries.length) throw new Error(await gdWhyEmpty(id));
    S.handle = null; S.desk = null; S.source = 'drive'; S.drive = { id, name: meta.name };
    gdFetch(GD_API + '/drive/v3/about?fields=user(emailAddress)').then((r) => r.json()).then((j) => { if (j.user && j.user.emailAddress) lsSet('console-gmail', j.user.emailAddress); }).catch(() => {});
    lsSet(srcKey(), JSON.stringify({ type: 'drive', id, name: meta.name }));
    idb.set('dlist:' + id, { name: meta.name, sig: gdSig(entries), entries: gdPack(entries) });
    await loadVault(entries, meta.name, 'g:' + id);
  } catch (e) {
    console.error(e);
    setScanning(false);
    renderList();
    const msg = e.message === 'Google session ended' ? 'Google session ended. Press Connect to sign in again' : (e.message || 'Could not open Google Drive');
    if (isLocked()) openSourceDialog(true, (e.needsClick || (quiet && e.quiet)) ? 'Sign in to Google to open your library' : msg);
    else if (!quiet) warn(msg);
    throw e;
  } finally { clearTimeout(dog); }
}

/* ---- source dialog: This Computer / Google Drive ---- */
function closeDialog() { const d = $('#dlg'); if (d) d.remove(); }
function openSourceDialog(required, note) {
  closeDialog();
  const link = S.drive ? 'https://drive.google.com/drive/folders/' + S.drive.id : '';
  const d = document.createElement('div');
  d.className = 'dlg' + (required ? ' solid' : ''); d.id = 'dlg';
  if (required) addCopy(d);
  if (required) d.dataset.req = '1';
  d.innerHTML = `<div class="dlg-box src" role="dialog" aria-label="Choose Source">
    <div class="dlg-h"><div><h3>Choose Source</h3><p class="dlg-sub">Where are your files? You can change this later</p></div></div>
    <div class="dlg-opts">
      <button class="ghost" data-d="local"><i class="fa-solid fa-computer"></i>This Computer</button>
      <button class="ghost ${S.source === 'drive' || (!DESK && gdClientId()) ? 'on' : ''}" data-d="drive"><i class="fa-brands fa-google-drive"></i>Google Drive</button>
    </div>
    <div class="slide ${S.source === 'drive' || (!DESK && gdClientId()) ? 'open' : ''}" id="dgWrap" ${S.source === 'drive' || (!DESK && gdClientId()) ? '' : 'inert'}><div class="dlg-drive" id="dgForm">
      ${DESK ? '' : `<label>OAuth Client ID<input id="dgClient" type="text" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="123456789-abc.apps.googleusercontent.com" value="${esc(gdClientId())}" autocomplete="off"></label>`}
      <p class="dlg-sub dlg-hint">Sign in with Google, then choose any folder</p>
      <p class="auth-err" id="dgErr" ${note ? '' : 'hidden'}>${esc(note || '')}</p>
      <button class="primary" data-d="connect"><i class="fa-brands fa-google-drive"></i>Sign In With Google</button>
      <button class="linkbtn" data-d="uselink" type="button">Or paste a folder link</button>
      <div class="slide" id="dgLinkWrap" inert><div><label>Folder Link<input id="dgLink" type="text" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="https://drive.google.com/drive/folders/…" value="${esc(link)}" autocomplete="off"></label></div></div>
    </div></div>
    ${required && S.saved ? `<button class="linkbtn" data-d="resume"><i class="fa-solid fa-clock-rotate-left"></i>Continue: ${esc(S.saved.name)}</button>` : ''}
  </div>`;
  document.body.appendChild(d);
  d.addEventListener('click', (e) => {
    if (e.target === d) { if (!required) closeDialog(); return; }
    const b = e.target.closest('[data-d]');
    if (!b) return;
    const act = b.dataset.d;
    if (act === 'close') closeDialog();
    else if (act === 'local') {
      if (DESK) { pickLocal(); return; } /* the dialog closes by itself once the folder is open */
      if (required && !window.showDirectoryPicker) { pickLocal(); return; } /* keep the dialog until the folder arrives */
      closeDialog();
      pickLocal().then((r) => { if (r === 'cancel' && isLocked()) openSourceDialog(true); });
    }
    else if (act === 'resume') {
      closeDialog();
      continueSaved().then(() => { if (isLocked() && !S.vault) openSourceDialog(true); });
    }
    else if (act === 'drive') {
      const w = $('#dgWrap');
      w.classList.add('open'); w.removeAttribute('inert');
      d.querySelectorAll('.dlg-opts .ghost').forEach((x) => x.classList.toggle('on', x === b));
      if (!DESK) loadGIS().catch(() => {});
      setTimeout(() => { const l = $('#dgLink'); if (l && !l.value) l.focus(); }, 380);
    }
    else if (act === 'uselink') {
      const w = $('#dgLinkWrap');
      w.classList.toggle('open'); if (w.classList.contains('open')) { w.removeAttribute('inert'); setTimeout(() => $('#dgLink').focus(), 380); } else w.setAttribute('inert', '');
    }
    else if (act === 'connect') {
      const cid = DESK ? 'built-in' : $('#dgClient').value.trim().replace(/\s+/g, '').replace(/[\u200b-\u200d\ufeff]/g, '');
      const linkId = gdFolderId($('#dgLink').value);
      if (!cid) { warn('Paste your OAuth Client ID'); return; }
      if (!DESK) lsSet('console-gclient', cid);
      b.disabled = true;
      if (linkId && $('#dgLinkWrap').classList.contains('open')) { closeDialog(); openDrive(linkId, 'pick').catch(() => {}); return; }
      /* sign in first (straight from the click), then choose the folder inside the console */
      GD.token = null; GD.dead = false;
      try { sessionStorage.removeItem('console-gtoken'); } catch (x) { /* ignore */ }
      gdToken('pick').then(async () => { await ensureSW(); pushToken(); openFolderBrowser(required); })
        .catch((x) => { b.disabled = false; warn(x.message || 'Could not sign in to Google'); });
    }
  });
  if (!DESK && $('#dgWrap').classList.contains('open')) loadGIS().catch(() => {});
}

/* ---- choose a folder on Google Drive, after signing in ---- */
async function gdFolderList(kind, parent) {
  const out = [];
  let tok = '';
  do {
    const q = kind === 'shared' && !parent
      ? "sharedWithMe=true and mimeType='" + GD_FOLDER + "' and trashed=false"
      : "'" + (parent || 'root') + "' in parents and mimeType='" + GD_FOLDER + "' and trashed=false";
    const u = GD_API + '/drive/v3/files?pageSize=200&orderBy=name&supportsAllDrives=true&includeItemsFromAllDrives=true&fields=nextPageToken,files(id,name)&q=' + encodeURIComponent(q) + (tok ? '&pageToken=' + tok : '');
    const j = await (await gdFetch(u)).json();
    (j.files || []).forEach((f) => out.push(f));
    tok = j.nextPageToken || '';
  } while (tok);
  return out;
}
async function gdSharedDrives() {
  try { return (await (await gdFetch(GD_API + '/drive/v3/drives?pageSize=100&fields=drives(id,name)')).json()).drives || []; } catch (e) { return []; }
}
async function openFolderBrowser(required) {
  closeDialog();
  const d = document.createElement('div');
  d.className = 'dlg fb' + (required ? ' solid' : ''); d.id = 'dlg';
  if (required) addCopy(d);
  if (required) d.dataset.req = '1';
  d.innerHTML = `<div class="dlg-box src" role="dialog" aria-label="Choose a Folder">
    <div class="aq-top"><i class="fa-brands fa-pied-piper dlg-mark"></i></div>
    <div class="dlg-h"><div><h3>Choose a Folder</h3><p class="dlg-sub">Open the folder with your files and press Choose</p></div></div>
    <div class="fb-crumbs" id="fbCrumbs"></div>
    <div class="fb-list" id="fbList"></div>
    <div class="ask-btns"><button type="button" class="ghost" data-f="back"><i class="fa-solid fa-arrow-left"></i>Back</button><button type="button" class="primary" data-f="pick" disabled><i class="fa-solid fa-folder-open"></i>Choose This Folder</button></div>
  </div>`;
  document.body.appendChild(d);
  const st = { tab: 'my', stack: [], drives: [], seq: 0 };
  const tabs = [['my', 'My Drive'], ['shared', 'Shared With Me']];
  const drawTabs = () => {};
  const drawCrumbs = () => {
    const root = tabs.find((t) => t[0] === st.tab)[1];
    $('#fbCrumbs').innerHTML = [`<button type="button" data-c="-1">${esc(root)}</button>`].concat(st.stack.map((s2, i) => `<i class="fa-solid fa-chevron-right"></i><button type="button" data-c="${i}">${esc(s2.name)}</button>`)).join('');
    d.querySelector('[data-f="pick"]').disabled = st.tab === 'my' ? false : !st.stack.length;
  };
  const load = async () => {
    const my = ++st.seq, box = $('#fbList');
    drawTabs(); drawCrumbs();
    box.innerHTML = '<p class="fb-empty">Loading…</p>';
    let rows = [];
    try {
      if (st.tab === 'drives' && !st.stack.length) rows = st.drives.map((x) => ({ id: x.id, name: x.name, drive: true }));
      else rows = await gdFolderList(st.tab === 'shared' ? 'shared' : 'my', st.stack.length ? st.stack[st.stack.length - 1].id : '');
    } catch (e) { if (my === st.seq) box.innerHTML = '<p class="fb-empty">' + esc(e.message || 'Could not read Drive') + '</p>'; return; }
    if (my !== st.seq) return;
    box.innerHTML = rows.length ? rows.map((r) => `<button type="button" class="fb-row" data-id="${esc(r.id)}" data-n="${esc(r.name)}"><i class="fa-solid ${r.drive ? 'fa-hard-drive' : 'fa-folder-closed'}"></i><span>${esc(r.name)}</span><i class="fa-solid fa-chevron-right"></i></button>`).join('') : '<p class="fb-empty">No folders here</p>';
  };
  gdSharedDrives().then((dr) => { if (dr.length && d.isConnected) { st.drives = dr; tabs.push(['drives', 'Shared Drives']); drawTabs(); } });
  /* right click on the folder field switches between My Drive, Shared With Me and Shared Drives */
  $('#fbCrumbs').addEventListener('contextmenu', (e) => {
    e.preventDefault();
    openCtx(e.clientX, e.clientY, tabs.map(([k, l]) => ({ label: l, on: st.tab === k, run: () => { st.tab = k; st.stack = []; load(); } })));
  });
  d.addEventListener('click', (e) => {
    const c = e.target.closest('[data-c]');
    if (c) { st.stack = st.stack.slice(0, +c.dataset.c + 1); load(); return; }
    const r = e.target.closest('.fb-row');
    if (r) { st.stack.push({ id: r.dataset.id, name: r.dataset.n }); load(); return; }
    const f = e.target.closest('[data-f]');
    if (!f) return;
    if (f.dataset.f === 'back') { openSourceDialog(required); return; }
    if (f.dataset.f === 'pick') {
      f.disabled = true;
      (async () => {
        try {
          const id = st.stack.length ? st.stack[st.stack.length - 1].id : (await (await gdFetch(GD_API + '/drive/v3/files/root?fields=id')).json()).id;
          closeDialog();
          openDrive(id, false, false, true).catch(() => {});
        } catch (x) { f.disabled = false; warn(x.message || 'Could not open the folder'); }
      })();
    }
  });
  load();
}
function pickFolder() { openSourceDialog(); }


/* ================= profiles: sign in / create account (stored on this device) ================= */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const NICK_RX = /^[\p{L}\p{N}._-]{2,24}$/u;
const b64 = (u8) => btoa(String.fromCharCode(...u8));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
function getUsers() { try { return (JSON.parse(lsGet('console-users', '[]')) || []).map((u) => Object.assign(u, { nick: String(u.nick || '').replace(/^@+/, '') })); } catch (e) { return []; } }
function saveUsers(u) { lsSet('console-users', JSON.stringify(u)); }
async function hashPw(pw, salt) {
  if (!(window.crypto && crypto.subtle)) throw new Error('This browser cannot protect passwords (open the site over https or localhost)');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(salt), iterations: 150000 }, key, 256);
  return b64(new Uint8Array(bits));
}
function sessionUser() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem('console-session') || sessionStorage.getItem('console-session') || 'null'); } catch (e) { /* none */ }
  return s ? getUsers().find((u) => u.id === s.id) || null : null;
}
function rememberSession(user, remember) {
  try {
    localStorage.removeItem('console-session'); sessionStorage.removeItem('console-session');
    (remember ? localStorage : sessionStorage).setItem('console-session', JSON.stringify({ id: user.id }));
  } catch (e) { /* ignore */ }
}
async function signOut() {
  try { localStorage.removeItem('console-session'); sessionStorage.removeItem('console-session'); } catch (e) { /* ignore */ }
  try { audio.pause(); } catch (e) { /* ignore */ }
  setScanning(true, 'Signing out');
  setStatus('Signing out', true);
  await sleep(900);
  location.reload();
}
const displayName = (u) => (u.preferNick ? '@' + u.nick : (u.first + ' ' + u.last).trim());
function applyProfile() {
  const hb = $('#homeBtn');
  
  const lo = $('#logoutBtn');
  
}
/* the field shows @ only while there is something typed; the saved nickname never contains it */
const nickVal = (inp) => inp.value.replace(/[@\s]+/g, '');
function fixNick(inp) { const v = nickVal(inp), nv = v ? '@' + v : ''; if (inp.value !== nv) inp.value = nv; }
function showAuth() {
  return new Promise((resolve) => {
    closeDialog();
    const hasUsers = getUsers().length > 0;
    const d = document.createElement('div');
    d.className = 'dlg solid'; d.id = 'dlg'; d.dataset.req = '1'; addCopy(d);
    let mode = 'in';
    const arrow = '<button class="qgo" type="submit" aria-label="Continue"><i class="fa-solid fa-arrow-right"></i></button>';
    const build = () => {
      d.innerHTML = `<div class="dlg-box authq" role="dialog" aria-label="Account">
        <div class="aq-top"><i class="fa-brands fa-pied-piper dlg-mark"></i><div class="aq-step"><span id="aCount"></span></div></div>
        <form id="authForm" novalidate>
          <small class="aq-lab" id="aLab"></small>
          <h3 class="aq-h" id="aTitle"></h3>
          <div class="aq-stack">
            <div class="aq-pane" data-s="first"><div class="aq-row"><input id="aFirst" type="text" placeholder="Dean" autocomplete="given-name" maxlength="40" aria-label="First Name">${arrow}</div></div>
            <div class="aq-pane" data-s="last"><div class="aq-row"><input id="aLast" type="text" placeholder="Jane" autocomplete="family-name" maxlength="40" aria-label="Last Name">${arrow}</div></div>
            <div class="aq-pane" data-s="nick"><div class="aq-row ic"><i class="fa-solid fa-user"></i><input id="aNick" type="text" placeholder="@DeanJane" autocomplete="username" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="25" aria-label="Nickname">${arrow}</div></div>
            <div class="aq-pane" data-s="pass"><div class="aq-row ic"><i class="fa-solid fa-key"></i><input id="aPass" type="password" placeholder="Password" autocomplete="current-password" aria-label="Password">${arrow}</div></div>
            <div class="aq-pane" data-s="confirm"><div class="aq-row ic"><i class="fa-solid fa-key"></i><input id="aPass2" type="password" placeholder="Confirm Password" autocomplete="new-password" aria-label="Confirm Password">${arrow}</div></div>
          </div>
        </form>
        <div class="aq-mid"><button type="button" class="aq-back" id="aBack">Go Back</button></div>
        <div class="aq-foot"><p class="auth-swap"><span id="aSwapT"></span> <button type="button" id="aSwapB"></button></p><div class="aq-dots" id="aDots"></div></div>
      </div>`;
      const nick = $('#aNick');
      nick.addEventListener('input', () => fixNick(nick));
    };
    let steps = ['nick', 'pass'], at = 0;
    const seqFor = (up) => (up ? ['first', 'last', 'nick', 'pass', 'confirm'] : ['nick', 'pass']);
    const paint = (focus) => {
      const up = mode === 'up', name = steps[at], last = at === steps.length - 1;
      d.firstElementChild.classList.toggle('up', up);
      $('#aLab').textContent = up ? 'Create Account' : 'Sign In';
      $('#aTitle').textContent = { first: 'What is your first name?', last: 'And your last name?', confirm: 'Confirm your password', nick: up ? 'Choose a nickname' : 'What is your nickname?', pass: up ? 'Create a password' : 'And your password?' }[name];
      $('#aCount').textContent = (at + 1) + ' / ' + steps.length;
      $('#aBack').classList.toggle('on', at > 0);
      $('#aDots').innerHTML = steps.map((x, i) => `<i class="${i === at ? 'on' : ''}"></i>`).join('');
      d.querySelectorAll('.aq-pane').forEach((p) => {
        const i = steps.indexOf(p.dataset.s);
        const pos = i < 0 ? 'after' : i < at ? 'before' : i === at ? 'active' : 'after';
        p.dataset.pos = pos;
        if (pos === 'active') p.removeAttribute('inert'); else p.setAttribute('inert', '');
      });
      $('#aPass').autocomplete = up ? 'new-password' : 'current-password';
      $('#aSwapT').textContent = up ? 'Have An Account?' : "Don't Have An Account?";
      $('#aSwapB').textContent = up ? 'Sign In' : 'Sign Up';
      $('#aSwapB').dataset.m = up ? 'in' : 'up';
      if (focus) setTimeout(() => { const p = d.querySelector('.aq-pane[data-pos="active"] input'); if (p) p.focus(); }, 60);
    };
    const setMode = (m, first) => {
      mode = m; steps = seqFor(m === 'up'); at = 0;
      d.querySelectorAll('.aq-pane').forEach((p) => { p.style.transition = 'none'; });
      paint(true);
      void d.offsetWidth;
      d.querySelectorAll('.aq-pane').forEach((p) => { p.style.transition = ''; });
    };
    const err = (m) => { if (m) warn(m); };
    /* only latin letters, digits and punctuation: no Cyrillic in the sign-in fields */
    d.addEventListener('input', (e) => {
      const t = e.target;
      if (t && t.matches && t.matches('input[type=text],input[type=password]') && /[Ѐ-ԯ]/.test(t.value)) { const p = t.selectionStart; t.value = t.value.replace(/[Ѐ-ԯ]/g, ''); try { t.setSelectionRange(p - 1, p - 1); } catch (x) { /* ignore */ } }
    });
    d.addEventListener('click', (e) => {
      const b = e.target.closest('[data-m]');
      if (b && b.dataset.m !== mode) setMode(b.dataset.m);
      if (e.target.closest('#aBack') && at > 0) { at--; paint(true); }
    });
    /* each step checks only its own answer */
    const check = (name, users) => {
      const nick = nickVal($('#aNick')), pass = $('#aPass').value;
      if (name === 'first') {
        if (!$('#aFirst').value.trim()) throw new Error('Enter your first name');
      } else if (name === 'last') {
        if (!$('#aLast').value.trim()) throw new Error('Enter your last name');
      } else if (name === 'nick') {
        if (mode === 'in') { if (!nick) throw new Error('Enter your nickname'); }
        else {
          if (!NICK_RX.test(nick)) throw new Error('Nickname: 2–24 letters, digits, dot, dash or underscore');
          if (users.some((x) => x.nick.toLowerCase() === nick.toLowerCase())) throw new Error('This nickname is already taken');
        }
      } else if (mode === 'in') {
        if (!pass) throw new Error('Enter your password');
      } else if (name === 'pass') {
        if (pass.length < 6) throw new Error('Password must be at least 6 characters');
      } else if (pass !== $('#aPass2').value) throw new Error('Passwords do not match');
    };
    d.addEventListener('submit', async (e) => {
      e.preventDefault();
      const users = getUsers();
      const name = steps[at];
      try { check(name, users); } catch (ex) { err(ex.message); return; }
      if (at < steps.length - 1) { at++; paint(true); return; }
      const btns = d.querySelectorAll('.qgo');
      btns.forEach((b) => { b.disabled = true; });
      const nick = nickVal($('#aNick')), pass = $('#aPass').value, rem = true; /* the sign-in is always remembered */
      try {
        if (mode === 'in') {
          const u = users.find((x) => x.nick === nick);
          if (!u || (await hashPw(pass, u.salt)) !== u.hash) throw new Error('Wrong nickname or password');
          rememberSession(u, rem);
          d.remove(); resolve(u);
          return;
        }
        const first = $('#aFirst').value.trim(), last = $('#aLast').value.trim();
        const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
        const u = { id: 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), first, last, nick, preferNick: false, salt, hash: await hashPw(pass, salt), created: Date.now() };
        users.push(u); saveUsers(users);
        JUST_REGISTERED = true;
        rememberSession(u, rem);
        d.remove(); resolve(u);
      } catch (ex) {
        err(ex.message || 'Something went wrong');
        btns.forEach((b) => { b.disabled = false; });
        if (mode === 'in') { at = 1; paint(true); }
      }
    });
    document.body.appendChild(d);
    build();
    setMode('in', true);
  });
}

/* after sign-in: open the saved library, or ask where the files are */
async function enterApp(user) {
  S.user = user;
  S.secret = {}; S.memo = {}; S.scrollMemo = {}; S.visited = new Set(); S.dScroll = {}; S.dKey = '';
  applyProfile();
  setScanning(true);
  await sleep(350);
  if (JUST_REGISTERED) {
    JUST_REGISTERED = false;
    setStatus('Data processing', true);
    await sleep(1900);
    LD.sticky = ''; const lm = $('#loaderMsg'); if (lm) { lm.classList.remove('show'); lm.textContent = ''; }
  }
  let src = null;
  try {
    /* one-time: the folder saved before profiles had their own belongs to the first account */
    const old = lsGet('console-source', null);
    if (old !== null) {
      const first = getUsers()[0];
      if (first && first.id === user.id && lsGet(srcKey(), null) === null) lsSet(srcKey(), old);
      if (first && first.id === user.id) { try { localStorage.removeItem('console-source'); } catch (e) { /* ignore */ } }
    }
    const pend = lsGet('console-source-setup', null);
    if (pend !== null && lsGet(srcKey(), null) === null) { lsSet(srcKey(), pend); try { localStorage.removeItem('console-source-setup'); } catch (e) { /* ignore */ } }
  } catch (e) { /* ignore */ }
  try { src = JSON.parse(lsGet(srcKey(), 'null')); } catch (e) { /* ignore */ }
  if (src && src.type === 'drive' && src.id) {
    S.source = 'drive'; S.drive = { id: src.id, name: src.name || 'Google Drive' };
    try { await openDrive(src.id, false, true); return; } catch (e) { return; } /* openDrive reopens the chooser on failure */
  }
  if (src && src.type === 'desk' && DESK && src.path) {
    try { await openDesk(src.path); } catch (e) { /* openDesk reopens the chooser on failure */ }
    return;
  }
  const h = DESK ? null : await idb.get('handle');
  if (h) {
    S.saved = h;
    let state = 'prompt';
    try { state = await h.queryPermission({ mode: 'read' }); } catch (e) { /* needs a gesture */ }
    if (state === 'granted') { await openHandle(h); return; }
  }
  await sleep(1100); /* a calm moment of the plain loader before the first question */
  setScanning(false);
  openSourceDialog(true);
}

/* ================= theme / boot ================= */
function applyTheme() {
  document.documentElement.setAttribute('data-theme', S.theme);
  $('#themeBtn i').className = 'fa-solid ' + (S.theme === 'dark' ? 'fa-circle-half-stroke' : 'fa-moon');
  drawWave();
}

async function continueSaved() {
  if (S.source === 'drive' && S.drive) { try { await openDrive(S.drive.id, true); } catch (e) { /* already reported */ } return; }
  const h = S.saved;
  if (!h) return;
  try {
    const p = await h.requestPermission({ mode: 'read' });
    if (p !== 'granted') { warn('No access to the folder'); return; }
    await openHandle(h);
  } catch (e) { console.error(e); warn('Could not open the folder'); }
}

/* The browser only lets a page re-open a saved folder after a user gesture.
   So: the very first click or key press anywhere reopens the last folder. */
function armAutoResume() {
  if (S.vault || (!S.saved && !S.drive)) return;
  const evs = ['pointerdown', 'keydown'];
  const off = () => evs.forEach((ev) => document.removeEventListener(ev, onGesture, true));
  function onGesture(e) {
    off();
    if (S.vault) return;
    if (e.target && e.target.closest && e.target.closest('[data-act="open"],#folderBtn')) return; /* they chose a new folder */
    if (e.type === 'keydown' && (e.key === 'Tab' || e.key === 'Shift' || e.key === 'Escape')) return;
    continueSaved();
  }
  evs.forEach((ev) => document.addEventListener(ev, onGesture, true));
}

async function boot() {
  try { await boot1(); } finally { setScanning(false); }
}
async function boot1() {
  applyTheme();
  pvol.value = S.vol / VOL_STEP; setFill(pvol); updateMuteIcon(); applyVolume();
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* ignore */ }
  renderAll();
  fitBrand();
  const lo = $('#logoutBtn'); if (lo) lo.addEventListener('click', signOut);
  /* a setup link (#setup=...) copied from another device fills in the Client ID and folder */
  try {
    const m = location.hash.match(/^#setup=(.+)$/);
    if (m) {
      const d = JSON.parse(atob(m[1]));
      if (d.c && d.f) {
        lsSet('console-gclient', String(d.c));
        lsSet('console-source-setup', JSON.stringify({ type: 'drive', id: String(d.f), name: 'Google Drive' }));
      }
      history.replaceState(null, '', location.pathname + location.search);
    }
  } catch (e) { /* ignore a broken link */ }
  if (DESK) { try { S.deskG = await DESK.google.status(); } catch (e) { S.deskG = null; } }
  document.body.classList.add('locked');
  const fresh = !sessionUser();
  if (fresh) setStatus('Preparing for launch', true);
  await sleep(fresh ? 1800 : 450); /* a short, quiet preloader before the sign-in form */
  let user = sessionUser();
  if (!user) { setScanning(false); user = await showAuth(); }
  await enterApp(user);
}
ldStart(false);
boot();

/* ================= Upload: new files into the library (desktop folder or Google Drive) ================= */
const GD_UP = 'https://www.googleapis.com/upload/drive/v3/files';
const UP_FIELDS = 'id,name,mimeType,size,modifiedTime,parents';
const UP_ROOT = { lyrics: 'Lyrics', demo: 'Demos', disc: 'Discography', video: 'Videos', docs: 'Docs' };
const UP_SECS = new Set(Object.keys(UP_ROOT));
const UP_MENU = { lyrics: 'Lyrics', demo: 'Demo', disc: 'Album', docs: 'Document', video: 'Video' };
const UP_LABEL = { lyrics: 'Lyrics', demo: 'Demo', disc: 'Track', docs: 'Document', video: 'Video' };
const AUDIO_ACCEPT = '.mp3,.wav,.flac,.m4a,.aac,.ogg,.opus,audio/*';
const UP_CFG = {
  lyrics: [{ id: 'title', label: 'Title', req: 1 }, { id: 'album', label: 'Album' }, { id: 'text', label: 'Lyrics', type: 'area', req: 1 }],
  demo: [{ id: 'title', label: 'Title', req: 1 }, { id: 'file', label: 'Audio', type: 'file', accept: AUDIO_ACCEPT, kinds: AUDIO, req: 1 }, { id: 'album', label: 'Album' }, { id: 'cover', label: 'Cover', type: 'file', accept: '.jpg,.jpeg,.png,image/jpeg,image/png', kinds: IMAGE }],
  disc: [{ id: 'title', label: 'Title', req: 1 }, { id: 'type', label: 'Type', type: 'seg', opts: ['Single', 'EP', 'Compilation', 'Album'], def: 'Album' }, { id: 'album', label: 'Album Name' }, { id: 'num', label: 'Number', type: 'num' }, { id: 'file', label: 'Audio', type: 'file', accept: AUDIO_ACCEPT, kinds: AUDIO, req: 1 }, { id: 'cover', label: 'Cover', type: 'file', accept: '.jpg,.jpeg,.png,image/jpeg,image/png', kinds: IMAGE }],
  docs: [{ id: 'title', label: 'Title', req: 1 }, { id: 'folder', label: 'Folder', type: 'combo', req: 1 }, { id: 'text', label: 'Text', type: 'area', req: 1 }],
  video: [{ id: 'title', label: 'Title', req: 1 }, { id: 'kind', label: 'Folder', type: 'seg', opts: ['Video', 'Lyric Video'], def: 'Video' }, { id: 'album', label: 'Album' }, { id: 'file', label: 'Video', type: 'file', accept: '.mp4,.m4v,.mov,.webm,.mkv,video/*', kinds: VIDEO, req: 1 }]
};
const lcT = (s) => String(s || '').trim().toLowerCase();
const cleanName = (s) => String(s || '').replace(FILE_ILLEGAL, '').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '');
const upMime = (f, ext) => (f && f.type) || DESK_MIME[ext] || 'application/octet-stream';

/* where a section lives in this library (its existing folder), or the default name */
function upRoot(sec) {
  const cnt = new Map();
  S.base.forEach((it) => {
    if (it.section !== sec || it.kind === 'image') return;
    const segs = it.dir ? it.dir.split('/') : [];
    let r = '';
    if (sec === 'docs') { const i = segs.findIndex((s) => RX.docsRoot.test(s)); if (i >= 0) r = segs.slice(0, i + 1).join('/'); } /* the Docs folder itself: the folders inside it are the groups */
    else if (sec === 'disc') { const i = segs.findIndex((s) => has(RX.disc, s)); if (i >= 0 && RX.discContainer.test(segs[i])) r = segs.slice(0, i + 1).join('/'); }
    else { const rx = sec === 'lyrics' ? RX.lyrics : sec === 'demo' ? RX.demo : RX.videoDir; const i = segs.findIndex((s) => rx.test(s)); if (i >= 0) r = segs.slice(0, i + 1).join('/'); }
    if (r) cnt.set(r, (cnt.get(r) || 0) + 1);
  });
  let best = '', n = 0;
  cnt.forEach((c, r) => { if (c > n) { best = r; n = c; } });
  return best || UP_ROOT[sec];
}
/* an album folder that already exists (it may sit inside Early Demos, Unreleased Lyrics...), matched by name */
function upFindAlbum(sec, root, album) {
  const want = lcT(album), cnt = new Map(), rd = root.split('/').length;
  S.base.forEach((it) => {
    if (it.section !== sec || it.kind === 'image') return;
    let dirs = [];
    if (sec === 'disc') { const k = it.kind === 'audio' ? albumKey(it) : null; if (k) dirs = [k]; }
    else { const segs = it.dir ? it.dir.split('/') : []; for (let n = rd + 1; n <= segs.length; n++) dirs.push(segs.slice(0, n).join('/')); }
    dirs.forEach((d) => { if ((d + '/').startsWith(root + '/') && lcT(d.slice(d.lastIndexOf('/') + 1)) === want) cnt.set(d, (cnt.get(d) || 0) + 1); });
  });
  let best = '', n = 0;
  cnt.forEach((c, d) => { if (c > n || (c === n && best && d.length < best.length)) { best = d; n = c; } });
  return best;
}
const upSecretDir = (d) => Object.values(SECRET).some((k) => d.split('/').some((s) => k.rx.test(s)));

/* what will be written, and where; throws a readable message when something is wrong */
function upPlan(sec, v) {
  const tasks = [], notes = [];
  const have = new Set(S.base.map((i) => i.path.toLowerCase()));
  const title = cleanName(v.title);
  if (!title) throw new Error('Enter a title');
  const root = upRoot(sec);
  let album = cleanName(v.album);
  let dir = root, albumDir = '', main = '', meta = null;
  if (sec === 'disc') {
    if (!album && v.type === 'Single') album = title;
    if (!album) throw new Error('Enter the album name');
  }
  if (sec === 'docs') {
    const fo = cleanName(v.folder);
    if (!fo) throw new Error('Enter the folder');
    const known = groupNames('docs').find((n) => lcT(n) === lcT(fo));
    dir = root + '/' + (known || fo);
  }
  if (album && sec !== 'docs') {
    albumDir = upFindAlbum(sec, root, album) || root + '/' + album;
    dir = albumDir;
  }
  if (sec === 'video') {
    const lyric = v.kind === 'Lyric Video';
    if (albumDir) {
      const rx = lyric ? RX.lyricvideo : /^(videos?|видео|клипы?)$/i;
      let sub = '';
      S.base.forEach((it) => { if (!sub && it.kind === 'video' && it.dir.startsWith(albumDir + '/')) { const s = it.dir.slice(albumDir.length + 1).split('/')[0]; if (rx.test(s) && (lyric || !RX.lyricvideo.test(s))) sub = s; } });
      dir = albumDir + '/' + (sub || (lyric ? 'Lyric Videos' : 'Videos'));
    } else if (lyric) dir = root + '/Lyric Videos';
  }
  const add = (name, data, mime, kind) => {
    const rel = dir + '/' + name;
    if (have.has(rel.toLowerCase())) throw new Error('"' + name + '" already exists in that folder');
    have.add(rel.toLowerCase());
    tasks.push({ rel, name, data, mime, kind });
    return rel;
  };
  if (sec === 'lyrics' || sec === 'docs') {
    if (!String(v.text || '').trim()) throw new Error(sec === 'lyrics' ? 'Enter the lyrics' : 'Enter the text');
    main = add(title + '.txt', new Blob([String(v.text).replace(/\r\n?/g, '\n')], { type: 'text/plain' }), 'text/plain; charset=UTF-8', 'text');
  } else {
    const f = v.file; if (!f) throw new Error(sec === 'video' ? 'Choose a video file' : 'Choose an audio file');
    const ext = extOf(f.name);
    if (!(sec === 'video' ? VIDEO : AUDIO).has(ext)) throw new Error('This file type is not supported');
    let name = title;
    if (sec === 'disc') { const n = parseInt(v.num, 10); if (n > 0 && n < 1000) name = String(n).padStart(2, '0') + ' ' + title; }
    main = add(name + '.' + ext, f, upMime(f, ext), sec === 'video' ? 'video' : 'audio');
    if (sec === 'disc') main = albumDir; /* the new track shows inside its album */
  }
  if (v.cover && albumDir) {
    const ext = extOf(v.cover.name);
    if (!IMAGE.has(ext)) throw new Error('The cover must be a picture');
    const old = S.base.some((i) => i.kind === 'image' && i.dir === albumDir);
    if (old) notes.push('The album already has a cover, so the new one was skipped');
    else add('cover.' + ext, v.cover, upMime(v.cover, ext), 'image');
  } else if (v.cover && !albumDir) notes.push('A cover needs an album');
  if (sec === 'disc') meta = { path: albumDir, type: v.type };
  return { tasks, notes, main, meta, secret: upSecretDir(dir) };
}

/* ---- writing: desktop folder ---- */
async function upPutDesk(task, prog) {
  const info = await DESK.info();
  const CH = 4 * 1024 * 1024, blob = task.data instanceof Blob ? task.data : new Blob([task.data]);
  let off = 0, first = true, r;
  do {
    const buf = new Uint8Array(await blob.slice(off, off + CH).arrayBuffer());
    r = await DESK.file.put(task.rel, buf, first);
    if (!r || !r.ok) { if (!first) await DESK.file.discard(task.rel); throw new Error((r && r.message) || 'Could not save the file'); }
    first = false; off += CH; prog(Math.min(1, off / (blob.size || 1)));
  } while (off < blob.size);
  return { path: task.rel, name: task.name, file: new DeskFile(info.fileBase, { p: task.rel, s: r.s, m: r.m }) };
}
/* ---- writing: Google Drive ---- */
const GD_NEWDIRS = new Map();
async function gdFindChild(parent, name) {
  const q = "'" + parent + "' in parents and name='" + name.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "' and mimeType='" + GD_FOLDER + "' and trashed=false";
  const j = await (await gdFetch(GD_API + '/drive/v3/files?q=' + encodeURIComponent(q) + '&fields=files(id)&pageSize=2&supportsAllDrives=true&includeItemsFromAllDrives=true')).json();
  return (j.files && j.files[0] && j.files[0].id) || '';
}
async function gdEnsureDir(rel) {
  const known = new Map([['', S.drive.id]]);
  S.base.forEach((it) => { if (it.file && it.file.parent && it.dir) known.set(it.dir.toLowerCase(), it.file.parent); });
  let id = S.drive.id, cur = '';
  for (const seg of rel.split('/').filter(Boolean)) {
    cur = cur ? cur + '/' + seg : seg;
    const k = cur.toLowerCase(), ck = S.drive.id + '|' + k;
    let nid = known.get(k) || GD_NEWDIRS.get(ck) || '';
    if (!nid) nid = await gdFindChild(id, seg);
    if (!nid) {
      const r = await gdFetch(GD_API + '/drive/v3/files?supportsAllDrives=true&fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: seg, mimeType: GD_FOLDER, parents: [id] }) });
      nid = (await r.json()).id;
    }
    GD_NEWDIRS.set(ck, nid); id = nid;
  }
  return id;
}
async function gdUploadFile(parent, name, blob, mime, prog) {
  const meta = { name, parents: [parent] };
  if (blob.size <= 5 * 1024 * 1024) {
    const b = 'cx' + Math.random().toString(36).slice(2);
    const body = new Blob(['--' + b + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(meta) + '\r\n--' + b + '\r\nContent-Type: ' + mime + '\r\n\r\n', blob, '\r\n--' + b + '--']);
    const r = await gdFetch(GD_UP + '?uploadType=multipart&supportsAllDrives=true&fields=' + UP_FIELDS, { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b }, body });
    prog(1); return r.json();
  }
  const init = await gdFetch(GD_UP + '?uploadType=resumable&supportsAllDrives=true&fields=' + UP_FIELDS, { method: 'POST', headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': mime, 'X-Upload-Content-Length': String(blob.size) }, body: JSON.stringify(meta) });
  const loc = init.headers.get('Location');
  if (!loc) throw new Error('Google Drive did not start the upload');
  const CH = 8 * 1024 * 1024;
  let off = 0;
  while (off < blob.size) {
    const end = Math.min(off + CH, blob.size);
    const r = await fetch(loc, { method: 'PUT', headers: { 'Content-Range': 'bytes ' + off + '-' + (end - 1) + '/' + blob.size }, body: blob.slice(off, end) });
    if (r.status === 308) { const m = /bytes=0-(\d+)/.exec(r.headers.get('Range') || ''); off = m ? Number(m[1]) + 1 : end; }
    else if (r.ok) { prog(1); return r.json(); }
    else throw new Error('Google Drive stopped the upload (' + r.status + ')');
    prog(Math.min(1, off / blob.size));
  }
  throw new Error('Google Drive did not finish the upload');
}
async function upPutDrive(task, prog) {
  const parent = await gdEnsureDir(dirOf(task.rel));
  const blob = task.data instanceof Blob ? task.data : new Blob([task.data]);
  const m = await gdUploadFile(parent, task.name, blob, task.mime, prog);
  return { path: task.rel, name: task.name, file: new DriveFile(Object.assign({ parents: [parent], mimeType: task.mime.split(';')[0] }, m, { name: task.name })) };
}
const upCanWrite = () => !!((DESK && S.desk) || (S.source === 'drive' && S.drive));

async function runUpload(sec, v, onProg) {
  if (!upCanWrite()) throw new Error('Upload works with the desktop app and with Google Drive');
  const plan = upPlan(sec, v);
  const drv = !(DESK && S.desk);
  if (drv && !(await gdWriteReady())) throw new Error('Google Drive needs your permission to add files');
  const made = [];
  for (let i = 0; i < plan.tasks.length; i++) {
    const t = plan.tasks[i];
    const prog = (f) => onProg(i, plan.tasks.length, f, t.name);
    prog(0);
    made.push(await (drv ? upPutDrive(t, prog) : upPutDesk(t, prog)));
  }
  if (plan.meta) {
    S.meta.atype = S.meta.atype || {};
    if (plan.meta.type === 'Album') delete S.meta.atype[plan.meta.path]; else S.meta.atype[plan.meta.path] = plan.meta.type;
    saveMeta();
  }
  buildBase(S.base.map((i) => ({ path: i.path, name: i.name, file: i.file })).concat(made));
  applyLocalChange(!plan.secret && S.section === sec && S.selected ? S.selected.path : '');
  if (!plan.secret) { const it = S.byPath.get(plan.main); if (it) { S.selected = it; renderAll(); } }
  S.base.forEach((it) => { if ((it.kind === 'audio' || it.kind === 'video') && it.metaState < 2) queueMeta(it); });
  try { await preloadCovers(); loadAllTags(); loadAllText(); renderAll(); } catch (e) { /* the list is already updated */ }
  return plan;
}

/* ---- the dialog ---- */
function upFieldHtml(f) {
  const opt = '';
  if (f.type === 'seg') return `<div class="fld"><span>${f.label}</span><div class="seg" data-seg="${f.id}">${f.opts.map((o) => `<button type="button" data-v="${o}" class="${o === f.def ? 'on' : ''}">${o}</button>`).join('')}</div></div>`;
  if (f.type === 'file') return `<div class="fld"><span>${f.label}${opt}</span><button type="button" class="ghost pick" data-pick="${f.id}"><i class="fa-solid fa-file-arrow-up"></i><em>Choose File</em></button><input type="file" hidden data-file="${f.id}" accept="${f.accept}"></div>`;
  if (f.type === 'combo') return `<div class="fld"><span>${f.label}</span><input data-in="${f.id}" type="text" maxlength="150" autocomplete="off" spellcheck="false"></div>`; /* a plain field: an existing folder with this name is used, otherwise it is created */
  if (f.type === 'area') return `<div class="fld"><span>${f.label}</span><textarea data-in="${f.id}" rows="7" spellcheck="false"></textarea></div>`;
  return `<div class="fld"><span>${f.label}${opt}</span><input data-in="${f.id}" type="${f.type === 'num' ? 'number' : 'text'}" ${f.type === 'num' ? 'min="1" max="999" inputmode="numeric"' : 'maxlength="150"'} autocomplete="off" spellcheck="false"></div>`;
}
function openUpload(sec = S.section) {
  if (!UP_SECS.has(sec)) return;
  if (!upCanWrite()) { warn('Upload works with the desktop app and with Google Drive'); return; }
  closeDialog();
  const cfg = UP_CFG[sec], v = {};
  cfg.forEach((f) => { if (f.def) v[f.id] = f.def; });
  const d = document.createElement('div');
  d.className = 'dlg ask up'; d.id = 'dlg';
  d.innerHTML = `<div class="dlg-box" role="dialog" aria-label="Upload"><div class="dlg-h"><div><h3>Upload ${UP_LABEL[sec]}</h3><p class="dlg-sub">${S.source === 'drive' ? 'It goes to your Google Drive' : 'It is saved in your folder'}</p></div></div>
    <form class="dlg-drive up-f" id="upF" autocomplete="off">${cfg.map(upFieldHtml).join('')}</form>
    <p class="up-err" id="upErr" hidden></p>
    <div class="ask-btns"><button type="button" class="ghost" data-a="no"><i class="fa-solid fa-circle-xmark"></i>Cancel</button><button type="button" class="primary" data-a="ok" id="upGo" disabled><i class="fa-solid fa-cloud-arrow-up"></i>Upload</button></div></div>`;
  document.body.appendChild(d);
  let busy = false, typeTouched = false;
  const close = () => { if (busy) return; document.removeEventListener('keydown', onKey, true); d.remove(); };
  const ready = () => cfg.every((f) => !f.req || (f.type === 'file' ? !!v[f.id] : !!String(v[f.id] || '').trim()));
  const sync = () => { $('#upGo').disabled = busy || !ready(); };
  const showErr = (m) => { const e = $('#upErr'); e.textContent = m || ''; e.hidden = !m; };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey, true);
  d.addEventListener('click', async (e) => {
    if (e.target === d) return close();
    const seg = e.target.closest('[data-v]');
    if (seg) { const g = seg.closest('[data-seg]'); v[g.dataset.seg] = seg.dataset.v; g.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === seg)); if (g.dataset.seg === 'type') typeTouched = true; return; }
    const pk = e.target.closest('[data-pick]'); if (pk) return void d.querySelector('[data-file="' + pk.dataset.pick + '"]').click();
    const b = e.target.closest('[data-a]'); if (!b) return;
    if (b.dataset.a === 'no') return close();
    if (busy || !ready()) return;
    busy = true; sync(); showErr('');
    d.querySelectorAll('input,textarea,button').forEach((x) => { if (!x.matches('[data-a="no"]')) x.disabled = true; });
    try {
      await runUpload(sec, v, () => {});
      busy = false; close();
    } catch (err) {
      busy = false;
      d.querySelectorAll('input,textarea,button').forEach((x) => { x.disabled = false; });
      sync(); showErr(err.status === 403 ? 'Google Drive did not allow adding files' : (err.message || 'Could not upload'));
    }
  });
  d.addEventListener('input', (e) => {
    const t = e.target.dataset.in; if (!t) return;
    v[t] = e.target.value; showErr('');
    if (sec === 'disc' && t === 'album' && !typeTouched) { /* an album that exists keeps its type */
      const dir = upFindAlbum('disc', upRoot('disc'), e.target.value);
      const cur = (dir && S.meta.atype && S.meta.atype[dir]) || 'Album';
      v.type = cur; d.querySelectorAll('[data-seg="type"] button').forEach((b) => b.classList.toggle('on', b.dataset.v === cur));
    }
    sync();
  });
  d.addEventListener('change', (e) => {
    const k = e.target.dataset.file; if (!k) return;
    const f = e.target.files[0]; if (!f) return;
    const fld = cfg.find((x) => x.id === k);
    if (!fld.kinds.has(extOf(f.name))) { e.target.value = ''; showErr('This file type is not supported'); return; }
    showErr(''); v[k] = f;
    const btn = d.querySelector('[data-pick="' + k + '"]'); btn.classList.add('on'); btn.querySelector('em').textContent = f.name;
    if (k === 'file' && !String(v.title || '').trim()) { const ti = d.querySelector('[data-in="title"]'); ti.value = baseName(f.name).replace(/^\d{1,3}[\s._-]+/, ''); v.title = ti.value; }
    sync();
  });
  const first = d.querySelector('[data-in]'); if (first) first.focus();
}

/* ---- phone gestures ---- */
/* a long press works like a right click (iOS has no context menu event) */
if (window.matchMedia('(hover:none),(max-width:700px)').matches) {
  let t = 0, sx = 0, sy = 0, fired = false;
  document.addEventListener('touchstart', (e) => {
    clearTimeout(t); fired = false;
    if (e.touches.length !== 1) return;
    const tg = e.target;
    if (tg.closest && tg.closest('input,textarea,.ctx,.dlg')) return;
    sx = e.touches[0].clientX; sy = e.touches[0].clientY;
    t = setTimeout(() => { fired = true; tg.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: sx, clientY: sy })); if (navigator.vibrate) navigator.vibrate(8); }, 480);
  }, { passive: true });
  document.addEventListener('touchmove', (e) => { const x = e.touches[0]; if (Math.hypot(x.clientX - sx, x.clientY - sy) > 8) clearTimeout(t); }, { passive: true });
  ['touchend', 'touchcancel'].forEach((ev) => document.addEventListener(ev, (e) => { clearTimeout(t); if (fired && e.cancelable) { e.preventDefault(); } fired = false; }));
}
/* while the keyboard is open the bottom bar and the player step aside */
document.addEventListener('focusin', (e) => { if (PHONE.matches && e.target.matches && e.target.matches('input:not([type=range]):not([type=file]),textarea')) document.body.classList.add('kb'); });
document.addEventListener('focusout', () => setTimeout(() => { const a = document.activeElement; if (!(a && a.matches && a.matches('input:not([type=range]):not([type=file]),textarea'))) document.body.classList.remove('kb'); }, 80));
/* a sheet is closed by pulling it down from its top edge */
function swipeDown(el, close) {
  let y0 = 0, dy = 0, on = false;
  el.addEventListener('touchstart', (e) => {
    const r = el.getBoundingClientRect(), y = e.touches[0].clientY;
    on = PHONE.matches && el.scrollTop <= 0 && y - r.top < 90; y0 = y; dy = 0;
    if (on) el.style.transition = 'none';
  }, { passive: true });
  el.addEventListener('touchmove', (e) => {
    if (!on) return;
    dy = e.touches[0].clientY - y0;
    if (dy < 0) dy = 0;
    el.style.transform = 'translateY(' + dy + 'px)';
  }, { passive: true });
  const end = () => {
    if (!on) return; on = false;
    el.style.transition = ''; el.style.transform = '';
    if (dy > 110) close();
  };
  el.addEventListener('touchend', end); el.addEventListener('touchcancel', end);
}
swipeDown($('#detail'), () => setDetailOpen(false));
swipeDown($('.side'), () => setMenuOpen(false));

/* the click that brings the window back from another program only returns the focus: it must not select, deselect or close anything */
{
  let away = false, eat = false;
  const LIVE = 'button, a, input, textarea, select, label, summary, [role="button"], [data-act], [data-open], [data-pick], [data-sec], .row, .track, .rrow, .alb, .vplay, .wave, .eyebrow';
  window.addEventListener('blur', () => setTimeout(() => { if (!document.hasFocus() && !(document.activeElement && document.activeElement.tagName === 'IFRAME')) away = true; }, 0));
  window.addEventListener('focus', () => setTimeout(() => { if (!eat) away = false; }, 400)); /* focus came back without a click (Alt+Tab): nothing to swallow */
  const gate = (e) => {
    /* a click on an empty place outside an open context menu only closes the menu: nothing is selected, deselected or closed under it */
    if (e.type === 'pointerdown' && e.button === 0 && document.getElementById('ctx') && !(e.target.closest && (e.target.closest('#ctx') || e.target.closest(LIVE)))) eat = true; /* a button or a row works at once; only an empty place is swallowed */
    if ((e.type === 'pointerdown' || e.type === 'mousedown') && away) {
      /* a button, a row, a field or a link works at once; only a click on an empty place is swallowed */
      if (e.target.closest && e.target.closest(LIVE)) away = false; else eat = true;
    }
    if (!eat) return;
    e.stopPropagation(); if (e.type.indexOf('pointer') !== 0) e.preventDefault(); /* a prevented pointerdown would hide the mouse events the menu needs to close */
    if (e.type === 'click') { eat = false; away = false; }
    else if (e.type === 'mouseup') setTimeout(() => { eat = false; away = false; }, 0);
  };
  ['pointerdown', 'mousedown', 'mouseup', 'click', 'dblclick'].forEach((t) => window.addEventListener(t, gate, true));
}

/* no selecting and no copying of text anywhere but the input fields */
{
  const editable = (t) => !!(t && t.closest && t.closest('input,textarea,[contenteditable]'));
  ['selectstart', 'copy', 'cut', 'dragstart'].forEach((ev) => document.addEventListener(ev, (e) => { if (!editable(e.target)) e.preventDefault(); }, true));
}
})();

/* no hover hints on any element */
(function () { const strip = (n) => { if (n.nodeType === 1) { if (n.hasAttribute('title')) n.removeAttribute('title'); n.querySelectorAll && n.querySelectorAll('[title]').forEach((e) => e.removeAttribute('title')); } }; strip(document.documentElement); new MutationObserver((ms) => ms.forEach((m) => { if (m.type === 'attributes') m.target.removeAttribute('title'); else m.addedNodes.forEach(strip); })).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['title'] }); })();
