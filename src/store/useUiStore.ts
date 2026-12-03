import { create } from 'zustand';

export type StudioDialog = 'export' | 'background' | 'ocLibrary' | 'ocSave' | 'builderSave' | 'builderExit' | null;

interface UiState {
  dialog: StudioDialog;
  openDialog: (dialog: Exclude<StudioDialog, null>) => void;
  closeDialog: () => void;
}

/** Which full-screen studio dialog is open (Export, Background & Canvas, OC Library, Save OC). */
export const useUiStore = create<UiState>((set) => ({
  dialog: null,
  openDialog: (dialog) => set({ dialog }),
  closeDialog: () => set({ dialog: null }),
}));
