#!/usr/bin/env node
/**
 * Phoenix Audio TTS Service (Groq / Free Engine)
 * -----------------------------------------------
 * Converts text answers into spoken audio voice notes
 * and delivers them directly via Telegram's sendVoice API.
 */

const https = require('https');
const fs = require('fs');
const path = require('path');

const TELEGRAM_BOT_TOKEN = '8681234572:AAGS8qkXy2pDKxcdO19T7YPcFVWqZTVsDtk';

/**
 * Text-to-Speech generator using Google Translate TTS (100% Free, Zero token cost)
 * or Groq playai-tts when API key is provided.
 */
async function generateSpeechAudio(text, lang = 'fr') {
  return new Promise((resolve, reject) => {
    const encodedText = encodeURIComponent(text.slice(0, 200)); // Google TTS chunk limit
    const url = `https://translate.google.com/translate_tts?ie=UTF-8&tl=${lang}&client=tw-ob&q=${encodedText}`;

    const options = {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'
      }
    };

    https.get(url, options, (res) => {
      if (res.statusCode !== 200) {
        return reject(new Error(`TTS request failed with status: ${res.statusCode}`));
      }
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => resolve(Buffer.concat(chunks)));
    }).on('error', reject);
  });
}

/**
 * Sends audio buffer directly to Telegram chat as a voice note
 */
async function sendTelegramVoice(chatId, audioBuffer, caption = '') {
  return new Promise((resolve, reject) => {
    const boundary = '----WebKitFormBoundary' + Math.random().toString(36).substring(2);

    const postDataHeader = Buffer.from(
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="chat_id"\r\n\r\n${chatId}\r\n` +
      (caption ? `--${boundary}\r\nContent-Disposition: form-data; name="caption"\r\n\r\n${caption}\r\n` : '') +
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="voice"; filename="voice.ogg"\r\n` +
      `Content-Type: audio/ogg\r\n\r\n`
    );

    const postDataFooter = Buffer.from(`\r\n--${boundary}--\r\n`);
    const totalLength = postDataHeader.length + audioBuffer.length + postDataFooter.length;

    const req = https.request({
      hostname: 'api.telegram.org',
      port: 443,
      path: `/bot${TELEGRAM_BOT_TOKEN}/sendVoice`,
      method: 'POST',
      headers: {
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
        'Content-Length': totalLength
      }
    }, (res) => {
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
    req.write(postDataHeader);
    req.write(audioBuffer);
    req.write(postDataFooter);
    req.end();
  });
}

// CLI usage: node phoenix_tts.js "Bonjour Beni, ton assistant Phoenix est opérationnel !"
async function main() {
  const text = process.argv[2] || "Bonjour Beni ! Je suis Phoenix, ton assistant personnel. La synthèse vocale est désormais opérationnelle.";
  const chatId = process.argv[3] || "8373389286";

  console.log(`🎙️ Génération audio pour : "${text}"...`);
  try {
    const audioBuffer = await generateSpeechAudio(text, 'fr');
    console.log(`✅ Audio généré (${audioBuffer.length} octets). Envoi à Telegram (${chatId})...`);
    
    const result = await sendTelegramVoice(chatId, audioBuffer, "🎙️ Réponse audio Phoenix");
    if (result.ok) {
      console.log('🚀 Message vocal Telegram envoyé avec succès !');
    } else {
      console.error('❌ Erreur Telegram:', result);
    }
  } catch (err) {
    console.error('❌ Échec:', err.message);
  }
}

if (require.main === module) {
  main();
}

module.exports = { generateSpeechAudio, sendTelegramVoice };
