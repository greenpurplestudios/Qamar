import React, { useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Crosshair,
  Diamond,
  Eraser,
  Lasso,
  Link,
  Minus,
  MousePointer2,
  PaintBucket,
  Paintbrush,
  Pipette,
  Plus,
  RotateCcw,
  Sliders,
  Sparkles,
  Trash2,
  Type,
  Unlink,
  Waves,
} from 'lucide-react';
import type {
  AnimatableProperty,
  MotionModifier,
  ShaderEffect,
  TextStyle,
  ToolType,
} from '../types/qamar';
import { useProjectStore } from '../store/useProjectStore';
import { QAMAR_SWATCHES, useToolStore, type InspectorTabType } from '../store/useToolStore';
import { useTimelineStore } from '../store/useTimelineStore';
import { normalizeAngle, roundTo } from '../engine/transformMath';
import {
  ANIMATABLE_PROPERTIES,
  evaluateLayerAtFrame,
  LOOP_MODE_OPTIONS,
  sortKeyframes,
} from '../engine/animationEvaluator';
import {
  BLEND_MODE_OPTIONS,
  evaluateShaderEffectAtFrame,
  SHADER_EFFECT_CATALOG,
  SHADER_EFFECT_LIST,
} from '../engine/shaderFilters';
import { DEFAULT_TEXT_STYLE, QAMAR_FONTS } from '../engine/textRenderer';

function sliderPct(value: number, min: number, max: number): string {
  const pct = ((value - min) / Math.max(1e-5, max - min)) * 100;
  return `${Math.max(0, Math.min(100, pct))}%`;
}

interface StepperRowProps {
  id: string;
  label: string;
  value: number;
  unit?: string;
  step?: number;
  min?: number;
  max?: number;
  disabled?: boolean;
  keyframeState?: 'none' | 'animated' | 'active';
  onToggleKeyframe?: () => void;
  onChange: (next: number) => void;
}

/**
 * Full-width horizontal Drag-Scrub Value Bar:
 * - Drag left/right anywhere across the bar to scrub values smoothly
 * - Tap the bar (or input) to type exact numbers
 * - Includes fine - / + step buttons and keyframe diamond toggle
 */
const NumericStepper: React.FC<StepperRowProps> = ({
  id,
  label,
  value,
  unit = '',
  step = 1,
  min = -4000,
  max = 4000,
  disabled,
  keyframeState = 'none',
  onToggleKeyframe,
  onChange,
}) => {
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const scrubRef = React.useRef<{
    pointerId: number;
    startX: number;
    startValue: number;
    moved: boolean;
  } | null>(null);
  const [isScrubbing, setIsScrubbing] = useState(false);

  const clampVal = (v: number) => Math.max(min, Math.min(max, roundTo(v, 2)));
  const fillPct = Math.max(
    4,
    Math.min(100, ((value - min) / Math.max(1, max - min)) * 100)
  );

  return (
    <div
      className="w-full flex items-center gap-1.5"
      data-testid={`scrub-value-bar-${id}`}
    >
      {onToggleKeyframe && (
        <button
          type="button"
          disabled={disabled}
          onClick={onToggleKeyframe}
          aria-label={`Toggle ${label} keyframe`}
          title={`Toggle ${label} keyframe at current frame`}
          className={`min-w-[38px] min-h-[42px] flex items-center justify-center rounded-[2px] border transition-colors shrink-0 ${
            keyframeState === 'active'
              ? 'text-[var(--amber)] bg-[var(--amber)]/15 border-[var(--amber)]'
              : keyframeState === 'animated'
              ? 'text-[var(--amber)]/70 bg-[var(--bg-app)] border-[var(--border)] hover:text-[var(--amber)] hover:border-[var(--amber)]'
              : 'text-[var(--text-muted)]/60 bg-[var(--bg-app)] border-[var(--border)] hover:text-[var(--amber)]'
          }`}
        >
          <Diamond
            className={`w-3.5 h-3.5 ${keyframeState === 'active' ? 'fill-[var(--amber)]' : ''}`}
          />
        </button>
      )}

      {/* Full-Width Horizontal Drag-Scrub Surface */}
      <div
        onPointerDown={(e) => {
          if (disabled) return;
          const target = e.target as HTMLElement;
          if (target.tagName === 'BUTTON' || target.closest('button')) return;
          if (target.tagName === 'INPUT' && document.activeElement === target) return;

          e.currentTarget.setPointerCapture(e.pointerId);
          scrubRef.current = {
            pointerId: e.pointerId,
            startX: e.clientX,
            startValue: Number.isFinite(value) ? value : 0,
            moved: false,
          };
        }}
        onPointerMove={(e) => {
          const st = scrubRef.current;
          if (!st || st.pointerId !== e.pointerId || disabled) return;
          const dx = e.clientX - st.startX;
          if (!st.moved && Math.abs(dx) > 4) {
            st.moved = true;
            setIsScrubbing(true);
            if (document.activeElement === inputRef.current) {
              inputRef.current?.blur();
            }
          }
          if (st.moved) {
            const deltaSteps = Math.round(dx / 3);
            onChange(clampVal(st.startValue + deltaSteps * step));
          }
        }}
        onPointerUp={(e) => {
          const st = scrubRef.current;
          if (!st || st.pointerId !== e.pointerId) return;
          const wasMoved = st.moved;
          scrubRef.current = null;
          setIsScrubbing(false);
          if (!wasMoved && !disabled) {
            inputRef.current?.focus();
            inputRef.current?.select();
          }
        }}
        onPointerCancel={() => {
          scrubRef.current = null;
          setIsScrubbing(false);
        }}
        className={`relative flex-1 min-w-0 min-h-[42px] px-2.5 rounded-[2px] bg-[var(--bg-app)] border transition-colors flex items-center justify-between gap-2 cursor-ew-resize touch-none select-none overflow-hidden ${
          isScrubbing
            ? 'border-[var(--accent)] bg-[var(--bg-elevated)]/70'
            : 'border-[var(--border)] hover:border-[var(--accent)]/60'
        }`}
      >
        {/* Subtle bottom horizontal scrub fill bar */}
        <div
          style={{ width: `${fillPct}%` }}
          className="pointer-events-none absolute bottom-0 left-0 h-[2px] bg-[var(--accent)]/70 transition-all duration-75"
        />

        <div className="flex items-center gap-1.5 min-w-0">
          <label
            htmlFor={id}
            className="text-xs font-medium text-[var(--text-main)] truncate cursor-ew-resize"
          >
            {label}
          </label>
          <span className="font-mono text-[9px] uppercase tracking-wider text-[var(--text-muted)] px-1 py-0.5 rounded-[2px] bg-[var(--bg-elevated)] border border-[var(--border)] shrink-0">
            ‹ Scrub ›
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange(clampVal(value - step))}
            aria-label={`Decrease ${label}`}
            className="min-h-[30px] min-w-[28px] flex items-center justify-center rounded-[2px] bg-[var(--bg-elevated)] border border-[var(--border)] text-[var(--text-main)] hover:border-[var(--accent)] disabled:opacity-40 transition-colors"
          >
            <Minus className="w-3 h-3" />
          </button>

          <div className="relative flex items-center">
            <input
              ref={inputRef}
              id={id}
              type="number"
              disabled={disabled}
              value={Number.isFinite(value) ? roundTo(value, 1) : 0}
              step={step}
              onChange={(e) => {
                const parsed = Number(e.target.value);
                if (Number.isFinite(parsed)) onChange(parsed);
              }}
              className="w-[78px] h-[30px] px-1.5 pr-5 rounded-[2px] bg-[var(--bg-panel)] border border-[var(--border)] font-mono text-xs text-right text-[var(--text-main)] focus:outline-none focus:border-[var(--accent)] disabled:opacity-40"
            />
            {unit && (
              <span className="pointer-events-none absolute right-1.5 text-[10px] font-mono text-[var(--text-muted)]">
                {unit}
              </span>
            )}
          </div>

          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange(clampVal(value + step))}
            aria-label={`Increase ${label}`}
            className="min-h-[30px] min-w-[28px] flex items-center justify-center rounded-[2px] bg-[var(--bg-elevated)] border border-[var(--border)] text-[var(--text-main)] hover:border-[var(--accent)] disabled:opacity-40 transition-colors"
          >
            <Plus className="w-3 h-3" />
          </button>
        </div>
      </div>
    </div>
  );
};

interface SliderRowProps {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  displayValue: string;
  onPointerDown?: () => void;
  onChange: (next: number) => void;
}

const QamarSliderRow: React.FC<SliderRowProps> = ({
  id,
  label,
  value,
  min,
  max,
  step = 1,
  displayValue,
  onPointerDown,
  onChange,
}) => (
  <div className="space-y-1.5">
    <div className="flex items-center justify-between text-xs">
      <label htmlFor={id} className="text-[var(--text-muted)]">
        {label}
      </label>
      <span className="font-mono text-[11px] text-[var(--text-main)] px-2 py-0.5 rounded-[2px] bg-[var(--bg-app)] border border-[var(--border)]">
        {displayValue}
      </span>
    </div>
    <input
      id={id}
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onPointerDown={onPointerDown}
      onChange={(e) => onChange(Number(e.target.value))}
      style={{ '--slider-pct': sliderPct(value, min, max) } as React.CSSProperties}
      className="qamar-slider w-full"
    />
  </div>
);

