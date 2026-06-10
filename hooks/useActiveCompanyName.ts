// File: hooks/useActiveCompanyName.ts
// Récupère le nom de l'entreprise active (= dossier sélectionné par le
// CompanySelector OU company du dirigeant). Lit directement le doc
// `companies/{companyId}` côté client — même source que celle qu'utilise
// `CompanyInfoCard` ([components/account/CompanyInfoCard.tsx]) et la même
// source logique que `/api/cabinet/companies-list` (qui sert le label
// affiché dans le dropdown header).
//
// `externalCompanyName` prime sur `name` quand présent : c'est la
// convention du CompanySelector (label affiché dans le trigger).
//
// IMPORTANT : `getUserProfile` retourne le `companyName` du PROFIL
// utilisateur — pas la raison sociale de l'entreprise active en mode
// cabinet. Pour la modale d'import budget (FIX C4), c'est bien le NOM DU
// DOSSIER ACTIF qui doit s'afficher, pas le nom du cabinet.
"use client";

import { useEffect, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { firestoreDb } from "@/lib/firebase";

export function useActiveCompanyName(
  companyId: string | null | undefined,
): string {
  const [name, setName] = useState<string>("");

  useEffect(() => {
    let cancelled = false;
    if (!companyId) {
      setName("");
      return;
    }
    void (async () => {
      try {
        const snap = await getDoc(doc(firestoreDb, "companies", companyId));
        if (cancelled) return;
        if (!snap.exists()) {
          setName("");
          return;
        }
        const data = snap.data();
        const ext =
          typeof data.externalCompanyName === "string"
            ? data.externalCompanyName.trim()
            : "";
        const base = typeof data.name === "string" ? data.name.trim() : "";
        setName(ext || base);
      } catch {
        if (!cancelled) setName("");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [companyId]);

  return name;
}
