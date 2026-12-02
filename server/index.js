require('dotenv').config();
const express = require('express'), cors = require('cors'), multer = require('multer'), mongoose = require('mongoose');
const helmet = require('helmet'), rateLimit = require('express-rate-limit');
const { parsePlano } = require('./parser');
const { toICS } = require('./ics');
const { sign, requireAuth, hash, check } = require('./auth');
const crypto = require('node:crypto');
const { sendMail, resetEmail } = require('./mail');
const { buildDigest, isDue, ymd, addDays } = require('./reminders');

const CATS = ['aula', 'prova', 'trabalho', 'exame', 'evento'];
const COLORS = ['#2F6DB5', '#2E8B57', '#B8741A', '#8E4A9E', '#C2455B', '#2A8C99', '#6B7A2A'];
const { ObjectId } = mongoose.Schema.Types;

const Course = mongoose.model('Course', new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', index: true }, shareToken: { type: String, unique: true, sparse: true }, name: String, semester: String, color: String, passGrade: { type: Number, default: 7 },
  evaluations: [{ group: Number, weight: Number, label: String, grade: Number }],
}));
const Event = mongoose.model('Event', new mongoose.Schema({
  course: { type: ObjectId, ref: 'Course', index: true }, date: String, title: String, aulaNum: Number,
  category: { type: String, enum: CATS, default: 'aula' }, startTime: String, endTime: String, location: String, notes: String,
}));

const bad = m => Object.assign(new Error(m), { status: 400 });
const h = fn => (req, res) => fn(req, res).catch(e => res.status(e.status || 500).json({ error: e.message }));
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

function clean(b) { // valida e só aceita campos conhecidos
  if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date) || isNaN(new Date(b.date))) throw bad('Data inválida (use AAAA-MM-DD).');
  const title = String(b.title || '').trim().slice(0, 300);
  if (!title) throw bad('O título é obrigatório.');
  const e = { date: b.date, title, category: CATS.includes(b.category) ? b.category : 'aula',
    aulaNum: Number.isInteger(b.aulaNum) ? b.aulaNum : undefined,
    location: String(b.location || '').slice(0, 200), notes: String(b.notes || '').slice(0, 1000) };
  for (const k of ['startTime', 'endTime']) {
    if (b[k] && !TIME.test(b[k])) throw bad('Hora inválida (use HH:MM).');
    e[k] = b[k] || '';
  }
  return e;
}

const app = express();
app.set('trust proxy', 1);
app.use(helmet(), cors(), express.json({ limit: '1mb' }));
app.use('/api', rateLimit({ windowMs: 60_000, limit: 120 }));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_r, f, cb) => cb(null, /^(application\/pdf|image\/(png|jpe?g|webp))$/.test(f.mimetype)) });

const User = mongoose.model('User', new mongoose.Schema({ name: String, email: { type: String, unique: true, required: true }, password: String, resetHash: String, resetExp: Date, lastDigest: String,
  remind: { enabled: { type: Boolean, default: false }, daysBefore: { type: Number, default: 1 }, hour: { type: Number, default: 8 } } }));
const authLimit = rateLimit({ windowMs: 15 * 60_000, limit: 20 });
const norm = e => String(e || '').trim().toLowerCase();

app.post('/api/auth/register', authLimit, h(async (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 100), email = norm(req.body.email), pw = String(req.body.password || '');
  if (!name || !/^\S+@\S+\.\S+$/.test(email)) throw bad('Informe nome e e-mail válidos.');
  if (pw.length < 8) throw bad('A senha precisa ter ao menos 8 caracteres.');
  if (await User.exists({ email })) throw bad('Este e-mail já está cadastrado.');
  const first = (await User.countDocuments()) === 0;
  const u = await User.create({ name, email, password: await hash(pw) });
  if (first) await Course.updateMany({ user: { $exists: false } }, { user: u._id }); // adota dados da versão sem login
  res.status(201).json({ token: sign(u._id), user: { name, email } });
}));
app.post('/api/auth/login', authLimit, h(async (req, res) => {
  const u = await User.findOne({ email: norm(req.body.email) });
  if (!u || !(await check(String(req.body.password || ''), u.password))) throw Object.assign(new Error('E-mail ou senha incorretos.'), { status: 401 });
  res.json({ token: sign(u._id), user: { name: u.name, email: u.email } });
}));
app.use('/api', requireAuth); // tudo abaixo exige login

