import express from 'express';
import { ackIncident, listIncidents, resolveIncident, runSystemCheck } from '../controllers/systemHealth.controller.js';
import { requireAuth } from '../middlewares/auth.js';
import { requirePermission } from '../middlewares/admin-rbac.middleware.js';

const router = express.Router();

router.use(requireAuth);

router.post('/check', requirePermission('diagnostics:manage'), runSystemCheck);
router.get('/incidents', requirePermission('diagnostics:read'), listIncidents);
router.post('/incidents/:id/ack', requirePermission('diagnostics:manage'), ackIncident);
router.post('/incidents/:id/resolve', requirePermission('diagnostics:manage'), resolveIncident);

export default router;

