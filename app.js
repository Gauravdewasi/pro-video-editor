/* =========================================================
   ProCut Studio v2.2 — 4K Video Editor & AI Captions Engine
   (Filmstrip Thumbnails, Cut Range Badges, Direct Click-to-Seek
    & Draggable Playhead Scrubbing)
   ========================================================= */

// ---------- GLOBAL STATE ----------
const state = {
  clips: [],                // { id, name, file, url, sourceStart, sourceEnd, originalDuration, hidden, isReplaced }
  selectedClipIds: new Set(),
  clipVisualMap: new Map(), // clipId -> { start, end, duration }
  thumbCache: new Map(),    // videoUrl -> [{ time, dataUrl }]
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

  // Marquee selection box inside Video Track
  const selBox = document.createElement('div');
  selBox.className = 'selection-box';
  els.selectionBox = selBox;
  els.videoTrack.appendChild(selBox);

  // Draggable top handle on Red Playhead
  const phHandle = document.createElement('div');
  phHandle.className = 'playhead-handle';
  phHandle.title = 'Drag playhead to scrub';
  phHandle.addEventListener('pointerdown', startPlayheadScrub);
  els.playhead.appendChild(phHandle);

  bindEvents();
  setupMarqueeSelection();
  renderRuler();
  setStatus('Ready (v2.2) — Upload a 4K video');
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

  // Click OR hold-and-drag on ruler to scrub smoothly
  els.timelineRuler.addEventListener('pointerdown', startPlayheadScrub);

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

// ---------- BACKGROUND FILMSTRIP THUMBNAIL GENERATOR ----------
async function generateThumbnailsForUrl(url, duration) {
  if (!url || !duration || state.thumbCache.has(url)) return;

  const frames = [];
  state.thumbCache.set(url, frames);

  const thumbVideo = document.createElement('video');
  thumbVideo.src = url;
  thumbVideo.muted = true;
  thumbVideo.playsInline = true;
  thumbVideo.preload = 'auto';

  await new Promise((resolve) => {
    thumbVideo.onloadedmetadata = resolve;
    thumbVideo.onerror = resolve;
  });

  if (!thumbVideo.videoWidth || !thumbVideo.videoHeight) return;

  // Lightweight canvas (keeps RAM low even on 4K videos)
  const targetH = 68;
  const targetW = Math.min(136, Math.max(48, Math.round((thumbVideo.videoWidth / thumbVideo.videoHeight) * targetH)));
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');

  // Up to 45 evenly spaced frames across the full clip
  const totalThumbs = Math.min(45, Math.max(6, Math.ceil(duration / 1.2)));
  const step = duration / totalThumbs;

  for (let i = 0; i < totalThumbs; i++) {
    const t = Math.min(Math.max(0.05, duration - 0.08), i * step + step * 0.25);
    await new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      thumbVideo.addEventListener('seeked', done, { once: true });
      thumbVideo.currentTime = t;
      setTimeout(done, 450);
    });

    try {
      ctx.drawImage(thumbVideo, 0, 0, targetW, targetH);
      frames.push({ time: t, dataUrl: canvas.toDataURL('image/jpeg', 0.65) });
    } catch {
      break;
    }

    // Progressively paint thumbnails onto timeline clips
    if (i === 0 || (i + 1) % 4 === 0 || i === totalThumbs - 1) {
      refreshAllClipThumbnails();
    }
  }

  thumbVideo.src = '';
  thumbVideo.load();
}

function getNearestThumb(frames, targetTime) {
  if (!frames || !frames.length) return null;
  let best = frames[0];
  let bestDiff = Math.abs(frames[0].time - targetTime);
  for (let i = 1; i < frames.length; i++) {
    const diff = Math.abs(frames[i].time - targetTime);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = frames[i];
    }
  }
  return best.dataUrl;
}

function populateClipThumbnails(thumbContainer, clip, widthPx) {
  const frames = state.thumbCache.get(clip.url);
  if (!frames || !frames.length) return;

  const slotCount = Math.max(1, Math.min(20, Math.round(widthPx / 66)));
  const dur = Math.max(0.1, clip.sourceEnd - clip.sourceStart);
  const sig = `${frames.length}|${slotCount}|${clip.sourceStart.toFixed(1)}|${clip.sourceEnd.toFixed(1)}`;
  if (thumbContainer.dataset.thumbSig === sig) return;
  thumbContainer.dataset.thumbSig = sig;

  thumbContainer.innerHTML = '';
  for (let i = 0; i < slotCount; i++) {
    const sampleTime = clip.sourceStart + ((i + 0.5) / slotCount) * dur;
    const dataUrl = getNearestThumb(frames, sampleTime);
    if (!dataUrl) continue;
    const img = document.createElement('img');
    img.src = dataUrl;
    img.alt = '';
    img.draggable = false;
    thumbContainer.appendChild(img);
  }
}

