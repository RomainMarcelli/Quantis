// app/verify-email/page.tsx
// Vérification d'email — NIVEAU 2 (token maison Vyzor). Le token arrive via
// l'URL (?token=). Le composant fournit son fond.
import { VerifyEmailView } from "@/components/auth/VerifyEmailView";

type VerifyEmailPageProps = {
  searchParams?: Promise<{ token?: string | string[] }>;
};

export default async function VerifyEmailPage({ searchParams }: VerifyEmailPageProps) {
  const params = (await searchParams) ?? {};
  const token = Array.isArray(params.token) ? params.token[0] ?? "" : params.token ?? "";

  return <VerifyEmailView token={token} />;
}
