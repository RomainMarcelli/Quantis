// File: lib/stores/mobileNavStore.tsx
// Role: état partagé d'ouverture du drawer de navigation mobile (Lot 1
// responsive). Le bouton burger vit dans AppHeader, le drawer vit dans
// AppSidebar — deux composants rendus séparément dans chaque page (pas de
// parent commun proche). Un Context monté au layout racine est le point
// commun le plus propre, et reste cohérent avec le pattern existant
// `ActiveCompanyProvider` (audit-sprint-C : « React Context, pas zustand »).
//
// On évite ainsi le prop-drilling sur les 7 vues qui montent header +
// sidebar.
"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

interface MobileNavContextValue {
  isOpen: boolean;
  open: () => void;
  close: () => void;
  toggle: () => void;
}

const MobileNavContext = createContext<MobileNavContextValue | null>(null);

export function MobileNavProvider({ children }: { children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);

  const open = useCallback(() => setIsOpen(true), []);
  const close = useCallback(() => setIsOpen(false), []);
  const toggle = useCallback(() => setIsOpen((v) => !v), []);

  const value = useMemo(
    () => ({ isOpen, open, close, toggle }),
    [isOpen, open, close, toggle]
  );

  return (
    <MobileNavContext.Provider value={value}>
      {children}
    </MobileNavContext.Provider>
  );
}

/**
 * Hook de consommation. Retourne un fallback no-op si appelé hors Provider
 * — évite de crasher un composant partagé rendu dans un contexte de test
 * isolé ou une page qui ne monte pas le provider.
 */
export function useMobileNav(): MobileNavContextValue {
  const ctx = useContext(MobileNavContext);
  if (ctx) return ctx;
  return {
    isOpen: false,
    open: () => {},
    close: () => {},
    toggle: () => {},
  };
}
