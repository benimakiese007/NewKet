import crypto from 'crypto';
import express from 'express';
import { supabaseAdmin } from '../config/supabase.js';
import { requireAuth } from '../middlewares/auth.js';
import { requireSuperAdmin } from '../middlewares/admin-rbac.middleware.js';
import {
    bumpStaffSessionVersion,
    hashSecret,
    logAdminAudit,
} from '../services/admin-security.service.js';

const router = express.Router();

// Toutes les routes de gouvernance RBAC / Sécurité sont réservées au Super Admin unique
router.use(requireAuth, requireSuperAdmin);

/**
 * GET /api/admin/rbac/permissions
 * Liste le catalogue des permissions disponibles.
 */
router.get('/permissions', async (req, res) => {
    const { data, error } = await supabaseAdmin
        .from('admin_permissions')
        .select('*')
        .order('module', { ascending: true });
    if (error) return res.status(500).json({ error: error.message });
    res.json({ success: true, permissions: data || [] });
});

/**
 * GET /api/admin/rbac/roles
 * Liste tous les postes avec leurs permissions et le nombre de collaborateurs.
 */
router.get('/roles', async (req, res) => {
    const [{ data: roles, error }, { data: rolePerms }, { data: staffRows }] = await Promise.all([
        supabaseAdmin.from('admin_roles').select('*').order('is_system', { ascending: false }).order('name'),
        supabaseAdmin.from('admin_role_permissions').select('role_id, permission_code'),
        supabaseAdmin.from('admin_staff').select('id, email, full_name, status, role_id'),
    ]);

    if (error) return res.status(500).json({ error: error.message });

    const enriched = (roles || []).map((role) => ({
        ...role,
        permissions: (rolePerms || []).filter((p) => p.role_id === role.id).map((p) => p.permission_code),
        members: (staffRows || []).filter((s) => s.role_id === role.id),
    }));

    res.json({ success: true, roles: enriched });
});

/**
 * POST /api/admin/rbac/roles
 * Créer un nouveau poste.
 */
