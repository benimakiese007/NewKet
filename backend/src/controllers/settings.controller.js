import { supabase, supabaseAdmin } from '../config/supabase.js';
import { isUserAdmin } from '../middlewares/auth.js';
import crypto from 'crypto';

const SETTINGS_OTP_RECIPIENT = 'benimakiese1234@gmail.com';

function getSettingsOtpSecret() {
    return process.env.SUPABASE_SERVICE_ROLE_KEY
        || process.env.JWT_SECRET
        || 'newket-settings-otp-fallback-secret';
}

function hashOtpCode(otp) {
    return crypto
        .createHmac('sha256', getSettingsOtpSecret())
        .update(String(otp || '').trim())
        .digest('hex');
}

function signSettingsToken(payload) {
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto
        .createHmac('sha256', getSettingsOtpSecret())
        .update(encoded)
        .digest('base64url');
    return `${encoded}.${sig}`;
}

function verifySettingsToken(token, expectedType) {
    if (!token || typeof token !== 'string' || !token.includes('.')) return null;
    const [encoded, sig] = token.split('.');
    if (!encoded || !sig) return null;

    const expectedSig = crypto
        .createHmac('sha256', getSettingsOtpSecret())
        .update(encoded)
        .digest('base64url');

    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
        return null;
    }

    try {
        const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
        if (!parsed || parsed.type !== expectedType) return null;
        if (!parsed.exp || Date.now() > Number(parsed.exp)) return null;
        return parsed;
    } catch {
        return null;
    }
}

