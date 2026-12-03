import type { AudioClip, AudioSource } from '../types/qamar';

/* ------------------------------------------------------------------ */
/* Pure helpers (unit-testable in Node)                                */
/* ------------------------------------------------------------------ */

/**
 * Pure waveform peak downsampler (0..1 normalized) for crisp timeline audio visualization.
 */
export function extractWaveformPeaks(samples: Float32Array, bucketCount = 240): number[] {
  const count = Math.max(8, Math.min(8192, Math.floor(bucketCount)));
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

/** Peak bucket count scaled to duration (~100 peaks per second, capped) for deep timeline zoom. */
export function peakBucketsForDuration(durationSec: number): number {
  return Math.max(64, Math.min(8192, Math.round(durationSec * 100)));
}

/**
 * Magnetic Beat-Sync Snapping: snaps a candidate frame to the nearest beat marker
 * when within `thresholdFrames` (inclusive).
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

/** Timeline range [startFrame, endFrame) covered by an audio clip. */
export function audioClipFrameRange(clip: AudioClip, fps: number): { start: number; end: number } {
  return { start: clip.startFrame, end: clip.startFrame + clip.durationSec * Math.max(1, fps) };
}

/** Which clips are audible after applying mute and solo rules. */
export function audibleClips(clips: AudioClip[]): AudioClip[] {
  const anySolo = clips.some((c) => c.solo && !c.muted);
  return clips.filter((c) => !c.muted && (!anySolo || c.solo));
}

/**
 * Splits a clip at a timeline frame. Returns null when the frame is outside the clip.
 */
export function splitAudioClipAt(
  clip: AudioClip,
  frame: number,
  fps: number,
  newId: string
): [AudioClip, AudioClip] | null {
  const { start, end } = audioClipFrameRange(clip, fps);
  if (frame <= start + 0.5 || frame >= end - 0.5) return null;
  const leftDur = (frame - start) / fps;
  const left: AudioClip = { ...clip, durationSec: leftDur, fadeOutSec: 0 };
  const right: AudioClip = {
    ...clip,
    id: newId,
    startFrame: Math.round(frame),
    sourceInSec: clip.sourceInSec + leftDur,
    durationSec: clip.durationSec - leftDur,
    fadeInSec: 0,
  };
  return [left, right];
}

/** Encodes PCM channels to a 16-bit WAV ArrayBuffer. */
export function encodeWav(channels: Float32Array[], sampleRate: number): ArrayBuffer {
  const numCh = Math.max(1, channels.length);
  const length = channels[0]?.length ?? 0;
  const bytesPerSample = 2;
  const dataSize = length * numCh * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  const writeStr = (off: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numCh, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numCh * bytesPerSample, true);
  view.setUint16(32, numCh * bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);
  let off = 44;
  for (let i = 0; i < length; i++) {
    for (let ch = 0; ch < numCh; ch++) {
      const v = Math.max(-1, Math.min(1, channels[ch][i] ?? 0));
      view.setInt16(off, v < 0 ? v * 0x8000 : v * 0x7fff, true);
      off += 2;
    }
  }
  return buffer;
}

/** Mid (L+R)/2 and Side (L−R)/2 decomposition. */
export function midSide(left: Float32Array, right: Float32Array): { mid: Float32Array; side: Float32Array } {
  const n = Math.min(left.length, right.length);
  const mid = new Float32Array(n);
  const side = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    mid[i] = (left[i] + right[i]) * 0.5;
    side[i] = (left[i] - right[i]) * 0.5;
  }
  return { mid, side };
}

/* ------------------------------------------------------------------ */
/* Browser-only decoding / processing                                  */
/* ------------------------------------------------------------------ */

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext ||
    null
  );
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(blob);
  });
}

function bufferChannels(buf: AudioBuffer): Float32Array[] {
  const out: Float32Array[] = [];
  for (let ch = 0; ch < Math.min(2, buf.numberOfChannels); ch++) out.push(buf.getChannelData(ch));
  return out;
}

/** Builds an AudioSource from a decoded buffer, encoding it as WAV. */
export async function audioSourceFromBuffer(buf: AudioBuffer, name: string): Promise<AudioSource> {
  const wav = encodeWav(bufferChannels(buf), buf.sampleRate);
  const dataUrl = await blobToDataUrl(new Blob([wav], { type: 'audio/wav' }));
  return {
    id: makeId('asrc'),
    name,
    mimeType: 'audio/wav',
    dataUrl,
    durationSec: Number(buf.duration.toFixed(3)),
    peaks: extractWaveformPeaks(buf.getChannelData(0), peakBucketsForDuration(buf.duration)),
    channels: buf.numberOfChannels,
  };
}

