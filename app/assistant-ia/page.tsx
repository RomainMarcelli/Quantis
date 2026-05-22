import { AuthGate } from "@/components/auth/AuthGate";
import { RequireCompanyGate } from "@/components/auth/RequireCompanyGate";
import { AssistantConversationsView } from "@/components/assistant/AssistantConversationsView";

export default function AssistantIaPage() {
  return (
    <main className="premium-analysis-root relative min-h-screen w-full px-3 py-8 md:px-4 lg:px-6">
      <AuthGate>
        <RequireCompanyGate>
          <AssistantConversationsView />
        </RequireCompanyGate>
      </AuthGate>
    </main>
  );
}
