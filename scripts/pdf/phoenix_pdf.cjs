#!/usr/bin/env node
/**
 * Phoenix Autonomous PDF Generator & Telegram Sender (Zero Dependencies)
 * ----------------------------------------------------------------------
 * Generates valid standard PDF-1.4 documents from scratch without any npm packages,
 * and sends them directly to Telegram as downloadable documents.
 */

const https = require('https');
const fs = require('fs');
const path = require('path');

const TELEGRAM_BOT_TOKEN = '8681234572:AAGS8qkXy2pDKxcdO19T7YPcFVWqZTVsDtk';
const DEFAULT_CHAT_ID = '8373389286';

/**
 * Creates a clean, formatted PDF buffer
 */
function createPDF(title, contentLines = [], author = "Phoenix Assistant - NewKet") {
  const contentStream = [];
  
  // Header / Title (Helvetica Bold, size 22)
  contentStream.push("BT");
  contentStream.push("/F2 22 Tf");
  contentStream.push("50 740 Td");
  contentStream.push(`(${escapePdf(title)}) Tj`);
  contentStream.push("ET");

  // Subtitle / Date (Helvetica, size 10)
  const dateStr = `Date: ${new Date().toLocaleDateString('fr-FR', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`;
  contentStream.push("BT");
  contentStream.push("/F1 10 Tf");
  contentStream.push("50 720 Td");
  contentStream.push(`(${escapePdf(dateStr + " | " + author)}) Tj`);
  contentStream.push("ET");

  // Divider line
  contentStream.push("0.5 w");
  contentStream.push("0.2 0.4 0.8 RG"); // Blue accent line
  contentStream.push("50 705 m 550 705 l S");
  contentStream.push("0 0 0 RG"); // Reset color to black

  // Body content lines (Helvetica, size 12)
  let y = 680;
  contentStream.push("BT");
  contentStream.push("/F1 12 Tf");
  contentStream.push(`50 ${y} Td`);
  contentStream.push("16 TL"); // Line height

  for (const line of contentLines) {
    if (line.startsWith("### ")) {
      contentStream.push("ET");
      y -= 25;
      contentStream.push("BT");
      contentStream.push("/F2 14 Tf");
      contentStream.push(`50 ${y} Td`);
      contentStream.push(`(${escapePdf(line.replace("### ", ""))}) Tj`);
      contentStream.push("ET");
      y -= 18;
      contentStream.push("BT");
      contentStream.push("/F1 12 Tf");
      contentStream.push(`50 ${y} Td`);
    } else if (line.startsWith("- ")) {
      contentStream.push(`(  \\x95 ${escapePdf(line.replace("- ", ""))}) '`);
      y -= 16;
    } else if (line.trim() === "") {
      contentStream.push("() '");
      y -= 12;
    } else {
      contentStream.push(`(${escapePdf(line)}) '`);
      y -= 16;
    }
  }
  contentStream.push("ET");

  // Footer
  contentStream.push("BT");
  contentStream.push("/F1 9 Tf");
  contentStream.push("0.5 0.5 0.5 rg");
  contentStream.push("50 40 Td");
  contentStream.push(`(Document g\\xe9n\\xe9r\\xe9 automatiquement par Phoenix AI pour Beni Makiese - NewKet) Tj`);
  contentStream.push("ET");

  const streamBody = contentStream.join("\n");
  const streamLength = Buffer.byteLength(streamBody, "latin1");

  // Build PDF objects
  const objects = [];
  objects.push(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj`);
  objects.push(`2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj`);
  objects.push(`3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj`);
  objects.push(`4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj`);
  objects.push(`5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj`);
  objects.push(`6 0 obj\n<< /Length ${streamLength} >>\nstream\n${streamBody}\nendstream\nendobj`);

  // Assemble with xref table
  let pdf = `%PDF-1.4\n`;
  const offsets = [];

  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, "latin1"));
    pdf += `${obj}\n`;
  }

  const xrefOffset = Buffer.byteLength(pdf, "latin1");
  pdf += `xref\n0 7\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  }

  pdf += `trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

function escapePdf(text) {
  if (!text) return "";
  return text
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)")
    .replace(/[éèêë]/g, "e")
    .replace(/[àâä]/g, "a")
    .replace(/[îï]/g, "i")
    .replace(/[ôö]/g, "o")
    .replace(/[ùûü]/g, "u")
    .replace(/[ç]/g, "c");
}

/**
 * Sends a PDF buffer to Telegram via sendDocument API
 */
async function sendTelegramPDF(chatId, pdfBuffer, filename = "Rapport_Phoenix.pdf", caption = "📄 Ton document PDF généré par Phoenix") {
  return new Promise((resolve, reject) => {
    const boundary = '----WebKitFormBoundary' + Math.random().toString(36).substring(2);

    const postDataHeader = Buffer.from(
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="chat_id"\r\n\r\n${chatId}\r\n` +
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="caption"\r\n\r\n${caption}\r\n` +
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="document"; filename="${filename}"\r\n` +
      `Content-Type: application/pdf\r\n\r\n`
    );

    const postDataFooter = Buffer.from(`\r\n--${boundary}--\r\n`);
    const totalLength = postDataHeader.length + pdfBuffer.length + postDataFooter.length;

    const req = https.request({
      hostname: 'api.telegram.org',
      port: 443,
      path: `/bot${TELEGRAM_BOT_TOKEN}/sendDocument`,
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
    req.write(pdfBuffer);
    req.write(postDataFooter);
    req.end();
  });
}

// CLI Execution: node phoenix_pdf.cjs "Titre" "Ligne 1" "Ligne 2" ...
async function main() {
  const title = process.argv[2] || "Bilan Hebdomadaire NewKet & Phoenix";
  const lines = [
    "### 1. SYNTHESE GLOBALE",
    "- Statut de l'assistant : 100% Operationnel",
    "- Moteur de rappels : Connecte a Supabase NewKet (cron actif chaque minute)",
    "- Mode audio vocal : Operationnel avec generation ogg directe",
    "- Automatisation reseaux : File d'attente de diffusion active",
    "",
    "### 2. PERFORMANCE & INFRASTRUCTURE",
    "- Hebergement Render : Stable sous memoire filesystem (512MB)",
    "- Base de donnees : Supabase PostgreSQL Frankfurt",
    "- Protocoles : Telegram Bot API + pg_net + cron",
    "",
    "### 3. PROCHAINES ACTIONS RECOMMANDEES",
    "- Brancher l'outil creer_rappel sur l'Agent IA dans n8n",
    "- Corriger la sortie False du noeud If vers Normalize Dispatcher"
  ];

  console.log(`📄 Génération du PDF : "${title}"...`);
  const pdfBuffer = createPDF(title, lines);

  // Save local copy
  const localPath = path.join(__dirname, "test_output.pdf");
  fs.writeFileSync(localPath, pdfBuffer);
  console.log(`✅ PDF généré localement (${pdfBuffer.length} octets) : ${localPath}`);

  console.log(`📤 Envoi du document PDF sur Telegram (${DEFAULT_CHAT_ID})...`);
  const result = await sendTelegramPDF(DEFAULT_CHAT_ID, pdfBuffer, "Bilan_Phoenix_NewKet.pdf", "📄 Voici ton rapport PDF généré en direct par Phoenix !");

  if (result.ok) {
    console.log(`🚀 PDF envoyé avec succès sur Telegram ! Message ID: ${result.result.message_id}`);
  } else {
    console.error('❌ Erreur Telegram:', result);
  }
}

if (require.main === module) {
  main();
}

module.exports = { createPDF, sendTelegramPDF };
