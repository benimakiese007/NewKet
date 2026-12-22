import UIKit
import Capacitor

// MARK: - Plugin Declaration

@objc(AdminNavbarPlugin)
public class AdminNavbarPlugin: CAPPlugin, CAPBridgedPlugin {

    public let identifier = "AdminNavbarPlugin"
    public let jsName = "AdminNavbar"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "isNativeAvailable", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getVisualDiagnostics", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "show", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "update", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "hide", returnType: CAPPluginReturnPromise)
    ]

    private var navbarView: UIView?

    // MARK: - getVisualDiagnostics
    @objc func getVisualDiagnostics(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let root = self.bridge?.viewController?.view, root.window != nil else {
                call.resolve([
                    "available": false,
                    "visible": false,
                    "iosVersion": UIDevice.current.systemVersion
                ])
                return
            }
            func isViewVisible(_ view: UIView) -> Bool {
                guard !view.isHidden, view.alpha > 0.05 else { return false }
                if let parent = view.superview { return isViewVisible(parent) }
                return true
            }
            var glassViews = 0
            var headerButtons = 0
            func visit(_ view: UIView) {
                guard isViewVisible(view) else { return }
                if view is GlassCircleButton { headerButtons += 1 }
                if #available(iOS 26.0, *), let effect = view as? UIVisualEffectView,
                   effect.effect is UIGlassEffect { glassViews += 1 }
                view.subviews.forEach(visit)
            }
            visit(root)

            var liquidGlassAvailable = false
            var topEdgeStyle = "unavailable"
            var topEdgeHidden = true
            var showShop = false
            var titleText = ""
            var subtitleText = ""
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
                if let navbar = self.navbarView as? AdminNavbarLiquidGlassView {
                    showShop = navbar.isShopVisible
                    titleText = navbar.currentTitle ?? ""
                    subtitleText = navbar.currentSubtitle ?? ""
                }
            }

            let visible = self.navbarView.map { isViewVisible($0) } ?? false
            call.resolve([
                "available": true,
                "liquidGlassAvailable": liquidGlassAvailable,
                "iosVersion": UIDevice.current.systemVersion,
                "visible": visible,
                "glassViews": glassViews,
                "headerButtons": headerButtons,
                "showShop": showShop,
                "topEdgeStyle": topEdgeStyle,
                "topEdgeHidden": topEdgeHidden,
                "titleText": titleText,
                "subtitleText": subtitleText
            ])
        }
    }

    // MARK: - isNativeAvailable
    /// Called from JS to know if iOS 26+ Liquid Glass is available on this device.
    @objc func isNativeAvailable(_ call: CAPPluginCall) {
        if #available(iOS 26.0, *) {
            call.resolve(["available": true])
        } else {
            call.resolve(["available": false])
        }
    }

    // MARK: - show
    /// Injects floating native Liquid Glass buttons (no opaque bar, no logo) above the WebView (iOS 26+).
    /// On iOS < 26, immediately resolves with shown: false so JS falls back to HTML navbar.
    @objc func show(_ call: CAPPluginCall) {
        guard #available(iOS 26.0, *) else {
            call.resolve(["shown": false])
            return
        }

        let title = call.getString("title")
        let subtitle = call.getString("subtitle")
        let showShop = call.getBool("showShop") ?? false

        DispatchQueue.main.async { [weak self] in
            guard let self,
                  let viewController = self.bridge?.viewController,
                  let rootView = viewController.view else {
                call.reject("AdminNavbarPlugin: rootView not found")
                return
            }

            if let webView = self.bridge?.webView {
                webView.scrollView.topEdgeEffect.style = .soft
                webView.scrollView.topEdgeEffect.isHidden = false
            }

            if let existing = self.navbarView as? AdminNavbarLiquidGlassView {
                existing.update(title: title, subtitle: subtitle, showShop: showShop, animated: true)
                call.resolve(["shown": true])
                return
            }

            self.navbarView?.removeFromSuperview()
            self.navbarView = nil

            let navbar = AdminNavbarLiquidGlassView(title: title, subtitle: subtitle, showShop: showShop)
            navbar.translatesAutoresizingMaskIntoConstraints = false

            // Wire button actions → Capacitor events → JS listeners
            navbar.onMenuTap = { [weak self] in
                self?.notifyListeners("menuTap", data: [:])
            }
            navbar.onLogoutTap = { [weak self] in
                self?.notifyListeners("logoutTap", data: [:])
            }
            navbar.onShopTap = { [weak self] in
                self?.notifyListeners("shopTap", data: [:])
            }

            rootView.addSubview(navbar)

            NSLayoutConstraint.activate([
                navbar.topAnchor.constraint(equalTo: rootView.topAnchor),
                navbar.leadingAnchor.constraint(equalTo: rootView.leadingAnchor),
                navbar.trailingAnchor.constraint(equalTo: rootView.trailingAnchor)
            ])

            navbar.alpha = 0
            navbar.transform = CGAffineTransform(scaleX: 0.96, y: 0.96)
            UIView.animate(
                withDuration: 0.24,
                delay: 0.02,
                usingSpringWithDamping: 0.78,
                initialSpringVelocity: 0.5,
                options: [.allowUserInteraction, .beginFromCurrentState]
            ) {
                navbar.alpha = 1.0
                navbar.transform = .identity
            }

            self.navbarView = navbar
            call.resolve(["shown": true])
        }
    }

    // MARK: - update
    /// Updates optional inline title/subtitle or shop button visibility without recreating the overlay.
    @objc func update(_ call: CAPPluginCall) {
        guard #available(iOS 26.0, *) else {
            call.resolve()
            return
        }

        let opts: [AnyHashable: Any] = call.options ?? [:]
        let hasTitle = opts["title"] != nil
        let hasSubtitle = opts["subtitle"] != nil
        let title = call.getString("title")
        let subtitle = call.getString("subtitle")
        let showShop = call.getBool("showShop")

        DispatchQueue.main.async { [weak self] in
            guard let navbar = self?.navbarView as? AdminNavbarLiquidGlassView else {
                call.resolve()
                return
            }
            navbar.update(
                title: hasTitle ? title : navbar.currentTitle,
                subtitle: hasSubtitle ? subtitle : navbar.currentSubtitle,
                showShop: showShop ?? navbar.isShopVisible,
                animated: true
            )
            call.resolve()
        }
    }

    // MARK: - hide
    /// Removes the floating native admin controls.
    @objc func hide(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }

            if let navbar = self.navbarView {
                self.navbarView = nil
                UIView.animate(withDuration: 0.18, delay: 0, options: [.beginFromCurrentState]) {
                    navbar.alpha = 0
                } completion: { _ in
                    navbar.removeFromSuperview()
                }
            }

            call.resolve(["hidden": true])
        }
    }
}

