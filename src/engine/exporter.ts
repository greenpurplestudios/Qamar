import type { Project } from '../types/qamar';
import type { PixiStageEngine } from './PixiStageEngine';
import { renderAudioMix } from './audioEngine';
import { resolveBackground } from './background';
import { rasterCache } from './rasterCache';

export type ExportFormat = 'mp4' | 'webm' | 'gif' | 'png';

export interface ExportSettings {
  format: ExportFormat;
  /** Resolution scale (1 = full composition size) */
  scale: number;
  fps: number;
  /** Inclusive project frame range */
  startFrame: number;
  endFrame: number;
  includeAudio: boolean;
}

export type ExportPhase = 'preparing' | 'rendering' | 'audio' | 'finalizing';

export interface ExportResult {
  blob: Blob;
  extension: string;
  /** How the file was produced (for the UI) */
  method: 'webcodecs' | 'mediarecorder' | 'gif' | 'png-zip';
}

/* ------------------------------------------------------------------ */
/* Pure helpers (unit-tested)                                          */
/* ------------------------------------------------------------------ */

/** Output pixel size; video codecs need even dimensions. */
export function exportDimensions(
  compWidth: number,
  compHeight: number,
  scale: number,
  format: ExportFormat
): { width: number; height: number } {
  let width = Math.max(2, Math.round(compWidth * scale));
  let height = Math.max(2, Math.round(compHeight * scale));
  if (format === 'mp4' || format === 'webm') {
    width -= width % 2;
    height -= height % 2;
  }
  return { width, height };
}

/**
 * Deterministic frame schedule: output frame i is shown at t = i / fps seconds and samples the
 * project at (possibly fractional) frame startFrame + t * projectFps.
 */
export function exportFrameTimes(
  settings: Pick<ExportSettings, 'fps' | 'startFrame' | 'endFrame'>,
  projectFps: number
): number[] {
  const spanSec = (settings.endFrame - settings.startFrame + 1) / Math.max(1, projectFps);
  const count = Math.max(1, Math.round(spanSec * settings.fps));
  return Array.from({ length: count }, (_, i) => settings.startFrame + (i / settings.fps) * projectFps);
}

