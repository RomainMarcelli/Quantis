// File: app/login/page.tsx
// Role: page de connexion — rendu visuel VyzorLoginPage (refonte), branché sur
// l'architecture d'auth/routage Vyzor (gateway + routeur unique).
import { AccountTypeGuard } from "@/components/auth/AccountTypeGuard";
import { VyzorLoginPage } from "@/components/auth/VyzorLoginPage";

type LoginPageProps = {
  searchParams?: Promise<{
    next?: string | string[];
  }>;
};

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = (await searchParams) ?? {};
  const rawNext = Array.isArray(params.next) ? params.next[0] ?? "" : params.next ?? "";
  // postLoginRedirect="" → destination résolue par le routeur unique selon
  // accountType. Une valeur explicite via ?next= reste honorée (deep-link).
  const postLoginRedirect = rawNext.startsWith("/") ? rawNext : "";

  return (
    <AccountTypeGuard publicOnly>
      <VyzorLoginPage postLoginRedirect={postLoginRedirect} />
    </AccountTypeGuard>
  );
}
