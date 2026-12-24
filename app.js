/* =========================================================
   ProCut Studio — Core 4K Video Editor & AI Captions Engine
   ========================================================= */

// ---------- GLOBAL STATE ----------
const state = {
  clips: [],           // { id, name, file, url, sourceStart, sourceEnd, hidden, isReplaced }
  selectedClipId: null,
  soloActive: false,

  galleryImages: [],   // { id, name, file, url }
  imageOverlays: [],   // { id, imgId, name, file, url, start, duration }

  captions: [],        // { id, word, start, end }
  selectedWordIdx: null,
  captionStyle: 'pop-yellow',
  captionSize: 42,

  currentTime: 0,
  totalDuration: 0,
  isPlaying: false,
  zoom: 60,            // pixels per second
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
  progressText: $('progressText')
};

// ---------- INITIALIZATION ----------
function init() {
  // Load saved Groq API Key
  const savedKey = localStorage.getItem('procut_groq_key');
  if (savedKey) els.groqApiKey.value = savedKey;

  bindEvents();
  renderRuler();
  setStatus('Ready — Upload a 4K video');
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

// ---------- UI & THEME EVENTS ----------
function bindEvents() {
  // Theme Switcher (Dark Night-Vision <-> White & Sky-Blue)
  els.btnThemeToggle.addEventListener('click', () => {
    const html = document.documentElement;
    const isDark = html.dataset.theme === 'dark';
    html.dataset.theme = isDark ? 'light' : 'dark';
    els.btnThemeToggle.textContent = isDark ? '🌙 Night-Vision' : '☀️ Light Mode';
  });

  // Left Panel Tabs
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.tab-content').forEach((c) => c.classList.remove('active'));
      btn.classList.add('active');
      $(`tab-${btn.dataset.tab}`).classList.add('active');
    });
  });

  // API Key Modal
  els.btnApiSettings.addEventListener('click', () => els.apiModal.classList.remove('hidden'));
  els.btnCloseModal.addEventListener('click', () => els.apiModal.classList.add('hidden'));
  els.btnSaveApi.addEventListener('click', () => {
    const key = els.groqApiKey.value.trim();
    localStorage.setItem('procut_groq_key', key);
    els.apiModal.classList.add('hidden');
    setStatus(key ? 'Groq API Key Saved' : 'API Key Cleared');
  });

  // Raw Video Upload
  els.videoUpload.addEventListener('change', handleVideoUpload);

  // Voice Enhance Preview Toggle
  els.chkVoiceEnhance.addEventListener('change', updateLiveAudioChain);

  // Image Gallery Upload
  els.imageUpload.addEventListener('change', handleImageUpload);

  // Timeline Drag & Drop for Images
  els.imageTrack.addEventListener('dragover', (e) => {
    e.preventDefault();
    els.imageTrack.classList.add('drag-over');
  });
  els.imageTrack.addEventListener('dragleave', () => {
    els.imageTrack.classList.remove('drag-over');
  });
  els.imageTrack.addEventListener('drop', handleImageDropOnTimeline);

  // Playback & Transport
  els.btnPlayPause.addEventListener('click', togglePlay);
  els.btnSplit.addEventListener('click', splitSelectedOrActiveClip);
  els.btnDeleteClip.addEventListener('click', deleteSelectedClip);
  els.btnSoloClip.addEventListener('click', toggleSoloSelectedClip);
  els.btnExportSolo.addEventListener('click', exportSoloClip);
  els.replaceClipInput.addEventListener('change', handleReplaceClip);

  // Timeline Zoom & Scrubbing
  els.timelineZoom.addEventListener('input', (e) => {
    state.zoom = Number(e.target.value);
    renderTimeline();
  });
  els.timelineRuler.addEventListener('click', handleRulerSeek);

  // Caption Controls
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

  // Final 4K Export
  els.btnExport4K.addEventListener('click', exportFinal4K);

  // Keyboard Shortcuts (Space = Play/Pause, S = Split)
  window.addEventListener('keydown', (e) => {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) return;
    if (e.code === 'Space') {
      e.preventDefault();
      togglePlay();
    } else if (e.key.toLowerCase() === 's') {
      e.preventDefault();
      splitSelectedOrActiveClip();
    }
  });
}

