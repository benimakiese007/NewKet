import { supabaseAdmin, supabase } from '../config/supabase.js';

const client = supabaseAdmin || supabase;

const ACTIVE_NEGOTIATION_STATUSES = ['PENDING', 'COUNTERED', 'ACCEPTED'];

function toPositiveNumber(val) {
    const num = Number(typeof val === 'string' ? val.replace(',', '.').trim() : val);
    return Number.isFinite(num) && num > 0 ? Math.round(num * 100) / 100 : null;
}

export const createNegotiationOffer = async (req, res, next) => {
    try {
        const buyerId = req.user?.id;
        if (!buyerId) {
            return res.status(401).json({ success: false, error: 'Authentification requise.' });
        }

        const productId = String(req.body?.product_id || '').trim();
        const offeredPrice = toPositiveNumber(req.body?.offered_price);

        if (!productId || !offeredPrice) {
            return res.status(400).json({ success: false, error: 'Produit et montant numérique valide requis.' });
        }

        const { data: product, error: prodErr } = await client
            .from('products')
            .select('id, name, price, user_id, is_negotiable, is_archived')
            .eq('id', productId)
            .maybeSingle();

        if (prodErr) throw prodErr;
        if (!product || product.is_archived) {
            return res.status(404).json({ success: false, error: 'Produit introuvable.' });
        }
        if (!product.is_negotiable) {
            return res.status(400).json({ success: false, error: 'Cet article n’est pas négociable.' });
        }
        if (String(product.user_id) === String(buyerId)) {
            return res.status(403).json({ success: false, error: 'Vous ne pouvez pas négocier votre propre article.' });
        }

        const initialPrice = Number(product.price || 0);
        if (initialPrice <= 0) {
            return res.status(400).json({ success: false, error: 'Prix du produit invalide.' });
        }
        if (offeredPrice >= initialPrice) {
            return res.status(400).json({ success: false, error: 'L’offre doit être inférieure au prix affiché.' });
        }

        // Fermer d'éventuelles anciennes offres actives de ce client sur ce produit
        await client
            .from('product_negotiations')
            .update({ status: 'EXPIRED', updated_at: new Date().toISOString() })
            .eq('buyer_id', buyerId)
            .eq('product_id', product.id)
            .in('status', ['PENDING', 'COUNTERED']);

        const { data: created, error: insertErr } = await client
            .from('product_negotiations')
            .insert({
                product_id: product.id,
                buyer_id: buyerId,
                vendor_id: product.user_id,
                initial_price: initialPrice,
                offered_price: offeredPrice,
                last_actor: 'buyer',
                status: 'PENDING',
                expires_at: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString()
            })
            .select('*')
            .single();

        if (insertErr) throw insertErr;

        return res.status(201).json({ success: true, negotiation: created });
    } catch (err) {
        console.error('[Negotiation] createNegotiationOffer error:', err);
        next(err);
    }
};

export const getMyNegotiations = async (req, res, next) => {
    try {
        const userId = req.user?.id;
        if (!userId) return res.status(401).json({ success: false, error: 'Non autorisé.' });

        const { data: rows, error } = await client
            .from('product_negotiations')
            .select('*')
            .or(`buyer_id.eq.${userId},vendor_id.eq.${userId}`)
            .order('updated_at', { ascending: false })
            .limit(100);

        if (error) throw error;

        const productIds = [...new Set((rows || []).map((r) => r.product_id).filter(Boolean))];
        let productsMap = {};
        if (productIds.length > 0) {
            const { data: prods } = await client
                .from('products')
                .select('id, name, price, image')
                .in('id', productIds);
            productsMap = Object.fromEntries((prods || []).map((p) => [p.id, p]));
        }

        const enriched = (rows || []).map((r) => ({
            ...r,
            product: productsMap[r.product_id] || null
        }));

        return res.json({ success: true, negotiations: enriched });
    } catch (err) {
        console.error('[Negotiation] getMyNegotiations error:', err);
        next(err);
    }
};

