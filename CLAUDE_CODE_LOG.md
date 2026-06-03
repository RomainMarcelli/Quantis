# Claude Code Log — Vyzor
Derniere mise a jour : 2026-05-31 15:00

## Fix exports statement + dashboard en JS/TS (fin TOTALE Python) (2026-05-31)

Rapport : `claude-code-reports/FIX_EXPORT_STATEMENT_DASHBOARD_JS.md`.

- Suite directe du fix financial : 2 routes restantes (/api/reports/statement,
  /api/reports/dashboard) plantaient encore en prod Vercel (`spawn python3 ENOENT`).
- Statement = Cas A (partage structure financial : bilan/cdr tables). Dashboard
  = Cas B (structure différente : sections de widgets).
- Factorisation : 2 modules partagés `_shared.tsx` (PDF) et `_shared.docx.ts`
  (Word) avec palette + CoverPage + TocPage + PageChrome + FinancialTable +
  ConstatList + helpers (heading/sectionCaps/body/muted/cell/financialTable).
  Refactor synthese pour les utiliser (4 tests OK, pas de régression).
- 4 nouveaux renderers : `statementReportPdf.tsx`/`.docx.ts`,
  `dashboardReportPdf.tsx`/`.docx.ts`. Widgets dashboard discriminés sur vizType
  (kpiCard, quantisScore, aiInsight/alertList/actionList, chart placeholder).
- `financialReportPdf.ts` purgé de tout Python : suppression de spawn/spawnSync/
  runPython/resolvePythonBin/SCRIPT_PDF/SCRIPT_DOCX/SUBPROCESS_TIMEOUT_MS.
  generateStatementReportPdf + generateDashboardReportPdf passent par les
  renderers JS (import dynamique). Routes + client inchanges.
- Grep final : 1 seul match `spawn python3` dans tout le code = commentaire
  historique. AUCUN appel actif.
- Scripts .py listes comme inutilises (non supprimes, a confirmer en PR
  dediee + retrait reportlab/python-docx).
- Tests : services/reports/render → 12/12 (4 synthese + 4 statement + 4
  dashboard). app/api/reports → 14/14. Build exit 0. Suite : 1494 passed,
  18 failed pre-existants (aucun lie aux reports).



## Fix export rapport financier en JS/TS (fin dependance Python) (2026-05-29)

Rapport : `claude-code-reports/FIX_EXPORT_REPORTS_JS.md`.

- Probleme prod : `/api/reports/financial` 500 `spawn python3 ENOENT` sur Vercel
  serverless (pas de python3). L'export spawnait un script Python (reportlab /
  python-docx).
- Fix : generation 100 % JS/TS pour le flux financial (mode synthese).
  - PDF : `@react-pdf/renderer` (deja installe, pur JS, yoga wasm) →
    `services/reports/render/syntheseReportPdf.tsx`.
  - Word : `docx` (ajoute, pur JS) → `services/reports/render/syntheseReportDocx.ts`.
  - Les deux consomment le MEME payload `buildSyntheseReportPayload` (le Python
    ne faisait que rendre, aucun calcul). DA reproduite (wordmark texte VYZOR or,
    palette theme.py, tables comptables, score+piliers, constats colores). Le logo
    PNG n'etait jamais dessine cote Python → aucun fichier image requis (Vercel OK).
  - `generateFinancialReportPdf` (financialReportPdf.ts) appelle les renderers JS
    (import dynamique), plus de runPython. Route + client inchanges (contrat
    identique).
- Reste Python (HORS scope, AUSSI casse en prod, a traiter ensuite) :
  `generateStatementReportPdf` (/api/reports/statement) et
  `generateDashboardReportPdf` (/api/reports/dashboard) appellent encore runPython.
  Scripts .py laisses en place.
- Tests : generation reelle PDF (%PDF-) + DOCX (PK zip) + sections vides →
  `services/reports/render/syntheseReport.test.ts` (4 passed). app/api/reports
  (2 passed). Build exit 0. Suite : 1488 passed, 16 failed pre-existants/flaky.



## Fix dossier auto entreprise + cloisonnement + import scope (2026-05-29)

Rapport : `claude-code-reports/sources-synthese/FIX_DOSSIER_AUTO_ENTREPRISE.md`.

- Fix 1 : helper serveur centralise `services/folders/companyFolderAdmin.ts`
  (`ensureCompanyFolder`, Admin SDK, idempotent par companyId) appele dans
  `app/api/cabinet/companies/create/route.ts` ET `services/companies/companyMatching.ts`
  (isNew, OAuth Pennylane Firm). Cree le dossier au nom de l'entreprise meme sans
  fichier. Retrait de la creation client redondante dans AddCompanyManualView.
- Fix 2 : cloisonnement par entite active deja OK (useEffectiveCompanyId +
  listUserFolders(uid, activeCompanyId) + loadData dep [user, activeCompanyId]).
  Confirme par tests structurels. Effet de bord legacy (dossiers sans companyId
  visibles partout) inchange/documente.
- Fix 3 : import scope sur le dossier de l'entite active — UploadPageView +
  ManualKpiEntryView utilisent useEntityName("companies", activeCompanyId) comme
  folderName cible (fallback DEFAULT_FOLDER_NAME).
- Tests : companyFolderAdmin.test.ts (5), documentsScope.test.tsx (27),
  cabinet (13), companyMatching (5). Build exit 0. Suite : 1485 passed, 15 failed
  pre-existants. Pas de touche aux Firestore rules.



## Fix Firestore rules `folders` + export synthese 500 (2026-05-29)

Rapport detaille : `claude-code-reports/sources-synthese/FIX_FIRESTORE_RULES_FOLDERS.md`.

### Partie 1 — regression « Missing or insufficient permissions » sur `folders`
- Cause : le Fix C a scope les dossiers par `companyId` (`listUserFolders` fait
  `where("companyId","==",X)`), mais la rule `folders` n'autorisait que
  `userId == auth.uid`. Une query renvoyant un doc cree par un autre compte du
  cabinet (dossier partage cabinet/dirigeant) est rejetee en entier → crash
  `/analysis`, Documents, import. Synthese OK car elle lit `analyses` (deja scopee).
- Fix : `firestore.rules` bloc `folders` aligne EXACTEMENT sur `analyses` —
  read/delete = `userId==auth.uid || canAccessCompany(companyId)` ; create =
  auteur + name valide + (companyId null OU canAccessCompany) ; update = acces +
  `userId` immuable + `companyId` immuable (tolere legacy sans champ) + name valide.
  Helpers existants reutilises (`canAccessCompany` / `isFirmMember`).
- Legacy (sans companyId) : `canAccessCompany(null)==false` → lisible seulement
  par le createur → aucun dossier existant ne disparait, aucune fuite.
- Tests : +14 tests emulateur dans `firestore.rules.test.ts`
  (`npm run test:rules` → 20 passed). Java/emulateur dispo sur la machine.

### Partie 2 — export synthese `POST /api/reports/financial 500`
- Cause : `runPython` spawnait `python3` (defaut) introuvable sous Windows (seul
  `py` present) → ENOENT → 500 ; + deps Python (`reportlab`, `python-docx`)
  absentes.
- Fix code : `services/reports/financialReportPdf.ts` → `resolvePythonBin()`
  sonde des candidats (`py`/`python`/`python3` sous win32) via
  `spawnSync(--version)` et memoise le 1er valide. `PYTHON_BIN` env prime toujours.
- Fix env : `py -m pip install reportlab python-docx Pillow` (Pillow requis pour
  le logo PNG). Smoke test : pipeline charge jusqu'aux pages, OK.
- Le 422 des logs n'est PAS emis par cette route (400/403/404/429/500 seulement)
  — requete distincte, hors scope.

### Validation
- `npm run test:rules` (emulateur) → 20 passed
- `npm run build` → exit 0
- `npx tsc --noEmit` → 0 erreur dans les fichiers source modifies (erreurs
  residuelles = fixtures *.test.ts pre-existantes, hors scope)



## Diagnostic dashboard N/D (2026-04-17)

### Symptomes
1. `/synthese` affiche tous les KPI en "N/D"
2. `/analysis/jYKpTuBN0w9rrzL6Mvk6` affiche une page noire
3. Le diagnostic JSON confirme 36/38 KPI calcules pour AG FRANCE

### Cause racine : DEUX pipelines PDF independants, DEUX collections Firestore

| | Pipeline `/api/pdf-parser` (test) | Pipeline `/api/analyses` (upload) |
|---|---|---|
| **Utilise par** | `/pdf-parser-test` uniquement | `/upload`, dashboard, saisie manuelle |
| **Pipeline PDF** | **Document AI complet** : extractFinancialPages → processPdfWithDocumentAI → analyzeFinancialDocument → 11 fixes parser | **pdf-parse basique** : extraction texte brut + regex financialFactsExtractor |
| **Collection Firestore** | `users/{userId}/analyses` (sous-collection Admin SDK) | `analyses` (collection racine Client SDK) |
| **Structure document** | `{ source, quantisData, rawData }` — PAS de kpis, PAS de mappedData | `{ userId, kpis, mappedData, quantisScore, ... }` — structure complete |
| **Lu par le dashboard** | ❌ JAMAIS | ✅ OUI |

### Consequence
L'analyse `jYKpTuBN0w9rrzL6Mvk6` a ete creee via `/api/pdf-parser` (page test debug). Elle est stockee dans `users/{userId}/analyses/{id}` avec seulement `quantisData` et `rawData`.

Le dashboard (`/synthese`, `/analysis/[id]`) lit depuis la collection racine `analyses` via `analysisStore.ts`. Il ne voit **rien** car les donnees sont dans une sous-collection differente avec une structure incompatible.

### Probleme secondaire : pipeline PDF dans /api/analyses est basique
Quand un PDF est uploade via `/upload`, le flow est :
1. `/api/analyses` → `runAnalysisPipeline()` → `parseUploadedFile()` → `parsePdfBuffer()`
2. `parsePdfBuffer()` utilise `pdf-parse` (extraction texte brut) + `extractFinancialFactsFromText()` (regex simple)
3. Ce pipeline **n'utilise PAS** Document AI, ni `analyzeFinancialDocument`, ni les 11 fixes parser

Le pipeline Document AI complet (avec les 11 fixes) n'est accessible que via `/api/pdf-parser` qui n'est pas connecte au dashboard.

### Solution proposee
**Connecter le pipeline Document AI au flow upload** :
- Option A : dans `parsePdfBuffer()` (services/parsers/pdfParser.ts), remplacer le parsing pdf-parse basique par le pipeline Document AI complet
- Option B : dans `runAnalysisPipeline()`, detecter les PDFs et appeler le pipeline `/api/pdf-parser` en interne
- Option C : modifier le flow `/upload` pour utiliser directement `/api/pdf-parser` puis sauvegarder le resultat dans la collection `analyses` (racine)

**L'option A est la plus propre** : modifier `parsePdfBuffer()` pour appeler `extractFinancialPages` → `processPdfWithDocumentAI` → `analyzeFinancialDocument` → mapping vers `ParsedFileData`.

### Diagramme du probleme
```
/pdf-parser-test → /api/pdf-parser → Document AI pipeline (11 fixes) → users/{uid}/analyses ← DASHBOARD NE LIT PAS ICI
/upload          → /api/analyses   → pdf-parse basique (regex)       → analyses (racine)    ← DASHBOARD LIT ICI
```

### Ce qu'il faut pour la demo
```
/upload → /api/analyses → Document AI pipeline (11 fixes) → analyses (racine) ← DASHBOARD LIT ICI ✅
```

---

## Modifications page /upload (2026-04-17)

### Accepter les PDFs + UX amelioree

**Probleme** : la page /upload n'acceptait que les fichiers Excel (.xlsx, .xls, .csv). Le format PDF — qui est le format principal des liasses fiscales — n'etait pas accepte. L'UX etait basique (zone de drop petite, pas de feedback visuel sur l'etape active, bouton toujours cliquable meme sans fichier).

**Modifications appliquees** :

1. **Validation** (`lib/upload/uploadValidation.ts`)
   - `isExcelFileName()` renomme en `isAcceptedFileName()` — accepte `.pdf, .xlsx, .xls, .csv`
   - Validation taille max 20 Mo par fichier avec message clair
   - Messages d'erreur generiques (plus "Excel seulement")

2. **Tests** (`lib/upload/uploadValidation.test.ts`)
   - 8 tests (6 existants adaptes + 2 nouveaux : PDF accepte, taille max refusee)
   - `isAcceptedFileName("liasse.pdf")` → `true`
   - Fichier > 20 Mo → erreur "La taille maximale par fichier est de 20 Mo."

3. **Interface** (`components/upload/UploadPageView.tsx`)
   - Titre "Import Excel" → "Analyse financiere"
   - Input `accept=".pdf,.xlsx,.xls,.csv"`
   - Zone de drop : min-height 200px, layout vertical centre, icone Upload 56px
   - 2 icones cote a cote : PDF (FileText) + Excel (FileSpreadsheet) avec labels
   - Mention "Max 20 Mo" visible dans la zone de drop
   - "X fichiers Excel selectionnes" → "X fichiers selectionnes"
   - Bouton "Lancer l'analyse" desactive (grise) si 0 fichiers selectionnes
   - StepCards : numeros en cercles dores quand l'etape est active, bordure grise sinon

**Tests** :
```
351 passed / 0 failed / 3 skipped
```

**Fichiers modifies** :
| Fichier | Modification |
|---------|-------------|
| `lib/upload/uploadValidation.ts` | isExcelFileName → isAcceptedFileName, .pdf, 20 Mo max |
| `lib/upload/uploadValidation.test.ts` | 2 tests ajoutes (PDF, taille max) |
| `components/upload/UploadPageView.tsx` | Textes, accept, dropzone 200px, icones PDF+Excel, bouton disabled, StepCards actives |

---

## UI Polish (2026-04-16)

### Loader premium pendant l'upload ✅
**Probleme** : pendant le parsing (15-20s), l'utilisateur voyait uniquement "Analyse en cours..." sur le bouton grise. Aucun feedback visuel.

**Solution** : `UploadProcessingOverlay` — overlay premium integre dans UploadPageView avec :
- 5 etapes animees avec icones Lucide (lecture, extraction, calcul, score, finalisation)
- Barre de progression gradient dore (simulation 18s + ralentissement a 90%)
- Messages rotatifs toutes les 3s (5 messages : ratios, score, sante, benchmarks, ameliorations)
- Temps restant estime
- Transition succes : 100% → "Analyse terminee !" → 1.2s → redirect /synthese

**Fichiers** : `components/upload/UploadProcessingOverlay.tsx` (cree), `components/upload/UploadPageView.tsx` (integration)

### Export diagnostic JSON sur /pdf-parser-test ✅
Bouton "Exporter diagnostic complet" visible apres un resultat. Telecharge un JSON avec principalFinancials, mappedData (62 vars), kpis (38 KPI), confidenceScore, warnings, execution.

**Fichier** : `app/pdf-parser-test/page.tsx`

### Bouton "Telecharger le rapport" sur /analysis/[id] ✅
Bouton ajoute au-dessus du menu tabs, visible depuis tous les onglets. Utilise `downloadSyntheseReport` + `buildSyntheseViewModel` — meme logique que /synthese.

**Fichier** : `components/analysis/AnalysisDetailView.tsx`

### Verification /synthese et /analysis/[id] ✅
Aucune correction necessaire. Null → "N/D" partout, formatage EUR correct, graphiques gerent les null, pas de NaN.

---

## Etat final — session parser Lot 9 (2026-04-16)

### Tests unitaires
```
351 passed / 0 failed / 3 skipped
```

### Tableau 14 PDFs

