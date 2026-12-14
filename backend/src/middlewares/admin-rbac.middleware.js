import { supabaseAdmin } from '../config/supabase.js';
import {
    ADMIN_SESSION_COOKIE,
    parseCookies,
    verifyAdminSessionToken,
    resolveStaffAccessByUser,
    logAdminAudit,
} from '../services/admin-security.service.js';

/**
 * Attache le contexte RBAC admin (`req.adminAccess`) et vérifie la session admin.
 * - Vérifie que l'utilisateur est authentifié (`req.user`), whitelisté dans `admin_staff`,
 *   actif, et rattaché à un poste valide (ou Super Admin).
 * - Si le cookie `nk_admin_session` est présent (ou si `ADMIN_ENFORCE_STRICT_SESSION=true`),
 *   vérifie la signature, `session_version` en BDD et que l'appareil n'est pas révoqué.
 */
export const requireAdminContext = async (req, res, next) => {
    try {
        if (!req.user) {
            return res.status(401).json({ error: 'Authentification requise.' });
        }

        const access = await resolveStaffAccessByUser(req.user);
        if (!access.allowed) {
            await logAdminAudit({
                actorStaffId: access.staff?.id || null,
                actorEmail: req.user.email || null,
                action: 'admin_access_denied',
                severity: 'warning',
                outcome: 'blocked',
                req,
                metadata: { reason: access.reason, path: req.originalUrl },
            });
            return res.status(403).json({
                error: 'Accès refusé.',
                code: access.reason,
            });
        }

        const cookies = parseCookies(req);
        const sessionCookie = cookies[ADMIN_SESSION_COOKIE];
        const strictMode = String(process.env.ADMIN_ENFORCE_STRICT_SESSION || '').toLowerCase() === 'true';

        if (sessionCookie) {
            const payload = verifyAdminSessionToken(sessionCookie);
            if (!payload || payload.staffId !== access.staff.id) {
                return res.status(401).json({ error: 'Session administrative invalide ou expirée.', code: 'ADMIN_SESSION_INVALID' });
            }
            if (Number(payload.sessionVersion) !== Number(access.staff.session_version)) {
                return res.status(401).json({ error: 'Session révoquée suite à un changement de sécurité.', code: 'ADMIN_SESSION_REVOKED' });
            }
            if (payload.deviceId) {
                const { data: device } = await supabaseAdmin
                    .from('admin_trusted_devices')
                    .select('id, revoked_at')
                    .eq('id', payload.deviceId)
                    .eq('staff_id', access.staff.id)
                    .maybeSingle();
                if (!device || device.revoked_at) {
                    return res.status(401).json({ error: 'Appareil révoqué.', code: 'DEVICE_REVOKED' });
                }
                req.adminDeviceId = device.id;
                // Mise à jour non bloquante de la dernière activité
                supabaseAdmin
                    .from('admin_trusted_devices')
                    .update({ last_seen_at: new Date().toISOString() })
                    .eq('id', device.id)
                    .then(() => {})
                    .catch(() => {});
            }
        } else if (strictMode) {
            return res.status(401).json({ error: 'Validation Double OTP requise.', code: 'ADMIN_OTP_REQUIRED' });
        }

        req.adminAccess = access;
        next();
    } catch (err) {
        console.error('[requireAdminContext] Error:', err);
        res.status(500).json({ error: 'Erreur interne lors de la vérification des droits.' });
    }
};

/**
 * Exige une permission granulaire spécifique (ex: 'accounting:read', 'payouts:manage').
 * Le Super Admin passe toujours.
 */
export const requirePermission = (permissionCode) => {
    return async (req, res, next) => {
        const execute = () => {
            const access = req.adminAccess;
            if (!access?.allowed) {
                return res.status(403).json({ error: 'Accès refusé.' });
            }
            if (access.isSuperAdmin || access.permissionSet.has(permissionCode)) {
                return next();
            }
            logAdminAudit({
                actorStaffId: access.staff?.id,
                actorEmail: access.staff?.email,
                actorRoleName: access.staff?.role?.name || null,
                action: 'permission_denied',
                resourceType: 'permission',
                resourceId: permissionCode,
                severity: 'warning',
                outcome: 'blocked',
                deviceId: req.adminDeviceId || null,
                req,
                metadata: { path: req.originalUrl, method: req.method },
            });
            return res.status(403).json({
                error: `Permission manquante : ${permissionCode}`,
                code: 'PERMISSION_DENIED',
                requiredPermission: permissionCode,
            });
        };

        if (!req.adminAccess) {
            return requireAdminContext(req, res, execute);
        }
        return execute();
    };
};

/**
 * Réservé exclusivement au Super Admin unique.
 */
export const requireSuperAdmin = async (req, res, next) => {
    const execute = () => {
        if (!req.adminAccess?.isSuperAdmin) {
            logAdminAudit({
                actorStaffId: req.adminAccess?.staff?.id || null,
                actorEmail: req.adminAccess?.staff?.email || req.user?.email || null,
                action: 'super_admin_only_denied',
                severity: 'critical',
                outcome: 'blocked',
                req,
                metadata: { path: req.originalUrl, method: req.method },
            });
            return res.status(403).json({
                error: 'Action réservée exclusivement au Super Administrateur.',
                code: 'SUPER_ADMIN_ONLY',
            });
        }
        return next();
    };

    if (!req.adminAccess) {
        return requireAdminContext(req, res, execute);
    }
    return execute();
};
