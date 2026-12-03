import React, { useEffect } from "react";
import { createPortal } from "react-dom";

interface ModalPortalProps {
  children: React.ReactNode;
  onClose?: () => void;
  /** Optional alignment: center (default) or end (right drawer) */
  align?: "center" | "end";
  /** Optional z-index class override */
  zIndexClass?: string;
}

/**
 * Renders any popup or modal directly into document.body via a React Portal.
 * This guarantees popups are always centered in the live viewport (never trapped
 * inside scrolled or transformed parents), focused on content without heavy black
 * overlays, and preserve the exact background scroll position when closed.
 */
export const ModalPortal: React.FC<ModalPortalProps> = ({
  children,
  onClose,
  align = "center",
  zIndexClass = "z-[9999]",
}) => {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && onClose) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className={`fixed inset-0 ${zIndexClass} flex ${
        align === "end"
          ? "justify-end items-stretch"
          : "items-center justify-center p-3 sm:p-4"
      } bg-slate-900/20 backdrop-blur-[3px] overflow-hidden animate-in fade-in duration-150`}
      onMouseDown={(e) => {
        if (onClose && e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      {children}
    </div>,
    document.body
  );
};
