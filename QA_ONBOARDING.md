# QA manuelle — Onboarding & pages hors-cockpit (Vyzor)

> Checklist clic-par-clic à passer **avant un cabinet réel**. Branche
> `feature/multi-tenant-hardening`. Cocher chaque ligne sur le dev server
> (`npm run dev`) puis en staging.
>
> Pré-requis selon les cas :
> - **Email réel** : `RESEND_API_KEY` + `RESEND_FROM_EMAIL` (domaine `vyzor.fr` vérifié) + `APP_BASE_URL`.
> - **OAuth mock** : `NEXT_PUBLIC_MOCK_OAUTH_ENABLED=true` (sinon OAuth Pennylane réel).
> - **Firebase** : env serveur + client configurés.

---

## A. Parcours CABINET (self-signup → portefeuille)

### A1 — Page d'accès `/`
- [ ] Déconnecté, ouvrir `/` → affiche la page de connexion (fond dark animé, halos dorés, carte glass).
- [ ] **Jamais** de redirection vers `/onboarding` (le carrefour est supprimé).
- [ ] Bouton « Continuer avec Google » visible mais **désactivé** (« bientôt »).

### A2 — Création de compte `/register`
- [ ] Clic « Créer un compte » (depuis `/login`) → arrive sur `/register`.
- [ ] Champs présents : **nom du cabinet**, **email**, **mot de passe**, **case CGU**. (Pas de prénom/nom, pas de nombre de dossiers.)
- [ ] Toggle œil du mot de passe fonctionne.
- [ ] Soumettre sans CGU cochée → message « Vous devez accepter les conditions ».
- [ ] Email invalide / mot de passe < 8 → messages d'erreur explicites.
- [ ] `/cabinet/setup` ouvert directement → **redirige vers `/register`**.
- [ ] Soumission valide → compte Firebase créé + cabinet (Firm) créé + redirection vers `/cabinet/onboarding/connect`.

### A3 — Fix D : échec de création du cabinet (à tester en coupant le réseau / forçant une erreur sur `/api/cabinet/firm/create`)
- [ ] L'erreur s'affiche dans l'UI signup, l'utilisateur **reste bloqué** sur `/register` (pas de redirection vers un dashboard).
- [ ] **Aucun compte incohérent** : pas de `company_owner` sans Company, pas de cabinet « à moitié créé ».
- [ ] Re-soumettre (retry) → **ne recrée pas** le compte Firebase (« email déjà utilisé » ne doit pas apparaître) ; relance seulement la création du cabinet.

### A4 — Connexion OAuth `/cabinet/onboarding/connect`
- [ ] Page au design unifié (carte glass, étapes listées, CTA doré « Connecter Pennylane »).
- [ ] Mode mock (si activé) : encart « Mode mock » + « Simuler connexion » → seed 3 dossiers fictifs → redirige vers le picker.
- [ ] OAuth réel : « Connecter Pennylane » → redirection Pennylane ; refus côté Pennylane → message d'erreur (`?error=...`).
- [ ] Bouton « Plus tard » → portefeuille.

### A5 — Sélection des dossiers `/cabinet/onboarding/picker`
- [ ] Liste des dossiers Pennylane affichée ; les dossiers déjà actifs sont **cochés par défaut**.
- [ ] Coche/décoche d'une ligne → bordure dorée quand sélectionné ; compteur « N / total » à jour.
- [ ] « Tout cocher » / « Tout décocher » fonctionnent.
- [ ] « Activer N dossiers » désactivé si 0 sélectionné.
- [ ] Activation → redirige vers `/cabinet/portefeuille` avec les dossiers choisis.

### A6 — Portefeuille (entrée cockpit cabinet)
- [ ] `/cabinet/portefeuille` liste les dossiers activés.
- [ ] Ouvrir un dossier → cockpit/KPIs de la company sélectionnée.

---

## B. Parcours ENTREPRISE (invitation → activation → cockpit)

### B1 — Le cabinet invite (depuis le portefeuille)
- [ ] Sur un dossier, « Inviter » avec un email → invitation créée.
- [ ] Si `RESEND_API_KEY` configuré : un **vrai email** part (vérifier réception + spam). Sinon `emailSent:false` mais l'URL est retournée pour partage manuel.
- [ ] L'email contient le bon nom d'entreprise + un bouton « Activer mon accès » → lien `/activate?token=...`.

