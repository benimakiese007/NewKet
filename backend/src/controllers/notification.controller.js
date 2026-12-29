import { supabaseAdmin } from '../config/supabase.js';
import { enqueuePushNotification } from '../services/push-queue.service.js';
import { resolveStaffAccessByUser } from '../services/admin-security.service.js';
import FcmService from '../services/fcmService.js';

async function isAdminActor(user, userEmail) {
    if (user?.app_metadata?.role === 'admin') return true;
    const access = await resolveStaffAccessByUser(user).catch(() => null);
    if (access?.allowed) return true;
    if (!userEmail) return false;
    const { data: userData, error } = await supabaseAdmin
        .from('users')
        .select('role')
        .eq('email', userEmail)
        .maybeSingle();
    if (error && error.code !== 'PGRST116') {
        console.error('Erreur lookup utilisateur:', error);
    }
    return userData?.role === 'admin';
}

export const getNotifications = async (req, res, next) => {
    try {
        const userId = req.user?.id;
        const userEmail = req.user?.email;

        // Retrieve user role & signup date from public.users to map to target (customers/suppliers/admin)
        let userRole = 'customer';
        let userJoinedAtMs = null;
        if (userId) {
            const { data: userData } = await supabaseAdmin
                .from('users')
                .select('role, date_joined')
                .eq('id', userId)
                .single();
            if (userData?.role) userRole = userData.role;
            if (userData?.date_joined) {
                const parsed = Date.parse(userData.date_joined);
                if (Number.isFinite(parsed)) userJoinedAtMs = parsed;
            }
        }

        let query = supabaseAdmin
            .from('notifications')
            .select('id, user_id, user_email, title, message, type, target_role, read, date')
            .order('date', { ascending: false })
            .limit(50);

        // Si l'utilisateur est Admin, il voit l'ensemble des notifications de la plateforme
        if (userRole !== 'admin') {
            const roleTargets = (userRole === 'supplier' || userRole === 'seller' || userRole === 'vendor')
                ? 'all,supplier,suppliers'
                : 'all,customer,customers';

            // SÉCURITÉ : Les annonces par rôle (broadcast) ne doivent matcher QUE les lignes sans destinataire précis.
            const conditions = [`and(user_id.is.null,user_email.is.null,target_role.in.(${roleTargets}))`];
            if (userId) conditions.push(`user_id.eq.${userId}`);
            if (userEmail) conditions.push(`user_email.eq.${userEmail}`);

            query = query.or(conditions.join(','));
        }

        // ✅ OPTIMISATION: Colonnes précises seulement
        const { data, error } = await query;

        if (error) throw error;

        // Ne pas montrer aux nouveaux inscrits d'anciennes annonces globales antérieures à leur inscription
        const filtered = (userRole === 'admin' || !userJoinedAtMs)
            ? (data || [])
            : (data || []).filter((n) => {
                const isPersonal = Boolean(n.user_id || n.user_email);
                if (isPersonal) return true;
                const notifMs = n.date ? Date.parse(n.date) : NaN;
                return !Number.isFinite(notifMs) || notifMs >= userJoinedAtMs;
            });

        res.json(filtered);
    } catch (err) {
        console.error('Erreur getNotifications:', err);
        next(err);
    }
};

