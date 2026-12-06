# Roadmap & Améliorations Post-Lancement

## Applications Mobiles (Capacitor)
- [ ] **Mises à jour OTA (Live Update)** : Mettre en place un système de Live Update (comme Capawesome ou Ionic Appflow). Permet de pusher des correctifs HTML/CSS/JS directement sur les applications natives iOS et Android pour les utilisateurs sans passer par la validation des Stores Apple/Google. (Important pour la flexibilité, mais pas bloquant pour le lancement initial).

## Fonctionnalités Marketplace & Expérience Utilisateur
- [x] **Émission automatique de factures (Email & Plateforme)** : Déjà disponible pour les commandes `COMPLETED` (envoi automatique aux acheteurs et vendeurs + page `invoice-verify.html` avec QR code). *Évolution post-lancement (à la fin) : historique centralisé des factures et bouton "Télécharger en PDF".*
- [x] **Boîte à suggestions & Feedback (Simple / Rapide)** : Onglet dédié dans `support.html` permettant aux clients et fournisseurs d'émettre des avis et suggestions sur la plateforme, avec consultation et filtre côté Admin (`admin/support.html`).
- [x] **Statistiques Vendeurs & Plateforme (Moyen)** : Vue dédiée dans le dashboard vendeur (`vendor-dashboard.html` + `/api/analytics/vendor/performance-summary`) affichant ventes réussies vs échouées, articles les plus/moins vendus, plus/moins aimés, et statistiques globales de la plateforme.
- [x] **Négociation par montants uniquement (Complexe — Priorité sécurité prix)** : Bouton **Marchander** (chiffres uniquement, zéro texte libre) directement sur le devis (`customer-dashboard.html`), affichage *"Marchandage sollicité"* côté vendeur (`vendor-dashboard.html`), et recalcul sécurisé du total côté serveur (`POST /api/orders/:id/bargain-respond`).

## Sécurité & Infrastructure (Passage Supabase Pro)
- [ ] **Activer Leaked Password Protection (Supabase Auth)** : Dès le passage au plan **Supabase Pro**, activer *Prevent use of leaked passwords* (vérification HaveIBeenPwned) dans *Authentication > Sign In / Providers > Email*.
- [ ] **Vérifier le quota / facturation Supabase** : Contrôler le quota de l'organisation dans *Billing / Usage* (bandeau de restriction signalé pour le **9 décembre 2026**).
- [ ] **Séparer l'Administration dans une app mobile dédiée (sans site web public)** :
  - Déplacer le panel `/admin` hors du site web public et de l'app utilisateurs (zéro route `/admin` accessible côté clients/vendeurs) — **prioritaire car le chargement HTML actuel laisse encore un léger aperçu/flash avant la redirection**.
  - Distribution privée uniquement : **iOS App Store Unlisted** (non répertoriée, lien privé) + **Android APK privé / Test interne Google Play**.
  - **Rôles granulaires (RBAC) :** Super-Admin (accès total) + rôles par métier appliqués côté backend & RLS (équipe actuelle de 7 personnes, extensible) :
    - `super_admin` (Co-fondateur / Lead Dev) : accès total + gestion des comptes Admin & réception des OTP de validation.
    - `ceo` (1 CEO Fondateur) : vue d'ensemble, KPIs, comptabilité, litiges, validation stratégique.
    - `dev` (3 Devs dont 2 co-fondateurs) : diagnostics, logs, santé système, analytics techniques, sécurité.
    - `marketing` (3 Marketteurs) : promos, hero/bannières, newsletter, notifications, stats produits/trafic (sans accès payouts, KYC CNI ni comptabilité).
    - Rôles futurs selon expansion : `comptable`, `support`, `modération`, etc.
  - **Validation OTP centralisée :** lors de la connexion d'un membre de l'équipe Admin (ou enrôlement Passkey), envoyer le code OTP de validation **uniquement sur l'email personnel du Super-Admin** (validation humaine obligatoire avant accès), avec un **rate limit strict de 2 tentatives maximum**.
  - **Comptes individuels & révocation :** un compte par membre avec sa propre Passkey sur son téléphone, révocable instantanément en cas de perte ou de départ.
  - **Mises à jour (MAJs) & Tests devs :**
    - OTA dédié (`CapacitorUpdater` sur canal/bucket séparé `admin`) pour les MAJs HTML/CSS/JS instantanées sur les téléphones de l'équipe.
    - MAJs natives via App Store *Unlisted* (iOS) et piste *Test interne* Google Play / APK privé (Android).
    - Environnement Supabase de test (*Staging*) pour que les développeurs testent en local sans toucher à la production ni nécessiter l'OTP du Super-Admin.
