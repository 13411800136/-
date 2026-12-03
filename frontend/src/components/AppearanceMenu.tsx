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
        aria-label="外观与风格"
        title="外观与风格"
      >
        <Palette size={16} />
        <span className="appearance-label">{preset.label}</span>
      </button>
      {open ? (
        <div className="appearance-panel" role="dialog" aria-label="外观与风格">
          <div className="appearance-head">
            <strong>界面风格</strong>
            <small>随时切换，立即生效</small>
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
          {preset.darkCapable ? (
            <>
              <div className="appearance-head is-sub">
                <strong>明暗模式</strong>
                <small>仅暖棉纸风格支持自动切换</small>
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
            </>
          ) : (
            <p className="appearance-note">该风格有固定的明暗基调；切换回「暖棉纸」可继续使用自动/白天/夜间。</p>
          )}
        </div>
      ) : null}
    </div>
  );
}