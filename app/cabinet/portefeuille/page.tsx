// app/cabinet/portefeuille/page.tsx
// Vue Portefeuille du cabinet (Sprint C Tâche 5).
// Accès restreint aux users firm_member — sinon redirect côté client.
import { AuthGate } from "@/components/auth/AuthGate";
import { AccountTypeGuard } from "@/components/auth/AccountTypeGuard";
import { FirmPortfolioView } from "@/components/cabinet/FirmPortfolioView";
import { ACCOUNT_TYPES } from "@/lib/config/account-types";

export default function CabinetPortefeuillePage() {
  return (
    <main className="premium-analysis-root relative min-h-screen w-full px-4 py-10">
      <AuthGate>
        <AccountTypeGuard allowed={[ACCOUNT_TYPES.FIRM_MEMBER]}>
          <FirmPortfolioView />
        </AccountTypeGuard>
      </AuthGate>
    </main>
  );
}
