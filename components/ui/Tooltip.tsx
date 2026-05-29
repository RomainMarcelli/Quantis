// File: components/ui/Tooltip.tsx
// Role: petit tooltip réutilisable, cohérent DA. Apparaît au survol ET au focus
// clavier du trigger. Rendu via createPortal (échappe aux overflow:hidden des
// cards) avec fond opaque (var(--app-card-bg)) et position fixed calculée depuis
// le trigger. Accessible : role="tooltip" + aria-describedby.
"use client";

import {
  cloneElement,
  isValidElement,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

type TooltipProps = {
  /** Texte/contenu affiché dans la bulle. */
  content: ReactNode;
  /** Élément déclencheur (doit accepter ref + handlers — un bouton/span). */
  children: ReactElement;
  /** Côté d'apparition. Défaut "top". */
  placement?: "top" | "bottom";
};

export function Tooltip({ content, children, placement = "top" }: TooltipProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const tooltipId = useId();

  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const top = placement === "top" ? rect.top - 8 : rect.bottom + 8;
      setPos({ top, left: rect.left + rect.width / 2 });
    };
    update();
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [open, placement]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const show = () => setOpen(true);
  const hide = () => setOpen(false);

  const trigger = isValidElement(children)
    ? cloneElement(children as ReactElement<Record<string, unknown>>, {
        ref: (node: HTMLElement | null) => {
          triggerRef.current = node;
          const { ref } = children as unknown as { ref?: unknown };
          if (typeof ref === "function") ref(node);
          else if (ref && typeof ref === "object") {
            (ref as { current: HTMLElement | null }).current = node;
          }
        },
        onMouseEnter: show,
        onMouseLeave: hide,
        onFocus: show,
        onBlur: hide,
        "aria-describedby": tooltipId,
      })
    : children;

  const bubble =
    open && pos && typeof document !== "undefined"
      ? createPortal(
          <div
            id={tooltipId}
            role="tooltip"
            className="pointer-events-none fixed z-[9999] max-w-[240px] rounded-lg px-2.5 py-1.5 text-[11px] leading-snug shadow-2xl"
            style={{
              top: pos.top,
              left: pos.left,
              transform: `translate(-50%, ${placement === "top" ? "-100%" : "0"})`,
              backgroundColor: "var(--app-card-bg)",
              border: "1px solid var(--app-border-strong)",
              color: "var(--app-text-primary)",
            }}
          >
            {content}
          </div>,
          document.body
        )
      : null;

  return (
    <>
      {trigger}
      {bubble}
    </>
  );
}
