import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Check,
  ClipboardPaste,
  Copy,
  RotateCcw,
  Waves,
  X,
} from 'lucide-react';
import type { AnimatableProperty, EasingCurve, EasingKind } from '../types/qamar';
import { useProjectStore } from '../store/useProjectStore';
import { useTimelineStore } from '../store/useTimelineStore';
import {
  DEFAULT_EASING_CURVE,
  EASING_PRESETS,
  evaluateEasingCurve,
  sampleEasingCurve,
  sortKeyframes,
} from '../engine/animationEvaluator';
import { SHADER_EFFECT_CATALOG } from '../engine/shaderFilters';
import { roundTo } from '../engine/transformMath';
import { t, useLang } from '../i18n';

const PROPERTY_LABELS: Record<AnimatableProperty, string> = {
  x: 'Position X',
  y: 'Position Y',
  scaleX: 'Scale X',
  scaleY: 'Scale Y',
  rotation: 'Rotation',
  skewX: 'Skew X',
  skewY: 'Skew Y',
  opacity: 'Opacity',
  anchorX: 'Pivot X',
  anchorY: 'Pivot Y',
};

const SVG_W = 360;
const SVG_H = 224;
const PAD_X = 34;
const PAD_Y = 38;
const PLOT_W = SVG_W - PAD_X * 2;
const PLOT_H = SVG_H - PAD_Y * 2;

// Vertical mapping maps v in [-0.45, 1.45] cleanly inside SVG_H
const V_MIN = -0.45;
const V_MAX = 1.45;

function toSvgX(t: number): number {
  return PAD_X + t * PLOT_W;
}

function toSvgY(v: number): number {
  const norm = (v - V_MIN) / (V_MAX - V_MIN);
  return SVG_H - PAD_Y * 0.45 - norm * (SVG_H - PAD_Y * 0.9);
}

function fromSvgCoords(
  svgX: number,
  svgY: number
): { t: number; v: number } {
  const t = Math.max(0, Math.min(1, (svgX - PAD_X) / PLOT_W));
  const usableH = SVG_H - PAD_Y * 0.9;
  const norm = (SVG_H - PAD_Y * 0.45 - svgY) / usableH;
  const v = Math.max(-0.55, Math.min(1.55, V_MIN + norm * (V_MAX - V_MIN)));
  return { t: roundTo(t, 2), v: roundTo(v, 2) };
}

function sliderPct(value: number, min: number, max: number): string {
  const pct = ((value - min) / Math.max(1e-5, max - min)) * 100;
  return `${Math.max(0, Math.min(100, pct))}%`;
}

