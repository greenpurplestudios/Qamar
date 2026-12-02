import { useCallback, useEffect, useRef, useState } from 'react';

interface Options {
  /** Called on drop with list indices (from → to). */
  onReorder: (from: number, to: number) => void;
  /** Scroll container to auto-scroll while dragging near its edges. */
  scrollRef?: React.RefObject<HTMLElement | null>;
  /** Hold time before the item lifts (ms). */
  delay?: number;
  disabled?: boolean;
}

interface PressState {
  pointerId: number;
  index: number;
  startX: number;
  startY: number;
  active: boolean;
  timer: number | null;
  lastX: number;
  lastY: number;
}

/**
 * Touch-first long-press drag-and-drop reordering for lists and grids.
 * Hold ~250 ms (with a 15 ms haptic tick) to lift an item, drag over others, release to drop.
 * Items are found under the finger via `data-reorder-index`, so it works for rows and grids alike.
 */
export function useLongPressReorder({ onReorder, scrollRef, delay = 250, disabled }: Options) {
  const press = useRef<PressState | null>(null);
  const raf = useRef<number | null>(null);
  const suppressClick = useRef(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const overRef = useRef<number | null>(null);
  const onReorderRef = useRef(onReorder);
  onReorderRef.current = onReorder;

  const indexAt = (x: number, y: number): number | null => {
    for (const el of document.elementsFromPoint(x, y)) {
      const idx = (el as HTMLElement).dataset?.reorderIndex;
      if (idx !== undefined) return Number(idx);
    }
    return null;
  };

  const stopScroll = () => {
    if (raf.current) cancelAnimationFrame(raf.current);
    raf.current = null;
  };

  const autoScroll = useCallback(() => {
    stopScroll();
    const st = press.current;
    const el = scrollRef?.current;
    if (!st?.active || !el) return;
    const rect = el.getBoundingClientRect();
    const edge = 48;
    const dir = st.lastY < rect.top + edge ? -1 : st.lastY > rect.bottom - edge ? 1 : 0;
    if (dir === 0) return;
    const tick = () => {
      el.scrollTop += dir * 8;
      const cur = press.current;
      if (cur?.active) {
        const idx = indexAt(cur.lastX, cur.lastY);
        if (idx !== null && idx !== overRef.current) {
          overRef.current = idx;
          setOverIndex(idx);
        }
        raf.current = requestAnimationFrame(tick);
      }
    };
    raf.current = requestAnimationFrame(tick);
  }, [scrollRef]);

  const end = useCallback((commit: boolean) => {
    const st = press.current;
    press.current = null;
    stopScroll();
    if (!st) return;
    if (st.timer) window.clearTimeout(st.timer);
    if (st.active) {
      suppressClick.current = true;
      window.setTimeout(() => {
        suppressClick.current = false;
      }, 50);
      const to = overRef.current;
      if (commit && to !== null && to !== st.index) onReorderRef.current(st.index, to);
    }
    overRef.current = null;
    setDragIndex(null);
    setOverIndex(null);
  }, []);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const st = press.current;
      if (!st || e.pointerId !== st.pointerId) return;
      st.lastX = e.clientX;
      st.lastY = e.clientY;
      if (!st.active) {
        // Moving before the hold completes means the user is scrolling/tapping, not dragging
        if (Math.hypot(e.clientX - st.startX, e.clientY - st.startY) > 8) end(false);
        return;
      }
      const idx = indexAt(e.clientX, e.clientY);
      if (idx !== null && idx !== overRef.current) {
        overRef.current = idx;
        setOverIndex(idx);
      }
      autoScroll();
    };
    const onUp = (e: PointerEvent) => {
      if (press.current && e.pointerId === press.current.pointerId) end(e.type === 'pointerup');
    };
    // Block native scrolling once an item is lifted (touch-action can't change mid-gesture)
    const onTouchMove = (e: TouchEvent) => {
      if (press.current?.active) e.preventDefault();
    };
    const onClickCapture = (e: MouseEvent) => {
      if (suppressClick.current) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('click', onClickCapture, true);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('click', onClickCapture, true);
      stopScroll();
    };
  }, [autoScroll, end]);

  const getItemProps = (index: number) => ({
    'data-reorder-index': index,
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (disabled || e.button > 0) return;
      const target = e.target as HTMLElement;
      if (target.closest('input, textarea, select, [data-no-reorder]')) return;
      const st: PressState = {
        pointerId: e.pointerId,
        index,
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        lastY: e.clientY,
        active: false,
        timer: null,
      };
      st.timer = window.setTimeout(() => {
        if (press.current !== st) return;
        st.active = true;
        overRef.current = index;
        setDragIndex(index);
        setOverIndex(index);
        try {
          navigator.vibrate?.(15);
        } catch {
          // vibration unsupported
        }
      }, delay);
      press.current = st;
    },
    onContextMenu: (e: React.MouseEvent) => {
      // Long-press on mobile would otherwise open the browser context menu
      if (press.current) e.preventDefault();
    },
  });

  return { getItemProps, dragIndex, overIndex, isDragging: dragIndex !== null };
}
