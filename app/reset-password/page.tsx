// app/reset-password/page.tsx
// Réinitialisation mot de passe — design system unifié (VyzorResetPasswordPage).
// Le token Firebase (oobCode) arrive via l'URL. Le composant fournit son fond.
import { VyzorResetPasswordPage } from "@/components/auth/VyzorResetPasswordPage";

type ResetPasswordPageProps = {
  searchParams?: Promise<{ oobCode?: string | string[]; mode?: string | string[] }>;
};

export default async function ResetPasswordPage({ searchParams }: ResetPasswordPageProps) {
  const params = (await searchParams) ?? {};
  const oobCode = Array.isArray(params.oobCode) ? params.oobCode[0] ?? "" : params.oobCode ?? "";

  return <VyzorResetPasswordPage oobCode={oobCode} />;
}
