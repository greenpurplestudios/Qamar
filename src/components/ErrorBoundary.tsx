import React from 'react';
import { AlertTriangle, Check, Copy, RefreshCw } from 'lucide-react';
import { QamarLogo } from './QamarLogo';
import { t } from '../i18n';

interface DiagnosticScreenProps {
  title?: string;
  subtitle?: string;
  error: unknown;
  onRetry?: () => void;
  retryLabel?: string;
  compact?: boolean;
}

function formatError(error: unknown): { message: string; stack?: string } {
  if (error instanceof Error) {
    return {
      message: error.message || error.name || 'Unexpected runtime error',
      stack: error.stack,
    };
  }
  if (typeof error === 'string') {
    return { message: error };
  }
  try {
    return { message: JSON.stringify(error, null, 2) };
  } catch {
    return { message: String(error) };
  }
}

export const DiagnosticScreen: React.FC<DiagnosticScreenProps> = ({
  title = 'Qamar encountered a startup issue',
  subtitle = 'Your local projects remain safely stored in browser IndexedDB. Review the diagnostic details below to recover.',
  error,
  onRetry,
  retryLabel = 'Try Again',
  compact = false,
}) => {
  const [copied, setCopied] = React.useState(false);
  const { message, stack } = formatError(error);

  const handleCopy = async () => {
    const payload = [
      `Qamar Diagnostic Report`,
      `URL: ${typeof window !== 'undefined' ? window.location.href : 'N/A'}`,
      `Base: ${import.meta.env.BASE_URL}`,
      `Message: ${message}`,
      stack ? `\nStack:\n${stack}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    try {
      await navigator.clipboard.writeText(payload);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  };

  return (
    <div
      role="alert"
      data-testid="qamar-diagnostic-card"
      className={`${
        compact ? 'w-full h-full p-4' : 'min-h-screen w-full p-5 sm:p-8'
      } flex items-center justify-center bg-[var(--bg-app)] text-[var(--text-main)] overflow-y-auto`}
    >
      <div className="w-full max-w-lg rounded-[2px] bg-[var(--bg-panel)] border border-[var(--border)] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-[var(--bg-elevated)] border-b border-[var(--border)] flex items-center justify-between gap-3">
          <QamarLogo size="sm" showSubtitlePill={false} />
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[2px] bg-[var(--amber)]/15 border border-[var(--amber)]/40 text-[11px] font-semibold text-[var(--amber)]">
            <AlertTriangle className="w-3.5 h-3.5" />
            {t("Runtime Diagnostic")}
          </span>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          <div>
            <h1 className="font-display text-base sm:text-lg font-bold text-[var(--text-main)]">
              {t(title)}
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed">
              {subtitle}
            </p>
          </div>

          <div className="rounded-[2px] bg-[var(--bg-app)] border border-[var(--border)] p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {t("Error Details")}
              </span>
              <span className="font-mono text-[10px] text-[var(--text-muted)]">
                base: {import.meta.env.BASE_URL}
              </span>
            </div>
            <p className="font-mono text-xs text-[var(--amber)] break-words">
              {message}
            </p>
            {stack && (
              <pre className="mt-2 max-h-40 overflow-auto rounded-[2px] bg-[var(--bg-panel)] border border-[var(--border)] p-2.5 font-mono text-[11px] text-[var(--text-muted)] whitespace-pre-wrap break-all">
                {stack}
              </pre>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="min-h-[40px] px-4 rounded-[2px] bg-[var(--accent)] hover:bg-[var(--accent-strong)] border border-[var(--accent-soft)]/40 qamar-active-glow text-xs font-semibold text-[var(--on-accent)] inline-flex items-center gap-2 transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {retryLabel}
              </button>
            )}
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-[40px] px-4 rounded-[2px] bg-[var(--bg-elevated)] hover:bg-[var(--border)] border border-[var(--border)] text-xs font-semibold text-[var(--text-main)] inline-flex items-center gap-2 transition-colors"
            >
              {t("Reload Studio")}
            </button>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="min-h-[40px] px-3.5 rounded-[2px] bg-[var(--bg-app)] hover:bg-[var(--bg-elevated)] border border-[var(--border)] text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-main)] inline-flex items-center gap-1.5 transition-colors ml-auto"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[var(--mint)]" />
                  {t("Copied")}
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  {t("Copy Details")}
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  public constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { error: null };
  }

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  public componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[Qamar ErrorBoundary]', error, info.componentStack);
  }

  private handleReset = (): void => {
    this.setState({ error: null });
  };

  public render(): React.ReactNode {
    if (this.state.error) {
      return (
        <DiagnosticScreen
          title={t("Qamar ran into an unexpected error")}
          subtitle={t("A rendering or runtime error prevented the workspace from displaying. Your projects are stored locally in IndexedDB.")}
          error={this.state.error}
          onRetry={this.handleReset}
          retryLabel={t("Try Recovering")}
        />
      );
    }
    return this.props.children;
  }
}
