import express from 'express';
import rateLimit from 'express-rate-limit';
import { supabase, supabaseAdmin } from '../config/supabase.js';
import { requireAuth } from '../middlewares/auth.js';
import { requireAdminContext } from '../middlewares/admin-rbac.middleware.js';
import {
    ADMIN_DEVICE_COOKIE,
    ADMIN_SESSION_COOKIE,
    clearCookieHeader,
    generateOtpCode,
    generateRandomToken,
    getClientIp,
    getOtpTtlMinutes,
    getSuperAdminEmail,
    hashDeviceToken,
    hashSecret,
    inferDeviceLabel,
    logAdminAudit,
    parseCookies,
    resolveStaffAccessByUser,
    sendAdminOtpEmails,
    setCookieHeader,
    signAdminSessionToken,
    timingSafeEqualHex,
} from '../services/admin-security.service.js';

const router = express.Router();

const adminAuthLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 15,
    message: { error: 'Trop de tentatives de connexion. Réessayez dans 15 minutes.' },
    standardHeaders: true,
    legacyHeaders: false,
    validate: { xForwardedForHeader: false },
});

const otpVerifyLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    message: { error: 'Trop de tentatives OTP. Réessayez plus tard.' },
    standardHeaders: true,
    legacyHeaders: false,
    validate: { xForwardedForHeader: false },
});

/**
 * POST /api/admin/auth/start
 * Étape 1 de connexion admin :
 * - Vérifie la liste blanche (admin_staff)
 * - Vérifie le mot de passe via Supabase Auth
 * - Détecte si l'appareil est déjà approuvé (cookie HttpOnly nk_admin_device)
 * - Envoie OTP1 (+ OTP2 au Super Admin si 1re connexion ou nouvel appareil)
 */
