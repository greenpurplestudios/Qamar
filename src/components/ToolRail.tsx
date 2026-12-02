import React from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Eraser,
  Hand,
  Lasso,
  MousePointer2,
  PaintBucket,
  Paintbrush,
  Pipette,
  Type,
} from 'lucide-react';
import type { ToolType } from '../types/qamar';
import { useToolStore } from '../store/useToolStore';
import { useProjectStore } from '../store/useProjectStore';
import { t } from '../i18n';

interface ToolItem {
  id: ToolType;
  label: string;
  shortcut: string;
  icon: React.ReactNode;
}

export const TOOLS: ToolItem[] = [
  { id: 'select', label: 'Select & Transform', shortcut: 'V', icon: <MousePointer2 className="w-[18px] h-[18px]" /> },
  { id: 'anchor', label: 'Anchor / Pivot', shortcut: 'A', icon: <Crosshair className="w-[18px] h-[18px]" /> },
  { id: 'brush', label: 'Brush', shortcut: 'B', icon: <Paintbrush className="w-[18px] h-[18px]" /> },
  { id: 'eraser', label: 'Eraser', shortcut: 'E', icon: <Eraser className="w-[18px] h-[18px]" /> },
  { id: 'lasso', label: 'Lasso Select', shortcut: 'L', icon: <Lasso className="w-[18px] h-[18px]" /> },
  { id: 'eyedropper', label: 'Eyedropper', shortcut: 'I', icon: <Pipette className="w-[18px] h-[18px]" /> },
  { id: 'fill', label: 'Bucket Fill', shortcut: 'G', icon: <PaintBucket className="w-[18px] h-[18px]" /> },
  { id: 'hand', label: 'Pan Canvas', shortcut: 'H', icon: <Hand className="w-[18px] h-[18px]" /> },
];

/**
 * Slim, collapsible vertical tool rail that floats on the stage edge.
 * The L/R handedness toggle docks it on the left or right edge.
 */
export const ToolRail: React.FC = () => {
  const activeTool = useToolStore((s) => s.activeTool);
  const setActiveTool = useToolStore((s) => s.setActiveTool);
  const toolRailSide = useToolStore((s) => s.toolRailSide);
  const toggleToolRailSide = useToolStore((s) => s.toggleToolRailSide);
  const collapsed = useToolStore((s) => s.toolRailCollapsed);
  const toggleCollapsed = useToolStore((s) => s.toggleToolRailCollapsed);
  const addTextLayer = useProjectStore((s) => s.addTextLayer);

  const isRight = toolRailSide === 'right';
  const active = TOOLS.find((t) => t.id === activeTool) ?? TOOLS[0];
  const CollapseIcon = (isRight ? !collapsed : collapsed) ? ChevronRight : ChevronLeft;
  const ExpandIcon = isRight ? ChevronLeft : ChevronRight;

  const btn =
    'w-10 min-h-[38px] flex items-center justify-center rounded-[2px] border transition-colors shrink-0';

  return (
    <div
      data-testid="studio-tool-rail"
      data-side={toolRailSide}
      role="toolbar"
      aria-label={t("Studio tools")}
      aria-orientation="vertical"
      className={`absolute top-2 bottom-14 z-20 flex flex-col pointer-events-none ${
        isRight ? 'right-1.5 items-end' : 'left-1.5 items-start'
      }`}
    >
      {collapsed ? (
        <button
          type="button"
          onClick={toggleCollapsed}
          aria-label={t("Expand tool rail")}
          title={`${t(active.label)} — ${t("Expand tool rail")}`}
          className="pointer-events-auto w-10 min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-[2px] border border-[var(--border)] bg-[var(--bg-panel)] text-[var(--text-main)]"
        >
          {active.icon}
          <ExpandIcon className="w-3 h-3 text-[var(--text-muted)]" />
        </button>
      ) : (
        <div className="pointer-events-auto max-h-full flex flex-col gap-1 p-1 rounded-[2px] border border-[var(--border)] bg-[var(--bg-panel)]/95 overflow-y-auto qamar-no-scrollbar">
          {TOOLS.map((tool) => {
            const isActive = activeTool === tool.id;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => setActiveTool(tool.id)}
                aria-label={t(tool.label)}
                aria-pressed={isActive}
                title={`${t(tool.label)} (${tool.shortcut})`}
                className={`${btn} ${
                  isActive
                    ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--on-accent)]'
                    : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)] hover:border-[var(--border)]'
                }`}
              >
                {tool.icon}
              </button>
            );
          })}

          <div className="h-px bg-[var(--border)] my-0.5 shrink-0" />

          <button
            type="button"
            onClick={() => {
              addTextLayer();
              setActiveTool('select');
            }}
            aria-label={t("Add text layer")}
            title={t("Add Text Layer")}
            className={`${btn} border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)] hover:border-[var(--border)]`}
          >
            <Type className="w-[18px] h-[18px]" />
          </button>

          <button
            type="button"
            onClick={toggleToolRailSide}
            data-testid="handedness-toggle"
            aria-label={`Dock tool rail on the ${isRight ? 'left' : 'right'} edge`}
            title={t("Handedness: dock rail Left / Right")}
            className={`${btn} border-[var(--border)] font-mono text-[10px] font-bold`}
          >
            <span className={!isRight ? 'text-[var(--amber)]' : 'text-[var(--text-muted)]'}>{t("L")}</span>
            <span className="text-[var(--border)] mx-px">/</span>
            <span className={isRight ? 'text-[var(--amber)]' : 'text-[var(--text-muted)]'}>{t("R")}</span>
          </button>

          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={t("Collapse tool rail")}
            title={t("Collapse tool rail")}
            className={`${btn} min-h-[30px] border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)]`}
          >
            <CollapseIcon className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
};
