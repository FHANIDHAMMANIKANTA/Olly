export type ThemeMode = 'light' | 'dark' | 'system';

export interface ColorPalettePreset {
  id: string;
  name: string;
  subtitle: string;
  primaryHex: string;
  swatchTop: string;
  swatchLeft: string;
  swatchRight: string;
  chromeDarkBg: string;
  chromeBorder: string;
}

export const OLLY_COLOR_PRESETS: ColorPalettePreset[] = [
  {
    id: 'indigo-aurora',
    name: 'Indigo Aurora',
    subtitle: 'Signature OllySpace',
    primaryHex: '#4f46e5',
    swatchTop: '#c7d2fe',
    swatchLeft: '#4f46e5',
    swatchRight: '#818cf8',
    chromeDarkBg: '#0f172a',
    chromeBorder: '#1e293b',
  },
  {
    id: 'crimson-rose',
    name: 'Crimson Rose',
    subtitle: 'Warm Berry',
    primaryHex: '#be185d',
    swatchTop: '#fbcfe8',
    swatchLeft: '#9d174d',
    swatchRight: '#f472b6',
    chromeDarkBg: '#27111b',
    chromeBorder: '#431d2e',
  },
  {
    id: 'emerald-mint',
    name: 'Emerald Mint',
    subtitle: 'Fresh Seafoam',
    primaryHex: '#047857',
    swatchTop: '#a7f3d0',
    swatchLeft: '#065f46',
    swatchRight: '#34d399',
    chromeDarkBg: '#09221c',
    chromeBorder: '#133b31',
  },
  {
    id: 'cobalt-ocean',
    name: 'Cobalt Ocean',
    subtitle: 'Crisp Royal Blue',
    primaryHex: '#1d4ed8',
    swatchTop: '#bfdbfe',
    swatchLeft: '#1e40af',
    swatchRight: '#60a5fa',
    chromeDarkBg: '#0c1b36',
    chromeBorder: '#172e59',
  },
  {
    id: 'orchid-plum',
    name: 'Orchid Plum',
    subtitle: 'Velvet Violet',
    primaryHex: '#7e22ce',
    swatchTop: '#e9d5ff',
    swatchLeft: '#6b21a8',
    swatchRight: '#c084fc',
    chromeDarkBg: '#1f1130',
    chromeBorder: '#351f52',
  },
  {
    id: 'sunset-amber',
    name: 'Sunset Amber',
    subtitle: 'Terracotta Gold',
    primaryHex: '#b45309',
    swatchTop: '#fde68a',
    swatchLeft: '#92400e',
    swatchRight: '#f59e0b',
    chromeDarkBg: '#271809',
    chromeBorder: '#452b12',
  },
  {
    id: 'teal-glacier',
    name: 'Glacier Teal',
    subtitle: 'Mineral Cyan',
    primaryHex: '#0f766e',
    swatchTop: '#99f6e4',
    swatchLeft: '#115e59',
    swatchRight: '#2dd4bf',
    chromeDarkBg: '#0b2224',
    chromeBorder: '#153b3e',
  },
  {
    id: 'coral-flame',
    name: 'Coral Flame',
    subtitle: 'Vibrant Ruby',
    primaryHex: '#e11d48',
    swatchTop: '#fecdd3',
    swatchLeft: '#be123c',
    swatchRight: '#fb7185',
    chromeDarkBg: '#2b1017',
    chromeBorder: '#4c1d28',
  },
  {
    id: 'forest-sage',
    name: 'Forest Sage',
    subtitle: 'Botanical Green',
    primaryHex: '#15803d',
    swatchTop: '#bbf7d0',
    swatchLeft: '#166534',
    swatchRight: '#4ade80',
    chromeDarkBg: '#0c2114',
    chromeBorder: '#173b24',
  },
  {
    id: 'sapphire-dusk',
    name: 'Sapphire Dusk',
    subtitle: 'Electric Midnight',
    primaryHex: '#4338ca',
    swatchTop: '#ddd6fe',
    swatchLeft: '#3730a3',
    swatchRight: '#8b5cf6',
    chromeDarkBg: '#12132e',
    chromeBorder: '#212352',
  },
  {
    id: 'mocha-sand',
    name: 'Mocha Sand',
    subtitle: 'Warm Espresso',
    primaryHex: '#78553a',
    swatchTop: '#ebd5c3',
    swatchLeft: '#5c3f2a',
    swatchRight: '#b89479',
    chromeDarkBg: '#211914',
    chromeBorder: '#3b2d24',
  },
  {
    id: 'midnight-slate',
    name: 'Midnight Slate',
    subtitle: 'Minimal Graphite',
    primaryHex: '#334155',
    swatchTop: '#cbd5e1',
    swatchLeft: '#1e293b',
    swatchRight: '#64748b',
    chromeDarkBg: '#090d16',
    chromeBorder: '#1e293b',
  },
];

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return [79, 70, 229];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function mixRgb(
  a: [number, number, number],
  b: [number, number, number],
  weightB: number
): [number, number, number] {
  const wA = 1 - weightB;
  return [
    clampByte(a[0] * wA + b[0] * weightB),
    clampByte(a[1] * wA + b[1] * weightB),
    clampByte(a[2] * wA + b[2] * weightB),
  ];
}