const INSPECTOR_TABS: Array<{ id: InspectorTabType; label: string }> = [
  { id: 'transform', label: 'Move & Transform' },
  { id: 'blend', label: 'Blend & Opacity' },
  { id: 'effects', label: 'Effects' },
  { id: 'draw', label: 'Draw / Edit' },
];

const DRAW_TOOLS: Array<{ id: ToolType; label: string; short: string; hint: string; icon: React.ReactNode }> = [
  { id: 'brush', label: 'Brush (B)', short: 'Brush', hint: 'Brush: one finger paints on the selected paint layer.', icon: <Paintbrush className="w-4 h-4" /> },
  { id: 'eraser', label: 'Eraser (E)', short: 'Erase', hint: 'Eraser: removes pixels from the selected paint layer.', icon: <Eraser className="w-4 h-4" /> },
  { id: 'lasso', label: 'Lasso Select (L)', short: 'Lasso', hint: 'Lasso: draw around pixels to lift them onto a new layer you can transform.', icon: <Lasso className="w-4 h-4" /> },
  { id: 'eyedropper', label: 'Eyedropper (I)', short: 'Pick', hint: 'Eyedropper: tap the canvas to pick a colour into the brush.', icon: <Pipette className="w-4 h-4" /> },
  { id: 'fill', label: 'Bucket Fill (G)', short: 'Fill', hint: 'Bucket Fill: tap an area of a paint layer to flood it with the brush colour.', icon: <PaintBucket className="w-4 h-4" /> },
  { id: 'select', label: 'Select (V)', short: 'Select', hint: 'Select: tap layers, drag to move, use handles to scale and rotate.', icon: <MousePointer2 className="w-4 h-4" /> },
];

const PIVOT_PRESETS: Array<{ id: string; label: string; fx: number; fy: number }> = [
  { id: 'tl', label: 'Top Left', fx: 0, fy: 0 },
  { id: 'tc', label: 'Top Center', fx: 0.5, fy: 0 },
  { id: 'tr', label: 'Top Right', fx: 1, fy: 0 },
  { id: 'ml', label: 'Middle Left', fx: 0, fy: 0.5 },
  { id: 'mc', label: 'Center', fx: 0.5, fy: 0.5 },
  { id: 'mr', label: 'Middle Right', fx: 1, fy: 0.5 },
  { id: 'bl', label: 'Bottom Left', fx: 0, fy: 1 },
  { id: 'bc', label: 'Bottom Center', fx: 0.5, fy: 1 },
  { id: 'br', label: 'Bottom Right', fx: 1, fy: 1 },
];

const PROPERTY_LABELS: Record<AnimatableProperty, string> = {
  x: 'Pos X',
  y: 'Pos Y',
  scaleX: 'Scale X',
  scaleY: 'Scale Y',
  rotation: 'Rotation',
  skewX: 'Skew X',
  skewY: 'Skew Y',
  opacity: 'Opacity',
  anchorX: 'Pivot X',
  anchorY: 'Pivot Y',
};

const ToggleRow: React.FC<{
  label: string;
  hint: string;
  active: boolean;
  disabled?: boolean;
  onToggle: () => void;
}> = ({ label, hint, active, disabled, onToggle }) => (
  <button
    type="button"
    disabled={disabled}
    onClick={onToggle}
    aria-pressed={active}
    className="w-full min-h-[44px] px-3 py-1.5 rounded-[2px] bg-[var(--bg-app)] border border-[var(--border)] hover:border-[var(--accent)] flex items-center justify-between gap-3 text-left transition-colors disabled:opacity-40"
  >
    <span className="min-w-0">
      <span className="block text-xs font-semibold text-[var(--text-main)]">{label}</span>
      <span className="block text-[10px] text-[var(--text-muted)] truncate">{hint}</span>
    </span>
    <span
      className={`shrink-0 font-mono text-[10px] font-semibold px-1.5 py-0.5 border ${
        active
          ? 'border-[var(--mint)] text-[var(--mint)]'
          : 'border-[var(--border)] text-[var(--text-muted)]'
      }`}
    >
      {active ? 'ON' : 'OFF'}
    </span>
  </button>
);

