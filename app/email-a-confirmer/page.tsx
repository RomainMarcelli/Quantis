// app/email-a-confirmer/page.tsx
// Écran « Vérifie ta boîte mail » affiché après une activation réussie
// (redirection depuis ActivateView). L'email à confirmer arrive via ?email=
// pour personnaliser le message. Le composant fournit son fond.
import { EmailToConfirmView } from "@/components/auth/EmailToConfirmView";

type PageProps = {
  searchParams?: Promise<{ email?: string | string[] }>;
};

export default async function EmailToConfirmPage({ searchParams }: PageProps) {
  const params = (await searchParams) ?? {};
  const email = Array.isArray(params.email) ? params.email[0] ?? "" : params.email ?? "";
  return <EmailToConfirmView email={email} />;
}
