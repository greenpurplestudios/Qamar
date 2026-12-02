import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Pipette, Plus, Trash2, X } from 'lucide-react';
import {
  clamp,
  hexToHsv,
  hexToRgb,
  hsvToHex,
  hsvToRgb,
  pushRecentColor,
  rgbToHex,
  rgbToHsv,
  type HSV,
} from '../engine/color';
import { t, useLang } from '../i18n';

const RECENTS_KEY = 'qamar.recentColors';
const SWATCHES_KEY = 'qamar.customSwatches';
const WHEEL = 232;
const RING = 22;

function readList(key: string): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(raw) ? raw.filter((c): c is string => typeof c === 'string' && hexToRgb(c) !== null) : [];
  } catch {
    return [];
  }
}

function writeList(key: string, list: string[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    // storage unavailable
  }
}

/** Records a used color in the shared Recent Colors strip (last 10, localStorage). */
export function rememberRecentColor(hex: string): void {
  writeList(RECENTS_KEY, pushRecentColor(readList(RECENTS_KEY), hex, 10));
}

/* ------------------------------------------------------------------ */
/* Numeric drag-scrub field (tap to type)                              */
/* ------------------------------------------------------------------ */

const NumScrub: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
}> = ({ label, value, min, max, onChange }) => {
  const st = useRef<{ id: number; x: number; v: number; moved: boolean } | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  return (
    <label
      className="flex-1 min-w-0 h-[34px] px-1.5 flex items-center justify-between gap-1 rounded-[2px] border border-[var(--border)] bg-[var(--bg-app)] cursor-ew-resize touch-none"
      onPointerDown={(e) => {
        if (e.target === inputRef.current && document.activeElement === inputRef.current) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        st.current = { id: e.pointerId, x: e.clientX, v: value, moved: false };
      }}
      onPointerMove={(e) => {
        const s = st.current;
        if (!s || s.id !== e.pointerId) return;
        const dx = e.clientX - s.x;
        if (Math.abs(dx) > 3) s.moved = true;
        if (s.moved) onChange(clamp(Math.round(s.v + dx / 2), min, max));
      }}
      onPointerUp={(e) => {
        const s = st.current;
        st.current = null;
        if (s && s.id === e.pointerId && !s.moved) {
          inputRef.current?.focus();
          inputRef.current?.select();
        }
      }}
    >
      <span className="text-[9px] font-semibold uppercase tracking-[0.1em] text-[var(--text-muted)]">{label}</span>
      <input
        ref={inputRef}
        type="number"
        inputMode="numeric"
        value={Math.round(value)}
        min={min}
        max={max}
        aria-label={label}
        onChange={(e) => {
          const n = Number(e.target.value);
          if (Number.isFinite(n)) onChange(clamp(n, min, max));
        }}
        className="w-[38px] bg-transparent text-right font-mono tabular-nums text-[11px] text-[var(--text-main)] focus:outline-none"
      />
    </label>
  );
};

/* ------------------------------------------------------------------ */
/* HSV wheel picker panel                                              */
/* ------------------------------------------------------------------ */

export interface ColorPickerProps {
  value: string;
  alpha?: number;
  showAlpha?: boolean;
  onChange: (hex: string, alpha: number) => void;
  /** Optional eyedropper shortcut (switches the canvas tool) */
  onEyedropper?: () => void;
}

