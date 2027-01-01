/**
 * APPLE AIRPODS MAX SCROLLYTELLING CORE ENGINE
 * Awwwards-Level Creative Development & Interactive Architecture
 */

(function () {
  'use strict';

  // --- CONFIGURATION & CONSTANTS ---
  const TOTAL_FRAMES = 238;
  const FRAME_PREFIX = '/frames/ezgif-frame-';
  const FRAME_EXT = '.jpg';
  
  // Format frame filename: ezgif-frame-001.jpg
  const getFrameUrl = (index) => {
    const num = Math.min(Math.max(1, index), TOTAL_FRAMES);
    return `${FRAME_PREFIX}${String(num).padStart(3, '0')}${FRAME_EXT}`;
  };

  // State Management
  const state = {
    images: new Array(TOTAL_FRAMES + 1),
    loadedCount: 0,
    priorityLoaded: false,
    targetProgress: 0,
    currentProgress: 0,
    currentFrameIndex: 1,
    isManualPlaying: false,
    playInterval: null,
    audioEnabled: false,
    audioCtx: null,
    ambientGain: null,
    activeColorway: 'black',
    activeHotspot: null,
    lastStoryMilestone: 0,
    // Simulator Audio State
    simAudioCtx: null,
    simSourceNode: null,
    simFilterNode: null,
    simGainNode: null,
    simAnalyser: null,
    simMode: 'anc', // 'anc' | 'ambient' | 'off'
    simEnv: 'airplane', // 'airplane' | 'subway' | 'cafe'
    simIsPlaying: false
  };

  // DOM Elements
  const canvas = document.getElementById('sequence-canvas');
  const ctx = canvas.getContext('2d', { alpha: false });
  const preloader = document.getElementById('preloader');
  const preloaderBar = document.getElementById('preloader-bar');
  const preloaderPercent = document.getElementById('preloader-percent');
  const preloaderStatus = document.getElementById('preloader-status');
  const appleNav = document.getElementById('apple-nav');
  const scrollyContainer = document.getElementById('scrolly-container');
  const hudFrameNum = document.getElementById('hud-frame-num');
  const hudStateName = document.getElementById('hud-state-name');
  const hudTrackFill = document.getElementById('hud-track-fill');
  const hudTrackHandle = document.getElementById('hud-track-handle');
  const hudPercentText = document.getElementById('hud-percent-text');
  const hudPlayBtn = document.getElementById('hud-play-btn');
  const hudTrackContainer = document.getElementById('hud-track-container');
  const audioToggleBtn = document.getElementById('audio-toggle-btn');
  const hotspotLayer = document.getElementById('hotspot-layer');
  
  // Story Beat Overlays
  const storyBeats = [
    { el: document.getElementById('beat-hero'), start: 0.0, end: 0.16, stateName: 'FLAGSHIP HERO SILHOUETTE' },
    { el: document.getElementById('beat-engineering'), start: 0.16, end: 0.40, stateName: 'ACOUSTIC CAVITY REVEAL' },
    { el: document.getElementById('beat-anc'), start: 0.40, end: 0.65, stateName: 'ACTIVE NOISE CANCELLATION' },
    { el: document.getElementById('beat-driver'), start: 0.65, end: 0.82, stateName: 'PEAK EXPLODED DRIVER CORE' },
    { el: document.getElementById('beat-reassembly'), start: 0.82, end: 1.00, stateName: 'REASSEMBLED HERO LOCK' }
  ];

  // Hotspot definitions mapped to frame/scroll phases
  const hotspots = [
    {
      id: 'hotspot-chip',
      x: 32, // percentage of canvas width
      y: 62, // percentage of canvas height
      title: 'Apple H1 Computational Audio',
      desc: '9 billion operations per second powering Adaptive EQ and Active Noise Cancellation.',
      showRange: [0.38, 0.78]
    },
    {
      id: 'hotspot-driver',
      x: 48,
      y: 68,
      title: '40mm Apple Dynamic Driver',
      desc: 'Dual-neodymium ring magnet motor delivers ultra-low distortion across the audible range.',
      showRange: [0.45, 0.82]
    },
    {
      id: 'hotspot-mics',
      x: 68,
      y: 58,
      title: '8-Mic Noise Cancellation Array',
      desc: 'Detects outside noise in real time while Transparency mode lets the world in naturally.',
      showRange: [0.42, 0.76]
    },
    {
      id: 'hotspot-chassis',
      x: 18,
      y: 55,
      title: 'Acoustic Damping Chamber',
      desc: 'Sealed internal labyrinth stabilizes bass resonance and optimizes air impedance.',
      showRange: [0.35, 0.72]
    }
  ];

  // =========================================================================
  // 1. PROGRESSIVE & PRIORITY IMAGE PRELOADING
  // =========================================================================
  const priorityIndices = [1, 15, 30, 50, 75, 100, 125, 150, 180, 210, 238];
  
  function preloadImages() {
    let loadedPriority = 0;

    // Helper to load a single frame
    const loadFrame = (i) => {
      return new Promise((resolve) => {
        const img = new Image();
        img.src = getFrameUrl(i);
        img.onload = () => {
          state.images[i] = img;
          state.loadedCount++;
          updatePreloaderProgress();
          if (i === state.currentFrameIndex) {
            renderCanvas();
          }
          resolve(img);
        };
        img.onerror = () => {
          // If a frame fails, resolve anyway
          state.loadedCount++;
          updatePreloaderProgress();
          resolve(null);
        };
      });
    };

    // Load priority keyframes first for instant interaction
    const priorityPromises = priorityIndices.map(loadFrame);

    Promise.all(priorityPromises).then(() => {
      state.priorityLoaded = true;
      // Draw first frame immediately
      renderCanvas();
      
      // Load all remaining frames concurrently in background
      for (let i = 1; i <= TOTAL_FRAMES; i++) {
        if (!state.images[i]) {
          loadFrame(i);
        }
      }
    });
  }

  function updatePreloaderProgress() {
    const pct = Math.min(100, Math.round((state.loadedCount / TOTAL_FRAMES) * 100));
    if (preloaderBar) preloaderBar.style.width = `${pct}%`;
    if (preloaderPercent) preloaderPercent.textContent = `${pct}%`;
    
    if (pct < 30) {
      if (preloaderStatus) preloaderStatus.textContent = 'CALIBRATING ACOUSTIC CHAMBERS...';
    } else if (pct < 70) {
      if (preloaderStatus) preloaderStatus.textContent = 'MAPPING 238 EXPLODED BLUEPRINT FRAMES...';
    } else if (pct < 98) {
      if (preloaderStatus) preloaderStatus.textContent = 'INITIALIZING COMPUTATIONAL AUDIO ENGINE...';
    } else {
      if (preloaderStatus) preloaderStatus.textContent = 'EXPERIENCE READY';
    }

    // Dismiss preloader once priority keyframes or >35% is loaded so the user isn't kept waiting
    if ((pct >= 40 || state.priorityLoaded) && !preloader.classList.contains('loaded')) {
      dismissPreloader();
    }
  }

  function dismissPreloader() {
    if (!preloader.classList.contains('loaded')) {
      setTimeout(() => {
        preloader.classList.add('loaded');
        triggerHapticAudio(440, 0.08); // Welcoming subtle frequency chime
      }, 350);
    }
  }

  // Safety fallback: Never keep user waiting more than 1.8 seconds even on slow caches
  setTimeout(() => {
    dismissPreloader();
  }, 1800);

  // Find closest loaded frame if desired frame is still transferring
  function getBestAvailableFrame(idx) {
    const isReady = (img) => img && img.complete && img.naturalWidth > 0;
    if (isReady(state.images[idx])) {
      return state.images[idx];
    }
    // Search outward
    for (let offset = 1; offset < TOTAL_FRAMES; offset++) {
      const up = idx + offset;
      if (up <= TOTAL_FRAMES && isReady(state.images[up])) {
        return state.images[up];
      }
      const down = idx - offset;
      if (down >= 1 && isReady(state.images[down])) {
        return state.images[down];
      }
    }
    return isReady(state.images[1]) ? state.images[1] : null;
  }

  // =========================================================================
  // 2. RETINA CANVAS RENDERING ENGINE & SEAMLESS VOID BLENDING
  // =========================================================================
  let canvasWidth = 0;
  let canvasHeight = 0;
  let dpr = 1;
  let lastDrawRect = { x: 0, y: 0, w: 0, h: 0 };

  function resizeCanvas() {
    dpr = Math.min(window.devicePixelRatio || 1, 2); // Cap at 2 for optimal 60fps performance
    const host = canvas.parentElement;
    canvasWidth = (host && host.clientWidth) ? host.clientWidth : window.innerWidth;
    canvasHeight = (host && host.clientHeight) ? host.clientHeight : window.innerHeight;
    
    canvas.width = Math.round(canvasWidth * dpr);
    canvas.height = Math.round(canvasHeight * dpr);
    
    canvas.style.width = `${canvasWidth}px`;
    canvas.style.height = `${canvasHeight}px`;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    
    handleScroll();
    renderCanvas();
    updateHotspotPositions();
  }

  window.addEventListener('resize', resizeCanvas, { passive: true });
  window.addEventListener('orientationchange', resizeCanvas, { passive: true });
  window.addEventListener('load', resizeCanvas, { passive: true });
  if (typeof ResizeObserver !== 'undefined' && canvas && canvas.parentElement) {
    new ResizeObserver(resizeCanvas).observe(canvas.parentElement);
  }

  function renderCanvas() {
    if (!ctx || canvasWidth <= 0 || canvasHeight <= 0) return;

    // Deep Charcoal Void Fill
    ctx.fillStyle = '#050505';
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);

    const img = getBestAvailableFrame(state.currentFrameIndex);
    if (!img) return;

    // Native frame dimensions (1920 x 1080)
    const imgW = img.naturalWidth || 1920;
    const imgH = img.naturalHeight || 1080;

    // "cover" mode: fill 100% of the viewport edge-to-edge without stretching or black bars
    const scale = Math.max(canvasWidth / imgW, canvasHeight / imgH);
    const drawW = imgW * scale;
    const drawH = imgH * scale;
    const drawX = (canvasWidth - drawW) / 2;
    const drawY = (canvasHeight - drawH) / 2;

    // Track drawn image bounds so hotspots stay locked to the product at all aspect ratios
    const rectChanged = (
      lastDrawRect.x !== drawX ||
      lastDrawRect.y !== drawY ||
      lastDrawRect.w !== drawW ||
      lastDrawRect.h !== drawH
    );
    lastDrawRect = { x: drawX, y: drawY, w: drawW, h: drawH };

    // Draw the image sequence frame edge-to-edge
    ctx.drawImage(img, drawX, drawY, drawW, drawH);

    // Apply colorway tint if silver or navy is selected
    if (state.activeColorway !== 'black') {
      applyColorwayOverlay(drawX, drawY, drawW, drawH);
    }

    if (rectChanged) {
      updateHotspotPositions();
    }
  }

  function applyColorwayOverlay(x, y, w, h) {
    ctx.save();
    if (state.activeColorway === 'silver') {
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.fillRect(x, y, w, h);
    } else if (state.activeColorway === 'navy') {
      ctx.globalCompositeOperation = 'color';
      ctx.fillStyle = 'rgba(0, 80, 255, 0.28)';
      ctx.fillRect(x, y, w, h);
    }
    ctx.restore();
  }

  // =========================================================================
  // 3. SCROLL-LINKED STORYTELLING & FRAME MAPPING
  // =========================================================================
  /**
   * Continuous linear Scroll Mapping (0 -> 1 across all frames 1 -> 238)
   * Keeps the headphones centered and smoothly opening throughout the entire 500vh hero track.
   */
  function mapProgressToFrame(p) {
    p = Math.max(0, Math.min(1, p));
    return Math.round(1 + p * (TOTAL_FRAMES - 1));
  }

  function handleScroll() {
    // Navbar scroll appearance always stays synced with page scroll
    if (appleNav) {
      if (window.scrollY > 40) {
        appleNav.classList.add('scrolled');
      } else {
        appleNav.classList.remove('scrolled');
      }
    }

    if (!scrollyContainer) return;

    const rect = scrollyContainer.getBoundingClientRect();
    const scrollDistance = rect.height - window.innerHeight;
    if (scrollDistance <= 0) {
      state.targetProgress = 0;
      return;
    }

    const scrolled = -rect.top;
    const rawProgress = scrolled / scrollDistance;
    state.targetProgress = Math.max(0, Math.min(1, rawProgress));
  }

  window.addEventListener('scroll', handleScroll, { passive: true });

  // Physics Loop: Lerped progress for butter-smooth inertial transitions
  function tickPhysics() {
    // Lerp progress (0.12 gives responsive yet weighted Apple glide)
    state.currentProgress += (state.targetProgress - state.currentProgress) * 0.12;
    
    // Snap when micro-close
    if (Math.abs(state.targetProgress - state.currentProgress) < 0.0003) {
      state.currentProgress = state.targetProgress;
    }

    const calculatedFrame = mapProgressToFrame(state.currentProgress);
    
    if (calculatedFrame !== state.currentFrameIndex) {
      state.currentFrameIndex = calculatedFrame;
      renderCanvas();
      updateHUD();
      checkMilestoneAudio();
    }

    updateStoryOverlays(state.currentProgress);
    updateHotspotsVisibility(state.currentProgress);

    requestAnimationFrame(tickPhysics);
  }

  // =========================================================================
  // 4. STORY OVERLAY CONTROLLER
  // =========================================================================
  function updateStoryOverlays(progress) {
    let activeStateName = 'AIRPODS MAX ARCHITECTURE';

    storyBeats.forEach((beat) => {
      const isInside = progress >= beat.start && progress <= beat.end;
      if (isInside) {
        beat.el.classList.add('active');
        activeStateName = beat.stateName;
      } else {
        beat.el.classList.remove('active');
      }
    });

    if (hudStateName) {
      hudStateName.textContent = activeStateName;
    }
  }

  function updateHUD() {
    if (hudFrameNum) {
      hudFrameNum.textContent = `FRAME ${String(state.currentFrameIndex).padStart(3, '0')} / ${TOTAL_FRAMES}`;
    }
    const pct = Math.round(state.currentProgress * 100);
    if (hudPercentText) {
      hudPercentText.textContent = `${pct}%`;
    }
    if (hudTrackFill) {
      hudTrackFill.style.width = `${pct}%`;
    }
    if (hudTrackHandle) {
      hudTrackHandle.style.left = `${pct}%`;
    }
  }

  function checkMilestoneAudio() {
    const milestones = [0.15, 0.40, 0.65, 0.82, 0.99];
    milestones.forEach((m) => {
      if (Math.abs(state.currentProgress - m) < 0.015 && Math.abs(state.lastStoryMilestone - m) > 0.04) {
        state.lastStoryMilestone = m;
        triggerHapticAudio(320 + m * 400, 0.04);
      }
    });
  }

  // =========================================================================
  // 5. INTERACTIVE HOTSPOTS & ANNOTATIONS
  // =========================================================================
  function createHotspots() {
    if (!hotspotLayer) return;
    hotspotLayer.innerHTML = '';

    hotspots.forEach((h) => {
      const pin = document.createElement('div');
      pin.className = 'hotspot-pin';
      pin.id = h.id;
      pin.innerHTML = `
        <div class="hotspot-pulse">
          <div class="hotspot-inner-core"></div>
        </div>
        <div class="hotspot-tooltip">
          <div class="tooltip-title">${h.title}</div>
          <div class="tooltip-desc">${h.desc}</div>
        </div>
      `;
      hotspotLayer.appendChild(pin);
    });
  }

  function updateHotspotPositions() {
    const hasRect = lastDrawRect.w > 0 && lastDrawRect.h > 0;
    hotspots.forEach((h) => {
      const pin = document.getElementById(h.id);
      if (!pin) return;
      if (hasRect) {
        pin.style.left = `${lastDrawRect.x + (h.x / 100) * lastDrawRect.w}px`;
        pin.style.top = `${lastDrawRect.y + (h.y / 100) * lastDrawRect.h}px`;
      } else {
        pin.style.left = `${h.x}%`;
        pin.style.top = `${h.y}%`;
      }
    });
  }

  function updateHotspotsVisibility(progress) {
    hotspots.forEach((h) => {
      const pin = document.getElementById(h.id);
      if (!pin) return;
      const [start, end] = h.showRange;
      if (progress >= start && progress <= end) {
        pin.classList.add('visible');
      } else {
        pin.classList.remove('visible');
      }
    });
  }

  // =========================================================================
  // 6. HUD SCRUBBER BAR INTERACTION
  // =========================================================================
  if (hudTrackContainer) {
    let isDragging = false;

    const onScrubMove = (e) => {
      const rect = hudTrackContainer.getBoundingClientRect();
      const clientX = e.touches ? e.touches[0].clientX : e.clientX;
      const x = Math.max(0, Math.min(rect.width, clientX - rect.left));
      const scrubProgress = x / rect.width;
      
      // Scroll smoothly to mapped position on page
      const rectContainer = scrollyContainer.getBoundingClientRect();
      const totalScrollable = rectContainer.height - window.innerHeight;
      const targetY = window.scrollY + rectContainer.top + scrubProgress * totalScrollable;
      
      window.scrollTo({ top: targetY, behavior: 'instant' });
    };

    hudTrackContainer.addEventListener('mousedown', (e) => {
      isDragging = true;
      onScrubMove(e);
    });

    window.addEventListener('mousemove', (e) => {
      if (isDragging) onScrubMove(e);
    });

    window.addEventListener('mouseup', () => {
      isDragging = false;
    });

    // Mobile touch scrubber
    hudTrackContainer.addEventListener('touchstart', (e) => {
      isDragging = true;
      onScrubMove(e);
    }, { passive: true });

    window.addEventListener('touchmove', (e) => {
      if (isDragging) onScrubMove(e);
    }, { passive: true });

    window.addEventListener('touchend', () => {
      isDragging = false;
    });
  }

  // HUD Auto-Play / Pause Tour
  if (hudPlayBtn) {
    hudPlayBtn.addEventListener('click', () => {
      state.isManualPlaying = !state.isManualPlaying;
      if (state.isManualPlaying) {
        hudPlayBtn.innerHTML = `
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
            <rect x="6" y="4" width="4" height="16"/>
            <rect x="14" y="4" width="4" height="16"/>
          </svg>
        `;
        startAutoTour();
      } else {
        hudPlayBtn.innerHTML = `
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
            <polygon points="5 3 19 12 5 21 5 3"/>
          </svg>
        `;
        stopAutoTour();
      }
    });
  }

  function startAutoTour() {
    stopAutoTour();
    state.playInterval = setInterval(() => {
      let nextP = state.targetProgress + 0.003;
      if (nextP > 1) nextP = 0;
      
      const rectContainer = scrollyContainer.getBoundingClientRect();
      const totalScrollable = rectContainer.height - window.innerHeight;
      const targetY = window.scrollY + rectContainer.top + nextP * totalScrollable;
      window.scrollTo({ top: targetY, behavior: 'instant' });
    }, 24);
  }

  function stopAutoTour() {
    if (state.playInterval) {
      clearInterval(state.playInterval);
      state.playInterval = null;
    }
  }

  // =========================================================================
  // 7. WEB AUDIO API SYNTHESIZER & AMBIENT DRONE
  // =========================================================================
  function initAudio() {
    if (!state.audioCtx) {
      const AudioCtxClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtxClass) return;
      state.audioCtx = new AudioCtxClass();
      
      // Master ambient drone
      state.ambientGain = state.audioCtx.createGain();
      state.ambientGain.gain.setValueAtTime(0.0001, state.audioCtx.currentTime);
      state.ambientGain.connect(state.audioCtx.destination);

      // Low harmonic binaural generator
      const osc1 = state.audioCtx.createOscillator();
      const osc2 = state.audioCtx.createOscillator();
      const filter = state.audioCtx.createBiquadFilter();

      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(55, state.audioCtx.currentTime); // A1 note
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(110.5, state.audioCtx.currentTime); // subtle phase beat

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(220, state.audioCtx.currentTime);

      osc1.connect(filter);
      osc2.connect(filter);
      filter.connect(state.ambientGain);

      osc1.start();
      osc2.start();
    }
  }

  function toggleAudio() {
    initAudio();
    if (!state.audioCtx) return;

    if (state.audioCtx.state === 'suspended') {
      state.audioCtx.resume();
    }

    state.audioEnabled = !state.audioEnabled;

    if (state.audioEnabled) {
      audioToggleBtn.classList.add('active');
      audioToggleBtn.innerHTML = `
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
          <path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"></path>
        </svg>
      `;
      state.ambientGain.gain.exponentialRampToValueAtTime(0.06, state.audioCtx.currentTime + 1.2);
    } else {
      audioToggleBtn.classList.remove('active');
      audioToggleBtn.innerHTML = `
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
          <line x1="23" y1="9" x2="17" y2="15"></line>
          <line x1="17" y1="9" x2="23" y2="15"></line>
        </svg>
      `;
      state.ambientGain.gain.exponentialRampToValueAtTime(0.0001, state.audioCtx.currentTime + 0.6);
    }
  }

  if (audioToggleBtn) {
    audioToggleBtn.addEventListener('click', toggleAudio);
  }

  function triggerHapticAudio(freq = 440, duration = 0.05) {
    if (!state.audioEnabled || !state.audioCtx) return;
    try {
      const osc = state.audioCtx.createOscillator();
      const gain = state.audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, state.audioCtx.currentTime);
      gain.gain.setValueAtTime(0.04, state.audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, state.audioCtx.currentTime + duration);
      osc.connect(gain);
      gain.connect(state.audioCtx.destination);
      osc.start();
      osc.stop(state.audioCtx.currentTime + duration);
    } catch (e) {
      // AudioContext policy fallback
    }
  }

  // =========================================================================
  // 8. REAL-TIME NOISE CANCELLING STUDIO LAB SIMULATOR
  // =========================================================================
  const freqCanvas = document.getElementById('frequency-canvas');
  let freqCtx = freqCanvas ? freqCanvas.getContext('2d') : null;
  const dbMeterVal = document.getElementById('db-meter-val');
  const simPlayBtn = document.getElementById('sim-play-btn');

  function initSimAudio() {
    if (state.simAudioCtx) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    
    state.simAudioCtx = new AudioCtx();
    state.simGainNode = state.simAudioCtx.createGain();
    state.simFilterNode = state.simAudioCtx.createBiquadFilter();
    state.simAnalyser = state.simAudioCtx.createAnalyser();
    state.simAnalyser.fftSize = 64;

    state.simFilterNode.connect(state.simGainNode);
    state.simGainNode.connect(state.simAnalyser);
    state.simAnalyser.connect(state.simAudioCtx.destination);

    applySimModeFilter();
    startNoiseGenerator();
    renderFrequencyBars();
  }

  function startNoiseGenerator() {
    if (!state.simAudioCtx) return;
    
    // Generate pink noise buffer for realistic environmental cabin/train rumble
    const bufferSize = state.simAudioCtx.sampleRate * 2;
    const noiseBuffer = state.simAudioCtx.createBuffer(1, bufferSize, state.simAudioCtx.sampleRate);
    const output = noiseBuffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      output[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
    }

    const whiteNoise = state.simAudioCtx.createBufferSource();
    whiteNoise.buffer = noiseBuffer;
    whiteNoise.loop = true;
    whiteNoise.connect(state.simFilterNode);
    whiteNoise.start();
    state.simSourceNode = whiteNoise;
  }

  function applySimModeFilter() {
    if (!state.simFilterNode || !state.simGainNode) return;
    const now = state.simAudioCtx.currentTime;

    if (state.simMode === 'anc') {
      // Active Noise Cancelling (-42dB suppression + deep notch)
      state.simFilterNode.type = 'lowpass';
      state.simFilterNode.frequency.exponentialRampToValueAtTime(140, now + 0.3);
      state.simGainNode.gain.exponentialRampToValueAtTime(0.012, now + 0.3);
      if (dbMeterVal) dbMeterVal.textContent = '-42 dB (Near Silence)';
    } else if (state.simMode === 'ambient') {
      // Transparency mode (Crisp vocal pass-through)
      state.simFilterNode.type = 'bandpass';
      state.simFilterNode.frequency.exponentialRampToValueAtTime(1800, now + 0.3);
      state.simGainNode.gain.exponentialRampToValueAtTime(0.09, now + 0.3);
      if (dbMeterVal) dbMeterVal.textContent = '+3 dB (Voice Focus)';
    } else {
      // ANC OFF (Full environmental roar)
      state.simFilterNode.type = 'allpass';
      state.simGainNode.gain.exponentialRampToValueAtTime(0.18, now + 0.3);
      if (dbMeterVal) dbMeterVal.textContent = '0 dB (Unattenuated)';
    }
  }

  let animFrameId = null;
  let wavePhase = 0;

  function renderFrequencyBars() {
    if (!freqCtx) return;
    
    const draw = () => {
      animFrameId = requestAnimationFrame(draw);

      if (state.simAnalyser && state.simIsPlaying) {
        // Real-time FFT analysis
        const bufferLength = state.simAnalyser.frequencyBinCount;
        const dataArray = new Uint8Array(bufferLength);
        state.simAnalyser.getByteFrequencyData(dataArray);

        freqCtx.clearRect(0, 0, freqCanvas.width, freqCanvas.height);
        const barWidth = (freqCanvas.width / bufferLength) * 2.2;
        let x = 0;

        for (let i = 0; i < bufferLength; i++) {
          const barHeight = Math.max(4, (dataArray[i] / 255) * freqCanvas.height * 0.9);
          const grad = freqCtx.createLinearGradient(0, freqCanvas.height, 0, 0);
          grad.addColorStop(0, '#0050FF');
          grad.addColorStop(1, '#00D6FF');

          freqCtx.fillStyle = grad;
          freqCtx.fillRect(x, freqCanvas.height - barHeight, barWidth - 2, barHeight);
          x += barWidth;
        }
      } else {
        // Elegant idle harmonic waveform before audio starts
        wavePhase += 0.04;
        freqCtx.clearRect(0, 0, freqCanvas.width, freqCanvas.height);
        const bars = 32;
        const barWidth = freqCanvas.width / bars;

        for (let i = 0; i < bars; i++) {
          const normalized = i / bars;
          const wave = Math.sin(wavePhase + normalized * Math.PI * 2) * 0.5 + 0.5;
          const bell = Math.sin(normalized * Math.PI);
          const barHeight = Math.max(6, wave * bell * (freqCanvas.height * 0.65) + 6);

          const grad = freqCtx.createLinearGradient(0, freqCanvas.height, 0, 0);
          grad.addColorStop(0, 'rgba(0, 80, 255, 0.4)');
          grad.addColorStop(1, 'rgba(0, 214, 255, 0.8)');

          freqCtx.fillStyle = grad;
          freqCtx.fillRect(i * barWidth + 1, freqCanvas.height - barHeight, barWidth - 3, barHeight);
        }
      }
    };
    draw();
  }

  // Simulator Mode Button Listeners
  const modeButtons = document.querySelectorAll('.anc-mode-btn');
  modeButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      modeButtons.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.simMode = btn.dataset.mode;
      initSimAudio();
      if (state.simAudioCtx && state.simAudioCtx.state === 'suspended') {
        state.simAudioCtx.resume();
      }
      applySimModeFilter();
    });
  });

  // Simulator Environment Buttons
  const envButtons = document.querySelectorAll('.env-btn');
  envButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      envButtons.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.simEnv = btn.dataset.env;
      initSimAudio();
      if (state.simAudioCtx && state.simAudioCtx.state === 'suspended') {
        state.simAudioCtx.resume();
      }
      applySimModeFilter();
    });
  });

  // Simulator Play / Pause Trigger
  if (simPlayBtn) {
    simPlayBtn.addEventListener('click', () => {
      initSimAudio();
      if (state.simAudioCtx.state === 'suspended') {
        state.simAudioCtx.resume();
      }
      state.simIsPlaying = !state.simIsPlaying;
      if (state.simIsPlaying) {
        simPlayBtn.textContent = 'Mute Simulator';
        state.simGainNode.gain.setValueAtTime(0.12, state.simAudioCtx.currentTime);
        applySimModeFilter();
      } else {
        simPlayBtn.textContent = 'Listen to Active Isolation';
        state.simGainNode.gain.setValueAtTime(0.0001, state.simAudioCtx.currentTime);
      }
    });
  }

  // =========================================================================
  // 9. COLORWAY SELECTOR & CONFIGURATOR MODAL
  // =========================================================================
  const swatchButtons = document.querySelectorAll('.color-swatch-btn');
  const colorwayLabel = document.getElementById('active-colorway-label');

  swatchButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      swatchButtons.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.activeColorway = btn.dataset.color;
      if (colorwayLabel) {
        colorwayLabel.textContent = btn.dataset.name;
      }
      renderCanvas();
    });
  });

  // Pre-Order Modal Logic
  const modalOverlay = document.getElementById('preorder-modal');
  const openModalBtns = document.querySelectorAll('.trigger-preorder-modal');
  const closeModalBtn = document.getElementById('modal-close-btn');
  const modalColorSelect = document.getElementById('modal-color-select');

  openModalBtns.forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      if (modalOverlay) {
        modalOverlay.classList.add('active');
        document.body.style.overflow = 'hidden';
      }
    });
  });

  if (closeModalBtn) {
    closeModalBtn.addEventListener('click', () => {
      if (modalOverlay) {
        modalOverlay.classList.remove('active');
        document.body.style.overflow = '';
      }
    });
  }

  if (modalOverlay) {
    modalOverlay.addEventListener('click', (e) => {
      if (e.target === modalOverlay) {
        modalOverlay.classList.remove('active');
        document.body.style.overflow = '';
      }
    });
  }

  // Keyboard escape
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modalOverlay && modalOverlay.classList.contains('active')) {
      modalOverlay.classList.remove('active');
      document.body.style.overflow = '';
    }
  });

  // Pre-Order Submit Simulation
  const preOrderForm = document.getElementById('preorder-form');
  if (preOrderForm) {
    preOrderForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const submitBtn = document.getElementById('preorder-submit-btn');
      if (submitBtn) {
        submitBtn.textContent = 'RESERVING YOUR AIRPODS MAX...';
        submitBtn.style.background = '#0050FF';
        setTimeout(() => {
          submitBtn.textContent = '✓ RESERVATION CONFIRMED — PRIORITY DELIVERY ASSIGNED';
          submitBtn.style.background = '#00C853';
          setTimeout(() => {
            modalOverlay.classList.remove('active');
            document.body.style.overflow = '';
            submitBtn.textContent = 'COMPLETE PRE-ORDER RESERVATION';
            submitBtn.style.background = '';
          }, 2400);
        }, 1200);
      }
    });
  }

  // Smooth scroll for nav anchor links & active nav spy
  const navLinks = document.querySelectorAll('.nav-link');
  const trackedSections = [
    { id: 'scrolly-container', link: document.querySelector('a[href="#overview"]') },
    { id: 'anc-lab', link: document.querySelector('a[href="#anc-lab"]') },
    { id: 'technology', link: document.querySelector('a[href="#technology"]') },
    { id: 'colorways', link: document.querySelector('a[href="#colorways"]') },
    { id: 'specs', link: document.querySelector('a[href="#specs"]') }
  ];

  function updateNavSpy() {
    const scrollPos = window.scrollY + 120;
    trackedSections.forEach(({ id, link }) => {
      const section = document.getElementById(id);
      if (section && link) {
        const top = section.offsetTop;
        const height = section.offsetHeight;
        if (scrollPos >= top && scrollPos < top + height) {
          navLinks.forEach((l) => l.classList.remove('active'));
          link.classList.add('active');
        }
      }
    });
  }

  window.addEventListener('scroll', updateNavSpy, { passive: true });

  document.querySelectorAll('a[href^="#"]').forEach((anchor) => {
    anchor.addEventListener('click', function (e) {
      const targetId = this.getAttribute('href');
      if (targetId && targetId !== '#') {
        const targetEl = document.querySelector(targetId);
        if (targetEl) {
          e.preventDefault();
          targetEl.scrollIntoView({ behavior: 'smooth' });
        }
      }
    });
  });

  // Keyboard navigation for interactive exploration
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;

    if (e.key === 'ArrowDown' || e.key === 'PageDown') {
      window.scrollBy({ top: 320, behavior: 'smooth' });
    } else if (e.key === 'ArrowUp' || e.key === 'PageUp') {
      window.scrollBy({ top: -320, behavior: 'smooth' });
    } else if (e.key === ' ' && !modalOverlay?.classList.contains('active')) {
      e.preventDefault();
      if (hudPlayBtn) hudPlayBtn.click();
    }
  });

  // =========================================================================
  // 10. INITIALIZATION LIFECYCLE
  // =========================================================================
  function init() {
    createHotspots();
    resizeCanvas();
    preloadImages();
    handleScroll();
    renderFrequencyBars();
    requestAnimationFrame(tickPhysics);
  }

  // Run on DOM ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
