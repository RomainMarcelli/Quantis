// File: app/settings/page.tsx
// Role: route serveur App Router qui affiche la page de parametres applicatifs.
import { AuthGate } from "@/components/auth/AuthGate";
import { AccountTypeGuard } from "@/components/auth/AccountTypeGuard";
import { SettingsView } from "@/components/settings/SettingsView";
import { ACCOUNT_TYPES } from "@/lib/config/account-types";

export default function SettingsPage() {
  return (
    <main className="premium-analysis-root relative min-h-screen w-full px-3 py-8 md:px-4 lg:px-6">
      <AuthGate>
        <AccountTypeGuard allowed={[ACCOUNT_TYPES.COMPANY_OWNER]}>
          <SettingsView />
        </AccountTypeGuard>
      </AuthGate>
    </main>
  );
}
