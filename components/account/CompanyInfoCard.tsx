// File: components/account/CompanyInfoCard.tsx
// Role: carte "Mon entreprise" de la page /account, réservée au dirigeant
// (company_owner). Lit/écrit le doc Company (source unique, posé par le
// cabinet à l'ajout puis écrasé par le dirigeant à l'activation) — PAS le
// profil user legacy. Les champs (nom, SIREN, secteur, taille, niveau
// finance) sont les mêmes que ceux du formulaire d'activation.
//
// Accès client : les règles Firestore autorisent l'owner à lire/écrire son
// doc companies/{companyId} tant que ownerUserId reste inchangé (cf.
// firestore.rules → match /companies/{companyId}).
"use client";

import { useEffect, useState } from "react";
import { Building2, Loader2 } from "lucide-react";
import { doc, getDoc, serverTimestamp, updateDoc } from "firebase/firestore";
import { VyzorSelect } from "@/components/ui/VyzorSelect";
import { firebaseAuth, firestoreDb } from "@/lib/firebase";
import {
  OTHER_SECTOR_OPTION_VALUE,
  SECTOR_OPTIONS,
  isSectorValue,
} from "@/lib/onboarding/options";
import type { CompanySizeCategory, FinanceLevel } from "@/services/companies/types";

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
const SIZE_VALUES = SIZE_OPTIONS.map((o) => o.value);
const FINANCE_VALUES = FINANCE_OPTIONS.map((o) => o.value);

type LoadState = "loading" | "ready" | "no_company" | "error";
type Toast = { type: "success" | "error"; message: string } | null;

