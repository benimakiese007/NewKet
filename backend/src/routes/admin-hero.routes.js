import express from 'express';
import { cloudinary } from '../middlewares/upload.middleware.js';
import { requireAuth } from '../middlewares/auth.js';
import { requirePermission } from '../middlewares/admin-rbac.middleware.js';

const router = express.Router();

const HERO_CLOUDINARY_FOLDER = 'newket_assets/hero';

router.use(requireAuth, requirePermission('marketing:manage'));

/**
 * POST /api/admin/hero/cloudinary-signature
 * Génère une signature temporaire côté serveur pour l'upload direct
 * navigateur -> Cloudinary (sans exposer CLOUDINARY_API_SECRET).
 */
router.post('/cloudinary-signature', (req, res) => {
    const cloudName = String(process.env.CLOUDINARY_CLOUD_NAME || '').trim();
    const apiKey = String(process.env.CLOUDINARY_API_KEY || '').trim();
    const apiSecret = String(process.env.CLOUDINARY_API_SECRET || '').trim();

    if (!cloudName || !apiKey || !apiSecret) {
        return res.status(500).json({
            error: "Cloudinary n'est pas configuré côté serveur (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY ou CLOUDINARY_API_SECRET manquant).",
            code: 'CLOUDINARY_NOT_CONFIGURED',
        });
    }

    const rawResourceType = String(req.body?.resourceType || 'image').trim().toLowerCase();
    const resourceType = rawResourceType === 'video' ? 'video' : 'image';
    const timestamp = Math.floor(Date.now() / 1000);

    const paramsToSign = {
        folder: HERO_CLOUDINARY_FOLDER,
        timestamp,
    };

    const signature = cloudinary.utils.api_sign_request(paramsToSign, apiSecret);

    return res.json({
        success: true,
        cloudName,
        apiKey,
        timestamp,
        signature,
        folder: HERO_CLOUDINARY_FOLDER,
        resourceType,
        uploadUrl: `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/${resourceType}/upload`,
    });
});

export default router;
