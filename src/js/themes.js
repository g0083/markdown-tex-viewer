/**
 * Color Theme Registry & Theme Management Module
 * Supports official developer themes, stark monochrome themes, and creating/managing MULTIPLE custom themes.
 */

const DEFAULT_CUSTOM_COLORS = {
  bgPrimary: '#12131c',
  bgSecondary: '#1c1e2d',
  bgTertiary: '#282b40',
  bgSurface: '#1c1e2d',
  borderColor: '#383d5c',
  borderFocus: '#8257e5',
  textPrimary: '#e1e4fa',
  textSecondary: '#aab0d6',
  textMuted: '#686e94',
  accentColor: '#8257e5',
  accentHover: '#946bf5',
  accentLight: '#1c1e2d',
  headingColor: '#ff79c6',
  codeBgColor: '#181926',
  codeStrokeColor: '#383d5c',
  mathBgColor: '#181926',
  mathStrokeColor: '#383d5c',
  quoteBgColor: '#181926',
  quoteBorderColor: '#8257e5'
};

/**
 * Determines whether a hex color (#RGB or #RRGGBB) is dark using WCAG relative luminance.
 */
export function isColorDark(hex) {
  if (typeof hex !== 'string') return true;
  let clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    clean = clean.split('').map(c => c + c).join('');
  }
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return true;

  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;

  const toLinear = (c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const luminance = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  return luminance < 0.179;
}

