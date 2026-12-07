import { useEffect, useRef, useState } from 'react';
import { Check, Moon, Palette, Sun, Timer } from 'lucide-react';
import { STYLE_PRESETS, useTheme, type ThemeMode } from '../app/ThemeContext';

const MODES: Array<{ id: ThemeMode; label: string; icon: typeof Sun }> = [
  { id: 'auto', label: '自动', icon: Timer },
  { id: 'light', label: '白天', icon: Sun },
  { id: 'dark', label: '夜间', icon: Moon }
];

export function AppearanceMenu() {
  const { mode, setMode, style, preset, setStyle } = useTheme();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="appearance" ref={rootRef}>
      <button
        type="button"
        className={`appearance-trigger${open ? ' is-open' : ''}`}
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="界面主题"
        title="界面主题"
      >
        <Palette size={16} />
        <span className="appearance-label">{preset.label}</span>
      </button>
      {open ? (
        <div className="appearance-panel" role="dialog" aria-label="界面主题">
          <div className="appearance-head">
            <strong>界面风格</strong>
            <small>所有风格均支持明暗模式</small>
          </div>
          <div className="style-grid">
            {STYLE_PRESETS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`style-card${item.id === style ? ' is-active' : ''}`}
                onClick={() => setStyle(item.id)}
                aria-pressed={item.id === style}
              >
                <span className="style-swatches">
                  {item.swatches.map((color) => (
                    <i key={color} style={{ background: color }} />
                  ))}
                </span>
                <span className="style-copy">
                  <strong>{item.label}</strong>
                  <small>{item.note}</small>
                </span>
                {item.id === style ? <Check size={14} className="style-check" /> : null}
              </button>
            ))}
          </div>
          <div className="appearance-head is-sub">
            <strong>明暗模式</strong>
            <small>自动按北京时间 06:00–18:00 切换</small>
          </div>
          <div className="appearance-modes">
            {MODES.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={mode === item.id ? 'is-active' : ''}
                  onClick={() => setMode(item.id)}
                >
                  <Icon size={14} />
                  {item.label}
                </button>
              );
            })}
          </div>
          <p className="appearance-note">
            生产现场建议使用「暖纸 / 工位线框」浅色；夜班使用夜间模式。玻璃与蓝天白墙为可选外观。
          </p>
        </div>
      ) : null}
    </div>
  );
}