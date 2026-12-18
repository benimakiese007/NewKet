import { supabaseAdmin } from '../config/supabase.js';

export const getActivities = async (req, res, next) => {
    try {
        const userEmail = req.user?.email;
        if (!userEmail) return res.status(401).json({ error: 'Non autorisé' });

        // The route is protected by requireAdmin, so we can assume the user is an admin
        // but we still check metadata for double safety if we ever change the route.
        const isAdmin = Boolean(req.adminAccess?.allowed || req.user?.app_metadata?.role === 'admin');

        // ✅ OPTIMISATION: Colonnes précises seulement
        let query = supabaseAdmin
            .from('activities')
            .select('id, user_id, user_email, text, type, time')
            .order('time', { ascending: false })
            .limit(50);

        // Admin sees all activities; others see only their own
        if (!isAdmin) {
            query = query.eq('user_email', userEmail);
        }

        const { data, error } = await query;
        if (error) throw error;
        res.json(data);
    } catch (err) {
        console.error('Erreur getActivities:', err);
        next(err);
    }
};

export const logActivity = async (req, res, next) => {
    try {
        const { text, type } = req.body;
        if (!text) return res.status(400).json({ error: 'Texte requis.' });
        if (!req.user) return res.status(401).json({ error: 'Utilisateur non authentifié.' });

        const userId = req.user.id || null;
        const userEmail = req.user.email;
        
        const { data, error } = await supabaseAdmin
            .from('activities')
            .insert({
                user_id: userId,
                user_email: userEmail,
                text,
                type: type || 'info',
                time: new Date().toISOString()
            })
            .select()
            .single();

        if (error) throw error;
        res.json(data);
    } catch (err) {
        console.error('Erreur logActivity:', err);
        next(err);
    }
};
