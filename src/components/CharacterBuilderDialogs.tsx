import React, { useEffect, useRef, useState } from 'react';
import { LogOut, Save, Trash2, UserCheck } from 'lucide-react';
import type { OCCharacter } from '../types/qamar';
import { useProjectStore } from '../store/useProjectStore';
import { useOCStore } from '../store/useOCStore';
import { useTimelineStore } from '../store/useTimelineStore';
import { getStageEngine } from '../engine/engineRegistry';
import { collectRig, dedupeColors, explicitRigColors, makeOcId, sampleAssetColors, trimToThumbnail } from '../engine/ocRig';
import { t } from '../i18n';
import { DetailsForm, parseTags, type DetailsValue } from './OCLibraryModal';
import { SharpModal } from './SharpModal';

const btn =
  'w-full min-h-[46px] px-3 flex items-center justify-center gap-2 rounded-[2px] border text-[13px] font-semibold transition-colors disabled:opacity-40';

/** Renders every layer of the builder's root composition into a trimmed, transparent thumbnail. */
function captureBuilderThumbnail(): string | undefined {
  const { activeProject } = useProjectStore.getState();
  const engine = getStageEngine();
  if (!activeProject || !engine) return undefined;
  const comp = activeProject.compositions[activeProject.rootCompositionId];
  const scale = Math.min(1, 512 / Math.max(comp.width, comp.height));
  const canvas = engine.renderFrame(useTimelineStore.getState().currentFrame, {
    width: comp.width * scale,
    height: comp.height * scale,
    background: false,
    onlyIds: new Set(comp.layers.map((l) => l.id)),
  });
  return canvas ? trimToThumbnail(canvas) : undefined;
}

/**
 * Character Builder → "Save Character to Library": asks for name, palette and details, captures a
 * thumbnail, stores the full rig in the OC Library (replacing the master when editing), deletes the
 * draft and returns to the previous project / hub.
 */
