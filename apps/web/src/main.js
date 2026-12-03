import {
  apiUrl,
  getApiBaseUrl,
  isRemoteStaticHostWithoutBackend,
  parseJsonResponse,
  setApiBaseUrl,
} from './modules/config.js';
import {
  getAccessToken,
  getSessionUser,
  isSupabaseAuthEnabled,
  onAuthStateChange,
  sendPasswordReset,
  signInWithPassword,
  signOut,
  signUpWithPassword,
} from './modules/auth.js';
import { FALLBACK_COVER, escapeHtml, formatDuration, formatSeconds, formatSize, parseLrc } from './modules/utils.js';
import { applyStudioTheme as applyStudioThemeHelper, applyThemeColor } from './modules/theme.js';
import { showToast as showToastHelper, showAlert as showAlertHelper } from './modules/notifications.js';
const el = {
  navTabs: document.querySelectorAll('.nav-tab'),
  tabPanels: {
    downloader: document.getElementById('tab-downloader'),
    library: document.getElementById('tab-library'),
  },
  libraryBadge: document.getElementById('library-badge'),
  publicModePill: document.getElementById('public-mode-pill'),
  themeSelect: document.getElementById('theme-select'),
  openShareBtn: document.getElementById('open-share-btn'),
  openShortcutsBtn: document.getElementById('open-shortcuts-btn'),
  openSettingsBtn: document.getElementById('open-settings-btn'),
  apiStatusDot: document.getElementById('api-status-dot'),

  dropOverlay: document.getElementById('drop-overlay'),
  toastContainer: document.getElementById('toast-container'),

  form: document.getElementById('url-form'),
  modeSingleBtn: document.getElementById('mode-single-btn'),
  modeBatchBtn: document.getElementById('mode-batch-btn'),
  singleInputWrap: document.getElementById('single-input-wrap'),
  batchInputWrap: document.getElementById('batch-input-wrap'),
  urlInput: document.getElementById('spotify-url'),
  batchUrls: document.getElementById('batch-urls'),
  pasteBtn: document.getElementById('paste-btn'),
  formatSelect: document.getElementById('format-select'),
  bitrateSelect: document.getElementById('bitrate-select'),
  downloadMode: document.getElementById('download-mode'),
  customDirInput: document.getElementById('custom-dir-input'),
  pickFolderBtn: document.getElementById('pick-folder-btn'),
  fileTemplateSelect: document.getElementById('file-template-select'),
  folderStructureSelect: document.getElementById('folder-structure-select'),
  embedLyricsCheck: document.getElementById('embed-lyrics-check'),
  normalizeAudioCheck: document.getElementById('normalize-audio-check'),
  inspectBtn: document.getElementById('inspect-btn'),
  quickDownloadBtn: document.getElementById('quick-download-btn'),
  alertBox: document.getElementById('alert-box'),

  batchSection: document.getElementById('batch-section'),
  batchSummary: document.getElementById('batch-summary'),
  batchList: document.getElementById('batch-list'),
  clearBatchBtn: document.getElementById('clear-batch-btn'),

  skeletonSection: document.getElementById('skeleton-section'),
  playlistSection: document.getElementById('playlist-section'),
  playlistCover: document.getElementById('playlist-cover'),
  playlistType: document.getElementById('playlist-type'),
  playlistSourceBadge: document.getElementById('playlist-source-badge'),
  playlistName: document.getElementById('playlist-name'),
  playlistCreator: document.getElementById('playlist-creator'),
  playlistNote: document.getElementById('playlist-note'),

  watchPlaylistBtn: document.getElementById('watch-playlist-btn'),
  startSelectedBtn: document.getElementById('start-selected-btn'),
  downloadZipBtn: document.getElementById('download-zip-btn'),
  openFolderBtn: document.getElementById('open-folder-btn'),
  retryBtn: document.getElementById('retry-btn'),
  cancelBtn: document.getElementById('cancel-btn'),

  overallWrap: document.getElementById('overall-progress-wrap'),
  overallStatusText: document.getElementById('overall-status-text'),
  overallCountText: document.getElementById('overall-count-text'),
  overallProgressBar: document.getElementById('overall-progress-bar'),
  outputDirNote: document.getElementById('output-dir-note'),

  selectAllWrap: document.getElementById('select-all-wrap'),
  selectAll: document.getElementById('select-all'),
  selectedCount: document.getElementById('selected-count'),
  totalCount: document.getElementById('total-count'),
  filterChips: document.querySelectorAll('.filter-chip[data-filter]'),
  trackSearch: document.getElementById('track-search'),
  trackList: document.getElementById('track-list'),

  playAllLibraryBtn: document.getElementById('play-all-library-btn'),
  refreshLibraryBtn: document.getElementById('refresh-library-btn'),
  libSubTabs: document.querySelectorAll('.filter-chip[data-libview]'),
  favCountBadge: document.getElementById('fav-count-badge'),
  plCountBadge: document.getElementById('pl-count-badge'),
  librarySearch: document.getElementById('library-search'),
  libraryList: document.getElementById('library-list'),

  playerBar: document.getElementById('player-bar'),
  playerCover: document.getElementById('player-cover'),
  playerTitle: document.getElementById('player-title'),
  playerArtist: document.getElementById('player-artist'),
  playerModeBadge: document.getElementById('player-mode-badge'),
  sleepBadge: document.getElementById('sleep-badge'),
  playerShuffle: document.getElementById('player-shuffle'),
  playerPrev: document.getElementById('player-prev'),
  playerToggle: document.getElementById('player-toggle'),
  playerNext: document.getElementById('player-next'),
  playerRepeat: document.getElementById('player-repeat'),
  playerCurrent: document.getElementById('player-current'),
  playerSeek: document.getElementById('player-seek'),
  playerDuration: document.getElementById('player-duration'),
  playerFullscreenBtn: document.getElementById('player-fullscreen-btn'),
  playerEqBtn: document.getElementById('player-eq-btn'),
  playerLyricsBtn: document.getElementById('player-lyrics-btn'),
  playerMuteBtn: document.getElementById('player-mute-btn'),
  playerVolume: document.getElementById('player-volume'),
  playerClose: document.getElementById('player-close'),
  deckA: document.getElementById('audio-deck-a'),
  deckB: document.getElementById('audio-deck-b'),

  npOverlay: document.getElementById('now-playing-overlay'),
  npBackdrop: document.getElementById('np-backdrop'),
  npCloseBtn: document.getElementById('np-close-btn'),
  npCover: document.getElementById('np-cover'),
  npTitle: document.getElementById('np-title'),
  npArtist: document.getElementById('np-artist'),
  npCurrent: document.getElementById('np-current'),
  npSeek: document.getElementById('np-seek'),
  npDuration: document.getElementById('np-duration'),
  npShuffle: document.getElementById('np-shuffle'),
  npPrev: document.getElementById('np-prev'),
  npToggle: document.getElementById('np-toggle'),
  npNext: document.getElementById('np-next'),
  npRepeat: document.getElementById('np-repeat'),
  npLyricsStatus: document.getElementById('np-lyrics-status'),
  npLyricsContent: document.getElementById('np-lyrics-content'),
  visualizerCanvas: document.getElementById('visualizer-canvas'),

  eqPopover: document.getElementById('eq-popover'),
  eqPreset: document.getElementById('eq-preset'),
  eqSliders: document.getElementById('eq-sliders'),
  crossfadeSlider: document.getElementById('crossfade-slider'),
  crossfadeVal: document.getElementById('crossfade-val'),
  speedSelect: document.getElementById('speed-select'),
  preservePitchCheck: document.getElementById('preserve-pitch-check'),
  sleepSelect: document.getElementById('sleep-select'),

  settingsModal: document.getElementById('settings-modal'),
  settingsForm: document.getElementById('settings-form'),
  cfgApiBaseUrl: document.getElementById('cfg-api-base-url'),
  cfgClientId: document.getElementById('cfg-client-id'),
  cfgClientSecret: document.getElementById('cfg-client-secret'),
  cfgDefaultDir: document.getElementById('cfg-default-dir'),
  cfgPickFolderBtn: document.getElementById('cfg-pick-folder-btn'),
  settingsMsg: document.getElementById('settings-msg'),

  trackModal: document.getElementById('track-modal'),
  detailCover: document.getElementById('detail-cover'),
  detailTitle: document.getElementById('detail-title'),
  detailArtist: document.getElementById('detail-artist'),
  detailTags: document.getElementById('detail-tags'),
  lyricsStatus: document.getElementById('lyrics-status'),
  lyricsContent: document.getElementById('lyrics-content'),

  tagModal: document.getElementById('tag-modal'),
  tagForm: document.getElementById('tag-form'),
  tagCoverPreview: document.getElementById('tag-cover-preview'),
  tagCoverFile: document.getElementById('tag-cover-file'),
  tagTitle: document.getElementById('tag-title'),
  tagArtist: document.getElementById('tag-artist'),
  tagAlbum: document.getElementById('tag-album'),
  tagLyrics: document.getElementById('tag-lyrics'),
  tagMsg: document.getElementById('tag-msg'),

  trimModal: document.getElementById('trim-modal'),
  trimForm: document.getElementById('trim-form'),
  trimTrackName: document.getElementById('trim-track-name'),
  trimStart: document.getElementById('trim-start'),
  trimEnd: document.getElementById('trim-end'),
  trimFadeIn: document.getElementById('trim-fade-in'),
  trimFadeOut: document.getElementById('trim-fade-out'),
  trimPreviewBtn: document.getElementById('trim-preview-btn'),
  trimExportBtn: document.getElementById('trim-export-btn'),
  trimMsg: document.getElementById('trim-msg'),

  convertModal: document.getElementById('convert-modal'),
  convertForm: document.getElementById('convert-form'),
  convertPlName: document.getElementById('convert-pl-name'),
  convFormat: document.getElementById('conv-format'),
  convBitrate: document.getElementById('conv-bitrate'),
  convNormalize: document.getElementById('conv-normalize'),
  convSubmitBtn: document.getElementById('conv-submit-btn'),
  convertMsg: document.getElementById('convert-msg'),

  probeModal: document.getElementById('probe-modal'),
  probeBody: document.getElementById('probe-body'),

  shareModal: document.getElementById('share-modal'),
  shareBody: document.getElementById('share-body'),

  shortcutsModal: document.getElementById('shortcuts-modal'),
};

const EQ_BANDS = [
  { freq: 60, label: '60Hz', type: 'lowshelf' },
  { freq: 230, label: '230Hz', type: 'peaking' },
  { freq: 910, label: '910Hz', type: 'peaking' },
  { freq: 3600, label: '3.6kHz', type: 'peaking' },
  { freq: 14000, label: '14kHz', type: 'highshelf' },
];

const EQ_PRESETS = {
  flat: [0, 0, 0, 0, 0],
  bass: [7, 4, 0, -1, 1],
  pop: [-1, 3, 5, 3, -1],
  vocal: [-2, 1, 5, 4, 1],
  rock: [5, 2, -1, 3, 5],
};

const state = {
  serverInfo: { isAdmin: true, publicMode: false, lanUrls: [] },
  inputMode: 'single',
  collection: null,
  tracks: [],
  selectedSet: new Set(),
  isJobMode: false,
  jobId: null,
  jobOutputDir: null,
  eventSource: null,
  autoZipJobId: null,
  individualDownloaded: new Set(),
  individualQueue: [],
  drainingQueue: false,
  filterMode: 'all',
  searchQuery: '',
  libraryView: 'history',
  librarySearch: '',
  libraryEntries: [],
  favorites: new Set(),
  customPlaylists: [],
  watchedPlaylists: [],
  duplicatesReport: null,
  batchItems: [],
  batchRunning: false,
  tagTarget: null,
  tagNewCoverDataUrl: null,
  trimTarget: null,
  trimStopAtSec: null,
  convertTarget: null,
  player: {
    activeDeck: 'A',
    queue: [],
    currentIndex: -1,
    activeKey: null,
    isPlaying: false,
    currentTrack: null,
    shuffle: false,
    repeat: 'off',
    crossfadeSec: 0,
    crossfading: false,
    speed: 1,
    preservePitch: true,
    sleepMode: '0',
    sleepEndAt: null,
    sleepTimerId: null,
    lastVolume: 0.85,
  },
  lyrics: {
    parsedLines: [],
    plainLyrics: '',
    statusText: '',
    activeLineIndex: -1,
    loadedForKey: null,
  },
  eq: {
    ctx: null,
    gainsDeck: { A: null, B: null },
    filters: [],
    analyser: null,
    freqData: null,
    rafId: null,
    gains: [0, 0, 0, 0, 0],
  },
};

/* ---------------- Helpers ---------------- */

function showToast(msg) { showToastHelper(el.toastContainer, msg); }
function showAlert(message, type = 'error') { showAlertHelper(el.alertBox, message, type); }

