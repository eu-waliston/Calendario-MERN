const test = require('node:test'), assert = require('node:assert');
const { buildDigest, isDue, ymd } = require('./reminders');
test('resumo com um e com vários compromissos, e escapa HTML', () => {
  const one = buildDigest([{ course: 'Custos', title: 'Prova <b>1</b>', date: '2026-09-15', startTime: '08:00' }], 1);
  assert.match(one.subject, /Prova .* amanhã/); assert.match(one.text, /15\/09\/2026 às 08:00/); assert.ok(!one.html.includes('<b>1</b>'));
  assert.match(buildDigest([{ course: 'A', title: 'x', date: '2026-01-01' }, { course: 'B', title: 'y', date: '2026-01-01' }], 3).subject, /2 compromissos em 3 dias/);
});
test('envio só no horário, uma vez por dia e se ativado', () => {
  const at = h => new Date(2026, 8, 14, h), u = { remind: { enabled: true, hour: 8 } };
  assert.ok(!isDue(u, at(7))); assert.ok(isDue(u, at(9)));
  assert.ok(!isDue({ ...u, lastDigest: ymd(at(9)) }, at(9)));
  assert.ok(!isDue({ remind: { enabled: false, hour: 8 } }, at(9)));
});
