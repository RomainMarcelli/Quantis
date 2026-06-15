// File: components/auth/EntryRedirect.tsx
// Role: composant client unique consommé par `app/page.tsx` (route `/`).
// Source d'entrée unique : délègue la destination au routeur unique
// `resolvePostAuthDestination` (lib/auth/postAuthRouter, décision O2).
//   - non authentifié → rend la PAGE D'ACCÈS (login / créer un compte) sur `/`,
//     jamais un carrefour de type de compte (O1).
//   - authentifié     → redirige vers la destination calculée par le routeur
//     ({ accountType, onboardingComplete }), ou le deep-link ?next= si fourni.
"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { doc, getDoc } from "firebase/firestore";
import { firebaseAuth, firestoreDb } from "@/lib/firebase";
import { ACCOUNT_TYPES, type AccountType } from "@/lib/config/account-types";
import { resolvePostAuthDestination } from "@/lib/auth/postAuthRouter";
import { applyAccountSetup } from "@/lib/auth/applyAccountSetup";
import { fetchPendingInviteForCurrentUser } from "@/lib/auth/pendingInvite";
import { ROUTES } from "@/lib/config/routes";
import { writeActiveCompanyToStorage } from "@/lib/stores/activeCompanyStore";
import { VyzorLoginPage } from "@/components/auth/VyzorLoginPage";

type EntryRedirectProps = {
  nextRedirect: string | null;
};

export function EntryRedirect({ nextRedirect }: EntryRedirectProps) {
  const router = useRouter();
  const [phase, setPhase] = useState<"loading" | "anon" | "redirecting">("loading");

  useEffect(() => {
    let cancelled = false;
    const unsubscribe = firebaseAuth.onAuthStateChanged(async (user) => {
      if (cancelled) return;
      if (!user) {
        // Non authentifié → on rend la page d'accès en place (pas de redirect
        // vers un carrefour).
        setPhase("anon");
        return;
      }

      let accountType: AccountType | null = null;
      let onboardingComplete = false;
      try {
        const snap = await getDoc(doc(firestoreDb, "users", user.uid));
        const data = snap.data() ?? {};
        accountType =
          data.accountType === ACCOUNT_TYPES.FIRM_MEMBER
            ? ACCOUNT_TYPES.FIRM_MEMBER
            : data.accountType === ACCOUNT_TYPES.COMPANY_OWNER
              ? ACCOUNT_TYPES.COMPANY_OWNER
              : null;
        onboardingComplete =
          accountType === ACCOUNT_TYPES.FIRM_MEMBER
            ? Boolean(data.firmId)
            : accountType === ACCOUNT_TYPES.COMPANY_OWNER
              ? Boolean(data.companyId)
              : false;
      } catch {
        /* defaults — le routeur tranchera une destination déterministe. */
      }
      if (cancelled) return;

      // Compte authentifié SANS accountType : DEUX cas distincts.
      //  1) Une invitation entreprise est EN ATTENTE pour cet email → c'est un
      //     dirigeant à activer, PAS un cabinet. On route vers /activate (fix
      //     du bug « invité créé comme cabinet »).
      //  2) Sinon → cabinet dont la création de Firm n'a pas abouti : on
      //     (re)crée la Firm puis on route en cabinet.
      if (!accountType) {
        const pending = await fetchPendingInviteForCurrentUser();
        if (cancelled) return;
        if (pending) {
          setPhase("redirecting");
          router.replace(ROUTES.ACTIVATE(pending.token));
          return;
        }
        try {
          await applyAccountSetup();
        } catch {
          /* best-effort : on route quand même vers la reprise onboarding cabinet */
        }
        if (cancelled) return;
        setPhase("redirecting");
        router.replace(ROUTES.CABINET_PORTFOLIO);
        return;
      }

      // Pour un firm_member, on consulte l'API "landing-target" qui décide si
      // un dossier doit être amorcé (Company avec analyses → /synthese direct,
      // skip portefeuille). Best-effort : en cas d'échec, on retombe sur le
      // routage historique (portefeuille).
      let firmRecentCompanyId: string | null = null;
      if (accountType === ACCOUNT_TYPES.FIRM_MEMBER && onboardingComplete) {
        try {
          const idToken = await user.getIdToken();
          const res = await fetch("/api/cabinet/landing-target", {
            headers: { Authorization: `Bearer ${idToken}` },
            cache: "no-store",
          });
          if (res.ok) {
            const data: { recentCompanyId?: string | null } = await res.json();
            firmRecentCompanyId =
              typeof data.recentCompanyId === "string" && data.recentCompanyId.length > 0
                ? data.recentCompanyId
                : null;
          }
        } catch {
          /* best-effort : fallback portefeuille */
        }
      }
      if (cancelled) return;

      // Si on a une Company à amorcer, on persiste l'activeCompanyId AVANT le
      // router.replace pour que /synthese la lise directement à l'hydratation.
      if (firmRecentCompanyId) {
        writeActiveCompanyToStorage(firmRecentCompanyId);
      }

      const dest =
        nextRedirect && nextRedirect.startsWith("/")
          ? nextRedirect
          : resolvePostAuthDestination({
              authed: true,
              accountType,
              onboardingComplete,
              firmRecentCompanyId,
            });
      setPhase("redirecting");
      router.replace(dest);
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [router, nextRedirect]);

  if (phase === "anon") {
    // Page d'accès unique (Se connecter / Créer un compte → /cabinet/setup ;
    // Google réservé). Le deep-link ?next= est honoré après connexion.
    return <VyzorLoginPage postLoginRedirect={nextRedirect ?? ""} />;
  }

  return (
    <main
      className="grid min-h-screen w-full place-items-center"
      style={{ backgroundColor: "#09090b" }}
    >
      <Loader2 className="h-6 w-6 animate-spin" style={{ color: "var(--app-text-tertiary)" }} />
    </main>
  );
}
