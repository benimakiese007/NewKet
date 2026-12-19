/**
 * NewKet Cart Manager
 * Handles the state of the shopping cart using LocalStorage
 */

class CartManager {
    constructor() {
        this.STORAGE_KEY = 'newket_cart';
        this.cart = this.loadCart();
        this.initialized = false;
        this.lastClickEvent = null;
        
        // Listen for storage changes from other tabs
        window.addEventListener('storage', (e) => {
            if (e.key === this.STORAGE_KEY) {
                this.cart = this.loadCart();
                this.updateUI();
            }
        });

        // Track last click/touch for animations
        document.addEventListener('click', (e) => {
            this.lastClickEvent = e;
        }, true);

        // Also track touchstart for mobile fly animation
        document.addEventListener('touchstart', (e) => {
            this._lastTouch = e.touches[0];
        }, { passive: true, capture: true });
        document.addEventListener('touchend', (e) => {
            if (this._lastTouch && !this.lastClickEvent) {
                // Fabricate a click-like event from the last touch
                this.lastClickEvent = { clientX: this._lastTouch.clientX, clientY: this._lastTouch.clientY };
            }
        }, { passive: true, capture: true });
    }

    resolveItemImage(product) {
        const fallback = 'https://res.cloudinary.com/dzhnphyp3/image/upload/f_auto,q_auto/v1782572380/newket_assets/frontend/src/assets/Images/default.jpg';
        if (window.resolveProductImageSource) {
            return window.resolveProductImageSource(product, { fallback });
        }

        const candidate = product?.image
            || product?.images
            || product?.image_url
            || product?.imageUrl
            || product?.product_image
            || product?.thumbnail
            || product?.cover_image
            || '';

        if (window.getOptimizedImageUrl) {
            return window.getOptimizedImageUrl(candidate) || fallback;
        }

        if (Array.isArray(candidate)) {
            return candidate[0] || fallback;
        }

        return String(candidate || '').trim() || fallback;
    }

    showInlineRestriction(message, anchor = null, type = 'error') {
        const button = anchor?.closest?.('button, a, [role="button"]')
            || this.lastClickEvent?.target?.closest?.('button, a, [role="button"]')
            || document.querySelector('#cartSlideOver button');
        if (!button) return;

        const previous = button.parentElement?.querySelector('.cart-inline-restriction');
        if (previous) previous.remove();

        const notice = document.createElement('p');
        notice.className = `cart-inline-restriction mt-2 text-xs font-semibold ${type === 'success' ? 'text-emerald-600' : type === 'info' ? 'text-blue-600' : 'text-red-600'}`;
        notice.setAttribute('role', type === 'error' ? 'alert' : 'status');
        notice.textContent = message;
        button.insertAdjacentElement('afterend', notice);
    }

    init() {
        if (this.initialized) return;
        this.updateUI();
        this.initialized = true;
        console.log('[CartManager] Initialized with', this.cart.length, 'items');
    }

    loadCart() {
        try {
            const data = localStorage.getItem(this.STORAGE_KEY);
            return data ? JSON.parse(data) : [];
        } catch (e) {
            console.error('Failed to load cart from localStorage', e);
            return [];
        }
    }

    saveCart() {
        try {
            localStorage.setItem(this.STORAGE_KEY, JSON.stringify(this.cart));
            this.updateUI();
            // Sync silencieux vers Supabase (panier abandonné tracking)
            this.syncToSupabase();
        } catch (e) {
            console.error('Failed to save cart to localStorage', e);
        }
    }

