/* newket EMarket Managed Utilities */

// ========== RECENTLY VIEWED MANAGER ==========
const RecentlyViewedManager = {
    maxItems: 10,
    getItems() {
        const items = localStorage.getItem('newketRecentlyViewed');
        return items ? JSON.parse(items) : [];
    },
    addItem(product) {
        if (!product || !product.id) return;
        let items = this.getItems();
        items = items.filter(item => item.id !== product.id);
        const firstImage = (window.splitImageCandidates
            ? window.splitImageCandidates(product.image || '')[0]
            : (product.image || '').split(/,(?=\s*(?:https?:\/\/|\/?(?:product-images|vendor-covers|user-assets|vendor-docs|site-assets)\/|Images\/))/i)[0]) || '';
        items.unshift({
            id: product.id,
            name: product.name,
            price: product.price || product.priceCDF,
            image: firstImage,
            category: product.category,
            viewedAt: new Date().toISOString()
        });
        if (items.length > this.maxItems) items = items.slice(0, this.maxItems);
        localStorage.setItem('newketRecentlyViewed', JSON.stringify(items));
        window.dispatchEvent(new CustomEvent('recentlyViewedUpdated'));
    },
    clearAll() {
        localStorage.removeItem('newketRecentlyViewed');
        window.dispatchEvent(new CustomEvent('recentlyViewedUpdated'));
    },
    render(containerId) {
        const container = document.getElementById(containerId);
        if (!container) return;
        const items = this.getItems();
        if (items.length === 0) {
            if (container.parentElement) container.parentElement.style.display = 'none';
            return;
        }
        if (container.parentElement) container.parentElement.style.display = 'block';
        container.innerHTML = items.map(p => `
            <div class="flex-shrink-0 w-40 group">
                <a href="${window.NewKetLinks?.buildProductPagePath ? window.NewKetLinks.buildProductPagePath({ productName: p.name, productId: p.id }) : window.resolvePath('product?id=' + p.id)}" class="block">
                    <div class="aspect-square bg-gray-50 rounded-2xl p-4 mb-3 flex items-center justify-center relative overflow-hidden group-hover:bg-gray-100 transition-colors">
                        <img src="${window.getOptimizedImageUrl ? window.getOptimizedImageUrl(p.image, { width: 320, quality: 80 }) : p.image}"${window.buildResponsiveImageSrcSet ? ` srcset="${window.buildResponsiveImageSrcSet(p.image, [120, 180, 240], { quality: 80 })}" sizes="160px"` : ''} loading="lazy" class="w-full h-full object-contain mix-blend-multiply transition-transform duration-500 group-hover:scale-110" alt="${String(p.name || '').replace(/"/g, '&quot;')}">
                    </div>
                    <h4 class="text-xs font-bold text-gray-900 truncate mb-1">${p.name}</h4>
                    <div class="text-xs font-black text-gray-900">${window.CurrencyManager ? CurrencyManager.formatPrice(p.price) : p.price + ' FC'}</div>
                </a>
            </div>
        `).join('');
    }
};

