// Vercel serverless API entrypoint for deployments rooted at `frontend/`.
// The backend sources must live inside the frontend root at deploy time,
// otherwise Vercel serverless functions fail with ERR_MODULE_NOT_FOUND.
import app from './_backend/src/server.js';

// Vercel Node functions expect a request handler. Express apps are callable,
// but exporting an explicit handler is more reliable across bundlers/runtimes.
export default function handler(req, res) {
  if (req?.query?.facture_pdf) {
    const orderId = Array.isArray(req.query.facture_pdf)
      ? req.query.facture_pdf[0]
      : String(req.query.facture_pdf || '');
    const originalUrl = req.url || '/';
    const queryIndex = originalUrl.indexOf('?');
    const query = queryIndex >= 0 ? originalUrl.slice(queryIndex) : '';
    req.url = `/api/payments/invoice/${encodeURIComponent(orderId)}/pdf${query}`;
    req.originalUrl = req.url;
    delete req._parsedUrl;
    delete req._query;
  }
  return app(req, res);
}
