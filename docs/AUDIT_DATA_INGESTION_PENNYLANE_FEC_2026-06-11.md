# Audit Data Ingestion — Pennylane & FEC

**Date** : 2026-06-11
**Branche** : `feature/bridge-interface`
**Périmètre** : ingestion de la donnée comptable via **Pennylane** (API) et **FEC** (Fichier des Écritures Comptables — upload statique).
**Hors périmètre** : Bridge (Open Banking) et import Excel Trésorerie, déjà couverts dans [HANDOFF_TRESORERIE_2026-06-11.md](HANDOFF_TRESORERIE_2026-06-11.md).

---

## 1. TL;DR

| Source | Statut global | Persistance Firestore | Sync récurrent | Tests | Bloqueurs prod |
|---|---|---|---|---|---|
| **Pennylane** | Production-ready (MVP Phase 1.5 + multi-tenant Phase 2 backend OK) | ✅ Complète (chiffrée) | ✅ Oui (6 req/60s) | ✅ 38+ cas + scripts smoke/seed | UI Firm gatée derrière `PENNYLANE_FIRM_VISIBLE=false` (multi-tenant Phase 2 UI à terminer) |
| **FEC** | Production-ready (MVP) — pipeline complet | ❌ **In-memory uniquement** | ❌ N/A (upload one-shot) | ✅ 18+ cas parser + E2E pipeline | Pas de persistance long terme ; pas d'édition post-import |

---

## 2. Pennylane

### 2.1 État

- ✅ OAuth 2.0 (Firm + Company), Company Token et Firm Token tous supportés
- ✅ Refresh automatique des tokens OAuth (buffer 60 s avant expiration ; expiration ~7 j)
- ✅ Chiffrement AES-256-GCM des tokens en Firestore via `CONNECTOR_ENCRYPTION_KEY`
- ✅ Validation Firm API du 2026-05-17 (correctif base URL `/api/external/firm/v1/` vs `/api/external/v2/`)
- ⚠️ UI Firm gatée derrière flag (`PENNYLANE_FIRM_VISIBLE=false`) — backend prêt, attente Phase 2 multi-tenant terminée
- ⚠️ Mode OAuth Company expérimental (`PENNYLANE_COMPANY_ENABLED=false` par défaut)

### 2.2 Fichiers d'implémentation

| Couche | Chemin |
|---|---|
| Auth | [services/integrations/adapters/pennylane/auth.ts](../services/integrations/adapters/pennylane/auth.ts) — `buildCompanyTokenAuth`, `buildFirmTokenAuth`, `buildOAuthAuthorizeUrl`, `exchangeOAuthCode`, `refreshOAuthToken`, `ensureFreshAuth` |
| OAuth Firm | [services/integrations/adapters/pennylane/firmOAuth.ts](../services/integrations/adapters/pennylane/firmOAuth.ts) — `fetchFirmCompaniesWithToken`, `deriveFirmIdFromCompanies` |
| Client HTTP | [services/integrations/adapters/pennylane/client.ts](../services/integrations/adapters/pennylane/client.ts) — retry, `pennylaneVerifyAuth` |
| Fetchers | [services/integrations/adapters/pennylane/fetchers.ts](../services/integrations/adapters/pennylane/fetchers.ts) — `fetchJournals`, `fetchLedgerAccounts`, `fetchContacts`, `fetchInvoices`, `fetchAccountingEntries`, `fetchTrialBalance` (pagination cursor) |
| Mappers | [services/integrations/adapters/pennylane/mappers.ts](../services/integrations/adapters/pennylane/mappers.ts) — raw API → modèle interne (`AccountingEntry`, `NormalizedTrialBalance`, …) |
| Adapter | [services/integrations/adapters/pennylane/index.ts](../services/integrations/adapters/pennylane/index.ts) — implémente le contrat `IntegrationAdapter` |

### 2.3 Routes API

