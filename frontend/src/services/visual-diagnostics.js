// Read-only UI observations. Navigation targets omit query strings and fragments.
const KEY = 'nk_visual_debug_events';
const PAGES_KEY = 'nk_visual_debug_pages';
let events = [];
let nativeListenersInstalled = false;
try { events = JSON.parse(sessionStorage.getItem(KEY) || '[]').slice(0, 40); } catch (_) {}

function record(message) {
    events.unshift({ time: new Date().toLocaleTimeString(), message });
    events = events.slice(0, 40);
    try { sessionStorage.setItem(KEY, JSON.stringify(events)); } catch (_) {}
}

if (typeof window !== 'undefined') {
    window.nkLogGlassStep = (message, level = 'log') => {
        const text = '[LiquidGlass] ' + message;
        record(text);
        try {
            if (level === 'warn') console.warn(text);
            else if (level === 'error') console.error(text);
            else console.log(text);
        } catch (_) {}
    };
}

function pathOf(value) {
    try {
        const url = new URL(value, location.href);
        return url.origin === location.origin ? (url.pathname || '/') : url.origin;
    } catch (_) { return 'destination inconnue'; }
}

function isVisible(el) {
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) > 0
        && rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < innerHeight
        && rect.right > 0 && rect.left < innerWidth;
}

if (typeof document !== 'undefined') {
    record('Page ouverte : ' + pathOf(location.href));
    document.addEventListener('click', event => {
        const button = event.target?.closest?.('button, a[href], [role="button"]');
        if (!button || button.closest('#nk-debug-panel, #nk-debug-pill')) return;
        const label = button.id || button.getAttribute('aria-label') || button.tagName.toLowerCase();
        const href = button.getAttribute('href');
        record('Clic : ' + label.slice(0, 60) + (href ? ' → ' + pathOf(href) : ''));
    }, true);
    window.addEventListener('popstate', () => record('Retour : ' + pathOf(location.href)));
    window.addEventListener('pageshow', event => {
        if (event.persisted) record('Page restaurée : ' + pathOf(location.href));
    });
    ['nativeOverlayOpen', 'nativeOverlayClose'].forEach(name =>
        window.addEventListener(name, () => record(name === 'nativeOverlayOpen' ? 'Volet ouvert' : 'Volet fermé'))
    );
}