// ========== PROMO MANAGER ==========
const PromoManager = {
    promos: {},
    async init() {
        if (!window.ApiClient) {
            console.error('[PromoManager] ApiClient not found');
            return;
        }
        if (!window.AuthManager || window.AuthManager.role !== 'admin') {
            console.warn('[PromoManager] Init skipped: requires admin role');
            return;
        }

        if (this._fetchPromise) {
            await this._fetchPromise;
            return;
        }

        const lastFetch = localStorage.getItem('newket_promos_sync_time');
        const now = Date.now();
        if (lastFetch && (now - parseInt(lastFetch)) < 1000 * 60 * 5 && Object.keys(this.promos).length > 0) {
            window.dispatchEvent(new CustomEvent('promosUpdated'));
            return;
        }

        this._fetchPromise = (async () => {
            try {
                const data = await window.ApiClient.get('/promos', { suppressNetworkError: true });
                if (!data) return;

                if (data && data.length > 0) {
                    const promoMap = {};
                    data.forEach(p => {
                        promoMap[p.code] = {
                            type: p.type,
                            value: p.value,
                            maxUses: p.max_uses,
                            expiryDate: p.expiry_date,
                            currentUses: p.current_uses,
                            usedBy: p.used_by || []
                        };
                    });
                    this.promos = promoMap;
                }
                localStorage.setItem('newket_promos_sync_time', now.toString());
        } catch (e) {
            console.error('[PromoManager] Init error:', e);
        }
        })();
        await this._fetchPromise;
        this._fetchPromise = null;
        window.dispatchEvent(new CustomEvent('promosUpdated'));
    },
    getPromos() { return this.promos; },
    canApply(code, userId) {
        const promo = this.promos[code];
        if (!promo) return { valid: false, message: 'Ce code privilège n\'est pas reconnu par notre système.' };
        if (promo.maxUses !== null && promo.currentUses >= promo.maxUses) {
            return { valid: false, message: 'Cette offre exclusive est malheureusement victime de son succès.' };
        }
        if (promo.expiryDate) {
            const now = new Date();
            const expiry = new Date(promo.expiryDate);
            expiry.setHours(23, 59, 59, 999);
            if (now > expiry) return { valid: false, message: 'Cette offre prestigieuse a malheureusement expiré.' };
        }
        if (userId && promo.usedBy && promo.usedBy.includes(userId)) {
            return { valid: false, message: 'Vous avez déjà bénéficié de cette offre exclusive.' };
        }
        return { valid: true };
    },
    async incrementUsage(code) {
        if (!window.ApiClient) return;
        try {
            const data = await window.ApiClient.post('/promos/apply', { code });
            if (data && data.success) {
                await this.init(); 
            }
        } catch (error) {
            console.error('[NewKet] Error applying promo:', error);
        }
    }
};

// ========== ACTIVITY MANAGER ==========
const ActivityManager = {
    activities: [],
    async init(force = false) {
        if (!window.ApiClient) {
            console.error('[ActivityManager] ApiClient not found');
            return;
        }
        if (!window.AuthManager || window.AuthManager.role !== 'admin') {
            return;
        }

        if (this._fetchPromise) {
            await this._fetchPromise;
            return;
        }

        const lastFetch = localStorage.getItem('newket_activities_sync_time');
        const now = Date.now();
        const COOLDOWN = 1000 * 60 * 5; // 5 mins
        if (!force && lastFetch && (now - parseInt(lastFetch)) < COOLDOWN && this.activities.length > 0) {
            window.dispatchEvent(new CustomEvent('activitiesUpdated'));
            return;
        }

        this._fetchPromise = (async () => {
            try {
                const data = await window.ApiClient.get('/activities', { suppressNetworkError: true });
                if (!data) return;
                if (Array.isArray(data)) {
                    this.activities = data;
                }
                localStorage.setItem('newket_activities_sync_time', now.toString());
            } catch (e) {
                console.error('[ActivityManager] Init error:', e);
            }
        })();
        await this._fetchPromise;
        this._fetchPromise = null;
        window.dispatchEvent(new CustomEvent('activitiesUpdated'));

        // Realtime subscription
        this._setupRealtime();
    },

    _setupRealtime() {
        if (this._realtimeSubscription || !window.supabaseClient) return;
        this._realtimeSubscription = window.supabaseClient
            .channel('public:activities:manager')
            .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'activities' }, (payload) => {
                console.log('[ActivityManager] Realtime new activity:', payload);
                if (payload.new) {
                    this.activities.unshift(payload.new);
                    if (this.activities.length > 50) this.activities.pop();
                    window.dispatchEvent(new CustomEvent('activitiesUpdated'));
                }
            })
            .subscribe((status) => {
                console.log('[ActivityManager] Realtime status:', status);
            });
    },
    getActivities() { return this.activities; },
    getRecentActivity(limit = 5) { return this.activities.slice(0, limit); },
    async log(text, type = 'system') {
        if (!window.ApiClient) return;
        try {
            const inserted = await window.ApiClient.post('/activities', { text, type });
            if (inserted) {
                this.activities.unshift(inserted);
                if (this.activities.length > 50) this.activities.pop();
                window.dispatchEvent(new CustomEvent('activitiesUpdated'));
            }
        } catch (e) {
            console.error('[ActivityManager] Log error:', e);
        }
    },
    formatTime(isoString) {
        const date = new Date(isoString);
        const now = new Date();
        const diffInSeconds = Math.floor((now - date) / 1000);
        if (diffInSeconds < 60) return 'À l\'instant';
        if (diffInSeconds < 3600) return `${Math.floor(diffInSeconds / 60)} min`;
        if (diffInSeconds < 86400) return `${Math.floor(diffInSeconds / 3600)} h`;
        return date.toLocaleDateString();
    }
};

