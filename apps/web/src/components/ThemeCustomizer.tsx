import React, { useState } from 'react';
import { Check, Monitor, Moon, Palette, Pipette, RotateCcw, Sun, X } from 'lucide-react';
import {
  OLLY_COLOR_PRESETS,
  resolvePalettePreset,
  type ThemeMode,
} from '@/lib/theme';
import { useAuthStore } from '@/stores/authStore';

export function SplitThemeCircle({
  top,
  left,
  right,
  size = 38,
}: {
  top: string;
  left: string;
  right: string;
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      className="shrink-0 rounded-full ring-1 ring-black/10 dark:ring-white/15 shadow-xs"
      aria-hidden="true"
    >
      {/* Top half */}
      <path d="M 2 20 A 18 18 0 0 1 38 20 Z" fill={top} />
      {/* Bottom-left quadrant */}
      <path d="M 2 20 L 20 20 L 20 38 A 18 18 0 0 1 2 20 Z" fill={left} />
      {/* Bottom-right quadrant */}
      <path d="M 20 20 L 38 20 A 18 18 0 0 1 20 38 Z" fill={right} />
      <circle cx="20" cy="20" r="18" fill="none" stroke="rgba(255,255,255,0.28)" strokeWidth="1" />
    </svg>
  );
}

export function ThemeStudioPanel({ compact = false }: { compact?: boolean }) {
  const {
    theme,
    colorTheme,
    customColorHex,
    setTheme,
    setColorTheme,
    setCustomColorHex,
  } = useAuthStore();

  const activePreset = resolvePalettePreset(colorTheme, customColorHex);

  const modes: Array<{ id: ThemeMode; label: string; icon: React.ReactNode }> = [
    { id: 'light', label: 'Light', icon: <Sun className="h-3.5 w-3.5" /> },
    { id: 'dark', label: 'Dark', icon: <Moon className="h-3.5 w-3.5" /> },
    { id: 'system', label: 'Device', icon: <Monitor className="h-3.5 w-3.5" /> },
  ];

  return (
    <div className="space-y-4">
      {/* Live OllySpace Preview Strip */}
      {!compact && (
        <div
          className="rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs"
          style={{ backgroundColor: 'rgb(var(--olly-surface-tint))' }}
        >
          <div
            className="px-3.5 py-2 flex items-center justify-between text-white text-[11px] font-semibold"
            style={{ backgroundColor: activePreset.chromeDarkBg }}
          >
            <span className="flex items-center gap-2">
              <SplitThemeCircle
                top={activePreset.swatchTop}
                left={activePreset.swatchLeft}
                right={activePreset.swatchRight}
                size={16}
              />
              <span>OllySpace · {activePreset.name}</span>
            </span>
            <span className="px-2 py-0.5 rounded-full bg-brand-600 text-white text-[10px]">
              Active Theme
            </span>
          </div>
          <div className="p-3 flex items-center justify-between gap-3 bg-white/85 dark:bg-slate-900/90">
            <div className="flex items-center gap-2 min-w-0">
              <span className="px-2.5 py-1 rounded-lg bg-brand-50 dark:bg-brand-900/40 text-brand-700 dark:text-brand-300 text-xs font-semibold">
                # general
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {activePreset.subtitle}
              </span>
            </div>
            <span className="px-3 py-1 rounded-lg bg-brand-600 text-white text-xs font-semibold shrink-0">
              Launch
            </span>
          </div>
        </div>
      )}

      {/* Segmented Light / Dark / Device Switcher */}
      <div
        role="group"
        aria-label="Theme mode"
        className="grid grid-cols-3 gap-1 p-1 rounded-full bg-slate-100 dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700"
      >
        {modes.map((m) => {
          const active = theme === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => setTheme(m.id)}
              className={`h-8 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                active
                  ? 'bg-brand-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {active ? <Check className="h-3.5 w-3.5" /> : m.icon}
              <span>{m.label}</span>
            </button>
          );
        })}
      </div>

      {/* Curated Color Swatches + Custom Color Picker */}
      <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
        {OLLY_COLOR_PRESETS.map((preset) => {
          const selected = colorTheme === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => setColorTheme(preset.id)}
              aria-label={`Apply ${preset.name} color theme`}
              aria-pressed={selected}
              className={`group relative rounded-2xl p-2.5 flex flex-col items-center gap-1.5 border transition-all cursor-pointer ${
                selected
                  ? 'border-brand-600 bg-brand-50/70 dark:bg-brand-900/30 ring-2 ring-brand-500/30'
                  : 'border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70 hover:border-brand-300'
              }`}
            >
              {selected && (
                <span className="absolute top-1.5 right-1.5 h-4 w-4 rounded-full bg-brand-600 text-white flex items-center justify-center shadow-xs">
                  <Check className="h-2.5 w-2.5" />
                </span>
              )}
              <SplitThemeCircle
                top={preset.swatchTop}
                left={preset.swatchLeft}
                right={preset.swatchRight}
                size={40}
              />
              <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 truncate w-full text-center">
                {preset.name}
              </span>
            </button>
          );
        })}

        {/* Custom Color Picker Tile */}
        <label
          aria-label="Pick custom accent color"
          className={`relative rounded-2xl p-2.5 flex flex-col items-center gap-1.5 border transition-all cursor-pointer ${
            colorTheme === 'custom'
              ? 'border-brand-600 bg-brand-50/70 dark:bg-brand-900/30 ring-2 ring-brand-500/30'
              : 'border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70 hover:border-brand-300'
          }`}
        >
          {colorTheme === 'custom' && (
            <span className="absolute top-1.5 right-1.5 h-4 w-4 rounded-full bg-brand-600 text-white flex items-center justify-center shadow-xs">
              <Check className="h-2.5 w-2.5" />
            </span>
          )}
          <span
            className="h-10 w-10 rounded-full flex items-center justify-center shadow-xs ring-1 ring-black/10"
            style={{
              backgroundColor: colorTheme === 'custom' ? customColorHex : '#a8db8f',
              color: colorTheme === 'custom' ? '#ffffff' : '#14532d',
            }}
          >
            <Pipette className="h-4 w-4" />
          </span>
          <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 truncate w-full text-center">
            {colorTheme === 'custom' ? customColorHex.toUpperCase() : 'Custom'}
          </span>
          <input
            type="color"
            value={customColorHex}
            onChange={(e) => setCustomColorHex(e.target.value)}
            className="sr-only"
          />
        </label>
      </div>

      {/* Footer Info + Quick Reset */}
      <div className="flex items-center justify-between pt-1 text-[11px] text-slate-500 dark:text-slate-400">
        <span>Applies across workspace, buttons &amp; channels</span>
        {(colorTheme !== 'indigo-aurora' || theme !== 'light') && (
          <button
            type="button"
            onClick={() => {
              setTheme('light');
              setColorTheme('indigo-aurora');
            }}
            className="inline-flex items-center gap-1 font-semibold text-brand-600 hover:underline cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" /> Reset
          </button>
        )}
      </div>
    </div>
  );
}

export function ThemeMenuButton({ variant = 'nav' }: { variant?: 'nav' | 'chrome' }) {
  const [open, setOpen] = useState(false);
  const { colorTheme, customColorHex } = useAuthStore();
  const activePreset = resolvePalettePreset(colorTheme, customColorHex);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Customize color theme"
        title="Customize OllySpace theme & colors"
        className={
          variant === 'chrome'
            ? 'inline-flex items-center gap-1.5 px-2 h-7 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[11px] font-medium border border-white/10 transition cursor-pointer'
            : 'inline-flex items-center gap-1.5 px-2.5 h-8 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-brand-400 text-xs font-medium text-slate-700 dark:text-slate-200 transition cursor-pointer'
        }
      >
        <SplitThemeCircle
          top={activePreset.swatchTop}
          left={activePreset.swatchLeft}
          right={activePreset.swatchRight}
          size={16}
        />
        <span className="hidden sm:inline">{variant === 'chrome' ? 'Theme' : activePreset.name}</span>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4"
          onClick={() => setOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="h-8 w-8 rounded-xl bg-brand-50 dark:bg-brand-900/40 text-brand-600 flex items-center justify-center">
                  <Palette className="h-4 w-4" />
                </span>
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    OllySpace Theme Studio
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Pick your mode and brand color palette
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close theme studio"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5">
              <ThemeStudioPanel />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
