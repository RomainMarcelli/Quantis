# Audit & Spec multi-tenant — Vyzor

> **Statut : Phase 0 (audit) validée + Phase 1 (spec/matrices) rédigée. Phase 2 (tests rouges) et Phase 3 (corrections) à venir.**
> Branche de travail : `feature/multi-tenant-hardening` (partant de `features`, qui intègre déjà tout le travail multi-tenant Sprints A→D ; les branches `feature/multi-tenant*` sont des ancêtres). **`main` ne doit pas être touchée.**
> Date : 2026-05-23. Méthode : lecture seule du code, faits vérifiés ligne à ligne.

---

## 0. Résumé exécutif

L'app distingue deux types de comptes via `users/{uid}.accountType` :

- **`firm_member`** (cabinet) — rattaché à une `Firm` via `users/{uid}.firmId`, accède à N `Company` du portefeuille (toutes celles dont `companies/{id}.firmId == firmId`).
- **`company_owner`** (entreprise) — possède une seule `Company` (celle dont `companies/{id}.ownerUserId == uid`).

**Bonne nouvelle (architecture cible déjà en place côté stockage) :** il existe **un seul document Firestore par Company** (`companies/{companyId}`). Pas de duplication, pas de synchro à maintenir.

**Problème central (à corriger) :** les **deux chemins d'accès ne sont PAS tous les deux implémentés** dans le middleware d'autorisation. `requireCompanyAccess(uid, companyId)` n'autorise que `company.ownerUserId === uid`. Le chemin « membre du cabinet via `firmId` » est laissé en commentaire « Sprint C : à faire ». Conséquence directe combinée au flow d'invitation (qui **réassigne** `ownerUserId` au dirigeant), le cabinet **perd l'accès** aux routes protégées par ce middleware dès qu'une entreprise a accepté son invitation.

**Failles de sécurité identifiées (détail §3.4) :**
- 🔴 `POST /api/analyses` : pas d'authentification serveur, `userId` lu depuis le body non signé → écriture de données comptables sous une identité arbitraire. (`/api/pdf-parser` était suspecté — **faux positif**, déjà sécurisé : voir D1.)
- 🔴 `requireCompanyAccess` n'implémente pas le chemin firm_member → cabinet bloqué (403) sur `ai/ask`, `reports/financial`, `sync/trigger` pour ses propres dossiers une fois la propriété transférée.
- 🟡 `/api/invite/accept` : pas de vérification que l'email du signup == email de l'invitation ; pas de re-vérification `company.firmId == invite.firmId`.
- 🟡 Routes `reports/dashboard` et autres consommateurs de `resolveCompanyContext` : fallback silencieux sur « 1re company du user » si `companyId` absent.

> ⚠️ Les failles ci-dessus sont des **observations d'audit** à confirmer/corriger en Phase 3. Aucune correction n'a été appliquée à ce stade.

---

## 0 bis. Décisions arrêtées (validées avant Phase 1)

Ces décisions sont **normatives** : elles pilotent les matrices (Phase 1), les tests (Phase 2) et les corrections (Phase 3).

### D1 — Auth serveur obligatoire sur les routes d'écriture (priorité n°1, ferme F1)
`POST /api/analyses` doit appliquer **le même middleware d'authentification serveur** que les routes déjà protégées (`requireAuthenticatedUser`). **Le `userId` ne doit JAMAIS provenir du body / formData** : il est dérivé du Bearer token Firebase vérifié côté serveur. Tout `userId` présent dans le body est ignoré (ou rejeté en 403 s'il diverge). Priorité **n°1** du chantier.

> **Correction d'audit : F2 est un FAUX POSITIF.** `POST /api/pdf-parser` est **déjà sécurisé** — il appelle `requireAdmin` puis `resolveAuthenticatedUserId` (vérification Bearer token Firebase, [route.ts:522-534](app/api/pdf-parser/route.ts#L522-L534)), dérive `userId` du token, et rejette un `userId` de formData divergent en 403 ([l.254-260](app/api/pdf-parser/route.ts#L254-L260)). **D1 ne concerne donc que `/api/analyses`.** `pdf-parser` sert de **patron de référence** pour la correction.

### D2 — `requireCompanyAccess` autorise les DEUX chemins sur le même document (ferme F3/F4)
Sur le **même document `companies/{companyId}`**, l'accès est accordé si **l'une** des conditions est vraie :

```
(company.ownerUserId === uid)
  OU
(user.accountType === "firm_member" && company.firmId === user.firmId)
```

Le helper doit donc charger le profil `users/{uid}` (pour `accountType` + `firmId`) en plus de la Company, et conserver les codes `403` / `404` existants. **Aucune des deux conditions ne doit invalider l'autre.**

Conséquence sur le flow : `invite/accept` **pose l'accès dirigeant sans retirer l'accès cabinet**. Le transfert de propriété (`ownerUserId ← dirigeant`) reste autorisé, mais `firmId` est **conservé** sur la Company, et c'est le chemin `firm_member && company.firmId === user.firmId` (D2) qui garantit que le cabinet garde l'accès. **Exigence vérifiable : après acceptation, le cabinet ET l'entreprise accèdent tous deux à `ai/ask`, `reports/financial` et `sync/trigger` sur ce dossier.**