export function exportFileName(projectName: string, extension: string): string {
  const safe =
    projectName
      .trim()
      .replace(/[\\/:*?"<>|]+/g, '')
      .replace(/\s+/g, '-')
      .slice(0, 60) || 'qamar-animation';
  return `${safe}.${extension}`;
}

/** Whether this export should keep alpha (transparent background + an alpha-capable format). */
export function exportKeepsAlpha(project: Project, format: ExportFormat): boolean {
  return resolveBackground(project).kind === 'transparent' && format !== 'mp4';
}

/* ------------------------------------------------------------------ */
/* Rendering                                                           */
/* ------------------------------------------------------------------ */

function abortError(): DOMException {
  return new DOMException('Export cancelled', 'AbortError');
}

interface Ctx {
  engine: PixiStageEngine;
  project: Project;
  settings: ExportSettings;
  signal: AbortSignal;
  onProgress: (done: number, total: number, phase: ExportPhase) => void;
}

/** Draws output frame `frame` into the 2D encode canvas (opaque black under MP4 frames). */
function drawFrame(c: Ctx, encode: HTMLCanvasElement, frame: number, opaque: boolean): void {
  const ctx = encode.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  const rendered = c.engine.renderFrame(frame, { width: encode.width, height: encode.height });
  ctx.clearRect(0, 0, encode.width, encode.height);
  if (opaque) {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, encode.width, encode.height);
  }
  if (rendered) ctx.drawImage(rendered, 0, 0);
}

async function mixAudio(c: Ctx): Promise<AudioBuffer | null> {
  if (!c.settings.includeAudio) return null;
  const fps = c.project.fps;
  const startSec = c.settings.startFrame / fps;
  const durSec = (c.settings.endFrame - c.settings.startFrame + 1) / fps;
  try {
    return await renderAudioMix(c.project.audioClips, c.project.audioSources, fps, startSec, durSec);
  } catch {
    return null;
  }
}

/** WebCodecs + mediabunny: MP4 (H.264 + AAC) or WebM (VP9 + Opus, alpha when transparent). */
async function exportWithWebCodecs(c: Ctx, frames: number[], keepAlpha: boolean): Promise<ExportResult | null> {
  if (typeof VideoEncoder === 'undefined') return null;
  const mb = await import('mediabunny');
  const { format } = c.settings;
  const comp = c.project.compositions[c.project.rootCompositionId];
  const { width, height } = exportDimensions(comp.width, comp.height, c.settings.scale, format);
  const videoCodec = format === 'mp4' ? 'avc' : 'vp9';
  const alpha = keepAlpha ? 'keep' : 'discard';
  const videoOk = await mb.canEncodeVideo(videoCodec, { width, height, frameRate: c.settings.fps, alpha });
  if (!videoOk) return null;

  const encode = document.createElement('canvas');
  encode.width = width;
  encode.height = height;

  const output = new mb.Output({
    format: format === 'mp4' ? new mb.Mp4OutputFormat({ fastStart: 'in-memory' }) : new mb.WebMOutputFormat(),
    target: new mb.BufferTarget(),
  });
  const videoSource = new mb.CanvasSource(encode, {
    codec: videoCodec,
    quality: mb.QUALITY_HIGH,
    alpha,
    keyFrameInterval: 2,
  });
  output.addVideoTrack(videoSource, { frameRate: c.settings.fps });

  c.onProgress(0, frames.length, 'audio');
  const mix = await mixAudio(c);
  let audioSource: InstanceType<typeof mb.AudioBufferSource> | null = null;
  if (mix) {
    const preferred = format === 'mp4' ? (['aac', 'opus'] as const) : (['opus', 'vorbis'] as const);
    for (const codec of preferred) {
      if (await mb.canEncodeAudio(codec, { numberOfChannels: 2, sampleRate: mix.sampleRate })) {
        audioSource = new mb.AudioBufferSource({ codec, quality: mb.QUALITY_HIGH });
        output.addAudioTrack(audioSource);
        break;
      }
    }
  }

  await output.start();
  try {
    const frameDur = 1 / c.settings.fps;
    for (let i = 0; i < frames.length; i++) {
      if (c.signal.aborted) throw abortError();
      drawFrame(c, encode, frames[i], !keepAlpha);
      await videoSource.add(i * frameDur, frameDur);
      c.onProgress(i + 1, frames.length, 'rendering');
    }
    if (audioSource && mix) await audioSource.add(mix);
    c.onProgress(frames.length, frames.length, 'finalizing');
    await output.finalize();
  } catch (err) {
    await output.cancel().catch(() => undefined);
    throw err;
  }
  const buffer = output.target.buffer;
  if (!buffer) return null;
  return {
    blob: new Blob([buffer], { type: format === 'mp4' ? 'video/mp4' : 'video/webm' }),
    extension: format,
    method: 'webcodecs',
  };
}

/** Fallback for browsers without WebCodecs: real-time MediaRecorder capture (mp4 or webm). */
async function exportWithMediaRecorder(c: Ctx, frames: number[], keepAlpha: boolean): Promise<ExportResult> {
  if (typeof MediaRecorder === 'undefined') throw new Error('This browser cannot record video.');
  const comp = c.project.compositions[c.project.rootCompositionId];
  const { width, height } = exportDimensions(comp.width, comp.height, c.settings.scale, c.settings.format);
  const encode = document.createElement('canvas');
  encode.width = width;
  encode.height = height;

  const candidates =
    c.settings.format === 'mp4'
      ? ['video/mp4;codecs=avc1,mp4a', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm']
      : ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
  const mimeType = candidates.find((m) => MediaRecorder.isTypeSupported(m)) ?? '';

  c.onProgress(0, frames.length, 'audio');
  const mix = await mixAudio(c);
  drawFrame(c, encode, frames[0], !keepAlpha);
  const stream = encode.captureStream(c.settings.fps);
  let audioCtx: AudioContext | null = null;
  let audioNode: AudioBufferSourceNode | null = null;
  if (mix) {
    audioCtx = new AudioContext({ sampleRate: mix.sampleRate });
    const dest = audioCtx.createMediaStreamDestination();
    audioNode = audioCtx.createBufferSource();
    audioNode.buffer = mix;
    audioNode.connect(dest);
    for (const track of dest.stream.getAudioTracks()) stream.addTrack(track);
  }

  const recorder = new MediaRecorder(stream, mimeType ? { mimeType, videoBitsPerSecond: 8_000_000 } : undefined);
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };
  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
  });
  recorder.start(250);
  audioNode?.start();
  const t0 = performance.now();
  try {
    for (let i = 0; i < frames.length; i++) {
      if (c.signal.aborted) throw abortError();
      drawFrame(c, encode, frames[i], !keepAlpha);
      c.onProgress(i + 1, frames.length, 'rendering');
      // Hold each frame for its real-time slot so the recording keeps the right speed
      const due = t0 + ((i + 1) * 1000) / c.settings.fps;
      await new Promise((r) => setTimeout(r, Math.max(0, due - performance.now())));
    }
  } finally {
    recorder.stop();
    audioNode?.stop();
    void audioCtx?.close();
    stream.getTracks().forEach((track) => track.stop());
  }
  await stopped;
  const type = recorder.mimeType || mimeType || 'video/webm';
  return {
    blob: new Blob(chunks, { type }),
    extension: type.includes('mp4') ? 'mp4' : 'webm',
    method: 'mediarecorder',
  };
}

