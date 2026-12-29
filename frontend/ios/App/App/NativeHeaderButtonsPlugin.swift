import UIKit
import Capacitor

// MARK: - PassthroughOverlayView

class PassthroughOverlayView: UIView {
    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        let hitView = super.hitTest(point, with: event)
        return hitView === self ? nil : hitView
    }
}

// MARK: - Plugin Declaration

@objc(NativeHeaderButtonsPlugin)
public class NativeHeaderButtonsPlugin: CAPPlugin, CAPBridgedPlugin {

    public let identifier = "NativeHeaderButtonsPlugin"
    public let jsName = "NativeHeaderButtons"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getVisualDiagnostics", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "isGlassAvailable", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "show",      returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "hide",      returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "update",    returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "showClose", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "hideClose", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setTopEdgeEffect", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "showSearch", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "hideSearch", returnType: CAPPluginReturnPromise),
    ]

    @objc func getVisualDiagnostics(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let root = self.bridge?.viewController?.view, root.window != nil else {
                call.resolve([
                    "available": false,
                    "glassViews": 0,
                    "headerButtons": 0,
                    "headerVisible": false,
                    "iosVersion": UIDevice.current.systemVersion
                ])
                return
            }
            func visible(_ view: UIView) -> Bool {
                guard !view.isHidden, view.alpha > 0.05 else { return false }
                if let parent = view.superview { return visible(parent) }
                return true
            }
            var glassViews = 0
            var headerButtons = 0
            func visit(_ view: UIView) {
                guard visible(view) else { return }
                if view is GlassCircleButton { headerButtons += 1 }
                if #available(iOS 26.0, *), let effect = view as? UIVisualEffectView,
                   effect.effect is UIGlassEffect { glassViews += 1 }
                view.subviews.forEach(visit)
            }
            visit(root)

            var liquidGlassAvailable = false
            var topEdgeStyle = "unavailable"
            var topEdgeHidden = true
            if #available(iOS 26.0, *) {
                liquidGlassAvailable = true
                if let scrollView = self.bridge?.webView?.scrollView {
                    topEdgeHidden = scrollView.topEdgeEffect.isHidden
                    switch scrollView.topEdgeEffect.style {
                    case .soft: topEdgeStyle = "soft"
                    case .hard: topEdgeStyle = "hard"
                    default:    topEdgeStyle = "automatic"
                    }
                }
            }

            let overlayVisible = self.overlayView.map { visible($0) } ?? false
            call.resolve([
                "available": true,
                "liquidGlassAvailable": liquidGlassAvailable,
                "iosVersion": UIDevice.current.systemVersion,
                "glassViews": glassViews,
                "headerButtons": headerButtons,
                "headerVisible": overlayVisible,
                "topEdgeStyle": topEdgeStyle,
                "topEdgeHidden": topEdgeHidden,
                "nativeScrollEdge": self.scrollEdgeInteraction != nil,
                "titleText": self.currentConfig?.title ?? "",
                "subtitleText": self.currentConfig?.subtitle ?? "",
                "showLeft": self.currentConfig?.showLeft ?? false,
                "showRight": self.currentConfig?.showRight ?? false
            ])
        }
    }

    @objc func isGlassAvailable(_ call: CAPPluginCall) {
        if #available(iOS 26.0, *) {
            call.resolve(["available": true, "nativeScrollEdge": true])
        } else {
            call.resolve(["available": false, "nativeScrollEdge": false])
        }
    }

    public struct HeaderButtonConfig: Equatable {
        public let showLeft: Bool
        public let showRight: Bool
        public let showHome: Bool
        public let leftIcon: String
        public let leftText: String?
        public let rightIcon: String
        public let title: String?
        public let subtitle: String?

        public init(
            showLeft: Bool,
            showRight: Bool,
            leftIcon: String,
            rightIcon: String,
            title: String?,
            subtitle: String?,
            showHome: Bool = false,
            leftText: String? = nil
        ) {
            self.showLeft = showLeft
            self.showRight = showRight
            self.showHome = showHome
            self.leftIcon = leftIcon
            self.leftText = leftText
            self.rightIcon = rightIcon
            self.title = title
            self.subtitle = subtitle
        }

        public static func == (lhs: HeaderButtonConfig, rhs: HeaderButtonConfig) -> Bool {
            return lhs.showLeft == rhs.showLeft &&
                   lhs.showRight == rhs.showRight &&
                   lhs.showHome == rhs.showHome &&
                   lhs.leftIcon == rhs.leftIcon &&
                   lhs.leftText == rhs.leftText &&
                   lhs.rightIcon == rhs.rightIcon &&
                   lhs.title == rhs.title &&
                   lhs.subtitle == rhs.subtitle
        }
    }

    private var overlayView: UIView?
    private var closeOverlayView: PassthroughOverlayView?
    private var closeButton: GlassCircleButton?
    private var actionButton: GlassCircleButton?
    private var currentActionType: String?
    private var currentConfig: HeaderButtonConfig?
    private var pendingConfig: HeaderButtonConfig?
    private var isSwipeInProgress: Bool = false
    private var scrollObservation: NSKeyValueObservation?
    private var urlObservation: NSKeyValueObservation?
    private var topEdgeEffectHidden: Bool = false
    private var scrollEdgeInteraction: AnyObject?

    // MARK: - Interactive Transition Lifecycle (Swipe-to-Back Apple Music / WhatsApp)

    public func beginInteractiveSwipe() {
        assert(Thread.isMainThread, "Must be called synchronously on main thread")
        self.isSwipeInProgress = true
        self.pendingConfig = nil
    }

    public func updateInteractiveSwipe(progress: CGFloat) {
        // Les boutons restent fermement fixés à l'écran (position stable x=0, y=0)
    }

    public func endInteractiveSwipe(committed: Bool) {
        assert(Thread.isMainThread, "Must be called on main thread")
        self.isSwipeInProgress = false
        if committed {
            // Transition validée à 100% : passage de relais avec morphing vers les boutons de Z
            if let target = self.pendingConfig {
                self.pendingConfig = nil
                if #available(iOS 26.0, *) {
                    self.applyConfig(target, animated: true)
                }
            }
        } else {
            // Transition annulée (feinte) :
            // La demande de Z est immédiatement purgée, l'écran Y reste l'unique maître
            self.pendingConfig = nil
        }
    }

    // MARK: - applyConfig (Morphing & Elastic Spring)

    @available(iOS 16.0, *)
    private func applyConfig(_ config: HeaderButtonConfig, animated: Bool) {
        guard let vc = self.bridge?.viewController,
              let root = vc.view else { return }

        if let current = self.currentConfig, current == config, self.overlayView != nil {
            return
        }

        self.currentConfig = config

        if !config.showLeft && !config.showRight {
            if let overlay = self.overlayView {
                if animated {
                    UIView.animate(withDuration: 0.20, delay: 0, options: [.beginFromCurrentState]) {
                        overlay.alpha = 0
                    } completion: { _ in
                        if self.overlayView === overlay {
                            if self.currentConfig?.showLeft == true || self.currentConfig?.showRight == true {
                                return
                            }
                            self.overlayView = nil
                        }
                        if #available(iOS 26.0, *),
                           let interaction = self.scrollEdgeInteraction as? UIScrollEdgeElementContainerInteraction,
                           interaction.view === overlay {
                            overlay.removeInteraction(interaction)
                            self.scrollEdgeInteraction = nil
                        }
                        overlay.removeFromSuperview()
                    }
                } else {
                    if #available(iOS 26.0, *),
                       let interaction = self.scrollEdgeInteraction as? UIScrollEdgeElementContainerInteraction,
                       interaction.view === overlay {
                        overlay.removeInteraction(interaction)
                        self.scrollEdgeInteraction = nil
                    }
                    overlay.removeFromSuperview()
                    self.overlayView = nil
                }
            }
            return
        }

        if let existing = self.overlayView as? NativeHeaderButtonsView {
            existing.alpha = 1.0
            if #available(iOS 26.0, *) {
                self.setupScrollEdgeEffectIfNeeded(on: existing)
            }
            existing.update(
                showLeft: config.showLeft,
                showRight: config.showRight,
                showHome: config.showHome,
                leftIcon: config.leftIcon,
                leftText: config.leftText,
                rightIcon: config.rightIcon,
                title: config.title,
                subtitle: config.subtitle,
                animated: animated
            )
        } else {
            self.overlayView?.removeFromSuperview()
            self.overlayView = nil

            let overlay = NativeHeaderButtonsView(
                showLeft: config.showLeft,
                showRight: config.showRight,
                showHome: config.showHome,
                leftIcon: config.leftIcon,
                leftText: config.leftText,
                rightIcon: config.rightIcon,
                title: config.title,
                subtitle: config.subtitle
            )
            overlay.translatesAutoresizingMaskIntoConstraints = false

            overlay.onLeftTap = { [weak self] in
                if overlay.isSearchActive {
                    overlay.setSearchActive(false, animated: true)
                    self?.notifyListeners("searchClose", data: [:])
                    return
                }
                if let text = overlay.leftTextValue, !text.isEmpty {
                    self?.notifyListeners("homeTap", data: [:])
                    return
                }
                let icon = overlay.leftIconName
                if icon == "house" {
                    self?.notifyListeners("homeTap", data: [:])
                } else if icon.contains("chevron") || icon.contains("arrow") {
                    self?.notifyListeners("backTap", data: ["icon": icon])
                } else {
                    self?.notifyListeners("burgerTap", data: ["icon": icon])
                }
            }
            overlay.onHomeTap = { [weak self] in
                self?.notifyListeners("homeTap", data: [:])
            }
            overlay.onRightTap = { [weak self] in
                self?.notifyListeners("rightTap", data: [:])
            }
            overlay.onSearchChange = { [weak self] query in
                self?.notifyListeners("searchChange", data: ["query": query])
            }
            overlay.onSearchSubmit = { [weak self] query in
                self?.notifyListeners("searchSubmit", data: ["query": query])
            }
            overlay.onSearchClose = { [weak self] in
                self?.notifyListeners("searchClose", data: [:])
            }

            root.addSubview(overlay)

            NSLayoutConstraint.activate([
                overlay.topAnchor.constraint(equalTo: root.topAnchor),
                overlay.leadingAnchor.constraint(equalTo: root.leadingAnchor),
                overlay.trailingAnchor.constraint(equalTo: root.trailingAnchor),
            ])

            if animated {
                overlay.alpha = 0
                overlay.transform = CGAffineTransform(scaleX: 0.94, y: 0.94)
                UIView.animate(withDuration: 0.24, delay: 0.02, usingSpringWithDamping: 0.75, initialSpringVelocity: 0.5, options: [.allowUserInteraction, .beginFromCurrentState]) {
                    overlay.alpha = 1.0
                    overlay.transform = .identity
                }
            } else {
                overlay.alpha = 1.0
            }

            self.overlayView = overlay
            self.setupScrollObserverIfNeeded()
            if #available(iOS 26.0, *) {
                self.setupScrollEdgeEffectIfNeeded(on: overlay)
            }
            self.updateScrollBackdropAlpha()
        }
    }

    @available(iOS 26.0, *)
    private func setupScrollEdgeEffectIfNeeded(on overlay: NativeHeaderButtonsView) {
        guard let scrollView = self.bridge?.webView?.scrollView else { return }
        scrollView.topEdgeEffect.style = .soft
        scrollView.topEdgeEffect.isHidden = self.topEdgeEffectHidden

        if let existing = self.scrollEdgeInteraction as? UIScrollEdgeElementContainerInteraction {
            if existing.view === overlay {
                existing.scrollView = scrollView
                existing.edge = .top
                return
            }
            existing.view?.removeInteraction(existing)
            self.scrollEdgeInteraction = nil
        }

        let interaction = UIScrollEdgeElementContainerInteraction()
        interaction.scrollView = scrollView
        interaction.edge = .top
        overlay.addInteraction(interaction)
        self.scrollEdgeInteraction = interaction
    }

    private func setupScrollObserverIfNeeded() {
        setupUrlObserverIfNeeded()
        guard scrollObservation == nil, let scrollView = self.bridge?.webView?.scrollView else { return }
        scrollObservation = scrollView.observe(\.contentOffset, options: [.new]) { [weak self] _, _ in
            DispatchQueue.main.async {
                self?.updateScrollBackdropAlpha()
            }
        }
    }

    private func setupUrlObserverIfNeeded() {
        guard urlObservation == nil, let webView = self.bridge?.webView else { return }
        urlObservation = webView.observe(\.url, options: [.new]) { [weak self] webView, _ in
            DispatchQueue.main.async {
                guard let url = webView.url else { return }
                self?.synchronizeHeader(for: url)
            }
        }
        if let currentUrl = webView.url {
            synchronizeHeader(for: currentUrl)
        }
    }

    private static func nativeTitle(for path: String) -> String {
        if path.isEmpty || path == "/" || path.hasSuffix("/index.html") { return "Accueil" }
        if path.contains("/login") { return "Connexion" }
        if path.contains("/reset-password") { return "Mot de passe" }
        if path.contains("/achat") { return "Achat" }
        if path.contains("/publish") || path.contains("/vendre") { return "Vendre" }
        if path.contains("/catalog") { return "Catalogue" }
        if path.contains("/shops") { return "Boutiques" }
        if path.contains("/shop") { return "Boutique" }
        if path.contains("/product") { return "Produit" }
        if path.contains("/seller") { return "Vendeur" }
        if path.contains("/promo") { return "Promotions" }
        if path.contains("/favorites") { return "Favoris" }
        if path.contains("/notifications") { return "Notifications" }
        if path.contains("/settings") { return "Paramètres" }
        if path.contains("/support") { return "Support" }
        if path.contains("/faq") { return "FAQ" }
        if path.contains("/about") { return "À propos" }
        if path.contains("/privacy") { return "Confidentialité" }
        if path.contains("/terms") { return "Conditions" }
        if path.contains("/mentions-legales") { return "Mentions légales" }
        if path.contains("/invoice-verify") { return "Vérification" }
        if path.contains("/lens") { return "Recherche visuelle" }
        if path.contains("vendor-dashboard") { return "Espace Vendeur" }
        if path.contains("customer-dashboard") { return "Mon Espace" }
        return ""
    }

    private func synchronizeHeader(for url: URL) {
        guard #available(iOS 26.0, *),
              let headerView = self.overlayView as? NativeHeaderButtonsView else { return }
        // Ne jamais réafficher le header derrière un tiroir/modale ouvert
        guard self.closeOverlayView == nil else { return }

        let path = url.path.lowercased()
        let isAdmin = path.contains("/admin") || path.contains("/pages/admin")
        let isMinimal = path.contains("/choose-role") || path.contains("/payment-success") || path.contains("/payment-cancel")
        let isLogin = path.contains("/login")

        let hideTopEdge = isAdmin || isMinimal || isLogin
        self.topEdgeEffectHidden = hideTopEdge
        self.bridge?.webView?.scrollView.topEdgeEffect.isHidden = hideTopEdge

        if isAdmin || isMinimal {
            headerView.alpha = 0
            return
        }
        let isAchat = path.contains("/achat")
        let isPublish = path.contains("/publish") || path.contains("/vendre")
        let isDashboard = path.contains("-dashboard") || path.contains("dashboard")

        let showLeft = true
        let showRight = !(isLogin || isAchat || isPublish)
        let showHome = isDashboard
        let leftIcon = isLogin ? "house" : ((isAchat || isPublish) ? "chevron.backward" : "line.3.horizontal")
        let rightIcon = isDashboard ? "rectangle.portrait.and.arrow.right" : "magnifyingglass"

        // Préserver "Inscription" tant que l'utilisateur est sur /login
        let computedTitle = NativeHeaderButtonsPlugin.nativeTitle(for: path)
        let titleToApply: String? = (isLogin && self.currentConfig?.title == "Inscription") ? nil : computedTitle

        headerView.alpha = 1
        headerView.isUserInteractionEnabled = true
        headerView.superview?.bringSubviewToFront(headerView)
        self.currentConfig = HeaderButtonConfig(
            showLeft: showLeft,
            showRight: showRight,
            leftIcon: leftIcon,
            rightIcon: rightIcon,
            title: titleToApply ?? self.currentConfig?.title,
            subtitle: nil
        )
        headerView.update(
            showLeft: showLeft,
            showRight: showRight,
            showHome: showHome,
            leftIcon: leftIcon,
            leftText: "",
            rightIcon: rightIcon,
            title: titleToApply,
            subtitle: nil
        )
    }

    private func updateScrollBackdropAlpha() {
        guard #available(iOS 16.0, *),
              let headerView = self.overlayView as? NativeHeaderButtonsView else { return }
        // Désactivé : le Scroll Edge Effect natif iOS 26 (UIScrollEdgeElementContainerInteraction + .soft)
        // remplace le flou custom scrollBackdrop (avec repli CSS #nk-ios26-scroll-blur si indisponible).
        headerView.setScrollBlurAlpha(0)
    }

    // MARK: - show

    @objc func show(_ call: CAPPluginCall) {
        guard #available(iOS 26.0, *) else {
            call.resolve(["shown": false])
            return
        }

        let opts: [AnyHashable: Any] = call.options ?? [:]
        let hasLeftTextKey = opts["leftText"] != nil
        let hasTitleKey = opts["title"] != nil
        let hasSubtitleKey = opts["subtitle"] != nil
        let showLeftArg  = call.getBool("showLeft")
        let showRightArg = call.getBool("showRight")
        let showHomeArg  = call.getBool("showHome")
        let leftIconArg  = call.getString("leftIcon")
        let leftTextArg  = call.getString("leftText")
        let rightIconArg = call.getString("rightIcon")
        let titleArg     = call.getString("title")
        let subtitleArg  = call.getString("subtitle")

        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            let previous = self.pendingConfig ?? self.currentConfig
            let routeTitle = self.bridge?.webView?.url.map { NativeHeaderButtonsPlugin.nativeTitle(for: $0.path.lowercased()) }
            let resolvedLeftIcon = leftIconArg ?? ((previous?.leftIcon.isEmpty == false) ? previous!.leftIcon : "line.3.horizontal")
            let resolvedRightIcon = rightIconArg ?? ((previous?.rightIcon.isEmpty == false) ? previous!.rightIcon : "magnifyingglass")
            let config = HeaderButtonConfig(
                showLeft: showLeftArg ?? true,
                showRight: showRightArg ?? true,
                leftIcon: resolvedLeftIcon,
                rightIcon: resolvedRightIcon,
                title: hasTitleKey ? titleArg : (previous?.title ?? routeTitle),
                subtitle: hasSubtitleKey ? subtitleArg : previous?.subtitle,
                showHome: showHomeArg ?? (previous?.showHome ?? false),
                leftText: hasLeftTextKey ? leftTextArg : previous?.leftText
            )
            if let staleClose = self.closeOverlayView {
                self.closeOverlayView = nil
                self.closeButton = nil
                staleClose.removeFromSuperview()
            }
            if self.isSwipeInProgress {
                // Swipe en cours : mise en file d'attente silencieuse (Z ne s'affiche pas encore)
                self.pendingConfig = config
                call.resolve(["shown": true, "pending": true])
                return
            }
            self.applyConfig(config, animated: true)
            call.resolve(["shown": true])
        }
    }

    // MARK: - Programmatic Visibility Control (Swipe-to-Back & Transitions)

    public func setOverlayAlpha(_ alpha: CGFloat, animated: Bool = false, duration: TimeInterval = 0.20) {
        DispatchQueue.main.async { [weak self] in
            guard let self, let overlay = self.overlayView else { return }
            if animated {
                UIView.animate(withDuration: duration, delay: 0, options: [.beginFromCurrentState, .allowUserInteraction]) {
                    overlay.alpha = alpha
                }
            } else {
                overlay.alpha = alpha
            }
        }
    }

    // MARK: - hide

    @objc func hide(_ call: CAPPluginCall) {
        guard #available(iOS 26.0, *) else {
            call.resolve(["hidden": false])
            return
        }

        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            if let staleClose = self.closeOverlayView {
                self.closeOverlayView = nil
                self.closeButton = nil
                staleClose.removeFromSuperview()
            }
            if self.isSwipeInProgress {
                // Si un swipe est en cours, ne JAMAIS cacher les boutons de l'écran visible (Y)
                call.resolve(["hidden": true, "ignoredDuringSwipe": true])
                return
            }
            let previous = self.pendingConfig ?? self.currentConfig
            let config = HeaderButtonConfig(
                showLeft: false,
                showRight: false,
                leftIcon: previous?.leftIcon ?? "",
                rightIcon: previous?.rightIcon ?? "",
                title: previous?.title,
                subtitle: previous?.subtitle,
                showHome: previous?.showHome ?? false,
                leftText: previous?.leftText
            )
            self.applyConfig(config, animated: true)
            call.resolve(["hidden": true])
        }
    }

    // MARK: - update

    @objc func update(_ call: CAPPluginCall) {
        guard #available(iOS 26.0, *) else {
            call.resolve()
            return
        }
        let showLeft  = call.getBool("showLeft")
        let showRight = call.getBool("showRight")
        let showHome  = call.getBool("showHome")
        let leftIcon  = call.getString("leftIcon")
        let rightIcon = call.getString("rightIcon")
        let opts: [AnyHashable: Any] = call.options ?? [:]
        let hasLeftTextKey = opts["leftText"] != nil
        let leftTextArg = call.getString("leftText")
        let hasTitleKey = opts["title"] != nil
        let hasSubtitleKey = opts["subtitle"] != nil
        let titleArg = call.getString("title")
        let subtitleArg = call.getString("subtitle")

        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            let base = self.pendingConfig ?? self.currentConfig ?? HeaderButtonConfig(
                showLeft: true,
                showRight: true,
                leftIcon: "line.3.horizontal",
                rightIcon: "magnifyingglass",
                title: nil,
                subtitle: nil
            )
            let updated = HeaderButtonConfig(
                showLeft: showLeft ?? base.showLeft,
                showRight: showRight ?? base.showRight,
                leftIcon: leftIcon ?? base.leftIcon,
                rightIcon: rightIcon ?? base.rightIcon,
                title: hasTitleKey ? titleArg : base.title,
                subtitle: hasSubtitleKey ? subtitleArg : base.subtitle,
                showHome: showHome ?? base.showHome,
                leftText: hasLeftTextKey ? leftTextArg : base.leftText
            )

            if self.isSwipeInProgress {
                self.pendingConfig = updated
                call.resolve()
                return
            }

            self.applyConfig(updated, animated: true)
            call.resolve()
        }
    }

    @objc func showSearch(_ call: CAPPluginCall) {
        guard #available(iOS 26.0, *) else {
            call.resolve(["shown": false])
            return
        }
        let placeholder = call.getString("placeholder") ?? "Rechercher..."
        DispatchQueue.main.async { [weak self] in
            guard let self = self,
                  let overlay = self.overlayView as? NativeHeaderButtonsView else {
                call.resolve(["shown": false])
                return
            }
            overlay.setSearchActive(true, placeholder: placeholder, animated: true)
            call.resolve(["shown": true])
        }
    }

    @objc func hideSearch(_ call: CAPPluginCall) {
        guard #available(iOS 26.0, *) else {
            call.resolve(["hidden": true])
            return
        }
        DispatchQueue.main.async { [weak self] in
            guard let self = self,
                  let overlay = self.overlayView as? NativeHeaderButtonsView else {
                call.resolve(["hidden": true])
                return
            }
            overlay.setSearchActive(false, animated: true)
            call.resolve(["hidden": true])
        }
    }

    @objc func setTopEdgeEffect(_ call: CAPPluginCall) {
        guard #available(iOS 26.0, *) else {
            call.resolve(["applied": false])
            return
        }
        let hidden = call.getBool("hidden") ?? false
        DispatchQueue.main.async { [weak self] in
            guard let self = self else {
                call.resolve(["applied": false])
                return
            }
            self.topEdgeEffectHidden = hidden
            self.updateScrollBackdropAlpha()
            guard let scrollView = self.bridge?.webView?.scrollView else {
                call.resolve(["applied": false])
                return
            }
            scrollView.topEdgeEffect.style = .soft
            scrollView.topEdgeEffect.isHidden = hidden
            if let overlay = self.overlayView as? NativeHeaderButtonsView {
                self.setupScrollEdgeEffectIfNeeded(on: overlay)
            }
            call.resolve(["applied": true, "hidden": hidden, "style": "soft"])
        }
    }

    // MARK: - Native Liquid Glass Close Button (iOS 26+ Main Menu xmark)

    @objc func showClose(_ call: CAPPluginCall) {
        guard #available(iOS 26.0, *) else {
            call.resolve(["shown": false])
            return
        }

        let icon = call.getString("icon") ?? "xmark"
        let actionIcon = call.getString("actionIcon")
        let actionType = call.getString("actionType")
        let centerX = call.getDouble("centerX").map { CGFloat($0) }
        let centerY = call.getDouble("centerY").map { CGFloat($0) }
        let size = CGFloat(call.getDouble("size") ?? 44)

        DispatchQueue.main.async { [weak self] in
            guard let self = self,
                  let vc = self.bridge?.viewController,
                  let root = vc.view else {
                call.resolve(["shown": false])
                return
            }

            // Masquer immédiatement l'overlay header (évite tout chevauchement de 2 boutons natifs)
            self.overlayView?.alpha = 0

            var closeCenter = CGPoint(x: root.bounds.width - 16 - size / 2, y: root.safeAreaInsets.top + 8 + size / 2)
            if let cx = centerX, let cy = centerY, cx > 0, cy > 0 {
                if let webView = self.bridge?.webView {
                    closeCenter = webView.convert(CGPoint(x: cx, y: cy), to: root)
                } else {
                    closeCenter = CGPoint(x: cx, y: cy)
                }
            }

            // Si l'overlay close est déjà affiché, le réutiliser sans flash (ne pas recréer le Xmark ni repasser alpha à 0)
            if let existingOverlay = self.closeOverlayView,
               existingOverlay.superview === root,
               let existingClose = self.closeButton {
                existingClose.accessibilityLabel = NativeHeaderButtonsPlugin.accessibilityLabel(forSymbol: icon, isClose: true)
                existingClose.frame = CGRect(x: closeCenter.x - size / 2, y: closeCenter.y - size / 2, width: size, height: size)
                existingOverlay.alpha = 1.0
                existingClose.transform = .identity

                if let aIcon = actionIcon, !aIcon.isEmpty {
                    let actionCenterX = closeCenter.x - size - 10
                    let targetFrame = CGRect(x: actionCenterX - size / 2, y: closeCenter.y - size / 2, width: size, height: size)
                    self.currentActionType = actionType
                    if let existingAction = self.actionButton {
                        existingAction.accessibilityLabel = NativeHeaderButtonsPlugin.accessibilityLabel(forSymbol: aIcon, actionType: actionType)
                        existingAction.frame = targetFrame
                    } else {
                        let aBtn = GlassCircleButton(sfSymbol: aIcon, size: size)
                        aBtn.accessibilityLabel = NativeHeaderButtonsPlugin.accessibilityLabel(forSymbol: aIcon, actionType: actionType)
                        aBtn.onTap = { [weak self] in
                            let act = self?.currentActionType ?? ""
                            self?.notifyListeners("actionTap", data: ["action": act])
                        }
                        aBtn.frame = targetFrame
                        existingOverlay.addSubview(aBtn)
                        self.actionButton = aBtn
                    }
                } else {
                    self.actionButton?.removeFromSuperview()
                    self.actionButton = nil
                    self.currentActionType = nil
                }

                call.resolve(["shown": true])
                return
            }

            // Supprimer tout ancien closeOverlayView détaché pour garantir qu'il n'y ait JAMAIS 2 boutons xmark empilés
            if let oldOverlay = self.closeOverlayView {
                self.closeOverlayView = nil
                self.closeButton = nil
                self.actionButton = nil
                self.currentActionType = nil
                oldOverlay.removeFromSuperview()
            }

            let overlay = PassthroughOverlayView(frame: root.bounds)
            overlay.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            overlay.backgroundColor = .clear

            let btn = GlassCircleButton(sfSymbol: icon, size: size)
            btn.accessibilityLabel = NativeHeaderButtonsPlugin.accessibilityLabel(forSymbol: icon, isClose: true)
            btn.onTap = { [weak self] in
                self?.notifyListeners("closeTap", data: [:])
            }

            btn.frame = CGRect(x: closeCenter.x - size / 2, y: closeCenter.y - size / 2, width: size, height: size)
            overlay.addSubview(btn)

            if let aIcon = actionIcon, !aIcon.isEmpty {
                let aBtn = GlassCircleButton(sfSymbol: aIcon, size: size)
                aBtn.accessibilityLabel = NativeHeaderButtonsPlugin.accessibilityLabel(forSymbol: aIcon, actionType: actionType)
                self.currentActionType = actionType
                aBtn.onTap = { [weak self] in
                    let act = self?.currentActionType ?? ""
                    self?.notifyListeners("actionTap", data: ["action": act])
                }
                let actionCenterX = closeCenter.x - size - 10
                aBtn.frame = CGRect(x: actionCenterX - size / 2, y: closeCenter.y - size / 2, width: size, height: size)
                overlay.addSubview(aBtn)
                self.actionButton = aBtn
            }

            root.addSubview(overlay)
            self.closeOverlayView = overlay
            self.closeButton = btn

            overlay.alpha = 0
            btn.transform = CGAffineTransform(scaleX: 0.85, y: 0.85)
            self.actionButton?.transform = CGAffineTransform(scaleX: 0.85, y: 0.85)
            UIView.animate(withDuration: 0.24, delay: 0.02, usingSpringWithDamping: 0.75, initialSpringVelocity: 0.5, options: [.allowUserInteraction, .beginFromCurrentState]) {
                overlay.alpha = 1.0
                btn.transform = .identity
                self.actionButton?.transform = .identity
            }

            call.resolve(["shown": true])
        }
    }

    @objc func hideClose(_ call: CAPPluginCall) {
        guard #available(iOS 26.0, *) else {
            call.resolve(["hidden": true])
            return
        }

        DispatchQueue.main.async { [weak self] in
            guard let self = self,
                  let overlay = self.closeOverlayView else {
                call.resolve(["hidden": true])
                return
            }

            self.closeOverlayView = nil
            self.closeButton = nil
            self.actionButton = nil
            self.currentActionType = nil

            UIView.animate(withDuration: 0.16, delay: 0, options: [.beginFromCurrentState]) {
                overlay.alpha = 0
                overlay.transform = CGAffineTransform(scaleX: 0.90, y: 0.90)
            } completion: { _ in
                overlay.removeFromSuperview()
            }

            call.resolve(["hidden": true])
        }
    }

    static func accessibilityLabel(forSymbol sfSymbol: String, actionType: String? = nil, isClose: Bool = false) -> String {
        if actionType == "clearFavorites" { return "Vider les favoris" }
        if actionType == "markAllRead" { return "Tout marquer comme lu" }
        if isClose || sfSymbol == "xmark" { return "Fermer" }
        if sfSymbol == "house" { return "Accueil" }
        if sfSymbol == "magnifyingglass" { return "Rechercher" }
        if sfSymbol.contains("chevron") || sfSymbol.contains("arrow.left") || sfSymbol.contains("arrow.backward") { return "Retour" }
        if sfSymbol.contains("arrow.right") { return "Déconnexion" }
        if sfSymbol.contains("trash") { return "Supprimer" }
        if sfSymbol.contains("checkmark") { return "Valider" }
        if sfSymbol.contains("line.3.horizontal") { return "Menu" }
        return "Action"
    }

}