async function decodeArrayBuffer(ab: ArrayBuffer): Promise<AudioBuffer> {
  const Ctor = getAudioContextCtor();
  if (!Ctor) throw new Error('Web Audio API is not supported in this browser.');
  const ctx = new Ctor();
  try {
    return await ctx.decodeAudioData(ab.slice(0));
  } finally {
    void ctx.close();
  }
}

/**
 * Decodes a local audio file (.mp3, .wav, .ogg, .m4a) into an AudioSource.
 * The original file bytes are kept (no re-encode) for compact storage.
 */
export async function decodeLocalAudioFile(file: File): Promise<AudioSource> {
  const ab = await file.arrayBuffer();
  const decoded = await decodeArrayBuffer(ab);
  const dataUrl = await blobToDataUrl(file);
  return {
    id: makeId('asrc'),
    name: file.name.replace(/\.[^/.]+$/, '') || 'Audio',
    mimeType: file.type || 'audio/mpeg',
    dataUrl,
    durationSec: Number(decoded.duration.toFixed(3)),
    peaks: extractWaveformPeaks(decoded.getChannelData(0), peakBucketsForDuration(decoded.duration)),
    channels: decoded.numberOfChannels,
  };
}

/**
 * Fallback for containers decodeAudioData cannot parse: plays the video silently through a
 * MediaElementSource → MediaStreamDestination and records it in real time.
 */
async function extractViaVideoElement(file: File, onProgress?: (pct: number) => void): Promise<AudioBuffer> {
  const Ctor = getAudioContextCtor();
  if (!Ctor || typeof MediaRecorder === 'undefined') {
    throw new Error('This browser cannot extract audio from that video.');
  }
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.src = url;
  video.playsInline = true;
  video.preload = 'auto';
  const ctx = new Ctor();
  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error('Could not open the video file.'));
    });
    const source = ctx.createMediaElementSource(video);
    const dest = ctx.createMediaStreamDestination();
    source.connect(dest);
    const recorder = new MediaRecorder(dest.stream);
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    const done = new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
    });
    video.ontimeupdate = () => {
      if (video.duration > 0) onProgress?.(Math.min(1, video.currentTime / video.duration));
    };
    video.onended = () => recorder.stop();
    recorder.start();
    await video.play();
    await done;
    const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
    return await decodeArrayBuffer(await blob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
    void ctx.close();
  }
}

/**
 * Extracts the audio track of a local phone video (.mp4/.mov/.webm) 100% client-side.
 * Tries decodeAudioData on the container first, then a real-time <video> capture fallback.
 */
export async function extractAudioFromVideo(
  file: File,
  onProgress?: (pct: number) => void
): Promise<AudioSource> {
  const name = `${file.name.replace(/\.[^/.]+$/, '') || 'Video'} (audio)`;
  let buf: AudioBuffer;
  try {
    buf = await decodeArrayBuffer(await file.arrayBuffer());
  } catch {
    buf = await extractViaVideoElement(file, onProgress);
  }
  return audioSourceFromBuffer(buf, name);
}

export type SeparationMode = 'vocals' | 'instrumental';

/**
 * Offline vocal / instrumental separation.
 * - vocals: Mid (L+R) → 250 Hz high-pass → 3800 Hz low-pass → presence peak → compressor.
 * - instrumental: Side (L−R) phase cancellation + Mid below 200 Hz to keep the bass.
 */