async function exportGif(c: Ctx, frames: number[], keepAlpha: boolean): Promise<ExportResult> {
  const { GIFEncoder, quantize, applyPalette } = await import('gifenc');
  const comp = c.project.compositions[c.project.rootCompositionId];
  const { width, height } = exportDimensions(comp.width, comp.height, c.settings.scale, 'gif');
  const encode = document.createElement('canvas');
  encode.width = width;
  encode.height = height;
  const ctx = encode.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('2D canvas unavailable');
  const gif = GIFEncoder();
  const delay = Math.round(1000 / c.settings.fps);
  for (let i = 0; i < frames.length; i++) {
    if (c.signal.aborted) throw abortError();
    drawFrame(c, encode, frames[i], false);
    const { data } = ctx.getImageData(0, 0, width, height);
    if (keepAlpha) {
      const palette = quantize(data, 256, { format: 'rgba4444', oneBitAlpha: true });
      const index = applyPalette(data, palette, 'rgba4444');
      const transparentIndex = Math.max(0, palette.findIndex((p) => p[3] === 0));
      gif.writeFrame(index, width, height, { palette, delay, repeat: 0, transparent: true, transparentIndex, dispose: 2 });
    } else {
      const palette = quantize(data, 256);
      gif.writeFrame(applyPalette(data, palette), width, height, { palette, delay, repeat: 0 });
    }
    c.onProgress(i + 1, frames.length, 'rendering');
    // Yield so the progress bar repaints on slow phones
    if (i % 4 === 3) await new Promise((r) => setTimeout(r, 0));
  }
  c.onProgress(frames.length, frames.length, 'finalizing');
  gif.finish();
  return { blob: new Blob([gif.bytes() as Uint8Array<ArrayBuffer>], { type: 'image/gif' }), extension: 'gif', method: 'gif' };
}

async function exportPngZip(c: Ctx, frames: number[]): Promise<ExportResult> {
  const { default: JSZip } = await import('jszip');
  const comp = c.project.compositions[c.project.rootCompositionId];
  const { width, height } = exportDimensions(comp.width, comp.height, c.settings.scale, 'png');
  const encode = document.createElement('canvas');
  encode.width = width;
  encode.height = height;
  const zip = new JSZip();
  const digits = Math.max(4, String(frames.length).length);
  for (let i = 0; i < frames.length; i++) {
    if (c.signal.aborted) throw abortError();
    drawFrame(c, encode, frames[i], false);
    const blob = await new Promise<Blob | null>((resolve) => encode.toBlob(resolve, 'image/png'));
    if (blob) zip.file(`frame_${String(i + 1).padStart(digits, '0')}.png`, blob);
    c.onProgress(i + 1, frames.length, 'rendering');
  }
  c.onProgress(frames.length, frames.length, 'finalizing');
  const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
  return { blob, extension: 'zip', method: 'png-zip' };
}

/**
 * Renders the project's root composition frame by frame (t = frame / fps) without editor
 * overlays and encodes it. The caller pauses playback first and calls `engine.rebuildScene()` after.
 */
export async function runExport(
  engine: PixiStageEngine,
  project: Project,
  settings: ExportSettings,
  signal: AbortSignal,
  onProgress: (done: number, total: number, phase: ExportPhase) => void
): Promise<ExportResult> {
  const c: Ctx = { engine, project, settings, signal, onProgress };
  onProgress(0, 1, 'preparing');
  await rasterCache.waitForPending();
  if (typeof document !== 'undefined' && document.fonts?.ready) await document.fonts.ready;
  const frames = exportFrameTimes(settings, project.fps);
  const keepAlpha = exportKeepsAlpha(project, settings.format);

  if (settings.format === 'gif') return exportGif(c, frames, keepAlpha);
  if (settings.format === 'png') return exportPngZip(c, frames);

  const viaCodecs = await exportWithWebCodecs(c, frames, keepAlpha).catch((err) => {
    if ((err as DOMException)?.name === 'AbortError') throw err;
    console.warn('[Qamar Export] WebCodecs path failed, falling back to MediaRecorder', err);
    return null;
  });
  if (viaCodecs) return viaCodecs;
  return exportWithMediaRecorder(c, frames, keepAlpha);
}

/** Triggers a real binary download of the exported file. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
