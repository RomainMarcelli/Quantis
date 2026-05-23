// File: components/cabinet/FirmDossierPicker.tsx
// Role: sélection des dossiers post-OAuth Firm (Sprint C) — design system unifié.
// Liste les companies Pennylane, coche/décoche, active la sélection. Logique
// (fetch /mappings, toggle, PATCH activation) INCHANGÉE.
"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Building2, Check, Circle, Loader2 } from "lucide-react";
import { firebaseAuthGateway } from "@/services/auth";
import { ROUTES } from "@/lib/config/routes";
import { AuthBackground } from "@/components/auth/AuthBackground";
import { AuthBrand } from "@/components/auth/authChrome";

type Mapping = {
  id: string;
  connectionId: string;
  companyId: string;
  externalCompanyId: string;
  externalCompanyName: string | null;
  isActive: boolean;
};

export function FirmDossierPicker() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const connectionId = searchParams.get("connectionId");
  const importedCount = Number(searchParams.get("companies_imported") ?? "0");

  const [mappings, setMappings] = useState<Mapping[] | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!connectionId) {
      setError("Paramètre connectionId manquant.");
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const idToken = await firebaseAuthGateway.getIdToken();
        if (!idToken) throw new Error("Session expirée.");
        const res = await fetch(`/api/cabinet/connections/${encodeURIComponent(connectionId)}/mappings`, {
          headers: { Authorization: `Bearer ${idToken}` },
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Chargement des dossiers échoué.");
        if (cancelled) return;
        const fetched = (data.mappings as Mapping[]) ?? [];
        setMappings(fetched);
        setSelectedIds(new Set(fetched.filter((m) => m.isActive).map((m) => m.id)));
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Erreur inconnue.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [connectionId]);

  const totalCount = mappings?.length ?? 0;
  const selectedCount = selectedIds.size;

  function toggle(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function activateSelection() {
    if (!connectionId) return;
    setError(null);
    setBusy(true);
    try {
      const idToken = await firebaseAuthGateway.getIdToken();
      if (!idToken) throw new Error("Session expirée.");
      const res = await fetch(`/api/cabinet/connections/${encodeURIComponent(connectionId)}/mappings`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${idToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ activatedMappingIds: Array.from(selectedIds) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Activation échouée.");
      router.push("/cabinet/portefeuille");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur inconnue.");
      setBusy(false);
    }
  }

  const sortedMappings = useMemo(() => {
    if (!mappings) return null;
    return [...mappings].sort((a, b) => {
      const an = a.externalCompanyName || a.externalCompanyId;
      const bn = b.externalCompanyName || b.externalCompanyId;
      return an.localeCompare(bn);
    });
  }, [mappings]);

  return (
    <AuthBackground>
      <main className="vy-card" role="main">
        <AuthBrand marginBottom={24} />

        {!connectionId ? (
          <p className="vy-error">connectionId manquant — retournez à l&apos;étape de connexion.</p>
        ) : mappings === null && !error ? (
          <div className="vy-loading">
            <Loader2 className="vy-spin" size={20} aria-hidden /> Chargement des dossiers Pennylane…
          </div>
        ) : (
          <>
            <h1 className="vy-title">Sélectionnez les dossiers à activer</h1>
            <p className="vy-subtitle">
              {importedCount > 0
                ? `${importedCount} dossier${importedCount > 1 ? "s" : ""} importé${importedCount > 1 ? "s" : ""} depuis Pennylane. `
                : "Choisissez les dossiers à activer dans Vyzor. "}
              Vous pourrez modifier ce choix plus tard.
            </p>

            <div className="vy-selbar">
              <span>
                <strong>{selectedCount}</strong> / {totalCount} sélectionné{selectedCount > 1 ? "s" : ""}
              </span>
              <div className="vy-selbar-actions">
                <button type="button" disabled={busy || totalCount === 0}
                  onClick={() => setSelectedIds(new Set((sortedMappings ?? []).map((m) => m.id)))}>
                  Tout cocher
                </button>
                <button type="button" disabled={busy || selectedCount === 0}
                  onClick={() => setSelectedIds(new Set())}>
                  Tout décocher
                </button>
              </div>
            </div>

            <div className="vy-list">
              {sortedMappings?.map((m) => {
                const selected = selectedIds.has(m.id);
                const displayName = m.externalCompanyName || `Dossier ${m.externalCompanyId}`;
                return (
                  <button key={m.id} type="button" onClick={() => toggle(m.id)} disabled={busy}
                    className={`vy-row ${selected ? "selected" : ""}`}>
                    {selected ? <Check className="vy-row-check" size={18} aria-hidden /> : <Circle className="vy-row-circle" size={18} aria-hidden />}
                    <Building2 size={16} className="vy-row-bld" aria-hidden />
                    <span className="vy-row-info">
                      <span className="vy-row-name">{displayName}</span>
                      <span className="vy-row-id">ID Pennylane : {m.externalCompanyId}</span>
                    </span>
                  </button>
                );
              })}
              {sortedMappings?.length === 0 ? (
                <p className="vy-empty">
                  Aucun dossier disponible. Reconnectez-vous à Pennylane si vous attendiez d&apos;autres dossiers.
                </p>
              ) : null}
            </div>

            {error ? <p className="vy-error">{error}</p> : null}

            <div className="vy-actions">
              <button type="button" className="vy-ghost" disabled={busy}
                onClick={() => router.push(ROUTES.CABINET_ADD_COMPANY)}>
                Retour
              </button>
              <button type="button" className="vy-submit" disabled={busy || selectedCount === 0}
                onClick={() => void activateSelection()}>
                {busy ? <span className="vy-spinner" aria-hidden /> : `Activer ${selectedCount} dossier${selectedCount > 1 ? "s" : ""}`}
              </button>
            </div>
          </>
        )}
      </main>

      <style jsx>{`
        .vy-card { width: 100%; max-width: 600px; padding: 34px 36px; border-radius: 22px; background: rgba(15,15,18,0.75); backdrop-filter: blur(24px); -webkit-backdrop-filter: blur(24px); border: 1px solid rgba(197,160,89,0.18); box-shadow: 0 0 52px rgba(197,160,89,0.06), 0 28px 64px rgba(0,0,0,0.55), inset 0 1px 0 rgba(255,255,255,0.05); animation: vy-card-in 0.6s cubic-bezier(0.16, 1, 0.3, 1); }
        @keyframes vy-card-in { from { opacity: 0; transform: translateY(16px); } to { opacity: 1; transform: translateY(0); } }
        .vy-loading { display: flex; align-items: center; gap: 8px; padding: 24px 0; color: #9ca3af; font-size: 14px; }
        .vy-spin { animation: vy-spin 0.8s linear infinite; color: #c5a059; }
        @keyframes vy-spin { to { transform: rotate(360deg); } }
        .vy-title { color: #fff; font-size: 23px; font-weight: 600; margin: 0 0 8px; letter-spacing: -0.4px; }
        .vy-subtitle { color: #9ca3af; font-size: 14px; line-height: 1.6; margin: 0 0 18px; }
        .vy-selbar { display: flex; align-items: center; justify-content: space-between; padding: 10px 14px; border-radius: 10px; background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.06); margin-bottom: 12px; color: #9ca3af; font-size: 13px; }
        .vy-selbar strong { color: #c5a059; font-weight: 600; }
        .vy-selbar-actions { display: flex; gap: 4px; }
        .vy-selbar-actions button { background: none; border: none; color: #6b7280; font-size: 12px; font-family: inherit; cursor: pointer; padding: 4px 6px; border-radius: 6px; }
        .vy-selbar-actions button:hover:not(:disabled) { color: #c5a059; }
        .vy-selbar-actions button:disabled { opacity: 0.4; cursor: default; }
        .vy-list { display: flex; flex-direction: column; gap: 8px; max-height: 46vh; overflow-y: auto; }
        .vy-row { display: flex; align-items: center; gap: 12px; width: 100%; padding: 12px 14px; border-radius: 12px; text-align: left; cursor: pointer; background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.08); transition: border-color 0.18s, background 0.18s; }
        .vy-row:hover:not(:disabled) { border-color: rgba(197,160,89,0.3); }
        .vy-row.selected { border-color: rgba(197,160,89,0.6); background: rgba(197,160,89,0.06); box-shadow: 0 0 0 1px rgba(197,160,89,0.15); }
        .vy-row:disabled { opacity: 0.5; cursor: default; }
        .vy-row-check { color: #c5a059; flex-shrink: 0; }
        .vy-row-circle { color: #4b5563; flex-shrink: 0; }
        .vy-row-bld { color: #9ca3af; flex-shrink: 0; }
        .vy-row-info { min-width: 0; flex: 1; display: flex; flex-direction: column; }
        .vy-row-name { color: #fff; font-size: 14px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .vy-row-id { color: #6b7280; font-size: 11px; font-family: "JetBrains Mono", monospace; }
        .vy-empty { padding: 24px; text-align: center; font-size: 13px; color: #9ca3af; border-radius: 12px; background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.06); }
        .vy-error { margin-top: 14px; padding: 10px 13px; border-radius: 10px; background: rgba(239,68,68,0.1); border: 1px solid rgba(239,68,68,0.25); color: #fca5a5; font-size: 13px; }
        .vy-actions { display: flex; align-items: center; gap: 12px; margin-top: 20px; }
        .vy-ghost { padding: 0 16px; height: 48px; border-radius: 12px; font-size: 13px; font-family: inherit; cursor: pointer; color: #9ca3af; background: transparent; border: 1px solid rgba(255,255,255,0.08); }
        .vy-ghost:hover:not(:disabled) { color: #fff; border-color: rgba(255,255,255,0.15); }
        .vy-submit { flex: 1; height: 48px; border: none; border-radius: 12px; background: linear-gradient(180deg, #d4af6a 0%, #c5a059 50%, #a8853f 100%); color: #1a1505; font-weight: 600; font-size: 15px; font-family: inherit; cursor: pointer; display: flex; align-items: center; justify-content: center; box-shadow: 0 0 24px rgba(197,160,89,0.25); transition: transform 0.15s, box-shadow 0.25s, filter 0.2s; }
        .vy-submit:hover:not(:disabled) { box-shadow: 0 0 36px rgba(197,160,89,0.4); filter: brightness(1.05); }
        .vy-submit:active:not(:disabled) { transform: scale(0.985); }
        .vy-submit:disabled, .vy-ghost:disabled { opacity: 0.6; cursor: not-allowed; }
        .vy-spinner { width: 18px; height: 18px; border: 2px solid rgba(26,21,5,0.3); border-top-color: #1a1505; border-radius: 50%; animation: vy-spin 0.7s linear infinite; }
        @media (max-width: 600px) { .vy-card { padding: 26px 22px; } }
      `}</style>
    </AuthBackground>
  );
}
