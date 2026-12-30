#!/usr/bin/env node
/**
 * NewKet — Script de publication OTA Self-Hosted
 * ===============================================
 * Déploie une mise à jour instantanée pour Android & iOS sans passer par les Stores
 * ni par les serveurs payants de Capgo Cloud.
 *
 * Utilisation :
 *   npm run ota:publish
 *   npm run ota:publish -- 1.0.2 "Correction bug panier"
 *   node scripts/publish-ota.mjs --version 1.0.2 --notes "Hotfix"
 */

import { execSync } from 'child_process';
import { createWriteStream, readFileSync, writeFileSync, unlinkSync, existsSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { createHash } from 'crypto';
import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { ZipArchive } = require('archiver');

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const frontendDir = resolve(__dirname, '..');
const rootDir = resolve(frontendDir, '..');

// 1. Charger les variables d'environnement (backend/.env ou frontend/.env)
dotenv.config({ path: resolve(rootDir, 'backend', '.env') });
dotenv.config({ path: resolve(frontendDir, '.env') });

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://kuygjocnnlvjtoaquicq.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;

if (!SUPABASE_KEY) {
    console.error('[ERREUR] ERREUR : SUPABASE_SERVICE_ROLE_KEY introuvable dans backend/.env');
    process.exit(1);
}

// 2. Déterminer la version
const pkgPath = resolve(frontendDir, 'package.json');
const pkg = JSON.parse(readFileSync(pkgPath, 'utf8').replace(/^\uFEFF/, ''));

// Parse arguments
const args = process.argv.slice(2);
let targetVersion = '';
let releaseNotes = '';
let isNewFeature = false;

for (let i = 0; i < args.length; i++) {
    if (args[i] === '--version' && args[i + 1]) {
        targetVersion = args[++i];
    } else if (args[i] === '--notes' && args[i + 1]) {
        releaseNotes = args[++i];
    } else if (args[i] === '--feature' || args[i] === '--new-chantier' || args[i] === '--chantier') {
        isNewFeature = true;
    } else if (!targetVersion && !args[i].startsWith('--')) {
        targetVersion = args[i];
    } else if (!releaseNotes && !args[i].startsWith('--')) {
        releaseNotes = args[i];
    }
}

// Supabase client (initialisé tôt pour getNextVersion)
const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

/**
 * Calcule la prochaine version OTA avec lettre-suffixe OBLIGATOIRE.
 * Règle d'or NewKet : l'OTA a TOUJOURS une lettre (ex: 79a, 79b... jamais 80 tout court).
 * - Patch / fix standard : incrémente la lettre (79a → 79b → 79c)
 * - Nouvelle feature (--feature) : incrémente le chiffre de chantier et repart à 'a' (79x → 80a)
 */
async function getNextVersion(isFeature = false) {
    const { data, error } = await supabase
        .from('app_versions')
        .select('version')
        .order('created_at', { ascending: false })
        .limit(1);

    if (error) {
        console.warn('[OTA] Impossible de lire la DB, fallback sur package.json :', error.message);
        const base = pkg.version || '1.0.79a';
        return normalizeOtaVersion(base);
    }

    const latest = data?.[0]?.version || pkg.version || '1.0.79a';
    console.log('[OTA] Dernière version en DB :', latest);

    // Parsing : "1.0.79" ou "1.0.79a" ou "1.0.79b"
    const match = String(latest).match(/^(\d+\.\d+\.)(\d+)([a-z]?)$/i);
    if (!match) {
        console.warn('[OTA] Version non conventionnelle, normalisation :', latest);
        return normalizeOtaVersion(latest);
    }
    const prefix = match[1]; // "1.0."
    let patch = parseInt(match[2], 10); // 79
    let letter = (match[3] || '').toLowerCase(); // "a", "b", etc.

    if (isFeature) {
        // Nouveau chantier / nouvelle fonctionnalité
        patch += 1;
        letter = 'a';
        console.log(`[OTA] 🚀 Nouveau chantier détecté (--feature) -> Passage au chantier ${patch}a`);
        return `${prefix}${patch}a`;
    }

    // Retouche / patch standard sur le même chantier
    if (!letter) {
        return `${prefix}${patch}a`;
    }
    if (letter === 'z') {
        // Fin de l'alphabet, on passe au chantier suivant avec 'a' (toujours une lettre !)
        return `${prefix}${patch + 1}a`;
    }
    const nextLetter = String.fromCharCode(letter.charCodeAt(0) + 1);
    return `${prefix}${patch}${nextLetter}`;
}

/**
 * Assure qu'une version OTA possède TOUJOURS une lettre de suffixe
 */
function normalizeOtaVersion(ver) {
    const v = String(ver).trim().replace(/^v/i, '');
    const m = v.match(/^(\d+\.\d+\.\d+)([a-z]?)$/i);
    if (m) {
        if (!m[2]) return `${m[1]}a`; // 1.0.80 -> 1.0.80a
        return `${m[1]}${m[2].toLowerCase()}`;
    }
    return v.endsWith('a') ? v : `${v}a`;
}

// Si pas de version fournie, calculer depuis la DB avec lettre-suffixe
if (!targetVersion) {
    targetVersion = await getNextVersion(isNewFeature);
} else {
    // Si l'utilisateur a passé une version manuelle sans lettre, on applique la règle (toujours une lettre)
    targetVersion = normalizeOtaVersion(targetVersion);
}

releaseNotes = releaseNotes || `Mise à jour OTA v${targetVersion} (${new Date().toLocaleDateString('fr-FR')})`;

console.log('\n========================================');
console.log('[OTA] NewKet - Publication Version ' + targetVersion);
console.log('========================================\n');

// Mettre à jour package.json avec la nouvelle version
pkg.version = targetVersion;
writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8');
console.log('[OK] package.json mis a jour -> ' + targetVersion);

// 3. Build Frontend avec Vite
console.log('\n[1/3] Compilation du frontend (Vite)...');
try {
    execSync('npm run build', { cwd: frontendDir, stdio: 'inherit' });
    console.log('[OK] Build termine dans frontend/dist');
} catch (e) {
    console.error(`[ERREUR] Echec du build Vite :`, e.message);
    process.exit(1);
}

// 4. Compression du dossier dist en zip standard (compatible iOS/Android SSZipArchive)
const zipName = `bundle-v${targetVersion}.zip`;
const zipPath = resolve(frontendDir, zipName);

console.log('\n[2/3] Creation de l archive standard ' + zipName + '...');
// Fichiers exclus du bundle OTA (scripts non-web, sourcemaps, images cloud-only ou inutilisées)
const OTA_IGNORE_PATTERNS = [
    '**/*.map',
    '**/*.ps1',
    '**/*.py',
    // Images servies uniquement depuis Cloudinary CDN
    'Images/hero-bf-definition.webp',
    'Images/marketplace-hero.jpg',
    'Images/hero-black-friday.png',
    // Assets lourds non référencés dans le code (conservés dans le dépôt)
    'Images/iPhone-14-PRO-MAX-newket.vercel.app.png',
    'Images/flacon.png',
    'Images/Logo_Header_Officiel_non_PNG.png',
    'Images/Logo NewKet Txt Typographie de Header non format  PNG.png',
    'Images/banniere-shopping2.png',
    'Images/nk_bag_logo_2_1784504914289.jpg',
    'Images/mobile-iPhone_17_Pro_Max.png',
    'Images/LogoOffIGuess.jpg',
    'Images/nk_bag_logo_1_1784504897769.jpg',
    'Images/Apple-WWDC25-Liquid-Glass-Apple-Music-dynamic-tab-bars-250609.jpg.large_2x.jpg',
    'Images/LogoNKpngVertRose.png',
    'Images/LogoNKPNGVert.png',
    'Images/LogoOfficiel_Favicon_Icone.png',
    'Images/nouveau-logo.png',
    'Images/READY2FLY SERVICES LOGO PNG.png',
    'Images/besedo-top-online-marketplaces-2022-jpg-webp.webp',
];

async function createZip() {
    return new Promise((res, rej) => {
        if (existsSync(zipPath)) unlinkSync(zipPath);
        const output = createWriteStream(zipPath);
        const archive = new ZipArchive({ zlib: { level: 9 } });

        output.on('close', () => {
            console.log(`[OK] Archive creee avec succes (${(archive.pointer() / 1024 / 1024).toFixed(2)} MB)`);
            res();
        });

        output.on('error', (err) => rej(err));
        archive.on('error', (err) => rej(err));
        archive.pipe(output);
        archive.glob('**/*', {
            cwd: resolve(frontendDir, 'dist'),
            dot: false,
            ignore: OTA_IGNORE_PATTERNS,
        });
        archive.finalize();
    });
}

try {
    await createZip();
} catch (e) {
    console.error(`[ERREUR] Echec de la compression :`, e.message);
    process.exit(1);
}

// 5. Upload sur Supabase Storage
async function uploadAndPublish() {
    console.log('\n[3/3] Upload vers Supabase Storage (bucket app-releases)...');
    const fileBuffer = readFileSync(zipPath);
    const checksum = createHash('sha256').update(fileBuffer).digest('hex');
    console.log(`[OK] Checksum SHA-256 calcule : ${checksum}`);

    let uploadError = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
        console.log(`[Upload] Tentative ${attempt}/3 vers Supabase Storage...`);
        const { error } = await supabase.storage
            .from('app-releases')
            .upload(zipName, fileBuffer, {
                contentType: 'application/zip',
                upsert: true
            });
        if (!error) {
            uploadError = null;
            break;
        }
        uploadError = error;
        console.warn(`[Upload] Tentative ${attempt} échouée :`, error.message);
        if (attempt < 3) await new Promise(r => setTimeout(r, 2000));
    }

    if (uploadError) {
        console.error(`[ERREUR] Echec de l'upload vers Supabase Storage :`, uploadError.message);
        try { unlinkSync(zipPath); } catch (_) {}
        process.exit(1);
    }

    const bundleUrl = `${SUPABASE_URL}/storage/v1/object/public/app-releases/${zipName}`;
    console.log('[OK] Upload reussi : ' + bundleUrl);

    // 6. Enregistrement dans la table app_versions
    console.log('\n[OK] Enregistrement dans la table app_versions...');
    const { error: dbError } = await supabase
        .from('app_versions')
        .upsert({
            version: targetVersion,
            bundle_url: bundleUrl,
            checksum: checksum,
            channel: 'production',
            is_active: true,
            min_native_version: '1.0.0',
            release_notes: releaseNotes,
            created_at: new Date().toISOString()
        }, { onConflict: 'version' });

    if (dbError) {
        console.error(`[ERREUR] Erreur enregistrement table app_versions :`, dbError.message);
        try { unlinkSync(zipPath); } catch (_) {}
        process.exit(1);
    }

    // 7. Nettoyage du zip local
    try { unlinkSync(zipPath); } catch (_) {}

    // 8. Rotation automatique : conserver uniquement les 3 dernières versions (Storage + DB)
    try {
        console.log('\n[Rotation] Nettoyage automatique des anciennes versions (garde les 3 plus récentes)...');
        const { data: storageFiles } = await supabase.storage.from('app-releases').list('', {
            limit: 200,
            sortBy: { column: 'created_at', order: 'desc' }
        });

        if (storageFiles && storageFiles.length > 3) {
            const oldFiles = storageFiles.slice(3).map(f => f.name);
            const { error: removeErr } = await supabase.storage.from('app-releases').remove(oldFiles);
            if (!removeErr) {
                console.log(`[OK] ${oldFiles.length} ancienne(s) version(s) supprimée(s) du Storage.`);
            }

            const { data: recentVersions } = await supabase
                .from('app_versions')
                .select('version')
                .order('created_at', { ascending: false })
                .limit(3);

            if (recentVersions && recentVersions.length >= 3) {
                const keepVersions = recentVersions.map(v => v.version);
                await supabase
                    .from('app_versions')
                    .delete()
                    .not('version', 'in', `("${keepVersions.join('","')}")`);
                console.log(`[OK] Table app_versions synchronisée (3 versions max).`);
            }
        } else {
            console.log(`[OK] Storage déjà propre (<= 3 versions).`);
        }
    } catch (cleanupErr) {
        console.warn(`[AVERTISSEMENT] Erreur non-bloquante lors de la rotation :`, cleanupErr.message);
    }

    console.log('\n========================================\n[SUCCES] PUBLICATION OTA REUSSIE !\n========================================');
    console.log(`----------------------------------------`);
    console.log(`- Version       : ${targetVersion}`);
    console.log(`- Canal         : production`);
    console.log(`- Notes         : ${releaseNotes}`);
    console.log(`- URL Bundle    : ${bundleUrl}`);
    console.log(`----------------------------------------`);
    console.log(`📱 Tous les appareils mobiles (iOS & Android) vont récupérer`);
    console.log(`   cette version automatiquement au prochain mouvement.\n`);
}

uploadAndPublish();
