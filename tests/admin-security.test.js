import { describe, it, expect, beforeAll, vi } from 'vitest';
import {
    buildCookieOptions,
    generateOtpCode,
    hashDeviceToken,
    hashSecret,
    inferDeviceLabel,
    parseCookies,
    signAdminSessionToken,
    timingSafeEqualHex,
    verifyAdminSessionToken,
} from '../backend/src/services/admin-security.service.js';
import { requirePermission, requireSuperAdmin } from '../backend/src/middlewares/admin-rbac.middleware.js';

beforeAll(() => {
    process.env.ADMIN_SESSION_SECRET = 'test-super-secret-key-for-vitest-only';
});

describe('NewKet Admin Security Engine', () => {
    it('génère des OTP à 6 chiffres valides', () => {
        for (let i = 0; i < 20; i++) {
            const otp = generateOtpCode();
            expect(otp).toMatch(/^\d{6}$/);
        }
    });

    it('hache et vérifie les secrets avec timingSafeEqualHex sans faux positifs', () => {
        const h1 = hashSecret('123456');
        const h2 = hashSecret('123456');
        const h3 = hashSecret('654321');
        expect(timingSafeEqualHex(h1, h2)).toBe(true);
        expect(timingSafeEqualHex(h1, h3)).toBe(false);
        expect(timingSafeEqualHex(h1, 'short')).toBe(false);
    });

    it('signe et vérifie les tokens de session admin HttpOnly et rejette toute falsification ou expiration', () => {
        const token = signAdminSessionToken({
            staffId: 'staff-uuid-1',
            sessionVersion: 3,
            deviceId: 'dev-uuid-1',
            ttlSeconds: 3600,
        });
        const decoded = verifyAdminSessionToken(token);
        expect(decoded).not.toBeNull();
        expect(decoded.staffId).toBe('staff-uuid-1');
        expect(decoded.sessionVersion).toBe(3);

        const tampered = token.slice(0, -4) + 'XXXX';
        expect(verifyAdminSessionToken(tampered)).toBeNull();

        const expired = signAdminSessionToken({
            staffId: 'staff-uuid-1',
            sessionVersion: 3,
            deviceId: 'dev-uuid-1',
            ttlSeconds: -10,
        });
        expect(verifyAdminSessionToken(expired)).toBeNull();
    });

    it('parse correctement les cookies et génère des options HttpOnly SameSite=Strict', () => {
        const cookies = parseCookies({ headers: { cookie: 'nk_admin_device=abc123; other=val%201' } });
        expect(cookies.nk_admin_device).toBe('abc123');
        expect(cookies.other).toBe('val 1');

        const opts = buildCookieOptions(3600);
        expect(opts).toContain('HttpOnly');
        expect(opts).toContain('SameSite=Strict');
        expect(opts).toContain('Path=/');
    });

    it('hache les tokens d’appareil de façon déterministe et déduit un libellé lisible', () => {
        expect(hashDeviceToken('tok')).toBe(hashDeviceToken('tok'));
        expect(hashDeviceToken('tok')).not.toBe(hashDeviceToken('tok2'));
        expect(inferDeviceLabel('Mozilla/5.0 (Windows NT 10.0) Chrome/120.0')).toBe('Chrome sur Windows');
    });

    it('applique requirePermission et requireSuperAdmin de façon déterministe', async () => {
        const makeRes = () => {
            const res = { statusCode: 200, body: null };
            res.status = (code) => { res.statusCode = code; return res; };
            res.json = (payload) => { res.body = payload; return res; };
            return res;
        };

        // Marketer avec analytics:read mais sans accounting:read
        const marketerReq = {
            originalUrl: '/api/admin/accounting/kpis',
            method: 'GET',
            headers: {},
            adminAccess: {
                allowed: true,
                isSuperAdmin: false,
                staff: { id: 's1', email: 'm@newket.market', role: { name: 'Marketeur' } },
                permissionSet: new Set(['analytics:read', 'marketing:read']),
            },
        };

        const res1 = makeRes();
        const next1 = vi.fn();
        await requirePermission('accounting:read')(marketerReq, res1, next1);
        expect(next1).not.toHaveBeenCalled();
        expect(res1.statusCode).toBe(403);
        expect(res1.body.code).toBe('PERMISSION_DENIED');

        const res2 = makeRes();
        const next2 = vi.fn();
        await requirePermission('analytics:read')(marketerReq, res2, next2);
        expect(next2).toHaveBeenCalledOnce();

        // Non-super-admin bloqué sur requireSuperAdmin
        const res3 = makeRes();
        const next3 = vi.fn();
        await requireSuperAdmin(marketerReq, res3, next3);
        expect(next3).not.toHaveBeenCalled();
        expect(res3.statusCode).toBe(403);
        expect(res3.body.code).toBe('SUPER_ADMIN_ONLY');

        // Super Admin passe partout
        const superReq = {
            headers: {},
            adminAccess: { allowed: true, isSuperAdmin: true, staff: { id: 'sa', email: 'benimakiese1234@gmail.com' }, permissionSet: new Set() },
        };
        const res4 = makeRes();
        const next4 = vi.fn();
        await requireSuperAdmin(superReq, res4, next4);
        expect(next4).toHaveBeenCalledOnce();
    });
});