// MARK: - AdminNavbarLiquidGlassView (iOS 26+)

/// Floating native admin navigation controls using Apple's Liquid Glass circular buttons
/// (no full-width opaque glass bar, no logo, no bottom separator).
/// Content scrolls cleanly beneath the buttons with UIScrollView.topEdgeEffect.style = .soft.
@available(iOS 26.0, *)
class AdminNavbarLiquidGlassView: UIView {

    // Callbacks wired by the plugin
    var onMenuTap:   (() -> Void)?
    var onLogoutTap: (() -> Void)?
    var onShopTap:   (() -> Void)?

    private(set) var currentTitle: String?
    private(set) var currentSubtitle: String?
    private(set) var isShopVisible: Bool

    // Subviews
    private let menuCircle:    GlassCircleButton
    private let shopCircle:    GlassCircleButton
    private let logoutCircle:  GlassCircleButton
    private let rightStack:    UIStackView
    private let titleStack:    UIStackView
    private let titleLabel:    UILabel
    private let subtitleLabel: UILabel

    private var heightConstraint: NSLayoutConstraint?

    // MARK: Init

    init(title: String? = nil, subtitle: String? = nil, showShop: Bool = false) {
        self.currentTitle = title
        self.currentSubtitle = subtitle
        self.isShopVisible = showShop
        self.menuCircle = GlassCircleButton(sfSymbol: "line.3.horizontal", size: 48)
        self.shopCircle = GlassCircleButton(sfSymbol: "globe", size: 48)
        self.logoutCircle = GlassCircleButton(sfSymbol: "rectangle.portrait.and.arrow.right", size: 48)
        self.rightStack = UIStackView()
        self.titleStack = UIStackView()
        self.titleLabel = UILabel()
        self.subtitleLabel = UILabel()
        super.init(frame: .zero)
        setupUI()
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    // MARK: Passthrough Hit Testing

    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        let hitView = super.hitTest(point, with: event)
        if hitView === self || hitView === rightStack {
            return nil
        }
        return hitView
    }

