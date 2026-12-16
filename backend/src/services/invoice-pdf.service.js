import crypto from 'crypto';
import QRCode from 'qrcode';
import { supabaseAdmin, supabase } from '../config/supabase.js';
import { mapLegacyOrderStatus } from './order-workflow.js';
import { renderNewKetPdfDocument } from './pdf-document.service.js';
import {
    computeClientCheckoutTotals,
    getNewKetCommissionRate,
    DEFAULT_NEWKET_COMMISSION_RATE
} from './flexpay-fees.service.js';

export const PAID_INVOICE_STATUSES = new Set([
    'PAID',
    'PAID_HELD',
    'IN_DELIVERY',
    'SHIPPED',
    'DELIVERED',
    'COMPLETED',
    'RELEASED'
]);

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

export function getOrderAmountSummary(order, latestQuote = null, commissionRate = DEFAULT_NEWKET_COMMISSION_RATE) {
    const itemsSubtotal = Array.isArray(order?.items)
        ? order.items.reduce((sum, item) => sum + (Number(item?.price || 0) * Number(item?.quantity || 0)), 0)
        : 0;
    const subtotal = Number(order?.merchandise_amount ?? itemsSubtotal ?? 0);
    const origQuoteFee = Number(latestQuote?.delivery_fee_amount ?? order?.delivery_fee_amount ?? 0);
    const isBargained = String(order?.bargain_status || '').toUpperCase() === 'ACCEPTED' && Number(order?.bargain_amount) > 0;
    const deliveryFee = isBargained ? origQuoteFee : Number(order?.delivery_fee_amount ?? 0);
    const initialPrice = itemsSubtotal > 0 ? itemsSubtotal : subtotal;
    const bargainDiscount = isBargained
        ? Math.max(0, Math.round((initialPrice + origQuoteFee - Number(order.bargain_amount)) * 100) / 100)
        : 0;
    const afterBargain = isBargained ? Number(order.bargain_amount) : subtotal;
    const discount = Number(order?.promo_discount_amount ?? 0);
    const baseBeforeFees = Math.max(0, afterBargain + (isBargained ? 0 : deliveryFee) - discount);
    const safeCommRate = (Number.isFinite(Number(commissionRate)) && Number(commissionRate) >= 0)
        ? Number(commissionRate)
        : DEFAULT_NEWKET_COMMISSION_RATE;
    const payinRate = Number(order?.payin_fee_rate) > 0 && Number(order?.payin_fee_rate) < 100
        ? Number(order.payin_fee_rate) / 100
        : 0.025;
    const v3Expected = computeClientCheckoutTotals(baseBeforeFees, safeCommRate, payinRate);
    const rawClientTotal = Number(order?.client_total_paid ?? 0);
    const total = rawClientTotal > 0
        ? rawClientTotal
        : Number(order?.final_total_amount ?? order?.total ?? order?.total_amount ?? v3Expected.clientTotal);
    let serviceFee = Math.round(Math.max(0, total - baseBeforeFees) * 100) / 100;
    let commissionAmount = Number(order?.commission_amount ?? 0);
    let payinFee = Number(order?.payin_fee_amount ?? 0);

    if (serviceFee > 0 && Math.abs(total - v3Expected.clientTotal) <= 1) {
        commissionAmount = v3Expected.commissionAmount;
        payinFee = Math.round(Math.max(0, serviceFee - commissionAmount) * 100) / 100;
    }

    const finalTotal = serviceFee > 0 && Math.abs(total - (baseBeforeFees + serviceFee)) > 1
        ? Math.round((baseBeforeFees + serviceFee) * 100) / 100
        : total;

    const commissionRatePct = Math.round(safeCommRate * 10000) / 100;
    const payinRatePct = Math.round(payinRate * 10000) / 100;

    return {
        itemsSubtotal: initialPrice,
        subtotal,
        isBargained,
        bargainDiscount,
        afterBargain,
        deliveryFee,
        discount,
        baseBeforeFees,
        serviceFee,
        payinFee,
        commissionAmount,
        commissionRatePct,
        payinRatePct,
        total: finalTotal
    };
}

