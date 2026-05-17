// File: app/login/page.tsx
// Role: page de connexion — bascule vers `AuthPage` (layout 2 colonnes,
// branding gauche + form droit, modes login / register / forgot intégrés).
import { AccountTypeGuard } from "@/components/auth/AccountTypeGuard";
import { AuthPage } from "@/components/auth/AuthPage";

type LoginPageProps = {
  searchParams?: Promise<{
    next?: string | string[];
  }>;
};

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = (await searchParams) ?? {};
  const rawNext = Array.isArray(params.next) ? params.next[0] ?? "" : params.next ?? "";
  // postLoginRedirect="" → AuthPage redirige vers le dashboard selon accountType.
  // Une valeur explicite via ?next= reste honorée (deep-link).
  const postLoginRedirect = rawNext.startsWith("/") ? rawNext : "";

  return (
    <AccountTypeGuard publicOnly>
      <AuthPage initialMode="login" postLoginRedirect={postLoginRedirect} />
    </AccountTypeGuard>
  );
}
