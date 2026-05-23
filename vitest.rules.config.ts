import path from "node:path";
import { defineConfig } from "vitest/config";

// Config dédiée aux tests des Firestore Security Rules (émulateur).
// Séparée de vitest.config.ts pour que `npm run test:unit` ne tente PAS de les
// exécuter (ils nécessitent l'émulateur Firestore + Java).
// Lancement : firebase emulators:exec --only firestore "npm run test:rules"
export default defineConfig({
  test: {
    environment: "node",
    include: ["firestore.rules.test.ts"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, ".")
    }
  }
});
