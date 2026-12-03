import React, { useRef } from 'react';
import { Image as ImageIcon, Layers, Paintbrush, Square } from 'lucide-react';
import type { BackgroundKind } from '../types/qamar';
import { useProjectStore } from '../store/useProjectStore';
import { BACKGROUND_PRESETS, linearGradientPoints, resolveBackground } from '../engine/background';
import { t } from '../i18n';
import { ColorField } from './ColorPicker';
import { SharpModal } from './SharpModal';

const KINDS: Array<{ id: BackgroundKind; label: string; icon: React.ReactNode }> = [
  { id: 'solid', label: 'Solid Color', icon: <Square className="w-4 h-4" /> },
  { id: 'transparent', label: 'Transparent', icon: <Layers className="w-4 h-4" /> },
  { id: 'gradient', label: 'Gradient', icon: <Paintbrush className="w-4 h-4" /> },
  { id: 'image', label: 'Image', icon: <ImageIcon className="w-4 h-4" /> },
];

/** CSS preview of the current background (mirrors what the stage renders). */
export function backgroundPreviewStyle(bg: ReturnType<typeof resolveBackground>, imageUrl?: string): React.CSSProperties {
  if (bg.kind === 'solid') return { background: bg.color };
  if (bg.kind === 'gradient') {
    if (bg.gradientType === 'radial') {
      return { background: `radial-gradient(circle, ${bg.gradientFrom}, ${bg.gradientTo})` };
    }
    const p = linearGradientPoints(100, 100, bg.gradientAngle);
    const cssAngle = (Math.atan2(p.y1 - p.y0, p.x1 - p.x0) * 180) / Math.PI + 90;
    return { background: `linear-gradient(${cssAngle}deg, ${bg.gradientFrom}, ${bg.gradientTo})` };
  }
  if (bg.kind === 'image' && imageUrl) {
    return {
      backgroundColor: bg.color,
      backgroundImage: `url(${imageUrl})`,
      backgroundSize: bg.imageFit,
      backgroundPosition: 'center',
      backgroundRepeat: 'no-repeat',
    };
  }
  return {};
}

