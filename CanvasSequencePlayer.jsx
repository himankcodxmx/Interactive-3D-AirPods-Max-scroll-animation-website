import React, { useEffect, useRef, useState, useCallback } from 'react';

/**
 * CanvasSequencePlayer
 *
 * Full-screen Apple-style 3D scroll-driven HTML5 Canvas image sequence player for React.
 * - Wraps a sticky 100vw × 100vh canvas inside a tall scroll container (default: 500vh).
 * - Maps scroll progress (0 → 1) directly to frame (1 → totalFrames) via requestAnimationFrame.
 * - Supports floating title and storytelling text overlays above the sticky canvas (higher z-index).
 * - Phase 1 preloads initial frames with a percentage preloader; Phase 2 caches remaining frames in background.
 * - Uses createImageBitmap() off-thread decoding with HTMLImageElement fallback.
 *
 * Note: Ensure html, body, and ancestor elements do NOT set overflow: hidden (use overflow-x: clip).
 */
export const CanvasSequencePlayer = ({
  totalFrames = 238,
  initialPreloadCount = 150,
  frameDirectory = '/frames/',
  fileNamePattern = (index) => `ezgif-frame-${String(index).padStart(3, '0')}.jpg`,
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
  const scrollSectionRef = useRef(null);
  const canvasRef = useRef(null);
  const containerRef = useRef(null);

  // Cached decoded frames (ImageBitmap or HTMLImageElement)
  const framesCacheRef = useRef([]);
  const isCancelledRef = useRef(false);
  const currentFrameRef = useRef(1);
  const targetProgressRef = useRef(0);
  const currentProgressRef = useRef(0);
  const isPlayingRef = useRef(!scrollDriven && autoPlay);
  const lastRenderTimeRef = useRef(0);
  const animFrameIdRef = useRef(null);
  const scrollRafIdRef = useRef(null);
  const onFrameChangeRef = useRef(onFrameChange);
  onFrameChangeRef.current = onFrameChange;

  // State
  const [initialLoadingProgress, setInitialLoadingProgress] = useState(0);
  const [isPreloaderVisible, setIsPreloaderVisible] = useState(true);
  const [isPreloaderFading, setIsPreloaderFading] = useState(false);
  const [isReady, setIsReady] = useState(false);
  const [isPlaying, setIsPlaying] = useState(!scrollDriven && autoPlay);
  const [currentFrame, setCurrentFrame] = useState(1);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [totalCachedCount, setTotalCachedCount] = useState(0);

  // Build frame URL
  const getFrameUrl = useCallback(
    (index) => {
      if (!frameDirectory) return fileNamePattern(index);
      const cleanDir = frameDirectory.endsWith('/') ? frameDirectory : `${frameDirectory}/`;
      return `${cleanDir}${fileNamePattern(index)}`;
    },
    [frameDirectory, fileNamePattern]
  );

  /**
   * Fetch and decode single frame
   * Uses createImageBitmap when available for non-blocking off-main-thread decoding.
   */
  const loadSingleFrame = useCallback(
    async (index) => {
      if (isCancelledRef.current) return null;
      if (framesCacheRef.current[index]) return framesCacheRef.current[index];

      const url = getFrameUrl(index);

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
          // Graceful fallback to HTMLImageElement
        }
      }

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
        img.onerror = () => resolve(null);
      });
    },
    [getFrameUrl]
  );

  /**
   * Render frame to full-screen canvas with DPR scaling and clean cover/contain centering
   */
  const drawFrame = useCallback(
    (frameIndex) => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) return;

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

      const imgWidth = frameToDraw.naturalWidth || frameToDraw.width || 0;
      const imgHeight = frameToDraw.naturalHeight || frameToDraw.height || 0;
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
        const scale = Math.max(displayWidth / imgWidth, displayHeight / imgHeight);
        renderWidth = imgWidth * scale;
        renderHeight = imgHeight * scale;
        offsetX = (displayWidth - renderWidth) / 2;
        offsetY = (displayHeight - renderHeight) / 2;
      }

      ctx.fillStyle = backgroundColor;
      ctx.fillRect(0, 0, displayWidth, displayHeight);
      ctx.drawImage(frameToDraw, offsetX, offsetY, renderWidth, renderHeight);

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
   * Jump to specific frame (clamped 1..totalFrames)
   */
  const goToFrame = useCallback(
    (index) => {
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
   * Maps scroll progress (0 -> 1) across the tall container directly to frame (1 -> totalFrames)
   * using requestAnimationFrame.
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
   * Optional Manual Playback Loop (only when scrollDriven=false)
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

    const renderLoop = (timestamp) => {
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
   * 2-Phase Preloader: initial frames -> background caching
   */
  useEffect(() => {
    isCancelledRef.current = false;
    framesCacheRef.current = new Array(totalFrames + 1).fill(null);

    const actualInitialCount = Math.min(initialPreloadCount, totalFrames);
    let initialLoaded = 0;
    let totalLoaded = 0;

    const runConcurrentQueue = async (indices, concurrency, onProgress) => {
      let currentIndex = 0;
      const worker = async () => {
        while (currentIndex < indices.length && !isCancelledRef.current) {
          const idx = indices[currentIndex++];
          await loadSingleFrame(idx);
          onProgress(idx);
        }
      };
      const workers = Array.from({ length: Math.min(concurrency, indices.length) }, () => worker());
      await Promise.all(workers);
    };

    // Paint frame 1 immediately when ready
    loadSingleFrame(1).then(() => {
      if (!isCancelledRef.current && currentFrameRef.current === 1) {
        drawFrame(1);
      }
    });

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

      drawFrame(currentFrameRef.current);
      setIsReady(true);
      if (onInitialLoadComplete) onInitialLoadComplete();

      setIsPreloaderFading(true);
      setTimeout(() => {
        if (!isCancelledRef.current) {
          setIsPreloaderVisible(false);
        }
      }, 550);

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

        if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
          window.requestIdleCallback(scheduleBackgroundFetch);
        } else {
          setTimeout(scheduleBackgroundFetch, 200);
        }
      }
    });

    return () => {
      isCancelledRef.current = true;
      framesCacheRef.current.forEach((frame) => {
        if (frame && typeof frame.close === 'function') {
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

  // Window resize / orientation listener
  useEffect(() => {
    const handleResize = () => drawFrame(currentFrameRef.current);
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
    };
  }, [drawFrame]);

  const togglePlay = () => {
    setIsPlaying((prev) => {
      const next = !prev;
      isPlayingRef.current = next;
      return next;
    });
  };

  const overlayState = {
    frame: currentFrame,
    progress: scrollDriven ? scrollProgress : totalFrames > 1 ? (currentFrame - 1) / (totalFrames - 1) : 0,
    totalFrames,
    isReady,
  };

  const stickyViewport = (
    <div
      ref={containerRef}
      className={`sequence-player-container ${className}`}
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

      {/* Clean Loading Preloader */}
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
