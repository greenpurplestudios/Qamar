import React from 'react';
import { t } from '../i18n';

/** Public URL of the official Qamar brand mark (respects Vite `base: './'`). */
export const QAMAR_LOGO_URL = `${import.meta.env.BASE_URL}logo.png`;

interface QamarLogoMarkProps {
  size?: number;
  className?: string;
}

/** The uploaded Qamar brand mark inside a sharp 2px frame that works in Night and Day themes. */
export const QamarLogoMark: React.FC<QamarLogoMarkProps> = ({ size = 28, className = '' }) => (
  <span
    className={`inline-flex items-center justify-center shrink-0 rounded-[2px] border border-[var(--border)] bg-[var(--bg-app)] overflow-hidden ${className}`}
    style={{ width: size, height: size }}
  >
    <img
      src={QAMAR_LOGO_URL}
      alt=""
      aria-hidden="true"
      draggable={false}
      width={size}
      height={size}
      className="w-full h-full object-contain p-[2px] select-none pointer-events-none"
    />
  </span>
);

interface QamarLogoProps {
  showSubtitlePill?: boolean;
  size?: 'sm' | 'md';
  hidePillOnMobile?: boolean;
  subtitle?: string;
}

export const QamarLogo: React.FC<QamarLogoProps> = ({
  showSubtitlePill = true,
  size = 'md',
  hidePillOnMobile = false,
  subtitle = 'Built for Maryam',
}) => (
  <div className="flex items-center gap-2.5 shrink-0 select-none" aria-label="Qamar">
    <QamarLogoMark size={size === 'sm' ? 26 : 34} />
    <div className="flex items-center gap-2 shrink-0">
      <span
        className={`font-display font-bold tracking-tight text-[var(--text-main)] whitespace-nowrap ${
          size === 'sm' ? 'text-base' : 'text-lg'
        }`}
      >
        Qamar
      </span>
      {showSubtitlePill && (
        <span
          className={`${
            hidePillOnMobile ? 'hidden lg:inline-flex' : 'inline-flex'
          } items-center px-2 py-0.5 rounded-[2px] text-[11px] font-mono font-medium tracking-wide bg-[var(--bg-elevated)] border border-[var(--border)] text-[var(--accent-soft)] whitespace-nowrap`}
        >
          {t(subtitle)}
        </span>
      )}
    </div>
  </div>
);
