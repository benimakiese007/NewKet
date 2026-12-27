if (!window.ComponentLoader) {

const isPublishPath = (path = window.location.pathname) => /\/publish(?:\.html)?\/?$/i.test(path);

/* NewKet EMarket Component Loader */

/**
 * Header HTML inlined to avoid CORS issues with file:// protocol.
 * When served via HTTP, fetch is used instead.
 */
const CATEGORY_NAV_HTML_TEMPLATE = ``;

const HEADER_HTML = `
    <!-- Main header container -->
    <nav class="bg-newket-header main-header newket-header-shell fixed top-0 w-full z-[100] transition-all duration-300" data-header-shell="main">
        <!-- Main header content (Logo, Search, Icons) -->
            <div class="header-content relative w-full px-4 sm:px-8 py-2 sm:py-2 flex flex-col sm:flex-row items-center justify-between gap-y-3 sm:gap-x-5 lg:gap-x-8">
            <!-- Top section for mobile: Menu, Centered Logo, Account -->
            <div class="header-brand-row grid grid-cols-3 items-center w-full sm:flex sm:w-auto sm:flex-none h-12 sm:h-auto sm:relative px-1 sm:px-0">
                <!-- Hamburger Menu (tous écrans) — col gauche -->
                <div class="flex items-center justify-start">
                    <button id="mobileMenuBtn" class="header-icon-button p-2 rounded-lg hover:bg-white/10 transition-colors btn-active-scale"
                        title="Menu" aria-label="Ouvrir le menu" aria-expanded="false" aria-controls="mobileMenu">
                        <iconify-icon icon="solar:hamburger-menu-linear" width="24" class="text-white"></iconify-icon>
                    </button>
                </div>

                <!-- Logo Section — col centre (parfaitement centré sur mobile, statique sur desktop) -->
                <div class="flex items-center justify-center sm:min-w-0 sm:justify-start">
                    <a href="{{ROOT}}" aria-label="Retour à l'accueil NewKet" title="Accueil NewKet" class="header-logo-link flex-shrink-0 flex items-center py-1 sm:static z-10 transition-transform duration-300">
                        <img src="{{ROOT}}Images/Logo_NewKet_Pour_Les_HEADERs_Only.png" alt="NewKet" width="320" height="96"
                            data-site-logo="header"
                            class="header-brand-image h-8 sm:h-14 w-auto object-contain"
                            onerror="this.src='{{ROOT}}Images/Logo_Header_Officiel_PNG.png'; this.onerror=null;">
                    </a>
                </div>

                <!-- Right Icons (Mobile) — col droite -->
                <div class="flex items-center gap-2 justify-end sm:hidden">
                    <!-- Offline Network Status Icon (Mobile) -->
                    <div class="network-status-icon hidden flex items-center justify-center text-red-500 bg-red-500/20 h-8 w-8 rounded-lg border border-red-500/30" style="display:none;" title="Vous êtes hors ligne">
                        <iconify-icon icon="mdi:wifi-off" width="18"></iconify-icon>
                    </div>

                    <!-- Search Icon (Mobile) — toggle la search bar -->
                    <button id="mobileHeaderSearchBtn"
                        type="button"
                        class="header-icon-button p-2 rounded-lg hover:bg-white/10 transition-colors btn-active-scale"
                        title="Rechercher" aria-label="Rechercher">
                        <iconify-icon icon="solar:magnifer-linear" width="22" class="text-white"></iconify-icon>
                    </button>
                </div>
            </div>

            <!-- Search Bar (Full width on mobile, centered on desktop) -->
            <div id="mobileSearchContainer" 
                class="header-search-row user-hidden-on-mobile sm:flex flex-none w-full sm:flex-[1_1_720px] sm:mx-4 lg:mx-8 relative group flex-row flex-nowrap gap-3 sm:gap-4 items-center min-w-0"
                style="max-width: 720px;">
                <div class="search-bar relative">
                    <!-- Category Selector -->
                    <div id="mobileSearchCategoryNativeShell" class="mobile-search-category-shell">
                        <select id="mobileSearchCategorySelect" class="mobile-search-category-native" aria-label="Choisir une catégorie">
                            <option value="all">Tout</option>
                            <!-- Dynamic Categories -->
                        </select>
                    </div>
                    <div id="searchCategoryBtn" class="search-category-btn" title="Choisir une catégorie">
                        <span id="selectedCategoryName">TOUT</span>
                        <iconify-icon icon="solar:alt-arrow-down-linear" width="14"></iconify-icon>
                        
                        <!-- Mini Dropdown for categories -->
                        <div id="searchCategoryMenu" class="hidden absolute top-full left-0 mt-2 w-48 bg-white rounded-xl shadow-2xl border border-gray-100 z-[100] overflow-hidden">
                            <div class="py-2" id="searchCategoryMenuList">
                                <button class="category-option w-full px-4 py-2 text-left text-[10px] font-black hover:bg-gray-50 uppercase tracking-widest text-slate-900 rounded-xl" data-value="all">Tout</button>
                                <!-- Dynamic Categories -->
                            </div>
                        </div>
                    </div>

                    <input type="text" id="searchInput" name="search" placeholder="Rechercher sur NewKet..." aria-label="Rechercher des produits"
                        class="search-input" autocomplete="off" spellcheck="false">
                        
                    <!-- 🧠 Bouton Google Lens -->
                        <label id="lens-btn" for="lens-input" role="button" tabindex="-1" aria-hidden="true" aria-label="Rechercher par image" class="lens-button hidden absolute right-2 top-1/2 -translate-y-1/2 items-center justify-center p-1.5 rounded-full hover:bg-slate-100 cursor-pointer transition-colors z-[100]" style="display:none !important;" title="Recherche par image (Google Lens)">
                            <iconify-icon icon="solar:camera-linear" width="18" class="text-white"></iconify-icon>
                        </label>
                    <input type="file" id="lens-input" accept="image/*" class="hidden">

                    <div id="searchSuggestions" class="search-suggestions"></div>
                </div>

                <!-- Publish Button (seller only - shown via JS) -->
                <a href="{{ROOT}}publish"
                    class="seller-ui-element shrink-0 bg-gray-900 text-white p-2 rounded-xl hover:bg-gray-800 transition-colors items-center justify-center publish-btn h-[44px] w-[44px] order-last btn-active-scale"
                    data-track-action="navigation:publish_click"
                    aria-label="Vendre un article"
                    title="Vendre un article"
                    style="display:none">
                    <iconify-icon icon="solar:add-circle-bold" width="22"></iconify-icon>
                </a>

                <!-- Cart Icon (Tablet) -->
                <button id="cartBtnTablet" onclick="window.CartManager && window.CartManager.toggleCartUI()" 
                    class="header-icon-button admin-hidden relative hidden items-center justify-center p-2 rounded-lg hover:bg-white/10 transition-colors btn-active-scale"
                    title="Panier" aria-label="Mon panier">
                    <iconify-icon icon="solar:cart-large-minimalistic-linear" width="22" class="text-white"></iconify-icon>
                    <span class="cart-badge absolute top-0 right-0 bg-red-500 text-white text-[9px] rounded-full flex items-center justify-center font-bold" style="display:none; width:14px; height:14px;">0</span>
                </button>

                <!-- Account Icon (Tablet) -->
                <a id="accountLinkTablet" href="{{ROOT}}{{ACCOUNT_PATH}}" class="header-icon-button relative hidden items-center justify-center p-2 rounded-lg hover:bg-white/10 transition-colors btn-active-scale"
                    title="Compte" aria-label="Mon compte">
                    <iconify-icon icon="solar:user-linear" width="22" class="text-white"></iconify-icon>
                </a>
            </div>

            <!-- Desktop Icons (Notifications, Favorites, Account) -->
            <div class="header-actions hidden sm:flex items-center gap-3 shrink-0">
                <!-- Currency Toggle (Desktop) -->
                <div class="hidden lg:flex items-center">
                    <div class="currency-switch-segmented scale-90 origin-right" id="desktopCurrencyToggle" data-active="CDF" title="Devise d'affichage">
                        <div class="segmented-track">
                            <div class="segmented-handle"></div>
                            <span class="segmented-label" data-currency="USD">USD</span>
                            <span class="segmented-label" data-currency="CDF">CDF</span>
                        </div>
                    </div>
                </div>

                <!-- Offline Network Status Icon (Desktop) -->
                <div class="network-status-icon hidden flex items-center gap-2 text-red-500 bg-red-500/20 h-10 px-3 rounded-xl border border-red-500/30" style="display:none;" title="Vous êtes hors ligne">
                    <iconify-icon icon="mdi:wifi-off" width="20"></iconify-icon>
                    <span class="text-[10px] font-black uppercase tracking-widest text-white">Hors ligne</span>
                </div>

                <!-- Notifications -->
                <button onclick="event.preventDefault(); window.NotificationManager?.toggleUI ? window.NotificationManager.toggleUI() : window.DrawersManager?.toggleNotifications()"
                    class="header-icon-button relative p-2 rounded-lg hover:bg-white/10 transition-colors btn-active-scale"
                    title="Notifications" aria-label="Voir les notifications">
                    <iconify-icon icon="solar:bell-linear" width="22" class="text-white"></iconify-icon>
                    <span
                        class="notification-badge absolute -top-0.5 -right-0.5 bg-red-500 text-white text-[10px] rounded-full flex items-center justify-center font-bold shadow-sm"
                        style="display:none; width:18px; height:18px; min-width: 18px;">0</span>
                </button>

                <!-- Favorites -->
                <button onclick="event.preventDefault(); window.FavoritesManager?.toggleUI ? window.FavoritesManager.toggleUI() : window.DrawersManager?.toggleFavorites()" class="header-icon-button admin-hidden relative p-2 rounded-lg hover:bg-white/10 transition-colors btn-active-scale"
                    title="Favoris" aria-label="Voir les favoris">
                    <iconify-icon icon="solar:heart-linear" width="22" class="text-white"></iconify-icon>
                    <span
                        class="favorites-badge absolute -top-0.5 -right-0.5 bg-gray-900 text-white text-xs rounded-full flex items-center justify-center font-medium"
                        style="display:none; font-size:10px; width:18px; height:18px;">0</span>
                </button>

                <!-- Cart -->
                <button onclick="window.CartManager && window.CartManager.toggleCartUI()" class="header-icon-button admin-hidden relative p-2 rounded-lg hover:bg-white/10 transition-colors btn-active-scale"
                    title="Panier" aria-label="Voir le panier">
                    <iconify-icon icon="solar:cart-large-minimalistic-linear" width="22" class="text-white"></iconify-icon>
                    <span
                        class="cart-badge absolute -top-0.5 -right-0.5 bg-red-500 text-white text-xs rounded-full flex items-center justify-center font-medium"
                        style="display:none; font-size:10px; width:18px; height:18px;">0</span>
                </button>

                <!-- Account -->
                <a href="{{ROOT}}{{ACCOUNT_PATH}}" class="header-icon-button relative p-2 rounded-lg hover:bg-white/10 transition-colors btn-active-scale"
                    title="Compte" id="accountLink" aria-label="Mon compte">
                    <iconify-icon icon="solar:user-linear" width="22" class="text-white"></iconify-icon>
                </a>
            </div>
        </div>

        <!-- Global Search Overlay -->
        <div id="searchOverlay" class="search-overlay"></div>

            </div>
    </nav>

<!-- Mobile Menu Sidebar -->
<div id="mobileOverlay"
    class="fixed inset-0 bg-black/50 opacity-0 pointer-events-none transition-opacity duration-300" style="z-index: 9000;" aria-hidden="true"
    onclick="window.closeMobileMenu && window.closeMobileMenu(true)">
</div>
<div id="mobileMenu" class="fixed top-0 left-0 bottom-0 bg-white flex flex-col" style="z-index: 10000;" role="dialog" aria-modal="true" aria-hidden="true" aria-label="Navigation mobile">
    <div class="mobile-menu-header px-4 pb-2 flex items-center justify-between text-white" style="padding-top: max(0.5rem, env(safe-area-inset-top));">
        <a href="{{ROOT}}" aria-label="Retour à l'accueil NewKet" class="flex-shrink-0 flex items-center mt-1">
            <img src="{{ROOT}}Images/Logo_NewKet_Pour_Les_HEADERs_Only.png" alt="NewKet" width="160" height="48"
                class="h-8 w-auto object-contain"
                onerror="this.src='{{ROOT}}Images/Logo_Header_Officiel_PNG.png'; this.onerror=null;">
        </a>
        <button id="closeMobileMenu" class="p-1 transition-all btn-active-scale rounded-xl -mr-2 mt-1" aria-label="Fermer le menu">
            <iconify-icon icon="solar:close-circle-bold" width="32" class="text-white"></iconify-icon>
        </button>
    </div>

    <div class="flex-1 overflow-y-auto pt-1 pb-6" style="padding-bottom: calc(1.5rem + env(safe-area-inset-bottom));">
        <!-- Guest Call to Action -->
        <div id="mobileGuestCTA" class="px-4 mb-6">
            <a href="{{ROOT}}login" class="flex flex-row items-center gap-3 p-4 bg-slate-900 text-white rounded-[1.5rem] text-left group transition-all hover:bg-slate-800">
                <div class="w-10 h-10 bg-white/10 rounded-full flex items-center justify-center shrink-0 group-hover:scale-110 transition-transform">
                    <iconify-icon icon="solar:user-bold" width="20"></iconify-icon>
                </div>
                <div class="flex-1 flex flex-col items-start min-w-0">
                    <div class="text-sm font-bold truncate w-full">Compte NewKet</div>
                    <div class="text-[10px] text-white/60 font-medium mt-0.5 leading-tight line-clamp-2">Connectez-vous pour voir vos favoris et vos commandes.</div>
                </div>
                <div class="w-10 h-10 bg-white text-slate-900 rounded-xl flex items-center justify-center shrink-0 shadow-sm group-hover:bg-gray-100 transition-colors">
                    <iconify-icon icon="solar:login-3-bold" width="20"></iconify-icon>
                </div>
            </a>
        </div>

        <!-- Logged User Call to Action -->
        <div id="mobileLoggedCTA" class="px-4 mb-6" style="display: none;">
            <a id="mobileLoggedLink" href="{{ROOT}}customer-dashboard" class="flex flex-row items-center gap-3 p-4 bg-slate-900 text-white rounded-[1.5rem] text-left group transition-all hover:bg-slate-800 shadow-xl">
                <div class="w-10 h-10 shrink-0 bg-white/10 rounded-full flex items-center justify-center group-hover:scale-105 transition-transform overflow-hidden border-2 border-white/20 shadow-md">
                    <img id="mobileLoggedAvatar" src="" alt="Avatar" class="w-full h-full object-cover hidden" referrerpolicy="no-referrer" crossorigin="anonymous">
                    <iconify-icon id="mobileLoggedIcon" icon="solar:user-bold" width="20" class="text-white hidden"></iconify-icon>
                </div>
                <div class="flex-1 flex flex-col items-start min-w-0">
                    <div id="mobileLoggedName" class="text-sm font-bold leading-tight truncate w-full">Mon Compte</div>
                    <div id="mobileLoggedRole" class="text-[10px] text-white/50 font-medium uppercase tracking-widest mt-0.5 truncate w-full">Membre NewKet</div>
                </div>
                <div class="w-10 h-10 bg-white/10 text-white border border-white/20 rounded-xl flex items-center justify-center shrink-0 hover:bg-white hover:text-slate-900 transition-colors group-hover:scale-105">
                    <iconify-icon icon="solar:alt-arrow-right-bold" width="20"></iconify-icon>
                </div>
            </a>
        </div>

        <div class="mobile-menu-shortcuts px-4 mb-6">
            <div class="mobile-menu-shortcuts-grid">
                <a href="{{ROOT}}catalog" class="mobile-menu-shortcut-card">
                    <iconify-icon icon="solar:shop-linear" width="20"></iconify-icon>
                    <span>Catalogue</span>
                </a>
                <a href="{{ROOT}}shops" class="mobile-menu-shortcut-card">
                    <iconify-icon icon="solar:shop-2-linear" width="20"></iconify-icon>
                    <span>Boutiques</span>
                </a>
                <a href="{{ROOT}}publish" class="mobile-menu-shortcut-card publish-btn seller-ui-element" data-track-action="navigation:publish_click" style="display:none">
                    <iconify-icon icon="solar:add-circle-bold" width="20"></iconify-icon>
                    <span>Vendre</span>
                </a>
                <a href="{{ROOT}}favorites" onclick="if (!window.location.pathname.includes('/favorites')) { event.preventDefault(); window.closeMobileMenu?.(true); window.SidebarManager?.close?.(); window.DrawersManager?.openFavorites(); }" class="mobile-menu-shortcut-card admin-hidden">
                    <iconify-icon icon="solar:heart-linear" width="20"></iconify-icon>
                    <span>Favoris</span>
                </a>
                <a id="mobileNotificationsShortcut" href="{{ROOT}}notifications" onclick="if (!window.location.pathname.includes('/notifications')) { event.preventDefault(); window.closeMobileMenu?.(true); window.SidebarManager?.close?.(); window.DrawersManager?.openNotifications(); }" class="mobile-menu-shortcut-card" style="display:none">
                    <iconify-icon icon="solar:bell-linear" width="20"></iconify-icon>
                    <span>Notifications</span>
                    <span class="notification-badge bg-gray-900 text-white text-[10px] px-1.5 py-0.5 rounded-full hidden absolute top-2 right-2">0</span>
                </a>
            </div>
        </div>

        <div class="mobile-menu-sections-grid px-4 mb-6">
            <div class="mobile-menu-sections-left">
            <h3 class="mobile-menu-section-title">Catégories</h3>
            <nav class="flex flex-col gap-1">
                <a href="{{ROOT}}catalog?category=Femme"
                    class="mobile-menu-link flex items-center gap-3 px-4 py-3.5 rounded-xl hover:bg-gray-100/50 text-gray-700 font-medium transition-all active:scale-[0.98]">
                    <iconify-icon icon="solar:user-circle-linear" width="20"></iconify-icon> Femme
                </a>
                <a href="{{ROOT}}catalog?category=Homme"
                    class="mobile-menu-link flex items-center gap-3 px-4 py-3.5 rounded-xl hover:bg-gray-100/50 text-gray-700 font-medium transition-all active:scale-[0.98]">
                    <iconify-icon icon="solar:user-rounded-linear" width="20"></iconify-icon> Homme
                </a>
                <a href="{{ROOT}}catalog?category=Tech%20%26%20Gadgets"
                    class="mobile-menu-link flex items-center gap-3 px-4 py-3.5 rounded-xl hover:bg-gray-100/50 text-gray-700 font-medium transition-all active:scale-[0.98]">
                    <iconify-icon icon="solar:laptop-minimalistic-linear" width="20"></iconify-icon> Tech & Gadgets
                </a>
                <a href="{{ROOT}}catalog?category=HIGH-TECH"
                    class="mobile-menu-link flex items-center gap-3 px-4 py-3.5 rounded-xl hover:bg-gray-100/50 text-gray-700 font-medium transition-all active:scale-[0.98]">
                    <iconify-icon icon="solar:cpu-linear" width="20"></iconify-icon> HIGH-TECH
                </a>
                <a href="{{ROOT}}catalog?category=Art%20de%20vivre"
                    class="mobile-menu-link flex items-center gap-3 px-4 py-3.5 rounded-xl hover:bg-gray-100/50 text-gray-700 font-medium transition-all active:scale-[0.98]">
                    <iconify-icon icon="solar:sofa-linear" width="20"></iconify-icon> Art de vivre
                </a>
                <a href="{{ROOT}}catalog?promo=true"
                    class="mobile-menu-link flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-gray-50 text-red-600 font-bold">
                    <iconify-icon icon="solar:fire-bold" width="20"></iconify-icon> Promos
                </a>
            </nav>
            </div>

            <div class="mobile-menu-sections-right">



            <div class="header-quick-links mb-6 border-t border-gray-50 pt-6">
                <h3 class="mobile-menu-section-title">Liens utiles</h3>
                <nav class="flex flex-col gap-1">
                    <a href="{{ROOT}}support"
                        class="mobile-menu-link flex items-center gap-3 px-4 py-3.5 rounded-xl hover:bg-gray-100/50 text-gray-700 font-medium transition-all active:scale-[0.98]">
                        <iconify-icon icon="solar:help-bold" width="20"></iconify-icon> Support
                    </a>
                    <a href="{{ROOT}}faq"
                        class="mobile-menu-link flex items-center gap-3 px-4 py-3.5 rounded-xl hover:bg-gray-100/50 text-gray-700 font-medium transition-all active:scale-[0.98]">
                        <iconify-icon icon="solar:question-circle-bold" width="20"></iconify-icon> FAQ
                    </a>
                </nav>
            </div>
            </div>
        </div>

            <div class="px-4 mt-auto border-t border-gray-50 pt-5 pb-6">
                <div class="p-4 bg-gray-50 rounded-2xl mb-4">
                    <p class="text-xs text-gray-500 mb-3 font-semibold">Devise d'affichage</p>
                <div class="currency-switch-segmented origin-left" id="mobileCurrencyToggle" data-active="CDF" role="group" aria-label="Choix de la devise">
                    <div class="segmented-track">
                        <div class="segmented-handle"></div>
                        <span class="segmented-label" data-currency="USD">USD</span>
                        <span class="segmented-label" data-currency="CDF">CDF</span>
                    </div>
                </div>
            </div>
            
            <!-- Logout Button (Authenticated Only) -->
            <button id="mobileLogoutBtn" data-action="logout" style="display: none;"
                class="flex items-center justify-center gap-2 w-full px-4 py-4 rounded-2xl bg-red-50 hover:bg-red-100 text-red-600 font-bold transition-all active:scale-[0.98]">
                <iconify-icon icon="solar:logout-linear" width="20"></iconify-icon> Se déconnecter
            </button>
        </div>
    </div>
</div>`;

const FOOTER_HTML = `<!-- NewKet Footer Component -->
<footer class="bg-newket-footer newket-footer-shell text-white mt-16 pt-10 pb-7 border-t border-gray-800" style="margin-top: 4rem; padding-top: 2.5rem; padding-bottom: calc(70px + env(safe-area-inset-bottom, 0px));">
    <div class="max-w-7xl mx-auto px-4 sm:px-6">
        <div class="grid grid-cols-1 lg:grid-cols-10 gap-8 mb-10">
            <div class="lg:col-span-4 space-y-4">
                <div class="flex items-center justify-center lg:justify-start">
                    <img src="https://res.cloudinary.com/dzhnphyp3/image/upload/c_limit,w_400,f_auto,q_auto/v1782572389/newket_assets/frontend/src/assets/Images/logo-newket.png" alt="NewKet" width="320" height="128" data-site-logo="footer" class="h-20 sm:h-24 lg:h-28 w-auto object-contain">
                </div>
                <p class="text-gray-400 text-sm leading-relaxed max-w-md">
                    L'excellence de la marketplace moderne. Découvrez une sélection rigoureuse d'articles de luxe et profitez d'une expérience shopping sans compromis.
                </p>
                <div class="space-y-2 text-sm text-gray-400">
                    <a href="tel:+243990924254" class="flex items-center gap-2 hover:text-white transition-colors">
                        <iconify-icon icon="solar:phone-calling-linear" width="18"></iconify-icon>
                        <span>+243990924254</span>
                    </a>
                    <a href="mailto:newketmarket@gmail.com" onclick="if(window.copyAndAnimateButton) { window.copyAndAnimateButton(event, 'newketmarket@gmail.com'); } else if(window.copyTextToClipboard) { window.copyTextToClipboard('newketmarket@gmail.com'); }" class="flex items-center gap-2 hover:text-white transition-colors break-all" title="Cliquer pour envoyer un email (ou copier l'adresse)">
                        <iconify-icon icon="solar:letter-linear" width="18"></iconify-icon>
                        <span>newketmarket@gmail.com</span>
                    </a>
                </div>
                <div class="flex items-center gap-4">
                    <a data-social-link="instagram" href="https://www.instagram.com/benimakiese007" target="_blank" rel="noopener noreferrer" aria-label="NewKet sur Instagram" class="w-10 h-10 rounded-full border border-white/10 flex items-center justify-center hover:bg-white hover:text-black transition-all duration-300"><iconify-icon icon="line-md:instagram" width="20"></iconify-icon></a>
                    <a data-social-link="facebook" href="https://www.facebook.com/Benimakiese007" target="_blank" rel="noopener noreferrer" aria-label="NewKet sur Facebook" class="w-10 h-10 rounded-full border border-white/10 flex items-center justify-center hover:bg-white hover:text-black transition-all duration-300"><iconify-icon icon="line-md:facebook" width="20"></iconify-icon></a>
                    <a data-social-link="x" href="https://x.com/lephoenixman" target="_blank" rel="noopener noreferrer" aria-label="NewKet sur X" class="w-10 h-10 rounded-full border border-white/10 flex items-center justify-center hover:bg-white hover:text-black transition-all duration-300"><iconify-icon icon="line-md:twitter-x" width="20"></iconify-icon></a>
                    <a data-social-link="linkedin" href="https://www.linkedin.com/company/newket" target="_blank" rel="noopener noreferrer" aria-label="NewKet sur LinkedIn" class="w-10 h-10 rounded-full border border-white/10 flex items-center justify-center hover:bg-white hover:text-black transition-all duration-300"><iconify-icon icon="line-md:linkedin" width="20"></iconify-icon></a>
                </div>
            </div>
            <div class="lg:col-span-2 space-y-4">
                <h4 class="text-sm font-bold uppercase tracking-widest text-white/90">Services</h4>
                <ul class="space-y-4">
                    <li><a href="{{ROOT}}about" class="text-gray-400 hover:text-white text-sm transition-colors">À propos de nous</a></li>
                    <li><a href="{{ROOT}}seller" class="text-gray-400 hover:text-white text-sm transition-colors">Devenir Vendeur</a></li>
                    <li><a href="{{ROOT}}support" class="text-gray-400 hover:text-white text-sm transition-colors">Support Technique</a></li>
                    <li><a href="{{ROOT}}faq" class="text-gray-400 hover:text-white text-sm transition-colors">FAQ</a></li>
                    {{AUTH_ONLY_START}}<li><a href="{{ROOT}}publish" class="text-gray-400 hover:text-white text-sm transition-colors publish-btn" data-track-action="navigation:publish_click">Vendre un article</a></li>{{AUTH_ONLY_END}}
                </ul>
            </div>
            <div class="lg:col-span-4 space-y-4">
                <h4 class="text-sm font-bold uppercase tracking-widest text-white/90">Inspiration & Offres</h4>
                <p class="text-gray-400 text-sm">Inscrivez-vous pour recevoir nos sélections exclusives et avant-premières.</p>
                <form id="newsletterForm" class="group flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 sm:relative" onsubmit="event.preventDefault(); if (window.handleNewsletterSubmit) { window.handleNewsletterSubmit(event); } else { const msg = this.querySelector('#newsletterMsg'); if (msg) { msg.textContent = 'Merci pour votre inscription !'; msg.className = 'text-xs w-full sm:absolute sm:-bottom-6 sm:left-0 mt-1 sm:mt-2 text-emerald-300'; } }"> 
                    <input id="newsletterEmail" name="newsletterEmail" type="email" placeholder="Votre email" autocomplete="email" class="w-full sm:flex-1 bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-white/30 transition-all">
                    <button id="newsletterBtn" type="submit" class="w-full sm:w-auto bg-white text-black text-xs font-bold uppercase px-5 py-3 rounded-lg hover:bg-gray-200 transition-colors whitespace-nowrap">S'inscrire</button>
                    <div id="newsletterMsg" class="hidden text-xs w-full sm:absolute sm:-bottom-6 sm:left-0 mt-1 sm:mt-2"></div>
                </form>
            </div>
        </div>
        <!-- Payment Methods -->
        <div class="flex flex-col items-center gap-3 mb-8 pt-6 border-t border-white/5">
            <span class="text-gray-400 text-[10px] font-bold uppercase tracking-widest">Paiements acceptés</span>
            <div class="flex flex-wrap justify-center items-center gap-4">
                <img src="{{ROOT}}Images/Orange-Money.png" alt="Orange Money" title="Orange Money" style="height:28px; width:auto; object-fit:contain;" loading="lazy">
                <img src="{{ROOT}}Images/airtel-money.png" alt="Airtel Money" title="Airtel Money" style="height:28px; width:auto; object-fit:contain;" loading="lazy">
                <img src="{{ROOT}}Images/m-pesa.png" alt="M-Pesa" title="M-Pesa" style="height:28px; width:auto; object-fit:contain;" loading="lazy">
                <img src="{{ROOT}}Images/afri-money.png" alt="Afri Money" title="Afri Money" style="height:44px; width:auto; object-fit:contain;" loading="lazy">
                <img src="{{ROOT}}Images/mastercard.svg" alt="Mastercard" title="Mastercard" style="height:28px; width:auto; object-fit:contain;" loading="lazy">
                <img src="{{ROOT}}Images/visa.svg" alt="Visa" title="Visa" style="height:22px; width:auto; object-fit:contain;" loading="lazy">
            </div>
        </div>
        <div class="flex flex-col md:flex-row justify-between items-center gap-5">
            <p class="text-gray-500 text-[10px] font-bold uppercase tracking-[0.2em]">© 2026 NEWKET — Expérience Luxe</p>
            <div class="flex flex-wrap justify-center items-center gap-4 sm:gap-6">
                <a href="{{ROOT}}mentions-legales" class="text-gray-500 hover:text-white text-[10px] font-bold uppercase tracking-widest transition-colors">Mentions légales</a>
                <a href="{{ROOT}}terms" class="text-gray-500 hover:text-white text-[10px] font-bold uppercase tracking-widest transition-colors">CGV</a>
                <a href="{{ROOT}}privacy" class="text-gray-500 hover:text-white text-[10px] font-bold uppercase tracking-widest transition-colors">Confidentialité</a>
            </div>
        </div>
    </div>
</footer>`;

const MINIMAL_HEADER_HTML = `<!-- NewKet Minimal Header Component -->
<nav class="bg-newket-header main-header newket-header-shell fixed top-0 w-full z-[100] transition-all duration-300" data-header-shell="minimal">
    <div class="relative flex h-16 sm:h-20 items-center justify-center">
    <a href="{{ROOT}}" class="flex items-center group py-2" title="Retour à l'accueil">
        <img src="{{ROOT}}Images/Logo_NewKet_Pour_Les_HEADERs_Only.png" alt="NewKet" width="320" height="96" class="header-brand-image h-8 sm:h-14 w-auto object-contain transition-transform group-hover:scale-105" onerror="this.src='{{ROOT}}Images/Logo_Header_Officiel_PNG.png'; this.onerror=null;">
    </a>
    <div class="absolute right-4 items-center hidden sm:flex text-white/40">
        <iconify-icon icon="solar:lock-password-bold" width="18"></iconify-icon>
        <span class="text-[10px] uppercase font-bold tracking-widest ml-1">Sécurisé</span>
    </div>
    </div>
</nav>`;

const isIOSCapacitor = () => {
    try {
        return !!(window.Capacitor && (
            typeof window.Capacitor.isNativePlatform === 'function'
                ? window.Capacitor.isNativePlatform()
                : window.Capacitor.isNative
        ) && window.Capacitor.getPlatform?.() === 'ios');
    } catch (e) {
        return false;
    }
};

const isAndroidCapacitor = () => {
    try {
        return !!(window.Capacitor && (
            typeof window.Capacitor.isNativePlatform === 'function'
                ? window.Capacitor.isNativePlatform()
                : window.Capacitor.isNative
        ) && window.Capacitor.getPlatform?.() === 'android');
    } catch (e) {
        return false;
    }
};

/**
 * Single source of truth for Team 1 (Capacitor iOS 26+ Liquid Glass)
 * vs Team 2 (iOS < 26, Android, PWA, Web).
 * Set synchronously at document start by SceneDelegate.swift (WKUserScript).
 */
const isLiquidGlassIOS = () => {
    try {
        if (!isIOSCapacitor()) return false;
        return window.__NEWKET_LIQUID_GLASS__ === true ||
            document.documentElement.classList.contains('is-liquid-glass');
    } catch (e) {
        return false;
    }
};
window.isLiquidGlassIOS = isLiquidGlassIOS;

const getBottomNavHTML = (role, isGuest = false) => {
    const isSeller = role === 'seller' || role === 'supplier';
    const isAdmin  = role === 'admin';
    const useLiquidGlass = isLiquidGlassIOS();

    // ── Item 3 : Boutiques pour TOUS les comptes (clients, vendeurs, admins) ──
    const item3_lg = `<a href="{{ROOT}}shops" data-bottom-nav-item="shops" class="nav-item flex flex-1 flex-col items-center justify-center gap-1 transition-all active:scale-95" aria-label="Boutiques">
        <iconify-icon icon="solar:shop-2-linear" width="22"></iconify-icon>
        <span class="text-[9px] font-medium tracking-wide">Boutiques</span>
    </a>`;

    const item3_std = `<a href="{{ROOT}}shops" data-bottom-nav-item="shops" class="nav-item relative z-10 flex flex-1 flex-col items-center justify-center gap-[3px] text-gray-500 font-medium text-[10px] py-2 px-1 transition-colors" aria-label="Boutiques">
        <iconify-icon icon="solar:shop-2-linear" width="22"></iconify-icon>
        <span>Boutiques</span>
    </a>`;

    

    // ── Item 4 : Notifs (admin) | Panier→login (invité) | Panier→drawer (buyer/seller) ──
    const item4_lg = isAdmin
        ? `<a href="{{ROOT}}notifications" data-bottom-nav-item="notifications" class="nav-item relative flex flex-1 flex-col items-center justify-center gap-1 transition-all active:scale-95" aria-label="Notifications">
        <div class="relative flex items-center justify-center">
            <iconify-icon icon="solar:bell-linear" width="22"></iconify-icon>
            <span class="notification-badge absolute -top-1 -right-2 bg-red-500 text-white text-[9px] rounded-full flex items-center justify-center font-bold" style="display:none; width:16px; height:16px;">0</span>
        </div>
        <span class="text-[9px] font-medium tracking-wide">Notifs</span>
    </a>`
        : isGuest
        ? `<a href="{{ROOT}}login" data-bottom-nav-item="cart" class="nav-item flex flex-1 flex-col items-center justify-center gap-1 transition-all active:scale-95" aria-label="Panier">
        <iconify-icon icon="solar:cart-large-minimalistic-linear" width="22"></iconify-icon>
        <span class="text-[9px] font-medium tracking-wide">Panier</span>
    </a>`
        : `<a href="#" data-bottom-nav-item="cart" onclick="event.preventDefault(); window.CartManager && window.CartManager.toggleCartUI();" class="nav-item relative flex flex-1 flex-col items-center justify-center gap-1 transition-all active:scale-95" aria-label="Panier">
        <iconify-icon icon="solar:cart-large-minimalistic-linear" width="22"></iconify-icon>
        <span class="cart-badge absolute -top-1 right-1 bg-red-500 text-white text-[9px] rounded-full flex items-center justify-center font-bold" style="display:none; width:16px; height:16px;">0</span>
        <span class="text-[9px] font-medium tracking-wide">Panier</span>
    </a>`;

    const item4_std = isAdmin
        ? `<a href="{{ROOT}}notifications" data-bottom-nav-item="notifications" class="nav-item relative z-10 flex flex-1 flex-col items-center justify-center gap-[3px] text-gray-500 font-medium text-[10px] py-2 px-1 transition-colors" aria-label="Notifications">
            <div class="relative flex items-center justify-center">
                <iconify-icon icon="solar:bell-linear" width="22"></iconify-icon>
                <span class="notification-badge absolute -top-1 -right-2 bg-red-500 text-white text-[9px] rounded-full flex items-center justify-center font-bold" style="display:none; width:16px; height:16px;">0</span>
            </div>
            <span>Notifs</span>
        </a>`
        : isGuest
        ? `<a href="{{ROOT}}login" data-bottom-nav-item="cart" class="nav-item relative z-10 flex flex-1 flex-col items-center justify-center gap-[3px] text-gray-500 font-medium text-[10px] py-2 px-1 transition-colors" aria-label="Panier">
            <iconify-icon icon="solar:cart-large-minimalistic-linear" width="22"></iconify-icon>
            <span>Panier</span>
        </a>`
        : `<a href="#" data-bottom-nav-item="cart" onclick="event.preventDefault(); window.CartManager && window.CartManager.toggleCartUI();" class="nav-item relative z-10 flex flex-1 flex-col items-center justify-center gap-[3px] text-gray-500 font-medium text-[10px] py-2 px-1 transition-colors" aria-label="Panier">
            <div class="relative flex items-center justify-center">
                <iconify-icon icon="solar:cart-large-minimalistic-linear" width="22"></iconify-icon>
                <span class="cart-badge absolute -top-1 -right-2 bg-red-500 text-white text-[9px] rounded-full flex items-center justify-center font-bold" style="display:none; width:16px; height:16px;">0</span>
            </div>
            <span>Panier</span>
        </a>`;

    // ── Liquid Glass (iOS Capacitor : Tab bar 100% native SwiftUI) ─────────
    if (useLiquidGlass) {
        return '<!-- Native SwiftUI TabView Active on iOS -->';
    }

    // ── Standard (Web / PWA / Android) ─────────────────────────────────────
    return `<!-- Standard Mobile Bottom Navbar (Web / PWA / Android) -->
<nav id="mobileBottomNav" class="standard-bottom-nav fixed bottom-0 left-0 right-0 z-50 bg-white/95 backdrop-blur-md border-t border-gray-200/60 sm:hidden transition-transform duration-300" style="padding-bottom: env(safe-area-inset-bottom, 0px); box-shadow: 0 -4px 20px rgba(0, 0, 0, 0.08);">
    <div class="relative flex items-stretch justify-around h-[62px] overflow-hidden">
        <a href="{{ROOT}}" data-bottom-nav-item="home" class="nav-item relative z-10 flex flex-1 flex-col items-center justify-center gap-[3px] text-gray-500 font-medium text-[10px] py-2 px-1 transition-colors" aria-label="Accueil">
            <iconify-icon icon="solar:home-smile-linear" width="22"></iconify-icon>
            <span>Accueil</span>
        </a>
        <a href="{{ROOT}}catalog" data-bottom-nav-item="catalog" class="nav-item relative z-10 flex flex-1 flex-col items-center justify-center gap-[3px] text-gray-500 font-medium text-[10px] py-2 px-1 transition-colors" aria-label="Catalogue">
            <iconify-icon icon="solar:shop-linear" width="22"></iconify-icon>
            <span>Catalogue</span>
        </a>
        ${item3_std}
        ${item4_std}
        <a id="accountLinkMobileBottom" href="{{ROOT}}{{ACCOUNT_PATH}}" data-bottom-nav-item="account" class="nav-item relative z-10 flex flex-1 flex-col items-center justify-center gap-[3px] text-gray-500 font-medium text-[10px] py-2 px-1 transition-colors" aria-label="Compte">
            <iconify-icon icon="solar:user-linear" width="22"></iconify-icon>
            <span>Compte</span>
        </a>
    </div>
</nav>`;
};

const ComponentLoader = {
    async init() {
        // Early orientation init
        try { this.initOrientationNotice(); } catch (_) {}
        try { this.initGlobalModalVisibilitySync(); } catch (_) {}

        if (window.componentsLoading) return;
        window.componentsLoading = true;

        // Determine current page status
        const currentPath = window.location.pathname;
        const isRoleChoicePage = currentPath.includes('/choose-role');
        const isMinimalPage = currentPath.includes('/login') || currentPath.includes('/payment-success') || currentPath.includes('/payment-cancel');
        const isAdminPage = currentPath.includes('/admin/') || currentPath.endsWith('/admin') || currentPath.includes('/pages/admin/');
        const isDashboardPage = currentPath.includes('-dashboard');
        const isHomePage = currentPath === '/' || currentPath.endsWith('/index.html');
        const isAchatPage = currentPath.includes('/achat');
        const isSimulateurPage = currentPath.includes('/simulateur');

        if (isDashboardPage || isAdminPage || isSimulateurPage) {
            document.getElementById('mobile-nav-placeholder')?.remove();
            document.getElementById('footer-placeholder')?.remove();
            document.getElementById('header-placeholder')?.remove();
            document.documentElement.classList.add('is-dashboard');
            document.getElementById('mobileBottomNav')?.remove();
        }

        // The role-choice flow is intentionally isolated: while a role is
        // pending, no navigation must give access to the rest of the app.
        if (!isAdminPage && !isRoleChoicePage && !isAchatPage && !isDashboardPage && !isSimulateurPage) {
            this.ensurePlaceholder('header-placeholder', 'start');
        }

        // If there is no active Supabase session, do not let stale role/email values
        // drive the UI (e.g. linking guests to vendor/admin surfaces). Keep buyer
        // interface as the default for guests.
        this.sanitizeGuestAuthState().then(() => {
            // Once sanitized, if the auth state has changed, update links
            if (window.AuthManager) {
                window.AuthManager.updateAccountLink();
            }
        });

        if (isIOSCapacitor()) {
            document.documentElement.classList.add('is-ios-capacitor');
        }

        if (isLiquidGlassIOS()) {
            document.documentElement.classList.add('is-liquid-glass');
            document.getElementById('mobileBottomNav')?.remove();
            let earlyRole = 'buyer';
            try { earlyRole = localStorage.getItem('newketRole') || 'buyer'; } catch (e) {}
            try {
                const isSeller_nt = (typeof userRole !== 'undefined' ? userRole : (typeof earlyRole !== 'undefined' ? earlyRole : localStorage.getItem('newketRole'))) === 'seller' || (typeof userRole !== 'undefined' ? userRole : (typeof earlyRole !== 'undefined' ? earlyRole : localStorage.getItem('newketRole'))) === 'supplier' || (typeof userRole !== 'undefined' ? userRole : (typeof earlyRole !== 'undefined' ? earlyRole : localStorage.getItem('newketRole'))) === 'vendor';
                window.Capacitor?.Plugins?.NativeTabBar?.setRole?.({ role: isSeller_nt ? 'seller' : 'customer' });
                const hasUser = !!localStorage.getItem('newketUserId');
                const avatar = hasUser ? localStorage.getItem('newketUserAvatar') : null;
                const rawName = localStorage.getItem('newketUserUsername') || localStorage.getItem('newketUserName') || '';
                const init = rawName.trim() ? rawName.trim().charAt(0).toUpperCase() : 'C';
                window.Capacitor?.Plugins?.NativeTabBar?.setProfile?.({
                    isLoggedIn: hasUser,
                    avatarUrl: avatar,
                    initials: init,
                    role: ((typeof userRole !== 'undefined' ? userRole : (typeof earlyRole !== 'undefined' ? earlyRole : localStorage.getItem('newketRole'))) === 'seller' || (typeof userRole !== 'undefined' ? userRole : (typeof earlyRole !== 'undefined' ? earlyRole : localStorage.getItem('newketRole'))) === 'supplier' || (typeof userRole !== 'undefined' ? userRole : (typeof earlyRole !== 'undefined' ? earlyRole : localStorage.getItem('newketRole'))) === 'vendor') ? 'seller' : 'customer'
                });
            } catch (_) {}
            // Sur iOS 26+ Capacitor, les dashboards (client, vendeur, admin) n'ont pas de TabBar, comme sur Web et Android
            if (isDashboardPage || isAdminPage || isAchatPage || isMinimalPage || isPublishPath()) {
                try { window.Capacitor?.Plugins?.NativeTabBar?.hide?.().catch(() => {}); } catch (_) {}
            }
            this.initNativeHeaderButtons();
        }

        if (isAndroidCapacitor()) {
            document.documentElement.classList.add('is-android-capacitor');
        }

        const componentsToLoad = [];

        if (isAdminPage || isAchatPage || isDashboardPage) {
            // Admin pages handled by admin-layout; achat.html has its dedicated header nav
            // Do not inject duplicate standard header.
        } else if (isRoleChoicePage) {
            // No header or footer on this blocking decision screen.
        } else if (isMinimalPage) {
            componentsToLoad.push(
                this.loadComponent('header-placeholder', 'components/header-minimal.html', MINIMAL_HEADER_HTML)
            );
        } else {
            componentsToLoad.push(
                this.loadComponent('header-placeholder', 'components/header.html', HEADER_HTML)
            );

            // CategoryNav supprimé — navigation via le menu burger
        } // end else (standard page)

        if (!isMinimalPage && !isRoleChoicePage && !isAdminPage && !isDashboardPage) {
            const isNativeApp = isIOSCapacitor() || isAndroidCapacitor();
            if (isNativeApp) {
                // Sur application mobile native (iOS / Android Capacitor) : AUCUN grand footer web
                document.querySelector('footer')?.remove();
                document.getElementById('footer-placeholder')?.remove();
            } else if (isHomePage) {
                componentsToLoad.push(
                    this.loadComponent('footer-placeholder', 'components/footer.html', FOOTER_HTML)
                );
            } else {
                // Sur les pages secondaires Web / PWA : aucun footer
                document.querySelector('footer')?.remove();
                document.getElementById('footer-placeholder')?.remove();
            }

            // La navbar standard est pré-injectée dans le DOM par Vite (0ms FOUC pour Web, PWA et Android).
            // Sur iOS natif (Capacitor), on bascule vers le design Liquid Glass.
            // Pour les vendeurs/admins, on adapte également l'onglet dédié (Vendre / Notifs).
            const existingMobileNav = document.getElementById('mobileBottomNav');
            let userRole = 'buyer';
            let isGuest  = false;
            try {
                userRole = localStorage.getItem('newketRole') || 'buyer';
                isGuest  = !localStorage.getItem('newketUserId');
            } catch (e) {}

            const isSellerOrAdmin = userRole === 'seller' || userRole === 'supplier' || userRole === 'admin';
            if (isPublishPath()) {
                existingMobileNav?.remove();
                document.getElementById('mobile-nav-placeholder')?.remove();
            } else if (isLiquidGlassIOS()) {
                // Sur iOS 26+, la Tab Bar est 100% native SwiftUI (Liquid Glass)
                document.documentElement.classList.add('is-liquid-glass');
                if (existingMobileNav) existingMobileNav.remove();
                try {
                    const isSeller_nt = (typeof userRole !== 'undefined' ? userRole : (typeof earlyRole !== 'undefined' ? earlyRole : localStorage.getItem('newketRole'))) === 'seller' || (typeof userRole !== 'undefined' ? userRole : (typeof earlyRole !== 'undefined' ? earlyRole : localStorage.getItem('newketRole'))) === 'supplier' || (typeof userRole !== 'undefined' ? userRole : (typeof earlyRole !== 'undefined' ? earlyRole : localStorage.getItem('newketRole'))) === 'vendor';
                window.Capacitor?.Plugins?.NativeTabBar?.setRole?.({ role: isSeller_nt ? 'seller' : 'customer' });
                    const hasUser = !isGuest;
                    const avatar = hasUser ? localStorage.getItem('newketUserAvatar') : null;
                    const rawName = localStorage.getItem('newketUserUsername') || localStorage.getItem('newketUserName') || '';
                    const init = rawName.trim() ? rawName.trim().charAt(0).toUpperCase() : 'C';
                    window.Capacitor?.Plugins?.NativeTabBar?.setProfile?.({
                        isLoggedIn: hasUser,
                        avatarUrl: avatar,
                        initials: init,
                        role: ((typeof userRole !== 'undefined' ? userRole : (typeof earlyRole !== 'undefined' ? earlyRole : localStorage.getItem('newketRole'))) === 'seller' || (typeof userRole !== 'undefined' ? userRole : (typeof earlyRole !== 'undefined' ? earlyRole : localStorage.getItem('newketRole'))) === 'supplier' || (typeof userRole !== 'undefined' ? userRole : (typeof earlyRole !== 'undefined' ? earlyRole : localStorage.getItem('newketRole'))) === 'vendor') ? 'seller' : 'customer'
                    });
                } catch (_) {}
                // Inject native header buttons (burger + search/logout) on all non-admin pages
                this.initNativeHeaderButtons();
            } else if (existingMobileNav && isSellerOrAdmin) {
                const navHTML = getBottomNavHTML(userRole, isGuest).replace(/\{\{ROOT\}\}/g, this.getAdjustedPath(''));
                existingMobileNav.outerHTML = navHTML;
            } else if (!existingMobileNav) {
                let mobileNavPlaceholder = document.getElementById('mobile-nav-placeholder');
                if (!mobileNavPlaceholder) {
                    mobileNavPlaceholder = document.createElement('div');
                    mobileNavPlaceholder.id = 'mobile-nav-placeholder';
                    document.body.appendChild(mobileNavPlaceholder);
                }

                componentsToLoad.push(
                    this.loadComponent('mobile-nav-placeholder', '', getBottomNavHTML(userRole, isGuest))
                );
            }
        }

        await Promise.all(componentsToLoad);
        // The home page ships a small static fallback for static/PWA-cache
        // failures. It is no longer needed once the real header is available.
        document.getElementById('header-fallback')?.remove();
        await this.loadSearchCategories();
        this.bindGlobalActions();
        this.applyConfiguredSocialLinks();
        window.addEventListener('configUpdated', () => this.applyConfiguredSocialLinks());
        this.attachCategoryNavToHeader();
        this.initCategoryNavScroll();

        // Disabled auto‑move of #categoryNav into the fixed header so it scrolls separately.
        // regardless of whether the page provides a dedicated placeholder.

        // Set global flag to avoid race conditions
        window.componentsLoaded = true;

        // Dispatch event when components are ready
        window.dispatchEvent(new CustomEvent('componentsLoaded'));

        // Si le NotificationManager a déjà chargé les données, on met à jour
        // le badge immédiatement (les .notification-badge sont maintenant dans le DOM).
        if (window.NotificationManager) {
            window.NotificationManager.updateBadge();
        }

        if (window.AuthManager) {
            AuthManager.enforcePermissions();
            AuthManager.updateAccountLink();
        }

        // Show seller-only UI elements when role is seller/supplier
        this.updateSellerUI();
        // Retry after AuthManager has likely resolved the role
        setTimeout(() => this.updateSellerUI(), 1500);
        // React to window resize for responsive header button
        window.addEventListener('resize', () => this.updateSellerUI());
        if (window.FavoritesManager) FavoritesManager.updateUI();
        if (window.CurrencyManager) CurrencyManager.updateCurrencyUI();
        if (window.SearchManager) SearchManager.init();

        // Load newsletter manager for footer form
        if (!window.NewsletterManager) {
            const script = document.createElement('script');
            script.src = this.getAdjustedPath('/js/newsletter.js');
            document.head.appendChild(script);
        }

        // Load cart manager globally
        if (!window.CartManager) {
            const script = document.createElement('script');
            script.src = this.getAdjustedPath('/js/cart.js');
            document.head.appendChild(script);
        }

        // Load drawers manager globally (Favorites & Notifications slide-overs)
        if (!window.DrawersManager) {
            const dScript = document.createElement('script');
            dScript.src = this.getAdjustedPath('/js/drawers.js');
            document.head.appendChild(dScript);
        }

        // Load Cookie Consent globally
        if (!window.cookieConsent) {
            const script = document.createElement('script');
            script.src = this.getAdjustedPath('/cookie-consent.js');
            document.head.appendChild(script);
        }

        this.initNetworkStatus();
        this.initOrientationNotice();
        this.initMobileSearchToggle();

        // Auto-open notifications or favorites drawer if redirected
        try {
            const urlParams = new URLSearchParams(window.location.search);
            const openNotifs = urlParams.get('open') === 'notifications' || sessionStorage.getItem('nk_open_notifications_drawer') === 'true';
            const openFavs = urlParams.get('open') === 'favorites' || sessionStorage.getItem('nk_open_favorites_drawer') === 'true';
            const openSearch = urlParams.get('open') === 'search' || sessionStorage.getItem('nk_open_search') === 'true';
            if (openNotifs) {
                sessionStorage.removeItem('nk_open_notifications_drawer');
                if (urlParams.get('open') === 'notifications') {
                    const cleanUrl = window.location.pathname + window.location.hash;
                    window.history.replaceState({}, '', cleanUrl);
                }
                setTimeout(() => {
                    if (window.DrawersManager?.openNotifications) {
                        window.DrawersManager.openNotifications();
                    } else if (window.NotificationManager?.openUI) {
                        window.NotificationManager.openUI();
                    }
                }, 400);
            } else if (openFavs) {
                sessionStorage.removeItem('nk_open_favorites_drawer');
                if (urlParams.get('open') === 'favorites') {
                    const cleanUrl = window.location.pathname + window.location.hash;
                    window.history.replaceState({}, '', cleanUrl);
                }
                setTimeout(() => {
                    if (window.DrawersManager?.openFavorites) {
                        window.DrawersManager.openFavorites();
                    } else if (window.FavoritesManager?.openUI) {
                        window.FavoritesManager.openUI();
                    }
                }, 400);
            } else if (openSearch) {
                sessionStorage.removeItem('nk_open_search');
                if (urlParams.get('open') === 'search') {
                    const cleanUrl = window.location.pathname + window.location.hash;
                    window.history.replaceState({}, '', cleanUrl);
                }
                setTimeout(() => {
                    const sc = document.getElementById('mobileSearchContainer');
                    if (sc) {
                        sc.classList.remove('user-hidden-on-mobile');
                        setTimeout(() => {
                            const input = document.getElementById('searchInput');
                            if (input) {
                                input.focus();
                            }
                        }, 100);
                    }
                }, 350);
            }
        } catch (_) {}

        // setupHeaderSpacing is now called immediately after header injection (in loadComponent).
        // This second pass catches any late-loading assets (fonts, logo) that change the header height.
        setTimeout(() => this.setupHeaderSpacing(), 0);
    },

    ensurePlaceholder(elementId, position = 'end') {
        let element = document.getElementById(elementId);
        if (element || !document.body) return element;

        element = document.createElement('div');
        element.id = elementId;

        if (position === 'start') {
            document.body.insertBefore(element, document.body.firstChild);
        } else {
            document.body.appendChild(element);
        }

        return element;
    },

    initCategoryNavScroll() {
        const nav = document.getElementById('categoryNavContainer');
        const btnLeft = document.getElementById('catNavScrollLeft');
        const btnRight = document.getElementById('catNavScrollRight');
        const fadeLeft = document.getElementById('catNavFadeLeft');
        const fadeRight = document.getElementById('catNavFadeRight');

        if (!nav || !btnLeft || !btnRight) return;

        const SCROLL_STEP = 220;

        const refresh = () => {
            const canScrollLeft = nav.scrollLeft > 4;
            const canScrollRight = nav.scrollLeft < nav.scrollWidth - nav.clientWidth - 4;
            const hasOverflow = nav.scrollWidth > nav.clientWidth;

            // Show/hide arrows only when there's overflow
            btnLeft.classList.toggle('hidden', !hasOverflow || !canScrollLeft);
            btnRight.classList.toggle('hidden', !hasOverflow || !canScrollRight);
            if (fadeLeft) fadeLeft.classList.toggle('hidden', !hasOverflow || !canScrollLeft);
            if (fadeRight) fadeRight.classList.toggle('hidden', !hasOverflow || !canScrollRight);
        };

        btnLeft.addEventListener('click', () => nav.scrollBy({ left: -SCROLL_STEP, behavior: 'smooth' }));
        btnRight.addEventListener('click', () => nav.scrollBy({ left: SCROLL_STEP, behavior: 'smooth' }));
        nav.addEventListener('scroll', refresh, { passive: true });
        window.addEventListener('resize', refresh, { passive: true });

        // Run after icons are likely rendered
        refresh();
        setTimeout(refresh, 600);
    },

    initMobileSearchToggle() {
        // Guard against duplicate listeners when init runs multiple times
        if (!this._mobileSearchToggleBound) {
            this._mobileSearchToggleBound = true;
            const setWebSearchOpen = (open) => {
                const sc = document.getElementById('mobileSearchContainer');
                if (!sc) return;
                document.body.classList.toggle('web-search-open', open);
                sc.classList.toggle('user-hidden-on-mobile', !open);
                if (open) {
                    setTimeout(() => document.getElementById('searchInput')?.focus(), 60);
                } else {
                    document.getElementById('searchInput')?.blur();
                    window.SearchManager?.closeSearchOverlay?.();
                    const ss = document.getElementById('searchSuggestions');
                    if (ss) {
                        ss.classList.remove('active');
                        ss.innerHTML = '';
                        ss.style.display = '';
                    }
                }
            };

            document.addEventListener('click', (e) => {
                // Close expanding search pill when tapping the left button (morphed to X) on Team 2
                if (document.body.classList.contains('web-search-open') && e.target.closest?.('#mobileMenuBtn')) {
                    e.preventDefault();
                    e.stopPropagation();
                    setWebSearchOpen(false);
                    return;
                }
                const btn = e.target.closest?.('#mobileHeaderSearchBtn');
                if (!btn) return;
                e.preventDefault();
                e.stopPropagation();
                const isOpen = document.body.classList.contains('web-search-open');
                setWebSearchOpen(!isOpen);
            }, true);
        }

        // Hides mobile search when clicking or touching outside (fixes iOS delegation bug)
        const hideSearchIfOutside = (e) => {
            const searchContainer = document.getElementById('mobileSearchContainer');
            const suggestionsEl = document.getElementById('searchSuggestions');
            const bottomSearchBtn = document.getElementById('bottomNavSearchBtn');
            const headerSearchBtn = document.getElementById('mobileHeaderSearchBtn');
            
            if (searchContainer && window.innerWidth <= 1023) {
                // If it's currently visible
                if (!searchContainer.classList.contains('user-hidden-on-mobile')) {
                    // And the click/touch was outside the container, suggestions dropdown, and search toggle buttons
                    const clickedContainer = searchContainer.contains(e.target) || !!e.target.closest?.('#mobileSearchContainer, .search-bar, #searchInput');
                    const clickedSuggestions = suggestionsEl && suggestionsEl.contains(e.target);
                    const clickedBottomBtn = bottomSearchBtn && bottomSearchBtn.contains(e.target);
                    const clickedHeaderBtn = headerSearchBtn && headerSearchBtn.contains(e.target);

                    if (!clickedContainer && !clickedSuggestions && !clickedBottomBtn && !clickedHeaderBtn) {
                        document.body.classList.remove('web-search-open');
                        searchContainer.classList.add('user-hidden-on-mobile');
                        window.SearchManager?.closeSearchOverlay?.();
                        const ss = document.getElementById('searchSuggestions');
                        if (ss) { ss.classList.remove('active'); ss.innerHTML = ''; }
                    }
                }
            }
        };

        document.addEventListener('click', hideSearchIfOutside);
        document.addEventListener('touchstart', hideSearchIfOutside, { passive: true });
    },

    initOrientationNotice() {
        if (typeof document === 'undefined' || !document.body) return;
        let overlay = document.getElementById('nk-rotate-device-overlay');
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'nk-rotate-device-overlay';
            overlay.setAttribute('aria-hidden', 'true');
            overlay.innerHTML = `
                <div class="nk-rotate-card">
                    <div class="nk-rotate-icon-box">
                        <svg class="nk-rotate-phone-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <rect x="5" y="2" width="14" height="20" rx="3" ry="3"></rect>
                            <line x1="12" y1="18" x2="12.01" y2="18"></line>
                        </svg>
                        <svg class="nk-rotate-arrow-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67"></path>
                        </svg>
                    </div>
                    <h3 class="nk-rotate-title">Mode Portrait recommandé</h3>
                    <p class="nk-rotate-desc">Pour une meilleure expérience sur NewKet, veuillez faire pivoter votre téléphone à la verticale.</p>
                </div>
            `;
            document.body.appendChild(overlay);
        }

        const syncOrientation = () => {
            const w = window.innerWidth || document.documentElement.clientWidth || 0;
            const h = window.innerHeight || document.documentElement.clientHeight || 0;
            const isLandscape = w > h;
            const minDim = Math.min(window.screen?.width || w, window.screen?.height || h);
            const isPhoneDevice = minDim <= 600 ||
                                  /Android|iPhone|iPod|Mobile/i.test(navigator.userAgent) ||
                                  (window.Capacitor?.isNativePlatform?.() || !!window.Capacitor);
            const isDesktopScreen = w > 1024 && h > 650;
            const shouldBlock = isLandscape && (h <= 650 || isPhoneDevice) && !isDesktopScreen;

            if (shouldBlock) {
                overlay.classList.add('is-active');
            } else {
                overlay.classList.remove('is-active');
            }

            console.log(`[Orientation] w=${w} h=${h} minDim=${minDim} landscape=${isLandscape} isPhone=${isPhoneDevice} block=${shouldBlock}`);
        };

        window.addEventListener('resize', syncOrientation, { passive: true });
        window.addEventListener('orientationchange', syncOrientation, { passive: true });
        screen.orientation?.addEventListener?.('change', syncOrientation);
        setTimeout(syncOrientation, 50);
        setTimeout(syncOrientation, 300);
        setTimeout(syncOrientation, 800);
    },

    initNetworkStatus() {
        const updateNetworkStatus = () => {
            const isOnline = navigator.onLine;
            
            // 1. Update network status icons (headers, etc.)
            document.querySelectorAll('.network-status-icon').forEach(el => {
                if (isOnline) {
                    el.classList.add('hidden');
                    el.style.display = 'none';
                } else {
                    el.classList.remove('hidden');
                    el.style.display = '';
                }
            });

            // 2. Smart disable of critical form buttons
            document.querySelectorAll('button[type="submit"], [data-require-network="true"]').forEach(btn => {
                // Ignore buttons that explicitly shouldn't be disabled this way
                if (btn.hasAttribute('data-ignore-network')) return;

                if (isOnline) {
                    // Restore original state
                    if (btn.dataset.originalText) {
                        btn.innerHTML = btn.dataset.originalText;
                    }
                    btn.disabled = false;
                    btn.classList.remove('offline-disabled', 'cursor-not-allowed', 'opacity-60');
                } else {
                    // Save original state and show offline state
                    if (!btn.dataset.originalText) {
                        btn.dataset.originalText = btn.innerHTML;
                    }
                    btn.disabled = true;
                    btn.classList.add('offline-disabled', 'cursor-not-allowed', 'opacity-60');
                    
                    // Show a nice offline indicator with an icon inside the button
                    btn.innerHTML = `<div class="flex items-center justify-center gap-2"><iconify-icon icon="mdi:wifi-off" width="20"></iconify-icon><span>Hors ligne</span></div>`;
                }
            });
        };
        window.addEventListener('online', updateNetworkStatus);
        window.addEventListener('offline', updateNetworkStatus);
        updateNetworkStatus();
    },

    updateSellerUI() {
        const role = window.AuthManager?.role || localStorage.getItem('newketRole') || '';
        const isSeller = role === 'seller' || role === 'supplier';
        
        document.querySelectorAll('.seller-ui-element').forEach(el => {
            if (isSeller) {
                // Show: remove inline hide, set flex display for header buttons
                el.style.removeProperty('display');
                // For header button: use flex on md+, hide on mobile
                if (el.closest('.header-search-row')) {
                    el.style.display = window.innerWidth >= 640 ? 'flex' : 'none';
                }
            } else {
                el.style.setProperty('display', 'none', 'important');
            }
        });

        document.querySelectorAll('.non-seller-ui-element').forEach(el => {
            if (isSeller) {
                el.style.setProperty('display', 'none', 'important');
            } else {
                el.style.removeProperty('display');
            }
        });
    },

    async sanitizeGuestAuthState() {
        try {
            if (!window.SupabaseAdapter || typeof window.SupabaseAdapter.getSession !== 'function') return;

            // During the initial auth bootstrap, AuthManager is the source of truth.
            // Avoid probing Supabase from the component loader while the auth client
            // is still resolving its own session state, which can trigger lock contention.
            if (window.AuthManager && window.AuthManager._authChecking !== false && !window.AuthManager._initialized) {
                return;
            }

            const session = await window.SupabaseAdapter.getSession(800);
            this._initialHasSession = !!session;
            if (session) return;

            // Targeted cleanup: preserve non-auth state like cart or UI prefs.
            const authKeysToRemove = [
                'newketRole',
                'newketUserEmail',
                'newketUserStatus',
                'newketPendingRoleChoice',
                'newketRoleSelectionConfirmed',
                'newketUserAvatar'
            ];
            authKeysToRemove.forEach((key) => {
                try { localStorage.removeItem(key); } catch { /* ignore */ }
            });
        } catch {
            // ignore (keep best-effort behavior)
        }
    },

    /**
     * Moves the category nav inside the fixed header so the header + category nav behave like one block.
     * This avoids visible gaps from shadows/rounding differences on light pages.
     */
    async loadSearchCategories() {
        const FIXED_CATEGORIES = [
            'Mode Femme',
            'Mode Homme',
            'High-Tech & Gadgets',
            'Maison, Déco & Meubles',
            'Bricolage & Construction',
            'Beauté & Santé',
            'Sports & Loisirs',
            'Jouets & Enfants',
            'Culture & Divertissement',
            'Véhicules & Mobilité',
            'Alimentation & Boissons',
            'Animalerie',
            'Autres',
        ];

        const selects = document.querySelectorAll('#mobileSearchCategorySelect');
        const menuLists = document.querySelectorAll('#searchCategoryMenuList');

        selects.forEach(select => {
            select.innerHTML = '<option value="all">Tout</option>';
            FIXED_CATEGORIES.forEach(cat => {
                const option = document.createElement('option');
                option.value = cat;
                option.textContent = cat;
                select.appendChild(option);
            });
        });

        menuLists.forEach(menuList => {
            menuList.innerHTML = '<button class="category-option w-full px-4 py-2 text-left text-[10px] font-black hover:bg-gray-50 uppercase tracking-widest text-slate-900 rounded-xl" data-value="all">Tout</button>';
            FIXED_CATEGORIES.forEach(cat => {
                const btn = document.createElement('button');
                btn.className = 'category-option w-full px-4 py-2 text-left text-[10px] font-black hover:bg-gray-50 uppercase tracking-widest text-slate-900';
                btn.dataset.value = cat;
                btn.textContent = cat;
                menuList.appendChild(btn);
            });
        });
    },

    attachCategoryNavToHeader() {
        const catNav = document.getElementById('categoryNav');
        const searchContainer = document.getElementById('mobileSearchContainer');
        if (catNav && searchContainer) {
            // Nothing to do for now, handled via layout
        }
        const header = document.querySelector('.main-header');
        const nav = document.getElementById('categoryNav');
        if (!header || !nav) return;

        if (nav.parentElement === header) return;

        try {
            header.appendChild(nav);
            const placeholder = document.getElementById('category-nav-placeholder');
            if (placeholder && placeholder.children.length === 0) {
                placeholder.remove();
            }
        } catch {
            // ignore
        }
    },


    // -- iOS Native Header Buttons -------------------------------------------
    /**
     * Shows two native Liquid Glass buttons (burger left, search/logout right)
     * floating above the WebView on iOS 26+.
     * Called once per page load when running in iOS Capacitor.
     */
    /**
     * Calculates whether the NativeTabBar should be visible on the current page
     * and applies the correct show/hide state. Safe to call multiple times
     * (e.g. on bfcache pageshow after swipe-back).
     */
    syncNativeTabBarVisibility() {
        if (!isLiquidGlassIOS()) return;
        const path = window.location.pathname;
        const isAdmin     = path.includes('/admin') || path.includes('/pages/admin');
        const isDashboard = path.includes('-dashboard') || path.includes('dashboard') || isAdmin;
        const isAchat     = path.includes('/achat');
        const isMinimal   = path.includes('/login') || path.includes('/choose-role') || path.includes('/payment-success') || path.includes('/payment-cancel');
        const isTabBarForbidden = isMinimal || isDashboard || isAchat || isPublishPath(path);

        if (isTabBarForbidden) {
            window.Capacitor?.Plugins?.NativeTabBar?.hide?.().catch(() => {});
        } else {
            window.Capacitor?.Plugins?.NativeTabBar?.show?.().catch(() => {});
        }
    },

    /**
     * Re-shows the native Liquid Glass header buttons after a bfcache restore
     * (iOS swipe-back). Does NOT re-bind any listeners — only updates visibility.
     * Safe to call multiple times.
     */
    getNativeHeaderTitle(path = window.location.pathname) {
        const p = String(path || '/').toLowerCase().replace(/\/+$/, '') || '/';
        if (p === '/' || p === '/index' || p === '/index.html') return 'Accueil';
        if (p.includes('/catalog')) return 'Catalogue';
        if (p.includes('/shops')) return 'Boutiques';
        if (p.includes('/shop')) return 'Boutique';
        if (p.includes('/product')) return 'Article';
        if (p.includes('/publish')) return 'Publier';
        if (p.includes('/favorites')) return 'Favoris';
        if (p.includes('/notifications')) return 'Notifications';
        if (p.includes('/settings')) return 'Paramètres';
        if (p.includes('/support')) return 'Support';
        if (p.includes('/faq')) return 'FAQ';
        if (p.includes('/about')) return 'À propos';
        if (p.includes('/seller-onboarding')) return 'Inscription vendeur';
        if (p.includes('/seller')) return 'Devenir vendeur';
        if (p.includes('/achat')) return 'Commande';
        if (p.includes('/customer-dashboard')) return 'Customer';
        if (p.includes('/vendor-dashboard')) return 'Vendeur';
        if (p.includes('/promo')) return 'Promotions';
        if (p.includes('/privacy')) return 'Confidentialité';
        if (p.includes('/terms')) return 'CGV';
        if (p.includes('/mentions-legales')) return 'Mentions légales';
        return '';
    },

    syncNativeHeaderButtonsVisibility() {
        if (!isLiquidGlassIOS()) return;
        const plugin = window.Capacitor?.Plugins?.NativeHeaderButtons;
        if (!plugin) return;

        const path = window.location.pathname;
        const isAdmin     = path.includes('/admin') || path.includes('/pages/admin');
        // Admin pages are managed exclusively by AdminNavbar (avoid double native overlays).
        if (isAdmin) {
            plugin.hide().catch(() => {});
            plugin.setTopEdgeEffect?.({ hidden: true }).catch?.(() => {});
            return;
        }
        const isDashboard = path.includes('-dashboard') || path.includes('dashboard');
        const isAchat     = path.includes('/achat');
        const isLogin     = path.includes('/login');
        const isMinimal   = path.includes('/choose-role') || path.includes('/payment-success') || path.includes('/payment-cancel');

        if (isDashboard && !document.documentElement.classList.contains('has-native-glass-header')) {
            plugin.hide().catch(() => {});
            return;
        }

        if (isLogin) {
            plugin.setTopEdgeEffect?.({ hidden: true }).catch?.(() => {});
            plugin.show({ showLeft: true, showRight: false, showHome: false, leftText: '', leftIcon: 'house', title: 'Connexion' }).catch(() => {});
            return;
        }

        if (isMinimal) {
            // Minimal pages (choose-role, payment-success/cancel) don't have header buttons
            plugin.setTopEdgeEffect?.({ hidden: true }).catch?.(() => {});
            plugin.hide().catch(() => {});
            return;
        }

        const title = this.getNativeHeaderTitle(path);

        if (isAchat || isPublishPath(path)) {
            // Pages achat & vendre (publish): vrai Liquid Glass natif iOS bouton retour (chevron.backward) uniquement
            plugin.setTopEdgeEffect?.({ hidden: false }).catch?.(() => {});
            plugin.show({ showLeft: true, showRight: false, showHome: false, leftText: '', leftIcon: 'chevron.backward', title }).catch(() => {});
            return;
        }

        const rightIcon = isDashboard
            ? 'rectangle.portrait.and.arrow.right'
            : 'magnifyingglass';

        // Re-show buttons — pagehide/beforeunload had hidden them (force leftIcon explicitly so swipe-back from /publish or /achat never keeps chevron.backward)
        logGlass(`syncHeader path=${path} isDash=${isDashboard} showHome=${isDashboard} left=line.3.horizontal right=${rightIcon} title="${title || ''}"`);
        plugin.setTopEdgeEffect?.({ hidden: false }).catch?.(() => {});
        plugin.show({ showLeft: true, showRight: true, showHome: isDashboard, leftText: '', leftIcon: 'line.3.horizontal', rightIcon, title }).catch(() => {});
    },

    /**
     * Detects whether any web modal or fullscreen overlay is currently visible.
     * Shared across Web, PWA, Android and iOS Capacitor.
     */
    isAnyWebModalOpen() {
        if (document.body.classList.contains('checkout-modal-open')) return true;
        const zoom = document.getElementById('zoomModal') || document.getElementById('imageZoomModal');
        if (zoom && (!zoom.classList.contains('hidden') && !zoom.classList.contains('invisible') && !zoom.classList.contains('opacity-0') && zoom.style.display !== 'none' && zoom.style.visibility !== 'hidden')) return true;
        const callFull = document.getElementById('dt-call-fullscreen');
        if (callFull && !callFull.classList.contains('hidden')) return true;
        const globalCallFull = document.getElementById('dt-global-call-fullscreen');
        if (globalCallFull && !globalCallFull.classList.contains('hidden')) return true;
        const debugPanel = document.getElementById('nk-debug-panel');
        if (debugPanel && debugPanel.style.display !== 'none') return true;
        const isElementVisible = (el) => {
            if (!el) return false;
            if (
                el.id === 'nk-cookie-banner' ||
                el.id === 'mobileMenu' ||
                el.id === 'mobileOverlay' ||
                el.id === 'cartOverlay' ||
                el.id === 'cartSlideOver' ||
                el.id === 'favoritesOverlay' ||
                el.id === 'favoritesSlideOver' ||
                el.id === 'notificationsOverlay' ||
                el.id === 'notificationsSlideOver' ||
                el.id === 'nk-splash' ||
                el.id === 'confettiContainer' ||
                el.id === 'adminOverlay' ||
                el.id === 'customerSidebarOverlay' ||
                el.id === 'vendorSidebarOverlay' ||
                el.id === 'sidebarOverlay'
            ) return false;
            if (el.classList.contains('hidden') || el.classList.contains('invisible') || el.classList.contains('opacity-0') || el.classList.contains('pointer-events-none')) return false;
            if (el.style.display === 'none' || el.style.visibility === 'hidden' || el.style.opacity === '0') return false;
            if (el.getAttribute('aria-hidden') === 'true') return false;
            try {
                const st = window.getComputedStyle(el);
                if (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0' || st.pointerEvents === 'none') return false;
            } catch (_) {}
            return (el.offsetWidth > 0 || el.offsetHeight > 0);
        };

        const modal = Array.from(document.querySelectorAll('.nk-modal-overlay, #nk-announcement-modal, .modal, [data-modal], [aria-modal="true"], #orderModal, #orderDetailModal, #disputeModal, #confirmModal, #orderSuccessOverlay, #paymentSuccessOverlay, #successOverlay')).find(isElementVisible);
        if (modal) return true;

        // Universal catch-all: any visible fullscreen fixed overlay (z-index >= 50, interactive)
        const fullscreenOverlay = Array.from(document.querySelectorAll('.fixed.inset-0')).find((el) => {
            if (!isElementVisible(el)) return false;
            if (el.tagName === 'ASIDE' || el.tagName === 'NAV') return false;
            try {
                const z = parseInt(window.getComputedStyle(el).zIndex, 10);
                if (Number.isNaN(z) || z < 50) return false;
            } catch (_) {
                return false;
            }
            return true;
        });
        return !!fullscreenOverlay;
    },

    /**
     * Toggles body.nk-modal-open on all platforms (Web, PWA, Android, iOS)
     * so CSS hides HTML headers and bottom tab bars whenever a modal is open.
     */
    initGlobalModalVisibilitySync() {
        if (this._globalModalObserverInitialized || !document.body) return;
        this._globalModalObserverInitialized = true;

        let debounceTimer = null;
        const sync = () => {
            const isOpen = this.isAnyWebModalOpen();
            document.body.classList.toggle('nk-modal-open', isOpen);
        };

        sync();
        const observer = new MutationObserver(() => {
            if (debounceTimer) clearTimeout(debounceTimer);
            debounceTimer = setTimeout(sync, 40);
        });
        observer.observe(document.body, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['class', 'style', 'aria-hidden']
        });
    },

    async initNativeHeaderButtons() {
        const logGlass = (msg, level = 'log') => {
            if (typeof window.nkLogGlassStep === 'function') {
                window.nkLogGlassStep(msg, level);
            } else if (level === 'warn') {
                console.warn('[LiquidGlass] ' + msg);
            } else {
                console.log('[LiquidGlass] ' + msg);
            }
        };

        if (this._nativeHeaderButtonsInitialized) return;
        this._nativeHeaderButtonsInitialized = true;

        // -- Universal left-edge swipe-to-close for drawers (Équipe 1, Équipe 2, Android, PWA — works even with no WKWebView history)
        if (!this._drawerEdgeSwipeBound) {
            this._drawerEdgeSwipeBound = true;
            const getOpenDrawerUniversal = () => {
                const drawers = [
                    { type: 'favorites', id: 'favoritesSlideOver', closeSel: '#favoritesCloseBtn, .drawer-close-btn, button[aria-label*="Fermer" i]' },
                    { type: 'notifications', id: 'notificationsSlideOver', closeSel: '#notificationsCloseBtn, .drawer-close-btn, button[aria-label*="Fermer" i]' },
                    { type: 'cart', id: 'cartSlideOver', closeSel: '#cartCloseBtn, #closeCartBtn, .cart-close-btn, button[onclick*="_hideSlideOver"], button[onclick*="toggleCartUI"], button[aria-label*="Fermer" i], button[aria-label*="close" i], button' },
                ];
                for (const d of drawers) {
                    const panel = document.getElementById(d.id);
                    if (panel && !panel.classList.contains('translate-x-full')) {
                        return { type: d.type, panel, closeBtn: panel.querySelector(d.closeSel) };
                    }
                }
                const menu = document.getElementById('mobileMenu');
                if (menu && (
                    menu.classList.contains('active') ||
                    document.body.classList.contains('mobile-menu-open') ||
                    document.documentElement.classList.contains('mobile-menu-open') ||
                    menu.getAttribute('aria-hidden') === 'false' ||
                    menu.style.visibility === 'visible' ||
                    menu.style.opacity === '1'
                )) {
                    return { type: 'mobileMenu', panel: menu, closeBtn: document.getElementById('closeMobileMenu') };
                }
                return null;
            };
            const closeDrawerUniversal = (active) => {
                if (!active) return;
                if (active.type === 'favorites') {
                    if (typeof window.DrawersManager?.closeFavorites === 'function') window.DrawersManager.closeFavorites();
                    else active.closeBtn?.click();
                } else if (active.type === 'notifications') {
                    if (typeof window.DrawersManager?.closeNotifications === 'function') window.DrawersManager.closeNotifications();
                    else active.closeBtn?.click();
                } else if (active.type === 'cart') {
                    if (typeof window.CartManager?.toggleCartUI === 'function') window.CartManager.toggleCartUI();
                    else active.closeBtn?.click();
                } else if (typeof window.closeMobileMenu === 'function') {
                    window.closeMobileMenu(true);
                } else {
                    document.getElementById('closeMobileMenu')?.click();
                }
            };
            let swipeStartX = 0;
            let swipeStartY = 0;
            let swipeActive = false;
            document.addEventListener('touchstart', (e) => {
                if (e.touches.length !== 1) return;
                const t = e.touches[0];
                if (t.clientX <= 28 && getOpenDrawerUniversal()) {
                    swipeStartX = t.clientX;
                    swipeStartY = t.clientY;
                    swipeActive = true;
                } else {
                    swipeActive = false;
                }
            }, { passive: true });
            document.addEventListener('touchend', (e) => {
                if (!swipeActive || !e.changedTouches.length) return;
                swipeActive = false;
                const t = e.changedTouches[0];
                const dx = t.clientX - swipeStartX;
                const dy = Math.abs(t.clientY - swipeStartY);
                const active = getOpenDrawerUniversal();
                if (dx > 60 && dy < 80 && active) {
                    console.log(`[DrawerSwipe] close type=${active.type} dx=${Math.round(dx)}`);
                    closeDrawerUniversal(active);
                }
            }, { passive: true });
        }

        const plugin = window.Capacitor?.Plugins?.NativeHeaderButtons;
        if (!plugin || !isLiquidGlassIOS()) {
            logGlass('NativeHeaderButtons désactivé (Équipe 2 : iOS < 26 / Android / Web / PWA)');
            return;
        }
        const path = window.location.pathname;
        const isAdmin     = path.includes('/admin') || path.includes('/pages/admin');
        // Les pages /admin utilisent exclusivement AdminNavbar (évite les 2 boutons natifs superposés).
        if (isAdmin) {
            logGlass('Page admin : gérée exclusivement par AdminNavbar → NativeHeaderButtons ignoré');
            plugin.hide().catch(() => {});
            plugin.hideClose?.().catch?.(() => {});
            return;
        }
        const isDashboard = path.includes('-dashboard') || path.includes('dashboard');
        const isAchat     = path.includes('/achat');
        const isLogin     = path.includes('/login');
        const isMinimal   = path.includes('/choose-role') || path.includes('/payment-success') || path.includes('/payment-cancel');
        const pageTitle   = this.getNativeHeaderTitle(path);

        logGlass(`Init sur ${path} (dashboard=${isDashboard}, admin=${isAdmin}, achat=${isAchat}, minimal=${isMinimal})`);

        let glassAvailable = false;
        let hasNativeScrollEdge = false;
        try {
            const res = await plugin.isGlassAvailable?.();
            glassAvailable = res?.available === true;
            hasNativeScrollEdge = glassAvailable && res?.nativeScrollEdge === true;
            logGlass(`isGlassAvailable → ${glassAvailable} (nativeScrollEdge=${hasNativeScrollEdge})`);
        } catch (err) {
            logGlass(`isGlassAvailable erreur : ${err?.message || err}`, 'warn');
        }
        document.documentElement.classList.toggle('is-liquid-glass', glassAvailable);
        document.documentElement.classList.toggle('has-native-glass-header', glassAvailable);
        document.documentElement.classList.toggle('has-native-scroll-edge', hasNativeScrollEdge);
        logGlass(`Classes html.has-native-glass-header → ${glassAvailable ? 'activée' : 'désactivée'}, has-native-scroll-edge → ${hasNativeScrollEdge ? 'activée' : 'désactivée'}`);
        if (!glassAvailable) {
            plugin.hide().catch(() => {});
            plugin.hideClose?.().catch?.(() => {});
            return;
        }

        // Initial badge sync for cart on iOS native TabView
        try {
            const rawCart = localStorage.getItem('newket_cart');
            if (rawCart) {
                const parsed = JSON.parse(rawCart);
                const cartCount = Array.isArray(parsed) ? parsed.reduce((sum, item) => sum + (parseInt(item.quantity) || 1), 0) : 0;
                if (cartCount > 0) {
                    window.Capacitor?.Plugins?.NativeTabBar?.setBadge?.({ tabId: 'cart', count: cartCount });
                }
            }
        } catch (_) {}

        // TabBar interdite sur les dashboards, l'admin, login et les pages minimales
        const isTabBarForbidden = isMinimal || isLogin || isDashboard || isAchat || isPublishPath(path);
        const rightIcon = isDashboard
            ? 'rectangle.portrait.and.arrow.right'
            : 'magnifyingglass';

        if (isTabBarForbidden) {
            window.Capacitor?.Plugins?.NativeTabBar?.hide?.().catch(() => {});
        }
        if (isMinimal) {
            plugin.hide().catch(() => {});
        }

        // 🍏 Delay native bars appearance until after the splash/launch screen has finished
        const revealNativeBars = () => {
            if (this._nativeBarsRevealed) return;
            this._nativeBarsRevealed = true;

            const isOverlayOpen = isAnyWebOverlayOpen();
            logGlass(`revealNativeBars (overlayOpen=${isOverlayOpen}, tabBarForbidden=${isTabBarForbidden})`);
            if (isOverlayOpen) {
                // Important : marquer l'overlay actif pour que _showButtons() réaffiche les boutons dès sa fermeture.
                _isOverlayActive = true;
                plugin.setTopEdgeEffect?.({ hidden: true }).catch?.(() => {});
            } else if (isLogin) {
                plugin.setTopEdgeEffect?.({ hidden: true }).catch?.(() => {});
                plugin.show({ showLeft: true, showRight: false, showHome: false, leftText: '', leftIcon: 'house', title: 'Connexion' })
                    .then(r => logGlass(`Header login show → ${JSON.stringify(r)}`))
                    .catch(e => logGlass(`Header login erreur : ${e?.message || e}`, 'warn'));
            } else if (isAchat || isPublishPath(path)) {
                plugin.setTopEdgeEffect?.({ hidden: !hasNativeScrollEdge || isAdmin }).catch?.(() => {});
                plugin.show({ showLeft: true, showRight: false, showHome: false, leftText: '', leftIcon: 'chevron.backward', title: pageTitle })
                    .then(r => logGlass(`Header achat/publish show → ${JSON.stringify(r)}`))
                    .catch(e => logGlass(`Header achat/publish erreur : ${e?.message || e}`, 'warn'));
            } else if (!isMinimal) {
                plugin.setTopEdgeEffect?.({ hidden: !hasNativeScrollEdge || isAdmin }).catch?.(() => {});
                plugin.show({ showLeft: true, showRight: true, showHome: isDashboard, leftText: '', leftIcon: 'line.3.horizontal', rightIcon, title: pageTitle })
                    .then(r => logGlass(`Header show(${rightIcon}) → ${JSON.stringify(r)}`))
                    .catch(e => logGlass(`Header erreur : ${e?.message || e}`, 'warn'));
            }
            if (!isTabBarForbidden && !isOverlayOpen) {
                window.Capacitor?.Plugins?.NativeTabBar?.show?.().catch(() => {});
            } else if (isTabBarForbidden) {
                window.Capacitor?.Plugins?.NativeTabBar?.hide?.().catch(() => {});
            }
        };

        // 🍏 iOS bfcache swipe-back: ALWAYS re-evaluate TabBar & header buttons on pageshow
        window.addEventListener('pageshow', (e) => {
            logGlass(`pageshow path=${window.location.pathname} persisted=${!!e?.persisted}`);
            this.syncNativeTabBarVisibility();
            this.syncNativeHeaderButtonsVisibility();
        });

        if (window.newketInitialized || window.componentsLoaded || document.readyState === 'complete') {
            setTimeout(revealNativeBars, 80);
        } else {
            window.addEventListener('componentsLoaded', () => setTimeout(revealNativeBars, 150), { once: true });
            window.addEventListener('newketReady', () => setTimeout(revealNativeBars, 150), { once: true });
            setTimeout(revealNativeBars, 1600); // Safety fallback matching splash screen duration
        }

        // ------------------------------------------------------------------
        // Auto-hide / auto-show when a web overlay (sidebar, panier, drawer)
        // opens or closes. Since our native overlay sits on top of WKWebView,
        // it must be hidden while any web panel is visible.
        // ------------------------------------------------------------------
        const isAnyWebModalOpen = () => this.isAnyWebModalOpen();

        const isAnyWebOverlayOpen = () => {
            if (window.SidebarManager?.state?.isDrawerOpen) return true;
            const callFull = document.getElementById('dt-call-fullscreen');
            if (callFull && !callFull.classList.contains('hidden')) return true;
            const globalCallFull = document.getElementById('dt-global-call-fullscreen');
            if (globalCallFull && !globalCallFull.classList.contains('hidden')) return true;
            const chatToast = document.getElementById('dt-chat-toast-pill');
            if (chatToast) return true;
            const menu = document.getElementById('mobileMenu');
            if (menu && (menu.classList.contains('active') || document.body.classList.contains('mobile-menu-open') || document.documentElement.classList.contains('mobile-menu-open') || menu.getAttribute('aria-hidden') === 'false' || menu.style.visibility === 'visible' || menu.style.opacity === '1')) return true;
            const cart = document.getElementById('cartSlideOver');
            if (cart && (!cart.classList.contains('translate-x-full') || (cart.parentElement && !cart.parentElement.classList.contains('hidden') && !cart.classList.contains('translate-x-full')))) return true;
            const fav = document.getElementById('favoritesSlideOver');
            if (fav && !fav.classList.contains('translate-x-full')) return true;
            const notif = document.getElementById('notificationsSlideOver');
            if (notif && !notif.classList.contains('translate-x-full')) return true;
            const adminSb = document.getElementById('adminSidebar');
            if (adminSb && adminSb.classList.contains('translate-x-0') && window.innerWidth < 1024) return true;
            const vendorSb = document.getElementById('vendorSidebar');
            if (vendorSb && vendorSb.classList.contains('translate-x-0') && window.innerWidth < 1024) return true;
            const customerSb = document.getElementById('customerSidebar');
            if (customerSb && customerSb.classList.contains('translate-x-0') && window.innerWidth < 1024) return true;
            const searchContainer = document.getElementById('mobileSearchContainer');
            if (searchContainer && !searchContainer.classList.contains('user-hidden-on-mobile') && window.innerWidth < 1024) return true;
            const debugPanel = document.getElementById('nk-debug-panel');
            if (debugPanel && debugPanel.style.display !== 'none') return true;
            if (isAnyWebModalOpen()) return true;
            return false;
        };

        let _isOverlayActive = false;
        let _lastCloseConfigKey = '';
        let _overlayDebounceTimer = null;

        const _hasFavoritesItems = () => {
            try {
                return (window.FavoritesManager?.getFavorites?.() || []).length > 0;
            } catch (_) {
                return false;
            }
        };

        const _hasUnreadNotifications = () => {
            try {
                const isLoggedIn = !!(
                    window.AuthManager?.user?.id ||
                    localStorage.getItem('newketUserId') ||
                    localStorage.getItem('newketUserEmail')
                );
                if (!isLoggedIn) return false;
                if (typeof window.NotificationManager?.getUnreadCount === 'function') {
                    return window.NotificationManager.getUnreadCount() > 0;
                }
                const list = window.NotificationManager?.getNotifications?.() || [];
                return Array.isArray(list) && list.some(n => !n.read);
            } catch (_) {
                return false;
            }
        };

        const _getOverlayCloseConfig = () => {
            const fav = document.getElementById('favoritesSlideOver');
            if (fav && !fav.classList.contains('translate-x-full')) {
                return _hasFavoritesItems()
                    ? { position: 'top-right', actionIcon: 'trash', actionType: 'clearFavorites' }
                    : { position: 'top-right' };
            }
            const notif = document.getElementById('notificationsSlideOver');
            if (notif && !notif.classList.contains('translate-x-full')) {
                return _hasUnreadNotifications()
                    ? { position: 'top-right', actionIcon: 'checkmark', actionType: 'markAllRead' }
                    : { position: 'top-right' };
            }
            return { position: 'top-right' };
        };

        const isMainMobileMenuOpen = () => {
            const menu = document.getElementById('mobileMenu');
            return !!(menu && (
                menu.classList.contains('active') ||
                document.body.classList.contains('mobile-menu-open') ||
                document.documentElement.classList.contains('mobile-menu-open') ||
                menu.getAttribute('aria-hidden') === 'false' ||
                menu.style.visibility === 'visible' ||
                menu.style.opacity === '1'
            ));
        };

        const getOpenNativeCloseDrawer = () => {
            // Priorité aux tiroirs (Favoris, Notifications, Panier) sur #mobileMenu
            const drawers = [
                { type: 'favorites', id: 'favoritesSlideOver', closeSel: '#favoritesCloseBtn, .drawer-close-btn, button[aria-label*="Fermer" i]' },
                { type: 'notifications', id: 'notificationsSlideOver', closeSel: '#notificationsCloseBtn, .drawer-close-btn, button[aria-label*="Fermer" i]' },
                { type: 'cart', id: 'cartSlideOver', closeSel: '#cartCloseBtn, #closeCartBtn, .cart-close-btn, button[onclick*="_hideSlideOver"], button[onclick*="toggleCartUI"], button[aria-label*="Fermer" i], button[aria-label*="close" i], button' },
            ];
            for (const d of drawers) {
                const panel = document.getElementById(d.id);
                if (panel && !panel.classList.contains('translate-x-full')) {
                    const closeBtn = panel.querySelector(d.closeSel);
                    return { type: d.type, panel, closeBtn };
                }
            }
            if (isMainMobileMenuOpen()) {
                return {
                    type: 'mobileMenu',
                    panel: document.getElementById('mobileMenu'),
                    closeBtn: document.getElementById('closeMobileMenu')
                };
            }
            return null;
        };

        const _hideCloseButton = () => {
            document.documentElement.classList.remove('has-native-menu-close', 'has-native-drawer-action');
            plugin.hideClose?.().catch?.(() => {});
        };

        const _showMainMenuNativeClose = (drawerInfo = null) => {
            const info = drawerInfo || getOpenNativeCloseDrawer();
            const panel = info?.panel || document.getElementById('mobileMenu');
            const btn = info?.closeBtn || document.getElementById('closeMobileMenu');
            const payload = { position: 'top-right', icon: 'xmark', size: 44 };
            if (info?.type === 'favorites' && _hasFavoritesItems()) {
                payload.actionIcon = 'trash';
                payload.actionType = 'clearFavorites';
            } else if (info?.type === 'notifications' && _hasUnreadNotifications()) {
                payload.actionIcon = 'checkmark';
                payload.actionType = 'markAllRead';
            }
            logGlass(`showClose drawer=${info?.type || 'none'} hasBtn=${!!btn} id=${btn?.id || ''} action=${payload.actionIcon || 'none'}`);
            if (panel && btn) {
                try {
                    const panelRect = panel.getBoundingClientRect();
                    const btnRect = btn.getBoundingClientRect();
                    if (btnRect.width > 0 && btnRect.height > 0) {
                        const isLeftDrawer = info?.type === 'mobileMenu';
                        const panelFinalLeft = isLeftDrawer ? 0 : Math.max(0, window.innerWidth - panelRect.width);
                        payload.centerX = Math.round(panelFinalLeft + (btnRect.left - panelRect.left) + btnRect.width / 2);
                        payload.centerY = Math.round(btnRect.top + btnRect.height / 2);
                    }
                } catch (_) {}
            }
            // Apply immediately on Team 1 to eliminate any flash of Web buttons before Swift replies
            if (getOpenNativeCloseDrawer()) {
                document.documentElement.classList.add('has-native-menu-close');
                document.documentElement.classList.toggle('has-native-drawer-action', !!payload.actionIcon);
            }
            plugin.showClose?.(payload)
                ?.then?.((res) => {
                    logGlass(`showClose resolved drawer=${info?.type || 'none'} res=${JSON.stringify(res)} pos=(${payload.centerX ?? 'def'},${payload.centerY ?? 'def'})`);
                    if (res?.shown === true && getOpenNativeCloseDrawer()) {
                        document.documentElement.classList.add('has-native-menu-close');
                        document.documentElement.classList.toggle('has-native-drawer-action', !!payload.actionIcon);
                    } else {
                        document.documentElement.classList.remove('has-native-menu-close', 'has-native-drawer-action');
                    }
                })
                ?.catch?.((err) => {
                    logGlass(`showClose ERR drawer=${info?.type || 'none'} err=${err?.message || err}`, 'warn');
                    document.documentElement.classList.remove('has-native-menu-close', 'has-native-drawer-action');
                });
        };

        const _hideButtons = () => {
            const isModal = isAnyWebModalOpen();
            const isSuccessOverlay = document.getElementById('orderSuccessOverlay') || document.getElementById('paymentSuccessOverlay');
            const isCallOverlay = (document.getElementById('dt-call-fullscreen') && !document.getElementById('dt-call-fullscreen').classList.contains('hidden')) ||
                                  (document.getElementById('dt-global-call-fullscreen') && !document.getElementById('dt-global-call-fullscreen').classList.contains('hidden'));
            const isToast = !!document.getElementById('dt-chat-toast-pill');
            const isDebugPanel = (document.getElementById('nk-debug-panel') && document.getElementById('nk-debug-panel').style.display !== 'none');
            const mainMenuOpen = isMainMobileMenuOpen();
            // Désactiver le flou topEdgeEffect dès qu'un menu latéral, tiroir ou modale est ouvert
            plugin.setTopEdgeEffect?.({ hidden: true }).catch?.(() => {});
            if (isDashboard && window.SidebarManager?.state?.isDrawerOpen
                && !isModal && !isSuccessOverlay && !isCallOverlay && !isToast && !isDebugPanel) {
                _isOverlayActive = true;
                _lastCloseConfigKey = 'dashboard_sidebar';
                _hideCloseButton();
                plugin.show({ showLeft: true, showRight: true, leftIcon: 'line.3.horizontal',
                    rightIcon: 'rectangle.portrait.and.arrow.right', title: pageTitle }).catch(() => {});
                return;
            }
            // 🍏 Menu principal / Favoris / Notifications / Panier (iOS 26+) : vrai xmark Liquid Glass natif
            const activeCloseDrawer = getOpenNativeCloseDrawer();
            const hasSidebarDrawer = Boolean(
                window.SidebarManager?.state?.isDrawerOpen ||
                ['adminSidebar', 'vendorSidebar', 'customerSidebar'].some(id =>
                    window.innerWidth < 1024 && document.getElementById(id)?.classList.contains('translate-x-0')
                )
            );
            if (activeCloseDrawer && !isModal && !isSuccessOverlay && !isCallOverlay && !isToast && !isDebugPanel && !hasSidebarDrawer) {
                const actionState = activeCloseDrawer.type === 'favorites'
                    ? (_hasFavoritesItems() ? 'trash' : 'none')
                    : (activeCloseDrawer.type === 'notifications'
                        ? (_hasUnreadNotifications() ? 'checkmark' : 'none')
                        : 'none');
                const drawerKey = `drawer_native_close_${activeCloseDrawer.type}_${actionState}`;
                if (_isOverlayActive && _lastCloseConfigKey === drawerKey) return;
                _isOverlayActive = true;
                _lastCloseConfigKey = drawerKey;
                plugin.update({ showLeft: false, showRight: false }).catch(() => {});
                window.Capacitor?.Plugins?.NativeTabBar?.hide?.().catch(() => {});
                _showMainMenuNativeClose(activeCloseDrawer);
                // Re-sync once after drawer slide-in / async data load so trash/checkmark appear without requiring a tap
                if (activeCloseDrawer.type === 'favorites' || activeCloseDrawer.type === 'notifications') {
                    logGlass(`drawerOpen type=${activeCloseDrawer.type} initialAction=${actionState} key=${drawerKey}`);
                    setTimeout(() => {
                        const stillOpen = getOpenNativeCloseDrawer();
                        if (!stillOpen || stillOpen.type !== activeCloseDrawer.type) {
                            logGlass(`drawerResync skip type=${activeCloseDrawer.type} stillOpen=${stillOpen?.type || 'none'}`);
                            return;
                        }
                        const nextActionState = stillOpen.type === 'favorites'
                            ? (_hasFavoritesItems() ? 'trash' : 'none')
                            : (_hasUnreadNotifications() ? 'checkmark' : 'none');
                        const nextKey = `drawer_native_close_${stillOpen.type}_${nextActionState}`;
                        logGlass(`drawerResync check type=${stillOpen.type} prev=${actionState} next=${nextActionState} changed=${nextKey !== _lastCloseConfigKey}`);
                        if (nextKey !== _lastCloseConfigKey) {
                            _lastCloseConfigKey = nextKey;
                            _showMainMenuNativeClose(stillOpen);
                        }
                    }, 220);
                }
                return;
            }
            // 🍏 Les modales web, plein écran d'appel et toasts masquent les boutons natifs Liquid Glass sans X natif parasite
            const hasWebDrawer = Boolean(activeCloseDrawer || hasSidebarDrawer);
            if (isModal || isSuccessOverlay || isCallOverlay || isToast || isDebugPanel || hasWebDrawer) {
                _isOverlayActive = true;
                _lastCloseConfigKey = 'modal_no_native_close';
                plugin.update({ showLeft: false, showRight: false }).catch(() => {});
                _hideCloseButton();
                window.Capacitor?.Plugins?.NativeTabBar?.hide?.().catch(() => {});
                return;
            }
            const cfg = _getOverlayCloseConfig();
            const cfgKey = `${cfg.position}_${cfg.actionIcon || ''}`;
            if (_isOverlayActive && _lastCloseConfigKey === cfgKey) return;
            _isOverlayActive = true;
            _lastCloseConfigKey = cfgKey;
            plugin.update({ showLeft: false, showRight: false }).catch(() => {});
            // Web panels keep their own close controls.
            _hideCloseButton();
            window.Capacitor?.Plugins?.NativeTabBar?.hide?.().catch(() => {});
        };

        const _showButtons = () => {
            if (!_isOverlayActive) {
                if (!isAnyWebOverlayOpen()) this.syncNativeHeaderButtonsVisibility();
                return;
            }
            _isOverlayActive = false;
            _lastCloseConfigKey = '';
            _hideCloseButton();
            const currentIsAchat = window.location.pathname.includes('/achat');
            const currentIsPublish = isPublishPath(window.location.pathname);
            const currentIsLogin = window.location.pathname.includes('/login');
            const currentTitle = this.getNativeHeaderTitle(window.location.pathname);
            if (currentIsLogin) {
                plugin.setTopEdgeEffect?.({ hidden: true }).catch?.(() => {});
                plugin.update({ showLeft: true, showRight: false, showHome: false, leftText: '', leftIcon: 'house', title: 'Connexion' }).catch(() => {});
            } else if (currentIsAchat || currentIsPublish) {
                plugin.setTopEdgeEffect?.({ hidden: !hasNativeScrollEdge || isAdmin }).catch?.(() => {});
                plugin.update({ showLeft: true, showRight: false, showHome: false, leftText: '', leftIcon: 'chevron.backward', title: currentTitle }).catch(() => {});
            } else if (!isMinimal) {
                plugin.setTopEdgeEffect?.({ hidden: !hasNativeScrollEdge || isAdmin }).catch?.(() => {});
                plugin.update({ showLeft: true, showRight: true, showHome: isDashboard, leftText: '', leftIcon: 'line.3.horizontal', rightIcon, title: currentTitle }).catch(() => {});
            }
            if (!isTabBarForbidden) {
                window.Capacitor?.Plugins?.NativeTabBar?.show?.().catch(() => {});
            }
        };


        // 🍏 Fermer les overlays et masquer les boutons d'en-tête lors du déchargement (évite que les boutons LG de l'ancienne page restent affichés et incliquables pendant un back/swipe-back)
        const _clearNativeHeaderOnLeave = (evtName) => {
            logGlass(`${evtName} path=${window.location.pathname}`);
            _hideCloseButton();
            plugin.update?.({ showLeft: false, showRight: false, showHome: false })?.catch?.(() => {});
        };
        window.addEventListener('beforeunload', () => _clearNativeHeaderOnLeave('beforeunload'));
        window.addEventListener('pagehide', () => _clearNativeHeaderOnLeave('pagehide'));

        const _closeActiveDrawer = () => {
            const active = getOpenNativeCloseDrawer();
            if (active?.type === 'favorites') {
                if (typeof window.DrawersManager?.closeFavorites === 'function') {
                    window.DrawersManager.closeFavorites();
                } else {
                    active.closeBtn?.click();
                }
                return;
            }
            if (active?.type === 'notifications') {
                if (typeof window.DrawersManager?.closeNotifications === 'function') {
                    window.DrawersManager.closeNotifications();
                } else {
                    active.closeBtn?.click();
                }
                return;
            }
            if (active?.type === 'cart') {
                if (typeof window.CartManager?.toggleCartUI === 'function') {
                    window.CartManager.toggleCartUI();
                } else {
                    active.closeBtn?.click();
                }
                return;
            }
            if (typeof window.closeMobileMenu === 'function') {
                window.closeMobileMenu(true);
            } else {
                document.getElementById('closeMobileMenu')?.click();
            }
        };

        // -- Wire native Liquid Glass closeTap --> close active drawer (main menu, favorites, notifications, cart)
        plugin.addListener('closeTap', _closeActiveDrawer);

        // Global events that web layers dispatch when they open/close
        window.addEventListener('nativeOverlayOpen',  _hideButtons);
        window.addEventListener('nativeOverlayClose', () => {
            setTimeout(() => {
                if (isAnyWebOverlayOpen()) _hideButtons();
                else _showButtons();
            }, 80);
        });
        const _syncNativeDrawerActionOnDataChange = () => {
            const active = getOpenNativeCloseDrawer();
            if (active && (active.type === 'favorites' || active.type === 'notifications')) {
                _hideButtons();
            }
        };
        window.addEventListener('favoritesUpdated', _syncNativeDrawerActionOnDataChange);
        window.addEventListener('notificationsUpdated', _syncNativeDrawerActionOnDataChange);

        // Debounced observer: only react when overlay state actually flips
        const bodyOverlayObserver = new MutationObserver(() => {
            if (_overlayDebounceTimer) clearTimeout(_overlayDebounceTimer);
            _overlayDebounceTimer = setTimeout(() => {
                const isOpen = isAnyWebOverlayOpen();
                if (isOpen) {
                    _hideButtons();
                } else if (!isOpen && _isOverlayActive) {
                    _showButtons();
                }
            }, 50);
        });
        bodyOverlayObserver.observe(document.body, { attributes: true, subtree: true, attributeFilter: ['class', 'style', 'aria-hidden'] });

        // -- Wire action tap (Native Swift Liquid Glass Trash / Checkmark) --> trigger slide-over action
        plugin.addListener('actionTap', (data) => {
            if (data?.action === 'clearFavorites') {
                if (window.DrawersManager && typeof window.DrawersManager.clearAllFavorites === 'function') {
                    window.DrawersManager.clearAllFavorites();
                } else if (window.FavoritesManager && typeof window.FavoritesManager.clearAll === 'function') {
                    window.FavoritesManager.clearAll();
                }
            } else if (data?.action === 'markAllRead') {
                if (window.DrawersManager && typeof window.DrawersManager.markAllNotificationsRead === 'function') {
                    window.DrawersManager.markAllNotificationsRead();
                } else if (window.NotificationManager && typeof window.NotificationManager.markAllAsRead === 'function') {
                    window.NotificationManager.markAllAsRead();
                }
            }
        });


        // 🍏 iOS 26+ Scroll Edge Effect natif prioritaire, avec repli CSS (#nk-ios26-scroll-blur) si indisponible
        if (!hasNativeScrollEdge && !document.getElementById('nk-ios26-scroll-blur') && !isLogin && !isMinimal && !isAdmin) {
            const blurEl = document.createElement('div');
            blurEl.id = 'nk-ios26-scroll-blur';
            blurEl.setAttribute('aria-hidden', 'true');
            document.body.appendChild(blurEl);
            let lastLoggedScrolled = null;
            const syncScrollBlur = (evt) => {
                const targetTop = (evt && evt.target && typeof evt.target.scrollTop === 'number') ? evt.target.scrollTop : 0;
                const y = Math.max(
                    window.scrollY || 0,
                    document.documentElement.scrollTop || 0,
                    document.body.scrollTop || 0,
                    targetTop
                );
                const isScrolled = y > 0;
                blurEl.classList.toggle('is-scrolled', isScrolled);
                if (isScrolled !== lastLoggedScrolled) {
                    lastLoggedScrolled = isScrolled;
                    logGlass(`scrollBlur y=${Math.round(y)} scrolled=${isScrolled} opacity=${window.getComputedStyle(blurEl).opacity} z=${window.getComputedStyle(blurEl).zIndex} h=${Math.round(blurEl.getBoundingClientRect().height)}`);
                }
            };
            syncScrollBlur();
            window.addEventListener('scroll', syncScrollBlur, { passive: true, capture: true });
            document.addEventListener('scroll', syncScrollBlur, { passive: true, capture: true });
            logGlass(`scrollBlur fallback mounted (html.is-liquid-glass=${document.documentElement.classList.contains('is-liquid-glass')})`);
        } else if (hasNativeScrollEdge) {
            document.getElementById('nk-ios26-scroll-blur')?.remove();
            logGlass('scrollBlur fallback skipped (nativeScrollEdge actif)');
        }

        // Activer le Scroll Edge Effect natif uniquement si disponible (sinon repli CSS #nk-ios26-scroll-blur)
        plugin.setTopEdgeEffect?.({ hidden: !hasNativeScrollEdge || isLogin || isMinimal || isAdmin || isAnyWebOverlayOpen() }).catch?.(() => {});

        // 🍏 Diagnostic rapide (haut de page + menus) pour repérer toute bande grise sur Équipe 1
        setTimeout(() => {
            try {
                const bg = (sel) => {
                    const el = document.querySelector(sel);
                    if (!el) return 'none';
                    const st = window.getComputedStyle(el);
                    return `${st.backgroundColor} (h=${Math.round(el.getBoundingClientRect().height)} z=${st.zIndex} disp=${st.display})`;
                };
                logGlass(`TOP-DIAG path=${window.location.pathname} html=${bg('html')} body=${bg('body')} bodyAfter=${window.getComputedStyle(document.body, '::after').display} nav=${bg('.main-header')} topbar=${bg('.dashboard-topbar')} dashHdr=${bg('.newket-dashboard-header')} placeholder=${bg('#header-placeholder')}`);
            } catch (e) {
                logGlass(`TOP-DIAG err: ${e?.message || e}`, 'warn');
            }
        }, 400);

        if (isLogin && !this._loginTitleSyncBound) {
            this._loginTitleSyncBound = true;
            document.addEventListener('click', (e) => {
                if (e.target.closest?.('#tabSignup, #goToSignupBtn')) {
                    plugin.update({ title: 'Inscription' }).catch(() => {});
                } else if (e.target.closest?.('#tabLogin, #backToLoginBtn')) {
                    plugin.update({ title: 'Connexion' }).catch(() => {});
                }
            }, true);
        }

        // -- Wire burger tap --> open mobile menu -------------------------
        const handleBackAction = () => {
            const currentPath = window.location.pathname;
            if (currentPath.includes('/login')) {
                const home = (typeof window.resolvePath === 'function') ? window.resolvePath('') : '/';
                window.location.href = home || '/';
                return;
            }
            const isAchat = currentPath.includes('/achat');
            if (isAchat) {
                let orderId = '';
                try {
                    const params = new URLSearchParams(window.location.search);
                    orderId = params.get('order_id') || params.get('order');
                } catch (_) {}
                if (!orderId) {
                    try {
                        orderId = localStorage.getItem('last_viewed_order_id') || localStorage.getItem('newket_current_order_id') || '';
                    } catch (_) {}
                }
                const dest = (typeof window.resolvePath === 'function') ? window.resolvePath('customer-dashboard') : '/customer-dashboard';
                if (orderId && orderId.trim()) {
                    const cleanId = orderId.trim();
                    try {
                        localStorage.setItem('nk_auto_open_order_id', cleanId);
                        localStorage.setItem('last_viewed_order_id', cleanId);
                    } catch (_) {}
                    window.location.href = `${dest}?order_id=${encodeURIComponent(cleanId)}`;
                    return;
                }
                window.location.href = dest;
                return;
            }
            if (window.history.length > 1) {
                window.history.back();
            } else {
                const dest = (typeof window.resolvePath === 'function') ? window.resolvePath('customer-dashboard') : '/customer-dashboard';
                window.location.href = dest;
            }
        };
        plugin.addListener('homeTap', () => {
            const home = (typeof window.resolvePath === 'function') ? window.resolvePath('') : '/';
            window.location.href = home || '/';
        });
        plugin.addListener('backTap', handleBackAction);

        plugin.addListener('burgerTap', (data) => {
            const currentPath = window.location.pathname;
            if (data?.icon === 'house' || currentPath.includes('/login')) {
                const home = (typeof window.resolvePath === 'function') ? window.resolvePath('') : '/';
                window.location.href = home || '/';
                return;
            }
            const isAchat = currentPath.includes('/achat');
            if (isAchat || data?.icon?.includes('chevron') || data?.icon?.includes('arrow')) {
                handleBackAction();
                return;
            }
            const isDash = isDashboard || currentPath.includes('-dashboard') || currentPath.includes('dashboard') || currentPath.includes('/admin') ||
                           !!document.getElementById('vendorSidebar') || !!document.getElementById('customerSidebar') || !!document.getElementById('adminSidebar');

            if (isDash) {
                if (document.getElementById('vendorMobileBtn')) {
                    document.getElementById('vendorMobileBtn').click();
                } else if (document.getElementById('customerMobileBtn')) {
                    document.getElementById('customerMobileBtn').click();
                } else if (document.getElementById('adminMobileMenuBtn')) {
                    document.getElementById('adminMobileMenuBtn').click();
                } else if (typeof window.SidebarManager?.toggle === 'function') {
                    window.SidebarManager.toggle();
                }
            } else {
                if (typeof window.openMobileMenu === 'function') {
                    window.openMobileMenu();
                } else if (document.getElementById('mobileMenuBtn')) {
                    document.getElementById('mobileMenuBtn').click();
                } else if (typeof window.SidebarManager?.toggle === 'function') {
                    window.SidebarManager.toggle();
                }
            }
        });

        // -- Wire native Liquid Glass expanding search events (iOS 26+)
        plugin.addListener('searchSubmit', (data) => {
            const q = String(data?.query || '').trim();
            if (!q) return;
            const dest = (typeof window.resolvePath === 'function') ? window.resolvePath('catalog') : '/catalog';
            window.location.href = `${dest}?q=${encodeURIComponent(q)}`;
        });
        plugin.addListener('searchChange', (data) => {
            const input = document.getElementById('searchInput');
            if (input) {
                input.value = String(data?.query || '');
                input.dispatchEvent(new Event('input', { bubbles: true }));
            }
        });
        plugin.addListener('searchClose', () => {
            window.SearchManager?.closeSearchOverlay?.();
        });

        // -- Wire right tap --> search or logout --------------------------
        plugin.addListener('rightTap', () => {
            if (isDashboard) {
                if (typeof window.AuthManager?.handleLogoutClick === 'function') {
                    const logoutBtn = document.querySelector('[data-logout-safe], [data-action="logout"]');
                    window.AuthManager.handleLogoutClick(logoutBtn || document.body);
                } else {
                    document.querySelector('[data-logout-safe], [data-action="logout"]')?.click();
                }
            } else if (typeof plugin.showSearch === 'function') {
                plugin.showSearch({ placeholder: 'Rechercher sur NewKet...' }).catch(() => {
                    const sc = document.getElementById('mobileSearchContainer');
                    if (sc) sc.classList.remove('user-hidden-on-mobile');
                });
            } else {
                const sc = document.getElementById('mobileSearchContainer');
                if (sc) {
                    const isOpening = sc.classList.contains('user-hidden-on-mobile');
                    sc.classList.toggle('user-hidden-on-mobile');
                    if (isOpening) {
                        // Search panel is now visible → hide buttons
                        _hideButtons();
                        setTimeout(() => document.getElementById('searchInput')?.focus(), 50);
                        // Watch for close (re-add class = close)
                        const searchObs = new MutationObserver(() => {
                            if (sc.classList.contains('user-hidden-on-mobile')) {
                                _showButtons();
                                searchObs.disconnect();
                            }
                        });
                        searchObs.observe(sc, { attributes: true, attributeFilter: ['class'] });
                    }
                } else {
                    document.getElementById('mobileHeaderSearchBtn')?.click();
                }
            }
        });
    },
    bindGlobalActions() {
        if (this.globalActionsBound) return;
        this.globalActionsBound = true;

        document.addEventListener('click', (event) => {
            // Déconnexion universelle : capte [data-logout-safe], [data-action="logout"] et .sidebar-logout
            const logoutTrigger = event.target.closest('[data-logout-safe], [data-action="logout"], .sidebar-logout');
            if (logoutTrigger) {
                event.preventDefault();
                event.stopPropagation();
                console.log('[LOGOUT 1/6] 🔘 Clic déconnexion capté sur :', logoutTrigger.tagName, logoutTrigger.className || logoutTrigger.id);
                if (window.AuthManager?.handleLogoutClick) {
                    window.AuthManager.handleLogoutClick(logoutTrigger);
                } else if (window.AuthManager?.logout) {
                    console.log('[LOGOUT 1/6-bis] Appel direct AuthManager.logout(true)');
                    window.AuthManager.logout(true);
                }
                return;
            }

            const trigger = event.target.closest('[data-action]');
            if (!trigger) return;

            const action = trigger.dataset.action;
            if (action === 'install-app') {
                event.preventDefault();
                if (window.AppNotifications) AppNotifications.promptInstall();
            }
        });

        // Prevent full page reload when clicking "Accueil" (home link) while already on the homepage.
        // Instead, smoothly scroll to the top of the page.
        document.addEventListener('click', (event) => {
            const homeLink = event.target.closest('a[href="/"], a[href="/index.html"]');
            if (!homeLink) return;

            const currentPath = window.location.pathname;
            const isOnHomePage = currentPath === '/' || currentPath === '/index.html';

            if (isOnHomePage) {
                event.preventDefault();
                window.scrollTo({ top: 0, behavior: 'smooth' });
            }
        });
    },

    normalizeSocialUrl(value, network) {
        const raw = String(value || '').trim();
        if (!raw) return '';
        if (/^https?:\/\//i.test(raw)) return raw;
        const handle = raw.replace(/^@/, '');
        if (network === 'instagram') return `https://www.instagram.com/${handle}`;
        if (network === 'facebook') return `https://www.facebook.com/${handle}`;
        if (network === 'x') return `https://x.com/${handle}`;
        if (network === 'linkedin') return `https://www.linkedin.com/in/${handle}`;
        return `https://${raw}`;
    },

    applyConfiguredSocialLinks() {
        const defaults = {
            instagram: 'https://www.instagram.com/benimakiese007',
            facebook: 'https://www.facebook.com/Benimakiese007',
            x: 'https://x.com/lephoenixman',
            linkedin: 'https://www.linkedin.com/company/newket'
        };
        const configLinks = window.ConfigManager?.getConfig?.().socialLinks || {};
        const links = {
            instagram: configLinks.instagram || defaults.instagram,
            facebook: configLinks.facebook || defaults.facebook,
            x: configLinks.x || configLinks.twitter || defaults.x,
            linkedin: configLinks.linkedin || defaults.linkedin
        };

        Object.entries(links).forEach(([network, href]) => {
            const normalizedHref = this.normalizeSocialUrl(href, network);
            document.querySelectorAll(`[data-social-link="${network}"]`).forEach((anchor) => {
                const safeHref = window.safeUrl ? window.safeUrl(normalizedHref) : normalizedHref;
                anchor.href = safeHref || defaults[network];
                anchor.classList.toggle('hidden', !safeHref);
            });
        });
    },

    /**
     * Ensures page content is not hidden behind the fixed header.
     */
    setupHeaderSpacing() {
        const adjust = () => {
            const header = document.querySelector('.main-header');
            const placeholder = document.getElementById('header-placeholder');
            if (!header || !placeholder) return;

            // Separate read and write to avoid forced reflows
            requestAnimationFrame(() => {
                // DOM READ
                const rect = header.getBoundingClientRect();
                // Use rect.bottom instead of offsetHeight to account for transforms and subpixel rounding.
                const height = Math.max(0, Math.round(rect.bottom));
                if (height === 0) return;

                requestAnimationFrame(() => {
                    // DOM WRITE
                    document.documentElement.style.setProperty('--header-height', `${height}px`);
                    placeholder.style.minHeight = `${height}px`;
                    const spacer = document.getElementById('dynamic-header-spacer');
                    if (spacer) spacer.remove();
                    document.documentElement.style.scrollPaddingTop = `${height + 20}px`;
                });
            });
        };

        adjust();
        // Extra passes to catch late-loading assets (logo/font) on mobile browsers
        requestAnimationFrame(adjust);
        setTimeout(adjust, 250);
        window.addEventListener('load', adjust, { once: true });
        if (document.fonts?.ready) {
            document.fonts.ready.then(adjust).catch(() => {});
        }
        window.addEventListener('resize', adjust);
        
        // Observer for dynamic header changes (e.g. banners)
        const header = document.querySelector('.main-header');
        if (header && window.ResizeObserver && !this.headerResizeObserver) {
            this.headerResizeObserver = new ResizeObserver(adjust);
            this.headerResizeObserver.observe(header);
        }
    },

    async loadComponent(elementId, path, fallbackHTML = '') {
        const element = document.getElementById(elementId);
        if (!element) return;

        // If the element already has content (pre-injected by Vite at build time),
        // just re-process its innerHTML for dynamic tokens (AUTH_ONLY, ACCOUNT_PATH, etc.)
        // This avoids FOUC: the nav is visible instantly without waiting for JS.
        if (element.children.length > 0) {
            this.injectHTML(element, element.innerHTML);
                if (elementId === 'header-placeholder') this.setupHeaderSpacing();
            return;
        }

        // Use inline HTML directly to avoid 404 errors and speed up loading
        if (fallbackHTML) {
            this.injectHTML(element, fallbackHTML);
                if (elementId === 'header-placeholder') this.setupHeaderSpacing();
            return;
        }

        try {
            // Adjust path based on current directory depth
            const adjustedPath = this.getAdjustedPath(path);
            const response = await fetch(adjustedPath);
            if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
            
            const html = await response.text();
            
            // SECURITY: Check if the fetched content is actually a full page (fallback)
            // If it contains <!DOCTYPE or <html, it's a server fallback and shouldn't be injected
            if (html.toLowerCase().includes('<!doctype') || html.toLowerCase().includes('<html')) {
                throw new Error(`Fetched content for ${path} appears to be a full HTML document (likely a fallback).`);
            }
            
            this.injectHTML(element, html);
            if (elementId === 'header-placeholder') this.setupHeaderSpacing();
        } catch (error) {
            console.error(`[NewKet] Failed to load component ${path}:`, error);
        }
    },

    injectHTML(element, html) {
        // Replace {{ROOT}} placeholder with actual relative path prefix
        const rootPrefix = this.getAdjustedPath('');
        
        // --- NEW: Sync Account Path Resolution ---
        const hasSession = !!window.AuthManager?.user || !!this._initialHasSession;
        const role = window.AuthManager?.role || (hasSession ? localStorage.getItem('newketRole') : null);
        let accountPath = 'login';
        
        if (hasSession && role) {
            if (role === 'admin') accountPath = 'admin';
            else if (role === 'supplier' || role === 'seller' || role === 'vendor') accountPath = 'vendor-dashboard';
            else accountPath = 'customer-dashboard';
        }

        // Resolve AUTH_ONLY blocks: show content only for authenticated users
        const authOnlyRegex = /\{\{AUTH_ONLY_START\}\}([\s\S]*?)\{\{AUTH_ONLY_END\}\}/g;
        const resolvedHTML = hasSession
            ? html.replace(authOnlyRegex, '$1')
            : html.replace(authOnlyRegex, '');

        let processedHTML = resolvedHTML
            .replace(/{{ROOT}}/g, '/')
            .replace(/{{ACCOUNT_PATH}}/g, accountPath);
        
        element.innerHTML = processedHTML;
        // Execute any inline scripts injected
        const scripts = element.querySelectorAll('script');
        scripts.forEach(oldScript => {
            const newScript = document.createElement('script');
            Array.from(oldScript.attributes).forEach(attr => newScript.setAttribute(attr.name, attr.value));
            newScript.appendChild(document.createTextNode(oldScript.innerHTML));
            oldScript.parentNode.replaceChild(newScript, oldScript);
        });
    },

    getAdjustedPath(path) {
        // Returns clean root-relative URLs (e.g. /catalog, /login, /admin/index).
        // The Vite dev middleware and Vercel rewrites map these to src/pages/*.html
        // transparently, so the browser URL stays clean.
        const root = '/';

        if (!path || path === '#' || path === './') {
            return root;
        }

        // Absolute URLs and javascript: pass through unchanged.
        if (path.startsWith('/') || path.startsWith('http') || path.startsWith('javascript:')) {
            return path;
        }

        // Normalise: strip leading ./ or extra /
        let cleanPath = path.replace(/^\.\//g, '').replace(/^\/+/g, '');

        // Strip legacy src/pages/ prefix so old callers still work.
        cleanPath = cleanPath.replace(/^src\/pages\//, '').replace(/^pages\//, '');

        // Strip .html extension — Vercel cleanUrls + dev middleware handle it
        cleanPath = cleanPath.replace(/\.html$/, '');

        // Admin shortcut: 'admin' or 'admin/' → /admin/index
        if (cleanPath === 'admin' || cleanPath === 'admin/') {
            cleanPath = 'admin/index';
        }

        // Separate query string if present
        let query = '';
        if (cleanPath.includes('?')) {
            const parts = cleanPath.split('?');
            cleanPath = parts[0];
            query = '?' + parts[1];
        }

        // Assets stay in src/
        if (cleanPath.startsWith('assets/')) {
            return root + 'src/' + cleanPath + query;
        }

        // Capacitor runs a simple static server. It needs the EXACT physical file path.
        const isCapacitorEnv = window.location.protocol === 'capacitor:' ||
            window.location.protocol === 'ionic:' ||
            document.documentElement.classList.contains('is-ios-capacitor') ||
            document.documentElement.classList.contains('capacitor-native') ||
            (window.Capacitor && ((typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform()) || window.Capacitor.isNative || window.Capacitor.getPlatform?.() === 'ios' || window.Capacitor.getPlatform?.() === 'android'));

        if (isCapacitorEnv) {
            if (cleanPath === '' || cleanPath === 'index') {
                return root + 'index.html' + query;
            }
            return root + 'src/pages/' + cleanPath + '.html' + query;
        }

        return root + cleanPath + query;
    },
};

window.ComponentLoader = ComponentLoader;

// Auto-init: guard against DOMContentLoaded already having fired (ES module behavior)
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => ComponentLoader.init());
} else {
    // DOM is already ready (module evaluated after DOMContentLoaded)
    ComponentLoader.init();
}


}
