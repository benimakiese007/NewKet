// app.js - Centralized entry point for NewKet services
// This file aggregates all the main modules to optimize loading and maintainability (Phases 5 & 6)

import { inject } from '@vercel/analytics';
import { initGoogleAnalytics } from './google-analytics.js';
import './supabase-client.js';
import './supabase-adapter.js';
import './api-client.js';
import './sanitize.js';

import './config-manager.js';

import './auth.js';
import './products.js';
import './orders.js';
import './delivery-tracking.js';
import './call-notifier.js';
import './favorites.js';
import './currency.js';
import './managers.js';
import './profile-manager.js';
import './user-manager.js';

import './ui-helpers.js';
import './ui.js';
import './pull-to-refresh.js';
import './components-loader.js';
import './search.js';
import './debug-overlay.js';

// main.js is usually the last one as it depends on initialized UI
import './main.js';

// Initialize Vercel Analytics only in production contexts.
// This avoids local 403/noise when debug script is blocked by browser policies/ad blockers.
const isNativeCapacitor = () => {
    try {
        return (
            window.location?.protocol === 'capacitor:' ||
            !!(window.Capacitor && (
                (typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform()) ||
                window.Capacitor.isNative ||
                window.Capacitor.getPlatform?.() === 'ios' ||
                window.Capacitor.getPlatform?.() === 'android'
            )) ||
            document.documentElement?.classList?.contains('capacitor-native') ||
            document.documentElement?.classList?.contains('is-ios-capacitor') ||
            document.documentElement?.classList?.contains('is-android-capacitor')
        );
    } catch {
        return false;
    }
};

const isLocalHost = !isNativeCapacitor() && (
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1'
);

if (!isLocalHost && !/controladmin/i.test(window.location?.hostname || '')) {
    const startVercelAnalytics = (choices) => {
        if (!choices?.analytics || window.__newketVercelAnalyticsInitialized) return;
        window.__newketVercelAnalyticsInitialized = true;
        try { inject(); } catch (err) {
            console.warn('[NewKet] Vercel Analytics disabled:', err?.message || err);
        }
    };
    window.addEventListener('nk:consent', (event) => startVercelAnalytics(event.detail));
    startVercelAnalytics(window.NewKetCookieConsent?.getChoices?.());
}

try {
    initGoogleAnalytics();
} catch (err) {
    console.warn('[NewKet] Google Analytics disabled:', err?.message || err);
}

const isAdminPage =
    window.location.pathname.includes('/admin/') ||
    window.location.pathname.endsWith('/admin') ||
    window.location.pathname.includes('/pages/admin/');

const deferredImports = [
    { load: () => import('./behavior-tracking.js') },
    { load: () => import('./csv-export.js') },
    { load: () => import('./realtime-notifications.js') },
    { load: () => import('./live-tracking.js') },
    { load: () => import('./presence-manager.js') }
];

if (isAdminPage) {
    deferredImports.push(
        { load: () => import('./branding-manager.js'), requiresBackend: true },
        { load: () => import('./admin-layout.js') },
        { load: () => import('./invoice-qr.js') }
    );
} else {
    deferredImports.push(
        { load: () => import('./invoice-qr.js') }
    );
}
deferredImports.push({ load: () => import('./security-page.js') });

const resolveBackendReady = async () => {
    if (!isLocalHost) return true;
    if (window.newketBackendReady === true) return true;
    if (window.newketBackendReady === false) return false;
    if (window.ApiClient?.isLocalBackendReady) {
        const ready = await window.ApiClient.isLocalBackendReady(1200);
        window.newketBackendReady = ready;
        return ready;
    }
    return true;
};

const scheduleDeferredImports = async () => {
    console.log('[App] scheduleDeferredImports started');
    try {
        const backendReady = await resolveBackendReady();
        console.log('[App] backendReady:', backendReady);
        const tasks = deferredImports
            .filter((entry) => backendReady || !entry.requiresBackend)
            .map((entry) => {
                console.log('[App] Loading deferred import...', entry);
                return entry.load().catch(err => {
                    console.error('[App] Failed to load deferred module:', err);
                });
            });
        await Promise.allSettled(tasks);
        console.log('[App] scheduleDeferredImports finished');
    } catch (err) {
        console.error('[App] scheduleDeferredImports crashed:', err);
    }
};

if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(scheduleDeferredImports, { timeout: 1500 });
} else {
    window.setTimeout(scheduleDeferredImports, 1000);
}

// Global fallback for broken images
window.addEventListener('error', function(e) {
    if (e.target && e.target.tagName && e.target.tagName.toLowerCase() === 'img') {
        const fallbackUrl = 'https://res.cloudinary.com/dzhnphyp3/image/upload/f_auto,q_auto/v1782572380/newket_assets/frontend/src/assets/Images/default.jpg';
        const finalUrl = typeof window.resolvePath === 'function' ? window.resolvePath(fallbackUrl) : fallbackUrl;
        
        // Prevent infinite loops if the fallback itself fails
        if (e.target.src !== finalUrl && !e.target.hasAttribute('data-global-fallback-applied')) {
            e.target.setAttribute('data-global-fallback-applied', 'true');
            e.target.removeAttribute('srcset');
            e.target.removeAttribute('sizes');
            e.target.src = finalUrl;
        }
    }
}, true); // Use capture phase to catch the error event
import './lens.js';