export const BuilderSaveModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const activeProject = useProjectStore((s) => s.activeProject);
  const updateBuilderMeta = useProjectStore((s) => s.updateBuilderMeta);
  const exitCharacterBuilder = useProjectStore((s) => s.exitCharacterBuilder);
  const setNotice = useProjectStore((s) => s.setNotice);
  const characters = useOCStore((s) => s.characters);
  const loadOCs = useOCStore((s) => s.load);
  const saveOC = useOCStore((s) => s.save);
  const meta = activeProject?.characterBuilder;
  const [details, setDetails] = useState<DetailsValue>({
    name: meta?.name ?? '',
    notes: meta?.notes ?? '',
    tags: (meta?.tags ?? []).join(', '),
    palette: meta?.palette ?? [],
  });
  const [thumb, setThumb] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);
  const paletteTouched = useRef((meta?.palette.length ?? 0) > 0);

  useEffect(() => {
    void loadOCs();
    setThumb(captureBuilderThumbnail());
    if (!paletteTouched.current && activeProject) {
      const comp = activeProject.compositions[activeProject.rootCompositionId];
      const rig = collectRig(activeProject, comp, comp.layers.map((l) => l.id));
      void sampleAssetColors(Object.values(rig.assets)).then((sampled) => {
        if (!paletteTouched.current) {
          setDetails((d) => ({ ...d, palette: dedupeColors([...explicitRigColors(rig.layers), ...sampled], 8) }));
        }
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!activeProject || !meta) return null;
  const comp = activeProject.compositions[activeProject.rootCompositionId];
  const master = meta.ocId ? characters.find((c) => c.id === meta.ocId) ?? null : null;
  const canSave = details.name.trim().length > 0 && comp.layers.length > 0;

  // Keep what she typed in the draft even if she closes the dialog
  const remember = (v: DetailsValue) => {
    if (v.palette !== details.palette) paletteTouched.current = true;
    setDetails(v);
    updateBuilderMeta({ name: v.name, notes: v.notes, tags: parseTags(v.tags), palette: v.palette });
  };

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      const rig = collectRig(activeProject, comp, comp.layers.map((l) => l.id));
      const id = meta.ocId ?? makeOcId('oc');
      const now = Date.now();
      const character: OCCharacter = {
        id,
        name: details.name.trim(),
        notes: details.notes,
        tags: parseTags(details.tags),
        palette: details.palette,
        thumbnailDataUrl: thumb ?? captureBuilderThumbnail(),
        ...rig,
        layers: rig.layers.map((l) => (l.parentId ? { ...l, ocId: undefined } : { ...l, ocId: id })),
        createdAt: master?.createdAt ?? now,
        updatedAt: now,
      };
      await saveOC(character);
      onClose();
      await exitCharacterBuilder({ discard: true });
      setNotice(
        master
          ? t('Updated master "{name}" in the OC Library.', { name: character.name })
          : t('Saved "{name}" to the OC Library.', { name: character.name })
      );
    } catch (err) {
      setNotice(t('Could not save the character: {msg}', { msg: err instanceof Error ? err.message : String(err) }));
      setSaving(false);
    }
  };

  return (
    <SharpModal
      title={t('Save Character to Library')}
      subtitle={master ? t('Updates the master copy of "{name}"', { name: master.name }) : t('New character')}
      onClose={onClose}
      locked={saving}
      testId="builder-save-modal"
      footer={
        <button
          type="button"
          disabled={!canSave || saving}
          onClick={() => void save()}
          data-testid="builder-save-confirm"
          className={`${btn} bg-[var(--accent)] border-[var(--accent)] text-[var(--on-accent)]`}
        >
          <UserCheck className="w-4 h-4" />
          {t('Save Character to Library')}
        </button>
      }
    >
      <div className="space-y-4">
        <div className="flex gap-3">
          <div className="w-28 h-28 shrink-0 rounded-[2px] border border-[var(--border)] qamar-checkerboard overflow-hidden">
            {thumb && <img src={thumb} alt="" className="w-full h-full object-contain" />}
          </div>
          <p className="text-[12px] leading-snug text-[var(--text-muted)]">
            {t('Every layer in the builder is saved as one rig — hierarchy, pivots, expressions, clips and shaders.')}
            {comp.layers.length === 0 && (
              <span className="block mt-1 text-[var(--rose)]">{t('Add at least one layer first.')}</span>
            )}
          </p>
        </div>
        <DetailsForm value={details} onChange={remember} />
      </div>
    </SharpModal>
  );
};

/** Back button inside the builder: save, keep the draft for later, or discard it. */
export const BuilderExitModal: React.FC<{ onClose: () => void; onSave: () => void }> = ({ onClose, onSave }) => {
  const exitCharacterBuilder = useProjectStore((s) => s.exitCharacterBuilder);
  const [busy, setBusy] = useState(false);
  const leave = async (discard: boolean) => {
    setBusy(true);
    onClose();
    await exitCharacterBuilder({ discard });
  };
  return (
    <SharpModal title={t('Leave the Character Builder?')} onClose={onClose} locked={busy} testId="builder-exit-modal">
      <div className="space-y-2">
        <button type="button" disabled={busy} onClick={onSave} className={`${btn} bg-[var(--accent)] border-[var(--accent)] text-[var(--on-accent)]`}>
          <Save className="w-4 h-4" />
          {t('Save Character to Library')}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void leave(false)}
          data-testid="builder-keep-draft"
          className={`${btn} border-[var(--amber)] text-[var(--amber)] bg-[var(--bg-panel)]`}
        >
          <LogOut className="w-4 h-4 rtl:rotate-180" />
          {t('Leave & keep draft')}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void leave(true)}
          className={`${btn} border-[var(--border)] text-[var(--rose)] bg-[var(--bg-panel)]`}
        >
          <Trash2 className="w-4 h-4" />
          {t('Discard draft')}
        </button>
        <p className="text-[11px] text-[var(--text-muted)] leading-snug pt-1">
          {t('Kept drafts appear under Unsaved drafts in the OC Library.')}
        </p>
      </div>
    </SharpModal>
  );
};