router.post('/start', adminAuthLimiter, async (req, res) => {
    try {
        const email = String(req.body?.email || '').trim().toLowerCase();
        const password = String(req.body?.password || '');

        if (!email || !password) {
            return res.status(400).json({ error: 'Email et mot de passe requis.' });
        }

        // 1. Vérifier la liste blanche AVANT tout accès
        const { data: staff } = await supabaseAdmin
            .from('admin_staff')
            .select('*, role:admin_roles(id, slug, name)')
            .eq('email', email)
            .maybeSingle();

        if (!staff) {
            await logAdminAudit({
                actorEmail: email,
                action: 'admin_login_blocked_not_whitelisted',
                severity: 'warning',
                outcome: 'blocked',
                req,
            });
            return res.status(403).json({ error: 'Accès refusé. Identifiants ou autorisation invalides.' });
        }

        if (staff.status === 'suspended' || staff.status === 'revoked') {
            await logAdminAudit({
                actorStaffId: staff.id,
                actorEmail: staff.email,
                action: 'admin_login_blocked_status',
                severity: 'warning',
                outcome: 'blocked',
                req,
                metadata: { status: staff.status },
            });
            return res.status(403).json({ error: 'Votre accès administrateur est suspendu ou révoqué.' });
        }

        if (!staff.is_super_admin && !staff.role_id) {
            await logAdminAudit({
                actorStaffId: staff.id,
                actorEmail: staff.email,
                action: 'admin_login_blocked_no_role',
                severity: 'warning',
                outcome: 'blocked',
                req,
            });
            return res.status(403).json({ error: 'Aucun poste valide n\'est attribué à votre compte.' });
        }

        // 2. Vérifier le mot de passe via Supabase Auth
        const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
            email,
            password,
        });

        if (authError || !authData?.user || !authData?.session) {
            await logAdminAudit({
                actorStaffId: staff.id,
                actorEmail: staff.email,
                action: 'admin_login_bad_password',
                severity: 'warning',
                outcome: 'failure',
                req,
            });
            return res.status(401).json({ error: 'Email ou mot de passe incorrect.' });
        }

        // Lier user_id si pas encore lié
        if (!staff.user_id && authData.user.id) {
            await supabaseAdmin
                .from('admin_staff')
                .update({ user_id: authData.user.id })
                .eq('id', staff.id);
        }

        // 3. Vérifier si l'appareil est approuvé via le cookie HttpOnly nk_admin_device
        const cookies = parseCookies(req);
        const rawDeviceCookie = cookies[ADMIN_DEVICE_COOKIE];
        let trustedDevice = null;

        if (rawDeviceCookie) {
            const deviceHash = hashDeviceToken(rawDeviceCookie);
            const { data: dev } = await supabaseAdmin
                .from('admin_trusted_devices')
                .select('*')
                .eq('staff_id', staff.id)
                .eq('device_token_hash', deviceHash)
                .is('revoked_at', null)
                .maybeSingle();
            trustedDevice = dev || null;
        }

        const isFirstLogin = !staff.last_login_at;
        const challengeType = trustedDevice
            ? 'trusted_device'
            : (isFirstLogin ? 'first_login' : 'new_device');

        const isSelfSuperAdmin = staff.is_super_admin || email === getSuperAdminEmail();
        // Si appareil inconnu ou 1re connexion d'un collaborateur -> double OTP (collaborateur + Super Admin)
        const requiresSuperAdminOtp = !trustedDevice && !isSelfSuperAdmin;

        // 4. Invalider les challenges précédents non consommés
        await supabaseAdmin
            .from('admin_otp_challenges')
            .update({ invalidated_at: new Date().toISOString() })
            .eq('staff_id', staff.id)
            .is('consumed_at', null)
            .is('invalidated_at', null);

        // 5. Générer et stocker les OTP hachés
        const ttlMinutes = getOtpTtlMinutes();
        const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000).toISOString();
        const staffOtp = generateOtpCode();
        const superAdminOtp = requiresSuperAdminOtp ? generateOtpCode() : null;
        const ipAddress = getClientIp(req);
        const userAgent = String(req.headers['user-agent'] || '').slice(0, 300);
        const deviceLabel = inferDeviceLabel(userAgent);

        const { data: challenge, error: chalError } = await supabaseAdmin
            .from('admin_otp_challenges')
            .insert({
                staff_id: staff.id,
                challenge_type: challengeType,
                requires_super_admin_otp: requiresSuperAdminOtp,
                staff_otp_hash: hashSecret(staffOtp),
                super_admin_otp_hash: superAdminOtp ? hashSecret(superAdminOtp) : null,
                expires_at: expiresAt,
                ip_address: ipAddress,
                user_agent: userAgent,
            })
            .select('id')
            .single();

        if (chalError) throw chalError;

        // 6. Envoyer les emails OTP
        const emailResults = await sendAdminOtpEmails({
            staffEmail: staff.email,
            staffName: staff.full_name,
            staffOtp,
            superAdminOtp,
            requiresSuperAdminOtp,
            challengeType,
            ipAddress,
            deviceLabel,
            ttlMinutes,
        });

        if (!emailResults.staffResult?.success || (requiresSuperAdminOtp && !emailResults.superAdminResult?.success)) {
            await supabaseAdmin
                .from('admin_otp_challenges')
                .update({ invalidated_at: new Date().toISOString() })
                .eq('id', challenge.id);
            return res.status(502).json({
                error: 'Échec de l\'envoi des codes OTP par email. Vérifiez la configuration SMTP.',
            });
        }

        await logAdminAudit({
            actorStaffId: staff.id,
            actorEmail: staff.email,
            actorRoleName: staff.role?.name || null,
            action: 'admin_otp_challenge_created',
            resourceType: 'otp_challenge',
            resourceId: challenge.id,
            severity: requiresSuperAdminOtp ? 'warning' : 'info',
            outcome: 'success',
            deviceId: trustedDevice?.id || null,
            req,
            metadata: { challengeType, requiresSuperAdminOtp },
        });

        res.json({
            success: true,
            challengeId: challenge.id,
            challengeType,
            requiresSuperAdminOtp,
            expiresInMinutes: ttlMinutes,
            session: {
                access_token: authData.session.access_token,
                refresh_token: authData.session.refresh_token,
                expires_at: authData.session.expires_at,
                user: { id: authData.user.id, email: authData.user.email },
            },
        });
    } catch (err) {
        console.error('[AdminAuth] /start error:', err);
        res.status(500).json({ error: 'Erreur interne lors de l\'authentification.' });
    }
});

/**
 * POST /api/admin/auth/verify
 * Valide l'OTP personnel (+ OTP Super Admin si requis), approuve l'appareil et crée la session admin HttpOnly.
 */
