// File: app/login/page.tsx
// Role: page de connexion — rendu visuel VyzorLoginPage (refonte), branché sur
// l'architecture d'auth/routage Vyzor (gateway + routeur unique).
import { AccountTypeGuard } from "@/components/auth/AccountTypeGuard";
import { VyzorLoginPage } from "@/components/auth/VyzorLoginPage";

type LoginPageProps = {
  searchParams?: Promise<{
    next?: string | string[];
    verifyEmail?: string | string[];
  }>;
};

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = (await searchParams) ?? {};
  const rawNext = Array.isArray(params.next) ? params.next[0] ?? "" : params.next ?? "";
  // postLoginRedirect="" → destination résolue par le routeur unique selon
  // accountType. Une valeur explicite via ?next= reste honorée (deep-link).
  const postLoginRedirect = rawNext.startsWith("/") ? rawNext : "";
  // `?verifyEmail=1` posé par le signup → bannière « vérifie ta boîte mail ».
  const rawVerify = Array.isArray(params.verifyEmail)
    ? params.verifyEmail[0] ?? ""
    : params.verifyEmail ?? "";
  const justSignedUp = rawVerify === "1";

  return (
    <AccountTypeGuard publicOnly>
      <VyzorLoginPage postLoginRedirect={postLoginRedirect} justSignedUp={justSignedUp} />
    </AccountTypeGuard>
  );
}
