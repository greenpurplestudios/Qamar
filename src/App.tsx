/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import { useProjectStore } from './store/useProjectStore';
import { ProjectHub } from './components/ProjectHub';
import { StudioWorkspace } from './components/StudioWorkspace';
import { DiagnosticScreen } from './components/ErrorBoundary';
import { t, useI18nStore } from './i18n';

export default function App() {
  const activeProject = useProjectStore((s) => s.activeProject);
  // Subscribing here re-renders the whole tree when the EN / AR language changes
  const lang = useI18nStore((s) => s.lang);
  const initHub = useProjectStore((s) => s.initHub);
  const openProject = useProjectStore((s) => s.openProject);
  const [startupError, setStartupError] = useState<unknown>(null);

  const bootstrap = useCallback(async () => {
    setStartupError(null);
    try {
      const list = await initHub();
      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1' && list.length > 0) {
        await openProject(list[0].id);
      }
    } catch (err) {
      console.error('[Qamar Startup]', err);
      setStartupError(err);
    }
  }, [initHub, openProject]);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  if (startupError) {
    return (
      <DiagnosticScreen
        title={t("Could not initialize local storage (IndexedDB)")}
        subtitle={t("Qamar stores projects locally in your browser. Private browsing mode or strict storage permissions can block IndexedDB access.")}
        error={startupError}
        onRetry={() => void bootstrap()}
        retryLabel={t("Retry Storage Init")}
      />
    );
  }

  return (
    <div data-lang={lang} className="h-full w-full bg-[var(--bg-app)] text-[var(--text-main)] overflow-hidden">
      {activeProject ? <StudioWorkspace /> : <ProjectHub />}
    </div>
  );
}
