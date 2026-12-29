import express from 'express';
import { getNotifications, addNotification, markAsRead, deleteNotification, clearNotifications, getPushSubscribers } from '../controllers/notification.controller.js';
import { requireAuth, optionalAuth } from '../middlewares/auth.js';
import { requirePermission } from '../middlewares/admin-rbac.middleware.js';

const router = express.Router();

router.get('/', optionalAuth, getNotifications);
router.get('/push-subscribers', requireAuth, requirePermission('marketing:manage'), getPushSubscribers);
// SÉCURITÉ : Seul l'admin peut créer des notifications (broadcast ou ciblées)
router.post('/', requireAuth, requirePermission('marketing:manage'), addNotification);
router.put('/:id/read', requireAuth, markAsRead);
router.delete('/:id', requireAuth, deleteNotification);
router.delete('/', requireAuth, clearNotifications);

export default router;
