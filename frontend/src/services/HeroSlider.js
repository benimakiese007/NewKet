/* NewKet - Hero Carousel Service */

function prefersReducedDataOrMotion() {
    try {
        if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            return true;
        }
        const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
        if (conn && conn.saveData) {
            return true;
        }
    } catch (_) { }
    return false;
}

const HeroSlider = {
    currentIndex: 0,
    slides: [],
    track: null,
    pagination: null,
    timer: null,
    intervalMs: 3000,
    pauseOnHover: true,
    isHovered: false,
    isDragging: false,
    isTabHidden: false,
    _abortController: null,
    _didSwipe: false,

    setIntervalSeconds(seconds) {
        const value = Number(seconds);
        if (!Number.isFinite(value)) return;
        const clamped = Math.min(31536000, Math.max(2, value));
        this.intervalMs = clamped * 1000;
    },

    getSlideDurationMs(index = this.currentIndex) {
        const slide = this.slides[index];
        if (slide) {
            const raw = Number(slide.dataset.durationSeconds);
            if (Number.isFinite(raw) && raw >= 2) {
                return Math.min(31536000, raw) * 1000;
            }
        }
        return this.intervalMs || 3000;
    },

    init() {
        this.destroy();

        const heroSection = document.getElementById('heroSection');
        if (!heroSection) return;

        this.track = document.getElementById('heroSliderTrack');
        this.slides = Array.from(heroSection.querySelectorAll('.hero-slide'));
        this.pagination = document.getElementById('heroPagination');
        this.currentIndex = 0;
        this.isHovered = false;
        this.isDragging = false;
        this.isTabHidden = Boolean(document.hidden);

        if (this.slides.length === 0) {
            this.renderPagination();
            this.toggleNavControls(false);
            return;
        }

        const hasMultiple = this.slides.length > 1;
        this.toggleNavControls(hasMultiple);
        this.renderPagination();
        this.applyPosition(0, false);
        this.syncActiveState(0);
        this.syncVideos(0);

        if (hasMultiple) {
            this.bindEvents(heroSection);
            this.scheduleNext();
        }
    },

    destroy() {
        this.stopAutoPlay();
        if (this._abortController) {
            this._abortController.abort();
            this._abortController = null;
        }
    },

    toggleNavControls(visible) {
        const prevBtn = document.getElementById('heroPrevBtn');
        const nextBtn = document.getElementById('heroNextBtn');
        if (prevBtn) prevBtn.classList.toggle('hidden', !visible);
        if (nextBtn) nextBtn.classList.toggle('hidden', !visible);
    },

    renderPagination() {
        if (!this.pagination) return;
        if (this.slides.length < 2) {
            this.pagination.innerHTML = '';
            this.pagination.classList.add('hidden');
            return;
        }

        this.pagination.classList.remove('hidden');
        this.pagination.innerHTML = this.slides.map((_, idx) => {
            const isActive = idx === this.currentIndex;
            return `<button type="button" class="hero-dot${isActive ? ' active' : ''}" data-hero-dot="${idx}" aria-label="Slide ${idx + 1}" aria-current="${isActive ? 'true' : 'false'}"><span class="hero-dot-track"><span class="hero-dot-progress"></span></span></button>`;
        }).join('');
    },

    updatePagination(durationMs) {
        if (!this.pagination || this.slides.length < 2) return;
        const dots = this.pagination.querySelectorAll('.hero-dot');
        const paused = this.isPaused();

        dots.forEach((dot, idx) => {
            const isActive = idx === this.currentIndex;
            dot.classList.toggle('active', isActive);
            dot.setAttribute('aria-current', isActive ? 'true' : 'false');

            const bar = dot.querySelector('.hero-dot-progress');
            if (!bar) return;

            bar.style.animation = 'none';
            if (isActive) {
                // Force reflow so the progress animation restarts cleanly on every slide transition
                void bar.offsetWidth;
                bar.style.animation = `heroProgress ${durationMs}ms linear forwards`;
                bar.style.animationPlayState = paused ? 'paused' : 'running';
            }
        });
    },

    setProgressPaused(paused) {
        if (!this.pagination) return;
        const activeBar = this.pagination.querySelector('.hero-dot.active .hero-dot-progress');
        if (activeBar) {
            activeBar.style.animationPlayState = paused ? 'paused' : 'running';
        }
    },

    isPaused() {
        return this.isHovered || this.isDragging || this.isTabHidden;
    },

    applyPosition(dragOffsetPx = 0, animate = true) {
        if (!this.track) return;
        this.track.style.transition = animate ? 'transform 420ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none';
        const basePercent = -this.currentIndex * 100;
        this.track.style.transform = `translate3d(calc(${basePercent}% + ${dragOffsetPx}px), 0, 0)`;
    },

    syncActiveState(activeIdx) {
        this.slides.forEach((slide, idx) => {
            const isActive = idx === activeIdx;
            slide.classList.toggle('active', isActive);
            slide.setAttribute('aria-hidden', isActive ? 'false' : 'true');
        });
    },

    syncVideos(activeIdx) {
        const disableVideo = prefersReducedDataOrMotion();

        this.slides.forEach((slide, idx) => {
            const video = slide.querySelector('video[data-hero-video]');
            if (!video) return;

            if (disableVideo) {
                video.pause();
                video.classList.add('hidden');
                return;
            }

            if (idx === activeIdx) {
                const targetSrc = video.dataset.src || '';
                if (targetSrc && !video.getAttribute('src')) {
                    video.setAttribute('src', targetSrc);
                }
                video.muted = true;
                video.playsInline = true;
                video.classList.remove('hidden');
                const playPromise = video.play();
                if (playPromise && typeof playPromise.catch === 'function') {
                    playPromise.catch(() => {
                        // Keep poster visible if autoplay is blocked or fails
                        video.classList.add('hidden');
                    });
                }
            } else {
                video.pause();
            }
        });
    },

    bindEvents(heroSection) {
        this._abortController = new AbortController();
        const { signal } = this._abortController;

        if (this.pauseOnHover) {
            heroSection.addEventListener('mouseenter', () => {
                this.isHovered = true;
                this.stopAutoPlay();
                this.setProgressPaused(true);
            }, { signal });

            heroSection.addEventListener('mouseleave', () => {
                this.isHovered = false;
                if (!this.isPaused()) {
                    this.scheduleNext();
                }
            }, { signal });
        }

        document.addEventListener('visibilitychange', () => {
            this.isTabHidden = Boolean(document.hidden);
            if (this.isTabHidden) {
                this.stopAutoPlay();
                this.setProgressPaused(true);
                this.syncVideos(-1);
            } else {
                this.syncVideos(this.currentIndex);
                if (!this.isPaused()) {
                    this.scheduleNext();
                }
            }
        }, { signal });

        if (this.pagination) {
            this.pagination.addEventListener('click', (e) => {
                const btn = e.target?.closest?.('[data-hero-dot]');
                if (!btn) return;
                const idx = Number(btn.dataset.heroDot);
                if (Number.isFinite(idx)) {
                    this.goToSlide(idx);
                }
            }, { signal });
        }

        const prevBtn = document.getElementById('heroPrevBtn');
        const nextBtn = document.getElementById('heroNextBtn');
        if (prevBtn) {
            prevBtn.addEventListener('click', (e) => {
                e.preventDefault();
                this.prevSlide();
            }, { signal });
        }
        if (nextBtn) {
            nextBtn.addEventListener('click', (e) => {
                e.preventDefault();
                this.nextSlide();
            }, { signal });
        }

        // Keyboard support when focused inside the hero
        heroSection.addEventListener('keydown', (e) => {
            if (e.key === 'ArrowLeft') {
                e.preventDefault();
                this.prevSlide();
            } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                this.nextSlide();
            }
        }, { signal });

        // Prevent navigation on links if user just finished a horizontal swipe
        heroSection.addEventListener('click', (e) => {
            if (this._didSwipe) {
                e.preventDefault();
                e.stopPropagation();
                this._didSwipe = false;
            }
        }, { capture: true, signal });

        // Touch swipe support (mobile)
        let startX = 0;
        let startY = 0;
        let deltaX = 0;
        let gestureLocked = null; // 'horizontal' | 'vertical' | null

        const onStart = (clientX, clientY) => {
            startX = clientX;
            startY = clientY;
            deltaX = 0;
            gestureLocked = null;
            this._didSwipe = false;
        };

        const onMove = (clientX, clientY, e) => {
            const dx = clientX - startX;
            const dy = clientY - startY;

            if (gestureLocked === null) {
                if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
                gestureLocked = Math.abs(dx) > Math.abs(dy) ? 'horizontal' : 'vertical';
                if (gestureLocked === 'horizontal') {
                    this.isDragging = true;
                    this.stopAutoPlay();
                    this.setProgressPaused(true);
                }
            }

            if (gestureLocked !== 'horizontal') return;
            if (e && e.cancelable) e.preventDefault();

            deltaX = dx;
            const atStart = this.currentIndex === 0 && dx > 0;
            const atEnd = this.currentIndex === this.slides.length - 1 && dx < 0;
            const resistance = (atStart || atEnd) ? 0.35 : 1;
            this.applyPosition(dx * resistance, false);
        };

        const onEnd = () => {
            if (gestureLocked !== 'horizontal') {
                gestureLocked = null;
                return;
            }

            const width = heroSection.clientWidth || 320;
            const threshold = Math.min(60, Math.max(36, width * 0.16));
            this.isDragging = false;
            gestureLocked = null;

            if (Math.abs(deltaX) > 10) {
                this._didSwipe = true;
                setTimeout(() => { this._didSwipe = false; }, 120);
            }

            if (deltaX <= -threshold) {
                this.nextSlide();
            } else if (deltaX >= threshold) {
                this.prevSlide();
            } else {
                this.applyPosition(0, true);
                if (!this.isPaused()) {
                    this.scheduleNext();
                }
            }
            deltaX = 0;
        };

        heroSection.addEventListener('touchstart', (e) => {
            if (e.touches.length !== 1) return;
            onStart(e.touches[0].clientX, e.touches[0].clientY);
        }, { passive: true, signal });

        heroSection.addEventListener('touchmove', (e) => {
            if (e.touches.length !== 1) return;
            onMove(e.touches[0].clientX, e.touches[0].clientY, e);
        }, { passive: false, signal });

        heroSection.addEventListener('touchend', onEnd, { passive: true, signal });
        heroSection.addEventListener('touchcancel', onEnd, { passive: true, signal });
    },

    scheduleNext() {
        this.stopAutoPlay();
        if (this.slides.length < 2) return;

        const durationMs = this.getSlideDurationMs(this.currentIndex);
        this.updatePagination(durationMs);

        if (this.isPaused()) return;

        this.timer = setTimeout(() => {
            this.nextSlide();
        }, durationMs);
    },

    startAutoPlay() {
        this.scheduleNext();
    },

    stopAutoPlay() {
        if (this.timer) {
            clearTimeout(this.timer);
            this.timer = null;
        }
    },

    goToSlide(targetIndex) {
        if (this.slides.length === 0) return;
        const count = this.slides.length;
        this.currentIndex = ((targetIndex % count) + count) % count;

        this.syncActiveState(this.currentIndex);
        this.applyPosition(0, true);
        this.syncVideos(this.currentIndex);

        if (count > 1) {
            this.scheduleNext();
        }
    },

    nextSlide() {
        this.goToSlide(this.currentIndex + 1);
    },

    prevSlide() {
        this.goToSlide(this.currentIndex - 1);
    }
};

window.HeroSlider = HeroSlider;

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
        if (document.getElementById('heroSection')) HeroSlider.init();
    }, { once: true });
} else if (document.getElementById('heroSection')) {
    HeroSlider.init();
}
