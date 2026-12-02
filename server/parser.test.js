const test = require('node:test'), assert = require('node:assert');
const { parseText } = require('./parser');
const FIX = `Disciplina: Custos “A”
Plano de Aula Resumido – 2026/2
Data
Aula
04/08 1
Aula Teórica
Apresentação da disciplina.
15/09 13
Prova
1ª Avaliação Bimestral.
26/11
Exame
Exame.
Avaliações:
A 1ª avaliação será composta por:
(2,0) – Trabalho Avaliativo (08/09).
(8,0) – 1ª Avaliação Bimestral (15/09).
Data do exame: 26 de novembro de 2026.`;
test('extrai eventos, categorias e avaliações', () => {
  const r = parseText(FIX);
  assert.deepStrictEqual(r.events.map(e => e.category), ['aula', 'prova', 'exame']);
  assert.strictEqual(r.events[1].date, '2026-09-15');
  assert.deepStrictEqual(r.evaluations.map(e => [e.weight, e.label]), [[2, 'Trabalho Avaliativo'], [8, '1ª Avaliação Bimestral']]);
});
test('avisa sobre feriado e fim de semana', () => {
  const r = parseText('Disciplina: X\n2026/2\n07/09 1\nAula Teórica\nAula\n08/08 2\nAula Teórica\nAula');
  assert.strictEqual(r.warnings.length, 2);
});