// ---------- LIVE STUDIO VOICE ENHANCEMENT (WEB AUDIO API) ----------
function setupLiveAudioChain() {
  if (state.audioCtx) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    const src = ctx.createMediaElementSource(els.video);

    // Studio Voice Chain: Rumble cut -> Presence Boost -> Broadcast Compressor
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
      hidden: false,
      isReplaced: false
    };

    state.clips = [clip];
    state.selectedClipId = clip.id;
    state.soloActive = false;
    state.currentTime = 0;

    const sizeMB = (file.size / (1024 * 1024)).toFixed(1);
    els.videoMeta.innerHTML = `
      <strong>${file.name}</strong><br/>
      Resolution: ${state.videoWidth}x${state.videoHeight} | Size: ${sizeMB} MB<br/>
      Duration: ${formatTime(dur)}
    `;

    loadClipIntoPlayer(clip, 0);
    renderTimeline();
    setStatus('Video Loaded (Original Quality)');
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

function findSegmentAtTime(t) {
  const segs = getActiveTimelineSegments();
  for (const seg of segs) {
    if (t >= seg.timelineStart && t <= seg.timelineEnd + 0.001) return seg;
  }
  return segs[segs.length - 1] || null;
}

function loadClipIntoPlayer(clip, sourceOffset) {
  if (!clip) return;
  if (state.activeClipUrl !== clip.url) {
    state.activeClipUrl = clip.url;
    els.video.src = clip.url;
  }
  els.video.currentTime = Math.min(clip.sourceEnd, Math.max(clip.sourceStart, sourceOffset));
}

// ---------- PLAYBACK ENGINE ----------
let rafId = null;

function togglePlay() {
  if (!state.clips.length) return;
  setupLiveAudioChain();
  if (state.audioCtx && state.audioCtx.state === 'suspended') {
    state.audioCtx.resume();
  }

  if (state.isPlaying) {
    pausePlayback();
  } else {
    if (state.currentTime >= state.totalDuration - 0.05) {
      state.currentTime = 0;
    }
    const seg = findSegmentAtTime(state.currentTime);
    if (!seg) return;
    const offset = seg.clip.sourceStart + (state.currentTime - seg.timelineStart);
    loadClipIntoPlayer(seg.clip, offset);

    state.isPlaying = true;
    els.btnPlayPause.textContent = '⏸️';
    els.video.play();
    rafId = requestAnimationFrame(playbackLoop);
  }
}

function pausePlayback() {
  state.isPlaying = false;
  els.btnPlayPause.textContent = '▶️';
  els.video.pause();
  if (rafId) cancelAnimationFrame(rafId);
}

function playbackLoop() {
  if (!state.isPlaying) return;

  const segs = getActiveTimelineSegments();
  const currentSeg = findSegmentAtTime(state.currentTime);
  if (!currentSeg) {
    pausePlayback();
    return;
  }

  // Sync timeline time with video element
  const videoOffset = els.video.currentTime - currentSeg.clip.sourceStart;
  state.currentTime = currentSeg.timelineStart + Math.max(0, videoOffset);

  // Check if reached end of current clip segment
  if (els.video.currentTime >= currentSeg.clip.sourceEnd - 0.04 || els.video.ended) {
    const idx = segs.findIndex((s) => s.clip.id === currentSeg.clip.id);
    const nextSeg = segs[idx + 1];
    if (nextSeg) {
      state.currentTime = nextSeg.timelineStart;
      loadClipIntoPlayer(nextSeg.clip, nextSeg.clip.sourceStart);
      els.video.play();
    } else {
      state.currentTime = state.totalDuration;
      updateStageOverlays();
      updatePlayheadUI();
      pausePlayback();
      return;
    }
  }

  updateStageOverlays();
  updatePlayheadUI();
  rafId = requestAnimationFrame(playbackLoop);
}

function seekTo(timeSec) {
  recalcTotalDuration();
  state.currentTime = Math.max(0, Math.min(state.totalDuration, timeSec));
  const seg = findSegmentAtTime(state.currentTime);
  if (seg) {
    const offset = seg.clip.sourceStart + (state.currentTime - seg.timelineStart);
    loadClipIntoPlayer(seg.clip, offset);
  }
  updateStageOverlays();
  updatePlayheadUI();
}

function handleRulerSeek(e) {
  const rect = els.timelineRuler.getBoundingClientRect();
  const x = e.clientX - rect.left;
  seekTo(x / state.zoom);
}

