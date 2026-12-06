import { supabaseAdmin, supabase } from '../config/supabase.js';
import crypto from 'crypto';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';

import {
    createFlexpaiePaymentRequest,
    isFlexpaieConfigured,
    verifyFlexpaieSignature,
    getPaymentByExternalId
} from '../services/flexpaie.js';
import NotificationService from '../services/notificationService.js';
import {
    ESCROW_STATUSES,
    ORDER_STATUSES,
    generateOrderId,
    generateTransactionId,
    generateOtpCode,
    getOrderCustomerId,
    mapLegacyOrderStatus
} from '../services/order-workflow.js';
import {
    calculateVendorPromoPricing,
    normalizePromoCode,
    recordVendorPromoUsage
} from '../services/vendor-promo.service.js';

const generateTxId = () => generateTransactionId();

function normalizeAmount(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return null;
    return Math.round(n * 100) / 100;
}

function normalizeCurrency(value) {
    return String(value || '').trim().toUpperCase();
}

function sanitizeText(value) {
    return String(value || '').trim();
}

function getVendorDisplayName(order) {
    const explicitName = order?.vendor_company_name || order?.vendor?.company_name || order?.vendor_name || order?.vendor?.name;
    if (explicitName) return explicitName;

    const vendorEmail = order?.vendor_email || order?._raw?.vendor_email || '';
    if (vendorEmail) {
        const localPart = vendorEmail.split('@')[0] || vendorEmail;
        return localPart.replace(/[._-]+/g, ' ').trim();
    }

    return 'Vendeur NewKet';
}

function getOrderAmountSummary(order) {
    const itemsSubtotal = Array.isArray(order?.items)
        ? order.items.reduce((sum, item) => sum + (Number(item?.price || 0) * Number(item?.quantity || 0)), 0)
        : 0;
    const subtotal = Number(order?.merchandise_amount ?? itemsSubtotal ?? 0);
    const deliveryFee = Number(order?.delivery_fee_amount ?? 0);
    const discount = Number(order?.promo_discount_amount ?? 0);
    const total = Number(order?.final_total_amount ?? order?.total ?? order?.total_amount ?? Math.max(0, subtotal + deliveryFee - discount));
    return { subtotal, deliveryFee, discount, total };
}

function computeInvoiceReference(order, amounts) {
    const fingerprint = [
        order?.id || '',
        order?.created_at || order?.date || '',
        order?.customer?.email || '',
        order?.customer?.name || '',
        getVendorDisplayName(order),
        amounts?.subtotal ?? 0,
        amounts?.deliveryFee ?? 0,
        amounts?.discount ?? 0,
        amounts?.total ?? 0
    ].join('|');

    return `NK-${crypto.createHash('sha256').update(fingerprint).digest('hex').slice(0, 12).toUpperCase()}`;
}

function getWebhookAmount(payload) {
    const candidates = [
        payload?.amount,
        payload?.data?.amount,
        payload?.total_amount,
        payload?.data?.total_amount,
        payload?.amount_paid,
        payload?.data?.amount_paid,
        payload?.transaction?.amount,
        payload?.data?.transaction?.amount,
        payload?.request?.amount,
        payload?.data?.request?.amount
    ];

    for (const candidate of candidates) {
        const amount = normalizeAmount(candidate);
        if (amount !== null) return amount;
    }

    return null;
}

function getWebhookCurrency(payload) {
    return normalizeCurrency(
        payload?.currency
        || payload?.data?.currency
        || payload?.request?.currency
        || payload?.data?.request?.currency
        || payload?.transaction?.currency
        || payload?.data?.transaction?.currency
    );
}

function getWebhookSuccessState(payload) {
    const statusRaw = String(payload?.status || payload?.data?.status || '').trim().toLowerCase();
    const eventRaw = String(payload?.event || payload?.type || '').trim().toLowerCase();
    const raw = statusRaw || eventRaw;

    const successStates = new Set([
        'success',
        'successful',
        'completed',
        'paid',
        'approved',
        'payment.success',
        'payment.cashed',
        'charge.success'
    ]);

    const failureStates = new Set([
        'failed',
        'failure',
        'cancelled',
        'canceled',
        'declined',
        'expired',
        'payment.failed',
        'payment.expired',
        'payment.canceled',
        'payment.cancelled',
        'payment.locked'
    ]);

    return {
        raw,
        statusRaw,
        eventRaw,
        isSuccess: successStates.has(raw),
        isFailure: failureStates.has(raw)
    };
}

async function finalizePaidOrder(client, orderId, nowIso) {
    const otp = generateOtpCode();
    return client
        .from('orders')
        .update({
            payment_status: 'PAID',
            status: ORDER_STATUSES.PAID_HELD,
            otp_code: otp,
            otp_attempts: 0,
            escrow_status: ESCROW_STATUSES.HELD,
            payment_locked_at: null,
            payment_lock_reason: null,
            updated_at: nowIso
        })
        .eq('id', orderId);
}

function getRedirectUrl(req) {
    if (process.env.FRONTEND_URL) {
        // Supprime le slash final s'il existe
        const baseUrl = process.env.FRONTEND_URL.replace(/\/$/, '');
        return `${baseUrl}/payment-success`;
    }


    const host = req.headers.host || 'localhost:3001';
    
    // Environnement local
    if (host.includes('localhost') || host.includes('127.0.0.1')) {
        const frontendHost = host.replace(/:300[0-9]/, ':5173');
        return `http://${frontendHost}/payment-success`;
    }

    // Fallback en production (utilise HTTPS par défaut et le host de la requête)
    // Note : Il est fortement recommandé de définir FRONTEND_URL ou FLEXPAY_CHECKOUT_SUCCESS_URL
    const protocol = req.headers['x-forwarded-proto'] || req.protocol || 'https';
    return `${protocol}://${host}/payment-success`;
}

