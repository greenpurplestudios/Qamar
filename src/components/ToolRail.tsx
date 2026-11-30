import React, { useRef, useState } from 'react';
import {
  Crosshair,
  Eraser,
  FolderPlus,
  Hand,
  ImagePlus,
  MousePointer2,
  Paintbrush,
  Plus,
  Shapes,
  Sparkles,
  Type,
} from 'lucide-react';
import type { ShapeKind, ToolType } from '../types/qamar';
import { useToolStore } from '../store/useToolStore';
import { useProjectStore } from '../store/useProjectStore';

interface ToolItem {
  id: ToolType;
  label: string;
  shortcut: string;
  icon: React.ReactNode;
}

const TOOLS: ToolItem[] = [
  { id: 'select', label: 'Select & Transform', shortcut: 'V', icon: <MousePointer2 className="w-5 h-5" /> },
  { id: 'anchor', label: 'Anchor Point Pivot', shortcut: 'A', icon: <Crosshair className="w-5 h-5" /> },
  { id: 'brush', label: 'Brush', shortcut: 'B', icon: <Paintbrush className="w-5 h-5" /> },
  { id: 'eraser', label: 'Eraser', shortcut: 'E', icon: <Eraser className="w-5 h-5" /> },
  { id: 'hand', label: 'Pan Canvas', shortcut: 'H', icon: <Hand className="w-5 h-5" /> },
];

interface ToolRailProps {
  orientation?: 'vertical' | 'horizontal';
}

