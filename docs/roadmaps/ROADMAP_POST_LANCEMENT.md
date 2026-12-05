# Roadmap & Améliorations Post-Lancement

## Applications Mobiles (Capacitor)
- [ ] **Mises à jour OTA (Live Update)** : Mettre en place un système de Live Update (comme Capawesome ou Ionic Appflow). Permet de pusher des correctifs HTML/CSS/JS directement sur les applications natives iOS et Android pour les utilisateurs sans passer par la validation des Stores Apple/Google. (Important pour la flexibilité, mais pas bloquant pour le lancement initial).

## Fonctionnalités Marketplace & Expérience Utilisateur
- [x] **Émission automatique de factures (Email & Plateforme)** : Déjà disponible pour les commandes `COMPLETED` (envoi automatique aux acheteurs et vendeurs + page `invoice-verify.html` avec QR code). *Évolution post-lancement : historique centralisé et export PDF.*
- [ ] **Négociation par montants uniquement** : Option "Négociable" par article permettant aux acheteurs et vendeurs d'échanger uniquement des propositions chiffrées (offre / contre-offre en nombre, sans texte libre).
- [ ] **Statistiques Vendeurs & Plateforme** : Accès pour les fournisseurs à leurs ventes réussies/échouées, articles les plus/moins vendus, articles les plus/moins aimés, ainsi qu'aux statistiques agrégées de la plateforme.
- [ ] **Onglet Feedback & Boîte à suggestions** : Espace dédié permettant aux clients et fournisseurs de soumettre leurs avis et suggestions d'amélioration sur la plateforme.

## Sécurité & Infrastructure (Passage Supabase Pro)
- [ ] **Activer Leaked Password Protection (Supabase Auth)** : Dès le passage au plan **Supabase Pro**, activer *Prevent use of leaked passwords* (vérification HaveIBeenPwned) dans *Authentication > Sign In / Providers > Email*.
- [ ] **Vérifier le quota / facturation Supabase** : Contrôler le quota de l'organisation dans *Billing / Usage* (bandeau de restriction signalé pour le **9 décembre 2026**).
- [ ] **Séparer l'Administration dans une app dédiée** : Déplacer le panel `/admin` vers un domaine/application séparé et supprimer complètement les routes `/admin` du site web public et de l'application mobile utilisateurs.