function getActivePaymentProvider(req) {
    if (isFlexpaieConfigured()) {
        return 'flexpaie';
    }
    // Pas de clés configurées → mode simulation (retourne un provider virtuel)
    return 'simulation';
}

function getCheckoutSuccessUrl(req, orderId, txId) {
    const base = getRedirectUrl(req);
    const url = new URL(base);
    url.searchParams.set('order_id', orderId);
    url.searchParams.set('transaction_id', txId);
    return url.toString();
}

function getCheckoutCancelUrl(req, orderId, txId) {
    const base = getRedirectUrl(req);
    const url = new URL(base);
    url.searchParams.set('canceled', '1');
    url.searchParams.set('order_id', orderId);
    url.searchParams.set('transaction_id', txId);
    return url.toString();
}

async function loadProductForPayment(client, productId) {
    const { data: product, error } = await client
        .from('products')
        .select('id, price, name, supplier_email, custom_exchange_rate, user_id, is_promo, promo_expires_at, old_price')
        .eq('id', productId)
        .single();

    if (error || !product) return null;
    
    // Apply expiration logic
    if (product.is_promo && product.promo_expires_at && new Date(product.promo_expires_at) < new Date()) {
        product.price = product.old_price || product.price;
        product.is_promo = false;
        product.old_price = null;
    }
    
    return product;
}

async function loadExchangeRate(client) {
    const { data: settings } = await client
        .from('settings')
        .select('exchangeRate')
        .eq('id', 'global-settings')
        .single();

    return parseFloat(settings?.exchangeRate) || 2800;
}

