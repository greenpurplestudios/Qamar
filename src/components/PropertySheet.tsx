import React, { useRef } from 'react';
import { ArrowDown, ArrowUp, Copy, Eye, EyeOff, Lock, Trash2, Unlock, X } from 'lucide-react';
import { useProjectStore } from '../store/useProjectStore';
import { InspectorPanel } from './InspectorPanel';
import { LayersPanel } from './LayersPanel';
import { t, useLang } from '../i18n';

export type SheetMode = 'props' | 'layers';

interface PropertySheetProps {
  mode: SheetMode;
  onClose: () => void;
}

/**
 * Contextual slide-up sheet that covers the timeline area only (never the canvas).
 * Swipe the grip down (or tap ×) to dismiss.
 */
export const PropertySheet: React.FC<PropertySheetProps> = ({ mode, onClose }) => {
  const { dir } = useLang();
  const activeProject = useProjectStore((s) => s.activeProject);
  const selectedLayerId = useProjectStore((s) => s.selectedLayerId);
  const compositionStack = useProjectStore((s) => s.compositionStack);
  const updateLayer = useProjectStore((s) => s.updateLayer);
  const duplicateLayer = useProjectStore((s) => s.duplicateLayer);
  const deleteLayer = useProjectStore((s) => s.deleteLayer);
  const moveLayerOrder = useProjectStore((s) => s.moveLayerOrder);

  const dragRef = useRef<{ id: number; startY: number } | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);

  const compId = activeProject
    ? compositionStack[compositionStack.length - 1] ?? activeProject.rootCompositionId
    : null;
  const comp = activeProject && compId ? activeProject.compositions[compId] : null;
  const layer = comp?.layers.find((l) => l.id === selectedLayerId) ?? null;

  const onGripDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { id: e.pointerId, startY: e.clientY };
  };
  const onGripMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragRef.current;
    if (!st || st.id !== e.pointerId || !sheetRef.current) return;
    const dy = Math.max(0, e.clientY - st.startY);
    sheetRef.current.style.transform = `translateY(${dy}px)`;
  };
  const onGripUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragRef.current;
    if (!st || st.id !== e.pointerId) return;
    dragRef.current = null;
    const dy = e.clientY - st.startY;
    if (sheetRef.current) sheetRef.current.style.transform = '';
    if (dy > 70) onClose();
  };

  const iconBtn =
    'min-h-[34px] min-w-[34px] flex items-center justify-center rounded-[2px] border border-[var(--border)] bg-[var(--bg-panel)] text-[var(--text-muted)] hover:text-[var(--text-main)] disabled:opacity-35 transition-colors';

  return (
    <div
      ref={sheetRef}
      dir={dir}
      role="dialog"
      aria-label={mode === 'layers' ? t('Layers') : t('Layer properties')}
      data-testid="property-sheet"
      className="absolute inset-0 z-30 flex flex-col bg-[var(--bg-panel)] border-t border-[var(--accent)] qamar-sheet-enter shadow-2xl"
    >
      <div
        className="shrink-0 touch-none border-b border-[var(--border)] bg-[var(--bg-elevated)]"
        onPointerDown={onGripDown}
        onPointerMove={onGripMove}
        onPointerUp={onGripUp}
        onPointerCancel={onGripUp}
      >
        <div className="flex justify-center pt-1">
          <div className="w-10 h-[3px] bg-[var(--border)]" />
        </div>
        <div className="h-10 px-2 flex items-center gap-1.5">
          <div className="min-w-0 flex-1">
            <div className="qamar-micro leading-none">
              {mode === 'layers' ? t('Composition') : layer ? t(layer.type) : t('No selection')}
            </div>
            <div className="text-[13px] font-semibold text-[var(--text-main)] truncate">
              {mode === 'layers' ? comp?.name ?? t('Layers') : layer?.name ?? t('Tap a layer bar')}
            </div>
          </div>

          {mode === 'props' && layer && (
            <>
              <button
                type="button"
                className={iconBtn}
                onClick={() => updateLayer(layer.id, { visible: !layer.visible }, true, 'Toggle Visibility')}
                aria-label={layer.visible ? t('Hide layer') : t('Show layer')}
              >
                {layer.visible ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
              </button>
              <button
                type="button"
                className={iconBtn}
                onClick={() => updateLayer(layer.id, { locked: !layer.locked }, true, 'Toggle Lock')}
                aria-label={layer.locked ? t('Unlock layer') : t('Lock layer')}
              >
                {layer.locked ? <Lock className="w-4 h-4 text-[var(--amber)]" /> : <Unlock className="w-4 h-4" />}
              </button>
              <button
                type="button"
                className={`${iconBtn} hidden min-[400px]:flex`}
                onClick={() => moveLayerOrder(layer.id, 'up')}
                aria-label={t("Move layer up")}
              >
                <ArrowUp className="w-4 h-4" />
              </button>
              <button
                type="button"
                className={`${iconBtn} hidden min-[400px]:flex`}
                onClick={() => moveLayerOrder(layer.id, 'down')}
                aria-label={t("Move layer down")}
              >
                <ArrowDown className="w-4 h-4" />
              </button>
              <button
                type="button"
                className={iconBtn}
                onClick={() => duplicateLayer(layer.id)}
                aria-label={t("Duplicate layer")}
              >
                <Copy className="w-4 h-4" />
              </button>
              <button
                type="button"
                className={`${iconBtn} hover:!text-[var(--rose)]`}
                onClick={() => {
                  deleteLayer(layer.id);
                  onClose();
                }}
                aria-label={t("Delete layer")}
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label={t("Close sheet")}
            className={`${iconBtn} text-[var(--text-main)] ml-1`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-hidden">
        {mode === 'layers' ? <LayersPanel /> : <InspectorPanel />}
      </div>
    </div>
  );
};
