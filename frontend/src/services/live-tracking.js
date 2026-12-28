/**
 * NewKet — Native Live Tracking Service (iOS ActivityKit & Android Live Notifications)
 * ====================================================================================
 * Connecte les événements de commande Supabase en temps réel aux API système natives :
 *   - Sur iOS : ActivityKit (Dynamic Island + Lock Screen Widget SwiftUI)
 *   - Sur Android : Notifications persistantes de suivi en direct (Lock Screen + Progress Stepper)
 *   - Sur Web/PWA : Mode dégradé sécurisé (no-op avec logs clairs)
 */

import { BackgroundLocationHub } from './background-location-hub.js';

const STORAGE_KEY_LOGS = 'newket_native_diag_logs';
const MAX_LOCAL_LOGS = 40;

// ─── Statuts Backend NewKet ➔ Échelons de Progression ─────────────────────────

const STEP_MAPPING = {
    'PENDING': {
        step: 1,
        progress: 0.15,
        title: 'Commande confirmée',
        description: 'Votre paiement est validé. En attente de la boutique.',
    },
    'PAID_HELD': {
        step: 1,
        progress: 0.25,
        title: 'Paiement sécurisé 🔒',
        description: 'Fonds sous séquestre. En attente de la boutique.',
    },
    'PROCESSING': {
        step: 2,
        progress: 0.40,
        title: 'Préparation en cours',
        description: 'Le vendeur prépare vos articles.',
    },
    'READY_FOR_DELIVERY': {
        step: 2,
        progress: 0.50,
        title: 'Colis prêt',
        description: 'Le vendeur a préparé votre commande.',
    },
    'SHIPPED': {
        step: 3,
        progress: 0.65,
        title: 'Commande expédiée',
        description: 'Votre colis a quitté la boutique.',
    },
    'IN_DELIVERY': {
        step: 3,
        progress: 0.85,
        title: 'En cours de livraison 🛵',
        description: 'Le vendeur arrive bientôt. Préparez votre code secret OTP !',
    },
    'DELIVERED': {
        step: 4,
        progress: 1.0,
        title: 'Commande livrée 🎉',
        description: 'Colis remis par le vendeur. Merci pour votre confiance !',
    },
    'COMPLETED': {
        step: 4,
        progress: 1.0,
        title: 'Commande terminée ✅',
        description: 'Transaction clôturée avec succès.',
    },
    'CANCELLED': {
        step: 1,
        progress: 0.0,
        title: 'Commande annulée ❌',
        description: 'La commande a été annulée.',
        isCancelled: true,
    },
    'REFUNDED': {
        step: 1,
        progress: 0.0,
        title: 'Commande remboursée 💳',
        description: 'Les fonds ont été restitués sur votre compte.',
        isCancelled: true,
    },
    'DISPUTED': {
        step: 2,
        progress: 0.5,
        title: 'Litige en cours ⚠️',
        description: 'Notre service client examine votre réclamation.',
        isCancelled: true,
    },
    'NO_SHOW': {
        step: 3,
        progress: 0.80,
        title: 'Absence signalée ⚠️',
        description: 'Le vendeur est sur place mais n\'a pas pu vous joindre. Contactez-le vite !',
        isCancelled: true,
    },
};


