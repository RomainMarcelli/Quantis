// File: components/auth/authChrome.tsx
// Composants de marque PARTAGÉS pour les pages hors-cockpit (identiques partout) :
// logo Vyzor + badges de confiance. Styles inline (pas de dépendance Tailwind),
// icônes lucide (Tabler non chargé dans le repo).
import Image from "next/image";
import { Lock, MapPin, ShieldCheck } from "lucide-react";

/** Logo + wordmark VYZOR — en haut de chaque carte. Utilise le logo officiel de
 *  la marque (même fichier que VyzorLogo du cockpit) au lieu de l'ancien
 *  placeholder SVG (loupe générique). */
export function AuthBrand({ marginBottom = 24 }: { marginBottom?: number }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 9, marginBottom }}>
      <Image
        src="/images/Logo/vyzor_ribbon_transparent.svg"
        alt="Logo Vyzor"
        width={30}
        height={30}
        priority
        unoptimized
        style={{ width: 30, height: 30, objectFit: "contain" }}
      />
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
