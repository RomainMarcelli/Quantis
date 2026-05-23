# Refonte auth/onboarding + email d'invitation — Vyzor

> **Statut : Phase 0 (audit) — lecture seule, en attente de validation avant tout code.**
> Branche : `feature/multi-tenant-hardening` (le **code** de ce chantier ne démarrera qu'une fois les corrections hardening `invite/accept` D2/D4 livrées ; on reste sur cette lignée, **jamais** de branche parallèle, **jamais** `main`).
> Date : 2026-05-23. Aucune modification de code à ce stade.

---

## 0. Rappel des décisions normatives (du brief)

- **O1** — Entreprise = invitation email **uniquement**. Pas de self-signup entreprise. La page de choix « cabinet ou entreprise » est **supprimée**. Le self-signup crée **toujours** un cabinet (Firm).
- **O2** — **Routeur unique** : un seul module décide la destination à partir de `{ authentifié?, accountType, onboardingComplete? }`. Aucune page ne décide seule de renvoyer vers un carrefour.
- **O3** — `accountType` déduit du **chemin d'entrée**, jamais choisi à l'écran : self-signup → `firm_member` ; acceptation d'invitation → `company_owner` (type **figé**).
- **O4** — Email d'invitation **réel** (déclenché depuis le portefeuille cabinet).
- **O5** — Google auth **hors scope** (prévoir l'emplacement du bouton, ne pas l'implémenter).

---

## 1. Pages / routes d'auth & onboarding (état actuel)

| Route | Fichier | Composant | Rôle |
|---|---|---|---|
| `/` | [app/page.tsx](app/page.tsx) | `EntryRedirect` | Redirection d'entrée (voir §2) |
| `/onboarding` | [app/onboarding/page.tsx](app/onboarding/page.tsx) | `OnboardingSelector` | **LE CARREFOUR** : 2 cartes (entreprise / cabinet), écrit le choix en localStorage |
| `/login` | [app/login/page.tsx](app/login/page.tsx) | `AuthPage` (login) | Connexion |
| `/register` | [app/register/page.tsx](app/register/page.tsx) | `AuthPage` (register) | Signup wizard 3 étapes |
| `/cabinet/setup` | [app/cabinet/setup/page.tsx](app/cabinet/setup/page.tsx) | `CabinetSetupForm` | Pré-signup cabinet (nom du cabinet) → `/register?next=/cabinet/onboarding/connect` |
| `/cabinet/onboarding/connect` | [app/cabinet/onboarding/connect/page.tsx](app/cabinet/onboarding/connect/page.tsx) | `FirmConnectPage` | OAuth Pennylane Firm (guard firm_member) |
| `/cabinet/onboarding/picker` | app/cabinet/onboarding/picker/ | — | Étape cabinet onboarding |
| `/invite/[token]` | [app/invite/[token]/page.tsx](app/invite/[token]/page.tsx) | `InviteAcceptView` | Landing invitation → localStorage token → `/register` |
| `/forgot-password` | [app/forgot-password/page.tsx](app/forgot-password/page.tsx) | `AuthPage` (forgot) | Reset MDP (email) |
| `/reset-password` | [app/reset-password/page.tsx](app/reset-password/page.tsx) | `ResetPasswordForm` | Reset MDP (oobCode Firebase) |

Config : routes [lib/config/routes.ts](lib/config/routes.ts) · types+clés localStorage [lib/config/account-types.ts](lib/config/account-types.ts) · options du carrefour [lib/config/onboarding.ts](lib/config/onboarding.ts).
**Pas de `middleware.ts`** : tout le routage est côté client.

---

## 2. Routage post-auth & origine de la boucle

### 2.1 La décision de routage est dupliquée à 3 endroits (cause racine)
Il n'existe **pas** de routeur unique. La même logique « accountType → destination » est réimplémentée séparément dans :

1. **[components/auth/EntryRedirect.tsx](components/auth/EntryRedirect.tsx)** (route `/`) :
   - `!user` → `router.replace(ROUTES.ONBOARDING)` ← **renvoi vers le carrefour**
   - `accountType === firm_member` → `/cabinet/portefeuille`
   - sinon (y compris **fallback** `?? COMPANY_OWNER`) → `?next` ou `/synthese`
2. **[components/auth/AuthPage.tsx](components/auth/AuthPage.tsx)** `resolvePostAuthDestination()` : relit `users/{uid}.accountType` après login/signup et choisit `/cabinet/portefeuille` ou `/synthese` (logique **dupliquée** de EntryRedirect).
3. **[components/auth/AccountTypeGuard.tsx](components/auth/AccountTypeGuard.tsx)** : sur chaque page protégée, si `accountType` ∉ `allowed` → `replace(fallback)` ; mode `publicOnly` → renvoie les connectés « AWAY » (utilisé sur `/onboarding`, `/login`).

### 2.2 Mécanique de la boucle
Deux ingrédients se combinent :

- **Fallback silencieux** : `accountType` absent → traité comme `company_owner` ([EntryRedirect](components/auth/EntryRedirect.tsx) et [hooks/useAccountType.ts](hooks/useAccountType.ts) posent tous deux `?? COMPANY_OWNER`).
- **Écriture de l'`accountType` post-signup faillible** : le passage en `firm_member` (POST `/api/cabinet/firm/create`) et l'acceptation d'invitation (POST `/api/invite/accept`) se font **après** la création du compte Firebase, dans `applyPreAuthAccountTypeChoice()` qui **avale les erreurs** (`catch { /* swallow */ }`).

**Scénario de boucle :** un utilisateur authentifié dont le profil Firestore n'a pas (encore / pas) reçu son `accountType` est traité comme `company_owner` → routé vers `/synthese`. S'il n'a aucune Company (cas d'une écriture firm/invite échouée ou en retard), les gardes des écrans entreprise / l'absence de données le renvoient vers `/` → `EntryRedirect` → s'il est vu non authentifié pendant la résolution `onAuthStateChanged`, ou via un guard `publicOnly`, il retombe sur **`/onboarding` (le carrefour)**. La duplication des 3 décisions + l'état ambigu = aucun point unique pour trancher → rebond.