// 🏪 Statuts Vendeur NewKet ➔ Échelons de Progression
const VENDOR_STEP_MAPPING = {
    'PENDING': {
        step: 1,
        progress: 0.15,
        title: 'Nouvelle commande 🛍️',
        description: 'Un client a commandé. En attente de validation.',
    },
    'PAID_HELD': {
        step: 1,
        progress: 0.25,
        title: 'Paiement garanti 🔒',
        description: 'Fonds sécurisés par NewKet. Vous pouvez préparer le colis !',
    },
    'PROCESSING': {
        step: 2,
        progress: 0.40,
        title: 'Préparation en cours 📦',
        description: 'Emballage des articles et vérification des références.',
    },
    'READY_FOR_DELIVERY': {
        step: 2,
        progress: 0.50,
        title: 'Colis prêt à livrer 🏷️',
        description: 'Votre colis est emballé et prêt à être livré.',
    },
    'SHIPPED': {
        step: 3,
        progress: 0.65,
        title: 'Départ en livraison 🚚',
        description: 'Vous êtes en route pour livrer la commande au client.',
    },
    'IN_DELIVERY': {
        step: 3,
        progress: 0.85,
        title: 'Arrivé sur place 🛵',
        description: 'Vous êtes chez le client. Demandez le code secret OTP pour valider la vente.',
    },
    'DELIVERED': {
        step: 4,
        progress: 1.0,
        title: 'Vente livrée avec succès 🎉',
        description: 'Code OTP validé ! Colis remis au client. Vos fonds sont débloqués !',
    },
    'COMPLETED': {
        step: 4,
        progress: 1.0,
        title: 'Vente clôturée 💰',
        description: 'Fonds disponibles sur votre solde NewKet.',
    },
    'CANCELLED': {
        step: 1,
        progress: 0.0,
        title: 'Vente annulée ❌',
        description: 'La commande client a été annulée. Vos articles sont remis en stock.',
        isCancelled: true,
    },
    'REFUNDED': {
        step: 1,
        progress: 0.0,
        title: 'Vente remboursée ↩️',
        description: 'Le montant a été remboursé au client par le séquestre NewKet.',
        isCancelled: true,
    },
    'DISPUTED': {
        step: 2,
        progress: 0.5,
        title: 'Litige client ouvert ⚠️',
        description: 'Litige signalé sur cette vente. Envoyez vos preuves de livraison.',
        isCancelled: true,
    },
    'NO_SHOW': {
        step: 3,
        progress: 0.75,
        title: 'Client introuvable ⏳',
        description: 'Absence signalée. Le client a 48h pour répondre ou la commande sera annulée.',
        isCancelled: true,
    },
};

// ─── Service Singleton ─────────────────────────────────────────────────────────

class LiveOrderTrackerService {
    constructor() {
        this.plugin = null;
        this.isNative = false;
        this.platform = 'web';
        this.isSupported = false;
        this.activeOrderIds = new Set();
        this._initPromise = null;
        this.lastError = null;
        this.lastOperation = null;
    }

    /**
     * Enregistre un événement dans les logs locaux (localStorage).
     */
    logEvent(tag, message, status = 'INFO', details = null) {
        const time = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        const date = new Date().toISOString();
        const entry = {
            id: 'log-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
            time,
            date,
            tag,
            message: String(message || ''),
            status, // 'SUCCESS', 'ERROR', 'WARNING', 'INFO'
            details: details ? (typeof details === 'object' ? details : { info: details }) : null
        };

        try {
            const raw = localStorage.getItem(STORAGE_KEY_LOGS);
            const list = raw ? JSON.parse(raw) : [];
            list.unshift(entry);
            if (list.length > MAX_LOCAL_LOGS) {
                list.length = MAX_LOCAL_LOGS;
            }
            localStorage.setItem(STORAGE_KEY_LOGS, JSON.stringify(list));
        } catch (_) {
            // LocalStorage quota or access error
        }

        console.info(`[LiveOrderTracker][${tag}] [${status}] ${message}`, details || '');
        return entry;
    }