function triggerBrowserDownload(url) {
  const a = document.createElement('a');
  a.href = url;
  a.download = '';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function enqueueIndividualDownload(url) {
  state.individualQueue.push(url);
  if (state.drainingQueue) return;
  state.drainingQueue = true;
  const step = () => {
    const next = state.individualQueue.shift();
    if (!next) {
      state.drainingQueue = false;
      return;
    }
    triggerBrowserDownload(next);
    setTimeout(step, 450);
  };
  step();
}

function setBusy(isBusy) {
  el.inspectBtn.disabled = isBusy;
  el.quickDownloadBtn.disabled = isBusy;
  el.startSelectedBtn.disabled = isBusy;
}

function closeEventSource() {
  if (state.eventSource) {
    state.eventSource.close();
    state.eventSource = null;
  }
}

/* ---------------- Studio Themes ---------------- */

function applyStudioTheme(themeName) { applyStudioThemeHelper(themeName, el.themeSelect); }

const savedTheme = localStorage.getItem('spodown-theme') || 'spotify';
applyStudioTheme(savedTheme);
el.themeSelect.addEventListener('change', () => applyStudioTheme(el.themeSelect.value));

/* ---------------- Dual-Deck Web Audio (Crossfade + EQ + Speed + Visualizer) ---------------- */

function getActiveDeckEl() {
  return state.player.activeDeck === 'A' ? el.deckA : el.deckB;
}

function getStandbyDeckEl() {
  return state.player.activeDeck === 'A' ? el.deckB : el.deckA;
}

function ensureAudioGraph() {
  if (state.eq.ctx) {
    if (state.eq.ctx.state === 'suspended') {
      state.eq.ctx.resume().catch(() => {});
    }
    return;
  }
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return;

  const ctx = new AudioCtx();
  const srcA = ctx.createMediaElementSource(el.deckA);
  const srcB = ctx.createMediaElementSource(el.deckB);
  const gainA = ctx.createGain();
  const gainB = ctx.createGain();
  gainA.gain.value = 1;
  gainB.gain.value = 0;

  const filters = EQ_BANDS.map((band, idx) => {
    const f = ctx.createBiquadFilter();
    f.type = band.type;
    f.frequency.value = band.freq;
    f.Q.value = 1.0;
    f.gain.value = state.eq.gains[idx] || 0;
    return f;
  });

  const analyser = ctx.createAnalyser();
  analyser.fftSize = 128;
  analyser.smoothingTimeConstant = 0.78;

  srcA.connect(gainA);
  srcB.connect(gainB);
  gainA.connect(filters[0]);
  gainB.connect(filters[0]);

  for (let i = 0; i < filters.length - 1; i++) {
    filters[i].connect(filters[i + 1]);
  }
  filters[filters.length - 1].connect(analyser);
  analyser.connect(ctx.destination);

  state.eq.ctx = ctx;
  state.eq.gainsDeck = { A: gainA, B: gainB };
  state.eq.filters = filters;
  state.eq.analyser = analyser;
  state.eq.freqData = new Uint8Array(analyser.frequencyBinCount);
}

function applySpeedSettingsToDeck(deck) {
  deck.playbackRate = state.player.speed;
  if ('preservesPitch' in deck) deck.preservesPitch = state.player.preservePitch;
  if ('webkitPreservesPitch' in deck) deck.webkitPreservesPitch = state.player.preservePitch;
}

function startVisualizer() {
  if (state.eq.rafId) return;
  const canvas = el.visualizerCanvas;
  const c = canvas.getContext('2d');

  const draw = () => {
    if (el.npOverlay.classList.contains('hidden')) {
      state.eq.rafId = null;
      return;
    }
    state.eq.rafId = requestAnimationFrame(draw);

    const w = canvas.width;
    const h = canvas.height;
    c.clearRect(0, 0, w, h);

    const analyser = state.eq.analyser;
    const data = state.eq.freqData;
    const bars = 42;
    const gap = 4;
    const barW = (w - gap * (bars - 1)) / bars;

    if (analyser && data) analyser.getByteFrequencyData(data);

    const themeR = getComputedStyle(document.documentElement).getPropertyValue('--theme-r').trim() || '30';
    const themeG = getComputedStyle(document.documentElement).getPropertyValue('--theme-g').trim() || '215';
    const themeB = getComputedStyle(document.documentElement).getPropertyValue('--theme-b').trim() || '96';

    for (let i = 0; i < bars; i++) {
      const val = data ? data[i % data.length] : 0;
      const barH = Math.max(4, (val / 255) * (h - 16));
      const x = i * (barW + gap);
      const y = h - barH - 4;
      const grad = c.createLinearGradient(0, y, 0, h);
      grad.addColorStop(0, `rgba(${themeR}, ${themeG}, ${themeB}, 0.95)`);
      grad.addColorStop(1, 'rgba(255, 255, 255, 0.25)');
      c.fillStyle = grad;
      c.beginPath();
      c.roundRect(x, y, barW, barH, 3);
      c.fill();
    }
  };
  draw();
}

function renderEqSliders() {
  el.eqSliders.innerHTML = '';
  EQ_BANDS.forEach((band, idx) => {
    const val = state.eq.gains[idx] || 0;
    const wrap = document.createElement('div');
    wrap.className = 'eq-band';
    wrap.innerHTML = `
      <small>${val > 0 ? '+' : ''}${val}dB</small>
      <input type="range" min="-12" max="12" step="1" value="${val}" data-band="${idx}" />
      <span>${band.label}</span>
    `;
    const slider = wrap.querySelector('input');
    const readout = wrap.querySelector('small');
    slider.addEventListener('input', () => {
      const next = Number(slider.value);
      state.eq.gains[idx] = next;
      readout.textContent = `${next > 0 ? '+' : ''}${next}dB`;
      if (state.eq.filters[idx]) state.eq.filters[idx].gain.value = next;
    });
    el.eqSliders.appendChild(wrap);
  });
}

el.eqPreset.addEventListener('change', () => {
  const preset = EQ_PRESETS[el.eqPreset.value] || EQ_PRESETS.flat;
  state.eq.gains = [...preset];
  state.eq.filters.forEach((f, idx) => {
    f.gain.value = state.eq.gains[idx];
  });
  renderEqSliders();
});

el.playerEqBtn.addEventListener('click', () => {
  el.eqPopover.classList.toggle('hidden');
});

el.crossfadeSlider.addEventListener('input', () => {
  state.player.crossfadeSec = Number(el.crossfadeSlider.value);
  el.crossfadeVal.textContent = `${state.player.crossfadeSec}s`;
});

el.speedSelect.addEventListener('change', () => {
  state.player.speed = Number(el.speedSelect.value) || 1;
  applySpeedSettingsToDeck(el.deckA);
  applySpeedSettingsToDeck(el.deckB);
});

el.preservePitchCheck.addEventListener('change', () => {
  state.player.preservePitch = el.preservePitchCheck.checked;
  applySpeedSettingsToDeck(el.deckA);
  applySpeedSettingsToDeck(el.deckB);
});

el.sleepSelect.addEventListener('change', () => {
  const val = el.sleepSelect.value;
  state.player.sleepMode = val;
  if (state.player.sleepTimerId) {
    clearInterval(state.player.sleepTimerId);
    state.player.sleepTimerId = null;
  }

  if (val === '0') {
    state.player.sleepEndAt = null;
    el.sleepBadge.classList.add('hidden');
    return;
  }

  if (val === 'track') {
    state.player.sleepEndAt = null;
    el.sleepBadge.textContent = 'Tắt sau bài này';
    el.sleepBadge.classList.remove('hidden');
    showToast('Hẹn giờ: Tự dừng sau khi hết bài hát hiện tại');
    return;
  }

  const mins = Number(val);
  state.player.sleepEndAt = Date.now() + mins * 60 * 1000;
  el.sleepBadge.classList.remove('hidden');
  const tick = () => {
    const leftMs = (state.player.sleepEndAt || 0) - Date.now();
    if (leftMs <= 0) {
      clearInterval(state.player.sleepTimerId);
      state.player.sleepTimerId = null;
      state.player.sleepMode = '0';
      el.sleepSelect.value = '0';
      el.sleepBadge.classList.add('hidden');
      el.deckA.pause();
      el.deckB.pause();
      showToast('Đã hết giờ hẹn — tạm dừng phát nhạc.');
      return;
    }
    const secLeft = Math.ceil(leftMs / 1000);
    el.sleepBadge.textContent = `⏱ ${formatSeconds(secLeft)}`;
  };
  tick();
  state.player.sleepTimerId = setInterval(tick, 1000);
});

renderEqSliders();

/* ---------------- Tabs & Modals ---------------- */

function switchTab(tabName) {
  for (const btn of el.navTabs) {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  }
  for (const [key, panel] of Object.entries(el.tabPanels)) {
    panel.classList.toggle('active', key === tabName);
  }
  if (tabName === 'library') loadLibrary();
}

for (const btn of el.navTabs) {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
}

function openModal(modal) {
  modal.classList.remove('hidden');
}

function closeAllModals() {
  document.querySelectorAll('.modal').forEach((m) => m.classList.add('hidden'));
}

document.querySelectorAll('.modal-backdrop, .modal-close').forEach((node) => {
  node.addEventListener('click', closeAllModals);
});

/* ---------------- Dual-Deck Player & MediaSession ---------------- */

function getPlayableSource(track, context) {
  if (context.type === 'library') {
    return {
      url: apiUrl(`/api/library/${encodeURIComponent(context.entryId)}/tracks/${encodeURIComponent(track.fileName)}/stream`),
      modeLabel: 'File đầy đủ',
    };
  }
  if (track.status === 'done' && state.jobId) {
    return {
      url: apiUrl(`/api/jobs/${encodeURIComponent(state.jobId)}/tracks/${track.index}/stream`),
      modeLabel: 'File đầy đủ',
    };
  }
  if (track.previewUrl) {
    return { url: track.previewUrl, modeLabel: 'Nghe thử 30s' };
  }
  return null;
}

function updateMediaSession() {
  if (!('mediaSession' in navigator) || !state.player.currentTrack) return;
  const t = state.player.currentTrack;
  const artwork = t.coverUrl || state.collection?.coverUrl;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: t.title,
    artist: t.artist,
    album: t.album || 'SpoDown Studio',
    artwork: artwork ? [{ src: artwork, sizes: '512x512', type: 'image/jpeg' }] : [],
  });
  navigator.mediaSession.setActionHandler('play', () => getActiveDeckEl().play().catch(() => {}));
  navigator.mediaSession.setActionHandler('pause', () => getActiveDeckEl().pause());
  navigator.mediaSession.setActionHandler('previoustrack', () => {
    const i = pickNextIndex(-1);
    if (i !== -1) playFromQueue(state.player.queue, i);
  });
  navigator.mediaSession.setActionHandler('nexttrack', () => {
    const i = pickNextIndex(1);
    if (i !== -1) playFromQueue(state.player.queue, i);
  });
  navigator.mediaSession.setActionHandler('seekto', (details) => {
    if (typeof details.seekTime === 'number') {
      getActiveDeckEl().currentTime = details.seekTime;
    }
  });
}

function syncNowPlayingMeta() {
  const t = state.player.currentTrack;
  if (!t) return;
  const cover = t.coverUrl || state.collection?.coverUrl || FALLBACK_COVER;
  el.npCover.src = cover;
  el.npBackdrop.style.backgroundImage = `url("${cover}")`;
  el.npTitle.textContent = t.title;
  el.npArtist.textContent = t.artist;
}

function playFromQueue(queue, startIndex, { useCrossfade = false } = {}) {
  const item = queue[startIndex];
  if (!item) return;

  const srcInfo = getPlayableSource(item.track, item.context);
  if (!srcInfo) {
    showToast('Bài này chưa có bản nghe thử — hãy tải về để nghe đầy đủ.');
    return;
  }

  ensureAudioGraph();
  state.trimStopAtSec = null;

  const prevDeckName = state.player.activeDeck;
  const prevDeck = getActiveDeckEl();
  const nextDeckName = useCrossfade ? (prevDeckName === 'A' ? 'B' : 'A') : prevDeckName;
  const nextDeck = nextDeckName === 'A' ? el.deckA : el.deckB;

  if (!useCrossfade) {
    getStandbyDeckEl().pause();
    getStandbyDeckEl().src = '';
    if (state.eq.gainsDeck[prevDeckName]) {
      const now = state.eq.ctx.currentTime;
      state.eq.gainsDeck[prevDeckName].gain.cancelScheduledValues(now);
      state.eq.gainsDeck[prevDeckName].gain.setValueAtTime(1, now);
      const other = prevDeckName === 'A' ? 'B' : 'A';
      state.eq.gainsDeck[other].gain.cancelScheduledValues(now);
      state.eq.gainsDeck[other].gain.setValueAtTime(0, now);
    }
  } else if (state.eq.ctx && state.eq.gainsDeck[nextDeckName]) {
    const cf = Math.max(1, state.player.crossfadeSec);
    const now = state.eq.ctx.currentTime;
    state.eq.gainsDeck[prevDeckName].gain.cancelScheduledValues(now);
    state.eq.gainsDeck[prevDeckName].gain.setValueAtTime(1, now);
    state.eq.gainsDeck[prevDeckName].gain.linearRampToValueAtTime(0, now + cf);

    state.eq.gainsDeck[nextDeckName].gain.cancelScheduledValues(now);
    state.eq.gainsDeck[nextDeckName].gain.setValueAtTime(0, now);
    state.eq.gainsDeck[nextDeckName].gain.linearRampToValueAtTime(1, now + cf);

    setTimeout(() => {
      if (state.player.activeDeck === nextDeckName) {
        prevDeck.pause();
        prevDeck.src = '';
      }
      state.player.crossfading = false;
    }, cf * 1000 + 150);
  }

  state.player.activeDeck = nextDeckName;
  state.player.queue = queue;
  state.player.currentIndex = startIndex;
  state.player.activeKey = item.key;
  state.player.currentTrack = item.track;

  el.playerBar.classList.remove('hidden');
  document.body.classList.add('has-player');
  el.playerCover.src = item.track.coverUrl || state.collection?.coverUrl || FALLBACK_COVER;
  el.playerTitle.textContent = item.track.title;
  el.playerArtist.textContent = item.track.artist;
  el.playerModeBadge.textContent = srcInfo.modeLabel;
  syncNowPlayingMeta();
  updateMediaSession();

  nextDeck.src = srcInfo.url;
  applySpeedSettingsToDeck(nextDeck);
  nextDeck.volume = Number(el.playerVolume.value);
  nextDeck.play().catch(() => {});
  renderVisibleTracks();
  renderLibrary();

  if (!el.trackModal.classList.contains('hidden') || !el.npOverlay.classList.contains('hidden')) {
    loadLyricsForTrack(item.track);
  }
}

