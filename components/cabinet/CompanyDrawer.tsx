// File: components/cabinet/CompanyDrawer.tsx
// Role: slide-over (depuis la droite) d'édition d'un dossier du portefeuille
// cabinet. S'ouvre au clic sur une ligne du tableau.
//
//   - Informations éditables : nom, SIREN, secteur, taille, niveau finance
//     (niveau finance = champ clé, requis pour fermer le badge "incomplet").
//   - Connexion (lecture seule) : source + dernier sync.
//   - Actions : inviter (si pas active), ouvrir le cockpit, supprimer (archive).
//   - Enregistrer → PATCH /api/cabinet/companies/[id] → maj live de la ligne.
//
// Design : glassmorphism rgba(15,15,18,0.85) + blur 24px, tokens dorés.
// Plein écran sous 640px.
"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, ArrowRight, CheckCircle2, Loader2, Mail, Trash2, X } from "lucide-react";
import { firebaseAuthGateway } from "@/services/auth";
import { ROUTES } from "@/lib/config/routes";
import { OTHER_SECTOR_OPTION_VALUE, SECTOR_OPTIONS, isSectorValue } from "@/lib/onboarding/options";
import type { CompanySizeCategory, FinanceLevel } from "@/services/companies/types";
import { sourceLabel, formatSync, StatusBadge, missingProfileFields, type PortfolioCompany } from "@/components/cabinet/PortfolioTable";

const SIZE_OPTIONS: { value: CompanySizeCategory; label: string }[] = [
  { value: "<10", label: "Moins de 10 salariés" },
  { value: "10-49", label: "10 à 49 salariés" },
  { value: "50-249", label: "50 à 249 salariés" },
  { value: "250+", label: "250 salariés et plus" },
];
const FINANCE_OPTIONS: { value: FinanceLevel; label: string }[] = [
  { value: "debutant", label: "Débutant" },
  { value: "intermediaire", label: "Intermédiaire" },
  { value: "expert", label: "Expert" },
];

export type CompanyPatch = {
  name: string;
  siren: string | null;
  sector: string | null;
  sizeCategory: CompanySizeCategory | null;
  financeLevel: FinanceLevel | null;
};

