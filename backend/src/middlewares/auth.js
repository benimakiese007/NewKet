import { supabase, supabaseAdmin } from '../config/supabase.js';

function decodeJwtPayload(token) {
    try {
        const parts = String(token || '').split('.');
        if (parts.length < 2) return null;
        const payloadB64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
        const padded = payloadB64 + '='.repeat((4 - (payloadB64.length % 4)) % 4);
        const json = Buffer.from(padded, 'base64').toString('utf8');
        return JSON.parse(json);
    } catch {
        return null;
    }
}

function getSupabaseRefFromUrl(url) {
    try {
        const host = new URL(url).host || '';
        const match = host.match(/^([a-z0-9-]+)\\.supabase\\.co$/i);
        return match ? match[1] : null;
    } catch {
        return null;
    }
}

/**
 * Middleware pour valider le token JWT envoyé par le frontend.
 * Il s'assure que l'utilisateur est bien authentifié via Supabase.
 */
export const requireAuth = async (req, res, next) => {
    try {
        const authHeader = req.headers.authorization;
        
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return res.status(401).json({ error: 'Non autorisé: Token manquant ou format invalide.' });
        }

        const token = authHeader.split(' ')[1];

        // Vérifier le token avec Supabase
        const { data: { user }, error } = await supabase.auth.getUser(token);

        if (error || !user) {
            console.error('Erreur authentification:', error);
            // Dev diagnostics: help spot project-ref mismatch without logging the token itself.
            try {
                const isLocal = /^(localhost|127\\.0\\.0\\.1)$/i.test(req.hostname || '');
                if (isLocal) {
                    const payload = decodeJwtPayload(token);
                    const tokenRef = payload?.ref || null;
                    const expectedRef = getSupabaseRefFromUrl(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL);
                    if (tokenRef || expectedRef) {
                        console.warn('[Auth Debug] tokenRef=', tokenRef, 'expectedRef=', expectedRef);
                    }
                }
            } catch {
            }
            return res.status(401).json({ error: 'Non autorisé: Token invalide ou expiré.' });
        }

        // Attacher l'utilisateur à la requête
        req.user = user;
        
        // Comme on effectuera les requêtes suivantes vers Supabase au nom de l'utilisateur,
        // on peut également stocker le token dans req.token si on en a besoin pour passer le header Authorization 
        // lors des prochaines requêtes au sein de l'API.
        req.token = token;

        // --- VÉRIFICATION SESSION UNIQUE (1 user = 1 appareil) ---
        // Si le frontend envoie un x-session-token, on vérifie qu'il correspond bien à la session active en BDD.
        // Si ce n'est pas le cas, l'utilisateur a ouvert une session sur un autre appareil → on kick l'ancien.
        const clientSessionToken = req.headers['x-session-token'] || null;
        const isControlAdminReq = req.originalUrl?.startsWith('/api/admin')
            || /controladmin/i.test(`${req.headers.origin || ''} ${req.headers.referer || ''} ${req.headers.host || ''}`);
        if (clientSessionToken && !isControlAdminReq) {
            try {
                const dbClient = supabaseAdmin || supabase;
                const { data: profile } = await dbClient
                    .from('users')
                    .select('session_token')
                    .eq('id', user.id)
                    .maybeSingle();

                // Si un token est enregistré en base et qu'il diffère du token client → kick
                if (profile?.session_token && profile.session_token !== clientSessionToken) {
                    return res.status(401).json({
                        error: 'SESSION_KICKED',
                        message: 'Votre compte a été ouvert sur un autre appareil. Vous avez été déconnecté.'
                    });
                }
            } catch (sessionErr) {
                // Ne pas bloquer si la vérification DB échoue (dégradé gracieusement)
                console.warn('[Auth] Session token check failed (non-blocking):', sessionErr.message);
            }
        }
        // --- FIN VÉRIFICATION SESSION ---

        next();

    } catch (err) {
        console.error('❌ Erreur middleware auth:', err);
        res.status(500).json({ error: 'Erreur interne lors de la vérification de l\'authentification' });
    }
};

