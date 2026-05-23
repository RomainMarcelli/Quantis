// app/reset-password/page.tsx
// Réinitialisation mot de passe — design system unifié (VyzorResetPasswordPage).
// Niveau 2 : le token MAISON (uuid) arrive via l'URL (?token=). Le composant
// fournit son fond.
import { VyzorResetPasswordPage } from "@/components/auth/VyzorResetPasswordPage";

type ResetPasswordPageProps = {
  searchParams?: Promise<{ token?: string | string[] }>;
};

export default async function ResetPasswordPage({ searchParams }: ResetPasswordPageProps) {
  const params = (await searchParams) ?? {};
  const token = Array.isArray(params.token) ? params.token[0] ?? "" : params.token ?? "";

  return <VyzorResetPasswordPage token={token} />;
}