router.post('/verify', otpVerifyLimiter, requireAuth, async (req, res) => {
    try {
        const challengeId = String(req.body?.challengeId || '').trim();
        const staffOtp = String(req.body?.staffOtp || '').trim();
        const superAdminOtp = String(req.body?.superAdminOtp || '').trim();

        if (!challengeId || !staffOtp) {
            return res.status(400).json({ error: 'Code OTP requis.' });
        }

        const access = await resolveStaffAccessByUser(req.user);
        if (!access.allowed) {
            return res.status(403).json({ error: 'Accès refusé.', code: access.reason });
        }

        const { data: challenge } = await supabaseAdmin
            .from('admin_otp_challenges')
            .select('*')
            .eq('id', challengeId)
            .eq('staff_id', access.staff.id)
            .maybeSingle();

        if (!challenge || challenge.consumed_at || challenge.invalidated_at) {
            return res.status(400).json({ error: 'Session OTP invalide ou déjà utilisée.' });
        }

        if (new Date(challenge.expires_at).getTime() < Date.now()) {
            await supabaseAdmin
                .from('admin_otp_challenges')
                .update({ invalidated_at: new Date().toISOString() })
                .eq('id', challenge.id);
            return res.status(400).json({ error: 'Le code OTP a expiré. Veuillez recommencer.' });
        }

        if (challenge.attempts >= challenge.max_attempts) {
            await supabaseAdmin
                .from('admin_otp_challenges')
                .update({ invalidated_at: new Date().toISOString() })
                .eq('id', challenge.id);
            return res.status(429).json({ error: 'Nombre maximal de tentatives atteint. Demandez un nouveau code.' });
        }

        const staffOk = timingSafeEqualHex(hashSecret(staffOtp), challenge.staff_otp_hash);
        const superOk = !challenge.requires_super_admin_otp
            || (Boolean(superAdminOtp) && timingSafeEqualHex(hashSecret(superAdminOtp), challenge.super_admin_otp_hash));

        if (!staffOk || !superOk) {
            const nextAttempts = challenge.attempts + 1;
            await supabaseAdmin
                .from('admin_otp_challenges')
                .update({
                    attempts: nextAttempts,
                    ...(nextAttempts >= challenge.max_attempts ? { invalidated_at: new Date().toISOString() } : {}),
                })
                .eq('id', challenge.id);

            await logAdminAudit({
                actorStaffId: access.staff.id,
                actorEmail: access.staff.email,
                actorRoleName: access.staff.role?.name || null,
                action: 'admin_otp_verification_failed',
                resourceType: 'otp_challenge',
                resourceId: challenge.id,
                severity: 'warning',
                outcome: 'failure',
                req,
                metadata: { attempts: nextAttempts },
            });

            return res.status(401).json({
                error: challenge.requires_super_admin_otp
                    ? 'Un ou plusieurs codes OTP sont incorrects.'
                    : 'Code OTP incorrect.',
            });
        }

        // Succès ! Marquer consommé et activer le collaborateur s'il était 'invited'
        const nowIso = new Date().toISOString();
        await Promise.all([
            supabaseAdmin
                .from('admin_otp_challenges')
                .update({ consumed_at: nowIso })
                .eq('id', challenge.id),
            supabaseAdmin
                .from('admin_staff')
                .update({
                    status: 'active',
                    last_login_at: nowIso,
                })
                .eq('id', access.staff.id),
        ]);

        // Gérer l'appareil approuvé
        const cookies = parseCookies(req);
        const existingDeviceCookie = cookies[ADMIN_DEVICE_COOKIE];
        let deviceId = null;
        const ipAddress = getClientIp(req);
        const userAgent = String(req.headers['user-agent'] || '').slice(0, 300);

        if (existingDeviceCookie) {
            const existingHash = hashDeviceToken(existingDeviceCookie);
            const { data: existingDev } = await supabaseAdmin
                .from('admin_trusted_devices')
                .select('id')
                .eq('staff_id', access.staff.id)
                .eq('device_token_hash', existingHash)
                .is('revoked_at', null)
                .maybeSingle();
            if (existingDev) {
                deviceId = existingDev.id;
                await supabaseAdmin
                    .from('admin_trusted_devices')
                    .update({ last_seen_at: nowIso, last_ip: ipAddress })
                    .eq('id', deviceId);
            }
        }

        if (!deviceId) {
            const rawDeviceToken = generateRandomToken(32);
            const { data: newDev } = await supabaseAdmin
                .from('admin_trusted_devices')
                .insert({
                    staff_id: access.staff.id,
                    device_token_hash: hashDeviceToken(rawDeviceToken),
                    device_label: inferDeviceLabel(userAgent),
                    first_ip: ipAddress,
                    last_ip: ipAddress,
                    user_agent: userAgent,
                    first_seen_at: nowIso,
                    last_seen_at: nowIso,
                })
                .select('id')
                .single();
            deviceId = newDev?.id || null;
            // Cookie appareil approuvé : 30 jours
            setCookieHeader(res, ADMIN_DEVICE_COOKIE, rawDeviceToken, 30 * 24 * 3600);
        }

        // Poser le cookie de session admin HttpOnly (12 heures)
        const sessionToken = signAdminSessionToken({
            staffId: access.staff.id,
            sessionVersion: access.staff.session_version,
            deviceId,
            ttlSeconds: 12 * 3600,
        });
        setCookieHeader(res, ADMIN_SESSION_COOKIE, sessionToken, 12 * 3600);

        await logAdminAudit({
            actorStaffId: access.staff.id,
            actorEmail: access.staff.email,
            actorRoleName: access.staff.role?.name || null,
            action: 'admin_login_success',
            resourceType: 'session',
            resourceId: deviceId,
            severity: 'info',
            outcome: 'success',
            deviceId,
            req,
            metadata: { challengeType: challenge.challenge_type },
        });

        res.json({
            success: true,
            isSuperAdmin: access.isSuperAdmin,
            staff: {
                id: access.staff.id,
                email: access.staff.email,
                full_name: access.staff.full_name,
                role: access.staff.role,
            },
            permissions: access.permissions,
        });
    } catch (err) {
        console.error('[AdminAuth] /verify error:', err);
        res.status(500).json({ error: 'Erreur interne lors de la vérification OTP.' });
    }
});