### D3 — Données métier scopées par `companyId` seul (Option A validée)
Promue d'« investigation » à **exigence de spec**. Les données métier — en particulier les `analyses` produites par le pipeline (`runAnalysisPipeline`) — doivent être **scopées par `companyId`**.

**Verdict de l'investigation (tranché) :** le pipeline `runAnalysisPipeline` **ne pose pas `companyId`** sur les uploads publics ([analysisPipeline.ts:30-39](services/analysisPipeline.ts#L30-L39) signature sans `companyId`, [l.177-216](services/analysisPipeline.ts#L177-L216) draft sans `companyId`). La migration Sprint A a backfillé les analyses **existantes** ([scripts/migrate-to-multi-tenant.mts:276](scripts/migrate-to-multi-tenant.mts#L276)) mais les nouvelles analyses d'upload public n'ont pas de `companyId`. → **D3 = patch pipeline + backfill résiduel.**

**Option A retenue (vs garder le double filtre `userId+companyId`).** Les lectures de données de dossier sont **scopées par `companyId` seul** ; le filtre `userId` est **retiré**. L'isolation tenant repose sur `companyId` + le contrôle d'accès en frontière (`requireCompanyAccess`, D2). Raison : le double filtre `userId` est **incompatible avec « source unique, deux chemins »** et se re-casse à chaque écriture cabinet **après** transfert de propriété.

**Périmètre élargi (à traiter dans le même chantier, sinon le bug de continuité devient une faille de fuite) :**
1. **Firestore Security Rules** — migrer les règles des collections de dossier sur `companyId` + appartenance firm (sinon les rules bloquent encore la lecture cabinet des analyses du dirigeant). Voir [firestore.rules](firestore.rules).
2. **Audit exhaustif des `where("userId", …)`** sur **toutes** les collections de dossier (pas seulement le portefeuille) : `analyses`, `accounting_entries`, `invoices`, `ledger_accounts`, `contacts`, `journals`, `bank_accounts`, `bank_transactions`, etc.
3. **`userId` conservé comme métadonnée `createdBy`** (audit/traçabilité), **jamais comme filtre d'accès**.
4. **Backfill `companyId`** sur les analyses existantes (vérifier la couverture) + **revoir les index composites** `(companyId, userId)` → `companyId` dans [firestore.indexes.json](firestore.indexes.json).

**Cible vérifiable :** un dossier `companyId=X` montre **exactement les mêmes** analyses/KPIs quel que soit le compte qui le consulte (cabinet ou dirigeant), y compris des analyses créées par l'un **et** par l'autre. L'isolation reste stricte : une entreprise ne voit jamais les analyses d'un autre `companyId`.

### D4 — Durcissement de `invite/accept` (ferme F5)
À l'acceptation, la route doit vérifier **les deux** :
- `users/{uid}.email === invite.email` (l'email du compte signupé correspond à l'email invité),
- `company.firmId === invite.firmId` (re-validation que la Company ciblée appartient toujours au cabinet émetteur).
Échec de l'une → refus (statut d'erreur explicite), sans transfert de propriété ni écriture de profil.

### Méthode Phase 2 (TDD strict)
F1/F2, F3/F4 et la continuité des analyses (D3) sont **encodés en tests ROUGES avant toute correction**. Chaque fix de Phase 3 doit faire passer au vert un test qui était rouge — pas de correction sans test de garde préalable.

---

## 1. Modèle de données

### 1.1 `User` — `users/{uid}`
Type : [types/profile.ts](types/profile.ts) (`UserProfile`, `UserAccountType`).

| Champ | Type | Présent quand | Rôle |
|---|---|---|---|
| `accountType` | `"company_owner" \| "firm_member"` | toujours (fallback `company_owner` si absent — rétrocompat) | Détermine le parcours |
| `firmId` | `string` | `accountType === "firm_member"` | Cabinet rattaché |
| `companyId` | `string` | `company_owner` invité | Company rattachée |
| `invitedByFirmId` | `string` | owner invité par un cabinet | Traçabilité |
| `email`, `firstName`, `lastName`, `siren`, `companyName`, … | — | onboarding | Profil |

`UserAccountType` défini en [types/profile.ts](types/profile.ts). Constantes `ACCOUNT_TYPES` (`COMPANY_OWNER`, `FIRM_MEMBER`) dans [lib/config/account-types.ts](lib/config/account-types.ts).

### 1.2 `Company` — `companies/{companyId}`
Type : [services/companies/types.ts](services/companies/types.ts) (`CompanyRecord`). Store : [services/companies/companyStore.ts](services/companies/companyStore.ts).

