# Tester le flow OAuth Pennylane Firm en localhost

**Contexte** — Depuis le 18/05/2026 (enregistrement Nicolas Auzou), l'URL
`http://localhost:3000/api/integrations/pennylane/callback` est whitelistée
sur notre application OAuth Pennylane Firm aux côtés des URLs prod et
preview Vercel. Le flow OAuth complet peut donc tourner en local sur
`npm run dev` sans passer par un déploiement preview.

## URLs whitelistées chez Pennylane

| Environnement | URL |
|---|---|
| Prod | `https://app.vyzor.fr/api/integrations/pennylane/callback` |
| Preview Vercel | `https://*.vercel.app/api/integrations/pennylane/callback` |
| Localhost | `http://localhost:3000/api/integrations/pennylane/callback` |

Le port `3000` est imposé par Pennylane — `npm run dev` doit donc tourner
sur ce port (cf. ci-dessous si conflit).

## Configuration `.env.local`

À partir d'un `.env.local` déjà configuré (ou un copy de `.env.example`),
écraser deux variables pour basculer en mode localhost :

```bash
# Base URL utilisée par le fallback de la helper resolvePennylaneRedirectUri
APP_BASE_URL=http://localhost:3000

# Redirect URI explicite — doit matcher EXACTEMENT l'URL whitelistée
PENNYLANE_FIRM_REDIRECT_URI=http://localhost:3000/api/integrations/pennylane/callback
```

Les autres variables Pennylane (`PENNYLANE_FIRM_CLIENT_ID`,
`PENNYLANE_FIRM_CLIENT_SECRET`, `PENNYLANE_FIRM_SCOPES`,
`CONNECTOR_ENCRYPTION_KEY`, etc.) restent identiques à celles de la prod.

**Récupérer les credentials :**
1. Login `admin@vyzor.fr` sur https://app.pennylane.com/partners
2. Section "OAuth applications" → app "Vyzor"
3. Copier `client_id` et `client_secret`
4. Coller dans `.env.local` (jamais commité — vérifier `.gitignore`)

## Lancer le flow bout-en-bout

```bash
# 1. Démarrer le dev server
npm run dev

# 2. Naviguer vers le wizard de connexion cabinet
open http://localhost:3000/cabinet/onboarding/connect

# 3. Cliquer sur "Se connecter via Pennylane"
#    → redirige vers https://app.pennylane.com/oauth/authorize
#    → se logguer avec admin+1@vyzor.fr (sandbox cabinet)
#    → autoriser l'app Vyzor

# 4. Pennylane redirige vers
#    http://localhost:3000/api/integrations/pennylane/callback?code=...&state=...
#    Le callback échange le code, fetch /companies, crée la Connection,
#    et redirige vers /cabinet/onboarding/picker
```

## Vérifications

### Token chiffré en Firestore

1. Ouvrir la console Firebase → Firestore → collection `connections`
2. Filtrer sur `provider == "pennylane"` et `providerSub == "pennylane_firm"`
3. Le doc doit contenir :
   - `userId` : UID Firebase de admin+1@vyzor.fr
   - `auth.accessToken` : chaîne **chiffrée** (format AES-256-GCM : `iv:authTag:ciphertext` en base64)
   - `auth.refreshToken` : idem
   - `status: "active"`
4. Pas de token en clair visible — si tu vois `AT_xxx` ou similar en clair → bug du chiffrement.

### Liste des dossiers Pennylane

```bash
curl -H "Authorization: Bearer $FIREBASE_ID_TOKEN" \
  http://localhost:3000/api/integrations/pennylane/sync
```

Le sync doit retourner la liste des dossiers du cabinet (12 dossiers
attendus sur la sandbox admin+1@vyzor.fr).

### KPIs de référence (sandbox)

Après sync complet, sur le dashboard d'un dossier sandbox, on doit
retrouver :

| KPI | Valeur attendue |
|---|---|
| CA | 222 K€ |
| Disponibilités | 318 K€ |
| Emprunts | 100 K€ |
| Trésorerie nette | 218 K€ |
| Total actif | 653 K€ |
| Total passif | 618 K€ |

Tout écart > 5% signale un problème de mapping ou de période — vérifier
`services/integrations/sync/buildAnalysisFromSync.ts` et les fetchers
Pennylane.

## Bascule prod ↔ localhost

La chaîne de résolution du redirect_uri (cf. `resolvePennylaneRedirectUri`
dans `services/integrations/adapters/pennylane/auth.ts`) est ordonnée du
plus prioritaire au moins :

1. `PENNYLANE_REDIRECT_URI` (canonique Vercel)
2. `PENNYLANE_FIRM_REDIRECT_URI` / `PENNYLANE_COMPANY_REDIRECT_URI`
3. `PENNYLANE_OAUTH_REDIRECT_URI` (legacy Phase 1.5)
4. `${APP_BASE_URL}/api/integrations/pennylane/callback`

Pour basculer prod → localhost en local : écraser
`PENNYLANE_FIRM_REDIRECT_URI` dans `.env.local`. Pour basculer
localhost → prod : commenter cette ligne dans `.env.local` (la valeur de
`.env` ou `.env.example` reprend le dessus).

**Ne JAMAIS** modifier `.env.example` pour pointer localhost — ce fichier
est commité et propage la valeur à tous les contributeurs.

## Dépannage

### `invalid_grant` au callback

Le `redirect_uri` envoyé à l'authorize ne matche pas celui envoyé au
token exchange. Causes typiques :
- Port différent (`3001` au lieu de `3000`)
- Trailing slash (`/callback/` au lieu de `/callback`)
- `https://` au lieu de `http://`

Le test unitaire `auth.test.ts` couvre cet alignement — si jamais ce
bug réapparaît, la suite doit casser en premier.

### Port 3000 déjà occupé

`npm run dev` lancera sur 3001 (Next.js auto-fallback) → Pennylane
refusera. Solutions :
- Tuer le process sur 3000 : `lsof -ti:3000 | xargs kill -9`
- Ou demander à Pennylane d'ajouter `http://localhost:3001/...` à la
  whitelist (mais alors documenter le port unique à utiliser).

### Cookie de session perdu après redirect

Le `state` CSRF est stocké en Firestore (collection `oauth_states`,
TTL 10 min) — pas en cookie. Vérifier que le doc existe au moment du
callback :

```bash
# Firestore CLI
firebase firestore:get oauth_states/$STATE_VALUE
```

S'il n'existe pas : le starter (`/api/cabinet/oauth/start` ou
`/api/integrations/pennylane/firm/authorize-url`) a échoué silencieusement.
Vérifier les logs Next.js.
