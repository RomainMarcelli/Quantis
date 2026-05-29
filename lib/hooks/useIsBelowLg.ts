// File: lib/hooks/useIsBelowLg.ts
// Role: hook client unique du Lot 1 responsive. Retourne `true` quand le
// viewport est SOUS le breakpoint Tailwind `lg` (1024px), c.-à-d. mobile
// + tablette (<= 1023px).
//
// Pourquoi un hook JS et pas des classes Tailwind ? La navigation a un
// COMPORTEMENT différent selon la taille (drawer off-canvas vs sidebar
// sticky), pas seulement un style. Le composant doit donc connaître la
// taille au runtime pour piloter l'état d'ouverture, fermer au resize, etc.
// C'est le SEUL endroit où on s'autorise du JS pour le responsive — tout
// le reste de l'app reste en classes Tailwind `sm:/md:/lg:`.
//
// SSR-safe : on initialise à une valeur DÉTERMINISTE (`false` = desktop)
// pour que le markup serveur et le premier rendu client coïncident (pas
// de hydration mismatch). La vraie valeur est lue après le mount via
// `useEffect`. Conséquence : sur mobile, le tout premier paint considère
// l'écran comme desktop pendant ~1 frame — sans impact visuel car le
// drawer est masqué par défaut (`-translate-x-full`) dans les deux cas.
"use client";

import { useEffect, useState } from "react";

/** Media query correspondant à « strictement sous le breakpoint lg ». */
export const BELOW_LG_QUERY = "(max-width: 1023px)";

export function useIsBelowLg(): boolean {
  // Valeur initiale stable (desktop) — voir note SSR ci-dessus.
  const [isBelowLg, setIsBelowLg] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mql = window.matchMedia(BELOW_LG_QUERY);

    const update = () => setIsBelowLg(mql.matches);
    update(); // synchronise immédiatement après le mount

    // addEventListener("change") est le standard moderne ; on garde un
    // fallback addListener pour les vieux Safari (< 14).
    if (typeof mql.addEventListener === "function") {
      mql.addEventListener("change", update);
      return () => mql.removeEventListener("change", update);
    }
    mql.addListener(update);
    return () => mql.removeListener(update);
  }, []);

  return isBelowLg;
}
