import type { PixiStageEngine } from './PixiStageEngine';

/** The mounted stage engine (one per studio), so exporters and the OC Library can render frames. */
let current: PixiStageEngine | null = null;

export function registerStageEngine(engine: PixiStageEngine | null): void {
  current = engine;
}

export function getStageEngine(): PixiStageEngine | null {
  return current;
}
