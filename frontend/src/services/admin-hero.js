import HeroContentManager from './hero-content-manager.js';
import { buildResponsiveImageSrcSet, getOptimizedImageUrl } from './ui-helpers.js';

function $(id) { return document.getElementById(id); }

function showSaved() {
    const el = $('heroSaveStatus');
    if (!el) return;
    el.classList.remove('hidden');
    clearTimeout(window.__heroSaveStatusTimer);
    window.__heroSaveStatusTimer = setTimeout(() => el.classList.add('hidden'), 3000);
}

function escapeAttr(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function formatOverlayLabel(val) {
    const pct = Math.round(Math.min(0.85, Math.max(0, Number(val) || 0)) * 100);
    return pct === 0 ? '0% (sans voile)' : `${pct}%`;
}

function makePreviewOverlayStyle(val) {
    const overlay = Math.min(0.85, Math.max(0, Number(val) || 0));
    if (overlay <= 0) return 'display:none;';
    const edgeOverlay = Math.min(0.92, overlay + 0.35 * Math.min(1, overlay / 0.3));
    const midOverlay = overlay * 0.7;
    const tailOverlay = Math.min(0.65, overlay * 0.65);
    return `background: linear-gradient(95deg, rgba(0,0,0,${edgeOverlay.toFixed(3)}) 0%, rgba(0,0,0,${midOverlay.toFixed(3)}) 58%, rgba(0,0,0,${tailOverlay.toFixed(3)}) 100%);`;
}

const MAX_HERO_VIDEO_BYTES = 50 * 1024 * 1024; // 50 MB max (direct Cloudinary upload)
const MAX_HERO_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB max (direct Cloudinary upload)
const CLOUDINARY_VIDEO_TRANSFORM = 'q_auto:good,w_1280,c_limit';
const CLOUDINARY_IMAGE_TRANSFORM = 'f_auto,q_auto,c_limit,w_1600';

function optimizeCloudinaryHeroUrl(url, resourceType) {
    const raw = String(url || '').trim();
    if (!raw || !raw.includes('res.cloudinary.com/')) return raw;
    const marker = resourceType === 'video' ? '/video/upload/' : '/image/upload/';
    const transform = resourceType === 'video' ? CLOUDINARY_VIDEO_TRANSFORM : CLOUDINARY_IMAGE_TRANSFORM;
    const idx = raw.indexOf(marker);
    if (idx === -1) return raw;
    const afterUpload = raw.slice(idx + marker.length);
    if (afterUpload.startsWith(`${transform}/`)) return raw;
    return `${raw.slice(0, idx + marker.length)}${transform}/${afterUpload}`;
}

async function getAdminAuthToken() {
    let token = window.getStoredSupabaseSession?.()?.access_token || null;
    if (!token && window.supabaseClient?.auth?.getSession) {
        const { data } = await window.supabaseClient.auth.getSession();
        token = data?.session?.access_token || null;
    }
    if (!token && window.SupabaseAdapter?.supabase?.auth?.getSession) {
        const { data } = await window.SupabaseAdapter.supabase.auth.getSession();
        token = data?.session?.access_token || null;
    }
    return token;
}

async function requestHeroCloudinarySignature(resourceType) {
    const apiBase = typeof window.getApiBaseUrl === 'function' ? window.getApiBaseUrl() : '/api';
    const endpoint = `${apiBase.replace(/\/$/, '')}/admin/hero/cloudinary-signature`;
    const token = await getAdminAuthToken();
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;

    const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({ resourceType }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        throw new Error(data?.error || `Erreur signature Cloudinary (HTTP ${res.status}).`);
    }
    if (!data?.cloudName || !data?.apiKey || !data?.signature || !data?.timestamp) {
        throw new Error('Réponse de signature Cloudinary incomplète.');
    }
    return data;
}

async function uploadHeroMediaToCloudinary(file, { resourceType = 'image', onProgress } = {}) {
    const type = resourceType === 'video' ? 'video' : 'image';
    const sig = await requestHeroCloudinarySignature(type);
    const uploadUrl = sig.uploadUrl || `https://api.cloudinary.com/v1_1/${encodeURIComponent(sig.cloudName)}/${type}/upload`;

    const formData = new FormData();
    formData.append('file', file);
    formData.append('api_key', sig.apiKey);
    formData.append('timestamp', String(sig.timestamp));
    formData.append('signature', sig.signature);
    if (sig.folder) formData.append('folder', sig.folder);

    const payload = await new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', uploadUrl, true);
        xhr.upload.addEventListener('progress', (event) => {
            if (!event.lengthComputable || typeof onProgress !== 'function') return;
            const pct = Math.min(100, Math.max(0, Math.round((event.loaded / event.total) * 100)));
            onProgress(pct);
        });
        xhr.addEventListener('load', () => {
            let parsed = {};
            try {
                parsed = JSON.parse(xhr.responseText || '{}');
            } catch (_) {
                parsed = {};
            }
            if (xhr.status >= 200 && xhr.status < 300) {
                resolve(parsed);
            } else {
                reject(new Error(parsed?.error?.message || `Échec upload Cloudinary (HTTP ${xhr.status}).`));
            }
        });
        xhr.addEventListener('error', () => {
            reject(new Error("Erreur réseau lors de l'upload vers Cloudinary."));
        });
        xhr.addEventListener('abort', () => {
            reject(new Error('Upload Cloudinary annulé.'));
        });
        xhr.send(formData);
    });

    const rawUrl = payload?.secure_url || payload?.url || '';
    if (!rawUrl) {
        throw new Error('Cloudinary n’a retourné aucune URL.');
    }
    return optimizeCloudinaryHeroUrl(rawUrl, type);
}

