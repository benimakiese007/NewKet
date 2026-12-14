import { Router } from 'express';
import {
    createOrder,
    getOrders,
    getOrderById,
    updateOrderStatus,
    createDeliveryQuote,
    respondToDeliveryQuote,
    respondToOrderBargain,
    markOrderInDelivery,
    verifyDelivery,
    confirmOrderCompletion,
    releaseEscrow,
    reportClientNoShow
} from '../controllers/order.controller.js';
import { requireAuth } from '../middlewares/auth.js';
import { requirePermission } from '../middlewares/admin-rbac.middleware.js';
import { body } from 'express-validator';
import { validate } from '../middlewares/validation.js';
import { otpRateLimit } from '../middlewares/otp-rate-limit.js';

const router = Router();

router.post('/',
    requireAuth,
    [
        body('product_id').trim().notEmpty().withMessage('Le produit est requis'),
        body('quantity').optional().isInt({ min: 1, max: 100 }).withMessage('La quantite doit etre comprise entre 1 et 100'),
        body('customer_name').optional({ values: 'falsy' }).trim().isLength({ min: 2, max: 100 }).withMessage('Nom invalide (2 à 100 caractères)'),
        body('customer_email').optional({ values: 'falsy' }).trim().isEmail().withMessage('Email invalide'),
        body('customer_phone').optional({ values: 'falsy' }).trim().matches(/^[+\d\s().-]{7,20}$/).withMessage('Numéro de téléphone invalide'),
        body('customer_city').optional({ values: 'falsy' }).trim().isLength({ max: 120 }).withMessage('Ville/adresse trop longue (120 caractères max)')
    ],
    validate,
    createOrder
);
router.get('/', requireAuth, getOrders);
router.get('/:id', requireAuth, getOrderById);
router.post('/:id/quote', requireAuth, createDeliveryQuote);
router.post('/:id/quote/respond', requireAuth, respondToDeliveryQuote);
router.post('/:id/bargain-respond', requireAuth, respondToOrderBargain);
router.put('/:id/status', 
    requireAuth, 
    [
        body('status').trim().notEmpty().withMessage('Le statut est requis')
    ],
    validate, 
    updateOrderStatus
);

router.post('/:id/start-delivery', requireAuth, markOrderInDelivery);
// SÉCURITÉ : Rate limit strict sur la vérification OTP (5 tentatives / 15 min par IP + commande)
router.post('/:id/verify-delivery', requireAuth, otpRateLimit, verifyDelivery);
router.post('/:id/report-no-show', requireAuth, reportClientNoShow);
router.post('/:id/confirm-completion', requireAuth, confirmOrderCompletion);
router.post('/:id/release-escrow', requireAuth, requirePermission('orders:manage'), releaseEscrow);

export default router;