export const BUILTIN_THEMES = [
  {
    id: 'github-dark',
    name: 'GitHub Dark',
    desc: 'GitHub 公式ダーク',
    isDark: true,
    bgPrimary: '#0d1117',
    bgSecondary: '#161b22',
    bgTertiary: '#21262d',
    bgSurface: '#161b22',
    borderColor: '#30363d',
    borderFocus: '#2f81f7',
    textPrimary: '#f0f6fc',
    textSecondary: '#c9d1d9',
    textMuted: '#8b949e',
    accentColor: '#2f81f7',
    accentHover: '#388bfd',
    accentLight: '#1f6beb33',
    headingColor: '#58a6ff',
    codeBgColor: '#161b22',
    codeStrokeColor: '#30363d',
    mathBgColor: '#161b22',
    mathStrokeColor: '#30363d',
    quoteBgColor: '#161b22',
    quoteBorderColor: '#2f81f7',
    swatch: ['#0d1117', '#161b22', '#2f81f7']
  },
  {
    id: 'github-light',
    name: 'GitHub Light',
    desc: 'GitHub 公式ライト',
    isDark: false,
    bgPrimary: '#ffffff',
    bgSecondary: '#f6f8fa',
    bgTertiary: '#eaeef2',
    bgSurface: '#ffffff',
    borderColor: '#d0d7de',
    borderFocus: '#0969da',
    textPrimary: '#1f2328',
    textSecondary: '#424a53',
    textMuted: '#656d76',
    accentColor: '#0969da',
    accentHover: '#0860ca',
    accentLight: '#ddf4ff',
    headingColor: '#0550ae',
    codeBgColor: '#f6f8fa',
    codeStrokeColor: '#d0d7de',
    mathBgColor: '#f6f8fa',
    mathStrokeColor: '#d0d7de',
    quoteBgColor: '#f6f8fa',
    quoteBorderColor: '#0969da',
    swatch: ['#ffffff', '#f6f8fa', '#0969da']
  },
  {
    id: 'mono-white',
    name: 'Mono White',
    desc: '完全白黒 (純白)',
    isDark: false,
    bgPrimary: '#ffffff',
    bgSecondary: '#ffffff',
    bgTertiary: '#f0f0f0',
    bgSurface: '#ffffff',
    borderColor: '#000000',
    borderFocus: '#000000',
    textPrimary: '#000000',
    textSecondary: '#222222',
    textMuted: '#555555',
    accentColor: '#000000',
    accentHover: '#333333',
    accentLight: '#f0f0f0',
    headingColor: '#000000',
    codeBgColor: '#f4f4f4',
    codeStrokeColor: '#000000',
    mathBgColor: '#f4f4f4',
    mathStrokeColor: '#000000',
    quoteBgColor: '#f4f4f4',
    quoteBorderColor: '#000000',
    swatch: ['#ffffff', '#f4f4f4', '#000000']
  },
  {
    id: 'mono-black',
    name: 'Mono Black',
    desc: '完全黒白 (漆黒)',
    isDark: true,
    bgPrimary: '#000000',
    bgSecondary: '#000000',
    bgTertiary: '#1c1c1c',
    bgSurface: '#000000',
    borderColor: '#ffffff',
    borderFocus: '#ffffff',
    textPrimary: '#ffffff',
    textSecondary: '#dddddd',
    textMuted: '#aaaaaa',
    accentColor: '#ffffff',
    accentHover: '#cccccc',
    accentLight: '#222222',
    headingColor: '#ffffff',
    codeBgColor: '#121212',
    codeStrokeColor: '#ffffff',
    mathBgColor: '#121212',
    mathStrokeColor: '#ffffff',
    quoteBgColor: '#121212',
    quoteBorderColor: '#ffffff',
    swatch: ['#000000', '#121212', '#ffffff']
  },
  {
    id: 'dracula',
    name: 'Dracula',
    desc: 'Dracula 公式',
    isDark: true,
    bgPrimary: '#282a36',
    bgSecondary: '#44475a',
    bgTertiary: '#343746',
    bgSurface: '#282a36',
    borderColor: '#6272a4',
    borderFocus: '#bd93f9',
    textPrimary: '#f8f8f2',
    textSecondary: '#f1f1e6',
    textMuted: '#6272a4',
    accentColor: '#bd93f9',
    accentHover: '#ff79c6',
    accentLight: '#44475a',
    headingColor: '#ff79c6',
    codeBgColor: '#191a21',
    codeStrokeColor: '#44475a',
    mathBgColor: '#191a21',
    mathStrokeColor: '#44475a',
    quoteBgColor: '#191a21',
    quoteBorderColor: '#bd93f9',
    swatch: ['#282a36', '#44475a', '#bd93f9']
  },
  {
    id: 'one-dark-pro',
    name: 'One Dark Pro',
    desc: 'Atom / VS Code 定番',
    isDark: true,
    bgPrimary: '#282c34',
    bgSecondary: '#21252b',
    bgTertiary: '#353b45',
    bgSurface: '#21252b',
    borderColor: '#3e4451',
    borderFocus: '#61afef',
    textPrimary: '#abb2bf',
    textSecondary: '#9da5b4',
    textMuted: '#5c6370',
    accentColor: '#61afef',
    accentHover: '#528bff',
    accentLight: '#2c313a',
    headingColor: '#61afef',
    codeBgColor: '#21252b',
    codeStrokeColor: '#3e4451',
    mathBgColor: '#21252b',
    mathStrokeColor: '#3e4451',
    quoteBgColor: '#21252b',
    quoteBorderColor: '#61afef',
    swatch: ['#282c34', '#21252b', '#61afef']
  },
  {
    id: 'monokai-pro',
    name: 'Monokai Pro',
    desc: 'Monokai 公式',
    isDark: true,
    bgPrimary: '#2d2a2e',
    bgSecondary: '#403e41',
    bgTertiary: '#5b595c',
    bgSurface: '#403e41',
    borderColor: '#5b595c',
    borderFocus: '#ffd866',
    textPrimary: '#fcfcfa',
    textSecondary: '#c1c0c0',
    textMuted: '#727072',
    accentColor: '#ffd866',
    accentHover: '#ff6188',
    accentLight: '#403e41',
    headingColor: '#ff6188',
    codeBgColor: '#221f22',
    codeStrokeColor: '#403e41',
    mathBgColor: '#221f22',
    mathStrokeColor: '#403e41',
    quoteBgColor: '#221f22',
    quoteBorderColor: '#ffd866',
    swatch: ['#2d2a2e', '#403e41', '#ffd866']
  },
  {
    id: 'tokyo-night',
    name: 'Tokyo Night',
    desc: 'Tokyo Night Storm',
    isDark: true,
    bgPrimary: '#1a1b26',
    bgSecondary: '#24283b',
    bgTertiary: '#414868',
    bgSurface: '#24283b',
    borderColor: '#414868',
    borderFocus: '#7aa2f7',
    textPrimary: '#c0caf5',
    textSecondary: '#a9b1d6',
    textMuted: '#565f89',
    accentColor: '#7aa2f7',
    accentHover: '#7dcfff',
    accentLight: '#24283b',
    headingColor: '#7dcfff',
    codeBgColor: '#16161e',
    codeStrokeColor: '#414868',
    mathBgColor: '#16161e',
    mathStrokeColor: '#414868',
    quoteBgColor: '#16161e',
    quoteBorderColor: '#7aa2f7',
    swatch: ['#1a1b26', '#24283b', '#7aa2f7']
  }
];

const isLocalStorageAvailable = typeof localStorage !== 'undefined';
const isDOMAvailable = typeof document !== 'undefined';

export function getCustomThemesList() {
  if (!isLocalStorageAvailable) return [];
  try {
    const saved = localStorage.getItem('md_studio_custom_themes_list');
    if (saved) {
      const list = JSON.parse(saved);
      if (Array.isArray(list)) return list;
    }
  } catch (e) {
    console.warn('[Themes] Failed to parse custom themes list:', e);
  }
  return [];
}

export function saveCustomThemesList(list) {
  if (!isLocalStorageAvailable) return;
  try {
    localStorage.setItem('md_studio_custom_themes_list', JSON.stringify(list));
  } catch (e) {
    console.warn('[Themes] Failed to save custom themes list:', e);
  }
}

export function createCustomTheme(name, initialColors = {}) {
  const list = getCustomThemesList();
  const id = `custom_${Date.now()}`;
  const themeName = (name || 'カスタムテーマ').trim();
  const mergedColors = { ...DEFAULT_CUSTOM_COLORS, ...initialColors };
  const newTheme = {
    id,
    name: themeName,
    desc: '作成したテーマ',
    isDark: isColorDark(mergedColors.bgPrimary),
    isCustom: true,
    ...mergedColors,
    swatch: [mergedColors.bgPrimary, mergedColors.bgSecondary, mergedColors.accentColor]
  };
  list.push(newTheme);
  saveCustomThemesList(list);
  return newTheme;
}

