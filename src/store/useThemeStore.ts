import { create } from 'zustand';

export type ThemeMode = 'night' | 'day';

const STORAGE_KEY = 'qamar.theme';
const META_COLORS: Record<ThemeMode, string> = {
  night: '#070A10',
  day: '#F1F4F9',
};

function readStoredTheme(): ThemeMode {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored === 'day' ? 'day' : 'night';
  } catch {
    return 'night';
  }
}

/** Applies the theme to <html> (data-theme + dark class) and the mobile browser chrome colour. */
export function applyThemeToDocument(theme: ThemeMode): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.classList.toggle('dark', theme === 'night');
  const meta = document.querySelector('meta[name="theme-color"]');
  meta?.setAttribute('content', META_COLORS[theme]);
}

interface ThemeStoreState {
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
}

export const useThemeStore = create<ThemeStoreState>((set, get) => ({
  theme: readStoredTheme(),
  setTheme: (theme) => {
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // Storage may be unavailable (private mode); theme still applies for this session.
    }
    applyThemeToDocument(theme);
    set({ theme });
  },
  toggleTheme: () => get().setTheme(get().theme === 'night' ? 'day' : 'night'),
}));

applyThemeToDocument(useThemeStore.getState().theme);
