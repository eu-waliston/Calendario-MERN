const pdf = require('pdf-parse/lib/pdf-parse.js');
const { aiExtract } = require('./ai');
const { ocrBuffer, fixOcr } = require('./ocr');

// O pdf-parse devolve cada coluna em uma linha ("04/08 1" / "Aula Teórica" / "Descrição"),
// então cada registro é montado juntando as linhas até a próxima data.
const START = /^(\d{2})\/(\d{2})(?:\s+(\d{1,2}|-))?(?:\s+(.*))?$/;
const TIPO = /^(Aula\s*T.{1,2}rica|Prova|Exame|-)(?:\s+|$)/i; // tolera espaço perdido/letra errada do OCR
const FERIADOS = { '01-01': 'Confraternização Universal', '04-21': 'Tiradentes', '05-01': 'Dia do Trabalho',
  '09-07': 'Independência', '10-12': 'N. Sra. Aparecida', '11-02': 'Finados', '11-15': 'Proclamação da República',
  '11-20': 'Consciência Negra', '12-25': 'Natal' };

function classify(title, tipo) {
  if (/Jornada|JAI/i.test(title)) return 'evento';
  if (/exame/i.test(tipo || '') || /^Exame\.?$/i.test(title)) return 'exame';
  if (/Corre[cç][aã]o|Revis[aã]o/i.test(title)) return 'aula';
  if (/Trabalho Avaliativo \d|Relat[óo]rio/i.test(title)) return 'trabalho';
  if (/Prova/i.test(tipo || '') || /Avalia[cç][aã]o Bimestral/i.test(title)) return 'prova';
  return 'aula';
}

function parseEvaluations(lines) {
  const out = []; let group = 0, cur = null;
  for (const l of lines) {
    if (/^Data do exame/i.test(l) || /^- Capacidade/i.test(l)) break;
    let m = l.match(/^A\s*(\d)\s*[ªa°º]?\s*avalia/i);
    if (m) { group = +m[1]; cur = null; continue; }
    m = l.match(/^\((\d+(?:[.,]\d+)?)\)\s*[–-]\s*(.*)$/);
    if (m && group) { cur = { group, weight: parseFloat(m[1].replace(',', '.')), label: m[2], grade: null }; out.push(cur); continue; }
    if (cur) cur.label += ' ' + l;
  }
  out.forEach(o => { o.label = o.label.replace(/\(\d{2}\/\d{2}\)\.?/, '').replace(/\s+/g, ' ').replace(/[.\s]+$/, '').trim(); });
  return out;
}

function warn(events) {
  const w = [];
  for (const e of events) {
    const f = FERIADOS[e.date.slice(5)], dow = new Date(e.date + 'T12:00:00').getDay();
    if (f && e.category !== 'evento') w.push(`${e.date.split('-').reverse().join('/')}: "${e.title}" cai em feriado (${f}).`);
    else if (dow === 0 || dow === 6) w.push(`${e.date.split('-').reverse().join('/')}: "${e.title}" cai em fim de semana.`);
  }
  return w;
}

// Pistas de que algo ficou de fora da leitura (útil sobretudo em OCR)
function warnGaps(events) {
  const w = []; let prev = null;
  for (const e of events) {
    if (e.aulaNum == null) continue;
    if (prev && e.aulaNum > prev.aulaNum + 1) {
      const one = prev.aulaNum + 1 === e.aulaNum - 1;
      const miss = one ? `A aula ${prev.aulaNum + 1} não foi encontrada` : `As aulas ${prev.aulaNum + 1} a ${e.aulaNum - 1} não foram encontradas`;
      w.push(`${miss} entre ${prev.date.split('-').reverse().join('/')} e ${e.date.split('-').reverse().join('/')}. Confira o arquivo.`);
    }
    prev = e;
  }
  return w;
}
function warnEval(evals) {
  const sum = {}; evals.forEach(x => { sum[x.group] = (sum[x.group] || 0) + x.weight; });
  return Object.entries(sum).filter(([, v]) => Math.abs(v - 10) > 0.01)
    .map(([g, v]) => `A ${g}ª avaliação soma ${v} pontos (não 10). Algum item pode ter ficado de fora; confira.`);
}

function parseText(text) {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  const semester = (text.match(/(\d{4})\s*\/\s*([12])/) || [])[0]?.replace(/\s/g, '');
  const year = semester ? semester.slice(0, 4) : String(new Date().getFullYear());
  const course = (text.match(/Disciplina:\s*(.+)/) || [])[1]?.trim() || 'Disciplina';
  let idx = lines.findIndex(l => /^Avalia[cç][õo]es:/i.test(l)); if (idx < 0) idx = lines.length;

  const raw = [];
  for (const line of lines.slice(0, idx)) {
    const m = line.match(START);
    if (m) raw.push({ dd: m[1], mm: m[2], aula: m[3], parts: m[4] ? [m[4]] : [] });
    else if (raw.length) raw[raw.length - 1].parts.push(line);
  }
  const events = raw.map(r => {
    let title = r.parts.join(' ').replace(/\s+/g, ' ').trim();
    const t = title.match(TIPO); const tipo = t ? t[1] : '';
    if (t) title = title.slice(t[0].length).trim();
    return { date: `${year}-${r.mm}-${r.dd}`, title, aulaNum: r.aula && r.aula !== '-' ? Number(r.aula) : null,
      category: classify(title, tipo) };
  });
  const evaluations = parseEvaluations(lines.slice(idx + 1));
  return { course, semester: semester || year, events, evaluations, warnings: [...warn(events), ...warnGaps(events), ...warnEval(evaluations)] };
}

async function parsePlano(buffer, mimetype = 'application/pdf') {
  const isPdf = mimetype === 'application/pdf';
  let text = isPdf ? (await pdf(buffer)).text : '', ocr = false, r;
  if (text.trim().length < 40) { // PDF escaneado ou foto: tenta os modos de OCR e fica com o que achar mais eventos
    const cands = (await ocrBuffer(buffer, isPdf)).map(t => ({ t: fixOcr(t), r: parseText(fixOcr(t)) }));
    ({ t: text, r } = cands.sort((a, b) => b.r.events.length - a.r.events.length)[0]); ocr = true;
  } else r = parseText(text);
  if (!r.events.length) {
    const ai = await aiExtract(text);
    if (ai?.events?.length) r = { ...r, ...ai, evaluations: r.evaluations, warnings: warn(ai.events), source: 'ia' };
  }
  return { ...r, ocr };
}
module.exports = { parsePlano, parseText };