export const ToolRail: React.FC<ToolRailProps> = ({ orientation = 'vertical' }) => {
  const activeTool = useToolStore((s) => s.activeTool);
  const setActiveTool = useToolStore((s) => s.setActiveTool);
  const addShapeLayer = useProjectStore((s) => s.addShapeLayer);
  const addTextLayer = useProjectStore((s) => s.addTextLayer);
  const addPaintLayer = useProjectStore((s) => s.addPaintLayer);
  const addImageLayer = useProjectStore((s) => s.addImageLayer);
  const addGroupLayer = useProjectStore((s) => s.addGroupLayer);
  const setNotice = useProjectStore((s) => s.setNotice);

  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    setAddMenuOpen(false);
    if (!file) return;
    try {
      await addImageLayer(file);
    } catch {
      setNotice('Could not import that image file.');
    }
  };

  const handleAddShape = (kind: ShapeKind, color: string) => {
    addShapeLayer(kind, color);
    setActiveTool('select');
    setAddMenuOpen(false);
  };

  const isVertical = orientation === 'vertical';

  return (
    <div
      className={`relative flex ${
        isVertical
          ? 'flex-col items-center py-2.5 px-1.5 gap-1.5 w-14 border-r border-[#2A3654]'
          : 'flex-row items-center px-2 py-1.5 gap-1 overflow-x-auto border-t border-[#2A3654]'
      } bg-[#131A2A] shrink-0 select-none`}
      role="toolbar"
      aria-label="Studio tools"
    >
      {TOOLS.map((tool) => {
        const active = activeTool === tool.id;
        return (
          <button
            key={tool.id}
            type="button"
            onClick={() => setActiveTool(tool.id)}
            aria-label={tool.label}
            aria-pressed={active}
            title={`${tool.label} (${tool.shortcut})`}
            className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl transition-all shrink-0 active:scale-95 ${
              active
                ? 'bg-[#8B5CF6] text-[#F8FAFC] qamar-active-glow'
                : 'text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#1C253B]'
            }`}
          >
            {tool.icon}
          </button>
        );
      })}

      <div
        className={
          isVertical
            ? 'w-7 h-px bg-[#2A3654] my-1'
            : 'h-7 w-px bg-[#2A3654] mx-1 shrink-0'
        }
      />

      {/* Quick Add Text Layer button */}
      <button
        type="button"
        onClick={() => {
          addTextLayer();
          setActiveTool('select');
        }}
        aria-label="Add text layer"
        title="Add Text Layer (English & Arabic)"
        className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#1C253B] transition-all active:scale-95 shrink-0"
      >
        <Type className="w-5 h-5" />
      </button>

      {/* Add Layer trigger */}
      <button
        type="button"
        onClick={() => setAddMenuOpen((v) => !v)}
        aria-label="Add new layer"
        aria-expanded={addMenuOpen}
        title="Add layer (Text, Image, Shape, Paint, Group)"
        className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl border transition-all active:scale-95 shrink-0 ${
          addMenuOpen
            ? 'bg-[#8B5CF6]/20 border-[#8B5CF6] text-[#F8FAFC] qamar-active-glow'
            : 'bg-[#1C253B] border-[#2A3654] text-[#FBBF24] hover:border-[#8B5CF6]'
        }`}
      >
        <Plus className="w-5 h-5" />
      </button>

      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        aria-label="Upload image layer"
        onChange={handleImagePick}
        className="hidden"
      />

      {/* Add Layer Popover */}
      {addMenuOpen && (
        <>
          <div
            className="fixed inset-0 z-30"
            onClick={() => setAddMenuOpen(false)}
            aria-hidden="true"
          />
          <div
            className={`fixed z-40 w-64 rounded-2xl qamar-glass border border-[#2A3654] shadow-2xl p-2 space-y-1 ${
              isVertical ? 'left-16 top-24' : 'bottom-20 left-4'
            }`}
            role="menu"
            aria-label="Add layer options"
          >
            <div className="px-2.5 py-1.5 text-xs font-medium text-[#94A3B8]">
              Add Layer
            </div>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                addTextLayer();
                setActiveTool('select');
                setAddMenuOpen(false);
              }}
              className="w-full min-h-[42px] px-3 rounded-xl flex items-center gap-3 text-sm text-[#F8FAFC] hover:bg-[#1C253B] transition-colors text-left"
            >
              <Type className="w-4 h-4 text-[#F472B6] shrink-0" />
              <span>Text Layer (EN / العربية)</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => imageInputRef.current?.click()}
              className="w-full min-h-[42px] px-3 rounded-xl flex items-center gap-3 text-sm text-[#F8FAFC] hover:bg-[#1C253B] transition-colors text-left"
            >
              <ImagePlus className="w-4 h-4 text-[#8B5CF6] shrink-0" />
              <span>Image Upload</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                addPaintLayer();
                setActiveTool('brush');
                setAddMenuOpen(false);
              }}
              className="w-full min-h-[42px] px-3 rounded-xl flex items-center gap-3 text-sm text-[#F8FAFC] hover:bg-[#1C253B] transition-colors text-left"
            >
              <Paintbrush className="w-4 h-4 text-[#34D399] shrink-0" />
              <span>Blank Paint Layer</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                addGroupLayer();
                setActiveTool('select');
                setAddMenuOpen(false);
              }}
              className="w-full min-h-[42px] px-3 rounded-xl flex items-center gap-3 text-sm text-[#F8FAFC] hover:bg-[#1C253B] transition-colors text-left"
            >
              <FolderPlus className="w-4 h-4 text-[#FBBF24] shrink-0" />
              <span>Nested Group (Pre-comp)</span>
            </button>

            <div className="h-px bg-[#2A3654] my-1" />
            <div className="px-2.5 py-1 text-xs font-medium text-[#94A3B8]">
              Solid &amp; Vector Shapes
            </div>

            <div className="grid grid-cols-2 gap-1.5 px-1 pb-1">
              <button
                type="button"
                role="menuitem"
                onClick={() => handleAddShape('roundedRect', '#8B5CF6')}
                className="min-h-[38px] px-2.5 rounded-lg bg-[#131A2A] hover:bg-[#8B5CF6]/20 border border-[#2A3654] text-xs font-medium text-[#F8FAFC] flex items-center gap-1.5"
              >
                <Shapes className="w-3.5 h-3.5 text-[#8B5CF6]" />
                Rounded
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => handleAddShape('ellipse', '#34D399')}
                className="min-h-[38px] px-2.5 rounded-lg bg-[#131A2A] hover:bg-[#8B5CF6]/20 border border-[#2A3654] text-xs font-medium text-[#F8FAFC] flex items-center gap-1.5"
              >
                <span className="w-3 h-3 rounded-full bg-[#34D399]" />
                Circle
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => handleAddShape('crescent', '#FBBF24')}
                className="min-h-[38px] px-2.5 rounded-lg bg-[#131A2A] hover:bg-[#8B5CF6]/20 border border-[#2A3654] text-xs font-medium text-[#F8FAFC] flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#FBBF24]" />
                Crescent
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => handleAddShape('star', '#F472B6')}
                className="min-h-[38px] px-2.5 rounded-lg bg-[#131A2A] hover:bg-[#8B5CF6]/20 border border-[#2A3654] text-xs font-medium text-[#F8FAFC] flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#F472B6]" />
                Star
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
