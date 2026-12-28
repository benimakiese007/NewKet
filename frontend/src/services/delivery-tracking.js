/**
 * NewKet Realtime Delivery Tracker
 * 
 * Provides real-time bidirectional GPS tracking, in-app chat, and WebRTC voice calls
 * between Vendor and Customer using Supabase Realtime Broadcast (zero DB load) and Leaflet.js.
 * 
 * Features:
 * - 5-second throttled GPS updates with 5s heartbeat interval.
 * - In-App Realtime Chat with quick preset message chips.
 * - In-App WebRTC Voice Call (100% free, zero telecom charges, WebRTC P2P audio).
 * - Screen WakeLock API to keep device screens active while navigating.
 * - Automatic distance calculation (Haversine formula).
 * - Offline / stale signal detection ("Signal perdu il y a X sec").
 * - Privacy pause switch.
 * - Auto-teardown upon PIN validation (DELIVERED).
 */

(function () {
    'use strict';

    function _getApiUrl(path) {
        if (typeof window !== 'undefined' && typeof window.getApiBaseUrl === 'function') {
            const base = window.getApiBaseUrl();
            return path.startsWith('/') ? base + path.replace(/^\/api/, '') : base + '/' + path.replace(/^\/api/, '');
        }
        const isCap = typeof window !== 'undefined' && (window.location?.protocol === 'capacitor:' || !!window.Capacitor?.isNativePlatform?.());
        const base = isCap ? 'https://newket.vercel.app/api' : '/api';
        return path.startsWith('/') ? base + path.replace(/^\/api/, '') : base + '/' + path.replace(/^\/api/, '');
    }

    class DeliveryTracker {
        constructor() {
            this.orderId = null;
            this.role = null; // 'vendor' | 'customer'
            this.map = null;
            this.channel = null;
            this.watchId = null;
            this.wakeLock = null;
            this.isPaused = false;
            
            this.myLocation = null;
            this.peerLocation = null;
            this.lastPeerUpdate = null;
            this.staleInterval = null;
            this.heartbeatInterval = null;
            this.lastBroadcastLocation = null;

            // Session unique & Peer identification
            this.peerUserId = null;
            this.sessionToken = null;
            this.peerSessionToken = null;

            // WebRTC Call state
            this.peerConnection = null;
            this.localStream = null;
            this.remoteStream = null;
            this.callState = 'idle'; // 'idle' | 'calling' | 'incoming' | 'connected'
            this.callViewMode = 'fullscreen'; // 'fullscreen' | 'pip'
            this.callDurationSeconds = 0;
            this.callDurationInterval = null;
            this.isMuted = false;
            this.isSpeakerOn = false; // Haut-parleur OFF par défaut (comme WhatsApp / Téléphone)

            // PiP Drag & Snap state
            this.pipDrag = {
                isDragging: false,
                startX: 0,
                startY: 0,
                initialLeft: 0,
                initialTop: 0,
                hasMoved: false
            };

            this.markers = {
                vendor: null,
                customer: null
            };

            // Voice Note recording & playback state (max 30s)
            this.mediaRecorder = null;
            this.recordedAudioChunks = [];
            this.recordingStartTime = null;
            this.recordingTimerInterval = null;
            this.recordingStream = null;
            this.isRecordingVoice = false;
            this.currentPlayingAudio = null;
            this.currentPlayingBtn = null;
            this.renderedMessageKeys = new Set();

            this.dom = {
                container: null,
                mapEl: null,
                distanceEl: null,
                statusEl: null,
                pauseBtn: null,
                callBtn: null,
                chatInput: null,
                chatList: null,
                micBtn: null,
                voiceRecordingBar: null,
                voiceUploadingBar: null,
                voiceTimer: null,
                voiceCancelBtn: null,
                voiceSendBtn: null,
                callModal: null
            };
        }

        /**
         * Initialize and start tracking for a specific order.
         * @param {Object} options
         * @param {string} options.orderId
         * @param {string} options.role - 'vendor' | 'customer'
         * @param {HTMLElement|string} options.container - Container element or selector
         * @param {Object} [options.initialCustomerCoords] - Optional fallback { lat, lng }
         * @param {Function} [options.onStatusChange]
         */
        async start({ orderId, role, container, peerName = null, peerAvatar = null, myName = null, myAvatar = null, peerUserId = null, initialCustomerCoords = null, onStatusChange = null }) {
            this.orderId = orderId;
            this.role = role;
            this.peerName = peerName || (this.role === 'vendor' ? 'Client' : 'Vendeur');
            this.peerAvatar = peerAvatar || '';
            this.myName = myName || (this.role === 'vendor' ? 'Vendeur' : 'Client');
            this.myAvatar = myAvatar || '';
            this.peerUserId = peerUserId || null;
            this.sessionToken = sessionStorage.getItem('newket_session_token') || null;
            this.onStatusChange = onStatusChange;

            const root = typeof container === 'string' ? document.querySelector(container) : container;
            if (!root) {
                console.error('[DeliveryTracker] Container element not found.');
                return;
            }
            this.dom.container = root;

            // Ensure Leaflet is loaded
            if (typeof window.loadLeaflet === 'function') {
                await window.loadLeaflet();
            }

            if (!window.L) {
                this._renderError('Impossible de charger la carte Leaflet. Vérifiez votre connexion.');
                return;
            }

            this._buildUI();
            this._loadChatHistory();
            this._initMap(initialCustomerCoords);
            if (this.channel && this._channelOrderId !== this.orderId) {
                try {
                    const client = window.supabaseClient || (window.Supabase && window.Supabase.client);
                    if (client && typeof client.removeChannel === 'function') {
                        client.removeChannel(this.channel);
                    }
                } catch (e) {}
                this.channel = null;
                this._channelOrderId = null;
            }
            if (!this.channel) {
                this._initRealtime();
            }
            if (window.BackgroundLocationHub && typeof window.BackgroundLocationHub.startOrder === 'function') {
                window.BackgroundLocationHub.startOrder(this.orderId, this.role);
            }
            console.info(`[TRACKING][Modal] start id=${this.orderId} role=${this.role} channelState=${this.channel?.state}`);
            this._startLocationWatch();
            this._requestWakeLock();
            this._startStaleCheck();
        }

        /**
         * Build the map container, top header bar, mini-chat & call modal inside the target container.
         */
        _buildUI() {
            const isVendor = this.role === 'vendor';
            const isNative = typeof window.isNativeCapacitor === 'function' ? window.isNativeCapacitor() : (window.location?.protocol === 'capacitor:');
            const ua = typeof navigator !== 'undefined' ? (navigator.userAgent || '') : '';
            const isMobileDevice = isNative || /Android|iPhone|iPad|iPod|webOS|BlackBerry|IEMobile|Opera Mini/i.test(ua);
            const isPcUser = !isMobileDevice;
            let peerLabel = this.peerName || (isVendor ? 'Client' : 'Vendeur');
            if (typeof peerLabel === 'string' && peerLabel.includes('@')) {
                peerLabel = peerLabel.split('@')[0];
            }

            this.dom.container.innerHTML = `
                <div class="delivery-tracker-card bg-white rounded-2xl border border-gray-200 overflow-hidden shadow-sm flex flex-col">
                    <!-- Top Status Bar -->
                    <div class="p-3.5 bg-gray-900 text-white flex items-center justify-between gap-2">
                        <div class="flex items-center gap-2 min-w-0 flex-1">
                            <span class="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse flex-shrink-0"></span>
                            <div class="truncate">
                                <span class="text-xs font-bold uppercase tracking-wider text-gray-300 block">
                                    ${isVendor ? 'Livraison en direct (Vous ➔ Client)' : 'Suivi du Livreur en direct'}
                                </span>
                                <span id="dt-status-text" class="text-[11px] text-gray-400 font-medium">Recherche de signal GPS...</span>
                            </div>
                        </div>
                        <div class="flex items-center gap-1.5 flex-shrink-0">
                            <!-- Voice Call Button -->
                            <button id="dt-call-btn" type="button" class="px-2.5 py-1 text-xs font-bold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors flex items-center gap-1 shadow-sm" title="Appeler">
                                <iconify-icon icon="solar:phone-bold" width="14"></iconify-icon>
                                <span>Appeler</span>
                            </button>
                            <!-- Pause Button -->
                            <button id="dt-pause-btn" type="button" class="px-2 py-1 text-xs font-semibold rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-200 border border-gray-700 transition-colors flex items-center gap-1" title="Pause GPS">
                                <iconify-icon icon="solar:pause-circle-bold" width="14"></iconify-icon>
                                <span class="hidden sm:inline">Partage</span>
                            </button>
                        </div>
                    </div>

                    ${isPcUser ? `
                    <div class="px-3.5 py-2 bg-amber-50/90 border-b border-amber-200/80 text-[11px] text-amber-900 leading-tight flex items-center gap-2">
                        <iconify-icon icon="solar:laptop-minimalistic-bold" width="16" class="text-amber-600 flex-shrink-0"></iconify-icon>
                        <span><b>Sur ordinateur :</b> la position GPS est approximative (déduite de votre connexion internet).</span>
                    </div>
                    ` : ''}

                    <!-- Map View -->
                    <div class="relative w-full h-[280px] sm:h-[340px] bg-gray-100">
                        <div id="dt-map-viewport" class="w-full h-full z-0"></div>
                        
                        <!-- Floating Distance Badge -->
                        <div id="dt-distance-badge" class="absolute bottom-3 left-3 right-3 bg-white/95 backdrop-blur-md px-3.5 py-2.5 rounded-xl border border-gray-200/80 shadow-md flex items-center justify-between gap-2 z-[400]">
                            <div class="flex items-center gap-2 min-w-0">
                                <div class="w-8 h-8 rounded-lg bg-black text-white flex items-center justify-center flex-shrink-0">
                                    <iconify-icon icon="${isVendor ? 'solar:user-bold' : 'solar:box-minimalistic-bold'}" width="18"></iconify-icon>
                                </div>
                                <div class="truncate">
                                    <p class="text-[10px] uppercase font-bold text-gray-400 leading-tight">
                                        Position : ${this._escapeHtml(peerLabel)}
                                    </p>
                                    <p id="dt-distance-text" class="text-xs font-extrabold text-gray-900 truncate">
                                        Calcul de la distance...
                                    </p>
                                </div>
                            </div>
                            <button id="dt-recenter-btn" type="button" class="p-1.5 bg-gray-100 hover:bg-gray-200 rounded-lg text-gray-700 transition-colors" title="Recentrer">
                                <iconify-icon icon="solar:gps-bold" width="16"></iconify-icon>
                            </button>
                        </div>
                    </div>

                    <!-- Realtime Delivery In-App Mini-Chat -->
                    <div class="p-3 bg-gray-50 border-t border-gray-100 space-y-2">
                        <!-- Quick Message Chips -->
                        <div class="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar text-[11px]">
                            <button type="button" class="dt-chip-btn shrink-0 px-2.5 py-1 bg-white border border-gray-200 rounded-full font-medium text-gray-700 hover:bg-gray-100 transition-colors">
                                Je suis là !
                            </button>
                            <button type="button" class="dt-chip-btn shrink-0 px-2.5 py-1 bg-white border border-gray-200 rounded-full font-medium text-gray-700 hover:bg-gray-100 transition-colors">
                                Je t'attends au portail
                            </button>
                            <button type="button" class="dt-chip-btn shrink-0 px-2.5 py-1 bg-white border border-gray-200 rounded-full font-medium text-gray-700 hover:bg-gray-100 transition-colors">
                                J'arrive dans 2 min
                            </button>
                        </div>

                        <!-- Chat Messages Container -->
                        <div id="dt-chat-messages" class="max-h-[110px] overflow-y-auto space-y-1.5 pr-1 text-xs">
                            <div class="text-[11px] text-gray-400 italic text-center py-1">
                                Chat de livraison sécurisé. Écrivez un message ou note vocale...
                            </div>
                        </div>

                        <!-- Chat Input Form & Voice Bar -->
                        <div class="relative pt-1 overflow-hidden rounded-xl">
                            <form id="dt-chat-form" class="flex items-center gap-1.5 w-full">
                                <input id="dt-chat-input" type="text" placeholder="Message rapide..." 
                                    class="flex-1 min-w-0 bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs font-medium outline-none focus:border-black transition-colors" maxlength="150" />
                                
                                <button id="dt-mic-btn" type="button" class="w-8 h-8 rounded-xl bg-gray-100 hover:bg-emerald-50 hover:text-emerald-600 text-gray-700 flex items-center justify-center transition-colors shrink-0" title="Note vocale (max 30s)">
                                    <iconify-icon icon="solar:microphone-3-bold" width="16"></iconify-icon>
                                </button>

                                <button id="dt-chat-send-btn" type="submit" class="w-8 h-8 bg-black text-white rounded-xl hover:bg-gray-800 active:scale-95 transition-all flex items-center justify-center shrink-0" title="Envoyer">
                                    <iconify-icon icon="solar:plain-bold" width="14"></iconify-icon>
                                </button>
                            </form>

                            <!-- Voice Recording Bar (hidden by default) -->
                            <div id="dt-voice-recording-bar" class="hidden absolute inset-0 bg-white border border-emerald-400 rounded-xl px-2.5 py-1 flex items-center justify-between shadow-sm z-10 w-full">
                                <div class="flex items-center gap-2 min-w-0">
                                    <span class="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse shrink-0"></span>
                                    <span id="dt-voice-timer" class="text-xs font-mono font-bold text-gray-800 shrink-0">0:00 / 0:30</span>
                                    <span class="text-[10px] text-gray-400 hidden sm:inline truncate">Vocal...</span>
                                </div>
                                <div class="flex items-center gap-1 shrink-0">
                                    <button id="dt-voice-cancel-btn" type="button" class="w-8 h-8 text-gray-400 hover:text-rose-600 rounded-xl hover:bg-rose-50 active:scale-95 transition-all flex items-center justify-center" title="Annuler">
                                        <iconify-icon icon="solar:trash-bin-trash-bold" width="16"></iconify-icon>
                                    </button>
                                    <button id="dt-voice-send-btn" type="button" class="w-8 h-8 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white rounded-xl flex items-center justify-center transition-all shadow-sm" title="Envoyer le vocal">
                                        <iconify-icon icon="solar:plain-bold" width="14"></iconify-icon>
                                    </button>
                                </div>
                            </div>

                            <!-- Voice Uploading Bar (hidden by default) -->
                            <div id="dt-voice-uploading-bar" class="hidden absolute inset-0 bg-white/95 border border-gray-200 rounded-xl px-3 py-1.5 flex items-center justify-center gap-2 text-xs font-medium text-gray-600 z-10">
                                <iconify-icon icon="solar:refresh-circle-bold" class="animate-spin text-emerald-600" width="16"></iconify-icon>
                                <span>Envoi du vocal en cours...</span>
                            </div>
                        </div>
                    </div>

                    <!-- Privacy Notice -->
                    <div class="px-3.5 py-2 bg-gray-900 text-gray-400 flex items-center justify-between text-[11px]">
                        <span class="flex items-center gap-1 text-emerald-400 font-semibold">
                            <iconify-icon icon="solar:shield-check-bold" width="14"></iconify-icon>
                            Appel & Chat In-App Gratuits
                        </span>
                        <span class="font-medium text-gray-500">Actualisation 5s</span>
                    </div>

                    </div>
                </div>
            `;

            this.dom.mapEl = this.dom.container.querySelector('#dt-map-viewport');
            this.dom.statusEl = this.dom.container.querySelector('#dt-status-text');
            this.dom.distanceEl = this.dom.container.querySelector('#dt-distance-text');
            this.dom.pauseBtn = this.dom.container.querySelector('#dt-pause-btn');
            this.dom.callBtn = this.dom.container.querySelector('#dt-call-btn');
            this.dom.chatForm = this.dom.container.querySelector('#dt-chat-form');
            this.dom.chatInput = this.dom.container.querySelector('#dt-chat-input');
            this.dom.chatList = this.dom.container.querySelector('#dt-chat-messages');
            this.dom.micBtn = this.dom.container.querySelector('#dt-mic-btn');
            this.dom.voiceRecordingBar = this.dom.container.querySelector('#dt-voice-recording-bar');
            this.dom.voiceUploadingBar = this.dom.container.querySelector('#dt-voice-uploading-bar');
            this.dom.voiceTimer = this.dom.container.querySelector('#dt-voice-timer');
            this.dom.voiceCancelBtn = this.dom.container.querySelector('#dt-voice-cancel-btn');
            this.dom.voiceSendBtn = this.dom.container.querySelector('#dt-voice-send-btn');

            // Event Listeners
            this.dom.pauseBtn.addEventListener('click', () => this.togglePause());
            this.dom.callBtn.addEventListener('click', () => this.startCall());
            this.dom.container.querySelector('#dt-recenter-btn').addEventListener('click', () => this.recenter());

            // Voice Recording buttons
            if (this.dom.micBtn) {
                this.dom.micBtn.addEventListener('click', () => this._startVoiceRecording());
            }
            if (this.dom.voiceCancelBtn) {
                this.dom.voiceCancelBtn.addEventListener('click', () => this._cancelVoiceRecording());
            }
            if (this.dom.voiceSendBtn) {
                this.dom.voiceSendBtn.addEventListener('click', () => this._stopAndSendVoiceRecording());
            }

            // Chat Form submit
            const chatForm = this.dom.container.querySelector('#dt-chat-form');
            chatForm.addEventListener('submit', (e) => {
                e.preventDefault();
                this._sendChatMessage(this.dom.chatInput.value);
            });

            // Quick Message Chips
            this.dom.container.querySelectorAll('.dt-chip-btn').forEach(btn => {
                btn.addEventListener('click', () => {
                    this._sendChatMessage(btn.textContent.trim());
                });
            });

            // Build Floating / Fullscreen Call UI in body
            this._buildCallUI();
        }

        /**
         * Initialize Leaflet map instance.
         */
        _initMap(initialCustomerCoords) {
            const L = window.L;
            if (!L || !this.dom.mapEl) return;

            // Clean up any stale map
            if (this.dom.mapEl._leaflet_id && L.map._instances) {
                try {
                    delete this.dom.mapEl._leaflet_id;
                } catch (e) {}
            }

            const fallbackLat = initialCustomerCoords?.lat || -4.3224;
            const fallbackLng = initialCustomerCoords?.lng || 15.3070;

            this.map = L.map(this.dom.mapEl, {
                zoomControl: false,
                attributionControl: false
            }).setView([fallbackLat, fallbackLng], 15);

            L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
                maxZoom: 19
            }).addTo(this.map);

            L.control.zoom({ position: 'topright' }).addTo(this.map);

            // Custom icons
            const vendorHtml = `
                <div class="relative flex items-center justify-center">
                    <div class="w-10 h-10 rounded-full bg-emerald-600 text-white shadow-lg flex items-center justify-center border-2 border-white ring-2 ring-emerald-400/50 animate-bounce">
                        <iconify-icon icon="solar:box-minimalistic-bold" width="20"></iconify-icon>
                    </div>
                </div>`;
            const customerHtml = `
                <div class="relative flex items-center justify-center">
                    <div class="w-10 h-10 rounded-full bg-indigo-600 text-white shadow-lg flex items-center justify-center border-2 border-white ring-2 ring-indigo-400/50">
                        <iconify-icon icon="solar:user-bold" width="20"></iconify-icon>
                    </div>
                </div>`;

            this.vendorIcon = L.divIcon({
                className: 'custom-leaflet-marker-vendor',
                html: vendorHtml,
                iconSize: [40, 40],
                iconAnchor: [20, 20]
            });

            this.customerIcon = L.divIcon({
                className: 'custom-leaflet-marker-customer',
                html: customerHtml,
                iconSize: [40, 40],
                iconAnchor: [20, 20]
            });

            if (initialCustomerCoords && initialCustomerCoords.lat && initialCustomerCoords.lng) {
                this.markers.customer = L.marker([initialCustomerCoords.lat, initialCustomerCoords.lng], {
                    icon: this.customerIcon
                }).addTo(this.map);
            }
        }

        /**
         * Subscribe to Supabase Realtime Broadcast channel.
         */
        _initRealtime() {
            const client = window.supabaseClient || (window.Supabase && window.Supabase.client);
            if (!client || typeof client.channel !== 'function') {
                console.warn('[DeliveryTracker] Supabase client unavailable for realtime broadcast.');
                return;
            }

            const channelName = `order-tracking:${this.orderId}`;
            this._channelOrderId = this.orderId;
            this.channel = client.channel(channelName, {
                config: { broadcast: { self: false } }
            });

            this.channel
                .on('broadcast', { event: 'location-update' }, (payload) => {
                    this._handlePeerUpdate(payload.payload);
                })
                .on('broadcast', { event: 'tracking-pause' }, (payload) => {
                    this._handlePeerPause(payload.payload);
                })
                .on('broadcast', { event: 'chat-message' }, (payload) => {
                    this._handleIncomingChatMessage(payload.payload);
                })
                .on('broadcast', { event: 'call-signal' }, (payload) => {
                    this._handleCallSignal(payload.payload);
                })
                .subscribe((status) => {
                    if (status === 'SUBSCRIBED') {
                        if (this.dom.statusEl) {
                            this.dom.statusEl.textContent = 'Connecté au flux temps réel';
                        }
                    }
                });
        }

        /**
         * Start tracking local device GPS with watchPosition.
         */
        _startLocationWatch() {
            if (!('geolocation' in navigator)) {
                this._renderError('La géolocalisation n\'est pas supportée par votre appareil.');
                return;
            }

            let lastBroadcastTime = 0;
            const THROTTLE_MS = 4500; // 5 seconds roughly

            this.watchId = navigator.geolocation.watchPosition(
                (position) => {
                    const { latitude, longitude, accuracy, heading } = position.coords;
                    this.myLocation = { lat: latitude, lng: longitude, accuracy, heading };

                    this._updateMyMarker(this.myLocation);
                    this._updateDistance();

                    if (this.isPaused) return;

                    const now = Date.now();
                    if (now - lastBroadcastTime >= THROTTLE_MS) {
                        lastBroadcastTime = now;
                        this.lastBroadcastLocation = { ...this.myLocation };
                        this._broadcastLocation(this.myLocation);
                    }
                },
                (error) => {
                    console.warn('[DeliveryTracker] Geolocation error:', error.message);
                    if (this.dom.statusEl) {
                        this.dom.statusEl.textContent = error.code === 1 
                            ? 'Accès GPS refusé. Veuillez l\'activer.' 
                            : 'Signal GPS faible ou indisponible.';
                    }
                },
                {
                    enableHighAccuracy: true,
                    maximumAge: 3000,
                    timeout: 10000
                }
            );

            // Heartbeat: émettre toutes les 5 secondes même à l'arrêt complet
            this.heartbeatInterval = setInterval(() => {
                if (this.myLocation && !this.isPaused) {
                    this._broadcastLocation(this.myLocation);
                }
            }, 5000);
        }

        /**
         * Broadcast local coordinates.
         */
        _broadcastLocation(coords) {
            if (!this.channel) return;
            this.channel.send({
                type: 'broadcast',
                event: 'location-update',
                payload: {
                    role: this.role,
                    lat: coords.lat,
                    lng: coords.lng,
                    accuracy: coords.accuracy,
                    session_token: this.sessionToken,
                    timestamp: Date.now()
                }
            }).catch(err => console.warn('[DeliveryTracker] Broadcast send error:', err));
        }

        /**
         * Load persistent chat history from Supabase database for this order.
         */
        async _loadChatHistory() {
            const client = window.supabaseClient || (window.Supabase && window.Supabase.client);
            if (!client || !this.orderId) return;

            try {
                const { data, error } = await client
                    .from('delivery_chat_messages')
                    .select('*')
                    .eq('order_id', this.orderId)
                    .order('created_at', { ascending: true });

                if (error) {
                    console.warn('[DeliveryTracker] Could not load chat history:', error.message);
                    return;
                }

                if (Array.isArray(data) && data.length > 0) {
                    const placeholder = this.dom.chatList?.querySelector('.italic');
                    if (placeholder) placeholder.remove();

                    data.forEach(msg => {
                        const isMe = msg.sender_role === this.role;
                        const msgData = {
                            id: msg.id,
                            role: msg.sender_role,
                            type: msg.message_type,
                            text: msg.text,
                            audioUrl: msg.audio_url,
                            duration: msg.duration,
                            timestamp: new Date(msg.created_at).getTime()
                        };
                        this._renderChatBubble(msgData, isMe);
                    });
                }
            } catch (err) {
                console.warn('[DeliveryTracker] Chat history load error:', err);
            }
        }

        /**
         * Send a text message in the in-app delivery mini-chat.
         */
        _sendChatMessage(text) {
            const message = String(text || '').trim();
            if (!message) return;

            const msgData = {
                role: this.role,
                type: 'text',
                text: message,
                timestamp: Date.now()
            };

            // 1. Rendu immédiat local
            this._renderChatBubble(msgData, true);
            if (this.dom.chatInput) this.dom.chatInput.value = '';

            // 2. Diffusion en direct Supabase Realtime
            if (this.channel) {
                this.channel.send({
                    type: 'broadcast',
                    event: 'chat-message',
                    payload: msgData
                }).catch(err => console.warn('[DeliveryTracker] Chat send error:', err));
            }

            // 3. Persistance en BDD (historique sauvegardé)
            const client = window.supabaseClient || (window.Supabase && window.Supabase.client);
            if (client && this.orderId) {
                client.from('delivery_chat_messages').insert({
                    order_id: this.orderId,
                    sender_role: this.role,
                    message_type: 'text',
                    text: message
                }).then(({ error }) => {
                    if (error) console.warn('[DeliveryTracker] Chat message DB save error:', error.message);
                }).catch(() => {});
            }

            // 4. In-app realtime notification sur canal user-ring (si peerUserId)
            if (this.peerUserId) {
                this._sendUserChatMessageSignal({ messageType: 'text', text: message });
            }

            // 5. Push notification de secours (si le destinataire est hors de l'application)
            if (this.peerUserId) {
                this._sendChatPushNotification({ messageType: 'text', text: message });
            }
        }

        /**
         * Handle incoming chat message from peer.
         */
        _handleIncomingChatMessage(data) {
            if (!data || data.role === this.role) return;
            this._renderChatBubble(data, false);
            
            // Audio beep notification on incoming message
            this._playNotificationBeep();
        }

        /**
         * Start audio voice recording (max 30 seconds).
         */
        async _startVoiceRecording() {
            if (this.isRecordingVoice) return;

            if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
                alert("Votre navigateur ne supporte pas l'enregistrement audio.");
                return;
            }

            try {
                const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
                this.recordingStream = stream;

                // Support multiple audio formats across browsers (Chrome, Safari iOS, etc.)
                let mimeType = 'audio/webm;codecs=opus';
                if (!window.MediaRecorder || !MediaRecorder.isTypeSupported(mimeType)) {
                    mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' :
                               (MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4' :
                               (MediaRecorder.isTypeSupported('audio/aac') ? 'audio/aac' : ''));
                }

                this.mediaRecorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
                this.recordedAudioChunks = [];

                this.mediaRecorder.ondataavailable = (e) => {
                    if (e.data && e.data.size > 0) {
                        this.recordedAudioChunks.push(e.data);
                    }
                };

                this.isRecordingVoice = true;
                this.recordingStartTime = Date.now();

                // Show recording bar and hide text form to eliminate any black button leak
                if (this.dom.chatForm) {
                    this.dom.chatForm.classList.add('invisible');
                }
                if (this.dom.voiceRecordingBar) {
                    this.dom.voiceRecordingBar.classList.remove('hidden');
                }
                if (this.dom.voiceTimer) {
                    this.dom.voiceTimer.textContent = '0:00 / 0:30';
                }

                // Strict 30s auto-stop countdown
                const MAX_SECONDS = 30;
                this.recordingTimerInterval = setInterval(() => {
                    const elapsed = Math.floor((Date.now() - this.recordingStartTime) / 1000);
                    const formatted = `0:${elapsed < 10 ? '0' : ''}${elapsed} / 0:30`;

                    if (this.dom.voiceTimer) {
                        this.dom.voiceTimer.textContent = formatted;
                    }

                    if (elapsed >= MAX_SECONDS) {
                        // Max 30 seconds reached: auto-send!
                        this._stopAndSendVoiceRecording();
                    }
                }, 500);

                this.mediaRecorder.start(250);
            } catch (err) {
                console.warn('[DeliveryTracker] Microphone access error:', err);
                alert("Impossible d'accéder au microphone. Veuillez autoriser l'accès.");
                this._cleanupVoiceRecording();
            }
        }

        /**
         * Clean up microphone tracks and timer state.
         */
        _cleanupVoiceRecording() {
            this.isRecordingVoice = false;
            if (this.recordingTimerInterval) {
                clearInterval(this.recordingTimerInterval);
                this.recordingTimerInterval = null;
            }
            if (this.recordingStream) {
                try {
                    this.recordingStream.getTracks().forEach(t => t.stop());
                } catch (e) {}
                this.recordingStream = null;
            }
            if (this.dom.chatForm) {
                this.dom.chatForm.classList.remove('invisible');
            }
            if (this.dom.voiceRecordingBar) {
                this.dom.voiceRecordingBar.classList.add('hidden');
            }
            if (this.dom.voiceUploadingBar) {
                this.dom.voiceUploadingBar.classList.add('hidden');
            }
        }

        /**
         * Cancel voice note recording.
         */
        _cancelVoiceRecording() {
            if (!this.isRecordingVoice) return;
            if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
                try {
                    this.mediaRecorder.stop();
                } catch (e) {}
            }
            this.recordedAudioChunks = [];
            this._cleanupVoiceRecording();
        }

        /**
         * Stop recording, upload audio blob to Cloudinary via backend, and broadcast.
         */
        async _stopAndSendVoiceRecording() {
            if (!this.isRecordingVoice || !this.mediaRecorder) return;

            const durationSec = Math.max(1, Math.min(30, Math.floor((Date.now() - (this.recordingStartTime || Date.now())) / 1000)));
            this.isRecordingVoice = false;

            if (this.recordingTimerInterval) {
                clearInterval(this.recordingTimerInterval);
                this.recordingTimerInterval = null;
            }

            // Show uploading indicator
            if (this.dom.voiceRecordingBar) {
                this.dom.voiceRecordingBar.classList.add('hidden');
            }
            if (this.dom.voiceUploadingBar) {
                this.dom.voiceUploadingBar.classList.remove('hidden');
            }

            await new Promise((resolve) => {
                if (this.mediaRecorder.state === 'inactive') return resolve();
                this.mediaRecorder.onstop = resolve;
                try {
                    this.mediaRecorder.stop();
                } catch (e) {
                    resolve();
                }
            });

            if (this.recordingStream) {
                try {
                    this.recordingStream.getTracks().forEach(t => t.stop());
                } catch (e) {}
                this.recordingStream = null;
            }

            if (!this.recordedAudioChunks || this.recordedAudioChunks.length === 0) {
                this._cleanupVoiceRecording();
                return;
            }

            const mimeType = this.mediaRecorder.mimeType || 'audio/webm';
            const audioBlob = new Blob(this.recordedAudioChunks, { type: mimeType });
            this.recordedAudioChunks = [];

            try {
                const formData = new FormData();
                const isMpeg = mimeType.includes('mp4') || mimeType.includes('aac');
                const ext = isMpeg ? 'm4a' : 'webm';
                formData.append('audio', audioBlob, `voice_${Date.now()}.${ext}`);

                const response = await fetch(_getApiUrl('/api/chat/upload-audio'), {
                    method: 'POST',
                    body: formData
                });

                if (!response.ok) {
                    throw new Error(`Upload failed (${response.status})`);
                }

                const result = await response.json();
                if (!result.audioUrl) {
                    throw new Error('No audio URL returned');
                }

                // Send realtime broadcast message
                const msgData = {
                    role: this.role,
                    type: 'audio',
                    audioUrl: result.audioUrl,
                    duration: result.duration || durationSec,
                    timestamp: Date.now()
                };

                // 1. Rendu immédiat local
                this._renderChatBubble(msgData, true);

                // 2. Diffusion en direct Supabase Realtime
                if (this.channel) {
                    this.channel.send({
                        type: 'broadcast',
                        event: 'chat-message',
                        payload: msgData
                    }).catch(err => console.warn('[DeliveryTracker] Voice message broadcast error:', err));
                }

                // 3. Persistance en BDD (historique sauvegardé)
                const client = window.supabaseClient || (window.Supabase && window.Supabase.client);
                if (client && this.orderId) {
                    client.from('delivery_chat_messages').insert({
                        order_id: this.orderId,
                        sender_role: this.role,
                        message_type: 'audio',
                        audio_url: result.audioUrl,
                        duration: result.duration || durationSec
                    }).then(({ error }) => {
                        if (error) console.warn('[DeliveryTracker] Voice note DB save error:', error.message);
                    }).catch(() => {});
                }

                const totalDur = result.duration || durationSec;
                const formattedDur = `${Math.floor(totalDur / 60)}:${String(totalDur % 60).padStart(2, '0')}`;

                // 4. In-app realtime notification sur canal user-ring
                if (this.peerUserId) {
                    this._sendUserChatMessageSignal({ messageType: 'audio', duration: formattedDur });
                }

                // 5. Push notification de secours
                if (this.peerUserId) {
                    this._sendChatPushNotification({ messageType: 'audio', duration: formattedDur });
                }
            } catch (err) {
                console.error('[DeliveryTracker] Failed to upload/send voice note:', err);
                alert("Impossible d'envoyer la note vocale. Veuillez réessayer.");
            } finally {
                this._cleanupVoiceRecording();
            }
        }

        /**
         * Render chat bubble inside the mini-chat container.
         */
        _renderChatBubble(data, isMe) {
            if (!this.dom.chatList) return;

            // Déduplication (évite d'afficher en double un message chargé depuis l'historique et reçu en broadcast)
            const msgKey = data.id || `${data.role}_${data.type || 'text'}_${data.text || data.audioUrl}_${Math.floor((data.timestamp || 0) / 1000)}`;
            if (this.renderedMessageKeys && this.renderedMessageKeys.has(msgKey)) return;
            if (this.renderedMessageKeys) this.renderedMessageKeys.add(msgKey);

            const timeStr = new Date(data.timestamp || Date.now()).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
            
            let bubbleBodyHtml = '';
            const isAudio = data && data.type === 'audio' && Boolean(data.audioUrl);

            if (isAudio) {
                const totalSec = Math.min(30, Math.max(1, parseInt(data.duration, 10) || 0));
                const totalFormatted = `0:${totalSec < 10 ? '0' : ''}${totalSec}`;
                bubbleBodyHtml = `
                    <div class="flex items-center gap-2 py-0.5 px-0.5 min-w-[170px] sm:min-w-[200px]" data-audio-player>
                        <button type="button" class="dt-play-voice-btn w-7 h-7 rounded-full ${isMe ? 'bg-white text-black hover:bg-gray-200' : 'bg-emerald-600 text-white hover:bg-emerald-700'} flex items-center justify-center shrink-0 shadow-sm transition-transform active:scale-95" data-audio-url="${this._escapeHtml(data.audioUrl)}" title="Écouter la note vocale">
                            <iconify-icon icon="solar:play-bold" width="14"></iconify-icon>
                        </button>
                        <div class="flex-1 flex flex-col justify-center gap-1 min-w-0">
                            <div class="w-full ${isMe ? 'bg-white/20' : 'bg-gray-200'} rounded-full h-1.5 overflow-hidden">
                                <div class="dt-voice-progress-bar ${isMe ? 'bg-emerald-400' : 'bg-emerald-600'} h-full w-0 transition-all duration-100"></div>
                            </div>
                            <div class="flex items-center justify-between text-[10px] ${isMe ? 'text-gray-300' : 'text-gray-500'} font-mono leading-none">
                                <span class="dt-voice-time-text">0:00</span>
                                <span>${totalFormatted}</span>
                            </div>
                        </div>
                        <iconify-icon icon="solar:microphone-3-bold" class="${isMe ? 'text-white/60' : 'text-gray-400'} shrink-0" width="14"></iconify-icon>
                    </div>
                `;
            } else {
                bubbleBodyHtml = `<p class="font-medium break-words">${this._escapeHtml(data?.text || '')}</p>`;
            }

            const bubbleHtml = `
                <div class="flex flex-col ${isMe ? 'items-end' : 'items-start'}">
                    <div class="px-3 py-1.5 rounded-2xl text-xs max-w-[85%] ${isMe ? 'bg-black text-white rounded-br-none' : 'bg-white border border-gray-200 text-gray-900 rounded-bl-none shadow-sm'}">
                        ${bubbleBodyHtml}
                    </div>
                    <span class="text-[9px] text-gray-400 mt-0.5 px-1">${timeStr}</span>
                </div>
            `;

            // Remove placeholder if present
            const placeholder = this.dom.chatList.querySelector('.italic');
            if (placeholder) placeholder.remove();

            this.dom.chatList.insertAdjacentHTML('beforeend', bubbleHtml);
            const addedElement = this.dom.chatList.lastElementChild;
            
            // If it's an audio note, bind player controls
            if (isAudio && addedElement) {
                this._bindAudioPlayer(addedElement, data.audioUrl, data.duration);
            }

            this.dom.chatList.scrollTop = this.dom.chatList.scrollHeight;
        }

        /**
         * Bind playback logic to a voice note bubble.
         */
        _bindAudioPlayer(container, audioUrl, initialDuration) {
            const playBtn = container.querySelector('.dt-play-voice-btn');
            const progressBar = container.querySelector('.dt-voice-progress-bar');
            const timeText = container.querySelector('.dt-voice-time-text');
            if (!playBtn || !audioUrl) return;

            let audio = null;

            playBtn.addEventListener('click', () => {
                // If another audio was playing, pause and reset it
                if (this.currentPlayingAudio && this.currentPlayingAudio !== audio) {
                    try {
                        this.currentPlayingAudio.pause();
                        this.currentPlayingAudio.currentTime = 0;
                    } catch (e) {}
                    if (this.currentPlayingBtn) {
                        this.currentPlayingBtn.innerHTML = '<iconify-icon icon="solar:play-bold" width="14"></iconify-icon>';
                    }
                }

                if (!audio) {
                    audio = new Audio(audioUrl);

                    audio.addEventListener('timeupdate', () => {
                        if (audio.duration && audio.duration > 0) {
                            const pct = Math.min(100, (audio.currentTime / audio.duration) * 100);
                            if (progressBar) progressBar.style.width = `${pct}%`;
                            const curSec = Math.floor(audio.currentTime);
                            if (timeText) timeText.textContent = `0:${curSec < 10 ? '0' : ''}${curSec}`;
                        }
                    });

                    audio.addEventListener('ended', () => {
                        playBtn.innerHTML = '<iconify-icon icon="solar:play-bold" width="14"></iconify-icon>';
                        if (progressBar) progressBar.style.width = '0%';
                        if (timeText) timeText.textContent = '0:00';
                        this.currentPlayingAudio = null;
                        this.currentPlayingBtn = null;
                    });

                    audio.addEventListener('pause', () => {
                        playBtn.innerHTML = '<iconify-icon icon="solar:play-bold" width="14"></iconify-icon>';
                        if (this.currentPlayingAudio === audio) {
                            this.currentPlayingAudio = null;
                            this.currentPlayingBtn = null;
                        }
                    });

                    audio.addEventListener('play', () => {
                        playBtn.innerHTML = '<iconify-icon icon="solar:pause-bold" width="14"></iconify-icon>';
                        this.currentPlayingAudio = audio;
                        this.currentPlayingBtn = playBtn;
                    });
                }

                if (audio.paused) {
                    audio.play().catch(err => {
                        console.warn('[DeliveryTracker] Audio playback error:', err);
                    });
                } else {
                    audio.pause();
                }
            });
        }

        /**
         * WebRTC Voice Call Implementation (Free P2P Audio)
         */
        async startCall() {
            if (this.callState !== 'idle') return;
            this.callState = 'calling';
            this._broadcastCallState('calling');
            this._showCallOverlay('Appel en cours...', `Connexion audio avec le ${this.role === 'vendor' ? 'client' : 'vendeur'}...`, false, false, this.peerName, this.peerAvatar);

            // Signal de sonnerie immédiat (< 50ms) avant même l'initialisation du micro
            this._sendCallSignal({ type: 'ring' });

            // Canal user-specific : notifie l'appelé même s'il n'est pas sur son dashboard
            if (this.peerUserId) {
                this._sendUserRingSignal(this.peerUserId);
            }

            // Push notification de secours (si le destinataire est hors de l'application / écran verrouillé)
            if (this.peerUserId) {
                (async () => {
                    try {
                        // Récupération du token : d'abord via getSession(), sinon via localStorage (fallback Capacitor)
                        let token = null;
                        try {
                            const sessionData = await window.supabaseClient?.auth?.getSession();
                            token = sessionData?.data?.session?.access_token || null;
                        } catch (_) {}

                        // Fallback : token stocké en localStorage par Supabase (clé standard)
                        if (!token) {
                            try {
                                const sbKey = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
                                if (sbKey) {
                                    const parsed = JSON.parse(localStorage.getItem(sbKey) || '{}');
                                    token = parsed?.access_token || null;
                                }
                            } catch (_) {}
                        }

                        console.log('[NewKet CallRing] 🔔 Push FCM call-ring — token:', token ? 'OK' : 'MANQUANT', '| target:', this.peerUserId, '| order:', this.orderId);

                        if (token) {
                            const url = _getApiUrl('/api/push/call-ring');
                            console.log('[NewKet CallRing] 📡 Envoi vers:', url);
                            const res = await fetch(url, {
                                method: 'POST',
                                headers: {
                                    'Content-Type': 'application/json',
                                    Authorization: `Bearer ${token}`
                                },
                                body: JSON.stringify({
                                    target_user_id: this.peerUserId,
                                    caller_name: this.myName,
                                    caller_avatar: this.myAvatar,
                                    order_id: this.orderId
                                })
                            });
                            const json = await res.json().catch(() => ({}));
                            console.log('[NewKet CallRing] ✅ Réponse call-ring:', res.status, JSON.stringify(json));
                        } else {
                            console.warn('[NewKet CallRing] ❌ Token introuvable — push FCM non envoyé');
                        }
                    } catch (err) {
                        console.warn('[NewKet CallRing] ❌ Erreur fetch call-ring:', err?.message);
                    }
                })();
            }

            try {
                this.pendingIceCandidates = [];
                this.localStream = await navigator.mediaDevices.getUserMedia({
                    audio: {
                        echoCancellation: true,
                        noiseSuppression: true,
                        autoGainControl: true
                    },
                    video: false
                });
                this._createPeerConnection();

                this.localStream.getTracks().forEach(track => {
                    this.peerConnection.addTrack(track, this.localStream);
                });

                const offer = await this.peerConnection.createOffer();
                await this.peerConnection.setLocalDescription(offer);

                console.log('[NewKet Audio] 📞 Offre SDP créée localement, diffusion sur le canal order...');
                this._sendCallSignal({ type: 'offer', offer });

                // Notifier l'appelé sur son canal personnel avec l'offre SDP embarquée
                if (this.peerUserId) {
                    console.log('[NewKet Audio] 📲 Transmission du ring personnel avec l\'offre SDP...');
                    this._sendUserRingSignal(this.peerUserId, offer);

                    // Heartbeat de sonnerie : répéter incoming-call toutes les 2.5s pendant 30s max
                    // pour garantir la réception même si l'appelé rafraîchit sa page ou navigue
                    this._stopCallHeartbeat();
                    let ringAttempts = 0;
                    this.callHeartbeatInterval = setInterval(() => {
                        ringAttempts++;
                        if (this.callState !== 'calling' || ringAttempts >= 12) {
                            this._stopCallHeartbeat();
                            return;
                        }
                        if (this.peerUserId && this.peerConnection?.localDescription) {
                            console.log(`[NewKet Audio] 💓 Heartbeat sonnerie #${ringAttempts} vers l'appelé (survie refresh/navigation)...`);
                            this._sendUserRingSignal(this.peerUserId, this.peerConnection.localDescription);
                        }
                    }, 2500);
                }
            } catch (err) {
                console.warn('[DeliveryTracker] Micro access error:', err.message);
                alert('Veuillez autoriser l\'accès au micro pour effectuer l\'appel audio.');
                this.endCall();
            }
        }

        async acceptCall() {
            if (this.callState !== 'incoming') return;

            console.log('[NewKet Audio] 📲 Décrochage en cours...');
            this.callState = 'connected';
            this._broadcastCallState('connected');
            this._stopCallHeartbeat();

            try {
                this.pendingIceCandidates = [];
                console.log('[NewKet Audio] 🎙️ Demande micro au récepteur (avec annulation d\'écho)...');
                this.localStream = await navigator.mediaDevices.getUserMedia({
                    audio: {
                        echoCancellation: true,
                        noiseSuppression: true,
                        autoGainControl: true
                    },
                    video: false
                });
                console.log('[NewKet Audio] ✅ Micro récepteur autorisé !');
                this._createPeerConnection();

                this.localStream.getTracks().forEach(track => {
                    this.peerConnection.addTrack(track, this.localStream);
                });

                if (!this.pendingOffer) {
                    console.warn('[NewKet Audio] ⚠️ Pas d\'offre en attente, demande à l\'appelant de renvoyer...');
                    this._sendCallSignal({ type: 'request-offer' });
                    this._showCallOverlay('Connexion...', 'Synchronisation audio...', true, false, this.peerName, this.peerAvatar);
                    return;
                }

                console.log('[NewKet Audio] 📥 Application de l\'offre distante...');
                await this.peerConnection.setRemoteDescription(new RTCSessionDescription(this.pendingOffer));

                // Flusher les candidats ICE arrivés avant le setRemoteDescription
                if (this.pendingIceCandidates && this.pendingIceCandidates.length > 0) {
                    console.log(`[NewKet Audio] 🧊 Traitement de ${this.pendingIceCandidates.length} candidat(s) ICE en attente...`);
                    for (const cand of this.pendingIceCandidates) {
                        await this.peerConnection.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
                    }
                    this.pendingIceCandidates = [];
                }

                const answer = await this.peerConnection.createAnswer();
                await this.peerConnection.setLocalDescription(answer);

                console.log('[NewKet Audio] 📤 Envoi de la réponse answer vers l\'appelant...');
                this._sendCallSignal({ type: 'answer', answer });
                this._startCallTimer(0);
                this._showCallOverlay('En communication', 'Appel vocal actif', true, false, this.peerName, this.peerAvatar);
                console.log('[NewKet Audio] ⏱️ Chronomètre récepteur démarré strictement à 00:00');

            } catch (err) {
                console.warn('[NewKet Audio] Erreur décrochage:', err.message);
                this.endCall();
            }
        }

        endCall() {
            if (this.callState !== 'idle' && this.channel) {
                this._sendCallSignal({ type: 'hangup' });
            }
            if (this.peerUserId) {
                this._sendUserCancelSignal(this.peerUserId);
            }
            this._resetCallState();
        }

        toggleMute() {
            if (this.localStream) {
                const audioTrack = this.localStream.getAudioTracks()[0];
                if (audioTrack) {
                    audioTrack.enabled = !audioTrack.enabled;
                    this.isMuted = !audioTrack.enabled;
                    this._updateMuteUI();
                }
            }
        }

        toggleSpeaker() {
            this.isSpeakerOn = !this.isSpeakerOn;
            const audioEl = document.getElementById('dt-remote-audio');
            if (audioEl) {
                // Audio joue toujours — le haut-parleur contrôle uniquement l'acheminement physique sur natif
                audioEl.muted = false;
                audioEl.volume = 1.0;
            }
            try {
                if (window.Capacitor?.Plugins?.NativeAudioRouter?.setSpeaker) {
                    window.Capacitor.Plugins.NativeAudioRouter.setSpeaker({ enabled: this.isSpeakerOn });
                }
            } catch (_) {}
            this._updateSpeakerUI();
        }

        _updateSpeakerUI() {
            const isSpeaker = this.isSpeakerOn === true; // false par défaut
            const btnSpeaker = document.getElementById('dt-btn-speaker');
            const speakerIcon = document.getElementById('dt-speaker-icon');
            const speakerText = document.getElementById('dt-speaker-text');
            const pipSpeakerBtn = document.getElementById('dt-pip-btn-speaker');
            const pipSpeakerIcon = document.getElementById('dt-pip-speaker-icon');

            if (btnSpeaker) {
                btnSpeaker.classList.toggle('bg-emerald-500/20', isSpeaker);
                btnSpeaker.classList.toggle('border-emerald-500/40', isSpeaker);
                btnSpeaker.classList.toggle('text-emerald-400', isSpeaker);
                btnSpeaker.classList.toggle('bg-gray-800', !isSpeaker);
                btnSpeaker.classList.toggle('border-gray-700', !isSpeaker);
                btnSpeaker.classList.toggle('text-gray-400', !isSpeaker);
            }
            if (speakerIcon) {
                speakerIcon.setAttribute('icon', isSpeaker ? 'solar:volume-loud-bold' : 'solar:volume-cross-bold');
            }
            if (speakerText) {
                speakerText.textContent = isSpeaker ? 'Haut-parleur' : 'Haut-parleur';
            }
            if (pipSpeakerBtn) {
                pipSpeakerBtn.classList.toggle('bg-emerald-500/20', isSpeaker);
                pipSpeakerBtn.classList.toggle('text-emerald-400', isSpeaker);
                pipSpeakerBtn.classList.toggle('bg-white/10', !isSpeaker);
                pipSpeakerBtn.classList.toggle('text-gray-400', !isSpeaker);
            }
            if (pipSpeakerIcon) {
                pipSpeakerIcon.setAttribute('icon', isSpeaker ? 'solar:volume-loud-bold' : 'solar:volume-cross-bold');
            }
        }

        _updateMuteUI() {
            // Fullscreen mute button
            const muteBtnText = document.getElementById('dt-mute-text');
            const btnMute = document.getElementById('dt-btn-mute');
            if (btnMute) {
                btnMute.classList.toggle('bg-red-600/80', this.isMuted);
                btnMute.classList.toggle('border-red-500', this.isMuted);
                btnMute.classList.toggle('bg-gray-800', !this.isMuted);
            }
            if (muteBtnText) {
                muteBtnText.textContent = this.isMuted ? 'Micro Coupé' : 'Muet';
            }

            // PiP pill mute button
            const pipMuteBtn = document.getElementById('dt-pip-btn-mute');
            const pipMuteIcon = document.getElementById('dt-pip-mute-icon');
            if (pipMuteBtn) {
                pipMuteBtn.classList.toggle('bg-red-600', this.isMuted);
                pipMuteBtn.classList.toggle('text-white', this.isMuted);
                pipMuteBtn.classList.toggle('bg-white/10', !this.isMuted);
                pipMuteBtn.classList.toggle('text-gray-200', !this.isMuted);
            }
            if (pipMuteIcon) {
                pipMuteIcon.setAttribute('icon', this.isMuted ? 'solar:muted-bold' : 'solar:microphone-bold');
            }
        }

        _startCallTimer(initialSecs = 0) {
            this._stopCallTimer();
            this.callDurationSeconds = typeof initialSecs === 'number' ? initialSecs : 0;
            this._updateTimerDisplay();

            this.callDurationInterval = setInterval(() => {
                this.callDurationSeconds++;
                this._updateTimerDisplay();
            }, 1000);
        }

        _stopCallTimer() {
            if (this.callDurationInterval) {
                clearInterval(this.callDurationInterval);
                this.callDurationInterval = null;
            }
            if (this.durationSyncInterval) {
                clearInterval(this.durationSyncInterval);
                this.durationSyncInterval = null;
            }
        }

        _updateTimerDisplay(customText = null) {
            let formatted = customText;
            if (!formatted) {
                const minutes = String(Math.floor(this.callDurationSeconds / 60)).padStart(2, '0');
                const seconds = String(this.callDurationSeconds % 60).padStart(2, '0');
                formatted = `${minutes}:${seconds}`;
            }

            const fullTimerEl = document.getElementById('dt-call-timer');
            const pipTimerEl = document.getElementById('dt-pip-timer');

            if (fullTimerEl) fullTimerEl.textContent = formatted;
            if (pipTimerEl) pipTimerEl.textContent = formatted;
        }

        _createPeerConnection() {
            const configuration = {
                iceServers: [
                    { urls: 'stun:stun.l.google.com:19302' },
                    { urls: 'stun:stun1.l.google.com:19302' },
                    { urls: 'stun:stun2.l.google.com:19302' },
                    { urls: 'stun:stun.cloudflare.com:3478' },
                    { urls: 'stun:stun.services.mozilla.com' }
                ]
            };

            this.peerConnection = new RTCPeerConnection(configuration);

            this.peerConnection.onicecandidate = (event) => {
                if (event.candidate) {
                    this._sendCallSignal({ type: 'candidate', candidate: event.candidate });
                }
            };

            this.peerConnection.oniceconnectionstatechange = () => {
                console.log('[NewKet Audio] 📶 Statut connexion ICE:', this.peerConnection.iceConnectionState);
            };

            this.peerConnection.onconnectionstatechange = () => {
                if (!this.peerConnection) return;
                const state = this.peerConnection.connectionState;
                console.log('[NewKet Audio] 🔗 Statut PeerConnection:', state);
                if (state === 'failed' || state === 'closed') {
                    console.warn('[NewKet Audio] 🔴 Connexion WebRTC interrompue, fermeture automatique...');
                    this.endCall();
                } else if (state === 'disconnected') {
                    setTimeout(() => {
                        if (this.peerConnection && (this.peerConnection.connectionState === 'disconnected' || this.peerConnection.connectionState === 'failed')) {
                            console.warn('[NewKet Audio] 🔴 Déconnexion prolongée de l\'interlocuteur, arrêt de l\'appel...');
                            this.endCall();
                        }
                    }, 3500);
                }
            };

            this.peerConnection.ontrack = (event) => {
                console.log('[NewKet Audio] 🔊 FLUX AUDIO DISTANT REÇU côté dashboard ! Branchement haut-parleur...');
                if (this.callState === 'connected' && !this.callDurationInterval) {
                    this._startCallTimer(0);
                }
                this.remoteStream = event.streams[0];
                let audioEl = document.getElementById('dt-remote-audio');
                if (!audioEl) {
                    audioEl = document.createElement('audio');
                    audioEl.id = 'dt-remote-audio';
                    audioEl.autoplay = true;
                    audioEl.setAttribute('playsinline', 'true');
                    audioEl.playsInline = true;
                    audioEl.muted = false; // toujours audible — pas de haut-parleur forcé sur web
                    audioEl.volume = 1.0;
                    document.body.appendChild(audioEl);
                }
                audioEl.srcObject = this.remoteStream;
                audioEl.play().catch(e => {
                    console.warn('[NewKet Audio] Lecture audio restreinte:', e?.message);
                    // Tentative de reprise lors du premier toucher de l'utilisateur
                    const unlockAudio = () => {
                        audioEl.play().catch(() => {});
                        document.removeEventListener('touchstart', unlockAudio);
                        document.removeEventListener('click', unlockAudio);
                    };
                    document.addEventListener('touchstart', unlockAudio, { once: true });
                    document.addEventListener('click', unlockAudio, { once: true });
                });
            };
        }

        _sendCallSignal(payload) {
            if (!this.channel) return;
            this.channel.send({
                type: 'broadcast',
                event: 'call-signal',
                payload: {
                    role: this.role,
                    callerName: this.myName,
                    callerAvatar: this.myAvatar,
                    session_token: this.sessionToken,
                    ...payload
                }
            }).catch(err => console.warn('[DeliveryTracker] Call signal send error:', err));
        }

        /**
         * Envoie un signal "ring" sur le canal user-specific de l'appelé.
         * Permet à l'appelé de recevoir le toast d'appel entrant sur n'importe quelle page,
         * même s'il n'est pas sur son dashboard (et donc pas abonné au canal order).
         * @param {string} targetUserId - UUID de l'utilisateur à notifier
         */
        _sendUserRingSignal(targetUserId, offer = null) {
            try {
                const client = window.supabaseClient || (window.Supabase && window.Supabase.client);
                if (!client || !targetUserId) {
                    console.warn('[DeliveryTracker] Envoi impossible: client ou targetUserId manquant', { targetUserId });
                    return;
                }

                const channelName = `user-ring:${targetUserId}`;
                const ch = client.channel(channelName);

                ch.subscribe((status) => {
                    if (status === 'SUBSCRIBED') {
                        const payload = {
                            callerName: this.myName,
                            callerAvatar: this.myAvatar,
                            orderId: this.orderId,
                            role: this.role,
                            offer: offer,
                            pendingOffer: offer,
                            timestamp: Date.now()
                        };
                        console.log('[NewKet Audio] Canal user-ring SUBSCRIBED, diffusion incoming-call vers', targetUserId, { hasOffer: Boolean(offer) });
                        
                        ch.send({
                            type: 'broadcast',
                            event: 'incoming-call',
                            payload
                        }).catch(e => console.warn('[DeliveryTracker] Échec send broadcast:', e));

                        // 2ème envoi pour parer aux pertes de paquets
                        setTimeout(() => {
                            ch.send({ type: 'broadcast', event: 'incoming-call', payload }).catch(() => {});
                        }, 400);

                        // Maintenir le canal ouvert 15 secondes pour laisser le temps de transmission
                        setTimeout(() => {
                            try { client.removeChannel(ch); } catch (_) {}
                        }, 15000);
                    }
                });
            } catch (err) {
                console.warn('[DeliveryTracker] _sendUserRingSignal error:', err);
            }
        }

        /**
         * Envoie un signal pour fermer le toast si l'appelant raccroche avant que le destinataire réponde.
         */
        _sendUserCancelSignal(targetUserId) {
            try {
                const client = window.supabaseClient || (window.Supabase && window.Supabase.client);
                if (!client || !targetUserId) return;

                const channelName = `user-ring:${targetUserId}`;
                const ch = client.channel(channelName);
                ch.subscribe((status) => {
                    if (status === 'SUBSCRIBED') {
                        ch.send({
                            type: 'broadcast',
                            event: 'cancel-call',
                            payload: { orderId: this.orderId }
                        }).catch(() => {});

                        setTimeout(() => {
                            try { client.removeChannel(ch); } catch (_) {}
                        }, 3000);
                    }
                });
            } catch (_) {}
        }

        /**
         * Envoie un signal de message entrant sur le canal user-ring du destinataire
         * pour afficher le toast in-app s'il est sur une autre page de l'application.
         */
        _sendUserChatMessageSignal({ messageType, text = '', duration = '' }) {
            try {
                const client = window.supabaseClient || (window.Supabase && window.Supabase.client);
                if (!client || !this.peerUserId) return;

                const channelName = `user-ring:${this.peerUserId}`;
                const ch = client.channel(channelName);

                ch.subscribe((status) => {
                    if (status === 'SUBSCRIBED') {
                        const payload = {
                            senderName: this.myName,
                            senderAvatar: this.myAvatar,
                            messageType,
                            text,
                            duration,
                            orderId: this.orderId,
                            role: this.role
                        };
                        ch.send({
                            type: 'broadcast',
                            event: 'incoming-message',
                            payload
                        }).catch(() => {});

                        setTimeout(() => {
                            try { client.removeChannel(ch); } catch (_) {}
                        }, 5000);
                    }
                });
            } catch (err) {
                console.warn('[DeliveryTracker] _sendUserChatMessageSignal error:', err);
            }
        }

        /**
         * Envoie une notification Web Push au destinataire s'il est hors de l'application.
         */
        async _sendChatPushNotification({ messageType, text = '', duration = '' }) {
            try {
                const sessionData = await window.supabaseClient?.auth?.getSession();
                const token = sessionData?.data?.session?.access_token;
                if (!token) {
                    console.warn('[DeliveryTracker] Push chat ignoré : aucun token de session.');
                    return;
                }
                if (!this.peerUserId) {
                    console.warn('[DeliveryTracker] Push chat ignoré : peerUserId manquant pour la commande', this.orderId);
                    return;
                }

                const res = await fetch(_getApiUrl('/api/push/chat-message'), {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${token}`
                    },
                    body: JSON.stringify({
                        target_user_id: this.peerUserId,
                        sender_name: this.myName,
                        sender_avatar: this.myAvatar,
                        message_type: messageType,
                        text,
                        duration,
                        order_id: this.orderId
                    })
                });
                const result = await res.json().catch(() => ({}));
                if (!res.ok) {
                    console.warn('[DeliveryTracker] Push chat HTTP error:', res.status, result);
                } else {
                    console.log('[DeliveryTracker] Push chat envoyé:', result);
                }
            } catch (err) {
                console.warn('[DeliveryTracker] Push chat exception:', err?.message || err);
            }
        }



        async _handleCallSignal(data) {
            if (!data || data.role === this.role) return;

            const callerName = data.callerName || (data.role === 'vendor' ? 'Vendeur' : 'Client');
            const callerAvatar = data.callerAvatar || '';

            if (callerAvatar && !this.peerAvatar) {
                this.peerAvatar = callerAvatar;
            }
            if (callerName && (!this.peerName || this.peerName === 'Client' || this.peerName === 'Vendeur')) {
                this.peerName = callerName;
            }

            if (data.type === 'ring') {
                if (this.callState === 'idle') {
                    this.callState = 'incoming';
                    this._broadcastCallState('incoming');
                    this._showCallOverlay('Appel entrant...', `Le ${data.role === 'vendor' ? 'vendeur' : 'client'} souhaite vous parler`, false, true, callerName, callerAvatar || this.peerAvatar);
                    this._playRingtone();
                }
            } else if (data.type === 'offer') {
                console.log('[NewKet Audio] 📥 Offre reçue par le récepteur sur canal order');
                this.pendingOffer = data.offer;
                if (this.callState === 'idle') {
                    this.callState = 'incoming';
                    this._broadcastCallState('incoming');
                    this._showCallOverlay('Appel entrant...', `Le ${data.role === 'vendor' ? 'vendeur' : 'client'} souhaite vous parler`, false, true, callerName, callerAvatar || this.peerAvatar);
                    this._playRingtone();
                }
            } else if (data.type === 'request-offer' && this.peerConnection && this.peerConnection.localDescription) {
                console.log('[NewKet Audio] 🔄 Renvoi de l\'offre locale demandée par le récepteur');
                this._sendCallSignal({ type: 'offer', offer: this.peerConnection.localDescription });
            } else if (data.type === 'answer' && this.peerConnection) {
                console.log('[NewKet Audio] 🤝 Réponse answer reçue par l\'appelant ! Connexion en cours...');
                try {
                    await this.peerConnection.setRemoteDescription(new RTCSessionDescription(data.answer));
                    if (this.pendingIceCandidates && this.pendingIceCandidates.length > 0) {
                        console.log(`[NewKet Audio] 🧊 Traitement de ${this.pendingIceCandidates.length} candidat(s) ICE en attente chez l'appelant...`);
                        for (const cand of this.pendingIceCandidates) {
                            await this.peerConnection.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
                        }
                        this.pendingIceCandidates = [];
                    }
                } catch (e) {
                    console.warn('[NewKet Audio] Erreur setRemoteDescription answer:', e);
                }
                this.callState = 'connected';
                this._stopCallHeartbeat(); // Arrêt immédiat de la sonnerie / heartbeat d'appel !
                if (callerAvatar) this.peerAvatar = callerAvatar;
                if (callerName) this.peerName = callerName;
                this._broadcastCallState('connected');
                this._startCallTimer(0);
                this._showCallOverlay('En communication', 'Appel vocal actif', true, false, this.peerName, this.peerAvatar);
                console.log('[NewKet Audio] ⏱️ Chronomètre appelant démarré strictement à 00:00');

                // L'appelant est le Master de synchronisation : émet un top départ et un heartbeat régulier
                this._sendCallSignal({ type: 'call-start-sync', duration: 0 });
                if (this.durationSyncInterval) clearInterval(this.durationSyncInterval);
                this.durationSyncInterval = setInterval(() => {
                    if (this.callState === 'connected') {
                        this._sendCallSignal({ type: 'call-duration-sync', duration: this.callDurationSeconds });
                    }
                }, 1000); // Synchronisation chaque seconde
            } else if (data.type === 'call-accepted') {
                this._stopCallHeartbeat();
            } else if ((data.type === 'call-duration-sync' || data.type === 'call-start-sync') && this.callState === 'connected') {
                if (typeof data.duration === 'number') {
                    if (!this.callDurationInterval) {
                        this._startCallTimer(data.duration);
                    } else if (Math.abs(this.callDurationSeconds - data.duration) >= 1) {
                        this.callDurationSeconds = data.duration;
                        this._updateTimerDisplay();
                    }
                }
            } else if (data.type === 'candidate' && this.peerConnection) {
                if (this.peerConnection.remoteDescription && this.peerConnection.remoteDescription.type) {
                    this.peerConnection.addIceCandidate(new RTCIceCandidate(data.candidate)).catch(() => {});
                } else {
                    if (!this.pendingIceCandidates) this.pendingIceCandidates = [];
                    this.pendingIceCandidates.push(data.candidate);
                }
            } else if (data.type === 'hangup') {
                this._resetCallState();
            }
        }

        /**
         * Construit les deux interfaces d'appel dans document.body (Plein Écran & Pilule PiP).
         */
        _buildCallUI() {
            const existingWrap = document.getElementById('newket-call-ui-root');
            const isCallActive = this.callState && this.callState !== 'idle';

            // Si les éléments existent déjà et qu'un appel est en cours, ne pas les détruire !
            if (existingWrap && isCallActive) {
                return;
            }

            if (existingWrap) existingWrap.remove();

            const isVendor = this.role === 'vendor';
            let peerLabel = this.peerName || (isVendor ? 'Client' : 'Vendeur');
            if (typeof peerLabel === 'string' && peerLabel.includes('@')) {
                peerLabel = peerLabel.split('@')[0];
            }

            const wrap = document.createElement('div');
            wrap.id = 'newket-call-ui-root';
            wrap.style.cssText = 'position: relative; z-index: 2147483647 !important; isolation: isolate;';
            wrap.innerHTML = `
                <!-- 1. FULLSCREEN CALL OVERLAY -->
                <div id="dt-call-fullscreen" class="hidden fixed inset-0 bg-gray-950/95 backdrop-blur-xl flex flex-col justify-between px-6 sm:px-8 text-white select-none transition-opacity duration-200" style="z-index: 2147483647 !important; padding-top: max(1.5rem, calc(env(safe-area-inset-top) + 0.75rem)); padding-bottom: max(1.5rem, calc(env(safe-area-inset-bottom) + 0.75rem));">
                    <!-- Top Bar: Privacy & Bouton Réduire PiP -->
                    <div class="flex items-center justify-between w-full max-w-xl mx-auto pt-2">
                        <div class="flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/10 text-emerald-400 text-xs font-semibold backdrop-blur-md">
                            <iconify-icon icon="solar:shield-check-bold" width="16"></iconify-icon>
                            <span>Appel Chiffré In-App</span>
                        </div>
                        <button id="dt-btn-minimize" type="button" class="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 active:scale-95 text-white flex items-center justify-center transition-all shadow-md" title="Réduire en pilule flottante">
                            <iconify-icon icon="solar:minimize-square-3-bold" width="20"></iconify-icon>
                        </button>
                    </div>

                    <!-- Center Area: Grand Avatar, Nom, Statut & Chronomètre -->
                    <div class="flex flex-col items-center justify-center text-center my-auto">
                        <div class="relative mb-5">
                            <div id="dt-call-avatar-wrap" class="w-28 h-28 sm:w-32 sm:h-32 rounded-full border-4 border-emerald-400/80 shadow-2xl overflow-hidden bg-gray-800 flex items-center justify-center text-3xl font-bold text-emerald-400">
                                <img id="dt-call-avatar-img" src="" class="hidden w-full h-full object-cover" alt="Avatar" />
                                <span id="dt-call-avatar-initials">NK</span>
                            </div>
                            <div class="absolute -bottom-1 -right-1 w-9 h-9 rounded-full bg-emerald-500 text-white flex items-center justify-center border-2 border-gray-900 shadow-lg">
                                <iconify-icon icon="solar:phone-bold" width="18"></iconify-icon>
                            </div>
                        </div>

                        <h3 id="dt-call-peer-name" class="text-xl sm:text-2xl font-black tracking-wide text-white mb-1.5">${this._escapeHtml(peerLabel)}</h3>
                        <h4 id="dt-call-title" class="text-xs font-extrabold uppercase tracking-widest text-emerald-400 mb-1">APPEL EN COURS...</h4>
                        <p id="dt-call-subtitle" class="text-xs text-gray-400 mb-3">Connexion audio sécurisée</p>

                        <!-- Chronomètre plein écran -->
                        <div id="dt-call-timer" class="px-3.5 py-1 rounded-full bg-emerald-500/10 text-emerald-400 font-mono text-sm font-bold border border-emerald-500/20">
                            00:00
                        </div>
                    </div>

                    <!-- Bottom Bar: Commandes Décrocher / Muet / Raccrocher -->
                    <div class="flex items-center justify-center gap-6 pb-6 w-full max-w-md mx-auto">
                        <!-- Answer Button (Visible uniquement sur appel entrant) -->
                        <button id="dt-btn-answer" type="button" class="hidden px-7 py-4 rounded-full bg-emerald-500 hover:bg-emerald-400 active:scale-95 text-white font-bold text-sm flex items-center gap-2.5 shadow-xl shadow-emerald-500/30 transition-all">
                            <iconify-icon icon="solar:phone-bold" width="22"></iconify-icon>
                            <span>Décrocher</span>
                        </button>

                        <!-- Mute Button -->
                        <button id="dt-btn-mute" type="button" class="hidden px-5 sm:px-6 py-4 rounded-full bg-gray-800 hover:bg-gray-700 active:scale-95 text-gray-200 border border-gray-700 font-semibold text-sm flex items-center gap-2 transition-all cursor-pointer">
                            <iconify-icon id="dt-mute-icon" icon="solar:muted-bold" width="20"></iconify-icon>
                            <span id="dt-mute-text">Muet</span>
                        </button>

                        <!-- Speaker Button (Haut-parleur) — gris/OFF par défaut, vert actif au clic -->
                        <button id="dt-btn-speaker" type="button" class="hidden px-5 sm:px-6 py-4 rounded-full bg-gray-800 hover:bg-gray-700 active:scale-95 text-gray-400 border border-gray-700 font-semibold text-sm flex items-center gap-2 transition-all cursor-pointer">
                            <iconify-icon id="dt-speaker-icon" icon="solar:volume-small-bold" width="20"></iconify-icon>
                            <span id="dt-speaker-text">Haut-parleur</span>
                        </button>

                        <!-- End Call Button -->
                        <button id="dt-btn-hangup" type="button" class="px-7 py-4 rounded-full bg-red-600 hover:bg-red-500 active:scale-95 text-white font-bold text-sm flex items-center gap-2.5 shadow-xl shadow-red-600/30 transition-all">
                            <iconify-icon icon="solar:phone-dead-bold" width="22"></iconify-icon>
                            <span>Raccrocher</span>
                        </button>
                    </div>
                </div>

                <!-- 2. FLOATING PERSISTENT TOAST PILL (PiP Minimisé Draggable & Aimanté) -->
                <div id="dt-call-pip" class="hidden fixed right-4 w-[280px] max-w-[92vw] h-[54px] rounded-full bg-gray-950/95 backdrop-blur-md border border-white/10 shadow-2xl text-white flex items-center justify-between px-2.5 select-none touch-none cursor-grab active:cursor-grabbing transition-transform duration-200" style="z-index: 2147483647 !important; top: max(4.75rem, calc(env(safe-area-inset-top) + 4rem)); touch-action: none !important;">
                    <!-- Zone Gauche + Milieu : Cliquable pour ré-agrandir en plein écran -->
                    <div id="dt-pip-expand-zone" class="flex items-center gap-2.5 min-w-0 flex-1 h-full pl-1 cursor-pointer">
                        <!-- Avatar miniature avec point vert direct -->
                        <div class="relative flex-shrink-0">
                            <div class="w-9 h-9 rounded-full overflow-hidden bg-gray-800 border-2 border-emerald-400/90 flex items-center justify-center text-xs font-bold text-emerald-400">
                                <img id="dt-pip-avatar-img" src="" class="hidden w-full h-full object-cover" alt="Avatar" />
                                <span id="dt-pip-avatar-initials">NK</span>
                            </div>
                            <span class="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-500 border-2 border-gray-950 animate-pulse"></span>
                        </div>

                        <!-- Nom & Chrono / Statut -->
                        <div class="min-w-0 flex-1 truncate">
                            <div id="dt-pip-peer-name" class="text-xs font-bold text-white truncate leading-tight">${this._escapeHtml(peerLabel)}</div>
                            <div id="dt-pip-timer" class="text-[11px] font-mono font-semibold text-emerald-400 leading-tight">00:00</div>
                        </div>
                    </div>

                    <!-- Zone Droite : Boutons d'action compacts -->
                    <div class="flex items-center gap-1.5 flex-shrink-0 pr-0.5">
                        <!-- Décrocher mini (visible uniquement si entrant) -->
                        <button id="dt-pip-btn-answer" type="button" class="hidden w-8 h-8 rounded-full bg-emerald-500 hover:bg-emerald-400 active:scale-95 text-white flex items-center justify-center shadow transition-all" title="Décrocher">
                            <iconify-icon icon="solar:phone-bold" width="16"></iconify-icon>
                        </button>
                        <!-- Muet mini -->
                        <button id="dt-pip-btn-mute" type="button" class="hidden w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 active:scale-95 text-gray-200 flex items-center justify-center transition-all cursor-pointer" title="Couper le micro">
                            <iconify-icon id="dt-pip-mute-icon" icon="solar:microphone-bold" width="16"></iconify-icon>
                        </button>
                        <!-- Haut-parleur mini — gris/OFF par défaut -->
                        <button id="dt-pip-btn-speaker" type="button" class="hidden w-8 h-8 rounded-full bg-white/10 text-gray-400 hover:bg-white/20 active:scale-95 flex items-center justify-center transition-all cursor-pointer" title="Haut-parleur">
                            <iconify-icon id="dt-pip-speaker-icon" icon="solar:volume-small-bold" width="16"></iconify-icon>
                        </button>
                        <!-- Raccrocher mini -->
                        <button id="dt-pip-btn-hangup" type="button" class="w-8 h-8 rounded-full bg-red-600 hover:bg-red-500 active:scale-95 text-white flex items-center justify-center shadow transition-all" title="Raccrocher">
                            <iconify-icon icon="solar:phone-dead-bold" width="16"></iconify-icon>
                        </button>
                    </div>
                </div>
            `;
            document.body.appendChild(wrap);

            // Bind Event Listeners
            const btnMinimize = wrap.querySelector('#dt-btn-minimize');
            const pipExpandZone = wrap.querySelector('#dt-pip-expand-zone');

            if (btnMinimize) btnMinimize.addEventListener('click', () => this._setCallViewMode('pip'));
            if (pipExpandZone) pipExpandZone.addEventListener('click', () => {
                if (!this.pipDrag.hasMoved) {
                    this._setCallViewMode('fullscreen');
                }
            });

            // Boutons d'actions Plein Écran
            wrap.querySelector('#dt-btn-answer')?.addEventListener('click', () => this.acceptCall());
            wrap.querySelector('#dt-btn-hangup')?.addEventListener('click', () => this.endCall());
            wrap.querySelector('#dt-btn-mute')?.addEventListener('click', () => this.toggleMute());
            wrap.querySelector('#dt-btn-speaker')?.addEventListener('click', () => this.toggleSpeaker());
            wrap.querySelector('#dt-pip-btn-speaker')?.addEventListener('click', (e) => {
                e.stopPropagation();
                this.toggleSpeaker();
            });

            // Boutons d'actions Pilule PiP
            wrap.querySelector('#dt-pip-btn-answer')?.addEventListener('click', (e) => {
                e.stopPropagation();
                this.acceptCall();
            });
            wrap.querySelector('#dt-pip-btn-hangup')?.addEventListener('click', (e) => {
                e.stopPropagation();
                this.endCall();
            });
            wrap.querySelector('#dt-pip-btn-mute')?.addEventListener('click', (e) => {
                e.stopPropagation();
                this.toggleMute();
            });

            // Initialiser le système Drag & Aimantation (Snapping) sur la pilule
            this._setupPipDragAndSnap(wrap.querySelector('#dt-call-pip'));
        }

        _setCallViewMode(mode) {
            this.callViewMode = mode;
            const fullEl = document.getElementById('dt-call-fullscreen');
            const pipEl = document.getElementById('dt-call-pip');
            if (!fullEl || !pipEl) return;

            if (this.callState === 'idle') {
                fullEl.classList.add('hidden');
                pipEl.classList.add('hidden');
                window.dispatchEvent(new CustomEvent('nativeOverlayClose'));
                try {
                    window.ComponentsLoader?.syncNativeHeaderButtonsVisibility?.();
                    window.ComponentsLoader?.syncNativeTabBarVisibility?.();
                } catch (_) {}
                return;
            }

            if (mode === 'pip') {
                fullEl.classList.add('hidden');
                pipEl.classList.remove('hidden');
                // En mode PiP, rétablir la barre d'onglets et les boutons Liquid Glass
                window.dispatchEvent(new CustomEvent('nativeOverlayClose'));
                try {
                    window.ComponentsLoader?.syncNativeHeaderButtonsVisibility?.();
                    window.ComponentsLoader?.syncNativeTabBarVisibility?.();
                } catch (_) {}
            } else {
                pipEl.classList.add('hidden');
                fullEl.classList.remove('hidden');
                // En mode Plein Écran : masquer complètement le Liquid Glass natif iOS (premier plan absolu)
                try {
                    window.Capacitor?.Plugins?.NativeTabBar?.hide?.().catch(() => {});
                    window.Capacitor?.Plugins?.NativeHeaderButtons?.hide?.().catch(() => {});
                    window.Capacitor?.Plugins?.NativeHeaderButtons?.hideClose?.().catch(() => {});
                } catch (_) {}
                window.dispatchEvent(new CustomEvent('nativeOverlayOpen'));
            }
        }

        _setupPipDragAndSnap(pipEl) {
            if (!pipEl) return;
            pipEl.style.touchAction = 'none';

            const onPointerDown = (e) => {
                // Ne pas déclencher de drag si on clique sur les boutons de commande
                if (e.target.closest('button')) return;
                // Empêcher le scroll natif de la page lors du drag sur mobile
                if (e.cancelable) e.preventDefault();

                this.pipDrag.isDragging = true;
                this.pipDrag.hasMoved = false;
                this.pipDrag.startX = e.clientX;
                this.pipDrag.startY = e.clientY;

                const rect = pipEl.getBoundingClientRect();
                this.pipDrag.initialLeft = rect.left;
                this.pipDrag.initialTop = rect.top;

                // Désactiver temporairement la transition CSS pendant le drag
                pipEl.style.transition = 'none';
                try { pipEl.setPointerCapture?.(e.pointerId); } catch (_) {}
            };

            const onPointerMove = (e) => {
                if (!this.pipDrag.isDragging) return;
                // Bloquer tout défilement parasite de l'arrière-plan
                if (e.cancelable) e.preventDefault();

                const dx = e.clientX - this.pipDrag.startX;
                const dy = e.clientY - this.pipDrag.startY;

                if (Math.abs(dx) > 6 || Math.abs(dy) > 6) {
                    this.pipDrag.hasMoved = true;
                }

                let newLeft = this.pipDrag.initialLeft + dx;
                let newTop = this.pipDrag.initialTop + dy;

                // Limites écran
                const pad = 10;
                newLeft = Math.max(pad, Math.min(window.innerWidth - pipEl.offsetWidth - pad, newLeft));
                newTop = Math.max(pad, Math.min(window.innerHeight - pipEl.offsetHeight - pad, newTop));

                pipEl.style.left = `${newLeft}px`;
                pipEl.style.top = `${newTop}px`;
                pipEl.style.right = 'auto';
            };

            const onPointerUp = (e) => {
                if (!this.pipDrag.isDragging) return;
                this.pipDrag.isDragging = false;
                try { pipEl.releasePointerCapture?.(e.pointerId); } catch (_) {}

                // Réactiver transition pour animation d'aimantation fluide
                pipEl.style.transition = 'left 0.25s cubic-bezier(0.2, 0.9, 0.4, 1.1), top 0.25s ease-out';

                const rect = pipEl.getBoundingClientRect();
                const pad = 12;
                const screenCenter = window.innerWidth / 2;
                const pillCenter = rect.left + rect.width / 2;

                // Aimantation au bord gauche ou droit le plus proche
                let targetLeft = pad;
                if (pillCenter >= screenCenter) {
                    targetLeft = window.innerWidth - rect.width - pad;
                }

                // Vérifier les limites verticales
                let targetTop = Math.max(pad, Math.min(window.innerHeight - rect.height - pad, rect.top));

                pipEl.style.left = `${targetLeft}px`;
                pipEl.style.top = `${targetTop}px`;
                pipEl.style.right = 'auto';

                // Réinitialiser hasMoved après un court délai pour éviter les faux clics
                setTimeout(() => {
                    this.pipDrag.hasMoved = false;
                }, 100);
            };

            pipEl.addEventListener('pointerdown', onPointerDown, { passive: false });
            window.addEventListener('pointermove', onPointerMove, { passive: false });
            window.addEventListener('pointerup', onPointerUp);
        }

        _showCallOverlay(title, subtitle, isConnected = false, isIncoming = false, customPeerName = null, customPeerAvatar = null) {
            // Garantir que le DOM d'appel existe toujours (peut avoir été retiré lors d'une navigation/destroy)
            if (!document.getElementById('dt-call-fullscreen')) {
                this._buildCallUI();
            }

            let name = customPeerName || this.peerName || (this.role === 'vendor' ? 'Client' : 'Vendeur');
            if (typeof name === 'string' && name.includes('@')) {
                name = name.split('@')[0];
            }
            const avatarUrl = customPeerAvatar || this.peerAvatar || '';

            // 1. Mise à jour Fullscreen
            const fullPeerName = document.getElementById('dt-call-peer-name');
            const fullTitle = document.getElementById('dt-call-title');
            const fullSubtitle = document.getElementById('dt-call-subtitle');
            const fullAvatarImg = document.getElementById('dt-call-avatar-img');
            const fullAvatarInitials = document.getElementById('dt-call-avatar-initials');

            if (fullPeerName) fullPeerName.textContent = name;
            if (fullTitle) fullTitle.textContent = title;
            if (fullSubtitle) fullSubtitle.textContent = subtitle;

            if (fullAvatarImg && fullAvatarInitials) {
                if (avatarUrl) {
                    fullAvatarImg.src = avatarUrl;
                    fullAvatarImg.classList.remove('hidden');
                    fullAvatarInitials.classList.add('hidden');
                } else {
                    fullAvatarImg.classList.add('hidden');
                    fullAvatarInitials.classList.remove('hidden');
                    const initials = name.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase() || 'NK';
                    fullAvatarInitials.textContent = initials;
                }
            }

            // Boutons Fullscreen
            const btnAnswer = document.getElementById('dt-btn-answer');
            const btnMute = document.getElementById('dt-btn-mute');
            const btnSpeaker = document.getElementById('dt-btn-speaker');
            const pipBtnMute = document.getElementById('dt-pip-btn-mute');
            const pipBtnSpeaker = document.getElementById('dt-pip-btn-speaker');

            if (btnAnswer) btnAnswer.classList.toggle('hidden', !isIncoming);
            if (btnMute) btnMute.classList.toggle('hidden', !isConnected);
            if (btnSpeaker) btnSpeaker.classList.toggle('hidden', !isConnected);
            if (pipBtnMute) pipBtnMute.classList.toggle('hidden', !isConnected);
            if (pipBtnSpeaker) pipBtnSpeaker.classList.toggle('hidden', !isConnected);
            this._updateSpeakerUI();

            // 2. Mise à jour PiP (Pilule)
            const pipPeerName = document.getElementById('dt-pip-peer-name');
            const pipAvatarImg = document.getElementById('dt-pip-avatar-img');
            const pipAvatarInitials = document.getElementById('dt-pip-avatar-initials');
            const pipTimer = document.getElementById('dt-pip-timer');
            const pipBtnAnswer = document.getElementById('dt-pip-btn-answer');

            if (pipPeerName) pipPeerName.textContent = name;
            if (pipAvatarImg && pipAvatarInitials) {
                if (avatarUrl) {
                    pipAvatarImg.src = avatarUrl;
                    pipAvatarImg.classList.remove('hidden');
                    pipAvatarInitials.classList.add('hidden');
                } else {
                    pipAvatarImg.classList.add('hidden');
                    pipAvatarInitials.classList.remove('hidden');
                    const initials = name.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase() || 'NK';
                    pipAvatarInitials.textContent = initials;
                }
            }

            if (pipBtnAnswer) pipBtnAnswer.classList.toggle('hidden', !isIncoming);
            if (!isConnected) {
                this._stopCallTimer();
                const ringingText = isIncoming ? 'Appel entrant...' : 'Sonnerie...';
                this._updateTimerDisplay(ringingText);
            }

            // Affichage dans le mode courant (ou plein écran par défaut)
            this._setCallViewMode(this.callViewMode || 'fullscreen');
            this._updateMuteUI();
        }

        _stopCallHeartbeat() {
            if (this.callHeartbeatInterval) {
                clearInterval(this.callHeartbeatInterval);
                this.callHeartbeatInterval = null;
            }
        }

        _resetCallState() {
            this._stopCallHeartbeat();
            this.pendingIceCandidates = [];
            this.callStartTime = null;
            this.callState = 'idle';
            this.callViewMode = 'fullscreen';
            this.isMuted = false;
            this.isSpeakerOn = false; // Reset haut-parleur OFF pour le prochain appel
            this._stopCallTimer();
            this._broadcastCallState('idle');

            const fullEl = document.getElementById('dt-call-fullscreen');
            const pipEl = document.getElementById('dt-call-pip');
            if (fullEl) fullEl.classList.add('hidden');
            if (pipEl) pipEl.classList.add('hidden');

            window.dispatchEvent(new CustomEvent('nativeOverlayClose'));
            try {
                window.ComponentsLoader?.syncNativeHeaderButtonsVisibility?.();
                window.ComponentsLoader?.syncNativeTabBarVisibility?.();
            } catch (_) {}

            if (this.localStream) {
                this.localStream.getTracks().forEach(track => track.stop());
                this.localStream = null;
            }
            if (this.peerConnection) {
                this.peerConnection.close();
                this.peerConnection = null;
            }

            const audioEl = document.getElementById('dt-remote-audio');
            if (audioEl) {
                try { audioEl.pause(); audioEl.srcObject = null; } catch (_) {}
                audioEl.remove();
            }
        }

        /**
         * Diffuse l'état de l'appel à toutes les pages via BroadcastChannel + sessionStorage.
         * Les autres pages utilisent cette info pour afficher la pilule "Appel en cours →".
         * @param {string} state - 'idle' | 'calling' | 'incoming' | 'connected'
         */
        _broadcastCallState(state) {
            try {
                const key = 'newket_active_call';
                if (state === 'idle') {
                    sessionStorage.removeItem(key);
                } else {
                    // Déterminer l'URL de retour selon le rôle
                    const dashPath = this.role === 'vendor'
                        ? '/src/pages/vendor-dashboard.html'
                        : '/src/pages/customer-dashboard.html';
                    const payload = {
                        state,
                        orderId: this.orderId,
                        peerName: this.peerName || (this.role === 'vendor' ? 'Client' : 'Vendeur'),
                        peerAvatar: this.peerAvatar || '',
                        role: this.role,
                        dashboardUrl: dashPath
                    };
                    sessionStorage.setItem(key, JSON.stringify(payload));
                }

                // BroadcastChannel pour notifier les onglets/pages déjà ouverts
                if (typeof BroadcastChannel !== 'undefined') {
                    try {
                        const bc = new BroadcastChannel('newket-call-state');
                        bc.postMessage({ state, orderId: this.orderId, peerName: this.peerName, peerAvatar: this.peerAvatar, role: this.role });
                        bc.close();
                    } catch (_) {}
                }
            } catch (_) {}
        }

        _playNotificationBeep() {
            try {
                const ctx = new (window.AudioContext || window.webkitAudioContext)();
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = 'sine';
                osc.frequency.setValueAtTime(587.33, ctx.currentTime);
                gain.gain.setValueAtTime(0.1, ctx.currentTime);
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start();
                osc.stop(ctx.currentTime + 0.15);
            } catch (e) {}
        }

        _playRingtone() {
            try {
                const ctx = new (window.AudioContext || window.webkitAudioContext)();
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = 'triangle';
                osc.frequency.setValueAtTime(440, ctx.currentTime);
                osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.5);
                gain.gain.setValueAtTime(0.15, ctx.currentTime);
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start();
                osc.stop(ctx.currentTime + 0.6);
            } catch (e) {}
        }

        /**
         * Handle incoming location update from the other party.
         */
        _handlePeerUpdate(data) {
            if (!data || data.role === this.role) {
                console.info(`[TRACKING][Modal] peer IGNORÉ (role=${data?.role} vs myRole=${this.role})`);
                return;
            }
            console.info(`[TRACKING][Modal] peer REÇU role=${data.role} lat=${Number(data.lat).toFixed(5)} lng=${Number(data.lng).toFixed(5)} hasMap=${Boolean(this.map)}`);

            // Filtrage session unique (ignorer un ancien appareil si un token plus récent est connu)
            if (data.session_token) {
                if (this.peerSessionToken && this.peerSessionToken !== data.session_token) {
                    // Nouveau device_id / session_token du pair : mettre à jour
                    this.peerSessionToken = data.session_token;
                } else if (!this.peerSessionToken) {
                    this.peerSessionToken = data.session_token;
                }
            }

            this.peerLocation = { lat: data.lat, lng: data.lng };
            this.lastPeerUpdate = Date.now();

            if (!this.map || !window.L) return;

            const targetRole = this.role === 'vendor' ? 'customer' : 'vendor';
            const icon = targetRole === 'vendor' ? this.vendorIcon : this.customerIcon;

            if (!this.markers[targetRole]) {
                this.markers[targetRole] = window.L.marker([data.lat, data.lng], { icon }).addTo(this.map);
            } else {
                this.markers[targetRole].setLatLng([data.lat, data.lng]);
            }

            this._updateDistance();
            this._updateStatusFresh();
        }

        /**
         * Handle peer pause signal.
         */
        _handlePeerPause(data) {
            if (!data || data.role === this.role) return;
            if (this.dom.statusEl) {
                const label = data.role === 'vendor' ? 'Le vendeur' : 'Le client';
                this.dom.statusEl.textContent = `${label} a mis sa localisation en pause.`;
            }
        }

        /**
         * Update marker for current user.
         */
        _updateMyMarker(coords) {
            if (!this.map || !window.L) return;

            const icon = this.role === 'vendor' ? this.vendorIcon : this.customerIcon;

            if (!this.markers[this.role]) {
                this.markers[this.role] = window.L.marker([coords.lat, coords.lng], { icon }).addTo(this.map);
                // Si la position est dans la région de Kinshasa / RDC, on recentre. Sinon (ex: VPN à l'étranger), on préserve l'adresse client
                const kinBounds = { minLat: -5.5, maxLat: -3.5, minLng: 14.5, maxLng: 16.5 };
                const isInKin = coords.lat >= kinBounds.minLat && coords.lat <= kinBounds.maxLat && coords.lng >= kinBounds.minLng && coords.lng <= kinBounds.maxLng;
                if (isInKin) {
                    this.map.setView([coords.lat, coords.lng], 16);
                }
            } else {
                this.markers[this.role].setLatLng([coords.lat, coords.lng]);
            }
        }

        /**
         * Calculate and update distance between parties.
         */
        _updateDistance() {
            if (!this.myLocation || !this.peerLocation || !this.dom.distanceEl) return;

            const meters = Math.round(this._getDistanceMeters(this.myLocation, this.peerLocation));
            const targetLabel = this.role === 'vendor' ? 'Le client' : 'Le vendeur';

            if (meters < 1000) {
                this.dom.distanceEl.textContent = `${targetLabel} est à ${meters} mètres`;
            } else {
                const km = (meters / 1000).toFixed(1);
                this.dom.distanceEl.textContent = `${targetLabel} est à ~${km} km`;
            }

            // Trace ou met à jour la ligne directe pointillée entre les 2 positions
            if (this.map && window.L) {
                const points = [
                    [this.myLocation.lat, this.myLocation.lng],
                    [this.peerLocation.lat, this.peerLocation.lng]
                ];
                if (!this.trackingPolyline) {
                    this.trackingPolyline = window.L.polyline(points, {
                        color: '#10b981',
                        weight: 3,
                        dashArray: '6, 8',
                        opacity: 0.85
                    }).addTo(this.map);
                } else {
                    this.trackingPolyline.setLatLngs(points);
                }
            }
        }

        /**
         * Periodic check for stale / lost signal.
         */
        _startStaleCheck() {
            this.staleInterval = setInterval(() => {
                if (!this.lastPeerUpdate) return;
                const elapsedSec = Math.floor((Date.now() - this.lastPeerUpdate) / 1000);

                if (elapsedSec > 15 && this.dom.statusEl) {
                    const minutes = Math.floor(elapsedSec / 60);
                    const label = minutes > 0 ? `${minutes} min` : `${elapsedSec} sec`;
                    this.dom.statusEl.textContent = `Dernière position connue reçue il y a ${label}`;
                }
            }, 5000);
        }

        _updateStatusFresh() {
            if (this.dom.statusEl) {
                this.dom.statusEl.textContent = 'Position en direct synchronisée';
            }
        }

        /**
         * Toggle privacy pause.
         */
        togglePause() {
            this.isPaused = !this.isPaused;
            if (this.dom.pauseBtn) {
                if (this.isPaused) {
                    this.dom.pauseBtn.innerHTML = `
                        <iconify-icon icon="solar:play-circle-bold" width="14" class="text-amber-400"></iconify-icon>
                        <span class="hidden sm:inline text-amber-300">En pause</span>
                    `;
                    if (this.channel) {
                        this.channel.send({
                            type: 'broadcast',
                            event: 'tracking-pause',
                            payload: { role: this.role, paused: true }
                        });
                    }
                } else {
                    this.dom.pauseBtn.innerHTML = `
                        <iconify-icon icon="solar:pause-circle-bold" width="14"></iconify-icon>
                        <span class="hidden sm:inline">Partage</span>
                    `;
                    if (this.myLocation) {
                        this._broadcastLocation(this.myLocation);
                    }
                }
            }
        }

        /**
         * Recenter map to fit both markers.
         */
        recenter() {
            if (!this.map || !window.L) return;

            const validPoints = [];
            if (this.myLocation) validPoints.push([this.myLocation.lat, this.myLocation.lng]);
            if (this.peerLocation) validPoints.push([this.peerLocation.lat, this.peerLocation.lng]);

            if (validPoints.length === 2) {
                const bounds = window.L.latLngBounds(validPoints);
                this.map.fitBounds(bounds, { padding: [50, 50], maxZoom: 17 });
            } else if (validPoints.length === 1) {
                this.map.setView(validPoints[0], 16);
            }
        }

        /**
         * Request Wake Lock to prevent screen sleep.
         */
        async _requestWakeLock() {
            if ('wakeLock' in navigator) {
                try {
                    this.wakeLock = await navigator.wakeLock.request('screen');
                    document.addEventListener('visibilitychange', async () => {
                        if (this.wakeLock !== null && document.visibilityState === 'visible') {
                            this.wakeLock = await navigator.wakeLock.request('screen');
                        }
                    });
                } catch (err) {
                    console.warn('[DeliveryTracker] Wake Lock not granted:', err.message);
                }
            }
        }

        _getDistanceMeters(p1, p2) {
            const R = 6371e3;
            const phi1 = (p1.lat * Math.PI) / 180;
            const phi2 = (p2.lat * Math.PI) / 180;
            const deltaPhi = ((p2.lat - p1.lat) * Math.PI) / 180;
            const deltaLambda = ((p2.lng - p1.lng) * Math.PI) / 180;

            const a = Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
                      Math.cos(phi1) * Math.cos(phi2) *
                      Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
            const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

            return R * c;
        }

        _escapeHtml(str) {
            return String(str || '')
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;');
        }

        _renderError(message) {
            if (this.dom.container) {
                this.dom.container.innerHTML = `
                    <div class="p-4 bg-amber-50 border border-amber-200 rounded-xl text-amber-800 text-xs font-semibold flex items-center gap-2">
                        <iconify-icon icon="solar:danger-triangle-bold" width="18" class="text-amber-600 flex-shrink-0"></iconify-icon>
                        <span>${message}</span>
                    </div>
                `;
            }
        }

        /**
         * Completely destroy and clean up tracking resources.
         * Note: Si un appel vocal est actif (connected/calling/incoming), on préserve l'appel et le flux audio !
         */
        destroy(forceCallHangup = false) {
            const isCallActive = this.callState && this.callState !== 'idle';

            if (!isCallActive || forceCallHangup) {
                this._resetCallState();
                const callUiRoot = document.getElementById('newket-call-ui-root');
                if (callUiRoot) {
                    callUiRoot.remove();
                }
            } else {
                // L'appel est en cours : basculer automatiquement en mode Pilule PiP pour que l'utilisateur continue sa conversation !
                this._setCallViewMode('pip');
            }

            // Nettoyer l'enregistrement vocal et audio en cours
            this._cancelVoiceRecording();
            if (this.currentPlayingAudio) {
                try {
                    this.currentPlayingAudio.pause();
                } catch (e) {}
                this.currentPlayingAudio = null;
                this.currentPlayingBtn = null;
            }

            if (this.watchId && 'geolocation' in navigator) {
                navigator.geolocation.clearWatch(this.watchId);
                this.watchId = null;
            }

            if (this.staleInterval) {
                clearInterval(this.staleInterval);
                this.staleInterval = null;
            }

            if (this.heartbeatInterval) {
                clearInterval(this.heartbeatInterval);
                this.heartbeatInterval = null;
            }

            // Ne fermer le canal Realtime que si aucun appel n'est actif
            // et que BackgroundLocationHub ne suit pas déjà cette commande.
            const bgActive = Boolean(
                this._channelOrderId &&
                window.BackgroundLocationHub?.activeOrders?.has?.(String(this._channelOrderId))
            );
            console.info(`[TRACKING][Modal] destroy id=${this._channelOrderId} bgActive=${bgActive} isCallActive=${isCallActive}`);
            if (this.channel && (!isCallActive || forceCallHangup) && !bgActive) {
                try {
                    const client = window.supabaseClient || (window.Supabase && window.Supabase.client);
                    if (client && typeof client.removeChannel === 'function') {
                        client.removeChannel(this.channel);
                    }
                } catch (e) {}
                this.channel = null;
                this._channelOrderId = null;
            } else if (bgActive) {
                this.channel = null;
                this._channelOrderId = null;
            }

            if (this.wakeLock) {
                try {
                    this.wakeLock.release();
                } catch (e) {}
                this.wakeLock = null;
            }

            if (this.trackingPolyline) {
                try {
                    this.trackingPolyline.remove();
                } catch (e) {}
                this.trackingPolyline = null;
            }

            if (this.map) {
                try {
                    this.map.remove();
                } catch (e) {}
                this.map = null;
            }

            this.markers = { vendor: null, customer: null };
            this.myLocation = null;
            this.peerLocation = null;
            this.lastPeerUpdate = null;
            if (this.renderedMessageKeys) {
                this.renderedMessageKeys.clear();
            }

            if (this.dom.container) {
                this.dom.container.innerHTML = '';
            }
        }
    }

    window.DeliveryTracker = DeliveryTracker;
    window.deliveryTrackerInstance = new DeliveryTracker();
})();

// Détection de fermeture ou rechargement de page pour clore l'appel instantanément chez l'interlocuteur
if (typeof window !== 'undefined' && !window.__nk_dt_unload_wired) {
    window.__nk_dt_unload_wired = true;
    const notifyHangupOnUnload = () => {
        try {
            if (window.deliveryTrackerInstance && window.deliveryTrackerInstance.callState !== 'idle') {
                window.deliveryTrackerInstance.endCall();
            }
        } catch (_) {}
    };
    window.addEventListener('beforeunload', notifyHangupOnUnload);
    window.addEventListener('pagehide', notifyHangupOnUnload);
}
