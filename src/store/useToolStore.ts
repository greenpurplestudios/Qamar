import { create } from 'zustand';
import type { BrushSettings, ToolType } from '../types/qamar';

export const QAMAR_SWATCHES = [
  '#F8FAFC',
  '#8B5CF6',
  '#A78BFA',
  '#FBBF24',
  '#34D399',
  '#F472B6',
  '#38BDF8',
  '#FB7185',
  '#1C253B',
  '#0B0F19',
];

interface ToolStoreState {
  activeTool: ToolType;
  brush: BrushSettings;
  lockUniformScale: boolean;
  setActiveTool: (tool: ToolType) => void;
  setBrushColor: (color: string) => void;
  setBrushSize: (size: number) => void;
  setBrushOpacity: (opacity: number) => void;
  setLockUniformScale: (locked: boolean) => void;
}

export const useToolStore = create<ToolStoreState>((set) => ({
  activeTool: 'select',
  brush: {
    color: '#FBBF24',
    size: 16,
    opacity: 1,
  },
  lockUniformScale: true,
  setActiveTool: (activeTool) => set({ activeTool }),
  setBrushColor: (color) =>
    set((state) => ({ brush: { ...state.brush, color } })),
  setBrushSize: (size) =>
    set((state) => ({
      brush: { ...state.brush, size: Math.max(1, Math.min(160, Math.round(size))) },
    })),
  setBrushOpacity: (opacity) =>
    set((state) => ({
      brush: { ...state.brush, opacity: Math.max(0.05, Math.min(1, opacity)) },
    })),
  setLockUniformScale: (lockUniformScale) => set({ lockUniformScale }),
}));