| Route | Rôle |
|---|---|
| `POST /api/integrations/pennylane/connect` | Échange Company/Firm Token → crée `Connection` chiffrée |
| `GET /api/integrations/pennylane/firm/authorize-url` | Génère URL OAuth Firm |
| `GET /api/integrations/pennylane/callback` | Callback OAuth (Firm + Company) → crée `Connection`, redirige `/documents` ou `/cabinet/entreprises/ajouter` |
| `POST /api/integrations/pennylane/sync` | `runSync()` + `buildAndPersistAnalysisFromSync()` (rate-limit 6/60 s) |
| `POST /api/integrations/pennylane/disconnect` | Révoque/supprime la `Connection` |
| `GET /api/integrations/pennylane/config` | Expose les feature flags au front (`PENNYLANE_COMPANY_ENABLED`, `PENNYLANE_FIRM_VISIBLE`) |
| `GET /debug/pennylane` , `/debug/pennylane-classes`, `/debug/pennylane-firm` | Pages debug |

### 2.4 Modes d'authentification

| Mode | Public visé | Refresh | Scopes |
|---|---|---|---|
| **Company Token** | Entreprise (token copié depuis app.pennylane.com) | ❌ | — |
| **Firm Token** | Cabinets comptables | ❌ | — |
| **OAuth 2.0 Firm** | Partenaires Pennylane | ✅ | 11 scopes (`categories`, `customers`, `fiscal_years`, `journals`, `ledger_accounts`, `ledger_entries`, `suppliers`, `transactions`, `trial_balance`, `companies`, `dms_files`) |
| **OAuth 2.0 Company** | Partenaires Pennylane | ✅ | 9 scopes (idem sans `companies`/`dms_files`) |

### 2.5 Données ingérées

