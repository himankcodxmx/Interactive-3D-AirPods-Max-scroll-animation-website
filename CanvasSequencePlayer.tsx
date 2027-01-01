import React, { useEffect, useRef, useState, useCallback } from 'react';

export interface CanvasSequenceOverlayState {
  /** Current displayed frame (1-indexed) */
  frame: number;
  /** Normalized scroll/sequence progress (0 to 1) */
  progress: number;
  /** Total frame count */
  totalFrames: number;
  /** Whether initial preload has completed */
  isReady: boolean;
}

export interface CanvasSequencePlayerProps {
  /** Total number of frames in the sequence (default: 238) */
  totalFrames?: number;
  /** Number of frames to fetch before dismissing the preloader (default: 150) */
  initialPreloadCount?: number;
  /** Directory path where frames are located (default: '/frames/') */
  frameDirectory?: string;
  /** Custom formatter function to resolve frame filenames */
  fileNamePattern?: (index: number) => string;
  /** Drive frame index from scroll progress inside the tall wrapper (default: true) */
  scrollDriven?: boolean;
  /** Height of the tall scroll container when scrollDriven is true (default: '500vh') */
  scrollHeight?: string;
  /** Lerp smoothing factor for scroll-driven playback (0.01 - 1, default: 0.14) */
  scrollSmoothing?: number;
  /** Target playback frames per second when not scrollDriven (default: 30) */
  fps?: number;
  /** Whether playback should start automatically once preloaded (only when scrollDriven=false) */
  autoPlay?: boolean;
  /** Loop playback when reaching the end (only when scrollDriven=false) */
  loop?: boolean;
  /** Canvas image fit mode: 'contain' | 'cover' (default: 'cover') */
  objectFit?: 'contain' | 'cover';
  /** Background fill color blended with frame edges (default: '#050505') */
  backgroundColor?: string;
  /** Softly feather top/bottom edges of contained frames into backgroundColor (default: true) */
  featherEdges?: boolean;
  /** Show built-in manual play/pause + range timeline bar (default: false) */
  showControls?: boolean;
  /** Background loading concurrency limit to prevent network saturation (default: 4) */
  backgroundConcurrency?: number;
  /** Additional container CSS class */
  className?: string;
  /** Optional floating overlay content rendered above the sticky canvas */
  children?: React.ReactNode;
  /** Optional render prop for scroll-synced floating overlays above the sticky canvas */
  renderOverlay?: (state: CanvasSequenceOverlayState) => React.ReactNode;
  /** Callback fired when the initial frames have completed loading */
  onInitialLoadComplete?: () => void;
  /** Callback fired when all frames (totalFrames) have finished caching */
  onAllFramesLoaded?: () => void;
  /** Callback fired when current frame index changes */
  onFrameChange?: (currentFrame: number, progress: number) => void;
}