// MARK: - GlassCircleButton (iOS 26+ Interactive Liquid Glass Sphere)

@available(iOS 16.0, *)
class GlassCircleButton: UIView {

    let glassEffectView: UIVisualEffectView
    let button: UIButton
    var onTap: (() -> Void)?

    private let buttonSize: CGFloat
    private let tintLayer = UIView()
    private var initialTouchPoint: CGPoint = .zero
    private var isDragging: Bool = false

    init(sfSymbol: String, size: CGFloat = 44) {
        self.buttonSize = size
        let effect: UIVisualEffect
        if #available(iOS 26.0, *) {
            let glass = UIGlassEffect()
            glass.isInteractive = true
            effect = glass
        } else {
            effect = UIBlurEffect(style: .systemUltraThinMaterial)
        }
        glassEffectView = UIVisualEffectView(effect: effect)
        button = UIButton(type: .system)

        super.init(frame: .zero)

        layer.shadowColor   = UIColor.black.cgColor
        layer.shadowOpacity = 0.22
        layer.shadowRadius  = 5
        layer.shadowOffset  = CGSize(width: 0, height: 2)

        glassEffectView.layer.cornerRadius = size / 2
        glassEffectView.layer.cornerCurve  = .circular
        glassEffectView.clipsToBounds      = true
        glassEffectView.translatesAutoresizingMaskIntoConstraints = false
        addSubview(glassEffectView)

