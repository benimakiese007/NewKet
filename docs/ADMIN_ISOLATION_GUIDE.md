# Guide de Déploiement & Bascule — NewKet ControlAdmin

Ce guide explique comment déployer le centre d'administration isolé sur un **2ᵉ projet Vercel gratuit** dès maintenant (sans domaine acheté), puis comment migrer en 1 clic vers `newket.market` et `controladmin.newket.market`.

---

## 1. Créer le 2ᵉ projet Vercel (Gratuit)

1. Va sur **Vercel → Add New → Project** et importe le **même dépôt GitHub** (`benimakiese007/NOVA-V2`).
2. Nomme le projet **`newket-controladmin`** (il aura l'URL `https://newket-controladmin.vercel.app`).
3. Dans **Build & Development Settings** :
   * **Root Directory** : `.` (racine du repo, ou configure `frontend` avec `NEWKET_APP_TARGET=admin`)
   * **Install Command** : `npm run install:all`
   * **Build Command** : `cd frontend && NEWKET_APP_TARGET=admin npm run build`
   * **Output Directory** : `frontend/dist`
4. Dans **Environment Variables** du projet `newket-controladmin`, ajoute :
   * Toutes les variables Supabase / Brevo / Sentry déjà présentes sur `newket`.
   * `NEWKET_APP_TARGET` = `admin`
   * `SUPER_ADMIN_EMAIL` = `benimakiese1234@gmail.com`
   * `ADMIN_SESSION_SECRET` = *(génère une chaîne aléatoire de 64 caractères)*
   * `ADMIN_OTP_TTL_MINUTES` = `10`
   * `ADMIN_ENFORCE_STRICT_SESSION` = `true` *(force le Double OTP + cookie `HttpOnly` sur ce domaine)*
5. Déploie le projet.

---

## 2. Tester avant la bascule finale

Sur `https://newket-controladmin.vercel.app/login` :
1. Connecte-toi avec `benimakiese1234@gmail.com` + ton mot de passe → saisis le code OTP reçu par email.
2. Ouvre **Équipe & RBAC** → clique sur **"Régénérer mes 8 codes de secours"** et note-les hors-ligne (papier / gestionnaire de mots de passe).
3. Ajoute un collaborateur test, vérifie qu'un **nouvel appareil** déclenche bien l'**OTP 1 (collaborateur) + OTP 2 (Super Admin)**.
4. Vérifie qu'une reconnexion depuis le même navigateur ne demande plus que l'**OTP 1**.
5. Teste la suspension, la révocation d'appareil et la suppression d'un poste.

---

## 3. Bascule finale (après ton feu vert)

Une fois que tout est validé sur `newket-controladmin.vercel.app` :
* On retire `/admin` de `vercel.json` et du build public (`frontend/vite.config.js`).
* `newket.vercel.app/admin` renverra `404` et l'app mobile Capacitor n'embarquera plus aucune page admin.

---

## 4. Migration future vers `newket.market` (quand tu achètes le domaine)

1. Sur le projet **Marketplace** (`new-ket`) → **Settings → Domains** → ajoute `newket.market` et `www.newket.market`.
2. Sur le projet **Admin** (`newket-controladmin`) → **Settings → Domains** → ajoute `controladmin.newket.market`.
3. Chez ton registrar DNS, ajoute l'enregistrement `CNAME` `controladmin` → `cname.vercel-dns.com` (gratuit).
4. Zéro code à réécrire : `controladmin.newket.market` est déjà autorisé dans le CORS du backend (`backend/src/server.js`).
