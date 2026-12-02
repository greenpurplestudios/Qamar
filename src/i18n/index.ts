import { create } from 'zustand';
import { translations, type Lang } from './translations';

export type { Lang } from './translations';

const STORAGE_KEY = 'qamar.lang';

function readStoredLang(): Lang {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'ar' ? 'ar' : 'en';
  } catch {
    return 'en';
  }
}

/** Sets <html lang> (fonts / screen readers). Layout direction is applied per text container. */
export function applyLangToDocument(lang: Lang): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = lang;
}

interface I18nState {
  lang: Lang;
  setLang: (lang: Lang) => void;
  toggleLang: () => void;
}

export const useI18nStore = create<I18nState>((set, get) => ({
  lang: readStoredLang(),
  setLang: (lang) => {
    try {
      localStorage.setItem(STORAGE_KEY, lang);
    } catch {
      // storage unavailable
    }
    applyLangToDocument(lang);
    set({ lang });
  },
  toggleLang: () => get().setLang(get().lang === 'en' ? 'ar' : 'en'),
}));

applyLangToDocument(useI18nStore.getState().lang);

/**
 * Translates an English UI string. English text is the key; Arabic comes from the dictionary.
 * `{name}` placeholders are replaced from `vars`. Components re-render on language change
 * because App subscribes to the language (see App.tsx).
 */
export function t(key: string, vars?: Record<string, string | number>): string {
  const lang = useI18nStore.getState().lang;
  let out = lang === 'ar' ? translations.ar[key] ?? key : key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) out = out.split(`{${k}}`).join(String(v));
  }
  return out;
}

/** Hook: current language + text direction for text containers. */
export function useLang(): { lang: Lang; dir: 'rtl' | 'ltr' } {
  const lang = useI18nStore((s) => s.lang);
  return { lang, dir: lang === 'ar' ? 'rtl' : 'ltr' };
}