export const getProductNegotiation = async (req, res, next) => {
    try {
        const userId = req.user?.id;
        const productId = String(req.params.productId || '').trim();
        if (!userId || !productId) return res.status(400).json({ success: false, error: 'Paramètres manquants.' });

        const { data: row, error } = await client
            .from('product_negotiations')
            .select('*')
            .eq('buyer_id', userId)
            .eq('product_id', productId)
            .in('status', ACTIVE_NEGOTIATION_STATUSES)
            .order('updated_at', { ascending: false })
            .limit(1)
            .maybeSingle();

        if (error) throw error;

        return res.json({ success: true, negotiation: row || null });
    } catch (err) {
        console.error('[Negotiation] getProductNegotiation error:', err);
        next(err);
    }
};

export const respondToNegotiation = async (req, res, next) => {
    try {
        const userId = req.user?.id;
        const negId = String(req.params.id || '').trim();
        const action = String(req.body?.action || '').trim().toLowerCase();
        const counterPrice = toPositiveNumber(req.body?.counter_price);

        if (!userId || !negId) {
            return res.status(400).json({ success: false, error: 'Paramètres manquants.' });
        }
        if (!['accept', 'reject', 'counter'].includes(action)) {
            return res.status(400).json({ success: false, error: 'Action invalide.' });
        }

        const { data: neg, error: fetchErr } = await client
            .from('product_negotiations')
            .select('*')
            .eq('id', negId)
            .maybeSingle();

        if (fetchErr) throw fetchErr;
        if (!neg) return res.status(404).json({ success: false, error: 'Offre introuvable.' });

        const isBuyer = String(neg.buyer_id) === String(userId);
        const isVendor = String(neg.vendor_id) === String(userId);
        if (!isBuyer && !isVendor) {
            return res.status(403).json({ success: false, error: 'Accès refusé.' });
        }

        if (!['PENDING', 'COUNTERED'].includes(neg.status)) {
            return res.status(409).json({ success: false, error: 'Cette négociation est déjà clôturée.' });
        }

        if (new Date(neg.expires_at).getTime() < Date.now()) {
            await client.from('product_negotiations').update({ status: 'EXPIRED', updated_at: new Date().toISOString() }).eq('id', neg.id);
            return res.status(409).json({ success: false, error: 'Cette offre a expiré.' });
        }

        const actor = isVendor ? 'vendor' : 'buyer';
        if (neg.last_actor === actor && action !== 'reject') {
            return res.status(409).json({ success: false, error: 'En attente de la réponse de l’autre partie.' });
        }

        const nowIso = new Date().toISOString();
        let patch = { updated_at: nowIso };

        if (action === 'reject') {
            patch.status = 'REJECTED';
        } else if (action === 'accept') {
            const activeOffer = neg.last_actor === 'vendor' && neg.counter_price != null
                ? Number(neg.counter_price)
                : Number(neg.offered_price);
            patch.status = 'ACCEPTED';
            patch.agreed_price = activeOffer;
        } else if (action === 'counter') {
            if (!counterPrice || counterPrice >= Number(neg.initial_price)) {
                return res.status(400).json({ success: false, error: 'Le montant proposé doit être positif et inférieur au prix initial.' });
            }
            patch.status = 'COUNTERED';
            patch.last_actor = actor;
            if (actor === 'vendor') {
                patch.counter_price = counterPrice;
            } else {
                patch.offered_price = counterPrice;
            }
            patch.expires_at = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
        }

        const { data: updated, error: updErr } = await client
            .from('product_negotiations')
            .update(patch)
            .eq('id', neg.id)
            .select('*')
            .single();

        if (updErr) throw updErr;

        return res.json({ success: true, negotiation: updated });
    } catch (err) {
        console.error('[Negotiation] respondToNegotiation error:', err);
        next(err);
    }
};