function updatePlayheadUI() {
  els.playhead.style.left = `${96 + state.currentTime * state.zoom}px`;
  els.timeDisplay.textContent = `${formatTime(state.currentTime)} / ${formatTime(state.totalDuration)}`;
}

// ---------- SPLIT / DELETE / SOLO / REPLACE ----------
function splitSelectedOrActiveClip() {
  const seg = findSegmentAtTime(state.currentTime);
  if (!seg) return;

  const splitOffset = state.currentTime - seg.timelineStart;
  if (splitOffset <= 0.15 || splitOffset >= seg.duration - 0.15) {
    setStatus('Move playhead inside a clip to split');
    return;
  }

  const splitSourcePoint = seg.clip.sourceStart + splitOffset;
  const idx = state.clips.findIndex((c) => c.id === seg.clip.id);

  const part1 = { ...seg.clip, id: uid(), sourceEnd: splitSourcePoint };
  const part2 = {
    ...seg.clip,
    id: uid(),
    name: `${seg.clip.name.replace(/\.[^.]+$/, '')} (Part)`,
    sourceStart: splitSourcePoint
  };

  state.clips.splice(idx, 1, part1, part2);
  state.selectedClipId = part2.id;
  renderTimeline();
  setStatus('Clip Split Done ✂️');
}

function deleteSelectedClip() {
  if (!state.selectedClipId) return;
  if (state.clips.length <= 1) {
    setStatus('Cannot delete the last clip');
    return;
  }
  state.clips = state.clips.filter((c) => c.id !== state.selectedClipId);
  state.selectedClipId = state.clips[0]?.id || null;
  renderTimeline();
  seekTo(Math.min(state.currentTime, state.totalDuration));
  setStatus('Clip Deleted 🗑️');
}

function toggleSoloSelectedClip() {
  if (!state.selectedClipId) {
    setStatus('Select a clip first');
    return;
  }
  state.soloActive = !state.soloActive;
  state.clips.forEach((c) => {
    c.hidden = state.soloActive ? c.id !== state.selectedClipId : false;
  });

  els.btnSoloClip.classList.toggle('active-state', state.soloActive);
  els.btnSoloClip.textContent = state.soloActive ? '👁️ Show All Clips' : '👁️ Solo / Hide Others';
  renderTimeline();
  seekTo(0);
  setStatus(state.soloActive ? 'Solo Mode ON — Other clips hidden' : 'All clips visible');
}

function handleReplaceClip(e) {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file || !state.selectedClipId) {
    setStatus('Select a clip on timeline first');
    return;
  }

  const clip = state.clips.find((c) => c.id === state.selectedClipId);
  if (!clip) return;

  const url = URL.createObjectURL(file);
  const probe = document.createElement('video');
  probe.preload = 'metadata';
  probe.src = url;
  probe.onloadedmetadata = () => {
    clip.file = file;
    clip.url = url;
    clip.name = `🔄 ${file.name}`;
    clip.sourceStart = 0;
    clip.sourceEnd = probe.duration;
    clip.isReplaced = true;

    renderTimeline();
    seekTo(state.currentTime);
    setStatus('Clip Replaced In-Place 🔄');
  };
}

// ---------- IMAGE GALLERY & DRAG-DROP OVERLAYS ----------
function handleImageUpload(e) {
  const files = Array.from(e.target.files);
  if (!files.length) return;

  files.forEach((file) => {
    const url = URL.createObjectURL(file);
    state.galleryImages.push({ id: uid(), name: file.name, file, url });
  });
  renderGallery();
  setStatus(`${files.length} image(s) added to Gallery`);
}

function renderGallery() {
  els.galleryGrid.innerHTML = '';
  if (!state.galleryImages.length) {
    els.galleryGrid.innerHTML = '<div class="empty-state">Gallery is empty</div>';
    return;
  }

  state.galleryImages.forEach((img) => {
    const item = document.createElement('div');
    item.className = 'gallery-item';
    item.draggable = true;
    item.title = 'Drag to Timeline or Click to insert at Playhead';
    item.innerHTML = `<img src="${img.url}" alt="${img.name}" /><span>${img.name}</span>`;

    item.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData('text/plain', img.id);
    });
    item.addEventListener('click', () => {
      addImageToTimeline(img, state.currentTime);
    });
    els.galleryGrid.appendChild(item);
  });
}

