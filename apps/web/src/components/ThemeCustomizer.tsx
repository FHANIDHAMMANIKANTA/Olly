import React, { useState } from 'react';
import { Check, Monitor, Moon, Palette, Pipette, RotateCcw, Sun, X } from 'lucide-react';
import {
  OLLY_COLOR_PRESETS,
  resolveDualTheme,
  type ThemeMode,
} from '@/lib/theme';
import { useAuthStore } from '@/stores/authStore';

export function DualToneBadge({
  leftHex,
  rightHex,
  size = 18,
}: {
  leftHex: string;
  rightHex: string;
  size?: number;
}) {
  return (
    <span
      style={{ width: size * 1.45, height: size }}
      className="inline-flex rounded-full overflow-hidden ring-1 ring-black/15 dark:ring-white/20 shrink-0 shadow-xs"
      aria-hidden="true"
    >
      <span className="w-1/2 h-full" style={{ backgroundColor: leftHex }} />
      <span className="w-1/2 h-full" style={{ backgroundColor: rightHex }} />
    </span>
  );
}

function DualWorkspaceMiniTile({
  leftHex,
  rightHex,
}: {
  leftHex: string;
  rightHex: string;
}) {
  return (
    <div
      className="w-full h-11 rounded-xl overflow-hidden flex border border-black/10 dark:border-white/10 shadow-xs"
      aria-hidden="true"
    >
      {/* Left Sidebar Color Preview */}
      <div
        className="w-[38%] h-full p-1.5 flex flex-col justify-between"
        style={{ backgroundColor: leftHex }}
      >
        <div className="h-1.5 w-5 rounded-full bg-white/75" />
        <div className="space-y-1">
          <div className="h-1.5 w-full rounded-full bg-white/40" />
          <div className="h-1.5 w-4/5 rounded-full bg-white/25" />
        </div>
      </div>
      {/* Right Content Area Color Preview */}
      <div
        className="flex-1 h-full p-1.5 flex flex-col justify-between"
        style={{ backgroundColor: rightHex }}
      >
        <div className="flex items-center justify-between">
          <div className="h-1.5 w-7 rounded-full bg-slate-900/20" />
          <div
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: leftHex }}
          />
        </div>
        <div className="space-y-1">
          <div className="h-1.5 w-full rounded-full bg-slate-900/15" />
          <div className="h-1.5 w-3/4 rounded-full bg-slate-900/10" />
        </div>
      </div>
    </div>
  );
}