async function ownEvent(req) { // o evento só é acessível se a disciplina for do aluno logado
  const ev = mongoose.isValidObjectId(req.params.id) && await Event.findById(req.params.id);
  if (!ev || !(await Course.exists({ _id: ev.course, user: req.user }))) throw Object.assign(new Error('Evento não encontrado.'), { status: 404 });
  return ev;
}

const sha = x => crypto.createHash('sha256').update(String(x)).digest('hex');
const APP_URL = process.env.APP_URL || 'http://localhost:5173';
const gone = m => Object.assign(new Error(m), { status: 404 });

// ---- Recuperação de senha (resposta sempre igual: não revela se o e-mail existe)
app.post('/api/auth/forgot', authLimit, h(async (req, res) => {
  const u = await User.findOne({ email: norm(req.body.email) });
  if (u) {
    const raw = crypto.randomBytes(32).toString('base64url');
    u.resetHash = sha(raw); u.resetExp = new Date(Date.now() + 3600_000); await u.save();
    sendMail(u.email, resetEmail(`${APP_URL}/redefinir?token=${raw}`)).catch(e => console.error('e-mail:', e.message));
  }
  res.json({ ok: true });
}));
app.post('/api/auth/reset', authLimit, h(async (req, res) => {
  const pw = String(req.body.password || '');
  if (pw.length < 8) throw bad('A senha precisa ter ao menos 8 caracteres.');
  const u = await User.findOne({ resetHash: sha(req.body.token || ''), resetExp: { $gt: new Date() } });
  if (!u) throw bad('Link inválido ou expirado. Peça um novo.');
  u.password = await hash(pw); u.resetHash = undefined; u.resetExp = undefined; await u.save();
  res.json({ ok: true });
}));

// ---- Calendário compartilhado: leitura pública por link; sem observações e sem notas
const publicLimit = rateLimit({ windowMs: 60_000, limit: 60 });
const byToken = t => (/^[\w-]{20,64}$/.test(t) ? Course.findOne({ shareToken: t }) : null);
const pubEvents = c => Event.find({ course: c._id }).sort({ date: 1, startTime: 1 }).select('-notes');
app.get('/api/public/:token', publicLimit, h(async (req, res) => {
  const c = await byToken(req.params.token); if (!c) throw gone('Link inválido ou desativado.');
  res.json({ course: { name: c.name, semester: c.semester, color: c.color }, events: await pubEvents(c) });
}));
app.get('/api/public/:token/ics', publicLimit, h(async (req, res) => {
  const c = await byToken(req.params.token); if (!c) throw gone('Link inválido ou desativado.');
  res.type('text/calendar; charset=utf-8').set('Content-Disposition', 'attachment; filename="calendario.ics"').send(toICS(await pubEvents(c), [c]));
}));
app.post('/api/public/:token/copy', publicLimit, requireAuth, h(async (req, res) => {
  const c = await byToken(req.params.token); if (!c) throw gone('Link inválido ou desativado.');
  if (String(c.user) === req.user) throw bad('Este calendário já é seu.');
  if (await Course.exists({ user: req.user, name: c.name, semester: c.semester })) throw bad('Você já tem esta disciplina neste semestre.');
  const nc = await Course.create({ user: req.user, name: c.name, semester: c.semester, passGrade: c.passGrade,
    color: COLORS[(await Course.countDocuments({ user: req.user })) % COLORS.length],
    evaluations: c.evaluations.map(x => ({ group: x.group, weight: x.weight, label: x.label, grade: null })) });
  await Event.insertMany((await pubEvents(c)).map(e => ({ course: nc._id, date: e.date, title: e.title, aulaNum: e.aulaNum,
    category: e.category, startTime: e.startTime, endTime: e.endTime, location: e.location })));
  res.status(201).json(nc);
}));
app.post('/api/courses/:id/share', h(async (req, res) => {
  const c = await Course.findOne({ _id: req.params.id, user: req.user }); if (!c) throw gone('Disciplina não encontrada.');
  if (req.body.enabled === false) c.shareToken = undefined;
  else if (req.body.regenerate || !c.shareToken) c.shareToken = crypto.randomBytes(24).toString('base64url');
  await c.save(); res.json(c);
}));

