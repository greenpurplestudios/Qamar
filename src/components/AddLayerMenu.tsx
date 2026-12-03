import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BookUser, Circle, FolderPlus, ImagePlus, Images, Paintbrush, Plus, Shapes, Sparkles, Type, UserPlus } from 'lucide-react';
import type { ShapeKind } from '../types/qamar';
import { useProjectStore } from '../store/useProjectStore';
import { useToolStore } from '../store/useToolStore';
import { useUiStore } from '../store/useUiStore';
import { t, useLang } from '../i18n';

interface MenuPos {
  left: number;
  bottom: number;
  maxHeight: number;
}

const MENU_W = 248;

/** Sharp "+" Add Layer button with a popover that opens upward from the trigger. */
export const AddLayerMenu: React.FC<{ className?: string }> = ({ className = '' }) => {
  const { dir } = useLang();
  const addShapeLayer = useProjectStore((s) => s.addShapeLayer);
  const addTextLayer = useProjectStore((s) => s.addTextLayer);
  const addPaintLayer = useProjectStore((s) => s.addPaintLayer);
  const addImageLayer = useProjectStore((s) => s.addImageLayer);
  const addGroupLayer = useProjectStore((s) => s.addGroupLayer);
  const setNotice = useProjectStore((s) => s.setNotice);
  const setActiveTool = useToolStore((s) => s.setActiveTool);
  const openDialog = useUiStore((s) => s.openDialog);
  const inBuilder = useProjectStore((s) => Boolean(s.activeProject?.characterBuilder));

  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<MenuPos | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const sequenceInputRef = useRef<HTMLInputElement | null>(null);
  const addImageClips = useProjectStore((s) => s.addImageClips);

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const left = Math.max(8, Math.min(window.innerWidth - MENU_W - 8, rect.right - MENU_W));
    const bottom = Math.max(8, window.innerHeight - rect.top + 6);
    setPos({ left, bottom, maxHeight: Math.max(160, rect.top - 14) });
  }, [open]);

  const close = () => setOpen(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    close();
    if (!file) return;
    try {
      await addImageLayer(file);
      setActiveTool('select');
    } catch {
      setNotice(t('Could not import that image file.'));
    }
  };

  const addShape = (kind: ShapeKind, color: string) => {
    addShapeLayer(kind, color);
    setActiveTool('select');
    close();
  };

  const item =
    'w-full min-h-[44px] px-3 rounded-[2px] border border-transparent hover:border-[var(--border)] flex items-center gap-3 text-sm text-[var(--text-main)] hover:bg-[var(--bg-elevated)] transition-colors text-left';
  const shapeBtn =
    'min-h-[40px] px-2.5 rounded-[2px] bg-[var(--bg-elevated)] hover:border-[var(--accent)] border border-[var(--border)] text-xs font-medium text-[var(--text-main)] flex items-center gap-1.5';

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={t("Add layer")}
        aria-expanded={open}
        title={t("Add layer")}
        data-testid="add-layer-button"
        className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded-[2px] border transition-colors ${
          open
            ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--on-accent)]'
            : 'bg-[var(--bg-panel)] border-[var(--amber)] text-[var(--amber)] hover:bg-[var(--bg-elevated)]'
        } ${className}`}
      >
        <Plus className="w-5 h-5" strokeWidth={2.5} />
      </button>

      <input
        ref={sequenceInputRef}
        type="file"
        accept="image/*"
        multiple
        aria-label={t("Import image sequence")}
        onChange={async (e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          close();
          if (files.length > 0) {
            await addImageClips(files, null);
            setActiveTool('select');
          }
        }}
        className="hidden"
      />
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        aria-label={t("Upload image layer")}
        onChange={handleImagePick}
        className="hidden"
      />

      {open &&
        pos &&
        createPortal(
        <>
          <div className="fixed inset-0 z-40" onClick={close} aria-hidden="true" />
          <div
            className="fixed z-50 rounded-[2px] bg-[var(--bg-panel)] border border-[var(--border)] shadow-2xl p-1.5 space-y-0.5 overflow-y-auto"
            style={{ left: pos.left, bottom: pos.bottom, width: MENU_W, maxHeight: pos.maxHeight }}
            role="menu"
            dir={dir}
            aria-label={t("Add layer options")}
          >
            <div className="qamar-micro px-2 py-1.5">{t("Add Layer")}</div>
            <button
              type="button"
              role="menuitem"
              className={item}
              onClick={() => {
                addTextLayer();
                setActiveTool('select');
                close();
              }}
            >
              <Type className="w-4 h-4 text-[var(--rose)] shrink-0" />
              {t("Text (EN / العربية)")}
            </button>
            <button
              type="button"
              role="menuitem"
              className={item}
              onClick={() => imageInputRef.current?.click()}
            >
              <ImagePlus className="w-4 h-4 text-[var(--accent)] shrink-0" />
              {t("Image Upload")}
            </button>
            <button
              type="button"
              role="menuitem"
              className={item}
              onClick={() => sequenceInputRef.current?.click()}
            >
              <Images className="w-4 h-4 text-[var(--accent-soft)] shrink-0" />
              {t("Image Sequence (multi-clip)")}
            </button>
            <button
              type="button"
              role="menuitem"
              className={item}
              onClick={() => {
                addPaintLayer();
                setActiveTool('brush');
                close();
              }}
            >
              <Paintbrush className="w-4 h-4 text-[var(--mint)] shrink-0" />
              {t("Blank Paint Layer")}
            </button>
            <button
              type="button"
              role="menuitem"
              className={item}
              onClick={() => {
                addGroupLayer();
                setActiveTool('select');
                close();
              }}
            >
              <FolderPlus className="w-4 h-4 text-[var(--amber)] shrink-0" />
              {t("Group / Null (Rig Bone)")}
            </button>

            <div className="h-px bg-[var(--border)] my-1" />
            <div className="qamar-micro px-2 py-1">{t('OC Library')}</div>
            <button
              type="button"
              role="menuitem"
              className={item}
              data-testid="menu-oc-insert"
              onClick={() => {
                close();
                openDialog('ocLibrary');
              }}
            >
              <BookUser className="w-4 h-4 text-[var(--amber)] shrink-0" />
              {t('Insert character from OC Library')}
            </button>
            {!inBuilder && (
              <button
                type="button"
                role="menuitem"
                className={item}
                onClick={() => {
                  close();
                  openDialog('ocSave');
                }}
              >
                <UserPlus className="w-4 h-4 text-[var(--amber)] shrink-0" />
                {t('Save to OC Library')}
              </button>
            )}

            <div className="h-px bg-[var(--border)] my-1" />
            <div className="qamar-micro px-2 py-1">{t("Shapes")}</div>
            <div className="grid grid-cols-2 gap-1 px-0.5 pb-0.5">
              <button type="button" role="menuitem" className={shapeBtn} onClick={() => addShape('rectangle', '#8B5CF6')}>
                <Shapes className="w-3.5 h-3.5 text-[var(--accent)]" />
                {t("Rectangle")}
              </button>
              <button type="button" role="menuitem" className={shapeBtn} onClick={() => addShape('ellipse', '#34D399')}>
                <Circle className="w-3.5 h-3.5 text-[var(--mint)]" />
                {t("Circle")}
              </button>
              <button type="button" role="menuitem" className={shapeBtn} onClick={() => addShape('crescent', '#FBBF24')}>
                <Sparkles className="w-3.5 h-3.5 text-[var(--amber)]" />
                {t("Crescent")}
              </button>
              <button type="button" role="menuitem" className={shapeBtn} onClick={() => addShape('star', '#F472B6')}>
                <Sparkles className="w-3.5 h-3.5 text-[var(--rose)]" />
                {t("Star")}
              </button>
            </div>
          </div>
        </>,
          document.body
        )}
    </>
  );
};