export async function separateAudio(source: AudioSource, mode: SeparationMode): Promise<AudioSource> {
  const resp = await fetch(source.dataUrl);
  const decoded = await decodeArrayBuffer(await resp.arrayBuffer());
  const left = decoded.getChannelData(0);
  const right = decoded.numberOfChannels > 1 ? decoded.getChannelData(1) : left;
  const { mid, side } = midSide(left, right);
  const sr = decoded.sampleRate;
  const offline = new OfflineAudioContext(2, mid.length, sr);

  const toBuffer = (data: Float32Array) => {
    const b = offline.createBuffer(1, data.length, sr);
    b.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
    return b;
  };

  if (mode === 'vocals') {
    const src = offline.createBufferSource();
    src.buffer = toBuffer(mid);
    const hp = offline.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 250;
    hp.Q.value = 0.707;
    const lp = offline.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 3800;
    lp.Q.value = 0.707;
    const presence = offline.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.value = 1800;
    presence.gain.value = 3;
    const comp = offline.createDynamicsCompressor();
    comp.threshold.value = -24;
    comp.ratio.value = 4;
    comp.attack.value = 0.005;
    comp.release.value = 0.12;
    const makeup = offline.createGain();
    makeup.gain.value = 1.6;
    src.connect(hp).connect(lp).connect(presence).connect(comp).connect(makeup).connect(offline.destination);
    src.start();
  } else {
    const sideSrc = offline.createBufferSource();
    sideSrc.buffer = toBuffer(side);
    const sideGain = offline.createGain();
    sideGain.gain.value = 1.8;
    const midSrc = offline.createBufferSource();
    midSrc.buffer = toBuffer(mid);
    const bass = offline.createBiquadFilter();
    bass.type = 'lowpass';
    bass.frequency.value = 200;
    bass.Q.value = 0.707;
    // Remove side-channel content below 200 Hz too, so the bass isn't doubled
    const sideHp = offline.createBiquadFilter();
    sideHp.type = 'highpass';
    sideHp.frequency.value = 200;
    sideSrc.connect(sideHp).connect(sideGain).connect(offline.destination);
    midSrc.connect(bass).connect(offline.destination);
    sideSrc.start();
    midSrc.start();
  }

  const rendered = await offline.startRendering();
  const label = mode === 'vocals' ? 'Vocals' : 'Music';
  return audioSourceFromBuffer(rendered, `${source.name} · ${label}`);
}

/* ------------------------------------------------------------------ */
/* Multi-clip mixer synchronized to the timeline playhead              */
/* ------------------------------------------------------------------ */

class QamarAudioMixer {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private buffers = new Map<string, { dataUrl: string; buffer: AudioBuffer | null; loading?: Promise<void> }>();
  private active: Array<{ src: AudioBufferSourceNode; gain: GainNode }> = [];
  private playToken = 0;

  private ensureContext(): AudioContext | null {
    if (!this.ctx) {
      const Ctor = getAudioContextCtor();
      if (!Ctor) return null;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  /** Decodes (once) every source referenced by the clips. */
  public async preload(sources: Record<string, AudioSource> | undefined): Promise<void> {
    const ctx = this.ensureContext();
    if (!ctx || !sources) return;
    const jobs: Promise<void>[] = [];
    for (const src of Object.values(sources)) {
      const existing = this.buffers.get(src.id);
      if (existing && existing.dataUrl === src.dataUrl) {
        if (existing.loading) jobs.push(existing.loading);
        continue;
      }
      const entry: { dataUrl: string; buffer: AudioBuffer | null; loading?: Promise<void> } = {
        dataUrl: src.dataUrl,
        buffer: null,
      };
      entry.loading = (async () => {
        try {
          const resp = await fetch(src.dataUrl);
          entry.buffer = await ctx.decodeAudioData(await resp.arrayBuffer());
        } catch {
          entry.buffer = null;
        } finally {
          entry.loading = undefined;
        }
      })();
      this.buffers.set(src.id, entry);
      jobs.push(entry.loading);
    }
    await Promise.all(jobs);
  }

  public async playFromFrame(
    clips: AudioClip[] | undefined,
    sources: Record<string, AudioSource> | undefined,
    frame: number,
    fps: number
  ): Promise<void> {
    this.stop();
    const token = ++this.playToken;
    if (!clips || clips.length === 0) return;
    await this.preload(sources);
    if (token !== this.playToken) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.master) return;
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        return;
      }
    }
    if (token !== this.playToken) return;

