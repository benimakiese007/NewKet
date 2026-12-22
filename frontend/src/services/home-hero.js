import HeroContentManager from './hero-content-manager.js';

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function escapeAttrUrl(value) {
    const raw = String(value ?? '').trim();
    if (!raw || /^(javascript|data|vbscript):/i.test(raw)) return '';
    return escapeHtml(raw);
}

function sameHeroConfig(a, b) {
    try {
        return JSON.stringify(a) === JSON.stringify(b);
    } catch {
        return false;
    }
}

function buildFallbackSlide(config) {
    const c = config?.content || {};
    const title = [c.titleLine1, c.titleLine2].filter(Boolean).join(' ').trim() || 'SUBTILE ÉLÉGANCE.';
    return {
        active: true,
        mediaType: 'image',
        mediaUrl: 'https://res.cloudinary.com/dzhnphyp3/image/upload/c_limit,w_1600,f_auto,q_auto/v1782572394/newket_assets/frontend/src/assets/Images/marketplace-hero.jpg',
        posterUrl: '',
        overlay: 0.45,
        badge: '',
        title,
        subtitle: c.description || '',
        primaryCta: c.primaryCta || { label: 'Découvrir', href: '/catalog' },
        secondaryCta: {
            prefix: c.secondaryCta?.prefix || '',
            label: c.secondaryCta?.label || '',
            href: c.secondaryCta?.href || '',
            supplierOnly: true
        },
        durationSeconds: null
    };
}

function renderSlideHtml(slide, index, defaultDurationSeconds) {
    const isActive = index === 0;
    const overlay = typeof slide.overlay === 'number' && Number.isFinite(slide.overlay)
        ? Math.min(0.85, Math.max(0, slide.overlay))
        : 0.45;
    const overlayHtml = overlay > 0
        ? (() => {
            const edgeOverlay = Math.min(0.92, overlay + 0.35 * Math.min(1, overlay / 0.3));
            const midOverlay = overlay * 0.7;
            const tailOverlay = Math.min(0.65, overlay * 0.65);
            return `<div class="hero-slide-overlay" style="background: linear-gradient(95deg, rgba(0, 0, 0, ${edgeOverlay.toFixed(3)}) 0%, rgba(0, 0, 0, ${midOverlay.toFixed(3)}) 58%, rgba(0, 0, 0, ${tailOverlay.toFixed(3)}) 100%);"></div>`;
        })()
        : '';

    const durationAttr = slide.durationSeconds ? ` data-duration-seconds="${escapeHtml(slide.durationSeconds)}"` : '';
    const mediaUrl = escapeAttrUrl(slide.mediaUrl || slide.imageUrl || '');
    const posterUrl = escapeAttrUrl(slide.posterUrl || (slide.mediaType === 'image' ? slide.mediaUrl : ''));
    const fallbackBgUrl = slide.mediaType === 'video' ? (posterUrl || '') : mediaUrl;

    const mediaLayer = slide.mediaType === 'video' && mediaUrl
        ? `
            ${posterUrl ? `<div class="hero-slide-bg" style="background-image: url('${posterUrl}');"></div>` : ''}
            <video
                class="hero-slide-video"
                data-hero-video
                data-src="${mediaUrl}"
                ${posterUrl ? `poster="${posterUrl}"` : ''}
                muted
                loop
                playsinline
                webkit-playsinline
                preload="none"
                aria-hidden="true"
                onerror="this.classList.add('hidden')"
            ></video>
        `
        : `<div class="hero-slide-bg" style="${fallbackBgUrl ? `background-image: url('${fallbackBgUrl}');` : ''}"></div>`;

    const badgeHtml = slide.badge
        ? `<span class="hero-slide-badge">${escapeHtml(slide.badge)}</span>`
        : '';

    const headingTag = index === 0 ? 'h1' : 'h2';
    const titleHtml = slide.title
        ? `<${headingTag} class="hero-slide-title">${escapeHtml(slide.title)}</${headingTag}>`
        : '';

    const subtitleHtml = slide.subtitle
        ? `<p class="hero-slide-subtitle">${escapeHtml(slide.subtitle)}</p>`
        : '';

    const primaryLabel = slide.primaryCta?.label || '';
    const primaryHref = escapeAttrUrl(slide.primaryCta?.href || '');
    const primaryCtaHtml = primaryLabel && primaryHref
        ? `<a href="${primaryHref}" class="hero-slide-cta">${escapeHtml(primaryLabel)}</a>`
        : '';

    const secondaryLabel = slide.secondaryCta?.label || '';
    const secondaryHref = escapeAttrUrl(slide.secondaryCta?.href || '');
    const secondaryPrefix = slide.secondaryCta?.prefix || '';
    const secondaryClasses = slide.secondaryCta?.supplierOnly ? 'hero-slide-secondary supplier-only' : 'hero-slide-secondary';
    const secondaryCtaHtml = secondaryLabel && secondaryHref
        ? `<p class="${secondaryClasses}">
                ${secondaryPrefix ? `<span>${escapeHtml(secondaryPrefix)}</span> ` : ''}
                <a href="${secondaryHref}" class="hero-slide-secondary-link${slide.secondaryCta?.supplierOnly ? ' publish-btn' : ''}">${escapeHtml(secondaryLabel)}</a>
           </p>`
        : '';

    const slideLink = escapeAttrUrl(slide.slideLink || '');
    const slideLinkTarget = slide.slideLinkNewTab ? ' target="_blank" rel="noopener noreferrer"' : '';
    const slideLinkLabel = escapeHtml(slide.title || slide.badge || primaryLabel || "Ouvrir l'affiche");
    const slideLinkHtml = slideLink
        ? `<a href="${slideLink}" class="hero-slide-link-cover" aria-label="${slideLinkLabel}"${slideLinkTarget}></a>`
        : '';

    const hasCopy = Boolean(badgeHtml || titleHtml || subtitleHtml || secondaryCtaHtml);
    const hasPrimaryCta = Boolean(primaryCtaHtml);
    const isMediaOnly = !hasCopy && !hasPrimaryCta;
    const isCtaOnly = !hasCopy && hasPrimaryCta;

    const headingId = index === 0 ? ' id="heroPrimaryTitle"' : '';
    const slideClasses = [
        'hero-slide',
        isActive ? 'active' : '',
        isMediaOnly ? 'hero-slide--media-only' : '',
        isCtaOnly ? 'hero-slide--cta-only' : '',
        slideLink ? 'hero-slide--clickable' : ''
    ].filter(Boolean).join(' ');

    const contentHtml = isMediaOnly
        ? ''
        : `
            <div class="hero-slide-content">
                ${hasCopy ? `<div class="hero-slide-copy"${headingId}>
                    ${badgeHtml}
                    ${titleHtml}
                    ${subtitleHtml}
                    ${secondaryCtaHtml}
                </div>` : ''}
                ${hasPrimaryCta ? `<div class="hero-slide-actions">${primaryCtaHtml}</div>` : ''}
            </div>
        `;

    return `
        <article class="${slideClasses}" data-slide-idx="${index}"${durationAttr} aria-hidden="${isActive ? 'false' : 'true'}" data-default-duration="${escapeHtml(defaultDurationSeconds)}">
            ${mediaLayer}
            ${overlayHtml}
            ${slideLinkHtml}
            ${contentHtml}
        </article>
    `;
}

