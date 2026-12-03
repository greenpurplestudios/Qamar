import { create } from 'zustand';
import type { OCCharacter } from '../types/qamar';
import { deleteOCCharacter, listOCCharacters, saveOCCharacter } from '../storage/db';

interface OCState {
  characters: OCCharacter[];
  loaded: boolean;
  load: () => Promise<void>;
  save: (character: OCCharacter) => Promise<void>;
  remove: (id: string) => Promise<void>;
}

/** OC Library: reusable character rigs persisted in IndexedDB (`oc_library`). */
export const useOCStore = create<OCState>((set, get) => ({
  characters: [],
  loaded: false,
  load: async () => {
    try {
      set({ characters: await listOCCharacters(), loaded: true });
    } catch {
      set({ loaded: true });
    }
  },
  save: async (character) => {
    await saveOCCharacter(character);
    const rest = get().characters.filter((c) => c.id !== character.id);
    set({ characters: [character, ...rest] });
  },
  remove: async (id) => {
    await deleteOCCharacter(id);
    set({ characters: get().characters.filter((c) => c.id !== id) });
  },
}));
