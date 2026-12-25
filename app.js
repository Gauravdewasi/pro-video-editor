/* =========================================================
   ProCut Studio v2.1 — 4K Video Editor & AI Captions Engine
   (Fixed: Seamless Split Playback + Smooth Pointer Edge Trim)
   ========================================================= */

// ---------- GLOBAL STATE ----------
const state = {
  clips: [],                // { id, name, file, url, sourceStart, sourceEnd, originalDuration, hidden, isReplaced }
  selectedClipIds: new Set(),
  clipVisualMap: new Map(), // clipId -> { start, end, duration }
  soloActive: false,

  galleryImages: [],        // { id, name, file, url }
  imageOverlays: [],        // { id, imgId, name, file, url, start, duration }

  captions: [],             // { id, word, start, end }
  selectedWordIdx: null,
  captionStyle: 'pop-yellow',
  captionSize: 42,

  currentTime: 0,
  totalDuration: 0,
  activeSegIndex: 0,
  isSwitchingClip: false,
  isPlaying: false,
  zoom: 60,                 // pixels per second
  activeClipUrl: null,
  videoWidth: 1920,
  videoHeight: 1080,

  ffmpeg: null,
  ffmpegLoaded: false,
  audioCtx: null,
  audioNodes: null
};

// ---------- DOM REFERENCES ----------
const $ = (id) => document.getElementById(id);

const els = {
  video: $('mainVideo'),
  stageContainer: $('stageContainer'),
  imageOverlayLayer: $('imageOverlayLayer'),
  captionOverlay: $('captionOverlay'),

  videoUpload: $('videoUpload'),
  videoMeta: $('videoMeta'),
  chkVoiceEnhance: $('chkVoiceEnhance'),

  imageUpload: $('imageUpload'),
  galleryGrid: $('galleryGrid'),

  btnGenCaptions: $('btnGenCaptions'),
  btnProcessAll: $('btnProcessAll'),
  captionStyle: $('captionStyle'),
  captionSize: $('captionSize'),
  lblFontSize: $('lblFontSize'),
  selectedWordInput: $('selectedWordInput'),
  btnUpdateWord: $('btnUpdateWord'),

  btnPlayPause: $('btnPlayPause'),
  timeDisplay: $('timeDisplay'),
  btnSplit: $('btnSplit'),
  btnDeleteClip: $('btnDeleteClip'),
  btnSoloClip: $('btnSoloClip'),
  btnExportSolo: $('btnExportSolo'),
  replaceClipInput: $('replaceClipInput'),
  statusIndicator: $('statusIndicator'),

  timelineZoom: $('timelineZoom'),
  timelineViewport: $('timelineViewport'),
  timelineRuler: $('timelineRuler'),
  playhead: $('playhead'),
  imageTrack: $('imageTrack'),
  videoTrack: $('videoTrack'),
  captionTrack: $('captionTrack'),

  btnThemeToggle: $('btnThemeToggle'),
  btnApiSettings: $('btnApiSettings'),
  btnExport4K: $('btnExport4K'),

  apiModal: $('apiModal'),
  groqApiKey: $('groqApiKey'),
  btnSaveApi: $('btnSaveApi'),
  btnCloseModal: $('btnCloseModal'),

  progressModal: $('progressModal'),
  progressTitle: $('progressTitle'),
  progressFill: $('progressFill'),
  progressText: $('progressText'),

  selectionBox: null
};

// ---------- INITIALIZATION ----------
function init() {
  const savedKey = localStorage.getItem('procut_groq_key');
  if (savedKey) els.groqApiKey.value = savedKey;

  const selBox = document.createElement('div');
  selBox.className = 'selection-box';
  els.selectionBox = selBox;
  els.videoTrack.appendChild(selBox);

  bindEvents();
  setupMarqueeSelection();
  renderRuler();
  setStatus('Ready (v2.1) — Upload a 4K video');
}

function setStatus(msg) {
  els.statusIndicator.textContent = msg;
}