function handleImageDropOnTimeline(e) {
  e.preventDefault();
  els.imageTrack.classList.remove('drag-over');
  const imgId = e.dataTransfer.getData('text/plain');
  const img = state.galleryImages.find((i) => i.id === imgId);
  if (!img) return;

  const rect = els.imageTrack.getBoundingClientRect();
  const dropTime = Math.max(0, (e.clientX - rect.left) / state.zoom);
  addImageToTimeline(img, dropTime);
}

function addImageToTimeline(img, startSec) {
  state.imageOverlays.push({
    id: uid(),
    imgId: img.id,
    name: img.name,
    file: img.file,
    url: img.url,
    start: startSec,
    duration: 4 // default 4 seconds
  });
  renderTimeline();
  updateStageOverlays();
  setStatus(`Image placed at ${formatTime(startSec)}`);
}

// ---------- STAGE OVERLAYS (IMAGES + CLICK-TO-EDIT CAPTIONS) ----------
function updateStageOverlays() {
  // 1. Render Active Image Overlay
  const activeImg = state.imageOverlays.find(
    (ov) => state.currentTime >= ov.start && state.currentTime <= ov.start + ov.duration
  );
  if (activeImg) {
    if (els.imageOverlayLayer.dataset.activeId !== activeImg.id) {
      els.imageOverlayLayer.dataset.activeId = activeImg.id;
      els.imageOverlayLayer.innerHTML = `<img class="overlay-img" src="${activeImg.url}" alt="${activeImg.name}" />`;
    }
  } else {
    els.imageOverlayLayer.dataset.activeId = '';
    els.imageOverlayLayer.innerHTML = '';
  }

  // 2. Render Active Animated Captions
  renderActiveCaption();
}

function getCaptionChunks() {
  // Group words into viral 3-word phrases
  const chunks = [];
  for (let i = 0; i < state.captions.length; i += 3) {
    const slice = state.captions.slice(i, i + 3);
    chunks.push({
      start: slice[0].start,
      end: slice[slice.length - 1].end,
      words: slice.map((w, offset) => ({ ...w, globalIdx: i + offset }))
    });
  }
  return chunks;
}

function renderActiveCaption() {
  const chunks = getCaptionChunks();
  const activeChunk = chunks.find(
    (ch) => state.currentTime >= ch.start - 0.05 && state.currentTime <= ch.end + 0.12
  );

  els.captionOverlay.innerHTML = '';
  if (!activeChunk) return;

  activeChunk.words.forEach((w) => {
    const span = document.createElement('span');
    span.className = 'caption-word';
    span.style.fontSize = `${state.captionSize}px`;
    span.textContent = w.word;

    if (state.currentTime >= w.start && state.currentTime <= w.end + 0.06) {
      span.classList.add('active');
    }
    if (state.selectedWordIdx === w.globalIdx) {
      span.classList.add('selected');
    }

    // Direct Click-to-Edit on Video!
    span.addEventListener('click', (e) => {
      e.stopPropagation();
      pausePlayback();
      state.selectedWordIdx = w.globalIdx;
      els.selectedWordInput.disabled = false;
      els.btnUpdateWord.disabled = false;
      els.selectedWordInput.value = w.word;
      els.selectedWordInput.focus();
      els.selectedWordInput.select();

      // Switch left panel to Captions tab automatically
      document.querySelector('.tab-btn[data-tab="captions"]').click();
      renderActiveCaption();
    });

    els.captionOverlay.appendChild(span);
  });
}

function saveEditedWord() {
  if (state.selectedWordIdx === null) return;
  const newText = els.selectedWordInput.value.trim();
  if (!newText) return;

  state.captions[state.selectedWordIdx].word = newText;
  renderActiveCaption();
  renderTimeline();
  setStatus(`Word updated → "${newText}"`);
}

// ---------- TIMELINE RENDERER ----------
function renderRuler() {
  const maxDur = Math.max(60, Math.ceil(state.totalDuration + 10));
  const width = maxDur * state.zoom;
  els.timelineRuler.style.width = `${width}px`;
  els.imageTrack.style.minWidth = `${width}px`;
  els.videoTrack.style.minWidth = `${width}px`;
  els.captionTrack.style.minWidth = `${width}px`;

  els.timelineRuler.innerHTML = '';
  const step = state.zoom < 35 ? 5 : 2;
  for (let s = 0; s <= maxDur; s += step) {
    const tick = document.createElement('div');
    tick.className = 'ruler-tick';
    tick.style.left = `${s * state.zoom}px`;
    tick.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    els.timelineRuler.appendChild(tick);
  }
}