export function computeInvoiceReference(order, amounts) {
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

export function isOrderPaidForInvoice(order) {
    const status = String(order?.status || '').toUpperCase();
    const paymentStatus = String(order?.payment_status || '').toUpperCase();
    return PAID_INVOICE_STATUSES.has(status) || ['PAID', 'COMPLETED', 'SUCCEEDED'].includes(paymentStatus);
}

function formatPdfAmount(value) {
    const num = Math.round(Number(value || 0));
    return `${String(num).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} FC`;
}

export async function fetchInvoiceVerificationData(client, orderId, invoiceRef = '') {
    const dbClient = client || supabaseAdmin || supabase;
    const { data: order, error } = await dbClient
        .from('orders')
        .select('id, created_at, status, payment_status, bargain_status, bargain_amount, platform_commission_rate, platform_commission_amount, payin_fee_rate, payin_fee_amount, client_total_paid, total, total_amount, subtotal_amount, merchandise_amount, delivery_fee_amount, promo_discount_amount, final_total_amount, items, customer_name, customer_email, vendor_id, user_id, customer_id, transaction_id, payment_locked_at, updated_at')
        .eq('id', orderId)
        .maybeSingle();

    if (error || !order) {
        return { error, order: null };
    }

    const [vendorRes, buyerRes, quoteRes, commissionRate] = await Promise.all([
        order.vendor_id
            ? dbClient.from('users').select('name, company_name, shop_slug, username').eq('id', order.vendor_id).maybeSingle()
            : Promise.resolve({ data: null }),
        order.customer_id
            ? dbClient.from('users').select('name, shop_slug, username').eq('id', order.customer_id).maybeSingle()
            : Promise.resolve({ data: null }),
        dbClient
            .from('delivery_quotes')
            .select('delivery_fee_amount, status, created_at')
            .eq('order_id', order.id)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle(),
        getNewKetCommissionRate(dbClient)
    ]);

    const vendorUser = vendorRes.data;
    const buyerUser = buyerRes.data;
    const latestQuote = quoteRes?.data || null;

    const vendorDisplayName = vendorUser?.company_name || vendorUser?.name || 'Vendeur NewKet';
    const vendorUsername = vendorUser?.username ? `@${vendorUser.username}` : (vendorUser?.shop_slug ? `@${vendorUser.shop_slug}` : null);

    const buyerDisplayName = buyerUser?.name || order.customer_name || 'Acheteur';
    const buyerUsername = buyerUser?.username ? `@${buyerUser.username}` : (buyerUser?.shop_slug ? `@${buyerUser.shop_slug}` : null);

    const frozenOrderCommPct = Number(order?.platform_commission_rate);
    const effectiveCommRate = (order?.platform_commission_rate !== null && order?.platform_commission_rate !== undefined && Number.isFinite(frozenOrderCommPct) && frozenOrderCommPct >= 0)
        ? (frozenOrderCommPct / 100)
        : commissionRate;
    order.status = mapLegacyOrderStatus(order.status);
    const amounts = getOrderAmountSummary(order, latestQuote, effectiveCommRate);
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

export async function buildInvoicePdfBufferFromData(result) {
    const {
        order,
        amounts,
        invoiceReference,
        vendorDisplayName,
        vendorUsername,
        buyerDisplayName,
        buyerUsername
    } = result;

    const baseUrl = (process.env.FRONTEND_URL || 'https://newket.vercel.app').replace(/\/+$/, '');
    const verifyUrl = `${baseUrl}/facture/${encodeURIComponent(order.id)}?invoice_ref=${encodeURIComponent(invoiceReference)}`;
    const qrBuffer = await QRCode.toBuffer(verifyUrl, {
        errorCorrectionLevel: 'M',
        margin: 1,
        width: 180,
        color: { dark: '#0f172a', light: '#ffffff' }
    });

    const dateStr = order.created_at
        ? new Date(order.created_at).toLocaleString('fr-FR', {
            day: '2-digit',
            month: 'long',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            timeZone: 'Africa/Kinshasa'
        })
        : '';

    return renderNewKetPdfDocument(
        (doc, { startY, drawPageHeader, maxBodyY }) => {
            const marginLeft = 48;
            const contentWidth = 499;
            let y = startY;

            // ─── Cartes d'information (Commande / Parties) ───────────────────
            const cardGap = 12;
            const colWidth = (contentWidth - cardGap) / 2;
            const col2X = marginLeft + colWidth + cardGap;

            // Ligne 1 : Commande & Transaction de paiement
            doc.roundedRect(marginLeft, y, colWidth, 48, 8).fillColor('#f8fafc').fill();
            doc.roundedRect(marginLeft, y, colWidth, 48, 8).strokeColor('#e2e8f0').lineWidth(0.75).stroke();
            doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#64748b').text('N° DE COMMANDE', marginLeft + 12, y + 10);
            doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#0f172a')
                .text(`#${order.id}`, marginLeft + 12, y + 23, { width: colWidth - 24, ellipsis: true });

            doc.roundedRect(col2X, y, colWidth, 48, 8).fillColor('#f8fafc').fill();
            doc.roundedRect(col2X, y, colWidth, 48, 8).strokeColor('#e2e8f0').lineWidth(0.75).stroke();
            doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#64748b').text('TRANSACTION DE PAIEMENT', col2X + 12, y + 10);
            const paymentLabel = order.transaction_id ? String(order.transaction_id) : 'Paiement validé';
            doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#0f172a')
                .text(paymentLabel, col2X + 12, y + 23, { width: colWidth - 24, ellipsis: true });

            y += 58;

            // Ligne 2 : Vendeur & Acheteur
            doc.roundedRect(marginLeft, y, colWidth, 52, 8).fillColor('#ffffff').fill();
            doc.roundedRect(marginLeft, y, colWidth, 52, 8).strokeColor('#e2e8f0').lineWidth(0.75).stroke();
            doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#64748b').text('VENDEUR', marginLeft + 12, y + 10);
            doc.font('Helvetica-Bold').fontSize(10).fillColor('#0f172a')
                .text(vendorDisplayName, marginLeft + 12, y + 22, { width: colWidth - 24, ellipsis: true });
            if (vendorUsername) {
                doc.font('Helvetica').fontSize(8.5).fillColor('#64748b')
                    .text(vendorUsername, marginLeft + 12, y + 35, { width: colWidth - 24, ellipsis: true });
            }

            doc.roundedRect(col2X, y, colWidth, 52, 8).fillColor('#ffffff').fill();
            doc.roundedRect(col2X, y, colWidth, 52, 8).strokeColor('#e2e8f0').lineWidth(0.75).stroke();
            doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#64748b').text('ACHETEUR', col2X + 12, y + 10);
            doc.font('Helvetica-Bold').fontSize(10).fillColor('#0f172a')
                .text(buyerDisplayName, col2X + 12, y + 22, { width: colWidth - 24, ellipsis: true });
            if (buyerUsername) {
                doc.font('Helvetica').fontSize(8.5).fillColor('#64748b')
                    .text(buyerUsername, col2X + 12, y + 35, { width: colWidth - 24, ellipsis: true });
            }

            y += 70;

            // ─── Tableau des articles ─────────────────────────────────────────
            const drawTableHeader = (topY) => {
                doc.roundedRect(marginLeft, topY, contentWidth, 24, 6).fillColor('#f1f5f9').fill();
                doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#475569');
                doc.text('ARTICLE', marginLeft + 12, topY + 8, { width: 230 });
                doc.text('QTÉ', marginLeft + 255, topY + 8, { width: 45, align: 'center' });
                doc.text('PRIX UNIT.', marginLeft + 310, topY + 8, { width: 85, align: 'right' });
                doc.text('TOTAL', marginLeft + 405, topY + 8, { width: 82, align: 'right' });
                return topY + 28;
            };

            y = drawTableHeader(y);

            const items = Array.isArray(order.items) ? order.items : [];
            items.forEach((item, index) => {
                if (y + 30 > maxBodyY - 110) {
                    doc.addPage();
                    y = drawPageHeader();
                    y = drawTableHeader(y);
                }
                const qty = Number(item?.quantity || 0);
                const price = Number(item?.price || 0);
                const lineTotal = qty * price;
                const rowHeight = 28;

                if (index % 2 === 1) {
                    doc.rect(marginLeft, y, contentWidth, rowHeight).fillColor('#f8fafc').fill();
                }

                doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#0f172a')
                    .text(String(item?.name || 'Article'), marginLeft + 12, y + 9, { width: 235, ellipsis: true });
                doc.font('Helvetica').fontSize(9).fillColor('#334155')
                    .text(String(qty), marginLeft + 255, y + 9, { width: 45, align: 'center' });
                doc.text(formatPdfAmount(price), marginLeft + 310, y + 9, { width: 85, align: 'right' });
                doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#0f172a')
                    .text(formatPdfAmount(lineTotal), marginLeft + 405, y + 9, { width: 82, align: 'right' });

                y += rowHeight;
                doc.moveTo(marginLeft, y).lineTo(marginLeft + contentWidth, y)
                    .strokeColor('#f1f5f9').lineWidth(0.75).stroke();
            });

            if (items.length === 0) {
                doc.font('Helvetica').fontSize(9).fillColor('#64748b')
                    .text('Aucun article listé sur cette commande.', marginLeft + 12, y + 10);
                y += 30;
            }

            y += 16;

            // ─── Bloc Totaux (aligné à droite) ───────────────────────────────
            const hasBargain = Boolean(amounts.isBargained) && Number(amounts.bargainDiscount || 0) > 0;
            const hasDiscount = Number(amounts.discount || 0) > 0;
            const hasServiceFee = Number(amounts.serviceFee || 0) > 0;
            const hasSplitFees = Number(amounts.commissionAmount || 0) > 0 && Number(amounts.payinFee || 0) > 0;
            const totalRowsCount = 2 + (hasBargain ? 2 : 0) + (hasDiscount ? 1 : 0) + (hasServiceFee ? (hasSplitFees ? 3 : 2) : 0);
            const totalsHeight = (totalRowsCount * 15) + 42;
            if (y + totalsHeight + 96 > maxBodyY) {
                doc.addPage();
                y = drawPageHeader();
            }

            const totalsBoxW = 264;
            const totalsBoxX = marginLeft + contentWidth - totalsBoxW;
            doc.roundedRect(totalsBoxX, y, totalsBoxW, totalsHeight, 8).fillColor('#f8fafc').fill();
            doc.roundedRect(totalsBoxX, y, totalsBoxW, totalsHeight, 8).strokeColor('#e2e8f0').lineWidth(0.75).stroke();

            let ty = y + 10;
            const drawTotalRow = (label, value, color = '#0f172a', boldLabel = false) => {
                doc.font(boldLabel ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5).fillColor(boldLabel ? '#0f172a' : '#64748b')
                    .text(label, totalsBoxX + 14, ty);
                doc.font('Helvetica-Bold').fontSize(8.5).fillColor(color)
                    .text(value, totalsBoxX + 145, ty, { width: totalsBoxW - 159, align: 'right' });
                ty += 15;
            };

            drawTotalRow(hasBargain ? 'Prix initial' : 'Sous-total', formatPdfAmount(hasBargain ? amounts.itemsSubtotal : amounts.subtotal));
            drawTotalRow('Livraison', Number(amounts.deliveryFee || 0) > 0 ? formatPdfAmount(amounts.deliveryFee) : 'Gratuit');
            if (hasBargain) {
                drawTotalRow('Remise marchandage', `- ${formatPdfAmount(amounts.bargainDiscount)}`, '#b45309');
                drawTotalRow('= Montant après marchandage', formatPdfAmount(amounts.afterBargain), '#0f172a', true);
            }
            if (hasDiscount) {
                drawTotalRow('Réduction promo', `- ${formatPdfAmount(amounts.discount)}`, '#059669');
            }
            if (hasServiceFee) {
                drawTotalRow('= Total avant frais', formatPdfAmount(amounts.baseBeforeFees), '#0f172a', true);
                if (hasSplitFees) {
                    const commLabel = String(amounts.commissionRatePct ?? 2).replace('.', ',');
                    const payinLabel = String(amounts.payinRatePct ?? 2.5).replace('.', ',');
                    drawTotalRow(`Commission NewKet (${commLabel} %)`, `+ ${formatPdfAmount(amounts.commissionAmount)}`);
                    drawTotalRow(`Frais protection acheteur (${payinLabel} %)`, `+ ${formatPdfAmount(amounts.payinFee)}`);
                } else {
                    drawTotalRow('Frais de service & protection', `+ ${formatPdfAmount(amounts.serviceFee)}`);
                }
            }

            doc.moveTo(totalsBoxX + 14, ty).lineTo(totalsBoxX + totalsBoxW - 14, ty)
                .strokeColor('#cbd5e1').lineWidth(0.75).stroke();
            ty += 8;

            doc.font('Helvetica-Bold').fontSize(10.5).fillColor('#0f172a').text('Total payé', totalsBoxX + 14, ty);
            doc.font('Helvetica-Bold').fontSize(11.5).fillColor('#059669')
                .text(formatPdfAmount(amounts.total), totalsBoxX + 95, ty - 0.5, { width: totalsBoxW - 109, align: 'right' });

            // ─── Carte QR Code de vérification ───────────────────────────────
            const qrY = Math.max(y + totalsHeight + 20, 616);
            if (qrY + 86 <= maxBodyY) {
                doc.roundedRect(marginLeft, qrY, contentWidth, 86, 10).fillColor('#ffffff').fill();
                doc.roundedRect(marginLeft, qrY, contentWidth, 86, 10).strokeColor('#e2e8f0').lineWidth(0.75).stroke();
                doc.image(qrBuffer, marginLeft + 12, qrY + 9, { width: 68, height: 68 });
                doc.font('Helvetica-Bold').fontSize(10).fillColor('#0f172a')
                    .text('Vérification d’authenticité', marginLeft + 94, qrY + 18);
                doc.font('Helvetica').fontSize(8.5).fillColor('#475569')
                    .text('Scannez ce QR code pour vérifier en direct le statut et le montant officiel de cette facture sur NewKet.', marginLeft + 94, qrY + 35, { width: 390 });
            }
        },
        {
            header: {
                documentTitle: 'Facture officielle',
                statusText: String(order.status || 'PAYÉE').toUpperCase(),
                statusBg: '#dcfce7',
                statusColor: '#166534',
                dateText: dateStr ? `Émise le ${dateStr}` : '',
                referenceText: `Réf. : ${invoiceReference}`
            },
            footer: {
                noteText: 'Paiement sécurisé par NewKet Escrow • Facture certifiée numériquement.'
            }
        }
    );
}

export async function generateInvoicePdfBuffer(orderId, invoiceRef = '') {
    if (!orderId) return null;
    const result = await fetchInvoiceVerificationData(supabaseAdmin || supabase, orderId, invoiceRef);
    if (result.error || !result.order || !result.isPaid) {
        return null;
    }
    const buffer = await buildInvoicePdfBufferFromData(result);
    const safeFileId = String(result.order.id).replace(/[^a-zA-Z0-9_-]/g, '');
    return {
        buffer,
        filename: `facture-${safeFileId}.pdf`,
        invoiceReference: result.invoiceReference
    };
}