function togglePlayForKey(queue, index) {
  const item = queue[index];
  if (!item) return;
  if (state.player.activeKey === item.key) {
    togglePlayPause();
    return;
  }
  playFromQueue(queue, index);
}

function pickNextIndex(step = 1) {
  const queue = state.player.queue;
  if (queue.length === 0) return -1;
  if (state.player.repeat === 'one' && step === 1) return state.player.currentIndex;
  if (state.player.shuffle && queue.length > 1) {
    let rand = state.player.currentIndex;
    while (rand === state.player.currentIndex) {
      rand = Math.floor(Math.random() * queue.length);
    }
    return rand;
  }
  const next = state.player.currentIndex + step;
  if (next >= 0 && next < queue.length) return next;
  if (state.player.repeat === 'all') return step > 0 ? 0 : queue.length - 1;
  return -1;
}

function togglePlayPause() {
  const deck = getActiveDeckEl();
  if (!deck.src) return;
  if (deck.paused) deck.play().catch(() => {});
  else deck.pause();
}

function toggleShuffle() {
  state.player.shuffle = !state.player.shuffle;
  el.playerShuffle.classList.toggle('active', state.player.shuffle);
  el.npShuffle.classList.toggle('active', state.player.shuffle);
  showToast(state.player.shuffle ? 'Đã bật trộn bài (Shuffle)' : 'Đã tắt trộn bài');
}

const ICON_PLAY = '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>';
const ICON_PAUSE = '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>';
const ICON_REPEAT = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>';
const ICON_REPEAT_ONE = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/><text x="12" y="15" text-anchor="middle" font-size="8" font-weight="700" fill="currentColor" stroke="none">1</text></svg>';
const ICON_VOL_ON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>';
const ICON_VOL_OFF = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>';

function cycleRepeat() {
  const order = ['off', 'all', 'one'];
  const next = order[(order.indexOf(state.player.repeat) + 1) % order.length];
  state.player.repeat = next;
  const icon = next === 'one' ? ICON_REPEAT_ONE : ICON_REPEAT;
  el.playerRepeat.classList.toggle('active', next !== 'off');
  el.npRepeat.classList.toggle('active', next !== 'off');
  el.playerRepeat.innerHTML = icon;
  el.npRepeat.innerHTML = icon;
  showToast(
    next === 'one'
      ? 'Lặp lại 1 bài'
      : next === 'all'
      ? 'Lặp lại toàn bộ danh sách'
      : 'Đã tắt lặp lại'
  );
}

function bindDeckEvents(deckName, deckEl) {
  deckEl.volume = Number(el.playerVolume.value);

  deckEl.addEventListener('play', () => {
    if (state.player.activeDeck !== deckName) return;
    ensureAudioGraph();
    state.player.isPlaying = true;
    el.playerToggle.innerHTML = ICON_PAUSE;
    el.npToggle.innerHTML = ICON_PAUSE;
    renderVisibleTracks();
    renderLibrary();
  });

  deckEl.addEventListener('pause', () => {
    if (state.player.activeDeck !== deckName) return;
    state.player.isPlaying = false;
    el.playerToggle.innerHTML = ICON_PLAY;
    el.npToggle.innerHTML = ICON_PLAY;
    renderVisibleTracks();
    renderLibrary();
  });

  deckEl.addEventListener('timeupdate', () => {
    if (state.player.activeDeck !== deckName) return;
    const dur = deckEl.duration || 0;
    const cur = deckEl.currentTime || 0;

    if (state.trimStopAtSec !== null && cur >= state.trimStopAtSec) {
      deckEl.pause();
      state.trimStopAtSec = null;
    }

    const pctNum = dur > 0 ? Math.min(100, Math.max(0, (cur / dur) * 100)) : 0;
    const pct = String(pctNum);
    el.playerCurrent.textContent = formatSeconds(cur);
    el.playerDuration.textContent = formatSeconds(dur);
    el.playerSeek.value = pct;
    el.playerSeek.style.setProperty('--range-pct', `${pctNum}%`);
    el.npCurrent.textContent = formatSeconds(cur);
    el.npDuration.textContent = formatSeconds(dur);
    el.npSeek.value = pct;
    el.npSeek.style.setProperty('--range-pct', `${pctNum}%`);
    updateKaraokeHighlight(cur);

    // Crossfade trigger before track end
    const cf = state.player.crossfadeSec;
    if (
      cf > 0 &&
      !state.player.crossfading &&
      state.player.sleepMode !== 'track' &&
      dur > cf + 2 &&
      dur - cur <= cf
    ) {
      const nextIdx = pickNextIndex(1);
      if (nextIdx !== -1) {
        state.player.crossfading = true;
        playFromQueue(state.player.queue, nextIdx, { useCrossfade: true });
      }
    }
  });

  deckEl.addEventListener('ended', () => {
    if (state.player.activeDeck !== deckName) return;
    if (state.player.sleepMode === 'track') {
      state.player.sleepMode = '0';
      el.sleepSelect.value = '0';
      el.sleepBadge.classList.add('hidden');
      showToast('Đã dừng phát nhạc theo hẹn giờ.');
      return;
    }
    if (state.player.repeat === 'one') {
      deckEl.currentTime = 0;
      deckEl.play().catch(() => {});
      return;
    }
    const nextIdx = pickNextIndex(1);
    if (nextIdx !== -1) playFromQueue(state.player.queue, nextIdx);
  });
}

bindDeckEvents('A', el.deckA);
bindDeckEvents('B', el.deckB);

el.playerToggle.addEventListener('click', togglePlayPause);
el.npToggle.addEventListener('click', togglePlayPause);

el.playerPrev.addEventListener('click', () => {
  const prevIdx = pickNextIndex(-1);
  if (prevIdx !== -1) playFromQueue(state.player.queue, prevIdx);
});
el.npPrev.addEventListener('click', () => {
  const prevIdx = pickNextIndex(-1);
  if (prevIdx !== -1) playFromQueue(state.player.queue, prevIdx);
});

el.playerNext.addEventListener('click', () => {
  const nextIdx = pickNextIndex(1);
  if (nextIdx !== -1) playFromQueue(state.player.queue, nextIdx);
});
el.npNext.addEventListener('click', () => {
  const nextIdx = pickNextIndex(1);
  if (nextIdx !== -1) playFromQueue(state.player.queue, nextIdx);
});

el.playerShuffle.addEventListener('click', toggleShuffle);
el.npShuffle.addEventListener('click', toggleShuffle);
el.playerRepeat.addEventListener('click', cycleRepeat);
el.npRepeat.addEventListener('click', cycleRepeat);

function seekByPercent(val) {
  const deck = getActiveDeckEl();
  const dur = deck.duration || 0;
  if (dur > 0) deck.currentTime = (Number(val) / 100) * dur;
}

el.playerSeek.addEventListener('input', () => seekByPercent(el.playerSeek.value));
el.npSeek.addEventListener('input', () => seekByPercent(el.npSeek.value));

function applyVolume(v) {
  const vol = Math.min(1, Math.max(0, Number(v) || 0));
  el.deckA.volume = vol;
  el.deckB.volume = vol;
  el.playerVolume.value = String(vol);
  el.playerVolume.style.setProperty('--range-pct', `${Math.round(vol * 100)}%`);
  if (el.playerMuteBtn) {
    el.playerMuteBtn.innerHTML = vol === 0 ? ICON_VOL_OFF : ICON_VOL_ON;
  }
  if (vol > 0) state.player.lastVolume = vol;
}

el.playerVolume.addEventListener('input', () => applyVolume(el.playerVolume.value));
el.playerMuteBtn?.addEventListener('click', () => {
  const isMuted = Number(el.playerVolume.value) === 0;
  applyVolume(isMuted ? state.player.lastVolume || 0.85 : 0);
});

el.playerClose.addEventListener('click', () => {
  el.deckA.pause();
  el.deckB.pause();
  el.deckA.src = '';
  el.deckB.src = '';
  state.player.activeKey = null;
  el.eqPopover.classList.add('hidden');
  el.npOverlay.classList.add('hidden');
  el.playerBar.classList.add('hidden');
  document.body.classList.remove('has-player');
  renderVisibleTracks();
  renderLibrary();
});

function toggleFullscreenNowPlaying() {
  if (!state.player.currentTrack) return;
  const opening = el.npOverlay.classList.contains('hidden');
  if (opening) {
    syncNowPlayingMeta();
    el.npOverlay.classList.remove('hidden');
    ensureAudioGraph();
    startVisualizer();
    loadLyricsForTrack(state.player.currentTrack);
  } else {
    el.npOverlay.classList.add('hidden');
  }
}

el.playerFullscreenBtn.addEventListener('click', toggleFullscreenNowPlaying);
el.playerCover.addEventListener('click', toggleFullscreenNowPlaying);
el.npCloseBtn.addEventListener('click', () => el.npOverlay.classList.add('hidden'));
el.playerLyricsBtn.addEventListener('click', () => {
  if (state.player.currentTrack) openTrackDetails(state.player.currentTrack);
});

/* ---------------- Global Keyboard Shortcuts ---------------- */