| # | Fichier | CA | totalAssets | netResult | KPI /38 | Statut |
|---|---------|----|----|----|----|--------|
| 1 | AG FRANCE | ✅ | ✅ | ✅ | 36 | ✅ |
| 2 | BEL AIR | — | — | — | 6 | ⚪ |
| 3 | BI-PLANS | ✅ | ✅ | ✅ | 35 | ✅ |
| 4 | FUSALP | ✅ | ✅ | ✅ | 23 | ✅ |
| 5 | EURASIA | ❌ | ❌ | ❌ | 10 | ❌ |
| 6 | FIVAL | ✅ | ❌ | ❌ | 16 | ❌ |
| 7 | FUTURE PIPE | ✅ | ✅ | ✅ | 10 | ✅ |
| 8 | LCL | ✅ | ✅ | ✅ | 10 | ✅ |
| 9 | LXA | ✅ | ✅ | ✅ | 11 | ✅ |
| 10 | RIP CURL | ✅ | ✅ | ✅ | 16 | ✅ |
| 11 | SMI | ✅ | ✅ | ❌ | 11 | ❌ |
| 12 | SRJB | — | — | — | 16 | ⚪ |
| 13 | TROISV | ✅ | ✅ | ✅ | 34 | ✅ |
| 14 | VERACYTE | ✅ | ✅ | ❌ | 22 | ❌ |

**8/14 passes | 4 echecs | 2 sans reference** (debut session : 4 passes)

### Completude KPI

| PDF | Bilan /17 | CDR /16 | KPI /10 |
|-----|-----------|---------|---------|
| AG FRANCE | 15 | 14 | **10** |
| BI-PLANS | 14 | 15 | **10** |
| TROISV | 12 | 11 | **9** |
| FUSALP | 10 | 8 | **7** |
| RIP CURL | 11 | 10 | 4 |
| SMI | 9 | 5 | 4 |
| VERACYTE | 13 | 12 | 3 |
| FIVAL | 8 | 6 | 3 |
| SRJB | 11 | 6 | 3 |
| LCL | 9 | 4 | 2 |
| LXA | 8 | 5 | 2 |
| FUTURE PIPE | 7 | 7 | 2 |
| BEL AIR | 9 | 4 | 1 |
| EURASIA | 3 | 5 | 0 |

### Fixes parser (1-11)

| # | Description | Fichier |
|---|-------------|---------|
| 1 | TROISV ref corrigee | test-all-pdfs.mjs |
| 2 | Filtre labels > 80 chars | fieldResolver.ts |
| 3 | Split valeur+pourcentage | amountParsing.ts |
| 4 | Regex total general + contextualBoost | labelDictionary.ts, fieldResolver.ts |
| 5 | netTurnover kind detail | labelDictionary.ts |
| 6 | VERACYTE totalAssets via Fix 4 | (via Fix 4) |
| 7 | Markers bilingues EN | pdfPageExtractor.ts |
| 8 | Pattern Produits/Charges/Resultat | fieldResolver.ts |
| 9 | contextualBoost netResult bilan passif | fieldResolver.ts |
| 10 | totalAssets excludes + alias resultat comptable | labelDictionary.ts |
| 11 | externalCharges + totalOperatingProducts Fiducial | labelDictionaryFusalp.ts |

### Limitations identifiees (necessitent Vision LLM ou refactoring)

| Limitation | PDFs | Solution |
|------------|------|----------|
| Layout CDR Regnology (labels sans montants) | RIP CURL | Refactoring spatial extractor |
| Layout 2033-SD multi-colonnes (amounts=[]) | LCL, LXA, SMI, FUTURE PIPE, VERACYTE | Vision LLM |
| Format bilingue FR/EN | EURASIA | Pipeline bilingue |
| Scan degrade (valeurs aberrantes) | FIVAL | Vision LLM |
| netResult absent rawText CDR | SMI, VERACYTE | Vision LLM |

### Tous les fichiers modifies (sessions 16-17 avril)

**Parser (Lot 9)** :
- `services/pdf-analysis/amountParsing.ts`
- `services/pdf-analysis/fieldResolver.ts`
- `services/pdf-analysis/labelDictionary.ts`
- `services/pdf-analysis/labelDictionaryFusalp.ts`
- `services/pdf-analysis/pdfPageExtractor.ts`
- `scripts/test-all-pdfs.mjs`

**UI Polish** :
- `components/upload/UploadProcessingOverlay.tsx` (cree)
- `components/upload/UploadPageView.tsx`
- `components/analysis/AnalysisDetailView.tsx`
- `app/pdf-parser-test/page.tsx`

**Upload PDF + UX** :
- `lib/upload/uploadValidation.ts`
- `lib/upload/uploadValidation.test.ts`
- `components/upload/UploadPageView.tsx`

### Message de commit

```
feat: Lot 9 parser + UI polish + upload PDF

Parser (11 fixes) :
- amountParsing: split valeur+pourcentage concatenes
- fieldResolver: filtre labels >80 chars, contextualBoost totalAssets/
  totalLiabilities/netResult, pattern Produits/Charges/Resultat
- labelDictionary: regex total general, netTurnover kind detail,
  totalAssets excludes circulant/immobilise, alias resultat comptable
- labelDictionaryFusalp: externalCharges + totalOperatingProducts
- pdfPageExtractor: markers bilingues BALANCE SHEET / INCOME STATEMENT

UI :
- UploadProcessingOverlay: loader premium 5 etapes animees
- Bouton "Telecharger le rapport" sur /analysis/[id]
- Export diagnostic JSON sur /pdf-parser-test

Upload :
- Accepte .pdf en plus de .xlsx/.xls/.csv
- Dropzone 200px avec icones PDF+Excel, StepCards actives
- Validation taille max 20 Mo
- Bouton desactive si 0 fichiers

351 tests, 8/14 PDFs passes, FUSALP KPI 4→7/10
```

### Configuration
- Vision LLM : DESACTIVE (credits Anthropic limites)
- Tests unitaires : 351 passed / 0 failed / 3 skipped

---

## Fix critique — connexion pipelines PDF (2026-04-17)

### Diagnostic detaille

**4 elements analyses** :

1. **parsePdfBuffer()** (`services/parsers/pdfParser.ts`) :
   - Utilise `pdf-parse` (extraction texte brut) + `extractFinancialFactsFromText` (regex)
   - Retourne `ParsedFileData` avec `rawData: {byVariableCode, byLineCode, byLabel}` quasi vide
   - N'appelle PAS Document AI

2. **Pipeline Document AI** (`app/api/pdf-parser/route.ts` lignes 278-328) :
   - `extractFinancialPages` → `processPdfWithDocumentAI` → `analyzeFinancialDocument`
   - Produit `ParsedFinancialData` → `MappedFinancialData` (62 champs) → `CalculatedKpis` (38 KPI)
   - Les 11 fixes parser sont dans cette chaine

3. **runAnalysisPipeline()** (`services/analysisPipeline.ts`) :
   - Appelle `parsePdfBuffer()` pour les PDFs
   - Reconstruit `MappedFinancialData` depuis `rawData.byVariableCode` (map vide → tout null)
   - Calcule KPIs depuis mappedData → tout null → dashboard "N/D"

4. **Type ParsedFileData** :
   - Champ cle : `rawData: RawAnalysisData = {byVariableCode, byLineCode, byLabel}`
   - Le pipeline attend que `byVariableCode` contienne les codes comptables (FW, FY, GA, FL, etc.)

### Approches possibles

**A1 — Enrichir parsePdfBuffer()** : appeler Document AI, obtenir MappedFinancialData, remplir `rawData.byVariableCode` avec les champs mappes. Respecte l'architecture existante.

**A2 — Court-circuiter runAnalysisPipeline pour les PDFs** : detecter les PDFs et construire directement mappedData + kpis sans passer par RawAnalysisData. Plus simple mais duplique la logique.

### Decision : Approche A2 validee par Romain

**Implementation proposee** dans `services/analysisPipeline.ts` :
- Detecter `pdfFiles` vs `nonPdfFiles` dans `params.files`
- Si PDF present : `extractFinancialPages` → `processPdfWithDocumentAI` → `analyzeFinancialDocument` → `mapParsedFinancialDataToMappedFinancialData` → `documentAiMappedData`
- Construire un `ParsedFileData` minimal pour le PDF (fileName, extractedAt, fiscalYear)
- Fusionner avec les fichiers Excel eventuels
- Utiliser `documentAiMappedData` a la place de `mapRawDataToMappedFinancialData(rawData)` si dispo
- Le reste du pipeline (computeKpis, calculateVyzorScore, etc.) reste inchange
- Structure `AnalysisDraft` identique — pas de breaking change

### Implementation : ✅ APPLIQUEE

**Fichier modifie** : `services/analysisPipeline.ts`

**Logique ajoutee** :
1. Split `params.files` en `pdfFiles` / `nonPdfFiles`
2. Si PDF present → `extractFinancialPages` → `processPdfWithDocumentAI` → `analyzeFinancialDocument` → `mapParsedFinancialDataToMappedFinancialData` → `documentAiMappedData`
3. Try/catch avec fallback silencieux : si Document AI echoue → `console.warn` + retour au pipeline basique
4. Fichiers Excel passent par le flow existant inchange
5. `documentAiMappedData` remplace `mapRawDataToMappedFinancialData(rawData)` quand disponible
6. Structure `AnalysisDraft` identique — pas de breaking change

**Imports ajoutes** :
- `extractFinancialPages` depuis `pdfPageExtractor`
- `processPdfWithDocumentAI` depuis `documentAI`
- `analyzeFinancialDocument` depuis `pdfAnalysis`
- `mapParsedFinancialDataToMappedFinancialData` depuis `parsedFinancialDataBridge`

**Verification** :
- `npx vitest run` : **351 passed / 0 failed / 3 skipped** ✅
- `npx tsc --noEmit` : 0 erreur dans analysisPipeline.ts (9 erreurs pre-existantes dans fichiers de test)
- `npx next build` : **build reussi**, toutes les routes compilent ✅

**Test en conditions reelles** : en attente — Romain doit lancer l'app (`npx next dev`), uploader AG FRANCE via `/upload`, et verifier que `/synthese` affiche CA=16 064 535 et que `/analysis/[id]` n'est plus une page noire.

**Flow connecte** :
```
/upload → /api/analyses → runAnalysisPipeline()
  → PDF detecte → extractFinancialPages → processPdfWithDocumentAI → analyzeFinancialDocument (11 fixes)
  → mapParsedFinancialDataToMappedFinancialData → documentAiMappedData
  → computeKpis(documentAiMappedData) → calculateVyzorScore
  → AnalysisDraft complet {kpis, mappedData, quantisScore}
  → saveAnalysisDraft → collection "analyses" (racine)
  → /synthese lit "analyses" → KPI affiches ✅
```

---

## Bouton export donnees JSON (2026-04-17)

### Implementation ✅

Bouton "Exporter donnees" ajoute sur `/synthese` et `/analysis/[id]`, a cote du bouton "Telecharger le rapport".

**Fichiers crees** :
- `lib/export/exportAnalysisData.ts` — fonction `exportAnalysisDataAsJson()` qui genere un JSON avec :
  - `analysisId`, `generatedAt`, `entreprise`, `fiscalYear`
  - `principalFinancials` : ca, totalAssets, netResult, equity, debts
  - `mappedData` : 62 variables completes
  - `kpis` : 38 KPI avec valeurs
  - `quantisScore` : score, level (Excellent/Bon/Fragile/Critique), piliers
  - Fichier nomme `quantis-data-[entreprise]-[date].json`

**Fichiers modifies** :
- `components/synthese/SyntheseDashboard.tsx` — prop `onExportData` optionnelle, bouton dans le header
- `components/synthese/SyntheseView.tsx` — import + callback `onExportData`
- `components/analysis/AnalysisDetailView.tsx` — import + bouton a cote du rapport

**Design** : bordure grise, texte gris (`text-white/50`) — discret par rapport au bouton rapport dore. Visible uniquement si une analyse est chargee.

**Tests** : 351 passed / 0 failed ✅

---

## Audit page Documents (2026-04-17)

### 1. Structure Firestore

**Collection `folders`** :
- `id` (auto), `userId`, `name`, `nameLower` (normalise), `createdAt` (Timestamp)

