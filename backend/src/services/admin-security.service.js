import crypto from 'crypto';
import { supabaseAdmin } from '../config/supabase.js';
import EmailService from './emailService.js';

const DEFAULT_SUPER_ADMIN_EMAIL = 'benimakiese1234@gmail.com';
export const ADMIN_DEVICE_COOKIE = 'nk_admin_device';
export const ADMIN_SESSION_COOKIE = 'nk_admin_session';

const SENSITIVE_AUDIT_KEYS = new Set([
    'password', 'otp', 'staffOtp', 'superAdminOtp', 'token', 'secret',
    'access_token', 'refresh_token', 'recoveryCode', 'code'
]);

export function getSuperAdminEmail() {
    return String(process.env.SUPER_ADMIN_EMAIL || DEFAULT_SUPER_ADMIN_EMAIL).trim().toLowerCase();
}

export function getOtpTtlMinutes() {
    const parsed = Number(process.env.ADMIN_OTP_TTL_MINUTES || 10);
    return Number.isFinite(parsed) && parsed >= 1 && parsed <= 60 ? parsed : 10;
}

function getSigningSecret() {
    const secret = process.env.ADMIN_SESSION_SECRET
        || process.env.SUPABASE_SECRET_KEY
        || process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!secret) {
        throw new Error('ADMIN_SESSION_SECRET ou SUPABASE_SERVICE_ROLE_KEY manquant.');
    }
    return secret;
}

export function hashSecret(value) {
    return crypto
        .createHmac('sha256', getSigningSecret())
        .update(String(value))
        .digest('hex');
}

export function hashDeviceToken(rawToken) {
    return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}

export function timingSafeEqualHex(a, b) {
    if (!a || !b || typeof a !== 'string' || typeof b !== 'string') return false;
    const bufA = Buffer.from(a, 'utf8');
    const bufB = Buffer.from(b, 'utf8');
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
}

export function generateOtpCode() {
    return String(crypto.randomInt(100000, 1000000));
}

export function generateRandomToken(bytes = 32) {
    return crypto.randomBytes(bytes).toString('hex');
}

export function parseCookies(req) {
    const header = req?.headers?.cookie || '';
    const out = {};
    if (!header) return out;
    for (const part of header.split(';')) {
        const idx = part.indexOf('=');
        if (idx === -1) continue;
        const key = part.slice(0, idx).trim();
        const val = part.slice(idx + 1).trim();
        if (key) {
            try {
                out[key] = decodeURIComponent(val);
            } catch {
                out[key] = val;
            }
        }
    }
    return out;
}

export function buildCookieOptions(maxAgeSeconds) {
    const isProd = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
    const parts = [
        'HttpOnly',
        'Path=/',
        `Max-Age=${maxAgeSeconds}`,
        'SameSite=Strict',
    ];
    if (isProd) parts.push('Secure');
    return parts.join('; ');
}

export function setCookieHeader(res, name, value, maxAgeSeconds) {
    const serialized = `${name}=${encodeURIComponent(value)}; ${buildCookieOptions(maxAgeSeconds)}`;
    const existing = res.getHeader('Set-Cookie');
    if (!existing) {
        res.setHeader('Set-Cookie', [serialized]);
    } else if (Array.isArray(existing)) {
        res.setHeader('Set-Cookie', [...existing, serialized]);
    } else {
        res.setHeader('Set-Cookie', [existing, serialized]);
    }
}

export function clearCookieHeader(res, name) {
    setCookieHeader(res, name, '', 0);
}

export function signAdminSessionToken({ staffId, sessionVersion, deviceId, ttlSeconds = 12 * 3600 }) {
    const payload = {
        staffId,
        sessionVersion,
        deviceId: deviceId || null,
        exp: Math.floor(Date.now() / 1000) + ttlSeconds,
    };
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto
        .createHmac('sha256', getSigningSecret())
        .update(encoded)
        .digest('base64url');
    return `${encoded}.${sig}`;
}