> **Conclusion (O2) :** la suppression du carrefour (O1) ne suffit pas ; il faut un **routeur unique** qui, sur état ambigu, ne renvoie **jamais** vers un carrefour mais vers une destination déterministe dérivée de `{ auth, accountType, onboardingComplete }`.

### 2.3 Le carrefour & le choix de type (à supprimer — O1/O3)
- [app/onboarding/page.tsx](app/onboarding/page.tsx) → `OnboardingSelector` ([components/cabinet/OnboardingSelector.tsx](components/cabinet/OnboardingSelector.tsx)) : `choose()` écrit `PRE_AUTH_STORAGE_KEYS.accountType` en localStorage puis `router.push(option.redirectTo)`.
- Options [lib/config/onboarding.ts](lib/config/onboarding.ts) : « Je pilote mon entreprise » → `/register?next=/synthese` (pose `company_owner`) ; « Je gère un cabinet » → `/cabinet/setup` (pose `firm_member`).
- **Après O1/O3** : self-signup ⇒ toujours `firm_member` (création Firm) ; `company_owner` ⇒ **exclusivement** via `/invite/[token]`. Le picker et la branche company_owner du self-signup disparaissent.

---

## 3. Flow signup actuel

- **Wizard 3 étapes** dans [AuthPage.tsx](components/auth/AuthPage.tsx) : (1) identité+mdp, (2) raison sociale/SIREN/taille/secteur, (3) profil financier+CGU → `firebaseAuthGateway.register(...)`.
- **Bascule de type post-signup** : `applyPreAuthAccountTypeChoice()` lit localStorage :
  - `inviteToken` présent → `POST /api/invite/accept` (devient `company_owner`).
  - sinon `firm_member` choisi → `POST /api/cabinet/firm/create` → `users/{uid}.accountType="firm_member"` + `firmId` ([app/api/cabinet/firm/create/route.ts](app/api/cabinet/firm/create/route.ts)).
  - sinon → fallback implicite `company_owner`.
- **Aucune Company créée au signup** (l'entreprise n'existe que via le flow cabinet / invitation).

> Pour O1, l'étape 2 (raison sociale/SIREN) du wizard est à reconsidérer : un cabinet à la création n'a pas besoin des infos « entreprise ». À trancher en Phase 2.

---

## 4. Email d'invitation : état & infra présente