/**
 * POST /api/admin/auth/resend
 * Invalide l'ancien challenge et renvoie de nouveaux codes OTP (max 3 renvois).
 */
router.post('/resend', adminAuthLimiter, requireAuth, async (req, res) => {
    try {
        const challengeId = String(req.body?.challengeId || '').trim();
        const access = await resolveStaffAccessByUser(req.user);
        if (!access.allowed) {
            return res.status(403).json({ error: 'Accès refusé.' });
        }

        const { data: oldChallenge } = await supabaseAdmin
            .from('admin_otp_challenges')
            .select('*')
            .eq('id', challengeId)
            .eq('staff_id', access.staff.id)
            .maybeSingle();

        if (!oldChallenge || oldChallenge.consumed_at) {
            return res.status(400).json({ error: 'Challenge introuvable ou déjà validé.' });
        }

        if (oldChallenge.resend_count >= 3) {
            return res.status(429).json({ error: 'Limite de renvoi atteinte. Veuillez vous reconnecter.' });
        }

        // Invalider l'ancien code
        await supabaseAdmin
            .from('admin_otp_challenges')
            .update({ invalidated_at: new Date().toISOString() })
            .eq('id', oldChallenge.id);

        const ttlMinutes = getOtpTtlMinutes();
        const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000).toISOString();
        const staffOtp = generateOtpCode();
        const superAdminOtp = oldChallenge.requires_super_admin_otp ? generateOtpCode() : null;
        const ipAddress = getClientIp(req);
        const userAgent = String(req.headers['user-agent'] || '').slice(0, 300);

        const { data: newChallenge, error } = await supabaseAdmin
            .from('admin_otp_challenges')
            .insert({
                staff_id: access.staff.id,
                challenge_type: oldChallenge.challenge_type,
                requires_super_admin_otp: oldChallenge.requires_super_admin_otp,
                staff_otp_hash: hashSecret(staffOtp),
                super_admin_otp_hash: superAdminOtp ? hashSecret(superAdminOtp) : null,
                resend_count: oldChallenge.resend_count + 1,
                expires_at: expiresAt,
                ip_address: ipAddress,
                user_agent: userAgent,
            })
            .select('id')
            .single();

        if (error) throw error;

        await sendAdminOtpEmails({
            staffEmail: access.staff.email,
            staffName: access.staff.full_name,
            staffOtp,
            superAdminOtp,
            requiresSuperAdminOtp: oldChallenge.requires_super_admin_otp,
            challengeType: oldChallenge.challenge_type,
            ipAddress,
            deviceLabel: inferDeviceLabel(userAgent),
            ttlMinutes,
        });

        res.json({
            success: true,
            challengeId: newChallenge.id,
            expiresInMinutes: ttlMinutes,
        });
    } catch (err) {
        console.error('[AdminAuth] /resend error:', err);
        res.status(500).json({ error: 'Erreur lors du renvoi des codes OTP.' });
    }
});

