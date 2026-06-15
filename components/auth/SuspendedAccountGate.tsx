// File: components/auth/SuspendedAccountGate.tsx
// Role: GARDE GLOBALE côté entreprise (company_owner). Surveille en temps réel
// le statut de SA company. Si le cabinet l'a SUSPENDUE (status "suspended") ou
// FERMÉE (status "closed", cabinet supprimé), affiche un POPUP BLOQUANT qui
// recouvre toute l'app — l'entreprise ne peut plus rien faire jusqu'à
// réactivation (par le cabinet).
//
// - suspended → message + bouton « Demander la réactivation » (mail au cabinet,
//   le cabinet seul réactive) + déconnexion.
// - closed    → message définitif (données perdues, cabinet supprimé) + déconnexion.
//
// Monté une seule fois dans le layout racine. No-op pour les non-loggués, les
// firm_member, et les entreprises actives → ne gêne jamais le flux normal.
//
// Lecture du statut : onSnapshot direct sur companies/{id} (les Firestore rules
// autorisent l'owner à lire sa company) → la réactivation par le cabinet fait
// disparaître le popup en temps réel, sans rechargement.
"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { doc, onSnapshot } from "firebase/firestore";
import { Ban, Check, Loader2, LockKeyhole, LogOut, RotateCcw } from "lucide-react";
import { firebaseAuth, firestoreDb } from "@/lib/firebase";
import { useAccountType } from "@/hooks/useAccountType";
import { ACCOUNT_TYPES } from "@/lib/config/account-types";
import { ROUTES } from "@/lib/config/routes";
import { resolveBlockingStatus, type BlockingAccessStatus } from "@/lib/company/accessGate";

type BlockingStatus = BlockingAccessStatus;
type RequestState = "idle" | "sending" | "sent" | "error";

export function SuspendedAccountGate() {
  const { accountType, companyId, loading } = useAccountType();
  const [status, setStatus] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  // Abonnement temps réel au statut de la company de l'entreprise.
  useEffect(() => {
    if (loading) return;
    if (accountType !== ACCOUNT_TYPES.COMPANY_OWNER || !companyId) {
      setStatus(null);
      return;
    }
    const ref = doc(firestoreDb, "companies", companyId);
    const unsubscribe = onSnapshot(
      ref,
      (snap) => {
        const data = snap.data();
        setStatus(typeof data?.status === "string" ? data.status : null);
      },
      () => setStatus(null) // erreur de lecture → ne bloque pas (fail-open)
    );
    return unsubscribe;
  }, [accountType, companyId, loading]);

  const blocking: BlockingStatus | null = useMemo(() => resolveBlockingStatus(status), [status]);

  if (!mounted || !blocking) return null;

  return createPortal(<GateOverlay variant={blocking} />, document.body);
}

