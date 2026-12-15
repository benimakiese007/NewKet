import nodemailer from 'nodemailer';
import dotenv from 'dotenv';
import { supabaseAdmin } from '../config/supabase.js';
import { generateInvoicePdfBuffer } from './invoice-pdf.service.js';
dotenv.config();

/**
 * NewKet Email Service
 * Uses Brevo (formerly Sendinblue) SMTP for all transactional emails.
 * Centralizes all email templates and sending logic.
 */

const transporter = nodemailer.createTransport({
    host: process.env.BREVO_SMTP_HOST || 'smtp-relay.brevo.com',
    port: parseInt(process.env.BREVO_SMTP_PORT || '587'),
    secure: false,
    auth: {
        user: process.env.BREVO_SMTP_USER,
        pass: process.env.BREVO_SMTP_KEY
    }
});

const SENDER_EMAIL = process.env.BREVO_SENDER_EMAIL || 'newketmarket@gmail.com';
const SENDER_NAME = process.env.BREVO_SENDER_NAME || 'NewKet';

async function logEmailAttempt(category, status) {
    try {
        await supabaseAdmin
            .from('email_logs')
            .insert({
                category: String(category || 'general').slice(0, 64),
                status: status === 'failed' ? 'failed' : 'sent'
            });
    } catch (err) {
        console.warn('[EmailService] Non-blocking email_logs insert skipped:', err?.message || err);
    }
}