// ========== NOTIFICATION MANAGER ==========
const NotificationManager = {
    _isUserLoggedIn() {
        return !!(
            window.AuthManager?.user?.id ||
            localStorage.getItem('newketUserId') ||
            localStorage.getItem('newketUserEmail')
        );
    },

    notifications: (() => {
        try {
            const hasUser = !!(
                localStorage.getItem('newketUserId') ||
                localStorage.getItem('newketUserEmail')
            );
            if (!hasUser) return [];
            const raw = localStorage.getItem('newket_cached_notifications');
            return raw ? JSON.parse(raw) : [];
        } catch (_) {
            return [];
        }
    })(),

    async fetchFromSupabase() {
        if (!window.supabaseClient) return [];
        try {
            let user = window.AuthManager?.user;
            if (!user && window.supabaseClient.auth) {
                try {
                    const { data } = await window.supabaseClient.auth.getUser();
                    user = data?.user;
                } catch (_) {}
            }

            const userEmail = user?.email || localStorage.getItem('newketUserEmail') || '';
            const userId = user?.id || localStorage.getItem('newketUserId') || '';
            const userRole = localStorage.getItem('newketRole') || '';

            // SÉCURITÉ & CONFIDENTIALITÉ :
            // Si l'utilisateur n'est pas connecté (mode invité), NE JAMAIS charger de notifications privées !
            if (!userId && !userEmail) {
                console.log('[NotificationManager] Mode invité : aucune notification personnelle.');
                return [];
            }

            let query = window.supabaseClient
                .from('notifications')
                .select('id, user_id, user_email, title, message, type, target_role, read, date')
                .order('date', { ascending: false })
                .limit(50);

            if (userRole === 'admin') {
                // Admin voit toutes les notifications
            } else {
                const roleTargets = (userRole === 'supplier' || userRole === 'seller' || userRole === 'vendor')
                    ? 'all,supplier,suppliers'
                    : 'all,customer,customers';
                const conditions = [`and(user_id.is.null,user_email.is.null,target_role.in.(${roleTargets}))`];
                if (userId) conditions.push(`user_id.eq.${userId}`);
                if (userEmail) conditions.push(`user_email.eq.${userEmail}`);

                query = query.or(conditions.join(','));
            }

            const { data, error } = await query;
            if (!error && Array.isArray(data)) {
                console.log(`[NotificationManager] Supabase Direct Fetch: ${data.length} notifications chargées`);
                return data;
            }
        } catch (e) {
            console.warn('[NotificationManager] Supabase Direct Fetch warning:', e);
        }
        return [];
    },

    async init(force = false) {
        if (!this._isUserLoggedIn()) {
            this.notifications = [];
            this.updateBadge();
            window.dispatchEvent(new CustomEvent('notificationsUpdated'));
            return;
        }

        if (this._fetchPromise) {
            await this._fetchPromise;
            this.updateBadge();
            return;
        }

        const lastFetch = localStorage.getItem('newket_notifications_sync_time');
        const now = Date.now();
        const COOLDOWN = 1000 * 60 * 3; // 3 mins
        if (!force && lastFetch && (now - parseInt(lastFetch)) < COOLDOWN && this.notifications.length > 0) {
            this.updateBadge();
            window.dispatchEvent(new CustomEvent('notificationsUpdated'));
            return;
        }

        this._fetchPromise = (async () => {
            let data = null;
            // 1. Tenter via ApiClient
            if (window.ApiClient) {
                try {
                    data = await window.ApiClient.get('/notifications', { suppressNetworkError: true });
                } catch (e) {
                    console.warn('[NotificationManager] ApiClient get failed, bascule sur les fallbacks:', e?.message);
                }
            }

            // 2. Fallback Vercel direct si sur dev ou si ApiClient a échoué
            if (!data || !Array.isArray(data) || data.length === 0) {
                try {
                    const token = window.getSupabaseAccessToken ? window.getSupabaseAccessToken() : null;
                    const headers = token ? { 'Authorization': `Bearer ${token}` } : {};
                    const vRes = await fetch('https://newket.vercel.app/api/notifications', { headers });
                    if (vRes.ok) {
                        const json = await vRes.json();
                        if (Array.isArray(json) && json.length > 0) data = json;
                    }
                } catch (_) {}
            }

            // 3. Fallback direct Supabase (100% résilient sans passer par l'API Express)
            if (!data || !Array.isArray(data) || data.length === 0) {
                const sbData = await this.fetchFromSupabase();
                if (sbData && Array.isArray(sbData) && sbData.length > 0) {
                    data = sbData;
                }
            }

            if (data && Array.isArray(data)) {
                this.notifications = data;
                try {
                    localStorage.setItem('newket_cached_notifications', JSON.stringify(this.notifications));
                } catch (_) {}
            }
            localStorage.setItem('newket_notifications_sync_time', now.toString());
        })();
        await this._fetchPromise;
        this._fetchPromise = null;

        this.updateBadge();
        window.dispatchEvent(new CustomEvent('notificationsUpdated'));

        // Realtime subscription
        this._setupRealtime();
    },

    _setupRealtime() {
        if (!this._isUserLoggedIn() || this._realtimeSubscription || !window.supabaseClient) return;
        this._realtimeSubscription = window.supabaseClient
            .channel('public:notifications:manager')
            .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications' }, (payload) => {
                console.log('[NotificationManager] Realtime update:', payload);
                localStorage.removeItem('newket_notifications_sync_time');
                if (this._realtimeTimeout) clearTimeout(this._realtimeTimeout);
                this._realtimeTimeout = setTimeout(() => {
                    this.init(true).catch(err => console.error('[NotificationManager] Realtime sync error:', err));
                }, 800);
            })
            .subscribe((status) => {
                console.log('[NotificationManager] Realtime status:', status);
            });
    },
    getNotifications() { return this.notifications; },
    async addNotification(title, message, type = 'info', target = 'all') {
        if (!window.ApiClient) return null;
        try {
            const inserted = await window.ApiClient.post('/notifications', { title, message, type, target });
            if (inserted) {
                this.notifications.unshift(inserted);
                if (this.notifications.length > 50) this.notifications.pop();
                this.updateBadge();
                window.dispatchEvent(new CustomEvent('notificationsUpdated'));
                return inserted;
            }
        } catch (e) {
            console.error('[NotificationManager] Add error:', e);
        }
        return null;
    },
    async markAsRead(id) {
        if (!window.ApiClient) return;
        
        // Optimistic update
        const notif = this.notifications.find(n => n.id === id);
        if (notif && !notif.read) {
            notif.read = true;
            this.updateBadge();
            window.dispatchEvent(new CustomEvent('notificationsUpdated'));
        }

        try {
            await window.ApiClient.put(`/notifications/${id}/read`);
        } catch (e) {
            console.error('[NotificationManager] Mark read error:', e);
            // Revert on error
            if (notif) {
                notif.read = false;
                this.updateBadge();
                window.dispatchEvent(new CustomEvent('notificationsUpdated'));
            }
        }
    },
    async markAllAsRead() {
        const unread = this.notifications.filter(n => !n.read);
        if (unread.length === 0) return;

        const ids = unread.map(n => n.id).filter(Boolean);
        // Optimistic update
        unread.forEach(n => { n.read = true; });
        try {
            localStorage.setItem('newket_cached_notifications', JSON.stringify(this.notifications));
        } catch (_) {}
        this.updateBadge();
        window.dispatchEvent(new CustomEvent('notificationsUpdated'));

        // Primary: direct batch update via Supabase (avoids 404s from legacy /notifications/:id/read API route)
        if (window.supabaseClient && ids.length > 0) {
            try {
                const { error } = await window.supabaseClient
                    .from('notifications')
                    .update({ read: true })
                    .in('id', ids);
                if (!error) return;
                console.warn('[NotificationManager] markAllAsRead Supabase error, falling back to ApiClient:', error.message || error);
            } catch (e) {
                console.warn('[NotificationManager] markAllAsRead Supabase exception, falling back to ApiClient:', e?.message || e);
            }
        }

        // Fallback: legacy API route
        await Promise.all(unread.map(n =>
            window.ApiClient?.put?.(`/notifications/${n.id}/read`)?.catch(e => console.error(e))
        ));
    },
    getUnreadCount() { return this.notifications.filter(n => !n.read).length; },
    async deleteNotification(id) {
        if (!window.ApiClient) return;
        try {
            const result = await window.ApiClient.delete(`/notifications/${id}`);
            if (result && result.success) {
                this.notifications = this.notifications.filter(n => n.id !== id);
                this.updateBadge();
                window.dispatchEvent(new CustomEvent('notificationsUpdated'));
                return true;
            }
        } catch (e) {
            console.error('[NotificationManager] Delete error:', e);
        }
        return false;
    },
    async clearAll() {
        if (!window.ApiClient) return;
        try {
            const result = await window.ApiClient.delete('/notifications');
            if (result && result.success) {
                this.notifications = [];
                // Reset sync time and cached list to avoid ghost notifications after clear
                localStorage.removeItem('newket_notifications_sync_time');
                localStorage.removeItem('newket_cached_notifications');
                this.updateBadge();
                window.dispatchEvent(new CustomEvent('notificationsUpdated'));
                return true;
            }
        } catch (e) {
            console.error('[NotificationManager] Clear error:', e);
        }
        return false;
    },
    updateBadge() {
        const isLoggedIn = this._isUserLoggedIn();
        const unreadCount = isLoggedIn ? this.getUnreadCount() : 0;
        console.log(`[NotificationManager] updateBadge: ${unreadCount} non lues (connecté: ${isLoggedIn}, ${this.notifications.length} totales)`);
        const badges = document.querySelectorAll('.notification-badge, #notificationBadge, #mobileNotificationBadge, #desktopNotificationsBadge, #desktopNotificationBadge');
        badges.forEach(badge => {
            if (isLoggedIn && unreadCount > 0) {
                badge.textContent = unreadCount > 99 ? '99+' : unreadCount;
                badge.style.setProperty('display', 'flex', 'important');
                badge.classList.remove('hidden');
            } else {
                badge.style.setProperty('display', 'none', 'important');
                badge.classList.add('hidden');
            }
        });
    },
    toggleUI() {
        if (window.DrawersManager) {
            window.DrawersManager.toggleNotifications();
        } else {
            window.location.href = '/notifications';
        }
    },
    openUI() {
        if (window.DrawersManager) {
            window.DrawersManager.openNotifications();
        } else {
            window.location.href = '/notifications';
        }
    }
};

