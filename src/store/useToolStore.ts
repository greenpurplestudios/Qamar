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
  '#141C2B',
  '#070A10',
];

export type InspectorTabType = 'transform' | 'blend' | 'effects' | 'draw';

interface ToolStoreState {
  activeTool: ToolType;
  brush: BrushSettings;
  lockUniformScale: boolean;
  toolRailSide: 'left' | 'right';
  toolRailCollapsed: boolean;
  toggleToolRailCollapsed: () => void;
  inspectorTab: InspectorTabType;
  showCanvasNudgePad: boolean;
  setActiveTool: (tool: ToolType) => void;
  setBrushColor: (color: string) => void;
  setBrushSize: (size: number) => void;
  setBrushOpacity: (opacity: number) => void;
  setLockUniformScale: (locked: boolean) => void;
  setToolRailSide: (side: 'left' | 'right') => void;
  toggleToolRailSide: () => void;
  setInspectorTab: (tab: InspectorTabType) => void;
  setShowCanvasNudgePad: (show: boolean) => void;
  toggleCanvasNudgePad: () => void;
}

export const useToolStore = create<ToolStoreState>((set) => ({
  activeTool: 'select',
  brush: {
    color: '#FBBF24',
    size: 16,
    opacity: 1,
  },
  lockUniformScale: true,
  toolRailSide: 'left',
  toolRailCollapsed: false,
  toggleToolRailCollapsed: () => set((s) => ({ toolRailCollapsed: !s.toolRailCollapsed })),
  inspectorTab: 'transform',
  showCanvasNudgePad: false,
  setActiveTool: (activeTool) =>
    set(
      activeTool === 'brush' ||
        activeTool === 'eraser' ||
        activeTool === 'lasso' ||
        activeTool === 'eyedropper' ||
        activeTool === 'fill'
        ? { activeTool, inspectorTab: 'draw' }
        : { activeTool }
    ),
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
  setToolRailSide: (toolRailSide) => set({ toolRailSide }),
  toggleToolRailSide: () =>
    set((state) => ({
      toolRailSide: state.toolRailSide === 'left' ? 'right' : 'left',
    })),
  setInspectorTab: (inspectorTab) => set({ inspectorTab }),
  setShowCanvasNudgePad: (showCanvasNudgePad) => set({ showCanvasNudgePad }),
  toggleCanvasNudgePad: () =>
    set((state) => ({ showCanvasNudgePad: !state.showCanvasNudgePad })),
}));
