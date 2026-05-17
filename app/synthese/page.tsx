// File: app/synthese/page.tsx
// Role: route App Router de la vue Synthese (lecture executive des KPI, tendances, alertes et actions).
import { AuthGate } from "@/components/auth/AuthGate";
import { AccountTypeGuard } from "@/components/auth/AccountTypeGuard";
import { SyntheseView } from "@/components/synthese/SyntheseView";
import { VyzorBenchmarkProvider } from "@/lib/benchmark/BenchmarkContext";
import { ACCOUNT_TYPES } from "@/lib/config/account-types";

export default function SynthesePage() {
  return (
    <main className="premium-analysis-root relative min-h-screen w-full px-3 py-8 md:px-4 lg:px-6">
      <AuthGate>
        <AccountTypeGuard allowed={[ACCOUNT_TYPES.COMPANY_OWNER]}>
          <VyzorBenchmarkProvider>
            <SyntheseView />
          </VyzorBenchmarkProvider>
        </AccountTypeGuard>
      </AuthGate>
    </main>
  );
}