export const initiatePayment = async (req, res, next) => {
    try {
        const client = supabaseAdmin || supabase;
        const {
            order_id,
            product_id,
            promo_code,
            vendor_id,
            customer_phone,
            customer_name,
            customer_city,
            customer_email
        } = req.body;

        let order = null;
        let orderId = order_id || null;
        let firstItem = null;

        if (orderId) {
            const { data: existingOrder, error: orderError } = await client
                .from('orders')
                .select('*')
                .eq('id', orderId)
                .single();

            if (orderError || !existingOrder) {
                return res.status(404).json({ error: 'Commande introuvable' });
            }

            if (getOrderCustomerId(existingOrder) !== req.user?.id) {
                return res.status(403).json({ error: 'Acces refuse a cette commande.' });
            }

            const currentStatus = mapLegacyOrderStatus(existingOrder.status);
            if (currentStatus !== ORDER_STATUSES.READY_FOR_PAYMENT && currentStatus !== ORDER_STATUSES.QUOTE) {
                return res.status(400).json({ error: `Paiement impossible depuis le statut ${existingOrder.status}.` });
            }

            // Gestion du verrou de paiement :
            // - Si le verrou a moins de 10s → double-clic, on bloque
            // - Si le verrou a entre 10s et 10min → paiement en cours (FlexPay attend la validation client)
            // - Si le verrou a plus de 10min → verrou fantôme (client a fermé son navigateur ou FlexPay n'a pas répondu)
            //   → on libère automatiquement le verrou pour que le client puisse réessayer
            const LOCK_DEBOUNCE_MS   = 10 * 1000;        // 10 secondes : anti-double-clic
            const LOCK_STALE_MS      = 10 * 60 * 1000;   // 10 minutes  : verrou fantôme
            if (existingOrder.payment_status === 'INITIATED' && existingOrder.payment_locked_at) {
                const lockedAt = new Date(existingOrder.payment_locked_at).getTime();
                const now = new Date().getTime();
                const ageMs = now - lockedAt;

                if (ageMs < LOCK_DEBOUNCE_MS) {
                    // Double-clic : bloqué
                    return res.status(429).json({ error: "Une tentative de paiement est déjà en cours de création. Veuillez patienter quelques secondes." });
                }

                if (ageMs >= LOCK_STALE_MS) {
                    // Verrou fantôme : libération automatique, le client peut réessayer
                    console.warn(`[PaymentLock] Verrou fantôme détecté sur la commande ${orderId} (vieux de ${Math.round(ageMs / 60000)} min). Libération automatique.`);
                    const nowIso = new Date().toISOString();
                    await client.from('orders').update({
                        payment_status: 'PENDING',
                        payment_locked_at: null,
                        payment_lock_reason: null,
                        updated_at: nowIso
                    }).eq('id', orderId);
                    // On laisse la requête continuer : le client peut relancer le paiement
                }
                // Entre 10s et 10min → paiement en cours, on laisse continuer
                // (le webhook FlexPay peut encore arriver)
            }

            order = existingOrder;
            firstItem = Array.isArray(existingOrder.items) ? existingOrder.items[0] : null;
            if (!firstItem?.product_id) {
                return res.status(400).json({ error: 'Commande invalide: produit introuvable.' });
            }
        } else {
            if (!product_id || !vendor_id) {
                return res.status(400).json({ error: 'order_id ou bien product_id et vendor_id sont requis.' });
            }

            firstItem = {
                product_id,
                vendor_id,
                quantity: 1
            };
        }

        const product = await loadProductForPayment(client, firstItem.product_id);
        if (!product) {
            return res.status(404).json({ error: 'Produit introuvable' });
        }

        // Source de vérité : le propriétaire du produit en base (jamais le vendor_id fourni par le client)
        const authoritativeVendorId = product.user_id || order?.vendor_id || null;
        if (req.user?.id && authoritativeVendorId && String(req.user.id) === String(authoritativeVendorId)) {
            return res.status(403).json({
                success: false,
                error: 'Vous ne pouvez pas acheter votre propre produit.'
            });
        }

        const pricingResult = await calculateVendorPromoPricing({
            promoCode: normalizePromoCode(promo_code),
            order,
            product,
            quantity: Number(firstItem.quantity || 1),
            vendorId: authoritativeVendorId,
            customerId: req.user?.id || null,
            dbClient: client
        });

        if (!pricingResult.valid) {
            return res.status(400).json({ error: pricingResult.message });
        }

        const pricing = pricingResult.pricing;
        const appliedPromo = pricingResult.promo;
        const conversionRate = parseFloat(product.custom_exchange_rate) || await loadExchangeRate(client);

        // Prix produit de base (hors frais payin)
        const verifiedAmount = Number(pricing.total_amount || 0);

        // Devise choisie par le client
        const chosenCurrency = (['CDF', 'USD'].includes(req.body.currency?.toUpperCase()))
            ? req.body.currency.toUpperCase()
            : 'CDF';

        const payinCurrency = chosenCurrency;
        const payinFeeAmount = 0;
        const payinFeeRate = 0;
        const clientTotal = verifiedAmount;


        const finalAmountUSD = parseFloat((verifiedAmount / conversionRate).toFixed(2));
        const txId = generateTxId();
        const provider = getActivePaymentProvider(req);

        // Guard : aucun provider de paiement n'est configuré
        if (!provider) {
            return res.status(503).json({
                success: false,
                error: 'Le système de paiement est temporairement indisponible. Veuillez réessayer plus tard.',
                code: 'PAYMENT_PROVIDER_NOT_CONFIGURED'
            });
        }

        if (!orderId) {
            const resolvedCustomerEmail = customer_email || req.user?.email;
            if (!resolvedCustomerEmail) {
                return res.status(400).json({ error: 'Une adresse e-mail valide est requise pour initier un paiement.' });
            }

            const resolvedVendorId = product.user_id || null;
            const newOrder = {
                id: generateOrderId(),
                user_id: req.user?.id || null,
                customer_id: req.user?.id || null,
                vendor_id: resolvedVendorId,
                items: [{
                    product_id: product.id,
                    vendor_id: resolvedVendorId,
                    price: Number(product.price || 0),
                    name: product.name,
                    quantity: 1,
                    supplier_email: product.supplier_email || null
                }],
                total: verifiedAmount,
                merchandise_amount: Number(pricing.subtotal_amount || 0),
                delivery_fee_amount: Number(pricing.delivery_fee_amount || 0),
                total_amount: verifiedAmount,
                subtotal_amount: Number(pricing.subtotal_amount || 0),
                final_total_amount: verifiedAmount,
                promo_id: appliedPromo?.id || null,
                promo_code: appliedPromo?.code || null,
                promo_discount_amount: Number(pricing.promo_discount_amount || 0),
                status: ORDER_STATUSES.READY_FOR_PAYMENT,
                payment_status: 'PENDING',
                transaction_id: txId,
                phone_number: customer_phone || null,
                customer_phone: customer_phone || null,
                customer_name: customer_name || req.user?.user_metadata?.full_name || 'Client NewKet',
                customer_city: customer_city || null,
                customer_email: resolvedCustomerEmail,
                escrow_status: ESCROW_STATUSES.NONE,
                proof_status: 'PENDING',
                // ─── Frais payin FlexPay ───
                payin_fee_rate: payinFeeRate,
                payin_fee_amount: payinFeeAmount,
                client_total_paid: clientTotal
            };

            const { data: createdOrder, error: insertError } = await client
                .from('orders')
                .insert(newOrder)
                .select('*')
                .single();

            if (insertError) throw insertError;
            order = createdOrder;
            orderId = createdOrder.id;
        } else {
            const { error: dbError } = await client
                .from('orders')
                .update({
                    transaction_id: txId,
                    promo_id: appliedPromo?.id || null,
                    promo_code: appliedPromo?.code || null,
                    promo_discount_amount: Number(pricing.promo_discount_amount || 0),
                    subtotal_amount: Number(pricing.subtotal_amount || order?.merchandise_amount || 0),
                    total_amount: verifiedAmount,
                    final_total_amount: verifiedAmount,
                    total: verifiedAmount,
                    payment_status: 'PENDING',
                    status: ORDER_STATUSES.READY_FOR_PAYMENT,
                    updated_at: new Date().toISOString()
                })
                .eq('id', orderId);

            if (dbError) throw dbError;
            order = {
                ...order,
                status: ORDER_STATUSES.READY_FOR_PAYMENT,
                transaction_id: txId,
                promo_id: appliedPromo?.id || null,
                promo_code: appliedPromo?.code || null,
                promo_discount_amount: Number(pricing.promo_discount_amount || 0),
                subtotal_amount: Number(pricing.subtotal_amount || order?.merchandise_amount || 0),
                total_amount: verifiedAmount,
                final_total_amount: verifiedAmount,
                total: verifiedAmount,
                payment_status: 'PENDING'
            };
        }

        // Server-side source of truth for integrity checks + order locking.
        const nowIso = new Date().toISOString();
        const { error: lockError } = await client
            .from('orders')
            .update({
                payment_status: 'INITIATED',
                payment_provider: provider,
                payment_expected_amount: normalizeAmount(finalAmountUSD),
                payment_expected_currency: payinCurrency,   // CDF ou USD pour FlexPay
                payment_locked_at: nowIso,
                payment_lock_reason: 'PAYMENT_INITIATED',
                updated_at: nowIso
            })
            .eq('id', orderId);

        if (lockError) throw lockError;

        let paymentUrl = null;
        let successfulProvider = null;

        // Liste des fournisseurs configurés à essayer
        // 'simulation' est toujours en fallback quand aucun vrai provider n'est disponible
        const providersToTry = isFlexpaieConfigured()
            ? ['flexpaie']
            : ['simulation'];

        // Mettre le provider actif initial en premier dans la liste s'il y est
        if (providersToTry.includes(provider) && providersToTry[0] !== provider) {
            providersToTry.splice(providersToTry.indexOf(provider), 1);
            providersToTry.unshift(provider);
        }

        let lastError = null;

        for (const p of providersToTry) {
            try {
                if (p === 'flexpaie') {
                    const paymentRequestPayload = {
                        amount: payinCurrency === 'USD' ? finalAmountUSD : verifiedAmount,
                        currency: payinCurrency,
                        ref: txId,
                        order_id: orderId,
                        referer_url: getRedirectUrl(req),
                        label: `NewKet Marketplace - ${product.name}`
                    };
                    const flexpaie = await createFlexpaiePaymentRequest(paymentRequestPayload);
                    paymentUrl = flexpaie.payment_url;
                }

                if (p === 'simulation') {
                    // ─── MODE SIMULATION ───
                    // Aucune clé API disponible : on génère directement une URL de succès simulée.
                    // L'auto-traitement (mock=true) déclenchera la finalisation de la commande.
                    console.warn('[SIMULATION] Aucun fournisseur de paiement configuré. Mode simulation activé.');
                    const baseUrl = process.env.FRONTEND_URL || `${req.protocol}://${req.headers.host}`;
                    const mockSuccessUrl = new URL('/payment-success', baseUrl);
                    mockSuccessUrl.searchParams.set('order_id', orderId);
                    mockSuccessUrl.searchParams.set('transaction_id', txId);
                    mockSuccessUrl.searchParams.set('mock', 'true');
                    paymentUrl = mockSuccessUrl.toString();
                }

                if (paymentUrl) {
                    successfulProvider = p;
                    break; // Un fournisseur a réussi, on sort de la boucle !
                }
            } catch (err) {
                console.warn(`[Fallback System] Le fournisseur ${p} a échoué: ${err.message}. Passage au suivant...`);
                lastError = err;
            }
        }

        if (!paymentUrl || !successfulProvider) {
            throw new Error(`Tous les fournisseurs de paiement ont échoué. Dernier problème: ${lastError ? lastError.message : 'Inconnu'}`);
        }

        // Si on a dû faire un fallback, mettre à jour la BDD avec le fournisseur qui a vraiment marché
        if (successfulProvider !== provider) {
            const client = supabaseAdmin || supabase;
            await client.from('orders').update({ payment_provider: successfulProvider }).eq('id', orderId);
        }

        // Si c'est un paiement simulé (mock=true dans l'URL), on auto-valide la commande en arrière-plan
        // car il n'y aura aucun vrai Webhook FlexPaie pour le faire.
        if (paymentUrl && paymentUrl.includes('mock=true')) {
            const client = supabaseAdmin || supabase;
            console.log(`[MOCK] Auto-processing mock payment for txId: ${txId}`);
            // On l'exécute sans await pour ne pas ralentir le retour au frontend
            client.rpc('process_order_payment', { p_transaction_id: String(txId) })
                .then(({ data, error }) => {
                    if (error) console.error('[MOCK] Auto-process error:', error);
                    else console.log('[MOCK] Auto-process success:', data);
                });
        }

        return res.status(200).json({
            success: true,
            order_id: orderId,
            transaction_id: txId,
            provider: successfulProvider,
            payment_url: paymentUrl,
            public_key: null,
            // Breakdown financier pour affichage au frontend
            pricing_breakdown: {
                base_amount: verifiedAmount,
                payin_fee_rate: payinFeeRate,
                payin_fee_amount: payinFeeAmount,
                client_total: clientTotal,
                currency: payinCurrency
            }
        });
    } catch (error) {
        console.error('Critical initiatePayment error:', {
            message: error.message,
            stack: error.stack,
            details: error.details || null,
            hint: error.hint || null,
            code: error.code || null
        });

        // Release the payment lock so the user isn't stuck for 5 minutes if provider API fails
        try {
            if (typeof orderId !== 'undefined' && orderId) {
                const client = supabaseAdmin || supabase;
                await client
                    .from('orders')
                    .update({ 
                        payment_status: 'PENDING',
                        payment_locked_at: null,
                        payment_lock_reason: null
                    })
                    .eq('id', orderId);
            }
        } catch (unlockError) {
            console.error('Failed to release payment lock:', unlockError);
        }

        return res.status(400).json({
            success: false,
            error: error.message || 'Impossible d\'initialiser le paiement',
            message: error.message
        });
    }
};

