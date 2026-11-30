# Qamar — Built for Maryam

**Qamar** is a 100% client-side, local-first 2D motion graphics, rigging, keyframe animation, and painting studio designed for mobile and tablet touchscreens (Android/Huawei Capacitor-ready, zero external backend or cloud dependencies).

## Moonlit Qamar Theme
- **Canvas Backdrop:** `#0B0F19` (Abyssal Night)
- **Panels, Toolbars & Timeline:** `#131A2A` (Twilight Indigo)
- **Elevated Cards, Modals & Active Rows:** `#1C253B` (Deep Sapphire)
- **Borders & Dividers:** `#2A3654`
- **Primary Accent:** `#8B5CF6` (Vibrant Electric Purple)
- **Secondary Accent:** `#FBBF24` (Starlight Amber)
- **Status Badges:** `#34D399` (Mint Aurora)

## Architecture
- `src/engine/` — PixiJS v8 WebGL renderer (`PixiStageEngine`), 2D hierarchy math (`transformMath`), keyframe & procedural motion evaluator (`animationEvaluator`), multilingual Canvas2D text renderer (`textRenderer`), and offscreen pixel cache (`rasterCache`).
- `src/store/` — Modular Zustand stores (`useProjectStore`, `useTimelineStore`, `useToolStore`, `useViewportStore`).
- `src/storage/` — Local IndexedDB persistence via `idb` (`db.ts`) and self-contained `.qamar.json` schema validation & export/import (`projectSerialization.ts`).
- `src/components/` — Touch-friendly studio workspace, multi-track keyframe timeline, interactive easing/wave graph editor, tabbed inspector (`Transform`, `Effects`, `Text / Style`), layers panel, and project hub.

## Phase 1 & Phase 2 Features
- **Project Hub & Local Persistence:** IndexedDB auto-save, custom resolutions, 24/30/60 FPS, transparent background option, and `.qamar.json` backup export/import.
- **PixiJS WebGL Viewport & Touch Controls:** Pinch-to-zoom, two-finger pan & rotate, transform gizmo with corner scale handles, rotation handle, draggable anchor/pivot crosshair, and 1px/10px Precision Nudge Pad.
- **Rigging, Pre-Comps & Built-in Paint:** Parent-child rigging with cycle protection, nested group pre-comps, Brush & Eraser with Alpha Lock and Undo/Redo history.
- **Multi-Track Keyframe Timeline & Onion Skinning:** Draggable `#8B5CF6` playhead, Loop, Auto-Key, pinch/button timeline scaling, Starlight Amber (`#FBBF24`) drag-to-retime keyframe diamonds, Copy/Paste keyframes, and Onion Skinning ghost frame overlays.
- **Interactive Easing & Wave/Bounce Graph Editor:** Draggable Cubic-Bezier handles plus Bounce, Elastic, Sine Wave / Oscillate, and Overshoot presets with Frequency, Amplitude, and Damping sliders and one-tap Copy/Paste Curve across layers.
- **Non-Destructive Procedural Motion Modifiers:** Stackable Swing / Pendulum, Oscillate / Float, and Wiggle / Shake modifiers per layer.
- **Multilingual Typography:** English + Arabic text layers (`Cairo`, `Tajawal`, `Amiri`, `Noto Kufi Arabic`, `Plus Jakarta Sans`, `Outfit`, `Playfair Display`, `DM Sans`) with live canvas double-tap editing, outline, drop shadow, keyframing, and parent-child rigging.
- **Flagship Studio Polish:** Custom Qamar crescent-moon + pen-nib mark, subtle `"Built for Maryam"` badge, glassmorphic floating controls, filled-track purple sliders with value pills, collapsible drawers, and Focus Mode (Hide UI / Fullscreen Canvas).
