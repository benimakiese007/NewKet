import crypto from 'crypto';
import QRCode from 'qrcode';
import { supabaseAdmin, supabase } from '../config/supabase.js';
import { mapLegacyOrderStatus } from './order-workflow.js';
import { renderNewKetPdfDocument } from './pdf-document.service.js';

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

export function getOrderAmountSummary(order) {
    const itemsSubtotal = Array.isArray(order?.items)
        ? order.items.reduce((sum, item) => sum + (Number(item?.price || 0) * Number(item?.quantity || 0)), 0)
        : 0;
    const subtotal = Number(order?.merchandise_amount ?? itemsSubtotal ?? 0);
    const deliveryFee = Number(order?.delivery_fee_amount ?? 0);
    const discount = Number(order?.promo_discount_amount ?? 0);
    const total = Number(order?.final_total_amount ?? order?.total ?? order?.total_amount ?? Math.max(0, subtotal + deliveryFee - discount));
    return { subtotal, deliveryFee, discount, total };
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
        .select('id, created_at, status, payment_status, total, total_amount, subtotal_amount, merchandise_amount, delivery_fee_amount, promo_discount_amount, final_total_amount, items, customer_name, customer_email, vendor_id, user_id, customer_id, transaction_id, payment_locked_at, updated_at')
        .eq('id', orderId)
        .maybeSingle();

    if (error || !order) {
        return { error, order: null };
    }

    const [vendorRes, buyerRes] = await Promise.all([
        order.vendor_id
            ? dbClient.from('users').select('name, company_name, shop_slug, username').eq('id', order.vendor_id).maybeSingle()
            : Promise.resolve({ data: null }),
        order.customer_id
            ? dbClient.from('users').select('name, shop_slug, username').eq('id', order.customer_id).maybeSingle()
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
        ? new Date(order.created_at).toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' })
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

            // Ligne 1 : Commande & Transaction / Paiement
            doc.roundedRect(marginLeft, y, colWidth, 48, 8).fillColor('#f8fafc').fill();
            doc.roundedRect(marginLeft, y, colWidth, 48, 8).strokeColor('#e2e8f0').lineWidth(0.75).stroke();
            doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#64748b').text('COMMANDE', marginLeft + 12, y + 10);
            doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#0f172a')
                .text(`#${order.id}`, marginLeft + 12, y + 23, { width: colWidth - 24, ellipsis: true });

            doc.roundedRect(col2X, y, colWidth, 48, 8).fillColor('#f8fafc').fill();
            doc.roundedRect(col2X, y, colWidth, 48, 8).strokeColor('#e2e8f0').lineWidth(0.75).stroke();
            doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#64748b').text('RÉFÉRENCE & PAIEMENT', col2X + 12, y + 10);
            const paymentLabel = order.transaction_id ? `${invoiceReference} • ${order.transaction_id}` : invoiceReference;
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
            const hasDiscount = Number(amounts.discount || 0) > 0;
            const totalsHeight = hasDiscount ? 104 : 84;
            if (y + totalsHeight + 108 > maxBodyY) {
                doc.addPage();
                y = drawPageHeader();
            }

            const totalsBoxW = 240;
            const totalsBoxX = marginLeft + contentWidth - totalsBoxW;
            doc.roundedRect(totalsBoxX, y, totalsBoxW, totalsHeight, 8).fillColor('#f8fafc').fill();
            doc.roundedRect(totalsBoxX, y, totalsBoxW, totalsHeight, 8).strokeColor('#e2e8f0').lineWidth(0.75).stroke();

            let ty = y + 12;
            const drawTotalRow = (label, value, color = '#0f172a') => {
                doc.font('Helvetica').fontSize(9).fillColor('#64748b').text(label, totalsBoxX + 14, ty);
                doc.font('Helvetica-Bold').fontSize(9).fillColor(color)
                    .text(value, totalsBoxX + 110, ty, { width: totalsBoxW - 124, align: 'right' });
                ty += 18;
            };

            drawTotalRow('Sous-total', formatPdfAmount(amounts.subtotal));
            drawTotalRow('Livraison', Number(amounts.deliveryFee || 0) > 0 ? formatPdfAmount(amounts.deliveryFee) : 'Gratuit');
            if (hasDiscount) {
                drawTotalRow('Réduction promo', `- ${formatPdfAmount(amounts.discount)}`, '#059669');
            }

            doc.moveTo(totalsBoxX + 14, ty).lineTo(totalsBoxX + totalsBoxW - 14, ty)
                .strokeColor('#cbd5e1').lineWidth(0.75).stroke();
            ty += 8;

            doc.font('Helvetica-Bold').fontSize(10.5).fillColor('#0f172a').text('Total payé', totalsBoxX + 14, ty);
            doc.font('Helvetica-Bold').fontSize(11.5).fillColor('#059669')
                .text(formatPdfAmount(amounts.total), totalsBoxX + 95, ty - 0.5, { width: totalsBoxW - 109, align: 'right' });

            // ─── Carte QR Code de vérification ───────────────────────────────
            const qrY = Math.max(y + totalsHeight + 20, 646);
            if (qrY + 86 <= maxBodyY) {
                doc.roundedRect(marginLeft, qrY, contentWidth, 86, 10).fillColor('#ffffff').fill();
                doc.roundedRect(marginLeft, qrY, contentWidth, 86, 10).strokeColor('#e2e8f0').lineWidth(0.75).stroke();
                doc.image(qrBuffer, marginLeft + 12, qrY + 9, { width: 68, height: 68 });
                doc.font('Helvetica-Bold').fontSize(10).fillColor('#0f172a')
                    .text('Vérification d’authenticité', marginLeft + 94, qrY + 16);
                doc.font('Helvetica').fontSize(8.5).fillColor('#475569')
                    .text('Scannez ce QR code pour vérifier en direct le statut et le montant officiel de cette facture sur NewKet.', marginLeft + 94, qrY + 32, { width: 390 });
                doc.font('Helvetica-Bold').fontSize(8).fillColor('#059669')
                    .text(`Réf : ${invoiceReference}`, marginLeft + 94, qrY + 61);
            }
        },
        {
            header: {
                documentTitle: 'Facture officielle',
                statusText: String(order.status || 'PAYÉE').toUpperCase(),
                statusBg: '#dcfce7',
                statusColor: '#166534',
                dateText: dateStr ? `Émise le ${dateStr}` : '',
                referenceText: invoiceReference
            },
            footer: {
                noteText: 'Paiement sécurisé par NewKet Escrow • Facture certifiée numériquement.',
                referenceText: `Réf : ${invoiceReference}`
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
