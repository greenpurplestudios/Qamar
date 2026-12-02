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
  Link,
  Minus,
  Paintbrush,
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
} from '../types/qamar';
import { useProjectStore } from '../store/useProjectStore';
import { QAMAR_SWATCHES, useToolStore } from '../store/useToolStore';
import { useTimelineStore } from '../store/useTimelineStore';
import { normalizeAngle, roundTo } from '../engine/transformMath';
import { evaluateLayerAtFrame, sortKeyframes } from '../engine/animationEvaluator';
import {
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
              ? 'text-[#FBBF24] bg-[#FBBF24]/15 border-[#FBBF24]'
              : keyframeState === 'animated'
              ? 'text-[#FBBF24]/70 bg-[#070A10] border-[#222C40] hover:text-[#FBBF24] hover:border-[#FBBF24]'
              : 'text-[#94A3B8]/60 bg-[#070A10] border-[#222C40] hover:text-[#FBBF24]'
          }`}
        >
          <Diamond
            className={`w-3.5 h-3.5 ${keyframeState === 'active' ? 'fill-[#FBBF24]' : ''}`}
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
        className={`relative flex-1 min-w-0 min-h-[42px] px-2.5 rounded-[2px] bg-[#070A10] border transition-colors flex items-center justify-between gap-2 cursor-ew-resize touch-none select-none overflow-hidden ${
          isScrubbing
            ? 'border-[#8B5CF6] bg-[#141C2B]/70'
            : 'border-[#222C40] hover:border-[#8B5CF6]/60'
        }`}
      >
        {/* Subtle bottom horizontal scrub fill bar */}
        <div
          style={{ width: `${fillPct}%` }}
          className="pointer-events-none absolute bottom-0 left-0 h-[2px] bg-[#8B5CF6]/70 transition-all duration-75"
        />

        <div className="flex items-center gap-1.5 min-w-0">
          <label
            htmlFor={id}
            className="text-xs font-medium text-[#F8FAFC] truncate cursor-ew-resize"
          >
            {label}
          </label>
          <span className="font-mono text-[9px] uppercase tracking-wider text-[#94A3B8] px-1 py-0.5 rounded-[2px] bg-[#141C2B] border border-[#222C40] shrink-0">
            ‹ Scrub ›
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange(clampVal(value - step))}
            aria-label={`Decrease ${label}`}
            className="min-h-[30px] min-w-[28px] flex items-center justify-center rounded-[2px] bg-[#141C2B] border border-[#222C40] text-[#F8FAFC] hover:border-[#8B5CF6] disabled:opacity-40 transition-colors"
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
              className="w-[78px] h-[30px] px-1.5 pr-5 rounded-[2px] bg-[#0D121D] border border-[#222C40] font-mono text-xs text-right text-[#F8FAFC] focus:outline-none focus:border-[#8B5CF6] disabled:opacity-40"
            />
            {unit && (
              <span className="pointer-events-none absolute right-1.5 text-[10px] font-mono text-[#94A3B8]">
                {unit}
              </span>
            )}
          </div>

          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange(clampVal(value + step))}
            aria-label={`Increase ${label}`}
            className="min-h-[30px] min-w-[28px] flex items-center justify-center rounded-[2px] bg-[#141C2B] border border-[#222C40] text-[#F8FAFC] hover:border-[#8B5CF6] disabled:opacity-40 transition-colors"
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
      <label htmlFor={id} className="text-[#94A3B8]">
        {label}
      </label>
      <span className="font-mono text-[11px] text-[#F8FAFC] px-2 py-0.5 rounded-[2px] bg-[#070A10] border border-[#222C40]">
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

export const InspectorPanel: React.FC = () => {
  const activeTool = useToolStore((s) => s.activeTool);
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

  const currentFrame = useTimelineStore((s) => s.currentFrame);
  const openGraphEditor = useTimelineStore((s) => s.openGraphEditor);

  const [effectsSection, setEffectsSection] = useState<'shaders' | 'motion'>('shaders');
  const [nudgeStep, setNudgeStep] = useState<1 | 10>(1);

  if (!activeProject) return null;
  const activeCompId =
    compositionStack[compositionStack.length - 1] ?? activeProject.rootCompositionId;
  const comp = activeProject.compositions[activeCompId];
  const layer = comp?.layers.find((l) => l.id === selectedLayerId) ?? null;

  const isBrushMode = activeTool === 'brush' || activeTool === 'eraser';
  const evaluated = layer ? evaluateLayerAtFrame(layer, currentFrame, activeProject.fps) : null;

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
        className="rounded-[2px] bg-[#141C2B] border border-[#222C40] p-3 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Waves className="w-3.5 h-3.5 text-[#8B5CF6] shrink-0" />
            <span className="text-xs font-semibold text-[#F8FAFC] truncate">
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
                  ? 'bg-[#34D399]/18 border-[#34D399] text-[#34D399]'
                  : 'bg-[#070A10] border-[#222C40] text-[#94A3B8]'
              }`}
            >
              {mod.enabled ? 'On' : 'Off'}
            </button>
            <button
              type="button"
              onClick={() => removeMotionModifier(layer.id, mod.id)}
              aria-label={`Remove ${title}`}
              className="w-7 h-7 flex items-center justify-center rounded-[2px] border border-transparent hover:border-[#222C40] text-[#94A3B8] hover:text-[#FB7185] hover:bg-[#0D121D]"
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
              <span className="text-[#94A3B8]">Axis</span>
              <div className="flex items-center gap-1 bg-[#070A10] p-0.5 rounded-[2px] border border-[#222C40]">
                {(['y', 'x', 'both'] as const).map((axis) => (
                  <button
                    key={axis}
                    type="button"
                    onClick={() => updateMotionModifier(layer.id, mod.id, { axis }, true)}
                    className={`px-2 py-0.5 rounded-[2px] font-mono text-[11px] uppercase transition-colors ${
                      mod.axis === axis
                        ? 'bg-[#8B5CF6] text-[#F8FAFC]'
                        : 'text-[#94A3B8] hover:text-[#F8FAFC]'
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
        className="rounded-[2px] bg-[#141C2B] border border-[#222C40] p-3 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="w-3.5 h-3.5 text-[#34D399] shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[#F8FAFC] truncate">
                {meta.label}
              </div>
              <div className="text-[10px] text-[#94A3B8]">{meta.shortTag}</div>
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
                  ? 'bg-[#34D399]/18 border-[#34D399] text-[#34D399]'
                  : 'bg-[#070A10] border-[#222C40] text-[#94A3B8]'
              }`}
            >
              {fx.enabled ? 'On' : 'Off'}
            </button>
            <button
              type="button"
              onClick={() => removeShaderEffect(layer.id, fx.id)}
              aria-label={`Remove ${meta.label}`}
              className="w-7 h-7 flex items-center justify-center rounded-[2px] border border-transparent hover:border-[#222C40] text-[#94A3B8] hover:text-[#FB7185] hover:bg-[#0D121D]"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Optional Aura / Bloom Color Picker */}
        {meta.hasColor && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs text-[#94A3B8]">Glow Color</span>
              <label className="flex items-center gap-1.5 px-2 py-0.5 rounded-[2px] bg-[#070A10] border border-[#222C40] cursor-pointer">
                <input
                  type="color"
                  aria-label={`${meta.label} color`}
                  value={fx.color ?? meta.defaultColor ?? '#8B5CF6'}
                  onChange={(e) =>
                    updateShaderEffect(layer.id, fx.id, { color: e.target.value }, true)
                  }
                  className="w-4 h-4 bg-transparent border-0 cursor-pointer"
                />
                <span className="font-mono text-[11px] text-[#F8FAFC] uppercase">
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
                      ? 'border-[#F8FAFC] scale-105'
                      : 'border-[#222C40]'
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
                          ? 'text-[#FBBF24] bg-[#FBBF24]/15'
                          : hasAny
                          ? 'text-[#FBBF24]/65 hover:text-[#FBBF24]'
                          : 'text-[#94A3B8]/50 hover:text-[#FBBF24]'
                      }`}
                    >
                      <Diamond
                        className={`w-2.5 h-2.5 ${hasKeyHere ? 'fill-[#FBBF24]' : ''}`}
                      />
                    </button>
                    <label
                      htmlFor={`${fx.id}-${spec.key}`}
                      className={`truncate ${hasAny ? 'text-[#F8FAFC]' : 'text-[#94A3B8]'}`}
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
                        className="h-5 px-1.5 rounded-[2px] bg-[#8B5CF6]/20 hover:bg-[#8B5CF6] border border-[#8B5CF6]/40 text-[10px] text-[#C4B5FD] hover:text-[#F8FAFC] transition-colors"
                      >
                        Curve
                      </button>
                    )}
                    <span className="font-mono text-[11px] text-[#F8FAFC] px-1.5 py-0.5 rounded-[2px] bg-[#070A10] border border-[#222C40]">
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
      className="flex flex-col h-full min-h-0 bg-[#0D121D]"
      data-testid="inspector-panel"
    >
      {/* Inspector Tab Bar */}
      <div
        className="flex items-center gap-1 p-2 border-b border-[#222C40] bg-[#141C2B] shrink-0"
        role="tablist"
        aria-label="Inspector sections"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'transform'}
          onClick={() => setActiveTab('transform')}
          className={`flex-1 min-h-[34px] px-2 rounded-[2px] border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all ${
            activeTab === 'transform'
              ? 'bg-[#8B5CF6] border-[#8B5CF6] text-[#F8FAFC] qamar-active-glow'
              : 'bg-[#0D121D] border-[#222C40] text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#141C2B]'
          }`}
        >
          <Sliders className="w-3.5 h-3.5" />
          Transform
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'effects'}
          onClick={() => setActiveTab('effects')}
          className={`flex-1 min-h-[34px] px-2 rounded-[2px] border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all ${
            activeTab === 'effects'
              ? 'bg-[#8B5CF6] border-[#8B5CF6] text-[#F8FAFC] qamar-active-glow'
              : 'bg-[#0D121D] border-[#222C40] text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#141C2B]'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" />
          Effects
          {totalEffectsCount > 0 && (
            <span className="font-mono text-[10px] px-1 rounded-[2px] bg-[#070A10]/40">
              {totalEffectsCount}
            </span>
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'style'}
          onClick={() => setActiveTab('style')}
          className={`flex-1 min-h-[34px] px-2 rounded-[2px] border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all ${
            activeTab === 'style'
              ? 'bg-[#8B5CF6] border-[#8B5CF6] text-[#F8FAFC] qamar-active-glow'
              : 'bg-[#0D121D] border-[#222C40] text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#141C2B]'
          }`}
        >
          {layer?.type === 'text' ? (
            <>
              <Type className="w-3.5 h-3.5" />
              Text
            </>
          ) : (
            <>
              <Sparkles className="w-3.5 h-3.5" />
              Style
            </>
          )}
        </button>
      </div>

      {/* Scrollable Inspector Body */}
      <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-[#222C40]">
        {/* Brush / Eraser Settings Section (shown whenever Brush/Eraser tool is active) */}
        {isBrushMode && (
          <section className="p-4 space-y-3.5 bg-[#0D121D]">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                {activeTool === 'brush' ? (
                  <Paintbrush className="w-4 h-4 text-[#8B5CF6]" />
                ) : (
                  <Eraser className="w-4 h-4 text-[#8B5CF6]" />
                )}
                <h3 className="font-display text-sm font-semibold text-[#F8FAFC]">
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
                      ? 'bg-[#34D399]/20 border-[#34D399] text-[#34D399]'
                      : 'bg-[#141C2B] border-[#222C40] text-[#94A3B8]'
                  }`}
                >
                  Alpha Lock {layer.alphaLock ? 'On' : 'Off'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => addPaintLayer()}
                  className="min-h-[30px] px-2.5 rounded-[2px] bg-[#141C2B] border border-[#222C40] hover:border-[#8B5CF6] text-xs font-medium text-[#F8FAFC]"
                >
                  + Paint Layer
                </button>
              )}
            </div>

            {activeTool === 'brush' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[#94A3B8]">Color</span>
                  <label className="flex items-center gap-2 px-2 py-1 rounded-[2px] bg-[#070A10] border border-[#222C40] cursor-pointer">
                    <input
                      type="color"
                      aria-label="Brush color picker"
                      value={brush.color}
                      onChange={(e) => setBrushColor(e.target.value)}
                      className="w-5 h-5 bg-transparent border-0 cursor-pointer"
                    />
                    <span className="font-mono text-xs text-[#F8FAFC] uppercase">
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
                          ? 'border-[#8B5CF6] scale-105'
                          : 'border-[#222C40]'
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
                <Sliders className="w-4 h-4 text-[#8B5CF6]" />
                <h3 className="font-display text-sm font-semibold text-[#F8FAFC]">
                  Transform
                </h3>
              </div>
              {layer && (
                <span className="text-xs text-[#94A3B8] truncate max-w-[130px]">
                  {layer.name}
                </span>
              )}
            </div>

            {!layer || !evaluated ? (
              <p className="text-xs text-[#94A3B8] py-2">
                Select a layer on the canvas or in the Layers list to edit position, scale, rotation, and pivot.
              </p>
            ) : (
              <>
                {/* Precision 1px Nudge Pad */}
                <div className="rounded-[2px] bg-[#070A10] border border-[#222C40] p-3">
                  <div className="flex items-center justify-between gap-1.5 mb-2.5">
                    <span className="text-xs font-medium text-[#94A3B8]">
                      Precision Nudge Pad
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={toggleCanvasNudgePad}
                        aria-pressed={showCanvasNudgePad}
                        className={`px-2 py-0.5 rounded-[2px] font-mono text-[10px] border transition-colors ${
                          showCanvasNudgePad
                            ? 'bg-[#8B5CF6]/20 border-[#8B5CF6] text-[#F8FAFC]'
                            : 'bg-[#0D121D] border-[#222C40] text-[#94A3B8] hover:text-[#F8FAFC]'
                        }`}
                      >
                        {showCanvasNudgePad ? 'On Canvas' : 'Pin Corner'}
                      </button>
                      <div className="flex items-center gap-1 bg-[#0D121D] p-0.5 rounded-[2px] border border-[#222C40]">
                        <button
                          type="button"
                          onClick={() => setNudgeStep(1)}
                          className={`px-2 py-0.5 rounded-[2px] font-mono text-[11px] transition-colors ${
                            nudgeStep === 1
                              ? 'bg-[#8B5CF6] text-[#F8FAFC]'
                              : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                          }`}
                        >
                          1px
                        </button>
                        <button
                          type="button"
                          onClick={() => setNudgeStep(10)}
                          className={`px-2 py-0.5 rounded-[2px] font-mono text-[11px] transition-colors ${
                            nudgeStep === 10
                              ? 'bg-[#8B5CF6] text-[#F8FAFC]'
                              : 'text-[#94A3B8] hover:text-[#F8FAFC]'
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
                      className="min-h-[42px] flex items-center justify-center rounded-[2px] bg-[#141C2B] hover:bg-[#8B5CF6] border border-[#222C40] text-[#F8FAFC] disabled:opacity-40 transition-colors"
                    >
                      <ChevronUp className="w-5 h-5" />
                    </button>
                    <div />

                    <button
                      type="button"
                      disabled={layer.locked}
                      onClick={() => nudgeSelectedLayer(-nudgeStep, 0)}
                      aria-label={`Nudge left ${nudgeStep}px`}
                      className="min-h-[42px] flex items-center justify-center rounded-[2px] bg-[#141C2B] hover:bg-[#8B5CF6] border border-[#222C40] text-[#F8FAFC] disabled:opacity-40 transition-colors"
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
                      className="min-h-[42px] flex items-center justify-center rounded-[2px] bg-[#0D121D] hover:bg-[#141C2B] border border-[#222C40] text-[#94A3B8] hover:text-[#F8FAFC] disabled:opacity-40 transition-colors"
                    >
                      <RotateCcw className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={layer.locked}
                      onClick={() => nudgeSelectedLayer(nudgeStep, 0)}
                      aria-label={`Nudge right ${nudgeStep}px`}
                      className="min-h-[42px] flex items-center justify-center rounded-[2px] bg-[#141C2B] hover:bg-[#8B5CF6] border border-[#222C40] text-[#F8FAFC] disabled:opacity-40 transition-colors"
                    >
                      <ChevronRight className="w-5 h-5" />
                    </button>

                    <div />
                    <button
                      type="button"
                      disabled={layer.locked}
                      onClick={() => nudgeSelectedLayer(0, nudgeStep)}
                      aria-label={`Nudge down ${nudgeStep}px`}
                      className="min-h-[42px] flex items-center justify-center rounded-[2px] bg-[#141C2B] hover:bg-[#8B5CF6] border border-[#222C40] text-[#F8FAFC] disabled:opacity-40 transition-colors"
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
                    <span className="text-xs text-[#94A3B8]">Scale Proportion</span>
                    <button
                      type="button"
                      onClick={() => setLockUniformScale(!lockUniformScale)}
                      aria-pressed={lockUniformScale}
                      className="min-h-[30px] px-2 rounded-[2px] bg-[#141C2B] border border-[#222C40] text-xs text-[#F8FAFC] inline-flex items-center gap-1.5"
                    >
                      {lockUniformScale ? (
                        <>
                          <Link className="w-3 h-3 text-[#8B5CF6]" /> Locked
                        </>
                      ) : (
                        <>
                          <Unlink className="w-3 h-3 text-[#94A3B8]" /> Free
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
                </div>

                {/* Anchor / Pivot Controls */}
                <div className="pt-3 border-t border-[#222C40] space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-[#F8FAFC]">
                      <Crosshair className="w-3.5 h-3.5 text-[#FBBF24]" />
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
                      className="text-[11px] font-medium text-[#8B5CF6] hover:text-[#A78BFA] disabled:opacity-40"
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
              </>
            )}
          </section>
        )}

        {/* TAB 2: WEBGL SHADER EFFECTS & PROCEDURAL MOTION MODIFIERS */}
        {activeTab === 'effects' && (
          <section className="p-4 space-y-4" data-testid="effects-motion-panel">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                {effectsSection === 'shaders' ? (
                  <Sparkles className="w-4 h-4 text-[#34D399] shrink-0" />
                ) : (
                  <Waves className="w-4 h-4 text-[#8B5CF6] shrink-0" />
                )}
                <h3 className="font-display text-sm font-semibold text-[#F8FAFC] truncate">
                  {effectsSection === 'shaders' ? 'Effects / Shaders' : 'Procedural Motion'}
                </h3>
              </div>
              {layer && (
                <span className="text-xs text-[#94A3B8] truncate max-w-[110px]">
                  {layer.name}
                </span>
              )}
            </div>

            {/* Sub-Tab Segmented Switch: Shaders (WebGL) vs Motion */}
            <div className="grid grid-cols-2 gap-1 p-1 rounded-[2px] bg-[#070A10] border border-[#222C40]">
              <button
                type="button"
                onClick={() => setEffectsSection('shaders')}
                className={`min-h-[32px] px-2 rounded-[2px] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                  effectsSection === 'shaders'
                    ? 'bg-[#141C2B] text-[#34D399] border border-[#34D399]/45'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC]'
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
                    ? 'bg-[#141C2B] text-[#C4B5FD] border border-[#8B5CF6]/50'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC]'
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
              <p className="text-xs text-[#94A3B8] py-2">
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
                      className="min-h-[42px] px-2.5 py-1.5 rounded-[2px] bg-[#141C2B] hover:bg-[#8B5CF6]/20 border border-[#222C40] hover:border-[#8B5CF6] text-left transition-colors flex flex-col justify-center"
                    >
                      <span className="text-[11px] font-semibold text-[#F8FAFC] leading-tight truncate">
                        + {meta.catalogLabel}
                      </span>
                      <span className="text-[10px] text-[#94A3B8] leading-tight truncate">
                        {meta.shortTag}
                      </span>
                    </button>
                  ))}
                </div>

                {(layer.effects?.length ?? 0) === 0 ? (
                  <div className="rounded-[2px] bg-[#070A10] border border-[#222C40] p-4 text-center text-xs text-[#94A3B8]">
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
                    className="min-h-[38px] px-3 rounded-[2px] bg-[#141C2B] hover:bg-[#8B5CF6]/20 border border-[#222C40] hover:border-[#8B5CF6] text-xs font-medium text-[#F8FAFC] flex items-center justify-between transition-colors"
                  >
                    <span>+ Swing / Pendulum</span>
                    <span className="text-[10px] text-[#94A3B8]">Hair / Arms</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => addMotionModifier(layer.id, 'oscillate')}
                    className="min-h-[38px] px-3 rounded-[2px] bg-[#141C2B] hover:bg-[#8B5CF6]/20 border border-[#222C40] hover:border-[#8B5CF6] text-xs font-medium text-[#F8FAFC] flex items-center justify-between transition-colors"
                  >
                    <span>+ Oscillate / Float</span>
                    <span className="text-[10px] text-[#94A3B8]">Bobbing</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => addMotionModifier(layer.id, 'wiggle')}
                    className="min-h-[38px] px-3 rounded-[2px] bg-[#141C2B] hover:bg-[#8B5CF6]/20 border border-[#222C40] hover:border-[#8B5CF6] text-xs font-medium text-[#F8FAFC] flex items-center justify-between transition-colors"
                  >
                    <span>+ Wiggle / Shake</span>
                    <span className="text-[10px] text-[#94A3B8]">Camera / Impact</span>
                  </button>
                </div>

                {(layer.modifiers?.length ?? 0) === 0 ? (
                  <div className="rounded-[2px] bg-[#070A10] border border-[#222C40] p-4 text-center text-xs text-[#94A3B8]">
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

        {/* TAB 3: TEXT & LAYER STYLE */}
        {activeTab === 'style' && (
          <section className="p-4 space-y-4" data-testid="text-style-panel">
            {!layer ? (
              <p className="text-xs text-[#94A3B8] py-2">
                Select a Text or Shape layer to customize typography, outlines, and shadows.
              </p>
            ) : layer.type === 'text' ? (
              <>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Type className="w-4 h-4 text-[#F472B6]" />
                    <h3 className="font-display text-sm font-semibold text-[#F8FAFC]">
                      Typography
                    </h3>
                  </div>
                  <span className="text-[10px] font-mono text-[#94A3B8]">
                    EN + العربية
                  </span>
                </div>

                {/* Live Text Content Editor */}
                <div className="space-y-1.5">
                  <label htmlFor="text-content-input" className="text-xs text-[#94A3B8]">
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
                    className="w-full px-3 py-2 rounded-[2px] bg-[#070A10] border border-[#222C40] text-sm text-[#F8FAFC] focus:outline-none focus:border-[#8B5CF6] resize-none"
                    style={{ fontFamily: textStyle.fontFamily }}
                  />
                </div>

                {/* Font Selector */}
                <div className="space-y-1.5">
                  <label htmlFor="text-font-select" className="text-xs text-[#94A3B8]">
                    Font Family
                  </label>
                  <select
                    id="text-font-select"
                    value={textStyle.fontFamily}
                    onChange={(e) =>
                      updateTextStyle(layer.id, { fontFamily: e.target.value }, true)
                    }
                    className="w-full h-9 px-2.5 rounded-[2px] bg-[#070A10] border border-[#222C40] text-xs text-[#F8FAFC] focus:outline-none focus:border-[#8B5CF6]"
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
                    <span className="text-xs text-[#94A3B8]">Weight</span>
                    <div className="flex items-center gap-1 bg-[#070A10] p-0.5 rounded-[2px] border border-[#222C40]">
                      {([400, 600, 700] as const).map((w) => (
                        <button
                          key={w}
                          type="button"
                          onClick={() => updateTextStyle(layer.id, { fontWeight: w }, true)}
                          className={`flex-1 py-1 rounded-[2px] text-[11px] font-mono transition-colors ${
                            textStyle.fontWeight === w
                              ? 'bg-[#8B5CF6] text-[#F8FAFC]'
                              : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                          }`}
                        >
                          {w === 400 ? 'Reg' : w === 600 ? 'Semi' : 'Bold'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <span className="text-xs text-[#94A3B8]">Alignment</span>
                    <div className="flex items-center gap-1 bg-[#070A10] p-0.5 rounded-[2px] border border-[#222C40]">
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
                              ? 'bg-[#8B5CF6] text-[#F8FAFC]'
                              : 'text-[#94A3B8] hover:text-[#F8FAFC]'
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
                <div className="pt-3 border-t border-[#222C40] space-y-3">
                  <div className="flex items-center justify-between">
                    <label htmlFor="text-fill-color" className="text-xs text-[#94A3B8]">
                      Fill Color
                    </label>
                    <label className="flex items-center gap-2 px-2 py-1 rounded-[2px] bg-[#070A10] border border-[#222C40] cursor-pointer">
                      <input
                        id="text-fill-color"
                        type="color"
                        value={textStyle.fillColor}
                        onChange={(e) =>
                          updateTextStyle(layer.id, { fillColor: e.target.value }, true)
                        }
                        className="w-5 h-5 bg-transparent border-0 cursor-pointer"
                      />
                      <span className="font-mono text-xs text-[#F8FAFC] uppercase">
                        {textStyle.fillColor}
                      </span>
                    </label>
                  </div>

                  <div className="flex items-center justify-between">
                    <label htmlFor="text-stroke-color" className="text-xs text-[#94A3B8]">
                      Outline Color
                    </label>
                    <label className="flex items-center gap-2 px-2 py-1 rounded-[2px] bg-[#070A10] border border-[#222C40] cursor-pointer">
                      <input
                        id="text-stroke-color"
                        type="color"
                        value={textStyle.strokeColor}
                        onChange={(e) =>
                          updateTextStyle(layer.id, { strokeColor: e.target.value }, true)
                        }
                        className="w-5 h-5 bg-transparent border-0 cursor-pointer"
                      />
                      <span className="font-mono text-xs text-[#F8FAFC] uppercase">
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
                <div className="pt-3 border-t border-[#222C40] space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-[#F8FAFC]">Drop Shadow</span>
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
                          ? 'bg-[#34D399]/18 border-[#34D399] text-[#34D399]'
                          : 'bg-[#070A10] border-[#222C40] text-[#94A3B8]'
                      }`}
                    >
                      {textStyle.shadowEnabled ? 'On' : 'Off'}
                    </button>
                  </div>

                  {textStyle.shadowEnabled && (
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <label htmlFor="text-shadow-color" className="text-xs text-[#94A3B8]">
                          Shadow Color
                        </label>
                        <label className="flex items-center gap-2 px-2 py-1 rounded-[2px] bg-[#070A10] border border-[#222C40] cursor-pointer">
                          <input
                            id="text-shadow-color"
                            type="color"
                            value={textStyle.shadowColor}
                            onChange={(e) =>
                              updateTextStyle(layer.id, { shadowColor: e.target.value }, true)
                            }
                            className="w-5 h-5 bg-transparent border-0 cursor-pointer"
                          />
                          <span className="font-mono text-xs text-[#F8FAFC] uppercase">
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
                  <Sparkles className="w-4 h-4 text-[#8B5CF6]" />
                  <h3 className="font-display text-sm font-semibold text-[#F8FAFC]">
                    Shape Style
                  </h3>
                </div>
                <div className="flex items-center justify-between">
                  <label htmlFor="shape-fill-color" className="text-xs text-[#94A3B8]">
                    Fill Color
                  </label>
                  <label className="flex items-center gap-2 px-2 py-1 rounded-[2px] bg-[#070A10] border border-[#222C40] cursor-pointer">
                    <input
                      id="shape-fill-color"
                      type="color"
                      value={layer.fillColor ?? '#8B5CF6'}
                      onChange={(e) =>
                        updateLayer(layer.id, { fillColor: e.target.value }, true, 'Change Fill')
                      }
                      className="w-5 h-5 bg-transparent border-0 cursor-pointer"
                    />
                    <span className="font-mono text-xs text-[#F8FAFC] uppercase">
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
              <div className="rounded-[2px] bg-[#070A10] border border-[#222C40] p-4 text-center space-y-3">
                <p className="text-xs text-[#94A3B8]">
                  Select a Text or Shape layer to customize style options, or create a new Text layer.
                </p>
                <button
                  type="button"
                  onClick={() => addTextLayer()}
                  className="min-h-[38px] px-3.5 rounded-[2px] bg-[#8B5CF6] hover:bg-[#7C3AED] border border-[#A78BFA]/40 text-xs font-semibold text-[#F8FAFC] inline-flex items-center gap-1.5"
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
