import app from './_backend/src/server.js';

export default function handler(req, res) {
  const orderId = Array.isArray(req?.query?.order_id)
    ? req.query.order_id[0]
    : String(req?.query?.order_id || '');

  const originalUrl = req.url || '/';
  const queryIndex = originalUrl.indexOf('?');
  const query = queryIndex >= 0 ? originalUrl.slice(queryIndex) : '';

  req.url = `/api/payments/invoice/${encodeURIComponent(orderId)}/pdf${query}`;
  req.originalUrl = req.url;
  delete req._parsedUrl;
  delete req._query;

  return app(req, res);
}