function renderHero(config) {
    const heroSection = document.getElementById('heroSection');
    if (!heroSection) return;

    const track = document.getElementById('heroSliderTrack');
    const c = config?.content || {};
    const defaultDurationSeconds = Number.isFinite(Number(c?.slideIntervalSeconds))
        ? Math.max(2, Number(c.slideIntervalSeconds))
        : 3;

    const rawSlides = Array.isArray(config?.slides) ? config.slides : [];
    const activeSlides = rawSlides.filter(s => s && s.active !== false && (s.mediaUrl || s.imageUrl || s.posterUrl));
    const slidesToRender = activeSlides.length > 0 ? activeSlides : [buildFallbackSlide(config)];

    if (track) {
        track.innerHTML = slidesToRender
            .map((slide, idx) => renderSlideHtml(slide, idx, defaultDurationSeconds))
            .join('');
    }

    if (window.HeroSlider && typeof window.HeroSlider.setIntervalSeconds === 'function') {
        window.HeroSlider.setIntervalSeconds(defaultDurationSeconds);
    }

    if (window.HeroSlider && typeof window.HeroSlider.init === 'function') {
        window.HeroSlider.init();
    }
}

async function boot() {
    if (!document.getElementById('heroSection')) return;
    // Render immediately from defaults/local cache so the hero is visible
    // without waiting for the remote fetch path.
    const current = HeroContentManager.getConfig();
    renderHero(current);

    HeroContentManager.init()
        .then((config) => {
            if (!sameHeroConfig(current, config)) {
                renderHero(config);
            }
        })
        .catch((err) => {
            console.warn('[NewKet Home] Hero config init failed:', err?.message || err);
        });

    window.addEventListener('heroContentUpdated', (e) => {
        if (e?.detail) {
            renderHero(e.detail);
        }
    });
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
    boot();
}
