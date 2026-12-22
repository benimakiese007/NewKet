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

function sanitizePathSegment(name) {
    return String(name || '')
        .trim()
        .replace(/[^\w.-]+/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 80) || 'image';
}

function escapeAttr(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function makeSlideRow(slide, index, total) {
    const mediaType = slide.mediaType === 'video' ? 'video' : 'image';
    const mediaUrl = slide.mediaUrl || slide.imageUrl || '';
    const posterUrl = slide.posterUrl || (mediaType === 'image' ? mediaUrl : '');
    const previewSource = mediaType === 'video' ? posterUrl : mediaUrl;
    const img = previewSource ? getOptimizedImageUrl(previewSource) : '';
    const imgSrcSet = previewSource ? buildResponsiveImageSrcSet(previewSource, [120, 180, 240], { quality: 75 }) : '';
    const overlay = typeof slide.overlay === 'number' ? slide.overlay : 0.45;
    const active = slide.active !== false;
    const durationVal = slide.durationSeconds != null && slide.durationSeconds !== '' ? slide.durationSeconds : '';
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
                <!-- Media preview + type/url/poster -->
                <div class="lg:col-span-5 space-y-3">
                    <div class="flex items-start gap-3">
                        <div class="w-24 h-16 rounded-2xl overflow-hidden bg-slate-900 border border-gray-200 flex-shrink-0 flex items-center justify-center relative">
                            ${img
                                ? `<img data-role="preview-img" src="${escapeAttr(img)}"${imgSrcSet ? ` srcset="${escapeAttr(imgSrcSet)}" sizes="96px"` : ''} alt="" class="w-full h-full object-cover" referrerpolicy="no-referrer" crossorigin="anonymous">`
                                : `<img data-role="preview-img" src="" alt="" class="hidden w-full h-full object-cover" referrerpolicy="no-referrer" crossorigin="anonymous">
                                   <span data-role="preview-placeholder" class="text-[10px] font-bold text-gray-400 uppercase">${mediaType === 'video' ? 'Vidéo' : 'Image'}</span>`
                            }
                        </div>
                        <div class="flex-1 grid grid-cols-2 gap-2">
                            <div class="space-y-1">
                                <label class="text-[10px] font-black uppercase tracking-widest text-gray-400">Média</label>
                                <select data-field="mediaType" class="w-full px-3 py-2.5 rounded-xl bg-gray-50 border-none outline-none focus:ring-2 focus:ring-black font-bold text-xs">
                                    <option value="image"${mediaType === 'image' ? ' selected' : ''}>Image</option>
                                    <option value="video"${mediaType === 'video' ? ' selected' : ''}>Vidéo (URL)</option>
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
                            ${mediaType === 'video' ? 'URL Vidéo (MP4 / WebM)' : 'URL Image ou chemin Supabase'}
                        </label>
                        <input data-field="mediaUrl" type="text"
                            class="w-full px-4 py-2.5 rounded-xl bg-gray-50 border-none outline-none focus:ring-2 focus:ring-black transition-all font-mono text-xs"
                            placeholder="${mediaType === 'video' ? 'https://res.cloudinary.com/.../clip.mp4' : 'https://... ou upload ci-dessous'}"
                            value="${escapeAttr(mediaUrl)}">
                    </div>

                    <div data-role="poster-group" class="space-y-1${mediaType === 'video' ? '' : ' hidden'}">
                        <label class="text-[10px] font-black uppercase tracking-widest text-gray-400">URL Image Poster (affichée avant lecture / mode éco)</label>
                        <input data-field="posterUrl" type="text"
                            class="w-full px-4 py-2.5 rounded-xl bg-gray-50 border-none outline-none focus:ring-2 focus:ring-black transition-all font-mono text-xs"
                            placeholder="https://.../poster.jpg"
                            value="${escapeAttr(posterUrl)}">
                    </div>

                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div class="space-y-1">
                            <label class="text-[10px] font-black uppercase tracking-widest text-gray-400">
                                ${mediaType === 'video' ? 'Uploader Poster' : 'Uploader Image'}
                            </label>
                            <input data-field="upload" type="file" accept="image/png,image/jpeg,image/webp"
                                class="w-full px-3 py-2 rounded-xl bg-gray-50 border-none outline-none font-bold text-[11px]">
                        </div>
                        <div class="space-y-1">
                            <label class="text-[10px] font-black uppercase tracking-widest text-gray-400">Overlay sombre (0 – 0.85)</label>
                            <input data-field="overlay" type="number" step="0.05" min="0" max="0.85"
                                class="w-full px-4 py-2.5 rounded-xl bg-gray-50 border-none outline-none focus:ring-2 focus:ring-black transition-all font-bold text-xs"
                                value="${escapeAttr(overlay)}">
                        </div>
                    </div>
                </div>

                <!-- Content + Buttons -->
                <div class="lg:col-span-7 space-y-3">
                    <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div class="space-y-1">
                            <label class="text-[10px] font-black uppercase tracking-widest text-gray-400">Badge</label>
                            <input data-field="badge" type="text"
                                class="w-full px-4 py-2.5 rounded-xl bg-gray-50 border-none outline-none focus:ring-2 focus:ring-black font-bold text-xs"
                                placeholder="Promo / Nouveau" value="${escapeAttr(slide.badge || '')}">
                        </div>
                        <div class="sm:col-span-2 space-y-1">
                            <label class="text-[10px] font-black uppercase tracking-widest text-gray-400">Titre de la slide</label>
                            <input data-field="title" type="text"
                                class="w-full px-4 py-2.5 rounded-xl bg-gray-50 border-none outline-none focus:ring-2 focus:ring-black font-bold text-xs"
                                placeholder="Ex: Ventes Flash -40%" value="${escapeAttr(slide.title || '')}">
                        </div>
                    </div>

                    <div class="space-y-1">
                        <label class="text-[10px] font-black uppercase tracking-widest text-gray-400">Sous-titre / accroche courte</label>
                        <input data-field="subtitle" type="text"
                            class="w-full px-4 py-2.5 rounded-xl bg-gray-50 border-none outline-none focus:ring-2 focus:ring-black font-medium text-xs"
                            placeholder="1 à 2 lignes courtes, lisibles sur mobile" value="${escapeAttr(slide.subtitle || '')}">
                    </div>

                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                        <div class="space-y-1">
                            <label class="text-[10px] font-black uppercase tracking-widest text-gray-400">Bouton principal (Label)</label>
                            <input data-field="primaryCtaLabel" type="text"
                                class="w-full px-4 py-2.5 rounded-xl bg-gray-50 border-none outline-none focus:ring-2 focus:ring-black font-bold text-xs"
                                placeholder="Voir" value="${escapeAttr(primary.label || '')}">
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
                                placeholder="Vendre sur NewKet" value="${escapeAttr(secondary.label || '')}">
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
        const overlayRaw = Number(row.querySelector('[data-field="overlay"]')?.value);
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
            overlay: Number.isFinite(overlayRaw) ? Math.min(0.85, Math.max(0, overlayRaw)) : 0.45,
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
            }
            return;
        }

        if (field !== 'upload') return;

        const file = target.files && target.files[0];
        if (!file) return;

        if (!window.SupabaseAdapter) {
            alert("SupabaseAdapter indisponible. Impossible d'uploader.");
            return;
        }

        const base = sanitizePathSegment(file.name);
        const path = `hero/${Date.now()}-${base}`;
        const publicUrl = await window.SupabaseAdapter.uploadFile('site-assets', path, file);

        if (!publicUrl) {
            const err = window.SupabaseAdapter.getLastUploadError?.() || null;
            const msg = window.SupabaseAdapter.getReadableUploadError ? window.SupabaseAdapter.getReadableUploadError(err) : "Erreur lors de l'upload.";
            alert(msg);
            return;
        }

        const mediaType = row.querySelector('[data-field="mediaType"]')?.value || 'image';
        const urlInput = row.querySelector(mediaType === 'video' ? '[data-field="posterUrl"]' : '[data-field="mediaUrl"]');
        if (urlInput) urlInput.value = publicUrl;
        updateRowPreview(row, publicUrl);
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
            overlay: 0.45,
            badge: '',
            title: '',
            subtitle: '',
            primaryCta: { label: 'Voir', href: '/catalog' },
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
