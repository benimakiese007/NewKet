import { v2 as cloudinary } from 'cloudinary';
import { CloudinaryStorage } from 'multer-storage-cloudinary';
import multer from 'multer';

// Configuration de Cloudinary avec les variables d'environnement
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

// Configuration du stockage : on indique à Multer d'envoyer les fichiers vers Cloudinary
const storage = new CloudinaryStorage({
  cloudinary: cloudinary,
  params: {
    folder: 'newket_assets', // Le dossier qui sera créé sur votre compte Cloudinary
    allowed_formats: ['jpg', 'png', 'jpeg', 'webp'], // Formats autorisés par sécurité
    // Optimisation : largeur max 1000px, qualité "good" automatique (vise ~100Ko), et format automatique (WebP/AVIF)
    transformation: [{ width: 1000, crop: 'limit', quality: 'auto:good', fetch_format: 'auto' }]
  },
});

// Création et exportation des middlewares
export const uploadMiddleware = multer({ storage: storage });

export const uploadAudioMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 } // 5 Mo max
});

export const uploadProductImageMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 Mo max
  fileFilter: (_req, file, cb) => {
    const mime = String(file?.mimetype || '').toLowerCase();
    if (mime.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Format de fichier non supporté. Seules les images sont autorisées.'));
    }
  }
});

export { cloudinary };