function makeSlideRow(slide, index, total) {
    const mediaType = slide.mediaType === 'video' ? 'video' : 'image';
    const mediaUrl = slide.mediaUrl || slide.imageUrl || '';
    const posterUrl = slide.posterUrl || (mediaType === 'image' ? mediaUrl : '');
    const previewSource = mediaType === 'video' ? posterUrl : mediaUrl;
    const img = previewSource ? getOptimizedImageUrl(previewSource) : '';
    const imgSrcSet = previewSource ? buildResponsiveImageSrcSet(previewSource, [120, 180, 240], { quality: 75 }) : '';
    const hasExplicitOverlay = slide.overlay !== '' && slide.overlay != null && Number.isFinite(Number(slide.overlay));
    const overlay = hasExplicitOverlay ? Math.min(0.85, Math.max(0, Number(slide.overlay))) : 0.45;
    const active = slide.active !== false;
    const durationVal = slide.durationSeconds != null && slide.durationSeconds !== '' ? slide.durationSeconds : '';
    const slideLink = slide.slideLink || '';
    const slideLinkNewTab = Boolean(slide.slideLinkNewTab);
    const primary = slide.primaryCta || {};
    const secondary = slide.secondaryCta || {};

    const disabledUp = index === 0 ? 'disabled opacity-40 cursor-not-allowed' : '';
    const disabledDown = index === total - 1 ? 'disabled opacity-40 cursor-not-allowed' : '';

    return `
        <div class="p-5 sm:p-6 rounded-3xl bg-white border ${active ? 'border-gray-100' : 'border-dashed border-gray-300 opacity-75'} shadow-sm space-y-5" data-slide-index="${index}">
            <div class="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-gray-100">
                <div class="flex items-center gap-3">
                    <span class="px-3 py-1 rounded-full bg-slate-900 text-white text-[10px] font-black uppercase tracking-widest">Slide ${index + 1}</span>
                    <label class="inline-flex items-center gap-2 text-xs font-bold text-gray-700 cursor-pointer select-none">
                        <input data-field="active" type="checkbox" ${active ? 'checked' : ''} class="w-4 h-4 accent-slate-900 rounded">
                        Active
                    </label>
                </div>
                <div class="flex items-center gap-2">
                    <button type="button" data-action="up" ${disabledUp}
                        class="px-3 py-1.5 rounded-xl bg-white border border-gray-200 text-gray-800 font-black hover:bg-gray-50 transition-all text-xs" title="Monter">
                        ↑
                    </button>
                    <button type="button" data-action="down" ${disabledDown}
                        class="px-3 py-1.5 rounded-xl bg-white border border-gray-200 text-gray-800 font-black hover:bg-gray-50 transition-all text-xs" title="Descendre">
                        ↓
                    </button>
                    <button type="button" data-action="delete"
                        class="px-3 py-1.5 rounded-xl bg-rose-50 border border-rose-100 text-rose-700 font-black hover:bg-rose-100 transition-all text-xs">
                        Supprimer
                    </button>
                </div>
            </div>

            <div class="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <!-- Media preview + type/url/poster/overlay -->
                <div class="lg:col-span-5 space-y-3">
                    <div class="flex items-start gap-3">
                        <div class="w-24 h-16 rounded-2xl overflow-hidden bg-slate-900 border border-gray-200 flex-shrink-0 flex items-center justify-center relative">
                            ${img
                                ? `<img data-role="preview-img" src="${escapeAttr(img)}"${imgSrcSet ? ` srcset="${escapeAttr(imgSrcSet)}" sizes="96px"` : ''} alt="" class="w-full h-full object-cover" referrerpolicy="no-referrer" crossorigin="anonymous">`
                                : (mediaType === 'video' && mediaUrl
                                    ? `<video data-role="preview-video" src="${escapeAttr(mediaUrl)}" muted playsinline preload="metadata" class="w-full h-full object-cover"></video>`
                                    : `<img data-role="preview-img" src="" alt="" class="hidden w-full h-full object-cover" referrerpolicy="no-referrer" crossorigin="anonymous">
                                       <span data-role="preview-placeholder" class="text-[10px] font-bold text-gray-400 uppercase">${mediaType === 'video' ? 'Vidéo' : 'Image'}</span>`)
                            }
                            <div data-role="preview-overlay" class="absolute inset-0 pointer-events-none" style="${escapeAttr(makePreviewOverlayStyle(overlay))}"></div>
                        </div>
                        <div class="flex-1 grid grid-cols-2 gap-2">
                            <div class="space-y-1">
                                <label class="text-[10px] font-black uppercase tracking-widest text-gray-400">Média</label>
                                <select data-field="mediaType" class="w-full px-3 py-2.5 rounded-xl bg-gray-50 border-none outline-none focus:ring-2 focus:ring-black font-bold text-xs">
                                    <option value="image"${mediaType === 'image' ? ' selected' : ''}>Image</option>
                                    <option value="video"${mediaType === 'video' ? ' selected' : ''}>Vidéo (URL / Upload)</option>
                                </select>
                            </div>
                            <div class="space-y-1">
                                <label class="text-[10px] font-black uppercase tracking-widest text-gray-400">Durée (s)</label>
                                <input data-field="durationSeconds" type="number" min="2" max="31536000" step="1"
                                    class="w-full px-3 py-2.5 rounded-xl bg-gray-50 border-none outline-none focus:ring-2 focus:ring-black font-bold text-xs"
                                    placeholder="Défaut" value="${escapeAttr(durationVal)}">
                            </div>
                        </div>
                    </div>

                    <div class="space-y-1">
                        <label class="text-[10px] font-black uppercase tracking-widest text-gray-400">
                            ${mediaType === 'video' ? 'URL Vidéo (MP4 / WebM)' : 'URL Image (Cloudinary ou URL directe)'}
                        </label>
                        <input data-field="mediaUrl" type="text"
                            class="w-full px-4 py-2.5 rounded-xl bg-gray-50 border-none outline-none focus:ring-2 focus:ring-black transition-all font-mono text-xs"
                            placeholder="${mediaType === 'video' ? 'https://.../clip.mp4 ou upload ci-dessous' : 'https://... ou upload ci-dessous'}"
                            value="${escapeAttr(mediaUrl)}">
                    </div>

                    <div data-role="video-upload-group" class="space-y-1${mediaType === 'video' ? '' : ' hidden'}">
                        <label class="text-[10px] font-black uppercase tracking-widest text-gray-400">Uploader Vidéo vers Cloudinary (MP4 / WebM, max 50 Mo)</label>
                        <input data-field="uploadVideo" type="file" accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,.m4v,.ogg"
                            class="w-full px-3 py-2 rounded-xl bg-gray-50 border-none outline-none font-bold text-[11px]">
                        <p data-role="video-upload-status" class="hidden text-[11px] font-bold text-slate-600"></p>
                    </div>

                    <div data-role="poster-group" class="space-y-1${mediaType === 'video' ? '' : ' hidden'}">
                        <label class="text-[10px] font-black uppercase tracking-widest text-gray-400">URL Image Poster (affichée avant lecture / mode éco)</label>
                        <input data-field="posterUrl" type="text"
                            class="w-full px-4 py-2.5 rounded-xl bg-gray-50 border-none outline-none focus:ring-2 focus:ring-black transition-all font-mono text-xs"
                            placeholder="https://.../poster.jpg"
                            value="${escapeAttr(posterUrl)}">
                    </div>

                    <div class="space-y-1">
                        <label class="text-[10px] font-black uppercase tracking-widest text-gray-400">
                            ${mediaType === 'video' ? 'Uploader Poster vers Cloudinary (image, max 10 Mo)' : 'Uploader Image vers Cloudinary (max 10 Mo)'}
                        </label>
                        <input data-field="upload" type="file" accept="image/png,image/jpeg,image/webp"
                            class="w-full px-3 py-2 rounded-xl bg-gray-50 border-none outline-none font-bold text-[11px]">
                        <p data-role="image-upload-status" class="hidden text-[11px] font-bold text-slate-600"></p>
                    </div>

                    <div class="p-3 rounded-2xl bg-gray-50/80 border border-gray-100 space-y-2">
                        <div class="flex items-center justify-between gap-2">
                            <label class="text-[10px] font-black uppercase tracking-widest text-gray-500">Voile sombre (overlay)</label>
                            <span data-role="overlay-value" class="text-[11px] font-black text-slate-900">${escapeAttr(formatOverlayLabel(overlay))}</span>
                        </div>
                        <input data-field="overlay" type="range" step="0.05" min="0" max="0.85"
                            class="w-full accent-slate-900 cursor-pointer"
                            value="${escapeAttr(overlay)}">
                        <p class="text-[10px] text-gray-400 font-medium">Mets à <strong>0%</strong> pour afficher l'affiche ou la vidéo sans aucun assombrissement.</p>
                    </div>
                </div>

                <!-- Slide Link + Optional Content & Buttons -->
                <div class="lg:col-span-7 space-y-3">
                    <div class="p-3.5 rounded-2xl bg-gray-50/80 border border-gray-100 space-y-2">
                        <label class="text-[10px] font-black uppercase tracking-widest text-gray-600">Lien au clic sur toute la slide (optionnel — pub / affiche payante)</label>
                        <input data-field="slideLink" type="text"
                            class="w-full px-4 py-2.5 rounded-xl bg-white border border-gray-200 outline-none focus:ring-2 focus:ring-black transition-all font-mono text-xs"
                            placeholder="/shop/nom-boutique, /catalog ou https://..."
                            value="${escapeAttr(slideLink)}">
                        <label class="inline-flex items-center gap-2 text-[11px] font-bold text-gray-500 cursor-pointer select-none">
                            <input data-field="slideLinkNewTab" type="checkbox" ${slideLinkNewTab ? 'checked' : ''} class="w-3.5 h-3.5 accent-slate-900 rounded">
                            Ouvrir dans un nouvel onglet (utile pour un lien externe)
                        </label>
                    </div>

                    <p class="text-[10px] font-bold text-gray-400 uppercase tracking-widest pt-1">Textes et boutons (tous optionnels — laisse vide pour afficher uniquement le média)</p>

                    <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div class="space-y-1">
                            <label class="text-[10px] font-black uppercase tracking-widest text-gray-400">Badge</label>
                            <input data-field="badge" type="text"
                                class="w-full px-4 py-2.5 rounded-xl bg-gray-50 border-none outline-none focus:ring-2 focus:ring-black font-bold text-xs"
                                placeholder="Optionnel" value="${escapeAttr(slide.badge || '')}">
                        </div>
                        <div class="sm:col-span-2 space-y-1">
                            <label class="text-[10px] font-black uppercase tracking-widest text-gray-400">Titre de la slide</label>
                            <input data-field="title" type="text"
                                class="w-full px-4 py-2.5 rounded-xl bg-gray-50 border-none outline-none focus:ring-2 focus:ring-black font-bold text-xs"
                                placeholder="Optionnel" value="${escapeAttr(slide.title || '')}">
                        </div>
                    </div>

                    <div class="space-y-1">
                        <label class="text-[10px] font-black uppercase tracking-widest text-gray-400">Sous-titre / accroche courte</label>
                        <input data-field="subtitle" type="text"
                            class="w-full px-4 py-2.5 rounded-xl bg-gray-50 border-none outline-none focus:ring-2 focus:ring-black font-medium text-xs"
                            placeholder="Optionnel (1 à 2 lignes courtes)" value="${escapeAttr(slide.subtitle || '')}">
                    </div>

                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                        <div class="space-y-1">
                            <label class="text-[10px] font-black uppercase tracking-widest text-gray-400">Bouton principal (Label)</label>
                            <input data-field="primaryCtaLabel" type="text"
                                class="w-full px-4 py-2.5 rounded-xl bg-gray-50 border-none outline-none focus:ring-2 focus:ring-black font-bold text-xs"
                                placeholder="Optionnel (ex: Voir)" value="${escapeAttr(primary.label || '')}">
                        </div>
                        <div class="space-y-1">
                            <label class="text-[10px] font-black uppercase tracking-widest text-gray-400">Bouton principal (Lien)</label>
                            <input data-field="primaryCtaHref" type="text"
                                class="w-full px-4 py-2.5 rounded-xl bg-gray-50 border-none outline-none focus:ring-2 focus:ring-black font-mono text-xs"
                                placeholder="/catalog" value="${escapeAttr(primary.href || '')}">
                        </div>
                    </div>

                    <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div class="space-y-1">
                            <label class="text-[10px] font-black uppercase tracking-widest text-gray-400">Lien 2 (Préfixe)</label>
                            <input data-field="secondaryCtaPrefix" type="text"
                                class="w-full px-4 py-2.5 rounded-xl bg-gray-50 border-none outline-none focus:ring-2 focus:ring-black font-medium text-xs"
                                placeholder="Optionnel" value="${escapeAttr(secondary.prefix || '')}">
                        </div>
                        <div class="space-y-1">
                            <label class="text-[10px] font-black uppercase tracking-widest text-gray-400">Lien 2 (Label)</label>
                            <input data-field="secondaryCtaLabel" type="text"
                                class="w-full px-4 py-2.5 rounded-xl bg-gray-50 border-none outline-none focus:ring-2 focus:ring-black font-bold text-xs"
                                placeholder="Optionnel" value="${escapeAttr(secondary.label || '')}">
                        </div>
                        <div class="space-y-1">
                            <label class="text-[10px] font-black uppercase tracking-widest text-gray-400">Lien 2 (URL)</label>
                            <input data-field="secondaryCtaHref" type="text"
                                class="w-full px-4 py-2.5 rounded-xl bg-gray-50 border-none outline-none focus:ring-2 focus:ring-black font-mono text-xs"
                                placeholder="/publish" value="${escapeAttr(secondary.href || '')}">
                        </div>
                    </div>

                    <label class="inline-flex items-center gap-2 text-[11px] font-bold text-gray-500 cursor-pointer select-none">
                        <input data-field="secondarySupplierOnly" type="checkbox" ${secondary.supplierOnly ? 'checked' : ''} class="w-3.5 h-3.5 accent-slate-900 rounded">
                        Afficher le lien 2 uniquement pour les vendeurs (<code>.supplier-only</code>)
                    </label>
                </div>
            </div>
        </div>
    `;
}

