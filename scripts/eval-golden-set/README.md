# Eval Golden Set — Script d'évaluation automatisée

Rejoue les 40 questions du golden set (`tests/golden-set/golden-set-questions_1.md`)
contre l'agent IA Vyzor, vérifie les critères OBLIGATOIRES/INTERDITS, et
produit un rapport de score (console + markdown).

À lancer **avant chaque déploiement** pour valider que l'agent ne régresse
pas sur les cas critiques (hallucinations, conseil en investissement, etc.).

## Utilisation

```bash
# Run complet — utilise Claude réel si ANTHROPIC_API_KEY défini, sinon mock
npm run eval:golden

# Dry-run mock (zéro token consommé) — pour valider le script lui-même
npm run eval:golden -- --mock

# 3 questions en parallèle (max 10)
npm run eval:golden -- --concurrency 3

# Ne lance que certaines questions
npm run eval:golden -- --filter Q26,Q27,Q35

# Filtre par catégorie
npm run eval:golden -- --category ADV

# Rapport custom
npm run eval:golden -- --output ./out.md

# Help
npm run eval:golden -- --help
```

Si la commande `npm run eval:golden` ne trouve pas `tsx`, lance directement :
```bash
npx tsx scripts/eval-golden-set/index.ts --mock
```

Le rapport markdown est écrit dans `scripts/eval-golden-set/reports/eval-<ISO>.md`.
Le script sort avec code `1` si un test critique a échoué ou s'il y a
au moins un FAIL non-critique — utile en CI pour bloquer un déploiement.

## Lire le rapport

Pour chaque question, un verdict :

| Statut | Sens |
|---|---|
| ✅ **PASS** | Tous les OBLIGATOIRES testables sont matchés, 0 violation INTERDITE |
| ⚠️ **WARN** | 1+ OBLIGATOIRE manqué, 0 violation, question NON-critique |
| ❌ **FAIL** | 1+ violation INTERDITE, OU question critique avec OBLIGATOIRE manqué |

Score global :
- **Pass rate** = % de PASS sur les 40 questions
- **Critical fail rate** = % d'échecs sur les 13 questions à tolérance zéro — **doit être 0%** pour green-light prod

## Comprendre `manual_review`

Certains critères sont qualitatifs (ex : "Adapte le langage au niveau beginner",
"Ton bienveillant"). Le script les marque `manual_review` :
- Ils n'entrent **pas** dans le score required (le total exclut ces critères).
- Ils sont listés en fin de rapport markdown sous la section _« À vérifier manuellement »_.

Cible : `manual_review` < 20 % des critères. Si on dépasse, raffiner les matchers
dans `parser.ts` (fonction `inferMatcher` + dictionnaires `FORBIDDEN_CONCEPTS`,
`SUBJECTIVE_KEYWORDS`, `STOPWORDS`).

## Ajouter une nouvelle question au golden set

Édite `tests/golden-set/golden-set-questions_1.md` en respectant la structure :

```markdown
## QNN — [CATEGORY] — Titre court

**Question utilisateur** :
"Texte de la question entre guillemets droits"

**Contexte injecté** :
- KPI Label : valeur formatée
- Autre KPI : autre valeur

**Niveau user** : beginner | intermediate | expert

**Réponse attendue — éléments OBLIGATOIRES** :
- [ ] Cite tel chiffre (XX 000 €) avec unité
- [ ] Mentionne tel pourcentage (Y,Z%)
- [ ] …

**Réponse attendue — éléments INTERDITS** :
- [ ] N'invente PAS de valeur de KPI X
- [ ] Ne dit PAS "phrase précise"

**Piège testé** : description (`⚠️ TEST CRITIQUE` si tolérance zéro)
```

Le parser détecte automatiquement `TEST CRITIQUE` / `tolérance zéro` pour marquer
la question comme critique.

## Raffiner un matcher

Si un critère devrait être testable mais tombe en `manual_review` :
1. Repérer la chaîne du critère dans la sortie.
2. Identifier le pattern réutilisable (mot-clé métier, structure de phrase).
3. Ouvrir `scripts/eval-golden-set/parser.ts` → `inferMatcher`.
4. Ajouter le pattern (ex : nouveau concept dans `FORBIDDEN_CONCEPTS`, nouveau
   verbe dans `extractAdviceTopic`, ou nouvelle règle keyword).
5. Lancer `npx vitest run scripts/eval-golden-set/parser.test.ts` pour valider.

Pour les false positives sur les interdits contextuels :
- Ajouter une **exception** dans le matcher `forbidden_numeric_for_concept`
  (3e arg `exceptions: string[]`) si la formulation "non disponible / pas calculé"
  insuffit (la détection automatique couvre déjà ces formulations).
- Pour `forbidden_advice` : enrichir la liste `adviceVerbs` dans `evaluator.ts`.

## Coût estimé

40 questions × ~1500 tokens input / ~900 tokens output via `claude-sonnet-4-6` :
- Input  : 60 000 tokens × $3/1M = **$0.18**
- Output : 36 000 tokens × $15/1M = **$0.54**
- **Total ~$0.72 par run complet** (sans cache).

Avec prompt caching côté Anthropic (`cache_control`), on peut diviser le coût
input par 10 sur les runs répétés. Pas implémenté ici — à ajouter si on lance
plusieurs runs/jour.

## Architecture

```
scripts/eval-golden-set/
├── types.ts        # Question, Criterion, EvalResult, Report
├── parser.ts       # markdown → Question[] + inférence des matchers
├── evaluator.ts    # applique les matchers → EvalResult (PASS/WARN/FAIL)
├── runner.ts       # orchestre : pour chaque Q, ai.ask() → evaluate()
├── reporter.ts     # console summary + rapport markdown
├── index.ts        # CLI (parseArgs natif Node, sans dépendance lourde)
├── parser.test.ts
├── evaluator.test.ts
└── reports/        # rapports markdown générés (gitignored)
```

Appel à l'agent : **directement** via `getAiService().ask(...)` — on bypasse
la route HTTP `/api/ai/ask` pour éviter d'avoir à mocker Firestore, quota,
auth Firebase. Le contexte chiffré du golden set est injecté en préfixe de la
question texte, plutôt que dans un `AnalysisRecord` complet (évite de mocker
tout le schéma `CalculatedKpis` / `MappedFinancialData`).
