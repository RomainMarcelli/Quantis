import { AuthGate } from "@/components/auth/AuthGate";
import { AccountTypeGuard } from "@/components/auth/AccountTypeGuard";
import { AnalysisDetailView } from "@/components/analysis/AnalysisDetailView";
import { VyzorBenchmarkProvider } from "@/lib/benchmark/BenchmarkContext";
import { ACCOUNT_TYPES } from "@/lib/config/account-types";

export default function AnalysisLatestPage() {
  return (
    <main className="premium-analysis-root relative min-h-screen w-full px-3 py-8 md:px-4 lg:px-6">
      <AuthGate>
        <AccountTypeGuard allowed={[ACCOUNT_TYPES.COMPANY_OWNER]}>
          <VyzorBenchmarkProvider>
            <AnalysisDetailView />
          </VyzorBenchmarkProvider>
        </AccountTypeGuard>
      </AuthGate>
    </main>
  );
}