        NSLayoutConstraint.activate([
            glassEffectView.topAnchor.constraint(equalTo: topAnchor),
            glassEffectView.leadingAnchor.constraint(equalTo: leadingAnchor),
            glassEffectView.trailingAnchor.constraint(equalTo: trailingAnchor),
            glassEffectView.bottomAnchor.constraint(equalTo: bottomAnchor),
        ])

        tintLayer.backgroundColor = UIColor.clear
        tintLayer.isUserInteractionEnabled = false
        tintLayer.translatesAutoresizingMaskIntoConstraints = false
        glassEffectView.contentView.addSubview(tintLayer)

        NSLayoutConstraint.activate([
            tintLayer.topAnchor.constraint(equalTo: glassEffectView.contentView.topAnchor),
            tintLayer.leadingAnchor.constraint(equalTo: glassEffectView.contentView.leadingAnchor),
            tintLayer.trailingAnchor.constraint(equalTo: glassEffectView.contentView.trailingAnchor),
            tintLayer.bottomAnchor.constraint(equalTo: glassEffectView.contentView.bottomAnchor),
        ])

        updateSymbol(sfSymbol, animated: false)
        button.isUserInteractionEnabled = false
        button.translatesAutoresizingMaskIntoConstraints = false
        glassEffectView.contentView.addSubview(button)

