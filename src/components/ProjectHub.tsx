import React, { useEffect, useRef, useState } from 'react';
import {
  Copy,
  Download,
  FolderOpen,
  Plus,
  Trash2,
  Upload,
  Moon,
  Sun,
  BookUser,
} from 'lucide-react';
import { useLongPressReorder } from '../hooks/useLongPressReorder';
import { useOCStore } from '../store/useOCStore';
import { OCLibraryModal } from './OCLibraryModal';
import { useProjectStore } from '../store/useProjectStore';
import { useThemeStore } from '../store/useThemeStore';
import { NewProjectModal } from './NewProjectModal';
import { QamarLogo } from './QamarLogo';
import { t, useI18nStore, useLang } from '../i18n';

function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return t('Just now');
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return t('{n}m ago', { n: diffMin });
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return t('{n}h ago', { n: diffHr });
  const date = new Date(timestamp);
  return date.toLocaleDateString(useI18nStore.getState().lang === 'ar' ? 'ar' : undefined, {
    month: 'short',
    day: 'numeric',
  });
}

function downloadJsonFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export const ProjectHub: React.FC = () => {
  const { dir, lang } = useLang();
  const toggleLang = useI18nStore((s) => s.toggleLang);
  const theme = useThemeStore((s) => s.theme);
  const toggleTheme = useThemeStore((s) => s.toggleTheme);
  const projects = useProjectStore((s) => s.projects);
  const loadingHub = useProjectStore((s) => s.loadingHub);
  const notice = useProjectStore((s) => s.notice);
  const clearNotice = useProjectStore((s) => s.clearNotice);
  const setNotice = useProjectStore((s) => s.setNotice);
  const createNewProject = useProjectStore((s) => s.createNewProject);
  const openProject = useProjectStore((s) => s.openProject);
  const deleteSavedProject = useProjectStore((s) => s.deleteSavedProject);
  const duplicateSavedProject = useProjectStore((s) => s.duplicateSavedProject);
  const importProjectJson = useProjectStore((s) => s.importProjectJson);
  const exportSavedProjectJson = useProjectStore((s) => s.exportSavedProjectJson);

  const reorderProjects = useProjectStore((s) => s.reorderProjects);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const reorder = useLongPressReorder({ onReorder: reorderProjects, scrollRef });

  const [newModalOpen, setNewModalOpen] = useState(false);
  const [ocOpen, setOcOpen] = useState(false);
  const ocCharacters = useOCStore((s) => s.characters);
  const loadOCs = useOCStore((s) => s.load);
  useEffect(() => {
    void loadOCs();
  }, [loadOCs]);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      await importProjectJson(text);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : t('Failed to import JSON project.'));
    }
  };

  const handleExportProject = async (id: string, name: string) => {
    const json = await exportSavedProjectJson(id);
    if (!json) return;
    const safeName =
      name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') ||
      'qamar-project';
    downloadJsonFile(`${safeName}.qamar.json`, json);
    setNotice(t('Exported "{name}" backup.', { name }));
  };

  return (
    <div ref={scrollRef} dir={dir} className="h-full w-full flex flex-col bg-[var(--bg-app)] text-[var(--text-main)] overflow-y-auto">
      {/* Obsidian Studio Top Bar with Custom Qamar Logo + Built for Maryam Tag */}
      <header className="sticky top-0 z-20 flex items-center justify-between gap-4 px-5 sm:px-8 h-16 bg-[var(--bg-elevated)] border-b border-[var(--border)]">
        <QamarLogo size="md" showSubtitlePill />

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={toggleLang}
            data-testid="lang-toggle"
            aria-label={lang === 'ar' ? 'Switch to English' : 'التبديل إلى العربية'}
            className="min-h-[42px] px-2.5 flex items-center justify-center gap-1 rounded-[2px] border border-[var(--border)] bg-[var(--bg-panel)] font-mono text-[11px] font-bold"
          >
            <span className={lang === 'en' ? 'text-[var(--amber)]' : 'text-[var(--text-muted)]'}>EN</span>
            <span className="text-[var(--border)]">/</span>
            <span className={lang === 'ar' ? 'text-[var(--amber)]' : 'text-[var(--text-muted)]'}>AR</span>
          </button>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'night' ? t('Switch to Daylight Studio') : t('Switch to Obsidian Studio')}
            className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-[2px] border border-[var(--border)] bg-[var(--bg-panel)] text-[var(--text-main)]"
          >
            {theme === 'night' ? (
              <Sun className="w-4 h-4 text-[var(--amber)]" />
            ) : (
              <Moon className="w-4 h-4 text-[var(--accent)]" />
            )}
          </button>
        </div>
      </header>

      <input
        ref={importInputRef}
        type="file"
        accept=".json,application/json"
        aria-label={t("Import Qamar project JSON backup")}
        onChange={handleImportFile}
        className="hidden"
      />

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-8 py-5 sm:py-8">
        {/* 1 · Start a new project (primary) */}
        <section className="space-y-2" aria-label={t('New Project')}>
          <p className="text-[13px] text-[var(--text-muted)] leading-snug">
            {t("Local-first 2D motion graphics, rigging, keyframe curves & procedural animation workspace")}
          </p>
          <div className="flex items-stretch gap-1.5">
            <button
              type="button"
              onClick={() => setNewModalOpen(true)}
              data-testid="hub-new-project"
              className="flex-1 min-h-[64px] px-4 flex items-center gap-3 rounded-[2px] bg-[var(--accent)] border border-[var(--accent)] text-[var(--on-accent)] text-start"
            >
              <span className="w-10 h-10 flex items-center justify-center rounded-[2px] border border-[var(--on-accent)]/40 shrink-0">
                <Plus className="w-5 h-5" />
              </span>
              <span className="min-w-0">
                <span className="block text-[16px] font-semibold">{t('Start a New Project')}</span>
                <span className="block text-[11px] opacity-80">{t('Pick a canvas size, frame rate and background')}</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              aria-label={t('Import .json')}
              title={t('Import a .qamar.json backup')}
              className="w-[64px] shrink-0 flex flex-col items-center justify-center gap-1 rounded-[2px] border border-[var(--border)] bg-[var(--bg-panel)] text-[var(--text-muted)] hover:text-[var(--text-main)] hover:border-[var(--accent)]"
            >
              <Upload className="w-4 h-4" />
              <span className="font-mono text-[9px]">.json</span>
            </button>
          </div>
        </section>

        {/* 2 · OC Library */}
        <section className="mt-3" aria-label={t('OC Library')}>
          <button
            type="button"
            onClick={() => setOcOpen(true)}
            data-testid="hub-oc-library"
            className="w-full min-h-[64px] px-4 flex items-center gap-3 rounded-[2px] border border-[var(--border)] bg-[var(--bg-panel)] hover:border-[var(--amber)] text-start"
          >
            <span className="w-10 h-10 flex items-center justify-center rounded-[2px] border border-[var(--amber)] text-[var(--amber)] shrink-0">
              <BookUser className="w-5 h-5" />
            </span>
            <span className="flex-1 min-w-0">
              <span className="block text-[15px] font-semibold text-[var(--text-main)]">{t('OC Library')}</span>
              <span className="block text-[11px] text-[var(--text-muted)] truncate">
                {t('Rig a character once, reuse it in any project')}
              </span>
            </span>
            <span className="font-mono tabular-nums text-[12px] font-semibold px-2 py-1 border border-[var(--border)] text-[var(--amber)]">
              {ocCharacters.length}
            </span>
          </button>
          {ocCharacters.length > 0 && (
            <div className="mt-1.5 flex gap-1 overflow-x-auto qamar-no-scrollbar">
              {ocCharacters.slice(0, 8).map((oc) => (
                <span
                  key={oc.id}
                  title={oc.name}
                  className="w-12 h-12 shrink-0 rounded-[2px] border border-[var(--border)] qamar-checkerboard overflow-hidden"
                >
                  {oc.thumbnailDataUrl && <img src={oc.thumbnailDataUrl} alt="" className="w-full h-full object-contain" />}
                </span>
              ))}
            </div>
          )}
        </section>

        {notice && (
          <div className="mt-5 flex items-center justify-between gap-4 px-4 py-3 rounded-[2px] bg-[var(--bg-elevated)] border border-[var(--accent)]/50 text-sm text-[var(--text-main)]">
            <span>{notice}</span>
            <button
              type="button"
              onClick={clearNotice}
              className="text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-main)] px-2 py-1 rounded-[2px] border border-transparent hover:border-[var(--border)]"
            >
              {t("Dismiss")}
            </button>
          </div>
        )}

        {/* 3 · Project History */}
        <section className="mt-6 pt-5 border-t border-[var(--border)]" aria-labelledby="saved-projects-heading">
          <div className="flex items-baseline justify-between mb-5">
            <h2
              id="saved-projects-heading"
              className="font-display text-base font-semibold text-[var(--text-main)]"
            >
              {t('Project History')}
            </h2>
            <span className="text-xs font-mono tabular-nums text-[var(--text-muted)] text-end">
              {t('{n} on device', { n: projects.length })}
              {projects.length > 1 && (
                <span className="block font-sans text-[10px]">{t('Long-press a card to reorder')}</span>
              )}
            </span>
          </div>

          {loadingHub ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {[0, 1, 2].map((idx) => (
                <div
                  key={idx}
                  className="rounded-[2px] bg-[var(--bg-panel)] border border-[var(--border)] overflow-hidden animate-pulse"
                >
                  <div className="h-44 bg-[var(--bg-elevated)]" />
                  <div className="p-4 space-y-2">
                    <div className="h-4 w-2/3 bg-[var(--bg-elevated)] rounded-[2px]" />
                    <div className="h-3 w-1/2 bg-[var(--bg-elevated)] rounded-[2px]" />
                  </div>
                </div>
              ))}
            </div>
          ) : projects.length === 0 ? (
            <div className="rounded-[2px] bg-[var(--bg-panel)] border border-[var(--border)] px-6 py-14 text-center">
              <FolderOpen className="w-10 h-10 text-[var(--text-muted)] mx-auto mb-3" />
              <h3 className="font-display text-base font-semibold text-[var(--text-main)]">
                {t("No local projects yet")}
              </h3>
              <p className="text-sm text-[var(--text-muted)] mt-1 max-w-sm mx-auto">
                {t("Create a new composition or import a Qamar .json backup stored on your device.")}
              </p>
              <button
                type="button"
                onClick={() => setNewModalOpen(true)}
                className="mt-5 min-h-[44px] px-5 rounded-[2px] bg-[var(--accent)] hover:bg-[var(--accent-strong)] border border-[var(--accent-soft)]/40 text-sm font-semibold text-[var(--on-accent)] inline-flex items-center gap-2 transition-colors"
              >
                <Plus className="w-4 h-4" />
                {t("Create First Project")}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {projects.map((proj, index) => {
                const isConfirmingDelete = confirmDeleteId === proj.id;
                const lifted = reorder.dragIndex === index;
                const isTarget =
                  reorder.dragIndex !== null && reorder.overIndex === index && reorder.dragIndex !== index;
                return (
                  <article
                    key={proj.id}
                    {...reorder.getItemProps(index)}
                    style={{ WebkitTouchCallout: 'none' }}
                    className={`${lifted ? 'opacity-60 scale-[0.98] !border-[var(--accent)]' : ''} ${
                      isTarget ? 'outline outline-2 outline-[var(--accent)]' : ''
                    } group rounded-[2px] bg-[var(--bg-panel)] border border-[var(--border)] hover:border-[var(--accent)]/70 transition-all duration-150 overflow-hidden flex flex-col`}
                  >
                    <button
                      type="button"
                      onClick={() => openProject(proj.id)}
                      aria-label={`Open project ${proj.name}`}
                      className="relative h-44 w-full overflow-hidden border-b border-[var(--border)] flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                      style={
                        proj.transparentBackground
                          ? undefined
                          : { backgroundColor: proj.backgroundColor }
                      }
                    >
                      {proj.thumbnailDataUrl ? (
                        <img
                          src={proj.thumbnailDataUrl}
                          alt={`${proj.name} preview`}
                          className="w-full h-full object-contain bg-[var(--bg-app)] group-hover:scale-[1.02] transition-transform duration-200"
                        />
                      ) : (
                        <div
                          className={`w-full h-full flex items-center justify-center ${
                            proj.transparentBackground ? 'qamar-checkerboard' : ''
                          }`}
                        >
                          <div className="flex flex-col items-center gap-2.5">
                            <svg
                              width="46"
                              height="46"
                              viewBox="0 0 32 32"
                              fill="none"
                              aria-hidden="true"
                              className="group-hover:scale-105 transition-transform duration-200"
                            >
                              <path
                                d="M21.2 19.8A8.6 8.6 0 0 1 11.4 9.2a8.6 8.6 0 1 0 9.8 10.6Z"
                                fill="#FBBF24"
                                fillOpacity="0.9"
                              />
                              <path
                                d="M19.8 7.6L24.4 12.2L17.9 18.7L13.8 19.6L14.7 15.5L19.8 7.6Z"
                                fill="#8B5CF6"
                              />
                              <circle cx="19.6" cy="12.4" r="1.4" fill="#F8FAFC" />
                            </svg>
                            <span className="font-mono text-xs text-[var(--text-muted)]">
                              {proj.width} × {proj.height}
                            </span>
                          </div>
                        </div>
                      )}
                    </button>

                    <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                      <div>
                        <button
                          type="button"
                          onClick={() => openProject(proj.id)}
                          className="text-left font-display text-base font-semibold text-[var(--text-main)] hover:text-[var(--accent-soft)] transition-colors truncate block w-full"
                        >
                          {proj.name}
                        </button>
                        <div className="mt-1 flex items-center flex-wrap gap-1.5 text-xs text-[var(--text-muted)] font-mono">
                          <span>
                            {proj.width}×{proj.height}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{t('{n} FPS', { n: proj.fps })}</span>
                          <span aria-hidden="true">·</span>
                          <span>{t('{n} layers', { n: proj.layerCount })}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-sans">{formatRelativeTime(proj.updatedAt)}</span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-[var(--border)]">
                        <button
                          type="button"
                          onClick={() => openProject(proj.id)}
                          className="min-h-[40px] px-3.5 rounded-[2px] bg-[var(--bg-elevated)] hover:bg-[var(--accent)] border border-[var(--border)] hover:border-[var(--accent)] text-xs font-semibold text-[var(--on-accent)] transition-colors whitespace-nowrap"
                        >
                          {t("Open Studio")}
                        </button>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleExportProject(proj.id, proj.name)}
                            aria-label={`Export ${proj.name} as JSON`}
                            title={t("Export .json backup")}
                            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-[2px] border border-[var(--border)] bg-[var(--bg-panel)] text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-elevated)] transition-colors"
                          >
                            <Download className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => duplicateSavedProject(proj.id)}
                            aria-label={`Duplicate ${proj.name}`}
                            title={t("Duplicate project")}
                            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-[2px] border border-[var(--border)] bg-[var(--bg-panel)] text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-elevated)] transition-colors"
                          >
                            <Copy className="w-4 h-4" />
                          </button>
                          {isConfirmingDelete ? (
                            <button
                              type="button"
                              onClick={() => {
                                void deleteSavedProject(proj.id);
                                setConfirmDeleteId(null);
                              }}
                              aria-label={`Confirm delete ${proj.name}`}
                              className="min-h-[40px] px-2.5 rounded-[2px] bg-[var(--rose)]/20 border border-[var(--rose)] text-xs font-semibold text-[var(--rose)] whitespace-nowrap"
                            >
                              {t("Delete?")}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(proj.id)}
                              aria-label={`Delete ${proj.name}`}
                              title={t("Delete project")}
                              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-[2px] border border-[var(--border)] bg-[var(--bg-panel)] text-[var(--text-muted)] hover:text-[var(--rose)] hover:bg-[var(--bg-elevated)] transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </main>

      {ocOpen && <OCLibraryModal onClose={() => setOcOpen(false)} />}
      <NewProjectModal
        open={newModalOpen}
        onClose={() => setNewModalOpen(false)}
        onCreate={createNewProject}
      />
    </div>
  );
};
