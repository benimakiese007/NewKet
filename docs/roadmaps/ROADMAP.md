# ROADMAP NEWKET 🚀

Ce document liste les prochaines grandes fonctionnalités (features) prévues pour faire évoluer la plateforme NewKet, booster la croissance et améliorer l'expérience utilisateur.

---

## 1. Intégration WhatsApp Automatisée
**Objectif :** Améliorer la communication et s'adapter aux habitudes locales.
*   **Pour l'acheteur :** Recevoir son reçu, la confirmation de sa commande et le suivi de livraison directement sur son numéro WhatsApp.
*   **Pour le vendeur :** Être alerté instantanément sur WhatsApp dès qu'une nouvelle vente est réalisée.
*   *Avantage : Communication instantanée, taux d'ouverture proche de 100% par rapport aux emails.*

## 2. Option de Négociation ("Faire une offre" — Montants uniquement)
**Objectif :** Digitaliser l'expérience du marchandage très ancrée dans la culture locale tout en empêchant les fuites de transactions hors plateforme.
*   **Concept :** Le vendeur peut activer l'option **"Négociable"** sur un article lors de sa publication. L'acheteur peut alors proposer un prix inférieur, et les deux parties échangent uniquement par **propositions chiffrées (nombres uniquement)** : offre, acceptation, refus ou contre-offre.
*   **Sécurité anti-fuite :** Aucun message texte libre n'est autorisé dans ce flux (uniquement des montants numériques), afin d'empêcher l'échange de numéros de téléphone ou de coordonnées externes.
*   *Statut : À implémenter (non disponible actuellement).*

## 3. Achat Groupé (Social Commerce)
**Objectif :** Créer de la viralité et faire baisser les coûts d'acquisition client.
*   **Concept :** Proposer une réduction spéciale sur un article si l'acheteur réussit à convaincre 1 ou 2 amis d'acheter le même produit dans un délai imparti (ex: 24h).
*   *Avantage : Les acheteurs partagent les liens NewKet dans leurs groupes WhatsApp pour débloquer leur réduction, ce qui génère du trafic gratuit et de nouvelles ventes.*

## 4. Section "NewKet Mall" (Boutiques Officielles)
**Objectif :** Créer un espace Premium pour les grandes marques et rassurer les clients sur l'authenticité.
*   **Concept :** Une zone VIP sur l'application réservée uniquement aux très grandes marques ou aux gros distributeurs certifiés. Les marchands pourraient payer un abonnement "Premium" pour obtenir ce badge de certification et cette visibilité exclusive.
*   *Avantage : Apporte un immense prestige à la plateforme et offre une nouvelle source de revenus (monétisation).*

## 5. Messagerie Interne (Chat Acheteur-Vendeur)
**Objectif :** Faciliter la communication entre les parties tout en évitant les fuites de transactions.
*   **Concept :** Un chat intégré directement sur la plateforme pour discuter d'un produit.
*   *Condition stratégique : L'intégration de cette fonctionnalité se fera **juste après avoir atteint un minimum de 1000 utilisateurs actifs**. Si elle est ajoutée trop tôt, d'autres utilisateurs pourraient s'en servir pour échanger leurs coordonnées et finaliser leurs transactions sur WhatsApp ou ailleurs en dehors de la plateforme.*

## 6. Système d'Avis et Évaluations avec Médias (Preuve Sociale)
**Objectif :** Instaurer une confiance totale entre acheteurs et vendeurs.
*   **Concept :** Permettre aux acheteurs de laisser une note, un avis écrit, et surtout de publier une photo ou une courte vidéo du produit reçu.
*   *Avantage : Dans le e-commerce, la preuve visuelle laissée par d'autres clients est le meilleur argument de vente. Cela rassure instantanément sur l'authenticité et la qualité.*

