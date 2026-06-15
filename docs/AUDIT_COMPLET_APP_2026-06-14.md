# Audit complet — Quantis / Vyzor

> **Date** : 2026-06-14 · **Branche** : `feature/handoff_tresorerie`
> **Périmètre** : application complète (Next.js 16 / React 19 / TypeScript / Tailwind / Firebase)
> **Nature** : audit **en lecture seule**. Aucune correction de code n'a été appliquée.
> **Méthode** : `tsc --noEmit` + 5 revues ciblées (sécurité/auth, pipeline de données & exactitude financière, état/hooks/asynchrone, interface/accessibilité, couverture de tests). Toutes les références `fichier:ligne` ont été vérifiées dans le code à la date de l'audit.

---

## 1. Synthèse exécutive

**Le socle est sain** : vérification d'identité serveur systématique, chiffrement AES-256-GCM des credentials d'intégration, tokens d'action à usage unique, scoping multi-tenant Firestore, moteur KPI testé au centime, anchors du guide interactif intègres. Les problèmes les plus graves ne sont **pas** des brèches d'auth ouvertes, mais :

1. **des chiffres financiers faux affichés sans alerte** (le pire pour cette app) ;
2. **un risque de mélange de données entre clients d'un même cabinet** (stockage d'écritures partagé par `connectionId`) ;
3. **2 IDOR / routes mal gardées** (écriture `bridge/sync`, route mock non authentifiée) ;
4. **une suite de tests qui ne compile pas** (16 erreurs `tsc`, 100 % dans des fixtures) → pas de garde-fou anti-régression fiable.

### Décompte des findings

| Domaine | CRITICAL | HIGH | MEDIUM | LOW |
|---|---|---|---|---|
| Sécurité & authentification | 1 | 2 | 3 | 4 |
| Pipeline de données & exactitude financière | 7 | 8 | 9 | 7 |
| État, hooks & asynchrone | 0 | 1 | 3 | 3 |
| Interface & accessibilité | 0 | 2 | ~6 | plusieurs |
| TypeScript / build | — | 16 erreurs (fixtures) | — | — |

### Top 10 à corriger en priorité (tous domaines confondus)

