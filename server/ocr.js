const { execFile } = require('node:child_process'), { promisify } = require('node:util');
const fs = require('node:fs/promises'), os = require('node:os'), path = require('node:path');
const run = promisify(execFile);
const LANG = process.env.OCR_LANG || 'por';

// Rasteriza o PDF (poppler) e reconhece o texto (tesseract). Imagens vão direto ao tesseract.
// Devolve um texto por modo de segmentação (4 = colunas; 11 = texto esparso). O melhor é escolhido no parser.
async function ocrBuffer(buf, isPdf, modes = ['4', '11']) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ocr-'));
  try {
    let imgs;
    if (isPdf) {
      const file = path.join(dir, 'in.pdf'); await fs.writeFile(file, buf);
      await run('pdftoppm', ['-r', '300', '-l', '10', '-png', file, path.join(dir, 'p')]); // até 10 páginas
      imgs = (await fs.readdir(dir)).filter(f => f.endsWith('.png')).sort().map(f => path.join(dir, f));
    } else { const f = path.join(dir, 'in.img'); await fs.writeFile(f, buf); imgs = [f]; }
    const outs = [];
    for (const psm of modes) {
      let out = '';
      for (const i of imgs) out += (await run('tesseract', [i, 'stdout', '-l', LANG, '--psm', psm], { maxBuffer: 10 * 1024 * 1024, timeout: 120000 })).stdout + '\n';
      outs.push(out);
    }
    return outs;
  } catch (e) {
    if (e.code === 'ENOENT') throw Object.assign(new Error('OCR indisponível: instale tesseract-ocr (com português) e poppler-utils.'), { status: 501 });
    throw Object.assign(new Error('Não foi possível fazer o OCR deste arquivo.'), { status: 422 });
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
}

// Corrige erros típicos de OCR no começo das linhas: "O4/l8" -> "04/18", barras de tabela, travessões.
const DIG = { O: '0', o: '0', l: '1', I: '1' };
function fixOcr(text) {
  return text.split('\n').map(l => l.replace(/[|]/g, ' ').trim()
    .replace(/^([0-9OolI]{2})\s*[\/\\]\s*([0-9OolI]{2})/, (_, a, b) => [a, b].map(x => x.replace(/[OolI]/g, c => DIG[c])).join('/'))
    .replace(/\s+[—−-]\s+/g, ' – ')).join('\n');
}
module.exports = { ocrBuffer, fixOcr };
