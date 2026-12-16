import { Router } from 'express';
import {
    getSettings,
    saveSettings,
    requestTransactionResetOTP,
    verifyTransactionResetOTP,
    requestSettingsChangeOTP,
    verifySettingsChangeOTP
} from '../controllers/settings.controller.js';
import { requireAuth, optionalAuth } from '../middlewares/auth.js';
import { requirePermission } from '../middlewares/admin-rbac.middleware.js';

import { body } from 'express-validator';
import { validate } from '../middlewares/validation.js';

const router = Router();

// Les paramètres globaux (ex: taux de change) peuvent être lus publiquement
router.get('/', optionalAuth, getSettings);

// Seul l'admin peut modifier
router.put('/', 
    requireAuth, 
        requirePermission('settings:manage'), 
        [
            body('exchangeRate').optional().isNumeric(),
            body('adminEmails').optional().isArray(),
            body('admin_emails').optional().isArray(),
            body('adminEmails.*').optional().isEmail().withMessage('Email invalide'),
            body('admin_emails.*').optional().isEmail().withMessage('Email invalide'),
            validate
        ],
        saveSettings
);

// Security OTP for modifying settings
router.post('/security/request-otp', requireAuth, requirePermission('settings:manage'), requestSettingsChangeOTP);
router.post('/security/verify-otp', requireAuth, requirePermission('settings:manage'), verifySettingsChangeOTP);

// Danger Zone: Transaction Reset
router.post('/reset-transactions/request-otp', requireAuth, requirePermission('settings:manage'), requestTransactionResetOTP);
router.post('/reset-transactions/verify', requireAuth, requirePermission('settings:manage'), verifyTransactionResetOTP);

export default router;