router.post('/roles', async (req, res) => {
    try {
        const name = String(req.body?.name || '').trim();
        const description = String(req.body?.description || '').trim();
        const permissions = Array.isArray(req.body?.permissions) ? req.body.permissions : [];

        if (!name) return res.status(400).json({ error: 'Le nom du poste est requis.' });

        const slug = name
            .toLowerCase()
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-z0-9]+/g, '_')
            .replace(/^_|_$/g, '');

        const { data: role, error } = await supabaseAdmin
            .from('admin_roles')
            .insert({
                slug: `${slug}_${Date.now().toString(36).slice(-4)}`,
                name,
                description,
                is_system: false,
                created_by: req.adminAccess.staff.id,
            })
            .select('*')
            .single();

        if (error) throw error;

        if (permissions.length > 0) {
            await supabaseAdmin.from('admin_role_permissions').insert(
                permissions.map((code) => ({ role_id: role.id, permission_code: code }))
            );
        }

        await logAdminAudit({
            actorStaffId: req.adminAccess.staff.id,
            actorEmail: req.adminAccess.staff.email,
            actorRoleName: 'Super Admin',
            action: 'role_created',
            resourceType: 'admin_role',
            resourceId: role.id,
            severity: 'info',
            outcome: 'success',
            req,
            metadata: { name, permissionsCount: permissions.length },
        });

        res.json({ success: true, role: { ...role, permissions } });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

/**
 * PUT /api/admin/rbac/roles/:id
 * Modifier un poste et ses permissions.
 */
router.put('/roles/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const name = String(req.body?.name || '').trim();
        const description = String(req.body?.description || '').trim();
        const permissions = Array.isArray(req.body?.permissions) ? req.body.permissions : null;

        const { data: existing } = await supabaseAdmin
            .from('admin_roles')
            .select('*')
            .eq('id', id)
            .maybeSingle();

        if (!existing) return res.status(404).json({ error: 'Poste introuvable.' });

        if (name || description !== undefined) {
            await supabaseAdmin
                .from('admin_roles')
                .update({
                    ...(name ? { name } : {}),
                    description,
                    updated_at: new Date().toISOString(),
                })
                .eq('id', id);
        }

        if (permissions) {
            await supabaseAdmin.from('admin_role_permissions').delete().eq('role_id', id);
            if (permissions.length > 0) {
                await supabaseAdmin.from('admin_role_permissions').insert(
                    permissions.map((code) => ({ role_id: id, permission_code: code }))
                );
            }
        }

        await logAdminAudit({
            actorStaffId: req.adminAccess.staff.id,
            actorEmail: req.adminAccess.staff.email,
            actorRoleName: 'Super Admin',
            action: 'role_updated',
            resourceType: 'admin_role',
            resourceId: id,
            severity: 'warning',
            outcome: 'success',
            req,
            metadata: { name: name || existing.name, permissionsCount: permissions?.length },
        });

        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

/**
 * DELETE /api/admin/rbac/staff/:id
 * Retire un collaborateur de la liste blanche (sans supprimer son compte public ni les logs d'audit).
 */
router.delete('/staff/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const { data: target } = await supabaseAdmin
            .from('admin_staff')
            .select('id, email, is_super_admin')
            .eq('id', id)
            .maybeSingle();

        if (!target) return res.status(404).json({ error: 'Collaborateur introuvable.' });
        if (target.is_super_admin) {
            return res.status(400).json({ error: 'Le compte Super Admin ne peut pas être supprimé.' });
        }

        await bumpStaffSessionVersion(id);
        const { error } = await supabaseAdmin.from('admin_staff').delete().eq('id', id);
        if (error) throw error;

        await logAdminAudit({
            actorStaffId: req.adminAccess.staff.id,
            actorEmail: req.adminAccess.staff.email,
            actorRoleName: 'Super Admin',
            action: 'staff_removed',
            resourceType: 'admin_staff',
            resourceId: id,
            severity: 'critical',
            outcome: 'success',
            req,
            metadata: { targetEmail: target.email },
        });

        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

/**
 * DELETE /api/admin/rbac/roles/:id
 * Supprime un poste non-système. Les membres associés conservent leur compte mais sont immédiatement bloqués (role_id = NULL + session_version++).
 */
router.delete('/roles/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const { data: role } = await supabaseAdmin
            .from('admin_roles')
            .select('*')
            .eq('id', id)
            .maybeSingle();

        if (!role) return res.status(404).json({ error: 'Poste introuvable.' });
        if (role.is_system) {
            return res.status(400).json({ error: 'Ce poste système est protégé et ne peut pas être supprimé.' });
        }

        const { data: affected } = await supabaseAdmin
            .from('admin_staff')
            .select('id')
            .eq('role_id', id);

        for (const member of affected || []) {
            await bumpStaffSessionVersion(member.id);
        }

        const { error } = await supabaseAdmin.from('admin_roles').delete().eq('id', id);
        if (error) throw error;

        await logAdminAudit({
            actorStaffId: req.adminAccess.staff.id,
            actorEmail: req.adminAccess.staff.email,
            actorRoleName: 'Super Admin',
            action: 'role_deleted',
            resourceType: 'admin_role',
            resourceId: id,
            severity: 'critical',
            outcome: 'success',
            req,
            metadata: { roleName: role.name, affectedMembers: (affected || []).length },
        });

        res.json({ success: true, affectedCount: (affected || []).length });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

/**
 * GET /api/admin/rbac/staff
 * Liste complète des collaborateurs whitelistés, leurs postes, surcharges individuelles et appareils.
 */
router.get('/staff', async (req, res) => {
    const [{ data: staff, error }, { data: overrides }, { data: devices }] = await Promise.all([
        supabaseAdmin
            .from('admin_staff')
            .select('*, role:admin_roles(id, slug, name)')
            .order('is_super_admin', { ascending: false })
            .order('created_at', { ascending: true }),
        supabaseAdmin.from('admin_user_permissions').select('*'),
        supabaseAdmin
            .from('admin_trusted_devices')
            .select('id, staff_id, device_label, first_ip, last_ip, first_seen_at, last_seen_at, revoked_at')
            .order('last_seen_at', { ascending: false }),
    ]);

    if (error) return res.status(500).json({ error: error.message });

    const enriched = (staff || []).map((member) => ({
        ...member,
        overrides: (overrides || []).filter((o) => o.staff_id === member.id),
        devices: (devices || []).filter((d) => d.staff_id === member.id),
    }));

    res.json({ success: true, staff: enriched });
});

/**
 * POST /api/admin/rbac/staff
 * Ajouter un collaborateur à la liste blanche.
 */
router.post('/staff', async (req, res) => {
    try {
        const email = String(req.body?.email || '').trim().toLowerCase();
        const fullName = String(req.body?.full_name || '').trim();
        const roleId = req.body?.role_id || null;
        const password = req.body?.password ? String(req.body.password) : null;
        const overrides = Array.isArray(req.body?.overrides) ? req.body.overrides : [];

        if (!email || !email.includes('@')) {
            return res.status(400).json({ error: 'Adresse email valide requise.' });
        }

        // Vérifier ou créer l'utilisateur dans Supabase Auth si un mot de passe initial est fourni
        let userId = null;
        if (password) {
            if (password.length < 10) {
                return res.status(400).json({ error: 'Le mot de passe initial doit contenir au moins 10 caractères.' });
            }
            const { data: created, error: createErr } = await supabaseAdmin.auth.admin.createUser({
                email,
                password,
                email_confirm: true,
                user_metadata: { full_name: fullName },
            });
            if (createErr && !/already.*registered|email_exists/i.test(`${createErr.message || ''} ${createErr.code || ''}`)) {
                return res.status(400).json({ error: createErr.message });
            }
            userId = created?.user?.id || null;
            if (!userId) {
                const { data: existingUser } = await supabaseAdmin
                    .from('users')
                    .select('id')
                    .ilike('email', email)
                    .maybeSingle();
                userId = existingUser?.id || null;
                if (userId && password) {
                    await supabaseAdmin.auth.admin.updateUserById(userId, { password }).catch(() => {});
                }
            }
        }

        const { data: member, error } = await supabaseAdmin
            .from('admin_staff')
            .insert({
                email,
                full_name: fullName || null,
                role_id: roleId,
                user_id: userId,
                status: 'invited',
                is_super_admin: false,
                invited_by: req.adminAccess.staff.id,
            })
            .select('*, role:admin_roles(id, slug, name)')
            .single();

        if (error) throw error;

        if (overrides.length > 0) {
            await supabaseAdmin.from('admin_user_permissions').insert(
                overrides.map((o) => ({
                    staff_id: member.id,
                    permission_code: o.permission_code,
                    effect: o.effect === 'deny' ? 'deny' : 'allow',
                    granted_by: req.adminAccess.staff.id,
                }))
            );
        }

        await logAdminAudit({
            actorStaffId: req.adminAccess.staff.id,
            actorEmail: req.adminAccess.staff.email,
            actorRoleName: 'Super Admin',
            action: 'staff_whitelisted',
            resourceType: 'admin_staff',
            resourceId: member.id,
            severity: 'warning',
            outcome: 'success',
            req,
            metadata: { targetEmail: email, roleId },
        });

        res.json({ success: true, member });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

/**
 * PUT /api/admin/rbac/staff/:id
 * Modifier poste, statut (suspend/revoke/active), infos ou permissions individuelles.
 */
router.put('/staff/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const { data: target } = await supabaseAdmin
            .from('admin_staff')
            .select('*')
            .eq('id', id)
            .maybeSingle();

        if (!target) return res.status(404).json({ error: 'Collaborateur introuvable.' });

        // Protection absolue du Super Admin : personne ne peut le suspendre ou révoquer via cette route
        if (target.is_super_admin && (req.body?.status === 'suspended' || req.body?.status === 'revoked')) {
            return res.status(400).json({ error: 'Le compte Super Admin ne peut pas être suspendu ou révoqué.' });
        }

        const updates = {};
        if (req.body?.full_name !== undefined) updates.full_name = String(req.body.full_name || '').trim();
        if (req.body?.role_id !== undefined && !target.is_super_admin) updates.role_id = req.body.role_id || null;
        if (req.body?.status && ['invited', 'active', 'suspended', 'revoked'].includes(req.body.status)) {
            updates.status = req.body.status;
        }

        if (Object.keys(updates).length > 0) {
            await supabaseAdmin.from('admin_staff').update(updates).eq('id', id);
        }

        if (Array.isArray(req.body?.overrides) && !target.is_super_admin) {
            await supabaseAdmin.from('admin_user_permissions').delete().eq('staff_id', id);
            if (req.body.overrides.length > 0) {
                await supabaseAdmin.from('admin_user_permissions').insert(
                    req.body.overrides.map((o) => ({
                        staff_id: id,
                        permission_code: o.permission_code,
                        effect: o.effect === 'deny' ? 'deny' : 'allow',
                        granted_by: req.adminAccess.staff.id,
                    }))
                );
            }
        }

        // Révoquer les sessions actives si suspension, révocation, changement de poste ou changement de permissions
        if (updates.status === 'suspended' || updates.status === 'revoked' || updates.role_id !== undefined || Array.isArray(req.body?.overrides)) {
            await bumpStaffSessionVersion(id);
        }

        await logAdminAudit({
            actorStaffId: req.adminAccess.staff.id,
            actorEmail: req.adminAccess.staff.email,
            actorRoleName: 'Super Admin',
            action: 'staff_updated',
            resourceType: 'admin_staff',
            resourceId: id,
            severity: updates.status === 'revoked' || updates.status === 'suspended' ? 'critical' : 'warning',
            outcome: 'success',
            req,
            metadata: { targetEmail: target.email, updates },
        });

        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

/**
 * DELETE /api/admin/rbac/staff/:id
 * Retire un collaborateur de la liste blanche (sans supprimer son compte public ni les logs d'audit).
 */
router.delete('/staff/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const { data: target } = await supabaseAdmin
            .from('admin_staff')
            .select('id, email, is_super_admin')
            .eq('id', id)
            .maybeSingle();

        if (!target) return res.status(404).json({ error: 'Collaborateur introuvable.' });
        if (target.is_super_admin) {
            return res.status(400).json({ error: 'Le compte Super Admin ne peut pas être supprimé.' });
        }

        await bumpStaffSessionVersion(id);
        const { error } = await supabaseAdmin.from('admin_staff').delete().eq('id', id);
        if (error) throw error;

        await logAdminAudit({
            actorStaffId: req.adminAccess.staff.id,
            actorEmail: req.adminAccess.staff.email,
            actorRoleName: 'Super Admin',
            action: 'staff_removed',
            resourceType: 'admin_staff',
            resourceId: id,
            severity: 'critical',
            outcome: 'success',
            req,
            metadata: { targetEmail: target.email },
        });

        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

/**
 * POST /api/admin/rbac/devices/:id/revoke
 * Révoque un appareil approuvé et invalide la session associée.
 */
router.post('/devices/:id/revoke', async (req, res) => {
    try {
        const { id } = req.params;
        const { data: device } = await supabaseAdmin
            .from('admin_trusted_devices')
            .select('*')
            .eq('id', id)
            .maybeSingle();

        if (!device) return res.status(404).json({ error: 'Appareil introuvable.' });

        await supabaseAdmin
            .from('admin_trusted_devices')
            .update({ revoked_at: new Date().toISOString(), revoked_by: req.adminAccess.staff.id })
            .eq('id', id);

        await bumpStaffSessionVersion(device.staff_id);

        await logAdminAudit({
            actorStaffId: req.adminAccess.staff.id,
            actorEmail: req.adminAccess.staff.email,
            actorRoleName: 'Super Admin',
            action: 'device_revoked',
            resourceType: 'trusted_device',
            resourceId: id,
            severity: 'warning',
            outcome: 'success',
            req,
            metadata: { staffId: device.staff_id, deviceLabel: device.device_label },
        });

        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

/**
 * DELETE /api/admin/rbac/staff/:id
 * Retire un collaborateur de la liste blanche (sans supprimer son compte public ni les logs d'audit).
 */
router.delete('/staff/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const { data: target } = await supabaseAdmin
            .from('admin_staff')
            .select('id, email, is_super_admin')
            .eq('id', id)
            .maybeSingle();

        if (!target) return res.status(404).json({ error: 'Collaborateur introuvable.' });
        if (target.is_super_admin) {
            return res.status(400).json({ error: 'Le compte Super Admin ne peut pas être supprimé.' });
        }

        await bumpStaffSessionVersion(id);
        const { error } = await supabaseAdmin.from('admin_staff').delete().eq('id', id);
        if (error) throw error;

        await logAdminAudit({
            actorStaffId: req.adminAccess.staff.id,
            actorEmail: req.adminAccess.staff.email,
            actorRoleName: 'Super Admin',
            action: 'staff_removed',
            resourceType: 'admin_staff',
            resourceId: id,
            severity: 'critical',
            outcome: 'success',
            req,
            metadata: { targetEmail: target.email },
        });

        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

/**
 * POST /api/admin/rbac/recovery-codes/regenerate
 * Génère 8 nouveaux codes de secours à usage unique pour le Super Admin (invalide les anciens).
 */
router.post('/recovery-codes/regenerate', async (req, res) => {
    try {
        const staffId = req.adminAccess.staff.id;
        await supabaseAdmin.from('admin_recovery_codes').delete().eq('staff_id', staffId);

        const plainCodes = Array.from({ length: 8 }, () => {
            const p1 = crypto.randomBytes(2).toString('hex').toUpperCase();
            const p2 = crypto.randomBytes(2).toString('hex').toUpperCase();
            return `NK-${p1}-${p2}`;
        });

        await supabaseAdmin.from('admin_recovery_codes').insert(
            plainCodes.map((code) => ({
                staff_id: staffId,
                code_hash: hashSecret(code),
            }))
        );

        await logAdminAudit({
            actorStaffId: staffId,
            actorEmail: req.adminAccess.staff.email,
            actorRoleName: 'Super Admin',
            action: 'recovery_codes_regenerated',
            severity: 'critical',
            outcome: 'success',
            req,
        });

        res.json({ success: true, codes: plainCodes });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

/**
 * GET /api/admin/rbac/audit-logs
 * Consultation filtrée du journal d'audit (Super Admin uniquement).
 */
router.get('/audit-logs', async (req, res) => {
    try {
        const limit = Math.min(Number(req.query.limit || 100), 500);
        let query = supabaseAdmin
            .from('admin_audit_logs')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(limit);

        if (req.query.staffId) query = query.eq('actor_staff_id', req.query.staffId);
        if (req.query.action) query = query.ilike('action', `%${req.query.action}%`);
        if (req.query.severity) query = query.eq('severity', req.query.severity);
        if (req.query.from) query = query.gte('created_at', req.query.from);
        if (req.query.to) query = query.lte('created_at', req.query.to);

        const { data, error } = await query;
        if (error) throw error;
        res.json({ success: true, logs: data || [] });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

export default router;