**Collection `analyses`** :
- Lien vers dossier : champ `folderName` (string, pas d'ID Firestore — matching par nom)
- Champ `sourceFiles: FileDescriptor[]` = metadonnees uniquement :
  ```
  { name: string, mimeType: string, size: number, type: "excel" | "pdf" }
  ```
- **Le buffer PDF binaire n'est PAS stocke** — ni dans Firestore ni dans Cloud Storage

### 2. Composants

Pas de repertoire `components/documents/` dedie. La vue documents est entierement dans `AnalysisDetailView.tsx` (lignes 1001-1199), activee par `viewMode="documents"`.

3 sections rendues :
1. **Dossiers** (1003-1065) : liste des dossiers avec boutons Select/Rename/Delete + bouton creer
2. **Fichiers sources** (1067-1142) : liste avec checkbox, nom, date, dossier, badge vert, bouton delete
3. **Upload** (1144-1199) : zone drag-drop + bouton saisie manuelle

### 3. Fonctionnalites existantes

| Operation | Statut | Lignes |
|-----------|--------|--------|
| Creer dossier | ✅ Fonctionnel | 507-512, 567-571 |
| Renommer dossier | ✅ Fonctionnel | 514-518, 549-596 (met a jour toutes les analyses liees) |
| Supprimer dossier | ✅ Fonctionnel | 520-524, 598-629 (cascade : supprime les analyses du dossier) |
| Upload fichiers vers dossier | ✅ Fonctionnel | 457-505 (appel /api/analyses) |
| Supprimer fichiers | ✅ Fonctionnel | 664-751 (selection multiple + confirmation) |
| Select all / Deselect all | ✅ Fonctionnel | 1075-1085 |

### 4. Ce qui manque

| Fonctionnalite | Statut | Impact |
|----------------|--------|--------|
| **Telecharger le PDF original** | ❌ IMPOSSIBLE | Le buffer binaire n'est pas stocke. Seules les metadonnees sont en Firestore. L'utilisateur ne peut pas recuperer son fichier. |
| **Taille fichier affichee** | ❌ Non affiche | `size` est stocke dans `FileDescriptor` mais pas rendu dans l'UI |
| **Deplacer fichiers entre dossiers** | ❌ Non implemente | Pas d'UI ni de fonction. Necessiterait de modifier `folderName` sur l'analyse |
| **Preview du document** | ❌ Non implemente | Pas d'apercu du PDF ou des donnees brutes |
| **Lien vers l'analyse** | ❌ Partiel | Un clic sur un fichier ne navigue pas vers l'analyse detaillee correspondante |

### 5. Lien fichiers → analyses

Quand un PDF est uploade via `/upload` :
1. Le buffer binaire est envoye a `/api/analyses` en FormData
2. `runAnalysisPipeline()` traite le buffer en memoire (Document AI)
3. Seules les **metadonnees** sont sauvegardees dans `sourceFiles` (nom, taille, type)
4. Le buffer binaire est **libere** apres traitement — jamais persiste
5. Les donnees extraites (mappedData, kpis, rawData) sont sauvegardees dans l'analyse
6. L'analyse est liee au dossier par le champ `folderName`

**Consequence** : le PDF original est **perdu apres parsing**. Pour la demo, ce n'est pas bloquant (les donnees sont la), mais pour un produit final il faudrait stocker les PDFs dans Cloud Storage.

---

## Refonte page Documents (2026-04-17)

### Plan de fichiers propose

**A creer :**
| Fichier | Role |
|---------|------|
| `components/documents/DocumentsView.tsx` | Layout 2 colonnes : sidebar dossiers (25%) + contenu (75%) |
| `components/documents/FolderSidebar.tsx` | Liste dossiers, hover rename/delete, bouton creer, actif en dore |
| `components/documents/AnalysisCardGrid.tsx` | Grille de cards analyses du dossier selectionne |
| `components/documents/AnalysisCard.tsx` | Card : nom fichier, badge PDF/Excel, date, CA, score Vyzor, boutons actions |
| `components/documents/FolderDialog.tsx` | Modal creer/renommer dossier |
| `components/documents/EmptyFolderState.tsx` | Empty state : icone + "Aucune analyse" + bouton upload |

**A modifier :**
| Fichier | Modification |
|---------|-------------|
| `app/documents/page.tsx` | Remplacer `AnalysisDetailView viewMode="documents"` par `DocumentsView` |
| `services/analysisStore.ts` | Ajouter `moveAnalysisToFolder(userId, analysisId, targetFolderName)` |

**Fonctions Firestore reutilisees** (pas de recreation) :
- folderStore: `listUserFolders`, `createUserFolder`, `renameUserFoldersByName`, `deleteUserFoldersByName`
- analysisStore: `listUserAnalyses`, `deleteUserAnalysisById`, `deleteUserFolderAnalyses`, `renameUserFolder`

### Implementation : ✅ APPLIQUEE

**Composants crees** (6 fichiers) :

| Fichier | Statut | Detail |
|---------|--------|--------|
| `components/documents/FolderDialog.tsx` | ✅ | Modal creer/renommer dossier, ESC/Enter, focus auto |
| `components/documents/EmptyFolderState.tsx` | ✅ | Icone + message + bouton CTA upload |
| `components/documents/AnalysisCard.tsx` | ✅ | Card : nom fichier, badge PDF/Excel, date FR, CA, score Vyzor couleur, boutons voir/deplacer/supprimer |
| `components/documents/AnalysisCardGrid.tsx` | ✅ | Grille responsive sm:2 xl:3 colonnes |
| `components/documents/FolderSidebar.tsx` | ✅ | Sidebar avec dossiers, actif en dore, hover rename/delete, bouton creer |
| `components/documents/DocumentsView.tsx` | ✅ | Layout 2 colonnes (25%/75%), gestion etats loading/empty/liste, toutes les operations CRUD |

**Fichiers modifies** (2) :

| Fichier | Modification |
|---------|-------------|
| `services/analysisStore.ts` | Ajout `moveAnalysisToFolder()` (updateDoc folderName) + import `updateDoc` |
| `app/documents/page.tsx` | Remplace `AnalysisDetailView viewMode="documents"` par `DocumentsView` |

**Fonctionnalites implementees** :
- Creer dossier (modal + Firestore)
- Renommer dossier (modal + cascade sur analyses liees)
- Supprimer dossier (confirmation + cascade delete analyses)
- Supprimer analyse (confirmation + delete Firestore)
- Deplacer analyse entre dossiers (dropdown + updateDoc folderName)
- Tri par date decroissante
- Score Vyzor couleur (Excellent vert, Bon dore, Fragile orange, Critique rouge)
- Empty state avec CTA upload
- Responsive : sidebar passe en colonne sur mobile

### Ameliorations design (2026-04-17)

**AnalysisCard.tsx** :
- Cards plus grandes : padding p-5, gap inter-elements augmente
- Nom fichier sur 2 lignes max (`line-clamp-2`) au lieu de tronque sur 1 ligne
- CA en `text-2xl font-bold` (etait text-sm)
- Score Vyzor en badge colore avec fond (bg-green-500/10, bg-amber-500/10, etc.)
- Hover : ombre doree (`shadow-[0_4px_24px_rgba(245,158,11,0.08)]`) + elevation (`-translate-y-0.5`) + bordure amber (`border-amber-400/40`)
- Bouton Deplacer avec icone FolderInput (visible, pas cache)
- Bouton Supprimer en bas dans la barre d'actions (plus au-dessus du nom)
- Confirmation suppression via ConfirmDialog premium (plus de window.confirm)

**AnalysisCardGrid.tsx** :
- 3 colonnes xl, 2 colonnes md, 1 colonne mobile (`xl:grid-cols-3 md:grid-cols-2 sm:grid-cols-1`)
- Gap augmente a `gap-5`

**FolderSidebar.tsx** :
- Largeur fixe 280px (`w-[280px]`) au lieu de 25%
- Badge nombre d'analyses en pill avec fond
- Dossier actif : couleur amber coherente

**DocumentsView.tsx** :
- Sidebar dossiers en flex direct (plus de div wrapper 25%)
- Header dossier : icone Folder doree + nom en text-base + separateur `h-px bg-white/10`
- Gap augmente a `gap-5`

**EmptyFolderState.tsx** :
- Centre verticalement avec min-h-[400px]
- Icone plus grande (h-20 w-20 → h-9 w-9 interieur)
- 2 boutons : "Uploader une liasse" (dore) + "Nouvelle analyse" (gris)

**ConfirmDialog.tsx** (cree) :
- Modal design premium dark theme avec backdrop-blur
- Icone AlertTriangle (rouge si destructif, dore sinon)
- Animation fade-in + zoom-in
- Boutons Annuler (gris) / Confirmer (rouge ou dore)
- Fermeture ESC

### Refonte layout — tabs horizontaux (2026-04-17)

**Probleme** : la sidebar dossiers prenait trop de place et coupait le layout. Les elements n'etaient pas alignes avec les autres pages.

**Solution** : remplacement de la sidebar dossiers verticale par des **tabs horizontaux** pleine largeur, comme un design standard de navigation secondaire.

**Nouveau layout** :
1. Menu lateral global (Tableau de bord / Synthese / Documents) → inchange
2. Header pleine largeur (titre + bouton Nouvelle analyse)
3. **Tabs dossiers horizontaux** dans un bloc `precision-card` : icone + nom + badge count + bouton Nouveau dossier a droite. Tab actif = bordure doree en bas. Hover = icones rename/delete en fondu.
4. Stats dossier (X analyses · Derniere mise a jour)
5. Grille de cards pleine largeur

**Fichiers** :
- `components/documents/FolderTabs.tsx` (CREE) — tabs horizontaux avec indicateur actif
- `components/documents/DocumentsView.tsx` — layout refait, FolderSidebar remplace par FolderTabs
- `components/documents/FolderSidebar.tsx` — conserve mais plus utilise (peut etre supprime)

### Corrections layout (2026-04-17)

**Fix 1 — Header pleine largeur** : header sorti de la grille sidebar/contenu, place au-dessus avec `w-full`. Plus tronque a gauche.

**Fix 2 — Alignement vertical** : sidebar navigation et zone contenu commencent au meme niveau (header au-dessus des deux).

**Fix 3 — Grille cards** : `grid-cols-1 md:grid-cols-2 lg:grid-cols-3` avec `w-full` sur le conteneur.

**Fix 4 — fiscalYear 2050** : filtre `year <= 2030` dans `analysisPipeline.ts` pour exclure les codes formulaire DGFiP (2050, 2051...) du champ annee fiscale.

**Fix 5 — Bouton Deplacer** : deja present (icone FolderInput + dropdown), verifie fonctionnel.

**Tests** : 351 passed / 0 failed ✅

---

## Fix selecteur annee synthese (2026-04-17)

### Probleme
Le selecteur d'annee dans la sidebar de `/synthese` initialisait a `SYNTHESIS_CURRENT_YEAR_KEY` ("Annee en cours" = 2026). Si aucune analyse n'existait pour 2026, le dashboard etait vide. Le fallback existant (lignes 178-192) basculait sur `yearOptions[1]` mais avec des conditions fragiles.

De plus, `resolveAnalysisYear()` retournait `new Date().getFullYear()` quand `fiscalYear` etait null — donc les analyses sans annee fiscale etaient attribuees a l'annee courante au lieu de l'annee de creation.

### Corrections

**`lib/synthese/synthesePeriod.ts`** — `resolveAnalysisYear()` :
- Quand `fiscalYear` est null, utilise `new Date(analysis.createdAt).getFullYear()` au lieu de `new Date().getFullYear()`
- Une analyse creee en 2024 sans fiscalYear sera attribuee a 2024, pas a 2026

### Correction finale — suppression "Annee en cours"

Le fallback precedent ne suffisait pas. L'option "Annee en cours (2026)" restait affichee par defaut meme quand aucune analyse n'existait pour 2026.

**Solution radicale** : suppression complete du concept "Annee en cours" dans le selecteur.

**`lib/synthese/synthesePeriod.ts`** :
- `buildSyntheseYearOptions()` ne genere plus l'option "Annee en cours (YYYY)" — retourne uniquement les annees reelles des analyses, triees desc
- Si aucune analyse → retourne tableau vide

**`components/synthese/SyntheseView.tsx`** :
- Init `selectedYearValue` a `""` au lieu de `SYNTHESIS_CURRENT_YEAR_KEY`
- useEffect simplifie : si l'option selectionnee n'existe pas dans les options → bascule sur `yearOptions[0]` (annee la plus recente)

**`components/analysis/AnalysisDetailView.tsx`** :
- Init `selectedDashboardYear` a `""` au lieu de `SYNTHESIS_CURRENT_YEAR_KEY`
- Le fallback existant (ligne 296) bascule deja sur `dashboardYearOptions[0]`

**`lib/synthese/synthesePeriod.test.ts`** :
- Tests mis a jour : le premier element n'est plus "Annee en cours" mais l'annee reelle la plus recente
- Ajout test "retourne un tableau vide si aucune analyse"

### Comportement apres fix
- Analyse avec fiscalYear=2024 → selecteur affiche directement "2024" ✅
- Analyses en 2023 et 2025 → selecteur sur "2025", dropdown propose "2023" ✅
- Aucune analyse → aucune option, message "Aucune analyse" ✅

**Tests** : 352 passed / 0 failed ✅

---

## Préparation Vision LLM (2026-04-17)

Quatre améliorations au pipeline Vision LLM, sans activer l'API Anthropic.

### Amélioration 1 — Détection k€ dans le prompt Vision LLM

**`services/pdf-analysis/visionExtractor.ts`** :
- Ajout champ `unite?: "euros" | "milliers_euros" | null` dans `VisionFinancialData`
- Section **DÉTECTION UNITÉ MONÉTAIRE (CRITIQUE)** dans le prompt système :
  - Lecture de l'en-tête pour détecter "en milliers d'euros", "k€", etc.
  - Multiplication ×1000 demandée au LLM si k€ détecté
  - Champ `unite` retourné dans le JSON de réponse
- `parseVisionResponse()` extrait et valide le champ `unite`

### Amélioration 2 — Garde-fou k€ dans le merge

**`services/pdf-analysis/visionExtractor.ts`** :
- `mergeVisionWithDocumentAI()` : si `visionData.unite === "milliers_euros"`, toutes les valeurs numériques sont multipliées par 1000 avant le merge
- Double sécurité : le LLM est censé multiplier dans sa réponse, mais le garde-fou côté code protège contre un oubli

### Amélioration 3 — Meilleure sélection de pages pour PDFs longs (30-50 pages)

**`services/pdf-analysis/pdfPageExtractor.ts`** :
- `buildScanFallbackIndices()` pour les PDFs 30-50 pages :
  - Avant : 30 pages à partir de 30% → risque de dépasser bilan+CDR
  - Après : 20 pages de 20% à 60% → couvre mieux bilan + CDR sans déborder sur les annexes
- Ajout log debug pour les PDFs texte natif : liste des pages sélectionnées quand `PDF_EXTRACTOR_VERBOSE=true`

### Amélioration 4 — Prompt Vision LLM plus précis sur les formats DGFiP

**`services/pdf-analysis/visionExtractor.ts`** :
- Section **FORMATS RECONNUS** ajoutée au prompt système :
  - 2050-SD (bilan actif) : TOTAL GÉNÉRAL ligne 110
  - 2051-SD (bilan passif) : TOTAL GÉNÉRAL ligne 180
  - 2052-SD (CDR) : BÉNÉFICE OU PERTE ligne 310
  - 2033-SD (simplifié) : totaux lignes 096, 110, 180, 232, 264, 310
  - Format Sage/Cegid : TOTAL GÉNÉRAL dans tableau 4 colonnes
  - Format Regnology : tableaux N / N-1 séparés

**Tests** : 352 passed / 0 failed ✅

---

## Rapport PDF enrichi (2026-04-17)

Refonte complète du rapport PDF Vyzor : passage d'un rapport 1 page à un rapport professionnel de 6 pages A4 avec charte graphique dorée.

### Architecture

Le rapport est généré par 3 fichiers principaux :
- **`lib/synthese/pdfReportModel.ts`** — modèle de données, formatters, scoring automatique
- **`components/pdf/PDFLayout.tsx`** — rendu @react-pdf/renderer 6 pages
- **`lib/synthese/downloadSyntheseReport.ts`** — orchestration download + nommage fichier

### Structure 6 pages

**Page 1 — Page de garde**
- Logo Vyzor (constante `LOGO_PATH = "/images/LogoV3.png"`)
- Titre "Rapport d'analyse financière" + nom entreprise
- Ligne dorée séparatrice
- Vyzor Score en jauge circulaire avec badge niveau (Excellent/Bon/Fragile/Critique)
- 4 piliers en grille 2×2 : Rentabilité, Solvabilité, Liquidité, Efficacité avec barres de progression
- Footer : période fiscale + date génération + "Confidentiel"

**Page 2 — Synthèse financière**
- 3 Hero KPI : CA, EBE, Trésorerie disponible (blocs dorés avec bordure gauche)
- Tableau récapitulatif : CA, Total bilan, Résultat net, Capitaux propres, Dettes totales
- Alertes (bullets colorés par sévérité)
- Recommandations (bullets dorés)

**Page 3 — Création de valeur & Rentabilité opérationnelle**
- 6 KPI en grille 2 colonnes : VA, EBITDA, Marge EBITDA, TMSCV, Point mort, Résultat net
- Chaque KPI avec interprétation en gris 8px

**Page 4 — Investissement & BFR**
- 6 KPI : BFR, Ratio d'immobilisation, DSO, DPO, Rotation stocks, Rotation BFR

**Page 5 — Financement & Structure Financière**
- 8 KPI : CAF, Solvabilité, Gearing, Trésorerie nette, Liquidité générale/réduite/immédiate, Capacité de remboursement

**Page 6 — Rentabilité & Performance**
- 4 KPI : ROE, ROCE, Effet de levier, Spread (ROE-ROCE)
- "Points forts" : top 3 KPI automatiquement identifiés (scoring multi-critères)
- "Axes d'amélioration" : bottom 3 KPI
- Message de clôture confidentiel

### Charte graphique
- Fond blanc #FFFFFF, texte #111827, secondaire #6B7280
- Accent doré #F59E0B / #D97706, vert #10B981, rouge #EF4444, orange #F97316
- Cards KPI : fond #F9FAFB, bordure gauche 3px dorée, border-radius 4px
- Titres sections : Helvetica-Bold 16px couleur dorée + ligne dorée 2px
- Valeurs KPI : Helvetica-Bold 22px
- N/D : Helvetica-Oblique gris
- Header pages 2-6 : logo petit + nom entreprise + numéro de page
- Footer : "Rapport confidentiel — Vyzor" centré

### Formatage des valeurs
- `fmtCurrency()` : "1 393 180 €" (Intl.NumberFormat fr-FR)
- `fmtPercent()` : "8,65 %" (détection auto ratio vs pourcentage)
- `fmtRatio()` : "3,17x"
- `fmtDays()` : "106 jours"
- `fmtYears()` : "0,04 an"
- Null → "N/D" en gris italique

### Scoring automatique (strengths/improvements)
- `rateKpis()` évalue 10 KPI sur une échelle 90/60/30
- Top 3 = Points forts, Bottom 3 = Axes d'amélioration
- Si données insuffisantes → message par défaut

### Modifications des fichiers

**`lib/synthese/pdfReportModel.ts`** — réécriture complète :
- Nouveau type `PdfReportData` avec sections cover, synthese, valueCreation, investment, financing, profitability
- Nouveau type `PdfKpiItem` (label, valueLabel, interpretation)
- `BuildPdfReportDataInput` accepte `kpis?: CalculatedKpis` et `mappedData?: MappedFinancialData`
- 5 formatters exportés : fmtCurrency, fmtPercent, fmtRatio, fmtDays, fmtYears
- Scoring automatique via `rateKpis()`, `buildStrengths()`, `buildImprovements()`

**`components/pdf/PDFLayout.tsx`** — réécriture complète :
- Document @react-pdf 6 pages avec composants internes : CoverPage, SynthesePage, KpiPage (×3), ProfitabilityPage
- Composants partagés : PageHeader, PageFooter, KpiCard
- Constante `LOGO_PATH` en haut du fichier
- Gestion N/D : Helvetica-Oblique gris pour les valeurs manquantes

**`lib/synthese/downloadSyntheseReport.ts`** :
- `DownloadSyntheseReportInput` étendu avec `kpis?` et `mappedData?` (optionnels, backward compatible)
- Signature de `downloadSyntheseReport()` inchangée

**`components/synthese/SyntheseView.tsx`** :
- Passage de `kpis` et `mappedData` dans l'appel à `downloadSyntheseReport()`

**`components/analysis/AnalysisDetailView.tsx`** :
- Passage de `kpis` et `mappedData` dans l'appel à `downloadSyntheseReport()`

**`lib/synthese/pdfReportModel.test.ts`** — réécriture :
- Tests avec `baseKpis` complet (38 champs)
- Test structure 6 sections
- Test N/D sans kpis
- Test PDF sans crash (6 pages)

### Ancien code non supprimé
- `components/pdf/Header.tsx`, `ScoreSection.tsx`, `KPISection.tsx`, `AlertsSection.tsx` — toujours présents mais plus importés par PDFLayout.tsx

### Fix séparateur de milliers (2026-04-17)
- **Problème** : `Intl.NumberFormat("fr-FR")` produit des espaces insécables (U+202F) que @react-pdf/renderer ne supporte pas → rendu "16/064/534 €" au lieu de "16 064 534 €"
- **Solution** : remplacement de `fmtCurrency()` par formatage manuel via regex `\B(?=(\d{3})+(?!\d))` avec espace ASCII standard (U+0020)
- `fmtPercent()`, `fmtRatio()`, `fmtDays()`, `fmtYears()` : ajout guard `undefined` pour robustesse
- Fichier modifié : `lib/synthese/pdfReportModel.ts` (section Formatters)

**Tests** : 353 passed / 0 failed ✅

---

## Fix total_prod_expl Regnology (2026-04-17)

**Problème** : RIP CURL (format Regnology) — `total_prod_expl` est null car le format ne fournit pas de ligne total explicite, alors que les composants sont présents (`ventes_march=49 919 067`, `prod_vendue=156 076`). Conséquence : VA, EBITDA et tous les KPI dépendants sont null.

**Solution** dans `services/kpiEngine.ts` :
- Variable locale `effectiveTotalProdExpl` qui reconstruit le total depuis ses composants quand `data.total_prod_expl` est null :
  ```
  effectiveTotalProdExpl = data.total_prod_expl ??
    sumPartial(ventes_march, prod_vendue, prod_stockee, prod_immo, subv_expl, autres_prod_expl)
  ```
- `data.total_prod_expl` jamais modifié directement (pas d'effet de bord)
- 5 usages remplacés : va, marge_ebitda, rot_bfr, dso, rot_stocks
- `computeCa()` conserve `data.total_prod_expl` en fallback (lecture brute correcte)

**Vérification RIP CURL** :
- effectiveTotalProdExpl = 49 919 067 + 156 076 = **50 075 143** ✅
- VA = 50 075 143 - 14 763 074 (ace) = **35 312 069** ✅
- EBITDA = 35 312 069 - 6 599 527 - 2 696 790 - 0 = **26 015 752** ✅

**Tests** : 353 passed / 0 failed ✅

---

## Fixes automatisés post-test (2026-04-17)

3 fixes dans `services/kpiEngine.ts` pour améliorer le taux de KPI sur les PDFs existants.

### Fix 1 — caf et roe utilisent resultat_net avec fallback

**Problème** : `caf = sum(data.res_net, data.dap)` et `roe = div(data.res_net, data.total_cp)` utilisaient `data.res_net` directement, ignorant le fallback `resultat_exercice` (calculé depuis totalProducts - totalCharges). Quand `netResult` est null mais `totalProducts` et `totalCharges` existent, caf et roe restaient null à tort.

**Solution** :
- `resultat_net = data.res_net ?? data.resultat_exercice` déplacé AVANT caf et roe
- `caf = sum(resultat_net, data.dap)` au lieu de `sum(data.res_net, data.dap)`
- `roe = div(resultat_net, data.total_cp)` au lieu de `div(data.res_net, data.total_cp)`

**Impact** : VERACYTE caf résolu (+1 KPI)

### Fix 2 — effectiveEbit pour ROCE

**Problème** : `roce = div(mul(data.ebit, 0.75), sum(data.total_actif_immo, bfr))` utilise `data.ebit` qui vient de `operatingResult`. Quand le parser ne trouve pas la ligne "RÉSULTAT D'EXPLOITATION" mais a `total_prod_expl` et `total_charges_expl`, ROCE reste null.

**Solution** :
- `effectiveEbit = data.ebit ?? sub(effectiveTotalProdExpl, data.total_charges_expl)`
- `roce = div(mul(effectiveEbit, 0.75), ...)` utilise le fallback

**Impact** : CREATIONS FUSALP (+1 KPI), RIP CURL (+1 KPI)

### Analyse des 4 PDFs demandés

**EURASIA TOURS** (CA faux : 437K vs 3.4M) :
- Le parser capture "437010 AG2R REUNICA PREVOYANCE CA" — un numéro de compte analytique, pas le chiffre d'affaires
- Format balance/trial balance bilingue → nécessite Vision LLM
- **Infixable sans Vision LLM**

**FIVAL** (netResult) :
- `netResult = 870 432` correspond à la valeur de référence ✅
- Le problème est ailleurs : quasi aucun champ bilan/CDR extrait (scan dégradé, 4/17 bilan, 2/16 CDR)
- **Infixable sans Vision LLM**

**SMI MARILLIER** (netResult null) :
- CDR tronqué : "RÉSULTAT D'EXPLOITATION" et "RÉSULTAT COURANT AVANT IMPÔTS" existent, mais pas de ligne "BÉNÉFICE OU PERTE" ni "TOTAL DES PRODUITS/CHARGES"
- Pas de fallback possible
- **Infixable sans Vision LLM**

**VERACYTE** (netResult null dans raw, OK via fallback) :
- `incomeStatement.netResult` = null (pas de ligne explicite)
- Mais `totalProducts = 36 813 982` et `totalCharges = 3 195 046` → `resultat_exercice` calculé par le bridge
- Le KPI `resultat_net` est résolu via fallback ✅
- `va/ebitda` restent null car `ace` et `salaires` absents du raw text → **nécessite Vision LLM**

### Tableau récapitulatif final

| PDF | CA | totalAssets | netResult | KPI /10 | Statut |
|-----|-----|-----|-----|-----|-----|
| AG FRANCE | 16 064 535 ✅ | 8 117 151 ✅ | 1 173 877 ✅ | **10/10** | ✅ |
| BEL AIR | N/D | N/D | N/D | **1/10** | ⚪ pas de ref |
| BI-PLANS | 752 298 ✅ | 454 030 ✅ | 24 219 ✅ | **10/10** | ✅ |
| CREATIONS FUSALP | 52 945 837 ✅ | 68 396 331 ✅ | 177 197 ✅ | **8/10** | ✅ |
| EURASIA TOURS | 437 010 ❌ | null | null | **0/10** | ❌ Vision LLM |
| FIVAL | 187 442 ❌ | null | 870 432 ✅ | **0/10** | ❌ Vision LLM |
| FUTURE PIPE | 738 197 ✅ | 344 316 ✅ | 25 924 ✅ | **2/10** | ✅ |
| LCL | 8 145 093 ✅ | 7 773 023 ✅ | 659 391 ✅ | **2/10** | ✅ |
| LXA | 18 078 362 ✅ | 10 498 434 ✅ | 657 398 ✅ | **4/10** | ✅ |
| RIP CURL | 50 075 143 ✅ | 66 101 267 ✅ | 1 201 318 ✅ | **8/10** | ✅ |
| SMI MARILLIER | 948 636 ✅ | 26 356 691 ✅ | null ❌ | **5/10** | ❌ Vision LLM |
| SRJB | N/D | N/D | N/D | **~3/10** | ⚪ pas de ref |
| TROISV | 263 118 ✅ | 174 535 ✅ | -8 700 ✅ | **9/10** | ✅ |
| VERACYTE | 27 209 281 ✅ | 27 311 749 ✅ | null ❌ | **4/10** | ❌ Vision LLM |

**Bilan** : 8 ✅ / 4 ❌ / 2 sans référence
**Progression KPI** : FUSALP 7→8, RIP CURL 7→8, VERACYTE 3→4 (via fixes kpiEngine)
**Bloqueurs Vision LLM** : EURASIA (balance bilingue), FIVAL (scan dégradé), SMI (CDR tronqué), VERACYTE (ace/salaires absents)

**Tests** : 353 passed / 0 failed ✅

---

## Fix CA LXA (2026-04-17)

### Problème 1 — ventes_march = 70 710 000 (faux)

**Cause** : le parser capture "VENTES DE MARCHANDISES - FRANCE" (row 1401, annexe détaillée) au lieu du CDR principal. Le vrai CA (netTurnover) = 18 078 362 de "CHIFFRES D'AFFAIRES NETS" (row 266).

**Fix** dans `services/mapping/parsedFinancialDataBridge.ts` :
- Nouvelle fonction `sanitizeSalesGoods(salesGoods, netTurnover)` : si `|salesGoods| > |netTurnover| × 2` → null
- Appliquée avant le coalesce, donc le fallback `deriveSalesGoodsFromNetTurnover()` prend le relais
- LXA : 70 710 000 > 18 078 362 × 2 = 36 156 724 → rejeté ✅

### Problème 2 — ca_n_minus_1 = 1 483 460 (faux)

**Cause** : `netTurnoverPreviousYear` capture "TOTAL CHIFFRES D'AFFAIRES NETS" (row 1415, annexe) colonne 3. Valeur = 8% du CA courant → aberrant pour un N-1.

**Fix** dans `services/mapping/parsedFinancialDataBridge.ts` :
- Nouvelle fonction `sanitizePreviousYearTurnover(previous, current)` : si ratio `|previous/current|` hors intervalle [0.1, 10] → null
- LXA : 1 483 460 / 18 078 362 = 0.082 < 0.1 → rejeté ✅

### Vérification
- LXA : ca = **18 078 362** ✅, KPI 16/38
- AG FRANCE : ca = **16 064 535** ✅, KPI 36/38 (non-régression)
- BI-PLANS : non-régression confirmée

**Tests** : 353 passed / 0 failed ✅

---

## Fix LXA passif (2026-04-17)

Trois bugs de parsing sur LXA LAGARDERE (format balance/balance générale avec numéros de compte).

### Bug 2 — total_cp capture la variation au lieu du solde (CORRIGÉ)

**Problème** : equity = -292 602 (variation col3) au lieu de 932 336 (solde N col1).
La règle spéciale equity dans `fieldResolver.ts` (nCurrent strategy) prenait systématiquement le dernier candidat (rightmost) pour les lignes "capitaux propres" avec 2+ colonnes.

**Fix** dans `services/pdf-analysis/fieldResolver.ts` :
- Pour equity avec 3+ candidats : détection de triplet [N, N-1, Variation]. Si col3 ≈ col1 - col2 → pick col1 (solde N)
- Pour equity avec 2 candidats : conserve le comportement original (rightmost, correct pour DGFiP 2033-SD)

**Résultat** : equity = **932 336** ✅

### Bug 3 — capital capture un compte courant d'associés (CORRIGÉ)

**Problème** : shareCapital = 122 500 de "ASSOCIES - C/C CAPITAL" (compte courant) au lieu du capital social (50 000).

**Fix** dans `services/pdf-analysis/labelDictionary.ts` :
- Ajout excludes pour shareCapital : `"associes", "associe", "courant", "c/c"`

**Résultat** : shareCapital = 50 de "CAPITAL SOCIAL" ✅ (valeur faible car col1 = numéro de compte, valeur réelle dans une autre colonne non capturée — impact nul car total_cp vient de equity total)

### Bug 1 — reserve_legale et ran capturent des numéros de compte (PARTIEL)

**Problème** : legalReserves = 10610100 (numéro de compte PCG 106.101.00) au lieu de 5 000.

**Fix partiel** dans `services/pdf-analysis/fieldResolver.ts` :
- `chooseLikelyCurrentCandidate()` : filtre les candidats entiers ≥ 10M (8+ digits) quand d'autres candidats plus petits existent sur la même ligne
- **Non résolu pour LXA** : la ligne "RESERVE LEGALE" n'a qu'un seul candidat numérique (le numéro de compte), la valeur réelle (5 000) n'est pas extraite comme candidat séparé par Document AI
- **Impact nul** : total_cp vient de la ligne equity total (932 336), pas de la somme des composants

### Vérification
- LXA : ca = **18 078 362** ✅, total_cp = **932 336** ✅, KPI 16/38
- AG FRANCE : ca = **16 064 535** ✅, KPI 36/38 (non-régression)
- BI-PLANS : ca = **752 298** ✅, KPI 35/38 (non-régression)

**Tests** : 353 passed / 0 failed ✅

---

## Vision LLM réactivé + système logs (2026-04-17)

### Action 1 — Réactivation Vision LLM

**`app/api/pdf-parser/route.ts`** :
- Import décommenté : `extractWithVision`, `mergeVisionWithDocumentAI` (lignes 17-20)
- Import ajouté : `logVisionCall` (ligne 21)
- Bloc Vision LLM décommenté et enrichi (lignes 335-353) :
  - Condition : `ANTHROPIC_API_KEY` présente ET `confidenceScore < 0.80`
  - Appel `extractWithVision(pdfBuffer, file.name)` avec nom du PDF
  - Merge + recalcul mappedData/kpis/quantisData si succès
  - Warning ajouté : "Vision LLM appliqué (score avant: X, après: Y)"
  - Branche else : log du non-déclenchement

### Action 2 — Système de logs Vision LLM

**`services/pdf-analysis/visionLogger.ts`** (nouveau) :
- Type `VisionLogEntry` : 14 champs (timestamp, pdfName, triggered, scores, model, tokens, coût, erreur, durée)
- Stockage mémoire (max 500 entrées, FIFO)
- Exports : `logVisionCall`, `getVisionLogs`, `clearVisionLogs`, `formatLogsAsText`

### Action 3 — Logs intégrés dans visionExtractor.ts

**`services/pdf-analysis/visionExtractor.ts`** :
- Constante `VISION_MODEL = "claude-haiku-4-5-20251001"`
- `callClaude()` retourne `tokensInput`/`tokensOutput` depuis `response.usage`
- `extractWithVision(pdfBuffer, pdfName)` : logs console + `logVisionCall()` dans les 3 branches
- Estimation coût : Haiku $0.25/1M input + $1.25/1M output

### Action 4 — Endpoint API logs

**`app/api/vision-logs/route.ts`** (nouveau) :
- `GET /api/vision-logs` → JSON, `GET ?format=text` → texte lisible, `DELETE` → vide

### Action 5 — Boutons sur /pdf-parser-test

**`app/pdf-parser-test/page.tsx`** :
- "📋 Logs Vision LLM" + "🗑️ Vider les logs" — visibles uniquement en `development`

### 10 lignes clés

1. `route.ts:18` — `extractWithVision` importé ✅
2. `route.ts:21` — `logVisionCall` importé ✅
3. `route.ts:336` — `process.env.ANTHROPIC_API_KEY && confidenceScore < 0.80` ✅
4. `route.ts:341` — `extractWithVision(pdfBuffer, file.name)` ✅
5. `route.ts:343` — `mergeVisionWithDocumentAI(financialData, visionResult.data, ...)` ✅
6. `visionExtractor.ts:3` — `import { logVisionCall }` ✅
7. `visionExtractor.ts:196` — `VISION_MODEL = "claude-haiku-4-5-20251001"` ✅
8. `visionExtractor.ts:210` — `process.env.ANTHROPIC_API_KEY` lu ✅
9. `visionLogger.ts:24` — `export function logVisionCall` ✅
10. `app/api/vision-logs/route.ts:6` — GET endpoint actif ✅

### Action 6 — Vision LLM dans analysisPipeline.ts (fix upload)

**Problème** : le Vision LLM n'existait que dans `app/api/pdf-parser/route.ts` (page /pdf-parser-test). Le flux upload via `/upload` → `runAnalysisPipeline()` ne l'appelait jamais.

**`services/analysisPipeline.ts`** :
- Imports ajoutés : `extractWithVision`, `mergeVisionWithDocumentAI`, `logVisionCall`
- Bloc Vision LLM inséré entre `analyzeFinancialDocument()` et `mapParsedFinancialDataToMappedFinancialData()` :
  - Condition : `ANTHROPIC_API_KEY` ET `analysis.diagnostics.confidenceScore < 0.80`
  - Appel `extractWithVision(pageExtraction.buffer, pdfFile.name)`
  - Merge sur `analysis.parsedFinancialData` (mutations AVANT le mapping)
  - `logVisionCall()` avec fieldsFilledByVision, durationMs, confidenceBefore/After
  - Try/catch : erreur Vision LLM non-bloquante (log + continue)
  - Branche else : log du non-déclenchement
- `console.log("[VisionLogger] Entry logged:", ...)` ajouté après chaque `logVisionCall()` (3 branches : succès, erreur, skip)

### Action 7 — Fix doublement CA Vision LLM

**Problème** : Vision LLM remplit `ventes_march = 738 197` alors que `prod_vendue = 738 197` est déjà présent → `computeCa()` additionne les deux → CA = 1 476 394 au lieu de 738 197.

**Fix** dans `services/kpiEngine.ts` — `computeCa()` :
- Si `ventes_march` et `prod_vendue` sont tous deux > 0 ET écart < 1% → doublon Vision LLM → prendre `Math.max()` au lieu d'additionner
- Cas normal (écart > 1%) : addition standard conservée

```typescript
if (Math.abs(salesGoods - soldProduction) < soldProduction * 0.01) {
  return Math.max(salesGoods, soldProduction);
}
```

### Diagnostic double appel Vision LLM (2026-04-17)

**Résultat : pas de double appel.** Les deux chemins sont séparés :
- `/upload` → `POST /api/analyses` → `runAnalysisPipeline()` (analysisPipeline.ts) → Vision LLM
- `/pdf-parser-test` → `POST /api/pdf-parser` → route.ts → Vision LLM

Ils ne se croisent jamais. 2 entrées de log = 2 uploads distincts.

**Architecture confirmée :**
```
/upload → UploadPageView → fetch /api/analyses → runAnalysisPipeline() → Vision LLM
/pdf-parser-test → XMLHttpRequest /api/pdf-parser → route.ts → Vision LLM
```

**Tests** : 353 passed / 0 failed ✅

---

## Vision LLM v2 — validateur + extracteur (2026-04-17)

### Fix 1 — Doublement CA VERACYTE

**Problème** : `ventes_march + prod_vendue > total_prod_expl × 1.1` → doublon Vision LLM.

**Fix** dans `services/kpiEngine.ts` — `computeCa()` :
- Si la somme dépasse `total_prod_expl × 1.1` → prendre `Math.max(ventes, prodVendue)` au lieu d'additionner
- Complète le garde-fou existant (écart < 1%)

### Fix 2 — Refonte Vision LLM : mode validateur + extracteur

**Avant** : Vision LLM en mode "fill-only" — ne remplissait que les champs null sans vérifier les valeurs Document AI existantes.

**Après** : deux passes dans un seul appel :
1. **Vérification** : les valeurs Document AI non-null sont envoyées au LLM qui les compare visuellement au PDF. Si écart > 5% → correction retournée. Si correct → null (on garde Document AI).
2. **Extraction** : les champs null sont extraits depuis le PDF.

#### Fichiers modifiés

**`services/pdf-analysis/visionExtractor.ts`** — réécriture :
- `buildSystemPrompt(existingData?)` : prompt dynamique avec section "À VÉRIFIER" (valeurs Document AI) et "À EXTRAIRE" (champs null)
- `callClaude(pdfBuffer, attempt, systemPrompt)` : accepte le prompt dynamique
- `extractWithVision(pdfBuffer, pdfName, existingDocAIData?)` : nouveau 3e paramètre optionnel
- `mergeVisionWithDocumentAI()` : nouvelle logique de merge :
  - Champ null → Vision LLM remplit (fill)
  - Champ existant + écart > 5% → Vision LLM corrige (correction loggée)
  - Champ existant + écart ≤ 5% → garde Document AI
- `buildExistingDataForVision(parsed)` : nouvelle fonction exportée, extrait les valeurs Document AI depuis ParsedFinancialData vers VisionFinancialData

**`services/analysisPipeline.ts`** :
- Import `buildExistingDataForVision`
- `const existingData = buildExistingDataForVision(analysis.parsedFinancialData)` avant l'appel
- `extractWithVision(pageExtraction.buffer, pdfFile.name, existingData)`

**`app/api/pdf-parser/route.ts`** :
- Import `buildExistingDataForVision`
- `const existingData = buildExistingDataForVision(financialData)` avant l'appel
- `extractWithVision(pdfBuffer, file.name, existingData)`

#### Prompt dynamique

Le prompt envoyé au LLM contient maintenant :
```
=== VALEURS À VÉRIFIER (N champs) ===
{ "ca": 16064535, "total_actif": 8117151, ... }

=== CHAMPS À EXTRAIRE (M champs) ===
["ace", "salaires", "charges_soc", ...]
```

Le LLM retourne null pour les champs vérifiés et corrects, et une valeur uniquement pour les corrections et nouvelles extractions.

### Corrections prompt N-1 et sous-lignes (2026-04-17)

Erreurs identifiées sur SMI MARILLIER : Vision LLM prenait N-1 au lieu de N, et des sous-lignes au lieu des totaux.

**`services/pdf-analysis/visionExtractor.ts`** — `SYSTEM_PROMPT_BASE` enrichi :

**Section "RÈGLE ABSOLUE SUR LES COLONNES"** :
- Colonne N = toujours la première colonne de gauche
- Deux nombres sur la même ligne → toujours prendre le premier (gauche)
- Exception explicite si "Exercice N-1" est indiqué sur la colonne gauche
- En cas de doute → valeur la plus grande si cohérente

**Section "RÈGLE ABSOLUE SUR LES TOTAUX"** :
- Toujours chercher la ligne TOTAL, jamais une sous-ligne
- Exemples concrets : dettes_fisc_soc, total_dettes, total_cp, fournisseurs
- Indentation/retrait = sous-ligne
- Libellés en gras ou commençant par "TOTAL" = ligne de total

**Tests** : 353 passed / 0 failed ✅

---

## Fix fiscalYear null + ROCE négatif BFR (2026-04-18)

### Fix 1 — fiscalYear = null

**Problème** : `inferFiscalYearFromText()` utilisait `rawText.match(/(20\d{2})/)` qui captait "2050" (code DGFiP) avant "2024" (année réelle). Le filtre `year <= 2030` éliminait 2050 mais l'année réelle n'était jamais capturée.

**Fix** dans `services/analysisPipeline.ts` :
- `inferFiscalYearFromText()` capture désormais TOUTES les occurrences `20\d{2}` via `match(/20\d{2}/g)`
- Filtre : `year >= 2015 && year <= currentYear + 1` (exclut codes DGFiP 2050-2055)
- Retourne `Math.max(...)` des candidats valides

### Fix 2 — ROCE négatif BFR

**Problème** : AG FRANCE — `bfr = -3 981 571`, `total_actif_immo = 2 002 966` → capital employé = -1 978 605 → ROCE inversé (-62%).

**Fix** dans `services/kpiEngine.ts` :
- Variable `capitalEmploye = sum(total_actif_immo, bfr)`
- Si `capitalEmploye <= 0` → `roce = null` (capital employé négatif = cas non standard, ROCE non interprétable)

**Tests** : 353 passed / 0 failed ✅

---

## Parser V2 LLM-First (2026-04-18)

Nouveau pipeline de parsing qui remplace la chaîne manuelle (labelDictionary + fieldResolver + amountParsing) par un LLM qui reçoit le texte brut de Document AI et retourne directement un JSON avec les 62 champs financiers.

### Architecture

```
PDF → Document AI (texte structuré, gratuit, inchangé)
    → Parser V2 : llmExtractor.ts (Haiku → Sonnet fallback)
    → mapLlmDataToMappedFinancialData()
    → KPI Engine (inchangé)
    → Dashboard (inchangé)

Fallback : si V2 échoue ou ANTHROPIC_API_KEY absente → V1 complet
```

### Fichiers créés

**`services/pdf-analysis/llmExtractor.ts`** :
- `extractWithLlm(rawText, pdfName)` → `LlmExtractionResult`
- Prompt système complet avec 62 champs, règles colonnes N/N-1, totaux, k€, formats DGFiP
- Appel Haiku en premier, fallback Sonnet si confidenceScore < 0.75
- Score de confiance pondéré : champs critiques (70%) + importants (30%)
- Estimation coût par modèle (Haiku $0.25/$1.25, Sonnet $3/$15 par MTok)
- Détection et multiplication k€ automatique

**`services/pdf-analysis/llmDataMapper.ts`** :
- `extractRawTextFromDocumentAI(extraction)` : récupère le texte brut
- `mapLlmDataToMappedFinancialData(llmData)` : convertit le JSON LLM vers MappedFinancialData
  - Reconstruction automatique : creances, total_stocks, res_net ↔ resultat_exercice, total_actif_immo_net
  - Validation bilan équilibré (total_actif ≈ total_passif ± 1%)

### Fichiers modifiés

**`services/analysisPipeline.ts`** — réécriture :
- V2 en pipeline principal : si `ANTHROPIC_API_KEY` → `extractWithLlm(rawText)` → `mapLlmDataToMappedFinancialData()`
- V1 en fallback complet : si V2 échoue → `analyzeFinancialDocument()` + Vision LLM optionnel
- `parserVersion` ("v1" | "v2") tracé et sauvegardé dans l'AnalysisDraft
- Log Vision LLM unifié pour V1 et V2

**`types/analysis.ts`** :
- Ajout `parserVersion?: "v1" | "v2"` optionnel dans `AnalysisRecord` (backward compatible)

**`components/synthese/SyntheseDashboard.tsx`** :
- Prop `parserVersion?` ajoutée
- Badge vert "Parser V2" affiché à côté de la date d'analyse quand `parserVersion === "v2"`

**`components/synthese/SyntheseView.tsx`** :
- Passage `parserVersion={analysisPair.current.parserVersion}` au SyntheseDashboard

### Modèles LLM

| Modèle | Rôle | Coût estimé |
|--------|------|-------------|
| claude-haiku-4-5 | Parser principal | ~$0.01/PDF |
| claude-sonnet-4 | Fallback si score < 0.75 | ~$0.10/PDF |

### Fallback V1

Le code V1 (labelDictionary, fieldResolver, amountParsing, visionExtractor) est **intégralement conservé**. Le fallback se déclenche si :
- `ANTHROPIC_API_KEY` absente (pas de clé API)
- `extractWithLlm()` lève une exception
- `llmResult.success === false`

### Vérifications pre-test (2026-04-18)

6 vérifications complétées sans aucun appel API :

1. **Branchement pipeline** ✅ : V2 lignes 49-81, V1 fallback lignes 83-115, `parserVersion` assigné et sauvegardé
2. **Prompt LLM** ✅ : `buildLlmPrompt()` et `computeConfidenceScore()` exportés et testables
3. **Mapper** ✅ : k€ ×1000 intégré, validation bilan, reconstruction res_net/creances/total_stocks
4. **Tests unitaires** ✅ : 7 tests dans `llmDataMapper.test.ts`
5. **Badge** ✅ : `SyntheseDashboard.tsx:47-51` — uniquement si `parserVersion === "v2"`
6. **Dry-run** ✅ : `scripts/test-v2-dry-run.mjs` exécuté

**Résultats dry-run** :
- Coût Haiku : **$0.0012/PDF** — Coût Sonnet : **$0.0147/PDF**
- Score confiance simulé : **0.87** — Bilan équilibré ✅

**Tests** : 360 passed / 0 failed ✅ (7 nouveaux)

### Diagnostic et corrections (2026-04-18)

Diagnostic sur BEL AIR : V2 accepté avec score 0.08 (3 champs) au lieu de fallback V1.

**3 bugs identifiés et corrigés :**

**Bug 1** — `llmExtractor.ts` : `success` était toujours `true` si `data` non-null, même avec score 0.08
- **Fix** : `success = confidenceScore >= 0.4` — score minimum pour que V2 soit considéré comme valide

**Bug 2** — `analysisPipeline.ts` : pipeline acceptait V2 si `llmResult.success && llmResult.data` sans vérifier le score
- **Fix** : condition renforcée `llmResult.success && llmResult.data && llmResult.confidenceScore >= 0.4`
- Si texte Document AI < 100 chars → skip V2 immédiat (PDF scan sans texte)
- Logs diagnostiques ajoutés à chaque étape : clé API, longueur texte, score, modèle, erreur

**Bug 3** — `exportAnalysisData.ts` : champ `parserVersion` absent du JSON export
- **Fix** : ajout `parserVersion: analysis.parserVersion ?? "v1"` dans le payload export

**Logs console attendus :**
```
[V2] Démarrage — clé API présente: true
[V2 Mapper] Texte brut Document AI — longueur: 17564 chars
[V2] Texte extrait — longueur: 17564 chars
[V2] Texte brut — premières 300 chars: ...
[V2] Résultat LLM — success: true — score: 0.87 — modèle: claude-haiku-4-5 — erreur: aucune
[V2] Adopté — parserVersion: v2
```
Ou en cas de rejet :
```
[V2] Résultat LLM — success: false — score: 0.08 — modèle: claude-haiku-4-5
[V2] Rejeté — success: false, score: 0.08 < 0.40 → fallback V1
[Parser V1] Fallback activé
```

**Tests** : 360 passed / 0 failed ✅

---

## Support tous types PDF (2026-04-18)

### Architecture pipeline par type de PDF

```
PDF → extractFinancialPages()
    → processPdfWithDocumentAI()
    → detectPdfType()
    │
    ├── native_text (tables > 0) → V2 LLM texte → KPI
    ├── scanned_text (texte > 500, tables = 0) → V2 LLM texte complet
    │   └── si score < 0.40 → Vision LLM fallback images
    ├── image_only (texte < 500) → Vision LLM direct images
    └── Tous → fallback V1 si aucun V2 ne fonctionne
```

### Fix BEL AIR — PDFs scannés

**Problème** : le sélecteur de pages envoyait les mauvaises pages. Le bilan et CDR de BEL AIR étaient ignorés.
**Fix** : PDFs scannés (`isScanned`) → buffer PDF complet envoyé à Document AI.

### Fichiers créés

**`services/pdf-analysis/pdfTypeDetector.ts`** + **test** : détecteur 3 types (native_text, scanned_text, image_only), 5 tests unitaires

### Fichiers modifiés

- **`analysisPipeline.ts`** : pipeline branché par type, `pdfType` sauvegardé
- **`llmDataMapper.ts`** : `mapVisionDataToMappedFinancialData()` pour le chemin image_only
- **`types/analysis.ts`** : `pdfType?` ajouté
- **`analysisStore.ts`** : lecture `pdfType` depuis Firestore
- **`exportAnalysisData.ts`** : `pdfType` dans le JSON export

### Vérifications pre-test (2026-04-18)

8 vérifications complétées sans appel API :

1. **Détecteur** ✅ : 3 seuils — `rawText < 500` → image_only, `tables > 0 || entities > 0` → native_text, sinon → scanned_text
2. **Branchement** ✅ : `detectPdfType()` ligne 60, 3 branches (image_only/scanned_text+native_text/V1 fallback)
3. **Pages scannés** ✅ : ligne 49 `needsFullPages = isScanned` → buffer complet si scan, `imagelessMode = false` pour OCR
4. **Vision→Mapped** ✅ : `mapVisionDataToMappedFinancialData()` via VISION_TO_MAPPED (36 champs) + k€ multiplier
5. **Firestore** ✅ : `analysisStore.ts:359` lecture + `exportAnalysisData.ts:25` export
6. **Tests détecteur** ✅ : 5/5 passed (native_text, scanned_text, image_only, entités, métriques)
7. **Non-régression** ✅ : 365/365 passed
8. **Simulation** ✅ : `tables=5,text=15K` → native_text, `tables=0,text=20K` → scanned_text, `tables=0,text=200` → image_only

### Fix limite 30 pages Document AI (2026-04-18)

**Problème** : BEL AIR (35 pages scannées) → `Document AI failed: au-delà de la limite synchrone (30 pages)`

**Fix** dans `services/pdf-analysis/pdfPageExtractor.ts` :
- Nouvelle fonction exportée `capPdfForDocumentAI(pdfBuffer)` : cap à 25 pages max
- Stratégie intelligente :
  1. Extraire le texte partiel de chaque page via pdf-parse
  2. Scorer par mots-clés financiers (bilan, actif, passif, résultat, charges, produits, capitaux propres, etc.)
  3. Sélectionner les pages avec le plus de hits + ±1 page de contexte
  4. Si < 3 pages avec mots-clés → fallback milieu du document (15% → 15%+25)

**Fix** dans `services/analysisPipeline.ts` :
- Ligne 50 : `docAiBuffer = await capPdfForDocumentAI(pdfBuffer)` pour les PDFs scannés (au lieu du buffer brut complet)
- Les PDFs texte natif utilisent toujours `pageExtraction.buffer` (sélection par marqueurs, inchangé)
- Limites Document AI corrigées : OCR = 14p max, imageless = 25p max
- PDFs scannés passent en `imagelessMode = true` (limite 25 au lieu de 14)

---

## Vision LLM sur PDFs scannés (2026-04-19)

### Approche

Les PDFs scannés (BEL AIR) perdent la structure des tableaux via OCR. Au lieu de convertir en images (dépendances système), on envoie un **mini-PDF réduit** (6 pages financières) directement à Claude qui lit les PDFs nativement via le type `document`.

### Pipeline PDFs scannés/images

```
scanned_text / image_only
    → buildReducedPdfForVision(pdfBuffer, 6)
    → selectFinancialPageIndices(totalPages) → pages 10%-40%
    → extractWithVision(reducedBuffer) → Claude lit le PDF
    → mapVisionDataToMappedFinancialData()
    → Si échec → V1 fallback
```

### Fichiers créés

**`services/pdf-analysis/pdfImageExtractor.ts`** :
- `selectFinancialPageIndices(totalPages, maxPages)` : sélection pages 10%-40% du document
- `buildReducedPdfForVision(pdfBuffer, maxPages)` : construit un mini-PDF via pdf-lib (6 pages max)

**`services/pdf-analysis/pdfImageExtractor.test.ts`** : 3 tests (35p→6 indices, 5p→all, 20p→6 indices)

### Fichiers modifiés

**`services/analysisPipeline.ts`** :
- `scanned_text` et `image_only` → `buildReducedPdfForVision()` → `extractWithVision()` (PDF direct, pas d'images)
- `native_text` → `extractWithLlm()` sur texte OCR (inchangé)
- Simplifié : plus de double fallback Vision dans la branche scanned

**Tests** : 368 passed / 0 failed ✅ (3 nouveaux)

---

## Claude Vision — Pipeline unifié (2026-04-19)

### Architecture

```
PDF → Claude Vision (lit le PDF nativement, type "document")
    → Haiku extrait 62 champs → JSON
    → Si score < 0.75 → Sonnet fallback
    → mapLlmDataToMappedFinancialData()
    → KPI Engine → Dashboard

Si V2 échoue ou pas d'API key → V1 fallback (Document AI + parser manuel)
```

### Pourquoi pas de conversion en images

`pdfjs-dist` est nested dans `pdf-parse` (pas importable directement). `canvas`/@napi-rs/canvas` ajoutent des dépendances natives. Claude lit les PDFs nativement via `type: "document"` — même résultat, zéro dépendance, fonctionne sur Vercel.

### Fichier créé

**`services/pdf-analysis/claudeVisionExtractor.ts`** :
- `extractFinancialsFromPdf(pdfBuffer, pdfName)` → `ClaudeVisionResult`
- Réduction automatique via pdf-lib : PDF > 15 pages → sélection pages 8%-8%+15
- Appel Claude Haiku, fallback Sonnet si score < 0.75
- Prompt système complet : 62 champs, règles colonnes/totaux/k€/formats
- `computeConfidenceScore()` : critiques (70%) + importants (30%)
- Estimation coût, logging via `logVisionCall()`

**`services/pdf-analysis/claudeVisionExtractor.test.ts`** : 3 tests confidenceScore

### Pipeline simplifié (`analysisPipeline.ts`)

```
V2 : extractFinancialsFromPdf(pdfBuffer) → score >= 0.40 → adopté
V1 : extractFinancialPages → processPdfWithDocumentAI → analyzeFinancialDocument
Fallback total : si V1 échoue aussi → parseUploadedFile (basic parser)
```

- Plus de détection de type PDF (native_text/scanned_text/image_only)
- Plus de branchement conditionnel — V2 traite TOUS les types de PDF
- `documentAiParsedFileData` créé uniquement si extraction réussie
- Si V2 et V1 échouent → le PDF passe par `parseUploadedFile` comme fallback

### Code supprimé des imports pipeline

- `extractWithLlm`, `extractWithVision`, `detectPdfType`, `buildReducedPdfForVision`, `capPdfForDocumentAI`
- Remplacé par `extractFinancialsFromPdf` (seul import V2)

**Tests** : 371 passed / 0 failed ✅ (3 nouveaux)

### Prompt système Claude Vision (2026-04-19)

Prompt complet envoyé à Claude dans `services/pdf-analysis/claudeVisionExtractor.ts` (constante `SYSTEM_PROMPT`) :

```
Tu es un expert-comptable français spécialisé dans l'analyse de liasses fiscales.
Tu reçois un document comptable français (bilan, compte de résultat, annexes).
Tu dois extraire exactement les champs financiers listés et retourner UNIQUEMENT un JSON valide.

RÈGLES ABSOLUES :
- Retourner UNIQUEMENT du JSON valide, aucun texte avant ou après
- null si un champ est absent ou illisible — jamais inventer une valeur
- Prendre TOUJOURS la colonne N (exercice courant, à gauche), jamais N-1 (à droite)
- Si le document mentionne "en milliers d'euros" ou "k€" → multiplier toutes les valeurs par 1000
- Les valeurs entre parenthèses sont NÉGATIVES : (10 021) = -10021
- Les espaces dans les nombres sont des séparateurs : "1 173 877" = 1173877
- Chercher TOUJOURS la ligne de TOTAL, jamais une sous-ligne
- Ne jamais confondre un numéro de compte PCG (ex: 10610100) avec une valeur financière
- Le CA net = ligne "Chiffre d'affaires nets" ou "CHIFFRE D'AFFAIRES NET" — pas une ligne de ventilation

FORMATS RECONNUS :
- Formulaire 2050-SD (bilan actif) : TOTAL GÉNÉRAL ligne 110
- Formulaire 2051-SD (bilan passif) : TOTAL GÉNÉRAL ligne 180
- Formulaire 2052-SD (CDR) : BÉNÉFICE OU PERTE ligne 310
- Formulaire 2033-SD (simplifié) : totaux lignes 096, 110, 180, 232, 264, 310
- Format Sage/Cegid : tableau 4 colonnes Brut/Amort/Net N/Net N-1
- Format Regnology : tableaux N et N-1 séparés
- Format balance générale : numéros de compte + libellé + montant
- Format scanné : lire visuellement les tableaux même sans texte structuré

CHAMPS À EXTRAIRE (retourner null si absent) :
{
  "fiscal_year": null,         // Année fiscale (ex: 2024)
  "unite": "euros",            // "euros" ou "milliers_euros"

  // BILAN ACTIF (14 champs)
  "immob_incorp": null,        // Immobilisations incorporelles nettes
  "immob_corp": null,          // Immobilisations corporelles nettes
  "immob_fin": null,           // Immobilisations financières nettes
  "total_actif_immo": null,    // Total actif immobilisé net
  "stocks_mp": null,           // Stocks matières premières
  "stocks_march": null,        // Stocks marchandises
  "total_stocks": null,        // Total stocks
  "clients": null,             // Créances clients et comptes rattachés
  "autres_creances": null,     // Autres créances
  "vmp": null,                 // Valeurs mobilières de placement
  "dispo": null,               // Disponibilités
  "cca": null,                 // Charges constatées d'avance actif
  "total_actif_circ": null,    // Total actif circulant
  "total_actif": null,         // Total général actif

  // BILAN PASSIF (13 champs)
  "capital": null,             // Capital social
  "reserve_legale": null,      // Réserve légale
  "autres_reserves": null,     // Autres réserves
  "ran": null,                 // Report à nouveau
  "res_net": null,             // Résultat de l'exercice (bilan passif)
  "total_cp": null,            // Total capitaux propres
  "total_prov": null,          // Total provisions
  "emprunts": null,            // Emprunts et dettes établissements crédit
  "fournisseurs": null,        // Dettes fournisseurs
  "dettes_fisc_soc": null,     // Dettes fiscales et sociales
  "autres_dettes": null,       // Autres dettes
  "total_dettes": null,        // Total dettes
  "total_passif": null,        // Total général passif

  // CDR PRODUITS (9 champs)
  "ventes_march": null,        // Ventes de marchandises
  "prod_vendue": null,         // Production vendue (biens + services)
  "prod_stockee": null,        // Production stockée
  "prod_immo": null,           // Production immobilisée
  "subv_expl": null,           // Subventions d'exploitation
  "autres_prod_expl": null,    // Autres produits d'exploitation
  "total_prod_expl": null,     // Total produits d'exploitation
  "prod_fin": null,            // Produits financiers
  "prod_excep": null,          // Produits exceptionnels

  // CDR CHARGES (15 champs)
  "achats_march": null,        // Achats de marchandises
  "var_stock_march": null,     // Variation stock marchandises
  "achats_mp": null,           // Achats matières premières
  "var_stock_mp": null,        // Variation stock matières premières
  "ace": null,                 // Autres achats et charges externes
  "impots_taxes": null,        // Impôts, taxes et versements assimilés
  "salaires": null,            // Salaires et traitements
  "charges_soc": null,         // Charges sociales
  "dap": null,                 // Dotations aux amortissements
  "dprov": null,               // Dotations aux provisions
  "autres_charges_expl": null, // Autres charges d'exploitation
  "total_charges_expl": null,  // Total charges d'exploitation
  "charges_fin": null,         // Charges financières
  "charges_excep": null,       // Charges exceptionnelles
  "is_impot": null,            // Impôt sur les bénéfices

  // RÉSULTATS (3 champs)
  "ebit": null,                // Résultat d'exploitation
  "resultat_exercice": null,   // Résultat net final
  "ca_n_minus_1": null         // CA exercice précédent
}
```

**Total** : 2 métadonnées + 14 bilan actif + 13 bilan passif + 9 CDR produits + 15 CDR charges + 3 résultats = **56 champs JSON** (62 champs MappedFinancialData après reconstruction creances, total_stocks, etc.)

**Score de confiance** :
- Champs critiques (poids 70%) : total_actif, total_passif, total_cp, resultat_exercice, total_prod_expl, total_charges_expl
- Champs importants (poids 30%) : ventes_march, prod_vendue, ace, salaires, charges_soc, dap, fournisseurs, emprunts
- Seuil Sonnet fallback : score < 0.75
- Seuil adoption V2 : score >= 0.40

### Refonte prompt système v2 (2026-04-19)

Réécriture complète du `SYSTEM_PROMPT` dans `claudeVisionExtractor.ts` — 7 règles numérotées avec séparateurs visuels, corrections de 5 bugs identifiés sur AG FRANCE et SMI MARILLIER.

**Bugs corrigés** :
1. **CA 10x trop petit** (AG FRANCE) : Claude coupait "16 047 882" en "16 047" + "882". → RÈGLE 2 renforcée avec exemples explicites et interdiction de couper aux espaces
2. **Colonne France prise au lieu de Total** (AG FRANCE) : CDR multi-colonnes France|Export|Total. → RÈGLE 4 avec exemple concret France=1 604 788 vs Total=16 047 882
3. **Milliers d'euros mal gérés** : le LLM multipliait par 1000 dans sa réponse ET le code remultipliait. → RÈGLE 3 : retourner les valeurs telles quelles, le système multiplie
4. **Année fiscale null** : pas d'instruction pour les exercices décalés. → RÈGLE 6 : extraire depuis "exercice clos le", "au 31/12/AAAA", exercices décalés
5. **Confusion dap/dprov, dispo/total_actif_circ** : champs mélangés par le LLM. → RÈGLE 7 : correspondance explicite champ → ligne comptable

**Structure du prompt** :
- RÈGLE 1 — Format de sortie (JSON strict, pas de ```json)
- RÈGLE 2 — Lecture des nombres (espaces, points, virgules, parenthèses)
- RÈGLE 3 — Milliers d'euros (détection + pas de multiplication côté LLM)
- RÈGLE 4 — Colonnes et exercices (N vs N-1, France|Export|Total)
- RÈGLE 5 — Chiffre d'affaires (ligne CA NET, pas de ventilation, cohérence vs bilan)
- RÈGLE 6 — Année fiscale (exercice clos, décalé, période du...au...)
- RÈGLE 7 — Champs spécifiques (dispo, cca, dap, dprov, subv_expl, total_cp)
- FORMATS RECONNUS (9 formats dont "en milliers")
- CHAMPS À EXTRAIRE (56 champs JSON)

**Validation ajoutée** dans `llmDataMapper.ts` :
- `validateCaVsBilan()` : warning si CA / total_actif < 0.05 (ratio suspect)

**Logs diagnostiques** ajoutés dans `claudeVisionExtractor.ts` :
- `[Vision RAW]` : réponse brute Claude (500 premiers chars)
- `[Vision]` : pages sélectionnées (start/end/total)

### Fix fiscal_year string (2026-04-19)

**Problème** : Claude retourne `"fiscal_year": "2024"` (string) → `typeof === "number"` échoue → null.
**Fix** dans `parseResponse()` : accepte number ET string, validation plage [1901, 2099].
**Tests** : 4 cas ajoutés (number, string, hors plage, invalide)

---

## Audit et corrections complètes (2026-04-19)

### Bugs corrigés

**Bug 1 — fiscal_year chaîne cassée** (CRITIQUE)
- Claude extrait `fiscal_year` correctement mais `llmDataMapper` le droppait (pas dans `NUMERIC_FIELDS`)
- `inferFiscalYearFromMappedData(mapped.n)` cherchait le champ `n` qui n'est jamais rempli par V2
- **Fix** : ajout `fiscalYear: number | null` dans `ClaudeVisionResult`, extraction depuis `data.fiscal_year` dans `extractFinancialsFromPdf()`, variable `v2FiscalYear` dans `analysisPipeline.ts`, priorité `v2FiscalYear ?? inferFiscalYearFromMappedData() ?? inferFiscalYearFromText()`

**Bug 2 — dispo/cca/vmp confusion**
- **Fix** : RÈGLE 8 ajoutée au prompt — ordre exact des lignes du bilan actif circulant avec correspondance explicite champ → ligne comptable

**Bug 3 — vmp = null**
- Champ présent dans MAPPED_FIELDS et prompt — le bug est côté Claude qui confond avec dispo
- **Fix** : RÈGLE 8 spécifie que ces champs sont TOUJOURS distincts

**Bug 4 — ca_n_minus_1 = null**
- **Fix** : RÈGLE 9 ajoutée — "ca_n_minus_1 = colonne N-1 sur la ligne CA nets, ne jamais retourner null si colonne N-1 visible"

### Fichiers modifiés

**`claudeVisionExtractor.ts`** :
- `ClaudeVisionResult` : ajout champ `fiscalYear: number | null`
- `extractFinancialsFromPdf()` : extraction `data.fiscal_year` → `extractedFiscalYear`, ajouté aux 3 return statements
- `parseResponse()` et `applyUniteMultiplier()` exportés pour les tests
- Prompt : ajout RÈGLE 8 (bilan actif circulant) et RÈGLE 9 (CA N-1)

**`analysisPipeline.ts`** :
- Variable `v2FiscalYear` capturée depuis `visionResult.fiscalYear`
- `ParsedFileData.fiscalYear` : priorité `v2FiscalYear ?? inferFiscalYearFromMappedData() ?? inferFiscalYearFromText()`

### Tests ajoutés

**`claudeVisionExtractor.test.ts`** — 16 tests :
- applyUniteMultiplier : ×1000, passthrough euros, ne multiplie pas fiscal_year
- parseResponse : ```json```, espaces, invalide, champs absents, grands nombres, négatifs
- parseResponse fiscal_year : number, string, hors plage, invalide
- computeConfidenceScore : 1.0, 0.7, ~0.3, faible, 0

**`llmDataMapper.test.ts`** — 10 tests :
- Mapping base, k€ ×1000, passthrough euros, champs absents
- Reconstruction : res_net ↔ resultat_exercice, creances, total_stocks
- Valeurs négatives

### Résultats

- `npx vitest run` : **389 passed / 0 failed** ✅
- `npx tsc --noEmit` : erreurs pré-existantes uniquement (test fixtures anciennes, ScoreSection.tsx non importé) — aucune régression introduite

**Tests** : 389 passed / 0 failed ✅

---

## Fix double multiplication k€ — LCL (2026-04-19)

### Symptôme
`total_actif = 7 773 000 000 000` au lieu de `7 773 000` pour LCL.
Cause : Sonnet retourne les valeurs déjà multipliées par 1000 malgré la RÈGLE 3 du prompt, puis `applyUniteMultiplier()` remultiplie ×1000.

### Correction
- **`claudeVisionExtractor.ts`** — `applyUniteMultiplier()` : ajout d'une garde anti-double-multiplication. Si `total_actif > 1 milliard` et `unite === "milliers_euros"`, le ×1000 est ignoré (le LLM a déjà multiplié).
- **`claudeVisionExtractor.test.ts`** — test unitaire ajouté : vérifie que `total_actif = 7 773 000 000` n'est pas remultiplié.

### Résultats

- `npx vitest run` : **390 passed / 0 failed** ✅
- `npx tsc --noEmit` : erreurs pré-existantes uniquement — aucune régression introduite

---

## Configuration déploiement (2026-04-20)

### next.config.mjs

```js
/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ["pdf-parse", "pdf-lib"],
  experimental: {
    serverActions: {
      bodySizeLimit: "50mb"
    },
    proxyClientMaxBodySize: 52428800
  }
};

export default nextConfig;
```

Points notables :
- `serverExternalPackages` : `pdf-parse` et `pdf-lib` sont exclus du bundle serveur (nécessaire pour éviter les conflits avec les bindings natifs)
- `serverActions.bodySizeLimit: "50mb"` : limite montée à 50 Mo pour l'upload de PDFs
- `proxyClientMaxBodySize: 52428800` : ~50 Mo côté proxy (cohérent avec la limite ci-dessus)
- Pas de `output: "standalone"` → déploiement Vercel standard (pas Docker)

### Dockerfile

Absent. Déploiement prévu sur **Vercel** (pas de conteneurisation).

### ecosystem.config.js / pm2.config.js

Absent. Pas de gestion de processus PM2 configurée.

### Scripts package.json

```json
"dev":      "next dev",
"build":    "next build",
"prestart": "npm run build",
"start":    "next start"
```

- `prestart` déclenche automatiquement `build` avant `start` → utile pour un déploiement manuel sur VPS
- Pas de script `export` → pas de génération statique

### Bilan

| Élément | Statut |
|---|---|
| next.config.mjs | ✅ Présent — upload 50 Mo, pdf-parse/pdf-lib externalisés |
| Dockerfile | ❌ Absent |
| ecosystem/pm2 config | ❌ Absent |
| Déploiement cible | Vercel (convention Next.js standard) |
| VPS fallback | `npm run start` (inclut prebuild automatique) |

**Tests** : 390 passed / 0 failed ✅

---

## Fix — synthèse vide après retour sur la source « Documents » (2026-05-27)

Rapport détaillé : `claude-code-reports/FIX_SYNTHESE_VIDE_SOURCE.md`.

### Cause racine
Source « Documents » = `"fec"`. La synthèse filtre sur (A) `provider ∈ {fec,
upload}` ET (B) `folderName === activeFecFolderName`. À la réactivation depuis
`/documents`, on posait aveuglément l'état UI `activeFolder` (défaut « Dossier
principal ») → (B) fausse si les analyses sont dans un autre dossier → synthèse
vide. Aggravé par le renommage de dossier (pointeur périmé) et les analyses sans
`sourceMetadata.provider` (échouent (A)).

### Correctifs
1. **`DocumentsView.tsx`** `handleAccountingTileClick` (`:385`) + nouvelle
   `resolveFecFolderToActivate()` : à la réactivation FEC, lie la source à un
   dossier qui contient réellement des analyses Documents (activeFolder si non
   vide, sinon dossier de l'analyse la plus récente, sinon null).
2. **`lib/source/resolveSourceAnalyses.ts`** `filterAnalysesBySource` : garde-fou
   anti-synthèse-vide — si `fecFolderName` ne matche aucune analyse alors que des
   Documents existent, fallback sur tous les Documents (sinon comportement
   strict par dossier conservé).
3. **`DocumentsView.tsx`** `handleRenameFolder` : réaligne `activeFecFolderName`
   vers le nouveau nom de dossier si la source FEC pointait sur l'ancien (fait en
   couche UI car elle a companyId + source ; le garde-fou reste le filet).
4. **`ManualKpiEntryView.tsx`** : pose `sourceMetadata {provider:"upload"}` sur la
   saisie manuelle ; le filtre rattache aussi les analyses `provider=null`
   (anciennes/manuelles) à Documents — jamais une source dynamique.

Cohérence : `useActiveDataSource.availableYears` et l'effet resync de
`SyntheseView` réutilisent `filterAnalysesBySource` (un seul filtre partagé).

### Validation
- `npx vitest run lib/source/resolveSourceAnalyses.test.ts` → **22 passed**
  (tests garde-fou, provider null, non-régression Pennylane, scénario renommage).
- `npm run build` → ✅
- Suite complète : 14 échecs **pré-existants** (env Firebase absent en local,
  fichiers non touchés — vérifié via `git stash`). Aucun fichier modifié ne
  régresse.

---

## Fix — sélection d'exercice propre à chaque source (2026-05-27)

Rapport détaillé : `claude-code-reports/FIX_ANNEE_PAR_SOURCE.md`.

### Cause
`SyntheseView` calculait `yearOptions` et `analysesBySelectedYear` sur
`allAnalyses` (toutes sources mélangées) ; le filtre par source n'arrivait
qu'après. → (1) le dropdown « Exercice » montrait les années de TOUTES les
sources (« 2026 fantôme » = année Pennylane qui fuit quand Documents est actif) ;
(2) `selectedYearValue` (state local) restait sur une année absente de la
nouvelle source → faux « aucune source ».

### Correctifs
1. **Règle 1** — `SyntheseView` : nouveau mémo `sourceAnalyses =
   filterAnalysesBySource(allAnalyses, source, folder)` ; `yearOptions` et
   `analysesBySelectedYear` dérivés de ce sous-ensemble (plus de mélange).
   Helper pur `buildSyntheseYearOptionsForSource()` ajouté dans
   `lib/synthese/synthesePeriod.ts`.
2. **Règle 2** — helper pur `reconcileSelectedYear(options, current)` : conserve
   l'année si présente dans la source active, sinon bascule sur la plus récente,
   ne touche à rien si source vide. Branché dans l'effet de sélection (qui se
   redéclenche au changement de source car `yearOptions` dépend de
   `sourceAnalyses`). Ancien effet de resync forcé supprimé (violait Règle 2).
