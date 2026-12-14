import { Router } from 'express';
import { getActivities, logActivity } from '../controllers/activity.controller.js';
import { requireAuth } from '../middlewares/auth.js';
import { requirePermission } from '../middlewares/admin-rbac.middleware.js';

const router = Router();

router.get('/', requireAuth, requirePermission('analytics:read'), getActivities);
router.post('/', requireAuth, logActivity);

export default router;