export const GraphEditorModal: React.FC = () => {
  const { dir } = useLang();
  const graphEditorOpen = useTimelineStore((s) => s.graphEditorOpen);
  const selectedKeyframe = useTimelineStore((s) => s.selectedKeyframe);
  const closeGraphEditor = useTimelineStore((s) => s.closeGraphEditor);
  const copiedCurve = useTimelineStore((s) => s.copiedCurve);
  const setCopiedCurve = useTimelineStore((s) => s.setCopiedCurve);

  const activeProject = useProjectStore((s) => s.activeProject);
  const compositionStack = useProjectStore((s) => s.compositionStack);
  const updateKeyframeEasing = useProjectStore((s) => s.updateKeyframeEasing);
  const updateShaderEffectKeyframeEasing = useProjectStore(
    (s) => s.updateShaderEffectKeyframeEasing
  );
  const pushHistorySnapshot = useProjectStore((s) => s.pushHistorySnapshot);
  const setNotice = useProjectStore((s) => s.setNotice);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const [draggingHandle, setDraggingHandle] = useState<'p1' | 'p2' | null>(null);
  const [copiedFeedback, setCopiedFeedback] = useState(false);
  const [previewT, setPreviewT] = useState(0);

  // Smooth live motion preview dot while graph editor is open
  useEffect(() => {
    if (!graphEditorOpen) return;
    let rafId = 0;
    let start = performance.now();
    const cycleMs = 1650;

    const tick = (now: number) => {
      const elapsed = (now - start) % cycleMs;
      // Hold briefly at end for clarity
      const rawT = Math.min(1, elapsed / (cycleMs * 0.8));
      setPreviewT(rawT);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [graphEditorOpen]);

  // Resolve target keyframe + its span partner (supports both transform tracks and shader effect tracks)
  const resolved = useMemo(() => {
    if (!activeProject || !selectedKeyframe) return null;
    const compId =
      compositionStack[compositionStack.length - 1] ?? activeProject.rootCompositionId;
    const comp = activeProject.compositions[compId];
    if (!comp) return null;
    const layer = comp.layers.find((l) => l.id === selectedKeyframe.layerId);
    if (!layer) return null;

    let rawTrack;
    let displayPropLabel = '';
    if (selectedKeyframe.effectId) {
      const fx = layer.effects?.find((e) => e.id === selectedKeyframe.effectId);
      if (!fx) return null;
      rawTrack = fx.keyframes?.[selectedKeyframe.property];
      const meta = SHADER_EFFECT_CATALOG[fx.type];
      const paramLabel =
        meta.params.find((p) => p.key === selectedKeyframe.property)?.label ??
        selectedKeyframe.property;
      displayPropLabel = `${t(meta.label)} · ${t(paramLabel)}`;
    } else {
      const prop = selectedKeyframe.property as AnimatableProperty;
      rawTrack = layer.keyframes?.[prop];
      displayPropLabel = t(PROPERTY_LABELS[prop] ?? selectedKeyframe.property);
    }

    if (!rawTrack || rawTrack.length === 0) return null;

    const sorted = sortKeyframes(rawTrack);
    let idx = sorted.findIndex((k) => k.id === selectedKeyframe.keyframeId);
    if (idx === -1) return null;

    // If user clicked the final keyframe in a multi-keyframe track, edit the incoming span (prev -> last)
    if (idx === sorted.length - 1 && sorted.length >= 2) {
      idx = sorted.length - 2;
    }

    const startKf = sorted[idx];
    const endKf = sorted[idx + 1] ?? null;

    return {
      layer,
      effectId: selectedKeyframe.effectId,
      property: selectedKeyframe.property,
      displayPropLabel,
      startKf,
      endKf,
      curve: startKf.easing ?? DEFAULT_EASING_CURVE,
    };
  }, [activeProject, compositionStack, selectedKeyframe]);

  if (!graphEditorOpen || !resolved) return null;

  const { layer, effectId, property, displayPropLabel, startKf, endKf, curve } = resolved;

  const applyCurve = (next: EasingCurve, recordHistory = false) => {
    if (effectId) {
      updateShaderEffectKeyframeEasing(
        layer.id,
        effectId,
        property,
        startKf.id,
        next,
        recordHistory
      );
    } else {
      updateKeyframeEasing(
        layer.id,
        property as AnimatableProperty,
        startKf.id,
        next,
        recordHistory
      );
    }
  };

  const sampledPoints = sampleEasingCurve(curve, 96);
  const pathD = sampledPoints
    .map(
      (pt, i) =>
        `${i === 0 ? 'M' : 'L'} ${toSvgX(pt.t).toFixed(2)} ${toSvgY(pt.v).toFixed(2)}`
    )
    .join(' ');

  const previewVal = evaluateEasingCurve(previewT, curve);
  const previewDotX = toSvgX(previewT);
  const previewDotY = toSvgY(previewVal);

  const [x1, y1, x2, y2] = curve.bezier;
  const p1Svg = { x: toSvgX(x1), y: toSvgY(y1) };
  const p2Svg = { x: toSvgX(x2), y: toSvgY(y2) };
  const startSvg = { x: toSvgX(0), y: toSvgY(0) };
  const endSvg = { x: toSvgX(1), y: toSvgY(1) };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!draggingHandle || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const sx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * SVG_W;
    const sy = ((e.clientY - rect.top) / Math.max(1, rect.height)) * SVG_H;
    const { t, v } = fromSvgCoords(sx, sy);

    const nextBezier: [number, number, number, number] =
      draggingHandle === 'p1' ? [t, v, x2, y2] : [x1, y1, t, v];

    applyCurve(
      {
        ...curve,
        kind: 'cubicBezier',
        bezier: nextBezier,
      },
      false
    );
  };

  const handleCopyCurve = () => {
    setCopiedCurve(curve);
    setCopiedFeedback(true);
    setNotice(t('Copied {kind} curve from {name}.', { kind: curve.kind, name: layer.name }));
    window.setTimeout(() => setCopiedFeedback(false), 1600);
  };

  const handlePasteCurve = () => {
    if (!copiedCurve) return;
    applyCurve(structuredClone(copiedCurve), true);
    setNotice(t('Pasted easing curve onto {name} ({prop}).', { name: layer.name, prop: displayPropLabel }));
  };

  const isWaveOrPhysics =
    curve.kind === 'bounce' ||
    curve.kind === 'elastic' ||
    curve.kind === 'sineWave' ||
    curve.kind === 'overshoot';

  const setKind = (kind: EasingKind) => {
    if (kind === 'cubicBezier') {
      applyCurve({ ...curve, kind: 'cubicBezier' }, true);
      return;
    }
    const presetEntry = Object.values(EASING_PRESETS).find((p) => p.curve.kind === kind);
    if (presetEntry) {
      applyCurve(structuredClone(presetEntry.curve), true);
    }
  };

  return (
    <div
      dir={dir}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[var(--bg-app)]/80 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t("Easing and Wave Graph Editor")}
      data-testid="graph-editor-modal"
    >
      <div className="w-full sm:max-w-xl max-h-[92vh] overflow-y-auto rounded-[2px] bg-[var(--bg-panel)] border border-[var(--border)] shadow-2xl flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-[var(--border)] bg-[var(--bg-elevated)]">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Waves className="w-4 h-4 text-[var(--accent)] shrink-0" />
              <h2 className="font-display text-sm sm:text-base font-bold text-[var(--text-main)] truncate">
                {t("Easing & Wave Graph Editor")}
              </h2>
            </div>
            <p className="text-[11px] font-mono text-[var(--text-muted)] mt-0.5 truncate">
              {layer.name} · {displayPropLabel} · F{' '}
              {String(startKf.frame).padStart(3, '0')}
              {endKf ? ` → F ${String(endKf.frame).padStart(3, '0')}` : ' (Outgoing)'}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleCopyCurve}
              aria-label={t("Copy easing curve")}
              className="min-h-[36px] px-2.5 rounded-[2px] bg-[var(--bg-panel)] hover:bg-[var(--accent)]/20 border border-[var(--border)] hover:border-[var(--accent)] text-xs font-medium text-[var(--text-main)] inline-flex items-center gap-1.5 transition-colors"
            >
              {copiedFeedback ? (
                <Check className="w-3.5 h-3.5 text-[var(--mint)]" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              )}
              <span>{copiedFeedback ? t('Copied') : t('Copy Curve')}</span>
            </button>

            <button
              type="button"
              disabled={!copiedCurve}
              onClick={handlePasteCurve}
              aria-label={t("Paste easing curve")}
              className="min-h-[36px] px-2.5 rounded-[2px] bg-[var(--bg-panel)] hover:bg-[var(--accent)]/20 border border-[var(--border)] hover:border-[var(--accent)] text-xs font-medium text-[var(--text-main)] inline-flex items-center gap-1.5 disabled:opacity-40 transition-colors"
            >
              <ClipboardPaste className="w-3.5 h-3.5 text-[var(--amber)]" />
              <span>{t("Paste")}</span>
            </button>

            <button
              type="button"
              onClick={closeGraphEditor}
              aria-label={t("Close graph editor")}
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-[2px] border border-[var(--border)] bg-[var(--bg-panel)] text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-elevated)] transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 space-y-4">
          {/* Interactive Graph + Live Vertical Motion Bar */}
          <div className="flex items-stretch gap-3">
            <div className="relative flex-1 rounded-[2px] bg-[var(--bg-app)] border border-[var(--border)] overflow-hidden">
              <svg
                ref={svgRef}
                viewBox={`0 0 ${SVG_W} ${SVG_H}`}
                className="w-full h-52 sm:h-56 touch-none select-none block"
                onPointerMove={handleSvgPointerMove}
                onPointerUp={() => setDraggingHandle(null)}
                onPointerCancel={() => setDraggingHandle(null)}
              >
                <defs>
                  <linearGradient id="qamarCurveGlow" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#8B5CF6" />
                    <stop offset="100%" stopColor="#C4B5FD" />
                  </linearGradient>
                </defs>

                {/* Grid Lines */}
                {[0, 0.25, 0.5, 0.75, 1].map((tTick) => (
                  <line
                    key={`gx-${tTick}`}
                    x1={toSvgX(tTick)}
                    y1={14}
                    x2={toSvgX(tTick)}
                    y2={SVG_H - 14}
                    stroke="#141C2B"
                    strokeWidth="1"
                  />
                ))}

                {/* Baseline 0.0 and Target 1.0 */}
                <line
                  x1={PAD_X}
                  y1={toSvgY(0)}
                  x2={SVG_W - PAD_X}
                  y2={toSvgY(0)}
                  stroke="#222C40"
                  strokeWidth="1.2"
                  strokeDasharray="4 4"
                />
                <line
                  x1={PAD_X}
                  y1={toSvgY(1)}
                  x2={SVG_W - PAD_X}
                  y2={toSvgY(1)}
                  stroke="#222C40"
                  strokeWidth="1.2"
                  strokeDasharray="4 4"
                />
                <text
                  x={10}
                  y={toSvgY(1) + 4}
                  fill="#94A3B8"
                  fontSize="9"
                  fontFamily="JetBrains Mono, monospace"
                >
                  1.0
                </text>
                <text
                  x={10}
                  y={toSvgY(0) + 4}
                  fill="#94A3B8"
                  fontSize="9"
                  fontFamily="JetBrains Mono, monospace"
                >
                  0.0
                </text>

                {/* Linear Reference Diagonal */}
                <line
                  x1={startSvg.x}
                  y1={startSvg.y}
                  x2={endSvg.x}
                  y2={endSvg.y}
                  stroke="#222C40"
                  strokeWidth="1"
                  opacity="0.55"
                />

                {/* Sampled Easing / Wave / Bounce Curve */}
                <path
                  d={pathD}
                  fill="none"
                  stroke="url(#qamarCurveGlow)"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />

                {/* Cubic-Bezier Control Tangent Lines & Draggable Handles */}
                {curve.kind === 'cubicBezier' && (
                  <>
                    <line
                      x1={startSvg.x}
                      y1={startSvg.y}
                      x2={p1Svg.x}
                      y2={p1Svg.y}
                      stroke="#FBBF24"
                      strokeWidth="1.5"
                      strokeDasharray="3 3"
                    />
                    <line
                      x1={endSvg.x}
                      y1={endSvg.y}
                      x2={p2Svg.x}
                      y2={p2Svg.y}
                      stroke="#34D399"
                      strokeWidth="1.5"
                      strokeDasharray="3 3"
                    />

                    {/* Handle P1 */}
                    <circle
                      cx={p1Svg.x}
                      cy={p1Svg.y}
                      r="11"
                      fill="#FBBF24"
                      fillOpacity="0.18"
                      className="cursor-grab active:cursor-grabbing"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        svgRef.current?.setPointerCapture(e.pointerId);
                        pushHistorySnapshot('Edit Bezier Handle');
                        setDraggingHandle('p1');
                      }}
                    />
                    <circle
                      cx={p1Svg.x}
                      cy={p1Svg.y}
                      r="6"
                      fill="#FBBF24"
                      stroke="#F8FAFC"
                      strokeWidth="2"
                      className="pointer-events-none"
                    />

                    {/* Handle P2 */}
                    <circle
                      cx={p2Svg.x}
                      cy={p2Svg.y}
                      r="11"
                      fill="#34D399"
                      fillOpacity="0.18"
                      className="cursor-grab active:cursor-grabbing"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        svgRef.current?.setPointerCapture(e.pointerId);
                        pushHistorySnapshot('Edit Bezier Handle');
                        setDraggingHandle('p2');
                      }}
                    />
                    <circle
                      cx={p2Svg.x}
                      cy={p2Svg.y}
                      r="6"
                      fill="#34D399"
                      stroke="#F8FAFC"
                      strokeWidth="2"
                      className="pointer-events-none"
                    />
                  </>
                )}

                {/* Start & End Keyframe Nodes */}
                <rect
                  x={startSvg.x - 4.5}
                  y={startSvg.y - 4.5}
                  width="9"
                  height="9"
                  transform={`rotate(45 ${startSvg.x} ${startSvg.y})`}
                  fill="#FBBF24"
                  stroke="#F8FAFC"
                  strokeWidth="1.5"
                />
                <rect
                  x={endSvg.x - 4.5}
                  y={endSvg.y - 4.5}
                  width="9"
                  height="9"
                  transform={`rotate(45 ${endSvg.x} ${endSvg.y})`}
                  fill="#FBBF24"
                  stroke="#F8FAFC"
                  strokeWidth="1.5"
                />

                {/* Live Animated Preview Bead */}
                <circle
                  cx={previewDotX}
                  cy={previewDotY}
                  r="5.5"
                  fill="#F8FAFC"
                  stroke="#8B5CF6"
                  strokeWidth="2.5"
                />
              </svg>

              {/* Corner hint */}
              <div className="pointer-events-none absolute top-2 right-2.5 px-2 py-0.5 rounded-[2px] bg-[var(--bg-panel)] border border-[var(--border)] font-mono text-[10px] text-[var(--text-muted)]">
                {curve.kind === 'cubicBezier'
                  ? `bezier(${x1}, ${y1}, ${x2}, ${y2})`
                  : `${curve.kind} · ${curve.frequency}Hz`}
              </div>
            </div>

            {/* Live Vertical Motion Feel Preview Rail */}
            <div
              className="w-11 rounded-[2px] bg-[var(--bg-app)] border border-[var(--border)] relative overflow-hidden shrink-0 flex flex-col items-center justify-between py-2"
              aria-hidden="true"
            >
              <span className="font-mono text-[9px] text-[var(--text-muted)]">{t("END")}</span>
              <div
                className="w-5 h-5 rounded-[2px] bg-[var(--accent)] border border-[var(--text-main)] qamar-active-glow absolute left-1/2 -translate-x-1/2"
                style={{
                  top: `${Math.max(
                    10,
                    Math.min(
                      88,
                      ((toSvgY(previewVal) / SVG_H) * 100)
                    )
                  )}%`,
                  transform: 'translate(-50%, -50%)',
                }}
              />
              <span className="font-mono text-[9px] text-[var(--text-muted)]">0</span>
            </div>
          </div>

          {/* Presets: Bezier + Anime/Gacha Wave/Bounce Curves */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--text-muted)] inline-flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-[var(--accent)]" />
                {t("Curve Presets (Bezier & Anime Wave / Bounce)")}
              </span>
              <button
                type="button"
                onClick={() => applyCurve(structuredClone(DEFAULT_EASING_CURVE), true)}
                className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-main)] inline-flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" />
                {t("Reset")}
              </button>
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
              {Object.entries(EASING_PRESETS).map(([key, preset]) => {
                const isActive =
                  curve.kind === preset.curve.kind &&
                  (curve.kind !== 'cubicBezier' ||
                    (Math.abs(curve.bezier[0] - preset.curve.bezier[0]) < 0.03 &&
                      Math.abs(curve.bezier[1] - preset.curve.bezier[1]) < 0.03 &&
                      Math.abs(curve.bezier[2] - preset.curve.bezier[2]) < 0.03 &&
                      Math.abs(curve.bezier[3] - preset.curve.bezier[3]) < 0.03));

                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => applyCurve(structuredClone(preset.curve), true)}
                    className={`min-h-[38px] px-2.5 rounded-[2px] border text-xs font-medium transition-all ${
                      isActive
                        ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--on-accent)] qamar-active-glow'
                        : 'bg-[var(--bg-elevated)] border-[var(--border)] text-[var(--text-main)]/90 hover:border-[var(--accent)]/70'
                    }`}
                  >
                    {t(preset.label)}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => setKind('cubicBezier')}
                className={`min-h-[38px] px-2.5 rounded-[2px] border text-xs font-medium transition-all ${
                  curve.kind === 'cubicBezier'
                    ? 'bg-[var(--bg-elevated)] border-[var(--amber)] text-[var(--amber)]'
                    : 'bg-[var(--bg-elevated)] border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                }`}
              >
                {t("Custom Bezier")}
              </button>
            </div>
          </div>

          {/* Wave / Bounce / Elastic / Overshoot Sliders */}
          {isWaveOrPhysics && (
            <div className="rounded-[2px] bg-[var(--bg-app)] border border-[var(--border)] p-3.5 space-y-3">
              {/* Frequency (Waves) */}
              {curve.kind !== 'overshoot' && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor="curve-freq-slider" className="text-[var(--text-muted)]">
                      {t("Frequency (Waves)")}
                    </label>
                    <span className="font-mono text-[11px] text-[var(--text-main)] px-2 py-0.5 rounded-[2px] bg-[var(--bg-elevated)] border border-[var(--border)]">
                      {curve.frequency.toFixed(2)}×
                    </span>
                  </div>
                  <input
                    id="curve-freq-slider"
                    type="range"
                    min={0.5}
                    max={8}
                    step={0.25}
                    value={curve.frequency}
                    onPointerDown={() => pushHistorySnapshot('Adjust Curve Frequency')}
                    onChange={(e) =>
                      applyCurve({ ...curve, frequency: Number(e.target.value) }, false)
                    }
                    style={
                      { '--slider-pct': sliderPct(curve.frequency, 0.5, 8) } as React.CSSProperties
                    }
                    className="qamar-slider w-full"
                  />
                </div>
              )}

              {/* Amplitude (Bounce height) */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="curve-amp-slider" className="text-[var(--text-muted)]">
                    {t("Amplitude (Bounce Height)")}
                  </label>
                  <span className="font-mono text-[11px] text-[var(--text-main)] px-2 py-0.5 rounded-[2px] bg-[var(--bg-elevated)] border border-[var(--border)]">
                    {Math.round(curve.amplitude * 100)}%
                  </span>
                </div>
                <input
                  id="curve-amp-slider"
                  type="range"
                  min={0.1}
                  max={2}
                  step={0.05}
                  value={curve.amplitude}
                  onPointerDown={() => pushHistorySnapshot('Adjust Curve Amplitude')}
                  onChange={(e) =>
                    applyCurve({ ...curve, amplitude: Number(e.target.value) }, false)
                  }
                  style={
                    { '--slider-pct': sliderPct(curve.amplitude, 0.1, 2) } as React.CSSProperties
                  }
                  className="qamar-slider w-full"
                />
              </div>

              {/* Damping / Decay */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="curve-damp-slider" className="text-[var(--text-muted)]">
                    {t("Damping / Decay")}
                  </label>
                  <span className="font-mono text-[11px] text-[var(--text-main)] px-2 py-0.5 rounded-[2px] bg-[var(--bg-elevated)] border border-[var(--border)]">
                    {Math.round(curve.damping * 100)}%
                  </span>
                </div>
                <input
                  id="curve-damp-slider"
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={curve.damping}
                  onPointerDown={() => pushHistorySnapshot('Adjust Curve Damping')}
                  onChange={(e) =>
                    applyCurve({ ...curve, damping: Number(e.target.value) }, false)
                  }
                  style={
                    { '--slider-pct': sliderPct(curve.damping, 0, 1) } as React.CSSProperties
                  }
                  className="qamar-slider w-full"
                />
              </div>
            </div>
          )}

          {curve.kind === 'cubicBezier' && (
            <div className="rounded-[2px] bg-[var(--bg-app)] border border-[var(--border)] px-3.5 py-2.5 flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span>{t("Drag the amber & mint handles on the graph to sculpt velocity.")}</span>
              <span className="font-mono text-[var(--text-main)] shrink-0 ml-2">
                P1({x1},{y1}) · P2({x2},{y2})
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
