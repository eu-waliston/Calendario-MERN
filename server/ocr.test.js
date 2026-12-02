const test = require('node:test'), assert = require('node:assert');
const { fixOcr } = require('./ocr'), { parseText } = require('./parser');
test('corrige datas com erros típicos de OCR e lê as linhas em uma só', () => {
  const r = parseText(fixOcr(`Plano de Aula Resumido – 2026/2
Disciplina: Custos “A”
| O4/08 | 1 | Aula Teórica | Apresentação da disciplina. |
l1/08 3 Aula Teórica Unidade 1 – Introdução ao estudo dos elementos de custos.
15/09 13 Prova 1ª Avaliação Bimestral.`));
  assert.deepStrictEqual(r.events.map(e => e.date), ['2026-08-04', '2026-08-11', '2026-09-15']);
  assert.deepStrictEqual(r.events.map(e => e.category), ['aula', 'aula', 'prova']);
});
