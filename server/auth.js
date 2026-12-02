const jwt = require('jsonwebtoken'), bcrypt = require('bcryptjs');
const SECRET = process.env.JWT_SECRET || (process.env.NODE_ENV === 'production' ? null : 'dev-secret-troque-em-producao');
if (!SECRET) throw new Error('Defina JWT_SECRET para rodar em produção.');
const sign = id => jwt.sign({ sub: String(id) }, SECRET, { expiresIn: '7d' });
function requireAuth(req, res, next) {
  const token = (req.headers.authorization || '').replace(/^Bearer /, '');
  try { req.user = jwt.verify(token, SECRET).sub; next(); }
  catch { res.status(401).json({ error: 'Sessão expirada. Entre novamente.' }); }
}
module.exports = { sign, requireAuth, hash: p => bcrypt.hash(p, 12), check: (p, h) => bcrypt.compare(p, h) };
