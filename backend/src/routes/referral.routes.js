import { Router } from 'express';
import { body } from 'express-validator';
import { claimReferral, getAdminReferralOverview, getMyReferralSummary } from '../controllers/referral.controller.js';
import { requireAuth } from '../middlewares/auth.js';
import { requirePermission } from '../middlewares/admin-rbac.middleware.js';
import { validate } from '../middlewares/validation.js';

const router = Router();

router.get('/me', requireAuth, getMyReferralSummary);
router.get('/admin/overview', requireAuth, requirePermission('marketing:read'), getAdminReferralOverview);
router.post(
    '/claim',
    requireAuth,
    [
        body('code').optional().trim().isString(),
        validate
    ],
    claimReferral
);

export default router;
