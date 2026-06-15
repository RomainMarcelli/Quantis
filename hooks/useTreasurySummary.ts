// File: hooks/useTreasurySummary.ts
// Hook UNIFIÉ qui résout LE BankingSummary à afficher dans la page Trésorerie.
// Source possible :
//   - "bridge"  → useBridgeStatus().status.summary  (Open Banking temps réel)
//   - "manual"  → import Excel persisté en Firestore (banking_summaries_manual)
//
// Politique :
//   - Si UNE seule source dispo : on l'utilise.
//   - Si LES DEUX dispos : on respecte la préférence utilisateur (localStorage),
//     défaut = bridge. Un toggle dans la page permet le switch sans perdre
//     l'autre source.
"use client";

import { useCallback, useEffect, useState } from "react";
import { useBridgeStatus } from "@/lib/banking/useBridgeStatus";
import {
  getManualSummary,
  type ManualTreasurySummary,
} from "@/services/treasury/manualSummaryStore";
import type { BankingSummary } from "@/types/banking";

export type TreasurySource = "bridge" | "manual";

const PREF_KEY_PREFIX = "vyzor.treasury.source.v1::";

function readPreference(companyId: string | null): TreasurySource | null {
  if (!companyId || typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(`${PREF_KEY_PREFIX}${companyId}`);
    return raw === "bridge" || raw === "manual" ? raw : null;
  } catch {
    return null;
  }
}

function writePreference(companyId: string | null, value: TreasurySource): void {
  if (!companyId || typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`${PREF_KEY_PREFIX}${companyId}`, value);
  } catch {
    /* best-effort */
  }
}

export type UseTreasurySummaryResult = {
  summary: BankingSummary | null;
  source: TreasurySource | null;
  /** Indique quelles sources sont effectivement présentes. */
  available: { bridge: boolean; manual: boolean };
  manualRecord: ManualTreasurySummary | null;
  loading: boolean;
  setPreferredSource: (next: TreasurySource) => void;
  reloadManual: () => Promise<void>;
};

export function useTreasurySummary(
  companyId: string | null | undefined,
): UseTreasurySummaryResult {
  const bridge = useBridgeStatus();
  const [manual, setManual] = useState<ManualTreasurySummary | null>(null);
  const [loadingManual, setLoadingManual] = useState(false);
  const [pref, setPref] = useState<TreasurySource | null>(null);

  const reloadManual = useCallback(async () => {
    if (!companyId) {
      setManual(null);
      return;
    }
    setLoadingManual(true);
    try {
      const rec = await getManualSummary(companyId);
      setManual(rec);
    } catch {
      setManual(null);
    } finally {
      setLoadingManual(false);
    }
  }, [companyId]);

  useEffect(() => {
    void reloadManual();
  }, [reloadManual]);

  useEffect(() => {
    setPref(readPreference(companyId ?? null));
  }, [companyId]);

  const bridgeAvailable = Boolean(bridge.status?.connected && bridge.status.summary);
  const manualAvailable = manual !== null;

  let source: TreasurySource | null = null;
  let summary: BankingSummary | null = null;
  if (bridgeAvailable && manualAvailable) {
    source = pref ?? "bridge";
    summary = source === "manual" ? manual!.summary : bridge.status!.summary!;
  } else if (bridgeAvailable) {
    source = "bridge";
    summary = bridge.status!.summary!;
  } else if (manualAvailable) {
    source = "manual";
    summary = manual!.summary;
  }

  function setPreferredSource(next: TreasurySource) {
    writePreference(companyId ?? null, next);
    setPref(next);
  }

  return {
    summary,
    source,
    available: { bridge: bridgeAvailable, manual: manualAvailable },
    manualRecord: manual,
    loading: bridge.loading || loadingManual,
    setPreferredSource,
    reloadManual,
  };
}
