// File: app/layout.tsx
// Role: layout racine Next.js qui applique font, metadata et initialisation du theme global.
import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { ScrollRevealInitializer } from "@/components/ui/ScrollRevealInitializer";
import { SuspendedAccountGate } from "@/components/auth/SuspendedAccountGate";
import { ThemeProvider } from "@/components/ui/ThemeProvider";
import { ProductTourProvider } from "@/components/product-tour/ProductTourProvider";
import { TemporalityProvider } from "@/lib/temporality/temporalityContext";
import { ActiveCompanyProvider } from "@/lib/stores/activeCompanyStore";
import { MobileNavProvider } from "@/lib/stores/mobileNavStore";
import { ComparisonModeProvider } from "@/lib/kpi/comparisonModeStore";
import { ComparisonReferenceProvider } from "@/lib/kpi/comparisonReferenceStore";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-quantis"
});

const jetBrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-quantis-mono"
});

export const metadata: Metadata = {
  title: "Vyzor",
  description: "Vyzor - Plateforme d'intelligence financière",
  icons: {
    // Favicon transparent et recadré (le ruban remplit le cadre). SVG en
    // primaire (net, scalable) + PNG transparent en repli compatibilité.
    icon: [
      { url: "/images/Logo/vyzor_ribbon_transparent.svg", type: "image/svg+xml" },
      { url: "/images/Logo/vyzor_ribbon_transparent.png", type: "image/png", sizes: "512x512" }
    ],
    apple: "/images/Logo/vyzor_ribbon_transparent.png",
    shortcut: "/images/Logo/vyzor_ribbon_transparent.png"
  }
};

export default function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="fr" className="dark" data-theme="dark">
      <body id="body" className={`${inter.variable} ${jetBrainsMono.variable} premium-app-shell`}>
        <ThemeProvider>
          <ProductTourProvider>
            <TemporalityProvider>
              <ActiveCompanyProvider>
                <ComparisonModeProvider>
                  <ComparisonReferenceProvider>
                    <MobileNavProvider>
                      <ScrollRevealInitializer />
                      <SuspendedAccountGate />
                      {children}
                    </MobileNavProvider>
                  </ComparisonReferenceProvider>
                </ComparisonModeProvider>
              </ActiveCompanyProvider>
            </TemporalityProvider>
          </ProductTourProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
