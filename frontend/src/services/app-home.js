import './debug-overlay.js';
import { inject } from '@vercel/analytics';
import { initGoogleAnalytics } from './google-analytics.js';
import './HeroSlider.js';
import './supabase-client.js';
import './supabase-adapter.js';
import { isNativeCapacitor } from './api-client.js';
import './sanitize.js';

import './config-manager.js';
import './branding-manager.js';
import './security-page.js';

import './auth.js';
import './profile-manager.js';
import './currency.js';
import './favorites.js';
import './managers.js';
import './products.js';

import './ui-helpers.js';
import './ui.js';
import './pull-to-refresh.js';
import './search.js';
import './components-loader.js';
import './main.js';
import './call-notifier.js';

const isLocalHost = !isNativeCapacitor() && (
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1'
);

if (!isLocalHost) {
    const startVercelAnalytics = (choices) => {
        if (!choices?.analytics || window.__newketVercelAnalyticsInitialized) return;
        window.__newketVercelAnalyticsInitialized = true;
        try { inject(); } catch (err) {
            console.warn('[NewKet Home] Vercel Analytics disabled:', err?.message || err);
        }
    };
    window.addEventListener('nk:consent', (event) => startVercelAnalytics(event.detail));
    startVercelAnalytics(window.NewKetCookieConsent?.getChoices?.());
}

try {
    initGoogleAnalytics();
} catch (err) {
    console.warn('[NewKet Home] Google Analytics disabled:', err?.message || err);
}

function runIdle(callback) {
    if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(callback, { timeout: 2500 });
        return;
    }

    window.setTimeout(callback, 1200);
}

runIdle(async () => {
    try {

        await import('./realtime-notifications.js');
        await import('./presence-manager.js');
        await import('./behavior-tracking.js');

        if (window.PresenceManager?.init) {
            window.PresenceManager.init().catch((err) => {
                console.warn('[NewKet Home] PresenceManager init failed:', err?.message || err);
            });
        }

        if (window.BehaviorTracking?.init) {
            window.BehaviorTracking.init();
        }

        // Lazy-load visual search (lens) only when its trigger is visible
        const lensBtn = document.getElementById('lens-btn');
        if (lensBtn && lensBtn.offsetParent !== null) {
            await import('./lens.js');
        }
    } catch (err) {
        console.warn('[NewKet Home] Deferred home modules failed:', err?.message || err);
    }
});