/**
 * Middleware optionnel : Récupère l'utilisateur s'il est connecté,
 * mais ne bloque pas la requête s'il ne l'est pas.
 */
export const optionalAuth = async (req, res, next) => {
    try {
        const authHeader = req.headers.authorization;
        if (authHeader && authHeader.startsWith('Bearer ')) {
            const token = authHeader.split(' ')[1];
            const { data: { user } } = await supabase.auth.getUser(token);
            if (user) {
                req.user = user;
                req.token = token;
            }
        }
    } catch (err) {
        // Ignorer silencieusement, l'utilisateur restera undefined
    } finally {
        next();
    }
};

/** TTL du cache admin : 5 minutes. Au-delà, re-fetch depuis la BDD. */
const ADMIN_CACHE_TTL_MS = 5 * 60 * 1000;

let adminEmailCache = {
    emails: [],
    lastFetched: 0
};

/**
 * Helper to fetch admin emails from the database with caching.
 * The cache is invalidated after ADMIN_CACHE_TTL_MS to ensure that
 * admin revocations are reflected within at most 5 minutes.
 */
const getAdminEmails = async () => {
    const now = Date.now();

    // Retourner le cache s'il est encore frais et non vide
    if (now - adminEmailCache.lastFetched < ADMIN_CACHE_TTL_MS && adminEmailCache.emails.length > 0) {
        return adminEmailCache.emails;
    }

    try {
        const normalize = (value) => String(value || '').trim().toLowerCase();
        const mergedEmails = new Set();

        const { data: settingsRow, error: settingsError } = await supabase
            .from('settings')
            .select('admin_emails')
            .eq('id', 'global-settings')
            .maybeSingle();

        if (settingsError) throw settingsError;

        const adminEmails = Array.isArray(settingsRow?.admin_emails) ? settingsRow.admin_emails : [];
        adminEmails.map(normalize).filter(Boolean).forEach((email) => mergedEmails.add(email));

        const { data: adminUsers, error } = await supabase
            .from('users')
            .select('email')
            .eq('role', 'admin');

        if (error) throw error;

        (Array.isArray(adminUsers) ? adminUsers : [])
            .map((row) => normalize(row?.email))
            .filter(Boolean)
            .forEach((email) => mergedEmails.add(email));

        adminEmailCache = {
            emails: Array.from(mergedEmails),
            lastFetched: now
        };
        return adminEmailCache.emails;
    } catch (err) {
        console.error('Error fetching admin emails from DB:', err);
        return []; // Fallback empty to prevent unauthorized access
    }
};

/**
 * Vérifie si un utilisateur authentifié possède les droits administrateur
 * via app_metadata (non modifiable par le client) ou la liste BDD.
 */
export const isUserAdmin = async (user) => {
    if (!user) return false;
    if (user.app_metadata?.role === 'admin') return true;
    const adminEmails = await getAdminEmails();
    const userEmail = user.email?.toLowerCase();
    return Boolean(userEmail && adminEmails.includes(userEmail));
};

/**
 * Middleware pour exiger les droits administrateur.
 * Doit être utilisé APRÈS requireAuth.
 */
export const requireAdmin = async (req, res, next) => {
    try {
        if (!req.user) {
            return res.status(401).json({ error: 'Non autorisé: Utilisateur introuvable.' });
        }

        if (await isUserAdmin(req.user)) {
            return next();
        }
        
        // Si aucune condition n'est remplie
        return res.status(403).json({ error: 'Accès refusé: droits administrateur requis.' });

    } catch (err) {
        console.error('❌ Erreur middleware requireAdmin:', err);
        res.status(500).json({ error: 'Erreur interne lors de la vérification des droits' });
    }
};