    /**
     * Synchronise le panier vers Supabase pour le tracking des paniers abandonnés.
     * Fire-and-forget : ne bloque jamais l'UX en cas d'erreur ou si l'utilisateur n'est pas connecté.
     */
    async syncToSupabase() {
        try {
            // Récupérer la session utilisateur (uniquement si connecté)
            const supabase = window.SupabaseAdapter?.client || window._supabaseClient;
            if (!supabase) return;

            const { data: { session } } = await supabase.auth.getSession();
            if (!session?.user?.id) return; // Pas connecté → on ne sync pas

            const cartData = this.cart.map(item => ({
                id: item.id,
                cartItemId: item.cartItemId || item.id,
                title: item.title,
                price: item.price,
                image: item.image,
                quantity: item.quantity,
                vendor_id: item.vendor_id,
                vendor: item.vendor,
            }));

            // Upsert : insert ou update si la ligne existe déjà
            // On remet reminder_count à 0 si le client modifie son panier
            // (il a manifesté de l'intérêt, donc on repart de zéro)
            await supabase.from('user_carts').upsert({
                user_id: session.user.id,
                cart_data: cartData,
                updated_at: new Date().toISOString(),
                reminder_count: 0,
                last_reminded_at: null,
                abandoned_at: null,
            }, { onConflict: 'user_id' });

        } catch (e) {
            // Erreur silencieuse : le panier localStorage reste fonctionnel
            console.warn('[CartManager] Supabase sync failed (silently ignored):', e.message);
        }
    }

    /**
     * Add an item to the cart
     * @param {Object} product - The product object to add { id, title, price, image, vendor, etc. }
     * @param {number} quantity - Quantity to add
     */
    add(product, quantity = 1) {
        if (!product || !product.id) return;

        if (window.AuthManager?.role === 'admin') {
            this.showInlineRestriction('Les administrateurs ne peuvent pas ajouter de produits au panier.');
            return;
        }

        const currentUserId = window.AuthManager?.user?.id;
        if (currentUserId && product.vendor_id && String(currentUserId) === String(product.vendor_id)) {
            if (window.showToast) window.showToast('Vous ne pouvez pas ajouter votre propre produit au panier.', 'danger');
            return;
        }

        const lookupId = product.cartItemId || product.id;
        const existingItem = this.cart.find(item => (item.cartItemId || item.id) === lookupId);
        const resolvedImage = this.resolveItemImage(product);
        const hasResolvedImage = resolvedImage && resolvedImage !== 'https://res.cloudinary.com/dzhnphyp3/image/upload/f_auto,q_auto/v1782572380/newket_assets/frontend/src/assets/Images/default.jpg';
        
        if (existingItem) {
            existingItem.quantity += quantity;
            if (hasResolvedImage) existingItem.image = resolvedImage;
            if (product.title) existingItem.title = product.title;
            if (product.price) existingItem.price = product.price;
        } else {
            this.cart.push({
                ...product,
                image: resolvedImage,
                quantity: quantity
            });
        }
        
        this.saveCart();

        // Update lastClickEvent from touch if no click event
        if (!this.lastClickEvent && this._lastTouch) {
            this.lastClickEvent = { clientX: this._lastTouch.clientX, clientY: this._lastTouch.clientY };
        }

        // Trigger fly-to-cart animation
        this.animateFlyToCart(resolvedImage, this.lastClickEvent);
        // Reset after use so it doesn't repeat on next add
        setTimeout(() => { this.lastClickEvent = null; this._lastTouch = null; }, 700);
    }

    animateFlyToCart(imageUrl, clickEvent) {
        if (!clickEvent) return;
        
        // 1. Chercher tous les boutons panier potentiels dans le DOM
        const cartSelectors = '#cartBtnTablet, [data-bottom-nav-item="cart"], [title="Panier"], [aria-label="Panier"], [aria-label="Mon panier"], [aria-label="Voir le panier"], .cart-badge';
        const cartButtons = Array.from(document.querySelectorAll(cartSelectors));
        
        // 2. Trouver un bouton reellement visible (width & height > 0, affiche a l\'ecran)
        const visibleCartBtn = cartButtons.find(btn => {
            const rect = btn.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) return false;
            const style = window.getComputedStyle(btn);
            return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
        });

        let endX, endY;

