// File: components/treasury/TreasuryPageView.tsx
// Page Trésorerie : consomme `useTreasurySummary` qui résout la source active
// (Bridge OU import Excel). Quand les DEUX sources sont disponibles, un
// toggle permet de switcher (préférence persistée en localStorage).
"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { FileSpreadsheet, Landmark } from "lucide-react";
import { AppHeader } from "@/components/layout/AppHeader";
import { AppSidebar } from "@/components/layout/AppSidebar";
import { AuthGate } from "@/components/auth/AuthGate";
import { ActiveSourceBadge } from "@/components/source/ActiveSourceBadge";
import { TreasuryTab } from "@/components/banking/TreasuryTab";
import { TreasuryEmptyState } from "@/components/banking/TreasuryEmptyState";
import { useTreasurySummary, type TreasurySource } from "@/hooks/useTreasurySummary";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { firebaseAuthGateway } from "@/services/auth";
import { getUserProfile } from "@/services/userProfileStore";

export function TreasuryPageView() {
  const router = useRouter();
  const companyId = useEffectiveCompanyId();
  const treasury = useTreasurySummary(companyId);
  const [companyName, setCompanyName] = useState("Vyzor");
  const [greetingName, setGreetingName] = useState("Utilisateur");

  useEffect(() => {
    const unsubscribe = firebaseAuthGateway.subscribe(async (user) => {
      if (!user) {
        router.replace("/");
        return;
      }
      try {
        const profile = await getUserProfile(user.uid);
        setCompanyName(profile?.companyName?.trim() || "Vyzor");
        setGreetingName(
          profile?.firstName?.trim() ||
            (user.displayName?.trim().split(" ")[0] ?? user.email?.split("@")[0]) ||
            "Utilisateur",
        );
      } catch {
        /* best-effort */
      }
    });
    return unsubscribe;
  }, [router]);

  const bothAvailable = treasury.available.bridge && treasury.available.manual;

  return (
    <section className="w-full space-y-4">
      <AppHeader
        variant="data"
        companyName={companyName}
        subtitle={
          treasury.source === "manual"
            ? "Trésorerie · import Excel"
            : "Trésorerie · agrégation bancaire Bridge"
        }
        contextBadge={<ActiveSourceBadge analysis={null} />}
      />

      <div className="relative grid gap-6 grid-cols-1 lg:grid-cols-[auto_minmax(0,1fr)]">
        <AppSidebar activeRoute="tresorerie" accountFirstName={greetingName} />

        <div className="space-y-4">
          {bothAvailable && treasury.source ? (
            <SourceToggle
              current={treasury.source}
              onChange={treasury.setPreferredSource}
            />
          ) : null}

          {treasury.loading && !treasury.summary ? (
            <div
              className="precision-card rounded-2xl px-4 py-3 text-sm"
              style={{ color: "var(--app-text-secondary)" }}
            >
              Chargement de la trésorerie…
            </div>
          ) : treasury.summary ? (
            <TreasuryTab summary={treasury.summary} companyId={companyId} />
          ) : (
            <TreasuryEmptyState />
          )}
        </div>
      </div>
    </section>
  );
}

function SourceToggle({
  current,
  onChange,
}: {
  current: TreasurySource;
  onChange: (next: TreasurySource) => void;
}) {
  const opts: Array<{
    id: TreasurySource;
    label: string;
    Icon: typeof Landmark;
  }> = [
    { id: "bridge", label: "Bridge", Icon: Landmark },
    { id: "manual", label: "Import Excel", Icon: FileSpreadsheet },
  ];
  return (
    <div
      className="flex flex-wrap items-center gap-2 rounded-xl px-3 py-2"
      style={{
        backgroundColor: "rgb(var(--app-card-bg-rgb, 15 15 18) / 70%)",
        border: "1px solid var(--app-border)",
      }}
    >
      <span
        className="text-[11px] font-semibold uppercase tracking-wider"
        style={{ color: "var(--app-text-tertiary)" }}
      >
        Source affichée
      </span>
      <div
        role="radiogroup"
        aria-label="Source des données de trésorerie"
        className="inline-flex rounded-lg p-0.5"
        style={{
          backgroundColor: "var(--app-surface-soft)",
          border: "1px solid var(--app-border)",
        }}
      >
        {opts.map((o) => {
          const active = o.id === current;
          return (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(o.id)}
              className="inline-flex items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors"
              style={{
                minHeight: 32,
                backgroundColor: active
                  ? "rgb(var(--app-brand-gold-deep-rgb) / 12%)"
                  : "transparent",
                border: active
                  ? "1px solid rgb(var(--app-brand-gold-deep-rgb) / 40%)"
                  : "1px solid transparent",
                color: active
                  ? "var(--app-brand-gold-deep)"
                  : "var(--app-text-secondary)",
              }}
            >
              <o.Icon className="h-3.5 w-3.5" />
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default function TreasuryPage() {
  return (
    <main className="premium-analysis-root relative min-h-screen w-full px-3 py-8 md:px-4 lg:px-6">
      <AuthGate>
        <TreasuryPageView />
      </AuthGate>
    </main>
  );
}