### 4.1 État actuel — envoi **manuel** (confirmé)
[app/api/cabinet/invite/route.ts](app/api/cabinet/invite/route.ts) crée `invitations/{token}` (UUID, `expiresAt` = +7j, `status:"pending"`, `companyId`, `firmId`, `email`) et **retourne** `{ token, inviteUrl, expiresAt }` au front. Commentaire explicite (l.10-12) : *« L'envoi d'email réel est délégué au front (copier/coller du lien). Une intégration Resend (déjà en deps) pourra être branchée plus tard sans changer ce contrat. »* → **aucun email envoyé**.

### 4.2 Infra email DÉJÀ présente (réutilisable — O4)
- **Resend** en deps (`resend@^6.9.4`), client singleton [lib/server/resendClient.ts](lib/server/resendClient.ts) (clé `RESEND_API_KEY`).
- Service [lib/server/authEmailService.ts](lib/server/authEmailService.ts) (vérification + reset MDP).
- Templates [lib/email/templates/verificationEmailTemplate.ts](lib/email/templates/verificationEmailTemplate.ts) et [passwordResetEmailTemplate.ts](lib/email/templates/passwordResetEmailTemplate.ts).
- Routes email existantes : `POST /api/auth/send-verification-email`, `POST /api/auth/send-password-reset-email`.
- **Manque** : un **template d'invitation** + l'appel `getResendClient().emails.send(...)` dans (ou déclenché par) la route d'invitation. **Pas de nouvelle infra à créer** — réutiliser l'existante.

### 4.3 Token : durci par le hardening (dépendance)
La page d'activation (Phase 2) et l'envoi (Phase 3) doivent s'appuyer sur le token durci par le chantier hardening : `invite/accept` vérifiera `email signup == invite.email` **et** `company.firmId == invite.firmId` (D4), et le co-accès cabinet/entreprise reposera sur `requireCompanyAccess` à deux chemins (D2). **D'où la dépendance de séquencement : ce chantier code APRÈS la livraison hardening D2/D4.**

---

## 5. Parcours cible (rappel) & impacts identifiés

```
Page d'accès (/) ── Se connecter ─────────► Routeur unique
                 └─ Créer un compte ─► signup cabinet (Firm) ─► Routeur unique
Cabinet → Portefeuille → "Ajouter une entreprise" → Company(firmId)
        → "Inviter" → email + token → Company en attente d'activation
Entreprise (lien email) → activation (mdp) → rattachée à la Company, type figé
        → Routeur unique → cockpit de SA company (jamais le portefeuille)
```

**Impacts concrets pour les phases de code (à valider) :**
- Créer **un routeur unique** (ex. `lib/auth/postAuthRouter.ts` ou hook) consommé par `EntryRedirect`, `AuthPage` et les layouts → supprimer les 3 décisions dupliquées (§2.1).
- **Supprimer** `/onboarding` (carrefour), `OnboardingSelector`, [lib/config/onboarding.ts](lib/config/onboarding.ts), la branche `company_owner` du self-signup ; `/cabinet/setup` devient le début du self-signup cabinet.
- **Page d'accès unique** `/` (ou `/login`) avec « Se connecter » + « Créer un compte » + emplacement Google (O5).
- **Page d'activation** entreprise (depuis `/invite/[token]`) : création mdp + `invite/accept` (type figé).
- **Email réel** : template invitation + envoi Resend déclenché à l'invitation depuis le portefeuille.
- **Tests** : ne pas casser l'existant ; ajouter tests du routeur (chaque combinaison d'état → destination, jamais le carrefour).

---

## 6. Point ouvert / risque résiduel

- **Boucle non reproductible à 100 % en lecture statique** : le scénario §2.2 est le plus probable (dispersion + fallback + écriture post-signup faillible), mais la reproduction exacte mériterait un test/replay. Le routeur unique (O2) la neutralise par construction quelle que soit la cause.
- **Étape « entreprise » du wizard** vs cabinet pur (O1) : à arbitrer (champs SIREN/raison sociale au signup cabinet ?).
- **Séquencement** : code bloqué tant que hardening D2/D4 non livré (dépendance token durci).

> **Phase 0 terminée. En attente de validation avant de coder (Phase 1 — routeur unique).**
