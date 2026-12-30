/**
 * page-cache.js
 * Reusable Cache-First helper for NewKet dynamic pages (Accueil, Catalogue, Boutiques).
 *
 * Strategy:
 * - First visit: fetch from Supabase -> store in IndexedDB via idb-keyval.
 * - Revisit within TTL: render immediately from cache (0 network call, 0 flash) + restore scroll.
 * - Pull-to-Refresh: call clearPageCache(key) -> fetch fresh data -> overwrite cache.
 * - Infinite Scroll: append newly loaded items to existing cache entry.
 *
 * Automatic expiration:
 * - Default TTL: 30 minutes (configurable per page).
 * - Scroll positions are stored in sessionStorage (cleared automatically when the app closes).
 */
import { get, set, del } from 'idb-keyval';

const CACHE_PREFIX = 'nk_page_cache_v1_';
const SCROLL_PREFIX = 'nk_scroll_v1_';
export const DEFAULT_TTL_MS = 30 * 60 * 1000; // 30 minutes

const logCache = (...args) => {
    try {
        console.log('[NK-Cache]', ...args);
    } catch (_) {}
};

/**
 * Retrieve cached page data if present and not expired.
 * @param {string} key
 * @param {number} [ttlMs=DEFAULT_TTL_MS]
 * @returns {Promise<any|null>}
 */
export async function getPageCache(key, ttlMs = DEFAULT_TTL_MS) {
    try {
        const entry = await get(CACHE_PREFIX + key);
        if (!entry || typeof entry !== 'object') {
            logCache('MISS', key);
            return null;
        }
        const ageMs = Date.now() - (entry.updatedAt || 0);
        if (ageMs > ttlMs) {
            logCache('EXPIRED', key, `age=${Math.round(ageMs / 1000)}s`);
            await del(CACHE_PREFIX + key);
            return null;
        }
        logCache('HIT', key, `age=${Math.round(ageMs / 1000)}s`);
        return entry.data ?? null;
    } catch (err) {
        logCache('GET_ERROR', key, err?.message || err);
        return null;
    }
}

/**
 * Store page data in cache with the current timestamp.
 * @param {string} key
 * @param {any} data
 */
export async function setPageCache(key, data) {
    try {
        await set(CACHE_PREFIX + key, {
            data,
            updatedAt: Date.now()
        });
        logCache('SET', key);
    } catch (err) {
        logCache('SET_ERROR', key, err?.message || err);
    }
}

/**
 * Invalidate cache for a given page (used on Pull-to-Refresh).
 * @param {string} key
 */
export async function clearPageCache(key) {
    try {
        await del(CACHE_PREFIX + key);
        logCache('CLEAR', key);
    } catch (err) {
        logCache('CLEAR_ERROR', key, err?.message || err);
    }
}

function getCurrentScrollY() {
    return Math.round(Math.max(
        window.scrollY || 0,
        document.documentElement?.scrollTop || 0,
        document.body?.scrollTop || 0
    ));
}

function applyScrollY(y) {
    try {
        window.scrollTo({ top: y, behavior: 'instant' });
    } catch (_) {
        window.scrollTo(0, y);
    }
    if (document.documentElement && document.documentElement.scrollTop !== y) {
        document.documentElement.scrollTop = y;
    }
    if (document.body && document.body.scrollTop !== y) {
        document.body.scrollTop = y;
    }
}

/**
 * Save current vertical scroll position for the active page session.
 * @param {string} key
 */
export function saveScrollPosition(key) {
    try {
        const y = getCurrentScrollY();
        if (y === 0) {
            const existing = parseInt(sessionStorage.getItem(SCROLL_PREFIX + key) || '0', 10);
            if (existing > 0 && document.visibilityState === 'hidden') return;
        }
        sessionStorage.setItem(SCROLL_PREFIX + key, String(y));
        logCache('SCROLL_SAVE', key, `y=${y}`);
    } catch (err) {
        logCache('SCROLL_SAVE_ERROR', key, err?.message || err);
    }
}

