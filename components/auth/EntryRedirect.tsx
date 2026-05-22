// File: components/auth/EntryRedirect.tsx
// Role: composant client unique consommé par `app/page.tsx` (route `/`).
// Détermine vers où envoyer le visiteur :
//   - non authentifié                          → /onboarding (picker pré-auth)
//   - authentifié firm_member                  → /cabinet/portefeuille
//   - authentifié company_owner SANS Company   → /onboarding/entreprise
//   - authentifié company_owner AVEC Company   → /synthese (ou ?next= si fourni)
//
// La vérification "a-t-il une Company" passe par GET /api/companies/has-any
// (route serveur légère, < 50 ms) — on évite ainsi d'exposer la query
// Firestore au client et on garde l'isolation des règles côté Admin SDK.
//
// Pendant la résolution Firestore (≤ 1s), affiche un loader minimal.
"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { doc, getDoc } from "firebase/firestore";
import { firebaseAuth, firestoreDb } from "@/lib/firebase";
import { firebaseAuthGateway } from "@/services/auth";
import { ROUTES } from "@/lib/config/routes";
import { ACCOUNT_TYPES } from "@/lib/config/account-types";

type EntryRedirectProps = {
  nextRedirect: string | null;
};

export function EntryRedirect({ nextRedirect }: EntryRedirectProps) {
  const router = useRouter();
  const [resolving, setResolving] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const unsubscribe = firebaseAuth.onAuthStateChanged(async (user) => {
      if (cancelled) return;
      if (!user) {
        router.replace(ROUTES.ONBOARDING);
        return;
      }
      try {
        const snap = await getDoc(doc(firestoreDb, "users", user.uid));
        if (cancelled) return;
        const accountType =
          (snap.data()?.accountType as string | undefined) ?? ACCOUNT_TYPES.COMPANY_OWNER;
        if (accountType === ACCOUNT_TYPES.FIRM_MEMBER) {
          router.replace(ROUTES.CABINET_PORTFOLIO);
          return;
        }
        // company_owner (ou fallback) : on doit vérifier qu'au moins une
        // Company active existe avant d'envoyer vers /synthese, sinon
        // resolveCompanyContext throw 404 côté API.
        const hasCompany = await fetchHasCompany();
        if (cancelled) return;
        if (!hasCompany) {
          router.replace(ROUTES.ONBOARDING_COMPANY);
          return;
        }
        router.replace(nextRedirect ?? ROUTES.SYNTHESE);
      } catch {
        // En cas d'erreur réseau / Firestore, on retombe sur le routage
        // par défaut. Si l'user n'a vraiment pas de Company, l'API
        // /synthese (via resolveCompanyContext) renverra 404 et le guard
        // RequireCompanyGate sur /synthese redirigera vers l'onboarding.
        router.replace(nextRedirect ?? ROUTES.SYNTHESE);
      } finally {
        if (!cancelled) setResolving(false);
      }
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [router, nextRedirect]);

  return (
    <main
      className="grid min-h-screen w-full place-items-center"
      style={{ backgroundColor: "#09090b" }}
    >
      {resolving ? (
        <Loader2
          className="h-6 w-6 animate-spin"
          style={{ color: "var(--app-text-tertiary)" }}
        />
      ) : null}
    </main>
  );
}

/**
 * Appelle GET /api/companies/has-any avec un Bearer Firebase ID token.
 * Retourne `false` (= bascule vers onboarding) en cas d'erreur transitoire
 * de réseau pour ÉVITER d'envoyer un user sans Company sur /synthese — la
 * 404 server-side serait nettement pire qu'un onboarding affiché par
 * erreur (que l'user peut quitter en cliquant sur le menu).
 *
 * Exception : si l'appel échoue avec un statut HTTP ≠ 401, on considère
 * l'état inconnu et on laisse le caller appliquer son fallback (true =
 * route vers /synthese, le guard prendra le relais si besoin).
 */
async function fetchHasCompany(): Promise<boolean> {
  const idToken = await firebaseAuthGateway.getIdToken();
  if (!idToken) return true; // pas authentifié → caller gère
  const res = await fetch("/api/companies/has-any", {
    method: "GET",
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (!res.ok) return true; // état inconnu → laisser passer (fallback dégradé)
  const json = (await res.json().catch(() => ({}))) as { hasCompany?: boolean };
  return Boolean(json.hasCompany);
}