// Dès que le header est injecté dans le DOM, on force la mise à jour du badge.
// Cela corrige la race condition où updateBadge() était appelé avant que les
// éléments .notification-badge soient disponibles.
if (window.componentsLoaded) {
    // Le header est déjà là, on met à jour immédiatement
    NotificationManager.updateBadge();
} else {
    window.addEventListener('componentsLoaded', () => NotificationManager.updateBadge(), { once: true });
}

// ========== REVIEW MANAGER ==========
const ReviewManager = {
    reviews: [],
    async init() {
        if (!window.ApiClient) return;
        try {
            const data = await window.ApiClient.get('/reviews', { suppressNetworkError: true });
            if (!data) return;
            this.reviews = Array.isArray(data) ? data : [];
            window.dispatchEvent(new CustomEvent('reviewsUpdated'));
        } catch (e) {
            console.error('[ReviewManager] Init error:', e);
        }
    },
    getReviews() { return this.reviews; },
    async deleteReview(id) {
        if (!window.ApiClient) return { success: false, error: 'Client API non disponible' };
        try {
            const result = await window.ApiClient.delete(`/reviews/${id}`);
            if (result && result.success) {
                this.reviews = this.reviews.filter(r => r.id !== id);
                window.dispatchEvent(new CustomEvent('reviewsUpdated'));
                return result;
            }
            return { success: false, error: 'La suppression a échoué' };
        } catch (e) {
            console.error('[ReviewManager] Delete error:', e);
            const errorMsg = e.data?.error || e.message || 'Erreur lors de la suppression';
            return { success: false, error: errorMsg };
        }
    }
};