export const paymentWebhook = async (req, res, next) => {
    if (req.headers?.['x-flexpaie-signature'] || req.headers?.['x-flexpay-signature']) {
        return flexpaieWebhook(req, res, next);
    }
    return res.status(400).send('Provider not supported');
};

export const flexpaieWebhook = async (req, res, next) => {
    try {
        const signatureValid = verifyFlexpaieSignature(req);
        if (!signatureValid) {
            console.warn('[FLEXPAIE Webhook] Invalid signature');
            return res.status(401).send('Unauthorized');
        }

        const payload = req.body;
        const ourTxId = payload?.ref || payload?.transaction_id || null;
        const providerTxId = payload?.id || payload?.payment_id || null;
        const eventType = payload?.status || 'unknown';
        const providerEventId = `${String(providerTxId || 'unknown')}:${String(eventType || 'unknown')}`;

        if (!ourTxId) {
            return res.status(400).send('ref manquant');
        }

        const client = supabaseAdmin || supabase;
        const nowIso = new Date().toISOString();

        // 1. Stocker le webhook
        const { error: webhookInsertError } = await client
            .from('payment_webhook_events')
            .insert({
                provider: 'flexpaie',
                event_type: String(eventType),
                provider_event_id: providerEventId,
                tx_ref: String(ourTxId),
                payload,
                signature_valid: signatureValid,
                received_at: nowIso,
                process_status: 'RECEIVED'
            });

        if (webhookInsertError) {
            if (String(webhookInsertError.code) === '23505') {
                return res.status(200).send('Already processed');
            }
            return res.status(500).send('Erreur insertion webhook');
        }

        const normalizedStatus = String(eventType || '').trim().toLowerCase();
        const isPaidEvent = ['completed', 'paid', 'success', 'succeeded'].includes(normalizedStatus);
        if (!isPaidEvent) {
            await client.from('payment_webhook_events').update({
                process_status: 'IGNORED_NON_SUCCESS',
                processing_error: `Non-paid status received: ${eventType}`
            }).eq('provider', 'flexpaie').eq('provider_event_id', providerEventId);
            return res.status(200).send('Non-paid status recorded');
        }

        // 1.5 SÉCURITÉ : Vérification stricte du montant
        // Le montant payé (payload.amount) doit correspondre au centime près
        const { data: order } = await client
            .from('orders')
            .select('client_total_paid, payment_expected_currency')
            .eq('transaction_id', String(ourTxId))
            .single();

        const paidAmount = Number(payload?.amount || 0);
        const expectedAmount = Number(order?.client_total_paid || 0);
        const paidCurrency = String(payload?.currency || '').trim().toUpperCase();
        const expectedCurrency = String(order?.payment_expected_currency || '').trim().toUpperCase();
        const currencyMismatch = Boolean(paidCurrency && expectedCurrency && paidCurrency !== expectedCurrency);

        if (!order || currencyMismatch || Math.abs(paidAmount - expectedAmount) > 0.01) {
            console.error(`[FLEXPAIE Webhook] Montant invalide pour TX ${ourTxId}: Reçu ${paidAmount}, Attendu ${expectedAmount}`);
            
            await client.from('payment_webhook_events').update({
                process_status: 'PROCESSING_FAILED',
                processing_error: `Invalid amount. Received ${paidAmount}, expected ${expectedAmount}`
            }).eq('provider', 'flexpaie').eq('provider_event_id', providerEventId);
            
            // On renvoie 200 pour dire à FlexPaie qu'on a reçu le message (pour éviter les retrys infinis),
            // mais on ne traite pas la commande.
            return res.status(200).send('Invalid amount recorded');
        }

        // 2. Traiter le paiement
        const { data: rpcResult, error: rpcError } = await client.rpc('process_order_payment', {
            p_transaction_id: String(ourTxId)
        });

        if (rpcError || rpcResult?.success === false) {
            await client.from('payment_webhook_events').update({
                process_status: 'PROCESSING_FAILED',
                processing_error: rpcError?.message || rpcResult?.message
            }).eq('provider', 'flexpaie').eq('provider_event_id', providerEventId);
            return res.status(400).send('Erreur traitement');
        }

        await client.from('payment_webhook_events').update({
            process_status: 'PROCESSED'
        }).eq('provider', 'flexpaie').eq('provider_event_id', providerEventId);

        return res.status(200).send('OK');
    } catch (error) {
        console.error('flexpaieWebhook error:', error);
        return next(error);
    }
};