export function ThemeStudioPanel({ compact = false }: { compact?: boolean }) {
  const {
    theme,
    colorTheme,
    customLeftHex,
    customRightHex,
    setTheme,
    setColorTheme,
    setCustomColors,
  } = useAuthStore();

  const activePreset = resolveDualTheme(colorTheme, customLeftHex, customRightHex);

  const modes: Array<{ id: ThemeMode; label: string; icon: React.ReactNode }> = [
    { id: 'light', label: 'Light', icon: <Sun className="h-3.5 w-3.5" /> },
    { id: 'dark', label: 'Dark', icon: <Moon className="h-3.5 w-3.5" /> },
    { id: 'system', label: 'Device', icon: <Monitor className="h-3.5 w-3.5" /> },
  ];

  return (
    <div className="space-y-4">
      {/* Live Left + Right Workspace Preview */}
      {!compact && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs flex h-20">
          <div
            className="w-[38%] p-3 flex flex-col justify-between transition-colors"
            style={{
              backgroundColor: 'rgb(var(--olly-left-bg))',
              color: 'rgb(var(--olly-left-text))',
            }}
          >
            <div className="text-[11px] font-bold truncate">OllySpace</div>
            <div className="space-y-1">
              <div className="px-2 py-0.5 rounded bg-white/20 text-[10px] font-semibold truncate">
                # general
              </div>
              <div className="text-[10px] opacity-75 truncate">Left Sidebar</div>
            </div>
          </div>

          <div
            className="flex-1 p-3 flex flex-col justify-between transition-colors"
            style={{
              backgroundColor: 'rgb(var(--olly-right-bg))',
              color: 'rgb(var(--olly-right-text))',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold truncate">{activePreset.name}</span>
              <span className="px-2 py-0.5 rounded-full bg-brand-600 text-white text-[10px] font-semibold shrink-0">
                Active
              </span>
            </div>
            <div className="flex items-center justify-between text-[11px] opacity-80">
              <span>Right Workspace Area</span>
              <span className="font-mono text-[10px]">{activePreset.subtitle}</span>
            </div>
          </div>
        </div>
      )}

      {/* Light / Dark / Device Segmented Control */}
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

      {/* 12 Unique Dual-Tone Left + Right Themes */}
      <div>
        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
          12 Dual-Tone Themes (Left + Right)
        </div>
        <div className="grid grid-cols-3 gap-2.5">
          {OLLY_COLOR_PRESETS.map((preset) => {
            const selected = colorTheme === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => setColorTheme(preset.id)}
                aria-label={`Apply ${preset.name} color theme`}
                aria-pressed={selected}
                className={`relative rounded-2xl p-2 flex flex-col items-start gap-1.5 border transition-all cursor-pointer text-left ${
                  selected
                    ? 'border-brand-600 bg-brand-50/70 dark:bg-brand-900/30 ring-2 ring-brand-500/25'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-brand-300'
                }`}
              >
                {selected && (
                  <span className="absolute -top-1.5 -right-1.5 h-5 w-5 rounded-full bg-brand-600 text-white flex items-center justify-center shadow-sm ring-2 ring-white dark:ring-slate-900">
                    <Check className="h-3 w-3" />
                  </span>
                )}
                <DualWorkspaceMiniTile leftHex={preset.leftHex} rightHex={preset.rightHex} />
                <div className="w-full">
                  <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-100 truncate">
                    {preset.name}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Custom Dual Color Picker: Left Side & Right Side */}
      <div
        className={`rounded-2xl p-3 border transition-all space-y-2.5 ${
          colorTheme === 'custom'
            ? 'border-brand-600 bg-brand-50/50 dark:bg-brand-900/20 ring-2 ring-brand-500/20'
            : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70'
        }`}
      >
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
            <Pipette className="h-3.5 w-3.5 text-brand-600" />
            Custom Dual Colors
          </span>
          {colorTheme === 'custom' && (
            <span className="px-2 py-0.5 rounded-full bg-brand-600 text-white text-[10px] font-semibold">
              Custom Active
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 cursor-pointer hover:border-brand-400">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                Left Side
              </div>
              <div className="text-[10px] font-mono text-slate-400 uppercase">
                {customLeftHex}
              </div>
            </div>
            <input
              type="color"
              aria-label="Custom left side color"
              value={customLeftHex}
              onChange={(e) => setCustomColors(e.target.value, customRightHex)}
              className="h-7 w-7 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer bg-transparent p-0"
            />
          </label>

          <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 cursor-pointer hover:border-brand-400">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                Right Side
              </div>
              <div className="text-[10px] font-mono text-slate-400 uppercase">
                {customRightHex}
              </div>
            </div>
            <input
              type="color"
              aria-label="Custom right side color"
              value={customRightHex}
              onChange={(e) => setCustomColors(customLeftHex, e.target.value)}
              className="h-7 w-7 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer bg-transparent p-0"
            />
          </label>
        </div>
      </div>

      {/* Footer Info + Quick Reset */}
      <div className="flex items-center justify-between pt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
        <span>Colors apply to both Left Sidebar &amp; Right Area</span>
        {(colorTheme !== 'indigo-mist' || theme !== 'light') && (
          <button
            type="button"
            onClick={() => {
              setTheme('light');
              setColorTheme('indigo-mist');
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
  const { colorTheme, customLeftHex, customRightHex } = useAuthStore();
  const activePreset = resolveDualTheme(colorTheme, customLeftHex, customRightHex);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Customize color theme"
        title="Customize OllySpace left & right colors"
        style={
          variant === 'chrome'
            ? {
                color: 'rgb(var(--olly-left-text))',
                backgroundColor: 'rgb(var(--olly-left-surface))',
                borderColor: 'rgb(var(--olly-left-border))',
              }
            : undefined
        }
        className={
          variant === 'chrome'
            ? 'inline-flex items-center gap-1.5 px-2 h-7 rounded-lg text-[11px] font-medium border hover:opacity-90 transition cursor-pointer'
            : 'inline-flex items-center gap-1.5 px-2.5 h-8 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-brand-400 text-xs font-medium text-slate-700 dark:text-slate-200 transition cursor-pointer'
        }
      >
        <DualToneBadge leftHex={activePreset.leftHex} rightHex={activePreset.rightHex} size={14} />
        <span className="hidden sm:inline">
          {variant === 'chrome' ? 'Theme' : activePreset.name}
        </span>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4"
          onClick={() => setOpen(false)}
        >
          <div
            className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between sticky top-0 bg-white dark:bg-slate-900 z-10">
              <div className="flex items-center gap-2">
                <span className="h-8 w-8 rounded-xl bg-brand-50 dark:bg-brand-900/40 text-brand-600 flex items-center justify-center">
                  <Palette className="h-4 w-4" />
                </span>
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    OllySpace Theme Studio
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Left sidebar + Right workspace dual color themes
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
