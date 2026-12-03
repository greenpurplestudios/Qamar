import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  UserPlus,
  UserRound,
  X,
} from 'lucide-react';
import type { OCCharacter } from '../types/qamar';
import { useProjectStore } from '../store/useProjectStore';
import { useOCStore } from '../store/useOCStore';
import { useTimelineStore } from '../store/useTimelineStore';
import { getStageEngine } from '../engine/engineRegistry';
import {
  collectRig,
  dedupeColors,
  expandWithDescendants,
  explicitRigColors,
  makeOcId,
  sampleAssetColors,
  trimToThumbnail,
} from '../engine/ocRig';
import { downloadBlob, exportFileName } from '../engine/exporter';
import { serializeOCToJson } from '../storage/projectSerialization';
import { deleteProject, listCharacterDrafts } from '../storage/db';
import { t } from '../i18n';
import { ColorField } from './ColorPicker';
import { SharpModal } from './SharpModal';

const inputCls =
  'w-full min-h-[40px] px-2.5 rounded-[2px] bg-[var(--bg-app)] border border-[var(--border)] text-[13px] text-[var(--text-main)] focus:outline-none focus:border-[var(--accent)]';
const btn =
  'min-h-[40px] px-3 flex items-center justify-center gap-1.5 rounded-[2px] border text-[12px] font-semibold transition-colors disabled:opacity-40';

/* ------------------------------------------------------------------ */
/* Shared: palette editor + character details form                     */
/* ------------------------------------------------------------------ */