const EmailService = {
    /**
     * Common method to send an email with custom HTML.
     */
    async sendMail({ to, subject, html, attachments, category = 'general' }) {
        try {
            const info = await transporter.sendMail({
                from: `"${SENDER_NAME}" <${SENDER_EMAIL}>`,
                to,
                subject,
                html,
                ...(Array.isArray(attachments) && attachments.length ? { attachments } : {})
            });
            console.log(`[EmailService] Email sent to ${to}: ${info.messageId}`);
            await logEmailAttempt(category, 'sent');
            return { success: true, messageId: info.messageId };
        } catch (error) {
            console.error(`[EmailService] Error sending email to ${to}:`, error);
            await logEmailAttempt(category, 'failed');
            return { success: false, error: error.message };
        }
    },

    /**
     * Template: Vendor profile has been approved
     */
    async sendVendorApproval(vendorEmail, vendorName) {
        const html = `
            <div style="font-family: sans-serif; max-width: 600px; margin: auto; padding: 20px; border: 1px solid #eee; border-radius: 20px;">
                <div style="text-align: center; margin-bottom: 20px;">
                    <h1 style="color: #000; margin: 0;">NewKet</h1>
                    <p style="color: #666; font-weight: bold; text-transform: uppercase; font-size: 12px; letter-spacing: 2px;">Marketplace</p>
                </div>
                <div style="padding: 20px; background-color: #f9f9f9; border-radius: 15px;">
                    <h2 style="color: #10b981;">Félicitations ${vendorName} ! 🎉</h2>
                    <p style="color: #333; line-height: 1.6;">Votre profil vendeur a été <b>approuvé</b> par l'administration de NewKet.</p>
                    <p style="color: #333; line-height: 1.6;">Vous pouvez désormais publier vos produits et commencer à recevoir des leads via WhatsApp dès maintenant.</p>
                    <div style="text-align: center; margin-top: 30px;">
                        <a href="${process.env.FRONTEND_URL}/vendor-dashboard" style="background-color: #000; color: #fff; padding: 12px 25px; text-decoration: none; border-radius: 10px; font-weight: bold; font-size: 14px;">Accéder à mon tableau de bord</a>
                    </div>
                </div>
                <p style="color: #999; font-size: 11px; text-align: center; margin-top: 20px;">© ${new Date().getFullYear()} NewKet EMarket. Tous droits réservés.</p>
            </div>
        `;
        return this.sendMail({ to: vendorEmail, subject: '🎉 Votre compte vendeur NewKet est prêt !', html, category: 'vendors' });
    },

    /**
     * Template: New lead (customer clicked WhatsApp button)
     * Sent to the vendor to alert them of a potential customer.
     */
    async sendLeadNotification({ vendorEmail, vendorName, productName, customerName, customerPhone }) {
        const html = `
            <div style="font-family: sans-serif; max-width: 600px; margin: auto; padding: 20px; border: 1px solid #eee; border-radius: 20px;">
                <div style="text-align: center; margin-bottom: 20px;">
                    <h1 style="color: #000; margin: 0;">NewKet</h1>
                    <p style="color: #666; font-weight: bold; text-transform: uppercase; font-size: 12px; letter-spacing: 2px;">Nouveau Prospect</p>
                </div>
                <div style="padding: 20px; background-color: #f0fdf4; border: 1px dashed #22c55e; border-radius: 15px;">
                    <h2 style="color: #166534; margin-top: 0;">Nouveau clic de vente ! 🚀</h2>
                    <p style="color: #333;">Bonjour <b>${vendorName}</b>,</p>
                    <p style="color: #333;">Un client vient de cliquer sur votre produit <b>"${productName}"</b> pour vous contacter sur WhatsApp.</p>
                    
                    <div style="background: white; padding: 15px; border-radius: 10px; margin: 15px 0;">
                        <p style="margin: 5px 0; font-size: 13px;"><b>Nom du client :</b> ${customerName || 'Visiteur'}</p>
                        <p style="margin: 5px 0; font-size: 13px;"><b>Numéro de contact :</b> ${customerPhone || 'Visible sur WhatsApp'}</p>
                    </div>

                    <p style="color: #333; font-size: 13px;">Soyez prêt à répondre sur votre application WhatsApp !</p>
                </div>
                <p style="color: #999; font-size: 11px; text-align: center; margin-top: 20px;">Si vous ne recevez plus de messages sur WhatsApp, vérifiez votre numéro dans vos paramètres.</p>
            </div>
        `;
        return this.sendMail({ to: vendorEmail, subject: '🚀 Nouveau prospect WhatsApp pour : ' + productName, html, category: 'vendors' });
    },

    /**
     * Template: Newsletter
     * Sent from the admin to multiple users
     */
    async sendNewsletter({ emails, subject, content }) {
        const html = `
            <div style="font-family: sans-serif; max-width: 600px; margin: auto; padding: 20px; border: 1px solid #eee; border-radius: 20px;">
                <div style="text-align: center; margin-bottom: 20px;">
                    <h1 style="color: #000; margin: 0;">NewKet</h1>
                    <p style="color: #666; font-weight: bold; text-transform: uppercase; font-size: 12px; letter-spacing: 2px;">News &amp; Updates</p>
                </div>
                <div style="padding: 20px; background-color: #f9f9f9; border-radius: 15px;">
                    <p style="color: #333; line-height: 1.6;">${content.replace(/\n/g, '<br>')}</p>
                </div>
                <p style="color: #999; font-size: 11px; text-align: center; margin-top: 20px;">© ${new Date().getFullYear()} NewKet EMarket. Tous droits réservés.</p>
                <p style="color: #bbb; font-size: 10px; text-align: center;">Vous recevez cet email car vous êtes inscrit sur NewKet.</p>
            </div>
        `;
        const promises = emails.map(email => this.sendMail({ to: email, subject, html, category: 'newsletter' }));
        const results = await Promise.allSettled(promises);
        
        const successCount = results.filter(r => r.status === 'fulfilled' && r.value.success).length;
        console.log(`[EmailService] Newsletter sent to ${successCount}/${emails.length} recipients.`);
        return { success: true, totalSent: successCount };
    },

    /**
     * Template: Newsletter welcome / confirmation email
     * Sent when a visitor subscribes or re-subscribes to the newsletter.
     */
    async sendNewsletterWelcome(toEmail, { source = 'footer' } = {}) {
        const html = `
            <div style="font-family: sans-serif; max-width: 600px; margin: auto; padding: 24px; border: 1px solid #eee; border-radius: 20px; background: #fff;">
                <div style="text-align: center; margin-bottom: 24px;">
                    <h1 style="color: #000; margin: 0;">NewKet</h1>
                    <p style="color: #666; font-weight: bold; text-transform: uppercase; font-size: 12px; letter-spacing: 2px;">Newsletter</p>
                </div>
                <div style="padding: 24px; background: linear-gradient(180deg, #f8f8f8 0%, #ffffff 100%); border-radius: 16px;">
                    <h2 style="color: #0f172a; margin-top: 0;">Merci pour ton inscription</h2>
                    <p style="color: #334155; line-height: 1.7;">Tu es bien inscrit à la newsletter NewKet. Tu recevras nos nouveautés, sélections exclusives et avant-premières directement dans ta boîte mail.</p>
                    <p style="color: #334155; line-height: 1.7;">Source d'inscription: <b>${source}</b></p>
                    <div style="text-align: center; margin-top: 28px;">
                        <a href="${process.env.FRONTEND_URL}" style="background-color: #000; color: #fff; padding: 12px 24px; text-decoration: none; border-radius: 10px; font-weight: bold; font-size: 14px;">Découvrir NewKet</a>
                    </div>
                </div>
                <p style="color: #999; font-size: 11px; text-align: center; margin-top: 20px;">Tu peux te désinscrire à tout moment depuis un prochain email ou depuis nos paramètres de newsletter.</p>
            </div>
        `;

        return this.sendMail({
            to: toEmail,
            subject: 'Bienvenue sur la newsletter NewKet',
            html,
            category: 'newsletter'
        });
    },

    /**
     * Template: Dispute Opened Alert
     * Sent to the admin/support when a dispute is opened.
     */
    async sendDisputeOpenedAlert({ adminEmail, orderId, customerName, reason }) {
        const html = `
            <div style="font-family: sans-serif; max-width: 600px; margin: auto; padding: 20px; border: 1px solid #eee; border-radius: 20px;">
                <div style="text-align: center; margin-bottom: 20px;">
                    <h1 style="color: #000; margin: 0;">NewKet</h1>
                    <p style="color: #dc2626; font-weight: bold; text-transform: uppercase; font-size: 12px; letter-spacing: 2px;">Alerte Litige</p>
                </div>
                <div style="padding: 20px; background-color: #fef2f2; border: 1px dashed #ef4444; border-radius: 15px;">
                    <h2 style="color: #b91c1c; margin-top: 0;">Nouveau Litige Ouvert ⚠️</h2>
                    <p style="color: #333;">L'Acheteur <b>${customerName}</b> vient d'ouvrir un litige sur la plateforme.</p>
                    
                    <div style="background: white; padding: 15px; border-radius: 10px; margin: 15px 0;">
                        <p style="margin: 5px 0; font-size: 13px;"><b>ID Commande :</b> ${orderId}</p>
                        <p style="margin: 5px 0; font-size: 13px;"><b>Catégorie/Motif :</b> ${reason}</p>
                    </div>

                    <p style="color: #333; font-size: 13px;">Veuillez vous connecter au tableau de bord administrateur pour analyser les preuves et trancher.</p>
                    <div style="text-align: center; margin-top: 30px;">
                        <a href="${process.env.FRONTEND_URL}/admin/orders" style="background-color: #ef4444; color: #fff; padding: 12px 25px; text-decoration: none; border-radius: 10px; font-weight: bold; font-size: 14px;">Gérer le Litige</a>
                    </div>
                </div>
            </div>
        `;
        return this.sendMail({ to: adminEmail, subject: `⚠️ URGENT : Nouveau Litige [Cmd: ${orderId.substring(0,8)}]`, html, category: 'disputes' });
    },

    /**
     * Template: New Vendor Pro Verification Request
     * Sent to admin(s) when a vendor submits a RCCM document for certification.
     */
    async sendVerificationRequestAlert({ adminEmail, vendorName, vendorEmail, rccmNumber }) {
        const html = `
            <div style="font-family: sans-serif; max-width: 600px; margin: auto; padding: 20px; border: 1px solid #eee; border-radius: 20px;">
                <div style="text-align: center; margin-bottom: 20px;">
                    <h1 style="color: #000; margin: 0;">NewKet</h1>
                    <p style="color: #7c3aed; font-weight: bold; text-transform: uppercase; font-size: 12px; letter-spacing: 2px;">Nouvelle Demande Pro</p>
                </div>
                <div style="padding: 20px; background-color: #f5f3ff; border: 1px dashed #7c3aed; border-radius: 15px;">
                    <h2 style="color: #5b21b6; margin-top: 0;">Demande de Badge Vendeur Pro ✅</h2>
                    <p style="color: #333;">Un vendeur vient de soumettre ses documents pour obtenir le badge <b>Boutique Officielle</b>.</p>
                    <div style="background: white; padding: 15px; border-radius: 10px; margin: 15px 0;">
                        <p style="margin: 5px 0; font-size: 13px;"><b>Nom :</b> ${vendorName}</p>
                        <p style="margin: 5px 0; font-size: 13px;"><b>Email :</b> ${vendorEmail}</p>
                        <p style="margin: 5px 0; font-size: 13px;"><b>Numéro RCCM :</b> ${rccmNumber}</p>
                    </div>
                    <p style="color: #333; font-size: 13px;">Connectez-vous au tableau de bord admin pour examiner le document et valider ou refuser la demande.</p>
                    <div style="text-align: center; margin-top: 30px;">
                        <a href="${process.env.FRONTEND_URL}/admin/user" style="background-color: #7c3aed; color: #fff; padding: 12px 25px; text-decoration: none; border-radius: 10px; font-weight: bold; font-size: 14px;">Gérer les Certifications</a>
                    </div>
                </div>
                <p style="color: #999; font-size: 11px; text-align: center; margin-top: 20px;">© ${new Date().getFullYear()} NewKet EMarket. Tous droits réservés.</p>
            </div>
        `;
        return this.sendMail({ to: adminEmail, subject: `🔖 Nouvelle demande Vendeur Pro : ${vendorName}`, html, category: 'vendors' });
    },

    /**
     * Template: Vendor Pro Badge Approved
     * Sent to the vendor when their RCCM is validated by admin.
     */
    async sendVendorProApproved({ vendorEmail, vendorName }) {
        const html = `
            <div style="font-family: sans-serif; max-width: 600px; margin: auto; padding: 20px; border: 1px solid #eee; border-radius: 20px;">
                <div style="text-align: center; margin-bottom: 20px;">
                    <h1 style="color: #000; margin: 0;">NewKet</h1>
                    <p style="color: #7c3aed; font-weight: bold; text-transform: uppercase; font-size: 12px; letter-spacing: 2px;">Boutique Officielle</p>
                </div>
                <div style="padding: 20px; background-color: #f5f3ff; border-radius: 15px;">
                    <h2 style="color: #5b21b6;">Félicitations ${vendorName} ! 🎊</h2>
                    <p style="color: #333; line-height: 1.6;">Votre demande de certification a été <b>approuvée</b> par l'équipe NewKet.</p>
                    <div style="background: linear-gradient(135deg, #7c3aed, #a855f7); padding: 20px; border-radius: 12px; text-align: center; margin: 20px 0;">
                        <p style="color: white; font-size: 28px; margin: 0;">✅</p>
                        <p style="color: white; font-weight: bold; font-size: 18px; margin: 8px 0;">Badge "Boutique Officielle"</p>
                        <p style="color: #e9d5ff; font-size: 13px; margin: 0;">Votre badge est maintenant visible sur votre boutique et vos produits</p>
                    </div>
                    <p style="color: #333; line-height: 1.6;">Les acheteurs peuvent désormais identifier votre boutique comme une entreprise officielle enregistrée. Cela renforce la confiance et peut augmenter vos ventes !</p>
                    <div style="text-align: center; margin-top: 30px;">
                        <a href="${process.env.FRONTEND_URL}/vendor-dashboard" style="background-color: #7c3aed; color: #fff; padding: 12px 25px; text-decoration: none; border-radius: 10px; font-weight: bold; font-size: 14px;">Voir ma Boutique</a>
                    </div>
                </div>
                <p style="color: #999; font-size: 11px; text-align: center; margin-top: 20px;">© ${new Date().getFullYear()} NewKet EMarket. Tous droits réservés.</p>
            </div>
        `;
        return this.sendMail({ to: vendorEmail, subject: '✅ Votre badge "Boutique Officielle" est activé !', html, category: 'vendors' });
    },

    /**
     * Template: Vendor Pro Badge Rejected
     * Sent to the vendor when their RCCM is rejected by admin, with reason.
     */
    async sendVendorProRejected({ vendorEmail, vendorName, reason }) {
        const html = `
            <div style="font-family: sans-serif; max-width: 600px; margin: auto; padding: 20px; border: 1px solid #eee; border-radius: 20px;">
                <div style="text-align: center; margin-bottom: 20px;">
                    <h1 style="color: #000; margin: 0;">NewKet</h1>
                    <p style="color: #dc2626; font-weight: bold; text-transform: uppercase; font-size: 12px; letter-spacing: 2px;">Certification Pro</p>
                </div>
                <div style="padding: 20px; background-color: #fef2f2; border: 1px dashed #ef4444; border-radius: 15px;">
                    <h2 style="color: #b91c1c; margin-top: 0;">Demande non approuvée — ${vendorName}</h2>
                    <p style="color: #333; line-height: 1.6;">Nous avons examiné votre demande de certification <b>Boutique Officielle</b>, mais nous ne pouvons pas l'approuver pour la raison suivante :</p>
                    <div style="background: white; padding: 15px; border-radius: 10px; margin: 15px 0; border-left: 4px solid #ef4444;">
                        <p style="margin: 0; font-size: 14px; color: #333; font-style: italic;">"${reason}"</p>
                    </div>
                    <p style="color: #333; font-size: 13px; line-height: 1.6;">Vous pouvez soumettre une nouvelle demande depuis votre tableau de bord en corrigeant le problème mentionné ci-dessus.</p>
                    <div style="text-align: center; margin-top: 30px;">
                        <a href="${process.env.FRONTEND_URL}/vendor-dashboard" style="background-color: #000; color: #fff; padding: 12px 25px; text-decoration: none; border-radius: 10px; font-weight: bold; font-size: 14px;">Soumettre à nouveau</a>
                    </div>
                </div>
                <p style="color: #999; font-size: 11px; text-align: center; margin-top: 20px;">Pour toute question, contactez le support NewKet.</p>
                <p style="color: #999; font-size: 11px; text-align: center;">© ${new Date().getFullYear()} NewKet EMarket. Tous droits réservés.</p>
            </div>
        `;
        return this.sendMail({ to: vendorEmail, subject: "❌ Votre demande de certification Pro n'a pas été approuvée", html, category: 'vendors' });
    },

    /**
     * Template: Admin OTP Verification
     */
    async sendAdminOTP(adminEmail, otpCode) {
        const html = `
            <div style="font-family: sans-serif; max-width: 600px; margin: auto; padding: 20px; border: 1px solid #eee; border-radius: 20px;">
                <div style="text-align: center; margin-bottom: 20px;">
                    <h1 style="color: #000; margin: 0;">NewKet</h1>
                    <p style="color: #dc2626; font-weight: bold; text-transform: uppercase; font-size: 12px; letter-spacing: 2px;">Vérification de Sécurité</p>
                </div>
                <div style="padding: 20px; background-color: #fef2f2; border: 1px dashed #ef4444; border-radius: 15px; text-align: center;">
                    <h2 style="color: #b91c1c; margin-top: 0;">Action Critique ⚠️</h2>
                    <p style="color: #333;">Vous avez demandé à effectuer une action critique sur le tableau de bord administrateur (ex: Réinitialisation des transactions).</p>
                    <p style="color: #333;">Voici votre code de vérification, valable 5 minutes :</p>
                    
                    <div style="background: white; padding: 20px; border-radius: 10px; margin: 25px 0;">
                        <h1 style="margin: 0; font-size: 32px; letter-spacing: 5px; color: #000;">${otpCode}</h1>
                    </div>

                    <p style="color: #b91c1c; font-size: 13px; font-weight: bold;">Ne partagez ce code avec personne.</p>
                </div>
            </div>
        `;
        return this.sendMail({ to: adminEmail, subject: `⚠️ Code de vérification administrateur: ${otpCode}`, html, category: 'security_otp' });
    },

    /**
     * Template: Order Invoice / Completion Email
     * Sent to the customer when the order is completed and delivered.
     */
    async sendOrderInvoice({ customerEmail, customerName, orderId, orderTotal, invoiceUrl }) {
        const orderShort = (orderId || '').substring(0, 14);
        const baseUrl = (process.env.FRONTEND_URL || 'https://newket.vercel.app').replace(/\/+$/, '');
        const pageUrl = invoiceUrl || `${baseUrl}/facture/${encodeURIComponent(orderId)}`;
        const pdfUrl = `${baseUrl}/api/payments/invoice/${encodeURIComponent(orderId)}/pdf?download=1`;
        let attachments = [];
        try {
            const pdf = await generateInvoicePdfBuffer(orderId);
            if (pdf?.buffer) {
                attachments = [{ filename: pdf.filename, content: pdf.buffer, contentType: 'application/pdf' }];
            }
        } catch (pdfErr) {
            console.warn('[EmailService] PDF attachment skipped (customer):', pdfErr?.message);
        }
        const html = `
            <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 24px; background: #ffffff;">
                <div style="text-align: center; margin-bottom: 24px;">
                    <h1 style="color: #111827; margin: 0; font-size: 26px; font-weight: 800; letter-spacing: -0.5px;">NewKet</h1>
                    <p style="color: #059669; font-weight: 700; text-transform: uppercase; font-size: 11px; letter-spacing: 2px; margin-top: 4px;">Facture &amp; Confirmation de Livraison</p>
                </div>
                <div style="padding: 24px; background-color: #f9fafb; border-radius: 20px; border: 1px solid #f3f4f6;">
                    <div style="text-align: center; margin-bottom: 16px;">
                        <span style="display: inline-block; background-color: #d1fae5; color: #065f46; font-size: 12px; font-weight: 700; padding: 6px 14px; border-radius: 9999px;">
                            COMMANDE TERMINÉE &amp; LIVRÉE 🎉
                        </span>
                    </div>
                    <h2 style="color: #111827; font-size: 18px; margin-top: 0; text-align: center;">Merci pour votre achat, ${customerName || 'Cher client'} !</h2>
                    <p style="color: #4b5563; font-size: 14px; line-height: 1.6; text-align: center; margin: 12px 0 20px 0;">
                        Votre commande <b>#${orderShort}</b> a bien été livrée et finalisée. Retrouvez ci-dessous le récapitulatif de votre facture officielle certifiée.
                    </p>

                    <div style="background: #ffffff; padding: 18px; border-radius: 14px; border: 1px solid #e5e7eb; margin: 20px 0;">
                        <div style="display: flex; justify-content: space-between; margin-bottom: 8px; font-size: 13px;">
                            <span style="color: #6b7280;">Numéro de commande :</span>
                            <span style="font-weight: 700; color: #111827;">#${orderShort}</span>
                        </div>
                        <div style="display: flex; justify-content: space-between; font-size: 14px; padding-top: 8px; border-top: 1px dashed #e5e7eb;">
                            <span style="color: #111827; font-weight: 700;">Total réglé :</span>
                            <span style="font-weight: 800; color: #059669; font-size: 16px;">${orderTotal || ''}</span>
                        </div>
                    </div>

                    <div style="text-align: center; margin-top: 28px; margin-bottom: 12px;">
                        <a href="${pageUrl}" target="_blank" style="background-color: #111827; color: #ffffff; padding: 14px 24px; text-decoration: none; border-radius: 12px; font-weight: 700; font-size: 14px; display: inline-block; margin: 4px; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);">
                            Consulter ma Facture 📄
                        </a>
                        <a href="${pdfUrl}" target="_blank" style="background-color: #059669; color: #ffffff; padding: 14px 24px; text-decoration: none; border-radius: 12px; font-weight: 700; font-size: 14px; display: inline-block; margin: 4px;">
                            Télécharger le PDF ⬇️
                        </a>
                    </div>
                    <p style="color: #9ca3af; font-size: 11px; text-align: center; margin-top: 16px; margin-bottom: 0;">
                        Votre facture PDF est également jointe à cet email et vérifiable en ligne grâce à son QR code unique.
                    </p>
                </div>
                <p style="color: #9ca3af; font-size: 11px; text-align: center; margin-top: 20px;">
                    © ${new Date().getFullYear()} NewKet EMarket. Tous droits réservés.
                </p>
            </div>
        `;
        return this.sendMail({
            to: customerEmail,
            subject: `📄 Facture officielle - Commande #${orderShort} sur NewKet`,
            html,
            attachments,
            category: 'orders_invoices'
        });
    },

    /**
     * Template: Vendor Sale Receipt / Justificatif de Vente
     * Sent strictly to the SELLER (vendor_id) of this specific order.
     * Even if a vendor makes purchases as a customer on NewKet, they will only receive
     * this message for orders where they are the SELLER.
     */
    async sendVendorSaleInvoice({ vendorEmail, vendorName, customerName, orderId, orderTotal, invoiceUrl }) {
        const orderShort = (orderId || '').substring(0, 14);
        const baseUrl = (process.env.FRONTEND_URL || 'https://newket.vercel.app').replace(/\/+$/, '');
        const pageUrl = invoiceUrl || `${baseUrl}/facture/${encodeURIComponent(orderId)}`;
        const pdfUrl = `${baseUrl}/api/payments/invoice/${encodeURIComponent(orderId)}/pdf?download=1`;
        let attachments = [];
        try {
            const pdf = await generateInvoicePdfBuffer(orderId);
            if (pdf?.buffer) {
                attachments = [{ filename: pdf.filename, content: pdf.buffer, contentType: 'application/pdf' }];
            }
        } catch (pdfErr) {
            console.warn('[EmailService] PDF attachment skipped (vendor):', pdfErr?.message);
        }
        const html = `
            <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 24px; background: #ffffff;">
                <div style="text-align: center; margin-bottom: 24px;">
                    <h1 style="color: #111827; margin: 0; font-size: 26px; font-weight: 800; letter-spacing: -0.5px;">NewKet</h1>
                    <p style="color: #7c3aed; font-weight: 700; text-transform: uppercase; font-size: 11px; letter-spacing: 2px; margin-top: 4px;">Justificatif de Vente Officiel</p>
                </div>
                <div style="padding: 24px; background-color: #faf5ff; border-radius: 20px; border: 1px solid #f3e8ff;">
                    <div style="text-align: center; margin-bottom: 16px;">
                        <span style="display: inline-block; background-color: #ede9fe; color: #5b21b6; font-size: 12px; font-weight: 700; padding: 6px 14px; border-radius: 9999px;">
                            VENTE FINALISÉE &amp; FONDS DÉBLOQUÉS 💰
                        </span>
                    </div>
                    <h2 style="color: #111827; font-size: 18px; margin-top: 0; text-align: center;">Félicitations pour votre vente, ${vendorName || 'Vendeur'} !</h2>
                    <p style="color: #4b5563; font-size: 14px; line-height: 1.6; text-align: center; margin: 12px 0 20px 0;">
                        La commande <b>#${orderShort}</b> passée par <b>${customerName || 'un client'}</b> a été livrée et validée avec succès. Vos fonds sont désormais débloqués sur votre compte.
                    </p>

                    <div style="background: #ffffff; padding: 18px; border-radius: 14px; border: 1px solid #e5e7eb; margin: 20px 0;">
                        <div style="display: flex; justify-content: space-between; margin-bottom: 8px; font-size: 13px;">
                            <span style="color: #6b7280;">Numéro de commande :</span>
                            <span style="font-weight: 700; color: #111827;">#${orderShort}</span>
                        </div>
                        <div style="display: flex; justify-content: space-between; margin-bottom: 8px; font-size: 13px;">
                            <span style="color: #6b7280;">Acheteur :</span>
                            <span style="font-weight: 600; color: #111827;">${customerName || 'Client NewKet'}</span>
                        </div>
                        <div style="display: flex; justify-content: space-between; font-size: 14px; padding-top: 8px; border-top: 1px dashed #e5e7eb;">
                            <span style="color: #111827; font-weight: 700;">Montant total de la vente :</span>
                            <span style="font-weight: 800; color: #7c3aed; font-size: 16px;">${orderTotal || ''}</span>
                        </div>
                    </div>

                    <div style="text-align: center; margin-top: 28px; margin-bottom: 12px;">
                        <a href="${pageUrl}" target="_blank" style="background-color: #5b21b6; color: #ffffff; padding: 14px 24px; text-decoration: none; border-radius: 12px; font-weight: 700; font-size: 14px; display: inline-block; margin: 4px; box-shadow: 0 4px 6px -1px rgba(91, 33, 182, 0.2);">
                            Consulter le Justificatif 📄
                        </a>
                        <a href="${pdfUrl}" target="_blank" style="background-color: #111827; color: #ffffff; padding: 14px 24px; text-decoration: none; border-radius: 12px; font-weight: 700; font-size: 14px; display: inline-block; margin: 4px;">
                            Télécharger le PDF ⬇️
                        </a>
                    </div>
                    <p style="color: #9ca3af; font-size: 11px; text-align: center; margin-top: 16px; margin-bottom: 0;">
                        Le justificatif PDF est joint à cet email et reste consultable en ligne à tout moment.
                    </p>
                </div>
                <p style="color: #9ca3af; font-size: 11px; text-align: center; margin-top: 20px;">
                    © ${new Date().getFullYear()} NewKet EMarket. Tous droits réservés.
                </p>
            </div>
        `;
        return this.sendMail({
            to: vendorEmail,
            subject: `💰 Justificatif de vente - Commande #${orderShort} sur NewKet`,
            html,
            attachments,
            category: 'orders_invoices'
        });
    }
};

export default EmailService;
