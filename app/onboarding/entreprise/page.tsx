// File: app/onboarding/entreprise/page.tsx
// Role: page d'onboarding première Company pour un dirigeant. Affichée par
// EntryRedirect / RequireCompanyGate quand `GET /api/companies/has-any`
// retourne `hasCompany: false`.
//
// Protégée par AuthGate (user authentifié obligatoire). Pas de
// AccountTypeGuard ici : un firm_member qui atterrit sur cette URL est
// renvoyé par EntryRedirect vers /cabinet/portefeuille avant même
// d'arriver. Si jamais il y arrive par URL directe, la route serveur
// /api/companies/create rejettera son POST avec 403 — pas de garde
// supplémentaire côté UI nécessaire.
import { AuthGate } from "@/components/auth/AuthGate";
import { CompanyOnboardingView } from "@/components/onboarding/CompanyOnboardingView";

export default function CompanyOnboardingPage() {
  return (
    <main className="premium-analysis-root relative min-h-screen w-full px-4 py-12 md:py-16">
      <AuthGate>
        <CompanyOnboardingView />
      </AuthGate>
    </main>
  );
}
