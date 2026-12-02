import React, { useState } from 'react';
import { X } from 'lucide-react';
import type { FrameRate, NewProjectConfig } from '../types/qamar';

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
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#070A10]/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-project-modal-title"
    >
      <div className="w-full max-w-lg rounded-[2px] bg-[#0D121D] border border-[#222C40] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#222C40] bg-[#141C2B]">
          <h2
            id="new-project-modal-title"
            className="font-display text-lg font-semibold text-[#F8FAFC]"
          >
            New Project
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close new project modal"
            className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-[2px] border border-transparent hover:border-[#222C40] text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#0D121D] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5 max-h-[82vh] overflow-y-auto">
          {/* Project Name */}
          <div>
            <label
              htmlFor="qamar-project-name"
              className="block text-sm font-medium text-[#F8FAFC] mb-1.5"
            >
              Project Name
            </label>
            <input
              id="qamar-project-name"
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError(null);
              }}
              placeholder="e.g. Crescent Walk Cycle"
              className="w-full h-11 px-3.5 rounded-[2px] bg-[#070A10] border border-[#222C40] text-[#F8FAFC] placeholder-[#94A3B8]/60 focus:outline-none focus:border-[#8B5CF6] transition-colors"
            />
          </div>

          {/* Resolution Presets */}
          <div>
            <span className="block text-sm font-medium text-[#F8FAFC] mb-2">
              Canvas Resolution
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
                        ? 'bg-[#8B5CF6]/18 border-[#8B5CF6] text-[#F8FAFC]'
                        : 'bg-[#141C2B] border-[#222C40] text-[#94A3B8] hover:text-[#F8FAFC] hover:border-[#8B5CF6]/60'
                    }`}
                  >
                    <div className="font-mono text-sm font-medium text-[#F8FAFC]">
                      {preset.label}
                    </div>
                    <div className="text-xs text-[#94A3B8] mt-0.5">{preset.ratio}</div>
                  </button>
                );
              })}
            </div>

            {presetId === 'custom' && (
              <div className="grid grid-cols-2 gap-3 mt-3">
                <div>
                  <label
                    htmlFor="qamar-custom-width"
                    className="block text-xs text-[#94A3B8] mb-1"
                  >
                    Width (px)
                  </label>
                  <input
                    id="qamar-custom-width"
                    type="number"
                    min={64}
                    max={4096}
                    value={width}
                    onChange={(e) => setWidth(Number(e.target.value))}
                    className="w-full h-11 px-3 rounded-[2px] bg-[#070A10] border border-[#222C40] font-mono text-sm text-[#F8FAFC] focus:outline-none focus:border-[#8B5CF6]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="qamar-custom-height"
                    className="block text-xs text-[#94A3B8] mb-1"
                  >
                    Height (px)
                  </label>
                  <input
                    id="qamar-custom-height"
                    type="number"
                    min={64}
                    max={4096}
                    value={height}
                    onChange={(e) => setHeight(Number(e.target.value))}
                    className="w-full h-11 px-3 rounded-[2px] bg-[#070A10] border border-[#222C40] font-mono text-sm text-[#F8FAFC] focus:outline-none focus:border-[#8B5CF6]"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Frame Rate */}
          <div>
            <span className="block text-sm font-medium text-[#F8FAFC] mb-2">
              Frame Rate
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
                        ? 'bg-[#8B5CF6] border-[#8B5CF6] text-[#F8FAFC]'
                        : 'bg-[#141C2B] border-[#222C40] text-[#94A3B8] hover:text-[#F8FAFC]'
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
              <span className="text-sm font-medium text-[#F8FAFC]">Artboard Background</span>
              <button
                type="button"
                role="switch"
                aria-checked={transparentBackground}
                onClick={() => setTransparentBackground((v) => !v)}
                className={`min-h-[36px] px-3 rounded-[2px] border text-xs font-medium transition-colors whitespace-nowrap ${
                  transparentBackground
                    ? 'bg-[#8B5CF6]/20 border-[#8B5CF6] text-[#F8FAFC]'
                    : 'bg-[#141C2B] border-[#222C40] text-[#94A3B8]'
                }`}
              >
                {transparentBackground ? 'Transparent Grid: On' : 'Transparent Grid: Off'}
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
                        ? 'border-[#8B5CF6] scale-105'
                        : 'border-[#222C40]'
                    }`}
                    style={{ backgroundColor: swatch }}
                  />
                ))}
                <label className="flex items-center gap-2 h-10 px-3 rounded-[2px] bg-[#141C2B] border border-[#222C40] cursor-pointer">
                  <input
                    type="color"
                    aria-label="Custom background color"
                    value={backgroundColor}
                    onChange={(e) => setBackgroundColor(e.target.value)}
                    className="w-6 h-6 bg-transparent border-0 cursor-pointer"
                  />
                  <span className="font-mono text-xs text-[#94A3B8] uppercase">
                    {backgroundColor}
                  </span>
                </label>
              </div>
            ) : (
              <div className="h-11 rounded-[2px] border border-[#222C40] qamar-checkerboard flex items-center px-3.5">
                <span className="text-xs text-[#94A3B8]">
                  Low-contrast transparency grid (#0D121D / #141C2B)
                </span>
              </div>
            )}
          </div>

          {error && (
            <p role="alert" className="text-sm text-[#FB7185] bg-[#FB7185]/10 border border-[#FB7185]/30 rounded-[2px] px-3.5 py-2.5">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-[#222C40]">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 rounded-[2px] border border-[#222C40] text-sm font-medium text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#141C2B] transition-colors whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[44px] px-5 rounded-[2px] bg-[#8B5CF6] hover:bg-[#7C3AED] border border-[#A78BFA]/40 disabled:opacity-60 text-sm font-semibold text-[#F8FAFC] transition-colors whitespace-nowrap"
            >
              {submitting ? 'Creating...' : 'Create Project'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
