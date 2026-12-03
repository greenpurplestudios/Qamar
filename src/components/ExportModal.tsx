import React, { useMemo, useRef, useState } from 'react';
import { Check, Clapperboard, Download, FileArchive, Film, Image as ImageIcon } from 'lucide-react';
import { useProjectStore } from '../store/useProjectStore';
import { useTimelineStore } from '../store/useTimelineStore';
import { getStageEngine } from '../engine/engineRegistry';
import {
  downloadBlob,
  exportDimensions,
  exportFileName,
  exportFrameTimes,
  exportKeepsAlpha,
  runExport,
  type ExportFormat,
  type ExportPhase,
  type ExportResult,
} from '../engine/exporter';
import { resolveBackground } from '../engine/background';
import { t } from '../i18n';
import { SharpModal } from './SharpModal';

const FORMATS: Array<{ id: ExportFormat; label: string; ext: string; hint: string; icon: React.ReactNode }> = [
  { id: 'mp4', label: 'MP4 Video', ext: '.mp4', hint: 'Plays in Gallery, WhatsApp & Instagram', icon: <Film className="w-4 h-4" /> },
  { id: 'webm', label: 'WebM Video', ext: '.webm', hint: 'Keeps transparency when the background is transparent', icon: <Clapperboard className="w-4 h-4" /> },
  { id: 'gif', label: 'Animated GIF', ext: '.gif', hint: 'Loops everywhere; no audio', icon: <ImageIcon className="w-4 h-4" /> },
  { id: 'png', label: 'PNG Sequence', ext: '.zip', hint: 'Every frame as a transparent PNG in a .zip', icon: <FileArchive className="w-4 h-4" /> },
];