- **Journaux** (`Journal` : code, libellé, type)
- **Comptes** (`LedgerAccount` : numéro, libellé, soldes ouverture/clôture)
- **Écritures comptables** (`AccountingEntry` : date, journal, lignes débit/crédit)
- **Trial balance** (soldes par compte — base de l'agrégation 2033-SD)
- **Factures clients** (`Invoice`)
- **Contacts** (clients + fournisseurs)
- ❌ **Aucune donnée bancaire** (relève de Bridge, hors scope de cet audit)

### 2.6 Pipeline de synchronisation

```
POST /sync
  ├─ runSync()
  │   ├─ adapter.authenticate (refresh si tokenExpiresAt - now < 60 s)
  │   ├─ fetch entities (pagination cursor)
  │   ├─ upsert Firestore (journals, ledger_accounts, contacts, entries, invoices)
  │   └─ fetchTrialBalance
  └─ buildAndPersistAnalysisFromSync()
      ├─ aggregateTrialBalanceToParsedFinancialData()   (priorité)
      │   └─ fallback aggregateEntriesToParsedFinancialData()
      ├─ mapParsedFinancialDataToMappedFinancialData()
      ├─ computeKpis()
      ├─ buildDailyAccounting()
      ├─ buildBalanceSheetSnapshot()
      └─ write analyses/{id}
```

### 2.7 Collections Firestore

| Collection | Contenu | Chiffrage |
|---|---|---|
| `connections/{id}` | `ConnectionRecord` (`encryptedAccessToken`, `encryptedRefreshToken`) | ✅ AES-256-GCM via `CONNECTOR_ENCRYPTION_KEY` |
| `analyses/{id}` | `AnalysisRecord` (dailyAccounting, balanceSheetSnapshot, mappedData, kpis, sourceMetadata) | ❌ |
| `accounting_entries/{id}` | `AccountingEntry` (journalCode, date, totalDebit/Credit, lines[]) | ❌ |
| `journals/{id}` | `Journal` (code, label, type) | ❌ |
| `ledger_accounts/{id}` | `LedgerAccount` (number, label, debit, credit) | ❌ |
| `invoices/{id}` | `Invoice` | ❌ |
| `contacts/{id}` | `Contact` (type: customer / supplier) | ❌ |
| `oauth_states/{state}` | CSRF state (TTL 10 min) | ❌ |

### 2.8 Variables d'environnement

```env
# Firm OAuth
PENNYLANE_FIRM_CLIENT_ID=...
PENNYLANE_FIRM_CLIENT_SECRET=...
PENNYLANE_FIRM_REDIRECT_URI=https://app.vyzor.fr/api/integrations/pennylane/callback
PENNYLANE_FIRM_SCOPES=categories:readonly customers:readonly ...

# Company OAuth (optionnel — expérimental)
PENNYLANE_COMPANY_CLIENT_ID=...
PENNYLANE_COMPANY_CLIENT_SECRET=...
PENNYLANE_COMPANY_REDIRECT_URI=http://localhost:3000/api/integrations/pennylane/callback
PENNYLANE_COMPANY_SCOPES=...

# Feature flags
PENNYLANE_COMPANY_ENABLED=false   # OAuth Company exposé en UI
PENNYLANE_FIRM_VISIBLE=false      # OAuth Firm exposé en UI (backend déjà OK)

# Chiffrage tokens
CONNECTOR_ENCRYPTION_KEY=<32 octets hex>
```

### 2.9 Tests

| Fichier | Couverture |
|---|---|
| `services/integrations/adapters/pennylane/auth.test.ts` | 38 cas : `buildOAuthAuthorizeUrl`, `exchangeOAuthCode`, `refreshOAuthToken`, `ensureFreshAuth`, feature flags |
| `services/integrations/adapters/pennylane/fetchers.test.ts` | `buildFilters` |
| `services/integrations/adapters/pennylane/firmOAuth.test.ts` | `fetchFirmCompaniesWithToken`, `deriveFirmIdFromCompanies` |
| Scripts | `seed-pennylane-sandbox.mts`, `audit-pennylane-sandbox.mts`, `smoke-pennylane.mts`, `reset-pennylane-sandbox.mts`, `resync-pennylane.mts` |

### 2.10 UI

- **Wizard** : [components/integrations/AccountingConnectionWizard.tsx](../components/integrations/AccountingConnectionWizard.tsx) — tuile Pennylane visible si `useConnectorVisibility("pennylane_manual")`. Deux étapes : (1) copier-coller token, (2) confirm + sync.
- **Debug** : `/debug/pennylane`, `/debug/pennylane-classes`, `/debug/pennylane-firm`
- **Badge** : `components/source/ActiveSourceBadge.tsx` (indique la source comptable active)

### 2.11 Sandbox

Compte sandbox Pennylane (admin+1@vyzor.fr) : 3 dossiers (Vyzor SAS, Atelier Beta, Gamma Studio) avec plan 2033-SD complet, 100+ écritures/mois. Le peuplement reste manuel car l'API Pennylane est **read-only**.

### 2.12 Points d'attention / TODOs

- `mappers.ts` : exploration de l'endpoint `/commercial_documents` mentionnée
- UI multi-dossiers v2 (picker checkbox) en backlog
- Le mode Company OAuth attend la validation Pennylane avant prod
- Pas encore de monitoring/alerting sur les échecs de sync récurrente

---

## 3. FEC

### 3.1 État

- ✅ Parser strict conforme à l'art. A47-A1 LPF (18 colonnes, délimiteur `|` / `\t` / `,` auto-détecté, dates `YYYYMMDD` / `YYYY-MM-DD`, montants avec virgule décimale, BOM strippé)
- ✅ Détection automatique du type FEC sur upload (sniff 4 KB du header)
- ✅ Pipeline aligné avec Pennylane (mêmes étapes : `MappedFinancialData` → KPI → daily accounting → balance sheet snapshot)
- ⚠️ **Aucune persistance Firestore** — pipeline 100 % in-memory ; le `AnalysisDraft` est retourné au front qui décide ensuite
- ⚠️ Pas d'édition possible après parse — correction = ré-upload
- ⚠️ Pas de versioning / historique des FEC importés

### 3.2 Fichiers clés

| Composant | Chemin |
|---|---|
| Parser | [services/parsers/fecParser.ts](../services/parsers/fecParser.ts) — 295 lignes |
| Détection type | [services/parsers/fileParser.ts](../services/parsers/fileParser.ts) — `detectSupportedUploadType()` |
| Route upload | [app/api/analyses/route.ts](../app/api/analyses/route.ts) (POST multipart) |
| Tests parser | `services/parsers/__tests__/fecParser.test.ts` — 60 cas |
| Tests E2E pipeline | `services/__tests__/analysisPipelineFec.test.ts` |
| UI | [components/upload/UploadPageView.tsx](../components/upload/UploadPageView.tsx) (drag-drop `.txt`/`.csv`) + tuile "Autre logiciel / Import manuel (FEC ou PDF)" dans le wizard |

### 3.3 Spécifications du parser

**18 colonnes officielles** : `JournalCode`, `JournalLib`, `EcritureNum`, `EcritureDate`, `CompteNum`, `CompteLib`, `CompAuxNum`, `CompAuxLib`, `PieceRef`, `PieceDate`, `EcritureLib`, `Debit`, `Credit`, `EcritureLet`, `DateLet`, `ValidDate`, `Montantdevise`, `Idevise`.

**Fonctionnalités** :
- Regroupement des lignes par `(JournalCode, EcritureNum)` → écriture unifiée
- Trial balance calculée (cumul débits/crédits par compte)
- Auto-détection délimiteur (compte `|` vs `\t` vs `,` → dominant)
- Parse montants (`,` ou `.` comme séparateur décimal)
- Parse dates (`YYYYMMDD` ou `YYYY-MM-DD`)
- BOM stripping, lignes vides skipped
- Période effective (`min`/`max` `EcritureDate`)

### 3.4 Pipeline in-memory

```
POST /api/analyses (multipart)
  ├─ looksLikeFec()  (sniff header)
  └─ runAnalysisPipeline({ files: [{ type: "fec", buffer }] })
      ├─ parseFec(buffer.toString())       → entries[] + trialBalance[]
      ├─ aggregateEntriesToParsedFinancialData(entries)
      ├─ mapParsedFinancialDataToMappedFinancialData()  (69 champs 2033-SD)
      ├─ computeKpis(mappedData)
      ├─ buildDailyAccounting(entries)     (jour par jour, 28 var P&L)
      ├─ buildBalanceSheetSnapshot(trialBalance)  (36 var bilan)
      └─ return AnalysisDraft              ← in-memory, pas de write DB
```

### 3.5 Différence majeure vs Pennylane

| Aspect | Pennylane | FEC |
|---|---|---|
| Source | API continue | Upload one-shot |
| Auth | OAuth/Token chiffré | N/A |
| Persistance | Complète (multi-collections) | **In-memory uniquement** |
| Trial balance | API native | Calculée par le parser |
| Récurrence sync | Oui (6 req/60 s) | Non |
| Versioning | Via `analyses/{id}` successifs | Non implémenté |

### 3.6 Rate limit & garde-fous

- Route `/api/analyses` rate-limitée : 12 req/60 s par utilisateur
- Détection auto FEC (pas besoin que l'utilisateur déclare le type)
- Paramètres : `companyId`, `folderName`, `source`, `force` (bypass conformité), `replace` (bypass doublon)

### 3.7 Points d'attention / TODOs

- 🟠 **Décision produit à prendre** : faut-il persister les FEC importés ?
  - Pour : permettre re-calcul KPI rétroactif après évolution du moteur ; comparer plusieurs exports FEC ; éditer une écriture
  - Contre : volumétrie Firestore (gros FEC = 100k+ lignes) ; coût ; complexité versioning
- 🟠 Pas de UI pour visualiser le détail des écritures FEC après import
- 🟠 Pas de réconciliation FEC ↔ Pennylane (un dossier pourrait avoir les deux)

---

## 4. Synthèse comparée

| Aspect | Pennylane | FEC |
|---|---|---|
| Nature | Dynamique (API continue) | Statique (upload one-shot) |
| Auth | OAuth/Token chiffré Firestore | N/A |
| Persistance | Complète (connections + entities + analyses) | In-memory (sortie au front) |
| Granularité | Réelle (journaux, écritures, trial balance, factures) | FEC 18 colonnes (écritures regroupées) |
| Sync récurrent | ✅ Oui (6 req/60 s) | ❌ Non |
| Trial Balance | Direct depuis l'API | Calculée par le parser |
| DailyAccounting | ✅ Oui | ✅ Oui |
| BalanceSheetSnapshot | ✅ Oui | ✅ Oui |
| Données bancaires | ❌ (Bridge) | ❌ |
| Tests unitaires | 38+ auth/fetchers + scripts | 60+ parser + E2E pipeline |
| Tests intégration | Smoke + sandbox seed | E2E `analysisPipelineFec.test.ts` |

---

## 5. Bilan & recommandations

### 5.1 Pennylane — actions courtes

1. ✅ Pas d'action bloquante : prod-ready (validé sur sandbox Vyzor)
2. 🟡 Décider de l'ouverture de `PENNYLANE_FIRM_VISIBLE=true` → dépend de la finalisation UI Phase 2 multi-tenant
3. 🟡 Mettre en place un monitoring des échecs de `POST /sync` (erreurs OAuth refresh, rate limits Pennylane)
4. 🟡 Documenter le runbook côté ops : que faire si un token est révoqué côté Pennylane ?

### 5.2 FEC — décisions à trancher

1. 🟠 **Persistance** : décider si le FEC importé doit être stocké en Firestore (entries) ou rester volatil
   - Option A : sauver `analyses/{id}` + métadonnée `sourceMetadata.fecHash` → autoriser re-calcul KPI sans re-uploader
   - Option B : stocker aussi le FEC brut (gros volumes — pas recommandé sans archivage cold storage)
   - Option C : statu quo (in-memory seulement)
2. 🟠 Définir le comportement quand un dossier a déjà du Pennylane connecté : refuse l'import FEC, l'écrase, le fusionne ?
3. 🟠 Ajouter une vue de consultation des écritures parsées (table paginée) avant validation

### 5.3 Couverture globale data ingestion

| Source | État |
|---|---|
| Pennylane | ✅ Production |
| FEC | ✅ Production (sans persistance) |
| Bridge (banque) | ✅ Production (cf. handoff trésorerie) |
| Import Excel trésorerie | ✅ Tout récent (cf. handoff trésorerie) |
| Import PDF (2033-SD) | ✅ Production (parser dédié — hors scope cet audit, voir `PDF_PARSER_RUNBOOK.md`) |

---

## 6. Documentation existante à consulter

- [docs/integrations/pennylane.md](integrations/pennylane.md) — détail OAuth, scopes, sandbox, tests (345 lignes)
- [docs/INTEGRATIONS.md](INTEGRATIONS.md) — architecture adapter + pipeline (242 lignes)
- [docs/ARCHITECTURE.md](ARCHITECTURE.md) — `MappedFinancialData`, `dailyAccounting`, `balanceSheetSnapshot` (150 lignes)
- [docs/PDF_PARSER_RUNBOOK.md](PDF_PARSER_RUNBOOK.md) — parser PDF 2033-SD (autre source comptable)
- [docs/HANDOFF_TRESORERIE_2026-06-11.md](HANDOFF_TRESORERIE_2026-06-11.md) — Bridge + import Excel trésorerie