function formatTime(sec) {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const ds = Math.floor((sec % 1) * 10);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${ds}`;
}

function uid() {
  return Math.random().toString(36).slice(2, 9);
}

function getSelectedClips() {
  return state.clips.filter((c) => state.selectedClipIds.has(c.id));
}

function getPrimarySelectedClip() {
  return state.clips.find((c) => state.selectedClipIds.has(c.id)) || null;
}

function syncSelectionUI() {
  els.videoTrack.querySelectorAll('.clip-video').forEach((block) => {
    block.classList.toggle('selected', state.selectedClipIds.has(block.dataset.clipId));
  });
  const count = state.selectedClipIds.size;
  if (count > 1) {
    setStatus(`${count} clips selected`);
  }
}

// ---------- UI & THEME EVENTS ----------
function bindEvents() {
  els.btnThemeToggle.addEventListener('click', () => {
    const html = document.documentElement;
    const isDark = html.dataset.theme === 'dark';
    html.dataset.theme = isDark ? 'light' : 'dark';
    els.btnThemeToggle.textContent = isDark ? '🌙 Night-Vision' : '☀️ Light Mode';
  });

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.tab-content').forEach((c) => c.classList.remove('active'));
      btn.classList.add('active');
      $(`tab-${btn.dataset.tab}`).classList.add('active');
    });
  });

  els.btnApiSettings.addEventListener('click', () => els.apiModal.classList.remove('hidden'));
  els.btnCloseModal.addEventListener('click', () => els.apiModal.classList.add('hidden'));
  els.btnSaveApi.addEventListener('click', () => {
    const key = els.groqApiKey.value.trim();
    localStorage.setItem('procut_groq_key', key);
    els.apiModal.classList.add('hidden');
    setStatus(key ? 'Groq API Key Saved' : 'API Key Cleared');
  });

  els.videoUpload.addEventListener('change', handleVideoUpload);
  els.chkVoiceEnhance.addEventListener('change', updateLiveAudioChain);
  els.imageUpload.addEventListener('change', handleImageUpload);

  els.imageTrack.addEventListener('dragover', (e) => {
    e.preventDefault();
    els.imageTrack.classList.add('drag-over');
  });
  els.imageTrack.addEventListener('dragleave', () => {
    els.imageTrack.classList.remove('drag-over');
  });
  els.imageTrack.addEventListener('drop', handleImageDropOnTimeline);

  els.btnPlayPause.addEventListener('click', togglePlay);
  els.btnSplit.addEventListener('click', splitSelectedOrActiveClip);
  els.btnDeleteClip.addEventListener('click', deleteSelectedClips);
  els.btnSoloClip.addEventListener('click', toggleSoloSelectedClips);
  els.btnExportSolo.addEventListener('click', exportSoloClips);
  els.replaceClipInput.addEventListener('change', handleReplaceClip);

  els.timelineZoom.addEventListener('input', (e) => {
    state.zoom = Number(e.target.value);
    renderTimeline();
  });
  els.timelineRuler.addEventListener('click', handleRulerSeek);

  els.btnGenCaptions.addEventListener('click', generateAutoCaptions);
  els.btnProcessAll.addEventListener('click', async () => {
    els.chkVoiceEnhance.checked = true;
    updateLiveAudioChain();
    await generateAutoCaptions();
  });
  els.captionStyle.addEventListener('change', (e) => {
    state.captionStyle = e.target.value;
    els.captionOverlay.className = `caption-overlay style-${state.captionStyle}`;
  });
  els.captionSize.addEventListener('input', (e) => {
    state.captionSize = Number(e.target.value);
    els.lblFontSize.textContent = `${state.captionSize}px`;
    renderActiveCaption();
  });
  els.btnUpdateWord.addEventListener('click', saveEditedWord);
  els.selectedWordInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') saveEditedWord();
  });

  els.btnExport4K.addEventListener('click', exportFinal4K);

  window.addEventListener('keydown', (e) => {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) return;
    if (e.code === 'Space') {
      e.preventDefault();
      togglePlay();
    } else if (e.key.toLowerCase() === 's') {
      e.preventDefault();
      splitSelectedOrActiveClip();
    } else if (e.key === 'Delete') {
      e.preventDefault();
      deleteSelectedClips();
    }
  });
}

// ---------- LIVE STUDIO VOICE ENHANCEMENT ----------
function setupLiveAudioChain() {
  if (state.audioCtx) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    const src = ctx.createMediaElementSource(els.video);

    const highpass = ctx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 90;

    const presence = ctx.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.value = 3200;
    presence.Q.value = 1.2;
    presence.gain.value = 3.5;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -20;
    compressor.knee.value = 15;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.005;
    compressor.release.value = 0.1;

    state.audioCtx = ctx;
    state.audioNodes = { src, highpass, presence, compressor };
    updateLiveAudioChain();
  } catch (err) {
    console.warn('Web Audio preview chain skipped:', err);
  }
}

function updateLiveAudioChain() {
  if (!state.audioNodes) return;
  const { src, highpass, presence, compressor } = state.audioNodes;
  const ctx = state.audioCtx;
  src.disconnect();
  highpass.disconnect();
  presence.disconnect();
  compressor.disconnect();

  if (els.chkVoiceEnhance.checked) {
    src.connect(highpass);
    highpass.connect(presence);
    presence.connect(compressor);
    compressor.connect(ctx.destination);
    setStatus('Studio Voice Preview ON');
  } else {
    src.connect(ctx.destination);
    setStatus('Raw Audio Preview');
  }
}

// ---------- VIDEO LOADING & TIMELINE MODEL ----------
function handleVideoUpload(e) {
  const file = e.target.files[0];
  if (!file) return;

  pausePlayback();
  const url = URL.createObjectURL(file);
  const probe = document.createElement('video');
  probe.preload = 'metadata';
  probe.src = url;

  probe.onloadedmetadata = () => {
    const dur = probe.duration;
    state.videoWidth = probe.videoWidth || 1920;
    state.videoHeight = probe.videoHeight || 1080;

    const clip = {
      id: uid(),
      name: file.name,
      file,
      url,
      sourceStart: 0,
      sourceEnd: dur,
      originalDuration: dur,
      hidden: false,
      isReplaced: false
    };

    state.clips = [clip];
    state.selectedClipIds = new Set([clip.id]);
    state.soloActive = false;
    state.currentTime = 0;
    state.activeSegIndex = 0;
    els.btnSoloClip.classList.remove('active-state');
    els.btnSoloClip.textContent = '👁️ Solo / Hide Others';

    const sizeMB = (file.size / (1024 * 1024)).toFixed(1);
    els.videoMeta.innerHTML = `
      <strong>${file.name}</strong><br/>
      Resolution: ${state.videoWidth}x${state.videoHeight} | Size: ${sizeMB} MB<br/>
      Duration: ${formatTime(dur)}
    `;

    loadClipIntoPlayer(clip, 0);
    renderTimeline();
    setStatus('Video Loaded (v2.1 Ready)');
  };
}

function getActiveTimelineSegments() {
  let cursor = 0;
  return state.clips
    .filter((c) => !c.hidden)
    .map((c) => {
      const dur = Math.max(0.05, c.sourceEnd - c.sourceStart);
      const seg = { clip: c, timelineStart: cursor, timelineEnd: cursor + dur, duration: dur };
      cursor += dur;
      return seg;
    });
}

function recalcTotalDuration() {
  const segs = getActiveTimelineSegments();
  state.totalDuration = segs.length ? segs[segs.length - 1].timelineEnd : 0;
  els.timeDisplay.textContent = `${formatTime(state.currentTime)} / ${formatTime(state.totalDuration)}`;
}

// Strict boundary check: prevents getting stuck at split points
function findSegmentIndexAtTime(t) {
  const segs = getActiveTimelineSegments();
  if (!segs.length) return -1;
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i];
    if (t >= seg.timelineStart && (t < seg.timelineEnd || i === segs.length - 1)) {
      return i;
    }
  }
  return segs.length - 1;
}

function findSegmentAtTime(t) {
  const segs = getActiveTimelineSegments();
  const idx = findSegmentIndexAtTime(t);
  return idx >= 0 ? segs[idx] : null;
}

function loadClipIntoPlayer(clip, sourceOffset, onReady) {
  if (!clip || !isFinite(sourceOffset)) return;
  const clamped = Math.min(clip.sourceEnd, Math.max(clip.sourceStart, sourceOffset));

  if (state.activeClipUrl !== clip.url) {
    state.activeClipUrl = clip.url;
    els.video.src = clip.url;
    els.video.addEventListener('loadedmetadata', () =>
