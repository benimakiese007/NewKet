/**
 * NewKet — Background Location Hub
 * ---------------------------------
 * Gère un seul suivi GPS actif pour plusieurs commandes simultanées (ex: commande X et Y),
 * indépendamment de l'ouverture/fermeture de la modale de suivi.
 *
 * - Si un plugin natif de géolocalisation arrière-plan (@capacitor-community/background-geolocation)
 *   est disponible sur iOS/Android, il est utilisé en priorité (pilule bleue iOS / Foreground Service Android).
 * - Sinon (Web, PWA ou ancienne version native sans le plugin), fallback propre sur navigator.geolocation.watchPosition.
 * - Arrêt automatique recommandé dès la validation OTP (DELIVERED / COMPLETED) ou annulation.
 */

const STORAGE_KEY = 'newket_active_tracking_orders';
const BROADCAST_THROTTLE_MS = 4500;
const HEARTBEAT_INTERVAL_MS = 5000;

class BackgroundLocationHubService {
    constructor() {
        /** @type {Map<string, { role: string, channel: any, paused: boolean }>} */
        this.activeOrders = new Map();
        this.lastLocation = null;
        this.lastBroadcastAt = 0;

        this._watchId = null;
        this._nativeWatcherId = null;
        this._heartbeatTimer = null;
        this._isRunning = false;
        this._mode = 'idle'; // 'idle' | 'native' | 'web'
        this._lastError = null;
        this._listeners = new Set();

        this._restoreFromStorage();
    }

    /**
     * Démarre le partage GPS pour une commande donnée.
     * @param {string} orderId
     * @param {'vendor'|'customer'} role
     */
    startOrder(orderId, role = 'vendor') {
        const id = String(orderId || '').trim();
        if (!id) return false;

        if (this.activeOrders.has(id)) {
            const entry = this.activeOrders.get(id);
            entry.role = role === 'customer' ? 'customer' : 'vendor';
            entry.paused = false;
            console.info(`[TRACKING][Hub] startOrder (existante) id=${id} role=${entry.role} mode=${this._mode}`);
            this._persistToStorage();
            this._ensureWatcherRunning();
            return true;
        }

        const channel = this._createChannel(id);
        const normalizedRole = role === 'customer' ? 'customer' : 'vendor';
        this.activeOrders.set(id, {
            role: normalizedRole,
            channel,
            paused: false,
        });
        console.info(`[TRACKING][Hub] startOrder (nouvelle) id=${id} role=${normalizedRole} total=${this.activeOrders.size}`);

        this._persistToStorage();
        this._ensureWatcherRunning();
        return true;
    }

    /**
     * Arrête le partage GPS pour une commande (ex: après validation OTP).
     * Coupe automatiquement le GPS global si plus aucune commande n'est active.
     * @param {string} orderId
     */
    stopOrder(orderId) {
        const id = String(orderId || '').trim();
        if (!id || !this.activeOrders.has(id)) return;

        const entry = this.activeOrders.get(id);
        if (entry?.channel) {
            this._removeChannel(entry.channel);
        }
        this.activeOrders.delete(id);
        this._persistToStorage();

        if (this.activeOrders.size === 0) {
            this._stopWatcher();
        }
    }

    /**
     * Met en pause / reprend le partage GPS pour une commande précise.
     */
    setOrderPaused(orderId, paused) {
        const id = String(orderId || '').trim();
        const entry = this.activeOrders.get(id);
        if (!entry) return;
        entry.paused = Boolean(paused);
        this._persistToStorage();

        if (entry.channel) {
            entry.channel.send({
                type: 'broadcast',
                event: 'tracking-pause',
                payload: { role: entry.role, paused: entry.paused, timestamp: Date.now() },
            }).catch(() => {});
        }
    }

    /**
     * Arrête toutes les commandes suivies et coupe le GPS.
     */
    stopAll() {
        for (const [, entry] of this.activeOrders.entries()) {
            if (entry?.channel) {
                this._removeChannel(entry.channel);
            }
        }
        this.activeOrders.clear();
        this._persistToStorage();
        this._stopWatcher();
    }

    /**
     * Synchronise les commandes actives avec la source de vérité Supabase
     * (utile au démarrage / redémarrage de l'app).
     * @param {Array<{ id: string, role?: string }>} activeList
     */
    syncWithActiveOrders(activeList = []) {
        const desiredIds = new Set();
        for (const item of activeList) {
            const id = String(item?.id || '').trim();
            if (!id) continue;
            desiredIds.add(id);
            if (!this.activeOrders.has(id)) {
                this.startOrder(id, item?.role || 'vendor');
            }
        }

        for (const existingId of Array.from(this.activeOrders.keys())) {
            if (!desiredIds.has(existingId)) {
                this.stopOrder(existingId);
            }
        }
    }

