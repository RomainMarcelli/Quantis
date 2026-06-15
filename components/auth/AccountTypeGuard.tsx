// File: components/auth/AccountTypeGuard.tsx
// Role: garde-fou client-side qui combine vérification d'auth Firebase +
// vérification du `users/{uid}.accountType`. Chaque page protégée déclare
// son contrat d'accès (allowed: AccountType[]) — les users avec un type
// non-autorisé sont redirigés vers leur dashboard contextuel.
//
// Modes :
//   - `allowed=[FIRM_MEMBER]`     → seuls les firm_member passent
//   - `allowed=[COMPANY_OWNER]`   → seuls les company_owner passent
//   - `publicOnly`                → seuls les NON-loggués passent (les
//                                   loggués sont redirigés vers leur
//                                   dashboard selon leur accountType)
//
// Pendant la résolution (auth + Firestore read), on rend un placeholder
// neutre — pas de flash de contenu protégé.
"use client";

import { type ReactNode, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { firebaseAuth } from "@/lib/firebase";
import { useAccountType } from "@/hooks/useAccountType";
import { ROUTES } from "@/lib/config/routes";
import { ACCOUNT_TYPES, type AccountType } from "@/lib/config/account-types";
import { resolvePostAuthDestination } from "@/lib/auth/postAuthRouter";
import { isSignupTransition } from "@/lib/auth/signupTransition";

const DEFAULT_FALLBACK: Record<AccountType, string> = {
  [ACCOUNT_TYPES.FIRM_MEMBER]: ROUTES.CABINET_PORTFOLIO,
  [ACCOUNT_TYPES.COMPANY_OWNER]: ROUTES.SYNTHESE,
};

interface AccountTypeGuardProps {
  /** Types autorisés. Vide + publicOnly=true → page accessible uniquement aux non-loggués. */
  allowed?: AccountType[];
  /** Override de la route de redirection. Sinon la fallback contextuelle est utilisée. */
  fallback?: string;
  /** Si true, redirige les users connectés AWAY (ex: /onboarding, /login). */
  publicOnly?: boolean;
  children: ReactNode;
}

export function AccountTypeGuard({
  allowed = [],
  fallback,
  publicOnly = false,
  children,
}: AccountTypeGuardProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { accountType, firmId, loading: accountLoading } = useAccountType();

  // L'état auth est suivi en parallèle. useAccountType().loading reste true
  // tant que le subscribe Firebase n'a pas tranché — donc on a un seul
  // signal (accountLoading) qui couvre les deux. Mais on garde un état
  // explicite "user connecté" pour différencier "anon vs connecté sans accountType".
  const [authedUid, setAuthedUid] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    const unsubscribe = firebaseAuth.onAuthStateChanged((user) => {
      setAuthedUid(user?.uid ?? null);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    // Attente résolution état auth + accountType.
    if (authedUid === undefined || accountLoading) return;

    // ── Mode publicOnly : redirige les users connectés vers leur dashboard ──
    // Destination déléguée au routeur unique (O2) — jamais un carrefour.
    if (publicOnly) {
      // Pendant un signup cabinet, l'utilisateur est transitoirement authentifié
      // sur /register : on NE l'éjecte PAS (sinon course avec la redirection
      // /login?verifyEmail=1 → bannière perdue). Le signup pose lui-même la
      // destination finale.
      if (isSignupTransition()) return;
      if (authedUid && accountType) {
        const dest = resolvePostAuthDestination({
          authed: true,
          accountType,
          onboardingComplete:
            accountType === ACCOUNT_TYPES.FIRM_MEMBER ? Boolean(firmId) : true,
        });
        if (pathname !== dest) {
          router.replace(dest);
        }
      }
      return;
    }

    // ── Mode protégé : auth requise + accountType doit être dans allowed ──
    if (!authedUid) {
      // Préserve la destination pour redirect post-login. On lit
      // window.location.search au lieu de useSearchParams() pour éviter de
      // forcer un Suspense boundary parent (sinon prerender static plante).
      const search =
        typeof window !== "undefined" ? window.location.search : "";
      const next = pathname
        ? `?next=${encodeURIComponent(pathname + (search || ""))}`
        : "";
      router.replace(`${ROUTES.LOGIN}${next}`);
      return;
    }

    // Si on a un user authé mais pas encore d'accountType résolu (cas rare —
    // doc Firestore en cours de création post-signup), on attend.
    if (!accountType) return;

    if (allowed.length > 0 && !allowed.includes(accountType)) {
      const dest = fallback ?? DEFAULT_FALLBACK[accountType];
      router.replace(dest);
    }
  }, [
    authedUid,
    accountType,
    firmId,
    accountLoading,
    allowed,
    fallback,
    publicOnly,
    pathname,
    router,
  ]);

  // ── Loading : auth pas encore tranchée OU accountType en cours de lecture ──
  if (authedUid === undefined || accountLoading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <p className="text-sm" style={{ color: "var(--app-text-tertiary, #6B7280)" }}>
          Chargement…
        </p>
      </div>
    );
  }

  // ── Pas de flash : on rend null pendant que le useEffect redirige ──
  if (publicOnly) {
    // Pendant un signup cabinet, l'utilisateur est transitoirement authentifié
    // sur /register : on garde la page VISIBLE et on n'éjecte pas (sinon écran
    // noir / course de redirection). Le signup pose lui-même sa destination.
    if (isSignupTransition()) return <>{children}</>;
    if (authedUid && accountType) return null;
    return <>{children}</>;
  }

  if (!authedUid) return null;
  if (!accountType) {
    // Doc Firestore pas encore prêt — placeholder de transition.
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <p className="text-sm" style={{ color: "var(--app-text-tertiary, #6B7280)" }}>
          Préparation de votre compte…
        </p>
      </div>
    );
  }
  if (allowed.length > 0 && !allowed.includes(accountType)) return null;

  return <>{children}</>;
}
