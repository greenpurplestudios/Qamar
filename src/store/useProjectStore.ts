import { create } from 'zustand';
import type {
  AnimatableProperty,
  AudioClip,
  AudioSource,
  CharacterBuilderMeta,
  Composition,
  EasingCurve,
  HistorySnapshot,
  Keyframe,
  Layer,
  LayerClip,
  LayerKeyframes,
  LayerTransform,
  LoopMode,
  MotionModifier,
  MotionModifierType,
  NewProjectConfig,
  OCCharacter,
  Project,
  ProjectBackground,
  ProjectSummary,
  RasterAsset,
  ShaderEffect,
  ShaderEffectType,
  ShapeKind,
  TextStyle,
} from '../types/qamar';
import {
  createBlankDataUrl,
  createBlankProject,
  deleteProject as dbDeleteProject,
  saveProjectOrder,
  listProjects,
  loadProject,
  saveProject,
  toProjectSummary,
} from '../storage/db';
import {
  parseProjectFromJson,
  serializeProjectToJson,
} from '../storage/projectSerialization';
import {
  compositionDeltaToParentDelta,
  reparentLayerTransform,
  repositionAnchorPreservingVisual,
  roundTo,
  wouldCreateCycle,
} from '../engine/transformMath';
import {
  DEFAULT_EASING_CURVE,
  evaluateLayerAtFrame,
  getActiveAssetId,
  sortKeyframes,
} from '../engine/animationEvaluator';
import { DEFAULT_TEXT_STYLE } from '../engine/textRenderer';
import { rasterCache } from '../engine/rasterCache';
import {
  createDefaultShaderEffect,
  evaluateShaderEffectAtFrame,
} from '../engine/shaderFilters';
import { snapFrameToBeat, splitAudioClipAt } from '../engine/audioEngine';
import { useTimelineStore } from './useTimelineStore';
import { t } from '../i18n';
import { legacyBackgroundFields, resolveBackground } from '../engine/background';
import { instantiateRig } from '../engine/ocRig';

const MAX_HISTORY = 50;
let autoSaveTimer: ReturnType<typeof setTimeout> | null = null;

function cloneCompositions(
  comps: Record<string, Composition>
): Record<string, Composition> {
  return structuredClone(comps);
}