/**
 * POST /api/admin/auth/recovery
 * Récupération d'urgence Super Admin avec code de secours à usage unique.
 */
router.post('/recovery', adminAuthLimiter, async (req, res) => {
    try {
        const email = String(req.body?.email || '').trim().toLowerCase();
        const password = String(req.body?.password || '');
        const recoveryCode = String(req.body?.recoveryCode || '').trim().toUpperCase();

        if (!email || !password || !recoveryCode) {
            return res.status(400).json({ error: 'Email, mot de passe et code de secours requis.' });
        }

        const { data: staff } = await supabaseAdmin
            .from('admin_staff')
            .select('*')
            .eq('email', email)
            .eq('is_super_admin', true)
            .maybeSingle();

        if (!staff) {
            return res.status(403).json({ error: 'Accès refusé.' });
        }

        const { data: authData, error: authError } = await supabase.auth.signInWithPassword({ email, password });
        if (authError || !authData?.session) {
            return res.status(401).json({ error: 'Identifiants invalides.' });
        }

        const { data: codes } = await supabaseAdmin
            .from('admin_recovery_codes')
            .select('*')
            .eq('staff_id', staff.id)
            .is('used_at', null);

        const candidateHash = hashSecret(recoveryCode);
        const matched = (codes || []).find((c) => timingSafeEqualHex(candidateHash, c.code_hash));

        if (!matched) {
            await logAdminAudit({
                actorStaffId: staff.id,
                actorEmail: staff.email,
                action: 'super_admin_recovery_failed',
                severity: 'critical',
                outcome: 'failure',
                req,
            });
            return res.status(401).json({ error: 'Code de secours invalide ou déjà utilisé.' });
        }

        const nowIso = new Date().toISOString();
        await supabaseAdmin
            .from('admin_recovery_codes')
            .update({ used_at: nowIso })
            .eq('id', matched.id);

        const sessionToken = signAdminSessionToken({
            staffId: staff.id,
            sessionVersion: staff.session_version,
            deviceId: null,
            ttlSeconds: 4 * 3600,
        });
        setCookieHeader(res, ADMIN_SESSION_COOKIE, sessionToken, 4 * 3600);

        await logAdminAudit({
            actorStaffId: staff.id,
            actorEmail: staff.email,
            action: 'super_admin_recovery_success',
            severity: 'critical',
            outcome: 'success',
            req,
        });

        res.json({
            success: true,
            session: {
                access_token: authData.session.access_token,
                refresh_token: authData.session.refresh_token,
                expires_at: authData.session.expires_at,
                user: { id: authData.user.id, email: authData.user.email },
            },
        });
    } catch (err) {
        console.error('[AdminAuth] /recovery error:', err);
        res.status(500).json({ error: 'Erreur interne lors de la récupération.' });
    }
});

/**
 * GET /api/admin/auth/me
 * Retourne le profil admin, le poste et la liste des permissions effectives.
 */
router.get('/me', requireAuth, requireAdminContext, (req, res) => {
    const { staff, isSuperAdmin, permissions } = req.adminAccess;
    res.json({
        success: true,
        isSuperAdmin,
        staff: {
            id: staff.id,
            email: staff.email,
            full_name: staff.full_name,
            status: staff.status,
            role: staff.role,
            last_login_at: staff.last_login_at,
        },
        permissions,
    });
});

/**
 * POST /api/admin/auth/logout
 */
router.post('/logout', (req, res) => {
    clearCookieHeader(res, ADMIN_SESSION_COOKIE);
    if (req.query?.forgetDevice === '1') {
        clearCookieHeader(res, ADMIN_DEVICE_COOKIE);
    }
    res.json({ success: true });
});

export default router;
