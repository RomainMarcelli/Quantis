import { Suspense } from "react";
import { AuthGate } from "@/components/auth/AuthGate";
import { AnalysisDetailView } from "@/components/analysis/AnalysisDetailView";
import { VyzorBenchmarkProvider } from "@/lib/benchmark/BenchmarkContext";
import { VyzorLoader } from "@/components/ui/VyzorLoader";

// `AnalysisDetailView` lit `useSearchParams()` (?tab=…). Sans <Suspense>, Next
// exclut tout le sous-arbre du prérendu → au PREMIER accès l'utilisateur ne
// voit que le fond sombre de `premium-analysis-root` (écran noir) jusqu'à
// l'hydratation client ; au 2e accès le bundle est en cache → instantané.
// Le boundary Suspense garantit un VyzorLoader (et non un écran noir) tant que
// le rendu client n'est pas prêt. Cf. FIX_ANALYSIS_BLACK_SCREEN.
export default function AnalysisLatestPage() {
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
            <AnalysisDetailView />
          </Suspense>
        </VyzorBenchmarkProvider>
      </AuthGate>
    </main>
  );
}