export const InspectorPanel: React.FC = () => {
  const activeTool = useToolStore((s) => s.activeTool);
  const setActiveTool = useToolStore((s) => s.setActiveTool);
  const brush = useToolStore((s) => s.brush);
  const setBrushColor = useToolStore((s) => s.setBrushColor);
  const setBrushSize = useToolStore((s) => s.setBrushSize);
  const setBrushOpacity = useToolStore((s) => s.setBrushOpacity);
  const lockUniformScale = useToolStore((s) => s.lockUniformScale);
  const setLockUniformScale = useToolStore((s) => s.setLockUniformScale);
  const activeTab = useToolStore((s) => s.inspectorTab);
  const setActiveTab = useToolStore((s) => s.setInspectorTab);
  const showCanvasNudgePad = useToolStore((s) => s.showCanvasNudgePad);
  const toggleCanvasNudgePad = useToolStore((s) => s.toggleCanvasNudgePad);

  const activeProject = useProjectStore((s) => s.activeProject);
  const compositionStack = useProjectStore((s) => s.compositionStack);
  const selectedLayerId = useProjectStore((s) => s.selectedLayerId);
  const updateLayer = useProjectStore((s) => s.updateLayer);
  const updateTextStyle = useProjectStore((s) => s.updateTextStyle);
  const updateLayerTransform = useProjectStore((s) => s.updateLayerTransform);
  const repositionLayerAnchor = useProjectStore((s) => s.repositionLayerAnchor);
  const nudgeSelectedLayer = useProjectStore((s) => s.nudgeSelectedLayer);
  const addPaintLayer = useProjectStore((s) => s.addPaintLayer);
  const addTextLayer = useProjectStore((s) => s.addTextLayer);
  const toggleKeyframeAtFrame = useProjectStore((s) => s.toggleKeyframeAtFrame);
  const addMotionModifier = useProjectStore((s) => s.addMotionModifier);
  const updateMotionModifier = useProjectStore((s) => s.updateMotionModifier);
  const removeMotionModifier = useProjectStore((s) => s.removeMotionModifier);
  const addShaderEffect = useProjectStore((s) => s.addShaderEffect);
  const updateShaderEffect = useProjectStore((s) => s.updateShaderEffect);
  const updateShaderEffectParam = useProjectStore((s) => s.updateShaderEffectParam);
  const removeShaderEffect = useProjectStore((s) => s.removeShaderEffect);
  const toggleShaderEffectKeyframe = useProjectStore((s) => s.toggleShaderEffectKeyframe);
  const pushHistorySnapshot = useProjectStore((s) => s.pushHistorySnapshot);
  const setPropertyLoopMode = useProjectStore((s) => s.setPropertyLoopMode);
  const setLayerParent = useProjectStore((s) => s.setLayerParent);

  const currentFrame = useTimelineStore((s) => s.currentFrame);
  const openGraphEditor = useTimelineStore((s) => s.openGraphEditor);

  const [effectsSection, setEffectsSection] = useState<'shaders' | 'motion'>('shaders');
  const [nudgeStep, setNudgeStep] = useState<1 | 10>(1);

  if (!activeProject) return null;
  const activeCompId =
    compositionStack[compositionStack.length - 1] ?? activeProject.rootCompositionId;
  const comp = activeProject.compositions[activeCompId];
  const layer = comp?.layers.find((l) => l.id === selectedLayerId) ?? null;

  const isBrushMode =
    activeTool === 'brush' ||
    activeTool === 'eraser' ||
    activeTool === 'fill' ||
    activeTool === 'eyedropper';
  const evaluated = layer ? evaluateLayerAtFrame(layer, currentFrame, activeProject.fps) : null;

  const loopableProps: AnimatableProperty[] = layer
    ? ANIMATABLE_PROPERTIES.filter((p) => (layer.keyframes?.[p]?.length ?? 0) >= 2)
    : [];

  const getKfState = (prop: AnimatableProperty): 'none' | 'animated' | 'active' => {
    if (!layer) return 'none';
    const track = layer.keyframes?.[prop];
    if (!track || track.length === 0) return 'none';
    return track.some((k) => k.frame === currentFrame) ? 'active' : 'animated';
  };

  const renderModifierCard = (mod: MotionModifier) => {
    if (!layer) return null;
    const title =
      mod.type === 'swing'
        ? 'Swing / Pendulum'
        : mod.type === 'oscillate'
        ? 'Oscillate / Float'
        : 'Wiggle / Shake';

    return (
      <div
        key={mod.id}
        className="rounded-[2px] bg-[var(--bg-elevated)] border border-[var(--border)] p-3 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Waves className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
            <span className="text-xs font-semibold text-[var(--text-main)] truncate">
              {title}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() =>
                updateMotionModifier(layer.id, mod.id, { enabled: !mod.enabled }, true)
              }
              aria-pressed={mod.enabled}
              aria-label={`Toggle ${title}`}
              className={`px-2 py-0.5 rounded-[2px] text-[10px] font-semibold border transition-colors ${
                mod.enabled
                  ? 'bg-[var(--mint)]/18 border-[var(--mint)] text-[var(--mint)]'
                  : 'bg-[var(--bg-app)] border-[var(--border)] text-[var(--text-muted)]'
              }`}
            >
              {mod.enabled ? 'On' : 'Off'}
            </button>
            <button
              type="button"
              onClick={() => removeMotionModifier(layer.id, mod.id)}
              aria-label={`Remove ${title}`}
              className="w-7 h-7 flex items-center justify-center rounded-[2px] border border-transparent hover:border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--rose)] hover:bg-[var(--bg-panel)]"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {mod.type === 'swing' && (
          <div className="space-y-2.5">
            <QamarSliderRow
              id={`${mod.id}-freq`}
              label="Frequency"
              value={mod.frequency}
              min={0.1}
              max={4}
              step={0.05}
              displayValue={`${mod.frequency.toFixed(2)} Hz`}
              onPointerDown={() => pushHistorySnapshot('Edit Swing Frequency')}
              onChange={(v) => updateMotionModifier(layer.id, mod.id, { frequency: v })}
            />
            <QamarSliderRow
              id={`${mod.id}-min`}
              label="Min Angle"
              value={mod.minAngle}
              min={-90}
              max={0}
              step={1}
              displayValue={`${mod.minAngle}°`}
              onPointerDown={() => pushHistorySnapshot('Edit Swing Angle')}
              onChange={(v) => updateMotionModifier(layer.id, mod.id, { minAngle: v })}
            />
            <QamarSliderRow
              id={`${mod.id}-max`}
              label="Max Angle"
              value={mod.maxAngle}
              min={0}
              max={90}
              step={1}
              displayValue={`${mod.maxAngle}°`}
              onPointerDown={() => pushHistorySnapshot('Edit Swing Angle')}
              onChange={(v) => updateMotionModifier(layer.id, mod.id, { maxAngle: v })}
            />
            <QamarSliderRow
              id={`${mod.id}-phase`}
              label="Phase Offset"
              value={mod.phase}
              min={-180}
              max={180}
              step={5}
              displayValue={`${mod.phase}°`}
              onPointerDown={() => pushHistorySnapshot('Edit Swing Phase')}
              onChange={(v) => updateMotionModifier(layer.id, mod.id, { phase: v })}
            />
          </div>
        )}

        {mod.type === 'oscillate' && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--text-muted)]">Axis</span>
              <div className="flex items-center gap-1 bg-[var(--bg-app)] p-0.5 rounded-[2px] border border-[var(--border)]">
                {(['y', 'x', 'both'] as const).map((axis) => (
                  <button
                    key={axis}
                    type="button"
                    onClick={() => updateMotionModifier(layer.id, mod.id, { axis }, true)}
                    className={`px-2 py-0.5 rounded-[2px] font-mono text-[11px] uppercase transition-colors ${
                      mod.axis === axis
                        ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                    }`}
                  >
                    {axis}
                  </button>
                ))}
              </div>
            </div>
            <QamarSliderRow
              id={`${mod.id}-freq`}
              label="Frequency"
              value={mod.frequency}
              min={0.1}
              max={4}
              step={0.05}
              displayValue={`${mod.frequency.toFixed(2)} Hz`}
              onPointerDown={() => pushHistorySnapshot('Edit Oscillate Frequency')}
              onChange={(v) => updateMotionModifier(layer.id, mod.id, { frequency: v })}
            />
            <QamarSliderRow
              id={`${mod.id}-amp`}
              label="Amplitude"
              value={mod.amplitude}
              min={2}
              max={160}
              step={2}
              displayValue={`${mod.amplitude} px`}
              onPointerDown={() => pushHistorySnapshot('Edit Oscillate Amplitude')}
              onChange={(v) => updateMotionModifier(layer.id, mod.id, { amplitude: v })}
            />
            <QamarSliderRow
              id={`${mod.id}-phase`}
              label="Phase Offset"
              value={mod.phase}
              min={-180}
              max={180}
              step={5}
              displayValue={`${mod.phase}°`}
              onPointerDown={() => pushHistorySnapshot('Edit Oscillate Phase')}
              onChange={(v) => updateMotionModifier(layer.id, mod.id, { phase: v })}
            />
          </div>
        )}

        {mod.type === 'wiggle' && (
          <div className="space-y-2.5">
            <QamarSliderRow
              id={`${mod.id}-freq`}
              label="Speed / Freq"
              value={mod.frequency}
              min={0.5}
              max={15}
              step={0.5}
              displayValue={`${mod.frequency.toFixed(1)} Hz`}
              onPointerDown={() => pushHistorySnapshot('Edit Wiggle Frequency')}
              onChange={(v) => updateMotionModifier(layer.id, mod.id, { frequency: v })}
            />
            <QamarSliderRow
              id={`${mod.id}-pos`}
              label="Position Shake"
              value={mod.posAmplitude}
              min={0}
              max={60}
              step={1}
              displayValue={`${mod.posAmplitude} px`}
              onPointerDown={() => pushHistorySnapshot('Edit Wiggle Position')}
              onChange={(v) => updateMotionModifier(layer.id, mod.id, { posAmplitude: v })}
            />
            <QamarSliderRow
              id={`${mod.id}-rot`}
              label="Rotation Shake"
              value={mod.rotAmplitude}
              min={0}
              max={25}
              step={0.5}
              displayValue={`${mod.rotAmplitude}°`}
              onPointerDown={() => pushHistorySnapshot('Edit Wiggle Rotation')}
              onChange={(v) => updateMotionModifier(layer.id, mod.id, { rotAmplitude: v })}
            />
          </div>
        )}
      </div>
    );
  };

  const renderShaderCard = (fx: ShaderEffect) => {
    if (!layer) return null;
    const meta = SHADER_EFFECT_CATALOG[fx.type];
    const evalParams = evaluateShaderEffectAtFrame(fx, currentFrame);
    const glowSwatches = ['#8B5CF6', '#FBBF24', '#34D399', '#38BDF8', '#F472B6', '#F8FAFC'];

    return (
      <div
        key={fx.id}
        data-testid={`shader-card-${fx.type}`}
        className="rounded-[2px] bg-[var(--bg-elevated)] border border-[var(--border)] p-3 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="w-3.5 h-3.5 text-[var(--mint)] shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[var(--text-main)] truncate">
                {meta.label}
              </div>
              <div className="text-[10px] text-[var(--text-muted)]">{meta.shortTag}</div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() =>
                updateShaderEffect(layer.id, fx.id, { enabled: !fx.enabled }, true)
              }
              aria-pressed={fx.enabled}
              aria-label={`Toggle ${meta.label}`}
              className={`px-2 py-0.5 rounded-[2px] text-[10px] font-semibold border transition-colors ${
                fx.enabled
                  ? 'bg-[var(--mint)]/18 border-[var(--mint)] text-[var(--mint)]'
                  : 'bg-[var(--bg-app)] border-[var(--border)] text-[var(--text-muted)]'
              }`}
            >
              {fx.enabled ? 'On' : 'Off'}
            </button>
            <button
              type="button"
              onClick={() => removeShaderEffect(layer.id, fx.id)}
              aria-label={`Remove ${meta.label}`}
              className="w-7 h-7 flex items-center justify-center rounded-[2px] border border-transparent hover:border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--rose)] hover:bg-[var(--bg-panel)]"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Optional Aura / Bloom Color Picker */}
        {meta.hasColor && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs text-[var(--text-muted)]">Glow Color</span>
              <label className="flex items-center gap-1.5 px-2 py-0.5 rounded-[2px] bg-[var(--bg-app)] border border-[var(--border)] cursor-pointer">
                <input
                  type="color"
                  aria-label={`${meta.label} color`}
                  value={fx.color ?? meta.defaultColor ?? '#8B5CF6'}
                  onChange={(e) =>
                    updateShaderEffect(layer.id, fx.id, { color: e.target.value }, true)
                  }
                  className="w-4 h-4 bg-transparent border-0 cursor-pointer"
                />
                <span className="font-mono text-[11px] text-[var(--text-main)] uppercase">
                  {fx.color ?? meta.defaultColor}
                </span>
              </label>
            </div>
            <div className="grid grid-cols-6 gap-1">
              {glowSwatches.map((sw) => (
                <button
                  key={sw}
                  type="button"
                  aria-label={`Set glow color ${sw}`}
                  onClick={() => updateShaderEffect(layer.id, fx.id, { color: sw }, true)}
                  className={`h-5 rounded-[2px] border transition-transform ${
                    (fx.color ?? '').toLowerCase() === sw.toLowerCase()
                      ? 'border-[var(--text-main)] scale-105'
                      : 'border-[var(--border)]'
                  }`}
                  style={{ backgroundColor: sw }}
                />
              ))}
            </div>
          </div>
        )}

        {/* Animatable Keyframeable Shader Parameters */}
        <div className="space-y-2.5">
          {meta.params.map((spec) => {
            const val = evalParams[spec.key] ?? spec.defaultValue;
            const track = sortKeyframes(fx.keyframes?.[spec.key] ?? []);
            const hasKeyHere = track.some((k) => k.frame === currentFrame);
            const hasAny = track.length > 0;
            const formatted =
              spec.step < 0.1
                ? val.toFixed(2)
                : spec.step < 1
                ? val.toFixed(1)
                : Math.round(val).toString();

            return (
              <div key={spec.key} className="space-y-1">
                <div className="flex items-center justify-between gap-1.5 text-xs">
                  <div className="flex items-center gap-1 min-w-0">
                    <button
                      type="button"
                      onClick={() =>
                        toggleShaderEffectKeyframe(layer.id, fx.id, spec.key, currentFrame)
                      }
                      aria-label={`Toggle ${meta.label} ${spec.label} keyframe`}
                      title={`Keyframe ${spec.label} at F ${currentFrame}`}
                      className={`w-5 h-5 flex items-center justify-center rounded-[2px] transition-colors shrink-0 ${
                        hasKeyHere
                          ? 'text-[var(--amber)] bg-[var(--amber)]/15'
                          : hasAny
                          ? 'text-[var(--amber)]/65 hover:text-[var(--amber)]'
                          : 'text-[var(--text-muted)]/50 hover:text-[var(--amber)]'
                      }`}
                    >
                      <Diamond
                        className={`w-2.5 h-2.5 ${hasKeyHere ? 'fill-[var(--amber)]' : ''}`}
                      />
                    </button>
                    <label
                      htmlFor={`${fx.id}-${spec.key}`}
                      className={`truncate ${hasAny ? 'text-[var(--text-main)]' : 'text-[var(--text-muted)]'}`}
                    >
                      {spec.label}
                    </label>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {hasAny && (
                      <button
                        type="button"
                        onClick={() => {
                          const target =
                            [...track].reverse().find((k) => k.frame <= currentFrame) ??
                            track[0];
                          openGraphEditor({
                            layerId: layer.id,
                            effectId: fx.id,
                            property: spec.key,
                            keyframeId: target.id,
                          });
                        }}
                        aria-label={`Edit ${spec.label} easing curve`}
                        title="Open Wave/Bounce Graph Editor"
                        className="h-5 px-1.5 rounded-[2px] bg-[var(--accent)]/20 hover:bg-[var(--accent)] border border-[var(--accent)]/40 text-[10px] text-[var(--accent-soft)] hover:text-[var(--on-accent)] transition-colors"
                      >
                        Curve
                      </button>
                    )}
                    <span className="font-mono text-[11px] text-[var(--text-main)] px-1.5 py-0.5 rounded-[2px] bg-[var(--bg-app)] border border-[var(--border)]">
                      {formatted}
                      {spec.unit}
                    </span>
                  </div>
                </div>

                <input
                  id={`${fx.id}-${spec.key}`}
                  type="range"
                  min={spec.min}
                  max={spec.max}
                  step={spec.step}
                  value={val}
                  onPointerDown={() => pushHistorySnapshot(`Edit ${meta.label} ${spec.label}`)}
                  onChange={(e) =>
                    updateShaderEffectParam(layer.id, fx.id, spec.key, Number(e.target.value))
                  }
                  style={{ '--slider-pct': sliderPct(val, spec.min, spec.max) } as React.CSSProperties}
                  className="qamar-slider w-full"
                />
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const textStyle: TextStyle = layer?.textStyle ?? DEFAULT_TEXT_STYLE;
  const totalEffectsCount = (layer?.effects?.length ?? 0) + (layer?.modifiers?.length ?? 0);

  return (
    <div
      className="flex flex-col h-full min-h-0 bg-[var(--bg-panel)]"
      data-testid="inspector-panel"
    >
      {/* Inspector Tab Bar */}
      <div
        className="grid grid-cols-4 border-b border-[var(--border)] bg-[var(--bg-elevated)] shrink-0"
        role="tablist"
        aria-label="Layer property sections"
      >
        {INSPECTOR_TABS.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`relative min-h-[40px] px-1 border-r last:border-r-0 border-[var(--border)] text-[10px] font-semibold tracking-[0.08em] uppercase inline-flex items-center justify-center gap-1 transition-colors ${
                active
                  ? 'bg-[var(--bg-panel)] text-[var(--text-main)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
              }`}
            >
              {active && <span className="absolute inset-x-0 top-0 h-[2px] bg-[var(--accent)]" />}
              <span className="truncate">{tab.label}</span>
              {tab.id === 'effects' && totalEffectsCount > 0 && (
                <span className="font-mono tabular-nums text-[9px] px-1 border border-[var(--border)] text-[var(--mint)]">
                  {totalEffectsCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Scrollable Inspector Body */}
      <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-[var(--border)]">
        {/* TAB 4 (part 1): DRAW TOOLS + BRUSH SETTINGS */}
        {activeTab === 'draw' && (
          <section className="p-4 space-y-2" data-testid="draw-tools-panel">
            <h3 className="qamar-micro">Draw &amp; Edit Tools</h3>
            <div className="grid grid-cols-6 gap-1">
              {DRAW_TOOLS.map((tool) => {
                const active = activeTool === tool.id;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => setActiveTool(tool.id)}
                    aria-pressed={active}
                    aria-label={tool.label}
                    title={tool.label}
                    className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-[2px] border transition-colors ${
                      active
                        ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--on-accent)]'
                        : 'bg-[var(--bg-app)] border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                    }`}
                  >
                    {tool.icon}
                    <span className="text-[8px] font-semibold uppercase tracking-[0.08em]">{tool.short}</span>
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-[var(--text-muted)] leading-snug">
              {DRAW_TOOLS.find((t) => t.id === activeTool)?.hint ??
                'Pick a tool. One finger draws; two fingers pan, pinch-zoom and rotate the canvas.'}
            </p>
          </section>
        )}

        {activeTab === 'draw' && isBrushMode && (
          <section className="p-4 space-y-3.5 bg-[var(--bg-panel)]">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                {activeTool === 'brush' ? (
                  <Paintbrush className="w-4 h-4 text-[var(--accent)]" />
                ) : (
                  <Eraser className="w-4 h-4 text-[var(--accent)]" />
                )}
                <h3 className="qamar-micro">
                  {activeTool === 'brush' ? 'Brush Settings' : 'Eraser Settings'}
                </h3>
              </div>
              {layer && (layer.type === 'paint' || layer.type === 'image') ? (
                <button
                  type="button"
                  onClick={() =>
                    updateLayer(
                      layer.id,
                      { alphaLock: !layer.alphaLock },
                      true,
                      'Toggle Alpha Lock'
                    )
                  }
                  aria-pressed={layer.alphaLock}
                  className={`min-h-[30px] px-2.5 rounded-[2px] border text-xs font-medium transition-colors ${
                    layer.alphaLock
                      ? 'bg-[var(--mint)]/20 border-[var(--mint)] text-[var(--mint)]'
                      : 'bg-[var(--bg-elevated)] border-[var(--border)] text-[var(--text-muted)]'
                  }`}
                >
                  Alpha Lock {layer.alphaLock ? 'On' : 'Off'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => addPaintLayer()}
                  className="min-h-[30px] px-2.5 rounded-[2px] bg-[var(--bg-elevated)] border border-[var(--border)] hover:border-[var(--accent)] text-xs font-medium text-[var(--text-main)]"
                >
                  + Paint Layer
                </button>
              )}
            </div>

            {activeTool !== 'eraser' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[var(--text-muted)]">Color</span>
                  <label className="flex items-center gap-2 px-2 py-1 rounded-[2px] bg-[var(--bg-app)] border border-[var(--border)] cursor-pointer">
                    <input
                      type="color"
                      aria-label="Brush color picker"
                      value={brush.color}
                      onChange={(e) => setBrushColor(e.target.value)}
                      className="w-5 h-5 bg-transparent border-0 cursor-pointer"
                    />
                    <span className="font-mono text-xs text-[var(--text-main)] uppercase">
                      {brush.color}
                    </span>
                  </label>
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {QAMAR_SWATCHES.map((swatch) => (
                    <button
                      key={swatch}
                      type="button"
                      aria-label={`Select brush color ${swatch}`}
                      onClick={() => setBrushColor(swatch)}
                      className={`h-8 rounded-[2px] border transition-transform ${
                        brush.color.toLowerCase() === swatch.toLowerCase()
                          ? 'border-[var(--accent)] scale-105'
                          : 'border-[var(--border)]'
                      }`}
                      style={{ backgroundColor: swatch }}
                    />
                  ))}
                </div>
              </div>
            )}

            <QamarSliderRow
              id="brush-size-slider"
              label="Size"
              value={brush.size}
              min={1}
              max={120}
              displayValue={`${brush.size}px`}
              onChange={setBrushSize}
            />

            <QamarSliderRow
              id="brush-opacity-slider"
              label="Opacity"
              value={Math.round(brush.opacity * 100)}
              min={5}
              max={100}
              displayValue={`${Math.round(brush.opacity * 100)}%`}
              onChange={(v) => setBrushOpacity(v / 100)}
            />
          </section>
        )}

        {/* TAB 1: TRANSFORM & KEYFRAME CONTROLS */}
        {activeTab === 'transform' && (
          <section className="p-4 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sliders className="w-4 h-4 text-[var(--accent)]" />
                <h3 className="qamar-micro">
                  Transform
                </h3>
              </div>
              {layer && (
                <span className="text-xs text-[var(--text-muted)] truncate max-w-[130px]">
                  {layer.name}
                </span>
              )}
            </div>

            {!layer || !evaluated ? (
              <p className="text-xs text-[var(--text-muted)] py-2">
                Select a layer on the canvas or in the Layers list to edit position, scale, rotation, and pivot.
              </p>
            ) : (
              <>
                {/* Precision 1px Nudge Pad */}
                <div className="rounded-[2px] bg-[var(--bg-app)] border border-[var(--border)] p-3">
                  <div className="flex items-center justify-between gap-1.5 mb-2.5">
                    <span className="text-xs font-medium text-[var(--text-muted)]">
                      Precision Nudge Pad
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={toggleCanvasNudgePad}
                        aria-pressed={showCanvasNudgePad}
                        className={`px-2 py-0.5 rounded-[2px] font-mono text-[10px] border transition-colors ${
                          showCanvasNudgePad
                            ? 'bg-[var(--accent)]/20 border-[var(--accent)] text-[var(--text-main)]'
                            : 'bg-[var(--bg-panel)] border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                        }`}
                      >
                        {showCanvasNudgePad ? 'On Canvas' : 'Pin Corner'}
                      </button>
                      <div className="flex items-center gap-1 bg-[var(--bg-panel)] p-0.5 rounded-[2px] border border-[var(--border)]">
                        <button
                          type="button"
                          onClick={() => setNudgeStep(1)}
                          className={`px-2 py-0.5 rounded-[2px] font-mono text-[11px] transition-colors ${
                            nudgeStep === 1
                              ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                              : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                          }`}
                        >
                          1px
                        </button>
                        <button
                          type="button"
                          onClick={() => setNudgeStep(10)}
                          className={`px-2 py-0.5 rounded-[2px] font-mono text-[11px] transition-colors ${
                            nudgeStep === 10
                              ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                              : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                          }`}
                        >
                          10px
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 max-w-[168px] mx-auto">
                    <div />
                    <button
                      type="button"
                      disabled={layer.locked}
                      onClick={() => nudgeSelectedLayer(0, -nudgeStep)}
                      aria-label={`Nudge up ${nudgeStep}px`}
                      className="min-h-[42px] flex items-center justify-center rounded-[2px] bg-[var(--bg-elevated)] hover:bg-[var(--accent)] border border-[var(--border)] text-[var(--on-accent)] disabled:opacity-40 transition-colors"
                    >
                      <ChevronUp className="w-5 h-5" />
                    </button>
                    <div />

                    <button
                      type="button"
                      disabled={layer.locked}
                      onClick={() => nudgeSelectedLayer(-nudgeStep, 0)}
                      aria-label={`Nudge left ${nudgeStep}px`}
                      className="min-h-[42px] flex items-center justify-center rounded-[2px] bg-[var(--bg-elevated)] hover:bg-[var(--accent)] border border-[var(--border)] text-[var(--on-accent)] disabled:opacity-40 transition-colors"
                    >
                      <ChevronLeft className="w-5 h-5" />
                    </button>
                    <button
                      type="button"
                      disabled={layer.locked}
                      onClick={() =>
                        updateLayerTransform(
                          layer.id,
                          {
                            x: Math.round((comp?.width ?? 1080) / 2),
                            y: Math.round((comp?.height ?? 1080) / 2),
                            rotation: 0,
                            scaleX: 1,
                            scaleY: 1,
                          },
                          true,
                          'Reset Transform'
                        )
                      }
                      aria-label="Reset layer transform"
                      title="Reset layer transform"
                      className="min-h-[42px] flex items-center justify-center rounded-[2px] bg-[var(--bg-panel)] hover:bg-[var(--bg-elevated)] border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-main)] disabled:opacity-40 transition-colors"
                    >
                      <RotateCcw className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={layer.locked}
                      onClick={() => nudgeSelectedLayer(nudgeStep, 0)}
                      aria-label={`Nudge right ${nudgeStep}px`}
                      className="min-h-[42px] flex items-center justify-center rounded-[2px] bg-[var(--bg-elevated)] hover:bg-[var(--accent)] border border-[var(--border)] text-[var(--on-accent)] disabled:opacity-40 transition-colors"
                    >
                      <ChevronRight className="w-5 h-5" />
                    </button>

                    <div />
                    <button
                      type="button"
                      disabled={layer.locked}
                      onClick={() => nudgeSelectedLayer(0, nudgeStep)}
                      aria-label={`Nudge down ${nudgeStep}px`}
                      className="min-h-[42px] flex items-center justify-center rounded-[2px] bg-[var(--bg-elevated)] hover:bg-[var(--accent)] border border-[var(--border)] text-[var(--on-accent)] disabled:opacity-40 transition-colors"
                    >
                      <ChevronDown className="w-5 h-5" />
                    </button>
                    <div />
                  </div>
                </div>

                {/* Numeric Position, Scale, Rotation with Amber Keyframe Toggles */}
                <div className="space-y-2.5">
                  <NumericStepper
                    id="transform-x"
                    label="Pos X"
                    value={evaluated.transform.x}
                    unit="px"
                    step={1}
                    disabled={layer.locked}
                    keyframeState={getKfState('x')}
                    onToggleKeyframe={() => toggleKeyframeAtFrame(layer.id, 'x', currentFrame)}
                    onChange={(val) =>
                      updateLayerTransform(layer.id, { x: val }, true, 'Set X')
                    }
                  />
                  <NumericStepper
                    id="transform-y"
                    label="Pos Y"
                    value={evaluated.transform.y}
                    unit="px"
                    step={1}
                    disabled={layer.locked}
                    keyframeState={getKfState('y')}
                    onToggleKeyframe={() => toggleKeyframeAtFrame(layer.id, 'y', currentFrame)}
                    onChange={(val) =>
                      updateLayerTransform(layer.id, { y: val }, true, 'Set Y')
                    }
                  />

                  {/* Uniform scale toggle */}
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-xs text-[var(--text-muted)]">Scale Proportion</span>
                    <button
                      type="button"
                      onClick={() => setLockUniformScale(!lockUniformScale)}
                      aria-pressed={lockUniformScale}
                      className="min-h-[30px] px-2 rounded-[2px] bg-[var(--bg-elevated)] border border-[var(--border)] text-xs text-[var(--text-main)] inline-flex items-center gap-1.5"
                    >
                      {lockUniformScale ? (
                        <>
                          <Link className="w-3 h-3 text-[var(--accent)]" /> Locked
                        </>
                      ) : (
                        <>
                          <Unlink className="w-3 h-3 text-[var(--text-muted)]" /> Free
                        </>
                      )}
                    </button>
                  </div>

                  <NumericStepper
                    id="transform-scale-x"
                    label={lockUniformScale ? 'Scale' : 'Scale X'}
                    value={roundTo(evaluated.transform.scaleX * 100, 1)}
                    unit="%"
                    step={5}
                    disabled={layer.locked}
                    keyframeState={getKfState('scaleX')}
                    onToggleKeyframe={() => {
                      toggleKeyframeAtFrame(layer.id, 'scaleX', currentFrame);
                      if (lockUniformScale) {
                        toggleKeyframeAtFrame(layer.id, 'scaleY', currentFrame);
                      }
                    }}
                    onChange={(pct) => {
                      const s = Math.max(0.05, Math.min(10, pct / 100));
                      updateLayerTransform(
                        layer.id,
                        lockUniformScale ? { scaleX: s, scaleY: s } : { scaleX: s },
                        true,
                        'Set Scale'
                      );
                    }}
                  />

                  {!lockUniformScale && (
                    <NumericStepper
                      id="transform-scale-y"
                      label="Scale Y"
                      value={roundTo(evaluated.transform.scaleY * 100, 1)}
                      unit="%"
                      step={5}
                      disabled={layer.locked}
                      keyframeState={getKfState('scaleY')}
                      onToggleKeyframe={() =>
                        toggleKeyframeAtFrame(layer.id, 'scaleY', currentFrame)
                      }
                      onChange={(pct) => {
                        const s = Math.max(0.05, Math.min(10, pct / 100));
                        updateLayerTransform(layer.id, { scaleY: s }, true, 'Set Scale Y');
                      }}
                    />
                  )}

                  <NumericStepper
                    id="transform-rotation"
                    label="Rotation"
                    value={evaluated.transform.rotation}
                    unit="°"
                    step={1}
                    disabled={layer.locked}
                    keyframeState={getKfState('rotation')}
                    onToggleKeyframe={() =>
                      toggleKeyframeAtFrame(layer.id, 'rotation', currentFrame)
                    }
                    onChange={(deg) =>
                      updateLayerTransform(
                        layer.id,
                        { rotation: normalizeAngle(deg) },
                        true,
                        'Set Rotation'
                      )
                    }
                  />

                  <NumericStepper
                    id="transform-skew-x"
                    label="Skew X"
                    value={evaluated.transform.skewX ?? 0}
                    unit="°"
                    step={1}
                    min={-80}
                    max={80}
                    disabled={layer.locked}
                    keyframeState={getKfState('skewX')}
                    onToggleKeyframe={() => toggleKeyframeAtFrame(layer.id, 'skewX', currentFrame)}
                    onChange={(deg) =>
                      updateLayerTransform(layer.id, { skewX: deg }, true, 'Set Skew X')
                    }
                  />
                  <NumericStepper
                    id="transform-skew-y"
                    label="Skew Y"
                    value={evaluated.transform.skewY ?? 0}
                    unit="°"
                    step={1}
                    min={-80}
                    max={80}
                    disabled={layer.locked}
                    keyframeState={getKfState('skewY')}
                    onToggleKeyframe={() => toggleKeyframeAtFrame(layer.id, 'skewY', currentFrame)}
                    onChange={(deg) =>
                      updateLayerTransform(layer.id, { skewY: deg }, true, 'Set Skew Y')
                    }
                  />
                </div>

                {/* Anchor / Pivot Controls */}
                <div className="pt-3 border-t border-[var(--border)] space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-main)]">
                      <Crosshair className="w-3.5 h-3.5 text-[var(--amber)]" />
                      Anchor Point / Pivot
                    </div>
                    <button
                      type="button"
                      disabled={layer.locked}
                      onClick={() =>
                        repositionLayerAnchor(
                          layer.id,
                          roundTo(layer.width / 2, 1),
                          roundTo(layer.height / 2, 1),
                          true
                        )
                      }
                      className="text-[11px] font-medium text-[var(--accent)] hover:text-[var(--accent-soft)] disabled:opacity-40"
                    >
                      Center Pivot
                    </button>
                  </div>
                  <NumericStepper
                    id="anchor-x"
                    label="Pivot X"
                    value={evaluated.transform.anchorX}
                    unit="px"
                    step={2}
                    disabled={layer.locked}
                    keyframeState={getKfState('anchorX')}
                    onToggleKeyframe={() =>
                      toggleKeyframeAtFrame(layer.id, 'anchorX', currentFrame)
                    }
                    onChange={(val) =>
                      repositionLayerAnchor(layer.id, val, evaluated.transform.anchorY, true)
                    }
                  />
                  <NumericStepper
                    id="anchor-y"
                    label="Pivot Y"
                    value={evaluated.transform.anchorY}
                    unit="px"
                    step={2}
                    disabled={layer.locked}
                    keyframeState={getKfState('anchorY')}
                    onToggleKeyframe={() =>
                      toggleKeyframeAtFrame(layer.id, 'anchorY', currentFrame)
                    }
                    onChange={(val) =>
                      repositionLayerAnchor(layer.id, evaluated.transform.anchorX, val, true)
                    }
                  />
                </div>

                {/* 9-point Pivot quick-snap presets */}
                <div className="space-y-1.5">
                  <h3 className="qamar-micro">Pivot Quick-Snap</h3>
                  <div className="flex items-start gap-3">
                    <div
                      className="grid grid-cols-3 gap-px p-px bg-[var(--border)] border border-[var(--border)] w-[96px] shrink-0"
                      role="group"
                      aria-label="Anchor pivot presets"
                    >
                      {PIVOT_PRESETS.map((preset) => {
                        const targetX = roundTo(layer.width * preset.fx, 1);
                        const targetY = roundTo(layer.height * preset.fy, 1);
                        const active =
                          Math.abs(evaluated.transform.anchorX - targetX) < 0.6 &&
                          Math.abs(evaluated.transform.anchorY - targetY) < 0.6;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            disabled={layer.locked}
                            onClick={() => repositionLayerAnchor(layer.id, targetX, targetY, true)}
                            aria-label={`Snap pivot to ${preset.label}`}
                            title={preset.label}
                            className={`h-[30px] flex items-center justify-center transition-colors disabled:opacity-40 ${
                              active ? 'bg-[var(--amber)]' : 'bg-[var(--bg-app)] hover:bg-[var(--bg-elevated)]'
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 ${active ? 'bg-[var(--bg-app)]' : 'bg-[var(--text-muted)]'}`}
                            />
                          </button>
                        );
                      })}
                    </div>
                    <p className="text-[11px] leading-snug text-[var(--text-muted)]">
                      Snap the pivot to a corner, edge or center so limbs, hair and eyes rotate
                      around their joints. Drag the pivot on canvas with the Anchor tool for custom spots.
                    </p>
                  </div>
                </div>

                {/* Per-property Loop / Ping-Pong / Oscillate */}
                <div className="pt-3 border-t border-[var(--border)] space-y-2">
                  <h3 className="qamar-micro">Keyframe Loop Behaviour</h3>
                  {loopableProps.length === 0 ? (
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Add two or more keyframes to a property to loop, ping-pong or oscillate it automatically.
                    </p>
                  ) : (
                    loopableProps.map((prop) => {
                      const mode = layer.loopModes?.[prop] ?? 'none';
                      return (
                        <div key={prop} className="flex items-center gap-2">
                          <span className="w-[64px] shrink-0 text-[11px] text-[var(--text-main)] truncate">
                            {PROPERTY_LABELS[prop]}
                          </span>
                          <div className="flex-1 grid grid-cols-4 border border-[var(--border)]">
                            {LOOP_MODE_OPTIONS.map((opt) => (
                              <button
                                key={opt.value}
                                type="button"
                                onClick={() => setPropertyLoopMode(layer.id, prop, opt.value)}
                                aria-pressed={mode === opt.value}
                                className={`min-h-[30px] px-0.5 text-[10px] font-semibold border-r last:border-r-0 border-[var(--border)] transition-colors ${
                                  mode === opt.value
                                    ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                                    : 'bg-[var(--bg-app)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </>
            )}
          </section>
        )}

        {/* TAB 2: BLENDING, OPACITY, MASKING & RIGGING */}
        {activeTab === 'blend' && (
          <section className="p-4 space-y-4" data-testid="blend-opacity-panel">
            {!layer || !evaluated ? (
              <p className="text-xs text-[var(--text-muted)] py-2">
                Select a layer to adjust opacity, blend mode, clipping, alpha lock and parenting.
              </p>
            ) : (
              <>
                <div className="space-y-2">
                  <h3 className="qamar-micro">Opacity</h3>
                  <NumericStepper
                    id="layer-opacity"
                    label="Opacity"
                    value={roundTo(evaluated.opacity * 100, 1)}
                    unit="%"
                    step={1}
                    min={0}
                    max={100}
                    disabled={layer.locked}
                    keyframeState={getKfState('opacity')}
                    onToggleKeyframe={() => toggleKeyframeAtFrame(layer.id, 'opacity', currentFrame)}
                    onChange={(pct) =>
                      updateLayer(
                        layer.id,
                        { opacity: Math.max(0, Math.min(1, pct / 100)) },
                        true,
                        'Set Opacity'
                      )
                    }
                  />
                </div>

                <div className="space-y-2">
                  <h3 className="qamar-micro">Blend Mode</h3>
                  <div className="grid grid-cols-3 gap-1">
                    {BLEND_MODE_OPTIONS.map((opt) => {
                      const active = (layer.blendMode ?? 'normal') === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          disabled={layer.locked}
                          onClick={() =>
                            updateLayer(layer.id, { blendMode: opt.value }, true, 'Set Blend Mode')
                          }
                          aria-pressed={active}
                          title={opt.hint}
                          className={`min-h-[38px] px-1 rounded-[2px] border text-[11px] font-semibold transition-colors disabled:opacity-40 ${
                            active
                              ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--on-accent)]'
                              : 'bg-[var(--bg-app)] border-[var(--border)] text-[var(--text-main)] hover:border-[var(--accent)]'
                          }`}
                        >
                          {opt.value === 'add' ? 'Add' : opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <h3 className="qamar-micro">Masking</h3>
                  <ToggleRow
                    label="Clip to Layer Below"
                    hint="Show only where the layer underneath has pixels."
                    active={Boolean(layer.clipToBelow)}
                    disabled={layer.locked || comp.layers.indexOf(layer) === 0}
                    onToggle={() =>
                      updateLayer(layer.id, { clipToBelow: !layer.clipToBelow }, true, 'Toggle Clipping Mask')
                    }
                  />
                  <ToggleRow
                    label="Alpha Lock"
                    hint="Paint only on existing pixels of this layer."
                    active={layer.alphaLock}
                    disabled={layer.locked || (layer.type !== 'paint' && layer.type !== 'image')}
                    onToggle={() =>
                      updateLayer(layer.id, { alphaLock: !layer.alphaLock }, true, 'Toggle Alpha Lock')
                    }
                  />
                </div>

                <div className="space-y-1.5">
                  <h3 className="qamar-micro">Parent / Rig Bone</h3>
                  <select
                    aria-label="Parent layer"
                    value={layer.parentId ?? ''}
                    disabled={layer.locked}
                    onChange={(e) => setLayerParent(layer.id, e.target.value || null)}
                    className="w-full min-h-[40px] px-2.5 rounded-[2px] bg-[var(--bg-app)] border border-[var(--border)] text-xs text-[var(--text-main)] focus:outline-none focus:border-[var(--accent)]"
                  >
                    <option value="">None (root)</option>
                    {comp.layers
                      .filter((l) => l.id !== layer.id)
                      .map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.name}
                        </option>
                      ))}
                  </select>
                  <p className="text-[11px] text-[var(--text-muted)] leading-snug">
                    Children follow the parent&apos;s position, rotation and scale — attach hands to arms, eyes to heads.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <h3 className="qamar-micro">Layer Duration</h3>
                  <div className="grid grid-cols-2 gap-2">
                    <NumericStepper
                      id="layer-in-frame"
                      label="In"
                      value={layer.inFrame ?? 0}
                      unit="f"
                      step={1}
                      min={0}
                      max={Math.max(0, (layer.outFrame ?? activeProject.durationFrames - 1) - 1)}
                      onChange={(f) => updateLayer(layer.id, { inFrame: Math.round(f) }, true, 'Trim In')}
                    />
                    <NumericStepper
                      id="layer-out-frame"
                      label="Out"
                      value={layer.outFrame ?? activeProject.durationFrames - 1}
                      unit="f"
                      step={1}
                      min={(layer.inFrame ?? 0) + 1}
                      max={activeProject.durationFrames - 1}
                      onChange={(f) => updateLayer(layer.id, { outFrame: Math.round(f) }, true, 'Trim Out')}
                    />
                  </div>
                </div>
              </>
            )}
          </section>
        )}

        {/* TAB 3: WEBGL SHADER EFFECTS & PROCEDURAL MOTION MODIFIERS */}
        {activeTab === 'effects' && (
          <section className="p-4 space-y-4" data-testid="effects-motion-panel">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                {effectsSection === 'shaders' ? (
                  <Sparkles className="w-4 h-4 text-[var(--mint)] shrink-0" />
                ) : (
                  <Waves className="w-4 h-4 text-[var(--accent)] shrink-0" />
                )}
                <h3 className="qamar-micro truncate">
                  {effectsSection === 'shaders' ? 'Effects / Shaders' : 'Procedural Motion'}
                </h3>
              </div>
              {layer && (
                <span className="text-xs text-[var(--text-muted)] truncate max-w-[110px]">
                  {layer.name}
                </span>
              )}
            </div>

            {/* Sub-Tab Segmented Switch: Shaders (WebGL) vs Motion */}
            <div className="grid grid-cols-2 gap-1 p-1 rounded-[2px] bg-[var(--bg-app)] border border-[var(--border)]">
              <button
                type="button"
                onClick={() => setEffectsSection('shaders')}
                className={`min-h-[32px] px-2 rounded-[2px] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                  effectsSection === 'shaders'
                    ? 'bg-[var(--bg-elevated)] text-[var(--mint)] border border-[var(--mint)]/45'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                Shaders
                {(layer?.effects?.length ?? 0) > 0 && (
                  <span className="font-mono text-[10px] opacity-80">
                    ({layer?.effects?.length})
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setEffectsSection('motion')}
                className={`min-h-[32px] px-2 rounded-[2px] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                  effectsSection === 'motion'
                    ? 'bg-[var(--bg-elevated)] text-[var(--accent-soft)] border border-[var(--accent)]/50'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                }`}
              >
                <Waves className="w-3.5 h-3.5" />
                Motion
                {(layer?.modifiers?.length ?? 0) > 0 && (
                  <span className="font-mono text-[10px] opacity-80">
                    ({layer?.modifiers?.length})
                  </span>
                )}
              </button>
            </div>

            {!layer ? (
              <p className="text-xs text-[var(--text-muted)] py-2">
                Select a layer to stack keyframeable WebGL shaders or procedural motion modifiers.
              </p>
            ) : effectsSection === 'shaders' ? (
              <>
                <div className="grid grid-cols-2 gap-1.5" data-testid="shader-catalog-grid">
                  {SHADER_EFFECT_LIST.map((meta) => (
                    <button
                      key={meta.type}
                      type="button"
                      onClick={() => addShaderEffect(layer.id, meta.type)}
                      aria-label={`Add ${meta.label} shader`}
                      className="min-h-[42px] px-2.5 py-1.5 rounded-[2px] bg-[var(--bg-elevated)] hover:bg-[var(--accent)]/20 border border-[var(--border)] hover:border-[var(--accent)] text-left transition-colors flex flex-col justify-center"
                    >
                      <span className="text-[11px] font-semibold text-[var(--text-main)] leading-tight truncate">
                        + {meta.catalogLabel}
                      </span>
                      <span className="text-[10px] text-[var(--text-muted)] leading-tight truncate">
                        {meta.shortTag}
                      </span>
                    </button>
                  ))}
                </div>

                {(layer.effects?.length ?? 0) === 0 ? (
                  <div className="rounded-[2px] bg-[var(--bg-app)] border border-[var(--border)] p-4 text-center text-xs text-[var(--text-muted)]">
                    No WebGL shaders on this layer yet. Tap any shader above — every parameter can be keyframed on the timeline with Wave/Bounce curves.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {layer.effects!.map((fx) => renderShaderCard(fx))}
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-1.5">
                  <button
                    type="button"
                    onClick={() => addMotionModifier(layer.id, 'swing')}
                    className="min-h-[38px] px-3 rounded-[2px] bg-[var(--bg-elevated)] hover:bg-[var(--accent)]/20 border border-[var(--border)] hover:border-[var(--accent)] text-xs font-medium text-[var(--text-main)] flex items-center justify-between transition-colors"
                  >
                    <span>+ Swing / Pendulum</span>
                    <span className="text-[10px] text-[var(--text-muted)]">Hair / Arms</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => addMotionModifier(layer.id, 'oscillate')}
                    className="min-h-[38px] px-3 rounded-[2px] bg-[var(--bg-elevated)] hover:bg-[var(--accent)]/20 border border-[var(--border)] hover:border-[var(--accent)] text-xs font-medium text-[var(--text-main)] flex items-center justify-between transition-colors"
                  >
                    <span>+ Oscillate / Float</span>
                    <span className="text-[10px] text-[var(--text-muted)]">Bobbing</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => addMotionModifier(layer.id, 'wiggle')}
                    className="min-h-[38px] px-3 rounded-[2px] bg-[var(--bg-elevated)] hover:bg-[var(--accent)]/20 border border-[var(--border)] hover:border-[var(--accent)] text-xs font-medium text-[var(--text-main)] flex items-center justify-between transition-colors"
                  >
                    <span>+ Wiggle / Shake</span>
                    <span className="text-[10px] text-[var(--text-muted)]">Camera / Impact</span>
                  </button>
                </div>

                {(layer.modifiers?.length ?? 0) === 0 ? (
                  <div className="rounded-[2px] bg-[var(--bg-app)] border border-[var(--border)] p-4 text-center text-xs text-[var(--text-muted)]">
                    No procedural modifiers on this layer yet. Add Swing, Oscillate, or Wiggle above — they stack non-destructively over your keyframes.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {layer.modifiers!.map((mod) => renderModifierCard(mod))}
                  </div>
                )}
              </>
            )}
          </section>
        )}

        {/* TAB 4 (part 2): TEXT & SHAPE STYLE */}
        {activeTab === 'draw' && layer && (layer.type === 'text' || layer.type === 'shape') && (
          <section className="p-4 space-y-4" data-testid="text-style-panel">
            {!layer ? (
              <p className="text-xs text-[var(--text-muted)] py-2">
                Select a Text or Shape layer to customize typography, outlines, and shadows.
              </p>
            ) : layer.type === 'text' ? (
              <>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Type className="w-4 h-4 text-[#F472B6]" />
                    <h3 className="qamar-micro">
                      Typography
                    </h3>
                  </div>
                  <span className="text-[10px] font-mono text-[var(--text-muted)]">
                    EN + العربية
                  </span>
                </div>

                {/* Live Text Content Editor */}
                <div className="space-y-1.5">
                  <label htmlFor="text-content-input" className="text-xs text-[var(--text-muted)]">
                    Text Content (double-tap canvas also edits)
                  </label>
                  <textarea
                    id="text-content-input"
                    rows={2}
                    dir="auto"
                    value={textStyle.content}
                    onChange={(e) =>
                      updateTextStyle(layer.id, { content: e.target.value }, false)
                    }
                    onFocus={() => pushHistorySnapshot('Edit Text Content')}
                    className="w-full px-3 py-2 rounded-[2px] bg-[var(--bg-app)] border border-[var(--border)] text-sm text-[var(--text-main)] focus:outline-none focus:border-[var(--accent)] resize-none"
                    style={{ fontFamily: textStyle.fontFamily }}
                  />
                </div>

                {/* Font Selector */}
                <div className="space-y-1.5">
                  <label htmlFor="text-font-select" className="text-xs text-[var(--text-muted)]">
                    Font Family
                  </label>
                  <select
                    id="text-font-select"
                    value={textStyle.fontFamily}
                    onChange={(e) =>
                      updateTextStyle(layer.id, { fontFamily: e.target.value }, true)
                    }
                    className="w-full h-9 px-2.5 rounded-[2px] bg-[var(--bg-app)] border border-[var(--border)] text-xs text-[var(--text-main)] focus:outline-none focus:border-[var(--accent)]"
                  >
                    {QAMAR_FONTS.map((f) => (
                      <option key={f.id} value={f.family}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Weight & Alignment Row */}
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <span className="text-xs text-[var(--text-muted)]">Weight</span>
                    <div className="flex items-center gap-1 bg-[var(--bg-app)] p-0.5 rounded-[2px] border border-[var(--border)]">
                      {([400, 600, 700] as const).map((w) => (
                        <button
                          key={w}
                          type="button"
                          onClick={() => updateTextStyle(layer.id, { fontWeight: w }, true)}
                          className={`flex-1 py-1 rounded-[2px] text-[11px] font-mono transition-colors ${
                            textStyle.fontWeight === w
                              ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                              : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                          }`}
                        >
                          {w === 400 ? 'Reg' : w === 600 ? 'Semi' : 'Bold'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <span className="text-xs text-[var(--text-muted)]">Alignment</span>
                    <div className="flex items-center gap-1 bg-[var(--bg-app)] p-0.5 rounded-[2px] border border-[var(--border)]">
                      {(
                        [
                          { id: 'left', icon: <AlignLeft className="w-3.5 h-3.5" /> },
                          { id: 'center', icon: <AlignCenter className="w-3.5 h-3.5" /> },
                          { id: 'right', icon: <AlignRight className="w-3.5 h-3.5" /> },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          aria-label={`Align ${opt.id}`}
                          onClick={() => updateTextStyle(layer.id, { align: opt.id }, true)}
                          className={`flex-1 py-1 rounded-[2px] flex items-center justify-center transition-colors ${
                            textStyle.align === opt.id
                              ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                              : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                          }`}
                        >
                          {opt.icon}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Typography Sliders */}
                <div className="space-y-3">
                  <QamarSliderRow
                    id="text-font-size"
                    label="Font Size"
                    value={textStyle.fontSize}
                    min={16}
                    max={180}
                    step={1}
                    displayValue={`${textStyle.fontSize}px`}
                    onPointerDown={() => pushHistorySnapshot('Edit Font Size')}
                    onChange={(v) => updateTextStyle(layer.id, { fontSize: v }, false)}
                  />
                  <QamarSliderRow
                    id="text-letter-spacing"
                    label="Letter Spacing"
                    value={textStyle.letterSpacing}
                    min={-6}
                    max={24}
                    step={0.5}
                    displayValue={`${textStyle.letterSpacing}px`}
                    onPointerDown={() => pushHistorySnapshot('Edit Letter Spacing')}
                    onChange={(v) => updateTextStyle(layer.id, { letterSpacing: v }, false)}
                  />
                  <QamarSliderRow
                    id="text-line-height"
                    label="Line Height"
                    value={textStyle.lineHeight}
                    min={0.85}
                    max={2.2}
                    step={0.05}
                    displayValue={`${textStyle.lineHeight.toFixed(2)}×`}
                    onPointerDown={() => pushHistorySnapshot('Edit Line Height')}
                    onChange={(v) => updateTextStyle(layer.id, { lineHeight: v }, false)}
                  />
                </div>

                {/* Fill & Outline */}
                <div className="pt-3 border-t border-[var(--border)] space-y-3">
                  <div className="flex items-center justify-between">
                    <label htmlFor="text-fill-color" className="text-xs text-[var(--text-muted)]">
                      Fill Color
                    </label>
                    <label className="flex items-center gap-2 px-2 py-1 rounded-[2px] bg-[var(--bg-app)] border border-[var(--border)] cursor-pointer">
                      <input
                        id="text-fill-color"
                        type="color"
                        value={textStyle.fillColor}
                        onChange={(e) =>
                          updateTextStyle(layer.id, { fillColor: e.target.value }, true)
                        }
                        className="w-5 h-5 bg-transparent border-0 cursor-pointer"
                      />
                      <span className="font-mono text-xs text-[var(--text-main)] uppercase">
                        {textStyle.fillColor}
                      </span>
                    </label>
                  </div>

                  <div className="flex items-center justify-between">
                    <label htmlFor="text-stroke-color" className="text-xs text-[var(--text-muted)]">
                      Outline Color
                    </label>
                    <label className="flex items-center gap-2 px-2 py-1 rounded-[2px] bg-[var(--bg-app)] border border-[var(--border)] cursor-pointer">
                      <input
                        id="text-stroke-color"
                        type="color"
                        value={textStyle.strokeColor}
                        onChange={(e) =>
                          updateTextStyle(layer.id, { strokeColor: e.target.value }, true)
                        }
                        className="w-5 h-5 bg-transparent border-0 cursor-pointer"
                      />
                      <span className="font-mono text-xs text-[var(--text-main)] uppercase">
                        {textStyle.strokeColor}
                      </span>
                    </label>
                  </div>

                  <QamarSliderRow
                    id="text-stroke-width"
                    label="Outline Width"
                    value={textStyle.strokeWidth}
                    min={0}
                    max={14}
                    step={0.5}
                    displayValue={`${textStyle.strokeWidth}px`}
                    onPointerDown={() => pushHistorySnapshot('Edit Outline Width')}
                    onChange={(v) => updateTextStyle(layer.id, { strokeWidth: v }, false)}
                  />
                </div>

                {/* Drop Shadow */}
                <div className="pt-3 border-t border-[var(--border)] space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-[var(--text-main)]">Drop Shadow</span>
                    <button
                      type="button"
                      onClick={() =>
                        updateTextStyle(
                          layer.id,
                          { shadowEnabled: !textStyle.shadowEnabled },
                          true
                        )
                      }
                      aria-pressed={textStyle.shadowEnabled}
                      className={`px-2.5 py-0.5 rounded-[2px] text-[11px] font-semibold border transition-colors ${
                        textStyle.shadowEnabled
                          ? 'bg-[var(--mint)]/18 border-[var(--mint)] text-[var(--mint)]'
                          : 'bg-[var(--bg-app)] border-[var(--border)] text-[var(--text-muted)]'
                      }`}
                    >
                      {textStyle.shadowEnabled ? 'On' : 'Off'}
                    </button>
                  </div>

                  {textStyle.shadowEnabled && (
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <label htmlFor="text-shadow-color" className="text-xs text-[var(--text-muted)]">
                          Shadow Color
                        </label>
                        <label className="flex items-center gap-2 px-2 py-1 rounded-[2px] bg-[var(--bg-app)] border border-[var(--border)] cursor-pointer">
                          <input
                            id="text-shadow-color"
                            type="color"
                            value={textStyle.shadowColor}
                            onChange={(e) =>
                              updateTextStyle(layer.id, { shadowColor: e.target.value }, true)
                            }
                            className="w-5 h-5 bg-transparent border-0 cursor-pointer"
                          />
                          <span className="font-mono text-xs text-[var(--text-main)] uppercase">
                            {textStyle.shadowColor}
                          </span>
                        </label>
                      </div>
                      <QamarSliderRow
                        id="text-shadow-blur"
                        label="Shadow Blur"
                        value={textStyle.shadowBlur}
                        min={0}
                        max={40}
                        step={1}
                        displayValue={`${textStyle.shadowBlur}px`}
                        onPointerDown={() => pushHistorySnapshot('Edit Shadow Blur')}
                        onChange={(v) => updateTextStyle(layer.id, { shadowBlur: v }, false)}
                      />
                      <QamarSliderRow
                        id="text-shadow-y"
                        label="Shadow Offset Y"
                        value={textStyle.shadowOffsetY}
                        min={-24}
                        max={24}
                        step={1}
                        displayValue={`${textStyle.shadowOffsetY}px`}
                        onPointerDown={() => pushHistorySnapshot('Edit Shadow Offset')}
                        onChange={(v) => updateTextStyle(layer.id, { shadowOffsetY: v }, false)}
                      />
                    </div>
                  )}
                </div>
              </>
            ) : layer.type === 'shape' ? (
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[var(--accent)]" />
                  <h3 className="qamar-micro">
                    Shape Style
                  </h3>
                </div>
                <div className="flex items-center justify-between">
                  <label htmlFor="shape-fill-color" className="text-xs text-[var(--text-muted)]">
                    Fill Color
                  </label>
                  <label className="flex items-center gap-2 px-2 py-1 rounded-[2px] bg-[var(--bg-app)] border border-[var(--border)] cursor-pointer">
                    <input
                      id="shape-fill-color"
                      type="color"
                      value={layer.fillColor ?? '#8B5CF6'}
                      onChange={(e) =>
                        updateLayer(layer.id, { fillColor: e.target.value }, true, 'Change Fill')
                      }
                      className="w-5 h-5 bg-transparent border-0 cursor-pointer"
                    />
                    <span className="font-mono text-xs text-[var(--text-main)] uppercase">
                      {layer.fillColor ?? '#8B5CF6'}
                    </span>
                  </label>
                </div>

                <QamarSliderRow
                  id="shape-stroke-width"
                  label="Stroke Width"
                  value={layer.strokeWidth ?? 0}
                  min={0}
                  max={20}
                  step={1}
                  displayValue={`${layer.strokeWidth ?? 0}px`}
                  onPointerDown={() => pushHistorySnapshot('Edit Shape Stroke')}
                  onChange={(v) => updateLayer(layer.id, { strokeWidth: v }, false)}
                />
              </div>
            ) : (
              <div className="rounded-[2px] bg-[var(--bg-app)] border border-[var(--border)] p-4 text-center space-y-3">
                <p className="text-xs text-[var(--text-muted)]">
                  Select a Text or Shape layer to customize style options, or create a new Text layer.
                </p>
                <button
                  type="button"
                  onClick={() => addTextLayer()}
                  className="min-h-[38px] px-3.5 rounded-[2px] bg-[var(--accent)] hover:bg-[var(--accent-strong)] border border-[var(--accent-soft)]/40 text-xs font-semibold text-[var(--on-accent)] inline-flex items-center gap-1.5"
                >
                  <Type className="w-3.5 h-3.5" />
                  Add Text Layer
                </button>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
};