    const now = ctx.currentTime + 0.03;
    const playheadSec = frame / Math.max(1, fps);
    for (const clip of audibleClips(clips)) {
      const buffer = this.buffers.get(clip.sourceId)?.buffer;
      if (!buffer) continue;
      const clipStart = clip.startFrame / Math.max(1, fps);
      const clipEnd = clipStart + clip.durationSec;
      if (playheadSec >= clipEnd) continue;

      const into = Math.max(0, playheadSec - clipStart); // seconds already elapsed inside clip
      const when = now + Math.max(0, clipStart - playheadSec);
      const offset = clip.sourceInSec + into;
      const remaining = clip.durationSec - into;
      if (remaining <= 0 || offset >= buffer.duration) continue;

      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const gain = ctx.createGain();
      const vol = Math.max(0, Math.min(2, clip.volume));
      // Fade automation in clip-local time
      const gAt = (t: number) => {
        let g = vol;
        if (clip.fadeInSec > 0 && t < clip.fadeInSec) g *= t / clip.fadeInSec;
        const tail = clip.durationSec - t;
        if (clip.fadeOutSec > 0 && tail < clip.fadeOutSec) g *= Math.max(0, tail) / clip.fadeOutSec;
        return g;
      };
      gain.gain.setValueAtTime(gAt(into), when);
      if (clip.fadeInSec > 0 && into < clip.fadeInSec) {
        gain.gain.linearRampToValueAtTime(vol, when + (clip.fadeInSec - into));
      }
      if (clip.fadeOutSec > 0) {
        const fadeStartLocal = Math.max(into, clip.durationSec - clip.fadeOutSec);
        gain.gain.setValueAtTime(gAt(fadeStartLocal), when + (fadeStartLocal - into));
        gain.gain.linearRampToValueAtTime(0, when + remaining);
      }
      src.connect(gain).connect(this.master);
      src.start(when, offset, remaining);
      this.active.push({ src, gain });
    }
  }

  public stop(): void {
    this.playToken++;
    for (const { src, gain } of this.active) {
      try {
        src.stop();
      } catch {
        // already stopped
      }
      src.disconnect();
      gain.disconnect();
    }
    this.active = [];
  }
}

export const audioMixer = new QamarAudioMixer();

/**
 * Offline mixdown of every audible clip (mute/solo, volume, fades, trims) into one stereo
 * AudioBuffer covering [startSec, startSec + durationSec) of the timeline — used for video export.
 */
export async function renderAudioMix(
  clips: AudioClip[] | undefined,
  sources: Record<string, AudioSource> | undefined,
  fps: number,
  startSec: number,
  durationSec: number,
  sampleRate = 48000
): Promise<AudioBuffer | null> {
  const active = audibleClips(clips ?? []).filter((c) => sources?.[c.sourceId]);
  if (active.length === 0 || durationSec <= 0 || typeof OfflineAudioContext === 'undefined') return null;
  const length = Math.max(1, Math.ceil(durationSec * sampleRate));
  const offline = new OfflineAudioContext(2, length, sampleRate);
  const decoded = new Map<string, AudioBuffer>();
  for (const clip of active) {
    if (decoded.has(clip.sourceId)) continue;
    try {
      const resp = await fetch(sources![clip.sourceId].dataUrl);
      decoded.set(clip.sourceId, await offline.decodeAudioData(await resp.arrayBuffer()));
    } catch {
      // undecodable source: skip it
    }
  }
  let scheduled = 0;
  for (const clip of active) {
    const buffer = decoded.get(clip.sourceId);
    if (!buffer) continue;
    const clipStart = clip.startFrame / Math.max(1, fps) - startSec; // relative to export start
    const into = Math.max(0, -clipStart);
    const remaining = clip.durationSec - into;
    if (remaining <= 0 || clipStart >= durationSec) continue;
    const when = Math.max(0, clipStart);
    const vol = Math.max(0, Math.min(2, clip.volume));
    const src = offline.createBufferSource();
    src.buffer = buffer;
    const gain = offline.createGain();
    const gAt = (tt: number) => {
      let g = vol;
      if (clip.fadeInSec > 0 && tt < clip.fadeInSec) g *= tt / clip.fadeInSec;
      const tail = clip.durationSec - tt;
      if (clip.fadeOutSec > 0 && tail < clip.fadeOutSec) g *= Math.max(0, tail) / clip.fadeOutSec;
      return g;
    };
    gain.gain.setValueAtTime(gAt(into), when);
    if (clip.fadeInSec > 0 && into < clip.fadeInSec) gain.gain.linearRampToValueAtTime(vol, when + (clip.fadeInSec - into));
    if (clip.fadeOutSec > 0) {
      const fadeStart = Math.max(into, clip.durationSec - clip.fadeOutSec);
      gain.gain.setValueAtTime(gAt(fadeStart), when + (fadeStart - into));
      gain.gain.linearRampToValueAtTime(0, when + remaining);
    }
    src.connect(gain).connect(offline.destination);
    src.start(when, clip.sourceInSec + into, remaining);
    scheduled++;
  }
  if (scheduled === 0) return null;
  return offline.startRendering();
}
