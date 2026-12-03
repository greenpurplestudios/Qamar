import React, { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BookUser, FileDown, Maximize2, MoreVertical, PaintBucket, UserPlus } from 'lucide-react';
import { useTimelineStore } from '../store/useTimelineStore';
import { useUiStore } from '../store/useUiStore';
import { t, useLang } from '../i18n';

/** Top-bar "⋯" project menu: background, project backup, OC Library, focus mode. */
export const ProjectMenu: React.FC<{ onSaveBackup: () => void }> = ({ onSaveBackup }) => {
  const { dir } = useLang();
  const openDialog = useUiStore((s) => s.openDialog);
  const toggleFocusMode = useTimelineStore((s) => s.toggleFocusMode);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const W = 260;

  useLayoutEffect(() => {
    if (!open || !btnRef.current) return;
    const r = btnRef.current.getBoundingClientRect();
    setPos({ top: r.bottom + 6, left: Math.max(8, Math.min(window.innerWidth - W - 8, r.right - W)) });
  }, [open]);

  const run = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };

  const item =
    'w-full min-h-[46px] px-3 flex items-center gap-3 rounded-[2px] border border-transparent hover:border-[var(--border)] hover:bg-[var(--bg-elevated)] text-start text-[13px] text-[var(--text-main)]';

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={t('Project menu')}
        title={t('Project menu')}
        data-testid="project-menu-button"
        className="h-8 min-w-[32px] px-1.5 flex items-center justify-center rounded-[2px] border border-[var(--border)] bg-[var(--bg-panel)] text-[var(--text-main)] hover:bg-[var(--bg-elevated)] shrink-0"
      >
        <MoreVertical className="w-4 h-4" />
      </button>
      {open &&
        pos &&
        createPortal(
          <>
            <div className="fixed inset-0 z-[60]" onClick={() => setOpen(false)} aria-hidden="true" />
            <div
              dir={dir}
              role="menu"
              aria-label={t('Project menu')}
              className="fixed z-[61] p-1.5 space-y-0.5 rounded-[2px] border border-[var(--border)] bg-[var(--bg-panel)] shadow-2xl"
              style={{ top: pos.top, left: pos.left, width: W }}
            >
              <div className="qamar-micro px-2 py-1">{t('Project')}</div>
              <button type="button" role="menuitem" className={item} onClick={run(() => openDialog('background'))}>
                <PaintBucket className="w-4 h-4 text-[var(--accent)] shrink-0" />
                {t('Background & Canvas')}
              </button>
              <button type="button" role="menuitem" className={item} onClick={run(onSaveBackup)} data-testid="save-backup">
                <FileDown className="w-4 h-4 text-[var(--mint)] shrink-0" />
                <span className="min-w-0">
                  <span className="block">{t('Save Project Backup')}</span>
                  <span className="block font-mono text-[10px] text-[var(--text-muted)]">.qamar.json</span>
                </span>
              </button>
              <div className="h-px bg-[var(--border)] my-1" />
              <div className="qamar-micro px-2 py-1">{t('OC Library')}</div>
              <button type="button" role="menuitem" className={item} onClick={run(() => openDialog('ocSave'))}>
                <UserPlus className="w-4 h-4 text-[var(--amber)] shrink-0" />
                {t('Save to OC Library')}
              </button>
              <button type="button" role="menuitem" className={item} onClick={run(() => openDialog('ocLibrary'))}>
                <BookUser className="w-4 h-4 text-[var(--amber)] shrink-0" />
                {t('Insert character from OC Library')}
              </button>
              <div className="h-px bg-[var(--border)] my-1" />
              <button type="button" role="menuitem" className={item} onClick={run(toggleFocusMode)}>
                <Maximize2 className="w-4 h-4 text-[var(--accent)] shrink-0" />
                {t('Focus Mode (F)')}
              </button>
            </div>
          </>,
          document.body
        )}
    </>
  );
};
