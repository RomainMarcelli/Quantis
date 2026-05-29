// File: components/cabinet/CabinetDossierEntry.tsx
// Role: composant d'entrée d'un dossier cabinet. Définit activeCompanyId
// dans le store global (Provider du layout), auto-active la source
// comptable (déduite de la dernière analyse de la company), puis
// redirige vers /synthese (page par défaut du cockpit).
//
// IMPORTANT : ne PAS wrapper avec un ActiveCompanyProvider local — le
// store global du layout doit être utilisé, sinon le setActiveCompanyId
// agit sur une instance isolée et /synthese lit l'ancienne valeur.
//
// Auto-activation de la source (17/05/2026) : sans ça, SyntheseView
// ligne 169 filtre strictement par activeAccountingSource → null →
// "Aucune synthèse disponible". On déduit la source du provider de
// l'analyse la plus récente du dossier et on l'écrit en Firestore.
"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ChevronRight, Loader2 } from "lucide-react";
import { doc, getDoc } from "firebase/firestore";
import { firebaseAuth, firestoreDb } from "@/lib/firebase";
import { useActiveCompany } from "@/lib/stores/activeCompanyStore";
import { ROUTES } from "@/lib/config/routes";
import { listUserAnalyses } from "@/services/analysisStore";
import { writeActiveAccountingSource } from "@/services/dataSourcesStore";
import type { AccountingSource } from "@/types/dataSources";

export function CabinetDossierEntry({ companyId }: { companyId: string }) {
  const router = useRouter();
  const { setActiveCompanyId } = useActiveCompany();
  const [companyName, setCompanyName] = useState<string | null>(null);

  // Set la company active dans le store global, auto-active la source
  // si nécessaire, puis redirige vers /synthese.
  useEffect(() => {
    if (!companyId) return;
    setActiveCompanyId(companyId);

    void (async () => {
      const uid = firebaseAuth.currentUser?.uid;

      // Auto-activation source : déduit du provider de l'analyse la plus
      // récente du dossier. Override la source précédente si elle ne
      // correspond pas (cas : user a accidentellement cliqué une tuile
      // d'une autre source dans /documents — on remet en cohérence avec
      // ce que le dossier a réellement comme données).
      if (uid) {
        try {
          const analyses = await listUserAnalyses(uid, undefined, companyId);
          if (analyses.length > 0) {
            const latest = analyses[0]!;
            const provider = latest.sourceMetadata?.provider ?? null;
            let inferred: AccountingSource | null = null;
            let folder: string | null = null;
            if (
              provider === "pennylane" ||
              provider === "myunisoft" ||
              provider === "odoo"
            ) {
              inferred = provider;
            } else if (provider === "fec" || provider === "upload") {
              inferred = "fec";
              folder = latest.folderName?.trim() || null;
            }

            if (inferred) {
              // Lit la source actuelle (doc PARTAGÉ du dossier, cohérent avec
              // ce que lisent /synthese & co) pour ne pas réécrire inutilement.
              const dsRef = doc(
                firestoreDb,
                "companies",
                companyId,
                "settings",
                "dataSources"
              );
              const dsSnap = await getDoc(dsRef);
              const existing = dsSnap.data()?.activeAccountingSource as
                | AccountingSource
                | null
                | undefined;
              if (existing !== inferred) {
                await writeActiveAccountingSource(uid, inferred, folder, companyId);
              }
            }
          }
        } catch {
          /* best-effort — la page synthèse affichera son fallback si rien */
        }

        // Fetch le nom de la company pour le breadcrumb (best effort).
        try {
          const { firebaseAuthGateway } = await import("@/services/auth");
          const idToken = await firebaseAuthGateway.getIdToken();
          if (idToken) {
            const res = await fetch("/api/cabinet/portefeuille", {
              headers: { Authorization: `Bearer ${idToken}` },
            });
            if (res.ok) {
              const data = (await res.json()) as {
                dossiers: Array<{
                  companyId: string;
                  name: string;
                  externalCompanyName: string | null;
                }>;
              };
              const match = data.dossiers.find((d) => d.companyId === companyId);
              if (match) setCompanyName(match.externalCompanyName || match.name);
            }
          }
        } catch {
          /* swallow */
        }
      }

      // Redirection vers /synthese une fois l'auto-activation tentée. Le
      // delay résiduel laisse à React le temps de propager le store.
      window.setTimeout(() => {
        router.replace(ROUTES.SYNTHESE);
      }, 150);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId]);

  return (
    <div className="mx-auto w-full max-w-3xl py-8">
      {/* Breadcrumb */}
      <nav className="mb-6 flex items-center gap-1.5 text-xs">
        <Link
          href="/cabinet/portefeuille"
          className="transition hover:underline"
          style={{ color: "var(--app-brand-gold-deep)" }}
        >
          Portefeuille
        </Link>
        <ChevronRight className="h-3 w-3" style={{ color: "var(--app-text-tertiary)" }} />
        <span style={{ color: "var(--app-text-primary)" }}>
          {companyName ?? "Chargement du dossier…"}
        </span>
      </nav>
      <div
        className="flex items-center gap-3 rounded-xl p-6"
        style={{
          backgroundColor: "rgb(var(--app-card-bg-rgb, 15 15 18) / 85%)",
          border: "1px solid var(--app-border)",
          backdropFilter: "blur(24px)",
        }}
      >
        <Loader2 className="h-5 w-5 animate-spin" style={{ color: "var(--app-brand-gold-deep)" }} />
        <p className="text-sm" style={{ color: "var(--app-text-secondary)" }}>
          Ouverture du cockpit pour ce dossier…
        </p>
      </div>
    </div>
  );
}