function refreshAllClipThumbnails() {
  state.clips.forEach((clip) => {
    const block = els.videoTrack.querySelector(`.clip-video[data-clip-id="${clip.id}"]`);
    if (!block) return;
    const thumbBox = block.querySelector('.clip-thumbs');
    if (thumbBox) {
      const dur = Math.max(0.1, clip.sourceEnd - clip.sourceStart);
      populateClipThumbnails(thumbBox, clip, Math.max(28, dur * state.zoom - 2));
    }
  });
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
    setStatus('Video Loaded (v2.2) — Generating thumbnails...');
    generateThumbnailsForUrl(url, dur).then(() => {
      setStatus('Ready (v2.2) — Click anywhere on clip to seek');
    });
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
    els.video.addEventListener('loadedmetadata', () => {
      if (onReady) {
        els.video.addEventListener('seeked', onReady, { once: true });
      }
      els.video.currentTime = clamped;
    }, { once: true });
  } else {
    if (Math.abs(els.video.currentTime - clamped) < 0.015) {
      if (onReady) onReady();
    } else {
      if (onReady) {
        els.video.addEventListener('seeked', onReady, { once: true });
      }
      els.video.currentTime = clamped;
    }
  }
}

// ---------- SEAMLESS PLAYBACK ENGINE ----------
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
    const segs = getActiveTimelineSegments();
    const idx = findSegmentIndexAtTime(state.currentTime);
    if (idx < 0) return;

    state.activeSegIndex = idx;
    state.isSwitchingClip = false;
    const seg = segs[idx];
    const offset = seg.clip.sourceStart + (state.currentTime - seg.timelineStart);

    state.isPlaying = true;
    els.btnPlayPause.textContent = '⏸️';

    loadClipIntoPlayer(seg.clip, offset, () => {
      if (state.isPlaying) els.video.play().catch(() => {});
    });
    els.video.play().catch(() => {});
    rafId = requestAnimationFrame(playbackLoop);
  }
}

function pausePlayback() {
  state.isPlaying = false;
  state.isSwitchingClip = false;
  els.btnPlayPause.textContent = '▶️';
  els.video.pause();
  if (rafId) cancelAnimationFrame(rafId);
}

