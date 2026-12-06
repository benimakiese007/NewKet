import QRCode from 'qrcode';

function buildInvoiceQrTargetUrl(order, qrReference) {
    const isNativeOrLocal = (window.Capacitor && (window.Capacitor.isNativePlatform?.() || window.Capacitor.isNative)) ||
                            window.location.origin.includes('localhost') ||
                            window.location.protocol === 'capacitor:';
    const baseUrl = isNativeOrLocal ? 'https://newket.vercel.app' : window.location.origin;
    if (!order?.id) {
        return new URL('/invoice-verify', baseUrl).toString();
    }
    const url = new URL(`/facture/${encodeURIComponent(order.id)}`, baseUrl);
    if (qrReference) url.searchParams.set('invoice_ref', qrReference);
    return url.toString();
}

async function toDataUrl(text) {
    return QRCode.toDataURL(text, {
        errorCorrectionLevel: 'M',
        margin: 1,
        width: 220,
        color: {
            dark: '#0f172a',
            light: '#ffffff'
        }
    });
}

window.InvoiceQrService = {
    buildInvoiceQrTargetUrl,
    toDataUrl
};
