// app/onboarding/page.tsx
// Le carrefour « cabinet ou entreprise » est SUPPRIMÉ (décision O1 de la refonte
// onboarding). Le type de compte est déduit du chemin d'entrée :
//   - self-signup           → firm_member (cabinet)
//   - acceptation invitation → company_owner (entreprise)
// Toute URL résiduelle vers /onboarding redirige vers la racine `/`, où le
// routeur unique (EntryRedirect → lib/auth/postAuthRouter) tranche la
// destination selon l'état d'authentification.
import { redirect } from "next/navigation";
import { ROUTES } from "@/lib/config/routes";

export default function OnboardingPage() {
  redirect(ROUTES.HOME);
}
