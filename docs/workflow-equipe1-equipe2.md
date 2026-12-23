# Workflow unique : Équipe 1 (iOS 26+ Liquid Glass) & Équipe 2 (Tout le reste)

Ce document définit le **processus unique** à suivre à chaque ajout ou modification de bouton / écran dans NewKet, sans jamais mélanger les deux équipes.

---

## 1. Définition stricte des 2 équipes

| Équipe | Supports concernés | Détection autorisée | Interdit |
|--------|--------------------|---------------------|----------|
| **Équipe 1** | **Capacitor iOS 26+** | Swift : `#available(iOS 26.0, *)` <br> JS : `isLiquidGlassIOS()` / `window.isLiquidGlassIOS()` <br> CSS : `html.is-liquid-glass` (et `html.has-native-glass-header`) | `navigator.userAgent` <br> `isIOSCapacitor()` seul pour du Liquid Glass |
| **Équipe 2** | **Capacitor iOS < 26, Android, PWA, Web** | Comportement Web standard par défaut | Tout bouton natif SwiftUI/UIKit <br> Tout style Liquid Glass |

---

## 2. Règles techniques critiques (ne jamais casser)

1. **Source de vérité unique** : `#available(iOS 26.0, *)` dans `frontend/ios/App/App/SceneDelegate.swift`.
2. **Piège Capacitor 8** : le `WKUserScript` qui pose `window.__NEWKET_LIQUID_GLASS__` et `html.is-liquid-glass` doit rester dans `override open func webView(with frame: CGRect, configuration: WKWebViewConfiguration) -> WKWebView`.
3. **Au `.atDocumentStart`**, `document.documentElement` peut être `null` : conserver le `MutationObserver` de secours.
4. **Admin** : `/admin` utilise **exclusivement** `AdminNavbar`. `NativeHeaderButtons` doit ignorer `/admin`.
5. **Sécurité OTA (Capgo)** : si un ancien binaire iOS n'a pas le nouveau code Swift, le JS doit retomber proprement sur Équipe 2 (ou masquer un bouton Web **uniquement** si Swift confirme `{ shown: true }`).
6. **Menus latéraux / modales** : désactiver le flou `topEdgeEffect` (`setTopEdgeEffect({ hidden: true })`) dès qu'un menu latéral, tiroir ou modale est ouvert, puis le réactiver à la fermeture.

---

## 3. Procédure pour chaque nouveau bouton / écran

### Étape A — Équipe 1 (iOS 26+ uniquement)
1. **Swift** (`frontend/ios/App/App/NativeHeaderButtonsPlugin.swift` ou plugin dédié) :
   - Protéger toute méthode/vue par `guard #available(iOS 26.0, *)`.
   - Réutiliser `GlassCircleButton` (`UIGlassEffect` interactif + SF Symbol).
2. **JS** (`frontend/src/services/components-loader.js`) :
   - Garder toute logique native derrière `if (!isLiquidGlassIOS()) return;`.
   - Si le bouton remplace un bouton Web, poser la classe `html.has-native-...` **uniquement** quand Swift répond `{ shown: true }`.
3. **CSS** (`frontend/src/assets/css/style.css`) :
   - Toute règle Liquid Glass ou de masquage d'un bouton Web doit être préfixée par `html.is-liquid-glass`.

### Étape B — Équipe 2 (iOS < 26, Android, PWA, Web)
- Ne **pas** supprimer le bouton HTML standard.
- Ne **pas** utiliser de `onclick="..."` inline complexe (préférer `addEventListener` avec garde anti-doublon).
- Vérifier que le bouton reste visible, cliquable et propre sur Web / PWA / Android.

---

## 4. Vérifications avant commit & build

1. **JS** : `node --check frontend/src/services/components-loader.js`
2. **Swift / CSS** : vérifier l'équilibre des accolades `{}` et parenthèses `()`.
3. **Choix du déploiement** :
   - **Changement JS / CSS / HTML uniquement** → **OTA Capgo** (`node scripts/publish-ota.mjs` dans `frontend/`).
   - **Changement Swift (`.swift`, `Info.plist`, plugins natifs)** → **Build IPA** sur **Codemagic** (`codemagic.yaml`, `xcode: latest`, `mac_mini_m2`) puis installation via Sideloadly.
