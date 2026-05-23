// File: components/auth/authChrome.tsx
// Composants de marque PARTAGÉS pour les pages hors-cockpit (identiques partout) :
// logo Vyzor + badges de confiance. Styles inline (pas de dépendance Tailwind),
// icônes lucide (Tabler non chargé dans le repo).
import { Lock, MapPin, ShieldCheck } from "lucide-react";

/** Logo + wordmark VYZOR — en haut de chaque carte. */
export function AuthBrand({ marginBottom = 24 }: { marginBottom?: number }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 9, marginBottom }}>
      <div
        style={{
          width: 30,
          height: 30,
          borderRadius: 8,
          border: "1px solid rgba(197,160,89,0.4)",
          background: "rgba(197,160,89,0.06)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
          <circle cx="12" cy="12" r="9" stroke="#C5A059" strokeWidth="1.6" />
          <circle cx="12" cy="12" r="3" fill="#C5A059" />
          <path d="M18 18l3.5 3.5" stroke="#C5A059" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      </div>
      <span style={{ color: "#fff", fontWeight: 600, letterSpacing: "2.5px", fontSize: 14 }}>
        VYZOR
      </span>
    </div>
  );
}

/** Badges de confiance — bas de chaque carte. */
export function AuthTrustBadges() {
  const item: React.CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    gap: 5,
    color: "#6b7280",
    fontSize: 11,
  };
  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        justifyContent: "center",
        gap: 16,
        marginTop: 26,
        paddingTop: 20,
        borderTop: "1px solid rgba(255,255,255,0.06)",
      }}
    >
      <span style={item}>
        <Lock size={13} aria-hidden /> AES-256
      </span>
      <span style={item}>
        <ShieldCheck size={13} aria-hidden /> RGPD
      </span>
      <span style={item}>
        <MapPin size={13} aria-hidden /> Hébergé en France
      </span>
    </div>
  );
}
