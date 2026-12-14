import { Router } from 'express';
import { getPublicUserStats, getUsers, getUserReferralSummary, updateStatus, updateSellerType, deleteUser, registerSession } from '../controllers/user.controller.js';
import { requireAuth } from '../middlewares/auth.js';
import { requirePermission } from '../middlewares/admin-rbac.middleware.js';
import { body } from 'express-validator';
import { validate } from '../middlewares/validation.js';


const router = Router();

router.get('/public-stats', getPublicUserStats);
router.post('/session', requireAuth, registerSession);

router.get('/', requireAuth, requirePermission('users:read'), getUsers);
router.get('/:id/referral-summary', requireAuth, requirePermission('users:read'), getUserReferralSummary);
router.put('/:id/status', 
    requireAuth, 
    requirePermission('users:manage'), 
    [
        body('status').trim().notEmpty().isIn(['pending', 'approved', 'rejected']).withMessage('Statut invalide')
    ],
    validate, 
    updateStatus
);
router.put('/:id/seller-type',
    requireAuth,
    requirePermission('users:manage'),
    [
        body('seller_type')
            .trim()
            .notEmpty()
            .equals('certified')
            .withMessage('Seller type invalide')
    ],
    validate,
    updateSellerType
);
router.delete('/:id', requireAuth, requirePermission('users:manage'), deleteUser);

export default router;