function rgbTriplet(rgb: [number, number, number]): string {
  return `${rgb[0]} ${rgb[1]} ${rgb[2]}`;
}

export function generateBrandScale(baseHex: string): Record<string, string> {
  const base = hexToRgb(baseHex);
  const white: [number, number, number] = [255, 255, 255];
  const black: [number, number, number] = [9, 13, 24];

  return {
    50: rgbTriplet(mixRgb(base, white, 0.92)),
    100: rgbTriplet(mixRgb(base, white, 0.84)),
    200: rgbTriplet(mixRgb(base, white, 0.68)),
    300: rgbTriplet(mixRgb(base, white, 0.48)),
    400: rgbTriplet(mixRgb(base, white, 0.24)),
    500: rgbTriplet(mixRgb(base, white, 0.08)),
    600: rgbTriplet(base),
    700: rgbTriplet(mixRgb(base, black, 0.16)),
    800: rgbTriplet(mixRgb(base, black, 0.34)),
    900: rgbTriplet(mixRgb(base, black, 0.52)),
  };
}

export function resolvePalettePreset(colorThemeId: string, customHex: string): ColorPalettePreset {
  if (colorThemeId === 'custom') {
    const base = hexToRgb(customHex);
    const topRgb = mixRgb(base, [255, 255, 255], 0.72);
    const rightRgb = mixRgb(base, [255, 255, 255], 0.35);
    const chromeBg = mixRgb(base, [10, 12, 20], 0.82);
    const chromeBorder = mixRgb(base, [18, 22, 34], 0.68);
    const toHex = (c: [number, number, number]) =>
      `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
    return {
      id: 'custom',
      name: 'Custom Studio',
      subtitle: customHex.toUpperCase(),
      primaryHex: customHex,
      swatchTop: toHex(topRgb),
      swatchLeft: customHex,
      swatchRight: toHex(rightRgb),
      chromeDarkBg: toHex(chromeBg),
      chromeBorder: toHex(chromeBorder),
    };
  }
  return OLLY_COLOR_PRESETS.find((p) => p.id === colorThemeId) || OLLY_COLOR_PRESETS[0];
}

export function applyOllyTheme(
  themeMode: ThemeMode,
  colorThemeId = 'indigo-aurora',
  customHex = '#4f46e5'
) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const prefersDark =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  const isDark = themeMode === 'dark' || (themeMode === 'system' && prefersDark);
  root.classList.toggle('dark', isDark);

  const preset = resolvePalettePreset(colorThemeId, customHex);
  const scale = generateBrandScale(preset.primaryHex);
  for (const [step, value] of Object.entries(scale)) {
    root.style.setProperty(`--olly-brand-${step}`, value);
  }
  root.style.setProperty('--olly-chrome-bg', rgbTriplet(hexToRgb(preset.chromeDarkBg)));
  root.style.setProperty('--olly-chrome-border', rgbTriplet(hexToRgb(preset.chromeBorder)));
  root.style.setProperty(
    '--olly-surface-tint',
    isDark
      ? rgbTriplet(mixRgb(hexToRgb(preset.primaryHex), [15, 20, 30], 0.86))
      : rgbTriplet(mixRgb(hexToRgb(preset.primaryHex), [255, 255, 255], 0.94))
  );

  if (typeof localStorage !== 'undefined') {
    localStorage.setItem('olly_theme', themeMode);
    localStorage.setItem('olly_color_theme', colorThemeId);
    localStorage.setItem('olly_custom_hex', customHex);
  }
}