const normalizeSocialUrl = (value, network) => {
    const raw = String(value || '').trim();
    if (!raw) return '';
    if (/^https?:\/\//i.test(raw)) return raw;
    const handle = raw.replace(/^@/, '');
    if (network === 'instagram') return `https://www.instagram.com/${handle}`;
    if (network === 'facebook') return `https://www.facebook.com/${handle}`;
    if (network === 'x') return `https://x.com/${handle}`;
    if (network === 'linkedin') return `https://www.linkedin.com/in/${handle}`;
    return `https://${raw}`;
};

const getSocialLinks = (row = {}) => {
    const links = row.socialLinks || {};
    const x = links.x || links.twitter || row.twitter_link || row.twitter || row.x || '';
    return {
        instagram: normalizeSocialUrl(links.instagram || row.instagram_link || row.instagram, 'instagram'),
        facebook: normalizeSocialUrl(links.facebook || row.facebook_link || row.facebook, 'facebook'),
        x: normalizeSocialUrl(x, 'x'),
        twitter: normalizeSocialUrl(x, 'x'),
        linkedin: normalizeSocialUrl(links.linkedin || row.linkedin_link || row.linkedin, 'linkedin')
    };
};

const mapSettingsRow = (row, includeAdminEmails = false) => {
    const usesCamelSchema = ('shopName' in row) || ('socialLinks' in row);
    const debugMode = Boolean(row.debugMode ?? row.debug_mode ?? false);
    const adminEmailsField = includeAdminEmails
        ? { adminEmails: Array.isArray(row.adminEmails) ? row.adminEmails : Array.isArray(row.admin_emails) ? row.admin_emails : [] }
        : {};

    if (usesCamelSchema) {
        return {
            id: row.id,
            shopName: row.shopName,
            email: row.email,
            supportPhone: row.supportPhone,
            exchangeRate: row.exchangeRate,
            currencySymbol: row.currencySymbol,
            targetAOV: row.targetAOV,
            shippingFee: row.shippingFee,
            freeShippingThreshold: row.freeShippingThreshold,
            maintenanceMode: row.maintenanceMode,
            debugMode,
            ...adminEmailsField,
            socialLinks: getSocialLinks(row)
        };
    }

    return {
        id: row.id,
        shopName: row.shop_name,
        email: row.contact_email,
        supportPhone: row.support_phone,
        exchangeRate: row.exchange_rate,
        currencySymbol: row.currency_symbol,
        targetAOV: row.target_aov,
        shippingFee: row.shipping_fee,
        freeShippingThreshold: row.free_shipping_threshold,
        maintenanceMode: row.maintenance_mode,
        debugMode,
        ...adminEmailsField,
        socialLinks: getSocialLinks(row)
    };
};

export const getSettings = async (req, res, next) => {
    try {
        const { data, error } = await supabase
            .from('settings')
            .select('*');

        if (error) throw error;

        const includeAdminEmails = await isUserAdmin(req.user);
        const mappedData = (data || []).map((row) => mapSettingsRow(row, includeAdminEmails));

        res.json(mappedData);
    } catch (err) {
        console.error('Erreur getSettings:', err);
        next(err);
    }
};

export const saveSettings = async (req, res, next) => {
    try {
        const config = req.body || {};
        const bodyKeys = Object.keys(config).filter((k) => !['id', 'settings_unlock_token'].includes(k));
        const isDebugModeOnly = bodyKeys.length > 0 && bodyKeys.every((k) => k === 'debugMode' || k === 'debug_mode');

        if (!isDebugModeOnly) {
            const unlockToken = req.headers['x-settings-unlock-token'] || config?.settings_unlock_token || '';
            const tokenPayload = verifySettingsToken(String(unlockToken), 'settings_unlock');
            const currentAdminId = String(req.user?.id || 'admin');
            if (!tokenPayload || String(tokenPayload.adminId || '') !== currentAdminId) {
                return res.status(403).json({
                    success: false,
                    code: 'SETTINGS_OTP_REQUIRED',
                    email: SETTINGS_OTP_RECIPIENT,
                    error: `Code de vérification requis (envoyé à ${SETTINGS_OTP_RECIPIENT}) avant toute modification.`
                });
            }
        }
        
        const { data: existingRows, error: fetchError } = await supabaseAdmin
            .from('settings')
            .select('*')
            .limit(1);
        if (fetchError) throw fetchError;

        const existingRow = existingRows?.[0] || null;
        const existingId = config.id || existingRow?.id || 'global-settings';
        const payload = { id: existingId };

        const setIfColExists = (col, value) => {
            if (!existingRow || col in existingRow) {
                if (value !== undefined) {
                    payload[col] = value;
                }
            }
        };

        const adminEmails = Array.isArray(config.adminEmails) ? config.adminEmails : Array.isArray(config.admin_emails) ? config.admin_emails : undefined;

        setIfColExists('shopName', config.shopName);
        setIfColExists('shop_name', config.shopName);
        setIfColExists('email', config.email);
        setIfColExists('contact_email', config.email);
        setIfColExists('supportPhone', config.supportPhone);
        setIfColExists('support_phone', config.supportPhone);
        setIfColExists('exchangeRate', config.exchangeRate);
        setIfColExists('exchange_rate', config.exchangeRate);
        setIfColExists('currencySymbol', config.currencySymbol);
        setIfColExists('currency_symbol', config.currencySymbol);
        setIfColExists('maintenanceMode', config.maintenanceMode);
        setIfColExists('maintenance_mode', config.maintenanceMode);
        const incomingDebugMode = config.debugMode !== undefined ? config.debugMode : config.debug_mode;
        if (incomingDebugMode !== undefined) {
            setIfColExists('debugMode', Boolean(incomingDebugMode));
            setIfColExists('debug_mode', Boolean(incomingDebugMode));
        }
        setIfColExists('adminEmails', adminEmails);
        setIfColExists('admin_emails', adminEmails);

        const hasSocialLinksInput = config.socialLinks !== undefined
            || config.instagram_link !== undefined
            || config.facebook_link !== undefined
            || config.twitter_link !== undefined
            || config.linkedin_link !== undefined
            || config.instagram !== undefined
            || config.facebook !== undefined
            || config.twitter !== undefined
            || config.x !== undefined
            || config.linkedin !== undefined;

        if (hasSocialLinksInput) {
            const socialLinks = getSocialLinks(config);
            setIfColExists('socialLinks', socialLinks);
            setIfColExists('instagram_link', socialLinks.instagram);
            setIfColExists('facebook_link', socialLinks.facebook);
            setIfColExists('twitter_link', socialLinks.x);
            setIfColExists('linkedin_link', socialLinks.linkedin);
        }

        setIfColExists('shippingFee', config.shippingFee);
        setIfColExists('shipping_fee', config.shippingFee);
        setIfColExists('freeShippingThreshold', config.freeShippingThreshold);
        setIfColExists('free_shipping_threshold', config.freeShippingThreshold);
        setIfColExists('sellerCommission', config.sellerCommission);
        setIfColExists('seller_commission', config.sellerCommission);
        setIfColExists('targetAOV', config.targetAOV);
        setIfColExists('target_aov', config.targetAOV);
        setIfColExists('platformCommissionRate', config.platformCommissionRate);
        setIfColExists('platform_commission_rate', config.platformCommissionRate);

        setIfColExists('primaryColor', config.primaryColor);
        setIfColExists('secondaryColor', config.secondaryColor);
        setIfColExists('themeColor', config.themeColor);
        setIfColExists('headerBg', config.headerBg);
        setIfColExists('headerFg', config.headerFg);
        setIfColExists('footerBg', config.footerBg);
        setIfColExists('footerFg', config.footerFg);
        setIfColExists('logoUrl', config.headerLogoUrl);
        setIfColExists('headerLogoUrl', config.headerLogoUrl);
        setIfColExists('footerLogoUrl', config.footerLogoUrl);
        setIfColExists('faviconUrl', config.faviconUrl);
        setIfColExists('appleTouchIconUrl', config.appleTouchIconUrl);
        setIfColExists('pwaIcon192Url', config.pwaIcon192Url);
        setIfColExists('pwaIcon512Url', config.pwaIcon512Url);
        setIfColExists('pwaIcon192MaskableUrl', config.pwaIcon192MaskableUrl);
        setIfColExists('pwaIcon512MaskableUrl', config.pwaIcon512MaskableUrl);

        const prevCommissionRate = Number(existingRow?.platform_commission_rate ?? existingRow?.platformCommissionRate ?? 2);
        const nextCommissionRate = config.platformCommissionRate !== undefined
            ? Number(config.platformCommissionRate)
            : prevCommissionRate;
        const commissionRateChanged = Number.isFinite(nextCommissionRate)
            && nextCommissionRate >= 0
            && Math.abs(nextCommissionRate - prevCommissionRate) > 0.0001;

        const { data, error } = await supabaseAdmin
            .from('settings')
            .upsert(payload)
            .select()
            .single();

        console.log("Supabase UPSERT payload:", payload);
        console.log("Supabase UPSERT result data:", data, "error:", error);

        if (error) {
            console.error('Erreur Supabase dans saveSettings:', error);
            throw error;
        }

        let commissionBroadcast = null;
        if (commissionRateChanged) {
            try {
                const { default: NotificationService } = await import('../services/notificationService.js');
                commissionBroadcast = await NotificationService.notifyAllUsersCommissionRateChanged({
                    previousRate: prevCommissionRate,
                    newRate: nextCommissionRate
                });
            } catch (notifErr) {
                console.error('Erreur broadcast changement commission:', notifErr);
            }
        }

        res.json({
            success: true,
            data,
            commission_rate_changed: commissionRateChanged,
            commission_broadcast: commissionBroadcast
        });
    } catch (err) {
        console.error('Erreur saveSettings:', err);
        next(err);
    }
};

// Store OTPs in memory for simplicity (in a real app, use Redis or DB with TTL)
const otpStore = new Map();

export const requestSettingsChangeOTP = async (req, res, next) => {
    try {
        const otp = crypto.randomInt(100000, 1000000).toString();
        const adminId = String(req.user?.id || 'admin');
        const challengeToken = signSettingsToken({
            type: 'settings_challenge',
            adminId,
            otpHash: hashOtpCode(otp),
            exp: Date.now() + 10 * 60 * 1000
        });

        const { default: EmailService } = await import('../services/emailService.js');
        const emailResult = await EmailService.sendAdminOTP(SETTINGS_OTP_RECIPIENT, otp);

        if (!emailResult?.success) {
            return next(new Error(emailResult?.error || 'Erreur lors de l\'envoi du code par e-mail'));
        }

        return res.json({
            success: true,
            email: SETTINGS_OTP_RECIPIENT,
            challenge_token: challengeToken,
            expires_in_seconds: 600,
            message: `Code de vérification envoyé à ${SETTINGS_OTP_RECIPIENT}.`
        });
    } catch (error) {
        console.error('Erreur requestSettingsChangeOTP:', error);
        return next(error);
    }
};

export const verifySettingsChangeOTP = async (req, res, next) => {
    try {
        const { otp, challenge_token } = req.body || {};
        const adminId = String(req.user?.id || 'admin');
        if (!otp || !challenge_token) {
            return res.status(400).json({ error: 'Le code de vérification est requis.' });
        }

        const challenge = verifySettingsToken(String(challenge_token), 'settings_challenge');
        if (!challenge || String(challenge.adminId || '') !== adminId) {
            return res.status(400).json({ error: 'Code expiré ou session invalide. Veuillez demander un nouveau code.' });
        }

        const providedHash = Buffer.from(hashOtpCode(otp));
        const expectedHash = Buffer.from(String(challenge.otpHash || ''));
        if (providedHash.length !== expectedHash.length || !crypto.timingSafeEqual(providedHash, expectedHash)) {
            return res.status(400).json({ error: 'Code de vérification incorrect.' });
        }

        const unlockToken = signSettingsToken({
            type: 'settings_unlock',
            adminId,
            exp: Date.now() + 15 * 60 * 1000
        });

        return res.json({
            success: true,
            unlock_token: unlockToken,
            expires_in_seconds: 900,
            message: 'Paramètres déverrouillés pour 15 minutes.'
        });
    } catch (error) {
        console.error('Erreur verifySettingsChangeOTP:', error);
        return next(error);
    }
};

export const requestTransactionResetOTP = async (req, res, next) => {
    try {
        const { data: settings, error: fetchError } = await supabaseAdmin
            .from('settings')
            .select('*')
            .limit(1);

        if (fetchError) throw fetchError;
        const existingRow = settings?.[0] || {};
        
        // Ensure email exists to send OTP to
        const adminEmail = existingRow.contact_email || existingRow.email;
        if (!adminEmail) {
            return res.status(400).json({ error: 'Aucun email administrateur configuré pour recevoir le code.' });
        }

        // Generate 6 digit OTP
        const otp = Math.floor(100000 + Math.random() * 900000).toString();
        
        // Store OTP with 5 mins expiration and 0 attempts
        const adminId = req.user?.id || 'admin';
        otpStore.set(adminId, {
            code: otp,
            expiresAt: Date.now() + 5 * 60 * 1000,
            attempts: 0
        });

        // Send Email
        const { default: EmailService } = await import('../services/emailService.js');
        const emailResult = await EmailService.sendAdminOTP(adminEmail, otp);
        
        if (!emailResult.success) {
            return next(new Error(emailResult.error || 'Erreur lors de l\'envoi de l\'OTP'));
        }

        res.json({ success: true, message: 'Code envoyé à l\'adresse email de l\'administration.' });
    } catch (error) {
        console.error('Erreur requestTransactionResetOTP:', error);
        next(error);
    }
};

export const verifyTransactionResetOTP = async (req, res, next) => {
    try {
        const { otp } = req.body;
        const adminId = req.user?.id || 'admin';

        if (!otp) {
            return res.status(400).json({ error: 'Le code OTP est requis.' });
        }

        const storedData = otpStore.get(adminId);
        if (!storedData) {
            return res.status(400).json({ error: 'Aucun code OTP demandé ou le code a expiré.' });
        }

        // Check expiration
        if (Date.now() > storedData.expiresAt) {
            otpStore.delete(adminId);
            return res.status(400).json({ error: 'Le code OTP a expiré. Veuillez en demander un nouveau.' });
        }

        // Check attempts
        if (storedData.code !== otp) {
            storedData.attempts += 1;
            
            if (storedData.attempts >= 3) {
                otpStore.delete(adminId);
                // Return 401 to trigger logout on frontend
                return res.status(401).json({ error: 'Trop de tentatives échouées. Déconnexion par sécurité.' });
            }
            
            return res.status(400).json({ error: 'Code OTP invalide.' });
        }

        // Valid OTP! Execute deletion
        otpStore.delete(adminId);

        // Delete transactional data
        const tables = [
            'vendor_payouts',
            'disputes',
            'order_items',
            'orders',
            'payments'
        ];

        // Supabase REST API does not have a TRUNCATE. We must delete by ID > 0 or not null.
        for (const table of tables) {
            // Delete all rows safely
            const { error: delError } = await supabaseAdmin
                .from(table)
                .delete()
                .neq('id', '00000000-0000-0000-0000-000000000000'); // hack to delete all

            if (delError) {
                console.error(`Erreur suppression table ${table}:`, delError);
            }
        }

        res.json({ success: true, message: 'Toutes les données de transaction ont été supprimées avec succès.' });

    } catch (error) {
        console.error('Erreur verifyTransactionResetOTP:', error);
        next(error);
    }
};
