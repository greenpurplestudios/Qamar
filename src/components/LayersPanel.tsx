import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Copy,
  CornerDownRight,
  Diamond,
  Eye,
  EyeOff,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  Link2,
  Lock,
  Paintbrush,
  Shapes,
  Sparkles,
  Trash2,
  Type,
  Unlock,
  Waves,
} from 'lucide-react';
import type { BlendModeType, Layer } from '../types/qamar';
import { useLongPressReorder } from '../hooks/useLongPressReorder';
import { useProjectStore } from '../store/useProjectStore';
import { wouldCreateCycle } from '../engine/transformMath';
import { BLEND_MODE_OPTIONS } from '../engine/shaderFilters';
import { t, useLang } from '../i18n';

function LayerTypeIcon({ type }: { type: Layer['type'] }) {
  switch (type) {
    case 'group':
      return <FolderOpen className="w-4 h-4 text-[var(--amber)] shrink-0" />;
    case 'paint':
      return <Paintbrush className="w-4 h-4 text-[var(--mint)] shrink-0" />;
    case 'image':
      return <ImageIcon className="w-4 h-4 text-[#38BDF8] shrink-0" />;
    case 'text':
      return <Type className="w-4 h-4 text-[#F472B6] shrink-0" />;
    case 'shape':
    default:
      return <Shapes className="w-4 h-4 text-[var(--accent)] shrink-0" />;
  }
}