        if (visibleCartBtn) {
            // Cible DOM trouvee (Web desktop header, tablette, ou barre mobile web)
            const cartRect = visibleCartBtn.getBoundingClientRect();
            endX = cartRect.left + cartRect.width / 2;
            endY = cartRect.top + cartRect.height / 2;
        } else {
            // Aucun bouton panier visible dans le DOM (ex: iOS Capacitor avec TabBar 100% native Swift/UIKit)
            // Detection infaillible du mobile meme en rotation paysage (landscape) :
            const isCapacitorPlatform = !!(
                (window.Capacitor && (typeof window.Capacitor.isNativePlatform === 'function' ? window.Capacitor.isNativePlatform() : window.Capacitor.isNative)) ||
                document.documentElement.classList.contains('is-ios-capacitor') ||
                document.documentElement.classList.contains('is-android-capacitor')
            );
            const isLandscapePhone = window.innerHeight <= 520 && window.innerWidth <= 1024;
            const isMobileScreen = isCapacitorPlatform || window.innerWidth <= 768 || isLandscapePhone;

            if (isMobileScreen) {
                // La TabBar iOS possede 5 onglets : Accueil (1), Catalogue (2), Boutiques/Vendre (3), Panier (4), Compte (5).
                // Le 4e onglet Panier est centre exactement a 70% de la largeur de l\'ecran (portrait et paysage).
                endX = window.innerWidth * 0.70;

                if (isLandscapePhone) {
                    // En mode paysage sur smartphone, la barre d\'onglets est compacte en bas (~32px de hauteur)
                    endY = window.innerHeight - 20;
                } else {
                    // En mode portrait, prise en compte de la Safe Area iOS (home indicator ~34px)
                    const safeBottom = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--safe-area-bottom') || '0', 10) || 34;
                    endY = window.innerHeight - (safeBottom > 0 ? (safeBottom + 26) : 36);
                }
            } else {
                // Fallback de securite ecran large de bureau sans icone panier DOM
                endX = window.innerWidth - 60;
                endY = 40;
            }
        }
        
        // Coordonnees de depart du clic
        const startX = clickEvent.clientX || (clickEvent.touches && clickEvent.touches[0] ? clickEvent.touches[0].clientX : window.innerWidth / 2);
        const startY = clickEvent.clientY || (clickEvent.touches && clickEvent.touches[0] ? clickEvent.touches[0].clientY : window.innerHeight / 2);
        
        const flyEl = document.createElement('div');
        flyEl.style.position = 'fixed';
        flyEl.style.left = startX + 'px';
        flyEl.style.top = startY + 'px';
        flyEl.style.width = '48px';
        flyEl.style.height = '48px';
        flyEl.style.borderRadius = '50%';
        flyEl.style.backgroundImage = imageUrl ? ('url("' + imageUrl + '")') : 'none';
        flyEl.style.backgroundSize = 'cover';
        flyEl.style.backgroundPosition = 'center';
        flyEl.style.backgroundColor = '#013220';
        flyEl.style.zIndex = '999999';
        flyEl.style.transition = 'all 0.65s cubic-bezier(0.2, 0.9, 0.3, 1)';
        flyEl.style.transform = 'translate(-50%, -50%) scale(1)';
        flyEl.style.pointerEvents = 'none';
        flyEl.style.boxShadow = '0 10px 25px rgba(0,0,0,0.35)';
        flyEl.style.border = '2px solid rgba(255,255,255,0.85)';
        