// ========== SUPPORT MANAGER ==========
const SUPPORT_CACHE_KEY = 'newket_support_tickets_cache';

const SupportManager = {
    tickets: [],
    _realtimeSubscription: null,
    _saveCache() {
        try {
            sessionStorage.setItem(SUPPORT_CACHE_KEY, JSON.stringify({ ts: Date.now(), data: this.tickets.slice(0, 100) }));
        } catch (_) {}
    },
    async init() {
        if (!window.ApiClient) return;
        // 1. Instant cache hydration (0ms perceived load)
        try {
            const raw = sessionStorage.getItem(SUPPORT_CACHE_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed?.data) && (Date.now() - Number(parsed.ts || 0) < 120000)) {
                    this.tickets = parsed.data;
                    window.dispatchEvent(new CustomEvent('ticketsUpdated'));
                }
            }
        } catch (_) {}

        try {
            const data = await window.ApiClient.get('/support', { suppressNetworkError: true });
            if (!data) return;
            this.tickets = Array.isArray(data) ? data : [];
            this._saveCache();
            window.dispatchEvent(new CustomEvent('ticketsUpdated'));
        } catch (e) {
            console.error('[SupportManager] Init error:', e);
        }
        // Démarrer la souscription Realtime après le chargement initial
        this._setupRealtime();
    },
    _setupRealtime() {
        if (this._realtimeSubscription || !window.supabaseClient) return;
        this._realtimeSubscription = window.supabaseClient
            .channel('public:support_tickets:manager')
            .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'support_tickets' }, (payload) => {
                console.log('[SupportManager] Realtime new ticket:', payload);
                if (payload.new) {
                    this.tickets.unshift(payload.new);
                    window.dispatchEvent(new CustomEvent('ticketsUpdated'));
                }
            })
            .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'support_tickets' }, (payload) => {
                console.log('[SupportManager] Realtime ticket updated:', payload);
                if (payload.new) {
                    const idx = this.tickets.findIndex(t => t.id === payload.new.id);
                    if (idx !== -1) this.tickets[idx] = payload.new;
                    window.dispatchEvent(new CustomEvent('ticketsUpdated'));
                }
            })
            .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'support_tickets' }, (payload) => {
                console.log('[SupportManager] Realtime ticket deleted:', payload);
                if (payload.old?.id) {
                    this.tickets = this.tickets.filter(t => t.id !== payload.old.id);
                    window.dispatchEvent(new CustomEvent('ticketsUpdated'));
                }
            })
            .subscribe((status) => {
                console.log('[SupportManager] Realtime status:', status);
            });
    },
    getTickets() { return this.tickets; },
    async updateStatus(id, status) {
        if (!window.ApiClient) return false;
        const ticket = this.tickets.find(t => t.id === id);
        const prevStatus = ticket ? ticket.status : null;
        if (ticket) {
            ticket.status = status;
            this._saveCache();
            window.dispatchEvent(new CustomEvent('ticketsUpdated'));
        }
        try {
            const updated = await window.ApiClient.patch(`/support/${id}/status`, { status });
            if (updated) return true;
        } catch (e) {
            console.error('[SupportManager] Update status error:', e);
        }
        if (ticket && prevStatus !== null) {
            ticket.status = prevStatus;
            this._saveCache();
            window.dispatchEvent(new CustomEvent('ticketsUpdated'));
        }
        return false;
    },
    async deleteTicket(id) {
        if (!window.ApiClient) return false;
        const prevTickets = [...this.tickets];
        this.tickets = this.tickets.filter(t => t.id !== id);
        this._saveCache();
        window.dispatchEvent(new CustomEvent('ticketsUpdated'));
        try {
            const result = await window.ApiClient.delete(`/support/${id}`);
            if (result && result.success) return true;
        } catch (e) {
            console.error('[SupportManager] Delete error:', e);
        }
        this.tickets = prevTickets;
        this._saveCache();
        window.dispatchEvent(new CustomEvent('ticketsUpdated'));
        return false;
    }
};

