import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { applyProjectOrder, migrateStoredProject } from './projectSerialization';
import type { NewProjectConfig, OCCharacter, Project, ProjectSummary } from '../types/qamar';
import { countAllLayers } from './projectSerialization';

interface QamarDBSchema extends DBSchema {
  projects: {
    key: string;
    value: Project;
    indexes: { 'by-updated': number };
  };
  meta: {
    key: string;
    value: { key: string; value: string };
  };
  oc_library: {
    key: string;
    value: OCCharacter;
  };
}

const DB_NAME = 'qamar-studio-db';
const DB_VERSION = 2;

let dbPromise: Promise<IDBPDatabase<QamarDBSchema>> | null = null;

function getDb(): Promise<IDBPDatabase<QamarDBSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<QamarDBSchema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('projects')) {
          const store = db.createObjectStore('projects', { keyPath: 'id' });
          store.createIndex('by-updated', 'updatedAt');
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta', { keyPath: 'key' });
        }
        // v2: OC Library (reusable Original Character rigs)
        if (!db.objectStoreNames.contains('oc_library')) {
          db.createObjectStore('oc_library', { keyPath: 'id' });
        }
      },
    });
  }
  return dbPromise;
}

export function createBlankDataUrl(width: number, height: number): string {
  if (typeof document === 'undefined') {
    return 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  }
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.min(width, 2048));
  canvas.height = Math.max(1, Math.min(height, 2048));
  return canvas.toDataURL('image/png');
}

function createStarterPaintDataUrl(width: number, height: number): string {
  if (typeof document === 'undefined') {
    return createBlankDataUrl(width, height);
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Soft hand-drawn moonlit arc accent so the Paint Layer visibly demonstrates pixel painting
    ctx.save();
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.55)';
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(width * 0.5, height * 0.5, Math.min(width, height) * 0.36, -Math.PI * 0.78, -Math.PI * 0.22);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(139, 92, 246, 0.45)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(width * 0.5, height * 0.5, Math.min(width, height) * 0.41, Math.PI * 0.15, Math.PI * 0.85);
    ctx.stroke();
    ctx.restore();
  }
  return canvas.toDataURL('image/png');
}

