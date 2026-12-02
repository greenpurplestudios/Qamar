# Qamar — project rules

Qamar is a 100% client-side 2D animation & drawing studio: React 19 + Vite + TypeScript,
PixiJS v8 (WebGL), Zustand stores, IndexedDB (`idb`) persistence. Mobile-first; deployed to
GitHub Pages from `main` via `.github/workflows/deploy.yml`.

## Commands
- Install: `npm install --legacy-peer-deps` (same flag CI uses)
- Typecheck: `npx tsc --noEmit` (alias `npm run lint`) — must be zero errors
- Build: `npm run build` — must pass before any commit
- Tests: `npm test` (node:test via tsx; `src/engine/*.test.ts`, `src/storage/*.test.ts`)

## Hard constraints
- No server, no network APIs, no secrets. Everything runs in the browser.
- Keep `base: './'` in `vite.config.ts` (GitHub Pages sub-path). Don't use root-absolute asset URLs.
- Every new project/layer field must be optional or defaulted, round-trip through
  `src/storage/projectSerialization.ts` (`validateLayer` etc.), and get a test.

## Visual system (sharp, no bubbly shapes)
- Corners: `rounded-[2px]` max. Never `rounded-full/2xl/xl/lg/md`. 1px structural borders.
- Colours come ONLY from CSS variables in `src/index.css`; use Tailwind arbitrary values:
  `bg-[var(--bg-panel)]`, `text-[var(--text-muted)]`, `border-[var(--border)]`,
  `bg-[var(--accent)]/20`. Never hard-code hex in classNames (hex is fine for data such as
  default layer fill colours and swatches).
- Tokens: `--bg-app --bg-panel --bg-elevated --border --text-main --text-muted --accent
  --accent-soft --accent-strong --on-accent --amber --mint --rose`.
  Night = "Obsidian Studio" (default), Day = "Daylight Studio" via `<html data-theme="day">`.
- Theme state: `src/store/useThemeStore.ts` (persisted in `localStorage['qamar.theme']`);
  `index.html` applies it pre-paint. Text on solid accent uses `text-[var(--on-accent)]`.
- Section titles: `className="qamar-micro"` (10px, semibold, 0.12em tracking, uppercase).
- Timecodes/coordinates: `font-mono tabular-nums`. Sliders: `qamar-slider` (2px track, square thumb).

## Layout (`src/components/StudioWorkspace.tsx`)
- Root is locked to `100dvh` with `qamar-safe-area` + `qamar-gesture-lock`
  (`touch-action: none`, `overscroll-behavior: none`) — keep it that way.
- Top ~52%: 40px top bar (Back, name, Day/Night, Undo/Redo, Layers, Export) + stage
  (`PixiViewport`) with floating `ToolRail` (collapsible, L/R handedness) and corner controls
  (Play, Fit, 1px nudge D-pad, `AddLayerMenu`).
- Bottom ~48%: `MotionTimeline` — fixed center playhead, horizontal drag scrubs, vertical drag
  scrolls rows, pinch zooms. Tapping a layer bar opens `PropertySheet` over the timeline only.
- `PropertySheet` hosts `InspectorPanel` tabs: `transform | blend | effects | draw`.
- xl+ screens additionally dock `LayersPanel` / `InspectorPanel` beside the stage.
- Popovers that must escape stacking contexts render via `createPortal(document.body)`.
- Scroll-less clipped containers use `overflow-clip` (not `overflow-hidden`, which the browser
  can scroll programmatically and desync the timeline).

## Engine notes
- `src/engine/PixiStageEngine.ts`: pointer/gesture handling. One finger = active tool;
  a second finger cancels the in-progress stroke (`rasterCache.cancelStroke`) then pinch/pan/rotate.
  2-finger tap = Undo, 3-finger tap = Redo.
- Tools (`ToolType`): select, anchor, brush, eraser, lasso (lifts pixels to a new layer),
  eyedropper, fill (flood fill in `rasterCache.floodFill`), hand.
- Transform math lives in `src/engine/transformMath.ts` and matches Pixi's skew convention.
- Animation: `src/engine/animationEvaluator.ts` (keyframes, easing presets, loop modes
  `none|loop|pingpong|oscillate`, layer `inFrame/outFrame`, motion modifiers).
- History: call `pushHistorySnapshot(label)` once at the start of a drag, then update with
  `recordHistory=false`.
