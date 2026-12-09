export type ThemeMode = 'light' | 'dark' | 'system';

export interface DualColorPreset {
  id: string;
  name: string;
  subtitle: string;
  leftHex: string;
  rightHex: string;
  accentHex?: string;
}

export const OLLY_DEFAULT_RESET_PRESET: DualColorPreset = {
  id: 'default',
  name: 'Black & White',
  subtitle: '#000000 · #FFFFFF',
  leftHex: '#000000',
  rightHex: '#ffffff',
  accentHex: '#4f46e5',
};

export const OLLY_COLOR_PRESETS: DualColorPreset[] = [
  {
    id: 'indigo-mist',
    name: 'Indigo & Cloud',
    subtitle: 'Soft Periwinkle',
    leftHex: '#e0e7ff',
    rightHex: '#f8faff',
    accentHex: '#4f46e5',
  },
  {
    id: 'rose-petal',
    name: 'Rose & Petal',
    subtitle: 'Soft Blush Pink',
    leftHex: '#fce7f3',
    rightHex: '#fff9fc',
    accentHex: '#db2777',
  },
  {
    id: 'mint-snow',
    name: 'Mint & Snow',
    subtitle: 'Fresh Seafoam',
    leftHex: '#d1fae5',
    rightHex: '#f6fef9',
    accentHex: '#059669',
  },
  {
    id: 'sky-ice',
    name: 'Sky & Ice',
    subtitle: 'Breezy Azure',
    leftHex: '#dbeafe',
    rightHex: '#f7faff',
    accentHex: '#2563eb',
  },
  {
    id: 'lavender-silk',
    name: 'Lavender & Silk',
    subtitle: 'Light Lilac',
    leftHex: '#ede9fe',
    rightHex: '#fbf9ff',
    accentHex: '#7c3aed',
  },
  {
    id: 'apricot-cream',
    name: 'Apricot & Cream',
    subtitle: 'Sunny Peach',
    leftHex: '#ffedd5',
    rightHex: '#fffbf5',
    accentHex: '#ea580c',
  },
  {
    id: 'aqua-glacier',
    name: 'Aqua & Glacier',
    subtitle: 'Cool Teal Mist',
    leftHex: '#ccfbf1',
    rightHex: '#f5fefd',
    accentHex: '#0d9488',
  },
  {
    id: 'coral-blush',
    name: 'Coral & Blush',
    subtitle: 'Soft Flamingo',
    leftHex: '#ffe4e6',
    rightHex: '#fff9fa',
    accentHex: '#e11d48',
  },
  {
    id: 'sage-ivory',
    name: 'Sage & Ivory',
    subtitle: 'Botanical Light',
    leftHex: '#dcfce7',
    rightHex: '#f8fdf9',
    accentHex: '#16a34a',
  },
  {
    id: 'butter-vanilla',
    name: 'Butter & Vanilla',
    subtitle: 'Soft Lemon Gold',
    leftHex: '#fef3c7',
    rightHex: '#fffdf5',
    accentHex: '#d97706',
  },
  {
    id: 'orchid-pearl',
    name: 'Orchid & Pearl',
    subtitle: 'Pastel Magenta',
    leftHex: '#fae8ff',
    rightHex: '#fefaff',
    accentHex: '#c026d3',
  },
  {
    id: 'silver-white',
    name: 'Silver & White',
    subtitle: 'Minimal Mist',
    leftHex: '#e2e8f0',
    rightHex: '#ffffff',
    accentHex: '#475569',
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

export function relativeLuminance(rgb: [number, number, number]): number {
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(rgb[0]) + 0.7152 * toLinear(rgb[1]) + 0.0722 * toLinear(rgb[2]);
}

export function generateBrandScale(baseHex: string): Record<string, string> {
  const raw = hexToRgb(baseHex);
  const base =
    relativeLuminance(raw) > 0.55 ? mixRgb(raw, [30, 41, 59], 0.48) : raw;
  const white: [number, number, number] = [255, 255, 255];
  const black: [number, number, number] = [9, 13, 24];

  return {
    50: rgbTriplet(mixRgb(base, white, 0.92)),
    100: rgbTriplet(mixRgb(base, white, 0.84)),
    200: rgbTriplet(mixRgb(base, white, 0.68)),
    300: rgbTriplet(mixRgb(base, white, 0.48)),
    400: rgbTriplet(mixRgb(base, white, 0.24)),
    500: rgbTriplet(mixRgb(base, white, 0.1)),
    600: rgbTriplet(base),
    700: rgbTriplet(mixRgb(base, black, 0.16)),
    800: rgbTriplet(mixRgb(base, black, 0.34)),
    900: rgbTriplet(mixRgb(base, black, 0.52)),
  };
}

export function resolveDualTheme(
  colorThemeId: string,
  customLeftHex: string,
  customRightHex: string
): DualColorPreset {
  if (colorThemeId === 'default') {
    return OLLY_DEFAULT_RESET_PRESET;
  }
  if (colorThemeId === 'custom') {
    return {
      id: 'custom',
      name: 'Custom Studio',
      subtitle: `${customLeftHex.toUpperCase()} · ${customRightHex.toUpperCase()}`,
      leftHex: customLeftHex,
      rightHex: customRightHex,
      accentHex: customLeftHex,
    };
  }
  return OLLY_COLOR_PRESETS.find((p) => p.id === colorThemeId) || OLLY_COLOR_PRESETS[0];
}

function getPrefersDark(): boolean {
  return Boolean(
    typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-color-scheme: dark)').matches
  );
}

export function computeEffectiveLeftRgb(
  themeMode: ThemeMode,
  colorThemeId = 'indigo-mist',
  customLeftHex = '#e0e7ff',
  customRightHex = '#f8faff'
): { rgb: [number, number, number]; isDark: boolean } {
  const isModeDark = themeMode === 'dark' || (themeMode === 'system' && getPrefersDark());
  const preset = resolveDualTheme(colorThemeId, customLeftHex, customRightHex);
  const rawLeft = hexToRgb(preset.leftHex);
  const effectiveLeft =
    colorThemeId === 'default'
      ? rawLeft
      : colorThemeId !== 'custom' && isModeDark
      ? mixRgb(rawLeft, [15, 20, 32], 0.82)
      : isModeDark && relativeLuminance(rawLeft) > 0.5
      ? mixRgb(rawLeft, [15, 20, 32], 0.8)
      : rawLeft;
  return {
    rgb: effectiveLeft,
    isDark: relativeLuminance(effectiveLeft) <= 0.42,
  };
}

export function applyOllyTheme(
  themeMode: ThemeMode,
  colorThemeId = 'indigo-mist',
  customLeftHex = '#e0e7ff',
  customRightHex = '#f8faff'
) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const isDark = themeMode === 'dark' || (themeMode === 'system' && getPrefersDark());

  const preset = resolveDualTheme(colorThemeId, customLeftHex, customRightHex);
  const scale = generateBrandScale(preset.accentHex || preset.leftHex);
  for (const [step, value] of Object.entries(scale)) {
    root.style.setProperty(`--olly-brand-${step}`, value);
  }

  // Left sidebar + global top bar colors (light pastel by default, black on reset, harmonized dark in Dark mode)
  const { rgb: effectiveLeft, isDark: leftIsDark } = computeEffectiveLeftRgb(
    themeMode,
    colorThemeId,
    customLeftHex,
    customRightHex
  );
  const leftIsLight = !leftIsDark;
  const leftText: [number, number, number] = leftIsLight ? [15, 23, 42] : [241, 245, 249];
  const leftMuted: [number, number, number] = leftIsLight ? [71, 85, 105] : [148, 163, 184];
  const leftBorder = leftIsLight
    ? mixRgb(effectiveLeft, [15, 23, 42], 0.12)
    : mixRgb(effectiveLeft, [255, 255, 255], 0.14);
  const leftSurface = leftIsLight
    ? mixRgb(effectiveLeft, [255, 255, 255], 0.55)
    : mixRgb(effectiveLeft, [255, 255, 255], 0.08);

  root.style.setProperty('--olly-left-bg', rgbTriplet(effectiveLeft));
  root.style.setProperty('--olly-left-text', rgbTriplet(leftText));
  root.style.setProperty('--olly-left-muted', rgbTriplet(leftMuted));
  root.style.setProperty('--olly-left-border', rgbTriplet(leftBorder));
  root.style.setProperty('--olly-left-surface', rgbTriplet(leftSurface));
  root.style.setProperty('--olly-left-is-dark', leftIsLight ? '0' : '1');
  root.style.setProperty('--olly-chrome-bg', rgbTriplet(effectiveLeft));
  root.style.setProperty('--olly-chrome-border', rgbTriplet(leftBorder));

  // Right main workspace panel colors (pure white on reset)
  const rawRight = hexToRgb(preset.rightHex);
  const effectiveRight =
    colorThemeId === 'default'
      ? rawRight
      : colorThemeId !== 'custom' && isDark
      ? mixRgb(rawRight, [11, 15, 25], 0.9)
      : isDark && relativeLuminance(rawRight) > 0.5
      ? mixRgb(rawRight, [11, 15, 25], 0.88)
      : rawRight;
  const rightIsDark = relativeLuminance(effectiveRight) < 0.35;
  root.classList.toggle('dark', Boolean(isDark && rightIsDark));
  const rightText: [number, number, number] = rightIsDark ? [241, 245, 249] : [15, 23, 42];
  const rightBorder = rightIsDark
    ? mixRgb(effectiveRight, [255, 255, 255], 0.12)
    : mixRgb(effectiveRight, [15, 23, 42], 0.1);

  root.style.setProperty('--olly-right-bg', rgbTriplet(effectiveRight));
  root.style.setProperty('--olly-right-text', rgbTriplet(rightText));
  root.style.setProperty('--olly-right-border', rgbTriplet(rightBorder));
  root.style.setProperty('--olly-surface-tint', rgbTriplet(effectiveRight));

  if (typeof localStorage !== 'undefined') {
    localStorage.setItem('olly_theme', themeMode);
    localStorage.setItem('olly_color_theme', colorThemeId);
    localStorage.setItem('olly_custom_left_hex', customLeftHex);
    localStorage.setItem('olly_custom_right_hex', customRightHex);
  }
}