function playbackLoop() {
  if (!state.isPlaying) return;

  if (state.isSwitchingClip) {
    rafId = requestAnimationFrame(playbackLoop);
    return;
  }

  const segs = getActiveTimelineSegments();
  const currentSeg = segs[state.activeSegIndex];
  if (!currentSeg) {
    pausePlayback();
    return;
  }

  const videoTime = els.video.currentTime;
  const videoOffset = Math.max(0, Math.min(currentSeg.duration, videoTime - currentSeg.clip.sourceStart));
  state.currentTime = currentSeg.timelineStart + videoOffset;

  if (videoTime >= currentSeg.clip.sourceEnd - 0.03 || els.video.ended) {
    const nextIdx = state.activeSegIndex + 1;
    const nextSeg = segs[nextIdx];

    if (nextSeg) {
      state.activeSegIndex = nextIdx;
      state.currentTime = nextSeg.timelineStart;

      const isSeamlessSplit =
        nextSeg.clip.url === currentSeg.clip.url &&
        Math.abs(nextSeg.clip.sourceStart - currentSeg.clip.sourceEnd) < 0.08;

      if (isSeamlessSplit) {
        if (els.video.paused) els.video.play().catch(() => {});
      } else {
        state.isSwitchingClip = true;
        let switched = false;
        const finishSwitch = () => {
          if (switched) return;
          switched = true;
          state.isSwitchingClip = false;
          if (state.isPlaying) els.video.play().catch(() => {});
        };
        loadClipIntoPlayer(nextSeg.clip, nextSeg.clip.sourceStart, finishSwitch);
        setTimeout(finishSwitch, 300);
      }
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
  const segs = getActiveTimelineSegments();
  const idx = findSegmentIndexAtTime(state.currentTime);
  if (idx >= 0) {
    state.activeSegIndex = idx;
    const seg = segs[idx];
    const offset = seg.clip.sourceStart + (state.currentTime - seg.timelineStart);
    loadClipIntoPlayer(seg.clip, offset);
  }
  updateStageOverlays();
  updatePlayheadUI();
}

function seekToVisualTime(visualTime) {
  const clampedVisual = Math.max(0, visualTime);
  const segs = getActiveTimelineSegments();
  if (!segs.length) return;

  for (const seg of segs) {
    const vis = state.clipVisualMap.get(seg.clip.id);
    if (vis && clampedVisual >= vis.start && clampedVisual <= vis.end) {
      seekTo(seg.timelineStart + (clampedVisual - vis.start));
      return;
    }
  }

  if (!state.soloActive) {
    seekTo(clampedVisual);
  } else {
    const firstVis = state.clipVisualMap.get(segs[0].clip.id);
    seekTo(clampedVisual < (firstVis?.start ?? 0) ? 0 : state.totalDuration);
  }
}

// ---------- DRAGGABLE PLAYHEAD & RULER SCRUBBING ----------
function startPlayheadScrub(e) {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  if (!state.clips.length) return;
  e.preventDefault();
  e.stopPropagation();

  const wasPlaying = state.isPlaying;
  if (wasPlaying) pausePlayback();

  let lastSeekAt = 0;

  function applyClientX(clientX, forceSeek = false) {
    const rect = els.timelineRuler.getBoundingClientRect();
    const visualTime = Math.max(0, (clientX - rect.left) / state.zoom);
    const now = performance.now();
    if (forceSeek || now - lastSeekAt > 35) {
      lastSeekAt = now;
      seekToVisualTime(visualTime);
    }
  }

  applyClientX(e.clientX, true);
  document.body.style.cursor = 'ew-resize';

  function onMove(moveEvent) {
    moveEvent.preventDefault();
    applyClientX(moveEvent.clientX, false);
  }

  function onUp(upEvent) {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    document.body.style.cursor = '';
    applyClientX(upEvent.clientX, true);
    if (wasPlaying) togglePlay();
  }

  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
}

function updatePlayheadUI() {
  let visualTime = state.currentTime;
  const segs = getActiveTimelineSegments();
  const seg = segs[state.activeSegIndex] || findSegmentAtTime(state.currentTime);
  if (seg) {
    const vis = state.clipVisualMap.get(seg.clip.id);
    if (vis) {
      visualTime = vis.start + Math.max(0, Math.min(seg.duration, state.currentTime - seg.timelineStart));
    }
  }
  els.playhead.style.left = `${96 + visualTime * state.zoom}px`;
  els.timeDisplay.textContent = `${formatTime(state.currentTime)} / ${formatTime(state.totalDuration)}`;
}

// ---------- POINTER-BASED EDGE TRIMMING ----------
function updateClipLayoutsInPlace() {
  state.clipVisualMap.clear();
  let visualCursor = 0;

  state.clips.forEach((clip) => {
    const dur = Math.max(0.1, clip.sourceEnd - clip.sourceStart);
    const widthPx = Math.max(28, dur * state.zoom - 2);
    state.clipVisualMap.set(clip.id, { start: visualCursor, end: visualCursor + dur, duration: dur });

    const block = els.videoTrack.querySelector(`.clip-video[data-clip-id="${clip.id}"]`);
    if (block) {
      block.style.left = `${visualCursor * state.zoom}px`;
      block.style.width = `${widthPx}px`;

      const rangeBadge = block.querySelector('.clip-badge');
      if (rangeBadge) {
        rangeBadge.textContent = `${formatTime(clip.sourceStart)} – ${formatTime(clip.sourceEnd)}`;
      }
      const durBadge = block.querySelector('.clip-dur-badge');
      if (durBadge) durBadge.textContent = `${dur.toFixed(1)}s`;

      const thumbBox = block.querySelector('.clip-thumbs');
      if (thumbBox) populateClipThumbnails(thumbBox, clip, widthPx);
    }
    visualCursor += dur;
  });

  recalcTotalDuration();
  updatePlayheadUI();
}

function startTrimDrag(e, clip, side, handleEl) {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  e.preventDefault();
  e.stopPropagation();
  pausePlayback();

  const startX = e.clientX;
  const origStart = clip.sourceStart;
  const origEnd = clip.sourceEnd;
  const maxDur = clip.originalDuration ?? origEnd;
  const minDur = 0.2;
  let lastSeekAt = 0;

  handleEl.classList.add('dragging');
  handleEl.style.background = '#00ff9d';
  document.body.style.cursor = 'ew-resize';

  function onMove(moveEvent) {
    moveEvent.preventDefault();
    const deltaSec = (moveEvent.clientX - startX) / state.zoom;
    let previewTime;

    if (side === 'left') {
      const nextStart = Math.max(0, Math.min(origEnd - minDur, origStart + deltaSec));
      clip.sourceStart = nextStart;
      previewTime = nextStart;
      setStatus(`Cut: ${formatTime(nextStart)} – ${formatTime(clip.sourceEnd)} (${(clip.sourceEnd - nextStart).toFixed(1)}s)`);
    } else {
      const nextEnd = Math.max(origStart + minDur, Math.min(maxDur, origEnd + deltaSec));
      clip.sourceEnd = nextEnd;
      previewTime = Math.max(clip.sourceStart, nextEnd - 0.05);
      setStatus(`Cut: ${formatTime(clip.sourceStart)} – ${formatTime(nextEnd)} (${(nextEnd - clip.sourceStart).toFixed(1)}s)`);
    }

    updateClipLayoutsInPlace();

    const now = performance.now();
    if (now - lastSeekAt > 65) {
      lastSeekAt = now;
      loadClipIntoPlayer(clip, previewTime);
    }
  }

  function onUp() {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);

    handleEl.classList.remove('dragging');
    handleEl.style.background = 'rgba(0, 229, 255, 0.72)';
    document.body.style.cursor = '';

    renderTimeline();
    seekTo(Math.min(state.currentTime, state.totalDuration));
    setStatus(`Trimmed: ${formatTime(clip.sourceStart)} – ${formatTime(clip.sourceEnd)}`);
  }

  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
}

// ---------- MOUSE DRAG MARQUEE MULTI-SELECT ----------
function setupMarqueeSelection() {
  els.videoTrack.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    if (e.target.closest('.clip-video') || e.target.closest('.trim-handle')) return;

    const trackRect = els.videoTrack.getBoundingClientRect();
    const startX = e.clientX - trackRect.left;
    const startY = e.clientY - trackRect.top;
    const additive = e.ctrlKey || e.metaKey || e.shiftKey;
    const baseSelection = additive ? new Set(state.selectedClipIds) : new Set();
    let moved = false;

    function onMove(moveEvent) {
      const curRect = els.videoTrack.getBoundingClientRect();
      const curX = Math.max(0, moveEvent.clientX - curRect.left);
      const curY = Math.max(0, Math.min(els.videoTrack.clientHeight, moveEvent.clientY - curRect.top));

      if (!moved && Math.hypot(curX - startX, curY - startY) < 4) return;
      moved = true;

      const boxLeft = Math.min(startX, curX);
      const boxWidth = Math.abs(curX - startX);
      const boxTop = Math.min(startY, curY);
      const boxHeight = Math.abs(curY - startY);
      const boxRight = boxLeft + boxWidth;

      els.selectionBox.style.display = 'block';
      els.selectionBox.style.left = `${boxLeft}px`;
      els.selectionBox.style.top = `${boxTop}px`;
      els.selectionBox.style.width = `${boxWidth}px`;
      els.selectionBox.style.height = `${boxHeight}px`;

      const nextSet = new Set(baseSelection);
      els.videoTrack.querySelectorAll('.clip-video').forEach((block) => {
        const clipLeft = block.offsetLeft;
        const clipRight = clipLeft + block.offsetWidth;
        if (clipLeft <= boxRight && clipRight >= boxLeft) {
          nextSet.add(block.dataset.clipId);
        }
      });

      state.selectedClipIds = nextSet;
      syncSelectionUI();
    }

    function onUp() {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      els.selectionBox.style.display = 'none';

      if (!moved && !additive) {
        state.selectedClipIds.clear();
        syncSelectionUI();
        setStatus('Selection cleared');
      } else if (moved) {
        const count = state.selectedClipIds.size;
        setStatus(count ? `${count} clip(s) selected` : 'No clips in selection');
      }
    }

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  });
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
  const origDur = seg.clip.originalDuration ?? seg.clip.sourceEnd;
  const idx = state.clips.findIndex((c) => c.id === seg.clip.id);

  const part1 = {
    ...seg.clip,
    id: uid(),
    sourceEnd: splitSourcePoint,
    originalDuration: origDur
  };
  const part2 = {
    ...seg.clip,
    id: uid(),
    name: `${seg.clip.name.replace(/ \(Part\)$/i, '')} (Part)`,
    sourceStart: splitSourcePoint,
    originalDuration: origDur
  };

  state.clips.splice(idx, 1, part1, part2);
  state.selectedClipIds = new Set([part2.id]);
  state.activeSegIndex = findSegmentIndexAtTime(state.currentTime);
  renderTimeline();
  setStatus(`Split at ${formatTime(splitSourcePoint)} ✂️`);
}

