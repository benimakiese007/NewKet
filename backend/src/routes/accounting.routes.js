import express from 'express';
import { getKPIs, getCharts, exportCSV } from '../controllers/accounting.controller.js';
import { requireAuth } from '../middlewares/auth.js';
import { requirePermission } from '../middlewares/admin-rbac.middleware.js';

const router = express.Router();

router.use(requireAuth);

router.get('/kpis', requirePermission('accounting:read'), getKPIs);
router.get('/charts', requirePermission('accounting:read'), getCharts);
router.get('/export', requirePermission('accounting:export'), exportCSV);

export default router;