export const addNotification = async (req, res, next) => {
    try {
        const { title, message, type, target } = req.body;
        const userId = req.user?.id;
        const userEmail = req.user?.email;

        if (!userEmail) return res.status(401).json({ error: 'Utilisateur non authentifié.' });
        if (!title || !message) return res.status(400).json({ error: 'Titre et message requis.' });

        const mappedTargetRole = target || 'all';

        const insertPayload = {
            id: `notif-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
            title,
            message,
            type: type || 'info',
            target_role: mappedTargetRole,
            read: false,
            date: new Date().toISOString()
        };

        // Admin-created notifications target a role/group, not the admin who sent them.

        const { data, error } = await supabaseAdmin
            .from('notifications')
            .insert(insertPayload)
            .select()
            .single();

        if (error) throw error;
        try {
            const pushJob = await enqueuePushNotification(data);
            console.log(`[Notifications] Web push queued: ${pushJob?.id || 'unknown'}`);
        } catch (pushError) {
            console.error('Erreur web push notification:', pushError);
        }

        // Push FCM (Android) pour les annonces admin (non bloquant)
        if (FcmService.isConfigured() && String(data.target_role || 'all') === 'all') {
            try {
                await FcmService.sendToAllUsers({
                    title: data.title,
                    body: data.message,
                    channelId: 'alerts',
                    tag: `admin-notif-${data.id}`,
                    data: {
                        type: data.type || 'info',
                        url: '/notifications'
                    }
                });
            } catch (fcmError) {
                console.error('Erreur FCM push notification:', fcmError);
            }
        }
        res.json(data);
    } catch (err) {
        console.error('Erreur addNotification:', err);
        next(err);
    }
};

export const markAsRead = async (req, res, next) => {
    try {
        const { id } = req.params;
        const userId = req.user?.id;
        const userEmail = req.user?.email;

        if (!userId && !userEmail) return res.status(401).json({ error: 'Non autorisé' });

        const getMappedTargetForUser = async () => {
            let userRole = 'customer';
            if (userId) {
                const { data: userData } = await supabaseAdmin.from('users').select('role').eq('id', userId).single();
                if (userData && userData.role) userRole = userData.role;
            } else if (userEmail) {
                const { data: userData } = await supabaseAdmin.from('users').select('role').eq('email', userEmail).single();
                if (userData && userData.role) userRole = userData.role;
            }
            return userRole === 'supplier' ? 'suppliers' : 'customers';
        };

        const updateRead = async (filter) => {
            let query = supabaseAdmin
                .from('notifications')
                .update({ read: true })
                .eq('id', id);

            if (filter?.user_id) query = query.eq('user_id', filter.user_id);
            if (filter?.user_email) query = query.eq('user_email', filter.user_email);

            const { data, error } = await query.select();
            if (error) throw error;
            return Array.isArray(data) && data.length > 0 ? data[0] : null;
        };

        // Compatibility: many notifications were stored with user_email but no user_id.
        // Try user_id first (preferred), then fall back to user_email.
        let updated = null;
        if (userId) updated = await updateRead({ user_id: userId });
        if (!updated && userEmail) updated = await updateRead({ user_email: userEmail });

        // Broadcast notifications are stored without user_id/user_email.
        // With the current schema, a "read" update is global; allow it only if it targets this user's role.
        if (!updated) {
            const { data: notif, error: notifErr } = await supabaseAdmin
                .from('notifications')
                .select('id, user_id, user_email, target_role')
                .eq('id', id)
                .maybeSingle();

            if (notifErr) throw notifErr;

            const isBroadcast = notif && !notif.user_id && !notif.user_email;
            if (isBroadcast) {
                const mappedTarget = await getMappedTargetForUser();
                const allowed = notif.target_role === 'all' || notif.target_role === mappedTarget;
                if (allowed) updated = await updateRead();
            }
        }

        if (!updated) {
            return res.status(404).json({ error: 'Notification introuvable ou non autorisée.' });
        }

        res.json(updated);
    } catch (err) {
        console.error('Erreur markAsRead:', err);
        next(err);
    }
};

export const deleteNotification = async (req, res, next) => {
    try {
        const { id } = req.params;
        const userId = req.user?.id;
        const userEmail = req.user?.email;

        if (!userEmail) return res.status(401).json({ error: 'Non autorisé' });

        const isAdmin = await isAdminActor(req.user, userEmail);

        const deleteOne = async (filter) => {
            let query = supabaseAdmin
                .from('notifications')
                .delete()
                .eq('id', id);

            if (filter?.user_id) query = query.eq('user_id', filter.user_id);
            if (filter?.user_email) query = query.eq('user_email', filter.user_email);

            const { data, error } = await query.select('id');
            if (error) throw error;
            return Array.isArray(data) && data.length > 0;
        };

        // SÉCURITÉ : Les non-admins ne peuvent supprimer que leurs propres notifications
        if (!isAdmin) {
            // Compatibility: many notifications were stored with user_email but no user_id.
            // Try user_id first (preferred), then fall back to user_email.
            let deleted = false;
            if (userId) deleted = await deleteOne({ user_id: userId });
            if (!deleted && userEmail) deleted = await deleteOne({ user_email: userEmail });

            if (!deleted) {
                return res.status(404).json({ error: 'Notification introuvable ou non autorisée.' });
            }
        } else {
            const { error } = await supabaseAdmin.from('notifications').delete().eq('id', id);
            if (error) throw error;
        }
        res.json({ success: true, message: 'Notification supprimée.' });
    } catch (err) {
        console.error('Erreur deleteNotification:', err);
        next(err);
    }
};

export const clearNotifications = async (req, res, next) => {
    try {
        const userEmail = req.user?.email;
        if (!userEmail) return res.status(401).json({ error: 'Non autorisé' });

        const isAdmin = await isAdminActor(req.user, userEmail);
        let query = supabaseAdmin.from('notifications').delete();

        if (!isAdmin) {
            // Standard users only clear their own
            query = query.eq('user_email', userEmail);
        } else {
            // Admins clear all (their own + system wide)
            // Safety: Supabase often requires a filter for bulky operations.
            // We use a "match all" filter via .neq('id', '0') or comparable.
            query = query.neq('id', 'void-id-placeholder');
            console.log(`[Admin] Global notification clear triggered by ${userEmail}`);
        }

        const { error } = await query;

        if (error) {
            console.error('Erreur Supabase DELETE:', error);
            throw new Error(`Supabase error: ${error.message}`);
        }

        res.json({ success: true, message: 'Toutes les notifications ont été supprimées.' });
    } catch (err) {
        console.error('Erreur clearNotifications:', err);
        next(err);
    }
};

/**
 * Retourne la liste des utilisateurs éligibles aux notifications push
 * (Mobile FCM via users.fcm_token et Web/PWA via push_subscriptions actifs).
 */
export const getPushSubscribers = async (req, res, next) => {
    try {
        const [{ data: fcmUsers, error: fcmErr }, { data: webSubs, error: webErr }] = await Promise.all([
            supabaseAdmin
                .from('users')
                .select('id, name, email, role, fcm_token')
                .not('fcm_token', 'is', null),
            supabaseAdmin
                .from('push_subscriptions')
                .select('user_id, user_email, user_role, endpoint')
                .is('revoked_at', null)
        ]);

        if (fcmErr) throw fcmErr;
        if (webErr) throw webErr;

        const map = new Map();

        const getKey = (id, email) => id ? `id:${id}` : `email:${String(email || '').toLowerCase()}`;

        let androidCount = 0;
        let iosCount = 0;

        for (const u of (fcmUsers || [])) {
            if (!u.fcm_token) continue;
            const isRawApns = /^[a-f0-9]{64}$/i.test(String(u.fcm_token).trim());
            const platform = isRawApns ? 'ios' : 'android';
            if (isRawApns) iosCount += 1;
            else androidCount += 1;

            const key = getKey(u.id, u.email);
            const existing = map.get(key) || {
                id: u.id || null,
                name: u.name || 'Utilisateur',
                email: u.email || '',
                role: u.role || 'customer',
                platforms: []
            };
            if (!existing.platforms.includes(platform)) existing.platforms.push(platform);
            map.set(key, existing);
        }

        const uniqueWebEndpoints = new Set();
        for (const s of (webSubs || [])) {
            if (s.endpoint) uniqueWebEndpoints.add(s.endpoint);
            const key = getKey(s.user_id, s.user_email);
            const existing = map.get(key) || {
                id: s.user_id || null,
                name: 'Utilisateur Web',
                email: s.user_email || '',
                role: s.user_role || 'customer',
                platforms: []
            };
            if (!existing.platforms.includes('web')) existing.platforms.push('web');
            map.set(key, existing);
        }

        const subscribers = Array.from(map.values()).sort((a, b) =>
            (a.name || a.email).localeCompare(b.name || b.email, 'fr')
        );

        res.json({
            counts: {
                total: subscribers.length,
                android: androidCount,
                ios: iosCount,
                fcm: androidCount + iosCount,
                web: uniqueWebEndpoints.size
            },
            subscribers
        });
    } catch (err) {
        console.error('Erreur getPushSubscribers:', err);
        next(err);
    }
};
