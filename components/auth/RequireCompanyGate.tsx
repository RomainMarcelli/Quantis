// File: components/auth/RequireCompanyGate.tsx
// Role: guard client qui exige qu'un company_owner ait AU MOINS une Company
// active avant de rendre les enfants. Si l'user n'en a pas, redirige vers
// /onboarding/entreprise.
//
// À placer SOUS un <AuthGate> (qui garantit l'user authentifié) et au-dessus
// du contenu protégé. Exemple type sur /synthese :
//   <AuthGate>
//     <RequireCompanyGate>
//       <SyntheseView />
//     </RequireCompanyGate>
//   </AuthGate>
//
// Skip volontairement les firm_members : un firm_member n'est jamais le
// propriétaire d'une Company personnelle, son parcours passe par
// /cabinet/*. Si un firm_member atterrit ici par URL directe, on l'envoie
// vers son portefeuille.
//
// ─── Sécurité fail-CLOSED (post-bug 2026-05) ──────────────────────────
//
// La version précédente du guard rendait `children` dès qu'une erreur
// transitoire survenait (getDoc/fetch throw, !res.ok, etc.) — l'idée
// "fail-open" était d'éviter de bloquer un user légitime sur une panne
// réseau. Conséquence réelle : pour un user sans Company, n'importe
// quelle erreur intermédiaire (token pas encore propagé, perms Firestore
// non-prêtes après signup, has-any 401/500 cold-start) → enfants rendus
// → l'user accède à des pages qui throw 404 derrière. INACCEPTABLE.
//
// Nouveau contrat strict :
//   - status "checking" tant qu'aucune décision n'est prise → loader
//   - status "granted"  uniquement si on a OBSERVÉ `hasCompany === true`
//     (ou cache positif explicite). Seul état où `children` est rendu.
//   - status "denied"   pour TOUTE autre situation (error, !res.ok,
//     hasCompany !== true, token absent…) → redirection + loader.
//     `children` n'est JAMAIS rendu.
//
// Coût du fail-closed : un user valide qui rencontre un blip réseau
// peut être redirigé vers /onboarding/entreprise. Conséquence
// supportable — la route /api/companies/create est idempotente (renvoie
// la Company existante avec alreadyExisted=true), donc même un submit
// accidentel sur l'onboarding ne crée pas de doublon.
"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { doc, getDoc } from "firebase/firestore";
import { firebaseAuth, firestoreDb } from "@/lib/firebase";
import { firebaseAuthGateway } from "@/services/auth";
import { ROUTES } from "@/lib/config/routes";
import { ACCOUNT_TYPES } from "@/lib/config/account-types";
import { VyzorLoader } from "@/components/ui/VyzorLoader";

type Status = "checking" | "granted" | "denied";

// ─── Cache module-level "has-any" ──────────────────────────────────────
//
// Une fois qu'on sait qu'un user (uid donné) a une Company, on évite de
// reposer la question à chaque navigation. Le cache est :
//   - clé par uid (un changement d'user via signOut/signIn invalide
//     mécaniquement puisque uid ≠ cache key)
//   - TTL court (5 minutes) pour récupérer un état frais en cas de
//     création/archivage de Company entre deux pages
//   - on NE cache que les "true" (présence d'une Company), pas les
//     "false" : si l'user vient de créer sa première Company sur
//     /onboarding/entreprise, on doit pouvoir la voir immédiatement
//     dans le guard suivant — un faux négatif caché aurait renvoyé
//     l'user en boucle vers /onboarding/entreprise.

const HAS_COMPANY_TTL_MS = 5 * 60 * 1000;

type CacheEntry = { value: true; expiresAt: number };
const hasCompanyCache = new Map<string, CacheEntry>();

export function clearHasCompanyCache(uid?: string): void {
  if (uid) hasCompanyCache.delete(uid);
  else hasCompanyCache.clear();
}

function readHasCompanyCache(uid: string): boolean {
  const entry = hasCompanyCache.get(uid);
  if (!entry) return false;
  if (entry.expiresAt < Date.now()) {
    hasCompanyCache.delete(uid);
    return false;
  }
  return entry.value;
}

function writeHasCompanyCache(uid: string): void {
  hasCompanyCache.set(uid, { value: true, expiresAt: Date.now() + HAS_COMPANY_TTL_MS });
}

/**
 * Détermine si l'user `uid` a au moins une Company active. Exportée pour
 * permettre les tests directs (l'effet React du composant utilise cette
 * fonction). Retourne strictement "granted" si l'API a confirmé
 * `hasCompany === true`, sinon "denied" pour TOUTE autre situation.
 */
export async function verifyHasCompany(
  uid: string
): Promise<"granted" | "denied"> {
  if (readHasCompanyCache(uid)) return "granted";

  let idToken: string | null;
  try {
    idToken = await firebaseAuthGateway.getIdToken();
  } catch {
    return "denied";
  }
  if (!idToken) return "denied";

  let res: Response;
  try {
    res = await fetch("/api/companies/has-any", {
      method: "GET",
      headers: { Authorization: `Bearer ${idToken}` },
      cache: "no-store",
    });
  } catch {
    return "denied";
  }
  if (!res.ok) return "denied";

  let json: unknown;
  try {
    json = await res.json();
  } catch {
    return "denied";
  }
  const hasCompany =
    typeof json === "object" &&
    json !== null &&
    (json as { hasCompany?: unknown }).hasCompany === true;
  if (!hasCompany) return "denied";

  writeHasCompanyCache(uid);
  return "granted";
}

interface Props {
  children: ReactNode;
  /** Surcharge optionnelle du fallback de chargement. */
  loadingFallback?: ReactNode;
}

export function RequireCompanyGate({ children, loadingFallback }: Props) {
  const router = useRouter();
  const [status, setStatus] = useState<Status>("checking");

  useEffect(() => {
    let cancelled = false;

    function denyAndRedirect(target: string): void {
      if (cancelled) return;
      setStatus("denied");
      router.replace(target);
    }

    async function resolveAccountType(uid: string): Promise<string> {
      try {
        const snap = await getDoc(doc(firestoreDb, "users", uid));
        return (
          (snap.data()?.accountType as string | undefined) ??
          ACCOUNT_TYPES.COMPANY_OWNER
        );
      } catch {
        // Échec de lecture users/{uid} : on prend le fallback
        // company_owner et on laisse la décision réelle au check
        // has-any (qui est notre source de vérité). Ne PAS fail-open.
        return ACCOUNT_TYPES.COMPANY_OWNER;
      }
    }

    const unsubscribe = firebaseAuth.onAuthStateChanged(async (user) => {
      if (cancelled) return;
      if (!user) {
        // Pas d'user → on laisse AuthGate parent rediriger vers /login.
        // On reste en "checking" pour ne PAS rendre `children`.
        setStatus("checking");
        return;
      }

      const accountType = await resolveAccountType(user.uid);
      if (cancelled) return;

      if (accountType === ACCOUNT_TYPES.FIRM_MEMBER) {
        denyAndRedirect(ROUTES.CABINET_PORTFOLIO);
        return;
      }

      const verdict = await verifyHasCompany(user.uid);
      if (cancelled) return;

      if (verdict === "denied") {
        denyAndRedirect(ROUTES.ONBOARDING_COMPANY);
        return;
      }
      setStatus("granted");
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [router]);

  // STRICT : on ne rend `children` QUE si status === "granted". Tout
  // autre état (checking | denied) → loader bloquant.
  if (status !== "granted") {
    return loadingFallback ?? <VyzorLoader fullScreen={false} />;
  }

  return <>{children}</>;
}