| # | Sévérité | Finding | Fichier principal |
|---|---|---|---|
| 1 | CRIT | `formatPercent` re-multiplie par 100 toute valeur ≤ 1 → marges fines affichées ×100 | [formatting.ts:32](components/dashboard/formatting.ts#L32) |
| 2 | CRIT | Stockage d'écritures partagé par `connectionId` sans `companyId` → données d'un client écrasées par un autre (cabinet multi-sociétés) | [entityStore.ts:30](services/integrations/storage/entityStore.ts#L30) |
| 3 | CRIT | Parser PDF : `Math.abs` + parenthèses → signe perdu (pertes, trésorerie négative en positif) | [financialFactsExtractor.ts:213](services/parsers/financialFactsExtractor.ts#L213) · [labelMatcher.ts:145](services/parsers/labelMatcher.ts#L145) |
| 4 | CRIT | Immobilisations affichées en **brut**, amortissements (28/29) orphelins → bilan déséquilibré (`total_actif ≠ total_passif`) | [trialBalanceAggregator.ts:92](services/integrations/aggregations/trialBalanceAggregator.ts#L92) |
| 5 | CRIT | TFT : double-comptage de `dap` côté investissement quand `immo_net == immo_brut` | [buildCashFlowStatement.ts:251](lib/financials/buildCashFlowStatement.ts#L251) |
| 6 | HIGH | IDOR écriture : `bridge/sync` écrit sur un `analysisId` arbitraire (cross-tenant) | [bridge/sync/route.ts:115](app/api/integrations/bridge/sync/route.ts#L115) |
| 7 | HIGH | Seuils KPI sur échelle % vs valeurs stockées en ratio → mauvaise couleur (ex. ROE 8,5 % en rouge « danger ») | [kpiEngine.ts:59](services/kpiEngine.ts#L59) · [kpiDiagnostic.ts:19](lib/kpi/kpiDiagnostic.ts#L19) |
| 8 | HIGH | `useActiveDataSource` se réabonne à Firestore à chaque reload → flicker + churn sur les 3 vues cockpit | [useActiveDataSource.ts:104](hooks/useActiveDataSource.ts#L104) |
| 9 | CRIT | Route mock non authentifiée agissant sur un `uid` de la query (si flag prod activé) | [mock/oauth-firm-simulate/route.ts:36](app/api/mock/oauth-firm-simulate/route.ts#L36) |
| 10 | — | 16 erreurs `tsc` dans des fixtures de test → suite non fiable comme gate | voir §6 |

---

## 2. Sécurité & authentification

> Socle solide : `requireAuthenticatedUser` + `requireCompanyAccess` sur la plupart des routes, credentials chiffrés AES-256-GCM, tokens d'action atomiques/expirants, anti-énumération sur le reset, secrets server-only (sans `NEXT_PUBLIC_`). Les findings sont surtout des écarts de defense-in-depth — sauf C1, H1, H2.

### CRITICAL

**S-C1 — Route mock sans authentification, agit sur un `uid` arbitraire**
[app/api/mock/oauth-firm-simulate/route.ts:36](app/api/mock/oauth-firm-simulate/route.ts#L36) (lecture du `uid` via `searchParams`), gate `MOCK_OAUTH_FIRM_ENABLED === "true"` (l.32-34), écritures destructives l.55-182 (mutation de `users/{uid}` → `firm_member` + `firmId`, suppression de docs `mock:true`).
La route n'appelle jamais `verifyIdToken` ; l'identité de la cible vient de `?uid=`. Sa seule protection est un flag d'env. Si le flag fuit à `true` en prod, prise de contrôle partielle de n'importe quel compte sans auth.
**Correctif** : garde dur `NODE_ENV !== "production"`, dériver le `uid` du token vérifié (jamais de la query), vérifier l'absence du flag en prod (Vercel).

### HIGH

**S-H1 — IDOR en écriture : `bridge/sync` écrit sur un `analysisId` arbitraire**
[app/api/integrations/bridge/sync/route.ts:115](app/api/integrations/bridge/sync/route.ts#L115) — `db.collection(ANALYSES_COLLECTION).doc(body.analysisId).update({ bankingSummary })`. Authentifiée, mais `analysisId` vient du body sans vérifier l'ownership. Un utilisateur peut **écraser le `bankingSummary` de l'analyse d'un autre tenant**. (L'Admin SDK bypasse les règles Firestore — pas de filet ici.)
**Correctif** : charger l'analyse, vérifier `analysis.userId === userId` (ou `requireCompanyAccess(userId, analysis.companyId)`) avant `.update()`.

**S-H2 — Routes `/api/debug/*` exposées en prod, sans gating admin**
Aucun `middleware.ts` ne garde `/api/debug`. Seul `env-check` est gardé par un flag. Les autres routes debug sont dans le bundle prod, accessibles à tout utilisateur **authentifié** (mais pas forcément admin) — dont [debug/firm-sync/route.ts:162](app/api/debug/firm-sync/route.ts#L162) qui fait un **hard delete + re-sync non borné** (`maxDuration=300`, « pas de rate-limit »). Self-scopé, mais épuisement de ressources / API Pennylane.
**Correctif** : gater toutes les `/api/debug/*` derrière `requireAdmin` ou un flag, et/ou un middleware bloquant en prod. Rate-limiter `firm-sync`.

### MEDIUM

**S-M1 — Politique de mot de passe incohérente : 8 vs 12 caractères**
La source de vérité [passwordPolicy.ts:9](lib/auth/passwordPolicy.ts#L9) impose **12 caractères + complexité** (appliquée au signup client ET serveur `firm/create`). Mais :
- Reset : [confirm-reset/route.ts:14](app/api/auth/confirm-reset/route.ts#L14) `MIN_PASSWORD_LENGTH = 8` côté serveur (l'UI applique 12, mais un appel direct avec un mdp faible de 8 caractères **réussit**).
- Activation dirigeant : [ActivateView.tsx:105](components/auth/ActivateView.tsx#L105) `password.length < 8` (création via Firebase `register()` sans repasser par la policy 12).
**Correctif** : importer `validatePassword` / `isPasswordCompliant` dans `confirm-reset` et le flux d'activation (client + serveur). Supprimer les constantes locales à 8.

**S-M2 — Endpoints token-secret sans rate limiting**
`confirm-reset`, `confirm-verification`, `invite/[token]`, `invite/accept` n'appliquent pas `enforceRouteRateLimit` (contrairement à `send-reset` / `send-verification` à 5/15 min). Tokens UUID v4 → brute-force théorique, mais l'incohérence reste. **Note architecture** : le store de rate-limit est **en mémoire par process** ([rateLimit.ts:31](lib/server/rateLimit.ts#L31)) → inefficace en serverless multi-instance.
**Correctif** : ajouter le rate-limit par IP sur ces routes ; à moyen terme, store partagé (Redis/Upstash/Firestore).

**S-M3 — Énumération d'emails à la création d'invitation**
[cabinet/invite/route.ts:87](app/api/cabinet/invite/route.ts#L87) renvoie 409 si l'email existe déjà → distingue « compte existant » de « libre » (appelant authentifié `firm_member`, surface limitée). À uniformiser ou documenter comme accepté.

### LOW

- **S-L1** — [reports/statement/route.ts:82](app/api/reports/statement/route.ts#L82) vérifie seulement `analysis.userId === userId`, sans le repli `requireCompanyAccess` présent dans `reports/financial` → un membre de cabinet légitime est **refusé** (régression de partage, pas une fuite).
- **S-L2** — [pdf-parser/reduced-pdf/route.ts:17](app/api/pdf-parser/reduced-pdf/route.ts#L17) agit sur un `requestId` sans contrôle d'ownership (tous les appelants sont admins → LOW).
- **S-L3** — Plusieurs 500 renvoient `error.message` (texte Firestore interne) dans `detail` ([firm/create/route.ts:131](app/api/cabinet/firm/create/route.ts#L131), etc.) → fuite d'info d'implémentation.
- **S-L4** — `console.warn/error` de `error.message` sur les chemins email/connection : pas de secret exposé aujourd'hui, à surveiller pour ne jamais y faire passer mot de passe/token.

### Points forts (vérifiés)
Vérification d'identité serveur (`requireAuth.ts`), chiffrement credentials (`tokenCrypto.ts`, AES-256-GCM + authTag), tokens d'action consommés en transaction atomique, invitation liée à l'email **vérifié Firebase** (pas un champ client), anti-énumération reset, secrets server-only, règles Firestore multi-tenant (`canAccessCompany`/`isFirmMember`, `analyses` immuables, `connections` jamais lisibles hors owner), anti-SSRF sur l'ingestion (`analyses/route.ts:136`), cron protégé par `CRON_SECRET`. **Aucun IDOR en lecture** trouvé.

---

## 3. Pipeline de données & exactitude financière

> Le domaine le plus à risque : un chiffre faux affiché **sans alerte** est le pire bug pour cette app. Plusieurs trouvés.

### CRITICAL

**F-C1 — `formatPercent` re-multiplie par 100 toute valeur ≤ 1**
[formatting.ts:32](components/dashboard/formatting.ts#L32) — `const normalized = Math.abs(value) <= 1 ? value * 100 : value;`. Or `marge_ebitda`, `ratio_masse_salariale`, `tcam`, `grossMarginRate`, `etat_materiel_indice` sont **déjà stockés en %** par le moteur ([kpiEngine.ts:24](services/kpiEngine.ts#L24) via `percent()`). Une marge EBITDA réelle de **0,8 %** (stockée `0.8`) s'affiche **`80,0 %`** — 100× trop.
**Correctif** : ne pas deviner l'échelle. Passer une `unit`/échelle explicite par appel, ou s'appuyer sur le `unit` du registre ([kpiRegistry.ts](lib/kpi/kpiRegistry.ts)) qui distingue déjà `percent` vs `ratio`.

**F-C2 — Parser PDF : `Math.abs` détruit le signe**
[financialFactsExtractor.ts:213](services/parsers/financialFactsExtractor.ts#L213) — `facts[entry.key] = Math.abs(amount);`. Pertes, trésorerie nette négative, soldes créditeurs → positifs.
**Correctif** : supprimer `Math.abs`, préserver le signe parsé.

**F-C3 — `parseStrictAmount` : négatifs entre parenthèses lus positifs**
[labelMatcher.ts:145](services/parsers/labelMatcher.ts#L145) — le strip `[0-9,.\-]` retire les parenthèses ; `(1 234,56)` → `1234.56` positif (convention comptable FR ignorée).
**Correctif** : détecter `^\(.*\)$` avant strip et négativer.

**F-C4 — `parseStrictAmount` : `1.234` (séparateur de milliers) lu `1.234`**
[labelMatcher.ts:164](services/parsers/labelMatcher.ts#L164) — `"1.234"` (= 1234) → `Number("1.234") = 1.234`. CA/charge **1000× trop petit** sur un format fréquent en liasse FR.
**Correctif** : désambiguïser via `^\d{1,3}(\.\d{3})+$` ou exiger 1-2 décimales pour un point décimal.

**F-C5 — TFT (méthode indirecte) : double-comptage de `dap` côté investissement**
[buildCashFlowStatement.ts:251](lib/financials/buildCashFlowStatement.ts#L251) — la ligne « Reprise des dotations » soustrait `closing.dap` en supposant un `total_actif_immo_net` réellement amorti. Or sur le chemin connecteurs `immo_net == immo_brut` (cf. F-C6), donc `Δimmo` ne contient aucun amortissement et le `−dap` introduit un **écart artificiel de −dap** sur le contrôle de cohérence.
**Correctif** : n'appliquer la reprise `−dap` que quand `immo_net` est réellement net (`immo_brut !== immo_net` disponible).

**F-C6 — Immobilisations en brut, amortissements (28/29) orphelins → bilan déséquilibré**
[trialBalanceAggregator.ts:92](services/integrations/aggregations/trialBalanceAggregator.ts#L92) et [pcgAggregator.ts:105](services/integrations/aggregations/pcgAggregator.ts#L105). Les comptes 28/29 sont mappés sur `totalAssetDepreciationProvisions` mais **jamais soustraits** des immo ni portés au passif ; `total_actif` surévalué, `total_actif ≠ total_passif`. Impacte solvabilité, `ratio_immo`, et alimente F-C5.
**Correctif** : `immo_net = brut − amortissements` (conserver le brut séparément), ou porter les amortissements au passif.

**F-C7 — Stockage d'écritures partagé par `connectionId` → mélange entre sociétés d'un cabinet**
[entityStore.ts:30](services/integrations/storage/entityStore.ts#L30) (docId = `connectionId_externalId`, listing par `connectionId` seul, sans `companyId`) + boucle de sync [mappings/route.ts:247](app/api/cabinet/connections/[connectionId]/mappings/route.ts#L247) (delete-all entre sociétés). Après la boucle, `accounting_entries`/`invoices`/`contacts` ne contiennent que la **dernière** société ; tout rebuild ultérieur lit les écritures d'un autre client. Curseurs de pagination aussi globaux.
**Correctif** : ajouter `companyId`/`externalCompanyId` à `EntityBase`, dans `buildDocId`, et filtrer tous les `listByConnection`/`deleteAll`.

### HIGH

**F-H1 — Concaténation de 2 nombres adjacents (colonnes N / N-1) → montant ~1e13**
[financialFactsExtractor.ts:200](services/parsers/financialFactsExtractor.ts#L200) — la capture `(-?[\d\s.,]+)` avale les colonnes collées (`"1 234 567 1 100 000"` → `"12345671100000"`), confiance `medium`. **Correctif** : ne capturer que le premier groupe contigu (stop sur ≥2 espaces / 2ᵉ signe).

**F-H2 — Seuils KPI sur échelle %, valeurs stockées en ratio → mauvaise couleur**
[kpiEngine.ts:48,59,57](services/kpiEngine.ts#L48) stockent `solvabilite`/`roe`/`roce` en ratio brut (~0.085) ; les `thresholds` du registre sont sur 0-100 (roe `{danger:0,warning:5,good:10}`, [kpiRegistry.ts:818](lib/kpi/kpiRegistry.ts#L818)). [kpiDiagnostic.ts:19](lib/kpi/kpiDiagnostic.ts#L19) compare la valeur brute aux seuils → ROE sain de 8,5 % (`0.085 < 5`) affiché **danger/rouge**. **Correctif** : aligner l'échelle seuils ↔ valeur (cohérent avec `unit`).

**F-H3 — Trial balance = mouvements de période, agrégée comme soldes de clôture (sans à-nouveaux)**
[trialBalanceAggregator.ts:139](services/integrations/aggregations/trialBalanceAggregator.ts#L139) ; MyUnisoft `/mad/balance` renvoie des mouvements ([myunisoft/fetchers.ts:24](services/integrations/adapters/myunisoft/fetchers.ts#L24)), Odoo idem. Sans soldes d'ouverture → trésorerie/CP/emprunts/créances faux → BFR/solvabilité/liquidité faux. **Correctif** : TB cumulée à `periodEnd` ou ingérer les à-nouveaux ; typer mouvement vs solde.

**F-H4 — `709`/`609` (RRR) imputés sur un seul sous-poste → split CA faux, CA potentiellement annulé**
[pcgAggregator.ts:39](services/integrations/aggregations/pcgAggregator.ts#L39) / [trialBalanceAggregator.ts:32](services/integrations/aggregations/trialBalanceAggregator.ts#L32). `709` réduit `productionSoldServices` (peut le rendre négatif), puis le sanitizer peut annuler `prod_vendue`. **Correctif** : router 709/609 vers une réduction de la base correcte.

**F-H5 — `78` (reprises) gonfle `total_prod_expl` → EBITDA/marge et DSO/DPO/rot faussés**
[pcgAggregator.ts:46](services/integrations/aggregations/pcgAggregator.ts#L46). **Correctif** : exclure les reprises de la base d'activité ou les netter contre les dotations.

**F-H6 — `recomputeKpisForPeriod` diverge du moteur : CA sans fallback `total_prod_expl`**
[recomputeKpisForPeriod.ts:191](lib/temporality/recomputeKpisForPeriod.ts#L191) — `ca = ventes_march + prod_vendue`. Pour les sources où le CA arrive dans `total_prod_expl`, un changement de période recalcule **`ca = 0`** (annule CA/marge/DSO). De plus `marge_ebitda = ebitda/ca` ici vs `ebitda/effectiveTotalProdExpl` dans le moteur → 2 marges différentes selon l'écran. **Correctif** : réutiliser `computeCa()` et la même base d'activité.

**F-H7 — `mapInvoiceLine` : bug de précédence d'opérateurs sur `amountInclVat`**
[pennylane/mappers.ts:363](services/integrations/adapters/pennylane/mappers.ts#L363) — `a ?? b !== undefined ? x : y` mal parenthésé. Latent (lignes non exposées par Pennylane v2 aujourd'hui) mais réel. **Correctif** : parenthéser.

**F-H8 — Sync incrémental sans buffer de recouvrement → écritures antidatées jamais reprises**
[syncOrchestrator.ts:397](services/integrations/sync/syncOrchestrator.ts#L397) — filtre `date >= lastSyncAt`, upsert sans delete → toute écriture corrective antidatée est ignorée (produits/charges sous-déclarés silencieusement). **Correctif** : `periodStart = lastSyncAt − 60/90 j` ou full re-sync périodique.

### MEDIUM (résumé)

- **F-M1** — Séries ROE/ROCE et cash-flow **fabriquées** autour de la valeur courante ([rentabilityViewModel.ts:38](lib/dashboard/rentabilite/rentabilityViewModel.ts#L38), [financingViewModel.ts:160](lib/dashboard/financement/financingViewModel.ts#L160)) ; la « tendance » affichée (flèche, delta « pt ») ne reflète **aucun** historique réel. → N'afficher la tendance que si historique réel.
- **F-M2** — `× 1.2` TVA codé en dur pour DSO/DPO/BFR-jours ([kpiEngine.ts:40](services/kpiEngine.ts#L40)) → faux hors 20 % ; `dpo` omet `achats_mp`.
- **F-M3** — `roce` applique un bouclier fiscal fixe 0,75 incohérent avec le barème 15/25 % ([kpiEngine.ts:56](services/kpiEngine.ts#L56)) → `effet_levier` mélange post-impôt réel et pseudo.
- **F-M4** — Devise codée EUR par ligne ; multi-devises sommé 1:1 sans conversion ([pennylane/mappers.ts:449](services/integrations/adapters/pennylane/mappers.ts#L449)).
- **F-M5** — Bilan « snapshot » fournisseurs = cumul de flux depuis `periodStart`, pas un vrai solde ([pcgAggregator.ts:11](services/integrations/aggregations/pcgAggregator.ts#L11)) → KPI bilan affichés exacts à tort.
- **F-M6** — `mergeMaps`/`mergeFinancialFacts` somment les clés dupliquées ([rawDataExtractor.ts:290](services/parsers/rawDataExtractor.ts#L290)) → double-comptage entre feuilles/fichiers.
- **F-M7** — Fallback « premier nombre » prend un code de ligne Cerfa comme montant ([financialFactsExtractor.ts:289](services/parsers/financialFactsExtractor.ts#L289)).
- **F-M8** — Pas de dédup des analyses : chaque sync `add()` un nouveau doc ([buildAnalysisFromSync.ts:216](services/integrations/sync/buildAnalysisFromSync.ts#L216)).
- **F-M9** — Fuseaux : bornes de période en heure locale serveur vs dates écritures UTC → écritures du 1er/dernier jour mal classées.

### LOW (résumé)
- **F-L1** — `parsePdfBuffer` : erreur réelle masquée en « PDF non supporté » ([fileParser.ts:30](services/parsers/fileParser.ts#L30)).
- **F-L2** — Pennylane N+1 avec `catch {}` → écriture sans lignes si throttle ([pennylane/fetchers.ts:270](services/integrations/adapters/pennylane/fetchers.ts#L270)).
- **F-L3** — Analyse construite sur sync partiel sans flag.
- **F-L4** — `point_mort` négatif si `tmscv < 0` ([kpiEngine.ts:27](services/kpiEngine.ts#L27)).
- **F-L5** — `cashRunwayMonths` annualise sur 12 mois fixes même pour périodes < 1 an.
- **F-L6** — `sanitizeMappedData` (garde-fou 10¹² €) appliqué au chemin PDF mais pas au chemin connecteurs.
- **F-L7** — `confidence` codée en dur `"medium"` quel que soit le mode de détection.

> **Note transverse** : les 2 tables de mapping PCG ([pcgAggregator.ts:29](services/integrations/aggregations/pcgAggregator.ts#L29) et [trialBalanceAggregator.ts:23](services/integrations/aggregations/trialBalanceAggregator.ts#L23)) sont **dupliquées verbatim** → chaque bug (F-C6, F-H4, F-H5) existe en double et doit être corrigé deux fois.

---

## 4. État, hooks & asynchrone

### HIGH

**E-H1 — `useActiveDataSource` se réabonne à Firestore à chaque reload**
[useActiveDataSource.ts:104](hooks/useActiveDataSource.ts#L104) — l'effet d'abonnement `onSnapshot` a `analyses` dans ses deps. Les 3 vues cockpit ([SyntheseView.tsx:159](components/synthese/SyntheseView.tsx#L159), [AnalysisDetailView.tsx:344](components/analysis/AnalysisDetailView.tsx#L344), [FinancialStatementsView.tsx:82](components/financials/FinancialStatementsView.tsx#L82)) passent `analyses: allAnalyses` (nouvelle référence à chaque reload). Chaque reload tear-down/re-crée le listener + reset transitoire de `activeAccountingSource` à `null` → flicker du badge source / KPI + reads Firestore en plus + boucle de feedback. `DocumentsView` ne passe pas `analyses` et n'est pas affectée (confirme le déclencheur).
**Correctif** : retirer `analyses` des deps de l'effet d'abonnement (ne garder que `[userId, companyId]`) ; lire `analyses` via ref pour la migration one-shot.

### MEDIUM

- **E-M2** — `useBridgeStatus` : singleton module-level `initialized` jamais reset au logout/login ([useBridgeStatus.ts:46](lib/banking/useBridgeStatus.ts#L46)) → **fuite de statut Bridge entre utilisateurs** (SPA sans reload). → Reset sur changement d'auth ou clé par uid.
- **E-M3** — `FirmPortfolioView` : effet de montage `reload()` en deps `[]` → closure stale de `activeCompanyId` ; `removeRow` lit `data` stale ([FirmPortfolioView.tsx:149](components/cabinet/FirmPortfolioView.tsx#L149)). Edge-case : pointeur d'entreprise active réinitialisé sur une valeur périmée.
- **E-M4** — `useActiveDataSource` : callback `onChange` fait `setState` sans garde `cancelled`/`mounted` ([useActiveDataSource.ts:113](hooks/useActiveDataSource.ts#L113)) — incohérent avec le reste du code (qui utilise un garde partout). Risque pratique faible (unsubscribe synchrone).

### LOW

- **E-L5** — `UploadPageView` / `ManualKpiEntryView` utilisent `useSearchParams()` sans `<Suspense>` ni `force-dynamic` ([UploadPageView.tsx:75](components/upload/UploadPageView.tsx#L75)) — masqué par `AuthGate` aujourd'hui, mais incohérent avec les pages `analysis` qui ont reçu le `<Suspense>` explicite. Fragile à tout futur changement de rendu.
- **E-L6** — `CompanyDrawer` : fermeture du drawer pendant un DELETE en vol → `setState` après unmount + timer 60s dangling (l'abort fetch est correct, mais pas scopé au cycle de vie) ([CompanyDrawer.tsx:153](components/cabinet/CompanyDrawer.tsx#L153)).
- **E-L7** — `AnalysisDetailView` : le `cleanupTimer` (2s) du focus-pulse n'est jamais `clearTimeout`-é au unmount ([AnalysisDetailView.tsx:150](components/analysis/AnalysisDetailView.tsx#L150)).

### Vérifiés OK
`activeCompanyStore` (hydratation SSR-safe), `useEffectiveCompanyId` + `lib/scope/companyReadScope` (sentinelle `FIRM_NO_COMPANY_SCOPE` correctement court-circuitée → pas de fuite inter-clients), `useAccountType`/`useInvitedByFirm`/`EntryRedirect` (garde `cancelled` + unsubscribe), `useProcessingMetrics`, `AccountTypeGuard` (redirect guard anti-boucle), `useBridgeStatus` (`useSyncExternalStore` correct hors E-M2).

---

## 5. Interface & accessibilité

> Règles maison (`.claude/skills/frontend-design/SKILL.md`) : tokens `--app-*` uniquement, lucide-only, touch ≥ 44px, `prefers-reduced-motion`, dark+light. **Exceptions admises** (non comptées comme violations) : `components/auth/*` (`.vy-*` dark island volontaire) et `lib/email/*` (clients mail sans tokens). **`--app-surface` (token inexistant) : CLEAN** partout. **Anchors du guide interactif : INTACTS** (aucun step cassé).

### HIGH

- **U-H1 — `bg-[#1A1A2E]` arbitraire casse le mode clair** — [AssistantPlaceholder.tsx:73](components/assistant/AssistantPlaceholder.tsx#L73) (+ `border-l-[#C5A059]`). Carte bleu-foncé sur fond clair. → Laisser `.precision-card` fournir le fond, `border-l-quantis-gold`.
- **U-H2 — Boutons icône sans `aria-label`** — fermeture `<X/>` de [FolderDialog.tsx:44](components/documents/FolderDialog.tsx#L44), [ConfirmDialog.tsx:49](components/documents/ConfirmDialog.tsx#L49), [FirmPortfolioView.tsx:406](components/cabinet/FirmPortfolioView.tsx#L406) ; `<Trash2/>` destructif [AnalysisCard.tsx:199](components/documents/AnalysisCard.tsx#L199) (seulement `title`).

### MEDIUM

- **U-M1 — Overlays non-portalisés (clipping)** — menu kebab `role="menu"` [AssistantConversationsView.tsx:791](components/assistant/AssistantConversationsView.tsx#L791) (`absolute … z-20`, pas de `createPortal`) ; menu « Déplacer vers… » [AnalysisCard.tsx:179](components/documents/AnalysisCard.tsx#L179) (`absolute` + `bg-[#111218]` en dur). → Pattern portail (`createPortal` + `fixed` + `z-[9999]` + fond opaque).
- **U-M2 — `.vy-*` styled-jsx hors exception auth** — [CompanyDrawer.tsx:481](components/cabinet/CompanyDrawer.tsx#L481), [FirmDossierPicker.tsx:185](components/cabinet/FirmDossierPicker.tsx#L185) répliquent le pattern dark island avec des dizaines de hex en dur (non couverts par les overrides light → dark-on-light en thème clair).
- **U-M3 — Bouton gold-gradient hardcodé dupliqué** — recette inline `linear-gradient(180deg,#d4af6a…)` répétée dans [CockpitEmptyState.tsx:68](components/analysis/CockpitEmptyState.tsx#L68), [TreasuryEmptyState.tsx:172](components/banking/TreasuryEmptyState.tsx#L172), CompanyDrawer (lisible en dark/light car or = accent marque, mais à centraliser).
- **U-M4 — Emoji dans l'UI (lucide-only)** — `📊` [KpiTooltip.tsx:352](components/kpi/KpiTooltip.tsx#L352), `📄` [AnalysisResultPanel.tsx:379](components/pdf-parser/AnalysisResultPanel.tsx#L379) (label de bouton visible). → `<BarChart3/>`, `<FileText/>`.
- **U-M5 — Pas de garde `prefers-reduced-motion` global** — les 3 gardes de `globals.css` sont étroits ; animations infinies non gardées (`premium-spin-slow` sur HealthScore/VyzorScoreCard, **`quantis-tour-focus-pulse`** du spotlight onboarding, `vyzor-*-pulse`, ~25 `animate-spin`). → Ajouter un bloc `@media (prefers-reduced-motion: reduce){ *,::before,::after{ animation:none } }`.
- **U-M6 — Cibles tactiles < 44px** — nombreuses (`h-8 w-8`) : [MobilePageNav.tsx:23](components/layout/MobilePageNav.tsx#L23) (prioritaire, mobile), TemporalityBar, KpiPickerDrawer, modales (CreateDashboard/DashboardReport/BreakEvenFullscreen/ConnectSource), [WidgetFrame.tsx:292](components/dashboard/widgets/WidgetFrame.tsx#L292) (`h-6 w-6` = 24px).

### LOW
- Hex inline sur petites surfaces : [CompanyInfoCard.tsx:236](components/account/CompanyInfoCard.tsx#L236) (rgba inline, ne flippe pas), [TreasuryTab.tsx:359](components/banking/TreasuryTab.tsx#L359) (`#86EFAC` illisible en clair).
- Glyphes symbole utilisés comme icônes (`✓`, `⚠`, `✨`) au lieu de lucide : [AssistantPlaceholder.tsx:133](components/assistant/AssistantPlaceholder.tsx#L133), TreasuryFiltersBar, BfrCycleWidget.
- Pas de focus-trap partagé sur les modales (`ConfirmDialog`, `FolderDialog`, `CompanyDrawer`) — click-outside/Escape seulement.

> **Caveat tour (LOW)** : `synthese-quantis-score` et `tour-tab-*` ne résolvent que si la carte score / `DashboardFinancialTestMenu` sont montés (conditionnels) — le provider retombe en « center » proprement, mais ce sont les points fragiles à verrouiller par un test.

---

## 6. TypeScript / build — 16 erreurs, 100 % dans des fixtures de test

`npx tsc --noEmit` = **16 erreurs sur 12 fichiers, tous des `.test.ts/.tsx`**. Le **code de production typecheck proprement** ; ce sont les fixtures qui ont divergé des types courants. Conséquence : ces tests **ne compilent pas** → effectivement non maintenus, et la suite ne peut pas servir de gate de non-régression fiable tant qu'ils ne sont pas réparés.

| Fichier | Cause (drift de type) |
|---|---|
| `components/analysis/DownloadReportButton.test.tsx` | `SyntheseViewModel` requiert désormais `fiscalTiles` |
| `lib/server/dataSources.test.ts` (×2) | `getActiveDataSourceServer` attend 2 args, 1 fourni |
| `lib/source/resolveSourceAnalyses.test.ts` | `id` spécifié 2× (overwrite) |
| `lib/source/sourceSelection.test.ts` | `AnalysisRecord` a gagné `quantisScore` + `uploadContext` |
| `lib/temporality/availableRange.test.ts` | idem `AnalysisRecord` |
| `services/analysisPipeline.conformity.test.ts` | `draft.sourceMetadata` possiblement null/undefined |
| `services/financialMapping.test.ts` (×2) | `FinancialData` : `productionStored/productionCapitalized/operatingSubsidies/netTurnoverPreviousYear` + bloc capitaux propres manquants |
| `services/mapping/parsedFinancialDataBridge.test.ts` (×2) | mêmes champs `FinancialData` manquants |
| `services/pdf-analysis/{agfrance,belair-cdr,troisv}-diagnostic.test.ts` | `MappedFinancialData` n'a plus de propriété `ca` |
| `services/pdfAnalysisStore.test.ts` (×2) | mêmes champs `FinancialData` manquants |

---

## 7. Couverture de tests & plan de test

### Inventaire (~190 fichiers de test projet)

| Harnais | Config | Nombre |
|---|---|---|
| Vitest unit/integ/structural (node, sans jsdom) | `vitest.config.ts` | ~186 |
| Vitest rules (émulateur Firestore) | `vitest.rules.config.ts` | 1 (`firestore.rules.test.ts`) |
| Playwright e2e | `playwright.config.ts` | 3 (`tests/e2e/*.spec.ts`) |
| Golden-set eval | script tsx | 2 |

**Bien couvert** : moteur KPI (golden-number au centime), Vyzor Score, construction des états financiers (bilan/CDR/TFT/SIG), parsers PDF par client, OAuth Pennylane, règles Firestore multi-tenant, policy mot de passe / tokens / rate-limit, auth de `POST /api/analyses`.

**Qualité** : les tests structural sont significatifs (ex. `CashFlowStatementTable.structural.test.tsx` : absence de hex, tokens DA, `data-tft-control-status`) ; 26/30 `.tsx` utilisent `renderToStaticMarkup` ou `readFileSync`. 3 tests skippés, tous conditionnels et légitimes (`describe.skipIf(!RUN_DIAGNOSTIC)`). Aucun `it.todo`.

### Gaps à plus forte valeur

1. **Routes d'ingestion `app/api/integrations/**/route.ts` + `sync/trigger` : zéro test de route** — chemins par lesquels l'argent réel entre. `sync/trigger` vérifie bien l'auth (l.63/94) mais rien ne le verrouille → régression d'autorisation indétectable.
2. **`lib/scope/companyReadScope.ts` (nouveau, non commité) : aucun test** — correctif anti-fuite inter-clients pour un firm_member sans dossier actif.
3. **`app/api/account/delete/route.ts` (destructif) : pas de test de route** (auth, idempotence, scope de suppression).
4. **Tests « live » branchés sur Firestore de prod dans la suite unit** — `services/live-parser-debug.test.ts` et `services/live-priority-fields-debug.test.ts` chargent `.env`, appellent `getFirebaseAdminFirestore()`, lisent les vraies collections sans garde. Matchent le pattern `services/**/*.test.ts` → exécutés par `npm run test:unit`. **Flakiness + exécution réseau non voulue.**
5. **~47 routes API sur ~64 sans test** (17 fichiers `route.test.ts` pour 64 `route.ts`).

### Plan de test priorisé

| # | Domaine | Quoi tester | Type | Pourquoi |
|---|---|---|---|---|
| **0** | Dette de fixtures | Réaligner les 12 fichiers du §6 sur les types courants | repair | **Bloquant** : sans ça, `tsc` rouge, pas de gate fiable. |
| **1** | Sécurité suite | Sortir les 2 `live-*-debug.test.ts` du pattern unit (`describe.skipIf` / renommer) | repair | Élimine la dépendance réseau/Firestore prod. |
| **2** | Multi-tenant | `sync/trigger` : 401 sans token, 403 hors scope, `userId` du token jamais du body | unit (route) | Ingestion bancaire/compta ; régression d'auth = fuite inter-tenant. |
| **3** | Multi-tenant | `lib/scope/companyReadScope.ts` : sentinel → lecture vide pour firm_member sans dossier | unit | Correctif anti-fuite sans test. |
| **4** | Data integrity | Routes `integrations/{bridge,pennylane,odoo}/{connect,sync,disconnect}` : auth + scope companyId + idempotence | unit (route) | Entrée des données financières réelles. |
| **5** | Data loss | `account/delete` : auth, suppression scopée, idempotence | unit (route) | Destructif, sans test. |
| **6** | Financier | Golden-set marges fines (< 1 %), pertes, capitaux propres négatifs ; `total_actif === total_passif` post-agrégation ; égalité `kpiEngine` vs `recomputeKpisForPeriod` | unit | Verrouille F-C1/F-C2/F-C3/F-C6/F-H2/F-H6. |
| **7** | Financier | Invariant TFT `sumRubriques ≈ Δtréso` y compris `immo_net == immo_brut` ; `parseStrictAmount` property-based (formats FR `(1 234)`, `1.234`, NBSP) | unit / property | Verrouille F-C4/F-C5. |
| **8** | Multi-tenant | Étendre `firestore.rules.test.ts` pour `lib/scope` | rules | Défense au niveau règles. |
| **9** | E2E money path | connexion → sélection dossier → sync (mocké) → cockpit cohérent | e2e | Flux argent de bout en bout, absent aujourd'hui. |
| **10** | UI/a11y (structural) | Anti-hex hors exceptions, anti-emoji, conformité portail, intégrité anchors tour, `aria-label` sur boutons icône, garde reduced-motion global | structural | Verrouille les findings §5. |

---

## 8. Plan d'action recommandé (consolidé)

**Vague 1 — chiffres faux & fuite de données (avant toute démo)**
F-C1 (formatPercent ×100) · F-C2/F-C3/F-C4 (signes & milliers parser) · F-C6 (bilan déséquilibré) · F-C5 (TFT) · F-C7 (mélange clients) · F-H2 (statut couleur).

**Vague 2 — sécurité**
S-C1 (route mock) · S-H1 (IDOR bridge/sync) · S-H2 (gating `/api/debug`) · S-M1 (policy mdp 8→12 partout).

**Vague 3 — fiabilité runtime & gate de tests**
E-H1 (réabonnement useActiveDataSource) · E-M2 (fuite statut Bridge) · Test #0 (réparer les 12 fixtures) · Test #1 (sortir les tests « live »).

**Vague 4 — exactitude fine & dette UI**
F-H1/F-H3/F-H4/F-H5/F-H6/F-H8 · F-M* · U-H1/U-H2 · U-M1 (portails) · U-M5 (reduced-motion) · puis le plan de test #2-#10.

---

*Aucune modification de code n'a été effectuée dans le cadre de cet audit. Les références `fichier:ligne` sont valides à la date du 2026-06-14 sur la branche `feature/handoff_tresorerie` (incluant les fichiers non commités `lib/scope/`).*