/**
 * Restore saved vertical scroll position after async content renders.
 * Retries until document height can accommodate the saved position (or timeout).
 * @param {string} key
 */
export function restoreScrollPosition(key) {
    try {
        const raw = sessionStorage.getItem(SCROLL_PREFIX + key);
        const y = raw ? parseInt(raw, 10) : 0;
        logCache('SCROLL_RESTORE_START', key, `saved=${y}`);
        if (!(y > 0)) return;

        let attempts = 0;
        const maxAttempts = 20; // ~3 seconds
        const tryRestore = () => {
            attempts += 1;
            const docHeight = Math.max(
                document.documentElement?.scrollHeight || 0,
                document.body?.scrollHeight || 0
            );
            const maxScroll = Math.max(0, docHeight - window.innerHeight);
            if (maxScroll >= y * 0.85 || attempts >= maxAttempts) {
                const target = Math.min(y, maxScroll);
                applyScrollY(target);
                logCache('SCROLL_RESTORE_DONE', key, `target=${target}`, `saved=${y}`, `maxScroll=${maxScroll}`, `attempts=${attempts}`);
                return;
            }
            setTimeout(tryRestore, 150);
        };
        requestAnimationFrame(tryRestore);
    } catch (err) {
        logCache('SCROLL_RESTORE_ERROR', key, err?.message || err);
    }
}

/**
 * Compute a stable cache key for the current page (including query params like ?id=...).
 * @returns {string}
 */
export function getCurrentPageCacheKey() {
    const path = (window.location?.pathname || '/index.html').toLowerCase();
    const search = window.location?.search || '';
    return `${path}${search}`;
}

const CACHEABLE_PAGES = new Set([
    'index.html',
    'catalog.html',
    'shops.html',
    'shop.html',
    'product.html'
]);

/**
 * Check if the current page is one of the 5 cache-first dynamic pages.
 * @returns {boolean}
 */
export function isCacheablePage() {
    const rawPath = (window.location?.pathname || '').toLowerCase();
    const fileName = rawPath.split('/').filter(Boolean).pop() || 'index.html';
    const withHtml = fileName.endsWith('.html') ? fileName : `${fileName}.html`;
    return CACHEABLE_PAGES.has(fileName) || CACHEABLE_PAGES.has(withHtml);
}

/**
 * Automatically persist and restore scroll position for the 5 cache-first pages.
 */
export function initScrollPersistence() {
    if (typeof window === 'undefined' || !isCacheablePage()) return;
    if (window.__nkScrollPersistenceInit) return;
    window.__nkScrollPersistenceInit = true;

    const key = getCurrentPageCacheKey();
    logCache('INIT_SCROLL', key, `readyState=${document.readyState}`);
    let scrollTimer = null;
    const save = () => saveScrollPosition(key);
    const saveDebounced = () => {
        if (scrollTimer) return;
        scrollTimer = setTimeout(() => {
            scrollTimer = null;
            save();
        }, 120);
    };

    document.addEventListener('scroll', saveDebounced, { passive: true, capture: true });
    window.addEventListener('scroll', saveDebounced, { passive: true });
    window.addEventListener('pagehide', save, { passive: true });
    window.addEventListener('beforeunload', save, { passive: true });
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') save();
    });

    // Restore after DOM/layout settles (retries while async grids render)
    if (document.readyState === 'complete') {
        restoreScrollPosition(key);
    } else {
        window.addEventListener('DOMContentLoaded', () => restoreScrollPosition(key), { once: true });
        window.addEventListener('load', () => restoreScrollPosition(key), { once: true });
    }
}

if (typeof window !== 'undefined') {
    window.NewKetPageCache = {
        getPageCache,
        setPageCache,
        clearPageCache,
        saveScrollPosition,
        restoreScrollPosition,
        getCurrentPageCacheKey,
        isCacheablePage,
        DEFAULT_TTL_MS
    };
    initScrollPersistence();
}