### B2 — Landing invitation `/invite/[token]`
- [ ] Token **valide** → carte dorée : nom de l'entreprise, pills (Trésorerie/KPIs/…), CTA « Activer mon accès », lien d'activation copiable (bouton copier OK).
- [ ] Token **expiré** / **déjà utilisé** / **introuvable** → message « Invitation indisponible » adapté + bouton « Aller à la connexion ».
- [ ] « Activer mon accès » → `/activate?token=...`.

### B3 — Activation `/activate`
- [ ] Email **pré-rempli en lecture seule** (= email de l'invitation, non modifiable).
- [ ] Saisie prénom/nom + mot de passe + confirmation.
- [ ] Mot de passe < 8 / non concordant → messages d'erreur.
- [ ] **D4 — sécurité** : si on tente d'activer avec un email différent de l'invitation (ex. via un autre compte), l'acceptation est **refusée** (pas de rattachement).
- [ ] Activation OK → compte créé + rattaché à la Company → redirige vers `/synthese` (cockpit de SA company).

### B4 — Cockpit entreprise
- [ ] L'entreprise voit **uniquement sa company** ; **aucun accès au portefeuille** cabinet.
- [ ] Forcer une URL `/cabinet/portefeuille` en company_owner → refusé/redirigé.

---

## C. Connexion & mot de passe

### C1 — Connexion `/login`
- [ ] Identifiants corrects (cabinet) → `/cabinet/portefeuille` (ou `/cabinet/onboarding/connect` si onboarding non terminé).
- [ ] Identifiants corrects (entreprise) → `/synthese`.
- [ ] Mauvais mot de passe → « Email ou mot de passe incorrect ».
- [ ] Email non vérifié → message « Email non vérifié… ».
- [ ] « Mot de passe oublié ? » → `/forgot-password`. « Créer un compte » → `/register`.

### C2 — Mot de passe oublié `/forgot-password`
- [ ] Email valide → écran de confirmation « Vérifiez vos emails » (anti-énumération : même message si l'email n'existe pas).
- [ ] Email de réinitialisation reçu → lien vers `/reset-password?oobCode=...`.

### C3 — Réinitialisation `/reset-password`
- [ ] Lien **valide** → formulaire (nouveau mot de passe + confirmation + pastilles de règles qui passent au doré).
- [ ] Lien **invalide/expiré** → « Lien invalide » + « Demander un nouveau lien ».
- [ ] Mot de passe conforme + confirmation OK → succès → « Se connecter ».
- [ ] Se reconnecter avec le nouveau mot de passe → OK.

---

## D. Invariants de routage (anti-boucle)

- [ ] Aucune page n'amène un utilisateur **connecté** vers un carrefour de type de compte.
- [ ] `/onboarding` (URL résiduelle) → redirige vers `/`.
- [ ] Recharger une page profonde en étant connecté → atterrit sur la bonne destination selon `accountType` (jamais un choix de type).
- [ ] Déconnexion → retour à `/` (page d'accès), pas `/onboarding`.

---

## E. Design system (sur CHAQUE page A-C)

- [ ] Fond `#09090b` + grid animée + 2 halos dorés pulsants + vignette.
- [ ] Carte glass (blur 24px, bordure dorée discrète, animation d'entrée).
- [ ] Logo VYZOR identique en haut de carte.
- [ ] Badges **AES-256 / RGPD / Hébergé en France** en bas de carte (login, signup, forgot, reset, activate).
- [ ] Doré jamais saturé ; CTA en dégradé doré, texte foncé.
- [ ] Champs : focus doré (bordure + glow). Erreurs en rouge atténué.
- [ ] **Responsive mobile** : carte centrée, pas de débordement (tester ~375px).
- [ ] **`prefers-reduced-motion`** activé (réglages système) → animations coupées (grid, halos, carte).
- [ ] Aucune navbar/header flottant ni footer hors carte.
- [ ] Toutes les icônes s'affichent (lucide) — aucune icône manquante.

---

## F. Notes / dépendances hors checklist
- **Gates avant déploiement** (côté équipe) : `firebase emulators:exec --only firestore "npm run test:rules"` vert + vérif backfill `companyId` des analyses (cf. SPEC_MULTITENANT_AUDIT.md §7).
- Tests automatisés du routeur : `lib/auth/postAuthRouter.test.ts` (12 combinaisons). Tests d'accès/continuité : voir SPEC_MULTITENANT_AUDIT.md.
- Tests E2E des parcours (Playwright) : à ajouter (Phase 4) si souhaité, en complément de cette QA manuelle.