function renderTimeline() {
  recalcTotalDuration();
  renderRuler();

  // 1. Video Track
  els.videoTrack.innerHTML = '';
  let cursor = 0;
  state.clips.forEach((clip) => {
    const dur = Math.max(0.1, clip.sourceEnd - clip.sourceStart);
    const block = document.createElement('div');
    block.className = 'clip-block clip-video';
    if (clip.id === state.selectedClipId) block.classList.add('selected');
    if (clip.hidden) block.classList.add('hidden-clip');

    block.style.left = `${cursor * state.zoom}px`;
    block.style.width = `${Math.max(24, dur * state.zoom - 2)}px`;
    block.innerHTML = `<span>${clip.name}</span><span>${dur.toFixed(1)}s</span>`;

    block.addEventListener('click', () => {
      state.selectedClipId = clip.id;
      renderTimeline();
    });

    els.videoTrack.appendChild(block);
    if (!clip.hidden) cursor += dur;
  });

  // 2. Image Overlay Track (Double-click to remove)
  els.imageTrack.innerHTML = '';
  state.imageOverlays.forEach((ov) => {
    const block = document.createElement('div');
    block.className = 'clip-block clip-image';
    block.style.left = `${ov.start * state.zoom}px`;
    block.style.width = `${Math.max(30, ov.duration * state.zoom)}px`;
    block.title = 'Click to jump | Double-click to remove';
    block.innerHTML = `<span>🖼️ ${ov.name}</span><span>${ov.duration}s</span>`;

    block.addEventListener('click', () => seekTo(ov.start + 0.05));
    block.addEventListener('dblclick', () => {
      state.imageOverlays = state.imageOverlays.filter((i) => i.id !== ov.id);
      renderTimeline();
      updateStageOverlays();
      setStatus('Image overlay removed');
    });
    els.imageTrack.appendChild(block);
  });

  // 3. Caption Track
  els.captionTrack.innerHTML = '';
  getCaptionChunks().forEach((ch) => {
    const dur = Math.max(0.2, ch.end - ch.start);
    const block = document.createElement('div');
    block.className = 'clip-block clip-caption';
    block.style.left = `${ch.start * state.zoom}px`;
    block.style.width = `${Math.max(20, dur * state.zoom - 2)}px`;
    block.textContent = ch.words.map((w) => w.word).join(' ');
    block.addEventListener('click', () => seekTo(ch.start + 0.05));
    els.captionTrack.appendChild(block);
  });

  updatePlayheadUI();
}

// ---------- FFMPEG.WASM LOADER (GITHUB PAGES SAFE) ----------
function showProgress(title, text, pct = 10) {
  els.progressTitle.textContent = title;
  els.progressText.textContent = text;
  els.progressFill.style.width = `${pct}%`;
  els.progressModal.classList.remove('hidden');
}

function hideProgress() {
  els.progressModal.classList.add('hidden');
}

async function ensureFFmpeg() {
  if (state.ffmpegLoaded) return state.ffmpeg;

  showProgress('Loading 4K Engine...', 'Downloading FFmpeg.wasm core (one-time)...', 15);
  const { FFmpeg } = await import('https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.10/dist/esm/index.js');
  const { toBlobURL } = await import('https://cdn.jsdelivr.net/npm/@ffmpeg/util@0.12.1/dist/esm/index.js');

  const baseURL = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.6/dist/esm';
  const ffmpeg = new FFmpeg();

  ffmpeg.on('progress', ({ progress }) => {
    const pct = Math.min(98, Math.round(progress * 100));
    els.progressFill.style.width = `${pct}%`;
  });

  await ffmpeg.load({
    coreURL: await toBlobURL(`${baseURL}/ffmpeg-core.js`, 'text/javascript'),
    wasmURL: await toBlobURL(`${baseURL}/ffmpeg-core.wasm`, 'application/wasm')
  });

  state.ffmpeg = ffmpeg;
  state.ffmpegLoaded = true;
  return ffmpeg;
}