function readFormIntoConfig(currentConfig, slides) {
    const slideIntervalSecondsRaw = Number($('heroSlideIntervalSecondsInput')?.value);
    const slideIntervalSeconds = Number.isFinite(slideIntervalSecondsRaw)
        ? Math.min(31536000, Math.max(2, slideIntervalSecondsRaw))
        : 3;

    const content = {
        titleLine1: ($('heroTitleLine1Input')?.value || '').trim(),
        titleLine2: ($('heroTitleLine2Input')?.value || '').trim(),
        description: ($('heroDescriptionInput')?.value || '').trim(),
        primaryCta: {
            label: ($('heroPrimaryCtaLabel')?.value || '').trim(),
            href: ($('heroPrimaryCtaHref')?.value || '').trim()
        },
        secondaryCta: {
            prefix: ($('heroSecondaryCtaPrefixInput')?.value || '').trim(),
            label: ($('heroSecondaryCtaLabel')?.value || '').trim(),
            href: ($('heroSecondaryCtaHref')?.value || '').trim()
        },
        promo: {
            headline: ($('heroPromoHeadlineInput')?.value || '').trim(),
            caption: ($('heroPromoCaptionInput')?.value || '').trim(),
            code: ($('heroPromoCodeInput')?.value || '').trim()
        },
        slideIntervalSeconds
    };

    return {
        id: currentConfig?.id || 'homepage-hero',
        slides,
        content
    };
}