export function CompanyDrawer({
  company,
  onClose,
  onSaved,
  onDeleted,
  onRestore,
  onInvite,
  onOpenCockpit,
}: {
  company: PortfolioCompany;
  onClose: () => void;
  onSaved: (companyId: string, patch: CompanyPatch) => void;
  /** Retire la ligne du portefeuille (étape 1 : suspension côté serveur réussie). */
  onDeleted: (companyId: string) => void;
  /** Restaure la ligne si la suspension serveur a échoué (rollback UI optimiste). */
  onRestore?: (company: PortfolioCompany) => void;
  onInvite: (company: PortfolioCompany) => void;
  onOpenCockpit: (companyId: string) => void;
}) {
  const status = company.lifecycleStatus ?? "pending";

  const [name, setName] = useState(company.name);
  const [siren, setSiren] = useState(company.siren ?? "");
  const initialSectorIsCustom = !!company.sector && !isSectorValue(company.sector);
  const [sector, setSector] = useState(
    initialSectorIsCustom ? OTHER_SECTOR_OPTION_VALUE : company.sector ?? ""
  );
  const [customSector, setCustomSector] = useState(initialSectorIsCustom ? company.sector ?? "" : "");
  const [sizeCategory, setSizeCategory] = useState<CompanySizeCategory | "">(
    (company.sizeCategory as CompanySizeCategory | null) ?? ""
  );
  const [financeLevel, setFinanceLevel] = useState<FinanceLevel | "">(
    (company.financeLevel as FinanceLevel | null) ?? ""
  );

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // Étape 2 — proposer la suppression définitive des données (analyses +
  // dossiers) APRÈS un archivage réussi. Tant que `archivedCompanyId` est
  // null, le drawer reste en mode normal. Une fois renseigné, on bascule
  // l'UI sur l'écran "Supprimer aussi les données ?". Choix de l'utilisateur :
  //   • "Supprimer les données"  → DELETE /api/cabinet/companies/:id/data
  //   • "Conserver les données"  → on ferme simplement le drawer.
  const [archivedCompanyId, setArchivedCompanyId] = useState<string | null>(null);
  const [purging, setPurging] = useState(false);
  const [purgeError, setPurgeError] = useState<string | null>(null);
  const [purgeDone, setPurgeDone] = useState<{ analyses: number; folders: number } | null>(null);

  // Fermeture à la touche Échap.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Complétude live (réagit aux champs du formulaire) — même critère que la
  // liste du portefeuille : secteur + taille + niveau en finance.
  const resolvedSectorLive =
    sector === OTHER_SECTOR_OPTION_VALUE ? customSector.trim() : sector.trim();
  const missing = missingProfileFields({
    siren: siren.trim() || null,
    sector: resolvedSectorLive || null,
    sizeCategory: sizeCategory || null,
    financeLevel: financeLevel || null,
  });
  const profileComplete = missing.length === 0;

  async function handleSave() {
    if (saving) return;
    if (name.trim().length < 2) {
      setError("Le nom de l'entreprise est requis.");
      return;
    }
    setSaving(true);
    setError(null);
    const resolvedSector = sector === OTHER_SECTOR_OPTION_VALUE ? customSector.trim() : sector.trim();
    const patch: CompanyPatch = {
      name: name.trim(),
      siren: siren.trim() || null,
      sector: resolvedSector || null,
      sizeCategory: sizeCategory || null,
      financeLevel: financeLevel || null,
    };
    try {
      const idToken = await firebaseAuthGateway.getIdToken();
      if (!idToken) throw new Error("Session expirée.");
      const res = await fetch(ROUTES.API_CABINET_COMPANY(company.companyId), {
        method: "PATCH",
        headers: { Authorization: `Bearer ${idToken}`, "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const payload = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(payload.error || "Enregistrement échoué.");
      onSaved(company.companyId, patch);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur inconnue.");
      setSaving(false);
    }
  }

  // Étape 1 — Archivage du dossier (soft-delete). On retire la ligne du
  // portefeuille de façon OPTIMISTE pour la réactivité UI, MAIS on attend
  // la confirmation serveur : en cas d'échec, on rollback (restauration de
  // la ligne + alerte). Une fois confirmé, on bascule l'UI sur l'étape 2
  // (proposition de suppression définitive des données).
  async function handleDelete() {
    if (deleting) return;
    setDeleting(true);
    setError(null);
    const companyId = company.companyId;
    const displayName = company.externalCompanyName || name;

    // Optimistic remove de la ligne (mais le drawer reste ouvert, on attend
    // la confirmation serveur avant de proposer l'étape 2).
    onDeleted(companyId);

    // Flag de timeout CLIENT — déclaré hors du try pour être lisible dans le
    // catch (distinguer un abort de timeout d'une vraie erreur réseau/serveur).
    let timedOut = false;

    try {
      const idToken = await firebaseAuthGateway.getIdToken();
      if (!idToken) throw new Error("Session expirée.");
      // L'archivage (soft-delete = une écriture Firestore) est normalement
      // rapide, mais la latence Firestore + le contrôle d'accès peuvent
      // dépasser l'ancien timeout de 15 s (cold-start, cabinet à N dossiers),
      // ce qui avortait une requête qui ABOUTISSAIT côté serveur (AbortError
      // « signal is aborted without reason »). On aligne le timeout client sur
      // le maxDuration serveur (60 s, cf. vercel.json). Cf. FIX_RETRAIT_TIMEOUT.
      const controller = new AbortController();
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, 60000);
      let res: Response;
      try {
        res = await fetch(ROUTES.API_CABINET_COMPANY(companyId), {
          method: "DELETE",
          headers: { Authorization: `Bearer ${idToken}` },
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }
      const payload = (await res.json().catch(() => ({}))) as {
        error?: string;
        hasData?: boolean;
      };
      if (!res.ok) {
        throw new Error(payload.error || "Suppression échouée.");
      }
      // Si l'entreprise n'a AUCUN document (aucune analyse), il n'y a rien à
      // conserver : on saute l'étape « conserver / supprimer les données ? » et
      // on ferme directement. Sinon, on propose l'étape 2 (suppression
      // définitive des données).
      if (payload.hasData) {
        setArchivedCompanyId(companyId);
      } else {
        onClose();
      }
    } catch (err) {
      if (timedOut) {
        // Timeout CLIENT : l'archivage côté serveur a très probablement abouti
        // (écriture rapide, le serveur tient jusqu'à 60 s). On NE restaure PAS
        // la ligne — éviter une réapparition fantôme — et on invite à recharger
        // pour confirmer l'état réel plutôt que d'affirmer un échec.
        console.warn(
          "[cabinet] archiveCompany : timeout client 60s — le serveur a probablement abouti",
          err
        );
        setError(
          `Le retrait de « ${displayName} » prend plus de temps que prévu. ` +
            "Rechargez le portefeuille pour vérifier — l'opération a probablement abouti."
        );
        setDeleting(false);
        setConfirmDelete(false);
        return;
      }
      // Vraie erreur (réseau / serveur) → rollback : on remet la ligne dans le
      // portefeuille + on rouvre le mode confirmation pour que l'échec soit clair.
      console.error("[cabinet] archiveCompany failed", err);
      onRestore?.(company);
      setError(
        `Le retrait de « ${displayName} » a échoué : ${
          err instanceof Error ? err.message : "erreur inconnue"
        }. Réessayez ou rechargez le portefeuille.`
      );
      setDeleting(false);
      setConfirmDelete(false);
    }
  }

  // Étape 2 — Suppression DÉFINITIVE des données (analyses + dossiers) de
  // la company archivée. Irréversible. Scope strict côté serveur via
  // purgeCompanyData(companyId).
  async function handlePurgeData() {
    if (purging || !archivedCompanyId) return;
    setPurging(true);
    setPurgeError(null);
    try {
      const idToken = await firebaseAuthGateway.getIdToken();
      if (!idToken) throw new Error("Session expirée.");
      const res = await fetch(ROUTES.API_CABINET_COMPANY_DATA(archivedCompanyId), {
        method: "DELETE",
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const payload = (await res.json().catch(() => ({}))) as {
        error?: string;
        analysesDeleted?: number;
        foldersDeleted?: number;
      };
      if (!res.ok) throw new Error(payload.error || "Suppression des données échouée.");
      setPurgeDone({
        analyses: payload.analysesDeleted ?? 0,
        folders: payload.foldersDeleted ?? 0,
      });
    } catch (err) {
      setPurgeError(err instanceof Error ? err.message : "Erreur inconnue.");
    } finally {
      setPurging(false);
    }
  }

  function handleKeepData() {
    // L'utilisateur garde les données → on referme simplement le drawer.
    onClose();
  }

  return (
    <div className="vy-drawer-root" role="dialog" aria-modal="true">
      <div className="vy-overlay" onClick={onClose} aria-hidden />
      <aside className="vy-panel">
        {/* Header */}
        <div className="vy-head">
          <div className="vy-head-main">
            <h2 className="vy-title">{company.externalCompanyName || name}</h2>
            <div className="vy-head-status">
              <StatusBadge status={status} />
              <span className="vy-source">{sourceLabel(company.source)}</span>
            </div>
          </div>
          <button type="button" className="vy-close" onClick={onClose} aria-label="Fermer">
            <X size={18} />
          </button>
        </div>

        <div className="vy-body">
          {/* ÉTAPE 2 — Suppression définitive des données (sur confirmation).
              Affichée APRÈS un archivage réussi. Tout le reste du drawer est
              masqué pour focaliser l'utilisateur sur le choix conserver /
              supprimer. */}
          {archivedCompanyId ? (
            <PurgeDataStep
              companyName={company.externalCompanyName || name}
              purging={purging}
              purgeError={purgeError}
              purgeDone={purgeDone}
              onPurge={() => void handlePurgeData()}
              onKeep={handleKeepData}
              onCloseAfterPurge={onClose}
            />
          ) : (
          <>
          {!profileComplete ? (
            <div className="vy-banner" role="status">
              <AlertTriangle size={15} className="vy-banner-icon" />
              <span>Profil incomplet — renseignez {missing.join(", ")}.</span>
            </div>
          ) : null}

          {/* INFORMATIONS */}
          <p className="vy-section">Informations</p>

          <label className="vy-label" htmlFor="vy-d-name">Nom de l&apos;entreprise</label>
          <input id="vy-d-name" className="vy-input" value={name} onChange={(e) => setName(e.target.value)} />

          <label className="vy-label vy-mt" htmlFor="vy-d-siren">SIREN</label>
          <input
            id="vy-d-siren"
            className="vy-input"
            value={siren}
            inputMode="numeric"
            placeholder="9 chiffres (optionnel)"
            onChange={(e) => setSiren(e.target.value.replace(/\D/g, "").slice(0, 9))}
          />

          <label className="vy-label vy-mt" htmlFor="vy-d-sector">Secteur / NAF</label>
          <select
            id="vy-d-sector"
            className="vy-input"
            value={sector}
            onChange={(e) => {
              setSector(e.target.value);
              if (e.target.value !== OTHER_SECTOR_OPTION_VALUE) setCustomSector("");
            }}
          >
            <option value="">—</option>
            {SECTOR_OPTIONS.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
            <option value={OTHER_SECTOR_OPTION_VALUE}>{OTHER_SECTOR_OPTION_VALUE}</option>
          </select>
          {sector === OTHER_SECTOR_OPTION_VALUE ? (
            <input
              className="vy-input vy-mt-sm"
              value={customSector}
              placeholder="Précisez le secteur d'activité"
              onChange={(e) => setCustomSector(e.target.value)}
            />
          ) : null}

          <label className="vy-label vy-mt" htmlFor="vy-d-size">Taille</label>
          <select
            id="vy-d-size"
            className="vy-input"
            value={sizeCategory}
            onChange={(e) => setSizeCategory(e.target.value as CompanySizeCategory | "")}
          >
            <option value="">—</option>
            {SIZE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>

          <label className="vy-label vy-mt vy-label-key">
            Niveau en finance <span className="vy-req">requis</span>
          </label>
          <div className="vy-levels">
            {FINANCE_OPTIONS.map((o) => (
              <button
                key={o.value}
                type="button"
                className={`vy-level ${financeLevel === o.value ? "active" : ""}`}
                onClick={() => setFinanceLevel(financeLevel === o.value ? "" : o.value)}
              >
                {o.label}
              </button>
            ))}
          </div>

          {/* CONNEXION */}
          <p className="vy-section vy-mt-lg">Connexion</p>
          <div className="vy-ro-row">
            <span className="vy-ro-key">Source</span>
            <span className="vy-ro-val">{sourceLabel(company.source)}</span>
          </div>
          <div className="vy-ro-row">
            <span className="vy-ro-key">Dernier sync</span>
            <span className="vy-ro-val">{formatSync(company.lastSyncedAt)}</span>
          </div>

          {/* ACTIONS */}
          <p className="vy-section vy-mt-lg">Actions</p>
          <div className="vy-actions">
            {/* Toujours disponible : "Envoyer" pour un dossier pas encore actif,
                "Renvoyer" pour un dossier bloqué actif (ex. dirigeant supprimé).
                Le serveur réinitialise un dirigeant fantôme et refuse un
                dirigeant réellement actif. */}
            <button
              type="button"
              className="vy-action vy-action-gold"
              onClick={() => onInvite(company)}
            >
              <Mail size={15} /> {status === "active" ? "Renvoyer l'invitation" : "Envoyer l'invitation"}
            </button>
            <button
              type="button"
              className="vy-action vy-action-ghost"
              onClick={() => onOpenCockpit(company.companyId)}
            >
              <ArrowRight size={15} /> Ouvrir le cockpit
            </button>

            {!confirmDelete ? (
              <button
                type="button"
                className="vy-action vy-action-danger"
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 size={15} /> Retirer du portefeuille
              </button>
            ) : (
              <div className="vy-confirm">
                <p className="vy-confirm-txt">
                  Retirer <strong>{company.externalCompanyName || name}</strong> de votre
                  portefeuille ? Le dossier disparaîtra de votre liste et l&apos;accès du
                  dirigeant sera <strong>bloqué</strong>. Il pourra demander la réactivation
                  ; en l&apos;acceptant, le dossier réapparaîtra. Les données sont
                  conservées (sauf si vous choisissez de les supprimer à l&apos;étape
                  suivante).
                </p>
                <div className="vy-confirm-btns">
                  <button type="button" className="vy-confirm-cancel" onClick={() => setConfirmDelete(false)} disabled={deleting}>
                    Annuler
                  </button>
                  <button type="button" className="vy-confirm-yes" onClick={() => void handleDelete()} disabled={deleting}>
                    {deleting ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />} Retirer
                  </button>
                </div>
                {deleting ? (
                  <p
                    className="vy-confirm-hint"
                    style={{ marginTop: 8, fontSize: 12, color: "var(--app-text-tertiary)" }}
                  >
                    Suppression en cours, cela peut prendre quelques instants…
                  </p>
                ) : null}
              </div>
            )}
          </div>

          {error ? <div className="vy-error" role="alert">{error}</div> : null}
          </>
          )}
        </div>

        {/* Footer sticky — masqué en mode "étape 2 purge". */}
        {!archivedCompanyId ? (
        <div className="vy-foot">
          <button type="button" className="vy-save" onClick={() => void handleSave()} disabled={saving}>
            {saving ? <Loader2 size={16} className="animate-spin" /> : "Enregistrer"}
          </button>
        </div>
        ) : null}
      </aside>

      <style jsx>{`
        .vy-drawer-root { position: fixed; inset: 0; z-index: 180; }
        .vy-overlay { position: absolute; inset: 0; background: rgba(0,0,0,0.55); animation: vy-fade 0.2s ease; }
        @keyframes vy-fade { from { opacity: 0; } to { opacity: 1; } }
        .vy-panel {
          position: absolute; top: 0; right: 0; height: 100%; width: 420px; max-width: 100vw;
          display: flex; flex-direction: column;
          background: rgba(15,15,18,0.85); backdrop-filter: blur(24px); -webkit-backdrop-filter: blur(24px);
          border-left: 1px solid rgba(197,160,89,0.18);
          box-shadow: -24px 0 60px rgba(0,0,0,0.5);
          animation: vy-slide 0.28s cubic-bezier(0.16,1,0.3,1);
        }
        @keyframes vy-slide { from { transform: translateX(100%); } to { transform: translateX(0); } }
        @media (max-width: 640px) { .vy-panel { width: 100vw; } }

        .vy-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 20px 22px 14px; border-bottom: 1px solid rgba(255,255,255,0.06); }
        .vy-head-main { min-width: 0; }
        .vy-title { color: #fff; font-size: 18px; font-weight: 600; margin: 0; letter-spacing: -0.3px; word-break: break-word; }
        .vy-head-status { display: flex; align-items: center; gap: 10px; margin-top: 8px; }
        .vy-source { font-size: 10px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.06em; color: #9CA3AF; }
        .vy-close { background: none; border: none; color: #6b7280; cursor: pointer; padding: 4px; display: flex; transition: color 0.15s; flex-shrink: 0; }
        .vy-close:hover { color: #fff; }

        .vy-body { flex: 1; overflow-y: auto; padding: 18px 22px; }

        .vy-banner { display: flex; align-items: flex-start; gap: 8px; padding: 10px 12px; margin-bottom: 18px; border-radius: 10px; background: rgba(245,158,11,0.10); border: 1px solid rgba(245,158,11,0.28); color: #FCD34D; font-size: 12px; line-height: 1.5; }
        .vy-banner-icon { flex-shrink: 0; margin-top: 1px; }

        .vy-section { font-size: 10px; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: #6b7280; margin: 0 0 12px; }
        .vy-mt-lg { margin-top: 26px; }

        .vy-label { display: block; color: #9CA3AF; font-size: 12px; font-weight: 500; margin-bottom: 7px; }
        .vy-mt { margin-top: 14px; }
        .vy-label-key { color: #C5A059; font-weight: 600; }
        .vy-req { font-size: 10px; color: #C5A059; opacity: 0.8; }

        .vy-input { width: 100%; height: 44px; padding: 0 13px; border-radius: 11px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.09); color: #fff; font-size: 14px; font-family: inherit; outline: none; transition: border-color 0.18s, box-shadow 0.18s, background 0.18s; }
        .vy-input:focus { border-color: rgba(197,160,89,0.6); background: rgba(197,160,89,0.04); box-shadow: 0 0 0 3px rgba(197,160,89,0.12); }
        .vy-input::placeholder { color: #4b5563; }
        .vy-mt-sm { margin-top: 8px; }
        select.vy-input { appearance: none; -webkit-appearance: none; cursor: pointer; background-image: url("data:image/svg+xml,%3Csvg width='12' height='8' viewBox='0 0 12 8' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='M1 1l5 5 5-5' stroke='%239ca3af' stroke-width='1.5' fill='none' stroke-linecap='round'/%3E%3C/svg%3E"); background-repeat: no-repeat; background-position: right 13px center; padding-right: 34px; }
        select.vy-input option { background: #15151c; color: #fff; }

        .vy-levels { display: flex; gap: 8px; }
        .vy-level { flex: 1; height: 42px; border-radius: 10px; font-size: 13px; font-weight: 500; font-family: inherit; cursor: pointer; color: #9CA3AF; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.09); transition: all 0.18s; }
        .vy-level:hover { border-color: rgba(197,160,89,0.3); }
        .vy-level.active { color: #C5A059; background: rgba(197,160,89,0.08); border-color: rgba(197,160,89,0.5); }

        .vy-ro-row { display: flex; align-items: center; justify-content: space-between; padding: 9px 0; border-bottom: 1px solid rgba(255,255,255,0.05); }
        .vy-ro-key { font-size: 12px; color: #9CA3AF; }
        .vy-ro-val { font-size: 13px; color: #e5e7eb; font-weight: 500; }

        .vy-actions { display: flex; flex-direction: column; gap: 9px; }
        .vy-action { display: inline-flex; align-items: center; justify-content: center; gap: 8px; height: 44px; border-radius: 11px; font-size: 13px; font-weight: 600; font-family: inherit; cursor: pointer; transition: all 0.18s; }
        .vy-action-gold { background: rgba(197,160,89,0.12); border: 1px solid rgba(197,160,89,0.4); color: #C5A059; }
        .vy-action-gold:hover { background: rgba(197,160,89,0.2); }
        .vy-action-ghost { background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.1); color: #e5e7eb; }
        .vy-action-ghost:hover { background: rgba(255,255,255,0.07); }
        .vy-action-danger { background: rgba(239,68,68,0.08); border: 1px solid rgba(239,68,68,0.3); color: #fca5a5; }
        .vy-action-danger:hover { background: rgba(239,68,68,0.16); }

        .vy-confirm { padding: 13px; border-radius: 11px; background: rgba(239,68,68,0.07); border: 1px solid rgba(239,68,68,0.28); }
        .vy-confirm-txt { font-size: 12.5px; color: #fecaca; line-height: 1.5; margin: 0 0 11px; }
        .vy-confirm-txt strong { color: #fff; }
        .vy-confirm-btns { display: flex; gap: 8px; }
        .vy-confirm-cancel { flex: 1; height: 38px; border-radius: 9px; font-size: 12.5px; font-family: inherit; cursor: pointer; color: #9CA3AF; background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.1); }
        .vy-confirm-cancel:disabled { opacity: 0.5; }
        .vy-confirm-yes { flex: 1; display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 38px; border-radius: 9px; font-size: 12.5px; font-weight: 600; font-family: inherit; cursor: pointer; color: #fff; background: #dc2626; border: 1px solid #dc2626; transition: background 0.15s; }
        .vy-confirm-yes:hover:not(:disabled) { background: #b91c1c; }
        .vy-confirm-yes:disabled { opacity: 0.6; }

        .vy-error { margin-top: 14px; padding: 10px 13px; border-radius: 10px; background: rgba(239,68,68,0.1); border: 1px solid rgba(239,68,68,0.25); color: #fca5a5; font-size: 13px; }

        .vy-foot { padding: 14px 22px; border-top: 1px solid rgba(255,255,255,0.06); background: rgba(15,15,18,0.6); }
        .vy-save { width: 100%; height: 48px; border: none; border-radius: 12px; background: linear-gradient(180deg, #d4af6a 0%, #c5a059 50%, #a8853f 100%); color: #1a1505; font-weight: 600; font-size: 14px; font-family: inherit; cursor: pointer; display: flex; align-items: center; justify-content: center; box-shadow: 0 0 24px rgba(197,160,89,0.22); transition: filter 0.18s, box-shadow 0.22s; }
        .vy-save:hover:not(:disabled) { filter: brightness(1.05); box-shadow: 0 0 34px rgba(197,160,89,0.35); }
        .vy-save:disabled { opacity: 0.7; cursor: default; }

        .vy-spin { animation: vy-spin 0.7s linear infinite; }
        @keyframes vy-spin { to { transform: rotate(360deg); } }
      `}</style>
    </div>
  );
}

// ─── Étape 2 : suppression définitive des données ────────────────────────
// Affichée APRÈS un archivage réussi. L'utilisateur choisit explicitement
// de conserver ou de supprimer les données financières (analyses + dossiers)
// de l'entreprise retirée. Action irréversible côté serveur.
function PurgeDataStep({
  companyName,
  purging,
  purgeError,
  purgeDone,
  onPurge,
  onKeep,
  onCloseAfterPurge,
}: {
  companyName: string;
  purging: boolean;
  purgeError: string | null;
  purgeDone: { analyses: number; folders: number } | null;
  onPurge: () => void;
  onKeep: () => void;
  onCloseAfterPurge: () => void;
}) {
  if (purgeDone) {
    return (
      <div className="vy-purge-done" role="status">
        <CheckCircle2 size={28} className="vy-purge-done-icon" />
        <p className="vy-purge-done-title">Données supprimées</p>
        <p className="vy-purge-done-desc">
          {purgeDone.analyses} analyse{purgeDone.analyses > 1 ? "s" : ""} et{" "}
          {purgeDone.folders} dossier{purgeDone.folders > 1 ? "s" : ""} de «{" "}
          <strong>{companyName}</strong> » supprimés définitivement.
        </p>
        <button type="button" className="vy-purge-close" onClick={onCloseAfterPurge}>
          Fermer
        </button>
        <style jsx>{`
          .vy-purge-done { display: flex; flex-direction: column; align-items: center; text-align: center; padding: 16px 4px; gap: 10px; }
          .vy-purge-done-icon { color: #10b981; }
          .vy-purge-done-title { color: #fff; font-size: 16px; font-weight: 600; margin: 0; }
          .vy-purge-done-desc { color: #9CA3AF; font-size: 13px; line-height: 1.5; margin: 0; }
          .vy-purge-done-desc strong { color: #fff; }
          .vy-purge-close { margin-top: 6px; min-height: 44px; padding: 0 18px; border-radius: 11px; background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.12); color: #e5e7eb; font-size: 13px; font-weight: 600; font-family: inherit; cursor: pointer; transition: background 0.15s; }
          .vy-purge-close:hover { background: rgba(255,255,255,0.1); }
        `}</style>
      </div>
    );
  }

  return (
    <div className="vy-purge-step">
      <div className="vy-purge-head">
        <span className="vy-purge-success">
          <CheckCircle2 size={14} />
          Dossier retiré du portefeuille
        </span>
        <p className="vy-purge-title">Supprimer aussi les données ?</p>
        <p className="vy-purge-desc">
          Voulez-vous supprimer définitivement les <strong>dossiers</strong> et{" "}
          <strong>analyses</strong> de « <strong>{companyName}</strong> » ?
          Cette action est <strong>irréversible</strong>. Si vous conservez les
          données, vous pourrez ré-ajouter l&apos;entreprise plus tard sans
          perte.
        </p>
      </div>

      <div className="vy-purge-actions">
        <button
          type="button"
          className="vy-purge-keep"
          onClick={onKeep}
          disabled={purging}
        >
          Conserver les données
        </button>
        <button
          type="button"
          className="vy-purge-delete"
          onClick={onPurge}
          disabled={purging}
        >
          {purging ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
          Supprimer définitivement
        </button>
      </div>

      {purgeError ? (
        <div className="vy-error" role="alert">{purgeError}</div>
      ) : null}

      <style jsx>{`
        .vy-purge-step { display: flex; flex-direction: column; gap: 18px; padding-top: 4px; }
        .vy-purge-head { display: flex; flex-direction: column; gap: 10px; }
        .vy-purge-success { display: inline-flex; align-items: center; gap: 6px; align-self: flex-start; padding: 5px 10px; border-radius: 999px; background: rgba(16,185,129,0.10); border: 1px solid rgba(16,185,129,0.32); color: #6ee7b7; font-size: 11px; font-weight: 600; }
        .vy-purge-title { margin: 0; color: #fff; font-size: 17px; font-weight: 600; letter-spacing: -0.2px; }
        .vy-purge-desc { margin: 0; color: #9CA3AF; font-size: 13px; line-height: 1.55; }
        .vy-purge-desc strong { color: #fff; }
        .vy-purge-actions { display: flex; flex-direction: column; gap: 10px; margin-top: 4px; }
        .vy-purge-keep, .vy-purge-delete { min-height: 44px; padding: 0 14px; border-radius: 11px; font-size: 13px; font-weight: 600; font-family: inherit; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 8px; transition: all 0.18s; }
        .vy-purge-keep { background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.12); color: #e5e7eb; }
        .vy-purge-keep:hover:not(:disabled) { background: rgba(255,255,255,0.08); }
        .vy-purge-delete { background: rgba(239,68,68,0.10); border: 1px solid rgba(239,68,68,0.40); color: #fca5a5; }
        .vy-purge-delete:hover:not(:disabled) { background: rgba(239,68,68,0.20); }
        .vy-purge-keep:disabled, .vy-purge-delete:disabled { opacity: 0.5; cursor: default; }
        .vy-error { padding: 10px 13px; border-radius: 10px; background: rgba(239,68,68,0.1); border: 1px solid rgba(239,68,68,0.25); color: #fca5a5; font-size: 13px; }
        .vy-spin { animation: vy-spin 0.7s linear infinite; }
        @keyframes vy-spin { to { transform: rotate(360deg); } }
      `}</style>
    </div>
  );
}
