import React, { useState } from 'react';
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
import { useProjectStore } from '../store/useProjectStore';
import { wouldCreateCycle } from '../engine/transformMath';
import { BLEND_MODE_OPTIONS } from '../engine/shaderFilters';

function LayerTypeIcon({ type }: { type: Layer['type'] }) {
  switch (type) {
    case 'group':
      return <FolderOpen className="w-4 h-4 text-[#FBBF24] shrink-0" />;
    case 'paint':
      return <Paintbrush className="w-4 h-4 text-[#34D399] shrink-0" />;
    case 'image':
      return <ImageIcon className="w-4 h-4 text-[#38BDF8] shrink-0" />;
    case 'text':
      return <Type className="w-4 h-4 text-[#F472B6] shrink-0" />;
    case 'shape':
    default:
      return <Shapes className="w-4 h-4 text-[#8B5CF6] shrink-0" />;
  }
}

export const LayersPanel: React.FC = () => {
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

  const [dragLayerId, setDragLayerId] = useState<string | null>(null);

  if (!activeProject) return null;
  const activeCompId =
    compositionStack[compositionStack.length - 1] ?? activeProject.rootCompositionId;
  const comp = activeProject.compositions[activeCompId];
  if (!comp) return null;

  // Display top-to-bottom (highest z-index at top of list)
  const displayLayers = [...comp.layers].reverse();
  const layerMap = new Map(comp.layers.map((l) => [l.id, l]));

  const handleDropOnLayer = (targetLayerId: string) => {
    if (!dragLayerId || dragLayerId === targetLayerId) return;
    const fromIdx = comp.layers.findIndex((l) => l.id === dragLayerId);
    const toIdx = comp.layers.findIndex((l) => l.id === targetLayerId);
    if (fromIdx !== -1 && toIdx !== -1) {
      reorderLayer(fromIdx, toIdx);
    }
    setDragLayerId(null);
  };

  return (
    <div className="flex flex-col h-full min-h-0 bg-[#0D121D]" data-testid="layers-panel">
      <div className="flex items-center justify-between px-4 py-2.5 bg-[#141C2B] border-b border-[#222C40] shrink-0">
        <div className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-[#8B5CF6]" />
          <h2 className="font-display text-sm font-semibold text-[#F8FAFC]">
            Layers
          </h2>
          <span className="font-mono text-xs text-[#94A3B8]">
            {comp.layers.length}
          </span>
        </div>
        <span className="text-xs text-[#94A3B8] truncate max-w-[140px]">
          {comp.name}
        </span>
      </div>

      {displayLayers.length === 0 ? (
        <div className="p-6 text-center text-sm text-[#94A3B8]">
          No layers in this composition yet. Use the + tool to add text, shapes, paint, images, or groups.
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto divide-y divide-[#222C40]">
          {displayLayers.map((layer) => {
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
                draggable
                onDragStart={() => setDragLayerId(layer.id)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => handleDropOnLayer(layer.id)}
                onDragEnd={() => setDragLayerId(null)}
                className={`transition-colors ${
                  isSelected
                    ? 'bg-[#141C2B] ring-1 ring-inset ring-[#8B5CF6]/60'
                    : 'bg-[#0D121D] hover:bg-[#141C2B]/65'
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
                      className="min-h-[36px] min-w-[24px] flex items-center justify-center rounded-[2px] text-[#94A3B8] hover:text-[#F8FAFC] shrink-0"
                    >
                      {layer.expanded ? (
                        <ChevronDown className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5" />
                      )}
                    </button>
                  ) : layer.clipToBelow ? (
                    <span
                      title="Clipped to layer below"
                      aria-label="Clipped to layer below"
                      className="min-w-[22px] pl-1 flex items-center justify-center text-[#34D399] shrink-0"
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
                    className={`flex-1 min-w-0 min-h-[40px] flex items-center gap-2 text-left rounded-[2px] px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B5CF6] ${
                      layer.clipToBelow ? 'pl-1.5' : ''
                    }`}
                  >
                    <LayerTypeIcon type={layer.type} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`text-[13px] font-medium truncate ${
                            isSelected ? 'text-[#F8FAFC]' : 'text-[#F8FAFC]/90'
                          }`}
                        >
                          {layer.name}
                        </span>
                        {hasKeyframes && (
                          <span title="Has animated keyframes" className="shrink-0">
                            <Diamond className="w-2.5 h-2.5 text-[#FBBF24] fill-[#FBBF24]" />
                          </span>
                        )}
                        {activeShaders > 0 && (
                          <span title={`${activeShaders} active WebGL shader(s)`} className="shrink-0">
                            <Sparkles className="w-3 h-3 text-[#34D399]" />
                          </span>
                        )}
                        {activeModifiers > 0 && (
                          <span title={`${activeModifiers} active motion modifier(s)`} className="shrink-0">
                            <Waves className="w-3 h-3 text-[#8B5CF6]" />
                          </span>
                        )}
                        {layer.clipToBelow && (
                          <span
                            className="shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded-[2px] bg-[#34D399]/18 text-[#34D399] border border-[#34D399]/40"
                            title="Clipping Mask active"
                          >
                            Clip
                          </span>
                        )}
                        {layer.alphaLock && (
                          <span
                            className="shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded-[2px] bg-[#34D399]/18 text-[#34D399] border border-[#34D399]/40"
                            title="Alpha Lock active"
                          >
                            Alpha
                          </span>
                        )}
                        {blendLabel && (
                          <span
                            className="shrink-0 text-[10px] font-mono px-1.5 py-0.5 rounded-[2px] bg-[#8B5CF6]/18 text-[#C4B5FD] border border-[#8B5CF6]/35"
                            title={`Blend mode: ${blendMode}`}
                          >
                            {blendLabel}
                          </span>
                        )}
                      </div>
                      {parentLayer && (
                        <div className="text-[11px] text-[#FBBF24] truncate flex items-center gap-1 mt-0.5">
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
                      className="min-h-[30px] px-2 rounded-[2px] bg-[#8B5CF6]/20 hover:bg-[#8B5CF6] border border-[#8B5CF6]/50 text-[11px] font-medium text-[#F8FAFC] transition-colors whitespace-nowrap shrink-0"
                    >
                      Enter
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
                    title={layer.visible ? 'Hide layer' : 'Show layer'}
                    className={`min-h-[36px] min-w-[30px] flex items-center justify-center rounded-[2px] transition-colors shrink-0 ${
                      layer.visible
                        ? 'text-[#F8FAFC] hover:bg-[#0D121D]'
                        : 'text-[#94A3B8]/40 hover:text-[#94A3B8]'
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
                    title={layer.locked ? 'Unlock layer' : 'Lock layer'}
                    className={`min-h-[36px] min-w-[30px] flex items-center justify-center rounded-[2px] transition-colors shrink-0 ${
                      layer.locked
                        ? 'text-[#FBBF24] bg-[#FBBF24]/15 border border-[#FBBF24]/30'
                        : 'text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#0D121D]'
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
                      <div className="text-xs text-[#94A3B8] py-1">Empty group</div>
                    ) : (
                      [...nestedComp.layers].reverse().map((child) => (
                        <div
                          key={child.id}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[2px] bg-[#0D121D] border border-[#222C40] text-xs text-[#94A3B8]"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <LayerTypeIcon type={child.type} />
                            <span className="truncate text-[#F8FAFC]/80">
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
                  <div className="px-3.5 pb-3 pt-2 border-t border-[#222C40] bg-[#0D121D] space-y-2.5">
                    {/* Parent-Child Rigging Selector */}
                    <div className="flex items-center gap-2">
                      <label
                        htmlFor={`parent-select-${layer.id}`}
                        className="text-xs text-[#94A3B8] flex items-center gap-1.5 shrink-0"
                      >
                        <Link2 className="w-3.5 h-3.5 text-[#FBBF24]" />
                        Parent Rig
                      </label>
                      <select
                        id={`parent-select-${layer.id}`}
                        value={layer.parentId ?? ''}
                        onChange={(e) =>
                          setLayerParent(layer.id, e.target.value || null)
                        }
                        className="flex-1 min-w-0 h-9 px-2.5 rounded-[2px] bg-[#070A10] border border-[#222C40] text-xs text-[#F8FAFC] focus:outline-none focus:border-[#8B5CF6]"
                      >
                        <option value="">None (Root)</option>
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
                        className="text-xs text-[#94A3B8] w-16 shrink-0"
                      >
                        Blend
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
                        className="flex-1 min-w-0 h-9 px-2.5 rounded-[2px] bg-[#070A10] border border-[#222C40] text-xs text-[#F8FAFC] focus:outline-none focus:border-[#8B5CF6]"
                      >
                        {BLEND_MODE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Opacity Slider with Filled Purple Track & Value Tag */}
                    <div className="flex items-center gap-2.5">
                      <label
                        htmlFor={`opacity-slider-${layer.id}`}
                        className="text-xs text-[#94A3B8] w-14 shrink-0"
                      >
                        Opacity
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
                      <span className="font-mono text-[11px] text-[#F8FAFC] px-1.5 py-0.5 rounded-[2px] bg-[#070A10] border border-[#222C40] w-11 text-center">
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
                            ? 'Clip this layer to the alpha silhouette of the layer below'
                            : 'Bottom layer cannot clip below'
                        }
                        className={`flex-1 min-h-[34px] px-2.5 rounded-[2px] border text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap disabled:opacity-35 ${
                          layer.clipToBelow
                            ? 'bg-[#34D399]/20 border-[#34D399] text-[#34D399]'
                            : 'bg-[#141C2B] border-[#222C40] text-[#94A3B8] hover:text-[#F8FAFC]'
                        }`}
                      >
                        <CornerDownRight className="w-3.5 h-3.5 shrink-0" />
                        <span>Clip Below</span>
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
                              ? 'bg-[#34D399]/20 border-[#34D399] text-[#34D399]'
                              : 'bg-[#141C2B] border-[#222C40] text-[#94A3B8] hover:text-[#F8FAFC]'
                          }`}
                        >
                          Alpha Lock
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
                          title="Bring forward"
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-[2px] bg-[#141C2B] border border-[#222C40] text-[#F8FAFC] disabled:opacity-35 hover:border-[#8B5CF6]"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={!canMoveDown}
                          onClick={() => moveLayerOrder(layer.id, 'down')}
                          aria-label={`Move ${layer.name} down`}
                          title="Send backward"
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-[2px] bg-[#141C2B] border border-[#222C40] text-[#F8FAFC] disabled:opacity-35 hover:border-[#8B5CF6]"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => duplicateLayer(layer.id)}
                          aria-label={`Duplicate ${layer.name}`}
                          title="Duplicate layer"
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-[2px] bg-[#141C2B] border border-[#222C40] text-[#94A3B8] hover:text-[#F8FAFC] hover:border-[#8B5CF6]"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteLayer(layer.id)}
                          aria-label={`Delete ${layer.name}`}
                          title="Delete layer"
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-[2px] bg-[#141C2B] border border-[#222C40] text-[#94A3B8] hover:text-[#FB7185] hover:border-[#FB7185]/60"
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