export const CanvasSequencePlayer: React.FC<CanvasSequencePlayerProps> = ({
  totalFrames = 238,
  initialPreloadCount = 150,
  frameDirectory = '/frames/',
  fileNamePattern = (index: number) => `ezgif-frame-${String(index).padStart(3, '0')}.jpg`,
  scrollDriven = true,
  scrollHeight = '500vh',
  scrollSmoothing = 0.14,
  fps = 30,
  autoPlay = false,
  loop = true,
  objectFit = 'cover',
  backgroundColor = '#050505',
  featherEdges = false,
  showControls = false,
  backgroundConcurrency = 4,
  className = '',
  children,
  renderOverlay,
  onInitialLoadComplete,
  onAllFramesLoaded,
  onFrameChange,
}) => {
  const scrollSectionRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Frame Cache: Array holding ImageBitmap or HTMLImageElement instances
  const framesCacheRef = useRef<Array<ImageBitmap | HTMLImageElement | null>>([]);
  const isCancelledRef = useRef<boolean>(false);
  const currentFrameRef = useRef<number>(1);
  const targetProgressRef = useRef<number>(0);
  const currentProgressRef = useRef<number>(0);
  const isPlayingRef = useRef<boolean>(!scrollDriven && autoPlay);
  const lastRenderTimeRef = useRef<number>(0);
  const animFrameIdRef = useRef<number | null>(null);
  const scrollRafIdRef = useRef<number | null>(null);
  const onFrameChangeRef = useRef(onFrameChange);
  onFrameChangeRef.current = onFrameChange;

  // Loading & Display States
  const [initialLoadingProgress, setInitialLoadingProgress] = useState<number>(0);
  const [isPreloaderVisible, setIsPreloaderVisible] = useState<boolean>(true);
  const [isPreloaderFading, setIsPreloaderFading] = useState<boolean>(false);
  const [isReady, setIsReady] = useState<boolean>(false);
  const [isPlaying, setIsPlaying] = useState<boolean>(!scrollDriven && autoPlay);
  const [currentFrame, setCurrentFrame] = useState<number>(1);
  const [scrollProgress, setScrollProgress] = useState<number>(0);
  const [totalCachedCount, setTotalCachedCount] = useState<number>(0);

  // Format frame URL
  const getFrameUrl = useCallback(
    (index: number) => {
      if (!frameDirectory) return fileNamePattern(index);
      const cleanDir = frameDirectory.endsWith('/') ? frameDirectory : `${frameDirectory}/`;
      return `${cleanDir}${fileNamePattern(index)}`;
    },
    [frameDirectory, fileNamePattern]
  );

  /**
   * High-performance frame loader:
   * Uses fetch() + createImageBitmap() for off-main-thread decoding when available.
   * Falls back gracefully to standard Image() decoding.
   */
  const loadSingleFrame = useCallback(
    async (index: number): Promise<ImageBitmap | HTMLImageElement | null> => {
      if (isCancelledRef.current) return null;
      if (framesCacheRef.current[index]) return framesCacheRef.current[index];

      const url = getFrameUrl(index);

      // Attempt off-thread decoding via createImageBitmap
      if (typeof window !== 'undefined' && 'createImageBitmap' in window) {
        try {
          const response = await fetch(url);
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const blob = await response.blob();
          if (isCancelledRef.current) return null;
          const bitmap = await createImageBitmap(blob);
          if (isCancelledRef.current) {
            bitmap.close();
            return null;
          }
          framesCacheRef.current[index] = bitmap;
          return bitmap;
        } catch {
          // Fallback to standard Image loading on error or CORS restrictions
        }
      }

      // Fallback: standard HTMLImageElement
      return new Promise((resolve) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.src = url;
        img.onload = () => {
          if (isCancelledRef.current) {
            resolve(null);
            return;
          }
          framesCacheRef.current[index] = img;
          resolve(img);
        };
        img.onerror = () => {
          resolve(null);
        };
      });
    },
    [getFrameUrl]
  );

  /**
   * Draw specific frame onto canvas with DPR scaling and clean cover/contain centering
   */
  const drawFrame = useCallback(
    (frameIndex: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) return;

      // Find target frame or fallback to closest cached frame
      let frameToDraw = framesCacheRef.current[frameIndex];
      if (!frameToDraw) {
        for (let offset = 1; offset < totalFrames; offset++) {
          const prev = frameIndex - offset;
          if (prev >= 1 && framesCacheRef.current[prev]) {
            frameToDraw = framesCacheRef.current[prev];
            break;
          }
          const next = frameIndex + offset;
          if (next <= totalFrames && framesCacheRef.current[next]) {
            frameToDraw = framesCacheRef.current[next];
            break;
          }
        }
      }
      if (!frameToDraw) return;

      const imgWidth =
        'naturalWidth' in frameToDraw
          ? frameToDraw.naturalWidth
          : 'width' in frameToDraw
            ? frameToDraw.width
            : 0;
      const imgHeight =
        'naturalHeight' in frameToDraw
          ? frameToDraw.naturalHeight
          : 'height' in frameToDraw
            ? frameToDraw.height
            : 0;
      if (!imgWidth || !imgHeight) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const displayWidth = canvas.clientWidth || window.innerWidth;
      const displayHeight = canvas.clientHeight || window.innerHeight;
      if (!displayWidth || !displayHeight) return;

      const targetW = Math.round(displayWidth * dpr);
      const targetH = Math.round(displayHeight * dpr);

      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';

      // Compute object-fit (contain vs cover) centered in viewport
      const canvasAspect = displayWidth / displayHeight;
      const imageAspect = imgWidth / imgHeight;

      let renderWidth = displayWidth;
      let renderHeight = displayHeight;
      let offsetX = 0;
      let offsetY = 0;

      if (objectFit === 'contain') {
        if (canvasAspect > imageAspect) {
          renderHeight = displayHeight;
          renderWidth = displayHeight * imageAspect;
          offsetX = (displayWidth - renderWidth) / 2;
        } else {
          renderWidth = displayWidth;
          renderHeight = displayWidth / imageAspect;
          offsetY = (displayHeight - renderHeight) / 2;
        }
      } else {
        // 'cover' — fill 100% viewport edge-to-edge without distortion
        const scale = Math.max(displayWidth / imgWidth, displayHeight / imgHeight);
        renderWidth = imgWidth * scale;
        renderHeight = imgHeight * scale;
        offsetX = (displayWidth - renderWidth) / 2;
        offsetY = (displayHeight - renderHeight) / 2;
      }

      // Seamless background fill
      ctx.fillStyle = backgroundColor;
      ctx.fillRect(0, 0, displayWidth, displayHeight);

      // Render image frame
      ctx.drawImage(frameToDraw, offsetX, offsetY, renderWidth, renderHeight);

      // Softly feather top/bottom edges of contained frames so no border shows on portrait screens
      if (featherEdges && objectFit === 'contain') {
        const featherY = Math.max(24, renderHeight * 0.14);
        const topGrad = ctx.createLinearGradient(0, offsetY, 0, offsetY + featherY);
        topGrad.addColorStop(0, backgroundColor);
        topGrad.addColorStop(1, 'rgba(5, 5, 5, 0)');
        ctx.fillStyle = topGrad;
        ctx.fillRect(offsetX, offsetY - 1, renderWidth, featherY + 1);

        const botGrad = ctx.createLinearGradient(
          0,
          offsetY + renderHeight - featherY,
          0,
          offsetY + renderHeight
        );
        botGrad.addColorStop(0, 'rgba(5, 5, 5, 0)');
        botGrad.addColorStop(1, backgroundColor);
        ctx.fillStyle = botGrad;
        ctx.fillRect(offsetX, offsetY + renderHeight - featherY, renderWidth, featherY + 1);
      }
    },
    [totalFrames, objectFit, backgroundColor, featherEdges]
  );

  /**
   * Safe frame seek handler
   */
  const goToFrame = useCallback(
    (index: number) => {
      const clamped = Math.min(Math.max(1, Math.round(index)), totalFrames);
      const changed = clamped !== currentFrameRef.current;
      currentFrameRef.current = clamped;
      drawFrame(clamped);

      if (changed) {
        setCurrentFrame(clamped);
        if (onFrameChangeRef.current) {
          const progress = totalFrames > 1 ? (clamped - 1) / (totalFrames - 1) : 0;
          onFrameChangeRef.current(clamped, progress);
        }
      }
    },
    [totalFrames, drawFrame]
  );

  /**
   * Scroll-Driven Animation Engine:
   * Maps scroll progress (0 -> 1) across the 500vh container to frame (1 -> totalFrames)
   * using requestAnimationFrame for silky, GPU-synced scrubbing.
   */
  useEffect(() => {
    if (!scrollDriven) return;

    const computeScrollProgress = () => {
      const section = scrollSectionRef.current;
      if (!section) return 0;
      const rect = section.getBoundingClientRect();
      const maxScroll = rect.height - window.innerHeight;
      if (maxScroll <= 0) return 0;
      return Math.min(1, Math.max(0, -rect.top / maxScroll));
    };

    const handleScroll = () => {
      targetProgressRef.current = computeScrollProgress();
    };

    const initialP = computeScrollProgress();
    targetProgressRef.current = initialP;
    currentProgressRef.current = initialP;
    setScrollProgress(initialP);
    goToFrame(1 + initialP * (totalFrames - 1));

    const smoothing = Math.min(1, Math.max(0.01, scrollSmoothing));
    let lastReportedProgress = initialP;

    const tick = () => {
      const target = targetProgressRef.current;
      const curr = currentProgressRef.current;
      const next = curr + (target - curr) * smoothing;
      currentProgressRef.current = Math.abs(target - next) < 0.00025 ? target : next;

      const mappedFrame = 1 + currentProgressRef.current * (totalFrames - 1);
      goToFrame(mappedFrame);

      if (Math.abs(currentProgressRef.current - lastReportedProgress) > 0.001) {
        lastReportedProgress = currentProgressRef.current;
        setScrollProgress(currentProgressRef.current);
      }

      scrollRafIdRef.current = requestAnimationFrame(tick);
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', handleScroll, { passive: true });
    window.addEventListener('orientationchange', handleScroll, { passive: true });
    scrollRafIdRef.current = requestAnimationFrame(tick);

    return () => {
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', handleScroll);
      window.removeEventListener('orientationchange', handleScroll);
      if (scrollRafIdRef.current !== null) {
        cancelAnimationFrame(scrollRafIdRef.current);
        scrollRafIdRef.current = null;
      }
    };
  }, [scrollDriven, scrollSmoothing, totalFrames, goToFrame]);

  /**
   * Manual Playback Animation Loop (only when scrollDriven=false)
   */
  useEffect(() => {
    if (scrollDriven || !isReady || !isPlaying) {
      if (animFrameIdRef.current) {
        cancelAnimationFrame(animFrameIdRef.current);
        animFrameIdRef.current = null;
      }
      return;
    }

    const frameInterval = 1000 / fps;

    const renderLoop = (timestamp: number) => {
      if (!lastRenderTimeRef.current) {
        lastRenderTimeRef.current = timestamp;
      }

      const elapsed = timestamp - lastRenderTimeRef.current;

      if (elapsed >= frameInterval) {
        lastRenderTimeRef.current = timestamp - (elapsed % frameInterval);

        let nextFrame = currentFrameRef.current + 1;
        if (nextFrame > totalFrames) {
          if (loop) {
            nextFrame = 1;
          } else {
            setIsPlaying(false);
            isPlayingRef.current = false;
            return;
          }
        }
        goToFrame(nextFrame);
      }

      animFrameIdRef.current = requestAnimationFrame(renderLoop);
    };

    animFrameIdRef.current = requestAnimationFrame(renderLoop);

    return () => {
      if (animFrameIdRef.current) {
        cancelAnimationFrame(animFrameIdRef.current);
      }
    };
  }, [scrollDriven, isReady, isPlaying, fps, loop, totalFrames, goToFrame]);

  /**
   * 2-PHASE LOADER ENGINE:
   * Phase 1: Fetch initial frames with active progress bar.
   * Phase 2: Asynchronously cache remaining frames in background using idle ticks.
   */
  useEffect(() => {
    isCancelledRef.current = false;
    framesCacheRef.current = new Array(totalFrames + 1).fill(null);

    const actualInitialCount = Math.min(initialPreloadCount, totalFrames);
    let initialLoaded = 0;
    let totalLoaded = 0;

    const runConcurrentQueue = async (
      indices: number[],
      concurrency: number,
      onProgress: (index: number) => void
    ) => {
      let currentIndex = 0;

      const worker = async (): Promise<void> => {
        while (currentIndex < indices.length && !isCancelledRef.current) {
          const idx = indices[currentIndex++];
          await loadSingleFrame(idx);
          onProgress(idx);
        }
      };

      const workers = Array.from({ length: Math.min(concurrency, indices.length) }, () => worker());
      await Promise.all(workers);
    };

    // Draw frame 1 as soon as it arrives so the sticky hero never looks blank
    loadSingleFrame(1).then(() => {
      if (!isCancelledRef.current && currentFrameRef.current === 1) {
        drawFrame(1);
      }
    });

    // Phase 1: Preload initial frames (1 to initialPreloadCount)
    const initialIndices = Array.from({ length: actualInitialCount }, (_, i) => i + 1);

    runConcurrentQueue(initialIndices, 6, (idx) => {
      if (isCancelledRef.current) return;
      initialLoaded++;
      totalLoaded++;
      if (idx === currentFrameRef.current) {
        drawFrame(idx);
      }
      setTotalCachedCount(totalLoaded);
      const percent = Math.min(100, Math.round((initialLoaded / actualInitialCount) * 100));
      setInitialLoadingProgress(percent);
    }).then(() => {
      if (isCancelledRef.current) return;

      // Render current frame immediately
      drawFrame(currentFrameRef.current);
      setIsReady(true);
      if (onInitialLoadComplete) onInitialLoadComplete();

      // Smooth preloader exit animation
      setIsPreloaderFading(true);
      setTimeout(() => {
        if (!isCancelledRef.current) {
          setIsPreloaderVisible(false);
        }
      }, 600);

      // Phase 2: Background caching for remaining frames
      if (actualInitialCount < totalFrames) {
        const remainingIndices = Array.from(
          { length: totalFrames - actualInitialCount },
          (_, i) => actualInitialCount + 1 + i
        );

        const scheduleBackgroundFetch = () => {
          if (isCancelledRef.current) return;

          runConcurrentQueue(remainingIndices, backgroundConcurrency, (idx) => {
            if (isCancelledRef.current) return;
            totalLoaded++;
            if (idx === currentFrameRef.current) {
              drawFrame(idx);
            }
            setTotalCachedCount(totalLoaded);
          }).then(() => {
            if (!isCancelledRef.current && onAllFramesLoaded) {
              onAllFramesLoaded();
            }
          });
        };

        if ('requestIdleCallback' in window) {
          (window as unknown as { requestIdleCallback: (cb: () => void) => void }).requestIdleCallback(
            scheduleBackgroundFetch
          );
        } else {
          setTimeout(scheduleBackgroundFetch, 200);
        }
      }
    });

    return () => {
      isCancelledRef.current = true;
      framesCacheRef.current.forEach((frame) => {
        if (frame && 'close' in frame && typeof frame.close === 'function') {
          frame.close();
        }
      });
      framesCacheRef.current = [];
    };
  }, [
    totalFrames,
    initialPreloadCount,
    loadSingleFrame,
    drawFrame,
    backgroundConcurrency,
    onInitialLoadComplete,
    onAllFramesLoaded,
  ]);

  // Window resize / orientation handler for crisp full-screen rendering
  useEffect(() => {
    const handleResize = () => {
      drawFrame(currentFrameRef.current);
    };

    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
    };
  }, [drawFrame]);

  // Play / Pause toggle (used only if showControls=true)
  const togglePlay = () => {
    setIsPlaying((prev) => {
      const next = !prev;
      isPlayingRef.current = next;
      return next;
    });
  };

  const overlayState: CanvasSequenceOverlayState = {
    frame: currentFrame,
    progress: scrollDriven ? scrollProgress : totalFrames > 1 ? (currentFrame - 1) / (totalFrames - 1) : 0,
    totalFrames,
    isReady,
  };

  const stickyViewport = (
    <div
      ref={containerRef}
      className={className}
      style={{
        position: scrollDriven ? 'sticky' : 'relative',
        top: 0,
        left: 0,
        width: '100%',
        height: '100vh',
        minHeight: '100dvh',
        margin: 0,
        padding: 0,
        backgroundColor,
        overflow: 'hidden',
        userSelect: 'none',
        fontFamily: 'Inter, system-ui, -apple-system, sans-serif',
      }}
    >
      {/* Full-Screen HTML5 Canvas */}
      <canvas
        ref={canvasRef}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          display: 'block',
          zIndex: 1,
        }}
      />

      {/* Subtle Seamless Edge Vignette */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          zIndex: 2,
          pointerEvents: 'none',
          background:
            'radial-gradient(ellipse 92% 88% at 50% 50%, transparent 62%, rgba(5, 5, 5, 0.55) 84%, #050505 100%)',
        }}
      />

      {/* Floating Title / Text Overlays Above Sticky Canvas */}
      {(children || renderOverlay) && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 20,
            pointerEvents: 'none',
          }}
        >
          {renderOverlay ? renderOverlay(overlayState) : children}
        </div>
      )}

      {/* Sleek Preloader Overlay */}
      {isPreloaderVisible && (
        <div
          role="status"
          aria-live="polite"
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 50,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'radial-gradient(circle at center, #121318 0%, #050608 100%)',
            opacity: isPreloaderFading ? 0 : 1,
            pointerEvents: isPreloaderFading ? 'none' : 'auto',
            transition: 'opacity 0.5s ease-out',
          }}
        >
          <div
            style={{
              position: 'absolute',
              width: '280px',
              height: '280px',
              borderRadius: '50%',
              backgroundColor: 'rgba(6, 182, 212, 0.12)',
              filter: 'blur(70px)',
              pointerEvents: 'none',
            }}
          />

          <div style={{ position: 'relative', zIndex: 10, textAlign: 'center', marginBottom: '24px' }}>
            <div
              style={{
                fontSize: '11px',
                fontWeight: 600,
                letterSpacing: '0.25em',
                textTransform: 'uppercase',
                color: '#22d3ee',
                marginBottom: '8px',
              }}
            >
              Buffering Sequence
            </div>
            <div
              style={{
                fontSize: '48px',
                fontWeight: 200,
                letterSpacing: '-0.03em',
                color: '#ffffff',
                fontFamily: 'JetBrains Mono, monospace',
              }}
            >
              {initialLoadingProgress}%
            </div>
          </div>

          <div
            style={{
              position: 'relative',
              zIndex: 10,
              width: '280px',
              maxWidth: '85vw',
              height: '5px',
              backgroundColor: 'rgba(255, 255, 255, 0.1)',
              borderRadius: '9999px',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                height: '100%',
                width: `${initialLoadingProgress}%`,
                background: 'linear-gradient(90deg, #06b6d4 0%, #3b82f6 50%, #6366f1 100%)',
                borderRadius: '9999px',
                transition: 'width 0.15s ease-out',
              }}
            />
          </div>

          <div
            style={{
              position: 'relative',
              zIndex: 10,
              marginTop: '16px',
              fontSize: '11px',
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              color: 'rgba(255, 255, 255, 0.4)',
              fontFamily: 'JetBrains Mono, monospace',
            }}
          >
            Preloading Initial {initialPreloadCount} Frames
          </div>
        </div>
      )}

      {/* Optional Manual Controls (hidden by default for Apple-style scroll storytelling) */}
      {showControls && isReady && (
        <div
          style={{
            position: 'absolute',
            bottom: '24px',
            left: '20px',
            right: '20px',
            maxWidth: '720px',
            margin: '0 auto',
            zIndex: 30,
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
            padding: '14px 18px',
            borderRadius: '16px',
            backgroundColor: 'rgba(17, 18, 22, 0.85)',
            backdropFilter: 'blur(16px)',
            border: '1px solid rgba(255, 255, 255, 0.12)',
            boxShadow: '0 20px 40px rgba(0, 0, 0, 0.6)',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: '12px',
              fontFamily: 'JetBrains Mono, monospace',
              color: 'rgba(255, 255, 255, 0.7)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <button
                type="button"
                onClick={togglePlay}
                style={{
                  width: '30px',
                  height: '30px',
                  borderRadius: '50%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: 'rgba(255, 255, 255, 0.12)',
                  border: 'none',
                  color: '#ffffff',
                  cursor: 'pointer',
                }}
                title={isPlaying ? 'Pause' : 'Play'}
                aria-label={isPlaying ? 'Pause sequence' : 'Play sequence'}
              >
                {isPlaying ? '⏸' : '▶'}
              </button>
              <span>
                FRAME <strong style={{ color: '#ffffff' }}>{String(currentFrame).padStart(3, '0')}</strong> / {totalFrames}
              </span>
            </div>
            <div style={{ fontSize: '11px', color: 'rgba(255, 255, 255, 0.5)' }}>
              {totalCachedCount >= totalFrames
                ? 'All frames cached'
                : `Background caching: ${totalCachedCount}/${totalFrames}`}
            </div>
          </div>
          <input
            type="range"
            min={1}
            max={totalFrames}
            value={currentFrame}
            onChange={(e) => {
              if (isPlaying) {
                setIsPlaying(false);
                isPlayingRef.current = false;
              }
              goToFrame(Number(e.target.value));
            }}
            style={{
              width: '100%',
              height: '5px',
              accentColor: '#22d3ee',
              cursor: 'pointer',
            }}
          />
        </div>
      )}
    </div>
  );

  if (!scrollDriven) {
    return stickyViewport;
  }

  return (
    <section
      ref={scrollSectionRef}
      style={{
        position: 'relative',
        width: '100%',
        height: scrollHeight,
        backgroundColor,
      }}
    >
      {stickyViewport}
    </section>
  );
};

export default CanvasSequencePlayer;
