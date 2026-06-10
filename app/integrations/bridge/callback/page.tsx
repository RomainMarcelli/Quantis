// File: app/integrations/bridge/callback/page.tsx
// Role: page de retour après la session Connect Bridge. Bridge redirige
// l'utilisateur ici une fois la SCA validée. On lance automatiquement le
// sync pour matérialiser le BankingSummary, puis on redirige vers
// /documents où l'utilisateur retrouve la card « Connecter ma banque »
// avec le statut mis à jour + l'onglet Trésorerie nouvellement disponible
// dans /analysis.
//
// Note : Bridge n'envoie pas de query params utiles côté success — la
// connexion est nominative (liée au user_email + access_token côté serveur).
// On peut donc déclencher le sync sans rien attendre.
"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Loader2, AlertCircle } from "lucide-react";
import { firebaseAuthGateway } from "@/services/auth";

type Phase = "waitingAuth" | "syncing" | "success" | "error";

// `true` si la page a été ouverte depuis un autre onglet Vyzor (pop-up
// OAuth). Sert à décider : self-close après succès / bouton "Fermer cette
// page" en cas d'erreur, plutôt que de naviguer dans cet onglet.
function isOpenedAsPopup(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return Boolean(window.opener) && !window.opener.closed;
  } catch {
    return false;
  }
}

function closeOrReturn(router: ReturnType<typeof useRouter>): void {
  if (isOpenedAsPopup()) {
    window.close();
    return;
  }
  router.replace("/documents");
}

export default function BridgeCallbackPage() {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("waitingAuth");
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<{ accounts: number; balance: number | null } | null>(
    null
  );

  useEffect(() => {
    let cancelled = false;
    let authTimeout: ReturnType<typeof setTimeout> | null = null;

    async function runSync() {
      try {
        const idToken = await firebaseAuthGateway.getIdToken();
        if (!idToken) throw new Error("Vous devez être connecté à Vyzor.");
        setPhase("syncing");
        const res = await fetch("/api/integrations/bridge/sync", {
          method: "POST",
          headers: {
            authorization: `Bearer ${idToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({}),
        });
        const json = (await res.json()) as {
          accountsCount?: number;
          totalBalance?: number;
          error?: string;
        };
        if (!res.ok) throw new Error(json.error ?? "Synchronisation impossible.");
        if (cancelled) return;
        setStats({ accounts: json.accountsCount ?? 0, balance: json.totalBalance ?? null });
        setPhase("success");
        // Self-close si on est dans le pop-up OAuth. L'onglet Vyzor
        // d'origine détecte le focus retour (visibilitychange) et
        // rafraîchit le statut Bridge tout seul.
        setTimeout(() => {
          if (!cancelled) closeOrReturn(router);
        }, 1600);
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Erreur inconnue.");
        setPhase("error");
      }
    }

    // Firebase Auth se réhydrate de façon ASYNCHRONE dans un nouvel onglet
    // (lecture IndexedDB) — appeler getIdToken() immédiatement renvoyait
    // null et déclenchait "Vous devez être connecté à Vyzor". On s'abonne
    // donc à `firebaseAuthGateway.subscribe` et on lance le sync dès que
    // le user émet une valeur non-nulle. Garde-fou : si rien après 8 s,
    // on bascule en erreur explicite.
    const initialUser = firebaseAuthGateway.getCurrentUser();
    if (initialUser) {
      void runSync();
    } else {
      const unsubscribe = firebaseAuthGateway.subscribe((u) => {
        if (cancelled || !u) return;
        unsubscribe();
        if (authTimeout) clearTimeout(authTimeout);
        void runSync();
      });
      authTimeout = setTimeout(() => {
        if (cancelled) return;
        unsubscribe();
        setError(
          "Vyzor n'a pas pu vérifier votre session dans cet onglet. Revenez sur l'onglet Vyzor d'origine et cliquez sur « Activer » pour terminer la synchronisation Bridge.",
        );
        setPhase("error");
      }, 8000);
      return () => {
        cancelled = true;
        unsubscribe();
        if (authTimeout) clearTimeout(authTimeout);
      };
    }

    return () => {
      cancelled = true;
      if (authTimeout) clearTimeout(authTimeout);
    };
  }, [router]);

  const popup = isOpenedAsPopup();

  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-10">
      <div
        className="w-full max-w-md rounded-2xl p-6 text-center"
        style={{
          backgroundColor: "rgba(15, 15, 18, 0.85)",
          backdropFilter: "blur(24px)",
          WebkitBackdropFilter: "blur(24px)",
          border: "1px solid rgba(197, 160, 89, 0.3)",
          boxShadow: "0 0 24px rgba(197, 160, 89, 0.08)",
        }}
      >
        {phase === "waitingAuth" ? (
          <>
            <Loader2
              className="mx-auto h-10 w-10 animate-spin"
              style={{ color: "#C5A059" }}
            />
            <h1 className="mt-4 text-xl font-semibold text-white">
              Vérification de votre session…
            </h1>
            <p className="mt-2 text-sm text-white/65">
              On attend la confirmation de votre connexion Vyzor avant de synchroniser.
            </p>
          </>
        ) : null}

        {phase === "syncing" ? (
          <>
            <Loader2
              className="mx-auto h-10 w-10 animate-spin"
              style={{ color: "#C5A059" }}
            />
            <h1 className="mt-4 text-xl font-semibold text-white">
              Synchronisation en cours…
            </h1>
            <p className="mt-2 text-sm text-white/65">
              On récupère vos comptes et transactions Bridge.
            </p>
          </>
        ) : null}

        {phase === "success" ? (
          <>
            <CheckCircle2 className="mx-auto h-10 w-10" style={{ color: "#22C55E" }} />
            <h1 className="mt-4 text-xl font-semibold text-white">Banque connectée !</h1>
            <p className="mt-2 text-sm text-white/65">
              {stats
                ? `${stats.accounts} compte${stats.accounts > 1 ? "s" : ""} synchronisé${stats.accounts > 1 ? "s" : ""}.`
                : "Vos données sont prêtes."}
            </p>
            <p className="mt-1 text-xs text-white/40">Redirection vers vos documents…</p>
          </>
        ) : null}

        {phase === "error" ? (
          <>
            <AlertCircle className="mx-auto h-10 w-10" style={{ color: "#EF4444" }} />
            <h1 className="mt-4 text-xl font-semibold text-white">Synchronisation échouée</h1>
            <p
              className="mt-2 rounded-lg px-3 py-2 text-sm"
              style={{
                backgroundColor: "rgba(239, 68, 68, 0.08)",
                border: "1px solid rgba(239, 68, 68, 0.3)",
                color: "#FCA5A5",
              }}
            >
              {error}
            </p>
            <button
              type="button"
              onClick={() => closeOrReturn(router)}
              className="mt-4 inline-flex items-center justify-center rounded-lg px-4 py-2 text-sm font-medium transition"
              style={{
                minHeight: 44,
                backgroundColor: "rgba(197, 160, 89, 0.15)",
                border: "1px solid rgba(197, 160, 89, 0.5)",
                color: "#C5A059",
              }}
            >
              {popup ? "Fermer cette page" : "Retour aux documents"}
            </button>
          </>
        ) : null}
      </div>
    </main>
  );
}
