import { supabaseAdmin } from '../config/supabase.js';

// ─── Statuts de tickets support autorisés ────────────────────────────────────
const ALLOWED_TICKET_STATUSES = ['ouvert', 'en_cours', 'resolu', 'ferme'];

export const getTickets = async (req, res, next) => {
    try {
        const limit = Math.min(500, Math.max(20, parseInt(req.query?.limit, 10) || 200));
        const { data, error } = await supabaseAdmin
            .from('support_tickets')
            .select('id, subject, customer_name, customer_email, message, status, created_at, type, metadata, user_id, resolved_at')
            .order('created_at', { ascending: false })
            .limit(limit);

        if (error) throw error;
        res.json(data);
    } catch (err) {
        console.error('Erreur getTickets:', err);
        next(err);
    }
};

export const updateTicketStatus = async (req, res, next) => {
    try {
        const { id } = req.params;
        const { status } = req.body;

        if (!id || !status) return res.status(400).json({ error: 'ID et statut requis.' });

        // Validation whitelist des statuts
        if (!ALLOWED_TICKET_STATUSES.includes(status)) {
            return res.status(400).json({ 
                error: `Statut invalide. Valeurs autorisées : ${ALLOWED_TICKET_STATUSES.join(', ')}`
            });
        }

        const { data, error } = await supabaseAdmin
            .from('support_tickets')
            .update({ status })
            .eq('id', id)
            .select()
            .single();

        if (error) throw error;
        res.json(data);
    } catch (err) {
        console.error('Erreur updateTicketStatus:', err);
        next(err);
    }
};

export const deleteTicket = async (req, res, next) => {
    try {
        const { id } = req.params;
        if (!id) return res.status(400).json({ error: 'ID requis.' });

        const { error } = await supabaseAdmin
            .from('support_tickets')
            .delete()
            .eq('id', id);

        if (error) throw error;
        res.json({ success: true, message: 'Ticket supprimé avec succès.' });
    } catch (err) {
        console.error('Erreur deleteTicket:', err);
        next(err);
    }
};

// Also add a way to create tickets (for future frontend integration)
export const createTicket = async (req, res, next) => {
    try {
        const { subject, customer_name, customer_email, message, type, metadata } = req.body;
        
        if (!subject || !customer_name || !message) {
            return res.status(400).json({ error: 'Sujet, nom et message sont requis.' });
        }

        const cleanType = String(type || 'SUPPORT').trim().toUpperCase();
        const allowedType = cleanType === 'SUGGESTION' ? 'SUGGESTION' : 'SUPPORT';
        const ticketId = `${allowedType === 'SUGGESTION' ? 'SUG' : 'TKT'}-${Date.now().toString().slice(-6)}`;

        const safeMetadata = metadata && typeof metadata === 'object' && !Array.isArray(metadata)
            ? metadata
            : null;

        const { data, error } = await supabaseAdmin
            .from('support_tickets')
            .insert({
                id: ticketId,
                subject: String(subject).trim().slice(0, 160),
                customer_name: String(customer_name).trim().slice(0, 120),
                customer_email: customer_email ? String(customer_email).trim().slice(0, 160) : null,
                message: String(message).trim().slice(0, 4000),
                status: 'ouvert',
                type: allowedType,
                user_id: req.user?.id || null,
                ...(safeMetadata ? { metadata: safeMetadata } : {})
            })
            .select()
            .single();

        if (error) throw error;
        res.status(201).json(data);
    } catch (err) {
        console.error('Erreur createTicket:', err);
        next(err);
    }
};
