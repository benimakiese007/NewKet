#!/usr/bin/env node
/**
 * NewKet Autonomous Social Media Marketer
 * ---------------------------------------
 * Automatically selects trending or newly added products from NewKet,
 * creates engaging promotional copy with emojis, pricing, and direct links,
 * and schedules or publishes directly to Telegram / Social Broadcast Queue.
 */

const https = require('https');

const SUPABASE_URL = 'https://kuygjocnnlvjtoaquicq.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imt1eWdqb2Nubmx2anRvYXF1aWNxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzEzNDM2NjYsImV4cCI6MjA4NjkxOTY2Nn0.1qyGb91CbLeSRNWKUNGiToJYGr8lsI-DeddWTnMv3SY';
const TELEGRAM_BOT_TOKEN = '8681234572:AAGS8qkXy2pDKxcdO19T7YPcFVWqZTVsDtk';
const DEFAULT_CHAT_ID = '8373389286'; // Beni's Chat ID or Telegram Channel

async function supabaseQuery(endpoint, method = 'GET', body = null) {
  return new Promise((resolve, reject) => {
    const url = new URL(`${SUPABASE_URL}/rest/v1/${endpoint}`);
    const options = {
      method,
      headers: {
        'apikey': SUPABASE_ANON_KEY,
        'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
        'Content-Type': 'application/json',
        'Prefer': 'return=representation'
      }
    };

    const req = https.request(url, options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          resolve(JSON.parse(data));
        } catch (e) {
          resolve(data);
        }
      });
    });

    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

async function sendTelegramMessage(chatId, text, photoUrl = null) {
  return new Promise((resolve, reject) => {
    const endpoint = photoUrl ? 'sendPhoto' : 'sendMessage';
    const postData = photoUrl 
      ? JSON.stringify({ chat_id: chatId, photo: photoUrl, caption: text, parse_mode: 'HTML' })
      : JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML' });

    const req = https.request(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/${endpoint}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(postData)
      }
    }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => resolve(JSON.parse(data)));
    });

    req.on('error', reject);
    req.write(postData);
    req.end();
  });
}

async function generateSocialPost() {
  console.log('🔍 Recherche des meilleurs produits NewKet...');
  
  // Fetch products with stock > 0 and good rating or promo
  const products = await supabaseQuery('products?stock=gt.0&order=rating.desc,created_at.desc&limit=5');
  
  if (!products || products.length === 0) {
    console.log('Aucun produit trouvé.');
    return;
  }

  // Pick one randomly or rotate
  const product = products[Math.floor(Math.random() * products.length)];
  console.log(`✨ Produit sélectionné: ${product.name} (${product.price} $)`);

  const promoBadge = product.is_promo ? '🔥 <b>VENTE FLASH / PROMOTION</b> 🔥\n' : '⭐ <b>Coup de cœur NewKet</b> ⭐\n';
  const ratingStars = '⭐'.repeat(Math.min(5, Math.max(1, Math.round(product.rating || 5))));

  const caption = `${promoBadge}
🛍️ <b>${product.name}</b>
${ratingStars} (${product.reviews || 0} avis clients)

💰 <b>Prix exclusif :</b> ${product.price} $ ${product.old_price ? `<s>${product.old_price} $</s>` : ''}
📦 <b>Disponibilité :</b> En stock immédiat (${product.stock} restants)
🚚 <b>Livraison rapide</b> garantie partout en RDC et dans la région.

👉 <b>Commander directement sur NewKet :</b>
https://newket.vercel.app/product/${product.id}

---
⚡ <i>Propulsé par Phoenix Autonome pour NewKet</i> 🦅`;

  console.log('📤 Publication sur Telegram...');
  const result = await sendTelegramMessage(DEFAULT_CHAT_ID, caption, product.image);
  
  if (result.ok) {
    console.log('✅ Publication réussie ! Message ID:', result.result.message_id);
    
    // Also log in social_broadcast_queue as published
    await supabaseQuery('social_broadcast_queue', 'POST', {
      channel: 'telegram',
      target_id: DEFAULT_CHAT_ID,
      content: caption,
      media_url: product.image,
      status: 'published',
      published_at: new Date().toISOString()
    });
  } else {
    console.error('❌ Erreur Telegram:', result);
  }
}

generateSocialPost().catch(console.error);