window.addEventListener('keydown', (e) => {
  const tag = (document.activeElement?.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

  if (e.key === '?' || (e.shiftKey && e.key === '/')) {
    e.preventDefault();
    openModal(el.shortcutsModal);
    return;
  }
  if (e.key === 'Escape') {
    closeAllModals();
    el.npOverlay.classList.add('hidden');
    el.eqPopover.classList.add('hidden');
    return;
  }
  if (!state.player.currentTrack) return;

  if (e.code === 'Space') {
    e.preventDefault();
    togglePlayPause();
  } else if (e.key === 'ArrowRight') {
    e.preventDefault();
    const d = getActiveDeckEl();
    d.currentTime = Math.min(d.duration || 0, (d.currentTime || 0) + 5);
  } else if (e.key === 'ArrowLeft') {
    e.preventDefault();
    const d = getActiveDeckEl();
    d.currentTime = Math.max(0, (d.currentTime || 0) - 5);
  } else if (e.key.toLowerCase() === 'n') {
    const nextIdx = pickNextIndex(1);
    if (nextIdx !== -1) playFromQueue(state.player.queue, nextIdx);
  } else if (e.key.toLowerCase() === 'p') {
    const prevIdx = pickNextIndex(-1);
    if (prevIdx !== -1) playFromQueue(state.player.queue, prevIdx);
  } else if (e.key.toLowerCase() === 'f') {
    toggleFullscreenNowPlaying();
  } else if (e.key.toLowerCase() === 'm') {
    const isMuted = Number(el.playerVolume.value) === 0;
    applyVolume(isMuted ? state.player.lastVolume || 0.85 : 0);
  }
});

/* ---------------- Synced Karaoke Lyrics ---------------- */

function renderLyricsIntoContainers() {
  const containers = [
    { box: el.lyricsContent, status: el.lyricsStatus },
    { box: el.npLyricsContent, status: el.npLyricsStatus },
  ];

  for (const { box, status } of containers) {
    status.textContent = state.lyrics.statusText;
    if (state.lyrics.parsedLines.length > 0) {
      box.innerHTML = '';
      state.lyrics.parsedLines.forEach((line) => {
        const div = document.createElement('div');
        div.className = 'lyric-line';
        div.textContent = line.text;
        div.addEventListener('click', () => {
          const deck = getActiveDeckEl();
          if (deck.src) {
            deck.currentTime = line.timeSec;
            deck.play().catch(() => {});
          }
        });
        box.appendChild(div);
      });
    } else {
      box.textContent =
        state.lyrics.plainLyrics || 'Không tìm thấy lời bài hát cho ca khúc này.';
    }
  }
  state.lyrics.activeLineIndex = -1;
  updateKaraokeHighlight(getActiveDeckEl().currentTime || 0);
}

function updateKaraokeHighlight(currentSec) {
  const modalOpen = !el.trackModal.classList.contains('hidden');
  const fsOpen = !el.npOverlay.classList.contains('hidden');
  if ((!modalOpen && !fsOpen) || state.lyrics.parsedLines.length === 0) return;

  let idx = -1;
  for (let i = 0; i < state.lyrics.parsedLines.length; i++) {
    if (state.lyrics.parsedLines[i].timeSec <= currentSec + 0.2) idx = i;
    else break;
  }
  if (idx === state.lyrics.activeLineIndex) return;
  state.lyrics.activeLineIndex = idx;

  for (const container of [el.lyricsContent, el.npLyricsContent]) {
    const nodes = container.querySelectorAll('.lyric-line');
    nodes.forEach((n, i) => {
      const active = i === idx;
      n.classList.toggle('active', active);
      if (active) n.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
  }
}

async function loadLyricsForTrack(track) {
  const trackKey = `${track.artist}::${track.title}`;
  if (state.lyrics.loadedForKey === trackKey) {
    renderLyricsIntoContainers();
    return;
  }

  state.lyrics.loadedForKey = trackKey;
  state.lyrics.parsedLines = [];
  state.lyrics.plainLyrics = 'Đang tải lời bài hát...';
  state.lyrics.statusText = 'Đang tìm...';
  renderLyricsIntoContainers();

  try {
    const res = await fetch(
      apiUrl(
        `/api/lyrics?title=${encodeURIComponent(track.title)}&artist=${encodeURIComponent(track.artist)}&durationMs=${Number(track.durationMs) || 0}`
      )
    );
    const data = await parseJsonResponse(res);
    const synced = parseLrc(data.syncedLyrics);

    if (synced.length > 0) {
      state.lyrics.parsedLines = synced;
      state.lyrics.plainLyrics = '';
      state.lyrics.statusText = 'Karaoke đồng bộ (bấm vào câu để tua)';
    } else if (data.found && data.plainLyrics) {
      state.lyrics.parsedLines = [];
      state.lyrics.plainLyrics = data.plainLyrics;
      state.lyrics.statusText = 'Nguồn: LRCLIB';
    } else {
      state.lyrics.parsedLines = [];
      state.lyrics.plainLyrics = 'Không tìm thấy lời bài hát cho ca khúc này.';
      state.lyrics.statusText = '';
    }
  } catch {
    state.lyrics.parsedLines = [];
    state.lyrics.plainLyrics = 'Không thể tải lời bài hát.';
    state.lyrics.statusText = '';
  }
  renderLyricsIntoContainers();
}

async function openTrackDetails(track) {
  el.detailCover.src = track.coverUrl || state.collection?.coverUrl || FALLBACK_COVER;
  el.detailTitle.textContent = track.title;
  el.detailArtist.textContent = track.artist;

  const tags = [
    track.album ? `Album: ${track.album}` : null,
    track.durationMs ? `Thời lượng: ${formatDuration(track.durationMs)}` : null,
    track.sizeBytes ? `Dung lượng: ${formatSize(track.sizeBytes)}` : null,
    track.hasLyrics ? 'Đã nhúng Lyrics ID3' : null,
  ].filter(Boolean);

  el.detailTags.innerHTML = tags
    .map((t) => `<span class="pill pill-subtle">${escapeHtml(t)}</span>`)
    .join('');

  openModal(el.trackModal);
  await loadLyricsForTrack(track);
}

/* ---------------- Track Filtering & Rendering ---------------- */

function getFilteredTracks() {
  const q = state.searchQuery.trim().toLowerCase();
  return state.tracks.filter((t) => {
    if (q) {
      const hay = `${t.title} ${t.artist} ${t.album || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (state.filterMode === 'selected') return state.selectedSet.has(t.index);
    if (state.filterMode === 'done') return t.status === 'done';
    if (state.filterMode === 'error') return t.status === 'error';
    return true;
  });
}

function updateSelectedCounter() {
  const visible = getFilteredTracks();
  el.selectedCount.textContent = String(state.selectedSet.size);
  el.totalCount.textContent = String(state.tracks.length);

  const visibleChecked = visible.filter((t) => state.selectedSet.has(t.index)).length;
  el.selectAll.checked = visible.length > 0 && visibleChecked === visible.length;
  el.selectAll.indeterminate = visibleChecked > 0 && visibleChecked < visible.length;
}

function renderStatusBadge(track) {
  switch (track.status) {
    case 'queued':
      return `<span class="status-badge status-queued">Đang chờ</span>`;
    case 'searching':
      return `<span class="status-badge status-active">Đang tìm nhạc...</span>`;
    case 'downloading':
      return `<span class="status-badge status-active">Đang tải ${track.progress || 0}%</span>`;
    case 'converting':
      return `<span class="status-badge status-active">Chuyển đổi...</span>`;
    case 'done': {
      const sizeText = track.sizeBytes ? ` (${formatSize(track.sizeBytes)})` : '';
      return `
        <span class="status-badge status-done">Xong${sizeText}</span>
        <a class="dl-single-btn" href="${apiUrl(`/api/jobs/${encodeURIComponent(state.jobId)}/tracks/${track.index}/download`)}">Tải về</a>
      `;
    }
    case 'error':
      return `<span class="status-badge status-error" title="${escapeHtml(track.error || '')}">Lỗi</span>`;
    case 'cancelled':
      return `<span class="status-badge status-error">Đã huỷ</span>`;
    default:
      return `<span class="status-badge status-idle">${track.previewUrl ? 'Nghe thử' : 'Sẵn sàng'}</span>`;
  }
}

function renderVisibleTracks() {
  if (!state.tracks.length) {
    el.trackList.innerHTML = '';
    return;
  }

  const visible = getFilteredTracks();
  const playQueue = visible.map((t) => ({
    key: `job:${state.jobId || 'inspect'}:${t.index}`,
    track: t,
    context: { type: 'job' },
  }));

  el.trackList.innerHTML = '';
  if (visible.length === 0) {
    el.trackList.innerHTML =
      '<li class="track-item"><div class="track-info" style="grid-column: 1/-1; text-align:center; color:var(--muted);">Không có bài hát nào khớp bộ lọc.</div></li>';
    updateSelectedCounter();
    return;
  }

  visible.forEach((track, qIdx) => {
    const key = playQueue[qIdx].key;
    const isCurrent = state.player.activeKey === key;
    const isPlaying = isCurrent && state.player.isPlaying;
    const canPlay = track.status === 'done' || Boolean(track.previewUrl);

    const li = document.createElement('li');
    li.className = `track-item ${isCurrent ? 'is-playing' : ''}`;
    li.dataset.index = String(track.index);

    const playIcon = isPlaying
      ? '<span class="eq-bars"><span></span><span></span><span></span></span>'
      : '&#9654;';

    li.innerHTML = `
      <input
        type="checkbox"
        data-index="${track.index}"
        ${state.selectedSet.has(track.index) ? 'checked' : ''}
        ${state.isJobMode ? 'disabled' : ''}
      />
      <span class="track-index">${track.index}</span>
      <button type="button" class="track-play-btn" ${canPlay ? '' : 'disabled'} title="${canPlay ? 'Phát nhạc' : 'Chưa có bản nghe thử — hãy tải về'}">
        ${playIcon}
      </button>
      <div class="track-info">
        <button type="button" class="track-title-btn" title="Xem chi tiết &amp; Karaoke">${escapeHtml(track.title)}</button>
        <div class="track-artist">${escapeHtml(track.artist)}</div>
      </div>
      <span class="track-duration">${formatDuration(track.durationMs)}</span>
      <div class="track-status">${renderStatusBadge(track)}</div>
    `;

    li.querySelector('input[type="checkbox"]').addEventListener('change', (e) => {
      if (e.target.checked) state.selectedSet.add(track.index);
      else state.selectedSet.delete(track.index);
      updateSelectedCounter();
    });

    li.querySelector('.track-play-btn').addEventListener('click', () => {
      togglePlayForKey(playQueue, qIdx);
    });

    li.querySelector('.track-title-btn').addEventListener('click', () => {
      openTrackDetails(track);
    });

    el.trackList.appendChild(li);
  });

  updateSelectedCounter();
}

function renderCollectionHeader(collection) {
  el.playlistSection.classList.remove('hidden');
  applyThemeColor(collection.themeColor);
  el.playlistCover.src = collection.coverUrl || FALLBACK_COVER;
  el.playlistType.textContent =
    collection.type === 'album'
      ? 'ALBUM'
      : collection.type === 'track'
      ? 'BÀI HÁT'
      : 'PLAYLIST';

  if (collection.platform === 'youtube') {
    el.playlistSourceBadge.textContent = 'YouTube';
    el.playlistSourceBadge.classList.remove('hidden');
  } else if (collection.source === 'api') {
    el.playlistSourceBadge.textContent = 'Spotify API';
    el.playlistSourceBadge.classList.remove('hidden');
  } else {
    el.playlistSourceBadge.classList.add('hidden');
  }

  el.playlistName.textContent = collection.name;
  el.playlistCreator.textContent = `${collection.creator} • ${collection.totalTracks} bài hát`;
  el.watchPlaylistBtn.classList.toggle('hidden', collection.type !== 'playlist');

  if (collection.isCappedAt100) {
    el.playlistNote.textContent =
      'Playlist >100 bài: Chế độ không API key lấy tối đa 100 bài đầu. Mở "Cài đặt" để nhập Spotify API lấy toàn bộ playlist.';
    el.playlistNote.classList.remove('hidden');
  } else {
    el.playlistNote.classList.add('hidden');
  }
}

function updateOverallProgress(job) {
  const total = job.tracks.length || 1;
  const finishedCount = job.tracks.filter(
    (t) => t.status === 'done' || t.status === 'error' || t.status === 'cancelled'
  ).length;
  const doneCount = job.tracks.filter((t) => t.status === 'done').length;
  const failedCount = job.tracks.filter((t) => t.status === 'error').length;

  const avgProgress =
    job.tracks.reduce((sum, t) => sum + (Number(t.progress) || 0), 0) / total;

  el.overallWrap.classList.remove('hidden');
  el.overallCountText.textContent = `${doneCount} / ${total} bài xong`;
  el.overallProgressBar.style.width = `${Math.round(avgProgress)}%`;

  if (job.outputDir) {
    state.jobOutputDir = job.outputDir;
    el.outputDirNote.textContent = `Thư mục lưu trên máy: ${job.outputDir}`;
    el.outputDirNote.classList.remove('hidden');
    el.openFolderBtn.classList.remove('hidden');
  }

  const isRunning = job.status === 'running' || job.status === 'queued';
  el.cancelBtn.classList.toggle('hidden', !isRunning);
  el.downloadZipBtn.classList.toggle('hidden', doneCount === 0);
  el.retryBtn.classList.toggle('hidden', isRunning || failedCount === 0);
  el.startSelectedBtn.classList.add('hidden');

  const mode = el.downloadMode.value;
  if (mode === 'individual') {
    for (const t of job.tracks) {
      const key = `${job.jobId}:${t.index}`;
      if (t.status === 'done' && !state.individualDownloaded.has(key)) {
        state.individualDownloaded.add(key);
        enqueueIndividualDownload(apiUrl(`/api/jobs/${encodeURIComponent(job.jobId)}/tracks/${t.index}/download`));
      }
    }
  }

  if (isRunning) {
    el.overallStatusText.textContent = `Đang tải & chuyển đổi (${finishedCount}/${total})...`;
  } else if (job.status === 'completed') {
    el.overallStatusText.textContent = `Hoàn tất! Đã tải xong ${doneCount} file.`;
    el.overallProgressBar.style.width = '100%';
    if (mode === 'zip' && state.autoZipJobId !== job.jobId && doneCount > 0) {
      state.autoZipJobId = job.jobId;
      triggerBrowserDownload(apiUrl(`/api/jobs/${encodeURIComponent(job.jobId)}/download-zip`));
    }
    loadLibrary();
  } else if (job.status === 'partial') {
    el.overallStatusText.textContent = `Xong ${doneCount}/${total} bài (${failedCount} bài lỗi).`;
    if (mode === 'zip' && state.autoZipJobId !== job.jobId && doneCount > 0) {
      state.autoZipJobId = job.jobId;
      triggerBrowserDownload(apiUrl(`/api/jobs/${encodeURIComponent(job.jobId)}/download-zip`));
    }
    loadLibrary();
  } else if (job.status === 'cancelled') {
    el.overallStatusText.textContent = 'Đã huỷ quá trình tải.';
    loadLibrary();
  } else {
    el.overallStatusText.textContent = 'Không thể tải các bài hát đã chọn.';
  }
}

/* ---------------- Inspect & Job Execution ---------------- */

function getJobOptionsPayload() {
  const customDir = el.customDirInput.value.trim();
  return {
    bitrate: el.bitrateSelect.value,
    audioFormat: el.formatSelect.value,
    normalizeAudio: el.normalizeAudioCheck.checked,
    customDir: customDir || undefined,
    fileTemplate: el.fileTemplateSelect.value,
    folderStructure: el.folderStructureSelect.value,
    embedLyrics: el.embedLyricsCheck.checked,
  };
}

async function inspectUrl(url) {
  showAlert('');
  setBusy(true);
  el.inspectBtn.textContent = 'Đang lấy danh sách...';
  el.playlistSection.classList.add('hidden');
  el.skeletonSection.classList.remove('hidden');

  try {
    const res = await fetch(apiUrl('/api/inspect'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    const data = await parseJsonResponse(res);
    if (!res.ok) throw new Error(data.error || 'Lỗi không xác định');

    closeEventSource();
    state.jobId = null;
    state.isJobMode = false;
    state.collection = data;
    state.tracks = data.tracks.map((t) => ({ ...t }));
    state.selectedSet = new Set(data.tracks.map((t) => t.index));
    state.filterMode = 'all';
    state.searchQuery = '';
    el.trackSearch.value = '';
    for (const c of el.filterChips) c.classList.toggle('active', c.dataset.filter === 'all');

    renderCollectionHeader(data);
    renderVisibleTracks();

    el.overallWrap.classList.add('hidden');
    el.downloadZipBtn.classList.add('hidden');
    el.openFolderBtn.classList.add('hidden');
    el.retryBtn.classList.add('hidden');
    el.cancelBtn.classList.add('hidden');
    el.startSelectedBtn.classList.remove('hidden');
    el.selectAllWrap.classList.remove('hidden');
    return data;
  } finally {
    el.skeletonSection.classList.add('hidden');
    setBusy(false);
    el.inspectBtn.textContent = 'Xem danh sách';
  }
}

function attachJobStream(job) {
  closeEventSource();
  const es = new EventSource(apiUrl(`/api/jobs/${encodeURIComponent(state.jobId)}/events`));
  state.eventSource = es;

  es.addEventListener('track', (evt) => {
    const track = JSON.parse(evt.data);
    const idx = state.tracks.findIndex((t) => t.index === track.index);
    if (idx !== -1) state.tracks[idx] = track;
    renderVisibleTracks();
    updateOverallProgress({ ...job, tracks: state.tracks, status: job.status });
  });

  es.addEventListener('job', (evt) => {
    const updated = JSON.parse(evt.data);
    job.status = updated.status;
    state.tracks = updated.tracks;
    state.jobOutputDir = updated.outputDir;
    renderVisibleTracks();
    updateOverallProgress(updated);
    if (
      updated.status === 'completed' ||
      updated.status === 'partial' ||
      updated.status === 'failed' ||
      updated.status === 'cancelled'
    ) {
      es.close();
      if (state.eventSource === es) state.eventSource = null;
    }
  });
}

async function startDownloadJob(url, selectedIndexes = null) {
  showAlert('');
  closeEventSource();
  setBusy(true);

  try {
    const res = await fetch(apiUrl('/api/jobs'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, selectedIndexes, ...getJobOptionsPayload() }),
    });
    const data = await parseJsonResponse(res);
    if (!res.ok) throw new Error(data.error || 'Không thể bắt đầu tải.');

    state.jobId = data.jobId;
    state.isJobMode = true;
    const job = data.job;
    state.tracks = job.tracks;
    state.selectedSet = new Set(job.tracks.map((t) => t.index));

    renderCollectionHeader({
      ...job.playlist,
      totalTracks: job.total,
      isCappedAt100: state.collection?.isCappedAt100 || false,
      source: state.collection?.source || 'embed',
    });
    el.selectAllWrap.classList.add('hidden');
    renderVisibleTracks();
    updateOverallProgress(job);
    attachJobStream(job);
  } finally {
    setBusy(false);
  }
}

el.watchPlaylistBtn.addEventListener('click', async () => {
  if (!state.collection) return;
  const res = await fetch(apiUrl('/api/watched'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: state.collection.url,
      bitrate: el.bitrateSelect.value,
      audioFormat: el.formatSelect.value,
      normalizeAudio: el.normalizeAudioCheck.checked,
    }),
  });
  const data = await parseJsonResponse(res);
  if (!res.ok) return showToast(data.error || 'Không thể theo dõi playlist.');
  showToast(`Đã thêm "${state.collection.name}" vào danh sách theo dõi bài mới!`);
});

/* ---------------- Multi-Link Batch Queue ---------------- */

function renderBatchQueue() {
  if (state.batchItems.length === 0) {
    el.batchSection.classList.add('hidden');
    return;
  }
  el.batchSection.classList.remove('hidden');
  const doneCount = state.batchItems.filter(
    (b) => b.status === 'completed' || b.status === 'partial'
  ).length;
  el.batchSummary.textContent = `${doneCount} / ${state.batchItems.length} playlist hoàn tất`;

  el.batchList.innerHTML = '';
  for (const item of state.batchItems) {
    const li = document.createElement('li');
    li.className = 'batch-item';

    const statusBadge =
      item.status === 'queued'
        ? '<span class="status-badge status-queued">Đang chờ</span>'
        : item.status === 'running'
        ? `<span class="status-badge status-active">Đang tải ${item.completed}/${item.total}</span>`
        : item.status === 'completed'
        ? `<span class="status-badge status-done">Hoàn tất (${item.completed} bài)</span>`
        : item.status === 'partial'
        ? `<span class="status-badge status-done">Xong ${item.completed}/${item.total}</span>`
        : `<span class="status-badge status-error" title="${escapeHtml(item.error || '')}">Lỗi</span>`;

    li.innerHTML = `
      <div class="batch-item-info">
        <div class="batch-item-title">${escapeHtml(item.title || item.url)}</div>
        <div class="batch-item-sub">${escapeHtml(item.url)}</div>
      </div>
      <div class="batch-item-actions">
        ${statusBadge}
        ${
          item.jobId && (item.status === 'completed' || item.status === 'partial')
            ? `<a class="dl-single-btn" href="${apiUrl(`/api/jobs/${encodeURIComponent(item.jobId)}/download-zip`)}">Tải ZIP</a>`
            : ''
        }
        ${
          item.outputDir
            ? `<button type="button" class="ghost-btn batch-open-dir admin-only">Mở thư mục</button>`
            : ''
        }
      </div>
    `;
    const openBtn = li.querySelector('.batch-open-dir');
    if (openBtn) openBtn.addEventListener('click', () => openLocalFolder(item.outputDir));
    el.batchList.appendChild(li);
  }
}

async function runBatchQueue() {
  if (state.batchRunning) return;
  state.batchRunning = true;

  try {
    for (const item of state.batchItems) {
      if (item.status !== 'queued') continue;
      item.status = 'running';
      item.completed = 0;
      item.total = 0;
      renderBatchQueue();

      try {
        const res = await fetch(apiUrl('/api/jobs'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: item.url, ...getJobOptionsPayload() }),
        });
        const data = await parseJsonResponse(res);
        if (!res.ok) throw new Error(data.error || 'Lỗi khởi tạo');

        item.jobId = data.jobId;
        item.title = data.job.playlist.name;
        item.total = data.job.total;
        item.outputDir = data.job.outputDir;
        renderBatchQueue();

        while (true) {
          await new Promise((r) => setTimeout(r, 1400));
          const jRes = await fetch(apiUrl(`/api/jobs/${encodeURIComponent(item.jobId)}`));
          const job = await parseJsonResponse(jRes);
          item.completed = job.completed;
          item.total = job.total;
          renderBatchQueue();
          if (job.status !== 'running' && job.status !== 'queued') {
            item.status = job.status;
            break;
          }
        }
      } catch (err) {
        item.status = 'error';
        item.error = err.message;
      }
      renderBatchQueue();
    }
  } finally {
    state.batchRunning = false;
    loadLibrary();
    showToast('Đã xử lý xong hàng đợi playlist!');
  }
}

el.clearBatchBtn.addEventListener('click', () => {
  state.batchItems = state.batchItems.filter(
    (b) => b.status === 'queued' || b.status === 'running'
  );
  renderBatchQueue();
});

/* ---------------- Library, Favorites, Custom Playlists, Sync & Pro Tools ---------------- */

async function loadLibrary() {
  try {
    const requests = [fetch(apiUrl('/api/library')), fetch(apiUrl('/api/user-collections'))];
    if (state.serverInfo.isAdmin) {
      requests.push(fetch(apiUrl('/api/watched')));
    }
    const [libRes, colRes, watchRes] = await Promise.all(requests);
    const libData = await parseJsonResponse(libRes);
    const colData = await parseJsonResponse(colRes);
    state.libraryEntries = libData.entries || [];
    state.favorites = new Set(colData.favorites || []);
    state.customPlaylists = colData.playlists || [];
    if (watchRes) {
      const watchData = await parseJsonResponse(watchRes);
      state.watchedPlaylists = watchData.watched || [];
    }

    el.libraryBadge.textContent = String(state.libraryEntries.length);
    el.favCountBadge.textContent = `(${state.favorites.size})`;
    el.plCountBadge.textContent = `(${state.customPlaylists.length})`;
    renderLibrary();
  } catch {
    // ignore transient error
  }
}

function buildLibraryQueue(entry) {
  return entry.tracks.map((t) => ({
    key: `lib:${entry.entryId}:${t.fileName}`,
    track: { ...t, status: 'done' },
    context: { type: 'library', entryId: entry.entryId },
  }));
}

function createLibraryTrackRow(item, playQueue, idx, { customPlaylistId = null } = {}) {
  const t = item.track;
  const entryId = item.context.entryId;
  const favKey = `${entryId}::${t.fileName}`;
  const isFav = state.favorites.has(favKey);
  const isCurrent = state.player.activeKey === item.key;
  const isPlaying = isCurrent && state.player.isPlaying;
  const isMp3 = t.fileName.toLowerCase().endsWith('.mp3');

  const row = document.createElement('div');
  row.className = `lib-track-row ${isCurrent ? 'is-playing' : ''}`;

  const playlistOptions = state.customPlaylists
    .map((pl) => `<option value="${escapeHtml(pl.id)}">+ ${escapeHtml(pl.name)}</option>`)
    .join('');

  row.innerHTML = `
    <button type="button" class="track-play-btn">${isPlaying ? '&#10074;&#10074;' : '&#9654;'}</button>
    <div class="track-info">
      <button type="button" class="track-title-btn">${escapeHtml(t.title)}</button>
      <div class="track-artist">${escapeHtml(t.artist)} • ${formatSize(t.sizeBytes)}</div>
    </div>
    <div class="lib-track-actions">
      <button type="button" class="fav-btn ${isFav ? 'active' : ''}" title="Yêu thích">${isFav ? '♥' : '♡'}</button>
      <button type="button" class="ghost-btn lib-probe-btn" title="Thông số kỹ thuật (Codec, Bitrate, Hz)">Info</button>
      ${isMp3 ? '<button type="button" class="ghost-btn lib-tag-btn admin-only" title="Sửa thẻ ID3">Tag</button>' : ''}
      <button type="button" class="ghost-btn lib-trim-btn" title="Cắt nhạc chuông">Cắt</button>
      ${
        state.customPlaylists.length > 0 && !customPlaylistId
          ? `<select class="playlist-add-select" title="Thêm vào Playlist cá nhân"><option value="">+ Playlist</option>${playlistOptions}</select>`
          : ''
      }
      <a class="dl-single-btn" href="${apiUrl(`/api/library/${encodeURIComponent(entryId)}/tracks/${encodeURIComponent(t.fileName)}/download`)}">Tải</a>
      <button type="button" class="ghost-btn lib-del-track ${customPlaylistId ? '' : 'admin-only'}" title="${customPlaylistId ? 'Gỡ khỏi playlist' : 'Xóa file'}">Xóa</button>
    </div>
  `;

  row.querySelector('.track-play-btn').addEventListener('click', () => {
    togglePlayForKey(playQueue, idx);
  });
  row.querySelector('.track-title-btn').addEventListener('click', () => {
    openTrackDetails(t);
  });
  row.querySelector('.fav-btn').addEventListener('click', async () => {
    await fetch(apiUrl('/api/favorites/toggle'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entryId, fileName: t.fileName }),
    });
    loadLibrary();
  });

  row.querySelector('.lib-probe-btn').addEventListener('click', () => {
    openProbeModal(entryId, t);
  });

  const tagBtn = row.querySelector('.lib-tag-btn');
  if (tagBtn) tagBtn.addEventListener('click', () => openTagEditor(entryId, t));

  row.querySelector('.lib-trim-btn').addEventListener('click', () => {
    openTrimmerModal(entryId, t);
  });

  const addSel = row.querySelector('.playlist-add-select');
  if (addSel) {
    addSel.addEventListener('change', async () => {
      const plId = addSel.value;
      if (!plId) return;
      const res = await fetch(apiUrl(`/api/playlists/${encodeURIComponent(plId)}/tracks`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entryId, fileName: t.fileName }),
      });
      if (res.ok) showToast(`Đã thêm "${t.title}" vào playlist!`);
      addSel.value = '';
      loadLibrary();
    });
  }

  row.querySelector('.lib-del-track').addEventListener('click', async () => {
    if (customPlaylistId) {
      await fetch(apiUrl(`/api/playlists/${encodeURIComponent(customPlaylistId)}/tracks`), {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entryId, fileName: t.fileName }),
      });
      showToast(`Đã gỡ "${t.title}" khỏi playlist`);
    } else {
      await fetch(
        `/api/library/${encodeURIComponent(entryId)}/tracks/${encodeURIComponent(t.fileName)}`,
        { method: 'DELETE' }
      );
      showToast(`Đã xóa "${t.title}"`);
    }
    loadLibrary();
  });

  return row;
}

el.playAllLibraryBtn.addEventListener('click', () => {
  const fullQueue = state.libraryEntries.flatMap(buildLibraryQueue);
  if (fullQueue.length === 0) return showToast('Thư viện hiện đang trống.');
  playFromQueue(fullQueue, 0);
});

function renderSyncAndDedupView() {
  el.libraryList.innerHTML = '';

  // Section 1: Watched Playlists (Auto-Sync)
  const watchCard = document.createElement('section');
  watchCard.className = 'card lib-card';
  watchCard.innerHTML = `
    <div class="lib-top" style="margin-bottom:12px;">
      <div class="lib-info">
        <h3>Theo dõi &amp; Đồng bộ Playlist tự động</h3>
        <p class="creator">Kiểm tra bài hát mới thêm vào playlist và tự động tải phần mới.</p>
      </div>
    </div>
    <div id="watched-items-wrap" class="lib-tracks" style="border-top:none; padding-top:0;"></div>
  `;
  const wWrap = watchCard.querySelector('#watched-items-wrap');
  if (state.watchedPlaylists.length === 0) {
    wWrap.innerHTML =
      '<p class="creator">Chưa theo dõi playlist nào. Hãy phân tích 1 playlist rồi bấm "+ Theo dõi bài mới".</p>';
  } else {
    for (const w of state.watchedPlaylists) {
      const row = document.createElement('div');
      row.className = 'lib-track-row';
      const checkedStr = new Date(w.lastCheckedAt).toLocaleString('vi-VN');
      row.innerHTML = `
        <div class="track-info">
          <div class="track-title-btn" style="cursor:default; text-decoration:none;">${escapeHtml(w.name)}</div>
          <div class="track-artist">${w.totalKnown} bài đã biết • Kiểm tra lần cuối: ${checkedStr}</div>
        </div>
        <div class="lib-track-actions">
          <button type="button" class="primary-btn sync-now-btn">Kiểm tra &amp; Tải bài mới</button>
          <button type="button" class="danger-btn unwatch-btn">Bỏ theo dõi</button>
        </div>
      `;
      row.querySelector('.sync-now-btn').addEventListener('click', async (e) => {
        const btn = e.target;
        btn.disabled = true;
        btn.textContent = 'Đang kiểm tra...';
        try {
          const res = await fetch(apiUrl(`/api/watched/${encodeURIComponent(w.watchId)}/sync`), {
            method: 'POST',
          });
          const data = await parseJsonResponse(res);
          if (!res.ok) throw new Error(data.error || 'Lỗi đồng bộ');
          if (data.newCount === 0) {
            showToast(`"${w.name}" chưa có bài hát mới.`);
          } else {
            showToast(`Tìm thấy ${data.newCount} bài mới! Đang tự động tải...`);
            switchTab('downloader');
            state.jobId = data.jobId;
            state.isJobMode = true;
            state.tracks = data.job.tracks;
            renderCollectionHeader(data.job.playlist);
            el.selectAllWrap.classList.add('hidden');
            renderVisibleTracks();
            updateOverallProgress(data.job);
            attachJobStream(data.job);
          }
          loadLibrary();
        } catch (err) {
          showToast(err.message);
        } finally {
          btn.disabled = false;
          btn.textContent = 'Kiểm tra & Tải bài mới';
        }
      });
      row.querySelector('.unwatch-btn').addEventListener('click', async () => {
        await fetch(apiUrl(`/api/watched/${encodeURIComponent(w.watchId)}`), { method: 'DELETE' });
        showToast(`Đã bỏ theo dõi "${w.name}"`);
        loadLibrary();
      });
      wWrap.appendChild(row);
    }
  }
  el.libraryList.appendChild(watchCard);

  // Section 2: Duplicate Detector
  const dupCard = document.createElement('section');
  dupCard.className = 'card lib-card';
  dupCard.innerHTML = `
    <div class="lib-top">
      <div class="lib-info">
        <h3>Quét &amp; Gỡ bài hát trùng lặp</h3>
        <p class="creator">Phát hiện các bài hát giống nhau nằm rải rác ở nhiều lần tải để tiết kiệm dung lượng.</p>
      </div>
      <div class="lib-actions">
        <button type="button" id="scan-dup-btn" class="secondary-btn">Quét bài trùng</button>
        <button type="button" id="clean-dup-btn" class="danger-btn hidden">Xóa các bản trùng</button>
      </div>
    </div>
    <div id="dup-results" class="lib-tracks hidden"></div>
  `;

  const scanBtn = dupCard.querySelector('#scan-dup-btn');
  const cleanBtn = dupCard.querySelector('#clean-dup-btn');
  const dupWrap = dupCard.querySelector('#dup-results');

  const renderDupResults = (rep) => {
    if (!rep) return;
    dupWrap.classList.remove('hidden');
    if (rep.groupCount === 0) {
      cleanBtn.classList.add('hidden');
      dupWrap.innerHTML = '<p class="creator">Tuyệt vời! Không phát hiện bài hát trùng lặp nào.</p>';
      return;
    }
    cleanBtn.classList.remove('hidden');
    cleanBtn.textContent = `Xóa ${rep.extraCount} bản trùng (${formatSize(rep.reclaimableBytes)})`;
    dupWrap.innerHTML = rep.groups
      .map(
        (g) => `
      <div class="lib-track-row">
        <div class="track-info">
          <div class="track-title-btn" style="cursor:default; text-decoration:none;">${escapeHtml(g.artist)} — ${escapeHtml(g.title)}</div>
          <div class="track-artist">Giữ lại: ${escapeHtml(g.keep.playlistName)} • Bản trùng: ${g.extras.map((e) => escapeHtml(e.playlistName)).join(', ')}</div>
        </div>
        <span class="status-badge status-error">${g.extras.length} bản dư</span>
      </div>
    `
      )
      .join('');
  };

  if (state.duplicatesReport) renderDupResults(state.duplicatesReport);

  scanBtn.addEventListener('click', async () => {
    scanBtn.disabled = true;
    try {
      const res = await fetch(apiUrl('/api/library/duplicates'));
      state.duplicatesReport = await parseJsonResponse(res);
      renderDupResults(state.duplicatesReport);
    } catch (err) {
      showToast(err.message);
    } finally {
      scanBtn.disabled = false;
    }
  });

  cleanBtn.addEventListener('click', async () => {
    if (!state.duplicatesReport) return;
    try {
      const targets = state.duplicatesReport.groups.flatMap((g) => g.extras);
      const res = await fetch(apiUrl('/api/library/deduplicate'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: targets }),
      });
      const data = await parseJsonResponse(res);
      showToast(`Đã dọn dẹp ${data.deleted || 0} bản trùng lặp!`);
      state.duplicatesReport = null;
      loadLibrary();
    } catch (err) {
      showToast(err.message);
    }
  });

  el.libraryList.appendChild(dupCard);
}

function renderLibrary() {
  if (!el.libraryList) return;
  const q = state.librarySearch.trim().toLowerCase();

  if (state.libraryView === 'sync') {
    renderSyncAndDedupView();
    return;
  }

  if (state.libraryView === 'favorites') {
    const allItems = state.libraryEntries.flatMap(buildLibraryQueue);
    const favItems = allItems.filter((item) => {
      const key = `${item.context.entryId}::${item.track.fileName}`;
      if (!state.favorites.has(key)) return false;
      if (!q) return true;
      return `${item.track.title} ${item.track.artist}`.toLowerCase().includes(q);
    });

    if (favItems.length === 0) {
      el.libraryList.innerHTML =
        '<section class="card"><p class="creator" style="text-align:center; padding: 20px 0;">Chưa có bài hát yêu thích nào. Hãy bấm ♥ ở bất kỳ bài hát nào trong thư viện.</p></section>';
      return;
    }

    const card = document.createElement('section');
    card.className = 'card lib-card';
    card.innerHTML = `
      <div class="lib-top">
        <div class="lib-info"><h3>Danh sách Yêu thích (${favItems.length} bài)</h3></div>
        <div class="lib-actions">
          <button type="button" class="primary-btn" id="play-favs-btn">Phát tất cả</button>
        </div>
      </div>
      <div class="lib-tracks"></div>
    `;
    card.querySelector('#play-favs-btn').addEventListener('click', () => playFromQueue(favItems, 0));
    const listWrap = card.querySelector('.lib-tracks');
    favItems.forEach((item, idx) => listWrap.appendChild(createLibraryTrackRow(item, favItems, idx)));
    el.libraryList.innerHTML = '';
    el.libraryList.appendChild(card);
    return;
  }

  if (state.libraryView === 'playlists') {
    el.libraryList.innerHTML = '';
    const creatorCard = document.createElement('section');
    creatorCard.className = 'card lib-card';
    creatorCard.innerHTML = `
      <form id="create-pl-form" class="create-playlist-bar">
        <input id="new-pl-name" type="text" placeholder="Nhập tên Playlist cá nhân mới..." required />
        <button type="submit" class="primary-btn">+ Tạo Playlist</button>
      </form>
    `;
    creatorCard.querySelector('#create-pl-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = creatorCard.querySelector('#new-pl-name').value.trim();
      if (!name) return;
      await fetch(apiUrl('/api/playlists'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      showToast(`Đã tạo playlist "${name}"`);
      loadLibrary();
    });
    el.libraryList.appendChild(creatorCard);

    if (state.customPlaylists.length === 0) {
      const empty = document.createElement('section');
      empty.className = 'card';
      empty.innerHTML =
        '<p class="creator" style="text-align:center; padding: 16px 0;">Chưa có playlist cá nhân nào. Tạo mới ở trên rồi thêm bài hát từ Lịch sử tải!</p>';
      el.libraryList.appendChild(empty);
      return;
    }

    for (const pl of state.customPlaylists) {
      const items = (pl.items || [])
        .filter((i) => !q || `${i.track.title} ${i.track.artist}`.toLowerCase().includes(q))
        .map((i) => ({
          key: `pl:${pl.id}:${i.entryId}:${i.fileName}`,
          track: { ...i.track, status: 'done' },
          context: { type: 'library', entryId: i.entryId },
        }));

      const card = document.createElement('section');
      card.className = 'card lib-card';
      card.innerHTML = `
        <div class="lib-top">
          <div class="lib-info">
            <h3>${escapeHtml(pl.name)}</h3>
            <p class="creator">${pl.items.length} bài hát</p>
          </div>
          <div class="lib-actions">
            <button type="button" class="primary-btn pl-play-btn">Phát</button>
            <a class="secondary-btn" style="text-decoration:none; display:inline-flex; align-items:center;" href="${apiUrl(`/api/playlists/${encodeURIComponent(pl.id)}/download-zip`)}">Tải ZIP</a>
            <select class="export-select pl-export-sel">
              <option value="">Xuất...</option>
              <option value="m3u8">M3U8 (VLC)</option>
              <option value="csv">CSV (Excel)</option>
              <option value="json">JSON</option>
            </select>
            <button type="button" class="danger-btn pl-del-btn">Xóa</button>
          </div>
        </div>
        <div class="lib-tracks"></div>
      `;
      card.querySelector('.pl-play-btn').addEventListener('click', () => {
        if (items.length) playFromQueue(items, 0);
        else showToast('Playlist này chưa có bài hát nào.');
      });
      card.querySelector('.pl-export-sel').addEventListener('change', (e) => {
        if (!e.target.value) return;
        triggerBrowserDownload(apiUrl(`/api/playlists/${encodeURIComponent(pl.id)}/export?format=${e.target.value}`));
        e.target.value = '';
      });
      card.querySelector('.pl-del-btn').addEventListener('click', async () => {
        await fetch(apiUrl(`/api/playlists/${encodeURIComponent(pl.id)}`), { method: 'DELETE' });
        showToast(`Đã xóa playlist "${pl.name}"`);
        loadLibrary();
      });

      const wrap = card.querySelector('.lib-tracks');
      items.forEach((item, idx) => {
        wrap.appendChild(createLibraryTrackRow(item, items, idx, { customPlaylistId: pl.id }));
      });
      el.libraryList.appendChild(card);
    }
    return;
  }

  // Default view: History
  if (state.libraryEntries.length === 0) {
    el.libraryList.innerHTML =
      '<section class="card"><p class="creator" style="text-align:center; padding: 20px 0;">Chưa có playlist nào trong thư viện. Hãy tải một playlist để lưu tại đây!</p></section>';
    return;
  }

  el.libraryList.innerHTML = '';
  for (const entry of state.libraryEntries) {
    const queueAll = buildLibraryQueue(entry);
    const filteredQueue = q
      ? queueAll.filter((i) =>
          `${i.track.title} ${i.track.artist} ${entry.playlist.name}`.toLowerCase().includes(q)
        )
      : queueAll;

    if (q && filteredQueue.length === 0) continue;

    const card = document.createElement('section');
    card.className = 'card lib-card';
    const dateStr = new Date(entry.createdAt).toLocaleString('vi-VN');

    card.innerHTML = `
      <div class="lib-top">
        <img class="lib-cover" src="${escapeHtml(entry.playlist.coverUrl || FALLBACK_COVER)}" alt="" />
        <div class="lib-info">
          <h3>${escapeHtml(entry.playlist.name)}</h3>
          <p class="creator">${entry.trackCount} bài • ${formatSize(entry.totalBytes)} • ${escapeHtml(entry.bitrate)} kbps • ${dateStr}</p>
          ${entry.outputDir ? `<p class="output-dir">${escapeHtml(entry.outputDir)}</p>` : ''}
        </div>
        <div class="lib-actions">
          <button type="button" class="primary-btn lib-play-all">Phát</button>
          <a class="secondary-btn" style="text-decoration:none; display:inline-flex; align-items:center;" href="${apiUrl(`/api/library/${encodeURIComponent(entry.entryId)}/download-zip`)}">Tải ZIP</a>
          <button type="button" class="secondary-btn lib-convert-btn">Chuyển đổi</button>
          <select class="export-select lib-export-sel">
            <option value="">Xuất...</option>
            <option value="m3u8">M3U8 (VLC)</option>
            <option value="csv">CSV (Excel)</option>
            <option value="json">JSON</option>
          </select>
          <button type="button" class="secondary-btn lib-open-btn admin-only">Mở thư mục</button>
          <button type="button" class="secondary-btn lib-toggle-btn">Xem bài hát</button>
          <button type="button" class="danger-btn lib-delete-btn admin-only">Xóa</button>
        </div>
      </div>
      <div class="lib-tracks hidden"></div>
    `;

    card.querySelector('.lib-play-all').addEventListener('click', () => {
      playFromQueue(filteredQueue, 0);
    });
    card.querySelector('.lib-convert-btn').addEventListener('click', () => {
      openConvertModal(entry);
    });
    card.querySelector('.lib-export-sel').addEventListener('change', (e) => {
      if (!e.target.value) return;
      triggerBrowserDownload(apiUrl(`/api/library/${encodeURIComponent(entry.entryId)}/export?format=${e.target.value}`));
      e.target.value = '';
    });

    const tracksWrap = card.querySelector('.lib-tracks');
    const toggleBtn = card.querySelector('.lib-toggle-btn');

    filteredQueue.forEach((item, idx) => {
      tracksWrap.appendChild(createLibraryTrackRow(item, filteredQueue, idx));
    });

    if (q || filteredQueue.some((i) => i.key === state.player.activeKey)) {
      tracksWrap.classList.remove('hidden');
      toggleBtn.textContent = 'Thu gọn';
    }

    toggleBtn.addEventListener('click', () => {
      const hidden = tracksWrap.classList.toggle('hidden');
      toggleBtn.textContent = hidden ? 'Xem bài hát' : 'Thu gọn';
    });

    card.querySelector('.lib-open-btn').addEventListener('click', () => {
      openLocalFolder(entry.outputDir);
    });

    card.querySelector('.lib-delete-btn').addEventListener('click', async () => {
      await fetch(apiUrl(`/api/library/${encodeURIComponent(entry.entryId)}`), { method: 'DELETE' });
      showToast(`Đã xóa playlist "${entry.playlist.name}" khỏi thư viện`);
      loadLibrary();
    });

    el.libraryList.appendChild(card);
  }
}

/* ---------------- Pro Tools: Probe, Tag Editor, Trimmer, Batch Convert, QR Share ---------------- */

async function openProbeModal(entryId, track) {
  el.probeBody.innerHTML = '<p class="creator">Đang phân tích file âm thanh...</p>';
  openModal(el.probeModal);
  try {
    const res = await fetch(
      apiUrl(`/api/library/${encodeURIComponent(entryId)}/tracks/${encodeURIComponent(track.fileName)}/probe`)
    );
    const info = await parseJsonResponse(res);
    if (!res.ok) throw new Error(info.error || 'Lỗi phân tích');
    el.probeBody.innerHTML = `
      <p class="creator"><strong>${escapeHtml(info.fileName)}</strong></p>
      <div class="probe-grid">
        <div class="probe-cell"><small>Định dạng / Codec</small><strong>${escapeHtml(info.format)} (${escapeHtml(info.codec || 'N/A')})</strong></div>
        <div class="probe-cell"><small>Bitrate thực tế</small><strong>${info.bitrateKbps ? `${info.bitrateKbps} kbps` : 'Lossless / N/A'}</strong></div>
        <div class="probe-cell"><small>Tần số lấy mẫu</small><strong>${info.sampleRateHz ? `${info.sampleRateHz} Hz` : 'N/A'}</strong></div>
        <div class="probe-cell"><small>Kênh âm thanh</small><strong>${escapeHtml(info.channels || 'N/A')}</strong></div>
        <div class="probe-cell"><small>Thời lượng</small><strong>${escapeHtml(info.duration || 'N/A')}</strong></div>
        <div class="probe-cell"><small>Dung lượng</small><strong>${formatSize(info.sizeBytes)}</strong></div>
      </div>
    `;
  } catch (err) {
    el.probeBody.innerHTML = `<div class="alert">${escapeHtml(err.message)}</div>`;
  }
}

function openConvertModal(entry) {
  state.convertTarget = entry;
  el.convertMsg.classList.add('hidden');
  el.convertPlName.textContent = `Playlist: ${entry.playlist.name} (${entry.trackCount} bài)`;
  openModal(el.convertModal);
}

el.convertForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!state.convertTarget) return;
  el.convertMsg.classList.add('hidden');
  el.convSubmitBtn.disabled = true;
  el.convSubmitBtn.textContent = 'Đang chuyển đổi...';

  try {
    const format = el.convFormat.value;
    const res = await fetch(
      apiUrl(`/api/library/${encodeURIComponent(state.convertTarget.entryId)}/convert`),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          format,
          bitrate: el.convBitrate.value,
          normalizeAudio: el.convNormalize.checked,
        }),
      }
    );
    if (!res.ok) {
      const err = await parseJsonResponse(res).catch((e) => ({ error: e.message }));
      throw new Error(err.error || 'Lỗi chuyển đổi.');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${state.convertTarget.playlist.name} (${format.toUpperCase()}).zip`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    showToast('Đã chuyển đổi & tải xuống gói ZIP mới!');
    closeAllModals();
  } catch (err) {
    el.convertMsg.textContent = err.message;
    el.convertMsg.className = 'alert';
  } finally {
    el.convSubmitBtn.disabled = false;
    el.convSubmitBtn.textContent = 'Chuyển đổi & Tải ZIP';
  }
});

async function openShareModal() {
  const urls = new Set([window.location.origin]);
  for (const lan of state.serverInfo.lanUrls || []) {
    urls.add(lan);
  }
  const primaryUrl = state.serverInfo.lanUrls?.[0] || window.location.origin;

  el.shareBody.innerHTML = `
    <div class="qr-box">
      <img src="${apiUrl(`/api/qr?text=${encodeURIComponent(primaryUrl)}`)}" alt="QR Code" width="200" height="200" />
    </div>
    <p class="creator">Quét mã QR bằng điện thoại (chung mạng Wi-Fi hoặc link Public) để dùng SpoDown ngay:</p>
    <div style="display:flex; flex-direction:column; gap:6px; width:100%;">
      ${Array.from(urls)
        .map(
          (u) =>
            `<button type="button" class="secondary-btn copy-url-btn" data-url="${escapeHtml(u)}">📋 ${escapeHtml(u)}</button>`
        )
        .join('')}
    </div>
  `;
  el.shareBody.querySelectorAll('.copy-url-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await navigator.clipboard.writeText(btn.dataset.url).catch(() => {});
      showToast(`Đã sao chép: ${btn.dataset.url}`);
    });
  });
  openModal(el.shareModal);
}

el.openShareBtn.addEventListener('click', openShareModal);
el.openShortcutsBtn.addEventListener('click', () => openModal(el.shortcutsModal));

async function openTagEditor(entryId, track) {
  state.tagTarget = { entryId, fileName: track.fileName };
  state.tagNewCoverDataUrl = null;
  el.tagCoverFile.value = '';
  el.tagMsg.classList.add('hidden');
  el.tagTitle.value = track.title;
  el.tagArtist.value = track.artist;
  el.tagAlbum.value = track.album || '';
  el.tagLyrics.value = '';
  el.tagCoverPreview.src = track.coverUrl || FALLBACK_COVER;
  openModal(el.tagModal);

  try {
    const res = await fetch(
      apiUrl(`/api/library/${encodeURIComponent(entryId)}/tracks/${encodeURIComponent(track.fileName)}/tags`)
    );
    const data = await parseJsonResponse(res);
    if (res.ok) {
      el.tagTitle.value = data.title || track.title;
      el.tagArtist.value = data.artist || track.artist;
      el.tagAlbum.value = data.album || track.album || '';
      el.tagLyrics.value = data.lyrics || '';
      if (data.coverDataUrl) el.tagCoverPreview.src = data.coverDataUrl;
    }
  } catch {
    // keep defaults
  }
}

el.tagCoverFile.addEventListener('change', () => {
  const file = el.tagCoverFile.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    state.tagNewCoverDataUrl = String(reader.result || '');
    el.tagCoverPreview.src = state.tagNewCoverDataUrl;
  };
  reader.readAsDataURL(file);
});

