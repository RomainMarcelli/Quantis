import { Suspense } from "react";
import { AuthGate } from "@/components/auth/AuthGate";
import { AnalysisDetailView } from "@/components/analysis/AnalysisDetailView";
import { VyzorBenchmarkProvider } from "@/lib/benchmark/BenchmarkContext";
import { VyzorLoader } from "@/components/ui/VyzorLoader";

type AnalysisDetailPageProps = {
  params: Promise<{ id: string }>;
};

// Cf. app/analysis/page.tsx : `AnalysisDetailView` lit `useSearchParams()`.
// Sans <Suspense>, écran noir au 1er accès jusqu'à l'hydratation client. Le
// boundary affiche un VyzorLoader à la place. Cf. FIX_ANALYSIS_BLACK_SCREEN.
export default async function AnalysisDetailPage({ params }: AnalysisDetailPageProps) {
  const { id } = await params;

  return (
    <main className="premium-analysis-root relative min-h-screen w-full px-3 py-8 md:px-4 lg:px-6">
      <AuthGate>
        <VyzorBenchmarkProvider>
          <Suspense
            fallback={
              <div className="grid min-h-[70vh] w-full place-items-center">
                <VyzorLoader variant="inline" size={48} message="Chargement du tableau de bord…" />
              </div>
            }
          >
            <AnalysisDetailView analysisId={id} />
          </Suspense>
        </VyzorBenchmarkProvider>
      </AuthGate>
    </main>
  );
}
