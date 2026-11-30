/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect } from 'react';
import { useProjectStore } from './store/useProjectStore';
import { ProjectHub } from './components/ProjectHub';
import { StudioWorkspace } from './components/StudioWorkspace';

export default function App() {
  const activeProject = useProjectStore((s) => s.activeProject);
  const initHub = useProjectStore((s) => s.initHub);
  const openProject = useProjectStore((s) => s.openProject);

  useEffect(() => {
    let cancelled = false;
    void initHub().then((list) => {
      if (cancelled) return;
      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1' && list.length > 0) {
        void openProject(list[0].id);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [initHub, openProject]);

  return activeProject ? <StudioWorkspace /> : <ProjectHub />;
}
