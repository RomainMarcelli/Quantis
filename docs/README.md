# Documentation Vyzor — Index

Cet index recense tout ce qui se trouve dans `/docs/`. Les chemins de fichiers
sont gardés à l'identique pour ne pas casser les références existantes
(README racine, code, `firestore.rules`, etc.). Cet index permet une navigation
plus claire que la liste à plat à la racine de `/docs`.

---

## 📐 Architecture

| Fichier | Sujet |
|---|---|
| [ARCHITECTURE.md](./ARCHITECTURE.md) | Vue d'ensemble : couches, contrat de données, pipeline unifié, sources, registre KPI, simulation, Bridge MT, structure front, roadmap. |
| [AI_ARCHITECTURE.md](./AI_ARCHITECTURE.md) | 3 niveaux IA, format complet du system prompt, stockage Firestore conversations, routes API, sécurité, roadmap. |
| [INTEGRATIONS.md](./INTEGRATIONS.md) | Détails techniques par intégration (Pennylane / MyUnisoft / Odoo / FEC). |
| [architecture/multi-tenant.md](./architecture/multi-tenant.md) | Schéma multi-tenant Sprint A+B+C+D — Company / Firm / FirmMembership. |

## 🔎 Audits

### Audits sprint multi-tenant (Sprint A / B / C / D)
| Fichier | Période |
|---|---|
| [audit-pre-merge.md](./audit-pre-merge.md) | Audit pré-merge multi-tenant (état du code avant Sprint A). |
| [audit-sprint-A.md](./audit-sprint-A.md) | Sprint A — entité Company, migration des analyses. |
| [audit-sprint-B.md](./audit-sprint-B.md) | Sprint B — table de jointure FirmMembership. |
| [audit-sprint-C.md](./audit-sprint-C.md) | Sprint C — entité Firm, mode cabinet. |
| [audit-sprint-D.md](./audit-sprint-D.md) | Sprint D — feature flag + checklist UX. |
| [validation-sprint-D.md](./validation-sprint-D.md) | Checklist signable Sprint D. |

### Audits agent IA (consolidé)
| Dossier | Contenu |
|---|---|
| [audits/ai/](./audits/ai/) | Rapports de phase Claude Code sur l'agent IA (PHASE 1 / A2 / A3). Voir notamment [audits/ai/AUDIT_RECAP_PHASES_AI.md](./audits/ai/AUDIT_RECAP_PHASES_AI.md) pour le récap consolidé et les tâches restantes. |

### Audits sécurité / intégrations
| Fichier | Sujet |
|---|---|
| [security/audit-mai-2026-prodiges.md](./security/audit-mai-2026-prodiges.md) | Audit sécurité externe (mai 2026, cabinet Prodiges). |
| [integrations/audit-script.md](./integrations/audit-script.md) | Script d'audit du connecteur Pennylane. |
| [integrations/myunisoft-validation.md](./integrations/myunisoft-validation.md) | Validation MyUnisoft. |
| [integrations/pennylane.md](./integrations/pennylane.md) | Détails techniques Pennylane (OAuth, mappers, troubleshooting). |
| [integrations/pennylane-certification.md](./integrations/pennylane-certification.md) | Procédure de certification cabinet Pennylane. |

## 🛠️ Runbooks & rollback

| Fichier | Sujet |
|---|---|
| [PDF_PARSER_RUNBOOK.md](./PDF_PARSER_RUNBOOK.md) | Runbook parser PDF (mapping, fallback, troubleshooting). |
| [pennylane-oauth-localhost.md](./pennylane-oauth-localhost.md) | Tester OAuth Pennylane en localhost. |
| [rollback-multi-tenant-A.md](./rollback-multi-tenant-A.md) | Procédure rollback Sprint A. |
| [rollback-multi-tenant-B.md](./rollback-multi-tenant-B.md) | Procédure rollback Sprint B. |
| [rollback-multi-tenant-C.md](./rollback-multi-tenant-C.md) | Procédure rollback Sprint C. |
| [rollback-multi-tenant-D.md](./rollback-multi-tenant-D.md) | Procédure rollback Sprint D + feature flag. |

## 📦 Releases & changelog

| Fichier | Sujet |
|---|---|
| [CHANGELOG_SESSION.md](./CHANGELOG_SESSION.md) | Récap commits par session (technique / produit / décisions). |
| [releases/push-features-2026-05-17.md](./releases/push-features-2026-05-17.md) | Notes de release du 17/05/2026 (features cabinet, Pennylane, multi-tenant). |

## 👥 Documentation utilisateur

| Fichier | Public cible |
|---|---|
| [user/faq-cabinet.md](./user/faq-cabinet.md) | FAQ mode cabinet (expert-comptable). |
| [user/faq-dirigeant.md](./user/faq-dirigeant.md) | FAQ mode dirigeant PME. |

## 📊 Données de test

| Dossier | Contenu |
|---|---|
| [docs-compta/](./docs-compta/) | PDFs comptables de référence + mapping XLSX. **Ne pas renommer** — référencé par les tests de parsing (`services/pdf-analysis/`) et les scripts (`scripts/test-*-docai.mts`). |
| [docs-compta/Vyzor_Brief_Audit_Securite_Romain.md](./docs-compta/Vyzor_Brief_Audit_Securite_Romain.md) | Brief reçu de Romain pour l'audit sécurité. |

---

## 📌 À lire en priorité selon le contexte

| Si tu veux comprendre… | Lis… |
|---|---|
| L'architecture globale de Vyzor | [ARCHITECTURE.md](./ARCHITECTURE.md) |
| Comment fonctionne l'agent IA | [AI_ARCHITECTURE.md](./AI_ARCHITECTURE.md) puis [audits/ai/AUDIT_RECAP_PHASES_AI.md](./audits/ai/AUDIT_RECAP_PHASES_AI.md) |
| Ce qui reste à faire sur l'agent IA | [audits/ai/AUDIT_RECAP_PHASES_AI.md](./audits/ai/AUDIT_RECAP_PHASES_AI.md) §4 |
| Le multi-tenant (Company / Firm / FirmMembership) | [architecture/multi-tenant.md](./architecture/multi-tenant.md) + sprint correspondant `audit-sprint-X.md` |
| Comment tester Pennylane | [integrations/pennylane.md](./integrations/pennylane.md) + [pennylane-oauth-localhost.md](./pennylane-oauth-localhost.md) |
| Que faire si la prod plante | Runbook correspondant + procédure rollback du sprint en cause |
| La feuille de route bêta agent IA | [audits/ai/AUDIT_RECAP_PHASES_AI.md](./audits/ai/AUDIT_RECAP_PHASES_AI.md) §4 (P1 + P2) |