    /**
     * Récupère tous les logs stockés localement.
     */
    getLocalLogs() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY_LOGS);
            return raw ? JSON.parse(raw) : [];
        } catch (_) {
            return [];
        }
    }

    /**
     * Efface les logs stockés localement.
     */
    clearLogs() {
        try {
            localStorage.removeItem(STORAGE_KEY_LOGS);
        } catch (_) {}
    }

    /**
     * Initialise le plugin Capacitor natif.
     */
    async init() {
        if (this._initPromise) return this._initPromise;

        this._initPromise = (async () => {
            this.platform = window.Capacitor?.getPlatform?.() || (window.location.protocol === 'capacitor:' ? 'ios' : 'web');
            this.isNative = Boolean(
                window.Capacitor?.isNativePlatform?.() ||
                this.platform === 'ios' ||
                this.platform === 'android'
            );

            if (!this.isNative) {
                this.logEvent('INIT', 'Exécution en mode Web / PWA (Live Activities désactivées)', 'INFO');
                this.isSupported = false;
                return { available: false, enabled: false, reason: 'WEB_ENVIRONMENT' };
            }

            try {
                // 1. Chercher d'abord dans window.Capacitor.Plugins
                let pluginInstance = window.Capacitor?.Plugins?.LiveActivityPlugin;

                // 2. Fallback via registerPlugin si nécessaire
                if (!pluginInstance) {
                    try {
                        const { registerPlugin } = await import('@capacitor/core');
                        pluginInstance = registerPlugin('LiveActivityPlugin');
                    } catch (impErr) {
                        this.logEvent('INIT', 'Import @capacitor/core échoué : ' + impErr?.message, 'WARNING');
                    }
                }

                if (!pluginInstance) {
                    throw new Error('Plugin LiveActivityPlugin introuvable dans le runtime Capacitor.');
                }

                this.plugin = pluginInstance;

                // Vérifier la disponibilité native
                const status = await this.plugin.isAvailable();
                this.isSupported = Boolean(status?.available && status?.enabled);

                this.logEvent('INIT', `Plugin natif prêt (Plateforme: ${this.platform})`, this.isSupported ? 'SUCCESS' : 'WARNING', {
                    available: status?.available,
                    enabled: status?.enabled,
                    iosVersion: status?.iosVersion
                });

                // Écouter les push tokens APNs (iOS)
                if (this.plugin.addListener) {
                    this.plugin.addListener('activityPushToken', (data) => {
                        this.logEvent('APNS', 'Push token reçu pour ' + data?.orderId, 'INFO');
                        this._syncPushTokenWithBackend(data?.orderId, data?.token);
                    });
                }

                return status;
            } catch (err) {
                this.lastError = err?.message || String(err);
                this.isSupported = false;
                this.logEvent('INIT', 'Échec initialisation plugin natif : ' + this.lastError, 'ERROR');
                return { available: false, enabled: false, error: this.lastError };
            }
        })();

        return this._initPromise;
    }

    /**
     * Démarre ou met à jour le suivi en direct pour une commande donnée.
     * @param {Object} order - Objet commande NewKet
     * @returns {Promise<Object>} Résultat complet (sans masquer les erreurs)
     */
    async trackOrder(order, options = {}) {
        if (!order || !order.id) {
            throw new Error('Données de commande invalides : order.id est requis.');
        }

        await this.init();

        const rawStatus = String(order.status || 'PENDING').toUpperCase();

        // Détection automatique du rôle (Vendeur ou Acheteur)
        const currentUserId = typeof localStorage !== 'undefined' ? localStorage.getItem('newketUserId') : null;
        const currentUserEmail = typeof localStorage !== 'undefined' ? localStorage.getItem('newketUserEmail') : null;
        const isVendorRole = options?.role === 'vendor' || (
            (order.vendor_id && currentUserId && String(order.vendor_id) === String(currentUserId)) ||
            (order.vendor_email && currentUserEmail && String(order.vendor_email).toLowerCase() === String(currentUserEmail).toLowerCase())
        ) && !(order.user_id && currentUserId && String(order.user_id) === String(currentUserId));

        const activeDict = isVendorRole ? VENDOR_STEP_MAPPING : STEP_MAPPING;
        const mapping = activeDict[rawStatus] || activeDict['PROCESSING'] || STEP_MAPPING[rawStatus] || STEP_MAPPING['PROCESSING'];

        const orderId = String(order.id);
        const trackingRole = isVendorRole ? 'vendor' : 'customer';

        // Synchroniser le hub GPS arrière-plan (indépendant de la modale)
        if (rawStatus === 'IN_DELIVERY' || rawStatus === 'SHIPPED') {
            BackgroundLocationHub.startOrder(orderId, trackingRole);
        } else if (rawStatus === 'DELIVERED' || rawStatus === 'COMPLETED' || rawStatus === 'CANCELLED' || rawStatus === 'REFUNDED') {
            BackgroundLocationHub.stopOrder(orderId);
        }
        const orderNumber = isVendorRole 
            ? (order.order_number ? `Vente ${order.order_number}` : `#VENTE-${orderId.slice(0, 6).toUpperCase()}`)
            : (order.order_number || `#NK-${orderId.slice(0, 6).toUpperCase()}`);
            
        const shopName = isVendorRole
            ? (order.customer_name || 'Client NewKet')
            : (order.shop_name || order.shops?.name || 'NewKet');
        const itemCount = Array.isArray(order.items) ? order.items.length : (Number(order.item_count) || 1);
        const etaText = order.eta_text || order.estimated_delivery_time || order.eta || null;

        const payload = {
            orderId,
            orderNumber,
            shopName,
            itemCount,
            status: rawStatus,
            statusTitle: mapping.title,
            statusDescription: mapping.description,
            progress: mapping.progress,
            currentStep: mapping.step,
            totalSteps: 4,
            etaText,
            isCancelled: Boolean(mapping.isCancelled),
        };

        if (!this.isNative) {
            const msg = 'Live Activities non supportées sur le Web. Test simulé avec succès.';
            this.logEvent('TRACK', msg, 'INFO', payload);
            return { success: true, simulated: true, message: msg };
        }

        if (!this.plugin) {
            const err = new Error('Plugin LiveActivityPlugin non chargé sur cet appareil.');
            this.logEvent('TRACK', err.message, 'ERROR');
            throw err;
        }

        if (!this.isSupported && this.plugin) {
            // Tenter de demander les permissions si nécessaire (ex: Android 13+ POST_NOTIFICATIONS)
            if (typeof this.plugin.requestPermissions === 'function') {
                try {
                    await this.plugin.requestPermissions();
                    const status = await this.plugin.isAvailable();
                    this.isSupported = Boolean(status?.available && status?.enabled);
                } catch (permErr) {
                    this.logEvent('PERM', 'Demande de permission : ' + (permErr?.message || permErr), 'WARNING');
                }
            }
        }

        if (!this.isSupported) {
            const platformSettings = this.platform === 'android' ? 'les Paramètres de notifications Android' : 'les Réglages iOS';
            const err = new Error(`Suivi en direct désactivé ou non autorisé dans ${platformSettings} pour NewKet.`);
            this.logEvent('TRACK', err.message, 'ERROR');
            throw err;
        }

        try {
            let result;
            if (this.activeOrderIds.has(orderId)) {
                this.lastOperation = 'UPDATE';
                result = await this.plugin.updateActivity(payload);
                this.logEvent('UPDATE', `Activité mise à jour pour ${orderNumber} (${rawStatus})`, 'SUCCESS', result);
            } else {
                this.lastOperation = 'START';
                result = await this.plugin.startActivity(payload);
                this.activeOrderIds.add(orderId);
                this.logEvent('START', `Activité créée pour ${orderNumber} (${rawStatus})`, 'SUCCESS', result);
            }

            // Auto-fermeture si terminée
            if (rawStatus === 'DELIVERED' || rawStatus === 'COMPLETED' || rawStatus === 'CANCELLED' || rawStatus === 'REFUNDED') {
                setTimeout(() => {
                    this.stopTracking(orderId).catch(() => {});
                }, 20000);
            }

            return {
                success: true,
                orderId,
                activityId: result?.activityId || null,
                updated: Boolean(result?.updated),
                status: rawStatus
            };
        } catch (err) {
            this.lastError = err?.message || String(err);
            this.logEvent(this.lastOperation || 'TRACK', `Échec de l'opération : ${this.lastError}`, 'ERROR', { payload });
            throw err;
        }
    }

    /**
     * Met à jour le suivi avec un ID de commande et un nouveau statut.
     * @param {string} orderId
     * @param {string} newStatus
     */
    async updateStatus(orderId, newStatus) {
        if (!orderId) throw new Error('orderId requis pour updateStatus');
        let order = window.OrderManager?.data?.find?.(o => o.id === orderId);
        if (!order) {
            order = { id: orderId, status: newStatus };
        } else {
            order = { ...order, status: newStatus };
        }
        return this.trackOrder(order);
    }

    /**
     * Arrête l'activité de suivi pour une commande.
     * @param {string} orderId
     */
    async stopTracking(orderId) {
        if (orderId) {
            BackgroundLocationHub.stopOrder(String(orderId));
        } else {
            BackgroundLocationHub.stopAll();
        }

        await this.init();

        if (!this.isNative) {
            this.logEvent('STOP', `Arrêt simulé (Web) pour ${orderId || 'toutes'}`, 'INFO');
            return { success: true, simulated: true };
        }

        if (!this.plugin) {
            throw new Error('Plugin natif non disponible.');
        }

        try {
            this.lastOperation = 'STOP';
            const res = await this.plugin.endActivity({ orderId: orderId || null });
            if (orderId) {
                this.activeOrderIds.delete(orderId);
            } else {
                this.activeOrderIds.clear();
            }
            this.logEvent('STOP', `Activité arrêtée pour ${orderId || 'toutes'}`, 'SUCCESS', res);
            return { success: true, orderId };
        } catch (err) {
            this.lastError = err?.message || String(err);
            this.logEvent('STOP', `Erreur lors de l'arrêt : ${this.lastError}`, 'ERROR');
            throw err;
        }
    }

    /**
     * Récupère le diagnostic complet (JS + Natif iOS/Android).
     */
    async getDiagnostics() {
        await this.init();

        const diag = {
            timestamp: new Date().toISOString(),
            platform: this.platform,
            isNative: this.isNative,
            isSupported: this.isSupported,
            pluginRegistered: Boolean(this.plugin),
            lastOperation: this.lastOperation,
            lastError: this.lastError,
            activeOrdersInJS: Array.from(this.activeOrderIds),
            localLogsCount: this.getLocalLogs().length,
            native: null
        };

        if (this.plugin && typeof this.plugin.getDiagnostics === 'function') {
            try {
                const nativeDiag = await this.plugin.getDiagnostics();
                diag.native = nativeDiag;
            } catch (err) {
                diag.native = { error: 'Échec getDiagnostics() natif: ' + (err?.message || err) };
            }
        }

        return diag;
    }

    /**
     * Envoie le token push au backend Supabase si nécessaire.
     */
    async _syncPushTokenWithBackend(orderId, token) {
        if (!window.supabaseClient || !orderId || !token) return;
        try {
            const currentUserId = typeof localStorage !== 'undefined' ? localStorage.getItem('newketUserId') : null;
            const currentUserEmail = typeof localStorage !== 'undefined' ? localStorage.getItem('newketUserEmail') : null;

            const { data: order } = await window.supabaseClient
                .from('orders')
                .select('user_id, customer_id, vendor_id, vendor_email')
                .eq('id', orderId)
                .maybeSingle();

            const isVendor = order && (
                (order.vendor_id && currentUserId && String(order.vendor_id) === String(currentUserId)) ||
                (order.vendor_email && currentUserEmail && String(order.vendor_email).toLowerCase() === String(currentUserEmail).toLowerCase())
            ) && !(order.user_id && currentUserId && String(order.user_id) === String(currentUserId));

            const updateField = isVendor ? { vendor_live_activity_token: token } : { live_activity_token: token };

            await window.supabaseClient
                .from('orders')
                .update(updateField)
                .eq('id', orderId);
        } catch (_) {}
    }
}

export const LiveOrderTracker = new LiveOrderTrackerService();
if (typeof window !== 'undefined') {
    window.LiveOrderTracker = LiveOrderTracker;
}
