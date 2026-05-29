// File: hooks/useEntityName.ts
// Role: résout le NOM de l'entité de rattachement de l'utilisateur — le cabinet
// (firms/{firmId}.name) pour un firm_member, l'entreprise (companies/{companyId}
// .name) pour un company_owner. Lecture autorisée côté client par les règles
// (firms : uid ∈ memberUserIds ; companies : ownerUserId == uid). Utilisé par
// AppSidebar pour afficher ce nom dans le bloc Compte, sur toutes les pages,
// plutôt que le prénom de l'utilisateur. Renvoie null tant que non résolu.
"use client";

import { useEffect, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { firestoreDb } from "@/lib/firebase";

type EntityCollection = "firms" | "companies";

export function useEntityName(
  collection: EntityCollection | null,
  id: string | null,
): string | null {
  const [name, setName] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    // Tous les setState sont dans ce callback async (jamais dans le corps direct
    // de l'effet) — lecture d'un système externe (Firestore), pas une synchro.
    void (async () => {
      if (!collection || !id) {
        if (!cancelled) setName(null);
        return;
      }
      try {
        const snap = await getDoc(doc(firestoreDb, collection, id));
        if (cancelled) return;
        const resolved = (snap.data()?.name as string | undefined)?.trim();
        setName(resolved || null);
      } catch {
        if (!cancelled) setName(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [collection, id]);

  return name;
}
