import { AuthGate } from "@/components/auth/AuthGate";
import { AccountTypeGuard } from "@/components/auth/AccountTypeGuard";
import { DocumentsView } from "@/components/documents/DocumentsView";
import { ACCOUNT_TYPES } from "@/lib/config/account-types";

export default function DocumentsPage() {
  return (
    <main className="premium-analysis-root relative min-h-screen w-full px-3 py-8 md:px-4 lg:px-6">
      <AuthGate>
        <AccountTypeGuard allowed={[ACCOUNT_TYPES.COMPANY_OWNER]}>
          <DocumentsView />
        </AccountTypeGuard>
      </AuthGate>
    </main>
  );
}