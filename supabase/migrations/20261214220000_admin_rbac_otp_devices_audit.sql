-- ============================================================================
-- NewKet Admin Security: RBAC, Email Whitelist, Double OTP, Trusted Devices,
-- Super Admin Recovery Codes, and Immutable Audit Log Schema
-- ============================================================================

-- 1. Postes / Rôles dynamiques
CREATE TABLE IF NOT EXISTS public.admin_roles (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    slug text UNIQUE NOT NULL,
    name text NOT NULL,
    description text,
    is_system boolean NOT NULL DEFAULT false,
    created_by uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Catalogue des permissions granulaires
CREATE TABLE IF NOT EXISTS public.admin_permissions (
    code text PRIMARY KEY,
    module text NOT NULL,
    label text NOT NULL,
    description text,
    is_sensitive boolean NOT NULL DEFAULT false
);

-- 3. Permissions associées à chaque poste
CREATE TABLE IF NOT EXISTS public.admin_role_permissions (
    role_id uuid NOT NULL REFERENCES public.admin_roles(id) ON DELETE CASCADE,
    permission_code text NOT NULL REFERENCES public.admin_permissions(code) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (role_id, permission_code)
);

-- 4. Liste blanche des collaborateurs admin + Super Admin unique
CREATE TABLE IF NOT EXISTS public.admin_staff (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid UNIQUE,
    email text UNIQUE NOT NULL,
    full_name text,
    role_id uuid REFERENCES public.admin_roles(id) ON DELETE SET NULL,
    status text NOT NULL DEFAULT 'invited' CHECK (status IN ('invited', 'active', 'suspended', 'revoked')),
    is_super_admin boolean NOT NULL DEFAULT false,
    session_version integer NOT NULL DEFAULT 1,
    invited_by uuid,
    last_login_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- Garantir au niveau BDD qu'un seul compte Super Admin existe
CREATE UNIQUE INDEX IF NOT EXISTS idx_admin_single_super_admin
    ON public.admin_staff (is_super_admin)
    WHERE is_super_admin = true;

-- Normalisation email en minuscules
CREATE OR REPLACE FUNCTION public.normalize_admin_staff_email()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.email := lower(trim(NEW.email));
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_normalize_admin_staff_email ON public.admin_staff;
CREATE TRIGGER trg_normalize_admin_staff_email
BEFORE INSERT OR UPDATE ON public.admin_staff
FOR EACH ROW EXECUTE FUNCTION public.normalize_admin_staff_email();

-- 5. Surcharges individuelles de permissions (+ / -)
CREATE TABLE IF NOT EXISTS public.admin_user_permissions (
    staff_id uuid NOT NULL REFERENCES public.admin_staff(id) ON DELETE CASCADE,
    permission_code text NOT NULL REFERENCES public.admin_permissions(code) ON DELETE CASCADE,
    effect text NOT NULL CHECK (effect IN ('allow', 'deny')),
    granted_by uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (staff_id, permission_code)
);

-- 6. Appareils approuvés (liés à un cookie HttpOnly chiffré/haché côté serveur)
CREATE TABLE IF NOT EXISTS public.admin_trusted_devices (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    staff_id uuid NOT NULL REFERENCES public.admin_staff(id) ON DELETE CASCADE,
    device_token_hash text UNIQUE NOT NULL,
    device_label text,
    first_ip text,
    last_ip text,
    user_agent text,
    first_seen_at timestamptz NOT NULL DEFAULT now(),
    last_seen_at timestamptz NOT NULL DEFAULT now(),
    revoked_at timestamptz,
    revoked_by uuid
);

CREATE INDEX IF NOT EXISTS idx_admin_trusted_devices_staff
    ON public.admin_trusted_devices (staff_id, revoked_at);

-- 7. Challenges Double OTP (codes jamais stockés en clair)
CREATE TABLE IF NOT EXISTS public.admin_otp_challenges (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    staff_id uuid NOT NULL REFERENCES public.admin_staff(id) ON DELETE CASCADE,
    challenge_type text NOT NULL CHECK (challenge_type IN ('first_login', 'new_device', 'trusted_device')),
    requires_super_admin_otp boolean NOT NULL DEFAULT true,
    staff_otp_hash text NOT NULL,
    super_admin_otp_hash text,
    attempts integer NOT NULL DEFAULT 0,
    max_attempts integer NOT NULL DEFAULT 5,
    resend_count integer NOT NULL DEFAULT 0,
    expires_at timestamptz NOT NULL,
    consumed_at timestamptz,
    invalidated_at timestamptz,
    ip_address text,
    user_agent text,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_otp_challenges_active
    ON public.admin_otp_challenges (staff_id, expires_at)
    WHERE consumed_at IS NULL AND invalidated_at IS NULL;

-- 8. Codes de secours d'urgence Super Admin (hachés, usage unique)
CREATE TABLE IF NOT EXISTS public.admin_recovery_codes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    staff_id uuid NOT NULL REFERENCES public.admin_staff(id) ON DELETE CASCADE,
    code_hash text NOT NULL,
    used_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- 9. Journal d'audit centralisé (immuable)
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_staff_id uuid,
    actor_email text,
    actor_role_name text,
    action text NOT NULL,
    resource_type text,
    resource_id text,
    severity text NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'critical')),
    outcome text NOT NULL CHECK (outcome IN ('success', 'failure', 'blocked')),
    device_id uuid,
    ip_address text,
    user_agent text,
    metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created_at ON public.admin_audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_actor ON public.admin_audit_logs (actor_staff_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_severity ON public.admin_audit_logs (severity, created_at DESC);

CREATE OR REPLACE FUNCTION public.prevent_audit_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'admin_audit_logs est immuable : modification ou suppression interdite.'
        USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_audit_log_mutation ON public.admin_audit_logs;
CREATE TRIGGER trg_prevent_audit_log_mutation
BEFORE UPDATE OR DELETE ON public.admin_audit_logs
FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_log_mutation();

-- 10. RLS strict : aucun accès direct depuis anon / authenticated, uniquement via service_role (backend)
ALTER TABLE public.admin_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_user_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_trusted_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_otp_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_recovery_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

-- 11. Seed des permissions par module
INSERT INTO public.admin_permissions (code, module, label, description, is_sensitive) VALUES
    ('overview:read', 'overview', 'Vue d''ensemble', 'Consulter le tableau de bord général', false),
    ('users:read', 'users', 'Utilisateurs (lecture)', 'Consulter la liste et les fiches utilisateurs/vendeurs', false),
    ('users:manage', 'users', 'Utilisateurs (gestion)', 'Approuver, rejeter, certifier ou supprimer des utilisateurs', true),
    ('products:read', 'products', 'Produits (lecture)', 'Consulter les produits de la marketplace', false),
    ('products:manage', 'products', 'Produits (gestion)', 'Modérer, archiver ou modifier les produits', false),
    ('orders:read', 'orders', 'Commandes (lecture)', 'Consulter les commandes et livraisons', false),
    ('orders:manage', 'orders', 'Commandes (gestion)', 'Gérer les commandes et libérer les escrows', true),
    ('accounting:read', 'accounting', 'Comptabilité (lecture)', 'Consulter les KPIs et graphiques financiers', true),
    ('accounting:export', 'accounting', 'Comptabilité (export)', 'Exporter les rapports comptables CSV', true),
    ('payouts:read', 'payouts', 'Paiements vendeurs (lecture)', 'Consulter les versements en attente ou échoués', true),
    ('payouts:manage', 'payouts', 'Paiements vendeurs (gestion)', 'Confirmer ou relancer les paiements vendeurs', true),
    ('disputes:read', 'disputes', 'Litiges (lecture)', 'Consulter les litiges clients/vendeurs', false),
    ('disputes:manage', 'disputes', 'Litiges (gestion)', 'Trancher ou rembourser un litige', true),
    ('analytics:read', 'analytics', 'Analytics & Trafic', 'Consulter les statistiques et comportements', false),
    ('marketing:read', 'marketing', 'Marketing (lecture)', 'Consulter promos, parrainages, newsletter et hero', false),
    ('marketing:manage', 'marketing', 'Marketing (gestion)', 'Gérer promos, bannières hero et campagnes newsletter', false),
    ('support:read', 'support', 'Support & Avis (lecture)', 'Consulter tickets support et avis clients', false),
    ('support:manage', 'support', 'Support & Avis (gestion)', 'Répondre, clôturer ou supprimer tickets et avis', false),
    ('diagnostics:read', 'diagnostics', 'Diagnostics & Santé', 'Consulter les incidents système et OTP tracker', true),
    ('diagnostics:manage', 'diagnostics', 'Diagnostics (actions)', 'Lancer des vérifications système et acquitter incidents', true),
    ('settings:read', 'settings', 'Paramètres (lecture)', 'Consulter les paramètres globaux de la plateforme', false),
    ('settings:manage', 'settings', 'Paramètres (gestion)', 'Modifier les paramètres globaux et zones sensibles', true),
    ('security:read', 'security', 'Sécurité & Équipe (lecture)', 'Consulter les postes, collaborateurs et appareils', true),
    ('security:manage', 'security', 'Sécurité & Équipe (gestion)', 'Gérer postes, whitelist, permissions et appareils', true),
    ('audit:read', 'audit', 'Journal d''audit', 'Consulter les journaux d''activité d''administration', true)
ON CONFLICT (code) DO NOTHING;

-- 12. Seed des postes initiaux (modifiables librement ensuite, seul super_admin est système)
INSERT INTO public.admin_roles (slug, name, description, is_system) VALUES
    ('super_admin', 'Super Administrateur', 'Contrôle exclusif complet de l''administration', true),
    ('ceo', 'CEO', 'Direction générale et pilotage stratégique', false),
    ('developer', 'Développeur', 'Accès technique, diagnostics et santé système', false),
    ('marketer', 'Marketeur', 'Campagnes, promos, newsletter, hero et analytics commerciaux', false),
    ('accountant', 'Comptable', 'Transactions, paiements, remboursements et rapports financiers', false),
    ('operations', 'Responsable Opérations', 'Commandes, litiges, support et validation vendeurs', false)
ON CONFLICT (slug) DO NOTHING;

-- Permissions par défaut pour les postes exemples
INSERT INTO public.admin_role_permissions (role_id, permission_code)
SELECT r.id, p.code
FROM public.admin_roles r
JOIN public.admin_permissions p ON (
    (r.slug = 'developer' AND p.code IN ('overview:read', 'diagnostics:read', 'diagnostics:manage', 'analytics:read', 'settings:read'))
    OR (r.slug = 'marketer' AND p.code IN ('overview:read', 'analytics:read', 'marketing:read', 'marketing:manage', 'products:read', 'users:read'))
    OR (r.slug = 'accountant' AND p.code IN ('overview:read', 'accounting:read', 'accounting:export', 'payouts:read', 'payouts:manage', 'orders:read', 'disputes:read'))
    OR (r.slug = 'operations' AND p.code IN ('overview:read', 'users:read', 'users:manage', 'products:read', 'products:manage', 'orders:read', 'orders:manage', 'disputes:read', 'disputes:manage', 'support:read', 'support:manage'))
    OR (r.slug = 'ceo' AND p.code NOT IN ('security:manage', 'settings:manage'))
)
ON CONFLICT DO NOTHING;

-- 13. Enregistrement du Super Admin unique (benimakiese1234@gmail.com)
INSERT INTO public.admin_staff (email, full_name, role_id, status, is_super_admin)
SELECT
    'benimakiese1234@gmail.com',
    'Super Admin NewKet',
    (SELECT id FROM public.admin_roles WHERE slug = 'super_admin' LIMIT 1),
    'active',
    true
ON CONFLICT (email) DO UPDATE
SET is_super_admin = true,
    status = 'active';
