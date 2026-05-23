// File: app/register/page.tsx
// Role: création de compte cabinet — rendu VyzorSignupPage (design system,
// wizard réduit identité + mot de passe + CGU). Le nom du cabinet vient de
// /cabinet/setup (localStorage). `next` (deep-link) honoré après signup.
import { AccountTypeGuard } from "@/components/auth/AccountTypeGuard";
import { VyzorSignupPage } from "@/components/auth/VyzorSignupPage";

type RegisterPageProps = {
  searchParams?: Promise<{
    next?: string | string[];
  }>;
};

export default async function RegisterPage({ searchParams }: RegisterPageProps) {
  const params = (await searchParams) ?? {};
  const rawNext = Array.isArray(params.next) ? params.next[0] ?? "" : params.next ?? "";
  const next = rawNext.startsWith("/") ? rawNext : "";

  return (
    <AccountTypeGuard publicOnly>
      <VyzorSignupPage next={next} />
    </AccountTypeGuard>
  );
}
