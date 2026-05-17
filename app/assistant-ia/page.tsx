import { AuthGate } from "@/components/auth/AuthGate";
import { AccountTypeGuard } from "@/components/auth/AccountTypeGuard";
import { AssistantConversationsView } from "@/components/assistant/AssistantConversationsView";
import { ACCOUNT_TYPES } from "@/lib/config/account-types";

export default function AssistantIaPage() {
  return (
    <main className="premium-analysis-root relative min-h-screen w-full px-3 py-8 md:px-4 lg:px-6">
      <AuthGate>
        <AccountTypeGuard allowed={[ACCOUNT_TYPES.COMPANY_OWNER]}>
          <AssistantConversationsView />
        </AccountTypeGuard>
      </AuthGate>
    </main>
  );
}
