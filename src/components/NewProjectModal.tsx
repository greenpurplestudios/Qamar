import React, { useState } from 'react';
import { X } from 'lucide-react';
import type { FrameRate, NewProjectConfig } from '../types/qamar';
import { t, useLang } from '../i18n';

interface NewProjectModalProps {
  open: boolean;
  onClose: () => void;
  onCreate: (config: NewProjectConfig) => Promise<void>;
}

interface ResolutionPreset {
  id: string;
  label: string;
  ratio: string;
  width: number;
  height: number;
}

const PRESETS: ResolutionPreset[] = [
  { id: 'portrait', label: '1080 × 1920', ratio: '9:16 Vertical', width: 1080, height: 1920 },
  { id: 'landscape', label: '1920 × 1080', ratio: '16:9 Widescreen', width: 1920, height: 1080 },
  { id: 'square', label: '1080 × 1080', ratio: '1:1 Square', width: 1080, height: 1080 },
  { id: 'custom', label: 'Custom', ratio: 'Any size', width: 1280, height: 720 },
];

const FPS_OPTIONS: FrameRate[] = [24, 30, 60];

const BG_SWATCHES = ['#070A10', '#0D121D', '#141C2B', '#000000', '#F8FAFC'];

export const NewProjectModal: React.FC<NewProjectModalProps> = ({
  open,
  onClose,
  onCreate,
}) => {
  const { dir } = useLang();
  const [name, setName] = useState('Untitled Animation');
  const [presetId, setPresetId] = useState('square');
  const [width, setWidth] = useState(1080);
  const [height, setHeight] = useState(1080);
  const [fps, setFps] = useState<FrameRate>(30);
  const [transparentBackground, setTransparentBackground] = useState(true);
  const [backgroundColor, setBackgroundColor] = useState('#070A10');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;

  const handleSelectPreset = (preset: ResolutionPreset) => {
    setPresetId(preset.id);
    if (preset.id !== 'custom') {
      setWidth(preset.width);
      setHeight(preset.height);
    }
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Please enter a project name.');
      return;
    }
    if (!Number.isFinite(width) || width < 64 || width > 4096) {
      setError('Width must be between 64 and 4096 pixels.');
      return;
    }
    if (!Number.isFinite(height) || height < 64 || height > 4096) {
      setError('Height must be between 64 and 4096 pixels.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await onCreate({
        name: trimmed,
        width: Math.round(width),
        height: Math.round(height),
        fps,
        backgroundColor,
        transparentBackground,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create project.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      dir={dir}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-app)]/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-project-modal-title"
    >
      <div className="w-full max-w-lg rounded-[2px] bg-[var(--bg-panel)] border border-[var(--border)] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--border)] bg-[var(--bg-elevated)]">
          <h2
            id="new-project-modal-title"
            className="font-display text-lg font-semibold text-[var(--text-main)]"
          >
            {t("New Project")}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("Close new project modal")}
            className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-[2px] border border-transparent hover:border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-panel)] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5 max-h-[82vh] overflow-y-auto">
          {/* Project Name */}
          <div>
            <label
              htmlFor="qamar-project-name"
              className="block text-sm font-medium text-[var(--text-main)] mb-1.5"
            >
              {t("Project Name")}
            </label>
            <input
              id="qamar-project-name"
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError(null);
              }}
              placeholder={t("e.g. Crescent Walk Cycle")}
              className="w-full h-11 px-3.5 rounded-[2px] bg-[var(--bg-app)] border border-[var(--border)] text-[var(--text-main)] placeholder-[var(--text-muted)]/60 focus:outline-none focus:border-[var(--accent)] transition-colors"
            />
          </div>

          {/* Resolution Presets */}
          <div>
            <span className="block text-sm font-medium text-[var(--text-main)] mb-2">
              {t("Canvas Resolution")}
            </span>
            <div className="grid grid-cols-2 gap-2.5">
              {PRESETS.map((preset) => {
                const active = presetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectPreset(preset)}
                    className={`min-h-[54px] px-3.5 py-2.5 rounded-[2px] border text-left transition-colors ${
                      active
                        ? 'bg-[var(--accent)]/18 border-[var(--accent)] text-[var(--text-main)]'
                        : 'bg-[var(--bg-elevated)] border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-main)] hover:border-[var(--accent)]/60'
                    }`}
                  >
                    <div className="font-mono text-sm font-medium text-[var(--text-main)]">
                      {t(preset.label)}
                    </div>
                    <div className="text-xs text-[var(--text-muted)] mt-0.5">{preset.ratio}</div>
                  </button>
                );
              })}
            </div>

            {presetId === 'custom' && (
              <div className="grid grid-cols-2 gap-3 mt-3">
                <div>
                  <label
                    htmlFor="qamar-custom-width"
                    className="block text-xs text-[var(--text-muted)] mb-1"
                  >
                    {t("Width (px)")}
                  </label>
                  <input
                    id="qamar-custom-width"
                    type="number"
                    min={64}
                    max={4096}
                    value={width}
                    onChange={(e) => setWidth(Number(e.target.value))}
                    className="w-full h-11 px-3 rounded-[2px] bg-[var(--bg-app)] border border-[var(--border)] font-mono text-sm text-[var(--text-main)] focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="qamar-custom-height"
                    className="block text-xs text-[var(--text-muted)] mb-1"
                  >
                    {t("Height (px)")}
                  </label>
                  <input
                    id="qamar-custom-height"
                    type="number"
                    min={64}
                    max={4096}
                    value={height}
                    onChange={(e) => setHeight(Number(e.target.value))}
                    className="w-full h-11 px-3 rounded-[2px] bg-[var(--bg-app)] border border-[var(--border)] font-mono text-sm text-[var(--text-main)] focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Frame Rate */}
          <div>
            <span className="block text-sm font-medium text-[var(--text-main)] mb-2">
              {t("Frame Rate")}
            </span>
            <div className="grid grid-cols-3 gap-2.5">
              {FPS_OPTIONS.map((rate) => {
                const active = fps === rate;
                return (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => setFps(rate)}
                    className={`min-h-[44px] rounded-[2px] border font-mono text-sm font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--on-accent)]'
                        : 'bg-[var(--bg-elevated)] border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                    }`}
                  >
                    {rate} FPS
                  </button>
                );
              })}
            </div>
          </div>

          {/* Background Color / Transparent */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm font-medium text-[var(--text-main)]">{t("Artboard Background")}</span>
              <button
                type="button"
                role="switch"
                aria-checked={transparentBackground}
                onClick={() => setTransparentBackground((v) => !v)}
                className={`min-h-[36px] px-3 rounded-[2px] border text-xs font-medium transition-colors whitespace-nowrap ${
                  transparentBackground
                    ? 'bg-[var(--accent)]/20 border-[var(--accent)] text-[var(--text-main)]'
                    : 'bg-[var(--bg-elevated)] border-[var(--border)] text-[var(--text-muted)]'
                }`}
              >
                {transparentBackground ? t('Transparent Grid: On') : t('Transparent Grid: Off')}
              </button>
            </div>

            {!transparentBackground ? (
              <div className="flex items-center gap-2.5 flex-wrap">
                {BG_SWATCHES.map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    aria-label={`Set background color ${swatch}`}
                    onClick={() => setBackgroundColor(swatch)}
                    className={`w-10 h-10 rounded-[2px] border transition-transform ${
                      backgroundColor.toLowerCase() === swatch.toLowerCase()
                        ? 'border-[var(--accent)] scale-105'
                        : 'border-[var(--border)]'
                    }`}
                    style={{ backgroundColor: swatch }}
                  />
                ))}
                <label className="flex items-center gap-2 h-10 px-3 rounded-[2px] bg-[var(--bg-elevated)] border border-[var(--border)] cursor-pointer">
                  <input
                    type="color"
                    aria-label={t("Custom background color")}
                    value={backgroundColor}
                    onChange={(e) => setBackgroundColor(e.target.value)}
                    className="w-6 h-6 bg-transparent border-0 cursor-pointer"
                  />
                  <span className="font-mono text-xs text-[var(--text-muted)] uppercase">
                    {backgroundColor}
                  </span>
                </label>
              </div>
            ) : (
              <div className="h-11 rounded-[2px] border border-[var(--border)] qamar-checkerboard flex items-center px-3.5">
                <span className="text-xs text-[var(--text-muted)]">
                  {t("Low-contrast transparency grid (#0D121D / #141C2B)")}
                </span>
              </div>
            )}
          </div>

          {error && (
            <p role="alert" className="text-sm text-[var(--rose)] bg-[var(--rose)]/10 border border-[var(--rose)]/30 rounded-[2px] px-3.5 py-2.5">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-[var(--border)]">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 rounded-[2px] border border-[var(--border)] text-sm font-medium text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-elevated)] transition-colors whitespace-nowrap"
            >
              {t("Cancel")}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[44px] px-5 rounded-[2px] bg-[var(--accent)] hover:bg-[var(--accent-strong)] border border-[var(--accent-soft)]/40 disabled:opacity-60 text-sm font-semibold text-[var(--on-accent)] transition-colors whitespace-nowrap"
            >
              {submitting ? t('Creating...') : t('Create Project')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
