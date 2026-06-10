// app/etats-financiers/tft/page.tsx
// Page "Tableau de flux de trésorerie" (TFT — méthode indirecte).
// Source comptable uniquement (ne dépend PAS de Bridge) : rapproche le
// résultat net aux variations du bilan (BFR, immobilisations, emprunts,
// capital) pour expliquer la variation des disponibilités sur la période.
import { AuthGate } from "@/components/auth/AuthGate";
import { FinancialStatementsView } from "@/components/financials/FinancialStatementsView";

export default function TftPage() {
  return (
    <main className="premium-analysis-root relative min-h-screen w-full px-3 py-8 md:px-4 lg:px-6">
      <AuthGate>
        <FinancialStatementsView mode="tft" />
      </AuthGate>
    </main>
  );
}
