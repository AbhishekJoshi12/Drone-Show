import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Download,
  ImagePlus,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Square,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  AtmosphereMode,
  AudioSettings,
  DEFAULT_SHOW_CONFIG,
  DensityMode,
  DronePalette,
  DroneShowEngine,
  FireworkPalette,
  FormationMode,
  ShowConfig,
  ShowStatus,
} from './drone-show';
import { MusicPreset, loadAudioSettings } from './audio-engine';

const LS_CONFIG = 'ultra-drone-config-v1';

declare global {
  interface Window {
    PHOTO_SRC?: string;
  }
}

const FORMATION_OPTIONS: Array<{ id: FormationMode; label: string }> = [
  { id: 'auto', label: 'Auto Show' },
  { id: 'globe', label: 'Globe' },
  { id: 'heart', label: 'Heart' },
  { id: 'star', label: 'Star' },
  { id: 'galaxy', label: 'Spiral Galaxy' },
  { id: 'wave', label: 'Circular Wave' },
  { id: 'name', label: 'Name & Message' },
  { id: 'portrait', label: 'Portrait' },
  { id: 'finale', label: 'Grand Finale' },
];

const MESSAGE_PRESETS = ['Happy Birthday', 'Happy Anniversary', 'Congratulations'];

const DRONE_PALETTES: Array<{ id: DronePalette; label: string; swatch: string }> = [
  { id: 'natural', label: 'Natural', swatch: '#f3d1b0' },
  { id: 'gold', label: 'Gold', swatch: '#f0c878' },
  { id: 'aurora', label: 'Aurora', swatch: '#6ee7c8' },
  { id: 'ice', label: 'Ice', swatch: '#9fd8ff' },
  { id: 'rose', label: 'Rose', swatch: '#f9a8cf' },
];

const FIREWORK_PALETTES: Array<{ id: FireworkPalette; label: string }> = [
  { id: 'classic', label: 'Classic' },
  { id: 'gold', label: 'Gold' },
  { id: 'aurora', label: 'Aurora' },
  { id: 'pastel', label: 'Pastel' },
  { id: 'crimson', label: 'Crimson' },
];

const ATMOSPHERES: Array<{ id: AtmosphereMode; label: string }> = [
  { id: 'midnight', label: 'Midnight' },
  { id: 'twilight', label: 'Twilight' },
  { id: 'aurora', label: 'Aurora Sky' },
  { id: 'ember', label: 'Ember Glow' },
];

const MUSIC_PRESETS: Array<{ id: MusicPreset; label: string }> = [
  { id: 'cinematic', label: 'Cinematic' },
  { id: 'ethereal', label: 'Ethereal' },
  { id: 'triumphant', label: 'Triumphant' },
  { id: 'off', label: 'Off' },
];

function loadInitialConfig(): ShowConfig {
  const params = new URLSearchParams(window.location.search);
  const urlName = params.get('name');
  const urlMsg = params.get('message');
  try {
    const raw = localStorage.getItem(LS_CONFIG);
    const parsed = raw ? (JSON.parse(raw) as Partial<ShowConfig>) : {};
    return {
      ...DEFAULT_SHOW_CONFIG,
      ...parsed,
      name: (urlName !== null ? urlName : parsed.name || '').slice(0, 24),
      message: (urlMsg !== null ? urlMsg : parsed.message || '').slice(0, 30),
    };
  } catch {
    return {
      ...DEFAULT_SHOW_CONFIG,
      name: (urlName || '').slice(0, 24),
      message: (urlMsg || '').slice(0, 30),
    };
  }
}

function persistConfig(cfg: ShowConfig): void {
  try {
    localStorage.setItem(LS_CONFIG, JSON.stringify(cfg));
  } catch {
    // Ignore storage errors
  }
}