function GateOverlay({ variant }: { variant: BlockingStatus }) {
  const [requestState, setRequestState] = useState<RequestState>("idle");
  const [message, setMessage] = useState<string | null>(null);

  async function handleRequestReactivation() {
    setRequestState("sending");
    setMessage(null);
    try {
      const user = firebaseAuth.currentUser;
      if (!user) throw new Error("Session expirée. Reconnectez-vous.");
      const idToken = await user.getIdToken();
      const res = await fetch("/api/company/request-reactivation", {
        method: "POST",
        headers: { Authorization: `Bearer ${idToken}` },
        cache: "no-store",
      });
      const payload = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        message?: string;
        error?: string;
      };
      if (res.ok) {
        setRequestState("sent");
        return;
      }
      // 429 cooldown : on considère la demande comme « déjà partie » côté UX.
      if (res.status === 429) {
        setRequestState("sent");
        setMessage(payload.message ?? null);
        return;
      }
      setRequestState("error");
      setMessage(payload.message ?? "Échec de l'envoi. Réessayez ou contactez votre cabinet.");
    } catch (error) {
      setRequestState("error");
      setMessage(error instanceof Error ? error.message : "Échec de l'envoi.");
    }
  }

  async function handleLogout() {
    try {
      await firebaseAuth.signOut();
    } finally {
      if (typeof window !== "undefined") window.location.assign(ROUTES.LOGIN);
    }
  }

  const isSuspended = variant === "suspended";

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="gate-title"
      className="fixed inset-0 z-[9999] flex items-center justify-center p-4"
      style={{ backgroundColor: "var(--app-overlay)", backdropFilter: "blur(6px)" }}
    >
      <div
        className="precision-card w-full max-w-md rounded-2xl p-7"
        style={{
          backgroundColor: "var(--app-card-bg)",
          border: "1px solid var(--app-border-strong)",
          boxShadow: "0 24px 60px rgb(0 0 0 / 45%)",
        }}
      >
        <div
          className="flex h-12 w-12 items-center justify-center rounded-xl"
          style={{
            backgroundColor: "color-mix(in srgb, var(--app-danger) 12%, transparent)",
            border: "1px solid color-mix(in srgb, var(--app-danger) 35%, transparent)",
            color: "var(--app-danger)",
          }}
        >
          {isSuspended ? <Ban size={22} /> : <LockKeyhole size={22} />}
        </div>

        <h2
          id="gate-title"
          className="mt-4 text-lg font-semibold"
          style={{ color: "var(--app-text-primary)" }}
        >
          {isSuspended ? "Accès suspendu par votre cabinet" : "Accès fermé"}
        </h2>

        <div className="mt-2 space-y-2 text-sm" style={{ color: "var(--app-text-secondary)" }}>
          {isSuspended ? (
            <>
              <p>
                Votre cabinet comptable a suspendu votre accès à Vyzor. Vos données sont
                conservées et seront de nouveau disponibles dès la réactivation.
              </p>
              <p>
                Seul votre cabinet peut réactiver votre accès. Envoyez-lui une demande
                ci-dessous, ou contactez-le directement.
              </p>
            </>
          ) : (
            <p>
              Votre cabinet comptable a supprimé son compte. L'accès à cet espace est
              définitivement fermé et les données associées ne sont plus disponibles.
            </p>
          )}
        </div>

        {message ? (
          <p
            className="mt-3 text-[13px]"
            style={{
              color: requestState === "error" ? "var(--app-danger)" : "var(--app-text-tertiary)",
            }}
          >
            {message}
          </p>
        ) : null}

        <div className="mt-6 flex flex-col gap-2.5">
          {isSuspended ? (
            requestState === "sent" ? (
              <div
                className="flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm"
                style={{
                  backgroundColor: "color-mix(in srgb, var(--app-success) 10%, transparent)",
                  border: "1px solid color-mix(in srgb, var(--app-success) 30%, transparent)",
                  color: "var(--app-success)",
                  minHeight: 44,
                }}
              >
                <Check size={16} />
                Demande envoyée à votre cabinet.
              </div>
            ) : (
              <button
                type="button"
                onClick={handleRequestReactivation}
                disabled={requestState === "sending"}
                className="flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition-colors"
                style={{
                  backgroundColor: "rgb(var(--app-brand-gold-deep-rgb) / 14%)",
                  border: "1px solid rgb(var(--app-brand-gold-deep-rgb) / 45%)",
                  color: "var(--app-brand-gold-deep)",
                  minHeight: 44,
                }}
              >
                {requestState === "sending" ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <RotateCcw size={16} />
                )}
                Demander la réactivation
              </button>
            )
          ) : null}

          <button
            type="button"
            onClick={handleLogout}
            className="flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition-colors"
            style={{
              backgroundColor: "var(--app-surface-soft)",
              border: "1px solid var(--app-border)",
              color: "var(--app-text-secondary)",
              minHeight: 44,
            }}
          >
            <LogOut size={16} />
            Se déconnecter
          </button>
        </div>
      </div>
    </div>
  );
}