// ---- Lembretes por e-mail (opt-in): provas, trabalhos e exame, um e-mail por dia
app.get('/api/me/reminders', h(async (req, res) => {
  const u = await User.findById(req.user);
  res.json({ enabled: !!u.remind?.enabled, daysBefore: u.remind?.daysBefore ?? 1, hour: u.remind?.hour ?? 8, email: u.email });
}));
app.put('/api/me/reminders', h(async (req, res) => {
  const d = Number(req.body.daysBefore), hr = Number(req.body.hour);
  if (![0, 1, 2, 3, 7].includes(d) || !Number.isInteger(hr) || hr < 0 || hr > 23) throw bad('Configuração inválida.');
  await User.updateOne({ _id: req.user }, { remind: { enabled: !!req.body.enabled, daysBefore: d, hour: hr } });
  res.json({ ok: true });
}));
app.post('/api/me/reminders/test', rateLimit({ windowMs: 3600_000, limit: 5 }), h(async (req, res) => {
  const u = await User.findById(req.user);
  const r = await sendMail(u.email, { subject: 'Teste de lembrete', text: 'Se você recebeu isto, os lembretes estão funcionando.', html: '<p>Se você recebeu isto, os lembretes estão funcionando.</p>' });
  res.json({ dev: r.dev });
}));

async function runReminders() {
  const now = new Date(), today = ymd(now);
  for (const u of await User.find({ 'remind.enabled': true, lastDigest: { $ne: today } })) {
    if (!isDue(u, now)) continue;
    const claimed = await User.findOneAndUpdate({ _id: u._id, lastDigest: { $ne: today } }, { lastDigest: today }); // evita envio duplicado
    if (!claimed) continue;
    try {
      const days = u.remind.daysBefore, courses = await Course.find({ user: u._id }), name = new Map(courses.map(c => [String(c._id), c.name]));
      const evs = await Event.find({ course: { $in: courses.map(c => c._id) }, date: ymd(addDays(now, days)),
        category: { $in: ['prova', 'trabalho', 'exame'] } }).sort({ startTime: 1 });
      if (evs.length) await sendMail(u.email, buildDigest(evs.map(e => ({ course: name.get(String(e.course)), title: e.title,
        date: e.date, startTime: e.startTime, location: e.location })), days));
    } catch (e) { console.error('lembrete falhou:', e.message); await User.updateOne({ _id: u._id }, { lastDigest: claimed.lastDigest || '' }); }
  }
}
const startReminders = () => { const run = () => runReminders().catch(e => console.error(e)); run(); setInterval(run, 10 * 60_000); };

// Lê o PDF → pré-visualização (não salva). Compara com o que já existe para mostrar o que mudou.
async function importOne(req, f) {
  const r = await parsePlano(f.buffer, f.mimetype);
  if (!r.events.length) throw new Error('Nenhuma data encontrada.');
  const ex = await Course.findOne({ user: req.user, name: r.course, semester: r.semester });
  if (ex) {
    const k = e => e.date + '|' + e.title;
    const o = new Set((await Event.find({ course: ex._id })).map(k)), n = new Set(r.events.map(k));
    r.diff = { exists: true, added: [...n].filter(x => !o.has(x)).length, removed: [...o].filter(x => !n.has(x)).length };
  }
  return r;
}
// Vários arquivos de uma vez: cada um vira uma pré-visualização; falhas não derrubam os demais.
app.post('/api/import', upload.array('files', 10), h(async (req, res) => {
  if (!req.files?.length) throw bad('Envie PDFs ou imagens (PNG, JPG).');
  const results = [];
  for (const f of req.files) {
    try { results.push({ filename: f.originalname, ...(await importOne(req, f)) }); }
    catch (e) { results.push({ filename: f.originalname, error: e.message }); }
  }
  res.json({ results });
}));

