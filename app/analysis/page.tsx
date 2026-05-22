import { AuthGate } from "@/components/auth/AuthGate";
import { RequireCompanyGate } from "@/components/auth/RequireCompanyGate";
import { AnalysisDetailView } from "@/components/analysis/AnalysisDetailView";
import { VyzorBenchmarkProvider } from "@/lib/benchmark/BenchmarkContext";

export default function AnalysisLatestPage() {
  return (
    <main className="premium-analysis-root relative min-h-screen w-full px-3 py-8 md:px-4 lg:px-6">
      <AuthGate>
        <RequireCompanyGate>
          <VyzorBenchmarkProvider>
            <AnalysisDetailView />
          </VyzorBenchmarkProvider>
        </RequireCompanyGate>
      </AuthGate>
    </main>
  );
}
