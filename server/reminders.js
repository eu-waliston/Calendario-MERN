const { esc } = require('./mail');
const br = d => d.split('-').reverse().join('/');
const when = n => (n === 0 ? 'hoje' : n === 1 ? 'amanhã' : `em ${n} dias`);
const ymd = d => d.toLocaleDateString('sv-SE');
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

// items: [{ course, title, date, startTime, location }]
function buildDigest(items, days) {
  const line = e => `${e.course}: ${e.title} — ${br(e.date)}${e.startTime ? ' às ' + e.startTime : ''}${e.location ? ' (' + e.location + ')' : ''}`;
  const subject = items.length === 1 ? `Lembrete: ${items[0].title} ${when(days)}` : `Lembrete: ${items.length} compromissos ${when(days)}`;
  const foot = 'Para parar de receber, desative os lembretes no app.';
  return { subject,
    text: `Olá! Você tem ${when(days)}:\n\n${items.map(e => '• ' + line(e)).join('\n')}\n\n${foot}`,
    html: `<p>Olá! Você tem ${when(days)}:</p><ul>${items.map(e => `<li>${esc(line(e))}</li>`).join('')}</ul><p>${foot}</p>` };
}
// Envia a partir do horário escolhido, uma vez por dia (se o servidor ficou fora do ar, recupera depois).
const isDue = (user, now) => !!user.remind?.enabled && now.getHours() >= (user.remind.hour ?? 8) && user.lastDigest !== ymd(now);
module.exports = { buildDigest, isDue, ymd, addDays };
