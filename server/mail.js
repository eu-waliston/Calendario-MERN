const nodemailer = require('nodemailer');
const tx = process.env.SMTP_URL ? nodemailer.createTransport(process.env.SMTP_URL) : null;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Sem SMTP_URL (desenvolvimento) o e-mail só é impresso no log do servidor.
async function sendMail(to, { subject, text, html }) {
  if (!tx) { console.log(`\n[e-mail NÃO enviado: SMTP_URL não configurado]\nPara: ${to}\nAssunto: ${subject}\n${text}\n`); return { dev: true }; }
  await tx.sendMail({ from: process.env.MAIL_FROM || 'Calendário do Semestre <no-reply@localhost>', to, subject, text, html });
  return { dev: false };
}
const resetEmail = link => ({ subject: 'Redefinir sua senha',
  text: `Para criar uma nova senha, abra o link (vale por 1 hora):\n${link}\n\nSe não foi você, ignore este e-mail.`,
  html: `<p>Para criar uma nova senha, <a href="${esc(link)}">clique aqui</a> (vale por 1 hora).</p><p>Se não foi você, ignore este e-mail.</p>` });
module.exports = { sendMail, resetEmail, esc };
