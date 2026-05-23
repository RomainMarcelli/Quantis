// File: components/auth/InviteAcceptView.tsx
// Landing d'invitation entreprise (/invite/[token]) — refonte visuelle Romain,
// branchée sur notre flux : lookup public GET /api/invite/[token] (états
// valid/expired/used/not_found gérés), puis "Activer mon accès" → /activate?token=
// (page dédiée de création de mot de passe). Icônes lucide (Tabler non chargé).
"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Building2, Check, Clock, Copy, Loader2 } from "lucide-react";
import { ROUTES } from "@/lib/config/routes";

type InviteState =
  | { status: "loading" }
  | { status: "valid"; companyName: string; email: string }
  | { status: "expired" | "used" | "not_found" }
  | { status: "error"; message: string };

type ApiResponse =
  | { status: "valid"; companyName: string; email: string }
  | { status: "expired" | "used" | "not_found"; companyName?: string }
  | { error?: string };

const EXPIRES_IN = "7 jours";

export function InviteAcceptView({ token }: { token: string }) {
  const router = useRouter();
  const [state, setState] = useState<InviteState>({ status: "loading" });
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  const activationUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}${ROUTES.ACTIVATE(token)}`
      : ROUTES.ACTIVATE(token);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(`/api/invite/${encodeURIComponent(token)}`);
        const payload = (await res.json().catch(() => ({}))) as ApiResponse;
        if (cancelled) return;
        if ("status" in payload && payload.status === "valid") {
          setState({ status: "valid", companyName: payload.companyName, email: payload.email });
        } else if (
          "status" in payload &&
          (payload.status === "expired" || payload.status === "used" || payload.status === "not_found")
        ) {
          setState({ status: payload.status });
        } else {
          setState({ status: "error", message: ("error" in payload && payload.error) || "Réponse inattendue." });
        }
      } catch (err) {
        if (!cancelled) {
          setState({ status: "error", message: err instanceof Error ? err.message : "Erreur inconnue." });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  function handleActivate() {
    if (state.status !== "valid") return;
    setLoading(true);
    router.push(ROUTES.ACTIVATE(token));
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(activationUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      /* fallback silencieux */
    }
  }

  return (
    <div className="vy-inv">
      <div className="vy-inv-grid" aria-hidden />
      <div className="vy-inv-glow vy-inv-glow-1" aria-hidden />
      <div className="vy-inv-glow vy-inv-glow-2" aria-hidden />
      <div className="vy-inv-vignette" aria-hidden />

      <main className="vy-inv-card" role="main">
        <div className="vy-inv-brand">
          <div className="vy-inv-mark">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
              <circle cx="12" cy="12" r="9" stroke="#C5A059" strokeWidth="1.6" />
              <circle cx="12" cy="12" r="3" fill="#C5A059" />
              <path d="M18 18l3.5 3.5" stroke="#C5A059" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </div>
          <span className="vy-inv-wordmark">VYZOR</span>
        </div>

        <div className="vy-inv-sep" aria-hidden />

        {state.status === "loading" ? (
          <div className="vy-inv-loading">
            <Loader2 className="vy-inv-spin" size={22} aria-hidden />
          </div>
        ) : null}

        {state.status === "valid" ? (
          <>
            <div className="vy-inv-body">
              <p className="vy-inv-from">
                <Building2 size={14} aria-hidden /> Votre cabinet comptable
              </p>
              <h1 className="vy-inv-title">
                Votre cockpit financier<br />
                <span className="vy-inv-company">{state.companyName}</span>
                <span className="vy-inv-cursor" aria-hidden>_</span>
              </h1>
              <p className="vy-inv-desc">
                Votre cabinet a préparé un espace Vyzor pour votre entreprise.
                Trésorerie, KPIs, simulateur de scénarios et rapports — disponibles
                en quelques secondes.
              </p>
            </div>

            <div className="vy-inv-pills">
              {["Trésorerie", "KPIs", "Simulateur", "Rapports PDF"].map((f) => (
                <span key={f} className="vy-inv-pill">
                  <Check size={12} aria-hidden /> {f}
                </span>
              ))}
            </div>

            <button className="vy-inv-cta" onClick={handleActivate} disabled={loading}>
              {loading ? (
                <span className="vy-inv-spinner" aria-hidden />
              ) : (
                <>
                  Activer mon accès
                  <ArrowRight size={18} aria-hidden />
                </>
              )}
            </button>

            <div className="vy-inv-meta">
              <Clock size={14} aria-hidden />
              <span>
                Lien valable <strong>{EXPIRES_IN}</strong> · Usage unique · Vous
                définirez votre mot de passe à l&apos;étape suivante.
              </span>
            </div>

            <div className="vy-inv-fallback">
              <span className="vy-inv-fallback-label">Lien d&apos;activation</span>
              <div className="vy-inv-fallback-row">
                <code className="vy-inv-fallback-url">{activationUrl}</code>
                <button className="vy-inv-copy" onClick={handleCopy} aria-label="Copier le lien">
                  {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
                </button>
              </div>
            </div>
          </>
        ) : null}

        {state.status === "expired" || state.status === "used" || state.status === "not_found" || state.status === "error" ? (
          <div className="vy-inv-body">
            <h1 className="vy-inv-title">Invitation indisponible</h1>
            <p className="vy-inv-desc">
              {state.status === "expired"
                ? "Cette invitation a expiré. Demandez à votre cabinet d'en envoyer une nouvelle."
                : state.status === "used"
                  ? "Cette invitation a déjà été utilisée. Connectez-vous directement."
                  : state.status === "not_found"
                    ? "Invitation introuvable. Vérifiez le lien reçu par email."
                    : state.status === "error"
                      ? `Erreur : ${state.message}`
                      : "Invitation indisponible."}
            </p>
            <button className="vy-inv-cta" onClick={() => router.push(ROUTES.LOGIN)}>
              Aller à la connexion
              <ArrowRight size={18} aria-hidden />
            </button>
          </div>
        ) : null}
      </main>

      <style jsx>{`
        .vy-inv { position: relative; min-height: 100vh; width: 100%; display: flex; align-items: center; justify-content: center; padding: 32px 24px; background: #09090b; overflow: hidden; font-family: "Inter", system-ui, -apple-system, sans-serif; }
        .vy-inv-grid { position: absolute; inset: -2px; background-image: linear-gradient(rgba(255,255,255,0.028) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.028) 1px, transparent 1px); background-size: 48px 48px; mask-image: radial-gradient(circle at 50% 45%, #000 0%, #000 30%, transparent 75%); -webkit-mask-image: radial-gradient(circle at 50% 45%, #000 0%, #000 30%, transparent 75%); animation: vy-inv-drift 32s linear infinite; }
        @keyframes vy-inv-drift { to { background-position: 48px 48px, 48px 48px; } }
        .vy-inv-glow { position: absolute; border-radius: 50%; filter: blur(48px); pointer-events: none; }
        .vy-inv-glow-1 { top: -100px; right: -60px; width: 480px; height: 480px; background: radial-gradient(circle, rgba(197,160,89,0.16), rgba(197,160,89,0) 70%); animation: vy-inv-pulse 8s ease-in-out infinite; }
        .vy-inv-glow-2 { bottom: -120px; left: -60px; width: 400px; height: 400px; background: radial-gradient(circle, rgba(197,160,89,0.09), rgba(197,160,89,0) 70%); animation: vy-inv-pulse 11s ease-in-out infinite 2s; }
        @keyframes vy-inv-pulse { 0%, 100% { opacity: 0.5; transform: scale(1); } 50% { opacity: 1; transform: scale(1.07); } }
        .vy-inv-vignette { position: absolute; inset: 0; pointer-events: none; background: radial-gradient(ellipse at center, transparent 45%, rgba(0,0,0,0.6) 100%); }
        .vy-inv-card { position: relative; z-index: 1; width: 100%; max-width: 520px; padding: 36px 38px; border-radius: 22px; background: rgba(15,15,18,0.75); backdrop-filter: blur(24px); -webkit-backdrop-filter: blur(24px); border: 1px solid rgba(197,160,89,0.18); box-shadow: 0 0 52px rgba(197,160,89,0.06), 0 28px 64px rgba(0,0,0,0.55), inset 0 1px 0 rgba(255,255,255,0.05); animation: vy-inv-in 0.65s cubic-bezier(0.16, 1, 0.3, 1); }
        @keyframes vy-inv-in { from { opacity: 0; transform: translateY(20px); } to { opacity: 1; transform: translateY(0); } }
        .vy-inv-brand { display: flex; align-items: center; gap: 9px; margin-bottom: 24px; }
        .vy-inv-mark { width: 30px; height: 30px; border-radius: 8px; border: 1px solid rgba(197,160,89,0.4); background: rgba(197,160,89,0.06); display: flex; align-items: center; justify-content: center; }
        .vy-inv-wordmark { color: #fff; font-weight: 600; letter-spacing: 2.5px; font-size: 14px; }
        .vy-inv-sep { width: 100%; height: 1px; background: rgba(255,255,255,0.06); margin-bottom: 28px; }
        .vy-inv-loading { display: flex; justify-content: center; padding: 24px 0; color: #9ca3af; }
        .vy-inv-spin { animation: vy-inv-spin 0.8s linear infinite; }
        @keyframes vy-inv-spin { to { transform: rotate(360deg); } }
        .vy-inv-from { display: flex; align-items: center; gap: 7px; color: #9ca3af; font-size: 13px; margin: 0 0 14px; }
        .vy-inv-from :global(svg) { color: #6b7280; }
        .vy-inv-title { color: #fff; font-size: 30px; font-weight: 600; line-height: 1.25; letter-spacing: -0.6px; margin: 0 0 16px; }
        .vy-inv-company { background: linear-gradient(135deg, #d4af6a 0%, #c5a059 55%, #a8853f 100%); -webkit-background-clip: text; -webkit-text-fill-color: transparent; background-clip: text; }
        .vy-inv-cursor { display: inline-block; color: #c5a059; opacity: 1; animation: vy-inv-blink 1.1s step-end infinite; font-weight: 300; margin-left: 2px; }
        @keyframes vy-inv-blink { 0%, 100% { opacity: 1; } 50% { opacity: 0; } }
        .vy-inv-desc { color: #9ca3af; font-size: 14.5px; line-height: 1.7; margin: 0 0 24px; }
        .vy-inv-pills { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 28px; }
        .vy-inv-pill { display: inline-flex; align-items: center; gap: 6px; padding: 5px 12px; border-radius: 999px; background: rgba(197,160,89,0.07); border: 1px solid rgba(197,160,89,0.18); color: #c5a059; font-size: 12px; font-weight: 500; }
        .vy-inv-cta { width: 100%; height: 52px; border: none; border-radius: 13px; background: linear-gradient(180deg, #d4af6a 0%, #c5a059 50%, #a8853f 100%); color: #1a1505; font-weight: 600; font-size: 15px; font-family: inherit; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 9px; box-shadow: 0 0 28px rgba(197,160,89,0.22); transition: transform 0.15s, box-shadow 0.25s, filter 0.2s; margin-bottom: 18px; }
        .vy-inv-cta:hover:not(:disabled) { box-shadow: 0 0 42px rgba(197,160,89,0.38); filter: brightness(1.06); }
        .vy-inv-cta:active:not(:disabled) { transform: scale(0.985); }
        .vy-inv-cta:disabled { opacity: 0.7; cursor: default; }
        .vy-inv-spinner { width: 18px; height: 18px; border: 2px solid rgba(26,21,5,0.3); border-top-color: #1a1505; border-radius: 50%; animation: vy-inv-spin 0.7s linear infinite; }
        .vy-inv-meta { display: flex; align-items: flex-start; gap: 8px; color: #6b7280; font-size: 12.5px; line-height: 1.6; margin-bottom: 20px; padding: 12px 14px; border-radius: 10px; background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.06); }
        .vy-inv-meta :global(svg) { color: #9ca3af; flex-shrink: 0; margin-top: 1px; }
        .vy-inv-meta strong { color: #d1d5db; font-weight: 500; }
        .vy-inv-fallback { margin-bottom: 4px; }
        .vy-inv-fallback-label { display: block; color: #6b7280; font-size: 11px; font-weight: 500; letter-spacing: 0.5px; margin-bottom: 7px; }
        .vy-inv-fallback-row { display: flex; align-items: center; gap: 10px; padding: 10px 14px; border-radius: 10px; background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.06); }
        .vy-inv-fallback-url { flex: 1; font-family: "JetBrains Mono", "Fira Code", monospace; font-size: 11.5px; color: #c5a059; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; background: none; }
        .vy-inv-copy { flex-shrink: 0; width: 30px; height: 30px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.08); background: rgba(255,255,255,0.03); color: #9ca3af; display: flex; align-items: center; justify-content: center; cursor: pointer; transition: background 0.2s, color 0.2s, border-color 0.2s; }
        .vy-inv-copy:hover { background: rgba(197,160,89,0.08); color: #c5a059; border-color: rgba(197,160,89,0.25); }
        @media (max-width: 560px) { .vy-inv-card { padding: 28px 22px; } .vy-inv-title { font-size: 24px; } .vy-inv-fallback-url { font-size: 10px; } }
        @media (prefers-reduced-motion: reduce) { .vy-inv-grid, .vy-inv-glow-1, .vy-inv-glow-2, .vy-inv-card, .vy-inv-cursor, .vy-inv-spin { animation: none; } }
      `}</style>
    </div>
  );
}
