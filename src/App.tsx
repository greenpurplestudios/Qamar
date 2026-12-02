/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import { useProjectStore } from './store/useProjectStore';
import { ProjectHub } from './components/ProjectHub';
import { StudioWorkspace } from './components/StudioWorkspace';
import { DiagnosticScreen } from './components/ErrorBoundary';

export default function App() {
  const activeProject = useProjectStore((s) => s.activeProject);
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
        title="Could not initialize local storage (IndexedDB)"
        subtitle="Qamar stores projects locally in your browser. Private browsing mode or strict storage permissions can block IndexedDB access."
        error={startupError}
        onRetry={() => void bootstrap()}
        retryLabel="Retry Storage Init"
      />
    );
  }

  return (
    <div className="h-full w-full bg-[var(--bg-app)] text-[var(--text-main)] rounded-[2px] border-0 overflow-hidden">
      {activeProject ? <StudioWorkspace /> : <ProjectHub />}
    </div>
  );
}