app.post('/api/events/bulk', h(async (req, res) => {
  const { course: c = {}, events = [] } = req.body;
  if (!c.name || !events.length) throw bad('Dados incompletos.');
  const evs = events.map(clean);
  let course = await Course.findOne({ user: req.user, name: c.name, semester: c.semester });
  if (!course) course = new Course({ user: req.user, name: c.name, semester: c.semester, color: COLORS[(await Course.countDocuments({ user: req.user })) % COLORS.length] });
  const old = new Map(course.evaluations.map(x => [x.label, x.grade])); // preserva notas já lançadas
  course.evaluations = (c.evaluations || []).map(x => ({ group: x.group, weight: x.weight, label: x.label, grade: old.get(x.label) ?? null }));
  await course.save();
  await Event.deleteMany({ course: course._id });
  await Event.insertMany(evs.map(e => ({ ...e, course: course._id })));
  res.json(course);
}));

app.get('/api/courses', h(async (req, res) => res.json(await Course.find({ user: req.user }).sort({ _id: 1 }))));
app.put('/api/courses/:id', h(async (req, res) => {
  const { name, color, passGrade, evaluations } = req.body, u = {};
  if (name) u.name = String(name).slice(0, 120);
  if (/^#[0-9a-f]{6}$/i.test(color)) u.color = color;
  if (Number.isFinite(passGrade)) u.passGrade = passGrade;
  if (Array.isArray(evaluations)) u.evaluations = evaluations.map(x => ({ group: x.group, weight: x.weight, label: x.label,
    grade: x.grade === null || x.grade === '' ? null : Math.min(10, Math.max(0, Number(x.grade))) }));
  res.json(await Course.findOneAndUpdate({ _id: req.params.id, user: req.user }, u, { new: true }));
}));
app.delete('/api/courses/:id', h(async (req, res) => {
  const c = await Course.findOneAndDelete({ _id: req.params.id, user: req.user }); if (c) await Event.deleteMany({ course: c._id }); res.sendStatus(204);
}));

app.get('/api/events', h(async (req, res) => res.json(await Event.find({ course: { $in: await Course.find({ user: req.user }).distinct('_id') } }).sort({ date: 1, startTime: 1 }))));
app.post('/api/events', h(async (req, res) => {
  if (!(await Course.exists({ _id: req.body.course, user: req.user }))) throw bad('Escolha uma disciplina.');
  res.status(201).json(await Event.create({ ...clean(req.body), course: req.body.course }));
}));
app.put('/api/events/:id', h(async (req, res) => { await ownEvent(req); res.json(await Event.findByIdAndUpdate(req.params.id, clean(req.body), { new: true })); }));
app.delete('/api/events/:id', h(async (req, res) => { await ownEvent(req); await Event.findByIdAndDelete(req.params.id); res.sendStatus(204); }));

app.get('/api/export.ics', h(async (req, res) => {
  const ids = String(req.query.courses || '').split(',').filter(mongoose.isValidObjectId);
  const q = ids.length ? { _id: { $in: ids } } : {};
  const courses = await Course.find({ ...q, user: req.user });
  const events = await Event.find({ course: { $in: courses.map(c => c._id) } }).sort({ date: 1 });
  res.type('text/calendar; charset=utf-8').set('Content-Disposition', 'attachment; filename="calendario.ics"').send(toICS(events, courses));
}));

mongoose.connect(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/calendario')
  .then(() => { startReminders(); app.listen(process.env.PORT || 5000, () => console.log('API na porta', process.env.PORT || 5000)); })
  .catch(err => { console.error(err); process.exit(1); });