// Export to window
window.RecentlyViewedManager = RecentlyViewedManager;
window.PromoManager = PromoManager;
window.ActivityManager = ActivityManager;
window.NotificationManager = NotificationManager;
window.ReviewManager = ReviewManager;
window.SupportManager = SupportManager;

// ========== TRANSACTION MANAGER ==========
const TransactionManager = {
    transactions: [],

    async init(force = false) {
        if (!window.ApiClient) return;
        if (!window.AuthManager || !window.AuthManager.role) return;

        const lastFetch = localStorage.getItem('newket_payments_sync_time');
        const now = Date.now();
        const COOLDOWN = 1000 * 60 * 5; // 5 mins
        if (!force && lastFetch && (now - parseInt(lastFetch)) < COOLDOWN && this.transactions.length > 0) {
            window.dispatchEvent(new CustomEvent('transactionsUpdated'));
            return;
        }

        try {
            const data = await window.ApiClient.get('/payments', { suppressNetworkError: true });
            this.transactions = Array.isArray(data) ? data : [];
            localStorage.setItem('newket_payments_sync_time', now.toString());
        } catch (e) {
            console.error('[TransactionManager] Init error:', e);
            this.transactions = [];
        }

        window.dispatchEvent(new CustomEvent('transactionsUpdated'));
        this._setupRealtime();
    },

    _setupRealtime() {
        if (this._realtimeSubscription || !window.supabaseClient) return;
        this._realtimeSubscription = window.supabaseClient
            .channel('public:payments:manager')
            .on('postgres_changes', { event: '*', schema: 'public', table: 'payments' }, (payload) => {
                console.log('[TransactionManager] Realtime update:', payload);
                localStorage.removeItem('newket_payments_sync_time');
                if (this._realtimeTimeout) clearTimeout(this._realtimeTimeout);
                this._realtimeTimeout = setTimeout(() => {
                    this.init(true).catch(err => console.error('[TransactionManager] Realtime sync error:', err));
                }, 800);
            })
            .subscribe((status) => {
                console.log('[TransactionManager] Realtime status:', status);
            });
    },

    getTransactions() { return this.transactions; },
};

window.TransactionManager = TransactionManager;
