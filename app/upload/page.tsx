// File: app/upload/page.tsx
// Role: route dédiée au parcours "upload -> contexte entreprise -> analyse".
import { AuthGate } from "@/components/auth/AuthGate";
import { AccountTypeGuard } from "@/components/auth/AccountTypeGuard";
import { UploadPageView } from "@/components/upload/UploadPageView";
import { ACCOUNT_TYPES } from "@/lib/config/account-types";

export default function UploadPage() {
  return (
    <main className="premium-analysis-root relative mx-auto min-h-screen w-full overflow-hidden px-4 py-8">
      <div className="noise-overlay" aria-hidden="true" />
      <div className="spotlight" aria-hidden="true" />
      <AuthGate>
        <AccountTypeGuard allowed={[ACCOUNT_TYPES.COMPANY_OWNER]}>
          <UploadPageView />
        </AccountTypeGuard>
      </AuthGate>
    </main>
  );
}