export const getPaymentStatus = async (req, res, next) => {
    try {
        const client = supabaseAdmin || supabase;
        const txRef = req.params.tx_ref;

        const { data: order, error } = await client
            .from('orders')
            .select('id, transaction_id, status, payment_status, escrow_status, payment_provider, payment_provider_tx_id, payment_locked_at, updated_at')
            .eq('transaction_id', txRef)
            .maybeSingle();

        if (error || !order) {
            return res.status(404).json({ error: 'Transaction introuvable.' });
        }

        // If authenticated, enforce customer ownership when possible.
        if (req.user?.id) {
            const { data: orderOwner } = await client
                .from('orders')
                .select('customer_id, user_id')
                .eq('id', order.id)
                .single();

            const customerId = orderOwner?.user_id || orderOwner?.customer_id || null;
            if (customerId && customerId !== req.user.id) {
                return res.status(403).json({ error: 'Accès refusé.' });
            }
        }

        const { data: payment } = await client
            .from('payments')
            .select('status, amount, currency, updated_at, succeeded_at, failed_at, completed_at')
            .eq('order_id', order.id)
            .maybeSingle();

        return res.status(200).json({
            ok: true,
            order,
            payment: payment || null
        });
    } catch (error) {
        console.error('getPaymentStatus error:', error);
        return next(error);
    }
};

const PAID_INVOICE_STATUSES = new Set([
    'PAID',
    'PAID_HELD',
    'IN_DELIVERY',
    'SHIPPED',
    'DELIVERED',
    'COMPLETED',
    'RELEASED'
]);

