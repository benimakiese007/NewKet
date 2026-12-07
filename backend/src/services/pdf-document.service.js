import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const NEWKET_DOCUMENT_BRAND = {
    name: 'NewKet',
    tagline: 'NewKet EMarket • Marketplace Sécurisée',
    location: 'Kinshasa, République Démocratique du Congo',
    website: 'https://newket.vercel.app',
    email: process.env.BREVO_SENDER_EMAIL || 'newketmarket@gmail.com'
};

let cachedLogoBuffer;
function getNewKetLogoBuffer() {
    if (cachedLogoBuffer !== undefined) return cachedLogoBuffer;
    const candidates = [
        path.resolve(__dirname, '../../../frontend/public/icons/icon-512-v2.png'),
        path.resolve(__dirname, '../../../public/icons/icon-512-v2.png'),
        path.resolve(process.cwd(), 'frontend/public/icons/icon-512-v2.png'),
        path.resolve(process.cwd(), 'public/icons/icon-512-v2.png')
    ];
    for (const candidate of candidates) {
        try {
            if (fs.existsSync(candidate)) {
                cachedLogoBuffer = fs.readFileSync(candidate);
                return cachedLogoBuffer;
            }
        } catch (_) {}
    }
    cachedLogoBuffer = null;
    return null;
}

/**
 * Draws the standardized NewKet company header at the top of the current PDF page.
 * Returns the recommended Y coordinate to start body content.
 */
export function drawCompanyHeader(doc, options = {}) {
    const {
        documentTitle = 'DOCUMENT OFFICIEL',
        statusText = '',
        statusBg = '#dcfce7',
        statusColor = '#166534',
        dateText = '',
        referenceText = ''
    } = options;

    const marginLeft = 48;
    const contentWidth = 499;
    const rightColX = 330;
    const rightColWidth = marginLeft + contentWidth - rightColX;

    const logoBuffer = getNewKetLogoBuffer();
    let brandTextX = marginLeft;
    if (logoBuffer) {
        try {
            doc.save();
            doc.roundedRect(marginLeft, 42, 38, 38, 8).clip();
            doc.image(logoBuffer, marginLeft, 42, { width: 38, height: 38 });
            doc.restore();
            brandTextX = marginLeft + 48;
        } catch (_) {}
    }

    doc.font('Helvetica-Bold').fontSize(18).fillColor('#0f172a')
        .text(NEWKET_DOCUMENT_BRAND.name, brandTextX, 43);
    doc.font('Helvetica').fontSize(8.5).fillColor('#64748b')
        .text(NEWKET_DOCUMENT_BRAND.tagline, brandTextX, 64);
    doc.font('Helvetica').fontSize(7.5).fillColor('#94a3b8')
        .text(NEWKET_DOCUMENT_BRAND.location, brandTextX, 75);

    // Right side: Document title, status pill, date
    doc.font('Helvetica-Bold').fontSize(11).fillColor('#0f172a')
        .text(String(documentTitle).toUpperCase(), rightColX, 43, { align: 'right', width: rightColWidth });

    let metaY = 59;
    if (statusText) {
        const label = String(statusText).toUpperCase();
        doc.font('Helvetica-Bold').fontSize(7.5);
        const pillWidth = Math.min(rightColWidth, Math.max(64, doc.widthOfString(label) + 18));
        const pillX = marginLeft + contentWidth - pillWidth;
        doc.roundedRect(pillX, metaY, pillWidth, 16, 8).fillColor(statusBg).fill();
        doc.fillColor(statusColor).text(label, pillX, metaY + 4.5, { align: 'center', width: pillWidth });
        metaY += 20;
    }

    if (dateText) {
        doc.font('Helvetica').fontSize(8).fillColor('#64748b')
            .text(dateText, rightColX, metaY, { align: 'right', width: rightColWidth });
        metaY += 11;
    }

    if (referenceText) {
        doc.font('Helvetica-Bold').fontSize(8).fillColor('#334155')
            .text(referenceText, rightColX, metaY, { align: 'right', width: rightColWidth });
    }

    const dividerY = Math.max(98, metaY + 14);
    doc.moveTo(marginLeft, dividerY).lineTo(marginLeft + contentWidth, dividerY)
        .strokeColor('#e2e8f0').lineWidth(1).stroke();

    return dividerY + 16;
}

/**
 * Draws the standardized NewKet company footer at the bottom of the current PDF page.
 */
export function drawCompanyFooter(doc, options = {}) {
    const {
        pageNumber = 1,
        totalPages = 1,
        noteText = 'Document officiel généré numériquement par NewKet.',
        referenceText = ''
    } = options;

    const marginLeft = 48;
    const contentWidth = 499;
    const footerLineY = 748;

    const previousBottomMargin = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;

    doc.moveTo(marginLeft, footerLineY).lineTo(marginLeft + contentWidth, footerLineY)
        .strokeColor('#e2e8f0').lineWidth(0.75).stroke();

    doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#334155')
        .text(`${NEWKET_DOCUMENT_BRAND.name} EMarket`, marginLeft, footerLineY + 7, { lineBreak: false });

    doc.font('Helvetica').fontSize(7.5).fillColor('#64748b')
        .text(`${NEWKET_DOCUMENT_BRAND.website}  •  ${NEWKET_DOCUMENT_BRAND.email}`, marginLeft, footerLineY + 18, { lineBreak: false });

    doc.font('Helvetica').fontSize(7).fillColor('#94a3b8')
        .text(noteText, marginLeft, footerLineY + 29, { lineBreak: false });

    const pageLabel = `Page ${pageNumber} / ${totalPages}`;
    doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#475569')
        .text(pageLabel, 400, footerLineY + 7, { align: 'right', width: 147, lineBreak: false });

    if (referenceText) {
        doc.font('Helvetica').fontSize(7).fillColor('#94a3b8')
            .text(referenceText, 380, footerLineY + 18, { align: 'right', width: 167, lineBreak: false });
    }

    doc.page.margins.bottom = previousBottomMargin;
}

/**
 * Creates a buffered A4 PDFDocument and renders it with standardized company headers and footers on every page.
 */
export function renderNewKetPdfDocument(renderBodyFn, layoutOptions = {}) {
    return new Promise((resolve, reject) => {
        const doc = new PDFDocument({
            size: 'A4',
            margins: { top: 42, bottom: 20, left: 48, right: 48 },
            bufferPages: true
        });
        const chunks = [];
        doc.on('data', (chunk) => chunks.push(chunk));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);

        Promise.resolve(renderBodyFn(doc, {
            startY: drawCompanyHeader(doc, layoutOptions.header || {}),
            drawPageHeader: () => drawCompanyHeader(doc, layoutOptions.header || {}),
            maxBodyY: 742
        }))
            .then(() => {
                const range = doc.bufferedPageRange();
                const totalPages = range.count || 1;
                for (let i = 0; i < totalPages; i += 1) {
                    doc.switchToPage(range.start + i);
                    drawCompanyFooter(doc, {
                        ...(layoutOptions.footer || {}),
                        pageNumber: i + 1,
                        totalPages
                    });
                }
                doc.end();
            })
            .catch(reject);
    });
}