function createDemoThumbnail(): string | undefined {
  if (typeof document === 'undefined') return undefined;
  const c = document.createElement('canvas');
  c.width = 320;
  c.height = 200;
  const ctx = c.getContext('2d');
  if (!ctx) return undefined;

  // Checkerboard backdrop
  ctx.fillStyle = '#161B26';
  ctx.fillRect(0, 0, 320, 200);
  ctx.fillStyle = '#1E2433';
  for (let y = 0; y < 200; y += 16) {
    for (let x = 0; x < 320; x += 16) {
      if (((x + y) / 16) % 2 === 0) ctx.fillRect(x, y, 16, 16);
    }
  }

  // Halo circle
  ctx.beginPath();
  ctx.arc(160, 102, 68, 0, Math.PI * 2);
  ctx.fillStyle = '#1C253B';
  ctx.fill();
  ctx.strokeStyle = '#2A3654';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Smooth crescent
  ctx.save();
  ctx.translate(160, 48);
  ctx.rotate(-0.3);
  ctx.beginPath();
  ctx.arc(0, 0, 22, 0, Math.PI * 2);
  ctx.fillStyle = '#FBBF24';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(9, 0, 18, 0, Math.PI * 2);
  ctx.fillStyle = '#1C253B';
  ctx.fill();
  ctx.restore();

  // Body + rigged arms
  ctx.fillStyle = '#8B5CF6';
  ctx.beginPath();
  ctx.roundRect(140, 82, 40, 52, 10);
  ctx.fill();

  ctx.save();
  ctx.translate(178, 94);
  ctx.rotate(-0.42);
  ctx.fillStyle = '#6D28D9';
  ctx.beginPath();
  ctx.roundRect(-4, -7, 34, 14, 7);
  ctx.fill();
  ctx.translate(28, 0);
  ctx.rotate(0.66);
  ctx.fillStyle = '#34D399';
  ctx.beginPath();
  ctx.roundRect(-4, -6, 30, 12, 6);
  ctx.fill();
  ctx.restore();

  // Accent stars
  ctx.fillStyle = '#FBBF24';
  ctx.beginPath();
  ctx.arc(110, 68, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#34D399';
  ctx.beginPath();
  ctx.arc(124, 78, 4.5, 0, Math.PI * 2);
  ctx.fill();

  return c.toDataURL('image/png');
}

export function createDemoProject(): Project {
  const now = Date.now();
  const rootId = 'comp_main';
  const starsCompId = 'comp_starlight_group';
  const paintAssetId = 'asset_sketch_overlay';

  return {
    id: 'proj_qamar_demo',
    schemaVersion: 3,
    name: 'Moonlit Lantern Rig',
    width: 1080,
    height: 1080,
    fps: 30,
    durationFrames: 120,
    backgroundColor: '#0B0F19',
    transparentBackground: true,
    rootCompositionId: rootId,
    beatMarkers: [0, 15, 30, 45, 60, 75, 90, 105],
    thumbnailDataUrl: createDemoThumbnail(),
    compositions: {
      [rootId]: {
        id: rootId,
        name: 'Main',
        width: 1080,
        height: 1080,
        layers: [
          {
            id: 'layer_aura',
            name: 'Moonlight Halo',
            type: 'shape',
            shapeKind: 'ellipse',
            fillColor: '#1C253B',
            strokeColor: '#2A3654',
            strokeWidth: 4,
            visible: true,
            locked: false,
            alphaLock: false,
            opacity: 0.9,
            parentId: null,
            width: 720,
            height: 720,
            transform: {
              x: 540,
              y: 540,
              scaleX: 1,
              scaleY: 1,
              rotation: 0,
              anchorX: 360,
              anchorY: 360,
            },
            keyframes: {
              scaleX: [
                {
                  id: 'kf_aura_sx0',
                  frame: 0,
                  value: 0.96,
                  easing: { kind: 'cubicBezier', bezier: [0.42, 0, 0.58, 1], frequency: 2, amplitude: 0.5, damping: 0.35 },
                },
                {
                  id: 'kf_aura_sx60',
                  frame: 60,
                  value: 1.04,
                  easing: { kind: 'cubicBezier', bezier: [0.42, 0, 0.58, 1], frequency: 2, amplitude: 0.5, damping: 0.35 },
                },
                {
                  id: 'kf_aura_sx119',
                  frame: 119,
                  value: 0.96,
                  easing: { kind: 'cubicBezier', bezier: [0.42, 0, 0.58, 1], frequency: 2, amplitude: 0.5, damping: 0.35 },
                },
              ],
              scaleY: [
                {
                  id: 'kf_aura_sy0',
                  frame: 0,
                  value: 0.96,
                  easing: { kind: 'cubicBezier', bezier: [0.42, 0, 0.58, 1], frequency: 2, amplitude: 0.5, damping: 0.35 },
                },
                {
                  id: 'kf_aura_sy60',
                  frame: 60,
                  value: 1.04,
                  easing: { kind: 'cubicBezier', bezier: [0.42, 0, 0.58, 1], frequency: 2, amplitude: 0.5, damping: 0.35 },
                },
                {
                  id: 'kf_aura_sy119',
                  frame: 119,
                  value: 0.96,
                  easing: { kind: 'cubicBezier', bezier: [0.42, 0, 0.58, 1], frequency: 2, amplitude: 0.5, damping: 0.35 },
                },
              ],
            },
          },
          {
            id: 'layer_crescent',
            name: 'Qamar Crescent',
            type: 'shape',
            shapeKind: 'crescent',
            fillColor: '#FBBF24',
            strokeColor: '#FDE68A',
            strokeWidth: 0,
            visible: true,
            locked: false,
            alphaLock: false,
            opacity: 1,
            parentId: null,
            width: 240,
            height: 240,
            transform: {
              x: 540,
              y: 250,
              scaleX: 1,
              scaleY: 1,
              rotation: -18,
              anchorX: 120,
              anchorY: 120,
            },
            modifiers: [
              {
                id: 'mod_crescent_float',
                type: 'oscillate',
                enabled: true,
                axis: 'y',
                frequency: 0.5,
                amplitude: 16,
                phase: 0,
              },
            ],
            effects: [
              {
                id: 'fx_crescent_glow',
                type: 'glow',
                enabled: true,
                color: '#FBBF24',
                params: {
                  distance: 16,
                  intensity: 1.5,
                  threshold: 0.1,
                },
                keyframes: {
                  intensity: [
                    {
                      id: 'kf_glow_i0',
                      frame: 0,
                      value: 1.15,
                      easing: { kind: 'cubicBezier', bezier: [0.42, 0, 0.58, 1], frequency: 2, amplitude: 0.5, damping: 0.35 },
                    },
                    {
                      id: 'kf_glow_i60',
                      frame: 60,
                      value: 2.35,
                      easing: { kind: 'cubicBezier', bezier: [0.42, 0, 0.58, 1], frequency: 2, amplitude: 0.5, damping: 0.35 },
                    },
                    {
                      id: 'kf_glow_i119',
                      frame: 119,
                      value: 1.15,
                      easing: { kind: 'cubicBezier', bezier: [0.42, 0, 0.58, 1], frequency: 2, amplitude: 0.5, damping: 0.35 },
                    },
                  ],
                },
              },
            ],
          },
          {
            id: 'layer_torso',
            name: 'Body Rig Root',
            type: 'shape',
            shapeKind: 'roundedRect',
            fillColor: '#8B5CF6',
            strokeColor: '#C4B5FD',
            strokeWidth: 4,
            cornerRadius: 48,
            visible: true,
            locked: false,
            alphaLock: false,
            opacity: 1,
            parentId: null,
            width: 210,
            height: 260,
            transform: {
              x: 540,
              y: 620,
              scaleX: 1,
              scaleY: 1,
              rotation: 0,
              anchorX: 105,
              anchorY: 220,
            },
            keyframes: {
              y: [
                {
                  id: 'kf_torso_y0',
                  frame: 0,
                  value: 635,
                  easing: { kind: 'sineWave', bezier: [0.42, 0, 0.58, 1], frequency: 2.5, amplitude: 0.8, damping: 0.25 },
                },
                {
                  id: 'kf_torso_y60',
                  frame: 60,
                  value: 585,
                  easing: { kind: 'bounce', bezier: [0.42, 0, 0.58, 1], frequency: 3, amplitude: 0.7, damping: 0.45 },
                },
                {
                  id: 'kf_torso_y119',
                  frame: 119,
                  value: 635,
                  easing: { kind: 'cubicBezier', bezier: [0.42, 0, 0.58, 1], frequency: 2, amplitude: 0.65, damping: 0.35 },
                },
              ],
              rotation: [
                {
                  id: 'kf_torso_r0',
                  frame: 0,
                  value: -4,
                  easing: { kind: 'cubicBezier', bezier: [0.42, 0, 0.58, 1], frequency: 2, amplitude: 0.65, damping: 0.35 },
                },
                {
                  id: 'kf_torso_r60',
                  frame: 60,
                  value: 4,
                  easing: { kind: 'cubicBezier', bezier: [0.42, 0, 0.58, 1], frequency: 2, amplitude: 0.65, damping: 0.35 },
                },
                {
                  id: 'kf_torso_r119',
                  frame: 119,
                  value: -4,
                  easing: { kind: 'cubicBezier', bezier: [0.42, 0, 0.58, 1], frequency: 2, amplitude: 0.65, damping: 0.35 },
                },
              ],
            },
          },
          {
            id: 'layer_torso_highlight',
            name: 'Body Rim Highlight',
            type: 'shape',
            shapeKind: 'ellipse',
            fillColor: '#C4B5FD',
            strokeColor: '#F8FAFC',
            strokeWidth: 0,
            visible: true,
            locked: false,
            alphaLock: false,
            clipToBelow: true,
            blendMode: 'add',
            opacity: 0.58,
            parentId: 'layer_torso',
            width: 170,
            height: 220,
            transform: {
              x: 42,
              y: 92,
              scaleX: 1,
              scaleY: 1,
              rotation: -14,
              anchorX: 85,
              anchorY: 110,
            },
          },
          {
            id: 'layer_upper_arm',
            name: 'Upper Arm',
            type: 'shape',
            shapeKind: 'roundedRect',
            fillColor: '#6D28D9',
            strokeColor: '#A78BFA',
            strokeWidth: 4,
            cornerRadius: 30,
            visible: true,
            locked: false,
            alphaLock: false,
            opacity: 1,
            parentId: 'layer_torso',
            width: 170,
            height: 64,
            transform: {
              x: 195,
              y: 72,
              scaleX: 1,
              scaleY: 1,
              rotation: -24,
              anchorX: 24,
              anchorY: 32,
            },
            modifiers: [
              {
                id: 'mod_upper_arm_swing',
                type: 'swing',
                enabled: true,
                frequency: 0.75,
                minAngle: -14,
                maxAngle: 16,
                phase: 0,
              },
            ],
          },
          {
            id: 'layer_forearm',
            name: 'Forearm + Lantern',
            type: 'shape',
            shapeKind: 'roundedRect',
            fillColor: '#34D399',
            strokeColor: '#A7F3D0',
            strokeWidth: 4,
            cornerRadius: 26,
            visible: true,
            locked: false,
            alphaLock: false,
            opacity: 1,
            parentId: 'layer_upper_arm',
            width: 150,
            height: 52,
            transform: {
              x: 152,
              y: 32,
              scaleX: 1,
              scaleY: 1,
              rotation: 38,
              anchorX: 20,
              anchorY: 26,
            },
            modifiers: [
              {
                id: 'mod_forearm_swing',
                type: 'swing',
                enabled: true,
                frequency: 0.75,
                minAngle: -18,
                maxAngle: 20,
                phase: 65,
              },
            ],
          },
          {
            id: 'layer_starlight_group',
            name: 'Starlight Cluster',
            type: 'group',
            compositionId: starsCompId,
            expanded: false,
            visible: true,
            locked: false,
            alphaLock: false,
            opacity: 1,
            parentId: null,
            width: 440,
            height: 280,
            transform: {
              x: 270,
              y: 340,
              scaleX: 1,
              scaleY: 1,
              rotation: 0,
              anchorX: 220,
              anchorY: 140,
            },
          },
          {
            id: 'layer_title_text',
            name: 'Qamar Title Text',
            type: 'text',
            visible: true,
            locked: false,
            alphaLock: false,
            opacity: 1,
            parentId: null,
            width: 620,
            height: 120,
            transform: {
              x: 540,
              y: 895,
              scaleX: 1,
              scaleY: 1,
              rotation: 0,
              anchorX: 310,
              anchorY: 60,
            },
            textStyle: {
              content: 'قمر · Qamar',
              fontFamily: "'Cairo', 'Tahoma', 'Arial', sans-serif",
              fontSize: 64,
              fontWeight: 700,
              letterSpacing: 1,
              lineHeight: 1.2,
              align: 'center',
              fillColor: '#F8FAFC',
              strokeColor: '#8B5CF6',
              strokeWidth: 0,
              shadowEnabled: true,
              shadowColor: '#0B0F19',
              shadowBlur: 18,
              shadowOffsetX: 0,
              shadowOffsetY: 6,
            },
            keyframes: {
              opacity: [
                {
                  id: 'kf_txt_op0',
                  frame: 0,
                  value: 0.75,
                  easing: { kind: 'cubicBezier', bezier: [0.42, 0, 0.58, 1], frequency: 2, amplitude: 0.5, damping: 0.35 },
                },
                {
                  id: 'kf_txt_op45',
                  frame: 45,
                  value: 1,
                  easing: { kind: 'cubicBezier', bezier: [0.42, 0, 0.58, 1], frequency: 2, amplitude: 0.5, damping: 0.35 },
                },
              ],
            },
          },
          {
            id: 'layer_sketch',
            name: 'Sketch Paint Layer',
            type: 'paint',
            assetId: paintAssetId,
            visible: true,
            locked: false,
            alphaLock: false,
            opacity: 1,
            parentId: null,
            width: 1080,
            height: 1080,
            transform: {
              x: 540,
              y: 540,
              scaleX: 1,
              scaleY: 1,
              rotation: 0,
              anchorX: 540,
              anchorY: 540,
            },
          },
        ],
      },
      [starsCompId]: {
        id: starsCompId,
        name: 'Starlight Cluster',
        width: 440,
        height: 280,
        layers: [
          {
            id: 'layer_star_1',
            name: 'North Star',
            type: 'shape',
            shapeKind: 'star',
            fillColor: '#FBBF24',
            strokeColor: '#FEF3C7',
            strokeWidth: 0,
            visible: true,
            locked: false,
            alphaLock: false,
            opacity: 1,
            parentId: null,
            width: 120,
            height: 120,
            transform: {
              x: 130,
              y: 110,
              scaleX: 1,
              scaleY: 1,
              rotation: 12,
              anchorX: 60,
              anchorY: 60,
            },
          },
          {
            id: 'layer_star_2',
            name: 'Companion Star',
            type: 'shape',
            shapeKind: 'star',
            fillColor: '#34D399',
            strokeColor: '#A7F3D0',
            strokeWidth: 0,
            visible: true,
            locked: false,
            alphaLock: false,
            opacity: 0.9,
            parentId: 'layer_star_1',
            width: 72,
            height: 72,
            transform: {
              x: 165,
              y: 95,
              scaleX: 1,
              scaleY: 1,
              rotation: -20,
              anchorX: 36,
              anchorY: 36,
            },
          },
          {
            id: 'layer_star_3',
            name: 'Twilight Spark',
            type: 'shape',
            shapeKind: 'star',
            fillColor: '#A78BFA',
            strokeColor: '#EDE9FE',
            strokeWidth: 0,
            visible: true,
            locked: false,
            alphaLock: false,
            opacity: 0.85,
            parentId: null,
            width: 64,
            height: 64,
            transform: {
              x: 320,
              y: 180,
              scaleX: 1,
              scaleY: 1,
              rotation: 24,
              anchorX: 32,
              anchorY: 32,
            },
          },
        ],
      },
    },
    assets: {
      [paintAssetId]: {
        id: paintAssetId,
        name: 'Sketch Paint Layer',
        width: 1080,
        height: 1080,
        dataUrl: createStarterPaintDataUrl(1080, 1080),
      },
    },
    createdAt: now,
    updatedAt: now,
  };
}

export function createBlankProject(config: NewProjectConfig): Project {
  const now = Date.now();
  const id = `proj_${now}_${Math.random().toString(36).slice(2, 7)}`;
  const rootId = `comp_main_${now}`;
  const paintAssetId = `asset_paint_${now}`;

  return {
    id,
    schemaVersion: 3,
    name: config.name.trim(),
    width: config.width,
    height: config.height,
    fps: config.fps,
    durationFrames: config.fps * 4,
    backgroundColor: config.backgroundColor,
    transparentBackground: config.transparentBackground,
    rootCompositionId: rootId,
    beatMarkers: [],
    compositions: {
      [rootId]: {
        id: rootId,
        name: 'Main',
        width: config.width,
        height: config.height,
        layers: [
          {
            id: `layer_paint_${now}`,
            name: 'Paint Layer 1',
            type: 'paint',
            assetId: paintAssetId,
            visible: true,
            locked: false,
            alphaLock: false,
            opacity: 1,
            parentId: null,
            width: config.width,
            height: config.height,
            transform: {
              x: config.width / 2,
              y: config.height / 2,
              scaleX: 1,
              scaleY: 1,
              rotation: 0,
              anchorX: config.width / 2,
              anchorY: config.height / 2,
            },
          },
        ],
      },
    },
    assets: {
      [paintAssetId]: {
        id: paintAssetId,
        name: 'Paint Layer 1',
        width: config.width,
        height: config.height,
        dataUrl: createBlankDataUrl(config.width, config.height),
      },
    },
    createdAt: now,
    updatedAt: now,
  };
}

export function toProjectSummary(p: Project): ProjectSummary {
  return {
    id: p.id,
    name: p.name,
    width: p.width,
    height: p.height,
    fps: p.fps,
    transparentBackground: p.transparentBackground,
    backgroundColor: p.backgroundColor,
    layerCount: countAllLayers(p),
    updatedAt: p.updatedAt,
    createdAt: p.createdAt,
    thumbnailDataUrl: p.thumbnailDataUrl,
  };
}

export async function listProjects(): Promise<ProjectSummary[]> {
  const db = await getDb();
  const seeded = await db.get('meta', 'seeded_demo_v1');
  let all = await db.getAll('projects');

  if (!seeded && all.length === 0) {
    const demo = createDemoProject();
    await db.put('projects', demo);
    await db.put('meta', { key: 'seeded_demo_v1', value: 'true' });
    all = [demo];
  }

  const order = await getProjectOrder();
  // Character Builder drafts live in the OC Library, not in Project History
  return applyProjectOrder(all.filter((p) => !p.characterBuilder).map(toProjectSummary), order);
}

export async function loadProject(id: string): Promise<Project | undefined> {
  const db = await getDb();
  const raw = await db.get('projects', id);
  return raw ? migrateStoredProject(raw) : raw;
}

const PROJECT_ORDER_KEY = 'project_order';
const PROJECT_ORDER_LS = 'qamar.projectOrder';

/** Custom drag-and-drop order of the Project Hub (IndexedDB meta, mirrored in localStorage). */
export async function getProjectOrder(): Promise<string[]> {
  try {
    const db = await getDb();
    const row = await db.get('meta', PROJECT_ORDER_KEY);
    if (row && typeof row.value === 'string') return JSON.parse(row.value) as string[];
  } catch {
    // fall through to localStorage
  }
  try {
    return JSON.parse(localStorage.getItem(PROJECT_ORDER_LS) ?? '[]') as string[];
  } catch {
    return [];
  }
}

export async function saveProjectOrder(order: string[]): Promise<void> {
  const value = JSON.stringify(order);
  try {
    localStorage.setItem(PROJECT_ORDER_LS, value);
  } catch {
    // ignore
  }
  const db = await getDb();
  await db.put('meta', { key: PROJECT_ORDER_KEY, value });
}

export async function saveProject(project: Project): Promise<void> {
  const db = await getDb();
  await db.put('projects', { ...project, updatedAt: Date.now() });
}

export async function deleteProject(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('projects', id);
}

/* ---------------- OC Library ---------------- */

export async function listOCCharacters(): Promise<OCCharacter[]> {
  const db = await getDb();
  const all = await db.getAll('oc_library');
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function saveOCCharacter(character: OCCharacter): Promise<void> {
  const db = await getDb();
  await db.put('oc_library', character);
}

export async function deleteOCCharacter(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('oc_library', id);
}

/** Unsaved Character Builder drafts (shown in the OC Library so work is never orphaned). */
export async function listCharacterDrafts(): Promise<Array<ProjectSummary & { characterName: string; ocId: string | null }>> {
  const db = await getDb();
  const all = await db.getAll('projects');
  return all
    .filter((p) => p.characterBuilder)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((p) => ({
      ...toProjectSummary(p),
      characterName: p.characterBuilder!.name || p.name,
      ocId: p.characterBuilder!.ocId,
    }));
}