el.tagForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!state.tagTarget) return;
  el.tagMsg.classList.add('hidden');

  const payload = {
    title: el.tagTitle.value.trim(),
    artist: el.tagArtist.value.trim(),
    album: el.tagAlbum.value.trim(),
    lyrics: el.tagLyrics.value,
  };
  if (state.tagNewCoverDataUrl) payload.coverDataUrl = state.tagNewCoverDataUrl;

  const res = await fetch(
    apiUrl(`/api/library/${encodeURIComponent(state.tagTarget.entryId)}/tracks/${encodeURIComponent(state.tagTarget.fileName)}/tags`),
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
  const data = await parseJsonResponse(res).catch((err) => ({ error: err.message }));
  if (!res.ok) {
    el.tagMsg.textContent = data.error || 'Không thể lưu thẻ ID3.';
    el.tagMsg.className = 'alert';
    return;
  }

  showToast('Đã cập nhật thẻ ID3 thành công!');
  closeAllModals();
  loadLibrary();
});

function openTrimmerModal(entryId, track) {
  state.trimTarget = { entryId, track };
  el.trimMsg.classList.add('hidden');
  el.trimTrackName.textContent = `${track.artist} — ${track.title}`;
  const maxSec = track.durationMs ? Math.max(10, Math.round(track.durationMs / 1000)) : 30;
  el.trimStart.value = '0';
  el.trimEnd.value = String(Math.min(30, maxSec));
  openModal(el.trimModal);
}