        document.body.appendChild(flyEl);
        
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                flyEl.style.left = endX + 'px';
                flyEl.style.top = endY + 'px';
                flyEl.style.transform = 'translate(-50%, -50%) scale(0.18)';
                flyEl.style.opacity = '0.3';
            });
        });
        
        setTimeout(() => {
            if (document.body.contains(flyEl)) document.body.removeChild(flyEl);
            if (visibleCartBtn) {
                const originalTransform = visibleCartBtn.style.transform;
                visibleCartBtn.style.transform = 'scale(1.25)';
                visibleCartBtn.style.transition = 'transform 0.2s cubic-bezier(0.34, 1.56, 0.64, 1)';
                setTimeout(() => {
                    visibleCartBtn.style.transform = originalTransform;
                }, 220);
            }
        }, 650);
    }

    /**
     * Update quantity of an item
     */
    updateQuantity(productIdOrCartItemId, newQuantity) {
        if (newQuantity <= 0) {
            this.remove(productIdOrCartItemId);
            return;
        }

        const item = this.cart.find(item => (item.cartItemId || item.id) === productIdOrCartItemId);
        if (item) {
            item.quantity = newQuantity;
            this.saveCart();
            this.renderCartItems(); // Re-render inside slide-over
        }
    }

    /**
     * Remove an item from the cart
     */
    remove(productIdOrCartItemId) {
        this.cart = this.cart.filter(item => (item.cartItemId || item.id) !== productIdOrCartItemId);
        this.saveCart();
        this.renderCartItems();
    }

    /**
     * Clear the entire cart
     */
    clear() {
        this.cart = [];
        this.saveCart();
        this.renderCartItems();
    }

    /**
     * Get the total number of items
     */
    getTotalCount() {
        return this.cart.reduce((total, item) => total + item.quantity, 0);
    }

    /**
     * Get the total price
     */
    getTotalPrice() {
        return this.cart.reduce((total, item) => {
            const price = parseFloat(item.price) || 0;
            return total + (price * item.quantity);
        }, 0);
    }
    
    getItems() {
        return this.cart;
    }

    /**
     * Updates cart UI elements across the page
     */
    updateUI() {
        // Dispatch custom event for complex UI like the slide-over
        window.dispatchEvent(new CustomEvent('cartUpdated', { detail: this.cart }));

        // Update all badges on the page
        const count = this.getTotalCount();
        const badges = document.querySelectorAll('.cart-badge');
        
        badges.forEach(badge => {
            if (count > 0) {
                badge.textContent = count > 99 ? '99+' : count;
                badge.style.display = 'flex';
            } else {
                badge.style.display = 'none';
            }
        });

        // 🍏 Synchronisation Badge Natif iOS (Liquid Glass TabView)
        try {
            const nativeTabBar = window.Capacitor?.Plugins?.NativeTabBar;
            if (nativeTabBar) {
                if (count > 0) {
                    nativeTabBar.setBadge({ tabId: 'cart', count: count });
                } else {
                    nativeTabBar.clearBadge({ tabId: 'cart' });
                }
            }
        } catch (_) {}
    }

    // Toggle the slide-over Cart UI
    toggleCartUI(forceShow = false) {
        const cartUI = document.getElementById('cartSlideOver');
        const overlay = document.getElementById('cartOverlay');
        
        if (!cartUI) {
            this.injectCartUI();
            // Allow DOM to update before showing
            setTimeout(() => this._showSlideOver(), 10);
            return;
        }
        
        if (forceShow || cartUI.classList.contains('translate-x-full')) {
            this._showSlideOver();
        } else {
            this._hideSlideOver();
        }
    }
    
    _showSlideOver() {
        const cartUI = document.getElementById('cartSlideOver');
        const overlay = document.getElementById('cartOverlay');
        if (cartUI && overlay) {
            overlay.classList.remove('opacity-0', 'pointer-events-none');
            cartUI.classList.remove('translate-x-full');
            // Use global scroll lock if available (works with position:fixed technique)
            if (typeof window._newketLockScroll === 'function') {
                window._newketLockScroll();
            } else {
                document.body.style.overflow = 'hidden';
            }
            this.renderCartItems();
            // Hide native iOS header buttons while cart panel is open
            try { window.dispatchEvent(new CustomEvent('nativeOverlayOpen')); } catch (_) {}
        }
    }
    
    _hideSlideOver() {
        const cartUI = document.getElementById('cartSlideOver');
        const overlay = document.getElementById('cartOverlay');
        if (cartUI && overlay) {
            overlay.classList.add('opacity-0', 'pointer-events-none');
            cartUI.classList.add('translate-x-full');
            // Use global scroll unlock if available (restores position + top correctly)
            if (typeof window._newketUnlockScroll === 'function') {
                window._newketUnlockScroll();
            } else {
                document.body.style.overflow = '';
                document.body.style.removeProperty('overflow');
            }
            try {
                window.dispatchEvent(new CustomEvent('cartClosed'));
                // Restore native iOS header buttons
                window.dispatchEvent(new CustomEvent('nativeOverlayClose'));
            } catch (_) {}
        }
    }

    async checkoutItem(productIdOrCartItemId, anchor = null) {
        const item = this.cart.find(i => (i.cartItemId || i.id) === productIdOrCartItemId);
        if (!item) {
            this.showInlineRestriction("Article introuvable dans le panier.", anchor);
            return;
        }

        if (window.AuthManager?.role === 'admin') {
            this.showInlineRestriction('Les administrateurs ne peuvent pas effectuer d’achat.', anchor);
            return;
        }

        const currentUserId = window.AuthManager?.user?.id;
        if (currentUserId && item.vendor_id && String(currentUserId) === String(item.vendor_id)) {
            if (window.showToast) window.showToast('Vous ne pouvez pas acheter votre propre produit.', 'danger');
            return;
        }

        const total = Number(item.price) * item.quantity;
        const description = `Achat de : ${item.title} (x${item.quantity})`;

        if (window.showCheckoutModal) {
            // Note: Frais de livraison logic will be integrated into the checkout modal directly in the future
            const customerInfo = await window.showCheckoutModal(description, total, 1, 999, true);
            if (!customerInfo) return; // Cancelled

            if (window.SupabaseAdapter) {
                const session = await window.SupabaseAdapter.getSession(3000);
                if (!session?.access_token) {
                    this.showInlineRestriction('Vous devez être connecté pour passer une commande.', anchor);
                    return;
                }
            }

            const { name, phone, city, email, lat, lng } = customerInfo;
            
            this.showInlineRestriction("Création de votre commande en cours...", anchor, 'info');

            let data = null;
            try {
                data = await window.ApiClient?.post('/orders', {
                    product_id: item.id,
                    variant_id: item.variant_id || null,
                    vendor_id: item.vendor_id || item.vendor,
                    quantity: item.quantity,
                    customer_phone: phone,
                    customer_name: name,
                    customer_city: city,
                    customer_email: email || null,
                    customer_lat: lat,
                    customer_lng: lng
                });
            } catch (orderErr) {
                this.showInlineRestriction(orderErr?.message || "L'article n'a pas pu être commandé.", anchor);
                return;
            }

            if (!data?.success) {
                console.error("Order error for item", item.id, data?.error);
                this.showInlineRestriction(data?.error || "L'article n'a pas pu être commandé.", anchor);
            } else {
                // Supprimer l'article du panier une fois la commande validée
                this.remove(productIdOrCartItemId);
                
                this.toggleCartUI(false);
                if (window.showOrderSuccessModal) {
                    window.showOrderSuccessModal();
                } else {
                    console.warn('[NewKet Cart] showOrderSuccessModal non disponible — commande validée sans animation.');
                }
            }
        } else {
            console.error("La fonction showCheckoutModal est introuvable.");
        }
    }

    renderCartItems() {
        const container = document.getElementById('cartItemsContainer');
        const totalEl = document.getElementById('cartTotalPrice');
        if (!container) return;

        const items = this.getItems();
        
        if (items.length === 0) {
            container.innerHTML = `
                <div class="flex flex-col items-center justify-center h-full text-gray-500 py-12">
                    <iconify-icon icon="solar:cart-large-minimalistic-linear" width="48" class="mb-4 opacity-50"></iconify-icon>
                    <p class="font-medium text-lg">Votre panier est vide</p>
                    <p class="text-sm mt-1">Commencez vos achats !</p>
                    ${document.documentElement.classList.contains('is-ios-capacitor') ? `
                    <button type="button" id="cartExploreCatalog" style="background:#0f172a;color:#fff;display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:12px 24px;border:0;border-radius:12px;font-weight:700;white-space:normal;cursor:pointer;" class="mt-6 btn-active-scale">Explorer le catalogue</button>
                    ` : `
                    <button onclick="window.CartManager._hideSlideOver(); window.location.href = window.resolvePath?.('catalog') || '/catalog';" style="background:#0f172a!important;color:#fff!important;display:inline-flex!important;align-items:center;justify-content:center;min-height:44px;white-space:normal;" class="mt-6 px-6 py-2 bg-slate-900 text-white rounded-xl font-bold btn-active-scale hover:bg-slate-800 transition-colors">
                        Explorer le catalogue
                    </button>`}
                </div>
            `;
            container.querySelector('#cartExploreCatalog')?.addEventListener('click', () => {
                this._hideSlideOver();
                window.location.href = window.resolvePath?.('catalog') || '/catalog';
            });
            if (totalEl) totalEl.innerHTML = this.formatCurrency(0);
            document.getElementById('cartCheckoutBtn')?.setAttribute('disabled', 'true');
            document.getElementById('cartCheckoutBtn')?.classList.add('opacity-50', 'cursor-not-allowed', 'pointer-events-none');
            return;
        }

        document.getElementById('cartCheckoutBtn')?.removeAttribute('disabled');
        document.getElementById('cartCheckoutBtn')?.classList.remove('opacity-50', 'cursor-not-allowed', 'pointer-events-none');

        let html = '<div class="space-y-4">';
        items.forEach(item => {
            const priceFormatted = this.formatCurrency(item.price);
            const resolvedImage = this.resolveItemImage(item);
            html += `
                <div class="flex gap-4 p-3 bg-white rounded-2xl border border-gray-100 shadow-sm relative">
                    <div class="w-20 h-20 bg-gray-50 rounded-xl overflow-hidden shrink-0 flex items-center justify-center">
                        <img src="${resolvedImage}" alt="${item.title}" class="w-full h-full object-cover" onerror="this.src='https://res.cloudinary.com/dzhnphyp3/image/upload/f_auto,q_auto/v1782572380/newket_assets/frontend/src/assets/Images/default.jpg'">
                    </div>
                    <div class="flex-1 flex flex-col justify-between py-1">
                        <div class="pr-6">
                            <h4 class="text-sm font-bold text-gray-900 line-clamp-1">${item.title}</h4>
                            <p class="text-xs text-gray-500 mt-0.5">${item.vendor || 'NewKet'}</p>
                            ${item.variant_attributes ? `<p class="text-xs text-blue-600 mt-1">Option: ${item.variant_attributes.value || 'Sélectionnée'}</p>` : ''}
                        </div>
                        <div class="flex items-center justify-between mt-2 mb-2">
                            <div class="font-black text-slate-900 text-sm">${priceFormatted}</div>
                            <div class="flex items-center gap-2 bg-gray-50 rounded-lg p-1 border border-gray-100">
                                <button onclick="window.CartManager.updateQuantity('${item.cartItemId || item.id}', ${item.quantity - 1})" class="w-6 h-6 flex items-center justify-center rounded-md bg-white shadow-sm hover:bg-gray-100 text-gray-700 font-bold text-lg">
                                    -
                                </button>
                                <span class="text-xs font-bold w-4 text-center">${item.quantity}</span>
                                <button onclick="window.CartManager.updateQuantity('${item.cartItemId || item.id}', ${item.quantity + 1})" class="w-6 h-6 flex items-center justify-center rounded-md bg-white shadow-sm hover:bg-gray-100 text-gray-700 font-bold text-lg">
                                    +
                                </button>
                            </div>
                        </div>
                        <button onclick="window.CartManager.checkoutItem('${item.cartItemId || item.id}', this)" class="w-full mt-1 bg-slate-900 text-white py-2 rounded-lg text-[11px] font-bold uppercase tracking-wider flex items-center justify-center gap-2 hover:bg-slate-800 transition-colors shadow-sm">
                            <iconify-icon icon="solar:wallet-bold" width="14"></iconify-icon> Payer cet article
                        </button>
                    </div>
                    <button onclick="window.CartManager.remove('${item.cartItemId || item.id}')" class="absolute top-3 right-3 text-gray-400 hover:text-red-500 hover:bg-red-50 p-1.5 rounded-lg transition-colors">
                        <iconify-icon icon="solar:trash-bin-trash-bold" width="18"></iconify-icon>
                    </button>
                </div>
            `;
        });
        html += '</div>';
        
        container.innerHTML = html;
        if (totalEl) {
            totalEl.innerHTML = this.formatCurrency(this.getTotalPrice());
        }
    }

    formatCurrency(amount) {
        if (window.CurrencyManager && window.CurrencyManager.formatPrice) {
            return window.CurrencyManager.formatPrice(amount);
        }
        return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'USD' }).format(amount || 0);
    }

    injectCartUI() {
        if (document.getElementById('cartSlideOver')) return;

        const cartHtml = `
            <!-- Cart Overlay -->
            <div id="cartOverlay" class="fixed inset-0 bg-black/50 backdrop-blur-sm z-[10000] opacity-0 pointer-events-none transition-opacity duration-300" onclick="window.CartManager._hideSlideOver()"></div>
            
            <!-- Cart Slide-over -->
            <div id="cartSlideOver" role="dialog" aria-modal="true" aria-label="Panier" class="fixed top-0 right-0 h-full w-full bg-gray-50 transform translate-x-full transition-transform duration-300 ease-in-out shadow-2xl flex flex-col overscroll-contain" style="z-index: 1000000; height: 100dvh;">
                <!-- Header -->
                <div class="px-6 py-5 flex items-center justify-between shrink-0 bg-newket-header" style="border-bottom:1px solid rgba(255,255,255,0.1); padding-top: calc(1.25rem + env(safe-area-inset-top, 0px));">
                    <div class="flex items-center gap-3">
                        <div class="w-10 h-10 rounded-full text-white flex items-center justify-center" style="background:rgba(255,255,255,0.15);">
                            <iconify-icon icon="solar:cart-large-minimalistic-bold" width="20"></iconify-icon>
                        </div>
                        <h2 class="text-lg font-black uppercase tracking-widest text-white">Mon Panier</h2>
                        <div class="network-status-icon ${navigator.onLine ? 'hidden' : ''} flex items-center gap-2 text-red-500 bg-red-500/20 h-8 px-2 rounded-lg border border-red-500/30 ml-2" title="Vous êtes hors ligne">
                            <iconify-icon icon="mdi:wifi-off" width="16"></iconify-icon>
                            <span class="text-[9px] font-black uppercase tracking-widest text-white hidden sm:inline">Hors ligne</span>
                        </div>
                    </div>
                    <button id="cartCloseBtn" onclick="window.CartManager._hideSlideOver()" class="cart-close-btn p-2 rounded-xl text-white transition-colors btn-active-scale" aria-label="Fermer" title="Fermer" style="hover:background:rgba(255,255,255,0.1);">
                        <iconify-icon icon="solar:close-circle-linear" width="24"></iconify-icon>
                    </button>
                </div>
                
                <!-- Items list -->
                <div id="cartItemsContainer" class="flex-1 overflow-y-auto p-4 sm:p-6 overscroll-contain modal-scroll">
                    <!-- Items rendered here dynamically -->
                </div>
                
                <!-- Footer / Checkout -->
                <div class="cart-drawer-footer bg-white border-t border-gray-100 p-4 shrink-0 shadow-[0_-10px_20px_-10px_rgba(0,0,0,0.05)] text-center" style="padding-bottom: calc(0.75rem + env(safe-area-inset-bottom, 0px));">
                    <p class="text-[10px] text-gray-400">
                        <iconify-icon icon="solar:shield-check-bold" width="12" class="inline align-middle"></iconify-icon> 
                        Vos paiements sont sécurisés. Les frais de livraison seront calculés lors du paiement.
                    </p>
                </div>
            </div>
        `;
        
        document.body.insertAdjacentHTML('beforeend', cartHtml);
        
        // Setup initial listener for when currency might change
        window.addEventListener('currencyChanged', () => {
            if (!document.getElementById('cartSlideOver')?.classList.contains('translate-x-full')) {
                this.renderCartItems();
            }
        });
    }
}

window.CartManager = new CartManager();
window.addEventListener('DOMContentLoaded', () => {
    window.CartManager.init();
});