function deleteSelectedClips() {
  const selected = getSelectedClips();
  if (!selected.length) {
    setStatus('Select clip(s) to delete');
    return;
  }
  if (selected.length >= state.clips.length) {
    setStatus('Cannot delete all clips (keep at least 1)');
    return;
  }

  pausePlayback();
  state.clips = state.clips.filter((c) => !state.selectedClipIds.has(c.id));
  state.selectedClipIds = new Set(state.clips[0] ? [state.clips[0].id] : []);

  if (state.soloActive && state.clips.every((c) => c.hidden)) {
    state.soloActive = false;
    state.clips.forEach((c) => { c.hidden = false; });
    els.btnSoloClip.classList.remove('active-state');
    els.btnSoloClip.textContent = '👁️ Solo / Hide Others';
  }

  renderTimeline();
  seekTo(Math.min(state.currentTime, state.totalDuration));
  setStatus(`${selected.length} clip(s) deleted 🗑️`);
}

function toggleSoloSelectedClips() {
  pausePlayback();
  if (!state.soloActive) {
    const count = state.selectedClipIds.size;
    if (count === 0) {
      setStatus('Select 1+ clips (Click / Ctrl+Click / Drag)');
      return;
    }
    if (count >= state.clips.length) {
      setStatus('All clips selected — deselect some to hide others');
      return;
    }

    state.soloActive = true;
    state.clips.forEach((c) => {
      c.hidden = !state.selectedClipIds.has(c.id);
    });
    els.btnSoloClip.classList.add('active-state');
    els.btnSoloClip.textContent = '👁️ Show All Clips';
    renderTimeline();
    seekTo(0);
    setStatus(`Solo Mode ON — ${count} clip(s) visible`);
  } else {
    state.soloActive = false;
    state.clips.forEach((c) => { c.hidden = false; });
    els.btnSoloClip.classList.remove('active-state');
    els.btnSoloClip.textContent = '👁️ Solo / Hide Others';
    renderTimeline();
    seekTo(0);
    setStatus('All clips visible');
  }
}

