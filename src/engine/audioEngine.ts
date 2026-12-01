import type { AudioTrack } from '../types/qamar';

/**
 * Pure waveform peak downsampler (0..1 normalized) for crisp timeline audio visualization.
 */
export function extractWaveformPeaks(
  samples: Float32Array,
  bucketCount = 240
): number[] {
  const count = Math.max(8, Math.min(1024, Math.floor(bucketCount)));
  if (samples.length === 0) {
    return Array.from({ length: count }, () => 0);
  }

  const raw: number[] = [];
  const step = samples.length / count;
  let globalMax = 0.0001;

  for (let i = 0; i < count; i++) {
    const start = Math.floor(i * step);
    const end = Math.max(start + 1, Math.min(samples.length, Math.floor((i + 1) * step)));
    // Stride inside very large buffers to stay instantaneous on mobile CPUs
    const stride = Math.max(1, Math.floor((end - start) / 64));
    let peak = 0;
    for (let j = start; j < end; j += stride) {
      const v = Math.abs(samples[j]);
      if (v > peak) peak = v;
    }
    if (peak > globalMax) globalMax = peak;
    raw.push(peak);
  }

  return raw.map((v) => Number((v / globalMax).toFixed(3)));
}

/**
 * Magnetic Beat-Sync Snapping: snaps a candidate frame to the nearest Starlight Amber
 * beat marker when within `thresholdFrames` (inclusive).
 */
export function snapFrameToBeat(
  frame: number,
  beatMarkers: number[] | undefined,
  thresholdFrames = 3
): { frame: number; snapped: boolean; beatFrame?: number } {
  const rounded = Math.max(0, Math.round(frame));
  if (!beatMarkers || beatMarkers.length === 0 || thresholdFrames <= 0) {
    return { frame: rounded, snapped: false };
  }

  let bestBeat: number | null = null;
  let bestDist = thresholdFrames + 1;

  for (const beat of beatMarkers) {
    const dist = Math.abs(beat - rounded);
    if (dist <= thresholdFrames && dist < bestDist) {
      bestDist = dist;
      bestBeat = beat;
    }
  }

  if (bestBeat !== null) {
    return { frame: bestBeat, snapped: true, beatFrame: bestBeat };
  }
  return { frame: rounded, snapped: false };
}

/**
 * Decodes a user-selected local audio file (.mp3, .wav, .ogg) into a self-contained
 * AudioTrack record with precomputed waveform peaks suitable for IndexedDB persistence.
 */
export async function decodeLocalAudioFile(file: File): Promise<AudioTrack> {
  const arrayBuffer = await file.arrayBuffer();
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read audio file.'));
    reader.readAsDataURL(file);
  });

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('Web Audio API is not supported in this browser.');
  }

  const ctx = new AudioCtx();
  try {
    const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const channelData = decoded.getChannelData(0);
    const peaks = extractWaveformPeaks(channelData, 240);
    const cleanName = file.name.replace(/\.[^/.]+$/, '') || 'Audio Track';

    return {
      id: `audio_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      mimeType: file.type || 'audio/mpeg',
      dataUrl,
      durationSec: Number(decoded.duration.toFixed(2)),
      peaks,
      volume: 0.85,
      muted: false,
      offsetFrames: 0,
    };
  } finally {
    void ctx.close();
  }
}

/**
 * Manages synchronized Web Audio playback aligned to Qamar's timeline playhead.
 */
class QamarAudioController {
  private ctx: AudioContext | null = null;
  private gainNode: GainNode | null = null;
  private sourceNode: AudioBufferSourceNode | null = null;
  private loadedTrackId: string | null = null;
  private loadedDataUrl: string | null = null;
  private buffer: AudioBuffer | null = null;
  private decodingPromise: Promise<AudioBuffer | null> | null = null;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.gainNode = this.ctx.createGain();
      this.gainNode.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  public async preloadTrack(track: AudioTrack | null | undefined): Promise<void> {
    if (!track) {
      this.stop();
      this.loadedTrackId = null;
      this.loadedDataUrl = null;
      this.buffer = null;
      return;
    }
    if (this.loadedTrackId === track.id && this.loadedDataUrl === track.dataUrl && this.buffer) {
      return;
    }
    this.loadedTrackId = track.id;
    this.loadedDataUrl = track.dataUrl;

    const ctx = this.ensureContext();
    if (!ctx) return;

    this.decodingPromise = (async () => {
      try {
        const resp = await fetch(track.dataUrl);
        const ab = await resp.arrayBuffer();
        const decoded = await ctx.decodeAudioData(ab);
        this.buffer = decoded;
        return decoded;
      } catch {
        this.buffer = null;
        return null;
      }
    })();

    await this.decodingPromise;
  }

  public setVolume(volume: number, muted: boolean): void {
    if (this.gainNode) {
      this.gainNode.gain.value = muted ? 0 : Math.max(0, Math.min(1, volume));
    }
  }

  public async playFromFrame(
    track: AudioTrack | null | undefined,
    frame: number,
    fps: number
  ): Promise<void> {
    this.stop();
    if (!track) return;
    await this.preloadTrack(track);
    if (!this.buffer) return;

    const ctx = this.ensureContext();
    if (!ctx || !this.gainNode) return;
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        return;
      }
    }

    this.setVolume(track.volume, track.muted);
    const offsetSec = Math.max(0, (frame - (track.offsetFrames ?? 0)) / Math.max(1, fps));
    if (offsetSec >= this.buffer.duration) return;

    const src = ctx.createBufferSource();
    src.buffer = this.buffer;
    src.connect(this.gainNode);
    src.start(0, offsetSec);
    this.sourceNode = src;
  }

  public stop(): void {
    if (this.sourceNode) {
      try {
        this.sourceNode.stop();
        this.sourceNode.disconnect();
      } catch {
        // Already stopped
      }
      this.sourceNode = null;
    }
  }
}

export const audioController = new QamarAudioController();