        NSLayoutConstraint.activate([
            button.topAnchor.constraint(equalTo: glassEffectView.contentView.topAnchor),
            button.leadingAnchor.constraint(equalTo: glassEffectView.contentView.leadingAnchor),
            button.trailingAnchor.constraint(equalTo: glassEffectView.contentView.trailingAnchor),
            button.bottomAnchor.constraint(equalTo: glassEffectView.contentView.bottomAnchor),
        ])

        isUserInteractionEnabled = true
        isAccessibilityElement = true
        accessibilityTraits = .button
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    override func accessibilityActivate() -> Bool {
        onTap?()
        return true
    }

    override func point(inside point: CGPoint, with event: UIEvent?) -> Bool {
        let dx = max(0, (44 - bounds.width) / 2)
        let dy = max(0, (44 - bounds.height) / 2)
        let expanded = bounds.insetBy(dx: -dx, dy: -dy)
        return expanded.contains(point)
    }

    // MARK: - Interactive Liquid Glass Physics (Touch & Compression)

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent?) {
        super.touchesBegan(touches, with: event)
        guard let touch = touches.first else { return }
        initialTouchPoint = touch.location(in: self)
        isDragging = true

        // Haptic feedback removed

        UIView.animate(withDuration: 0.20, delay: 0, usingSpringWithDamping: 0.70, initialSpringVelocity: 0.5, options: [.allowUserInteraction, .beginFromCurrentState]) {
            self.transform = CGAffineTransform(scaleX: 0.94, y: 0.94)
            self.alpha = 0.92
        }
    }

    override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent?) {
        super.touchesMoved(touches, with: event)
        guard isDragging, let touch = touches.first else { return }
        let currentPoint = touch.location(in: self)

        let isInside = point(inside: currentPoint, with: event)
        UIView.animate(withDuration: 0.15, delay: 0, options: [.allowUserInteraction, .beginFromCurrentState]) {
            if isInside {
                self.transform = CGAffineTransform(scaleX: 0.94, y: 0.94)
                self.alpha = 0.92
            } else {
                self.transform = .identity
                self.alpha = 1.0
            }
        }
    }

    override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent?) {
        super.touchesEnded(touches, with: event)
        isDragging = false
        guard let touch = touches.first else { return }
        let endPoint = touch.location(in: self)

        UIView.animate(withDuration: 0.38, delay: 0, usingSpringWithDamping: 0.55, initialSpringVelocity: 0.8, options: [.allowUserInteraction, .beginFromCurrentState]) {
            self.transform = .identity
            self.alpha = 1.0
        }

        if point(inside: endPoint, with: event) {
            // Haptic feedback removed
            onTap?()
        }
    }

    override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent?) {
        super.touchesCancelled(touches, with: event)
        isDragging = false
        UIView.animate(withDuration: 0.35, delay: 0, usingSpringWithDamping: 0.6, initialSpringVelocity: 0.5, options: [.allowUserInteraction, .beginFromCurrentState]) {
            self.transform = .identity
            self.alpha = 1.0
        }
    }

    func updateText(_ text: String, animated: Bool = true) {
        let applyChanges = {
            var config = UIButton.Configuration.plain()
            config.image = nil
            var titleAttr = AttributedString(text)
            titleAttr.font = UIFont.systemFont(ofSize: 15, weight: .semibold)
            titleAttr.foregroundColor = UIColor.black
            config.attributedTitle = titleAttr
            config.contentInsets = NSDirectionalEdgeInsets(top: 0, leading: 14, bottom: 0, trailing: 14)
            config.baseForegroundColor = .black
            self.button.configuration = config
            self.button.tintColor = .black
            self.updateStyling(isDestructive: false)
        }
        if animated {
            UIView.transition(with: self.button, duration: 0.22, options: [.transitionCrossDissolve, .allowUserInteraction]) {
                applyChanges()
            }
        } else {
            applyChanges()
        }
    }

    func updateSymbol(_ sfSymbol: String, animated: Bool = true) {
        let ptSize: CGFloat = buttonSize < 44 ? 17 : 20
        let symbolConfig = UIImage.SymbolConfiguration(pointSize: ptSize, weight: .semibold)
        let image = UIImage(systemName: sfSymbol, withConfiguration: symbolConfig)

        let isDestructive = sfSymbol.contains("arrow.right") || sfSymbol.contains("trash")
        let targetColor: UIColor = isDestructive ? UIColor(red: 255/255, green: 10/255, blue: 10/255, alpha: 1.0) : .black

        let applyChanges = {
            var config = UIButton.Configuration.plain()
            config.image = image
            config.contentInsets = .zero
            config.baseForegroundColor = targetColor
            self.button.configuration = config
            self.button.tintColor = targetColor
            self.updateStyling(isDestructive: isDestructive)
        }

        if animated {
            UIView.transition(with: self.button, duration: 0.22, options: [.transitionCrossDissolve, .allowUserInteraction]) {
                applyChanges()
            }
        } else {
            applyChanges()
        }
    }

    private func updateStyling(isDestructive: Bool) {
        if isDestructive {
            tintLayer.backgroundColor = UIColor { trait in
                trait.userInterfaceStyle == .dark
                    ? UIColor(red: 255/255, green: 10/255, blue: 10/255, alpha: 0.25)
                    : UIColor(red: 255/255, green: 10/255, blue: 10/255, alpha: 0.20)
            }
            layer.shadowColor   = UIColor(red: 255/255, green: 10/255, blue: 10/255, alpha: 0.50).cgColor
            layer.shadowOpacity = 0.40
            layer.shadowRadius  = 7
            layer.shadowOffset  = CGSize(width: 0, height: 2)
        } else {
            tintLayer.backgroundColor = UIColor { trait in
                trait.userInterfaceStyle == .dark
                    ? UIColor.white.withAlphaComponent(0.12)
                    : UIColor.black.withAlphaComponent(0.18)
            }
            layer.shadowColor   = UIColor.black.cgColor
            layer.shadowOpacity = 0.22
            layer.shadowRadius  = 5
            layer.shadowOffset  = CGSize(width: 0, height: 2)
        }
    }
}

