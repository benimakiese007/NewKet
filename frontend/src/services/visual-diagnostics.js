// Read-only UI observations. Navigation targets omit query strings and fragments.
const KEY = 'nk_visual_debug_events';
let events = [];
let nativeListenersInstalled = false;
try { events = JSON.parse(sessionStorage.getItem(KEY) || '[]').slice(0, 40); } catch (_) {}

function record(message) {
    events.unshift({ time: new Date().toLocaleTimeString(), message });
    events = events.slice(0, 40);
    try { sessionStorage.setItem(KEY, JSON.stringify(events)); } catch (_) {}
}

function pathOf(value) {
    try {
        const url = new URL(value, location.href);
        return url.origin === location.origin ? url.pathname : url.origin;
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
    const native = window.Capacitor?.Plugins;
    if (!nativeListenersInstalled && native?.NativeHeaderButtons && native?.NativeTabBar) {
        nativeListenersInstalled = true;
        for (const name of ['burgerTap', 'backTap', 'rightTap']) {
            native.NativeHeaderButtons.addListener(name, () => record('Bouton natif : ' + name)).catch(() => {});
        }
        native.NativeTabBar.addListener('tabChanged', data => record('Onglet natif : ' + data.tabId)).catch(() => {});
    }
    const [header, tab] = await Promise.all([
        native?.NativeHeaderButtons?.getVisualDiagnostics?.().catch(() => null) ?? null,
        native?.NativeTabBar?.getVisualDiagnostics?.().catch(() => null) ?? null
    ]);
    const buttons = [...document.querySelectorAll('button, a[href], [role="button"]')]
        .filter(el => !el.closest('#nk-debug-panel, #nk-debug-pill') && isVisible(el));
    const clipped = buttons.filter(el => el.scrollWidth > el.clientWidth + 2 || el.scrollHeight > el.clientHeight + 2);
    const unlabeled = buttons.filter(el => !el.getAttribute('aria-label') && !el.getAttribute('title')
        && !el.textContent.trim());
    const describe = el => (el.id || el.getAttribute('aria-label') || el.tagName.toLowerCase()).slice(0, 60);
    const links = buttons.filter(el => el.matches('a[href]')).slice(0, 12)
        .map(el => describe(el) + ' → ' + pathOf(el.getAttribute('href')));
    const lines = [
        'Page : ' + pathOf(location.href),
        'Liquid Glass natif visible : ' + (header?.available ? header.glassViews : 'indisponible'),
        'Boutons natifs du haut : ' + (header?.available ? header.headerButtons : 'indisponible'),
        'Barre native : ' + (tab?.available ? (tab.visible ? 'visible' : 'masquée') + ' · ' + tab.tabs + ' onglets' : 'indisponible'),
        'Commandes web visibles : ' + buttons.length,
        'Textes potentiellement coupés : ' + clipped.length,
        'Commandes sans libellé détecté : ' + unlabeled.length,
        ...clipped.slice(0, 10).map(el => 'Taille à vérifier : ' + describe(el)),
        ...unlabeled.slice(0, 10).map(el => 'Libellé à vérifier : ' + describe(el)),
        '', 'Liens visibles', ...links,
        '', 'Derniers clics et ouvertures',
        ...events.map(e => e.time + ' · ' + e.message)
    ];
    return lines.join('\n');
}