export const LayersPanel: React.FC = () => {
  const { dir } = useLang();
  const activeProject = useProjectStore((s) => s.activeProject);
  const compositionStack = useProjectStore((s) => s.compositionStack);
  const selectedLayerId = useProjectStore((s) => s.selectedLayerId);
  const selectLayer = useProjectStore((s) => s.selectLayer);
  const enterGroupComposition = useProjectStore((s) => s.enterGroupComposition);
  const updateLayer = useProjectStore((s) => s.updateLayer);
  const moveLayerOrder = useProjectStore((s) => s.moveLayerOrder);
  const reorderLayer = useProjectStore((s) => s.reorderLayer);
  const duplicateLayer = useProjectStore((s) => s.duplicateLayer);
  const deleteLayer = useProjectStore((s) => s.deleteLayer);
  const setLayerParent = useProjectStore((s) => s.setLayerParent);

  const listRef = useRef<HTMLDivElement | null>(null);
  const layerCount = activeProject
    ? activeProject.compositions[
        compositionStack[compositionStack.length - 1] ?? activeProject.rootCompositionId
      ]?.layers.length ?? 0
    : 0;
  // Long-press drag reorder (list shows top layer first, so map display → stack indices)
  const reorder = useLongPressReorder({
    scrollRef: listRef,
    onReorder: (fromRow, toRow) =>
      reorderLayer(layerCount - 1 - fromRow, layerCount - 1 - toRow),
  });

  if (!activeProject) return null;
  const activeCompId =
    compositionStack[compositionStack.length - 1] ?? activeProject.rootCompositionId;
  const comp = activeProject.compositions[activeCompId];
  if (!comp) return null;

  // Display top-to-bottom (highest z-index at top of list)
  const displayLayers = [...comp.layers].reverse();
  const layerMap = new Map(comp.layers.map((l) => [l.id, l]));

  return (
    <div dir={dir} className="flex flex-col h-full min-h-0 bg-[var(--bg-panel)]" data-testid="layers-panel">
      <div className="flex items-center justify-between px-4 py-2.5 bg-[var(--bg-elevated)] border-b border-[var(--border)] shrink-0">
        <div className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-[var(--accent)]" />
          <h2 className="font-display text-sm font-semibold text-[var(--text-main)]">
            {t("Layers")}
          </h2>
          <span className="font-mono text-xs text-[var(--text-muted)]">
            {comp.layers.length}
          </span>
        </div>
        <span className="text-xs text-[var(--text-muted)] truncate max-w-[140px]">
          {comp.name}
        </span>
      </div>

      {displayLayers.length === 0 ? (
        <div className="p-6 text-center text-sm text-[var(--text-muted)]">
          {t("No layers in this composition yet. Use the + tool to add text, shapes, paint, images, or groups.")}
        </div>
      ) : (
        <div ref={listRef} className="flex-1 overflow-y-auto divide-y divide-[var(--border)]">
          {displayLayers.map((layer, rowIndex) => {
            const isSelected = layer.id === selectedLayerId;
            const parentLayer = layer.parentId ? layerMap.get(layer.parentId) : null;
            const nestedComp =
              layer.type === 'group' && layer.compositionId
                ? activeProject.compositions[layer.compositionId]
                : null;
            const compIndex = comp.layers.findIndex((l) => l.id === layer.id);
            const canMoveUp = compIndex < comp.layers.length - 1;
            const canMoveDown = compIndex > 0;

            const hasKeyframes = Boolean(
              (layer.keyframes &&
                Object.values(layer.keyframes).some((t) => t && t.length > 0)) ||
                (layer.effects &&
                  layer.effects.some(
                    (fx) =>
                      fx.keyframes &&
                      Object.values(fx.keyframes).some((t) => t && t.length > 0)
                  ))
            );
            const activeModifiers = (layer.modifiers ?? []).filter((m) => m.enabled).length;
            const activeShaders = (layer.effects ?? []).filter((e) => e.enabled).length;
            const blendMode = layer.blendMode ?? 'normal';
            const blendLabel =
              blendMode !== 'normal'
                ? BLEND_MODE_OPTIONS.find((b) => b.value === blendMode)?.label.split(' ')[0] ??
                  blendMode
                : null;
            const canClipBelow = compIndex > 0;
            const opacityPct = Math.round(layer.opacity * 100);

            return (
              <div
                key={layer.id}
                {...reorder.getItemProps(rowIndex)}
                className={`relative transition-colors ${
                  reorder.dragIndex === rowIndex ? 'opacity-60 outline outline-1 outline-[var(--accent)]' : ''
                } ${
                  reorder.overIndex === rowIndex && reorder.dragIndex !== null && reorder.dragIndex !== rowIndex
                    ? reorder.overIndex < reorder.dragIndex
                      ? 'shadow-[inset_0_2px_0_var(--accent)]'
                      : 'shadow-[inset_0_-2px_0_var(--accent)]'
                    : ''
                } ${
                  isSelected
                    ? 'bg-[var(--bg-elevated)] ring-1 ring-inset ring-[var(--accent)]/60'
                    : 'bg-[var(--bg-panel)] hover:bg-[var(--bg-elevated)]/65'
                }`}
              >
                {/* Primary Layer Row */}
                <div className="flex items-center gap-1 px-2 py-1.5">
                  {/* Expand/Collapse for Groups or Clipping Mask Downward-Arrow Indent */}
                  {layer.type === 'group' ? (
                    <button
                      type="button"
                      onClick={() =>
                        updateLayer(layer.id, { expanded: !layer.expanded })
                      }
                      aria-label={
                        layer.expanded
                          ? `Collapse group ${layer.name}`
                          : `Expand group ${layer.name}`
                      }
                      aria-expanded={Boolean(layer.expanded)}
                      className="min-h-[36px] min-w-[24px] flex items-center justify-center rounded-[2px] text-[var(--text-muted)] hover:text-[var(--text-main)] shrink-0"
                    >
                      {layer.expanded ? (
                        <ChevronDown className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5" />
                      )}
                    </button>
                  ) : layer.clipToBelow ? (
                    <span
                      title={t("Clipped to layer below")}
                      aria-label={t("Clipped to layer below")}
                      className="min-w-[22px] pl-1 flex items-center justify-center text-[var(--mint)] shrink-0"
                    >
                      <CornerDownRight className="w-3.5 h-3.5" />
                    </span>
                  ) : (
                    <span className="w-1 shrink-0" aria-hidden="true" />
                  )}

                  {/* Select Layer Button */}
                  <button
                    type="button"
                    onClick={() => selectLayer(layer.id)}
                    aria-label={`Select layer ${layer.name}`}
                    className={`flex-1 min-w-0 min-h-[40px] flex items-center gap-2 text-left rounded-[2px] px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                      layer.clipToBelow ? 'pl-1.5' : ''
                    }`}
                  >
                    <LayerTypeIcon type={layer.type} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`text-[13px] font-medium truncate ${
                            isSelected ? 'text-[var(--text-main)]' : 'text-[var(--text-main)]/90'
                          }`}
                        >
                          {layer.name}
                        </span>
                        {hasKeyframes && (
                          <span title={t("Has animated keyframes")} className="shrink-0">
                            <Diamond className="w-2.5 h-2.5 text-[var(--amber)] fill-[var(--amber)]" />
                          </span>
                        )}
                        {activeShaders > 0 && (
                          <span title={`${activeShaders} active WebGL shader(s)`} className="shrink-0">
                            <Sparkles className="w-3 h-3 text-[var(--mint)]" />
                          </span>
                        )}
                        {activeModifiers > 0 && (
                          <span title={`${activeModifiers} active motion modifier(s)`} className="shrink-0">
                            <Waves className="w-3 h-3 text-[var(--accent)]" />
                          </span>
                        )}
                        {layer.clipToBelow && (
                          <span
                            className="shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded-[2px] bg-[var(--mint)]/18 text-[var(--mint)] border border-[var(--mint)]/40"
                            title={t("Clipping Mask active")}
                          >
                            {t("Clip")}
                          </span>
                        )}
                        {layer.alphaLock && (
                          <span
                            className="shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded-[2px] bg-[var(--mint)]/18 text-[var(--mint)] border border-[var(--mint)]/40"
                            title={t("Alpha Lock active")}
                          >
                            {t("Alpha")}
                          </span>
                        )}
                        {blendLabel && (
                          <span
                            className="shrink-0 text-[10px] font-mono px-1.5 py-0.5 rounded-[2px] bg-[var(--accent)]/18 text-[var(--accent-soft)] border border-[var(--accent)]/35"
                            title={`Blend mode: ${blendMode}`}
                          >
                            {blendLabel}
                          </span>
                        )}
                      </div>
                      {parentLayer && (
                        <div className="text-[11px] text-[var(--amber)] truncate flex items-center gap-1 mt-0.5">
                          <Link2 className="w-3 h-3 shrink-0" />
                          <span className="truncate">{parentLayer.name}</span>
                        </div>
                      )}
                    </div>
                  </button>

                  {/* Quick Enter Group Button */}
                  {layer.type === 'group' && layer.compositionId && (
                    <button
                      type="button"
                      onClick={() => enterGroupComposition(layer.compositionId!)}
                      aria-label={`Enter group ${layer.name}`}
                      className="min-h-[30px] px-2 rounded-[2px] bg-[var(--accent)]/20 hover:bg-[var(--accent)] border border-[var(--accent)]/50 text-[11px] font-medium text-[var(--on-accent)] transition-colors whitespace-nowrap shrink-0"
                    >
                      {t("Enter")}
                    </button>
                  )}

                  {/* Visibility & Lock */}
                  <button
                    type="button"
                    onClick={() =>
                      updateLayer(layer.id, { visible: !layer.visible }, true, 'Toggle Visibility')
                    }
                    aria-label={
                      layer.visible ? `Hide ${layer.name}` : `Show ${layer.name}`
                    }
                    title={layer.visible ? t('Hide layer') : t('Show layer')}
                    className={`min-h-[36px] min-w-[30px] flex items-center justify-center rounded-[2px] transition-colors shrink-0 ${
                      layer.visible
                        ? 'text-[var(--text-main)] hover:bg-[var(--bg-panel)]'
                        : 'text-[var(--text-muted)]/40 hover:text-[var(--text-muted)]'
                    }`}
                  >
                    {layer.visible ? (
                      <Eye className="w-4 h-4" />
                    ) : (
                      <EyeOff className="w-4 h-4" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      updateLayer(layer.id, { locked: !layer.locked }, true, 'Toggle Lock')
                    }
                    aria-label={
                      layer.locked ? `Unlock ${layer.name}` : `Lock ${layer.name}`
                    }
                    title={layer.locked ? t('Unlock layer') : t('Lock layer')}
                    className={`min-h-[36px] min-w-[30px] flex items-center justify-center rounded-[2px] transition-colors shrink-0 ${
                      layer.locked
                        ? 'text-[var(--amber)] bg-[var(--amber)]/15 border border-[var(--amber)]/30'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-panel)]'
                    }`}
                  >
                    {layer.locked ? (
                      <Lock className="w-4 h-4" />
                    ) : (
                      <Unlock className="w-4 h-4" />
                    )}
                  </button>
                </div>

                {/* Expanded Nested Group Preview */}
                {layer.type === 'group' && layer.expanded && nestedComp && (
                  <div className="pl-9 pr-3 pb-2 space-y-1">
                    {nestedComp.layers.length === 0 ? (
                      <div className="text-xs text-[var(--text-muted)] py-1">{t("Empty group")}</div>
                    ) : (
                      [...nestedComp.layers].reverse().map((child) => (
                        <div
                          key={child.id}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[2px] bg-[var(--bg-panel)] border border-[var(--border)] text-xs text-[var(--text-muted)]"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <LayerTypeIcon type={child.type} />
                            <span className="truncate text-[var(--text-main)]/80">
                              {child.name}
                            </span>
                          </div>
                          <span className="font-mono text-[11px] shrink-0">
                            {Math.round(child.opacity * 100)}%
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                )}

                {/* Selected Layer Controls Drawer: Parent-Child Rigging, Opacity, Alpha Lock, Order, Duplicate/Delete */}
                {isSelected && (
                  <div className="px-3.5 pb-3 pt-2 border-t border-[var(--border)] bg-[var(--bg-panel)] space-y-2.5">
                    {/* Parent-Child Rigging Selector */}
                    <div className="flex items-center gap-2">
                      <label
                        htmlFor={`parent-select-${layer.id}`}
                        className="text-xs text-[var(--text-muted)] flex items-center gap-1.5 shrink-0"
                      >
                        <Link2 className="w-3.5 h-3.5 text-[var(--amber)]" />
                        {t("Parent Rig")}
                      </label>
                      <select
                        id={`parent-select-${layer.id}`}
                        value={layer.parentId ?? ''}
                        onChange={(e) =>
                          setLayerParent(layer.id, e.target.value || null)
                        }
                        className="flex-1 min-w-0 h-9 px-2.5 rounded-[2px] bg-[var(--bg-app)] border border-[var(--border)] text-xs text-[var(--text-main)] focus:outline-none focus:border-[var(--accent)]"
                      >
                        <option value="">{t("None (Root)")}</option>
                        {comp.layers
                          .filter(
                            (candidate) =>
                              candidate.id !== layer.id &&
                              !wouldCreateCycle(layer.id, candidate.id, comp.layers)
                          )
                          .map((candidate) => (
                            <option key={candidate.id} value={candidate.id}>
                              {candidate.name}
                            </option>
                          ))}
                      </select>
                    </div>

                    {/* Blend Mode Selector (Native PixiJS v8 WebGL) */}
                    <div className="flex items-center gap-2">
                      <label
                        htmlFor={`blend-select-${layer.id}`}
                        className="text-xs text-[var(--text-muted)] w-16 shrink-0"
                      >
                        {t("Blend")}
                      </label>
                      <select
                        id={`blend-select-${layer.id}`}
                        aria-label={`Blend mode for ${layer.name}`}
                        value={blendMode}
                        onChange={(e) =>
                          updateLayer(
                            layer.id,
                            { blendMode: e.target.value as BlendModeType },
                            true,
                            'Change Blend Mode'
                          )
                        }
                        className="flex-1 min-w-0 h-9 px-2.5 rounded-[2px] bg-[var(--bg-app)] border border-[var(--border)] text-xs text-[var(--text-main)] focus:outline-none focus:border-[var(--accent)]"
                      >
                        {BLEND_MODE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {t(opt.label)}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Opacity Slider with Filled Purple Track & Value Tag */}
                    <div className="flex items-center gap-2.5">
                      <label
                        htmlFor={`opacity-slider-${layer.id}`}
                        className="text-xs text-[var(--text-muted)] w-14 shrink-0"
                      >
                        {t("Opacity")}
                      </label>
                      <input
                        id={`opacity-slider-${layer.id}`}
                        type="range"
                        min={0}
                        max={100}
                        value={opacityPct}
                        style={{ '--slider-pct': `${opacityPct}%` } as React.CSSProperties}
                        onChange={(e) =>
                          updateLayer(layer.id, {
                            opacity: Number(e.target.value) / 100,
                          })
                        }
                        className="qamar-slider flex-1"
                      />
                      <span className="font-mono text-[11px] text-[var(--text-main)] px-1.5 py-0.5 rounded-[2px] bg-[var(--bg-app)] border border-[var(--border)] w-11 text-center">
                        {opacityPct}%
                      </span>
                    </div>

                    {/* Clipping Mask & Alpha Lock Row (ibisPaint-style Mint Aurora badges) */}
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        disabled={!canClipBelow}
                        onClick={() =>
                          updateLayer(
                            layer.id,
                            { clipToBelow: !layer.clipToBelow },
                            true,
                            'Toggle Clipping Mask'
                          )
                        }
                        aria-pressed={Boolean(layer.clipToBelow)}
                        aria-label={`Toggle clipping mask for ${layer.name}`}
                        title={
                          canClipBelow
                            ? t('Clip this layer to the alpha silhouette of the layer below')
                            : t('Bottom layer cannot clip below')
                        }
                        className={`flex-1 min-h-[34px] px-2.5 rounded-[2px] border text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap disabled:opacity-35 ${
                          layer.clipToBelow
                            ? 'bg-[var(--mint)]/20 border-[var(--mint)] text-[var(--mint)]'
                            : 'bg-[var(--bg-elevated)] border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                        }`}
                      >
                        <CornerDownRight className="w-3.5 h-3.5 shrink-0" />
                        <span>{t("Clip Below")}</span>
                      </button>

                      {(layer.type === 'paint' || layer.type === 'image') && (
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
                          aria-label={`Toggle alpha lock for ${layer.name}`}
                          className={`flex-1 min-h-[34px] px-2.5 rounded-[2px] border text-xs font-medium transition-colors whitespace-nowrap ${
                            layer.alphaLock
                              ? 'bg-[var(--mint)]/20 border-[var(--mint)] text-[var(--mint)]'
                              : 'bg-[var(--bg-elevated)] border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                          }`}
                        >
                          {t("Alpha Lock")}
                        </button>
                      )}
                    </div>

                    {/* Action Row: Reorder Up/Down, Duplicate, Delete */}
                    <div className="flex items-center justify-between gap-1.5 pt-0.5">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={!canMoveUp}
                          onClick={() => moveLayerOrder(layer.id, 'up')}
                          aria-label={`Move ${layer.name} up`}
                          title={t("Bring forward")}
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-[2px] bg-[var(--bg-elevated)] border border-[var(--border)] text-[var(--text-main)] disabled:opacity-35 hover:border-[var(--accent)]"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={!canMoveDown}
                          onClick={() => moveLayerOrder(layer.id, 'down')}
                          aria-label={`Move ${layer.name} down`}
                          title={t("Send backward")}
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-[2px] bg-[var(--bg-elevated)] border border-[var(--border)] text-[var(--text-main)] disabled:opacity-35 hover:border-[var(--accent)]"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => duplicateLayer(layer.id)}
                          aria-label={`Duplicate ${layer.name}`}
                          title={t("Duplicate layer")}
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-[2px] bg-[var(--bg-elevated)] border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-main)] hover:border-[var(--accent)]"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteLayer(layer.id)}
                          aria-label={`Delete ${layer.name}`}
                          title={t("Delete layer")}
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-[2px] bg-[var(--bg-elevated)] border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--rose)] hover:border-[var(--rose)]/60"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
