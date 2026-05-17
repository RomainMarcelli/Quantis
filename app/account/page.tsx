// File: app/account/page.tsx
// Role: route serveur App Router qui charge la vue compte avec contexte de provenance (analysis/upload).
import { AuthGate } from "@/components/auth/AuthGate";
import { AccountTypeGuard } from "@/components/auth/AccountTypeGuard";
import { AccountView } from "@/components/account/AccountView";
import { ACCOUNT_TYPES } from "@/lib/config/account-types";

type AccountPageProps = {
  searchParams?: Promise<{ from?: string }>;
};

export default async function AccountPage({ searchParams }: AccountPageProps) {
  const params = (await searchParams) ?? {};
  const fromAnalysis = params.from === "analysis";

  return (
    <main className="mx-auto min-h-screen w-full max-w-6xl px-4 py-8">
      <AuthGate>
        <AccountTypeGuard allowed={[ACCOUNT_TYPES.COMPANY_OWNER]}>
          <AccountView fromAnalysis={fromAnalysis} />
        </AccountTypeGuard>
      </AuthGate>
    </main>
  );
}