// MARK: - NativeHeaderButtonsView (iOS 26+)

@available(iOS 16.0, *)
class NativeHeaderButtonsView: UIView, UITextFieldDelegate {

    var onLeftTap:  (() -> Void)?
    var onHomeTap:  (() -> Void)?
    var onRightTap: (() -> Void)?
    var onSearchChange: ((String) -> Void)?
    var onSearchSubmit: ((String) -> Void)?
    var onSearchClose: (() -> Void)?

    private let leftCircle:  GlassCircleButton
    private let homeCircle:  GlassCircleButton
    private let rightCircle: GlassCircleButton
    private let titleStack:  UIStackView
    private let titleLabel:  UILabel
    private let subtitleLabel: UILabel
    private let scrollBackdrop: UIVisualEffectView
    private let backdropMaskLayer = CAGradientLayer()

    // Expanding Liquid Glass Search Pill (iOS 26+)
    private let searchPill: UIVisualEffectView
    private let searchIconView: UIImageView
    private let searchTextField: UITextField
    private var searchPillLeadingConstraint: NSLayoutConstraint?
    private var leftWidthConstraint: NSLayoutConstraint?
    private(set) var isSearchActive: Bool = false

    var leftIconName:  String
    var leftTextValue: String?
    var rightIconName: String
    private var heightConstraint: NSLayoutConstraint?

