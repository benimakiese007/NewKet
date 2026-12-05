import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.js';
import {
    createNegotiationOffer,
    getMyNegotiations,
    getProductNegotiation,
    respondToNegotiation
} from '../controllers/negotiation.controller.js';

const router = Router();

router.post('/', requireAuth, createNegotiationOffer);
router.get('/my', requireAuth, getMyNegotiations);
router.get('/product/:productId', requireAuth, getProductNegotiation);
router.post('/:id/respond', requireAuth, respondToNegotiation);

export default router;