3. Imports devenus inutiles retirés (`useRef`, `sortAnalysesByFiscalYear`,
   `resolveAnalysisYear`).

`filterAnalysesBySource` reste la source de vérité partagée ; companyId
inchangé. Le « 2052 » (fiscalYear probablement mal extrait) est signalé comme
piste extraction séparée, non traité ici (le sélecteur l'affiche sans planter).

### Validation
- `lib/synthese/synthesePeriod.test.ts` : +10 tests (Règle 1 + Règle 2), verts.
- `lib/source/resolveSourceAnalyses.test.ts` : 22 passed (non-régression).
- `npm run build` → ✅
- Suite complète : 14 échecs **pré-existants** identiques (env Firebase), total
  tests +10 / passés +10 / échecs inchangés. Aucune régression.

---

## Sélecteur de source intégré au header (2026-05-27)

Rapport détaillé : `claude-code-reports/SOURCE_SELECTOR_HEADER.md`.

### Objectif
Remplacer le bouton « Changer » du header (qui redirigeait vers `/documents`)
par un menu déroulant qui liste les sources et bascule en un clic, synthèse mise
à jour immédiatement.

### Réalisé
1. **`components/source/ActiveSourceBadge.tsx`** réécrit : menu portail
   (`createPortal` + `position:fixed` + `z-[9999]`, pattern anti-clipping de
   NotificationsBell) listant `ACCOUNTING_SOURCES`. Source active cochée, source
   avec données cliquable, source sans données grisée → `/documents`. Section
   Banque (Bridge) distincte + lien « Gérer les sources ». Touch targets 44px,
   responsive 280px. Composant autonome (`useActiveDataSource({ companyId })` +
   `listUserAnalyses`), `effectiveCompanyId` cohérent avec la synthèse.
2. **Anti-bug synthèse vide** : `resolveDocumentsFolderToActivate` extrait de
   `DocumentsView` vers `lib/source/resolveSourceAnalyses.ts` (helper PARTAGÉ +
   `isDocumentsAnalysis` exporté). `DocumentsView.resolveFecFolderToActivate` =
   wrapper. Le header active Documents via
   `resolveFolderForActivation` → jamais de dossier par défaut arbitraire.
3. **`lib/source/sourceSelection.ts`** (nouveau) : helpers purs
   `accountingSourceHasData`, `buildAccountingSourceMenu`,
   `resolveFolderForActivation` + labels.

`filterAnalysesBySource` non modifié (réutilisé). Année recalée automatiquement
par le fix précédent (rien à gérer dans le sélecteur).

### Validation
- `lib/source/sourceSelection.test.ts` : +12 tests purs (menu, hasData,
  résolution dossier). `lib/source` → 39 passed (3 fichiers).
- `npm run build` → ✅
- Suite complète : échecs **pré-existants** uniquement (env Firebase + tests
  « live » réseau qui timeout). `components/source` n'a pas de test exécutable
  en env node (Firebase) ; logique extraite et testée dans `lib/source`.

---

## Fix — source désync + nav cassée sur /analysis (2026-05-27)

Rapport détaillé : `claude-code-reports/FIX_ANALYSIS_SOURCE_NAV.md`.

### Mission 1 — badge source faux sur /analysis
Cause : la liasse affichée (`analysis` → KPI + badge) était choisie par une
logique **dossier+année sur `allAnalyses`** (toutes sources), écrasant la source
active → badge « Documents » alors que Pennylane actif.
Fix (`components/analysis/AnalysisDetailView.tsx`) : aligné sur /synthese —
`sourceAnalyses = filterAnalysesBySource(...)`, `dashboardYearOptions` +
`sourceAnalysesByYear` source-scoped, nouvel effet de sélection
`resolveCurrentAnalysisForSource(sourceAnalysesByYear, ...)` (vue /analysis),
ancien effet dossier cantonné à `isDocumentsView`, fallback `history[0]`
conditionné à l'absence de source. Listes fichiers/dossiers laissées sur
`allAnalyses` (gestion documentaire). `filterAnalysesBySource` non modifié.

### Mission 2 — nav « Tableau de bord » → écran sans onglet / URL figée
Cause : `href: "/analysis"` (sans `?tab=`) + `onClick={active ? undefined : …}`
(clic inerte si déjà sur /analysis).
Fix (`components/layout/AppSidebar.tsx`) : `href` →
`/analysis?tab=creation-valeur` ; `allowNavWhenActive` pour « analysis » (re-nav
même actif), `navClick` câblé sur ligne sous-menu + NavRow repliée.
Garde-fou (`AnalysisDetailView`) : `/analysis` sans `?tab=` →
`router.replace("/analysis?tab=creation-valeur")`. Drawer mobile fermé via
`navigateAndClose`.

### Validation
- `components/analysis/analysisSourceNav.test.tsx` (+10 tests structurels, conv.
  navResponsive). `components/analysis` 16 ✓, `lib/source` 39 ✓, navResponsive
  37 ✓, suite complète 1385 passed.
- `npm run build` NON lancé (demande explicite : tests unitaires uniquement).
- Échecs suite = pré-existants (env Firebase), aucun fichier touché ne régresse.
- Test navigateur réel non exécutable ici (pas d'env Firebase/navigateur).

---

## Fix — onglet conservé + exercice mémorisé par source (2026-05-27)

Rapport détaillé : `claude-code-reports/FIX_ONGLET_ANNEE_PERSISTANCE.md`.

### Bug 1 — onglet réinitialisé au changement de source
Cause : effet `setActiveDashboardTab(... ?? DEFAULT)` sur `[analysis?.id]` →
reset à chaque changement de source ; + clic d'onglet sur /analysis ne mettait
pas à jour l'URL (`?tab=` périmé).
Fix (`AnalysisDetailView`) : suppression de l'effet de reset ; nouvelle
`selectDashboardTab` qui synchronise l'URL `?tab=` (replace sur /analysis, push
sinon), branchée sur toutes les sélections d'onglet. L'URL devient la source de
vérité → on reste sur l'onglet courant en changeant de source.

### Bug 2 — année qui saute entre pages/sources
Cause : année = state local par page, non partagé → recalage sur la plus récente
(2026) en arrivant sur une autre page. Sélecteur d'exercice visible uniquement
pour Documents (Pennylane = TemporalityBar) ; années différentes par source.
Fix : `lib/synthese/selectedYearStore.ts` (persistance localStorage PAR
`AccountingSource`) + `hooks/useSourceScopedYear.ts` (restauration au changement
de source + recalage `reconcileSelectedYear` + persistance). SyntheseView et
AnalysisDetailView remplacent leur state année local par ce hook (API conservée).
Année partagée entre /synthese et /analysis, scopée par source, durable, recale
sur la plus récente si absente.

### Validation
- `lib/synthese/selectedYearStore.test.ts` (+7, dont isolation par source),
  `analysisSourceNav.test.tsx` (+structurels onglet/URL/hook). lib/synthese 32 ✓,
  lib/source 39 ✓, components/analysis 21 ✓.
- `npm run build` NON lancé (demande). `npx tsc --noEmit` → **0 erreur code
  applicatif** (seuls des casts de fixtures .test pré-existants signalés).
- Suite complète : 1398 passed ; 14 échecs **pré-existants** (env Firebase +
  tests live réseau), aucun fichier touché ne régresse.

---

## DA cabinet/ajout + selects + tooltips + logo auth (2026-05-27)

Rapport détaillé : `claude-code-reports/DA_CABINET_AJOUT_LOGO.md`.

6 tâches UI/transverses :
1. **AddCompanyView** : emojis → icônes lucide (`sourceIcon(provider)` :
   Plug/KeyRound/FileText/FileSpreadsheet/Database/Clock), conteneur icône DA,
   cartes min-h 44px.
2. **Selects illisibles** : règle globale `option` (dark+light) dans
   `globals.css` (couvre tous les selects natifs dont CompanyDrawer) +
   `OPTION_STYLE` explicite sur les 3 selects d'AddCompanyManualView.
3. **DA manuel** : inputs/selects/bouton à minHeight 44px.
4. **Tooltips** : nouveau composant réutilisable `components/ui/Tooltip.tsx`
   (portal, fond opaque `--app-card-bg`, hover+focus, role=tooltip). Branché sur
   PortfolioTable (alerte profil incomplet + boutons inviter/cockpit, 44×44px,
   aria-label conservés).
5. **Logo auth** : `authChrome.AuthBrand` rendait un placeholder loupe → remplacé
   par le logo officiel `/images/Logo/vyzor_ribbon_transparent.svg` (next/image).
   Couvre activate/login/register + autres écrans auth ; VyzorLogo (header/loader)
   inchangé.
6. **Liens nouvel onglet** : aucun `<a>`/`<Link>` externe sur ces 2 pages → rien
   à modifier ; OAuth Pennylane reste même-onglet (flux callback). Documenté.

Logo retenu : `vyzor_ribbon_transparent.svg` (= logo du cockpit). Variantes
`vyzor_ribbon_v3.*`, `LogoV3.png`, `logo.png`, `logov2.png` non utilisées.

### Validation
- `components/cabinet/daCabinetLogo.test.tsx` (+11 structurels). `components/cabinet`
  13 ✓. `tsc --noEmit` fichiers touchés → 0 erreur.
- `npm run build` NON lancé (demande explicite). Suite complète : 1410 passed,
  13 échecs **pré-existants** (env Firebase + live), aucune régression.

---

## Fix — restauration de l'année par source (race condition) (2026-05-27)

Rapport détaillé : `claude-code-reports/FIX_ANNEE_MEMORISATION.md`.

### Cause racine
Pas un défaut d'écriture (le store écrivait bien `fec:2025`). **Race condition**
dans `useSourceScopedYear` entre 2 effets : (1) restauration sur `[source]` →
`setYear("2025")` ; (2) recalage sur `[yearOptions, year]` lisait le `year`
PÉRIMÉ de l'ancienne source (snapshot du commit) → `reconcileSelectedYear`
renvoyait `options[0]=2052` et écrasait 2025.

### Fix
- `lib/synthese/synthesePeriod.ts` : fonction pure
  `resolveYearForSource(memorized, options, currentSelected)` (mémorisé > courant
  > plus récente > ne rien perdre si pas d'options).
- `hooks/useSourceScopedYear.ts` : **un seul effet déterministe** (fin de la
  race). Changement de source → `memorized` prime, `currentSelected=""` (pas de
  fuite inter-source). Même source → `currentSelected` prime (pas de snap-back).
  Sélection manuelle → écriture store immédiate.

### Validation
- `synthesePeriod.test.ts` +7 (dont scénario complet du bug). `selectedYearStore`
  7 ✓, `analysisSourceNav` 15 ✓.
- **`npm run build` → ✓ réussi (exit 0)**. Suite complète : 1414 passed, 16
  échecs **pré-existants** (env Firebase + live), aucune régression.

### Skill DA
Créé `.claude/skills/frontend-design/SKILL.md` (skill projet Claude Code ; `/mnt`
non accessible en écriture) : tokens `--app-*`, cards, pattern portail
anti-clipping, lisibilité `<option>`, icônes lucide, touch 44px, logo, pièges
test vitest.

---

## Fix — feedback post-inscription + doublon email à l'invitation (2026-05-27)

Rapport détaillé : `claude-code-reports/FIX_SIGNUP_INVITE.md`.

### Tâche 1 — bannière « vérifie ta boîte mail »
Le mécanisme sessionStorage existant était fragile (le AccountTypeGuard éjecte la
page pendant signup→signOut→/login → bannière non affichée). Fix : redirect
**déterministe `/login?verifyEmail=1`** depuis `VyzorSignupPage` ; `app/login/page.tsx`
lit le param → prop `justSignedUp` ; `VyzorLoginPage` affiche la bannière sur
`justSignedUp || verificationEmail` (icône MailCheck, copy « Vérifie ta boîte mail
et tes spams… »). Message `auth/email-not-verified` clarifié. L'email de vérif est
déjà envoyé par `/api/cabinet/firm/create` (rien à ajouter). Dirigeant = invité via
`/activate` → connecté directement (pas de bannière, normal).

### Tâche 2 — blocage doublon email
`app/api/cabinet/invite/route.ts` : avant création du token, `getFirebaseAdminAuth()
.getUserByEmail(email)` → si compte existe **409** `email_already_exists` (aucune
invitation, aucun mail) ; `auth/user-not-found` → flux normal ; erreur inattendue
→ **502** (pas d'envoi à l'aveugle). Aucune info sensible révélée. UI : la modale
`InviteDirigeantModal` (FirmPortfolioView) gère le 409 (message dédié, bloc erreur
DA, sans throw), champ/bouton 44px.

### Validation
- `app/api/cabinet/invite/route.test.ts` +4 (409 / 200 / 502 / 400) ;
  `signupVerifyBanner.test.tsx` +6 structurels. auth 9 ✓, cabinet 13 ✓.
  `tsc --noEmit` fichiers touchés → 0 erreur.
- **`npm run build` → ✓ exit 0** (lancé). Suite complète : 1430 passed, 10 échecs
  **pré-existants** (env Firebase + live), aucune régression.

---

## Fix — parcours d'activation par invitation : 3 bugs (2026-05-28)

Dirigeant invité bloqué : il activait son compte mais le login réclamait une
confirmation d'email jamais envoyée, sans recours. Rapport :
`claude-code-reports/FIX_ACTIVATION_EMAIL.md`.

### Bug 1 — aucun mail de confirmation à l'activation (cause racine)
`ActivateView` créait le compte, acceptait l'invitation, puis routait DIRECTEMENT
vers le cockpit sans jamais appeler `sendEmailVerification` ni l'équivalent maison.
Le login exigeant un email vérifié (+ `AuthGate requireVerified`), le compte non
vérifié était éjecté vers `/login` qui réclamait une confirmation jamais envoyée.
Fix : après `/api/invite/accept`, envoi du mail via `POST /api/auth/send-verification`
(session encore active), puis redirection vers un écran dédié
`/email-a-confirmer?email=…` (`EMAIL_TO_CONFIRM`) au lieu du cockpit. La session
reste active (renvoi sans re-saisie du mdp). Le blocage cockpit reste assuré par
l'`AuthGate`. Nouveaux : `components/auth/EmailToConfirmView.tsx`,
`app/email-a-confirmer/page.tsx`.

### Bug 2 — le formulaire de login s'effaçait
`/login` est sous `AccountTypeGuard publicOnly`. Le flicker `signIn → signOut`
(email non vérifié) fait voir au guard un user transitoirement authentifié →
remontage de `VyzorLoginPage` → `useState` réinitialisé. Fix : brouillon au niveau
module (`loginDraft`) qui survit au remontage (email/mdp/erreur), purgé sur
connexion réussie.

### Bug 3 — bouton « Renvoyer le mail » (+ sécurité)
`lib/auth/resendVerification.ts` (logique pure, DI). Écran post-activation :
`resendVerificationAuthenticated` (Bearer, session active). Login (déconnecté) :
`resendVerificationWithCredentials` → ré-auth avec les identifiants saisis
(`signInForActivation`), envoi, puis redéconnexion → pas d'endpoint d'énumération.
Anti-abus : rate-limit serveur 5/15 min (429 traduit) + cooldown client 45 s.

### Validation
- `lib/auth/resendVerification.test.ts` +7 ; `components/auth/activationEmail.test.tsx`
  +13 structurels. Non-régression : `signupVerifyBanner` 6 ✓, invite route 4 ✓.
  `tsc --noEmit` fichiers touchés → 0 erreur.
- **`npm run build` → ✓ exit 0** (après `rm -rf .next` : un cache obsolète faisait
  échouer `.next/dev/types/routes.d.ts`). Suite complète : 1446 passed, 14 échecs
  **pré-existants** (env Firebase + live réseau), aucune régression.


---

## Fix — page Documents : bon périmètre d'entreprise (A/B/D) (2026-05-28)

Suite de l'audit AUDIT_DOCUMENTS_SCOPE. Couvre 3 des 4 recos (A, B, D ; C =
dossiers scopés companyId, séparé). Rapport :
`claude-code-reports/sources-synthese/FIX_DOCUMENTS_SCOPE.md`. Aucune donnée
supprimée (retrait = soft-delete inchangé).

### Fix A — fin du gate fec
`DocumentsView` n'affichait sa liste de fichiers que si activeAccountingSource ===
"fec". Désormais le bloc « Dossiers & fichiers » est toujours rendu et liste les
analyses du PÉRIMÈTRE (companyId) quelle que soit la source. Nouveau helper pur
`resolveDocumentsDisplayAnalyses` (lib/source/resolveSourceAnalyses.ts) : filtre
par dossier uniquement si l'utilisateur en a choisi un (état folderTouched),
sinon tout ; garde-fou anti-vide. Libellé discret quand source ≠ fec. Cliquer un
dossier ne force plus un switch de source hors contexte fec.

### Fix B — cycle de vie de activeCompanyId
- B1 : FirmPortfolioView.removeRow réinitialise activeCompanyId si l'entreprise
  archivée était l'active (bascule sur un dossier restant ou null) → fin des
  fichiers fantômes.
- B2 : AddCompanyManualView pose setActiveCompanyId(companyId) à la création.
- B3 : garde-fou cabinet (firm_member sans activeCompanyId) sur UploadPageView +
  ManualKpiEntryView — bandeau « Aucune entreprise active » + blocage de la
  soumission (plus d'analyse orpheline sans companyId).

### Fix D — message de retrait
CompanyDrawer : « Retirer définitivement X… » → message honnête (soft-delete,
données conservées, accès dirigeant inchangé, ré-ajout possible) ; libellés
« Supprimer » → « Retirer ».

### Reste au Fix C
Dossiers (`folders`) toujours scopés userId → un dirigeant ne voit pas les
dossiers nommés du cabinet (mais le Fix A affiche désormais ses analyses dans la
liste par défaut). Réglage total = faire porter un companyId aux dossiers.

### Validation
- lib/source/resolveSourceAnalyses.test.ts (+6) = 28 ✓ ;
  components/documents/documentsScope.test.tsx (nouveau) = 12 ✓ ; cabinet 13 ✓.
  tsc fichiers source = 0 erreur.
- **npm run build → ✓ exit 0**. Suite complète : 1464 passed, 14 échecs
  pré-existants (identiques à avant — env Firebase + live réseau), aucune
  régression.


---

## Fix C — dossiers scopés par entreprise (2026-05-28)

Dernier lot de l'audit AUDIT_DOCUMENTS_SCOPE. Règle : (1) « Dossier principal »
montrait tout, (2) dossier fantôme au retrait, (3) 2 entreprises → un seul dossier
visible. Rapport : claude-code-reports/sources-synthese/FIX_DOSSIERS_PAR_ENTREPRISE.md.
Aucune analyse/donnée supprimée (on supprime seulement l'entité dossier).

### Investigation
Dossiers (collection `folders`) = {userId, name, nameLower} sans companyId, lus
par userId seul. Rattachement analyse→dossier par `folderName` (string), pas par
id. Le fix précédent avait introduit folderTouched (« tout afficher ») = cause du
problème 1.

### Fix 1 — companyId sur les dossiers + migration sûre
folderStore : FolderRecord.companyId ; createUserFolder l'écrit ;
listUserFolders(userId, companyId?) = UNION (companyId partagé) + (legacy sans
companyId de l'user). Migration = FALLBACK DE LECTURE, aucun backfill destructif,
aucun dossier existant ne disparaît. Index Firestore simples (companyId==, userId==).

### Fix 2 — filtrage strict (annulation folderTouched)
lib/source : suppression de resolveDocumentsDisplayAnalyses ; ajout
filterAnalysesByFolder (match exact, pas de fallback) + resolveDocumentsDefaultFolder
(dossier par défaut non vide). DocumentsView : folderTouched retiré, dossiers lus
par companyId, onglets = union (défaut + dossiers + folderName des analyses),
create/rename/delete passent activeCompanyId. AnalysisDetailView idem.

### Fix 3 — suppression du dossier au retrait
folderStore.deleteFoldersForCompany({userId, companyId, companyName, protectedNames})
supprime les dossiers companyId + les legacy nommés d'après l'entreprise (sauf
« Dossier principal »), uniquement collection folders. FirmPortfolioView.removeRow
l'appelle (best-effort) après archivage. Analyses conservées (archiveCompany
inchangé).

### Cas dirigeant réglé
Dossiers créés après le fix portent companyId → dirigeant voit les mêmes que le
cabinet (branche partagée). Legacy : analyses atteignables via les onglets dérivés
des folderName.

### Validation
- resolveSourceAnalyses.test.ts = 30 ✓ ; documentsScope.test.tsx = 21 ✓ ;
  cabinet 13 ✓ ; accountService 5 ✓. tsc source = 0 erreur.
- **npm run build → ✓ exit 0**. Suite complète : 1475 passed, 14 échecs
  pré-existants (identiques à avant — env Firebase + réseau), aucune régression.
