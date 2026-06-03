// File: components/cabinet/FirmPortfolioView.tsx
// Role: Console de gestion du cabinet — Option B (cabinet-ux).
//   - Header "Portefeuille" + bouton "Ajouter une entreprise"
//   - Section "Tous les dossiers" : table triable + recherche
//   - Modal d'invitation dirigeant (composant inline en bas)
//
// Le shell AppHeader + AppSidebar est conservé pour s'aligner sur les
// autres pages cockpit. Le bouton "Synchroniser tous" du brief
// précédent est retiré (l'action passe désormais par chaque dossier).
"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Loader2, Mail, Plus, X } from "lucide-react";
import { AppHeader } from "@/components/layout/AppHeader";
import { AppSidebar } from "@/components/layout/AppSidebar";
import { firebaseAuthGateway } from "@/services/auth";
import { ROUTES } from "@/lib/config/routes";
import { useActiveCompany } from "@/lib/stores/activeCompanyStore";
import { PortfolioTable, type PortfolioCompany } from "@/components/cabinet/PortfolioTable";
import { CompanyDrawer, type CompanyPatch } from "@/components/cabinet/CompanyDrawer";

type PortfolioData = {
  firm: { firmId: string; name: string };
  dossiers: PortfolioCompany[];
  total: number;
};