function getSlidesFromDom() {
    const container = $('heroSlidesList');
    if (!container) return [];
    const rows = Array.from(container.querySelectorAll('[data-slide-index]'));
    return rows.map(row => {
        const mediaType = row.querySelector('[data-field="mediaType"]')?.value === 'video' ? 'video' : 'image';
        const mediaUrl = row.querySelector('[data-field="mediaUrl"]')?.value?.trim() || '';
        const posterUrl = row.querySelector('[data-field="posterUrl"]')?.value?.trim() || '';
        const overlayInput = row.querySelector('[data-field="overlay"]');
        const overlayRaw = overlayInput && overlayInput.value !== '' ? Number(overlayInput.value) : 0;
        const durationRaw = row.querySelector('[data-field="durationSeconds"]')?.value?.trim() || '';
        const durationNum = durationRaw === '' ? null : Number(durationRaw);
        const durationSeconds = durationNum != null && Number.isFinite(durationNum) && durationNum >= 2
            ? Math.min(31536000, durationNum)
            : null;

        return {
            active: Boolean(row.querySelector('[data-field="active"]')?.checked),
            mediaType,
            mediaUrl,
            imageUrl: mediaType === 'image' ? mediaUrl : posterUrl,
            posterUrl: mediaType === 'video' ? posterUrl : mediaUrl,
            overlay: Number.isFinite(overlayRaw) ? Math.min(0.85, Math.max(0, overlayRaw)) : 0,
            slideLink: row.querySelector('[data-field="slideLink"]')?.value?.trim() || '',
            slideLinkNewTab: Boolean(row.querySelector('[data-field="slideLinkNewTab"]')?.checked),
            badge: row.querySelector('[data-field="badge"]')?.value?.trim() || '',
            title: row.querySelector('[data-field="title"]')?.value?.trim() || '',
            subtitle: row.querySelector('[data-field="subtitle"]')?.value?.trim() || '',
            primaryCta: {
                label: row.querySelector('[data-field="primaryCtaLabel"]')?.value?.trim() || '',
                href: row.querySelector('[data-field="primaryCtaHref"]')?.value?.trim() || ''
            },
            secondaryCta: {
                prefix: row.querySelector('[data-field="secondaryCtaPrefix"]')?.value?.trim() || '',
                label: row.querySelector('[data-field="secondaryCtaLabel"]')?.value?.trim() || '',
                href: row.querySelector('[data-field="secondaryCtaHref"]')?.value?.trim() || '',
                supplierOnly: Boolean(row.querySelector('[data-field="secondarySupplierOnly"]')?.checked)
            },
            durationSeconds
        };
    });
}

