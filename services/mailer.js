/**
 * Envoi d'emails via l'API HTTP de Brevo (https://www.brevo.com — offre gratuite 300 emails/jour).
 * Variables d'environnement :
 *   BREVO_API_KEY     clé API (Brevo → SMTP & API → API Keys)
 *   MAIL_FROM_EMAIL   expéditeur VÉRIFIÉ dans Brevo (Senders & IP)
 *   MAIL_FROM_NAME    nom affiché (défaut : Luxe Parfum)
 */
const escapeHtml = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const isConfigured = () => Boolean(process.env.BREVO_API_KEY && process.env.MAIL_FROM_EMAIL);

async function sendMail({ to, toName, subject, html, text }) {
  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'api-key': process.env.BREVO_API_KEY,
      'content-type': 'application/json',
      accept: 'application/json'
    },
    body: JSON.stringify({
      sender: { email: process.env.MAIL_FROM_EMAIL, name: process.env.MAIL_FROM_NAME || 'Luxe Parfum' },
      to: [{ email: to, name: toName || to }],
      subject,
      htmlContent: html,
      textContent: text
    }),
    signal: AbortSignal.timeout(15000)
  });

  if (!response.ok) {
    throw new Error(`Brevo a répondu ${response.status}: ${(await response.text()).slice(0, 200)}`);
  }
}

/**
 * Envoie le code de réinitialisation. Ne lève jamais d'exception (l'appelant répond de toute façon
 * de façon générique) : les erreurs sont seulement journalisées.
 */
async function sendResetCodeEmail({ to, name, code }) {
  if (!isConfigured()) {
    if (process.env.NODE_ENV === 'production') {
      console.error('❌ Email non envoyé : BREVO_API_KEY / MAIL_FROM_EMAIL non configurés');
    } else {
      // Jamais en production : le code ne doit pas apparaître dans les logs
      console.log(`[DEV] Code de réinitialisation pour ${to} : ${code}`);
    }
    return false;
  }

  try {
    await sendMail({
      to,
      toName: name,
      subject: 'Votre code de réinitialisation – Luxe Parfum',
      text: `Bonjour ${name || ''},\n\nVotre code de réinitialisation est : ${code}\nIl est valable 10 minutes.\n\nSi vous n'êtes pas à l'origine de cette demande, ignorez ce message : votre mot de passe reste inchangé.`,
      html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px">
        <h2 style="color:#6d28d9;margin:0 0 16px">Luxe Parfum</h2>
        <p>Bonjour ${escapeHtml(name)},</p>
        <p>Voici votre code de réinitialisation de mot de passe :</p>
        <p style="font-size:32px;letter-spacing:8px;font-weight:bold;background:#f5f3ff;padding:16px;text-align:center;border-radius:8px">${escapeHtml(code)}</p>
        <p>Ce code est valable <strong>10 minutes</strong>.</p>
        <p style="color:#6b7280;font-size:13px">Si vous n'êtes pas à l'origine de cette demande, ignorez ce message : votre mot de passe reste inchangé.</p>
      </div>`
    });
    return true;
  } catch (err) {
    console.error('❌ Échec envoi email de réinitialisation:', err.message);
    return false;
  }
}

module.exports = { sendResetCodeEmail, isConfigured };