function isOrderPaidForInvoice(order) {
    const status = String(order?.status || '').toUpperCase();
    const paymentStatus = String(order?.payment_status || '').toUpperCase();
    return PAID_INVOICE_STATUSES.has(status) || ['PAID', 'COMPLETED', 'SUCCEEDED'].includes(paymentStatus);
}

function formatPdfAmount(value) {
    const num = Math.round(Number(value || 0));
    return `${String(num).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} FC`;
}

async function fetchInvoiceVerificationData(client, orderId, invoiceRef = '') {
    const { data: order, error } = await client
        .from('orders')
        .select('id, created_at, status, payment_status, total, total_amount, subtotal_amount, merchandise_amount, delivery_fee_amount, promo_discount_amount, final_total_amount, items, customer_name, customer_email, vendor_id, user_id, customer_id, transaction_id, payment_locked_at, updated_at')
        .eq('id', orderId)
        .maybeSingle();

    if (error || !order) {
        return { error, order: null };
    }

    const [vendorRes, buyerRes] = await Promise.all([
        order.vendor_id
            ? client.from('users').select('name, company_name, shop_slug, username').eq('id', order.vendor_id).maybeSingle()
            : Promise.resolve({ data: null }),
        order.customer_id
            ? client.from('users').select('name, shop_slug, username').eq('id', order.customer_id).maybeSingle()
            : Promise.resolve({ data: null })
    ]);

    const vendorUser = vendorRes.data;
    const buyerUser = buyerRes.data;

    const vendorDisplayName = vendorUser?.company_name || vendorUser?.name || 'Vendeur NewKet';
    const vendorUsername = vendorUser?.username ? `@${vendorUser.username}` : (vendorUser?.shop_slug ? `@${vendorUser.shop_slug}` : null);

    const buyerDisplayName = buyerUser?.name || order.customer_name || 'Acheteur';
    const buyerUsername = buyerUser?.username ? `@${buyerUser.username}` : (buyerUser?.shop_slug ? `@${buyerUser.shop_slug}` : null);

    order.status = mapLegacyOrderStatus(order.status);
    const amounts = getOrderAmountSummary(order);
    const invoiceReference = computeInvoiceReference(order, amounts);
    const referenceMatches = !invoiceRef || invoiceRef === invoiceReference;
    const isPaid = isOrderPaidForInvoice(order);

    return {
        error: null,
        order,
        amounts,
        invoiceReference,
        referenceMatches,
        isPaid,
        verified: referenceMatches && isPaid,
        vendorDisplayName,
        vendorUsername,
        buyerDisplayName,
        buyerUsername
    };
}

export const verifyInvoice = async (req, res, next) => {
    try {
        const client = supabaseAdmin || supabase;
        const orderId = sanitizeText(req.params.order_id);
        const invoiceRef = sanitizeText(req.query.invoice_ref);

        if (!orderId) {
            return res.status(400).json({ error: 'order_id est requis.' });
        }

        const { data: order, error } = await client
            .from('orders')
            .select('id, created_at, status, payment_status, total, total_amount, subtotal_amount, merchandise_amount, delivery_fee_amount, promo_discount_amount, final_total_amount, items, customer_name, customer_email, vendor_id, user_id, customer_id, transaction_id, payment_locked_at, updated_at')
            .eq('id', orderId)
            .maybeSingle();

        if (error || !order) {
            console.error('[verifyInvoice] Supabase error:', error?.message, '| order:', order, '| orderId:', orderId);
            return res.status(404).json({ error: 'Commande introuvable.' });
        }

        // Récupérer vendeur et acheteur en parallèle depuis la table users
        const [vendorRes, buyerRes] = await Promise.all([
            order.vendor_id
                ? client.from('users').select('name, company_name, shop_slug, username').eq('id', order.vendor_id).maybeSingle()
                : Promise.resolve({ data: null }),
            order.customer_id
                ? client.from('users').select('name, shop_slug, username').eq('id', order.customer_id).maybeSingle()
                : Promise.resolve({ data: null })
        ]);

        const vendorUser = vendorRes.data;
        const buyerUser = buyerRes.data;

        const vendorDisplayName = vendorUser?.company_name || vendorUser?.name || order.customer_name || 'Vendeur NewKet';
        const vendorUsername = vendorUser?.username ? `@${vendorUser.username}` : (vendorUser?.shop_slug ? `@${vendorUser.shop_slug}` : null);

        const buyerDisplayName = buyerUser?.name || order.customer_name || 'Acheteur';
        const buyerUsername = buyerUser?.username ? `@${buyerUser.username}` : (buyerUser?.shop_slug ? `@${buyerUser.shop_slug}` : null);

        order.status = mapLegacyOrderStatus(order.status);
        const amounts = getOrderAmountSummary(order);
        const invoiceReference = computeInvoiceReference(order, amounts);
        const referenceMatches = !invoiceRef || invoiceRef === invoiceReference;

        return res.status(200).json({
            ok: true,
            order: {
                id: order.id,
                date: order.created_at,
                status: order.status,
                payment_status: order.payment_status,
                total: amounts.total,
                subtotal: amounts.subtotal,
                delivery_fee: amounts.deliveryFee,
                discount: amounts.discount,
                final_total: amounts.total,
                items: Array.isArray(order.items) ? order.items.map((item) => ({
                    name: item?.name || 'Article',
                    quantity: Number(item?.quantity || 0),
                    price: Number(item?.price || 0)
                })) : [],
                vendor_name: vendorDisplayName,
                vendor_username: vendorUsername,
                buyer_name: buyerDisplayName,
                buyer_username: buyerUsername
            },
            invoice_reference: invoiceReference,
            reference_matches: referenceMatches,
            is_paid: isOrderPaidForInvoice(order),
            verified: referenceMatches && isOrderPaidForInvoice(order)
        });
    } catch (error) {
        console.error('verifyInvoice error:', error);
        return next(error);
    }
};