async function render(config) {
    if ($('heroTitleLine1Input')) $('heroTitleLine1Input').value = config?.content?.titleLine1 || '';
    if ($('heroTitleLine2Input')) $('heroTitleLine2Input').value = config?.content?.titleLine2 || '';
    if ($('heroDescriptionInput')) $('heroDescriptionInput').value = config?.content?.description || '';
    if ($('heroPrimaryCtaLabel')) $('heroPrimaryCtaLabel').value = config?.content?.primaryCta?.label || '';
    if ($('heroPrimaryCtaHref')) $('heroPrimaryCtaHref').value = config?.content?.primaryCta?.href || '';
    if ($('heroSecondaryCtaPrefixInput')) $('heroSecondaryCtaPrefixInput').value = config?.content?.secondaryCta?.prefix || '';
    if ($('heroSecondaryCtaLabel')) $('heroSecondaryCtaLabel').value = config?.content?.secondaryCta?.label || '';
    if ($('heroSecondaryCtaHref')) $('heroSecondaryCtaHref').value = config?.content?.secondaryCta?.href || '';
    if ($('heroPromoHeadlineInput')) $('heroPromoHeadlineInput').value = config?.content?.promo?.headline || '';
    if ($('heroPromoCaptionInput')) $('heroPromoCaptionInput').value = config?.content?.promo?.caption || '';
    if ($('heroPromoCodeInput')) $('heroPromoCodeInput').value = config?.content?.promo?.code || '';
    if ($('heroSlideIntervalSecondsInput')) $('heroSlideIntervalSecondsInput').value = config?.content?.slideIntervalSeconds || 3;

    const slides = Array.isArray(config?.slides) ? config.slides : [];
    const list = $('heroSlidesList');
    if (list) {
        list.innerHTML = slides.length > 0
            ? slides.map((s, i) => makeSlideRow(s, i, slides.length)).join('')
            : `<div class="p-8 rounded-3xl border border-dashed border-gray-200 text-center text-sm text-gray-500 font-medium">Aucune slide configurée. Clique sur « + Ajouter une slide » pour commencer.</div>`;
    }
}