// Global Deep Link Handler for iOS / Android Widgets, Shortcuts (newket://) & App Links (https://newket.vercel.app/...)
const handleDeepLinkRoute = (rawUrl) => {
    if (!rawUrl) return;

    if (rawUrl.startsWith('https://newket.vercel.app')) {
        console.info('[NewKet] App Link HTTPS reçu :', rawUrl);
        try {
            const parsed = new URL(rawUrl);
            const routePath = parsed.pathname.replace(/\/+$/, '') || '/';
            const query = parsed.search || '';
            const hash = parsed.hash || '';
            const isCap = window.Capacitor?.isNativePlatform?.() ?? false;
            if (!isCap) {
                window.location.href = routePath + query + hash;
                return;
            }
            let target = '/index.html';
            if (routePath === '/' || routePath === '/index.html') {
                target = '/index.html';
            } else if (routePath.startsWith('/src/pages/')) {
                target = routePath.endsWith('.html') ? routePath : `${routePath}.html`;
            } else if (routePath === '/admin' || routePath === '/admin/') {
                target = '/src/pages/admin/index.html';
            } else if (routePath.startsWith('/admin/')) {
                const sub = routePath.replace(/^\/admin\//, '');
                target = `/src/pages/admin/${sub.endsWith('.html') ? sub : sub + '.html'}`;
            } else if (routePath.startsWith('/facture/')) {
                const orderId = routePath.replace(/^\/facture\//, '');
                window.location.href = `/src/pages/invoice-verify.html?order_id=${encodeURIComponent(orderId)}${hash}`;
                return;
            } else {
                const clean = routePath.replace(/^\/+/, '');
                target = `/src/pages/${clean.endsWith('.html') ? clean : clean + '.html'}`;
            }
            window.location.href = target + query + hash;
        } catch (_) {}
        return;
    }

    if (!rawUrl.startsWith('newket://')) return;
    console.info('[NewKet] Deep link reçu :', rawUrl);

    // On iOS native, SceneDelegate + Swift coordinator handle deep link
    // navigation directly via handleDeepLink(url:). On Android and web/PWA,
    // handle routing here in JS to avoid dropping intents.
    const isNativeIOS = window.Capacitor?.getPlatform?.() === 'ios';
    if (isNativeIOS) {
        console.info('[NewKet] Deep link géré nativement par Swift — JS ignoré.');
        return;
    }

    const route = rawUrl.replace('newket://', '').toLowerCase().split('?')[0].split('#')[0].replace(/^\/+/, '');
    if (route === 'shops' || route === 'shop' || route === 'boutique' || route === 'boutiques') {
        window.location.href = '/src/pages/shops.html';
    } else if (route === 'notifications' || route === 'notif' || route === 'notifs') {
        if (window.DrawersManager?.openNotifications) window.DrawersManager.openNotifications();
        else if (window.NotificationManager?.openUI) window.NotificationManager.openUI();
    } else if (route === 'favorites' || route === 'fav' || route === 'favoris') {
        if (window.DrawersManager?.openFavorites) window.DrawersManager.openFavorites();
        else if (window.FavoritesManager?.openUI) window.FavoritesManager.openUI();
    } else if (route === 'achat' || route === 'cart' || route === 'panier') {
        window.location.href = '/src/pages/achat.html';
    } else if (route === 'account' || route === 'compte' || route === 'profile') {
        window.location.href = '/src/pages/account.html';
    } else if (route === 'product' || route === 'produit') {
        try {
            const parsedUrl = new URL(rawUrl.replace('newket://', 'http://localhost/'));
            const id = parsedUrl.searchParams.get('id');
            if (id) {
                window.location.href = `/src/pages/product.html?id=${encodeURIComponent(id)}`;
            } else {
                window.location.href = '/src/pages/catalog.html';
            }
        } catch (_) {
            window.location.href = '/src/pages/catalog.html';
        }
    }
};

// ── Mise à jour Android in-app via GitHub Releases ───────────────────────────
// Vérification discrète (non bloquante) uniquement sur Android natif.
// Sur iOS et web, ce module ne fait rien.
import('./app-update.js')
    .then(({ initAppUpdater }) => initAppUpdater())
    .catch(e => console.warn('[AppUpdate] Init échouée :', e?.message));

const setupDeepLinkRouter = async () => {
    try {
        const CapApp = window.Capacitor?.Plugins?.App;
        if (!CapApp) return;

        // Cas 1 : app déjà ouverte → reçoit le lien via appUrlOpen
        CapApp.addListener('appUrlOpen', (data) => {
            handleDeepLinkRoute(data?.url || '');
        });

        // Cas 2 : app fermée → le lien est dans getLaunchUrl() au démarrage
        // C'est ce chemin qui est emprunté quand on tape sur le widget
        const launchData = await CapApp.getLaunchUrl();
        if (launchData?.url) {
            handleDeepLinkRoute(launchData.url);
        }
    } catch (_) {}
};
setupDeepLinkRouter();
