import React, { useRef, useEffect, useState } from "react";

interface SmoothHorizontalMenuProps {
  storageKey: string;
  activeId?: string;
  as?: "div" | "nav";
  className?: string;
  children: React.ReactNode;
}

/**
 * Horizontal menu container with:
 * - Exact horizontal scroll position persistence (sessionStorage)
 * - Gentle, smooth active-item centering when switching options
 * - Silky touch swipe, mouse drag-to-slide with soft momentum glide, and wheel-to-slide
 */
export const SmoothHorizontalMenu: React.FC<SmoothHorizontalMenuProps> = ({
  storageKey,
  activeId,
  as = "div",
  className = "",
  children,
}) => {
  const containerRef = useRef<HTMLElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const dragState = useRef({
    active: false,
    moved: false,
    startX: 0,
    startScrollLeft: 0,
    lastX: 0,
    lastTime: 0,
    velocity: 0,
    rafId: 0,
  });

  const fullKey = `cm_hmenu_${storageKey}`;

  // 1. Restore exact horizontal scroll position on mount
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const saved = Number(sessionStorage.getItem(fullKey) || "NaN");
    if (!Number.isNaN(saved) && saved >= 0) {
      requestAnimationFrame(() => {
        if (containerRef.current) {
          containerRef.current.scrollLeft = saved;
        }
      });
    }
    return () => {
      if (dragState.current.rafId) {
        cancelAnimationFrame(dragState.current.rafId);
      }
    };
  }, [fullKey]);

  // 2. Gently glide active menu option into comfortable view when activeId changes
  const hasMountedRef = useRef(false);
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !activeId) return;

    // On initial mount, respect the exact restored scroll position unless the active item is completely out of view
    const target = el.querySelector<HTMLElement>(`[data-menu-id="${CSS.escape(activeId)}"]`);
    if (!target) {
      hasMountedRef.current = true;
      return;
    }

    const containerRect = el.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    const isOutOfView =
      targetRect.left < containerRect.left + 8 ||
      targetRect.right > containerRect.right - 8;

    if (hasMountedRef.current || isOutOfView) {
      const targetCenter =
        target.offsetLeft - el.clientWidth / 2 + target.offsetWidth / 2;
      const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
      const clamped = Math.max(0, Math.min(maxScroll, targetCenter));
      el.scrollTo({
        left: clamped,
        behavior: hasMountedRef.current ? "smooth" : ("instant" as ScrollBehavior),
      });
    }

    hasMountedRef.current = true;
  }, [activeId]);

  const persistScroll = () => {
    const el = containerRef.current;
    if (!el) return;
    try {
      sessionStorage.setItem(fullKey, String(Math.round(el.scrollLeft)));
    } catch {}
  };

  // 3. Soft momentum glide after mouse drag release
  const startMomentum = () => {
    const el = containerRef.current;
    if (!el) return;
    const step = () => {
      if (Math.abs(dragState.current.velocity) < 0.35) {
        dragState.current.velocity = 0;
        dragState.current.rafId = 0;
        persistScroll();
        return;
      }
      el.scrollLeft -= dragState.current.velocity;
      dragState.current.velocity *= 0.92;
      dragState.current.rafId = requestAnimationFrame(step);
    };
    dragState.current.rafId = requestAnimationFrame(step);
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    const el = containerRef.current;
    if (!el || e.button !== 0) return;
    if (el.scrollWidth <= el.clientWidth) return;

    if (dragState.current.rafId) {
      cancelAnimationFrame(dragState.current.rafId);
      dragState.current.rafId = 0;
    }

    dragState.current.active = true;
    dragState.current.moved = false;
    dragState.current.startX = e.clientX;
    dragState.current.startScrollLeft = el.scrollLeft;
    dragState.current.lastX = e.clientX;
    dragState.current.lastTime = performance.now();
    dragState.current.velocity = 0;
    setIsDragging(true);
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    const el = containerRef.current;
    if (!el || !dragState.current.active) return;

    const dx = e.clientX - dragState.current.startX;
    if (Math.abs(dx) > 6) {
      dragState.current.moved = true;
    }
    if (!dragState.current.moved) return;

    const now = performance.now();
    const dt = Math.max(1, now - dragState.current.lastTime);
    const deltaX = e.clientX - dragState.current.lastX;
    dragState.current.velocity = (deltaX / dt) * 14;
    dragState.current.lastX = e.clientX;
    dragState.current.lastTime = now;

    el.scrollLeft = dragState.current.startScrollLeft - dx;
  };

  const endDrag = () => {
    if (!dragState.current.active) return;
    dragState.current.active = false;
    setIsDragging(false);
    if (dragState.current.moved) {
      startMomentum();
      // Reset moved flag after click phase so dragging doesn't trigger button clicks
      setTimeout(() => {
        dragState.current.moved = false;
      }, 40);
    }
  };

  const handleClickCapture = (e: React.MouseEvent) => {
    if (dragState.current.moved) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  // 4. Gentle vertical mouse wheel -> horizontal slide
  const handleWheel = (e: React.WheelEvent) => {
    const el = containerRef.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      el.scrollBy({ left: e.deltaY * 0.85, behavior: "smooth" });
    }
  };

  const Tag = as;

  return (
    <Tag
      ref={containerRef as any}
      onScroll={persistScroll}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={endDrag}
      onMouseLeave={endDrag}
      onClickCapture={handleClickCapture}
      onWheel={handleWheel}
      style={{ WebkitOverflowScrolling: "touch" }}
      className={`${className} touch-pan-x overscroll-x-contain select-none ${
        isDragging ? "cursor-grabbing" : "cursor-grab"
      }`}
    >
      {children}
    </Tag>
  );
};