function updateRowPreview(row, url) {
    const imgEl = row.querySelector('[data-role="preview-img"]');
    const placeholder = row.querySelector('[data-role="preview-placeholder"]');
    if (!imgEl) return;
    if (url) {
        imgEl.src = getOptimizedImageUrl(url, { width: 180, quality: 75 });
        imgEl.srcset = buildResponsiveImageSrcSet(url, [120, 180, 240], { quality: 75 });
        imgEl.sizes = '96px';
        imgEl.classList.remove('hidden');
        if (placeholder) placeholder.classList.add('hidden');
    } else {
        imgEl.removeAttribute('src');
        imgEl.removeAttribute('srcset');
        imgEl.classList.add('hidden');
        if (placeholder) placeholder.classList.remove('hidden');
    }
}

function bindSlideEvents() {
    const list = $('heroSlidesList');
    if (!list) return;

    list.addEventListener('click', (e) => {
        const btn = e.target?.closest?.('button[data-action]');
        if (!btn) return;
        const row = btn.closest('[data-slide-index]');
        if (!row) return;
        const idx = Number(row.dataset.slideIndex);
        if (!Number.isFinite(idx)) return;

        const slides = getSlidesFromDom();
        const action = btn.dataset.action;
        if (action === 'delete') {
            slides.splice(idx, 1);
        } else if (action === 'up' && idx > 0) {
            const tmp = slides[idx - 1];
            slides[idx - 1] = slides[idx];
            slides[idx] = tmp;
        } else if (action === 'down' && idx < slides.length - 1) {
            const tmp = slides[idx + 1];
            slides[idx + 1] = slides[idx];
            slides[idx] = tmp;
        } else {
            return;
        }

        render(readFormIntoConfig(HeroContentManager.getConfig(), slides));
    });

    list.addEventListener('input', (e) => {
        const target = e.target;
        if (target?.getAttribute?.('data-field') !== 'overlay') return;
        const row = target.closest('[data-slide-index]');
        if (!row) return;
        const val = Math.min(0.85, Math.max(0, Number(target.value) || 0));
        const label = row.querySelector('[data-role="overlay-value"]');
        if (label) label.textContent = formatOverlayLabel(val);
        const previewOverlay = row.querySelector('[data-role="preview-overlay"]');
        if (previewOverlay) previewOverlay.setAttribute('style', makePreviewOverlayStyle(val));
    });

    list.addEventListener('change', async (e) => {
        const target = e.target;
        const row = target?.closest?.('[data-slide-index]');
        if (!row) return;

        const field = target.getAttribute('data-field');
        if (field === 'mediaType' || field === 'active') {
            const slides = getSlidesFromDom();
            render(readFormIntoConfig(HeroContentManager.getConfig(), slides));
            return;
        }

        if (field === 'mediaUrl' || field === 'posterUrl') {
            const mediaType = row.querySelector('[data-field="mediaType"]')?.value || 'image';
            if ((mediaType === 'image' && field === 'mediaUrl') || (mediaType === 'video' && field === 'posterUrl')) {
                updateRowPreview(row, target.value.trim());
            } else if (mediaType === 'video' && field === 'mediaUrl' && !row.querySelector('[data-field="posterUrl"]')?.value?.trim()) {
                const slides = getSlidesFromDom();
                render(readFormIntoConfig(HeroContentManager.getConfig(), slides));
            }
            return;
        }

        if (field === 'uploadVideo') {
            const file = target.files && target.files[0];
            if (!file) return;

            const statusEl = row.querySelector('[data-role="video-upload-status"]');
            const setStatus = (text, toneClass) => {
                if (!statusEl) return;
                statusEl.textContent = text;
                statusEl.className = `text-[11px] font-bold ${toneClass}`;
            };

            if (file.size > MAX_HERO_VIDEO_BYTES) {
                setStatus('Vidéo trop lourde (max 50 Mo). Compresse-la en MP4 (720p) pour mobile.', 'text-rose-600');
                target.value = '';
                return;
            }

            setStatus('Upload Cloudinary : 0%...', 'text-slate-600');
            target.disabled = true;
            try {
                const publicUrl = await uploadHeroMediaToCloudinary(file, {
                    resourceType: 'video',
                    onProgress: (pct) => setStatus(`Upload Cloudinary : ${pct}%...`, 'text-slate-600'),
                });

                const urlInput = row.querySelector('[data-field="mediaUrl"]');
                if (urlInput) urlInput.value = publicUrl;
                setStatus('Vidéo importée sur Cloudinary ! Pense à cliquer sur « Enregistrer ».', 'text-emerald-600');
                if (!row.querySelector('[data-field="posterUrl"]')?.value?.trim()) {
                    const thumbBox = row.querySelector('[data-role="preview-overlay"]')?.parentElement;
                    if (thumbBox) {
                        const existingImg = thumbBox.querySelector('[data-role="preview-img"]');
                        const placeholder = thumbBox.querySelector('[data-role="preview-placeholder"]');
                        let videoEl = thumbBox.querySelector('[data-role="preview-video"]');
                        if (existingImg) existingImg.classList.add('hidden');
                        if (placeholder) placeholder.classList.add('hidden');
                        if (!videoEl) {
                            videoEl = document.createElement('video');
                            videoEl.setAttribute('data-role', 'preview-video');
                            videoEl.muted = true;
                            videoEl.playsInline = true;
                            videoEl.preload = 'metadata';
                            videoEl.className = 'w-full h-full object-cover';
                            thumbBox.insertBefore(videoEl, thumbBox.firstChild);
                        }
                        videoEl.src = publicUrl;
                    }
                }
            } catch (err) {
                setStatus(err?.message || "Erreur lors de l'upload vidéo vers Cloudinary.", 'text-rose-600');
                target.value = '';
            } finally {
                target.disabled = false;
            }
            return;
        }

        if (field !== 'upload') return;

        const file = target.files && target.files[0];
        if (!file) return;

        const imgStatusEl = row.querySelector('[data-role="image-upload-status"]');
        const setImgStatus = (text, toneClass) => {
            if (!imgStatusEl) return;
            imgStatusEl.textContent = text;
            imgStatusEl.className = `text-[11px] font-bold ${toneClass}`;
        };

        if (file.size > MAX_HERO_IMAGE_BYTES) {
            setImgStatus('Image trop lourde (max 10 Mo).', 'text-rose-600');
            target.value = '';
            return;
        }

        const mediaType = row.querySelector('[data-field="mediaType"]')?.value || 'image';
        setImgStatus('Upload Cloudinary : 0%...', 'text-slate-600');
        target.disabled = true;
        try {
            const publicUrl = await uploadHeroMediaToCloudinary(file, {
                resourceType: 'image',
                onProgress: (pct) => setImgStatus(`Upload Cloudinary : ${pct}%...`, 'text-slate-600'),
            });

            const urlInput = row.querySelector(mediaType === 'video' ? '[data-field="posterUrl"]' : '[data-field="mediaUrl"]');
            if (urlInput) urlInput.value = publicUrl;
            updateRowPreview(row, publicUrl);
            setImgStatus(
                mediaType === 'video'
                    ? 'Poster importé sur Cloudinary ! Pense à cliquer sur « Enregistrer ».'
                    : 'Image importée sur Cloudinary ! Pense à cliquer sur « Enregistrer ».',
                'text-emerald-600'
            );
        } catch (err) {
            setImgStatus(err?.message || "Erreur lors de l'upload vers Cloudinary.", 'text-rose-600');
            target.value = '';
        } finally {
            target.disabled = false;
        }
    });
}