export function CompanyInfoCard() {
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [companyId, setCompanyId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<Toast>(null);

  const [name, setName] = useState("");
  const [siren, setSiren] = useState("");
  const [sector, setSector] = useState("");
  const [customSector, setCustomSector] = useState("");
  const [sizeCategory, setSizeCategory] = useState<CompanySizeCategory | "">("");
  const [financeLevel, setFinanceLevel] = useState<FinanceLevel | "">("");

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    let cancelled = false;
    const unsubscribe = firebaseAuth.onAuthStateChanged(async (user) => {
      if (cancelled) return;
      if (!user) {
        setLoadState("no_company");
        return;
      }
      try {
        const userSnap = await getDoc(doc(firestoreDb, "users", user.uid));
        const cid = userSnap.data()?.companyId;
        if (typeof cid !== "string" || !cid) {
          if (!cancelled) setLoadState("no_company");
          return;
        }
        const companySnap = await getDoc(doc(firestoreDb, "companies", cid));
        if (cancelled) return;
        if (!companySnap.exists()) {
          setLoadState("no_company");
          return;
        }
        const data = companySnap.data();
        setCompanyId(cid);
        setName(typeof data.name === "string" ? data.name : "");
        setSiren(typeof data.siren === "string" ? data.siren : "");
        const sec = typeof data.sector === "string" ? data.sector : "";
        if (sec && !isSectorValue(sec)) {
          setSector(OTHER_SECTOR_OPTION_VALUE);
          setCustomSector(sec);
        } else {
          setSector(sec);
        }
        if (SIZE_VALUES.includes(data.sizeCategory)) {
          setSizeCategory(data.sizeCategory as CompanySizeCategory);
        }
        if (FINANCE_VALUES.includes(data.financeLevel)) {
          setFinanceLevel(data.financeLevel as FinanceLevel);
        }
        setLoadState("ready");
      } catch {
        if (!cancelled) setLoadState("error");
      }
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  async function onSave() {
    if (!companyId || saving) return;
    if (name.trim().length < 2) {
      setToast({ type: "error", message: "Le nom de l'entreprise est requis." });
      return;
    }
    setSaving(true);
    try {
      const resolvedSector =
        sector === OTHER_SECTOR_OPTION_VALUE ? customSector.trim() : sector.trim();
      const patch: Record<string, unknown> = {
        name: name.trim().slice(0, 200),
        siren: siren.trim() || null,
        sector: resolvedSector ? resolvedSector.slice(0, 80) : null,
        sizeCategory: sizeCategory || null,
        financeLevel: financeLevel || null,
        updatedAt: serverTimestamp(),
      };
      await updateDoc(doc(firestoreDb, "companies", companyId), patch);
      setToast({ type: "success", message: "Entreprise mise à jour." });
    } catch {
      setToast({ type: "error", message: "Enregistrement impossible. Réessayez." });
    } finally {
      setSaving(false);
    }
  }

  // Le dirigeant sans Company rattachée (cas rare) ou un compte cabinet ne
  // voient simplement pas la carte.
  if (loadState === "no_company") return null;

  return (
    <section className="precision-card relative z-10 rounded-2xl p-5">
      <div className="flex items-center gap-2.5">
        <Building2 className="h-5 w-5" style={{ color: "var(--app-brand-gold-deep, #C5A059)" }} aria-hidden />
        <h2 className="text-lg font-semibold text-white">Mon entreprise</h2>
      </div>
      <p className="mt-1 text-sm text-white/70">
        Ces informations alimentent vos analyses et le suivi par votre cabinet.
      </p>

      {loadState === "loading" ? (
        <div className="flex justify-center py-8 text-white/60">
          <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
        </div>
      ) : loadState === "error" ? (
        <p className="mt-4 text-sm text-rose-300">
          Impossible de charger les informations de l&apos;entreprise.
        </p>
      ) : (
        <>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-white/85">Nom de l&apos;entreprise</span>
              <div className="quantis-input px-3 py-2">
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full border-0 bg-transparent text-sm text-white outline-none"
                  placeholder="Mon entreprise"
                />
              </div>
            </label>

            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-white/85">SIREN</span>
              <div className="quantis-input px-3 py-2">
                <input
                  value={siren}
                  onChange={(e) => setSiren(e.target.value.replace(/\D/g, "").slice(0, 9))}
                  className="w-full border-0 bg-transparent text-sm text-white outline-none"
                  placeholder="9 chiffres"
                  inputMode="numeric"
                />
              </div>
            </label>

            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-white/85">Secteur d&apos;activité</span>
              <VyzorSelect
                value={sector}
                onChange={(value) => {
                  setSector(value);
                  if (value !== OTHER_SECTOR_OPTION_VALUE) setCustomSector("");
                }}
                placeholder="Choisir un secteur"
                options={[
                  ...SECTOR_OPTIONS.map((item) => ({ value: item, label: item })),
                  { value: OTHER_SECTOR_OPTION_VALUE, label: OTHER_SECTOR_OPTION_VALUE },
                ]}
              />
              {sector === OTHER_SECTOR_OPTION_VALUE ? (
                <div className="quantis-input mt-2 px-3 py-2">
                  <input
                    value={customSector}
                    onChange={(e) => setCustomSector(e.target.value)}
                    className="w-full border-0 bg-transparent text-sm text-white outline-none"
                    placeholder="Précisez votre secteur d'activité"
                  />
                </div>
              ) : null}
            </label>

            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-white/85">Taille de l&apos;entreprise</span>
              <VyzorSelect
                value={sizeCategory}
                onChange={(value) => setSizeCategory(value as CompanySizeCategory | "")}
                placeholder="Choisir une taille"
                options={SIZE_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
              />
            </label>
          </div>

          <div className="mt-4">
            <span className="mb-1.5 block text-sm font-medium text-white/85">Votre niveau en finance</span>
            <div className="flex flex-wrap gap-2">
              {FINANCE_OPTIONS.map((o) => {
                const active = financeLevel === o.value;
                return (
                  <button
                    key={o.value}
                    type="button"
                    onClick={() => setFinanceLevel(active ? "" : o.value)}
                    className="rounded-xl border px-4 py-2 text-sm font-medium transition"
                    style={{
                      color: active ? "var(--app-brand-gold-deep, #C5A059)" : "rgba(255,255,255,0.7)",
                      borderColor: active ? "rgba(197,160,89,0.5)" : "rgba(255,255,255,0.12)",
                      backgroundColor: active ? "rgba(197,160,89,0.08)" : "rgba(255,255,255,0.03)",
                    }}
                  >
                    {o.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={saving}
              onClick={onSave}
              className="btn-gold-premium rounded-xl px-4 py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-60"
            >
              {saving ? "Enregistrement..." : "Mettre à jour l'entreprise"}
            </button>
            {toast ? (
              <p
                className={`inline-flex items-center rounded-lg border px-3 py-1.5 text-xs font-medium ${
                  toast.type === "success"
                    ? "border-emerald-400/35 bg-emerald-500/12 text-emerald-200"
                    : "border-rose-400/35 bg-rose-500/12 text-rose-200"
                }`}
              >
                {toast.message}
              </p>
            ) : null}
          </div>
        </>
      )}
    </section>
  );
}
