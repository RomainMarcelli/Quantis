// File: app/upload/manual/page.tsx
// Role: route de saisie manuelle des KPI quand l'upload est incomplet.
import { AuthGate } from "@/components/auth/AuthGate";
import { AccountTypeGuard } from "@/components/auth/AccountTypeGuard";
import { ManualKpiEntryView } from "@/components/upload/ManualKpiEntryView";
import { ACCOUNT_TYPES } from "@/lib/config/account-types";

export default function ManualUploadPage() {
  return (
    <main className="premium-analysis-root relative mx-auto min-h-screen w-full overflow-hidden px-4 py-8">
      <div className="noise-overlay" aria-hidden="true" />
      <div className="spotlight" aria-hidden="true" />
      <AuthGate>
        <AccountTypeGuard allowed={[ACCOUNT_TYPES.COMPANY_OWNER]}>
          <ManualKpiEntryView />
        </AccountTypeGuard>
      </AuthGate>
    </main>
  );
}
