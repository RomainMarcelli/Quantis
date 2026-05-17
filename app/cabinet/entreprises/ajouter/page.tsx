// app/cabinet/entreprises/ajouter/page.tsx
// Page d'ajout d'une entreprise au cabinet — multi-source.
// Réservée aux firm_member (gardée côté composant via useAccountType).
import { AuthGate } from "@/components/auth/AuthGate";
import { AccountTypeGuard } from "@/components/auth/AccountTypeGuard";
import { AddCompanyView } from "@/components/cabinet/AddCompanyView";
import { ACCOUNT_TYPES } from "@/lib/config/account-types";

export default function CabinetAddCompanyPage() {
  return (
    <main className="premium-analysis-root relative min-h-screen w-full px-4 py-10">
      <AuthGate>
        <AccountTypeGuard allowed={[ACCOUNT_TYPES.FIRM_MEMBER]}>
          <AddCompanyView />
        </AccountTypeGuard>
      </AuthGate>
    </main>
  );
}
