import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export type ThemeMode = 'auto' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';
export type StyleId = 'warm' | 'neo' | 'glass' | 'vibrant';

export interface StylePreset {
  id: StyleId;
  label: string;
  note: string;
  swatches: [string, string, string, string];
  darkCapable: boolean;
}

export const STYLE_PRESETS: StylePreset[] = [
  { id: 'warm', label: '暖棉纸', note: '米白 / 深棕 / 金色，默认', swatches: ['#f6efe5', '#8a6548', '#d2ae82', '#3d3026'], darkCapable: true },
  { id: 'neo', label: '新粗野主义', note: '粗黑边框 / 点阵 / 硬阴影', swatches: ['#f3f0e8', '#111111', '#ffffff', '#8a8578'], darkCapable: false },
  { id: 'glass', label: '玻璃拟态', note: '深色渐变 / 毛玻璃 / 荧光绿', swatches: ['#0d1220', '#c6f432', '#5b8cff', '#e6ecff'], darkCapable: false },
  { id: 'vibrant', label: '鲜艳块状', note: '红黄撞色 / 粗黑框 / 零圆角', swatches: ['#fff6ef', '#ff5a4f', '#ffd21f', '#1c1a17'], darkCapable: false }
];

const MODE_KEY = 'factoryflow-theme-mode';
const STYLE_KEY = 'factoryflow-style';
const LIGHT_START_HOUR = 6;
const LIGHT_END_HOUR = 18;

function readMode(): ThemeMode {
  try {
    const saved = localStorage.getItem(MODE_KEY);
    if (saved === 'auto' || saved === 'light' || saved === 'dark') return saved;
  } catch {
    // localStorage 不可用时回退自动。
  }
  return 'auto';
}

function readStyle(): StyleId {
  try {
    const saved = localStorage.getItem(STYLE_KEY);
    if (STYLE_PRESETS.some((preset) => preset.id === saved)) return saved as StyleId;
  } catch {
    // 忽略读取失败。
  }
  return 'warm';
}

function beijingHour(): number {
  return Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Shanghai',
      hour: '2-digit',
      hour12: false
    }).format(new Date())
  );
}

export function autoTheme(): ResolvedTheme {
  const hour = beijingHour();
  return hour >= LIGHT_START_HOUR && hour < LIGHT_END_HOUR ? 'light' : 'dark';
}

interface ThemeValue {
  mode: ThemeMode;
  resolved: ResolvedTheme;
  setMode: (mode: ThemeMode) => void;
  style: StyleId;
  preset: StylePreset;
  setStyle: (style: StyleId) => void;
}

const ThemeContext = createContext<ThemeValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>(readMode);
  const [style, setStyleState] = useState<StyleId>(readStyle);
  const [autoResolved, setAutoResolved] = useState<ResolvedTheme>(autoTheme);
  const preset = STYLE_PRESETS.find((item) => item.id === style) ?? STYLE_PRESETS[0];
  const resolved: ResolvedTheme = mode === 'auto' ? autoResolved : mode;

  useEffect(() => {
    document.documentElement.dataset.theme = preset.darkCapable ? resolved : 'light';
    document.documentElement.dataset.style = style;
    document.documentElement.style.colorScheme = preset.darkCapable ? resolved : 'light';
  }, [preset.darkCapable, resolved, style]);

  useEffect(() => {
    if (mode !== 'auto') return;
    const timer = window.setInterval(() => setAutoResolved(autoTheme()), 60_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') setAutoResolved(autoTheme());
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [mode]);

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    try {
      localStorage.setItem(MODE_KEY, next);
    } catch {
      // 存储失败不影响当前会话。
    }
  }, []);

  const setStyle = useCallback((next: StyleId) => {
    setStyleState(next);
    try {
      localStorage.setItem(STYLE_KEY, next);
    } catch {
      // 存储失败不影响当前会话。
    }
  }, []);

  const value = useMemo(
    () => ({ mode, resolved, setMode, style, preset, setStyle }),
    [mode, resolved, setMode, style, preset, setStyle]
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeValue {
  const value = useContext(ThemeContext);
  if (!value) throw new Error('useTheme must be used inside ThemeProvider');
  return value;
}