el.trimPreviewBtn.addEventListener('click', () => {
  if (!state.trimTarget) return;
  const start = Math.max(0, Number(el.trimStart.value) || 0);
  const end = Math.max(start + 1, Number(el.trimEnd.value) || start + 30);
  const { entryId, track } = state.trimTarget;

  const queue = [
    {
      key: `lib:${entryId}:${track.fileName}`,
      track: { ...track, status: 'done' },
      context: { type: 'library', entryId },
    },
  ];
  playFromQueue(queue, 0);
  getActiveDeckEl().currentTime = start;
  state.trimStopAtSec = end;
});

el.trimForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!state.trimTarget) return;
  el.trimMsg.classList.add('hidden');
  el.trimExportBtn.disabled = true;
  el.trimExportBtn.textContent = 'Đang cắt...';

  try {
    const { entryId, track } = state.trimTarget;
    const res = await fetch(
      apiUrl(`/api/library/${encodeURIComponent(entryId)}/tracks/${encodeURIComponent(track.fileName)}/trim`),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          startSec: Number(el.trimStart.value) || 0,
          endSec: Number(el.trimEnd.value) || 30,
          fadeIn: el.trimFadeIn.checked,
          fadeOut: el.trimFadeOut.checked,
        }),
      }
    );
    if (!res.ok) {
      const err = await parseJsonResponse(res).catch((e) => ({ error: e.message }));
      throw new Error(err.error || 'Lỗi cắt nhạc.');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${track.title} (Ringtone).mp3`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    showToast('Đã xuất đoạn nhạc chuông MP3!');
  } catch (err) {
    el.trimMsg.textContent = err.message;
    el.trimMsg.className = 'alert';
  } finally {
    el.trimExportBtn.disabled = false;
    el.trimExportBtn.textContent = 'Cắt & Tải .MP3';
  }
});

/* ---------------- OS Folder Helpers, Server Info & Settings ---------------- */

async function openLocalFolder(folderPath) {
  if (!folderPath) return;
  const res = await fetch(apiUrl('/api/open-folder'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ folderPath }),
  });
  if (!res.ok) {
    const data = await parseJsonResponse(res).catch((err) => ({ error: err.message }));
    showToast(data.error || 'Không thể mở thư mục.');
  }
}

async function pickFolderIntoInput(targetInput) {
  try {
    const res = await fetch(apiUrl('/api/pick-folder'), { method: 'POST' });
    const data = await parseJsonResponse(res);
    if (!res.ok) return showToast(data.error || 'Không thể mở hộp thoại chọn thư mục.');
    if (!data.cancelled && data.folderPath) {
      targetInput.value = data.folderPath;
      showToast(`Đã chọn thư mục: ${data.folderPath}`);
    }
  } catch (err) {
    showToast(err?.message || 'Lỗi mở hộp thoại chọn thư mục.');
  }
}

async function loadServerAndConfig() {
  if (el.cfgApiBaseUrl) {
    el.cfgApiBaseUrl.value = getApiBaseUrl();
  }
  if (isRemoteStaticHostWithoutBackend()) {
    el.apiStatusDot.classList.remove('online');
    el.apiStatusDot.title = 'Chưa kết nối Backend API (Railway). Bấm Cài đặt để cấu hình URL Backend.';
    showAlert(
      'Đang chạy giao diện tĩnh trên Cloud (Vercel). Để phân tích & tải nhạc Spotify/YouTube, hãy mở Cài đặt ⚙ để nhập URL Backend API (Railway) hoặc gắn biến VITE_API_BASE_URL.'
    );
    return;
  }

  try {
    const [infoRes, cfgRes] = await Promise.all([
      fetch(apiUrl('/api/server-info')),
      fetch(apiUrl('/api/config')),
    ]);
    state.serverInfo = await parseJsonResponse(infoRes);
    document.body.classList.toggle('is-public-client', !state.serverInfo.isAdmin);
    el.publicModePill.classList.toggle('hidden', !state.serverInfo.publicMode);

    const cfg = await parseJsonResponse(cfgRes);
    el.apiStatusDot.classList.toggle('online', Boolean(cfg.hasSpotifyApi));
    el.apiStatusDot.title = cfg.hasSpotifyApi
      ? 'Đã kết nối Spotify API (>100 bài)'
      : 'Chế độ không cần API key (tối đa 100 bài)';
    el.cfgClientId.value = cfg.spotifyClientId || '';
    el.cfgDefaultDir.value = cfg.isCustomDefaultDir ? cfg.defaultOutputDir : '';
    if (cfg.isCustomDefaultDir && !el.customDirInput.value) {
      el.customDirInput.value = cfg.defaultOutputDir;
    }
    if (cfg.fileTemplate) el.fileTemplateSelect.value = cfg.fileTemplate;
    if (cfg.folderStructure) el.folderStructureSelect.value = cfg.folderStructure;
    if (typeof cfg.embedLyrics === 'boolean') el.embedLyricsCheck.checked = cfg.embedLyrics;
    if (cfg.audioFormat) el.formatSelect.value = cfg.audioFormat;
    if (typeof cfg.normalizeAudio === 'boolean') el.normalizeAudioCheck.checked = cfg.normalizeAudio;
    updateBitrateLock();
  } catch {
    // ignore
  }
}

function updateBitrateLock() {
  const fmt = el.formatSelect.value;
  el.bitrateSelect.disabled = fmt === 'flac' || fmt === 'wav';
}

el.formatSelect.addEventListener('change', updateBitrateLock);

el.openSettingsBtn.addEventListener('click', () => {
  el.settingsMsg.classList.add('hidden');
  openModal(el.settingsModal);
});

el.settingsForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  el.settingsMsg.classList.add('hidden');
  if (el.cfgApiBaseUrl) {
    const rawApi = el.cfgApiBaseUrl.value.trim();
    if (rawApi && !/^https?:\/\//i.test(rawApi)) {
      el.settingsMsg.textContent = 'Backend API URL phải bắt đầu bằng https:// hoặc http://';
      el.settingsMsg.className = 'alert';
      return;
    }
    setApiBaseUrl(rawApi);
    if (isRemoteStaticHostWithoutBackend()) {
      showToast('Đã xóa URL Backend API cục bộ.');
      closeAllModals();
      loadServerAndConfig();
      return;
    }
  }
  const payload = {
    spotifyClientId: el.cfgClientId.value.trim(),
    defaultOutputDir: el.cfgDefaultDir.value.trim(),
    fileTemplate: el.fileTemplateSelect.value,
    folderStructure: el.folderStructureSelect.value,
    embedLyrics: el.embedLyricsCheck.checked,
    audioFormat: el.formatSelect.value,
    normalizeAudio: el.normalizeAudioCheck.checked,
  };
  if (el.cfgClientSecret.value.trim()) {
    payload.spotifyClientSecret = el.cfgClientSecret.value.trim();
  }
  try {
    const res = await fetch(apiUrl('/api/config'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonResponse(res);
    if (!res.ok) {
      el.settingsMsg.textContent = data.error || 'Không thể lưu cài đặt.';
      el.settingsMsg.className = 'alert';
      return;
    }
    el.cfgClientSecret.value = '';
    showAlert('');
    await loadServerAndConfig();
    await loadLibrary();
    showToast('Đã lưu cài đặt thành công!');
    closeAllModals();
  } catch (err) {
    el.settingsMsg.textContent = err?.message || 'Không thể kết nối tới Backend API.';
    el.settingsMsg.className = 'alert';
  }
});

/* ---------------- Event Wiring & Drag/Drop ---------------- */

function setInputMode(mode) {
  state.inputMode = mode;
  el.modeSingleBtn.classList.toggle('active', mode === 'single');
  el.modeBatchBtn.classList.toggle('active', mode === 'batch');
  el.singleInputWrap.classList.toggle('hidden', mode !== 'single');
  el.batchInputWrap.classList.toggle('hidden', mode !== 'batch');
  el.inspectBtn.classList.toggle('hidden', mode === 'batch');
  el.quickDownloadBtn.textContent =
    mode === 'batch' ? 'Tải toàn bộ hàng đợi' : 'Tải toàn bộ nhạc';
}

el.modeSingleBtn.addEventListener('click', () => setInputMode('single'));
el.modeBatchBtn.addEventListener('click', () => setInputMode('batch'));

el.pickFolderBtn.addEventListener('click', () => pickFolderIntoInput(el.customDirInput));
el.cfgPickFolderBtn.addEventListener('click', () => pickFolderIntoInput(el.cfgDefaultDir));

el.pasteBtn.addEventListener('click', async () => {
  try {
    const text = await navigator.clipboard.readText();
    if (text) {
      el.urlInput.value = text.trim();
      el.urlInput.focus();
    }
  } catch {
    el.urlInput.focus();
  }
});

el.selectAll.addEventListener('change', () => {
  const checked = el.selectAll.checked;
  for (const t of getFilteredTracks()) {
    if (checked) state.selectedSet.add(t.index);
    else state.selectedSet.delete(t.index);
  }
  renderVisibleTracks();
});

for (const chip of el.filterChips) {
  chip.addEventListener('click', () => {
    state.filterMode = chip.dataset.filter;
    for (const c of el.filterChips) c.classList.toggle('active', c === chip);
    renderVisibleTracks();
  });
}

for (const tab of el.libSubTabs) {
  tab.addEventListener('click', () => {
    state.libraryView = tab.dataset.libview;
    for (const t of el.libSubTabs) t.classList.toggle('active', t === tab);
    renderLibrary();
  });
}

el.librarySearch.addEventListener('input', () => {
  state.librarySearch = el.librarySearch.value;
  renderLibrary();
});

el.trackSearch.addEventListener('input', () => {
  state.searchQuery = el.trackSearch.value;
  renderVisibleTracks();
});

el.inspectBtn.addEventListener('click', async () => {
  const url = el.urlInput.value.trim();
  if (!url) return showAlert('Vui lòng nhập link Spotify hoặc YouTube.');
  try {
    await inspectUrl(url);
  } catch (err) {
    showAlert(err.message);
  }
});

el.form.addEventListener('submit', async (e) => {
  e.preventDefault();
  showAlert('');

  if (state.inputMode === 'batch') {
    const lines = el.batchUrls.value
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      return showAlert('Vui lòng nhập ít nhất 1 link trong danh sách hàng đợi.');
    }
    for (const url of lines) {
      state.batchItems.push({ url, status: 'queued', title: null });
    }
    el.batchUrls.value = '';
    renderBatchQueue();
    runBatchQueue();
    return;
  }

  const url = el.urlInput.value.trim();
  if (!url) return showAlert('Vui lòng nhập link Spotify hoặc YouTube.');
  try {
    await inspectUrl(url);
    await startDownloadJob(state.collection.url, null);
  } catch (err) {
    showAlert(err.message);
  }
});

el.startSelectedBtn.addEventListener('click', async () => {
  if (!state.collection) return;
  const selected = Array.from(state.selectedSet);
  if (selected.length === 0) return showAlert('Hãy chọn ít nhất 1 bài hát để tải.');
  try {
    await startDownloadJob(state.collection.url, selected);
  } catch (err) {
    showAlert(err.message);
  }
});

el.downloadZipBtn.addEventListener('click', () => {
  if (state.jobId) {
    triggerBrowserDownload(apiUrl(`/api/jobs/${encodeURIComponent(state.jobId)}/download-zip`));
  }
});

el.openFolderBtn.addEventListener('click', () => openLocalFolder(state.jobOutputDir));

el.cancelBtn.addEventListener('click', async () => {
  if (!state.jobId) return;
  await fetch(apiUrl(`/api/jobs/${encodeURIComponent(state.jobId)}/cancel`), { method: 'POST' });
});

el.retryBtn.addEventListener('click', async () => {
  if (!state.jobId) return;
  showAlert('');
  try {
    const res = await fetch(apiUrl(`/api/jobs/${encodeURIComponent(state.jobId)}/retry`), {
      method: 'POST',
    });
    const data = await parseJsonResponse(res);
    if (!res.ok) return showAlert(data.error || 'Không thể tải lại.');
    state.autoZipJobId = null;
    state.tracks = data.job.tracks;
    renderVisibleTracks();
    updateOverallProgress(data.job);
    attachJobStream(data.job);
  } catch (err) {
    showAlert(err.message);
  }
});

el.refreshLibraryBtn.addEventListener('click', loadLibrary);

let dragDepth = 0;
window.addEventListener('dragenter', (e) => {
  e.preventDefault();
  dragDepth++;
  el.dropOverlay.classList.remove('hidden');
});
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) el.dropOverlay.classList.add('hidden');
});
window.addEventListener('drop', async (e) => {
  e.preventDefault();
  dragDepth = 0;
  el.dropOverlay.classList.add('hidden');
  const raw =
    e.dataTransfer?.getData('text/uri-list') ||
    e.dataTransfer?.getData('text/plain') ||
    '';
  const match = raw.match(
    /https?:\/\/(?:open\.spotify\.com|spotify\.link|(?:www\.|m\.|music\.)?(?:youtube\.com|youtu\.be))\/[^\s]+|spotify:[^\s]+/i
  );
  if (match) {
    switchTab('downloader');
    setInputMode('single');
    el.urlInput.value = match[0];
    try {
      await inspectUrl(match[0]);
      showToast('Đã nhận diện link nhạc!');
    } catch (err) {
      showAlert(err.message);
    }
  } else {
    showToast('Không tìm thấy link Spotify hoặc YouTube hợp lệ.');
  }
});

// Supabase Auth UI integration (active when VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY are set)
const authBtn = document.getElementById('auth-btn');
const authModal = document.getElementById('auth-modal');
const authForm = document.getElementById('auth-form');
const authLoggedView = document.getElementById('auth-logged-in-view');
const authUserEmail = document.getElementById('auth-user-email');
const authLogoutBtn = document.getElementById('auth-logout-btn');
const authEmailInput = document.getElementById('auth-email');
const authPasswordInput = document.getElementById('auth-password');
const authPasswordWrap = document.getElementById('auth-password-wrap');
const authSubmitBtn = document.getElementById('auth-submit-btn');
const authMsg = document.getElementById('auth-msg');
let currentAuthMode = 'login';

function updateAuthUi(user) {
  if (!authBtn) return;
  if (!isSupabaseAuthEnabled) {
    authBtn.classList.add('hidden');
    return;
  }
  authBtn.classList.remove('hidden');
  if (user) {
    authBtn.textContent = user.email ? user.email.split('@')[0] : 'Tài khoản';
    authForm?.classList.add('hidden');
    authLoggedView?.classList.remove('hidden');
    if (authUserEmail) authUserEmail.textContent = user.email || user.id;
  } else {
    authBtn.textContent = 'Đăng nhập';
    authForm?.classList.remove('hidden');
    authLoggedView?.classList.add('hidden');
  }
}

if (isSupabaseAuthEnabled) {
  const nativeFetch = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const token = await getAccessToken();
    const urlStr = typeof input === 'string' ? input : input?.url || '';
    if (token && urlStr.includes('/api/v2/')) {
      const headers = new Headers(init.headers || {});
      if (!headers.has('Authorization')) headers.set('Authorization', `Bearer ${token}`);
      return nativeFetch(input, { ...init, headers });
    }
    return nativeFetch(input, init);
  };

  authBtn?.addEventListener('click', () => {
    authMsg?.classList.add('hidden');
    openModal(authModal);
  });

  document.querySelectorAll('[data-authmode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      currentAuthMode = btn.dataset.authmode;
      document.querySelectorAll('[data-authmode]').forEach((b) =>
        b.classList.toggle('active', b === btn)
      );
      authPasswordWrap?.classList.toggle('hidden', currentAuthMode === 'reset');
      if (authSubmitBtn) {
        authSubmitBtn.textContent =
          currentAuthMode === 'login'
            ? 'Đăng nhập'
            : currentAuthMode === 'register'
            ? 'Tạo tài khoản'
            : 'Gửi email đặt lại mật khẩu';
      }
    });
  });

  authForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    authMsg?.classList.add('hidden');
    try {
      const email = authEmailInput.value.trim();
      const password = authPasswordInput.value;
      if (currentAuthMode === 'login') {
        await signInWithPassword(email, password);
        showToast('Đăng nhập thành công!');
        closeAllModals();
      } else if (currentAuthMode === 'register') {
        await signUpWithPassword(email, password);
        authMsg.textContent = 'Đã gửi email xác thực. Vui lòng kiểm tra hộp thư của bạn.';
        authMsg.className = 'alert info';
      } else {
        await sendPasswordReset(email);
        authMsg.textContent = 'Đã gửi link đặt lại mật khẩu qua email.';
        authMsg.className = 'alert info';
      }
    } catch (err) {
      authMsg.textContent = err.message || 'Lỗi xác thực.';
      authMsg.className = 'alert';
    }
  });

  authLogoutBtn?.addEventListener('click', async () => {
    await signOut();
    showToast('Đã đăng xuất.');
    closeAllModals();
  });

  getSessionUser().then(updateAuthUi);
  onAuthStateChange((user) => updateAuthUi(user));
}

// Initial load
loadServerAndConfig().then(loadLibrary);