/**
 * Vérification active FlexPay — interroge l'API FlexPay pour savoir si le paiement a été effectué.
 * Sert de fallback quand FlexPay ne livre pas le webhook (typiquement en mode test).
 * Appelé par le frontend sur la page payment-success si le statut n'évolue pas.
 */
export const flexpayActiveVerify = async (req, res, next) => {
    try {
        const { transaction_id, order_id } = req.body;
        if (!transaction_id) {
            return res.status(400).json({ error: 'transaction_id manquant' });
        }

        const client = supabaseAdmin || supabase;

        // 1. Récupérer la commande en base
        const { data: order } = await client
            .from('orders')
            .select('id, status, payment_status, transaction_id, customer_id, user_id')
            .eq('transaction_id', transaction_id)
            .maybeSingle();

        if (!order) {
            return res.status(404).json({ error: 'Commande introuvable' });
        }

        // Vérification ownership
        if (req.user?.id) {
            const ownerId = order.customer_id || order.user_id;
            if (ownerId && ownerId !== req.user.id) {
                return res.status(403).json({ error: 'Accès refusé' });
            }
        }

        // 2. Si déjà payée, retourner directement
        const paidStatuses = new Set(['PAID', 'PAID_HELD', 'IN_DELIVERY', 'DELIVERED', 'COMPLETED']);
        if (paidStatuses.has(order.status) || order.payment_status === 'PAID') {
            return res.status(200).json({ ok: true, already_paid: true, order });
        }

        // 3. Interroger FlexPay pour vérifier le statut
        const flexpayPayment = await getPaymentByExternalId(transaction_id);
        console.log('[FlexPay ActiveVerify] FlexPay response for', transaction_id, ':', JSON.stringify(flexpayPayment));

        const flexpayStatus = String(flexpayPayment?.status || flexpayPayment?.data?.status || '').toLowerCase();
        const flexpaySuccessStates = new Set(['completed', 'success', 'successful', 'payment.success', 'cashed', 'payment.cashed']);
        const isFlexpayPaid = flexpaySuccessStates.has(flexpayStatus);

        if (!isFlexpayPaid) {
            return res.status(200).json({
                ok: true,
                already_paid: false,
                flexpay_status: flexpayStatus || 'unknown',
                message: 'FlexPay ne confirme pas encore le paiement'
            });
        }

        // 4. FlexPay confirme le paiement → finaliser la commande
        const nowIso = new Date().toISOString();
        const { data: rpcResult, error: rpcError } = await client.rpc('process_order_payment', {
            p_transaction_id: transaction_id
        });

        if (rpcError || rpcResult?.success === false) {
            console.warn('[FlexPay ActiveVerify] RPC failed, using finalizePaidOrder fallback:', rpcError?.message);
            const { error: fallbackError } = await finalizePaidOrder(client, order.id, nowIso);
            if (fallbackError) {
                return next(error);
            }
        }

        // 5. Enregistrer l'événement dans payment_webhook_events
        await client.from('payment_webhook_events').insert({
            provider: 'flexpay',
            event_type: 'ACTIVE_VERIFY',
            provider_event_id: `active_verify:${transaction_id}`,
            tx_ref: transaction_id,
            payload: flexpayPayment || {},
            signature_valid: true,
            received_at: nowIso,
            process_status: 'PROCESSED'
        }).maybeSingle();

        // 6. Notifications
        const { data: paidOrder } = await client.from('orders').select('*').eq('id', order.id).maybeSingle();
        if (paidOrder) {
            NotificationService.notifyCustomerReceipt(paidOrder).catch(console.error);
            NotificationService.notifyCustomerOTP(paidOrder).catch(console.error);
        }

        return res.status(200).json({ ok: true, finalized: true, order: paidOrder || order });
    } catch (err) {
        console.error('[FlexPay ActiveVerify Error]', err);
        return next(err);
    }
};


