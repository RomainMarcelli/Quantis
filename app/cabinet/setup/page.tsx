// app/cabinet/setup/page.tsx
// Étape PRÉ-signup du parcours cabinet : nom du cabinet (+ nombre estimé de
// dossiers), stockés en localStorage et consommés après signup par
// applyAccountSetup (via VyzorSignupPage) pour créer la Firm.
// CabinetSetupForm fournit son propre fond (AuthBackground) — pas de wrapper.
import { AccountTypeGuard } from "@/components/auth/AccountTypeGuard";
import { CabinetSetupForm } from "@/components/cabinet/CabinetSetupForm";

export default function CabinetSetupPage() {
  return (
    <AccountTypeGuard publicOnly>
      <CabinetSetupForm />
    </AccountTypeGuard>
  );
}