## 7. Programme de Fidélité & Gamification (Points NewKet)
**Objectif :** Maximiser la rétention et encourager les achats récurrents.
*   **Concept :** Les utilisateurs gagnent des points à chaque action (achat, parrainage, dépôt d'un avis avec photo, ou simplement connexion régulière). Ces points sont convertibles en petites réductions.
*   *Avantage : Crée une habitude d'utilisation de l'application et fidélise la clientèle sur le long terme.*

## 8. Programme d'Affiliation / Ambassadeurs
**Objectif :** Externaliser le marketing et acquérir des clients à moindre coût.
*   **Concept :** Permettre à n'importe quel utilisateur (ou influenceur) de générer un lien d'affiliation vers un produit. Si une vente est réalisée via ce lien (partagé sur TikTok, WhatsApp, etc.), l'ambassadeur touche une petite commission.
*   *Avantage : Transformation de la base d'utilisateurs en une force de vente décentralisée et motivée.*

## 9. Limites de Prix Produit (Min/Max)
**Objectif :** Garantir la cohérence du catalogue et protéger la réputation de la plateforme.
*   **Concept :** Définir et implémenter un montant minimum et un montant maximum qu'un vendeur peut saisir lors de la publication d'un produit.
*   **Pourquoi :** Éviter les prix aberrants (ex: 0.01$ ou 999 999$) qui nuisent à la confiance des acheteurs et à la crédibilité de la marketplace.
*   **Références marché :**
    - **Amazon** : Minimum ~0,50$ (lié aux frais de référencement), Maximum plafonné automatiquement.
    - **Vinted / Jumia / Alibaba / Cdiscount** : Aucune limite technique stricte, mais contrôles qualité automatiques.
*   **À définir par l'équipe :** Les valeurs exactes (ex: Min = 500 CDF / Max = 10 000 USD) selon le contexte marché congolais.
*   *Priorité : Court terme — à implémenter lors de la finalisation du formulaire de publication (`publish.html`).*

## 10. Live Updates (Mises à jour transparentes pour l'App Mobile)
**Objectif :** Permettre le déploiement instantané des corrections et améliorations sur les téléphones des utilisateurs sans exiger une mise à jour depuis les Stores.
*   **Concept :** Intégration d'un système type Ionic Appflow ou EAS Update / CodePush pour envoyer les modifications de code de la PWA (HTML, CSS, JS) directement "Over The Air" (OTA) aux applications mobiles natives (via Capacitor).
*   *Avantage : Réactivité maximale pour corriger des bugs et déployer de nouvelles fonctionnalités, tout en évitant les processus de validation parfois longs d'Apple (App Store) et de Google (Play Store).*

---

## 11. Notifications Push PWA — Demande Automatique au Bon Moment
**Objectif :** Maximiser le taux d'activation des notifications push en demandant l'autorisation au moment où l'engagement de l'utilisateur est le plus fort.

**Problème actuel :** La demande de permission est cachée dans le Dashboard — la majorité des users ne l'activent jamais.

**Logique retenue (Approche combinée intelligente) :**
1. L'user installe la PWA → on stocke un flag local `pwaJustInstalled = true`
2. L'user se connecte pour la première fois après l'installation → on demande automatiquement la permission push
3. Si l'user **accepte** → on sauvegarde le token push lié à son compte
4. Si l'user **refuse** → on stocke un flag `notifAsked = true` pour ne plus re-demander automatiquement

**Dashboard (conservé) :**
- Affiche l'état actuel : Notifications activées ✅ / désactivées ❌
- Bouton pour activer si l'user avait refusé au départ et change d'avis
- Bouton pour désactiver si l'user veut couper les notifs

**Flags à gérer :**

| Flag | Stockage | Usage |
|---|---|---|
| `pwaJustInstalled` | `localStorage` | Détecter une installation fraîche |
| `notifAsked` | `localStorage` | Éviter les demandes répétées |
| Token push | Base de données | Associer l'appareil au compte user |

**Cas limites traités :**
- User installe sans être connecté → la demande attend le login
- User désinstalle et réinstalle → `localStorage` vidé → flow se relance naturellement
- User change d'appareil → flag absent → flow se relance

*Priorité : À implémenter après stabilisation des fonctionnalités core.*

---

## 12. Scalabilité Analytics & Télémétrie Haute Charge (10 000+ utilisateurs)
**Objectif :** Éviter les erreurs 429 (Too Many Requests) et garantir la capture fidèle de toutes les métriques sans saturer le serveur lors des pics de trafic.

**Problème identifié :**
Le rate limiter actuel sur `/api/analytics/events` bride à 20 requêtes par 15 minutes par IP (`analyticsLimiter`). Sur les réseaux mobiles en RDC (CGNAT : plusieurs utilisateurs partageant la même IP publique cellulaire) ou lors d'une session active avec suivi en direct, cette limite est franchie trop vite, générant des erreurs 429 et des pertes d'événements de tracking.

**Solutions retenues :**
1. **Batching côté Frontend (Méthode standard e-commerce) :**
   * Regrouper les événements (`page_view`, `click`, `heartbeat`) dans un tampon (buffer mémoire local).
   * Envoi groupé par paquet (`POST /api/analytics/events/batch`) toutes les 30 à 60 secondes ou au déchargement de la page (`navigator.sendBeacon`).
   * Division par 10 à 20 du nombre de requêtes HTTP entrantes sur le backend Express / Vercel.
2. **Identification par Session / Utilisateur plutôt que par IP brute :**
   * Baser le rate-limiting sur le couple `sessionId` / `userId` (ou empreinte de session) pour éviter que des centaines d'utilisateurs sur une même antenne 4G (Airtel, Vodacom, Orange) ne partagent et ne saturent le même quota IP.
3. **Ajustement réaliste des seuils de protection :**
   * Rehausser le plafond du rate limiter pour les événements de télémétrie (ex: 300 à 600 requêtes / 15 min par session active) au lieu du seuil anti-bruteforce actuel de 20 requêtes / 15 min.

*Priorité : Préparation montée en charge / scaling.*

---

## 13. Émission Automatique de Factures (Ventes Réussies) — ✅ Déjà Disponible
**Objectif :** Garantir une preuve d'achat et de vente certifiée pour chaque transaction finalisée (`COMPLETED`), par email et directement sur la plateforme.
*   **État actuel (Implémenté) :**
    *   **Emails automatiques :** Dès qu'une commande passe au statut `COMPLETED`, le backend (`order-workflow.js` / `order.controller.js`) envoie automatiquement la facture par email à l'acheteur (`sendOrderInvoice`) et au vendeur (`sendVendorSaleInvoice`) via `emailService.js`.
    *   **Consultation & Vérification en ligne :** Page dédiée `invoice-verify.html` avec QR code unique (`invoice-qr.js`) et vérification sécurisée via `/api/payments/verify/:order_id`.
*   **Évolutions possibles (Roadmap) :** Centralisation d'un onglet "Mes Factures" (téléchargement PDF natif / filtrage par période) dans le dashboard client et vendeur.

---

## 14. Statistiques Avancées Fournisseurs & Plateforme
**Objectif :** Donner aux vendeurs une visibilité complète sur leurs performances commerciales et sur les tendances globales de la plateforme NewKet.
*   **État actuel :** Le dashboard vendeur (`vendor-dashboard.html`) dispose déjà des vues boutique (`/api/analytics/vendor/shop-metrics`), mais pas encore du détail complet des ventes et classements produits ni des métriques globales plateforme.
*   **Fonctionnalités à ajouter :**
    *   **Statistiques Vendeur :** Nombre de ventes réussies vs échouées (annulées/expirées), article le plus vendu et le moins vendu, article le plus aimé et le moins aimé (basé sur les favoris/likes).
    *   **Statistiques Plateforme (agrégées/anonymisées) :** Tendances globales de la marketplace accessibles aux fournisseurs (top catégories, volume global de ventes réussies, produits les plus populaires sur NewKet).

---

## 15. Onglet Feedback & Boîte à Suggestions (Clients & Fournisseurs)
**Objectif :** Permettre aux clients et aux fournisseurs de partager facilement leurs avis, idées et suggestions d'amélioration sur la plateforme NewKet.
*   **État actuel :** La page `support.html` couvre uniquement le support technique et les litiges de commande.
*   **Concept :**
    *   Ajouter un onglet dédié **"Feedback / Boîte à suggestions"** accessible depuis l'espace client, le dashboard vendeur et la navigation.
    *   Permettre de soumettre une suggestion catégorisée (UX/Interface, Nouvelle fonctionnalité, Paiement/Livraison, Amélioration vendeur), avec possibilité de suivre le statut côté admin.

---
## 16. Deep Linking & Universal Links (Liens Mails → App Mobile)
**Objectif :** Permettre aux liens HTTPS (`https://newket.vercel.app/...`) contenus dans les emails transactionnels d'ouvrir directement l'application mobile native (Android / iOS) lorsqu'elle est installée, avec fallback automatique sur le site web sinon.
*   **Phase Android :**
    *   Ajouter `<intent-filter android:autoVerify="true">` pour `https://newket.vercel.app` dans `frontend/android/app/src/main/AndroidManifest.xml` (`frontend/public/.well-known/assetlinks.json` est déjà prêt).
    *   Router les URLs `https://newket.vercel.app/...` reçues via `appUrlOpen` dans `frontend/src/services/app.js`.
*   **Phase iOS (dès ouverture du compte Apple Developer) :**
    *   Ajouter le **Apple Team ID** dans `frontend/public/.well-known/apple-app-site-association` (`<TEAM_ID>.cd.newket.app`).
    *   Ajouter `applinks:newket.vercel.app` dans `frontend/ios/App/App/App.entitlements`.
    *   Gérer les Universal Links HTTPS dans `frontend/ios/App/App/SceneDelegate.swift`.

---
## 17. Réactivation de NewKet Lens (Recherche Visuelle & Détection d'Objets)
**Objectif :** Réactiver le bouton de recherche visuelle (`#lens-btn`) sur tous les supports dès le passage sur une infrastructure payante et fiable.

*   **Pourquoi Lens est actuellement masqué :**
    *   Le service backend `ai-service` (`https://newket.onrender.com/analyze`, service Render `NewKet` plan **Free** 512 MiB RAM / 0.1 vCPU) consomme déjà ~321 MiB au repos et monte à ~469 MiB (91,6 % de la RAM) après seulement 2 requêtes, avec un risque élevé d'OOM Kill.
    *   L'inférence PyTorch CPU prend entre **8,2 s et 17,1 s** par image, alors que `frontend/src/pages/lens.html` coupe la requête à **6 s** (`AbortSignal.timeout(6000)`), provoquant un fallback systématique sur le point blanc central.
    *   Le modèle `yolov8n.pt` (COCO 80 classes) ne reconnaît pas la majorité des articles e-commerce (vêtements, chaussures, montres, bijoux, cosmétiques).
*   **Comment démasquer l'interface (3 fichiers marqués `masqué temporairement`) :**
    1. `frontend/src/partials/header.html` : retirer `hidden`, `style="display:none !important;"` et `aria-hidden="true"` sur `#lens-btn`, et remettre `style="padding-right: 40px;"` sur `#searchInput`.
    2. `frontend/src/services/components-loader.js` : mêmes attributs à retirer sur `#lens-btn` dans `HEADER_HTML` (+ `tabindex="0"`), et remettre `style="padding-right: 40px;"` sur `#searchInput`.
    3. `frontend/index.html` : mêmes attributs à retirer sur `#lens-btn` (+ `tabindex="0"`), et remettre `pr-12` sur le conteneur `.search-input`.
*   **Améliorations techniques à faire lors de la réactivation :**
    *   **Infra / Runtime :** Passer le service Render `ai-service` sur un plan payant (minimum 1–2 Go RAM + CPU dédié) et/ou exporter YOLO en **ONNX Runtime** pour diviser la latence et la RAM par 3 à 5.
    *   **Upload léger :** Redimensionner/compresser l'image côté navigateur (max 480–640 px JPEG) avant l'envoi à `/analyze`.
    *   **Orientation mobile :** Ajouter `ImageOps.exif_transpose(image)` dans `ai-service/main.py` avant l'inférence YOLO pour éviter le décalage des bounding boxes sur iOS/Android.
    *   **Détection e-commerce :** Remplacer `yolov8n.pt` (COCO) par un modèle *open-vocabulary* (ex: **YOLO-World**) ou spécialisé mode/retail, et/ou ajouter un **cadre de recadrage manuel** façon Google Lens dans `frontend/src/pages/lens.html` en complément des points automatiques.

---
## 18. Swipe-to-Close des Tiroirs sur `index` (Équipe 2 iOS / iPhone XR)
**Objectif :** Garantir la fermeture par geste swipe depuis le bord gauche sur les tiroirs (**Panier**, **Favoris**, **Notifications**, **Menu**) depuis `index` sur Équipe 2 iOS (`iOS < 26`).
*   **État actuel :**
    *   Sur Équipe 1 (`iOS 26+`), le swipe-to-close des tiroirs fonctionne.
    *   Sur Équipe 2 iOS (testé sur iPhone XR `414×896`), le swipe-to-close fonctionne sur les autres pages mais pas encore sur `index` (testé jusqu'à `1.0.83s`).
    *   L'OTA `1.0.83t` passe les écouteurs `touchstart`/`touchend` en `capture: true` avec une zone bord gauche élargie à `40px` (`frontend/src/services/components-loader.js`).
*   **À vérifier / finaliser :** Tester `1.0.83t` sur iPhone XR (et vérifier la présence du log `[DrawerSwipe] close type=...` sur `index`).

---
*Note technique : Conformément aux directives de sécurité et de simplification, NewKet ne gère pas de système de "Wallet" (portefeuille interne) stockant l'argent des utilisateurs sur la plateforme à long terme. Tous les flux passent directement par le système de paiement et le séquestre.*