export const downloadInvoicePdf = async (req, res, next) => {
    try {
        const client = supabaseAdmin || supabase;
        const orderId = sanitizeText(req.params.order_id);
        const invoiceRef = sanitizeText(req.query.invoice_ref);
        const asAttachment = req.query.download === '1';

        if (!orderId) {
            return res.status(400).json({ error: 'order_id est requis.' });
        }

        const result = await fetchInvoiceVerificationData(client, orderId, invoiceRef);
        if (result.error || !result.order) {
            return res.status(404).json({ error: 'Commande introuvable.' });
        }

        if (!result.isPaid) {
            return res.status(403).json({ error: 'La facture PDF est disponible uniquement après paiement.' });
        }

        const {
            order,
            amounts,
            invoiceReference,
            vendorDisplayName,
            vendorUsername,
            buyerDisplayName,
            buyerUsername
        } = result;

        const verifyUrl = `https://newket.vercel.app/src/pages/invoice-verify.html?order_id=${encodeURIComponent(order.id)}&invoice_ref=${encodeURIComponent(invoiceReference)}`;
        const qrBuffer = await QRCode.toBuffer(verifyUrl, {
            errorCorrectionLevel: 'M',
            margin: 1,
            width: 180,
            color: { dark: '#0f172a', light: '#ffffff' }
        });

        const safeFileId = String(order.id).replace(/[^a-zA-Z0-9_-]/g, '');
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader(
            'Content-Disposition',
            `${asAttachment ? 'attachment' : 'inline'}; filename="facture-${safeFileId}.pdf"`
        );

        const doc = new PDFDocument({ size: 'A4', margin: 48 });
        doc.pipe(res);

        doc.font('Helvetica-Bold').fontSize(20).fillColor('#0f172a').text('NewKet', 48, 48);
        doc.font('Helvetica').fontSize(9).fillColor('#64748b').text('FACTURE OFFICIELLE CERTIFIÉE', 48, 72);

        doc.font('Helvetica-Bold').fontSize(10).fillColor('#166534')
            .text(`STATUT : ${String(order.status || 'PAYÉE').toUpperCase()}`, 340, 50, { align: 'right', width: 207 });
        const dateStr = order.created_at
            ? new Date(order.created_at).toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' })
            : '';
        if (dateStr) {
            doc.font('Helvetica').fontSize(9).fillColor('#64748b')
                .text(`Date : ${dateStr}`, 340, 66, { align: 'right', width: 207 });
        }

        doc.moveTo(48, 96).lineTo(547, 96).strokeColor('#e2e8f0').lineWidth(1).stroke();

        let y = 114;
        doc.font('Helvetica-Bold').fontSize(8).fillColor('#94a3b8').text('RÉFÉRENCE FACTURE', 48, y);
        doc.text('COMMANDE', 300, y);
        y += 12;
        doc.font('Helvetica-Bold').fontSize(11).fillColor('#0f172a').text(invoiceReference, 48, y);
        doc.text(`#${order.id}`, 300, y, { width: 247 });

        y += 28;
        doc.font('Helvetica-Bold').fontSize(8).fillColor('#94a3b8').text('VENDEUR', 48, y);
        doc.text('ACHETEUR', 300, y);
        y += 12;
        doc.font('Helvetica-Bold').fontSize(10).fillColor('#0f172a')
            .text(vendorUsername ? `${vendorDisplayName} (${vendorUsername})` : vendorDisplayName, 48, y, { width: 235 });
        doc.text(buyerUsername ? `${buyerDisplayName} (${buyerUsername})` : buyerDisplayName, 300, y, { width: 247 });

        y += 32;
        doc.moveTo(48, y).lineTo(547, y).strokeColor('#e2e8f0').stroke();
        y += 16;

        doc.font('Helvetica-Bold').fontSize(9).fillColor('#64748b').text('ARTICLES COMMANDÉS', 48, y);
        y += 18;

        const items = Array.isArray(order.items) ? order.items : [];
        for (const item of items) {
            if (y > 680) {
                doc.addPage();
                y = 48;
            }
            const qty = Number(item?.quantity || 0);
            const price = Number(item?.price || 0);
            const lineTotal = qty * price;
            doc.font('Helvetica-Bold').fontSize(10).fillColor('#0f172a')
                .text(String(item?.name || 'Article'), 48, y, { width: 320 });
            doc.font('Helvetica').fontSize(9).fillColor('#64748b')
                .text(`Qté ${qty} × ${formatPdfAmount(price)}`, 48, y + 13);
            doc.font('Helvetica-Bold').fontSize(10).fillColor('#0f172a')
                .text(formatPdfAmount(lineTotal), 380, y + 4, { align: 'right', width: 167 });
            y += 34;
        }

        y += 8;
        doc.moveTo(48, y).lineTo(547, y).strokeColor('#e2e8f0').stroke();
        y += 16;

        const drawAmountRow = (label, value, bold = false, color = '#0f172a') => {
            doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 12 : 10).fillColor('#475569')
                .text(label, 48, y);
            doc.font('Helvetica-Bold').fontSize(bold ? 12 : 10).fillColor(color)
                .text(value, 350, y, { align: 'right', width: 197 });
            y += bold ? 24 : 18;
        };

        drawAmountRow('Sous-total', formatPdfAmount(amounts.subtotal));
        drawAmountRow('Livraison', Number(amounts.deliveryFee || 0) > 0 ? formatPdfAmount(amounts.deliveryFee) : 'Gratuit');
        if (Number(amounts.discount || 0) > 0) {
            drawAmountRow('Réduction promo', `- ${formatPdfAmount(amounts.discount)}`, false, '#059669');
        }
        y += 4;
        drawAmountRow('Total payé', formatPdfAmount(amounts.total), true, '#0f172a');

        y = Math.max(y + 24, 650);
        if (y > 720) {
            doc.addPage();
            y = 48;
        }
        doc.roundedRect(48, y, 499, 92, 8).strokeColor('#e2e8f0').stroke();
        doc.image(qrBuffer, 60, y + 10, { width: 72, height: 72 });
        doc.font('Helvetica-Bold').fontSize(10).fillColor('#0f172a')
            .text('Vérification d’authenticité', 146, y + 18);
        doc.font('Helvetica').fontSize(9).fillColor('#475569')
            .text('Scannez ce QR code pour vérifier en direct le statut et le montant officiel de cette facture sur NewKet.', 146, y + 34, { width: 385 });
        doc.font('Helvetica').fontSize(8).fillColor('#94a3b8')
            .text(`Réf : ${invoiceReference}`, 146, y + 66);

        doc.end();
    } catch (error) {
        console.error('downloadInvoicePdf error:', error);
        return next(error);
    }
};