function cloneAssets(
  assets: Record<string, RasterAsset>
): Record<string, RasterAsset> {
  const copy: Record<string, RasterAsset> = {};
  for (const [k, v] of Object.entries(assets)) {
    copy[k] = { ...v };
  }
  return copy;
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function upsertKeyframeInTrack(
  track: Keyframe[] | undefined,
  frame: number,
  value: number,
  easing?: EasingCurve
): Keyframe[] {
  const list = track ? [...track] : [];
  const f = Math.max(0, Math.round(frame));
  const idx = list.findIndex((k) => k.frame === f);
  if (idx !== -1) {
    list[idx] = {
      ...list[idx],
      value: roundTo(value, 3),
      easing: easing ? structuredClone(easing) : list[idx].easing,
    };
    return sortKeyframes(list);
  }
  list.push({
    id: makeId('kf'),
    frame: f,
    value: roundTo(value, 3),
    easing: structuredClone(easing ?? DEFAULT_EASING_CURVE),
  });
  return sortKeyframes(list);
}

interface ProjectStoreState {
  projects: ProjectSummary[];
  loadingHub: boolean;
  activeProject: Project | null;
  compositionStack: string[];
  selectedLayerId: string | null;
  undoStack: HistorySnapshot[];
  redoStack: HistorySnapshot[];
  saveState: 'saved' | 'saving' | 'error';
  notice: string | null;

  // Hub actions
  initHub: () => Promise<ProjectSummary[]>;
  createNewProject: (config: NewProjectConfig) => Promise<void>;
  openProject: (id: string) => Promise<void>;
  closeProject: () => Promise<void>;
  deleteSavedProject: (id: string) => Promise<void>;
  /** Long-press drag reorder of Project Hub cards (persisted) */
  reorderProjects: (fromIndex: number, toIndex: number) => void;
  duplicateSavedProject: (id: string) => Promise<void>;
  importProjectJson: (rawJson: string) => Promise<Project>;
  exportActiveProjectJson: () => string | null;
  exportSavedProjectJson: (id: string) => Promise<string | null>;

  // Navigation & selection
  getActiveComposition: () => Composition | null;
  selectLayer: (layerId: string | null) => void;
  enterGroupComposition: (compositionId: string) => void;
  navigateCompositionBreadcrumb: (index: number) => void;
  renameProject: (name: string) => void;

  // History
  pushHistorySnapshot: (label: string) => void;
  undo: () => void;
  redo: () => void;

  // Layer CRUD
  addShapeLayer: (shapeKind?: ShapeKind, fillColor?: string) => void;
  addPaintLayer: (name?: string) => Layer | null;
  addImageLayer: (file: File) => Promise<void>;
  addGroupLayer: () => void;
  addTextLayer: (initialContent?: string) => void;
  duplicateLayer: (layerId: string) => void;
  deleteLayer: (layerId: string) => void;
  reorderLayer: (fromIndex: number, toIndex: number) => void;
  moveLayerOrder: (layerId: string, direction: 'up' | 'down') => void;

  // Layer properties, Text & Rigging
  updateLayer: (
    layerId: string,
    patch: Partial<Layer>,
    recordHistory?: boolean,
    historyLabel?: string
  ) => void;
  updateTextStyle: (
    layerId: string,
    patch: Partial<TextStyle>,
    recordHistory?: boolean
  ) => void;
  updateLayerTransform: (
    layerId: string,
    patch: Partial<LayerTransform>,
    recordHistory?: boolean,
    historyLabel?: string
  ) => void;
  repositionLayerAnchor: (
    layerId: string,
    newAnchorX: number,
    newAnchorY: number,
    recordHistory?: boolean
  ) => void;
  nudgeSelectedLayer: (dx: number, dy: number) => void;
  setLayerParent: (childId: string, parentId: string | null) => void;
  toggleLayerMarkerAtFrame: (layerId: string, frame: number) => void;

  // Phase 2 Keyframes & Easing
  setKeyframe: (
    layerId: string,
    property: AnimatableProperty,
    frame: number,
    value: number,
    easing?: EasingCurve,
    recordHistory?: boolean
  ) => void;
  toggleKeyframeAtFrame: (
    layerId: string,
    property: AnimatableProperty,
    frame: number
  ) => void;
  keyframeAllAtFrame: (layerId: string, frame: number) => void;
  setPropertyLoopMode: (layerId: string, property: AnimatableProperty, mode: LoopMode) => void;
  liftLassoSelection: (layerId: string, polygon: Array<{ x: number; y: number }>) => void;
  deleteKeyframe: (
    layerId: string,
    property: AnimatableProperty,
    keyframeId: string
  ) => void;
  moveKeyframeFrame: (
    layerId: string,
    property: AnimatableProperty,
    keyframeId: string,
    newFrame: number,
    recordHistory?: boolean
  ) => void;
  updateKeyframeEasing: (
    layerId: string,
    property: AnimatableProperty,
    keyframeId: string,
    curve: EasingCurve,
    recordHistory?: boolean
  ) => void;

  // Phase 2 Procedural Motion Modifiers
  addMotionModifier: (layerId: string, type: MotionModifierType) => void;
  updateMotionModifier: (
    layerId: string,
    modifierId: string,
    patch: Partial<MotionModifier>,
    recordHistory?: boolean
  ) => void;
  removeMotionModifier: (layerId: string, modifierId: string) => void;

  // Phase 3 Animatable WebGL Shader Effects
  addShaderEffect: (layerId: string, type: ShaderEffectType) => void;
  updateShaderEffect: (
    layerId: string,
    effectId: string,
    patch: Partial<ShaderEffect>,
    recordHistory?: boolean
  ) => void;
  updateShaderEffectParam: (
    layerId: string,
    effectId: string,
    paramKey: string,
    value: number,
    recordHistory?: boolean
  ) => void;
  removeShaderEffect: (layerId: string, effectId: string) => void;
  toggleShaderEffectKeyframe: (
    layerId: string,
    effectId: string,
    paramKey: string,
    frame: number
  ) => void;
  deleteShaderEffectKeyframe: (
    layerId: string,
    effectId: string,
    paramKey: string,
    keyframeId: string
  ) => void;
  moveShaderEffectKeyframe: (
    layerId: string,
    effectId: string,
    paramKey: string,
    keyframeId: string,
    newFrame: number,
    recordHistory?: boolean
  ) => void;
  updateShaderEffectKeyframeEasing: (
    layerId: string,
    effectId: string,
    paramKey: string,
    keyframeId: string,
    curve: EasingCurve,
    recordHistory?: boolean
  ) => void;

  // Phase 3 Audio Track & Beat-Sync Markers
  addAudioSource: (source: AudioSource, options?: { track?: number; startFrame?: number }) => void;
  updateAudioClip: (clipId: string, patch: Partial<AudioClip>, recordHistory?: boolean) => void;
  removeAudioClip: (clipId: string) => void;
  splitAudioClip: (clipId: string, frame: number) => void;
  replaceAudioClipSource: (clipId: string, source: AudioSource, label: string) => void;

  // Multi-clip image sequences on a single layer row
  addImageClips: (files: File[], layerId?: string | null) => Promise<void>;
  updateLayerClip: (layerId: string, clipId: string, patch: Partial<LayerClip>, recordHistory?: boolean) => void;
  splitLayerClip: (layerId: string, clipId: string, frame: number) => void;
  removeLayerClip: (layerId: string, clipId: string) => void;
  toggleBeatMarkerAtFrame: (frame: number) => void;
  clearBeatMarkers: () => void;

  // Raster updates
  commitRasterAsset: (assetId: string, dataUrl: string, label?: string) => void;
  updateProjectThumbnail: (thumbnailDataUrl: string) => void;
  /** Change the scene background at any time (persisted, live on stage, used by exports) */
  setProjectBackground: (patch: Partial<ProjectBackground>) => void;
  setBackgroundImage: (file: File) => Promise<void>;
  /** Opens the Character Builder: a hidden draft project for creating (or editing) an OC */
  startCharacterBuilder: (character?: OCCharacter) => Promise<void>;
  /** Update the draft's character name / notes / tags / palette */
  updateBuilderMeta: (patch: Partial<CharacterBuilderMeta>) => void;
  /** Leave the builder: discard (delete) or keep the draft, then return to the previous project or the hub */
  exitCharacterBuilder: (options: { discard: boolean }) => Promise<void>;
  /** Deep-clones an OC Library character (fresh ids) into the active composition */
  insertOCCharacter: (character: OCCharacter) => void;
  clearNotice: () => void;
  setNotice: (msg: string) => void;
}

export const useProjectStore = create<ProjectStoreState>((set, get) => {
  const scheduleAutoSave = () => {
    if (autoSaveTimer) clearTimeout(autoSaveTimer);
    set({ saveState: 'saving' });
    autoSaveTimer = setTimeout(async () => {
      const st = get();
      let proj = st.activeProject;
      if (!proj) return;
      // Drop audio media no longer referenced by any clip (current or in undo/redo history)
      if (proj.audioSources) {
        const used = new Set<string>();
        for (const c of proj.audioClips ?? []) used.add(c.sourceId);
        for (const snap of [...st.undoStack, ...st.redoStack]) {
          for (const c of snap.audioClips ?? []) used.add(c.sourceId);
        }
        const kept = Object.fromEntries(
          Object.entries(proj.audioSources).filter(([id]) => used.has(id))
        );
        if (Object.keys(kept).length !== Object.keys(proj.audioSources).length) {
          proj = { ...proj, audioSources: kept };
          set({ activeProject: proj });
        }
      }
      try {
        await saveProject(proj);
        const summary = toProjectSummary(proj);
        set((s) => ({
          saveState: 'saved',
          // Keep the user's custom hub order: update in place, new projects go first.
          // Character Builder drafts never appear in Project History.
          projects: proj.characterBuilder
            ? s.projects
            : s.projects.some((p) => p.id === summary.id)
            ? s.projects.map((p) => (p.id === summary.id ? summary : p))
            : [summary, ...s.projects],
        }));
      } catch {
        set({ saveState: 'error' });
      }
    }, 350);
  };

  const makeSnapshot = (label: string): HistorySnapshot | null => {
    const s = get();
    if (!s.activeProject) return null;
    return {
      compositions: cloneCompositions(s.activeProject.compositions),
      assets: cloneAssets(s.activeProject.assets),
      beatMarkers: s.activeProject.beatMarkers ? [...s.activeProject.beatMarkers] : undefined,
      audioClips: s.activeProject.audioClips ? structuredClone(s.activeProject.audioClips) : [],
      selectedLayerId: s.selectedLayerId,
      compositionStack: [...s.compositionStack],
      label,
    };
  };

  const mutateActiveComposition = (
    updater: (comp: Composition, project: Project) => Composition,
    options?: { recordHistory?: boolean; label?: string; nextSelectedLayerId?: string | null }
  ) => {
    const s = get();
    const proj = s.activeProject;
    if (!proj) return;
    const compId = s.compositionStack[s.compositionStack.length - 1] ?? proj.rootCompositionId;
    const comp = proj.compositions[compId];
    if (!comp) return;

    let nextUndo = s.undoStack;
    let nextRedo = s.redoStack;
    if (options?.recordHistory) {
      const snap = makeSnapshot(options.label ?? 'Edit');
      if (snap) {
        nextUndo = [...s.undoStack.slice(-(MAX_HISTORY - 1)), snap];
        nextRedo = [];
      }
    }

    const updatedComp = updater(comp, proj);
    const updatedProject: Project = {
      ...proj,
      updatedAt: Date.now(),
      compositions: {
        ...proj.compositions,
        [compId]: updatedComp,
      },
    };

    set({
      activeProject: updatedProject,
      undoStack: nextUndo,
      redoStack: nextRedo,
      selectedLayerId:
        options?.nextSelectedLayerId !== undefined
          ? options.nextSelectedLayerId
          : s.selectedLayerId,
    });
    scheduleAutoSave();
  };

  return {
    projects: [],
    loadingHub: true,
    activeProject: null,
    compositionStack: [],
    selectedLayerId: null,
    undoStack: [],
    redoStack: [],
    saveState: 'saved',
    notice: null,

    initHub: async () => {
      set({ loadingHub: true });
      const projects = await listProjects();
      set({ projects, loadingHub: false });
      return projects;
    },

    createNewProject: async (config) => {
      const project = createBlankProject(config);
      await saveProject(project);
      rasterCache.clearAll();
      const firstLayer = project.compositions[project.rootCompositionId].layers[0]?.id ?? null;
      const summary = toProjectSummary(project);
      set((s) => ({
        activeProject: project,
        compositionStack: [project.rootCompositionId],
        selectedLayerId: firstLayer,
        undoStack: [],
        redoStack: [],
        saveState: 'saved',
        projects: s.projects.some((p) => p.id === summary.id)
          ? s.projects.map((p) => (p.id === summary.id ? summary : p))
          : [summary, ...s.projects],
      }));
    },

    openProject: async (id) => {
      const project = await loadProject(id);
      if (!project) {
        set({ notice: t('Project could not be found in local storage.') });
        return;
      }
      rasterCache.clearAll();
      const rootComp = project.compositions[project.rootCompositionId];
      const defaultLayer =
        rootComp?.layers.find((l) => l.id === 'layer_torso')?.id ??
        rootComp?.layers[rootComp.layers.length - 1]?.id ??
        null;
      set({
        activeProject: project,
        compositionStack: [project.rootCompositionId],
        selectedLayerId: defaultLayer,
        undoStack: [],
        redoStack: [],
        saveState: 'saved',
      });
    },

    closeProject: async () => {
      if (autoSaveTimer) {
        clearTimeout(autoSaveTimer);
        autoSaveTimer = null;
      }
      const proj = get().activeProject;
      if (proj) {
        await saveProject(proj);
      }
      const projects = await listProjects();
      set({
        activeProject: null,
        compositionStack: [],
        selectedLayerId: null,
        undoStack: [],
        redoStack: [],
        projects,
      });
    },

    deleteSavedProject: async (id) => {
      await dbDeleteProject(id);
      set((s) => ({
        projects: s.projects.filter((p) => p.id !== id),
      }));
    },

    reorderProjects: (fromIndex, toIndex) => {
      const list = [...get().projects];
      if (fromIndex < 0 || toIndex < 0 || fromIndex >= list.length || toIndex >= list.length) return;
      const [moved] = list.splice(fromIndex, 1);
      list.splice(toIndex, 0, moved);
      set({ projects: list });
      void saveProjectOrder(list.map((p) => p.id));
    },

    duplicateSavedProject: async (id) => {
      const orig = await loadProject(id);
      if (!orig) return;
      const now = Date.now();
      const copy: Project = {
        ...structuredClone(orig),
        id: makeId('proj'),
        name: `${orig.name} Copy`,
        createdAt: now,
        updatedAt: now,
      };
      await saveProject(copy);
      const summary = toProjectSummary(copy);
      set((s) => ({
        projects: [summary, ...s.projects],
      }));
    },

    importProjectJson: async (rawJson) => {
      const parsed = parseProjectFromJson(rawJson);
      const now = Date.now();
      const imported: Project = {
        ...parsed,
        id: makeId('proj'),
        updatedAt: now,
      };
      await saveProject(imported);
      const summary = toProjectSummary(imported);
      set((s) => ({
        projects: [summary, ...s.projects],
        notice: t('Imported "{name}" to local storage.', { name: imported.name }),
      }));
      return imported;
    },

    exportActiveProjectJson: () => {
      const proj = get().activeProject;
      if (!proj) return null;
      return serializeProjectToJson(proj);
    },

    exportSavedProjectJson: async (id) => {
      const proj = await loadProject(id);
      if (!proj) return null;
      return serializeProjectToJson(proj);
    },

    getActiveComposition: () => {
      const s = get();
      if (!s.activeProject) return null;
      const compId =
        s.compositionStack[s.compositionStack.length - 1] ??
        s.activeProject.rootCompositionId;
      return s.activeProject.compositions[compId] ?? null;
    },

    selectLayer: (selectedLayerId) => {
      useTimelineStore.getState().setSelectedKeyframe(null);
      set({ selectedLayerId });
    },

    enterGroupComposition: (compositionId) => {
      const s = get();
      if (!s.activeProject?.compositions[compositionId]) return;
      if (s.compositionStack.includes(compositionId)) return;
      const targetComp = s.activeProject.compositions[compositionId];
      useTimelineStore.getState().setSelectedKeyframe(null);
      set({
        compositionStack: [...s.compositionStack, compositionId],
        selectedLayerId: targetComp.layers[targetComp.layers.length - 1]?.id ?? null,
      });
    },

    navigateCompositionBreadcrumb: (index) => {
      const s = get();
      if (!s.activeProject) return;
      const nextStack = s.compositionStack.slice(0, Math.max(1, index + 1));
      const compId = nextStack[nextStack.length - 1];
      const comp = s.activeProject.compositions[compId];
      useTimelineStore.getState().setSelectedKeyframe(null);
      set({
        compositionStack: nextStack,
        selectedLayerId: comp?.layers[comp.layers.length - 1]?.id ?? null,
      });
    },

    renameProject: (name) => {
      const proj = get().activeProject;
      if (!proj || !name.trim()) return;
      set({
        activeProject: { ...proj, name: name.trim(), updatedAt: Date.now() },
      });
      scheduleAutoSave();
    },

    pushHistorySnapshot: (label) => {
      const snap = makeSnapshot(label);
      if (!snap) return;
      set((s) => ({
        undoStack: [...s.undoStack.slice(-(MAX_HISTORY - 1)), snap],
        redoStack: [],
      }));
    },

    undo: () => {
      const s = get();
      if (!s.activeProject || s.undoStack.length === 0) return;
      const previous = s.undoStack[s.undoStack.length - 1];
      const currentSnap = makeSnapshot('Redo Point');
      if (!currentSnap) return;

      const updatedProject: Project = {
        ...s.activeProject,
        compositions: cloneCompositions(previous.compositions),
        assets: cloneAssets(previous.assets),
        beatMarkers:
          previous.beatMarkers !== undefined
            ? [...previous.beatMarkers]
            : s.activeProject.beatMarkers,
        audioClips:
          previous.audioClips !== undefined
            ? structuredClone(previous.audioClips)
            : s.activeProject.audioClips,
        updatedAt: Date.now(),
      };

      set({
        activeProject: updatedProject,
        compositionStack: [...previous.compositionStack],
        selectedLayerId: previous.selectedLayerId,
        undoStack: s.undoStack.slice(0, -1),
        redoStack: [...s.redoStack.slice(-(MAX_HISTORY - 1)), currentSnap],
      });
      scheduleAutoSave();
    },

    redo: () => {
      const s = get();
      if (!s.activeProject || s.redoStack.length === 0) return;
      const next = s.redoStack[s.redoStack.length - 1];
      const currentSnap = makeSnapshot('Undo Point');
      if (!currentSnap) return;

      const updatedProject: Project = {
        ...s.activeProject,
        compositions: cloneCompositions(next.compositions),
        assets: cloneAssets(next.assets),
        beatMarkers:
          next.beatMarkers !== undefined ? [...next.beatMarkers] : s.activeProject.beatMarkers,
        audioClips:
          next.audioClips !== undefined ? structuredClone(next.audioClips) : s.activeProject.audioClips,
        updatedAt: Date.now(),
      };

      set({
        activeProject: updatedProject,
        compositionStack: [...next.compositionStack],
        selectedLayerId: next.selectedLayerId,
        redoStack: s.redoStack.slice(0, -1),
        undoStack: [...s.undoStack.slice(-(MAX_HISTORY - 1)), currentSnap],
      });
      scheduleAutoSave();
    },

    addShapeLayer: (shapeKind = 'roundedRect', fillColor = '#8B5CF6') => {
      const comp = get().getActiveComposition();
      if (!comp) return;
      const id = makeId('layer');
      const size = Math.round(Math.min(comp.width, comp.height) * 0.28);
      const labelMap: Record<ShapeKind, string> = {
        rectangle: 'Rectangle',
        roundedRect: 'Rounded Shape',
        ellipse: 'Circle',
        crescent: 'Crescent',
        star: 'Star',
      };
      const newLayer: Layer = {
        id,
        name: `${labelMap[shapeKind]} ${comp.layers.length + 1}`,
        type: 'shape',
        shapeKind,
        fillColor,
        strokeColor: '#F8FAFC',
        strokeWidth: 0,
        cornerRadius: shapeKind === 'roundedRect' ? 32 : 0,
        visible: true,
        locked: false,
        alphaLock: false,
        opacity: 1,
        parentId: null,
        width: size,
        height: size,
        transform: {
          x: Math.round(comp.width / 2),
          y: Math.round(comp.height / 2),
          scaleX: 1,
          scaleY: 1,
          rotation: 0,
          anchorX: Math.round(size / 2),
          anchorY: Math.round(size / 2),
        },
      };

      mutateActiveComposition(
        (c) => ({ ...c, layers: [...c.layers, newLayer] }),
        { recordHistory: true, label: 'Add Shape Layer', nextSelectedLayerId: id }
      );
    },

    addTextLayer: (initialContent) => {
      const comp = get().getActiveComposition();
      if (!comp) return;
      const id = makeId('layer');
      const width = Math.round(Math.min(comp.width * 0.72, 680));
      const height = 140;
      const content = initialContent ?? DEFAULT_TEXT_STYLE.content;

      const newLayer: Layer = {
        id,
        name: `Text ${comp.layers.filter((l) => l.type === 'text').length + 1}`,
        type: 'text',
        textStyle: {
          ...DEFAULT_TEXT_STYLE,
          content,
        },
        visible: true,
        locked: false,
        alphaLock: false,
        opacity: 1,
        parentId: null,
        width,
        height,
        transform: {
          x: Math.round(comp.width / 2),
          y: Math.round(comp.height / 2),
          scaleX: 1,
          scaleY: 1,
          rotation: 0,
          anchorX: Math.round(width / 2),
          anchorY: Math.round(height / 2),
        },
      };

      mutateActiveComposition(
        (c) => ({ ...c, layers: [...c.layers, newLayer] }),
        { recordHistory: true, label: 'Add Text Layer', nextSelectedLayerId: id }
      );
    },

    addPaintLayer: (name) => {
      const s = get();
      const proj = s.activeProject;
      const comp = s.getActiveComposition();
      if (!proj || !comp) return null;

      const snap = makeSnapshot('Add Paint Layer');
      const id = makeId('layer');
      const assetId = makeId('asset');
      const layerName = name ?? `Paint Layer ${comp.layers.length + 1}`;
      const newAsset: RasterAsset = {
        id: assetId,
        name: layerName,
        width: comp.width,
        height: comp.height,
        dataUrl: createBlankDataUrl(comp.width, comp.height),
      };
      const newLayer: Layer = {
        id,
        name: layerName,
        type: 'paint',
        assetId,
        visible: true,
        locked: false,
        alphaLock: false,
        opacity: 1,
        parentId: null,
        width: comp.width,
        height: comp.height,
        transform: {
          x: Math.round(comp.width / 2),
          y: Math.round(comp.height / 2),
          scaleX: 1,
          scaleY: 1,
          rotation: 0,
          anchorX: Math.round(comp.width / 2),
          anchorY: Math.round(comp.height / 2),
        },
      };

      const compId = comp.id;
      const updatedProject: Project = {
        ...proj,
        updatedAt: Date.now(),
        assets: { ...proj.assets, [assetId]: newAsset },
        compositions: {
          ...proj.compositions,
          [compId]: { ...comp, layers: [...comp.layers, newLayer] },
        },
      };

      set({
        activeProject: updatedProject,
        selectedLayerId: id,
        undoStack: snap ? [...s.undoStack.slice(-(MAX_HISTORY - 1)), snap] : s.undoStack,
        redoStack: [],
      });
      scheduleAutoSave();
      return newLayer;
    },

    addImageLayer: async (file) => {
      const s = get();
      const proj = s.activeProject;
      const comp = s.getActiveComposition();
      if (!proj || !comp) return;

      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Failed to read image file.'));
        reader.readAsDataURL(file);
      });

      const dims = await new Promise<{ width: number; height: number }>((resolve) => {
        const img = new Image();
        img.onload = () => {
          const maxDim = 2048;
          let w = img.naturalWidth || 512;
          let h = img.naturalHeight || 512;
          if (w > maxDim || h > maxDim) {
            const scale = maxDim / Math.max(w, h);
            w = Math.round(w * scale);
            h = Math.round(h * scale);
          }
          resolve({ width: w, height: h });
        };
        img.onerror = () => resolve({ width: 512, height: 512 });
        img.src = dataUrl;
      });

      const snap = makeSnapshot('Import Image');
      const id = makeId('layer');
      const assetId = makeId('asset');
      const cleanName = file.name.replace(/\.[^/.]+$/, '') || 'Image Layer';

      const fitScale = Math.min(
        (comp.width * 0.75) / dims.width,
        (comp.height * 0.75) / dims.height,
        1
      );

      const newAsset: RasterAsset = {
        id: assetId,
        name: cleanName,
        width: dims.width,
        height: dims.height,
        dataUrl,
      };

      const newLayer: Layer = {
        id,
        name: cleanName,
        type: 'image',
        assetId,
        visible: true,
        locked: false,
        alphaLock: false,
        opacity: 1,
        parentId: null,
        width: dims.width,
        height: dims.height,
        transform: {
          x: Math.round(comp.width / 2),
          y: Math.round(comp.height / 2),
          scaleX: roundTo(fitScale, 3),
          scaleY: roundTo(fitScale, 3),
          rotation: 0,
          anchorX: Math.round(dims.width / 2),
          anchorY: Math.round(dims.height / 2),
        },
      };

      const latest = get();
      if (!latest.activeProject) return;
      const latestComp = latest.activeProject.compositions[comp.id];
      if (!latestComp) return;

      const updatedProject: Project = {
        ...latest.activeProject,
        updatedAt: Date.now(),
        assets: { ...latest.activeProject.assets, [assetId]: newAsset },
        compositions: {
          ...latest.activeProject.compositions,
          [comp.id]: { ...latestComp, layers: [...latestComp.layers, newLayer] },
        },
      };

      set({
        activeProject: updatedProject,
        selectedLayerId: id,
        undoStack: snap ? [...latest.undoStack.slice(-(MAX_HISTORY - 1)), snap] : latest.undoStack,
        redoStack: [],
      });
      scheduleAutoSave();
    },

    addGroupLayer: () => {
      const s = get();
      const proj = s.activeProject;
      const comp = s.getActiveComposition();
      if (!proj || !comp) return;

      const snap = makeSnapshot('Add Nested Group');
      const groupId = makeId('layer');
      const nestedCompId = makeId('comp');
      const childShapeId = makeId('layer');
      const groupW = Math.round(comp.width * 0.45);
      const groupH = Math.round(comp.height * 0.45);
      const groupName = `Group ${comp.layers.filter((l) => l.type === 'group').length + 1}`;

      const nestedComp: Composition = {
        id: nestedCompId,
        name: groupName,
        width: groupW,
        height: groupH,
        layers: [
          {
            id: childShapeId,
            name: 'Group Accent',
            type: 'shape',
            shapeKind: 'star',
            fillColor: '#FBBF24',
            strokeColor: '#F8FAFC',
            strokeWidth: 0,
            visible: true,
            locked: false,
            alphaLock: false,
            opacity: 1,
            parentId: null,
            width: Math.round(Math.min(groupW, groupH) * 0.42),
            height: Math.round(Math.min(groupW, groupH) * 0.42),
            transform: {
              x: Math.round(groupW / 2),
              y: Math.round(groupH / 2),
              scaleX: 1,
              scaleY: 1,
              rotation: 0,
              anchorX: Math.round((Math.min(groupW, groupH) * 0.42) / 2),
              anchorY: Math.round((Math.min(groupW, groupH) * 0.42) / 2),
            },
          },
        ],
      };

      const groupLayer: Layer = {
        id: groupId,
        name: groupName,
        type: 'group',
        compositionId: nestedCompId,
        expanded: true,
        visible: true,
        locked: false,
        alphaLock: false,
        opacity: 1,
        parentId: null,
        width: groupW,
        height: groupH,
        transform: {
          x: Math.round(comp.width / 2),
          y: Math.round(comp.height / 2),
          scaleX: 1,
          scaleY: 1,
          rotation: 0,
          anchorX: Math.round(groupW / 2),
          anchorY: Math.round(groupH / 2),
        },
      };

      const updatedProject: Project = {
        ...proj,
        updatedAt: Date.now(),
        compositions: {
          ...proj.compositions,
          [nestedCompId]: nestedComp,
          [comp.id]: { ...comp, layers: [...comp.layers, groupLayer] },
        },
      };

      set({
        activeProject: updatedProject,
        selectedLayerId: groupId,
        undoStack: snap ? [...s.undoStack.slice(-(MAX_HISTORY - 1)), snap] : s.undoStack,
        redoStack: [],
      });
      scheduleAutoSave();
    },

    duplicateLayer: (layerId) => {
      const s = get();
      const proj = s.activeProject;
      const comp = s.getActiveComposition();
      if (!proj || !comp) return;
      const idx = comp.layers.findIndex((l) => l.id === layerId);
      if (idx === -1) return;

      const orig = comp.layers[idx];
      const snap = makeSnapshot('Duplicate Layer');
      const newId = makeId('layer');
      const nextAssets = { ...proj.assets };
      const nextComps = { ...proj.compositions };

      let newAssetId = orig.assetId;
      if (orig.assetId && proj.assets[orig.assetId]) {
        newAssetId = makeId('asset');
        nextAssets[newAssetId] = {
          ...proj.assets[orig.assetId],
          id: newAssetId,
          name: `${orig.name} Copy`,
        };
      }

      let newCompId = orig.compositionId;
      if (orig.type === 'group' && orig.compositionId && proj.compositions[orig.compositionId]) {
        newCompId = makeId('comp');
        const clonedNested = structuredClone(proj.compositions[orig.compositionId]);
        clonedNested.id = newCompId;
        clonedNested.name = `${orig.name} Copy`;
        nextComps[newCompId] = clonedNested;
      }

      // Sequence clips get their own drawing copies so the duplicate can be edited independently
      const clonedClips = orig.clips?.map((clip) => {
        const src = proj.assets[clip.assetId];
        if (!src) return { ...clip, id: makeId('clip') };
        const copyId = makeId('asset');
        nextAssets[copyId] = { ...src, id: copyId };
        return { ...clip, id: makeId('clip'), assetId: copyId };
      });

      const clone: Layer = {
        ...structuredClone(orig),
        id: newId,
        name: `${orig.name} Copy`,
        assetId: newAssetId,
        clips: clonedClips,
        compositionId: newCompId,
        transform: {
          ...orig.transform,
          x: roundTo(orig.transform.x + 28, 2),
          y: roundTo(orig.transform.y + 28, 2),
        },
      };

      const nextLayers = [...comp.layers];
      nextLayers.splice(idx + 1, 0, clone);
      nextComps[comp.id] = { ...comp, layers: nextLayers };

      set({
        activeProject: {
          ...proj,
          updatedAt: Date.now(),
          assets: nextAssets,
          compositions: nextComps,
        },
        selectedLayerId: newId,
        undoStack: snap ? [...s.undoStack.slice(-(MAX_HISTORY - 1)), snap] : s.undoStack,
        redoStack: [],
      });
      scheduleAutoSave();
    },

    deleteLayer: (layerId) => {
      mutateActiveComposition(
        (comp) => {
          const target = comp.layers.find((l) => l.id === layerId);
          if (!target) return comp;
          const updatedLayers = comp.layers
            .filter((l) => l.id !== layerId)
            .map((l) => {
              if (l.parentId === layerId) {
                return {
                  ...l,
                  parentId: null,
                  transform: reparentLayerTransform(l, null, comp.layers),
                };
              }
              return l;
            });
          return { ...comp, layers: updatedLayers };
        },
        {
          recordHistory: true,
          label: 'Delete Layer',
          nextSelectedLayerId:
            get().selectedLayerId === layerId ? null : get().selectedLayerId,
        }
      );
    },

    reorderLayer: (fromIndex, toIndex) => {
      mutateActiveComposition(
        (comp) => {
          if (
            fromIndex < 0 ||
            toIndex < 0 ||
            fromIndex >= comp.layers.length ||
            toIndex >= comp.layers.length ||
            fromIndex === toIndex
          ) {
            return comp;
          }
          const layers = [...comp.layers];
          const [moved] = layers.splice(fromIndex, 1);
          layers.splice(toIndex, 0, moved);
          return { ...comp, layers };
        },
        { recordHistory: true, label: 'Reorder Layers' }
      );
    },

    moveLayerOrder: (layerId, direction) => {
      const comp = get().getActiveComposition();
      if (!comp) return;
      const idx = comp.layers.findIndex((l) => l.id === layerId);
      if (idx === -1) return;
      const targetIdx = direction === 'up' ? idx + 1 : idx - 1;
      if (targetIdx < 0 || targetIdx >= comp.layers.length) return;
      get().reorderLayer(idx, targetIdx);
    },

    updateLayer: (layerId, patch, recordHistory = false, historyLabel = 'Update Layer') => {
      const { currentFrame, autoKeyframe } = useTimelineStore.getState();
      mutateActiveComposition(
        (comp) => ({
          ...comp,
          layers: comp.layers.map((l) => {
            if (l.id !== layerId) return l;
            let nextKeyframes = l.keyframes;
            if (
              patch.opacity !== undefined &&
              (autoKeyframe || (l.keyframes?.opacity && l.keyframes.opacity.length > 0))
            ) {
              nextKeyframes = {
                ...l.keyframes,
                opacity: upsertKeyframeInTrack(l.keyframes?.opacity, currentFrame, patch.opacity),
              };
            }
            return { ...l, ...patch, keyframes: nextKeyframes };
          }),
        }),
        { recordHistory, label: historyLabel }
      );
    },

    updateTextStyle: (layerId, patch, recordHistory = true) => {
      mutateActiveComposition(
        (comp) => ({
          ...comp,
          layers: comp.layers.map((l) => {
            if (l.id !== layerId || l.type !== 'text') return l;
            const currentStyle = l.textStyle ?? { ...DEFAULT_TEXT_STYLE };
            const nextStyle: TextStyle = { ...currentStyle, ...patch };
            return { ...l, textStyle: nextStyle };
          }),
        }),
        { recordHistory, label: 'Edit Text Style' }
      );
    },

    updateLayerTransform: (
      layerId,
      patch,
      recordHistory = false,
      historyLabel = 'Transform Layer'
    ) => {
      const { currentFrame, autoKeyframe } = useTimelineStore.getState();
      mutateActiveComposition(
        (comp) => ({
          ...comp,
          layers: comp.layers.map((l) => {
            if (l.id !== layerId) return l;
            const nextTransform = { ...l.transform, ...patch };
            let nextKeyframes = l.keyframes;

            const props = Object.keys(patch) as Array<keyof LayerTransform>;
            for (const prop of props) {
              const val = patch[prop];
              if (val === undefined) continue;
              // skew values are stored as optional fields but animate like any other number
              const hasTrack = Boolean(l.keyframes?.[prop] && l.keyframes[prop]!.length > 0);
              if (autoKeyframe || hasTrack) {
                nextKeyframes = {
                  ...(nextKeyframes ?? {}),
                  [prop]: upsertKeyframeInTrack(nextKeyframes?.[prop], currentFrame, val),
                };
              }
            }

            return { ...l, transform: nextTransform, keyframes: nextKeyframes };
          }),
        }),
        { recordHistory, label: historyLabel }
      );
    },

    repositionLayerAnchor: (layerId, newAnchorX, newAnchorY, recordHistory = false) => {
      const { currentFrame, autoKeyframe } = useTimelineStore.getState();
      mutateActiveComposition(
        (comp) => ({
          ...comp,
          layers: comp.layers.map((l) => {
            if (l.id !== layerId) return l;
            const nextT = repositionAnchorPreservingVisual(
              l.transform,
              newAnchorX,
              newAnchorY
            );
            let nextKeyframes = l.keyframes;
            const syncProps: Array<'x' | 'y' | 'anchorX' | 'anchorY'> = ['x', 'y', 'anchorX', 'anchorY'];
            for (const p of syncProps) {
              if (autoKeyframe || (l.keyframes?.[p] && l.keyframes[p]!.length > 0)) {
                nextKeyframes = {
                  ...(nextKeyframes ?? {}),
                  [p]: upsertKeyframeInTrack(nextKeyframes?.[p], currentFrame, nextT[p]),
                };
              }
            }
            return { ...l, transform: nextT, keyframes: nextKeyframes };
          }),
        }),
        { recordHistory, label: 'Move Anchor Point' }
      );
    },

    nudgeSelectedLayer: (dx, dy) => {
      const s = get();
      const proj = s.activeProject;
      const comp = s.getActiveComposition();
      if (!proj || !comp || !s.selectedLayerId) return;
      const layer = comp.layers.find((l) => l.id === s.selectedLayerId);
      if (!layer || layer.locked) return;

      const { currentFrame } = useTimelineStore.getState();
      const evaluated = evaluateLayerAtFrame(layer, currentFrame, proj.fps);
      const localDelta = compositionDeltaToParentDelta(
        { x: dx, y: dy },
        layer,
        comp.layers
      );
      s.updateLayerTransform(
        layer.id,
        {
          x: roundTo(evaluated.transform.x + localDelta.x, 2),
          y: roundTo(evaluated.transform.y + localDelta.y, 2),
        },
        true,
        'Nudge Layer'
      );
    },

    setLayerParent: (childId, parentId) => {
      const comp = get().getActiveComposition();
      if (!comp) return;
      const child = comp.layers.find((l) => l.id === childId);
      if (!child) return;
      if (child.parentId === parentId) return;

      if (wouldCreateCycle(childId, parentId, comp.layers)) {
        set({ notice: t('Cannot link a layer to itself or one of its own children.') });
        return;
      }

      const nextTransform = reparentLayerTransform(child, parentId, comp.layers);
      mutateActiveComposition(
        (c) => ({
          ...c,
          layers: c.layers.map((l) =>
            l.id === childId
              ? { ...l, parentId, transform: nextTransform }
              : l
          ),
        }),
        { recordHistory: true, label: parentId ? 'Link Parent' : 'Unlink Parent' }
      );
    },

    toggleLayerMarkerAtFrame: (layerId, frame) => {
      mutateActiveComposition(
        (comp) => ({
          ...comp,
          layers: comp.layers.map((l) => {
            if (l.id !== layerId) return l;
            const existing = l.markers ?? [];
            const has = existing.includes(frame);
            const next = has
              ? existing.filter((f) => f !== frame)
              : [...existing, frame].sort((a, b) => a - b);
            return { ...l, markers: next };
          }),
        }),
        { recordHistory: true, label: 'Toggle Marker' }
      );
    },

    setKeyframe: (layerId, property, frame, value, easing, recordHistory = true) => {
      mutateActiveComposition(
        (comp) => ({
          ...comp,
          layers: comp.layers.map((l) => {
            if (l.id !== layerId) return l;
            const nextKeyframes: LayerKeyframes = {
              ...(l.keyframes ?? {}),
              [property]: upsertKeyframeInTrack(l.keyframes?.[property], frame, value, easing),
            };
            return { ...l, keyframes: nextKeyframes };
          }),
        }),
        { recordHistory, label: `Set ${property} Keyframe` }
      );
    },

    toggleKeyframeAtFrame: (layerId, property, frame) => {
      const proj = get().activeProject;
      const comp = get().getActiveComposition();
      if (!proj || !comp) return;
      const layer = comp.layers.find((l) => l.id === layerId);
      if (!layer) return;

      const f = Math.max(0, Math.round(frame));
      const track = layer.keyframes?.[property] ?? [];
      const existing = track.find((k) => k.frame === f);
      if (existing) {
        get().deleteKeyframe(layerId, property, existing.id);
      } else {
        const evalLayer = evaluateLayerAtFrame(layer, f, proj.fps);
        const val = property === 'opacity' ? evalLayer.opacity : evalLayer.transform[property] ?? 0;
        get().setKeyframe(layerId, property, f, val, DEFAULT_EASING_CURVE, true);
      }
    },

    keyframeAllAtFrame: (layerId, frame) => {
      const proj = get().activeProject;
      const comp = get().getActiveComposition();
      if (!proj || !comp) return;
      const layer = comp.layers.find((l) => l.id === layerId);
      if (!layer) return;
      const f = Math.max(0, Math.round(frame));
      const props: AnimatableProperty[] = ['x', 'y', 'scaleX', 'scaleY', 'rotation', 'opacity'];
      if (layer.transform.skewX !== undefined || layer.keyframes?.skewX?.length) props.push('skewX');
      if (layer.transform.skewY !== undefined || layer.keyframes?.skewY?.length) props.push('skewY');
      const allKeyed = props.every((p) => layer.keyframes?.[p]?.some((k) => k.frame === f));
      const evaluated = evaluateLayerAtFrame(layer, f, proj.fps);

      mutateActiveComposition(
        (c) => ({
          ...c,
          layers: c.layers.map((l) => {
            if (l.id !== layerId) return l;
            const next: LayerKeyframes = { ...(l.keyframes ?? {}) };
            for (const p of props) {
              if (allKeyed) {
                const remaining = (next[p] ?? []).filter((k) => k.frame !== f);
                if (remaining.length > 0) next[p] = remaining;
                else delete next[p];
              } else if (!next[p]?.some((k) => k.frame === f)) {
                const val = p === 'opacity' ? evaluated.opacity : evaluated.transform[p] ?? 0;
                next[p] = upsertKeyframeInTrack(next[p], f, val);
              }
            }
            return { ...l, keyframes: Object.keys(next).length > 0 ? next : undefined };
          }),
        }),
        { recordHistory: true, label: allKeyed ? 'Remove Keyframes' : 'Add Keyframes' }
      );
    },

    setPropertyLoopMode: (layerId, property, mode) => {
      mutateActiveComposition(
        (c) => ({
          ...c,
          layers: c.layers.map((l) => {
            if (l.id !== layerId) return l;
            const next = { ...(l.loopModes ?? {}) };
            if (mode === 'none') delete next[property];
            else next[property] = mode;
            return { ...l, loopModes: Object.keys(next).length > 0 ? next : undefined };
          }),
        }),
        { recordHistory: true, label: 'Set Loop Mode' }
      );
    },

    liftLassoSelection: (layerId, polygon) => {
      const s = get();
      const proj = s.activeProject;
      const comp = s.getActiveComposition();
      if (!proj || !comp || polygon.length < 3) return;
      const index = comp.layers.findIndex((l) => l.id === layerId);
      const layer = comp.layers[index];
      const activeAsset = layer ? getActiveAssetId(layer, useTimelineStore.getState().currentFrame) : undefined;
      if (!layer || !activeAsset || !proj.assets[activeAsset]) return;

      const result = rasterCache.extractPolygon(activeAsset, polygon);
      if (!result) {
        set({ notice: t('Nothing to lift inside that lasso.') });
        return;
      }

      const snap = makeSnapshot('Lasso Selection');
      const newAssetId = makeId('asset');
      const newLayerId = makeId('layer');
      const sourceAsset = proj.assets[activeAsset];
      const lifted: Layer = {
        ...structuredClone(layer),
        id: newLayerId,
        name: `${layer.name} · Selection`,
        type: 'paint',
        assetId: newAssetId,
        clips: undefined,
        clipToBelow: false,
      };
      const layers = [...comp.layers];
      layers.splice(index + 1, 0, lifted);

      set({
        activeProject: {
          ...proj,
          updatedAt: Date.now(),
          assets: {
            ...proj.assets,
            [activeAsset]: { ...sourceAsset, dataUrl: result.remainingDataUrl },
            [newAssetId]: {
              id: newAssetId,
              name: lifted.name,
              width: sourceAsset.width,
              height: sourceAsset.height,
              dataUrl: result.liftedDataUrl,
            },
          },
          compositions: { ...proj.compositions, [comp.id]: { ...comp, layers } },
        },
        selectedLayerId: newLayerId,
        undoStack: snap ? [...s.undoStack.slice(-(MAX_HISTORY - 1)), snap] : s.undoStack,
        redoStack: [],
        notice: t('Selection lifted to a new layer — drag to transform.'),
      });
      scheduleAutoSave();
    },

    deleteKeyframe: (layerId, property, keyframeId) => {
      const tl = useTimelineStore.getState();
      if (tl.selectedKeyframe?.keyframeId === keyframeId) {
        tl.setSelectedKeyframe(null);
        tl.closeGraphEditor();
      }
      mutateActiveComposition(
        (comp) => ({
          ...comp,
          layers: comp.layers.map((l) => {
            if (l.id !== layerId || !l.keyframes?.[property]) return l;
            const filtered = l.keyframes[property]!.filter((k) => k.id !== keyframeId);
            const nextKeyframes: LayerKeyframes = { ...l.keyframes };
            if (filtered.length === 0) {
              delete nextKeyframes[property];
            } else {
              nextKeyframes[property] = filtered;
            }
            return { ...l, keyframes: nextKeyframes };
          }),
        }),
        { recordHistory: true, label: 'Delete Keyframe' }
      );
    },

    moveKeyframeFrame: (layerId, property, keyframeId, newFrame, recordHistory = false) => {
      const proj = get().activeProject;
      const maxFrame = proj ? Math.max(0, proj.durationFrames - 1) : 119;
      const { magneticSnap } = useTimelineStore.getState();
      const targetFrame = magneticSnap
        ? snapFrameToBeat(newFrame, proj?.beatMarkers, 3).frame
        : Math.round(newFrame);
      const clamped = Math.max(0, Math.min(maxFrame, targetFrame));

      mutateActiveComposition(
        (comp) => ({
          ...comp,
          layers: comp.layers.map((l) => {
            if (l.id !== layerId || !l.keyframes?.[property]) return l;
            const track = l.keyframes[property]!;
            // Avoid landing on another keyframe's exact frame
            const occupied = track.some((k) => k.id !== keyframeId && k.frame === clamped);
            if (occupied) return l;
            const updated = sortKeyframes(
              track.map((k) => (k.id === keyframeId ? { ...k, frame: clamped } : k))
            );
            return {
              ...l,
              keyframes: {
                ...l.keyframes,
                [property]: updated,
              },
            };
          }),
        }),
        { recordHistory, label: 'Retime Keyframe' }
      );
    },

    updateKeyframeEasing: (layerId, property, keyframeId, curve, recordHistory = true) => {
      mutateActiveComposition(
        (comp) => ({
          ...comp,
          layers: comp.layers.map((l) => {
            if (l.id !== layerId || !l.keyframes?.[property]) return l;
            const updated = l.keyframes[property]!.map((k) =>
              k.id === keyframeId ? { ...k, easing: structuredClone(curve) } : k
            );
            return {
              ...l,
              keyframes: {
                ...l.keyframes,
                [property]: updated,
              },
            };
          }),
        }),
        { recordHistory, label: 'Update Easing Curve' }
      );
    },

    addMotionModifier: (layerId, type) => {
      const id = makeId('mod');
      let modifier: MotionModifier;
      if (type === 'swing') {
        modifier = {
          id,
          type: 'swing',
          enabled: true,
          frequency: 0.8,
          minAngle: -15,
          maxAngle: 15,
          phase: 0,
        };
      } else if (type === 'oscillate') {
        modifier = {
          id,
          type: 'oscillate',
          enabled: true,
          axis: 'y',
          frequency: 0.7,
          amplitude: 20,
          phase: 0,
        };
      } else {
        modifier = {
          id,
          type: 'wiggle',
          enabled: true,
          frequency: 4,
          posAmplitude: 10,
          rotAmplitude: 4,
          seed: Math.floor(Math.random() * 1000) + 1,
        };
      }

      mutateActiveComposition(
        (comp) => ({
          ...comp,
          layers: comp.layers.map((l) =>
            l.id === layerId
              ? { ...l, modifiers: [...(l.modifiers ?? []), modifier] }
              : l
          ),
        }),
        { recordHistory: true, label: `Add ${type} Modifier` }
      );
    },

    updateMotionModifier: (layerId, modifierId, patch, recordHistory = false) => {
      mutateActiveComposition(
        (comp) => ({
          ...comp,
          layers: comp.layers.map((l) => {
            if (l.id !== layerId || !l.modifiers) return l;
            return {
              ...l,
              modifiers: l.modifiers.map((m) =>
                m.id === modifierId ? ({ ...m, ...patch } as MotionModifier) : m
              ),
            };
          }),
        }),
        { recordHistory, label: 'Update Motion Modifier' }
      );
    },

    removeMotionModifier: (layerId, modifierId) => {
      mutateActiveComposition(
        (comp) => ({
          ...comp,
          layers: comp.layers.map((l) => {
            if (l.id !== layerId || !l.modifiers) return l;
            return {
              ...l,
              modifiers: l.modifiers.filter((m) => m.id !== modifierId),
            };
          }),
        }),
        { recordHistory: true, label: 'Remove Motion Modifier' }
      );
    },

    addShaderEffect: (layerId, type) => {
      const fx = createDefaultShaderEffect(type, makeId('fx'));
      mutateActiveComposition(
        (comp) => ({
          ...comp,
          layers: comp.layers.map((l) =>
            l.id === layerId ? { ...l, effects: [...(l.effects ?? []), fx] } : l
          ),
        }),
        { recordHistory: true, label: `Add ${type} Shader` }
      );
    },

    updateShaderEffect: (layerId, effectId, patch, recordHistory = false) => {
      mutateActiveComposition(
        (comp) => ({
          ...comp,
          layers: comp.layers.map((l) => {
            if (l.id !== layerId || !l.effects) return l;
            return {
              ...l,
              effects: l.effects.map((fx) =>
                fx.id === effectId ? { ...fx, ...patch } : fx
              ),
            };
          }),
        }),
        { recordHistory, label: 'Update Shader Effect' }
      );
    },

    updateShaderEffectParam: (layerId, effectId, paramKey, value, recordHistory = false) => {
      const { currentFrame, autoKeyframe } = useTimelineStore.getState();
      mutateActiveComposition(
        (comp) => ({
          ...comp,
          layers: comp.layers.map((l) => {
            if (l.id !== layerId || !l.effects) return l;
            return {
              ...l,
              effects: l.effects.map((fx) => {
                if (fx.id !== effectId) return fx;
                const nextParams = { ...fx.params, [paramKey]: value };
                const hasTrack = Boolean(fx.keyframes?.[paramKey] && fx.keyframes[paramKey].length > 0);
                let nextKeyframes = fx.keyframes;
                if (autoKeyframe || hasTrack) {
                  nextKeyframes = {
                    ...(fx.keyframes ?? {}),
                    [paramKey]: upsertKeyframeInTrack(fx.keyframes?.[paramKey], currentFrame, value),
                  };
                }
                return { ...fx, params: nextParams, keyframes: nextKeyframes };
              }),
            };
          }),
        }),
        { recordHistory, label: `Adjust ${paramKey}` }
      );
    },

    removeShaderEffect: (layerId, effectId) => {
      const tl = useTimelineStore.getState();
      if (tl.selectedKeyframe?.effectId === effectId) {
        tl.setSelectedKeyframe(null);
        tl.closeGraphEditor();
      }
      mutateActiveComposition(
        (comp) => ({
          ...comp,
          layers: comp.layers.map((l) => {
            if (l.id !== layerId || !l.effects) return l;
            return {
              ...l,
              effects: l.effects.filter((fx) => fx.id !== effectId),
            };
          }),
        }),
        { recordHistory: true, label: 'Remove Shader Effect' }
      );
    },

    toggleShaderEffectKeyframe: (layerId, effectId, paramKey, frame) => {
      const comp = get().getActiveComposition();
      if (!comp) return;
      const layer = comp.layers.find((l) => l.id === layerId);
      const fx = layer?.effects?.find((e) => e.id === effectId);
      if (!layer || !fx) return;

      const f = Math.max(0, Math.round(frame));
      const track = fx.keyframes?.[paramKey] ?? [];
      const existing = track.find((k) => k.frame === f);
      if (existing) {
        get().deleteShaderEffectKeyframe(layerId, effectId, paramKey, existing.id);
        return;
      }

      const evaluated = evaluateShaderEffectAtFrame(fx, f);
      const val = evaluated[paramKey] ?? fx.params[paramKey] ?? 0;

      mutateActiveComposition(
        (c) => ({
          ...c,
          layers: c.layers.map((l) => {
            if (l.id !== layerId || !l.effects) return l;
            return {
              ...l,
              effects: l.effects.map((e) => {
                if (e.id !== effectId) return e;
                return {
                  ...e,
                  keyframes: {
                    ...(e.keyframes ?? {}),
                    [paramKey]: upsertKeyframeInTrack(e.keyframes?.[paramKey], f, val),
                  },
                };
              }),
            };
          }),
        }),
        { recordHistory: true, label: `Keyframe ${paramKey}` }
      );
    },

    deleteShaderEffectKeyframe: (layerId, effectId, paramKey, keyframeId) => {
      const tl = useTimelineStore.getState();
      if (tl.selectedKeyframe?.keyframeId === keyframeId) {
        tl.setSelectedKeyframe(null);
        tl.closeGraphEditor();
      }
      mutateActiveComposition(
        (comp) => ({
          ...comp,
          layers: comp.layers.map((l) => {
            if (l.id !== layerId || !l.effects) return l;
            return {
              ...l,
              effects: l.effects.map((e) => {
                if (e.id !== effectId || !e.keyframes?.[paramKey]) return e;
                const filtered = e.keyframes[paramKey].filter((k) => k.id !== keyframeId);
                const nextKf = { ...e.keyframes };
                if (filtered.length === 0) {
                  delete nextKf[paramKey];
                } else {
                  nextKf[paramKey] = filtered;
                }
                return {
                  ...e,
                  keyframes: Object.keys(nextKf).length > 0 ? nextKf : undefined,
                };
              }),
            };
          }),
        }),
        { recordHistory: true, label: 'Delete Shader Keyframe' }
      );
    },

    moveShaderEffectKeyframe: (
      layerId,
      effectId,
      paramKey,
      keyframeId,
      newFrame,
      recordHistory = false
    ) => {
      const proj = get().activeProject;
      const maxFrame = proj ? Math.max(0, proj.durationFrames - 1) : 119;
      const { magneticSnap } = useTimelineStore.getState();
      const targetFrame = magneticSnap
        ? snapFrameToBeat(newFrame, proj?.beatMarkers, 3).frame
        : Math.round(newFrame);
      const clamped = Math.max(0, Math.min(maxFrame, targetFrame));

      mutateActiveComposition(
        (comp) => ({
          ...comp,
          layers: comp.layers.map((l) => {
            if (l.id !== layerId || !l.effects) return l;
            return {
              ...l,
              effects: l.effects.map((e) => {
                if (e.id !== effectId || !e.keyframes?.[paramKey]) return e;
                const track = e.keyframes[paramKey];
                const occupied = track.some((k) => k.id !== keyframeId && k.frame === clamped);
                if (occupied) return e;
                return {
                  ...e,
                  keyframes: {
                    ...e.keyframes,
                    [paramKey]: sortKeyframes(
                      track.map((k) => (k.id === keyframeId ? { ...k, frame: clamped } : k))
                    ),
                  },
                };
              }),
            };
          }),
        }),
        { recordHistory, label: 'Retime Shader Keyframe' }
      );
    },

    updateShaderEffectKeyframeEasing: (
      layerId,
      effectId,
      paramKey,
      keyframeId,
      curve,
      recordHistory = true
    ) => {
      mutateActiveComposition(
        (comp) => ({
          ...comp,
          layers: comp.layers.map((l) => {
            if (l.id !== layerId || !l.effects) return l;
            return {
              ...l,
              effects: l.effects.map((e) => {
                if (e.id !== effectId || !e.keyframes?.[paramKey]) return e;
                return {
                  ...e,
                  keyframes: {
                    ...e.keyframes,
                    [paramKey]: e.keyframes[paramKey].map((k) =>
                      k.id === keyframeId ? { ...k, easing: structuredClone(curve) } : k
                    ),
                  },
                };
              }),
            };
          }),
        }),
        { recordHistory, label: 'Update Shader Easing' }
      );
    },

    addAudioSource: (source, options) => {
      const s = get();
      const proj = s.activeProject;
      if (!proj) return;
      const snap = makeSnapshot('Add Audio');
      const clips = proj.audioClips ?? [];
      const fps = proj.fps;
      const startFrame = Math.max(0, Math.round(options?.startFrame ?? useTimelineStore.getState().currentFrame));
      const endFrame = startFrame + source.durationSec * fps;
      // First lane with no overlap at the drop position, else a new lane
      let track = options?.track;
      if (track === undefined) {
        const lanes = Math.max(0, ...clips.map((c) => c.track + 1));
        track = lanes;
        for (let lane = 0; lane < lanes; lane++) {
          const overlaps = clips.some(
            (c) =>
              c.track === lane &&
              c.startFrame < endFrame &&
              c.startFrame + c.durationSec * fps > startFrame
          );
          if (!overlaps) {
            track = lane;
            break;
          }
        }
      }
      const clip: AudioClip = {
        id: makeId('aclip'),
        name: source.name,
        sourceId: source.id,
        track,
        startFrame,
        sourceInSec: 0,
        durationSec: source.durationSec,
        volume: 1,
        muted: false,
        solo: false,
        fadeInSec: 0,
        fadeOutSec: 0,
      };
      set({
        activeProject: {
          ...proj,
          audioSources: { ...(proj.audioSources ?? {}), [source.id]: source },
          audioClips: [...clips, clip],
          updatedAt: Date.now(),
        },
        undoStack: snap ? [...s.undoStack.slice(-(MAX_HISTORY - 1)), snap] : s.undoStack,
        redoStack: [],
        notice: t('Added "{name}" ({sec}s) to audio track {n}.', { name: source.name, sec: source.durationSec.toFixed(1), n: track + 1 }),
      });
      scheduleAutoSave();
    },

    updateAudioClip: (clipId, patch, recordHistory = false) => {
      const s = get();
      const proj = s.activeProject;
      if (!proj?.audioClips) return;
      const snap = recordHistory ? makeSnapshot('Edit Audio Clip') : null;
      set({
        activeProject: {
          ...proj,
          audioClips: proj.audioClips.map((c) => (c.id === clipId ? { ...c, ...patch } : c)),
          updatedAt: Date.now(),
        },
        ...(snap
          ? { undoStack: [...s.undoStack.slice(-(MAX_HISTORY - 1)), snap], redoStack: [] }
          : {}),
      });
      scheduleAutoSave();
    },

    removeAudioClip: (clipId) => {
      const s = get();
      const proj = s.activeProject;
      if (!proj?.audioClips) return;
      const snap = makeSnapshot('Delete Audio Clip');
      set({
        activeProject: {
          ...proj,
          audioClips: proj.audioClips.filter((c) => c.id !== clipId),
          updatedAt: Date.now(),
        },
        undoStack: snap ? [...s.undoStack.slice(-(MAX_HISTORY - 1)), snap] : s.undoStack,
        redoStack: [],
      });
      scheduleAutoSave();
    },

    splitAudioClip: (clipId, frame) => {
      const s = get();
      const proj = s.activeProject;
      const clip = proj?.audioClips?.find((c) => c.id === clipId);
      if (!proj || !clip) return;
      const parts = splitAudioClipAt(clip, frame, proj.fps, makeId('aclip'));
      if (!parts) {
        set({ notice: t('Move the playhead inside the clip to split it.') });
        return;
      }
      const snap = makeSnapshot('Split Audio Clip');
      set({
        activeProject: {
          ...proj,
          audioClips: proj.audioClips!.flatMap((c) => (c.id === clipId ? parts : [c])),
          updatedAt: Date.now(),
        },
        undoStack: snap ? [...s.undoStack.slice(-(MAX_HISTORY - 1)), snap] : s.undoStack,
        redoStack: [],
      });
      scheduleAutoSave();
    },

    replaceAudioClipSource: (clipId, source, label) => {
      const s = get();
      const proj = s.activeProject;
      if (!proj?.audioClips) return;
      const snap = makeSnapshot(label);
      set({
        activeProject: {
          ...proj,
          audioSources: { ...(proj.audioSources ?? {}), [source.id]: source },
          audioClips: proj.audioClips.map((c) =>
            c.id === clipId
              ? {
                  ...c,
                  sourceId: source.id,
                  name: source.name,
                  durationSec: Math.min(c.durationSec, Math.max(0.01, source.durationSec - c.sourceInSec)),
                }
              : c
          ),
          updatedAt: Date.now(),
        },
        undoStack: snap ? [...s.undoStack.slice(-(MAX_HISTORY - 1)), snap] : s.undoStack,
        redoStack: [],
      });
      scheduleAutoSave();
    },

    addImageClips: async (files, layerId) => {
      const s0 = get();
      const proj0 = s0.activeProject;
      const comp0 = s0.getActiveComposition();
      if (!proj0 || !comp0 || files.length === 0) return;
      const target = layerId ? comp0.layers.find((l) => l.id === layerId) ?? null : null;
      const boxW = target ? target.width : Math.round(Math.min(comp0.width, comp0.height) * 0.6);
      const boxH = target ? target.height : boxW;

      // Render each image "contain"-fitted into the layer box so all clips share one frame.
      const rendered = await Promise.all(
        files.map(
          (file) =>
            new Promise<{ name: string; dataUrl: string } | null>((resolve) => {
              const url = URL.createObjectURL(file);
              const img = new Image();
              img.onload = () => {
                const c = document.createElement('canvas');
                c.width = boxW;
                c.height = boxH;
                const ctx = c.getContext('2d');
                if (!ctx) {
                  URL.revokeObjectURL(url);
                  resolve(null);
                  return;
                }
                const scale = Math.min(boxW / img.naturalWidth, boxH / img.naturalHeight);
                const w = img.naturalWidth * scale;
                const h = img.naturalHeight * scale;
                ctx.drawImage(img, (boxW - w) / 2, (boxH - h) / 2, w, h);
                URL.revokeObjectURL(url);
                resolve({ name: file.name.replace(/\.[^/.]+$/, '') || 'Image', dataUrl: c.toDataURL('image/png') });
              };
              img.onerror = () => {
                URL.revokeObjectURL(url);
                resolve(null);
              };
              img.src = url;
            })
        )
      );
      const images = rendered.filter((r): r is { name: string; dataUrl: string } => r !== null);
      if (images.length === 0) {
        set({ notice: t('Could not read those images.') });
        return;
      }

      const s = get();
      const proj = s.activeProject;
      const comp = s.getActiveComposition();
      if (!proj || !comp) return;
      const snap = makeSnapshot('Add Image Clips');
      const lastFrame = Math.max(0, proj.durationFrames - 1);
      const clipLen = Math.max(1, Math.round(proj.fps / 4));
      const playhead = useTimelineStore.getState().currentFrame;
      const newAssets: Record<string, RasterAsset> = {};
      const makeClips = (start: number): LayerClip[] =>
        images.map((img, i) => {
          const assetId = makeId('asset');
          newAssets[assetId] = { id: assetId, name: img.name, width: boxW, height: boxH, dataUrl: img.dataUrl };
          const a = Math.min(lastFrame, start + i * clipLen);
          return { id: makeId('clip'), name: img.name, assetId, startFrame: a, endFrame: Math.min(lastFrame, a + clipLen - 1) };
        });

      let layers: Layer[];
      let selectId: string;
      const existing = target ? comp.layers.find((l) => l.id === target.id) ?? null : null;
      if (existing) {
        let clips = existing.clips ? [...existing.clips] : [];
        if (clips.length === 0 && existing.assetId) {
          // Turn the layer's current drawing into the first clip of the sequence
          const inF = existing.inFrame ?? 0;
          clips.push({
            id: makeId('clip'),
            name: existing.name,
            assetId: existing.assetId,
            startFrame: inF,
            endFrame: Math.max(inF, Math.min(lastFrame, playhead > inF ? playhead - 1 : inF + clipLen - 1)),
          });
        }
        const after = clips.reduce((m, c) => Math.max(m, c.endFrame + 1), 0);
        const startAt = clips.length > 0 ? Math.max(playhead, after) : playhead;
        clips = [...clips, ...makeClips(startAt)].sort((a, b) => a.startFrame - b.startFrame);
        layers = comp.layers.map((l) =>
          l.id === existing.id ? { ...l, type: l.type === 'paint' ? 'paint' : 'image', clips } : l
        );
        selectId = existing.id;
      } else {
        const id = makeId('layer');
        const clips = makeClips(playhead);
        const newLayer: Layer = {
          id,
          name: images.length > 1 ? `Sequence (${images.length})` : images[0].name,
          type: 'image',
          assetId: clips[0].assetId,
          clips,
          visible: true,
          locked: false,
          alphaLock: false,
          opacity: 1,
          parentId: null,
          width: boxW,
          height: boxH,
          transform: {
            x: Math.round(comp.width / 2),
            y: Math.round(comp.height / 2),
            scaleX: 1,
            scaleY: 1,
            rotation: 0,
            anchorX: Math.round(boxW / 2),
            anchorY: Math.round(boxH / 2),
          },
        };
        layers = [...comp.layers, newLayer];
        selectId = id;
      }

      set({
        activeProject: {
          ...proj,
          updatedAt: Date.now(),
          assets: { ...proj.assets, ...newAssets },
          compositions: { ...proj.compositions, [comp.id]: { ...comp, layers } },
        },
        selectedLayerId: selectId,
        undoStack: snap ? [...s.undoStack.slice(-(MAX_HISTORY - 1)), snap] : s.undoStack,
        redoStack: [],
        notice: t('Added {n} image clip(s) to the layer row.', { n: images.length }),
      });
      scheduleAutoSave();
    },

    updateLayerClip: (layerId, clipId, patch, recordHistory = false) => {
      mutateActiveComposition(
        (c) => ({
          ...c,
          layers: c.layers.map((l) =>
            l.id === layerId && l.clips
              ? {
                  ...l,
                  clips: l.clips
                    .map((clip) => (clip.id === clipId ? { ...clip, ...patch } : clip))
                    .sort((a, b) => a.startFrame - b.startFrame),
                }
              : l
          ),
        }),
        { recordHistory, label: 'Edit Clip' }
      );
    },

    splitLayerClip: (layerId, clipId, frame) => {
      const s = get();
      const proj = s.activeProject;
      const comp = s.getActiveComposition();
      const layer = comp?.layers.find((l) => l.id === layerId);
      const clip = layer?.clips?.find((c) => c.id === clipId);
      if (!proj || !comp || !layer || !clip) return;
      const f = Math.round(frame);
      if (f <= clip.startFrame || f > clip.endFrame) {
        set({ notice: t('Move the playhead inside the clip to split it.') });
        return;
      }
      // The right half gets its own copy of the drawing so it can be edited independently
      const srcAsset = proj.assets[clip.assetId];
      const newAssetId = makeId('asset');
      const right: LayerClip = { id: makeId('clip'), name: `${clip.name} ·2`, assetId: newAssetId, startFrame: f, endFrame: clip.endFrame };
      const snap = makeSnapshot('Split Clip');
      set({
        activeProject: {
          ...proj,
          updatedAt: Date.now(),
          assets: srcAsset ? { ...proj.assets, [newAssetId]: { ...srcAsset, id: newAssetId } } : proj.assets,
          compositions: {
            ...proj.compositions,
            [comp.id]: {
              ...comp,
              layers: comp.layers.map((l) =>
                l.id === layerId
                  ? {
                      ...l,
                      clips: l.clips!.flatMap((c) =>
                        c.id === clipId ? [{ ...c, endFrame: f - 1 }, right] : [c]
                      ),
                    }
                  : l
              ),
            },
          },
        },
        undoStack: snap ? [...s.undoStack.slice(-(MAX_HISTORY - 1)), snap] : s.undoStack,
        redoStack: [],
      });
      scheduleAutoSave();
    },

    removeLayerClip: (layerId, clipId) => {
      mutateActiveComposition(
        (c) => ({
          ...c,
          layers: c.layers.map((l) => {
            if (l.id !== layerId || !l.clips) return l;
            const clips = l.clips.filter((clip) => clip.id !== clipId);
            return { ...l, clips: clips.length > 0 ? clips : undefined };
          }),
        }),
        { recordHistory: true, label: 'Delete Clip' }
      );
    },

    toggleBeatMarkerAtFrame: (frame) => {
      const s = get();
      const proj = s.activeProject;
      if (!proj) return;
      const f = Math.max(0, Math.min(Math.max(0, proj.durationFrames - 1), Math.round(frame)));
      const snap = makeSnapshot('Toggle Beat Marker');
      const existing = proj.beatMarkers ?? [];
      const has = existing.includes(f);
      const next = has
        ? existing.filter((m) => m !== f)
        : [...existing, f].sort((a, b) => a - b);

      set({
        activeProject: {
          ...proj,
          beatMarkers: next,
          updatedAt: Date.now(),
        },
        undoStack: snap ? [...s.undoStack.slice(-(MAX_HISTORY - 1)), snap] : s.undoStack,
        redoStack: [],
      });
      scheduleAutoSave();
    },

    clearBeatMarkers: () => {
      const s = get();
      const proj = s.activeProject;
      if (!proj || !proj.beatMarkers?.length) return;
      const snap = makeSnapshot('Clear Beat Markers');
      set({
        activeProject: {
          ...proj,
          beatMarkers: [],
          updatedAt: Date.now(),
        },
        undoStack: snap ? [...s.undoStack.slice(-(MAX_HISTORY - 1)), snap] : s.undoStack,
        redoStack: [],
      });
      scheduleAutoSave();
    },

    commitRasterAsset: (assetId, dataUrl, label = 'Brush Stroke') => {
      const s = get();
      const proj = s.activeProject;
      if (!proj || !proj.assets[assetId]) return;

      const updatedProject: Project = {
        ...proj,
        updatedAt: Date.now(),
        assets: {
          ...proj.assets,
          [assetId]: {
            ...proj.assets[assetId],
            dataUrl,
          },
        },
      };

      set({
        activeProject: updatedProject,
        notice: null,
      });
      void label;
      scheduleAutoSave();
    },

    updateProjectThumbnail: (thumbnailDataUrl) => {
      const proj = get().activeProject;
      if (!proj) return;
      set({
        activeProject: {
          ...proj,
          thumbnailDataUrl,
        },
      });
      scheduleAutoSave();
    },

    startCharacterBuilder: async (character) => {
      const current = get().activeProject;
      // Leaving a normal project: save it so we can come back to it afterwards
      const returnProjectId = current
        ? current.characterBuilder
          ? current.characterBuilder.returnProjectId
          : current.id
        : null;
      if (current) {
        if (autoSaveTimer) {
          clearTimeout(autoSaveTimer);
          autoSaveTimer = null;
        }
        await saveProject(current);
      }
      const width = character?.sourceWidth ?? 1080;
      const height = character?.sourceHeight ?? 1080;
      const draft = createBlankProject({
        name: character ? character.name : t('New Character'),
        width,
        height,
        fps: 30,
        backgroundColor: '#070A10',
        transparentBackground: true,
      });
      const rootComp = draft.compositions[draft.rootCompositionId];
      if (character) {
        // Edit an existing character: load a working copy of its rig (fresh ids; the master
        // is only replaced when the builder saves back to the same library id)
        const rig = instantiateRig(character, width, height);
        draft.assets = rig.assets;
        draft.compositions = { ...draft.compositions, ...rig.compositions, [rootComp.id]: { ...rootComp, layers: rig.layers } };
      }
      draft.characterBuilder = {
        ocId: character?.id ?? null,
        name: character?.name ?? '',
        notes: character?.notes ?? '',
        tags: character?.tags ?? [],
        palette: character?.palette ?? [],
        returnProjectId,
      };
      await saveProject(draft);
      rasterCache.clearAll();
      const layers = draft.compositions[draft.rootCompositionId].layers;
      set({
        activeProject: draft,
        compositionStack: [draft.rootCompositionId],
        selectedLayerId: layers[layers.length - 1]?.id ?? null,
        undoStack: [],
        redoStack: [],
        saveState: 'saved',
        notice: character
          ? t('Editing "{name}" in the Character Builder.', { name: character.name })
          : t('Character Builder: draw, import and rig your character, then tap Save Character.'),
      });
    },

    updateBuilderMeta: (patch) => {
      const proj = get().activeProject;
      if (!proj?.characterBuilder) return;
      set({ activeProject: { ...proj, characterBuilder: { ...proj.characterBuilder, ...patch }, updatedAt: Date.now() } });
      scheduleAutoSave();
    },

    exitCharacterBuilder: async ({ discard }) => {
      const proj = get().activeProject;
      if (!proj?.characterBuilder) return;
      if (autoSaveTimer) {
        clearTimeout(autoSaveTimer);
        autoSaveTimer = null;
      }
      if (discard) await dbDeleteProject(proj.id);
      else await saveProject(proj);
      const returnId = proj.characterBuilder.returnProjectId;
      const projects = await listProjects();
      set({
        activeProject: null,
        compositionStack: [],
        selectedLayerId: null,
        undoStack: [],
        redoStack: [],
        projects,
      });
      if (returnId && projects.some((p) => p.id === returnId)) await get().openProject(returnId);
    },

    insertOCCharacter: (character) => {
      const s = get();
      const proj = s.activeProject;
      const comp = s.getActiveComposition();
      if (!proj || !comp) return;
      const rig = instantiateRig(character, comp.width, comp.height);
      const snap = makeSnapshot('Insert Character');
      set({
        activeProject: {
          ...proj,
          updatedAt: Date.now(),
          assets: { ...proj.assets, ...rig.assets },
          compositions: {
            ...proj.compositions,
            ...rig.compositions,
            [comp.id]: { ...comp, layers: [...comp.layers, ...rig.layers] },
          },
        },
        selectedLayerId: rig.rootIds[rig.rootIds.length - 1] ?? null,
        undoStack: snap ? [...s.undoStack.slice(-(MAX_HISTORY - 1)), snap] : s.undoStack,
        redoStack: [],
        notice: t('Inserted "{name}" — edit freely; the library master stays unchanged.', { name: character.name }),
      });
      scheduleAutoSave();
    },

    setProjectBackground: (patch) => {
      const proj = get().activeProject;
      if (!proj) return;
      const next = { ...resolveBackground(proj), ...patch };
      set({
        activeProject: {
          ...proj,
          background: next,
          ...legacyBackgroundFields(next),
          updatedAt: Date.now(),
        },
      });
      scheduleAutoSave();
    },

    setBackgroundImage: async (file) => {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('read failed'));
        reader.readAsDataURL(file);
      });
      const dims = await new Promise<{ width: number; height: number }>((resolve) => {
        const img = new Image();
        img.onload = () => resolve({ width: img.naturalWidth || 1024, height: img.naturalHeight || 1024 });
        img.onerror = () => resolve({ width: 1024, height: 1024 });
        img.src = dataUrl;
      });
      const proj = get().activeProject;
      if (!proj) return;
      const assetId = makeId('asset');
      const previous = resolveBackground(proj);
      const assets = { ...proj.assets, [assetId]: { id: assetId, name: 'Background', ...dims, dataUrl } };
      // Drop the previous background image asset (it is not referenced by any layer)
      if (previous.imageAssetId && previous.imageAssetId !== assetId) delete assets[previous.imageAssetId];
      const next = { ...previous, kind: 'image' as const, imageAssetId: assetId };
      set({
        activeProject: {
          ...proj,
          assets,
          background: next,
          ...legacyBackgroundFields(next),
          updatedAt: Date.now(),
        },
      });
      scheduleAutoSave();
    },

    clearNotice: () => set({ notice: null }),
    setNotice: (notice) => set({ notice }),
  };
});