    /**
     * Retourne la liste des IDs actuellement suivis.
     */
    getActiveOrderIds() {
        return Array.from(this.activeOrders.keys());
    }

    /**
     * Diagnostic rapide pour le panneau debug (mode actif, plugin dispo, dernière erreur).
     */
    getDiagnostics() {
        const nativeBg = this._getNativeBackgroundPlugin();
        return {
            isRunning: this._isRunning,
            mode: this._mode,
            nativePluginPresent: Boolean(nativeBg && typeof nativeBg.addWatcher === 'function'),
            nativeWatcherId: this._nativeWatcherId,
            webWatchId: this._watchId,
            activeOrderIds: this.getActiveOrderIds(),
            hasLastLocation: Boolean(this.lastLocation),
            lastError: this._lastError,
        };
    }

    /**
     * Permet à la modale Leaflet de s'abonner aux mises à jour locales de position.
     * @param {(coords: {lat:number,lng:number,accuracy?:number,heading?:number}) => void} cb
     * @returns {() => void} unsubscribe
     */
    onLocation(cb) {
        if (typeof cb !== 'function') return () => {};
        this._listeners.add(cb);
        if (this.lastLocation) {
            try { cb(this.lastLocation); } catch (_) {}
        }
        return () => this._listeners.delete(cb);
    }

    _getNativeBackgroundPlugin() {
        try {
            return window.Capacitor?.Plugins?.BackgroundGeolocation || null;
        } catch (_) {
            return null;
        }
    }

    _getSupabaseClient() {
        return window.supabaseClient || (window.Supabase && window.Supabase.client) || null;
    }

    _createChannel(orderId) {
        const client = this._getSupabaseClient();
        if (!client || typeof client.channel !== 'function') return null;
        const channel = client.channel(`order-tracking:${orderId}`, {
            config: { broadcast: { self: false } },
        });
        channel.subscribe((status) => {
            console.info(`[TRACKING][Hub] channel order-tracking:${orderId} status=${status}`);
        });
        return channel;
    }

    _removeChannel(channel) {
        try {
            const client = this._getSupabaseClient();
            if (client && typeof client.removeChannel === 'function') {
                client.removeChannel(channel);
            }
        } catch (_) {}
    }

    _ensureWatcherRunning() {
        if (this._isRunning) return;
        this._isRunning = true;

        const nativeBg = this._getNativeBackgroundPlugin();
        if (nativeBg && typeof nativeBg.addWatcher === 'function') {
            console.info('[TRACKING][Hub] Démarrage du watcher natif BackgroundGeolocation...');
            try {
                const res = nativeBg.addWatcher(
                    {
                        backgroundMessage: 'Votre position est partagée pour la livraison en cours.',
                        backgroundTitle: 'Livraison NewKet en direct',
                        requestPermissions: true,
                        stale: false,
                        distanceFilter: 5,
                    },
                    (location, error) => {
                        if (error) {
                            this._lastError = error?.message || String(error);
                            console.warn('[TRACKING][Hub] Erreur watcher natif:', this._lastError);
                            return;
                        }
                        if (!location) return;
                        this._handleLocation({
                            lat: location.latitude,
                            lng: location.longitude,
                            accuracy: location.accuracy,
                            heading: location.bearing,
                        });
                    }
                );
                // Sur iOS Capacitor, addWatcher peut retourner une Promise OU un watcherId directement (ou undefined)
                if (res && typeof res.then === 'function') {
                    res.then((watcherId) => {
                        this._nativeWatcherId = watcherId;
                        this._mode = 'native';
                        this._lastError = null;
                        console.info('[TRACKING][Hub] Watcher natif actif (async id=' + watcherId + ')');
                    }).catch((err) => {
                        this._lastError = err?.message || String(err);
                        console.warn('[TRACKING][Hub] Échec addWatcher natif, fallback Web:', this._lastError);
                        this._startWebWatch();
                    });
                } else {
                    this._nativeWatcherId = res || 'native-active';
                    this._mode = 'native';
                    this._lastError = null;
                    console.info('[TRACKING][Hub] Watcher natif actif (sync id=' + this._nativeWatcherId + ')');
                }
            } catch (err) {
                this._lastError = err?.message || String(err);
                console.warn('[TRACKING][Hub] Exception addWatcher natif, fallback Web:', this._lastError);
                this._startWebWatch();
            }
        } else {
            this._lastError = 'Plugin natif BackgroundGeolocation introuvable';
            console.info('[TRACKING][Hub] Plugin natif absent → fallback Web watchPosition');
            this._startWebWatch();
        }

        if (!this._heartbeatTimer) {
            this._heartbeatTimer = setInterval(() => {
                if (this.lastLocation && this.activeOrders.size > 0) {
                    this._broadcastAll(this.lastLocation);
                }
            }, HEARTBEAT_INTERVAL_MS);
        }
    }

