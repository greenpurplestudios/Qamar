/**
 * Pure helpers for the dynamic timeline ruler (milliseconds → minutes).
 */

/** Candidate ruler intervals in seconds, from 1 ms up to 10 minutes. */
export const TICK_STEPS_SEC = [
  0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600,
];

const MIN_MAJOR_PX = 72;
const MIN_MINOR_PX = 9;

/**
 * Chooses labelled (major) and unlabelled (minor) tick intervals for a zoom level so labels
 * never collide: e.g. 50 ms / 10 ms when deep-zoomed, 1 m / 15 s when zoomed far out.
 */
export function chooseTickSteps(pxPerSec: number): { major: number; minor: number } {
  const major =
    TICK_STEPS_SEC.find((s) => s * pxPerSec >= MIN_MAJOR_PX) ?? TICK_STEPS_SEC[TICK_STEPS_SEC.length - 1];
  const divides = (s: number) => Math.abs(major / s - Math.round(major / s)) < 1e-6;
  // Densest divisor that stays readable (≥ 9 px apart, ≤ 10 per major)
  const minor =
    TICK_STEPS_SEC.find((s) => s < major && divides(s) && s * pxPerSec >= MIN_MINOR_PX && major / s <= 10) ??
    major;
  return { major, minor };
}

/** Human label for an interval, e.g. "50ms", "1s", "15s", "1m". */
export function formatStepLabel(stepSec: number): string {
  if (stepSec < 1) return `${Math.round(stepSec * 1000)}ms`;
  if (stepSec < 60) return `${stepSec}s`;
  return `${stepSec / 60}m`;
}

/** Ruler label for a tick: "00:01.050" below 1 s steps, "00:05" for seconds, "2:00" for minutes. */
export function formatRulerTime(sec: number, majorStep: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  if (majorStep < 1) {
    const ms = Math.round((safe - Math.floor(safe)) * 1000) % 1000;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
  }
  if (majorStep >= 60) return `${mins}:${String(secs).padStart(2, '0')}`;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/** Header timecode with millisecond precision: "mm:ss.mmm". */
export function formatTimecodeMs(sec: number): string {
  return formatRulerTime(sec, 0.001);
}
