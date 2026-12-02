import React from 'react';

interface QamarLogoProps {
  showSubtitlePill?: boolean;
  size?: 'sm' | 'md';
  hidePillOnMobile?: boolean;
}

export const QamarLogo: React.FC<QamarLogoProps> = ({
  showSubtitlePill = true,
  size = 'md',
  hidePillOnMobile = false,
}) => {
  const iconSize = size === 'sm' ? 24 : 28;

  return (
    <div className="flex items-center gap-2.5 shrink-0 select-none">
      {/* Custom Crescent-Moon + Pen-Nib minimal SVG logo mark */}
      <svg
        width={iconSize}
        height={iconSize}
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect
          x="1.5"
          y="1.5"
          width="29"
          height="29"
          rx="2"
          fill="#141C2B"
          stroke="#222C40"
          strokeWidth="1"
        />
        {/* Starlight Amber Crescent */}
        <path
          d="M21.2 19.8A8.6 8.6 0 0 1 11.4 9.2a8.6 8.6 0 1 0 9.8 10.6Z"
          fill="#FBBF24"
        />
        {/* Vibrant Electric Purple Pen-Nib nestled in the crescent curve */}
        <path
          d="M19.8 7.6L24.4 12.2L17.9 18.7L13.8 19.6L14.7 15.5L19.8 7.6Z"
          fill="#8B5CF6"
        />
        <path
          d="M19.6 12.4L15.1 16.9"
          stroke="#070A10"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
        <circle cx="19.6" cy="12.4" r="1.35" fill="#F8FAFC" />
      </svg>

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
            Built for Maryam
          </span>
        )}
      </div>
    </div>
  );
};
