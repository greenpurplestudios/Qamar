import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { t, useLang } from '../i18n';

interface SharpModalProps {
  title: string;
  subtitle?: string;
  onClose: () => void;
  /** Disable backdrop/Escape dismissal (e.g. while an export is running) */
  locked?: boolean;
  wide?: boolean;
  children: React.ReactNode;
  footer?: React.ReactNode;
  testId?: string;
}

/** Sharp, 1px-bordered dialog: bottom sheet on phones, centered panel on larger screens. */
export const SharpModal: React.FC<SharpModalProps> = ({
  title,
  subtitle,
  onClose,
  locked,
  wide,
  children,
  footer,
  testId,
}) => {
  const { dir } = useLang();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !locked) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [locked, onClose]);

  return createPortal(
    <div dir={dir} className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center" data-testid={testId}>
      <div className="absolute inset-0 bg-black/50" onClick={locked ? undefined : onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`relative w-full ${wide ? 'sm:max-w-[640px]' : 'sm:max-w-[440px]'} max-h-[92dvh] flex flex-col bg-[var(--bg-panel)] border border-[var(--border)] border-t-[var(--accent)] rounded-[2px] qamar-sheet-enter qamar-safe-area`}
      >
        <div className="shrink-0 h-12 px-3 flex items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--bg-elevated)]">
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-[var(--text-main)] truncate">{title}</div>
            {subtitle && <div className="qamar-micro leading-none truncate">{subtitle}</div>}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={locked}
            aria-label={t('Close')}
            className="w-9 h-9 shrink-0 flex items-center justify-center rounded-[2px] border border-[var(--border)] bg-[var(--bg-panel)] text-[var(--text-main)] disabled:opacity-35"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto p-3">{children}</div>
        {footer && <div className="shrink-0 p-3 border-t border-[var(--border)] bg-[var(--bg-elevated)]">{footer}</div>}
      </div>
    </div>,
    document.body
  );
};