async function boot() {
    if (!window.HeroContentManager) return;
    const config = await HeroContentManager.init({ force: true });
    await render(config);
    bindSlideEvents();

    $('heroAddSlideBtn')?.addEventListener('click', () => {
        const slides = getSlidesFromDom();
        slides.push({
            active: true,
            mediaType: 'image',
            mediaUrl: '',
            imageUrl: '',
            posterUrl: '',
            overlay: 0,
            slideLink: '',
            slideLinkNewTab: false,
            badge: '',
            title: '',
            subtitle: '',
            primaryCta: { label: '', href: '' },
            secondaryCta: { prefix: '', label: '', href: '', supplierOnly: false },
            durationSeconds: null
        });
        render(readFormIntoConfig(HeroContentManager.getConfig(), slides));
    });

    $('heroReloadBtn')?.addEventListener('click', async () => {
        const fresh = await HeroContentManager.init({ force: true });
        await render(fresh);
    });

    $('heroSaveBtn')?.addEventListener('click', async () => {
        const slides = getSlidesFromDom().filter(s => !!(s.mediaUrl || s.posterUrl || '').trim());
        const next = readFormIntoConfig(HeroContentManager.getConfig(), slides);
        const ok = await HeroContentManager.saveConfig(next);
        if (ok) showSaved();
        else alert("Erreur lors de l'enregistrement.");
    });
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
    boot();
}
