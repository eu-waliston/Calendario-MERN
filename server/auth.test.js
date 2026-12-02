const test = require('node:test'), assert = require('node:assert');
const { sign, requireAuth, hash, check } = require('./auth');
const run = headers => { const res = { code: 200, status(c) { this.code = c; return this; }, json() { return this; } }; const req = { headers }; let ok = false;
  requireAuth(req, res, () => { ok = true; }); return { ok, code: res.code, req }; };
test('token válido libera e identifica o aluno', () => { const r = run({ authorization: 'Bearer ' + sign('abc123') }); assert.ok(r.ok); assert.strictEqual(r.req.user, 'abc123'); });
test('sem token ou adulterado dá 401', () => {
  assert.strictEqual(run({}).code, 401);
  assert.strictEqual(run({ authorization: 'Bearer ' + sign('x').slice(0, -3) + 'abc' }).code, 401);
});
test('senha é guardada com hash', async () => { const h = await hash('segredo123'); assert.notStrictEqual(h, 'segredo123'); assert.ok(await check('segredo123', h)); assert.ok(!(await check('errada', h))); });
