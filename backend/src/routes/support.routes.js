import express from 'express';
import * as supportController from '../controllers/support.controller.js';
import { requireAuth, optionalAuth } from '../middlewares/auth.js';
import { requirePermission } from '../middlewares/admin-rbac.middleware.js';
import { supportRateLimit } from '../middlewares/rate-limits.js';

const router = express.Router();

// SÉCURITÉ : Toutes les routes sont protégées.
// - POST / : open (les visiteurs et clients peuvent créer des tickets)
// - GET / : requireAuth + requireAdmin (seul l'admin voit tous les tickets)
// - PATCH/DELETE : requireAuth + requireAdmin (seul l'admin gère les tickets)
router.get('/', requireAuth, requirePermission('support:read'), supportController.getTickets);
router.post('/', supportRateLimit, optionalAuth, supportController.createTicket);
router.patch('/:id/status', requireAuth, requirePermission('support:manage'), supportController.updateTicketStatus);
router.delete('/:id', requireAuth, requirePermission('support:manage'), supportController.deleteTicket);

export default router;
