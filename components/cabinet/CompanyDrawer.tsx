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
import { AlertTriangle, ArrowRight, Loader2, Mail, Trash2, X } from "lucide-react";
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
  onInvite,
  onOpenCockpit,
}: {
  company: PortfolioCompany;
  onClose: () => void;
  onSaved: (companyId: string, patch: CompanyPatch) => void;
  onDeleted: (companyId: string) => void;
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

  async function handleDelete() {
    if (deleting) return;
    setDeleting(true);
    setError(null);
    try {
      const idToken = await firebaseAuthGateway.getIdToken();
      if (!idToken) throw new Error("Session expirée.");
      const res = await fetch(ROUTES.API_CABINET_COMPANY(company.companyId), {
        method: "DELETE",
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const payload = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(payload.error || "Suppression échouée.");
      onDeleted(company.companyId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur inconnue.");
      setDeleting(false);
      setConfirmDelete(false);
    }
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
            {status !== "active" ? (
              <button
                type="button"
                className="vy-action vy-action-gold"
                onClick={() => onInvite(company)}
              >
                <Mail size={15} /> Envoyer l&apos;invitation
              </button>
            ) : null}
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
                  portefeuille ? Le dossier disparaîtra de votre liste. Les données et
                  l&apos;historique sont <strong>conservés</strong>, et l&apos;accès du
                  dirigeant à son entreprise n&apos;est pas modifié. Vous pourrez le
                  ré-ajouter plus tard.
                </p>
                <div className="vy-confirm-btns">
                  <button type="button" className="vy-confirm-cancel" onClick={() => setConfirmDelete(false)} disabled={deleting}>
                    Annuler
                  </button>
                  <button type="button" className="vy-confirm-yes" onClick={() => void handleDelete()} disabled={deleting}>
                    {deleting ? <Loader2 size={14} className="vy-spin" /> : <Trash2 size={14} />} Retirer
                  </button>
                </div>
              </div>
            )}
          </div>

          {error ? <div className="vy-error" role="alert">{error}</div> : null}
        </div>

        {/* Footer sticky */}
        <div className="vy-foot">
          <button type="button" className="vy-save" onClick={() => void handleSave()} disabled={saving}>
            {saving ? <Loader2 size={16} className="vy-spin" /> : "Enregistrer"}
          </button>
        </div>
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
