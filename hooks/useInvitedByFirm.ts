// File: hooks/useInvitedByFirm.ts
// Role: détecte si le company_owner courant a été créé via une invitation
// cabinet (champ users/{uid}.invitedByFirmId écrit par /api/invite/accept).
//
// Cas d'usage : un user invité a sa connexion comptable gérée par son
// cabinet. On lui masque le wizard "ajouter une source" pour ne pas qu'il
// crée une connexion en doublon — le cabinet pilote ce qu'il voit.
//
// Le hook reste léger : un seul read Firestore au mount, pas de subscribe.
// Si plus tard l'invitation devient mutable, on basculera sur onSnapshot.
"use client";

import { useEffect, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { firebaseAuth, firestoreDb } from "@/lib/firebase";

interface InvitedByFirmState {
  isInvitedByFirm: boolean;
  firmId: string | null;
  loading: boolean;
}

export function useInvitedByFirm(): InvitedByFirmState {
  const [state, setState] = useState<InvitedByFirmState>({
    isInvitedByFirm: false,
    firmId: null,
    loading: true,
  });

  useEffect(() => {
    let cancelled = false;
    const unsubscribe = firebaseAuth.onAuthStateChanged(async (user) => {
      if (cancelled) return;
      if (!user) {
        setState({ isInvitedByFirm: false, firmId: null, loading: false });
        return;
      }
      try {
        const snap = await getDoc(doc(firestoreDb, "users", user.uid));
        if (cancelled) return;
        const data = snap.data() ?? {};
        const fid =
          typeof data.invitedByFirmId === "string" && data.invitedByFirmId.length > 0
            ? data.invitedByFirmId
            : null;
        setState({ isInvitedByFirm: fid !== null, firmId: fid, loading: false });
      } catch {
        if (!cancelled) {
          setState({ isInvitedByFirm: false, firmId: null, loading: false });
        }
      }
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  return state;
}