    init(
        showLeft: Bool,
        showRight: Bool,
        showHome: Bool = false,
        leftIcon: String = "line.3.horizontal",
        leftText: String? = nil,
        rightIcon: String = "magnifyingglass",
        title: String? = nil,
        subtitle: String? = nil
    ) {
        self.leftIconName  = leftIcon
        self.leftTextValue = leftText
        self.rightIconName = rightIcon
        self.leftCircle    = GlassCircleButton(sfSymbol: leftIcon)
        self.homeCircle    = GlassCircleButton(sfSymbol: "house")
        self.rightCircle   = GlassCircleButton(sfSymbol: rightIcon)
        self.titleStack    = UIStackView()
        self.titleLabel    = UILabel()
        self.subtitleLabel = UILabel()
        self.scrollBackdrop = UIVisualEffectView(effect: UIBlurEffect(style: .systemChromeMaterial))

        let pillEffect: UIVisualEffect
        if #available(iOS 26.0, *) {
            let glass = UIGlassEffect()
            glass.isInteractive = true
            pillEffect = glass
        } else {
            pillEffect = UIBlurEffect(style: .systemUltraThinMaterial)
        }
        self.searchPill = UIVisualEffectView(effect: pillEffect)
        self.searchIconView = UIImageView(image: UIImage(systemName: "magnifyingglass", withConfiguration: UIImage.SymbolConfiguration(pointSize: 17, weight: .semibold)))
        self.searchTextField = UITextField()