export const ColorPicker: React.FC<ColorPickerProps> = ({
  value,
  alpha = 1,
  showAlpha = true,
  onChange,
  onEyedropper,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hsv, setHsv] = useState<HSV>(() => hexToHsv(value));
  const [hexDraft, setHexDraft] = useState(value.toUpperCase());
  const [mode, setMode] = useState<'rgb' | 'hsv'>('rgb');
  const [recents] = useState<string[]>(() => readList(RECENTS_KEY));
  const [swatches, setSwatches] = useState<string[]>(() => readList(SWATCHES_KEY));
  const [editSwatches, setEditSwatches] = useState(false);
  const dragRef = useRef<'ring' | 'sv' | null>(null);
  const alphaRef = useRef<HTMLDivElement | null>(null);

  // Keep internal HSV in sync with external value changes (preserving hue for greys)
  useEffect(() => {
    if (hsvToHex(hsv) !== value.toUpperCase()) {
      const next = hexToHsv(value);
      setHsv((prev) => (next.s === 0 || next.v === 0 ? { ...next, h: prev.h } : next));
    }
    setHexDraft(value.toUpperCase());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const outer = WHEEL / 2;
  const inner = outer - RING;
  const half = (inner - 6) / Math.SQRT2;
  const sqLeft = outer - half;
  const sqSize = half * 2;

  // Paint hue ring + SV square
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = WHEEL * dpr;
    canvas.height = WHEEL * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, WHEEL, WHEEL);
    for (let a = 0; a < 360; a += 1) {
      const start = ((a - 0.6) * Math.PI) / 180;
      const end = ((a + 0.6) * Math.PI) / 180;
      ctx.beginPath();
      ctx.arc(outer, outer, outer, start, end);
      ctx.arc(outer, outer, inner, end, start, true);
      ctx.closePath();
      ctx.fillStyle = `hsl(${a}, 100%, 50%)`;
      ctx.fill();
    }
    ctx.fillStyle = hsvToHex({ h: hsv.h, s: 1, v: 1 });
    ctx.fillRect(sqLeft, sqLeft, sqSize, sqSize);
    const gx = ctx.createLinearGradient(sqLeft, 0, sqLeft + sqSize, 0);
    gx.addColorStop(0, 'rgba(255,255,255,1)');
    gx.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gx;
    ctx.fillRect(sqLeft, sqLeft, sqSize, sqSize);
    const gy = ctx.createLinearGradient(0, sqLeft, 0, sqLeft + sqSize);
    gy.addColorStop(0, 'rgba(0,0,0,0)');
    gy.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.fillStyle = gy;
    ctx.fillRect(sqLeft, sqLeft, sqSize, sqSize);
  }, [hsv.h, inner, outer, sqLeft, sqSize]);

  const emit = (next: HSV, a = alpha) => {
    setHsv(next);
    onChange(hsvToHex(next), a);
  };

  const handleWheelPointer = (e: React.PointerEvent<HTMLDivElement>, start: boolean) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const dx = x - outer;
    const dy = y - outer;
    if (start) {
      const dist = Math.hypot(dx, dy);
      if (dist >= inner - 4 && dist <= outer + 4) dragRef.current = 'ring';
      else if (x >= sqLeft - 6 && x <= sqLeft + sqSize + 6 && y >= sqLeft - 6 && y <= sqLeft + sqSize + 6) dragRef.current = 'sv';
      else dragRef.current = null;
      if (dragRef.current) e.currentTarget.setPointerCapture(e.pointerId);
    }
    if (dragRef.current === 'ring') {
      let h = (Math.atan2(dy, dx) * 180) / Math.PI;
      if (h < 0) h += 360;
      emit({ ...hsv, h });
    } else if (dragRef.current === 'sv') {
      const s = clamp((x - sqLeft) / sqSize, 0, 1);
      const v = clamp(1 - (y - sqLeft) / sqSize, 0, 1);
      emit({ ...hsv, s, v });
    }
  };

  const handleAlphaPointer = (clientX: number) => {
    const rect = alphaRef.current?.getBoundingClientRect();
    if (!rect) return;
    onChange(hsvToHex(hsv), clamp((clientX - rect.left) / rect.width, 0, 1));
  };

  const hueRad = (hsv.h * Math.PI) / 180;
  const ringMid = (outer + inner) / 2;
  const hueHandle = { x: outer + Math.cos(hueRad) * ringMid, y: outer + Math.sin(hueRad) * ringMid };
  const svHandle = { x: sqLeft + hsv.s * sqSize, y: sqLeft + (1 - hsv.v) * sqSize };
  const rgb = useMemo(() => hsvToRgb(hsv), [hsv]);
  const currentHex = hsvToHex(hsv);

  const applyHex = (hex: string) => {
    const parsed = hexToRgb(hex);
    if (!parsed) return;
    const next = rgbToHsv(parsed);
    emit(next.s === 0 || next.v === 0 ? { ...next, h: hsv.h } : next);
  };

  const swatchBtn = 'w-7 h-7 shrink-0 rounded-[2px] border border-[var(--border)] relative';

  return (
    <div className="w-full space-y-3" data-testid="color-picker">
      <div className="flex items-start gap-3">
        <div
          className="relative shrink-0 touch-none select-none"
          style={{ width: WHEEL, height: WHEEL }}
          onPointerDown={(e) => handleWheelPointer(e, true)}
          onPointerMove={(e) => {
            if (dragRef.current) handleWheelPointer(e, false);
          }}
          onPointerUp={() => {
            dragRef.current = null;
          }}
          onPointerCancel={() => {
            dragRef.current = null;
          }}
          role="application"
          aria-label={t('HSV color wheel')}
        >
          <canvas ref={canvasRef} style={{ width: WHEEL, height: WHEEL }} className="block" />
          <div
            className="pointer-events-none absolute w-[14px] h-[14px] -translate-x-1/2 -translate-y-1/2 border-2 border-white outline outline-1 outline-black"
            style={{ left: hueHandle.x, top: hueHandle.y, background: hsvToHex({ h: hsv.h, s: 1, v: 1 }) }}
          />
          <div
            className="pointer-events-none absolute w-[14px] h-[14px] -translate-x-1/2 -translate-y-1/2 border-2 border-white outline outline-1 outline-black"
            style={{ left: svHandle.x, top: svHandle.y, background: currentHex }}
          />
        </div>

        <div className="flex-1 min-w-0 space-y-2">
          <div className="h-12 rounded-[2px] border border-[var(--border)] qamar-checkerboard overflow-hidden">
            <div className="w-full h-full" style={{ background: currentHex, opacity: alpha }} />
          </div>
          <label className="block">
            <span className="qamar-micro">{t("HEX")}</span>
            <input
              value={hexDraft}
              onChange={(e) => {
                setHexDraft(e.target.value.toUpperCase());
                if (hexToRgb(e.target.value)) applyHex(e.target.value);
              }}
              onBlur={() => setHexDraft(currentHex)}
              spellCheck={false}
              aria-label={t("HEX")}
              className="w-full h-[34px] px-2 rounded-[2px] bg-[var(--bg-app)] border border-[var(--border)] font-mono tabular-nums text-[12px] text-[var(--text-main)] focus:outline-none focus:border-[var(--accent)]"
            />
          </label>
          {onEyedropper && (
            <button
              type="button"
              onClick={onEyedropper}
              className="w-full h-[34px] flex items-center justify-center gap-1.5 rounded-[2px] border border-[var(--border)] bg-[var(--bg-app)] text-[11px] font-semibold text-[var(--text-main)] hover:border-[var(--accent)]"
            >
              <Pipette className="w-3.5 h-3.5" />
              {t('Eyedropper')}
            </button>
          )}
        </div>
      </div>

      {showAlpha && (
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <span className="qamar-micro">{t('Opacity')}</span>
            <span className="font-mono tabular-nums text-[11px] text-[var(--text-main)]">{Math.round(alpha * 100)}%</span>
          </div>
          <div
            ref={alphaRef}
            role="slider"
            aria-label={t('Opacity')}
            aria-valuenow={Math.round(alpha * 100)}
            aria-valuemin={0}
            aria-valuemax={100}
            className="relative h-6 rounded-[2px] border border-[var(--border)] qamar-checkerboard touch-none cursor-ew-resize"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              handleAlphaPointer(e.clientX);
            }}
            onPointerMove={(e) => {
              if (e.buttons > 0 || e.pointerType === 'touch') handleAlphaPointer(e.clientX);
            }}
          >
            <div
              className="absolute inset-0"
              style={{ background: `linear-gradient(to right, transparent, ${currentHex})` }}
            />
            <div
              className="absolute top-[-3px] bottom-[-3px] w-[8px] -translate-x-1/2 border border-[var(--text-main)] bg-[var(--bg-panel)]"
              style={{ left: `${alpha * 100}%` }}
            />
          </div>
        </div>
      )}

      <div className="space-y-1.5">
        <div className="grid grid-cols-2 border border-[var(--border)] w-[120px]">
          {(['rgb', 'hsv'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              aria-pressed={mode === m}
              className={`h-7 text-[10px] font-semibold uppercase tracking-[0.1em] ${
                mode === m ? 'bg-[var(--accent)] text-[var(--on-accent)]' : 'bg-[var(--bg-app)] text-[var(--text-muted)]'
              }`}
            >
              {m}
            </button>
          ))}
        </div>
        {mode === 'rgb' ? (
          <div className="flex gap-1.5">
            <NumScrub label={t("R")} value={rgb.r} min={0} max={255} onChange={(r) => applyHex(rgbToHex({ ...rgb, r }))} />
            <NumScrub label={t("G")} value={rgb.g} min={0} max={255} onChange={(g) => applyHex(rgbToHex({ ...rgb, g }))} />
            <NumScrub label={t("B")} value={rgb.b} min={0} max={255} onChange={(b) => applyHex(rgbToHex({ ...rgb, b }))} />
          </div>
        ) : (
          <div className="flex gap-1.5">
            <NumScrub label={t("H")} value={hsv.h} min={0} max={359} onChange={(h) => emit({ ...hsv, h })} />
            <NumScrub label={t("S")} value={hsv.s * 100} min={0} max={100} onChange={(s) => emit({ ...hsv, s: s / 100 })} />
            <NumScrub label={t("V")} value={hsv.v * 100} min={0} max={100} onChange={(v) => emit({ ...hsv, v: v / 100 })} />
          </div>
        )}
      </div>

      <div className="space-y-1">
        <span className="qamar-micro">{t('Recent Colors')}</span>
        <div className="flex gap-1 overflow-x-auto qamar-no-scrollbar min-h-[28px]">
          {recents.length === 0 && <span className="text-[11px] text-[var(--text-muted)]">{t('Colors you use appear here.')}</span>}
          {recents.map((c) => (
            <button key={c} type="button" aria-label={c} title={c} onClick={() => applyHex(c)} className={swatchBtn} style={{ background: c }} />
          ))}
        </div>
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <span className="qamar-micro">{t('Custom Swatches')}</span>
          {swatches.length > 0 && (
            <button
              type="button"
              onClick={() => setEditSwatches((v) => !v)}
              aria-pressed={editSwatches}
              className={`h-6 px-1.5 rounded-[2px] border text-[10px] font-semibold ${
                editSwatches ? 'border-[var(--rose)] text-[var(--rose)]' : 'border-[var(--border)] text-[var(--text-muted)]'
              }`}
            >
              {editSwatches ? t('Done') : t('Edit')}
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-1">
          <button
            type="button"
            onClick={() => {
              const next = [currentHex, ...swatches.filter((c) => c !== currentHex)].slice(0, 30);
              setSwatches(next);
              writeList(SWATCHES_KEY, next);
            }}
            aria-label={t('Save color to swatches')}
            title={t('Save color to swatches')}
            className={`${swatchBtn} flex items-center justify-center bg-[var(--bg-app)] text-[var(--amber)] border-[var(--amber)]`}
          >
            <Plus className="w-4 h-4" />
          </button>
          {swatches.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={editSwatches ? `${t('Delete')} ${c}` : c}
              title={c}
              onClick={() => {
                if (editSwatches) {
                  const next = swatches.filter((x) => x !== c);
                  setSwatches(next);
                  writeList(SWATCHES_KEY, next);
                  if (next.length === 0) setEditSwatches(false);
                } else applyHex(c);
              }}
              className={swatchBtn}
              style={{ background: c }}
            >
              {editSwatches && (
                <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-white">
                  <Trash2 className="w-3 h-3" />
                </span>
              )}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Swatch trigger + popover sheet                                      */
/* ------------------------------------------------------------------ */

export interface ColorFieldProps {
  label: string;
  value: string;
  alpha?: number;
  showAlpha?: boolean;
  disabled?: boolean;
  /** Called once when the picker opens (push a single undo snapshot here) */
  onBeginEdit?: () => void;
  onChange: (hex: string, alpha: number) => void;
  onEyedropper?: () => void;
  compact?: boolean;
}

/** Compact swatch + HEX that opens the HSV wheel in a sharp bottom sheet. */
export const ColorField: React.FC<ColorFieldProps> = ({
  label,
  value,
  alpha = 1,
  showAlpha = false,
  disabled,
  onBeginEdit,
  onChange,
  onEyedropper,
  compact,
}) => {
  const [open, setOpen] = useState(false);
  const { dir } = useLang();
  const startValue = useRef(value);

  const close = () => {
    setOpen(false);
    if (value.toUpperCase() !== startValue.current.toUpperCase()) rememberRecentColor(value);
  };

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          startValue.current = value;
          onBeginEdit?.();
          setOpen(true);
        }}
        aria-label={`${label}: ${value}`}
        className={`flex items-center gap-2 rounded-[2px] border border-[var(--border)] bg-[var(--bg-app)] hover:border-[var(--accent)] disabled:opacity-40 ${
          compact ? 'h-[30px] px-1.5' : 'w-full min-h-[40px] px-2'
        }`}
      >
        <span className="w-5 h-5 rounded-[2px] border border-[var(--border)] qamar-checkerboard overflow-hidden shrink-0">
          <span className="block w-full h-full" style={{ background: value, opacity: alpha }} />
        </span>
        {!compact && <span className="flex-1 text-start text-xs text-[var(--text-muted)] truncate">{label}</span>}
        <span className="font-mono tabular-nums text-[11px] text-[var(--text-main)] uppercase">{value}</span>
      </button>

      {open &&
        createPortal(
          <div className="fixed inset-0 z-[60] flex items-end justify-center" dir={dir}>
            <div className="absolute inset-0 bg-black/40" onClick={close} aria-hidden="true" />
            <div
              role="dialog"
              aria-label={label}
              className="relative w-full max-w-[420px] max-h-[86dvh] overflow-y-auto bg-[var(--bg-panel)] border border-[var(--border)] border-t-[var(--accent)] p-3 qamar-sheet-enter qamar-safe-area"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="qamar-micro">{label}</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={close}
                    className="h-8 px-2 flex items-center gap-1 rounded-[2px] bg-[var(--accent)] text-[var(--on-accent)] text-[11px] font-semibold"
                  >
                    <Check className="w-3.5 h-3.5" />
                    {t('Done')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onChange(startValue.current, alpha);
                      setOpen(false);
                    }}
                    aria-label={t('Cancel')}
                    className="w-8 h-8 flex items-center justify-center rounded-[2px] border border-[var(--border)] text-[var(--text-muted)]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <ColorPicker
                value={value}
                alpha={alpha}
                showAlpha={showAlpha}
                onChange={onChange}
                onEyedropper={
                  onEyedropper
                    ? () => {
                        close();
                        onEyedropper();
                      }
                    : undefined
                }
              />
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