export function FirmPortfolioView() {
  const router = useRouter();
  const { activeCompanyId, setActiveCompanyId } = useActiveCompany();
  const [data, setData] = useState<PortfolioData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [firstName, setFirstName] = useState<string | undefined>(undefined);
  const [inviteTarget, setInviteTarget] = useState<{ companyId: string; companyName: string } | null>(null);
  const [selected, setSelected] = useState<PortfolioCompany | null>(null);

  // Patch local de la ligne après enregistrement dans le drawer (pas de reload).
  function applyPatch(companyId: string, patch: CompanyPatch) {
    setData((prev) =>
      prev
        ? {
            ...prev,
            dossiers: prev.dossiers.map((d) =>
              d.companyId === companyId
                ? {
                    ...d,
                    name: patch.name,
                    siren: patch.siren,
                    sector: patch.sector,
                    sizeCategory: patch.sizeCategory,
                    financeLevel: patch.financeLevel,
                  }
                : d
            ),
          }
        : prev
    );
  }

  // Retrait local de la ligne après archivage (étape 1 réussie côté serveur).
  // NB : on NE supprime PAS les analyses ni les dossiers ici — c'est l'étape 2
  // (PurgeDataStep dans le drawer) qui le fait sur confirmation explicite.
  function removeRow(companyId: string) {
    setData((prev) =>
      prev ? { ...prev, dossiers: prev.dossiers.filter((d) => d.companyId !== companyId), total: prev.total - 1 } : prev
    );
    // Réinitialise le pointeur global si l'entreprise retirée était active.
    // Sans ça, /documents et /synthese continueraient à pointer dessus
    // (fichiers / synthèse fantômes). On bascule sur la 1re entreprise
    // restante s'il y en a, sinon null (état vide propre).
    if (activeCompanyId === companyId) {
      const remaining = data?.dossiers.filter((d) => d.companyId !== companyId) ?? [];
      setActiveCompanyId(remaining[0]?.companyId ?? null);
    }
  }

  // Rollback : si l'archivage côté serveur a échoué, on remet la ligne dans
  // le portefeuille (le drawer reste ouvert et affiche l'erreur).
  function restoreRow(row: PortfolioCompany) {
    setData((prev) => {
      if (!prev) return prev;
      if (prev.dossiers.some((d) => d.companyId === row.companyId)) return prev;
      return {
        ...prev,
        dossiers: [...prev.dossiers, row].sort((l, r) =>
          (l.externalCompanyName || l.name).localeCompare(r.externalCompanyName || r.name, "fr")
        ),
        total: prev.total + 1,
      };
    });
  }

  function openCockpit(companyId: string) {
    setActiveCompanyId(companyId);
    router.push(ROUTES.CABINET_DOSSIER(encodeURIComponent(companyId)));
  }

  // Bascule optimiste de la ligne en "Invitée" dès l'invitation créée.
  function markInvited(companyId: string) {
    setData((prev) =>
      prev
        ? {
            ...prev,
            dossiers: prev.dossiers.map((d) =>
              d.companyId === companyId && d.lifecycleStatus !== "active"
                ? { ...d, lifecycleStatus: "invited" }
                : d
            ),
          }
        : prev
    );
  }

  async function reload() {
    setError(null);
    try {
      const idToken = await firebaseAuthGateway.getIdToken();
      if (!idToken) throw new Error("Session expirée.");
      const res = await fetch(ROUTES.API_CABINET_PORTEFEUILLE, {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const payload = await res.json();
      if (!res.ok) {
        if (res.status === 403 && payload.error?.includes("firm_member")) {
          router.replace(ROUTES.SYNTHESE);
          return;
        }
        throw new Error(payload.error || "Chargement portefeuille échoué.");
      }
      const portfolio = payload as PortfolioData;
      setData(portfolio);
      // Nettoyage du pointeur global : si activeCompanyId pointe sur une
      // entreprise qui n'est plus dans le portefeuille (archivée par un
      // autre onglet/session, ou ID persisté périmé en localStorage), on
      // le réinitialise pour éviter que /documents et /synthese affichent
      // des données fantômes au prochain rendu.
      if (
        activeCompanyId &&
        !portfolio.dossiers.some((d) => d.companyId === activeCompanyId)
      ) {
        setActiveCompanyId(portfolio.dossiers[0]?.companyId ?? null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur inconnue.");
    }
  }

  useEffect(() => {
    void reload();
    const user = firebaseAuthGateway.getCurrentUser();
    // Nom affiché dans la carte Compte : displayName, sinon préfixe de l'email
    // (un compte cabinet n'a pas forcément de prénom). Garantit l'affichage de
    // la carte Compte sur le portefeuille (alignement avec DocumentsView).
    if (user?.displayName?.trim()) {
      setFirstName(user.displayName.trim().split(" ")[0] || "Utilisateur");
    } else if (user?.email) {
      setFirstName(user.email.split("@")[0] || "Utilisateur");
    } else {
      setFirstName("Utilisateur");
    }
  }, []);

  const companyCount = data?.dossiers.length ?? 0;

  return (
    <div className="space-y-4">
      <AppHeader
        variant="simple"
        companyName={data?.firm.name ?? "Cabinet"}
        subtitle="Console cabinet"
        actionSlot={
          <button
            type="button"
            onClick={() => router.push(ROUTES.CABINET_ADD_COMPANY)}
            aria-label="Ajouter une entreprise"
            // Mobile (< sm) : bouton carré 44px (icône seule) aligné avec la
            // cloche / kebab du header. Dès sm : largeur auto + texte complet.
            className="inline-flex h-11 w-11 flex-shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg text-xs font-medium transition sm:h-auto sm:w-auto sm:px-3 sm:py-1.5"
            style={{
              border: "1px solid rgb(var(--app-brand-gold-deep-rgb) / 40%)",
              color: "var(--app-brand-gold-deep)",
              backgroundColor: "rgb(var(--app-brand-gold-deep-rgb) / 12%)",
            }}
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">Ajouter une entreprise</span>
          </button>
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[260px_1fr]">
        <AppSidebar activeRoute="cabinet-portefeuille" accountFirstName={firstName} />

        <section className="space-y-6">
          <div>
            <h1
              className="text-xl font-semibold md:text-2xl"
              style={{ color: "var(--app-text-primary)" }}
            >
              Portefeuille
            </h1>
            <p className="mt-1 text-sm" style={{ color: "var(--app-text-secondary)" }}>
              {data?.firm.name ?? "Cabinet"} — {companyCount} dossier{companyCount > 1 ? "s" : ""}
            </p>
          </div>

          {error ? (
            <p
              className="rounded-lg p-3 text-xs"
              style={{
                backgroundColor: "rgb(var(--app-danger-rgb, 239 68 68) / 10%)",
                color: "var(--app-danger, #EF4444)",
                border: "1px solid rgb(var(--app-danger-rgb, 239 68 68) / 30%)",
              }}
            >
              {error}
            </p>
          ) : null}

          {!data && !error ? (
            <div className="flex items-center gap-2 py-12">
              <Loader2 className="h-4 w-4 animate-spin" style={{ color: "var(--app-brand-gold-deep)" }} />
              <p className="text-sm" style={{ color: "var(--app-text-secondary)" }}>
                Chargement du portefeuille…
              </p>
            </div>
          ) : data ? (
            <>
              <PortfolioTable
                companies={data.dossiers}
                onSelect={(c) => setSelected(c)}
                onInvite={(c) =>
                  setInviteTarget({
                    companyId: c.companyId,
                    companyName: c.externalCompanyName || c.name,
                  })
                }
              />
            </>
          ) : null}
        </section>
      </div>

      {selected ? (
        <CompanyDrawer
          company={selected}
          onClose={() => setSelected(null)}
          onSaved={applyPatch}
          onDeleted={removeRow}
          onRestore={restoreRow}
          onOpenCockpit={openCockpit}
          onInvite={(c) => {
            setSelected(null);
            setInviteTarget({ companyId: c.companyId, companyName: c.externalCompanyName || c.name });
          }}
        />
      ) : null}

      {inviteTarget ? (
        <InviteDirigeantModal
          companyId={inviteTarget.companyId}
          companyName={inviteTarget.companyName}
          onClose={() => setInviteTarget(null)}
          onInvited={() => markInvited(inviteTarget.companyId)}
        />
      ) : null}
    </div>
  );
}

// ─── Modal d'invitation dirigeant (inline pour éviter un nouveau fichier) ──
function InviteDirigeantModal({
  companyId,
  companyName,
  onClose,
  onInvited,
}: {
  companyId: string;
  companyName: string;
  onClose: () => void;
  onInvited?: () => void;
}) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  // Résultat de l'envoi : url = lien d'activation (secours), emailSent = email parti.
  const [result, setResult] = useState<{ url: string; emailSent: boolean } | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    if (!email || busy) return;
    setBusy(true);
    setError(null);
    try {
      const idToken = await firebaseAuthGateway.getIdToken();
      if (!idToken) throw new Error("Session expirée.");
      const res = await fetch(ROUTES.API_CABINET_INVITE, {
        method: "POST",
        headers: { Authorization: `Bearer ${idToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ companyId, email }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        inviteUrl?: string;
        emailSent?: boolean;
        error?: string;
        message?: string;
      };
      // Doublon d'email (compte déjà existant) : message dédié et clair, on
      // laisse l'utilisateur corriger l'adresse et réessayer (pas de throw).
      if (res.status === 409) {
        setError(
          payload.message ||
            "Cette adresse est déjà utilisée par un compte existant. Utilisez une autre adresse."
        );
        return;
      }
      if (!res.ok || !payload.inviteUrl) {
        throw new Error(payload.error || "Envoi de l'invitation échoué.");
      }
      setResult({ url: payload.inviteUrl, emailSent: Boolean(payload.emailSent) });
      onInvited?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur inconnue.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center p-4"
      style={{ backgroundColor: "rgb(0 0 0 / 60%)" }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl p-6"
        onClick={(e) => e.stopPropagation()}
        style={{
          backgroundColor: "rgb(var(--app-card-bg-rgb, 15 15 18) / 95%)",
          border: "1px solid var(--app-border-strong)",
          backdropFilter: "blur(24px)",
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold" style={{ color: "var(--app-text-primary)" }}>
              Inviter le dirigeant
            </h3>
            <p className="mt-0.5 text-xs" style={{ color: "var(--app-text-secondary)" }}>
              {companyName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="-mr-1 -mt-1 rounded p-1 transition"
            style={{ color: "var(--app-text-tertiary)" }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {result ? (
          <div className="mt-4 space-y-3">
            {result.emailSent ? (
              <div
                className="flex items-start gap-2.5 rounded-lg p-3"
                style={{
                  backgroundColor: "rgba(34,197,94,0.10)",
                  border: "1px solid rgba(34,197,94,0.30)",
                }}
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" style={{ color: "#22C55E" }} />
                <p className="text-xs leading-relaxed" style={{ color: "#bbf7d0" }}>
                  Invitation envoyée à <strong style={{ color: "#fff" }}>{email}</strong>. Le
                  dirigeant va recevoir un email avec un lien pour activer son accès (valable 7 jours).
                </p>
              </div>
            ) : (
              <>
                <div
                  className="flex items-start gap-2.5 rounded-lg p-3"
                  style={{
                    backgroundColor: "rgba(245,158,11,0.10)",
                    border: "1px solid rgba(245,158,11,0.30)",
                  }}
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" style={{ color: "#F59E0B" }} />
                  <p className="text-xs leading-relaxed" style={{ color: "var(--app-text-secondary)" }}>
                    Invitation créée, mais l&apos;email n&apos;a pas pu être envoyé (service email
                    non configuré). Copiez le lien ci-dessous et transmettez-le au dirigeant :
                  </p>
                </div>
                <div
                  className="rounded-lg p-3"
                  style={{
                    backgroundColor: "var(--app-surface-soft)",
                    border: "1px solid var(--app-border)",
                  }}
                >
                  <p className="break-all font-mono text-[11px]" style={{ color: "var(--app-text-primary)" }}>
                    {result.url}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard.writeText(result.url);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  }}
                  className="inline-flex w-full items-center justify-center rounded-lg px-3 py-2 text-xs font-medium transition"
                  style={{
                    border: "1px solid rgb(var(--app-brand-gold-deep-rgb) / 40%)",
                    color: "var(--app-brand-gold-deep)",
                    backgroundColor: "rgb(var(--app-brand-gold-deep-rgb) / 12%)",
                  }}
                >
                  {copied ? "Lien copié ✓" : "Copier le lien"}
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              className="w-full rounded-lg px-3 py-2 text-xs transition"
              style={{ color: "var(--app-text-tertiary)" }}
            >
              Fermer
            </button>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="dirigeant@entreprise.fr"
              autoFocus
              disabled={busy}
              className="w-full rounded-lg px-3 py-2.5 text-sm outline-none"
              style={{
                border: "1px solid var(--app-border-strong)",
                backgroundColor: "var(--app-surface-soft)",
                color: "var(--app-text-primary)",
                minHeight: 44,
              }}
            />
            {error ? (
              <div
                className="flex items-start gap-2.5 rounded-lg p-3"
                role="alert"
                style={{
                  backgroundColor: "rgb(var(--app-danger-rgb, 239 68 68) / 10%)",
                  border: "1px solid rgb(var(--app-danger-rgb, 239 68 68) / 30%)",
                }}
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" style={{ color: "var(--app-danger, #EF4444)" }} />
                <p className="text-xs leading-relaxed" style={{ color: "var(--app-text-secondary)" }}>
                  {error}
                </p>
              </div>
            ) : null}
            <button
              type="button"
              onClick={() => void send()}
              disabled={busy || !email}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2.5 text-xs font-medium transition disabled:opacity-50"
              style={{
                border: "1px solid rgb(var(--app-brand-gold-deep-rgb) / 40%)",
                color: "var(--app-brand-gold-deep)",
                backgroundColor: "rgb(var(--app-brand-gold-deep-rgb) / 12%)",
                minHeight: 44,
              }}
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mail className="h-3.5 w-3.5" />}
              {busy ? "Envoi…" : "Envoyer l'invitation"}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-full rounded-lg px-3 py-2 text-xs transition"
              style={{ color: "var(--app-text-tertiary)" }}
            >
              Annuler
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
