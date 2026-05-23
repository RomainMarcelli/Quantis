// app/cabinet/onboarding/picker/page.tsx
// Page de sélection des dossiers post-OAuth Firm (Sprint C Tâche 4).
import { Suspense } from "react";
import { AuthGate } from "@/components/auth/AuthGate";
import { AccountTypeGuard } from "@/components/auth/AccountTypeGuard";
import { FirmDossierPicker } from "@/components/cabinet/FirmDossierPicker";
import { ACCOUNT_TYPES } from "@/lib/config/account-types";

export default function CabinetOnboardingPickerPage() {
  // FirmDossierPicker fournit son propre fond (AuthBackground) — pas de wrapper.
  return (
    <AuthGate>
      <AccountTypeGuard allowed={[ACCOUNT_TYPES.FIRM_MEMBER]}>
        <Suspense fallback={null}>
          <FirmDossierPicker />
        </Suspense>
      </AccountTypeGuard>
    </AuthGate>
  );
}
