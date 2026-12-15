import express from 'express';
import {
    createDispute,
    updateDispute,
    resolveDispute,
    rejectDispute,
    getDisputes,
    getDisputeByOrder,
    addDisputeMessage,
    getDisputeMessages,
    vendorResolveAmiable,
    vendorRespondToDispute,
    buyerRespondToDispute,
    escalateToAdmin,
    getReturnOtp,
    confirmReturn
} from '../controllers/dispute.controller.js';
import { requireAuth } from '../middlewares/auth.js';
import { requirePermission } from '../middlewares/admin-rbac.middleware.js';
import { resolveStaffAccessByUser } from '../services/admin-security.service.js';

const router = express.Router();

// Attache les permissions RBAC litiges sur req.user pour les contrôleurs synchrones
const attachDisputeRbac = async (req, _res, next) => {
    try {
        if (req.user) {
            const access = await resolveStaffAccessByUser(req.user);
            if (access?.allowed) {
                const canManage = access.isSuperAdmin || access.permissionSet?.has('disputes:manage');
                const canRead = canManage || access.permissionSet?.has('disputes:read');
                req.user._rbacDisputeRead = Boolean(canRead);
                req.user._rbacDisputeManage = Boolean(canManage);
            }
        }
    } catch {
        // Non-bloquant : un acheteur/vendeur normal reste autorisé sur ses propres litiges
    }
    next();
};

router.use(requireAuth, attachDisputeRbac);

router.get('/', requireAuth, getDisputes);
router.get('/by-order/:orderId', requireAuth, getDisputeByOrder);
router.post('/', requireAuth, createDispute);
router.put('/:id', requireAuth, updateDispute);

// MESSAGERIE
router.get('/:id/messages', requireAuth, getDisputeMessages);
router.post('/:id/messages', requireAuth, addDisputeMessage);
router.post('/:id/vendor-action', requireAuth, vendorRespondToDispute);
router.post('/:id/buyer-action', requireAuth, buyerRespondToDispute);

// AUTO-RÉSOLUTION
router.post('/:id/vendor-resolve', requireAuth, vendorResolveAmiable);

// ESCALADE MANUELLE ADMIN
router.post('/:id/escalate', requireAuth, escalateToAdmin);

// RETOUR PRODUIT (OTP)
router.get('/:id/return-otp', requireAuth, getReturnOtp);   // Vendeur/Admin uniquement
router.post('/:id/confirm-return', requireAuth, confirmReturn);

// SÉCURITÉ : Résolution de litige réservée aux administrateurs (double couche : route + contrôleur)
router.patch('/:id/resolve', requireAuth, requirePermission('disputes:manage'), resolveDispute);

// SÉCURITÉ : Rejet de litige réservé aux administrateurs (litige abusif/non fondé)
router.patch('/:id/reject', requireAuth, requirePermission('disputes:manage'), rejectDispute);

export default router;