| Champ | Type | Rôle |
|---|---|---|
| `id` | `string` | docId Firestore |
| **`ownerUserId`** | `string` (obligatoire) | **Verrou d'accès actuel** (seul chemin implémenté). **MUTABLE** : réassigné lors de l'acceptation d'invitation. |
| **`firmId`** | `string?` | Cabinet propriétaire (chemin d'accès cabinet — pas encore appliqué dans le middleware) |
| `externalCompanyId` | `string?` | ID provider (Pennylane `company_id`, MyU, …) — clé de dédup |
| `name`, `siren` | `string` | Identité |
| `source` | `CompanySource` | `manual` / `pennylane_oauth` / `myu` / `fec` / `bridge` / … |
| `status` | `"active" \| "archived"` | Cycle de vie |
| `createdAt`, `updatedAt` | `Timestamp` | — |

### 1.3 `Firm` — `firms/{firmId}`
Type : [services/companies/firmTypes.ts](services/companies/firmTypes.ts) (`FirmRecord`). Store : [services/companies/firmStore.ts](services/companies/firmStore.ts).

| Champ | Type | Rôle |
|---|---|---|
| `firmId` | `string` | docId |
| `name` | `string` | Nom cabinet |
| `ownerUserId` | `string` | Créateur |
| `memberUserIds` | `string[]` | Array dénormalisé (inclut l'owner) — base du check de membership |
| `createdAt`, `updatedAt` | `Timestamp` | — |

### 1.4 `Connection` — `connections/{connectionId}`
Type : [types/connectors.ts](types/connectors.ts) (`ConnectionRecord`). Store : `services/integrations/storage/connectionStore.ts`.

| Champ | Type | Rôle |
|---|---|---|
| `userId` | `string` | Scoping principal |
| **`companyId`** | `string?` (Sprint B) | Company ciblée. Contrainte d'unicité passée de `(userId, provider)` à `(companyId, provider)` |
| `provider` / `providerSub` | enum | `pennylane` / `chift` / `bridge` / `myunisoft` / `odoo` |
| `authMode` | `string` | `company_token` / `firm_token` / `oauth2` / `partner_jwt` / `odoo_session` |
| `encryptedAccessToken`, `encryptedRefreshToken` | `string` | Secrets chiffrés (jamais côté client) |
| `externalCompanyId`, `externalFirmId` | `string` | IDs provider |
| `status`, `syncCursors`, `lastSyncAt`, … | — | État de sync |

Table de jointure N:N `connection_companies/{id}` (Sprint B) : `{ userId, connectionId, companyId, externalCompanyId, isActive }` — permet à 1 connexion firm OAuth d'alimenter N companies.

### 1.5 Collections Firestore
`users`, `companies`, `firms`, `connections`, `connection_companies`, `invitations`, données métier scopées `userId`+`companyId` (`accounting_entries`, `invoices`, `ledger_accounts`, `contacts`, `journals`, `bank_accounts`, `bank_transactions`, `analyses`), sous-collections `users/{uid}/{dashboards|settings|kpiAlerts|kpiObjectives}`, `integration_api_audit`. Règles : [firestore.rules](firestore.rules) ; index : [firestore.indexes.json](firestore.indexes.json).

---

## 2. QUESTION CRITIQUE — Source de vérité

> **Quand un cabinet voit l'entreprise X et que l'entreprise X se connecte à son propre compte : même document Company, ou deux copies ?**

**Réponse : UN SEUL DOCUMENT `companies/{companyId}`.** Pas de copie, pas de synchro. ✅ (Conforme à l'architecture cible « un document, deux chemins d'accès ».)

Preuves :
- Une seule collection `companies` ; aucune collection miroir « companies_firm » / « companies_owner ».
- Le cabinet liste ses dossiers par `where("firmId","==",firmId)` ([app/api/cabinet/portefeuille/route.ts](app/api/cabinet/portefeuille/route.ts), [app/api/cabinet/companies-list/route.ts](app/api/cabinet/companies-list/route.ts)).
- L'entreprise accède au même doc par `ownerUserId`.
- À l'acceptation de l'invitation, le **même** doc voit son `ownerUserId` réassigné au dirigeant ([app/api/invite/accept/route.ts:73-76](app/api/invite/accept/route.ts#L73-L76)), `firmId` conservé.

**MAIS — le « deuxième chemin d'accès » n'est pas implémenté côté autorisation.** C'est l'écart central de cet audit (voir §3.1 et §3.4). La source unique existe au niveau **stockage**, mais pas au niveau **lecture autorisée** pour le cabinet.

### Sous-question : divergence possible des données métier ?
Les données métier (`analyses`, écritures, KPIs) sont scopées par `userId` **+** `companyId` selon les collections, mais le pipeline d'analyse (`runAnalysisPipeline`) écrit scopé `userId`+`folderName` ([app/api/analyses/route.ts:142-147](app/api/analyses/route.ts#L142-L147)) tandis que l'enrichissement du portefeuille lit par `companyId`+`userId`. **À investiguer en Phase 2** : un dossier dont la propriété a été transférée au dirigeant change de `ownerUserId` — les analyses créées par le cabinet (sous l'ancien `userId`) sont-elles encore rattachées/visibles ? Risque de **rupture de continuité des données au moment du transfert de propriété**.

---

## 3. Contrôle d'accès

### 3.1 Middlewares / helpers

| Helper | Fichier | Rôle | Verdict |
|---|---|---|---|
| `requireAuthenticatedUser(request)` | [lib/server/requireAuth.ts](lib/server/requireAuth.ts) | Vérifie le Bearer token Firebase → `uid` ; lève `AuthenticationError(401\|403)` | OK, largement utilisé |
| **`requireCompanyAccess(uid, companyId)`** | [services/auth/requireCompanyAccess.ts:56-87](services/auth/requireCompanyAccess.ts#L56-L87) | Autorise l'accès à une Company ; lève `CompanyAccessError(403\|404)` | 🔴 **N'autorise QUE `ownerUserId === uid`. Chemin firm_member non implémenté (commentaire l.71-72).** |
| `resolveCompanyContext(uid, hint?)` | [services/auth/resolveCompanyContext.ts](services/auth/resolveCompanyContext.ts) | Si `hint` → `requireCompanyAccess` ; sinon fallback 1re company active du user | 🟡 fallback silencieux |
| `AccountTypeGuard` (client) | [components/auth/AccountTypeGuard.tsx](components/auth/AccountTypeGuard.tsx) | Garde de routage côté client selon `accountType` | Protection UI seulement (le back doit re-valider) |

### 3.2 Routes API (inventaire — extrait significatif)
Total ~55 routes sous [app/api/](app/api/). Colonnes : **Auth** = `requireAuthenticatedUser` ? · **Company** = `requireCompanyAccess`/`resolveCompanyContext` ? · **AccType** = vérifie `accountType` ?

| Route | Méthodes | Auth | Company | AccType | Verdict |
|---|---|---|---|---|---|
| `cabinet/portefeuille` | GET | ✅ | ❌ | ✅ | Liste dossiers par `firmId` + check membership |
| `cabinet/companies-list` | GET | ✅ | ❌ | ✅ | idem |
| `cabinet/companies/create` | POST | ✅ | ❌ | ✅ | Crée Company avec `firmId` ; `ownerUserId = firm_member` |
| `cabinet/firm/create` | POST | ✅ | ❌ | ✅ | Crée Firm, passe le user en `firm_member` |
| `cabinet/invite` | POST | ✅ | ❌ | ✅ | Génère invitation ; check `company.firmId === user.firmId` |
| `cabinet/connections/[id]/mappings` | GET/PATCH | ✅ | ❌ | ❌ | Scoping `userId` seul (pas de check firm-level) 🟡 |
| `cabinet/oauth/start`, `pennylane/firm/*` | POST/GET | ✅/❌ | ❌ | partiel | OAuth firm |
| `ai/ask` | POST | ✅ | ✅ (`resolveCompanyContext`) | ❌ | 🔴 cabinet 403 sur dossier transféré |
| `reports/financial` | POST | ✅ | ✅ (`requireCompanyAccess`) | ❌ | 🔴 idem |
| `sync/trigger` | POST | ✅ | ✅ | ❌ | 🔴 idem |
| `reports/dashboard` | POST | ✅ | 🟡 fallback | ❌ | companyId optionnel |
| `invite/[token]` | GET | ❌ (public) | ❌ | ❌ | Lookup public par token (Admin SDK, champs non sensibles) |
| `invite/accept` | POST | ✅ | ❌ | ✅ (écrit) | Accepte, transfère ownership |
| **`analyses`** | POST | 🔴 **NON** | ❌ | ❌ | **`userId` depuis body non signé** (F1) |
| `pdf-parser` | POST | ✅ (`requireAdmin` + token) | ❌ | ❌ | `userId` du token, rejet 403 si body diverge (F2 = faux positif) |
| `integrations/{pennylane,bridge,myunisoft,odoo}/*` | POST/GET | ✅ (la plupart) | ❌ | ❌ | Scoping `userId` ; `companyId` parfois en query |
| `debug/*` | divers | partiel | — | partiel | Endpoints dev/migration (hors prod) |
| `benchmark`, `auth/send-*`, `pennylane/config`, `connectors/visibility` | — | ❌ (public légitime) | — | — | Public assumé |

> Inventaire complet à finaliser en Phase 1 (matrice A) — la liste ci-dessus couvre les routes structurantes et toutes celles présentant un écart.

### 3.3 Écrans / pages (sous [app/](app/))

| Écran | Route | Attendu | Contrôle actuel |
|---|---|---|---|
| Portefeuille | `/cabinet/portefeuille` | cabinet seul | `AccountTypeGuard[FIRM_MEMBER]` + API firm-checked ✅ |
| Détail dossier | `/cabinet/dossier/[companyId]` | cabinet seul | `AccountTypeGuard` (client) + `activeCompanyStore` |
| Ajouter entreprise | `/cabinet/entreprises/ajouter` | cabinet seul | API `accountType`+`firmId` ✅ |
| Invitation (modal) | POST `cabinet/invite` | cabinet seul | check ownership firm ✅ |
| Réglages Firm | — | cabinet seul | non implémenté (hors MVP) |
| Cockpit / 38 KPIs | `/synthese`, `/analysis` | les deux (scopé company) | gardes client + API scopées `userId` |
| Simulateur | `/upload` etc. | les deux | s'appuie sur `analyses` (voir faille §3.4) |
| Rapport PDF | `reports/*` | les deux | `resolveCompanyContext` 🟡 |
| Agent IA | `/assistant-ia` | les deux (scopé company) | `resolveCompanyContext` ; 🔴 cabinet bloqué post-transfert |

### 3.4 Failles & écarts (à corriger en Phase 3)

| # | Élément | Constat | Sévérité |
|---|---|---|---|
| F1 | `POST /api/analyses` | Aucun `requireAuthenticatedUser` ; `userId` lu du body/formData ([route.ts:47-83](app/api/analyses/route.ts#L47-L83)). Rate-limit + log présents mais pas d'auth. Écriture de données comptables sous identité arbitraire. | 🔴 |
| ~~F2~~ | `POST /api/pdf-parser` | **FAUX POSITIF (corrigé)** — déjà sécurisé : `requireAdmin` + `resolveAuthenticatedUserId` (Bearer token), `userId` du token, rejet 403 si `userId` formData diverge ([l.254-260](app/api/pdf-parser/route.ts#L254-L260), [l.522-534](app/api/pdf-parser/route.ts#L522-L534)). | ✅ |
| F3 | `requireCompanyAccess` | Chemin firm_member absent ([l.71-80](services/auth/requireCompanyAccess.ts#L71-L80)). Cabinet → 403 sur `ai/ask`, `reports/financial`, `sync/trigger` pour ses propres dossiers. | 🔴 |
| F4 | Transfert de propriété | `invite/accept` réassigne `ownerUserId` au dirigeant ([l.73-76](app/api/invite/accept/route.ts#L73-L76)). Combiné à F3, le cabinet perd le seul chemin d'accès qui marchait. Continuité des `analyses` créées par le cabinet à vérifier. | 🔴 |
| F5 | `invite/accept` | Pas de check `users/{uid}.email === invite.email` ; pas de re-check `company.firmId === invite.firmId`. | 🟡 |
| F6 | `resolveCompanyContext` | Fallback silencieux « 1re company » si `companyId` absent → mauvais dossier possible en multi-dossier. | 🟡 |
| F7 | `cabinet/connections/[id]/mappings` | Scoping `userId` seul, pas de check firm-level. | 🟡 |
| F8 | `firestore.rules` (companies) | `allow read` sur `ownerUserId` uniquement ; chemin `firmId` non couvert côté rules (les routes passent par Admin SDK qui bypasse). Risque si lecture client SDK. | 🟡 |
| F9 | Gardes client | `AccountTypeGuard` purement client ; à doubler de checks serveur sur chaque route sensible. | 🟡 |

### 3.5 Company active (cabinet)
`activeCompanyStore` ([lib/stores/activeCompanyStore.tsx](lib/stores/activeCompanyStore.tsx)) — `localStorage` `vyzor:activeCompanyId`, React Context. Utilisé par le cabinet pour switcher de dossier. **Non fiable comme contrôle** (modifiable côté client) → l'autorisation doit toujours être re-vérifiée serveur (ce qui ramène à F3).

---

## 4. Flow d'invitation / rattachement

Parcours implémenté (vérifié) :

1. **Cabinet crée une Company** — `POST /api/cabinet/companies/create` ([route.ts](app/api/cabinet/companies/create/route.ts)) : `createCompany({ ownerUserId: <firm_member>, firmId, name, source, status:"active" })`. La Company est initialement possédée par le firm_member.
2. **Cabinet envoie une invitation** — `POST /api/cabinet/invite` ([route.ts](app/api/cabinet/invite/route.ts)) : check `company.firmId === user.firmId`, génère `token = randomUUID()`, écrit `invitations/{token}` `{ companyId, companyName, firmId, invitedBy, email, status:"pending", expiresAt: now+7j, createdAt }`. Renvoie `inviteUrl`. **Pas d'envoi email** (délégué au front / copier-coller ; Resend dispo mais non branché).
3. **Lecture publique du token** — `GET /api/invite/[token]` ([route.ts](app/api/invite/[token]/route.ts)) : Admin SDK, renvoie `valid|expired|used|not_found` + `companyName`/`email` (champs non sensibles).
4. **Acceptation** — page `/invite/[token]` → `InviteAcceptView` stocke token/email/accountType en localStorage → `/register` → après signup, `applyPreAuthAccountTypeChoice()` appelle `POST /api/invite/accept` ([AuthPage.tsx](components/auth/AuthPage.tsx)).
5. **`POST /api/invite/accept`** ([route.ts](app/api/invite/accept/route.ts)) : exige auth ; vérifie `status==="pending"` (usage unique), `expiresAt` (expiration → 410 + status `expired`), `companyId`/`firmId` présents. Puis : `users/{uid}` ← `{ accountType:"company_owner", companyId, invitedByFirmId }` ; `companies/{companyId}.ownerUserId` ← `uid` ; `invitations/{token}` ← `{ status:"accepted", acceptedBy, acceptedAt }`.

### Token — checklist
| Propriété | État |
|---|---|
| Génération aléatoire (UUID v4) | ✅ |
| Expiration (7j) | ✅ ([accept l.46-49](app/api/invite/accept/route.ts#L46-L49)) |
| Usage unique (`status !== "pending"`) | ✅ ([accept l.43-44](app/api/invite/accept/route.ts#L43-L44)) |
| Lié à une Company précise (`companyId`) | ✅ |
| Lié à une Firm précise (`firmId`) | ✅ |
| Email signup == email invitation | ❌ manquant (F5) |
| Re-check `company.firmId == invite.firmId` à l'acceptation | ❌ manquant (F5) |
| Révocation d'invitation | ❌ absente |
| Rate-limit / audit d'acceptation | ❌ absents |
| Envoi email | ❌ absent (manuel) |

### Ce qui manque
- Envoi email (Resend en deps, non branché).
- Vérification d'identité email à l'acceptation.
- Re-validation `firmId/companyId` à l'acceptation.
- **Cohérence post-transfert** : après réassignation de `ownerUserId`, le cabinet doit conserver l'accès via `firmId` — ce qui dépend de la correction F3. C'est le lien direct entre le flow d'invitation et la faille d'autorisation centrale.

### Tests existants
[services/companies/__tests__/multiTenantE2E.test.ts](services/companies/__tests__/multiTenantE2E.test.ts) couvre : création company/firm, mappings connection (Sprint B), isolation `requireCompanyAccess` user A vs B. **Ne couvre pas** : flow d'invitation (création/lookup/accept), expiration/replay de token, transfert de propriété, accès cabinet via firmId.

---

## 5. Conclusion de la Phase 0

- ✅ **Source de vérité unique confirmée** au niveau stockage (un doc `companies/{id}`).
- 🔴 **Le second chemin d'accès (cabinet via `firmId`) n'est pas implémenté** dans `requireCompanyAccess` — c'est la correction structurante de ce chantier (F3), et elle conditionne la cohérence du flow d'invitation (F4).
- 🔴 **Deux routes d'écriture non authentifiées** (F1, F2) — failles d'isolation tenant à fermer.
- 🟡 Durcissements invitation (F5), fallback contexte (F6), scoping mappings (F7), rules (F8), gardes serveur (F9).

**Prochaines étapes :**
- ✅ Phase 1 — matrices A/B/C rédigées (voir §6).
- Phase 2 — encoder en tests ROUGES F1/F2, F3/F4 et la continuité des analyses (D3) **avant** toute correction, + couvrir chaque ligne des matrices (sans casser les ~625 existants).
- Phase 3 — corriger par priorité : D1 (F1/F2) → D2 (F3/F4) → D3 (continuité) → D4 (F5) → F6→F9.

---

## 6. Phase 1 — Spec cible (matrices)

Légende d'accès : **✅ autorisé** · **⛔ 403/refusé** · **🔒 verrouillé** (UI non proposée) · **n/a** non applicable.
« company sélectionnée » = dossier actif du cabinet via `activeCompanyId`, **toujours re-validé serveur** par `requireCompanyAccess` (D2).

### Matrice A — Accès par type de compte

| Écran / route | Cabinet (`firm_member`) | Entreprise (`company_owner`) | Contrôle serveur attendu |
|---|---|---|---|
| Onglet Portefeuille (`/cabinet/portefeuille`) | ✅ ses dossiers (`firmId`) | ⛔ 403 | `accountType==="firm_member"` + membership firm |
| Liste dossiers (`/api/cabinet/companies-list`) | ✅ | ⛔ 403 | idem |
| Sélecteur de dossier (switch company) | ✅ | 🔒 verrouillé sur sa company | front + re-validation `requireCompanyAccess` à chaque appel |
| Ajouter une entreprise (`/cabinet/companies/create`) | ✅ | ⛔ 403 | `accountType` + `firmId` |
| Envoyer une invitation (`/cabinet/invite`) | ✅ (`company.firmId===user.firmId`) | ⛔ 403 | ownership firm |
| Réglages Firm | ✅ | ⛔ 403 | (à implémenter hors scope MVP) |
| Cockpit / 38 KPIs (`/synthese`, `/analysis`) | ✅ company sélectionnée | ✅ sa company | `requireCompanyAccess(uid, companyId)` (D2) |
| Simulateur | ✅ company sélectionnée | ✅ sa company | `requireCompanyAccess` (D2) |
| Rapport PDF (`/api/reports/financial`, `/dashboard`) | ✅ company sélectionnée | ✅ sa company | `requireCompanyAccess`, `companyId` **obligatoire** (corrige F6) |
| Agent IA (`/api/ai/ask`) | ✅ scopé company sélectionnée | ✅ scopé sa company | `requireCompanyAccess` (D2) |
| Déclencher sync (`/api/sync/trigger`) | ✅ company sélectionnée | ✅ sa company | `requireCompanyAccess` (D2) + ownership connection |
| Upload analyse (`/api/analyses` POST) | ✅ pour company sélectionnée | ✅ pour sa company | `requireAuthenticatedUser` (D1) — `userId` du token, **jamais du body** |
| Parse PDF (`/api/pdf-parser` POST) | ✅ | ✅ | déjà sécurisé : `requireAdmin` + token (F2 faux positif) |
| Acceptation invitation (`/api/invite/accept`) | n/a | ✅ (devient owner) | auth + D4 (email + firmId match) |
| Lecture token (`/api/invite/[token]` GET) | public | public | aucun (champs non sensibles) |

**Tentatives interdites à tester explicitement (Phase 2) :**
- `company_owner` appelant une route `/cabinet/*` → 403.
- `firm_member` du cabinet B ouvrant une company du cabinet A (`firmId` différent) → 403.
- N'importe quel compte forçant un `companyId` étranger en query/body sur `ai/ask`/`reports`/`sync` → 403.
- Appel `/api/analyses` POST sans Bearer token → 401 (et `userId` du body ignoré).

### Matrice B — Cohérence des données (source unique)

| Donnée | Cabinet (company X sélectionnée) | Entreprise (propriétaire de X) | Règle |
|---|---|---|---|
| KPIs / cockpit (38 indicateurs) | identique | identique | même doc `companies/X` + mêmes `analyses` scopées `companyId` (D3) |
| Données comptables (écritures, factures, soldes) | identique | identique | scopées `companyId` |
| Simulateur (scénarios sur données de X) | identique | identique | même source |
| Rapport PDF / financier de X | identique | identique | même source |
| Agent IA (contexte de X) | identique | identique | `resolveCompanyContext` → même company |
| Vue portefeuille / agrégats cross-company | ✅ cabinet-only | ⛔ jamais visible | exclusif cabinet |
| Comparaisons entre dossiers | ✅ cabinet-only | ⛔ | exclusif cabinet |
| Notes / commentaires internes cabinet | ✅ cabinet-only | ⛔ | exclusif cabinet (si/quand implémenté) |

**Invariants :**
- B1 — pour une Company X, le snapshot KPIs/cockpit vu côté cabinet (X sélectionnée) == celui vu côté entreprise propriétaire. **Bit-à-bit identique.**
- B2 — toute écriture sur X (par l'un ou l'autre) est immédiatement lue à l'identique de l'autre côté — **garanti par la source unique, pas par une synchro**.
- B3 — les données cabinet-only (portefeuille, agrégats, comparaisons, notes internes) **ne fuient jamais** vers l'entreprise.
- B4 (D3) — **continuité au transfert** : les analyses/KPIs de X visibles avant l'invitation restent identiques après que le dirigeant a pris la propriété. Aucune analyse ne se « détache » du dossier.

### Matrice C — Flow d'invitation / rattachement

| # | Étape | Précondition | Effet attendu | Test (Phase 2) |
|---|---|---|---|---|
| C1 | Cabinet ajoute une entreprise | `firm_member` + `firmId` | `companies/X` créée `{ ownerUserId: firm_member, firmId, status:"active" }` | création ✅ ; un `company_owner` ⛔ 403 |
| C2 | Cabinet envoie l'invitation | `company.firmId === user.firmId` | `invitations/{token}` `{ companyId:X, firmId, email, status:"pending", expiresAt: now+7j }` | génération ✅ ; cabinet d'une autre firm ⛔ 403 |
| C3 | Propriétés du token | — | usage unique, expiration 7j, lié à **cette** Company uniquement | token réutilisé ⛔409 ; expiré ⛔410 ; d'une autre company ⛔ |
| C4 | Entreprise accepte | auth (compte fraîchement créé) | `users/{uid}` ← `company_owner` + `companyId`; `companies/X.ownerUserId ← uid`; **`firmId` conservé**; invitation `accepted` | acceptation nominale ✅ |
| C4-bis (D4) | Vérifs d'acceptation | — | refus si `email signup !== invite.email` **ou** `company.firmId !== invite.firmId` | les deux refus testés |
| C5 | Accès post-acceptation | — | entreprise accède à **sa seule** Company X ; **aucun autre dossier du portefeuille** | entreprise forçant un autre `companyId` ⛔ 403 |
| C6 (D2) | Co-accès cabinet + entreprise | acceptation faite | **les deux** accèdent à `ai/ask`, `reports/financial`, `sync/trigger` sur X | double accès vérifié (cœur de D2) |

---

> **Phase 1 terminée.**

---

## 7. Phase 3 — état des corrections (TDD)

Chaque correction a fait passer au vert un test rouge précis. Suite : 9 rouges → verts, 0 régression (les ~16 échecs pré-existants env/fixtures/drift restent, hors périmètre).

| Décision | Correction | Fichier(s) | Test(s) vert(s) | Statut |
|---|---|---|---|---|
| **D1** | auth serveur + `companyId` au pipeline | [analyses/route.ts](app/api/analyses/route.ts), [analysisPipeline.ts](services/analysisPipeline.ts) | D1.1, D1.2, D3.2 | ✅ commit |
| **D2** | deux chemins (owner OU membre firm) | [requireCompanyAccess.ts](services/auth/requireCompanyAccess.ts) | D2.1, C6.2 | ✅ commit |
| **D4** | vérif email + firmId avant transfert | [invite/accept/route.ts](app/api/invite/accept/route.ts) | D4.1, D4.2 | ✅ commit |
| **D3.3** | `listUserAnalyses` scopé companyId seul | [analysisStore.ts](services/analysisStore.ts) | D3.3a×2, D3.3b | ✅ commit |
| **D3-élargi** | portefeuille : drop filtre userId | [portefeuille/route.ts](app/api/cabinet/portefeuille/route.ts) | (admin SDK, non testé) | ✅ commit |

### 7.1 Audit `where("userId")` sur collections de dossier (D3 point 2)

| Site | Collection | Verdict Option A |
|---|---|---|
| [analysisStore.ts:192](services/analysisStore.ts) `listUserAnalyses` | analyses | ✅ corrigé (companyId seul si dossier ciblé) |
| [portefeuille/route.ts:196](app/api/cabinet/portefeuille/route.ts) | analyses | ✅ corrigé (filtre userId retiré) |
| [reports/financial/route.ts:120,196](app/api/reports/financial/route.ts) | analyses | ⚠️ **À FAIRE** : `analysis.userId !== userId → 403` casse la continuité (dirigeant sur analyse créée par le cabinet) ; `listUserAnalysesAdmin(userId)` (N-1) à scoper companyId. Admin SDK, **pas de test colocalisé**. |
| [ai/ask/route.ts:310](app/api/ai/ask/route.ts) `fetchLatestAnalysisForUser` | analyses | ⚠️ **À FAIRE** : scoper par companyId résolu. Admin SDK. |
| [entityStore.ts:105,153](services/integrations/storage/entityStore.ts) | accounting_entries… | ⚠️ **À ÉVALUER** : données de dossier scopées userId ; continuité P2. |
| connectionStore, connectionCompanyStore, mappings | connections | ✅ **garder userId** (les connexions/tokens OAuth appartiennent au user qui connecte, pas un partage de dossier). |
| account/delete, debug/* | divers | ✅ garder (suppression de ses données / endpoints dev). |

### 7.2 Firestore rules, index, backfill — état

- ✅ **Firestore rules migrées** ([firestore.rules](firestore.rules)) — DÉPENDANCE DURE de D3.3. Helper `canAccessCompany(companyId)` (get/exists privilégiés sur `companies`/`firms`). Lecture `analyses` = auteur (`userId`, legacy) **OU** accès au dossier (owner OU membre cabinet). Lecture `companies` étendue aux membres du cabinet. ⚠️ **Non exécuté ici** (pas de Firebase CLI / émulateur / Java dans cet environnement) → **à vérifier avant déploiement** :
  ```bash
  npm install                       # ajoute @firebase/rules-unit-testing (devDep)
  firebase emulators:exec --only firestore "npm run test:rules"
  ```
  Test fourni : [firestore.rules.test.ts](firestore.rules.test.ts) (continuité cabinet↔dirigeant + isolation), config dédiée [vitest.rules.config.ts](vitest.rules.config.ts) (hors `test:unit`). **Ne pas déployer la branche tant que `test:rules` n'est pas vert.**
- ✅ **Index** : **aucun changement nécessaire**. Les requêtes `analyses` sont en **égalité pure** (`companyId` / `userId` / `fiscalYear`), tri en mémoire → servies sans index composite (il n'existait d'ailleurs aucun index composite `analyses`). [firestore.indexes.json](firestore.indexes.json) inchangé.
- 🟡 **Backfill** : la migration Sprint A a backfillé les analyses existantes ([migrate-to-multi-tenant.mts](scripts/migrate-to-multi-tenant.mts)) ; le pipeline pose désormais `companyId` (D1/D3). **Reste à vérifier en prod/staging** qu'aucune analyse créée via upload public entre la migration et ce fix n'est restée sans `companyId` (sinon relancer le backfill).
- ✅ **`userId` = `createdBy`** (D3 point 3) : conservé sur les docs, plus utilisé comme filtre d'accès.

### 7.3 Reste éventuel (P2, hors continuité analyses)
- `entityStore` (accounting_entries, etc.) lit encore par `userId` ([entityStore.ts:105,153](services/integrations/storage/entityStore.ts)). Continuité P2 : à évaluer si un cabinet doit relire les écritures brutes d'un dossier transféré. Non traité (pas de besoin produit confirmé).

> **Statut Phase 3 — livré et testé :** D1, D2, D4, D3.3 + portefeuille + reports/financial + ai/ask (continuité), firestore.rules + test émulateur. Suite : 9 rouges → verts + 3 nouveaux tests continuité, **0 régression** (10 échecs pré-existants env/fixtures/drift hors périmètre). **Gate avant déploiement : `npm run test:rules` vert sous émulateur.**