export function verifyAdminSessionToken(token) {
    if (!token || typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [encoded, sig] = parts;
    const expectedSig = crypto
        .createHmac('sha256', getSigningSecret())
        .update(encoded)
        .digest('base64url');
    if (!timingSafeEqualHex(sig, expectedSig)) return null;
    try {
        const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
        if (!payload?.staffId || !payload?.exp) return null;
        if (Math.floor(Date.now() / 1000) > Number(payload.exp)) return null;
        return payload;
    } catch {
        return null;
    }
}

export function getClientIp(req) {
    const xff = req.headers['x-forwarded-for'];
    if (typeof xff === 'string' && xff.trim()) {
        return xff.split(',')[0].trim();
    }
    return req.ip || req.socket?.remoteAddress || null;
}

export function inferDeviceLabel(userAgent = '') {
    const ua = String(userAgent || '');
    const os = /Windows/i.test(ua) ? 'Windows'
        : /Mac OS X|Macintosh/i.test(ua) ? 'macOS'
        : /Android/i.test(ua) ? 'Android'
        : /iPhone|iPad/i.test(ua) ? 'iOS'
        : /Linux/i.test(ua) ? 'Linux'
        : 'Appareil inconnu';
    const browser = /Edg\//i.test(ua) ? 'Edge'
        : /Chrome\//i.test(ua) ? 'Chrome'
        : /Firefox\//i.test(ua) ? 'Firefox'
        : /Safari\//i.test(ua) ? 'Safari'
        : 'Navigateur';
    return `${browser} sur ${os}`;
}

/**
 * Résout de manière déterministe les droits d'un collaborateur admin depuis la BDD.
 */
export async function resolveStaffAccessByUser(user) {
    if (!user?.id && !user?.email) {
        return { allowed: false, reason: 'UNAUTHENTICATED' };
    }

    const email = String(user.email || '').trim().toLowerCase();
    let staff = null;

    if (user.id) {
        const { data } = await supabaseAdmin
            .from('admin_staff')
            .select('*, role:admin_roles(id, slug, name, is_system)')
            .eq('user_id', user.id)
            .maybeSingle();
        staff = data;
    }

    if (!staff && email) {
        const { data } = await supabaseAdmin
            .from('admin_staff')
            .select('*, role:admin_roles(id, slug, name, is_system)')
            .eq('email', email)
            .maybeSingle();
        staff = data;

        // Lier user_id automatiquement lors de la première résolution authentifiée
        if (staff && !staff.user_id && user.id) {
            await supabaseAdmin
                .from('admin_staff')
                .update({ user_id: user.id })
                .eq('id', staff.id);
            staff.user_id = user.id;
        }
    }

    if (!staff) {
        return { allowed: false, reason: 'NOT_WHITELISTED' };
    }

    if (staff.status === 'suspended') {
        return { allowed: false, reason: 'ACCOUNT_SUSPENDED', staff };
    }
    if (staff.status === 'revoked') {
        return { allowed: false, reason: 'ACCOUNT_REVOKED', staff };
    }

    // Si le poste a été supprimé (role_id = NULL) et que ce n'est pas le Super Admin -> bloqué
    if (!staff.is_super_admin && !staff.role_id) {
        return { allowed: false, reason: 'NO_ROLE_ASSIGNED', staff };
    }

    if (staff.is_super_admin) {
        const { data: allPerms } = await supabaseAdmin
            .from('admin_permissions')
            .select('code');
        const permissions = (allPerms || []).map((p) => p.code);
        return {
            allowed: true,
            isSuperAdmin: true,
            staff,
            permissions,
            permissionSet: new Set(permissions),
        };
    }

    const [{ data: rolePerms }, { data: userOverrides }] = await Promise.all([
        supabaseAdmin
            .from('admin_role_permissions')
            .select('permission_code')
            .eq('role_id', staff.role_id),
        supabaseAdmin
            .from('admin_user_permissions')
            .select('permission_code, effect')
            .eq('staff_id', staff.id),
    ]);

    const permSet = new Set((rolePerms || []).map((r) => r.permission_code));

    // Appliquer d'abord les 'allow' individuels, puis les 'deny' individuels (deny prime toujours)
    for (const ov of userOverrides || []) {
        if (ov.effect === 'allow') permSet.add(ov.permission_code);
    }
    for (const ov of userOverrides || []) {
        if (ov.effect === 'deny') permSet.delete(ov.permission_code);
    }

    const permissions = Array.from(permSet);
    return {
        allowed: true,
        isSuperAdmin: false,
        staff,
        permissions,
        permissionSet: permSet,
    };
}

export async function bumpStaffSessionVersion(staffId) {
    const { data } = await supabaseAdmin
        .from('admin_staff')
        .select('session_version')
        .eq('id', staffId)
        .maybeSingle();
    const nextVersion = Number(data?.session_version || 1) + 1;
    await supabaseAdmin
        .from('admin_staff')
        .update({ session_version: nextVersion })
        .eq('id', staffId);
    return nextVersion;
}

export async function sendAdminOtpEmails({
    staffEmail,
    staffName,
    staffOtp,
    superAdminOtp,
    requiresSuperAdminOtp,
    challengeType,
    ipAddress,
    deviceLabel,
    ttlMinutes,
}) {
    const staffPromise = EmailService.sendMail({
        to: staffEmail,
        subject: `[NewKet Admin] Votre code de vérification (${staffOtp})`,
        category: 'security_otp',
        html: `
            <div style="font-family:Inter,sans-serif;max-width:560px;margin:auto;padding:24px;border:1px solid #e5e7eb;border-radius:16px;">
                <h2 style="margin:0 0 8px;color:#111827;">Connexion Administration NewKet</h2>
                <p style="color:#4b5563;font-size:14px;">Bonjour ${staffName || staffEmail}, voici votre code de vérification à usage unique :</p>
                <div style="margin:20px 0;padding:16px;background:#111827;color:#ffffff;font-size:28px;font-weight:800;letter-spacing:6px;text-align:center;border-radius:12px;">
                    ${staffOtp}
                </div>
                <p style="color:#6b7280;font-size:12px;">Appareil : ${deviceLabel} • IP : ${ipAddress || 'inconnue'} • Expire dans ${ttlMinutes} minutes.</p>
                <p style="color:#dc2626;font-size:12px;">Si vous n'êtes pas à l'origine de cette tentative, ignorez cet email et prévenez le Super Admin.</p>
            </div>
        `,
    });

    if (!requiresSuperAdminOtp || !superAdminOtp) {
        const staffResult = await staffPromise;
        return { staffResult, superAdminResult: null };
    }

    const superAdminEmail = getSuperAdminEmail();
    const reasonText = challengeType === 'first_login'
        ? 'Première connexion administrateur'
        : 'Connexion depuis un nouvel appareil non reconnu';

    const superAdminPromise = EmailService.sendMail({
        to: superAdminEmail,
        subject: `[NewKet Sécurité] Validation requise pour ${staffEmail}`,
        category: 'security_otp',
        html: `
            <div style="font-family:Inter,sans-serif;max-width:560px;margin:auto;padding:24px;border:1px solid #fee2e2;border-radius:16px;">
                <h2 style="margin:0 0 8px;color:#991b1b;">Validation Super Admin requise</h2>
                <p style="color:#374151;font-size:14px;"><strong>${reasonText}</strong></p>
                <p style="color:#4b5563;font-size:14px;">Collaborateur : <strong>${staffName || staffEmail}</strong> (${staffEmail})</p>
                <p style="color:#4b5563;font-size:14px;">Appareil : ${deviceLabel} • IP : ${ipAddress || 'inconnue'}</p>
                <p style="color:#374151;font-size:14px;margin-top:16px;">Code Super Admin (OTP 2) à lui communiquer uniquement si vous autorisez cet accès :</p>
                <div style="margin:16px 0;padding:16px;background:#991b1b;color:#ffffff;font-size:28px;font-weight:800;letter-spacing:6px;text-align:center;border-radius:12px;">
                    ${superAdminOtp}
                </div>
                <p style="color:#6b7280;font-size:12px;">Ce code expire dans ${ttlMinutes} minutes et est à usage unique.</p>
            </div>
        `,
    });

    const [staffResult, superAdminResult] = await Promise.all([staffPromise, superAdminPromise]);
    return { staffResult, superAdminResult };
}

function sanitizeMetadata(obj) {
    if (!obj || typeof obj !== 'object') return {};
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
        if (SENSITIVE_AUDIT_KEYS.has(k)) {
            out[k] = '[REDACTED]';
        } else if (v && typeof v === 'object' && !Array.isArray(v)) {
            out[k] = sanitizeMetadata(v);
        } else {
            out[k] = v;
        }
    }
    return out;
}

export async function logAdminAudit({
    actorStaffId = null,
    actorEmail = null,
    actorRoleName = null,
    action,
    resourceType = null,
    resourceId = null,
    severity = 'info',
    outcome = 'success',
    deviceId = null,
    req = null,
    metadata = {},
}) {
    try {
        await supabaseAdmin.from('admin_audit_logs').insert({
            actor_staff_id: actorStaffId,
            actor_email: actorEmail,
            actor_role_name: actorRoleName,
            action,
            resource_type: resourceType,
            resource_id: resourceId ? String(resourceId) : null,
            severity,
            outcome,
            device_id: deviceId,
            ip_address: req ? getClientIp(req) : null,
            user_agent: req ? String(req.headers['user-agent'] || '').slice(0, 300) : null,
            metadata: sanitizeMetadata(metadata),
        });
    } catch (err) {
        console.warn('[AdminAudit] Failed to write audit log:', err.message);
    }
}