export const BackgroundModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const activeProject = useProjectStore((s) => s.activeProject);
  const setProjectBackground = useProjectStore((s) => s.setProjectBackground);
  const setBackgroundImage = useProjectStore((s) => s.setBackgroundImage);
  const setNotice = useProjectStore((s) => s.setNotice);
  const fileRef = useRef<HTMLInputElement | null>(null);
  if (!activeProject) return null;

  const bg = resolveBackground(activeProject);
  const imageUrl = bg.imageAssetId ? activeProject.assets[bg.imageAssetId]?.dataUrl : undefined;
  const seg = (active: boolean) =>
    `min-h-[44px] flex flex-col items-center justify-center gap-0.5 border-e last:border-e-0 border-[var(--border)] text-[10px] font-semibold transition-colors ${
      active ? 'bg-[var(--accent)] text-[var(--on-accent)]' : 'bg-[var(--bg-app)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
    }`;

  return (
    <SharpModal
      title={t('Background & Canvas')}
      subtitle={`${activeProject.width} × ${activeProject.height}`}
      onClose={onClose}
      testId="background-modal"
    >
      <div className="space-y-4">
        <div
          className={`h-28 rounded-[2px] border border-[var(--border)] ${bg.kind === 'transparent' ? 'qamar-checkerboard' : ''}`}
          style={backgroundPreviewStyle(bg, imageUrl)}
          aria-hidden="true"
        />

        <div className="grid grid-cols-4 border border-[var(--border)]" role="radiogroup" aria-label={t('Background type')}>
          {KINDS.map((k) => (
            <button
              key={k.id}
              type="button"
              role="radio"
              aria-checked={bg.kind === k.id}
              onClick={() => {
                if (k.id === 'image' && !bg.imageAssetId) fileRef.current?.click();
                else setProjectBackground({ kind: k.id });
              }}
              className={seg(bg.kind === k.id)}
            >
              {k.icon}
              {t(k.label)}
            </button>
          ))}
        </div>

        {bg.kind === 'solid' && (
          <div className="space-y-2">
            <ColorField label={t('Background Color')} value={bg.color} onChange={(hex) => setProjectBackground({ color: hex })} />
            <div className="grid grid-cols-2 gap-1.5">
              {BACKGROUND_PRESETS.map((p) => (
                <button
                  key={p.color}
                  type="button"
                  onClick={() => setProjectBackground({ kind: 'solid', color: p.color })}
                  className={`min-h-[40px] px-2 flex items-center gap-2 rounded-[2px] border text-[11px] font-semibold text-[var(--text-main)] ${
                    bg.color.toUpperCase() === p.color ? 'border-[var(--accent)]' : 'border-[var(--border)]'
                  } bg-[var(--bg-app)]`}
                >
                  <span className="w-5 h-5 rounded-[2px] border border-[var(--border)] shrink-0" style={{ background: p.color }} />
                  <span className="truncate">{t(p.label)}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {bg.kind === 'transparent' && (
          <p className="text-[12px] leading-snug text-[var(--text-muted)]">
            {t('The editor shows a checkerboard. WebM, GIF and PNG sequence exports keep real transparency; MP4 has no alpha and renders on black.')}
          </p>
        )}

        {bg.kind === 'gradient' && (
          <div className="space-y-2">
            <div className="grid grid-cols-2 border border-[var(--border)]">
              {(['linear', 'radial'] as const).map((g) => (
                <button key={g} type="button" onClick={() => setProjectBackground({ gradientType: g })} className={seg(bg.gradientType === g)}>
                  {t(g === 'linear' ? 'Linear' : 'Radial')}
                </button>
              ))}
            </div>
            <ColorField label={t('From')} value={bg.gradientFrom} onChange={(hex) => setProjectBackground({ gradientFrom: hex })} />
            <ColorField label={t('To')} value={bg.gradientTo} onChange={(hex) => setProjectBackground({ gradientTo: hex })} />
            {bg.gradientType === 'linear' && (
              <label className="block space-y-1">
                <span className="flex items-center justify-between">
                  <span className="qamar-micro">{t('Angle')}</span>
                  <span className="font-mono tabular-nums text-[11px] text-[var(--text-main)]">{Math.round(bg.gradientAngle)}°</span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={359}
                  value={bg.gradientAngle}
                  onChange={(e) => setProjectBackground({ gradientAngle: Number(e.target.value) })}
                  style={{ '--slider-pct': `${(bg.gradientAngle / 359) * 100}%` } as React.CSSProperties}
                  className="qamar-slider w-full"
                />
              </label>
            )}
          </div>
        )}

        {bg.kind === 'image' && (
          <div className="space-y-2">
            <div className="grid grid-cols-2 border border-[var(--border)]">
              {(['cover', 'contain'] as const).map((f) => (
                <button key={f} type="button" onClick={() => setProjectBackground({ imageFit: f })} className={seg(bg.imageFit === f)}>
                  {t(f === 'cover' ? 'Fill (Cover)' : 'Fit (Contain)')}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-[2px] border border-[var(--border)] bg-[var(--bg-app)] text-[12px] font-semibold text-[var(--text-main)] hover:border-[var(--accent)]"
            >
              <ImageIcon className="w-4 h-4 text-[var(--accent)]" />
              {t('Choose image from gallery')}
            </button>
            {bg.imageFit === 'contain' && (
              <ColorField label={t('Background Color')} value={bg.color} onChange={(hex) => setProjectBackground({ color: hex })} />
            )}
          </div>
        )}

        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          aria-label={t('Choose image from gallery')}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            try {
              await setBackgroundImage(file);
            } catch {
              setNotice(t('Could not import that image file.'));
            }
          }}
        />
      </div>
    </SharpModal>
  );
};