function formatBytes(n: number): string {
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export const ExportModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const activeProject = useProjectStore((s) => s.activeProject);
  const setNotice = useProjectStore((s) => s.setNotice);
  const setIsPlaying = useTimelineStore((s) => s.setIsPlaying);

  const [format, setFormat] = useState<ExportFormat>('mp4');
  const [scale, setScale] = useState(1);
  const [fps, setFps] = useState<number>(activeProject?.fps ?? 30);
  const [includeAudio, setIncludeAudio] = useState(true);
  const [progress, setProgress] = useState<{ done: number; total: number; phase: ExportPhase } | null>(null);
  const [result, setResult] = useState<(ExportResult & { filename: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const comp = activeProject ? activeProject.compositions[activeProject.rootCompositionId] : null;
  const settings = useMemo(
    () => ({
      format,
      scale,
      fps: format === 'gif' ? Math.min(fps, 50) : fps,
      startFrame: 0,
      endFrame: Math.max(0, (activeProject?.durationFrames ?? 1) - 1),
      includeAudio: includeAudio && (format === 'mp4' || format === 'webm'),
    }),
    [format, scale, fps, includeAudio, activeProject?.durationFrames]
  );
  if (!activeProject || !comp) return null;

  const dims = exportDimensions(comp.width, comp.height, scale, format);
  const totalFrames = exportFrameTimes(settings, activeProject.fps).length;
  const durationSec = activeProject.durationFrames / activeProject.fps;
  const hasAudio = (activeProject.audioClips?.length ?? 0) > 0;
  const bgKind = resolveBackground(activeProject).kind;
  const keepAlpha = exportKeepsAlpha(activeProject, format);
  const running = progress !== null && !result && !error;

  const start = async () => {
    const engine = getStageEngine();
    if (!engine) {
      setError(t('The canvas is not ready yet. Try again in a moment.'));
      return;
    }
    setIsPlaying(false);
    setResult(null);
    setError(null);
    const controller = new AbortController();
    abortRef.current = controller;
    setProgress({ done: 0, total: totalFrames, phase: 'preparing' });
    try {
      const out = await runExport(engine, activeProject, settings, controller.signal, (done, total, phase) =>
        setProgress({ done, total, phase })
      );
      const filename = exportFileName(activeProject.name, out.extension);
      downloadBlob(out.blob, filename);
      setResult({ ...out, filename });
      setNotice(t('Exported {name}', { name: filename }));
    } catch (err) {
      if ((err as DOMException)?.name === 'AbortError') {
        setProgress(null);
      } else {
        console.error('[Qamar Export]', err);
        setError(err instanceof Error ? t(err.message) : String(err));
      }
    } finally {
      abortRef.current = null;
      engine.rebuildScene();
    }
  };

  const pct = progress ? Math.round((progress.done / Math.max(1, progress.total)) * 100) : 0;
  const phaseLabel =
    progress?.phase === 'audio'
      ? t('Mixing audio…')
      : progress?.phase === 'finalizing'
      ? t('Finalizing file…')
      : progress?.phase === 'preparing'
      ? t('Preparing…')
      : t('Rendering frame {done} / {total}', { done: progress?.done ?? 0, total: progress?.total ?? 0 });

  const optionBtn = (active: boolean) =>
    `min-h-[40px] px-2 rounded-[2px] border text-[12px] font-semibold transition-colors ${
      active
        ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--on-accent)]'
        : 'bg-[var(--bg-app)] border-[var(--border)] text-[var(--text-main)] hover:border-[var(--accent)]'
    } disabled:opacity-40`;

  return (
    <SharpModal
      title={t('Export Video')}
      subtitle={t('Watermark-free · rendered on this device')}
      onClose={() => {
        abortRef.current?.abort();
        onClose();
      }}
      locked={running}
      testId="export-modal"
      footer={
        running ? (
          <div className="space-y-2" data-testid="export-progress">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono tabular-nums text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--text-main)]">
                {phaseLabel}
              </span>
              <span className="font-mono tabular-nums text-[11px] text-[var(--text-muted)]">{pct}%</span>
            </div>
            <div className="h-[6px] border border-[var(--border)] bg-[var(--bg-app)]">
              <div className="h-full bg-[var(--accent)] transition-[width] duration-100" style={{ width: `${pct}%` }} />
            </div>
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="w-full min-h-[44px] rounded-[2px] border border-[var(--rose)] text-[var(--rose)] bg-[var(--bg-panel)] text-[13px] font-semibold"
            >
              {t('Cancel')}
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => void start()}
            data-testid="start-export"
            className="w-full min-h-[48px] flex items-center justify-center gap-2 rounded-[2px] bg-[var(--accent)] border border-[var(--accent)] text-[var(--on-accent)] text-[14px] font-semibold"
          >
            <Download className="w-4 h-4" />
            {result ? t('Export Again') : t('Export {ext}', { ext: FORMATS.find((f) => f.id === format)!.ext })}
          </button>
        )
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-3 gap-px border border-[var(--border)] bg-[var(--border)] text-center">
          {[
            [t('Resolution'), `${dims.width}×${dims.height}`],
            [t('Frame Rate'), `${settings.fps} fps`],
            [t('Duration'), `${durationSec.toFixed(2)}s · ${totalFrames}f`],
          ].map(([k, v]) => (
            <div key={k} className="bg-[var(--bg-app)] px-1 py-2">
              <div className="qamar-micro">{k}</div>
              <div className="font-mono tabular-nums text-[12px] text-[var(--text-main)]">{v}</div>
            </div>
          ))}
        </div>

        <div className="space-y-1.5">
          <span className="qamar-micro">{t('Format')}</span>
          <div className="grid grid-cols-1 gap-1">
            {FORMATS.map((f) => (
              <button
                key={f.id}
                type="button"
                disabled={running}
                onClick={() => setFormat(f.id)}
                aria-pressed={format === f.id}
                className={`min-h-[48px] px-3 flex items-center gap-3 rounded-[2px] border text-start transition-colors disabled:opacity-40 ${
                  format === f.id ? 'border-[var(--accent)] bg-[var(--accent)]/10' : 'border-[var(--border)] bg-[var(--bg-app)]'
                }`}
              >
                <span className={format === f.id ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'}>{f.icon}</span>
                <span className="flex-1 min-w-0">
                  <span className="block text-[13px] font-semibold text-[var(--text-main)]">
                    {t(f.label)} <span className="font-mono text-[11px] text-[var(--text-muted)]">{f.ext}</span>
                  </span>
                  <span className="block text-[11px] text-[var(--text-muted)] truncate">{t(f.hint)}</span>
                </span>
                {format === f.id && <Check className="w-4 h-4 text-[var(--accent)] shrink-0" />}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <span className="qamar-micro">{t('Resolution')}</span>
            <div className="grid grid-cols-2 gap-1">
              {[1, 0.5].map((s) => (
                <button key={s} type="button" disabled={running} onClick={() => setScale(s)} className={optionBtn(scale === s)}>
                  {Math.round(s * 100)}%
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <span className="qamar-micro">{t('Frame Rate')}</span>
            <div className="grid grid-cols-3 gap-1">
              {[24, 30, 60].map((f) => (
                <button key={f} type="button" disabled={running || (format === 'gif' && f > 50)} onClick={() => setFps(f)} className={optionBtn(fps === f)}>
                  {f}
                </button>
              ))}
            </div>
          </div>
        </div>

        {(format === 'mp4' || format === 'webm') && hasAudio && (
          <button
            type="button"
            disabled={running}
            onClick={() => setIncludeAudio((v) => !v)}
            aria-pressed={includeAudio}
            className="w-full min-h-[44px] px-3 flex items-center justify-between rounded-[2px] border border-[var(--border)] bg-[var(--bg-app)] text-[12px] font-semibold text-[var(--text-main)]"
          >
            {t('Include audio tracks')}
            <span className={`font-mono text-[10px] px-1.5 py-0.5 border ${includeAudio ? 'border-[var(--mint)] text-[var(--mint)]' : 'border-[var(--border)] text-[var(--text-muted)]'}`}>
              {includeAudio ? t('On') : t('Off')}
            </span>
          </button>
        )}

        <p className="text-[11px] leading-snug text-[var(--text-muted)]">
          {bgKind === 'transparent'
            ? keepAlpha
              ? t('Transparent background: this format keeps real alpha.')
              : t('MP4 has no transparency, so the transparent background renders on black. Use WebM or PNG Sequence to keep alpha.')
            : t('Selection boxes, gizmos and onion skin are never included in the export.')}
        </p>

        {result && (
          <div className="p-3 rounded-[2px] border border-[var(--mint)] bg-[var(--mint)]/10 space-y-1" data-testid="export-result">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--text-main)]">
              <Check className="w-4 h-4 text-[var(--mint)]" />
              {t('Saved {name}', { name: result.filename })}
            </div>
            <div className="font-mono tabular-nums text-[11px] text-[var(--text-muted)]">
              {formatBytes(result.blob.size)} ·{' '}
              {result.method === 'mediarecorder' ? t('Recorded in real time (WebCodecs unavailable)') : result.method}
            </div>
          </div>
        )}
        {error && (
          <div className="p-3 rounded-[2px] border border-[var(--rose)] bg-[var(--rose)]/10 text-[12px] text-[var(--text-main)]">
            {t('Export failed: {msg}', { msg: error })}
          </div>
        )}
      </div>
    </SharpModal>
  );
};