        super.init(frame: .zero)
        setupUI(showLeft: showLeft, showRight: showRight, showHome: showHome, title: title, subtitle: subtitle)
    }

    func setScrollBlurAlpha(_ alpha: CGFloat) {
        scrollBackdrop.alpha = alpha
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        let hitView = super.hitTest(point, with: event)
        if hitView === self {
            return nil
        }
        return hitView
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        updateHeight()
        backdropMaskLayer.frame = scrollBackdrop.bounds
    }

    override func safeAreaInsetsDidChange() {
        super.safeAreaInsetsDidChange()
        updateHeight()
    }

    private func updateHeight() {
        let safeTop = safeAreaInsets.top
        heightConstraint?.constant = safeTop + 54
    }

    private func setupUI(showLeft: Bool, showRight: Bool, showHome: Bool, title: String?, subtitle: String?) {
        backgroundColor = .clear

        // Dégradé flouté natif iOS 26 : invisible à scroll 0, apparaît progressivement au défilement
        scrollBackdrop.isUserInteractionEnabled = false
        scrollBackdrop.alpha = 0
        scrollBackdrop.translatesAutoresizingMaskIntoConstraints = false
        backdropMaskLayer.colors = [
            UIColor.white.cgColor,
            UIColor.white.withAlphaComponent(0.95).cgColor,
            UIColor.white.withAlphaComponent(0.0).cgColor
        ]
        backdropMaskLayer.locations = [0.0, 0.72, 1.0]
        scrollBackdrop.layer.mask = backdropMaskLayer
        addSubview(scrollBackdrop)

        let h = heightAnchor.constraint(equalToConstant: 54)
        h.isActive = true
        heightConstraint = h

        leftCircle.onTap = { [weak self] in
            self?.handleLeftTap()
        }
        leftCircle.isHidden = !showLeft
        leftCircle.accessibilityLabel = NativeHeaderButtonsPlugin.accessibilityLabel(forSymbol: leftIconName)
        leftCircle.translatesAutoresizingMaskIntoConstraints = false
        addSubview(leftCircle)

        if let text = leftTextValue, !text.isEmpty {
            leftCircle.updateText(text, animated: false)
            leftCircle.accessibilityLabel = text
        }

        homeCircle.onTap = { [weak self] in
            self?.onHomeTap?()
        }
        homeCircle.isHidden = !showHome
        homeCircle.accessibilityLabel = "Accueil"
        homeCircle.translatesAutoresizingMaskIntoConstraints = false
        addSubview(homeCircle)

        rightCircle.onTap = { [weak self] in
            self?.handleRightTap()
        }
        rightCircle.isHidden = !showRight
        rightCircle.accessibilityLabel = NativeHeaderButtonsPlugin.accessibilityLabel(forSymbol: rightIconName)
        rightCircle.translatesAutoresizingMaskIntoConstraints = false
        addSubview(rightCircle)

        // Centered inline title + subtitle (iOS 26 style, transparent passthrough)
        titleLabel.font = UIFont.systemFont(ofSize: 18, weight: .bold)
        titleLabel.textColor = .label
        titleLabel.textAlignment = .center
        titleLabel.numberOfLines = 1
        titleLabel.lineBreakMode = .byTruncatingTail

        subtitleLabel.font = UIFont.systemFont(ofSize: 12, weight: .regular)
        subtitleLabel.textColor = .secondaryLabel
        subtitleLabel.textAlignment = .center
        subtitleLabel.numberOfLines = 1
        subtitleLabel.lineBreakMode = .byTruncatingTail

        titleStack.axis = .vertical
        titleStack.alignment = .center
        titleStack.spacing = 1
        titleStack.isUserInteractionEnabled = false
        titleStack.addArrangedSubview(titleLabel)
        titleStack.addArrangedSubview(subtitleLabel)
        titleStack.translatesAutoresizingMaskIntoConstraints = false
        addSubview(titleStack)

        // Expanding Liquid Glass search pill (hidden until loupe tapped)
        searchPill.layer.cornerRadius = 22
        searchPill.layer.cornerCurve = .continuous
        searchPill.clipsToBounds = true
        searchPill.layer.shadowColor = UIColor.black.cgColor
        searchPill.layer.shadowOpacity = 0.16
        searchPill.layer.shadowRadius = 6
        searchPill.layer.shadowOffset = CGSize(width: 0, height: 2)
        searchPill.alpha = 0
        searchPill.isHidden = true
        searchPill.translatesAutoresizingMaskIntoConstraints = false
        addSubview(searchPill)

        searchIconView.tintColor = .secondaryLabel
        searchIconView.contentMode = .scaleAspectFit
        searchIconView.translatesAutoresizingMaskIntoConstraints = false
        searchPill.contentView.addSubview(searchIconView)

        searchTextField.placeholder = "Rechercher..."
        searchTextField.font = UIFont.systemFont(ofSize: 16, weight: .regular)
        searchTextField.textColor = .label
        searchTextField.returnKeyType = .search
        searchTextField.clearButtonMode = .whileEditing
        searchTextField.autocorrectionType = .no
        searchTextField.delegate = self
        searchTextField.addTarget(self, action: #selector(handleSearchTextChanged), for: .editingChanged)
        searchTextField.translatesAutoresizingMaskIntoConstraints = false
        searchPill.contentView.addSubview(searchTextField)

        let pillLeading = searchPill.leadingAnchor.constraint(equalTo: leftCircle.trailingAnchor, constant: 10)
        searchPillLeadingConstraint = pillLeading

        let leftW = leftCircle.widthAnchor.constraint(equalToConstant: (leftTextValue?.isEmpty == false) ? 88 : 44)
        leftWidthConstraint = leftW

        NSLayoutConstraint.activate([
            scrollBackdrop.topAnchor.constraint(equalTo: topAnchor),
            scrollBackdrop.leadingAnchor.constraint(equalTo: leadingAnchor),
            scrollBackdrop.trailingAnchor.constraint(equalTo: trailingAnchor),
            scrollBackdrop.bottomAnchor.constraint(equalTo: bottomAnchor, constant: 14),

            leftCircle.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 16),
            leftCircle.bottomAnchor.constraint(equalTo: bottomAnchor, constant: -4),
            leftW,
            leftCircle.heightAnchor.constraint(equalToConstant: 44),

            homeCircle.leadingAnchor.constraint(equalTo: leftCircle.trailingAnchor, constant: 8),
            homeCircle.bottomAnchor.constraint(equalTo: bottomAnchor, constant: -4),
            homeCircle.widthAnchor.constraint(equalToConstant: 44),
            homeCircle.heightAnchor.constraint(equalToConstant: 44),

            rightCircle.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -16),
            rightCircle.bottomAnchor.constraint(equalTo: bottomAnchor, constant: -4),
            rightCircle.widthAnchor.constraint(equalToConstant: 44),
            rightCircle.heightAnchor.constraint(equalToConstant: 44),

            searchPill.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -16),
            searchPill.centerYAnchor.constraint(equalTo: leftCircle.centerYAnchor),
            searchPill.heightAnchor.constraint(equalToConstant: 44),
            pillLeading,

            searchIconView.leadingAnchor.constraint(equalTo: searchPill.contentView.leadingAnchor, constant: 14),
            searchIconView.centerYAnchor.constraint(equalTo: searchPill.contentView.centerYAnchor),
            searchIconView.widthAnchor.constraint(equalToConstant: 20),
            searchIconView.heightAnchor.constraint(equalToConstant: 20),

            searchTextField.leadingAnchor.constraint(equalTo: searchIconView.trailingAnchor, constant: 8),
            searchTextField.trailingAnchor.constraint(equalTo: searchPill.contentView.trailingAnchor, constant: -12),
            searchTextField.centerYAnchor.constraint(equalTo: searchPill.contentView.centerYAnchor),
            searchTextField.heightAnchor.constraint(equalToConstant: 36),

            titleStack.centerYAnchor.constraint(equalTo: leftCircle.centerYAnchor),
            titleStack.leadingAnchor.constraint(greaterThanOrEqualTo: leftCircle.trailingAnchor, constant: 12),
            titleStack.trailingAnchor.constraint(lessThanOrEqualTo: rightCircle.leadingAnchor, constant: -12),
            titleStack.centerXAnchor.constraint(equalTo: centerXAnchor),
        ])

        applyTitles(title: title, subtitle: subtitle, animated: false)
    }

    private func applyTitles(title: String?, subtitle: String?, animated: Bool) {
        let trimmedTitle = title?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let trimmedSubtitle = subtitle?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let showTitle = !trimmedTitle.isEmpty
        let showSubtitle = !trimmedSubtitle.isEmpty
        let showStack = showTitle || showSubtitle

        let changes = {
            self.titleLabel.text = trimmedTitle
            self.titleLabel.isHidden = !showTitle
            self.subtitleLabel.text = trimmedSubtitle
            self.subtitleLabel.isHidden = !showSubtitle
            self.titleStack.isHidden = !showStack
            self.titleStack.alpha = showStack ? 1.0 : 0.0
        }

        if animated {
            UIView.animate(withDuration: 0.20, delay: 0, options: [.beginFromCurrentState, .allowUserInteraction]) {
                changes()
            }
        } else {
            changes()
        }
    }

    func update(
        showLeft: Bool?,
        showRight: Bool?,
        showHome: Bool? = nil,
        leftIcon: String? = nil,
        leftText: String? = nil,
        rightIcon: String? = nil,
        title: String? = nil,
        subtitle: String? = nil,
        clearTitle: Bool = false,
        animated: Bool = true
    ) {
        let newLeftText = (leftText?.trimmingCharacters(in: .whitespacesAndNewlines) ?? "")
        if let _ = leftText, newLeftText != (leftTextValue ?? "") {
            leftTextValue = newLeftText.isEmpty ? nil : newLeftText
            if let t = leftTextValue {
                leftCircle.updateText(t, animated: animated)
                leftCircle.accessibilityLabel = t
                leftWidthConstraint?.constant = 88
            } else {
                let symbol = leftIcon ?? leftIconName
                leftCircle.updateSymbol(symbol, animated: animated)
                leftCircle.accessibilityLabel = NativeHeaderButtonsPlugin.accessibilityLabel(forSymbol: symbol)
                leftWidthConstraint?.constant = 44
            }
            if animated {
                UIView.animate(withDuration: 0.22) { self.layoutIfNeeded() }
            }
        } else if let icon = leftIcon, icon != leftIconName, (leftTextValue ?? "").isEmpty {
            leftIconName = icon
            leftCircle.updateSymbol(icon, animated: animated)
            leftCircle.accessibilityLabel = NativeHeaderButtonsPlugin.accessibilityLabel(forSymbol: icon)
        }
        if let showHome {
            homeCircle.isHidden = !showHome
            homeCircle.alpha = showHome ? 1.0 : 0.0
        }
        if let icon = rightIcon, icon != rightIconName {
            rightIconName = icon
            rightCircle.updateSymbol(icon, animated: animated)
            rightCircle.accessibilityLabel = NativeHeaderButtonsPlugin.accessibilityLabel(forSymbol: icon)
        }

        if clearTitle {
            applyTitles(title: nil, subtitle: nil, animated: animated)
        } else if title != nil || subtitle != nil {
            applyTitles(title: title, subtitle: subtitle, animated: animated)
        }

        if let showLeft {
            let shouldHide = !showLeft
            if leftCircle.isHidden != shouldHide {
                if animated {
                    if shouldHide {
                        UIView.animate(withDuration: 0.18, delay: 0, options: [.beginFromCurrentState]) {
                            self.leftCircle.alpha = 0
                            self.leftCircle.transform = CGAffineTransform(scaleX: 0.88, y: 0.88)
                        } completion: { _ in
                            self.leftCircle.isHidden = true
                            self.leftCircle.transform = .identity
                        }
                    } else {
                        self.leftCircle.alpha = 0
                        self.leftCircle.transform = CGAffineTransform(scaleX: 0.88, y: 0.88)
                        self.leftCircle.isHidden = false
                        UIView.animate(withDuration: 0.24, delay: 0, usingSpringWithDamping: 0.75, initialSpringVelocity: 0.5, options: [.allowUserInteraction]) {
                            self.leftCircle.alpha = 1.0
                            self.leftCircle.transform = .identity
                        }
                    }
                } else {
                    self.leftCircle.isHidden = shouldHide
                    self.leftCircle.alpha = shouldHide ? 0 : 1.0
                }
            }
        }

        if let showRight {
            let shouldHide = !showRight
            if rightCircle.isHidden != shouldHide {
                if animated {
                    if shouldHide {
                        UIView.animate(withDuration: 0.18, delay: 0, options: [.beginFromCurrentState]) {
                            self.rightCircle.alpha = 0
                            self.rightCircle.transform = CGAffineTransform(scaleX: 0.88, y: 0.88)
                        } completion: { _ in
                            self.rightCircle.isHidden = true
                            self.rightCircle.transform = .identity
                        }
                    } else {
                        self.rightCircle.alpha = 0
                        self.rightCircle.transform = CGAffineTransform(scaleX: 0.88, y: 0.88)
                        self.rightCircle.isHidden = false
                        UIView.animate(withDuration: 0.24, delay: 0, usingSpringWithDamping: 0.75, initialSpringVelocity: 0.5, options: [.allowUserInteraction]) {
                            self.rightCircle.alpha = 1.0
                            self.rightCircle.transform = .identity
                        }
                    }
                } else {
                    self.rightCircle.isHidden = shouldHide
                    self.rightCircle.alpha = shouldHide ? 0 : 1.0
                }
            }
        }
    }

    func setSearchActive(_ active: Bool, placeholder: String? = nil, animated: Bool = true) {
        guard isSearchActive != active else { return }
        isSearchActive = active
        if let placeholder { searchTextField.placeholder = placeholder }

        if active {
            leftCircle.updateSymbol("xmark", animated: animated)
            leftCircle.accessibilityLabel = "Fermer la recherche"
            titleStack.isHidden = true
            searchPill.isHidden = false
            searchPill.alpha = 0
            searchPill.transform = CGAffineTransform(translationX: 40, y: 0).scaledBy(x: 0.72, y: 0.92)
            let animations = {
                self.titleStack.alpha = 0
                self.rightCircle.alpha = 0
                self.rightCircle.transform = CGAffineTransform(scaleX: 0.75, y: 0.75)
                self.searchPill.alpha = 1
                self.searchPill.transform = .identity
            }
            let completion: (Bool) -> Void = { _ in
                self.rightCircle.isHidden = true
                self.rightCircle.transform = .identity
                self.searchTextField.becomeFirstResponder()
            }
            if animated {
                UIView.animate(withDuration: 0.34, delay: 0, usingSpringWithDamping: 0.78, initialSpringVelocity: 0.6, options: [.allowUserInteraction, .beginFromCurrentState], animations: animations, completion: completion)
            } else {
                animations()
                completion(true)
            }
        } else {
            searchTextField.resignFirstResponder()
            searchTextField.text = ""
            leftCircle.updateSymbol(leftIconName, animated: animated)
            leftCircle.accessibilityLabel = NativeHeaderButtonsPlugin.accessibilityLabel(forSymbol: leftIconName)
            rightCircle.isHidden = false
            rightCircle.alpha = 0
            rightCircle.transform = CGAffineTransform(scaleX: 0.75, y: 0.75)
            let hasTitle = !(titleLabel.text ?? "").isEmpty || !(subtitleLabel.text ?? "").isEmpty
            titleStack.isHidden = !hasTitle
            titleStack.alpha = 0
            let animations = {
                self.searchPill.alpha = 0
                self.searchPill.transform = CGAffineTransform(translationX: 40, y: 0).scaledBy(x: 0.72, y: 0.92)
                self.rightCircle.alpha = 1
                self.rightCircle.transform = .identity
                self.titleStack.alpha = hasTitle ? 1 : 0
            }
            let completion: (Bool) -> Void = { _ in
                self.searchPill.isHidden = true
                self.searchPill.transform = .identity
            }
            if animated {
                UIView.animate(withDuration: 0.28, delay: 0, usingSpringWithDamping: 0.84, initialSpringVelocity: 0.5, options: [.allowUserInteraction, .beginFromCurrentState], animations: animations, completion: completion)
            } else {
                animations()
                completion(true)
            }
        }
    }

    @objc private func handleSearchTextChanged() {
        onSearchChange?(searchTextField.text ?? "")
    }

    func textFieldShouldReturn(_ textField: UITextField) -> Bool {
        let query = (textField.text ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        textField.resignFirstResponder()
        onSearchSubmit?(query)
        return true
    }

    @objc private func handleLeftTap()  { onLeftTap?()  }
    @objc private func handleRightTap() { onRightTap?() }
}