// ---------- GROQ WHISPER AUTO-CAPTIONS ----------
async function generateAutoCaptions() {
  if (!state.clips.length) {
    setStatus('Upload a video first');
    return;
  }

  const apiKey = localStorage.getItem('procut_groq_key');
  if (!apiKey) {
    els.apiModal.classList.remove('hidden');
    setStatus('Enter your free Groq API Key first');
    return;
  }

  try {
    const ffmpeg = await ensureFFmpeg();
    showProgress('Generating AI Captions...', 'Extracting clean audio track...', 30);

    // Extract lightweight 16kHz mono MP3 so even 500MB 4K videos upload to Groq in seconds
    const segs = getActiveTimelineSegments();
    const audioFiles = [];
    for (let i = 0; i < segs.length; i++) {
      const seg = segs[i];
      const inName = `cap_in_${i}.mp4`;
      const outName = `cap_a_${i}.mp3`;
      await ffmpeg.writeFile(inName, new Uint8Array(await seg.clip.file.arrayBuffer()));
      await ffmpeg.exec([
        '-ss', seg.clip.sourceStart.toFixed(3),
        '-to', seg.clip.sourceEnd.toFixed(3),
        '-i', inName,
        '-vn', '-ac', '1', '-ar', '16000', '-b:a', '48k',
        outName
      ]);
      audioFiles.push(outName);
      await ffmpeg.deleteFile(inName);
    }

    let finalAudio = audioFiles[0];
    if (audioFiles.length > 1) {
      const listTxt = audioFiles.map((f) => `file '${f}'`).join('\n');
      await ffmpeg.writeFile('alist.txt', listTxt);
      await ffmpeg.exec(['-f', 'concat', '-safe', '0', '-i', 'alist.txt', '-c', 'copy', 'full_audio.mp3']);
      finalAudio = 'full_audio.mp3';
    }

    const audioData = await ffmpeg.readFile(finalAudio);
    const audioBlob = new Blob([audioData.buffer], { type: 'audio/mpeg' });

    showProgress('Generating AI Captions...', 'Sending audio to Groq Whisper-large-v3...', 65);
    const form = new FormData();
    form.append('file', audioBlob, 'audio.mp3');
    form.append('model', 'whisper-large-v3-turbo');
    form.append('response_format', 'verbose_json');
    form.append('timestamp_granularities[]', 'word');

    const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Groq Error: ${errText}`);
    }

    const json = await res.json();
    const words = json.words || [];
    state.captions = words.map((w) => ({
      id: uid(),
      word: w.word.trim(),
      start: w.start,
      end: w.end
    }));

    // Cleanup temp files
    for (const f of audioFiles) await ffmpeg.deleteFile(f).catch(() => {});
    if (audioFiles.length > 1) {
      await ffmpeg.deleteFile('alist.txt').catch(() => {});
      await ffmpeg.deleteFile('full_audio.mp3').catch(() => {});
    }

    renderTimeline();
    updateStageOverlays();
    hideProgress();
    setStatus(`✨ ${state.captions.length} words captioned! Click any word to edit.`);
  } catch (err) {
    hideProgress();
    console.error(err);
    alert(`Caption Error:\n${err.message}`);
    setStatus('Caption generation failed');
  }
}

// ---------- EXPORT SOLO CLIP (100% LOSSLESS FOR BG REMOVAL) ----------
async function exportSoloClip() {
  const clip = state.clips.find((c) => c.id === state.selectedClipId);
  if (!clip) {
    setStatus('Select a clip to export');
    return;
  }

  try {
    const ffmpeg = await ensureFFmpeg();
    showProgress('Exporting Solo Clip (Lossless)...', 'Copying original 4K stream without compression...', 40);

    await ffmpeg.writeFile('solo_in.mp4', new Uint8Array(await clip.file.arrayBuffer()));
    await ffmpeg.exec([
      '-ss', clip.sourceStart.toFixed(3),
      '-to', clip.sourceEnd.toFixed(3),
      '-i', 'solo_in.mp4',
      '-c', 'copy',
      '-avoid_negative_ts', 'make_zero',
      'solo_out.mp4'
    ]);

    const out = await ffmpeg.readFile('solo_out.mp4');
    downloadBlob(new Blob([out.buffer], { type: 'video/mp4' }), `solo_clip_${Date.now()}.mp4`);

    await ffmpeg.deleteFile('solo_in.mp4').catch(() => {});
    await ffmpeg.deleteFile('solo_out.mp4').catch(() => {});
    hideProgress();
    setStatus('Solo Clip Exported (100% Original Quality) 📤');
  } catch (err) {
    hideProgress();
    console.error(err);
    alert('Solo Export Error: ' + err.message);
  }
}

// ---------- RENDER CAPTION CHUNK TO TRANSPARENT PNG (SUPPORTS HINDI + GLOW) ----------
async function renderCaptionChunkToPng(chunk, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  const scale = width / 1280;
  const fontSize = Math.round(state.captionSize * scale * 1.15);
  ctx.font = `900 ${fontSize}px Montserrat, Inter, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const text = chunk.words.map((w) => w.word.toUpperCase()).join(' ');
  const x = width / 2;
  const y = height * 0.87;

  if (state.captionStyle === 'karaoke-box') {
    const metrics = ctx.measureText(text);
    const padX = 24 * scale;
    const padY = 14 * scale;
    ctx.fillStyle = '#2563eb';
    ctx.beginPath();
    ctx.roundRect(x - metrics.width / 2 - padX, y - fontSize / 2 - padY, metrics.width + padX * 2, fontSize + padY * 2, 14 * scale);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(text, x, y);
  } else if (state.captionStyle === 'neon-glow') {
    ctx.shadowColor = '#00ff9d';
    ctx.shadowBlur = 22 * scale;
    ctx.lineWidth = 6 * scale;
    ctx.strokeStyle = '#04140d';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = '#00ff9d';
    ctx.fillText(text, x, y);
  } else if (state.captionStyle === 'clean-bold') {
    ctx.shadowColor = 'rgba(0,0,0,0.85)';
    ctx.shadowBlur = 12 * scale;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(text, x, y);
  } else {
    // Viral Pop Yellow
    ctx.lineWidth = 10 * scale;
    ctx.strokeStyle = '#000000';
    ctx.lineJoin = 'round';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = '#ffe600';
    ctx.fillText(text, x, y);
  }

  return new Promise((resolve) => {
    canvas.toBlob(async (blob) => {
      resolve(new Uint8Array(await blob.arrayBuffer()));
    }, 'image/png');
  });
}

// ---------- FINAL 4K EXPORT ENGINE ----------
async function exportFinal4K() {
  const segs = getActiveTimelineSegments();
  if (!segs.length) {
    setStatus('No visible clips to export');
    return;
  }

  const needsAudioEnhance = els.chkVoiceEnhance.checked;
  const hasImages = state.imageOverlays.length > 0;
  const chunks = getCaptionChunks();
  const hasCaptions = chunks.length > 0;

  try {
    const ffmpeg = await ensureFFmpeg();
    showProgress('Exporting 4K Video...', 'Step 1/3: Assembling timeline clips...', 15);

    // 1. Cut & Concat visible clips losslessly first
    const partNames = [];
    for (let i = 0; i < segs.length; i++) {
      const seg = segs[i];
      const inFile = `v_in_${i}.mp4`;
      const partFile = `v_part_${i}.mp4`;
      await ffmpeg.writeFile(inFile, new Uint8Array(await seg.clip.file.arrayBuffer()));
      await ffmpeg.exec([
        '-ss', seg.clip.sourceStart.toFixed(3),
        '-to', seg.clip.sourceEnd.toFixed(3),
        '-i', inFile,
        '-c', 'copy',
        '-avoid_negative_ts', 'make_zero',
        partFile
      ]);
      partNames.push(partFile);
      await ffmpeg.deleteFile(inFile).catch(() => {});
    }

    let baseVideo = partNames[0];
    if (partNames.length > 1) {
      await ffmpeg.writeFile('vlist.txt', partNames.map((f) => `file '${f}'`).join('\n'));
      await ffmpeg.exec(['-f', 'concat', '-safe', '0', '-i', 'vlist.txt', '-c', 'copy', 'base_merged.mp4']);
      baseVideo = 'base_merged.mp4';
    }

    // Fast Path: If no visual overlays, no captions, and no voice enhance -> 100% Stream Copy!
    if (!hasImages && !hasCaptions && !needsAudioEnhance) {
      const data = await ffmpeg.readFile(baseVideo);
      downloadBlob(new Blob([data.buffer], { type: 'video/mp4' }), `ProCut_4K_Lossless_${Date.now()}.mp4`);
      hideProgress();
      setStatus('🚀 4K Lossless Export Complete!');
      return;
    }

    // 2. Prepare Overlay Inputs (Gallery Images + Animated Caption PNGs)
    const inputArgs = ['-i', baseVideo];
    const filterSteps = [];
    let lastVideoLabel = '[0:v]';
    let inputIndex = 1;

    if (hasImages) {
      showProgress('Exporting 4K Video...', 'Step 2/3: Compositing gallery images...', 45);
      for (let i = 0; i < state.imageOverlays.length; i++) {
        const ov = state.imageOverlays[i];
        const imgName = `ov_img_${i}.png`;
        await ffmpeg.writeFile(imgName, new Uint8Array(await ov.file.arrayBuffer()));
        inputArgs.push('-i', imgName);

        const scaledLabel = `[img_s_${i}]`;
        const nextLabel = `[v_img_${i}]`;
        const targetW = Math.round(state.videoWidth * 0.5);
        filterSteps.push(`[${inputIndex}:v]scale=${targetW}:-1${scaledLabel}`);
        filterSteps.push(
          `${lastVideoLabel}${scaledLabel}overlay=(W-w)/2:(H-h)/2:enable='between(t,${ov.start.toFixed(2)},${(ov.start + ov.duration).toFixed(2)})'${nextLabel}`
        );
        lastVideoLabel = nextLabel;
        inputIndex++;
      }
    }

    if (hasCaptions) {
      showProgress('Exporting 4K Video...', 'Step 2/3: Rendering crisp 4K animated captions...', 60);
      for (let i = 0; i < chunks.length; i++) {
        const ch = chunks[i];
        const capName = `cap_${i}.png`;
        const pngBytes = await renderCaptionChunkToPng(ch, state.videoWidth, state.videoHeight);
        await ffmpeg.writeFile(capName, pngBytes);
        inputArgs.push('-i', capName);

        const nextLabel = `[v_cap_${i}]`;
        filterSteps.push(
          `${lastVideoLabel}[${inputIndex}:v]overlay=0:0:enable='between(t,${ch.start.toFixed(2)},${ch.end.toFixed(2)})'${nextLabel}`
        );
        lastVideoLabel = nextLabel;
        inputIndex++;
      }
    }

    // 3. Build Final FFmpeg Command (Original Resolution + CRF 15 Ultra-High Quality + Studio Audio)
    showProgress('Exporting 4K Video...', 'Step 3/3: Rendering final 4K MP4 (High Bitrate)...', 75);
    const finalArgs = [...inputArgs];

    if (filterSteps.length > 0) {
      finalArgs.push('-filter_complex', filterSteps.join(';'));
      finalArgs.push('-map', lastVideoLabel, '-map', '0:a?');
      finalArgs.push('-c:v', 'libx264', '-crf', '15', '-preset', 'veryfast', '-pix_fmt', 'yuv420p');
    } else {
      // Only Audio Enhancement -> Keep Video 100% Untouched (-c:v copy)!
      finalArgs.push('-c:v', 'copy');
    }

    if (needsAudioEnhance) {
      // Adobe Podcast style FFmpeg filter: rumble cut + FFT noise reduction + vocal EQ + compressor + loudnorm
      finalArgs.push(
        '-af',
        'highpass=f=85,afftdn=nf=-25,equalizer=f=3200:t=q:w=1.2:g=3,acompressor=threshold=-18dB:ratio=3:attack=5:release=50,loudnorm',
        '-c:a', 'aac', '-b:a', '320k'
      );
    } else {
      finalArgs.push('-c:a', 'copy');
    }

    finalArgs.push('final_4k_output.mp4');
    await ffmpeg.exec(finalArgs);

    const outData = await ffmpeg.readFile('final_4k_output.mp4');
    downloadBlob(new Blob([outData.buffer], { type: 'video/mp4' }), `ProCut_4K_Final_${Date.now()}.mp4`);

    hideProgress();
    setStatus('🚀 4K Export Complete!');
  } catch (err) {
    hideProgress();
    console.error(err);
    alert(`Export Error:\n${err.message}`);
    setStatus('Export failed');
  }
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// Start App
init();