export async function getVisualReport() {
    // Read the page before waiting for native replies or hiding the navigation.
    const buttons = [...document.querySelectorAll('button, a[href], [role="button"]')]
        .filter(el => !el.closest('#nk-debug-panel, #nk-debug-pill, #nk-debug-card') && isVisible(el));
    const clipped = buttons.filter(el => el.scrollWidth > el.clientWidth + 2 || el.scrollHeight > el.clientHeight + 2);
    const unlabeled = buttons.filter(el => !el.getAttribute('aria-label') && !el.getAttribute('title')
        && !el.textContent.trim());
    const small = buttons.filter(el => {
        const r = el.getBoundingClientRect();
        return r.width < 44 || r.height < 44;
    });
    const covered = buttons.filter(el => {
        const r = el.getBoundingClientRect();
        const x = r.left + r.width / 2, y = r.top + r.height / 2;
        if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return false;
        const top = document.elementFromPoint(x, y);
        return top && top !== el && !el.contains(top) && !top.contains(el);
    });
    const describe = el => (el.getAttribute('aria-label') || el.title || el.textContent.trim().replace(/\s+/g, ' ') || el.id || el.tagName.toLowerCase()).slice(0, 60);
    const size = el => {
        const r = el.getBoundingClientRect();
        return describe(el) + ' (' + Math.round(r.width) + ' × ' + Math.round(r.height) + ')';
    };
    const cartButton = document.getElementById('cartExploreCatalog');
    const dashboardMenu = document.querySelector('#adminMobileMenuBtn, #customerMobileBtn, #vendorMobileBtn');
    const logos = [...document.querySelectorAll('.header-brand-image')].filter(isVisible);
    const duplicateLabels = new Map();
    for (const el of buttons) {
        const label = (el.getAttribute('aria-label') || el.textContent).trim().replace(/\s+/g, ' ');
        if (label) duplicateLabels.set(label, (duplicateLabels.get(label) || 0) + 1);
    }
    const repeated = [...duplicateLabels].filter(([, count]) => count > 1);
    const visibleState = el => !el ? 'absent' : isVisible(el) ? 'visible' : 'masqué ou hors écran';
    const page = pathOf(location.href);
    const cartState = visibleState(cartButton);
    const drawerState = window.SidebarManager?.state?.isDrawerOpen ? 'ouvert' : visibleState(dashboardMenu);
    const links = buttons.filter(el => el.matches('a[href]')).slice(0, 12)
        .map(el => describe(el) + ' → ' + pathOf(el.getAttribute('href')));
    const webLines = [
        'Commandes web visibles : ' + buttons.length,
        'Textes potentiellement coupés : ' + clipped.length,
        'Commandes sans libellé détecté : ' + unlabeled.length,
        'Commandes de moins de 44 px : ' + small.length,
        'Commandes potentiellement recouvertes : ' + covered.length,
        'Bouton Explorer le catalogue : ' + cartState,
        'Menu dashboard : ' + drawerState,
        'Logos NewKet visibles dans l’en-tête : ' + logos.length,
        'Libellés répétés à vérifier : ' + repeated.length,
        ...repeated.slice(0, 10).map(([label, count]) => 'Libellé répété : ' + label.slice(0, 60) + ' × ' + count),
        ...clipped.slice(0, 10).map(el => 'À vérifier, texte coupé : ' + size(el)),
        ...unlabeled.slice(0, 10).map(el => 'À vérifier, libellé : ' + size(el)),
        ...small.slice(0, 10).map(el => 'À vérifier, taille : ' + size(el)),
        ...covered.slice(0, 10).map(el => 'À vérifier, superposition : ' + size(el))
    ];
    const native = window.Capacitor?.Plugins;
    if (!nativeListenersInstalled && native?.NativeHeaderButtons && native?.NativeTabBar) {
        nativeListenersInstalled = true;
        for (const name of ['burgerTap', 'backTap', 'rightTap']) {
            native.NativeHeaderButtons.addListener(name, () => record('Bouton natif : ' + name)).catch(() => {});
        }
        native.NativeTabBar.addListener('tabChanged', data => record('Onglet natif : ' + data.tabId)).catch(() => {});
    }
    const [header, tab, adminNav] = await Promise.all([
        native?.NativeHeaderButtons?.getVisualDiagnostics?.().catch(() => null) ?? null,
        native?.NativeTabBar?.getVisualDiagnostics?.().catch(() => null) ?? null,
        native?.AdminNavbar?.getVisualDiagnostics?.().catch(() => null) ?? null
    ]);
    const activeNav = adminNav?.visible ? adminNav : header;
    const htmlClasses = document.documentElement.classList;
    const webHeaderEl = document.querySelector('nav.bg-newket-header:not(#checkout-progress), .newket-dashboard-header, .dashboard-topbar');
    const webHeaderBg = webHeaderEl ? getComputedStyle(webHeaderEl).backgroundColor : 'absent';
    const edgeInfo = activeNav?.topEdgeStyle
        ? `${activeNav.topEdgeStyle} (masqué=${activeNav.topEdgeHidden ? 'oui' : 'non'})`
        : 'indisponible';
    const titleInfo = activeNav && (activeNav.titleText || activeNav.subtitleText)
        ? `"${activeNav.titleText || ''}" / "${activeNav.subtitleText || ''}"`
        : 'aucun';
    const lines = [
        'Page : ' + page,
        'iOS : ' + (activeNav?.iosVersion || 'non-iOS') + ' · Liquid Glass API : ' + (activeNav?.liquidGlassAvailable ? 'oui' : 'non'),
        'Classes HTML : is-ios-capacitor=' + (htmlClasses.contains('is-ios-capacitor') ? 'oui' : 'non')
            + ' · has-native-glass-header=' + (htmlClasses.contains('has-native-glass-header') ? 'oui' : 'non'),
        'Fond header web : ' + webHeaderBg,
        'Scroll Edge Effect (haut) : ' + edgeInfo,
        'Liquid Glass natif visible : ' + (activeNav?.available ? activeNav.glassViews : 'indisponible'),
        'Boutons natifs du haut : ' + (activeNav?.available ? activeNav.headerButtons : 'indisponible')
            + (header?.available ? ' (headerVisible=' + (header.headerVisible ? 'oui' : 'non') + ')' : ''),
        'AdminNavbar natif : ' + (adminNav?.available ? (adminNav.visible ? 'visible' : 'masqué') + ' · showShop=' + (adminNav.showShop ? 'oui' : 'non') : 'indisponible'),
        'Titre inline natif : ' + titleInfo,
        'Barre native : ' + (tab?.available ? (tab.visible ? 'visible' : 'masquée') + ' · ' + tab.tabs + ' onglets' : 'indisponible'),
        ...(tab?.available ? ['Onglet sélectionné : ' + (tab.selected || 'indisponible')] : []),
        ...webLines,
        '', 'Liens visibles', ...links,
        '', 'Derniers clics et ouvertures',
        ...events.map(e => e.time + ' · ' + e.message)
    ];
    return lines.join('\n');
}

function readPages() {
    try { return JSON.parse(sessionStorage.getItem(PAGES_KEY) || '[]').map(item => ({ ...item, page: item.page || '/' })); }
    catch (_) { return []; }
}

function savePageReport(report) {
    const page = pathOf(location.href);
    const pages = readPages().filter(item => item.page !== page);
    pages.push({ page, time: new Date().toLocaleTimeString(), report });
    try { sessionStorage.setItem(PAGES_KEY, JSON.stringify(pages.slice(-100))); } catch (_) {}
}

export async function getAllPagesVisualReport(currentReport) {
    const report = currentReport && currentReport !== 'Indisponible' ? currentReport : await getVisualReport();
    savePageReport(report);
    const pages = readPages();
    return 'Diagnostic des pages visitées · ' + pages.length + '\n\n' + pages
        .map(item => '── ' + item.page + ' · ' + item.time + ' ──\n' + item.report).join('\n\n');
}

if (typeof document !== 'undefined') {
    const capturePage = () => requestAnimationFrame(() => {
        getVisualReport().then(savePageReport).catch(() => {});
    });
    if (document.readyState === 'complete') capturePage();
    else window.addEventListener('load', capturePage, { once: true });
    window.addEventListener('pagehide', () => {
        const page = pathOf(location.href);
        const previous = readPages().find(item => item.page === page);
        const visible = [...document.querySelectorAll('button, a[href], [role="button"]')]
            .filter(el => !el.closest('#nk-debug-panel, #nk-debug-pill, #nk-debug-card') && isVisible(el));
        const summary = 'Dernier passage · commandes web visibles : ' + visible.length
            + '\nDerniers clics :\n' + events.map(e => e.time + ' · ' + e.message).join('\n');
        savePageReport(summary + (previous ? '\n\nMesure précédente\n' + previous.report.split('\n\nDerniers clics et ouvertures')[0] : ''));
    });
}
