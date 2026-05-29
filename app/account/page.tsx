// File: app/account/page.tsx
// Role: route serveur App Router qui charge la vue compte avec contexte de provenance (analysis/upload).
import { AuthGate } from "@/components/auth/AuthGate";
import { AccountView } from "@/components/account/AccountView";

type AccountPageProps = {
  searchParams?: Promise<{ from?: string }>;
};

export default async function AccountPage({ searchParams }: AccountPageProps) {
  const params = (await searchParams) ?? {};
  const fromAnalysis = params.from === "analysis";

  return (
    <main className="mx-auto min-h-screen w-full max-w-6xl px-2 py-3 sm:px-4 sm:py-8">
      <AuthGate>
        <AccountView fromAnalysis={fromAnalysis} />
      </AuthGate>
    </main>
  );
}
