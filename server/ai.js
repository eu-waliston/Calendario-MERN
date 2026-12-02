// Fallback opcional: usa a API da Anthropic quando o parser não reconhece o formato.
async function aiExtract(text) {
  if (!process.env.ANTHROPIC_API_KEY) return null;
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: 'claude-sonnet-5-5', max_tokens: 4000, messages: [{ role: 'user', content:
      'Extraia os eventos do plano de aula abaixo. Responda SOMENTE JSON: {"course":"","semester":"AAAA/S","events":[{"date":"AAAA-MM-DD","title":"","aulaNum":null,"category":"aula|prova|trabalho|exame|evento"}]}\n\n' + text.slice(0, 20000) }] }),
  });
  const j = await r.json();
  try { return JSON.parse((j.content?.[0]?.text || '').replace(/```json|```/g, '').trim()); } catch { return null; }
}
module.exports = { aiExtract };