    // MARK: Layout

    override func layoutSubviews() {
        super.layoutSubviews()
        updateHeightForSafeArea()
    }

    override func safeAreaInsetsDidChange() {
        super.safeAreaInsetsDidChange()
        updateHeightForSafeArea()
    }

    private func updateHeightForSafeArea() {
        let safeTop = safeAreaInsets.top
        heightConstraint?.constant = safeTop + 54
    }

    // MARK: Setup

    private func setupUI() {
        backgroundColor = .clear

        let h = heightAnchor.constraint(equalToConstant: 54)
        h.isActive = true
        heightConstraint = h

        // Left floating menu button
        menuCircle.onTap = { [weak self] in
            self?.onMenuTap?()
        }
        menuCircle.translatesAutoresizingMaskIntoConstraints = false
        addSubview(menuCircle)

        // Right floating action button(s)
        shopCircle.onTap = { [weak self] in
            self?.onShopTap?()
        }
        shopCircle.isHidden = !isShopVisible
        shopCircle.translatesAutoresizingMaskIntoConstraints = false

        logoutCircle.onTap = { [weak self] in
            self?.onLogoutTap?()
        }
        logoutCircle.translatesAutoresizingMaskIntoConstraints = false

        rightStack.axis = .horizontal
        rightStack.alignment = .center
        rightStack.spacing = 10
        rightStack.addArrangedSubview(shopCircle)
        rightStack.addArrangedSubview(logoutCircle)
        rightStack.translatesAutoresizingMaskIntoConstraints = false
        addSubview(rightStack)

        // Optional centered inline title + subtitle (no logo, no background bar)
        titleLabel.font = UIFont.systemFont(ofSize: 16, weight: .semibold)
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

        NSLayoutConstraint.activate([
            menuCircle.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 16),
            menuCircle.bottomAnchor.constraint(equalTo: bottomAnchor, constant: -4),
            menuCircle.widthAnchor.constraint(equalToConstant: 48),
            menuCircle.heightAnchor.constraint(equalToConstant: 48),

            shopCircle.widthAnchor.constraint(equalToConstant: 48),
            shopCircle.heightAnchor.constraint(equalToConstant: 48),

            logoutCircle.widthAnchor.constraint(equalToConstant: 48),
            logoutCircle.heightAnchor.constraint(equalToConstant: 48),

            rightStack.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -16),
            rightStack.bottomAnchor.constraint(equalTo: bottomAnchor, constant: -4),

            titleStack.centerYAnchor.constraint(equalTo: menuCircle.centerYAnchor),
            titleStack.leadingAnchor.constraint(greaterThanOrEqualTo: menuCircle.trailingAnchor, constant: 12),
            titleStack.trailingAnchor.constraint(lessThanOrEqualTo: rightStack.leadingAnchor, constant: -12),
            titleStack.centerXAnchor.constraint(equalTo: centerXAnchor)
        ])

        applyTitles(title: currentTitle, subtitle: currentSubtitle, animated: false)
    }

    func update(title: String?, subtitle: String?, showShop: Bool, animated: Bool) {
        currentTitle = title
        currentSubtitle = subtitle
        applyTitles(title: title, subtitle: subtitle, animated: animated)

        if isShopVisible != showShop {
            isShopVisible = showShop
            if animated {
                if showShop {
                    shopCircle.alpha = 0
                    shopCircle.isHidden = false
                    UIView.animate(withDuration: 0.20, delay: 0, options: [.beginFromCurrentState, .allowUserInteraction]) {
                        self.shopCircle.alpha = 1.0
                    }
                } else {
                    UIView.animate(withDuration: 0.18, delay: 0, options: [.beginFromCurrentState]) {
                        self.shopCircle.alpha = 0
                    } completion: { _ in
                        self.shopCircle.isHidden = true
                        self.shopCircle.alpha = 1.0
                    }
                }
            } else {
                shopCircle.isHidden = !showShop
                shopCircle.alpha = showShop ? 1.0 : 0.0
            }
        }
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
}