type OpenPanel = 'none' | 'formations' | 'customize' | 'audio';

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<DroneShowEngine | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const hideTimerRef = useRef<number | null>(null);

  const [started, setStarted] = useState(false);
  const [config, setConfig] = useState<ShowConfig>(() => loadInitialConfig());
  const [audioSettings, setAudioSettings] = useState<AudioSettings>(() => loadAudioSettings());
  const [status, setStatus] = useState<ShowStatus>({
    playing: true,
    hasPhoto: false,
    mode: 'auto',
    activeFormation: 'globe',
    droneCount: 0,
    videoSupported: false,
    recording: false,
    progress: 0,
  });

  const [previewThumb, setPreviewThumb] = useState<string | null>(null);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [openPanel, setOpenPanel] = useState<OpenPanel>('none');
  const [isDragging, setIsDragging] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [loadError, setLoadError] = useState('');

  const openPanelRef = useRef<OpenPanel>('none');
  useEffect(() => {
    openPanelRef.current = openPanel;
  }, [openPanel]);

  const scheduleHideControls = useCallback(() => {
    setControlsVisible(true);
    if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(() => {
      if (openPanelRef.current === 'none') {
        setControlsVisible(false);
      }
    }, 3200);
  }, []);

  const updateConfig = useCallback(
    (partial: Partial<ShowConfig>) => {
      setConfig((prev) => {
        const next = { ...prev, ...partial };
        persistConfig(next);
        engineRef.current?.updateConfig(partial);
        return next;
      });
    },
    []
  );

  const updateAudio = useCallback((partial: Partial<AudioSettings>, fromUser = true) => {
    setAudioSettings((prev) => {
      const next = { ...prev, ...partial };
      engineRef.current?.updateAudio(partial, fromUser);
      return next;
    });
  }, []);

  const loadPhotoSrc = useCallback(
    (src: string, autoStart: boolean) => {
      setLoadError('');
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        setPreviewThumb(src);
        const engine = engineRef.current;
        if (!engine) return;
        engine.setPhoto(img);
        if (autoStart) {
          setStarted(true);
          engine.audio.unlock();
          scheduleHideControls();
        }
      };
      img.onerror = () => {
        setLoadError('Could not load that image. Please try another photo.');
      };
      img.src = src;
    },
    [scheduleHideControls]
  );

  const handleFile = useCallback(
    (file: File | undefined | null) => {
      if (!file || !file.type.startsWith('image/')) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          loadPhotoSrc(reader.result, started);
        }
      };
      reader.readAsDataURL(file);
    },
    [loadPhotoSrc, started]
  );

  const handleStartShow = useCallback(() => {
    setStarted(true);
    setOpenPanel('none');
    engineRef.current?.beginShow();
    scheduleHideControls();
  }, [scheduleHideControls]);

  const toggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }, []);

  const handleToggleRecord = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (status.recording) {
      engine.stopVideoRecording();
    } else {
      engine.startVideoRecording();
    }
  }, [status.recording]);

  // Boot the engine once
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const initCfg = loadInitialConfig();
    const engine = new DroneShowEngine(canvas, initCfg, (nextStatus) => {
      setStatus(nextStatus);
    });
    engineRef.current = engine;
    engine.start();
    setStatus(engine.getStatus());

    const params = new URLSearchParams(window.location.search);
    const urlPhoto = params.get('photo');
    if (urlPhoto) {
      loadPhotoSrc(urlPhoto, true);
    } else if (typeof window.PHOTO_SRC === 'string' && window.PHOTO_SRC.length > 0) {
      loadPhotoSrc(window.PHOTO_SRC, true);
    }

    const onResize = () => engine.resize();
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    window.addEventListener('resize', onResize);
    document.addEventListener('fullscreenchange', onFs);

    return () => {
      window.removeEventListener('resize', onResize);
      document.removeEventListener('fullscreenchange', onFs);
      if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
      engine.destroy();
      engineRef.current = null;
    };
  }, [loadPhotoSrc]);

  // Auto-hide controls after inactivity
  useEffect(() => {
    if (!started) return;
    scheduleHideControls();
    const onMove = () => scheduleHideControls();
    window.addEventListener('mousemove', onMove, { passive: true });
    window.addEventListener('touchstart', onMove, { passive: true });
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('touchstart', onMove);
    };
  }, [started, scheduleHideControls]);

  // Global drag-and-drop photo support
  useEffect(() => {
    let counter = 0;
    const onEnter = (e: DragEvent) => { e.preventDefault(); counter++; setIsDragging(true); };
    const onOver = (e: DragEvent) => { e.preventDefault(); };
    const onLeave = (e: DragEvent) => {
      e.preventDefault();
      counter--;
      if (counter <= 0) { counter = 0; setIsDragging(false); }
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      counter = 0;
      setIsDragging(false);
      handleFile(e.dataTransfer?.files?.[0]);
    };
    window.addEventListener('dragenter', onEnter);
    window.addEventListener('dragover', onOver);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onEnter);
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [handleFile]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === ' ' && started) {
        e.preventDefault();
        engineRef.current?.togglePlay();
        scheduleHideControls();
      } else if (key === 'u') {
        e.preventDefault();
        fileInputRef.current?.click();
      } else if (key === 'n' && started) {
        e.preventDefault();
        setOpenPanel((p) => (p === 'customize' ? 'none' : 'customize'));
        setControlsVisible(true);
      } else if (key === 'r' && started) {
        e.preventDefault();
        engineRef.current?.replay();
        scheduleHideControls();
      } else if (key === 's' && started) {
        e.preventDefault();
        engineRef.current?.saveSnapshot();
        scheduleHideControls();
      } else if (key === 'm') {
        e.preventDefault();
        updateAudio({ muted: !audioSettings.muted }, true);
        scheduleHideControls();
      } else if (key === 'f') {
        e.preventDefault();
        toggleFullscreen();
      } else if (key === 'escape') {
        setOpenPanel('none');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [audioSettings.muted, scheduleHideControls, started, toggleFullscreen, updateAudio]);

  const onCanvasClick = () => {
    if (!started) return;
    if (openPanel !== 'none') {
      setOpenPanel('none');
      return;
    }
    engineRef.current?.audio.unlock();
    engineRef.current?.jumpToReveal();
    scheduleHideControls();
  };

  const activeLabel =
    FORMATION_OPTIONS.find((o) => o.id === status.activeFormation)?.label || 'Globe';

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#010207]">
      <canvas
        ref={canvasRef}
        onClick={onCanvasClick}
        className="block h-full w-full cursor-pointer"
      />

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          handleFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {/* Subtle brand signature during active show (fades cleanly with controls) */}
      {started && (
        <div
          className={`credit-fade pointer-events-none fixed left-5 top-4 z-20 flex items-center gap-2 text-[12px] tracking-[0.06em] text-white/65 ${
            controlsVisible || openPanel !== 'none' ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <span className="font-medium text-[#e8c68a]/90">Ultra Drone Experience</span>
          <span aria-hidden="true" className="text-white/30">·</span>
          <span>{activeLabel}</span>
          <span aria-hidden="true" className="hidden text-white/30 sm:inline">·</span>
          <span className="hidden text-white/50 sm:inline">Created by Abhishek Joshi</span>
        </div>
      )}

      {/* Welcome Screen */}
      {!started && (
        <div className="fixed inset-0 z-20 flex items-center justify-center overflow-y-auto p-5">
          <div className="glass-panel w-full max-w-[480px] rounded-3xl p-7 text-center sm:p-9">
            <div className="text-[11px] font-semibold tracking-[0.22em] text-[#e8c68a]">
              ULTRA DRONE EXPERIENCE
            </div>
            <h1 className="mt-2.5 text-[28px] font-semibold leading-tight tracking-tight text-white [text-wrap:balance] sm:text-[32px]">
              Drone Show Portrait
            </h1>
            <p className="mt-2 text-[14px] leading-relaxed text-slate-300">
              Cinematic night-time drone show with 3D formations, fireworks, and synthesized orchestral sound.
            </p>

            {/* Upload photo row */}
            <div className="mt-6 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2.5 rounded-full border border-white/15 bg-white/8 px-5 py-2.5 text-[14px] font-medium text-white transition-colors hover:border-[#e8c68a]/50 hover:bg-white/14"
              >
                {previewThumb ? (
                  <>
                    <img
                      src={previewThumb}
                      alt="Selected portrait preview"
                      referrerPolicy="no-referrer"
                      className="h-6 w-6 rounded-full object-cover"
                    />
                    <span>Change photo</span>
                  </>
                ) : (
                  <>
                    <ImagePlus className="h-4 w-4 text-[#e8c68a]" />
                    <span>Upload photo</span>
                  </>
                )}
              </button>
            </div>

            {/* Name & custom message inputs */}
            <div className="mt-4 space-y-3">
              <input
                type="text"
                value={config.name}
                maxLength={24}
                placeholder="Your name (optional)"
                aria-label="Your name"
                onChange={(e) => updateConfig({ name: e.target.value.slice(0, 24) })}
                className="w-full rounded-xl border border-white/12 bg-white/7 px-4 py-2.5 text-[14px] text-white placeholder-slate-400 outline-none transition-colors focus:border-[#e8c68a]/55 focus:bg-white/11"
              />
              <input
                type="text"
                value={config.message}
                maxLength={30}
                placeholder="Custom message (optional)"
                aria-label="Custom message"
                onChange={(e) => updateConfig({ message: e.target.value.slice(0, 30) })}
                className="w-full rounded-xl border border-white/12 bg-white/7 px-4 py-2.5 text-[14px] text-white placeholder-slate-400 outline-none transition-colors focus:border-[#e8c68a]/55 focus:bg-white/11"
              />
              <div className="flex flex-wrap items-center justify-center gap-1.5 pt-0.5">
                {MESSAGE_PRESETS.map((msg) => (
                  <button
                    key={msg}
                    type="button"
                    onClick={() => updateConfig({ message: msg })}
                    className={`rounded-full px-3 py-1 text-[12px] transition-colors ${
                      config.message === msg
                        ? 'bg-[#e8c68a]/22 text-[#f6deb0]'
                        : 'bg-white/6 text-slate-300 hover:bg-white/12 hover:text-white'
                    }`}
                  >
                    {msg}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={handleStartShow}
              className="mt-6 inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full bg-[#e8c68a] px-6 py-2.5 text-[15px] font-semibold text-slate-950 transition-all duration-150 hover:bg-[#f2d6a3] active:scale-[0.98]"
            >
              <Play className="h-4 w-4 fill-current" />
              <span>Start show</span>
            </button>

            <div className="mt-4 space-y-1 text-[12px] text-slate-400">
              <p>Photos are processed locally on your device. No uploads or tracking.</p>
              <p className="text-slate-500">Created by Abhishek Joshi</p>
            </div>

            {loadError && (
              <p className="mt-3 text-[13px] text-rose-300" role="alert">
                {loadError}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Popovers floating above bottom control bar */}
      {started && openPanel === 'formations' && (
        <div
          className="glass-panel fixed bottom-[76px] left-1/2 z-40 w-[min(92vw,360px)] -translate-x-1/2 rounded-2xl p-4"
          role="dialog"
          aria-label="Formations"
        >
          <div className="mb-3 flex items-center justify-between">
            <span className="text-[13px] font-semibold text-[#e8c68a]">Formations</span>
            <button
              type="button"
              onClick={() => setOpenPanel('none')}
              className="rounded-full p-1 text-slate-400 hover:bg-white/10 hover:text-white"
              aria-label="Close formations"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {FORMATION_OPTIONS.map((opt) => {
              const active = status.mode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    engineRef.current?.setFormationMode(opt.id);
                    scheduleHideControls();
                  }}
                  className={`rounded-xl px-2 py-2 text-[12px] font-medium transition-colors whitespace-nowrap truncate ${
                    active
                      ? 'bg-[#e8c68a] text-slate-950'
                      : 'bg-white/6 text-slate-200 hover:bg-white/14'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {started && openPanel === 'customize' && (
        <div
          className="glass-panel fixed bottom-[76px] left-1/2 z-40 max-h-[72vh] w-[min(94vw,420px)] -translate-x-1/2 overflow-y-auto rounded-2xl p-5"
          role="dialog"
          aria-label="Customize show"
        >
          <div className="mb-3.5 flex items-center justify-between">
            <span className="text-[13px] font-semibold text-[#e8c68a]">Customize Show</span>
            <button
              type="button"
              onClick={() => setOpenPanel('none')}
              className="rounded-full p-1 text-slate-400 hover:bg-white/10 hover:text-white"
              aria-label="Close customization"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="space-y-4 text-[13px]">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-[12px] text-slate-400">Display name</span>
                <input
                  type="text"
                  value={config.name}
                  maxLength={24}
                  placeholder="Optional"
                  onChange={(e) => updateConfig({ name: e.target.value.slice(0, 24) })}
                  className="w-full rounded-lg border border-white/12 bg-white/7 px-3 py-2 text-white placeholder-slate-500 outline-none focus:border-[#e8c68a]/50"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[12px] text-slate-400">Message</span>
                <input
                  type="text"
                  value={config.message}
                  maxLength={30}
                  placeholder="Optional"
                  onChange={(e) => updateConfig({ message: e.target.value.slice(0, 30) })}
                  className="w-full rounded-lg border border-white/12 bg-white/7 px-3 py-2 text-white placeholder-slate-500 outline-none focus:border-[#e8c68a]/50"
                />
              </label>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {MESSAGE_PRESETS.map((msg) => (
                <button
                  key={msg}
                  type="button"
                  onClick={() => updateConfig({ message: msg })}
                  className={`rounded-full px-2.5 py-1 text-[11px] transition-colors ${
                    config.message === msg
                      ? 'bg-[#e8c68a]/25 text-[#f6deb0]'
                      : 'bg-white/6 text-slate-300 hover:bg-white/12'
                  }`}
                >
                  {msg}
                </button>
              ))}
            </div>

            <div>
              <span className="mb-1.5 block text-[12px] text-slate-400">Drone colors</span>
              <div className="flex flex-wrap gap-1.5">
                {DRONE_PALETTES.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => updateConfig({ dronePalette: p.id })}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] transition-colors ${
                      config.dronePalette === p.id
                        ? 'bg-[#e8c68a] font-medium text-slate-950'
                        : 'bg-white/7 text-slate-200 hover:bg-white/14'
                    }`}
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: p.swatch }}
                    />
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="mb-1.5 block text-[12px] text-slate-400">Fireworks palette</span>
              <div className="flex flex-wrap gap-1.5">
                {FIREWORK_PALETTES.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => updateConfig({ fireworkPalette: p.id })}
                    className={`rounded-full px-3 py-1.5 text-[12px] transition-colors ${
                      config.fireworkPalette === p.id
                        ? 'bg-[#e8c68a] font-medium text-slate-950'
                        : 'bg-white/7 text-slate-200 hover:bg-white/14'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="mb-1.5 block text-[12px] text-slate-400">Night atmosphere</span>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                {ATMOSPHERES.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => updateConfig({ atmosphere: a.id })}
                    className={`rounded-lg px-2 py-1.5 text-[12px] transition-colors whitespace-nowrap ${
                      config.atmosphere === a.id
                        ? 'bg-[#e8c68a] font-medium text-slate-950'
                        : 'bg-white/7 text-slate-200 hover:bg-white/14'
                    }`}
                  >
                    {a.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 pt-1">
              <label className="block">
                <span className="mb-1.5 flex justify-between text-[12px] text-slate-400">
                  <span>Speed</span>
                  <span className="tabular-nums text-slate-200">{config.speed.toFixed(1)}×</span>
                </span>
                <input
                  type="range"
                  min="0.5"
                  max="2"
                  step="0.1"
                  value={config.speed}
                  onChange={(e) => updateConfig({ speed: parseFloat(e.target.value) })}
                  className="gold-slider"
                />
              </label>

              <div>
                <span className="mb-1.5 block text-[12px] text-slate-400">Drone density</span>
                <div className="flex gap-1">
                  {(['auto', 'balanced', 'high'] as DensityMode[]).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => updateConfig({ density: d })}
                      className={`flex-1 rounded-md py-1 text-[11px] capitalize transition-colors ${
                        config.density === d
                          ? 'bg-[#e8c68a] font-medium text-slate-950'
                          : 'bg-white/7 text-slate-200 hover:bg-white/14'
                      }`}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {started && openPanel === 'audio' && (
        <div
          className="glass-panel fixed bottom-[76px] left-1/2 z-40 w-[min(92vw,340px)] -translate-x-1/2 rounded-2xl p-5"
          role="dialog"
          aria-label="Sound mixer"
        >
          <div className="mb-3.5 flex items-center justify-between">
            <span className="text-[13px] font-semibold text-[#e8c68a]">Audio & Music</span>
            <button
              type="button"
              onClick={() => setOpenPanel('none')}
              className="rounded-full p-1 text-slate-400 hover:bg-white/10 hover:text-white"
              aria-label="Close audio mixer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="space-y-3.5 text-[12px]">
            <button
              type="button"
              onClick={() => updateAudio({ muted: !audioSettings.muted }, true)}
              className={`flex w-full items-center justify-center gap-2 rounded-full py-2 text-[13px] font-medium transition-colors ${
                audioSettings.muted
                  ? 'bg-white/10 text-slate-200 hover:bg-white/16'
                  : 'bg-[#e8c68a] text-slate-950'
              }`}
            >
              {audioSettings.muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              <span>{audioSettings.muted ? 'Sound muted — click to enable' : 'Sound active'}</span>
            </button>

            <div>
              <span className="mb-1.5 block text-slate-400">Music mood</span>
              <div className="grid grid-cols-4 gap-1">
                {MUSIC_PRESETS.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => updateAudio({ musicPreset: m.id, muted: m.id === 'off' ? audioSettings.muted : false }, true)}
                    className={`rounded-lg py-1.5 text-[11px] font-medium transition-colors ${
                      audioSettings.musicPreset === m.id
                        ? 'bg-[#e8c68a] text-slate-950'
                        : 'bg-white/7 text-slate-200 hover:bg-white/14'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {([
              ['master', 'Master volume'],
              ['music', 'Music'],
              ['fireworks', 'Fireworks'],
              ['sfx', 'Drone effects'],
            ] as const).map(([key, label]) => (
              <label key={key} className="block">
                <span className="mb-1 flex justify-between text-slate-300">
                  <span>{label}</span>
                  <span className="tabular-nums text-slate-400">
                    {Math.round(audioSettings[key] * 100)}%
                  </span>
                </span>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.02"
                  value={audioSettings[key]}
                  onChange={(e) => updateAudio({ [key]: parseFloat(e.target.value) }, true)}
                  className="gold-slider"
                />
              </label>
            ))}
          </div>
        </div>
      )}

      {/* Minimal Auto-Hiding Bottom Control Bar */}
      {started && (
        <div
          className={`drone-bar${controlsVisible || openPanel !== 'none' || status.recording ? '' : ' is-hidden'}`}
          role="toolbar"
          aria-label="Drone show controls"
        >
          <button
            type="button"
            className="bar-btn"
            title={status.playing ? 'Pause (Space)' : 'Play (Space)'}
            aria-label={status.playing ? 'Pause show' : 'Play show'}
            onClick={() => {
              engineRef.current?.togglePlay();
              scheduleHideControls();
            }}
          >
            {status.playing ? <Pause className="h-[18px] w-[18px]" /> : <Play className="h-[18px] w-[18px] translate-x-[1px]" />}
          </button>

          <button
            type="button"
            className="bar-btn"
            title="Replay (R)"
            aria-label="Replay show"
            onClick={() => {
              engineRef.current?.replay();
              scheduleHideControls();
            }}
          >
            <RotateCcw className="h-[17px] w-[17px]" />
          </button>

          <button
            type="button"
            className={`bar-btn${openPanel === 'formations' ? ' is-active' : ''}`}
            title="Formations"
            aria-label="Choose formation"
            onClick={() => setOpenPanel((p) => (p === 'formations' ? 'none' : 'formations'))}
          >
            <Sparkles className="h-[18px] w-[18px]" />
          </button>

          <button
            type="button"
            className="bar-btn"
            title="Upload photo (U)"
            aria-label="Upload photo"
            onClick={() => fileInputRef.current?.click()}
          >
            <ImagePlus className="h-[18px] w-[18px]" />
          </button>

          <button
            type="button"
            className={`bar-btn${openPanel === 'customize' ? ' is-active' : ''}`}
            title="Customize name, colors & sky (N)"
            aria-label="Customize show"
            onClick={() => setOpenPanel((p) => (p === 'customize' ? 'none' : 'customize'))}
          >
            <SlidersHorizontal className="h-[18px] w-[18px]" />
          </button>

          <button
            type="button"
            className={`bar-btn${openPanel === 'audio' ? ' is-active' : ''}`}
            title="Sound & music mixer (M)"
            aria-label="Audio controls"
            onClick={() => setOpenPanel((p) => (p === 'audio' ? 'none' : 'audio'))}
          >
            {audioSettings.muted ? (
              <VolumeX className="h-[18px] w-[18px]" />
            ) : (
              <Volume2 className="h-[18px] w-[18px]" />
            )}
          </button>

          <button
            type="button"
            className="bar-btn"
            title="Save PNG (S)"
            aria-label="Save high-resolution PNG"
            onClick={() => {
              engineRef.current?.saveSnapshot();
              scheduleHideControls();
            }}
          >
            <Download className="h-[18px] w-[18px]" />
          </button>

          {status.videoSupported && (
            <button
              type="button"
              className={`bar-btn${status.recording ? ' is-recording' : ''}`}
              title={status.recording ? 'Stop & save video' : 'Record video'}
              aria-label={status.recording ? 'Stop recording video' : 'Record video'}
              onClick={handleToggleRecord}
            >
              {status.recording ? (
                <Square className="h-3.5 w-3.5 fill-current" />
              ) : (
                <Video className="h-[18px] w-[18px]" />
              )}
            </button>
          )}

          <button
            type="button"
            className="bar-btn"
            title={isFullscreen ? 'Exit fullscreen (F)' : 'Fullscreen (F)'}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            onClick={toggleFullscreen}
          >
            {isFullscreen ? (
              <Minimize2 className="h-[17px] w-[17px]" />
            ) : (
              <Maximize2 className="h-[17px] w-[17px]" />
            )}
          </button>
        </div>
      )}

      {/* Drag-and-drop overlay */}
      {isDragging && (
        <div className="drop-overlay">
          <span className="text-[20px] font-medium text-[#f5d8a2]">
            Drop your photo to launch the drone show
          </span>
        </div>
      )}
    </div>
  );
}
