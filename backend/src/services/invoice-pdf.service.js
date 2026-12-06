import crypto from 'crypto';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { supabaseAdmin, supabase } from '../config/supabase.js';
import { mapLegacyOrderStatus } from './order-workflow.js';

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

    return new Promise((resolve, reject) => {
        const doc = new PDFDocument({ size: 'A4', margin: 48 });
        const chunks = [];
        doc.on('data', (chunk) => chunks.push(chunk));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);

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
    });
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