const PaletteEditor: React.FC<{ palette: string[]; onChange: (p: string[]) => void }> = ({ palette, onChange }) => (
  <div className="space-y-1.5">
    <span className="qamar-micro">{t('Character Color Palette')}</span>
    <div className="grid grid-cols-2 gap-1">
      {palette.map((c, i) => (
        <div key={`${c}-${i}`} className="flex items-center gap-1">
          <div className="flex-1 min-w-0">
            <ColorField
              compact
              label={t('Palette color')}
              value={c}
              onChange={(hex) => onChange(palette.map((x, j) => (j === i ? hex.toUpperCase() : x)))}
            />
          </div>
          <button
            type="button"
            onClick={() => onChange(palette.filter((_, j) => j !== i))}
            aria-label={t('Remove color')}
            className="w-[30px] h-[30px] flex items-center justify-center rounded-[2px] border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--rose)]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
      {palette.length < 16 && (
        <button
          type="button"
          onClick={() => onChange([...palette, '#FFFFFF'])}
          className={`${btn} min-h-[30px] border-dashed border-[var(--border)] text-[var(--amber)]`}
        >
          <Plus className="w-3.5 h-3.5" />
          {t('Add color')}
        </button>
      )}
    </div>
  </div>
);

export interface DetailsValue {
  name: string;
  notes: string;
  tags: string;
  palette: string[];
}

export const DetailsForm: React.FC<{ value: DetailsValue; onChange: (v: DetailsValue) => void }> = ({ value, onChange }) => (
  <div className="space-y-3">
    <label className="block space-y-1">
      <span className="qamar-micro">{t('Character Name')}</span>
      <input
        dir="auto"
        className={inputCls}
        value={value.name}
        maxLength={80}
        onChange={(e) => onChange({ ...value, name: e.target.value })}
        data-testid="oc-name-input"
      />
    </label>
    <label className="block space-y-1">
      <span className="qamar-micro">{t('Character Details / Notes')}</span>
      <textarea
        dir="auto"
        rows={3}
        className={`${inputCls} py-2`}
        value={value.notes}
        placeholder={t('Personality, outfit notes, height, favourite expressions…')}
        onChange={(e) => onChange({ ...value, notes: e.target.value })}
      />
    </label>
    <label className="block space-y-1">
      <span className="qamar-micro">{t('Tags')}</span>
      <input
        dir="auto"
        className={inputCls}
        value={value.tags}
        placeholder={t('main cast, chibi, school uniform')}
        onChange={(e) => onChange({ ...value, tags: e.target.value })}
      />
    </label>
    <PaletteEditor palette={value.palette} onChange={(palette) => onChange({ ...value, palette })} />
  </div>
);

export const parseTags = (s: string) =>
  s
    .split(/[,،]/)
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, 20);

/* ------------------------------------------------------------------ */
/* Save / update a character from the current selection                */
/* ------------------------------------------------------------------ */

export const OCSaveModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const activeProject = useProjectStore((s) => s.activeProject);
  const selectedLayerId = useProjectStore((s) => s.selectedLayerId);
  const getActiveComposition = useProjectStore((s) => s.getActiveComposition);
  const setNotice = useProjectStore((s) => s.setNotice);
  const characters = useOCStore((s) => s.characters);
  const loadOCs = useOCStore((s) => s.load);
  const saveOC = useOCStore((s) => s.save);
  const currentFrame = useTimelineStore((s) => s.currentFrame);
  const comp = getActiveComposition();

  const initialSel = useMemo(() => {
    if (!comp || !selectedLayerId) return new Set<string>();
    return expandWithDescendants(comp.layers, [selectedLayerId]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [chosen, setChosen] = useState<Set<string>>(initialSel);
  const selectedLayer = comp?.layers.find((l) => l.id === selectedLayerId);
  const [details, setDetails] = useState<DetailsValue>({
    name: selectedLayer?.name ?? t('New Character'),
    notes: '',
    tags: '',
    palette: [],
  });
  const [thumb, setThumb] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);
  const paletteTouched = useRef(false);

  useEffect(() => {
    void loadOCs();
  }, [loadOCs]);

  const effective = useMemo(() => (comp ? expandWithDescendants(comp.layers, chosen) : new Set<string>()), [comp, chosen]);

  // The master this selection came from (rig root inserted from the library)
  const linkedOC = useMemo(() => {
    if (!comp) return null;
    const ocIds = new Set(comp.layers.filter((l) => effective.has(l.id) && l.ocId).map((l) => l.ocId!));
    return characters.find((c) => ocIds.has(c.id)) ?? null;
  }, [comp, effective, characters]);

  // Pre-fill details from the linked master once
  useEffect(() => {
    if (linkedOC) {
      setDetails((d) =>
        d.notes || d.tags
          ? d
          : { name: linkedOC.name, notes: linkedOC.notes, tags: linkedOC.tags.join(', '), palette: linkedOC.palette }
      );
      paletteTouched.current = true;
    }
  }, [linkedOC]);

  // Live thumbnail + auto palette whenever the chosen layers change
  useEffect(() => {
    if (!activeProject || !comp || effective.size === 0) {
      setThumb(undefined);
      return;
    }
    const handle = window.setTimeout(async () => {
      const engine = getStageEngine();
      const scale = Math.min(1, 512 / Math.max(comp.width, comp.height));
      const canvas = engine?.renderFrame(currentFrame, {
        width: comp.width * scale,
        height: comp.height * scale,
        compId: comp.id,
        background: false,
        onlyIds: effective,
      });
      // Same frame as the live view, so pooled shader filters already match: no rebuild needed
      if (canvas) setThumb(trimToThumbnail(canvas));
      if (!paletteTouched.current) {
        const rig = collectRig(activeProject, comp, effective);
        const sampled = await sampleAssetColors(Object.values(rig.assets));
        const palette = dedupeColors([...explicitRigColors(rig.layers), ...sampled], 8);
        if (!paletteTouched.current) setDetails((d) => ({ ...d, palette }));
      }
    }, 150);
    return () => window.clearTimeout(handle);
    // Depend on compositions/assets only: project thumbnail autosaves must not retrigger this
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeProject?.compositions, activeProject?.assets, comp, effective, currentFrame]);

  if (!activeProject || !comp) return null;

  const persist = async (asUpdate: boolean) => {
    if (effective.size === 0) return;
    setSaving(true);
    try {
      const rig = collectRig(activeProject, comp, effective);
      const now = Date.now();
      const base: OCCharacter = {
        id: asUpdate && linkedOC ? linkedOC.id : makeOcId('oc'),
        name: details.name.trim() || t('New Character'),
        notes: details.notes,
        tags: parseTags(details.tags),
        palette: details.palette,
        thumbnailDataUrl: thumb,
        ...rig,
        createdAt: asUpdate && linkedOC ? linkedOC.createdAt : now,
        updatedAt: now,
      };
      // Root layers keep pointing at the master so "Update Master OC" works later
      base.layers = base.layers.map((l) => (l.parentId ? { ...l, ocId: undefined } : { ...l, ocId: base.id }));
      await saveOC(base);
      setNotice(
        asUpdate ? t('Updated master "{name}" in the OC Library.', { name: base.name }) : t('Saved "{name}" to the OC Library.', { name: base.name })
      );
      onClose();
    } catch (err) {
      setNotice(t('Could not save the character: {msg}', { msg: err instanceof Error ? err.message : String(err) }));
    } finally {
      setSaving(false);
    }
  };

  const layersTopFirst = [...comp.layers].reverse();

  return (
    <SharpModal
      title={t('Save to OC Library')}
      subtitle={t('{n} layers selected', { n: effective.size })}
      onClose={onClose}
      testId="oc-save-modal"
      footer={
        <div className="flex flex-col gap-1.5">
          {linkedOC && (
            <button
              type="button"
              disabled={saving || effective.size === 0}
              onClick={() => void persist(true)}
              className={`${btn} border-[var(--amber)] text-[var(--amber)] bg-[var(--bg-panel)]`}
            >
              <RefreshCw className="w-4 h-4" />
              {t('Update Master OC')} · {linkedOC.name}
            </button>
          )}
          <button
            type="button"
            disabled={saving || effective.size === 0}
            onClick={() => void persist(false)}
            data-testid="oc-save-confirm"
            className={`${btn} min-h-[46px] bg-[var(--accent)] border-[var(--accent)] text-[var(--on-accent)]`}
          >
            <UserPlus className="w-4 h-4" />
            {linkedOC ? t('Save as New Character') : t('Save to OC Library')}
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="flex gap-3">
          <div className="w-28 h-28 shrink-0 rounded-[2px] border border-[var(--border)] qamar-checkerboard overflow-hidden">
            {thumb && <img src={thumb} alt="" className="w-full h-full object-contain" />}
          </div>
          <p className="text-[12px] leading-snug text-[var(--text-muted)]">
            {t('Pick the rig layers below. Children of a chosen parent (limbs, hair, eyes, expressions) are included automatically with their pivots, clips and shaders.')}
          </p>
        </div>

        <div className="space-y-1">
          <span className="qamar-micro">{t('Layers')}</span>
          <div className="max-h-[180px] overflow-y-auto border border-[var(--border)] divide-y divide-[var(--border)]">
            {layersTopFirst.map((l) => {
              const auto = effective.has(l.id) && !chosen.has(l.id);
              const on = effective.has(l.id);
              return (
                <button
                  key={l.id}
                  type="button"
                  onClick={() =>
                    setChosen((prev) => {
                      const next = new Set(prev);
                      if (next.has(l.id)) next.delete(l.id);
                      else next.add(l.id);
                      return next;
                    })
                  }
                  disabled={auto}
                  aria-pressed={on}
                  className="w-full min-h-[40px] px-2.5 flex items-center gap-2 text-start bg-[var(--bg-app)] disabled:opacity-70"
                >
                  <span
                    className={`w-4 h-4 shrink-0 flex items-center justify-center rounded-[2px] border ${
                      on ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--on-accent)]' : 'border-[var(--border)]'
                    }`}
                  >
                    {on && <Check className="w-3 h-3" />}
                  </span>
                  <span className="flex-1 min-w-0 truncate text-[12px] text-[var(--text-main)]" dir="auto">
                    {l.parentId ? '↳ ' : ''}
                    {l.name}
                  </span>
                  {auto && <span className="qamar-micro">{t('child')}</span>}
                </button>
              );
            })}
          </div>
        </div>

        <DetailsForm
          value={details}
          onChange={(v) => {
            if (v.palette !== details.palette) paletteTouched.current = true;
            setDetails(v);
          }}
        />
      </div>
    </SharpModal>
  );
};

/* ------------------------------------------------------------------ */
/* Browse / create / edit (builder) / insert / export                  */
/* ------------------------------------------------------------------ */

type Draft = Awaited<ReturnType<typeof listCharacterDrafts>>[number];

export const OCLibraryModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const activeProject = useProjectStore((s) => s.activeProject);
  const insertOCCharacter = useProjectStore((s) => s.insertOCCharacter);
  const startCharacterBuilder = useProjectStore((s) => s.startCharacterBuilder);
  const openProject = useProjectStore((s) => s.openProject);
  const characters = useOCStore((s) => s.characters);
  const loaded = useOCStore((s) => s.loaded);
  const load = useOCStore((s) => s.load);
  const remove = useOCStore((s) => s.remove);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [busy, setBusy] = useState(false);
  const inBuilder = Boolean(activeProject?.characterBuilder);

  useEffect(() => {
    void load();
    void listCharacterDrafts()
      .then((all) => setDrafts(all.filter((d) => d.id !== activeProject?.id)))
      .catch(() => setDrafts([]));
  }, [load, activeProject?.id]);

  const openBuilder = async (oc?: OCCharacter) => {
    setBusy(true);
    try {
      await startCharacterBuilder(oc);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <SharpModal
      title={t('OC Library')}
      subtitle={t('{n} saved characters', { n: characters.length })}
      onClose={onClose}
      wide
      testId="oc-library-modal"
    >
      <div className="space-y-3">
        <button
          type="button"
          disabled={busy}
          onClick={() => void openBuilder()}
          data-testid="oc-create-character"
          className="w-full min-h-[60px] px-3 flex items-center gap-3 rounded-[2px] bg-[var(--accent)] border border-[var(--accent)] text-[var(--on-accent)] text-start disabled:opacity-50"
        >
          <span className="w-9 h-9 shrink-0 flex items-center justify-center rounded-[2px] border border-[var(--on-accent)]/40">
            <UserPlus className="w-5 h-5" />
          </span>
          <span className="min-w-0">
            <span className="block text-[15px] font-semibold">{t('Create Character')}</span>
            <span className="block text-[11px] opacity-85">
              {t('Open the Character Builder: draw, import, rig pivots and expressions')}
            </span>
          </span>
        </button>

        {!activeProject && (
          <p className="text-[11px] text-[var(--text-muted)]">{t('Open a project to insert characters into a scene.')}</p>
        )}

        {drafts.length > 0 && (
          <div className="space-y-1" data-testid="oc-drafts">
            <span className="qamar-micro">{t('Unsaved drafts')}</span>
            {drafts.map((d) => (
              <div key={d.id} className="flex items-center gap-2 p-1.5 border border-dashed border-[var(--amber)] rounded-[2px] bg-[var(--bg-app)]">
                <span className="w-10 h-10 shrink-0 rounded-[2px] border border-[var(--border)] qamar-checkerboard overflow-hidden">
                  {d.thumbnailDataUrl && <img src={d.thumbnailDataUrl} alt="" className="w-full h-full object-cover" />}
                </span>
                <span className="flex-1 min-w-0 text-[12px] font-semibold text-[var(--text-main)] truncate" dir="auto">
                  {d.characterName}
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    await openProject(d.id);
                    onClose();
                  }}
                  className={`${btn} px-2.5 border-[var(--amber)] text-[var(--amber)]`}
                >
                  {t('Resume')}
                </button>
                <button
                  type="button"
                  aria-label={t('Discard draft')}
                  onClick={async () => {
                    await deleteProject(d.id);
                    setDrafts((list) => list.filter((x) => x.id !== d.id));
                  }}
                  className={`${btn} px-2.5 border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--rose)]`}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}

        {loaded && characters.length === 0 && (
          <div className="px-4 py-10 text-center border border-dashed border-[var(--border)] rounded-[2px]">
            <UserRound className="w-8 h-8 mx-auto mb-2 text-[var(--text-muted)]" />
            <div className="text-[13px] font-semibold text-[var(--text-main)]">{t('No characters yet')}</div>
            <p className="text-[12px] text-[var(--text-muted)] mt-1">
              {t('Tap Create Character to build your first OC.')}
            </p>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {characters.map((oc) => (
            <article key={oc.id} className="border border-[var(--border)] rounded-[2px] bg-[var(--bg-app)] flex flex-col" data-testid="oc-card">
              <div className="flex gap-2.5 p-2.5">
                <div className="w-20 h-20 shrink-0 rounded-[2px] border border-[var(--border)] qamar-checkerboard overflow-hidden">
                  {oc.thumbnailDataUrl && <img src={oc.thumbnailDataUrl} alt="" className="w-full h-full object-contain" />}
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="text-[14px] font-semibold text-[var(--text-main)] truncate" dir="auto">
                    {oc.name}
                  </div>
                  <div className="font-mono tabular-nums text-[10px] text-[var(--text-muted)]">
                    {t('{n} layers', { n: oc.layers.length })}
                  </div>
                  {oc.palette.length > 0 && (
                    <div className="flex gap-0.5 flex-wrap">
                      {oc.palette.map((c, i) => (
                        <span key={`${c}${i}`} title={c} className="w-4 h-4 rounded-[2px] border border-[var(--border)]" style={{ background: c }} />
                      ))}
                    </div>
                  )}
                  {oc.tags.length > 0 && (
                    <div className="flex gap-1 flex-wrap">
                      {oc.tags.map((tag) => (
                        <span key={tag} dir="auto" className="px-1 text-[10px] border border-[var(--border)] text-[var(--text-muted)]">
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              {oc.notes && (
                <p dir="auto" className="px-2.5 pb-2 text-[11px] leading-snug text-[var(--text-muted)] line-clamp-2">
                  {oc.notes}
                </p>
              )}
              <div className="mt-auto flex gap-1 p-1.5 border-t border-[var(--border)]">
                <button
                  type="button"
                  disabled={!activeProject || inBuilder}
                  onClick={() => {
                    insertOCCharacter(oc);
                    onClose();
                  }}
                  data-testid="oc-insert"
                  className={`${btn} flex-1 bg-[var(--accent)] border-[var(--accent)] text-[var(--on-accent)]`}
                >
                  <Plus className="w-4 h-4" />
                  {t('Insert into Scene')}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void openBuilder(oc)}
                  aria-label={t('Edit Character')}
                  title={t('Edit Character')}
                  data-testid="oc-edit"
                  className={`${btn} px-2.5 border-[var(--border)] text-[var(--text-main)]`}
                >
                  <Pencil className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadBlob(
                      new Blob([serializeOCToJson(oc)], { type: 'application/json' }),
                      exportFileName(oc.name, 'oc.qamar.json')
                    )
                  }
                  aria-label={t('Export character')}
                  className={`${btn} px-2.5 border-[var(--border)] text-[var(--text-main)]`}
                >
                  <Download className="w-4 h-4" />
                </button>
                {confirmDelete === oc.id ? (
                  <button
                    type="button"
                    onClick={() => {
                      void remove(oc.id);
                      setConfirmDelete(null);
                    }}
                    className={`${btn} px-2 border-[var(--rose)] text-[var(--rose)]`}
                  >
                    {t('Delete?')}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(oc.id)}
                    aria-label={t('Delete character')}
                    className={`${btn} px-2.5 border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--rose)]`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      </div>
    </SharpModal>
  );
};
