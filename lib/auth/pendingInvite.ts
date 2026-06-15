// File: lib/auth/pendingInvite.ts
// Helper client : récupère l'invitation entreprise EN ATTENTE de l'utilisateur
// courant (via /api/invite/pending-for-me). Utilisé par le routage post-auth
// (EntryRedirect, VyzorLoginPage) pour NE JAMAIS transformer un invité en
// cabinet : si une invitation est en attente, on route vers /activate au lieu
// de provisionner une Firm.
"use client";

import { firebaseAuth } from "@/lib/firebase";

export type PendingInvite = { token: string; companyName: string };

/** Retourne l'invitation en attente du user courant, ou `null`. Best-effort. */
export async function fetchPendingInviteForCurrentUser(): Promise<PendingInvite | null> {
  try {
    const user = firebaseAuth.currentUser;
    if (!user) return null;
    const idToken = await user.getIdToken();
    const res = await fetch("/api/invite/pending-for-me", {
      headers: { Authorization: `Bearer ${idToken}` },
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { pending?: boolean; token?: string; companyName?: string };
    if (data?.pending && typeof data.token === "string" && data.token) {
      return { token: data.token, companyName: data.companyName ?? "" };
    }
    return null;
  } catch {
    return null;
  }
}
