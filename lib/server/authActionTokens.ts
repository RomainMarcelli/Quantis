// lib/server/authActionTokens.ts
// Tokens d'action d'authentification MAISON (niveau 2 — full custom, sans les
// liens d'action Firebase). Même pattern que les invitations cabinet→dirigeant
// (collection Firestore + uuid v4 + expiration + usage unique), réutilisé pour :
//   - "verify_email"    : vérification d'email (TTL 24h)
//   - "reset_password"  : réinitialisation du mot de passe (TTL 1h)
//
// Le token EST le secret : pas de lecture client (Admin SDK uniquement). La
// consommation est ATOMIQUE (transaction Firestore) → pas de double usage même
// en cas de double-clic / requêtes concurrentes.
import { randomUUID } from "node:crypto";
import { Timestamp } from "firebase-admin/firestore";
import { getFirebaseAdminFirestore } from "@/lib/server/firebaseAdmin";

export type AuthActionTokenType = "verify_email" | "reset_password";

const COLLECTION = "auth_action_tokens";

// TTL par type : 24h pour la vérification d'email, 1h pour le reset (plus
// sensible → fenêtre plus courte).
const TTL_MS: Record<AuthActionTokenType, number> = {
  verify_email: 24 * 60 * 60 * 1000,
  reset_password: 60 * 60 * 1000,
};

/**
 * Crée + persiste un token d'action. Retourne le token (uuid v4) à insérer
 * dans l'URL d'action envoyée par email.
 */
export async function createAuthActionToken(input: {
  type: AuthActionTokenType;
  userId: string;
  email: string;
}): Promise<string> {
  const token = randomUUID();
  const db = getFirebaseAdminFirestore();
  await db.collection(COLLECTION).doc(token).set({
    token,
    type: input.type,
    userId: input.userId,
    email: input.email.trim().toLowerCase(),
    createdAt: Timestamp.now(),
    expiresAt: Timestamp.fromMillis(Date.now() + TTL_MS[input.type]),
    usedAt: null,
  });
  return token;
}

export type ConsumeAuthActionTokenResult =
  | { ok: true; userId: string; email: string }
  | { ok: false; reason: "not_found" | "wrong_type" | "expired" | "used" };

/**
 * Valide ET consomme un token de façon atomique : vérifie existence, type,
 * non-expiration, non-utilisation, puis pose `usedAt = now` dans la même
 * transaction. Un token ne peut donc être consommé qu'une seule fois.
 */
export async function consumeAuthActionToken(input: {
  token: string;
  expectedType: AuthActionTokenType;
}): Promise<ConsumeAuthActionTokenResult> {
  const token = input.token.trim();
  if (!token) return { ok: false, reason: "not_found" };

  const db = getFirebaseAdminFirestore();
  const ref = db.collection(COLLECTION).doc(token);

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return { ok: false, reason: "not_found" } as const;
    const data = snap.data() ?? {};
    if (data.type !== input.expectedType) return { ok: false, reason: "wrong_type" } as const;
    if (data.usedAt) return { ok: false, reason: "used" } as const;
    const expiresAtMs = (data.expiresAt as Timestamp | undefined)?.toMillis?.() ?? 0;
    if (expiresAtMs < Date.now()) return { ok: false, reason: "expired" } as const;

    tx.update(ref, { usedAt: Timestamp.now() });
    return {
      ok: true,
      userId: String(data.userId ?? ""),
      email: String(data.email ?? ""),
    } as const;
  });
}