    _startWebWatch() {
        if (!('geolocation' in navigator) || this._watchId != null) return;
        this._mode = 'web';
        this._watchId = navigator.geolocation.watchPosition(
            (pos) => {
                this._handleLocation({
                    lat: pos.coords.latitude,
                    lng: pos.coords.longitude,
                    accuracy: pos.coords.accuracy,
                    heading: pos.coords.heading,
                });
            },
            () => {},
            { enableHighAccuracy: true, maximumAge: 3000, timeout: 10000 }
        );
    }

    _stopWatcher() {
        this._isRunning = false;
        this._mode = 'idle';

        if (this._nativeWatcherId != null) {
            const idToRemove = this._nativeWatcherId;
            this._nativeWatcherId = null;
            const nativeBg = this._getNativeBackgroundPlugin();
            if (nativeBg && typeof nativeBg.removeWatcher === 'function') {
                console.info(`[TRACKING][Hub] Arrêt watcher natif id=${idToRemove}`);
                try {
                    const res = nativeBg.removeWatcher({ id: idToRemove });
                    if (res && typeof res.catch === 'function') {
                        res.catch((err) => {
                            console.warn('[TRACKING][Hub] Erreur removeWatcher:', err?.message || err);
                        });
                    }
                } catch (err) {
                    console.warn('[TRACKING][Hub] Exception removeWatcher:', err?.message || err);
                }
            }
        }

        if (this._watchId != null && 'geolocation' in navigator) {
            navigator.geolocation.clearWatch(this._watchId);
            this._watchId = null;
        }

        if (this._heartbeatTimer) {
            clearInterval(this._heartbeatTimer);
            this._heartbeatTimer = null;
        }
    }

    _handleLocation(coords) {
        this.lastLocation = coords;
        for (const cb of this._listeners) {
            try { cb(coords); } catch (_) {}
        }

        const now = Date.now();
        if (now - this.lastBroadcastAt >= BROADCAST_THROTTLE_MS) {
            this.lastBroadcastAt = now;
            this._broadcastAll(coords);
        }
    }

    _broadcastAll(coords) {
        const sessionToken = (() => {
            try { return sessionStorage.getItem('newket_session_token') || null; } catch (_) { return null; }
        })();

        for (const [orderId, entry] of this.activeOrders.entries()) {
            if (entry.paused) continue;

            // Si la modale a fermé/supprimé le canal partagé via removeChannel(), on le recrée automatiquement
            const state = entry.channel?.state;
            if (!entry.channel || state === 'closed' || state === 'errored') {
                console.warn(`[TRACKING][Hub] recréation canal id=${orderId} (state=${state})`);
                entry.channel = this._createChannel(orderId);
            }
            if (!entry.channel) continue;

            entry.channel.send({
                type: 'broadcast',
                event: 'location-update',
                payload: {
                    role: entry.role,
                    lat: coords.lat,
                    lng: coords.lng,
                    accuracy: coords.accuracy,
                    session_token: sessionToken,
                    timestamp: Date.now(),
                },
            }).then((res) => {
                console.info(`[TRACKING][Hub] broadcast id=${orderId} role=${entry.role} state=${entry.channel?.state} res=${res} lat=${coords.lat.toFixed(5)} lng=${coords.lng.toFixed(5)}`);
            }).catch((err) => {
                console.warn(`[TRACKING][Hub] broadcast ERREUR id=${orderId}:`, err?.message || err);
            });
        }
    }

    _persistToStorage() {
        try {
            const list = Array.from(this.activeOrders.entries()).map(([id, entry]) => ({
                id,
                role: entry.role,
                paused: entry.paused,
            }));
            localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
        } catch (_) {}
    }

    _restoreFromStorage() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) return;
            const list = JSON.parse(raw);
            if (!Array.isArray(list)) return;
            for (const item of list) {
                const id = String(item?.id || '').trim();
                if (!id) continue;
                this.activeOrders.set(id, {
                    role: item.role === 'customer' ? 'customer' : 'vendor',
                    channel: null, // sera recréé à la synchronisation Supabase
                    paused: Boolean(item.paused),
                });
            }
        } catch (_) {}
    }
}

export const BackgroundLocationHub = new BackgroundLocationHubService();
if (typeof window !== 'undefined') {
    window.BackgroundLocationHub = BackgroundLocationHub;
}