function handleReplaceClip(e) {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;

  const clip = getPrimarySelectedClip();
  if (!clip) {
    setStatus('Select a single clip on timeline first');
    return;
  }

  pausePlayback();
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
    clip.originalDuration = probe.duration;
    clip.isReplaced = true;

    renderTimeline();
    seekTo(state.currentTime);
    setStatus('Clip Replaced In-Place 🔄');
    generateThumbnailsForUrl(url, probe.duration);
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
    duration: 4
  });
  renderTimeline();
  updateStageOverlays();
  setStatus(`Image placed at ${formatTime(startSec)}`);
}

// ---------- STAGE OVERLAYS (IMAGES + CLICK-TO-EDIT CAPTIONS) ----------
function updateStageOverlays() {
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

  renderActiveCaption();
}

function getCaptionChunks() {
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

    span.addEventListener('click', (e) => {
      e.stopPropagation();
      pausePlayback();
      state.selectedWordIdx = w.globalIdx;
      els.selectedWordInput.disabled = false;
      els.btnUpdateWord.disabled = false;
      els.selectedWordInput.value = w.word;
      els.selectedWordInput.focus();
      els.selectedWordInput.select();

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
function getVisualTotalDuration() {
  return state.clips.reduce((acc, c) => acc + Math.max(0.1, c.sourceEnd - c.sourceStart), 0);
}

function renderRuler() {
  const maxDur = Math.max(60, Math.ceil(Math.max(state.totalDuration, getVisualTotalDuration()) + 10));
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

function createTrimHandle(side, clip) {
  const handle = document.createElement('div');
  handle.className = `trim-handle trim-${side}`;
  handle.title = side === 'left' ? 'Drag to trim start' : 'Drag to trim end';
  Object.assign(handle.style, {
    position: 'absolute',
    top: '0',
    bottom: '0',
    width: '12px',
    [side]: '-2px',
    background: 'rgba(0, 229, 255, 0.72)',
    cursor: 'ew-resize',
    zIndex: '25',
    touchAction: 'none',
    borderRadius: side === 'left' ? '6px 0 0 6px' : '0 6px 6px 0'
  });

  handle.addEventListener('pointerdown', (e) => startTrimDrag(e, clip, side, handle));
  handle.addEventListener('click', (e) => e.stopPropagation());
  return handle;
}

function renderTimeline() {
  recalcTotalDuration();
  renderRuler();

  // 1. Video Track with Filmstrip Thumbnails + Cut Badges + Direct Click-to-Seek
  els.videoTrack.innerHTML = '';
  state.clipVisualMap.clear();
  let visualCursor = 0;

  state.clips.forEach((clip) => {
    const dur = Math.max(0.1, clip.sourceEnd - clip.sourceStart);
    const widthPx = Math.max(28, dur * state.zoom - 2);
    state.clipVisualMap.set(clip.id, { start: visualCursor, end: visualCursor + dur, duration: dur });

    const block = document.createElement('div');
    block.className = 'clip-block clip-video';
    block.dataset.clipId = clip.id;
    if (state.selectedClipIds.has(clip.id)) block.classList.add('selected');
    if (clip.hidden) block.classList.add('hidden-clip');

    block.style.left = `${visualCursor * state.zoom}px`;
    block.style.width = `${widthPx}px`;
    block.style.overflow = 'visible';
    block.style.padding = '0 14px';

    // Filmstrip Thumbnails layer
    const thumbBox = document.createElement('div');
    thumbBox.className = 'clip-thumbs';
    populateClipThumbnails(thumbBox, clip, widthPx);

    // Cut range & duration badges
    const infoBar = document.createElement('div');
    infoBar.className = 'clip-info-bar';

    const rangeBadge = document.createElement('span');
    rangeBadge.className = 'clip-badge';
    rangeBadge.textContent = `${formatTime(clip.sourceStart)} – ${formatTime(clip.sourceEnd)}`;

    const durBadge = document.createElement('span');
    durBadge.className = 'clip-dur-badge';
    durBadge.textContent = `${dur.toFixed(1)}s`;

    infoBar.append(rangeBadge, durBadge);

    const leftHandle = createTrimHandle('left', clip);
    const rightHandle = createTrimHandle('right', clip);

    block.append(thumbBox, leftHandle, infoBar, rightHandle);

    // Click clip: Select + Jump Playhead directly to clicked spot!
    // (Ctrl/Cmd/Shift + Click toggles multi-select without moving playhead)
    block.addEventListener('click', (e) => {
      e.stopPropagation();
      if (e.ctrlKey || e.metaKey || e.shiftKey) {
        if (state.selectedClipIds.has(clip.id)) {
          state.selectedClipIds.delete(clip.id);
        } else {
          state.selectedClipIds.add(clip.id);
        }
        syncSelectionUI();
      } else {
        state.selectedClipIds = new Set([clip.id]);
        syncSelectionUI();
        const rulerRect = els.timelineRuler.getBoundingClientRect();
        const clickedVisualTime = Math.max(0, (e.clientX - rulerRect.left) / state.zoom);
        seekToVisualTime(clickedVisualTime);
      }
    });

    els.videoTrack.appendChild(block);
    visualCursor += dur;
  });

  if (els.selectionBox) els.videoTrack.appendChild(els.selectionBox);

  // 2. Image Overlay Track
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

// ---------- FFMPEG.WASM LOADER & UNIQUE FILE CACHE ----------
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

 const workerBlob = new Blob(
    ['import "https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.10/dist/esm/worker.js";'],
    { type: 'text/javascript' }
  );
  await ffmpeg.load({
    classWorkerURL: URL.createObjectURL(workerBlob),
    coreURL: await toBlobURL(`${baseURL}/ffmpeg-core.js`, 'text/javascript'),
    wasmURL: await toBlobURL(`${baseURL}/ffmpeg-core.wasm`, 'application/wasm')
  }); 
  state.ffmpeg = ffmpeg;
  state.ffmpegLoaded = true;
  return ffmpeg;
}

async function writeUniqueSourceFiles(ffmpeg, clips) {
  const fileMap = new Map();
  let idx = 0;
  for (const clip of clips) {
    if (!fileMap.has(clip.file)) {
      const extMatch = clip.file.name.match(/\.[^.]+$/);
      const ext = extMatch ? extMatch[0].toLowerCase() : '.mp4';
      const memName = `src_${idx++}${ext}`;
      await ffmpeg.writeFile(memName, new Uint8Array(await clip.file.arrayBuffer()));
      fileMap.set(clip.file, memName);
    }
  }
  return fileMap;
}

async function cleanupFiles(ffmpeg, names) {
  for (const f of names) {
    await ffmpeg.deleteFile(f).catch(() => {});
  }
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

  let fileMap = new Map();
  const audioFiles = [];
  try {
    const ffmpeg = await ensureFFmpeg();
    showProgress('Generating AI Captions...', 'Extracting clean audio track...', 30);

    const segs = getActiveTimelineSegments();
    fileMap = await writeUniqueSourceFiles(ffmpeg, segs.map((s) => s.clip));

    for (let i = 0; i < segs.length; i++) {
      const seg = segs[i];
      const inName = fileMap.get(seg.clip.file);
      const outName = `cap_a_${i}.mp3`;
      await ffmpeg.exec([
        '-ss', seg.clip.sourceStart.toFixed(3),
        '-to', seg.clip.sourceEnd.toFixed(3),
        '-i', inName,
        '-vn', '-ac', '1', '-ar', '16000', '-b:a', '48k',
        outName
      ]);
      audioFiles.push(outName);
    }

    await cleanupFiles(ffmpeg, Array.from(fileMap.values()));
    fileMap.clear();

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
    state.captions = (json.words || []).map((w) => ({
      id: uid(),
      word: w.word.trim(),
      start: w.start,
      end: w.end
    }));

    await cleanupFiles(ffmpeg, [...audioFiles, 'alist.txt', 'full_audio.mp3']);

    renderTimeline();
    updateStageOverlays();
    hideProgress();
    setStatus(`✨ ${state.captions.length} words captioned! Click any word to edit.`);
  } catch (err) {
    hideProgress();
    if (state.ffmpeg) {
      await cleanupFiles(state.ffmpeg, [...Array.from(fileMap.values()), ...audioFiles, 'alist.txt', 'full_audio.mp3']);
    }
    console.error(err);
    alert(`Caption Error:\n${err.message}`);
    setStatus('Caption generation failed');
  }
}

// ---------- EXPORT SOLO CLIP(S) — LOSSLESS ----------
async function exportSoloClips() {
  const selected = getSelectedClips();
  if (!selected.length) {
    setStatus('Select 1+ clips to export');
    return;
  }

  let fileMap = new Map();
  const partFiles = [];
  try {
    const ffmpeg = await ensureFFmpeg();
    showProgress(
      'Exporting Solo Selection...',
      `Copying ${selected.length} clip(s) without compression...`,
      35
    );

    fileMap = await writeUniqueSourceFiles(ffmpeg, selected);

    for (let i = 0; i < selected.length; i++) {
      const clip = selected[i];
      const inName = fileMap.get(clip.file);
      const outName = `solo_part_${i}.mp4`;
      await ffmpeg.exec([
        '-ss', clip.sourceStart.toFixed(3),
        '-to', clip.sourceEnd.toFixed(3),
        '-i', inName,
        '-c', 'copy',
        '-avoid_negative_ts', 'make_zero',
        outName
      ]);
      partFiles.push(outName);
    }

    await cleanupFiles(ffmpeg, Array.from(fileMap.values()));
    fileMap.clear();

    let finalFile = partFiles[0];
    if (partFiles.length > 1) {
      showProgress('Exporting Solo Selection...', 'Merging selected clips losslessly...', 75);
      await ffmpeg.writeFile('solo_list.txt', partFiles.map((f) => `file '${f}'`).join('\n'));
      await ffmpeg.exec(['-f', 'concat', '-safe', '0', '-i', 'solo_list.txt', '-c', 'copy', 'solo_merged.mp4']);
      finalFile = 'solo_merged.mp4';
    }

    const out = await ffmpeg.readFile(finalFile);
    const filename = selected.length > 1
      ? `solo_${selected.length}clips_${Date.now()}.mp4`
      : `solo_clip_${Date.now()}.mp4`;
    downloadBlob(new Blob([out.buffer], { type: 'video/mp4' }), filename);

    await cleanupFiles(ffmpeg, [...partFiles, 'solo_list.txt', 'solo_merged.mp4']);
    hideProgress();
    setStatus(`${selected.length} solo clip(s) exported (Lossless) 📤`);
  } catch (err) {
    hideProgress();
    if (state.ffmpeg) {
      await cleanupFiles(state.ffmpeg, [...Array.from(fileMap.values()), ...partFiles, 'solo_list.txt', 'solo_merged.mp4']);
    }
    console.error(err);
    alert('Solo Export Error: ' + err.message);
  }
}

// ---------- RENDER CAPTION CHUNK TO TRANSPARENT PNG ----------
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

  let fileMap = new Map();
  const partNames = [];
  const tempOverlays = [];
  try {
    const ffmpeg = await ensureFFmpeg();
    showProgress('Exporting 4K Video...', 'Step 1/3: Assembling timeline clips...', 15);

    fileMap = await writeUniqueSourceFiles(ffmpeg, segs.map((s) => s.clip));

    for (let i = 0; i < segs.length; i++) {
      const seg = segs[i];
      const inFile = fileMap.get(seg.clip.file);
      const partFile = `v_part_${i}.mp4`;
      await ffmpeg.exec([
        '-ss', seg.clip.sourceStart.toFixed(3),
        '-to', seg.clip.sourceEnd.toFixed(3),
        '-i', inFile,
        '-c', 'copy',
        '-avoid_negative_ts', 'make_zero',
        partFile
      ]);
      partNames.push(partFile);
    }

    await cleanupFiles(ffmpeg, Array.from(fileMap.values()));
    fileMap.clear();

    let baseVideo = partNames[0];
    if (partNames.length > 1) {
      await ffmpeg.writeFile('vlist.txt', partNames.map((f) => `file '${f}'`).join('\n'));
      await ffmpeg.exec(['-f', 'concat', '-safe', '0', '-i', 'vlist.txt', '-c', 'copy', 'base_merged.mp4']);
      baseVideo = 'base_merged.mp4';
    }

    if (!hasImages && !hasCaptions && !needsAudioEnhance) {
      const data = await ffmpeg.readFile(baseVideo);
      downloadBlob(new Blob([data.buffer], { type: 'video/mp4' }), `ProCut_4K_Lossless_${Date.now()}.mp4`);
      await cleanupFiles(ffmpeg, [...partNames, 'vlist.txt', 'base_merged.mp4']);
      hideProgress();
      setStatus('🚀 4K Lossless Export Complete!');
      return;
    }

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
        tempOverlays.push(imgName);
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
        tempOverlays.push(capName);
        inputArgs.push('-i', capName);

        const nextLabel = `[v_cap_${i}]`;
        filterSteps.push(
          `${lastVideoLabel}[${inputIndex}:v]overlay=0:0:enable='between(t,${ch.start.toFixed(2)},${ch.end.toFixed(2)})'${nextLabel}`
        );
        lastVideoLabel = nextLabel;
        inputIndex++;
      }
    }

    showProgress('Exporting 4K Video...', 'Step 3/3: Rendering final 4K MP4 (High Bitrate)...', 75);
    const finalArgs = [...inputArgs];

    if (filterSteps.length > 0) {
      finalArgs.push('-filter_complex', filterSteps.join(';'));
      finalArgs.push('-map', lastVideoLabel, '-map', '0:a?');
      finalArgs.push('-c:v', 'libx264', '-crf', '15', '-preset', 'veryfast', '-pix_fmt', 'yuv420p');
    } else {
      finalArgs.push('-c:v', 'copy');
    }

    if (needsAudioEnhance) {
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

    await cleanupFiles(ffmpeg, [...partNames, 'vlist.txt', 'base_merged.mp4', ...tempOverlays, 'final_4k_output.mp4']);
    hideProgress();
    setStatus('🚀 4K Export Complete!');
  } catch (err) {
    hideProgress();
    if (state.ffmpeg) {
      await cleanupFiles(state.ffmpeg, [...Array.from(fileMap.values()), ...partNames, 'vlist.txt', 'base_merged.mp4', ...tempOverlays, 'final_4k_output.mp4']);
    }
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