export function updateCustomTheme(id, newColors) {
  const list = getCustomThemesList();
  const index = list.findIndex(t => t.id === id);
  if (index !== -1) {
    const nextBgPrimary = newColors.bgPrimary || list[index].bgPrimary;
    list[index] = {
      ...list[index],
      ...newColors,
      isDark: isColorDark(nextBgPrimary),
      swatch: [
        nextBgPrimary,
        newColors.bgSecondary || list[index].bgSecondary,
        newColors.accentColor || list[index].accentColor
      ]
    };
    saveCustomThemesList(list);
    if (getActiveThemeId() === id) {
      applyThemeToDOM(list[index]);
    }
    return list[index];
  }
  return null;
}

export function deleteCustomTheme(id) {
  let list = getCustomThemesList();
  list = list.filter(t => t.id !== id);
  saveCustomThemesList(list);
  if (getActiveThemeId() === id) {
    setActiveThemeId('github-dark');
  }
}

export function getAllThemes() {
  return [...BUILTIN_THEMES, ...getCustomThemesList()];
}

export function getTheme(id) {
  const all = getAllThemes();
  return all.find(t => t.id === id) || BUILTIN_THEMES[0];
}

let activeThemeId = isLocalStorageAvailable ? (localStorage.getItem('md_studio_theme') || 'github-dark') : 'github-dark';
let mathBlockFrame = isLocalStorageAvailable ? (localStorage.getItem('md_studio_math_frame') !== 'false') : true;

export function getActiveTheme() {
  return getTheme(activeThemeId);
}

export function getActiveThemeId() {
  return activeThemeId;
}

export function setActiveThemeId(id) {
  const theme = getTheme(id);
  activeThemeId = theme.id;
  if (isLocalStorageAvailable) {
    try {
      localStorage.setItem('md_studio_theme', theme.id);
    } catch (e) {
      console.warn('[Themes] Failed to persist active theme:', e);
    }
  }
  applyThemeToDOM(theme);
}

export function getMathBlockFrame() {
  return mathBlockFrame;
}

export function setMathBlockFrame(enabled) {
  mathBlockFrame = !!enabled;
  if (isLocalStorageAvailable) {
    try {
      localStorage.setItem('md_studio_math_frame', mathBlockFrame ? 'true' : 'false');
    } catch (e) {
      console.warn('[Themes] Failed to persist math block frame:', e);
    }
  }
}

export function applyThemeToDOM(themeInput) {
  if (!isDOMAvailable) return;
  const theme = typeof themeInput === 'string' ? getTheme(themeInput) : themeInput;
  const root = document.documentElement;

  root.setAttribute('data-theme', theme.id);
  root.setAttribute('data-theme-type', theme.isDark ? 'dark' : 'light');

  // Replace only theme-* classes on body to preserve other state classes (e.g., preview-header-collapsed, is-printing)
  Array.from(document.body.classList).forEach((cls) => {
    if (cls.startsWith('theme-')) {
      document.body.classList.remove(cls);
    }
  });
  document.body.classList.add(`theme-${theme.id}`, theme.isDark ? 'theme-dark' : 'theme-light');

  // Set CSS variables on :root
  root.style.setProperty('--bg-primary', theme.bgPrimary);
  root.style.setProperty('--bg-secondary', theme.bgSecondary);
  root.style.setProperty('--bg-tertiary', theme.bgTertiary || theme.bgSecondary);
  root.style.setProperty('--bg-surface', theme.bgSurface || theme.bgSecondary);
  root.style.setProperty('--border-color', theme.borderColor);
  root.style.setProperty('--border-focus', theme.borderFocus || theme.accentColor);
  root.style.setProperty('--text-primary', theme.textPrimary);
  root.style.setProperty('--text-secondary', theme.textSecondary || theme.textPrimary);
  root.style.setProperty('--text-muted', theme.textMuted || theme.textPrimary);
  root.style.setProperty('--accent-color', theme.accentColor);
  root.style.setProperty('--accent-hover', theme.accentHover || theme.accentColor);
  root.style.setProperty('--accent-light', theme.accentLight || theme.bgSecondary);
  root.style.setProperty('--heading-color', theme.headingColor);
  root.style.setProperty('--code-bg-color', theme.codeBgColor);
  root.style.setProperty('--code-stroke-color', theme.codeStrokeColor);
  root.style.setProperty('--math-bg-color', theme.mathBgColor || theme.codeBgColor);
  root.style.setProperty('--math-stroke-color', theme.mathStrokeColor || theme.codeStrokeColor);
  root.style.setProperty('--quote-bg-color', theme.quoteBgColor || theme.codeBgColor);
  root.style.setProperty('--quote-border-color', theme.quoteBorderColor || theme.accentColor);
}
