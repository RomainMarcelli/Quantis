// app/cabinet/onboarding/connect/page.tsx
// Page de connexion OAuth Pennylane Firm (Sprint C Tâche 3).
import { Suspense } from "react";
import { AuthGate } from "@/components/auth/AuthGate";
import { AccountTypeGuard } from "@/components/auth/AccountTypeGuard";
import { FirmConnectPage } from "@/components/cabinet/FirmConnectPage";
import { ACCOUNT_TYPES } from "@/lib/config/account-types";

export default function CabinetOnboardingConnectPage() {
  return (
    <main className="premium-analysis-root relative min-h-screen w-full px-4 py-12">
      <AuthGate>
        <AccountTypeGuard allowed={[ACCOUNT_TYPES.FIRM_MEMBER]}>
          <Suspense fallback={null}>
            <FirmConnectPage />
          </Suspense>
        </AccountTypeGuard>
      </AuthGate>
    </main>
  );
}
