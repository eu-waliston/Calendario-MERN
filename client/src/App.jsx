import { useEffect, useMemo, useRef, useState } from 'react';
import FullCalendar from '@fullcalendar/react';
import dayGrid from '@fullcalendar/daygrid';
import timeGrid from '@fullcalendar/timegrid';
import list from '@fullcalendar/list';
import interaction from '@fullcalendar/interaction';

const CATS = { aula: 'Aula', prova: 'Prova', trabalho: 'Trabalho / entrega', exame: 'Exame', evento: 'Evento' };
const json = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const today = () => new Date().toLocaleDateString('sv-SE');
const plus = (d, n) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return x.toLocaleDateString('sv-SE'); };
const br = d => d.split('-').reverse().join('/');
let token = localStorage.getItem('token');
async function api(url, opt = {}) {
  let r;
  try { r = await fetch(url, { ...opt, headers: { ...opt.headers, ...(token && { Authorization: 'Bearer ' + token }) } }); }
  catch { throw new Error('Sem conexão com o servidor. Esta ação precisa de internet.'); }
  if (r.status === 401 && token) window.dispatchEvent(new Event('auth-expired'));
  if (r.status === 204) return null;
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Erro no servidor.');
  return d;
}

function Calc({ course, onClose, onSaved }) {
  const [ev, setEv] = useState(course.evaluations.map(x => ({ ...x })));
  const [pass, setPass] = useState(course.passGrade ?? 7);
  const has = x => x.grade !== null && x.grade !== '' && x.grade !== undefined;
  const G = new Set(ev.map(x => x.group)).size || 1;
  const earned = ev.filter(has).reduce((s, x) => s + Number(x.grade) * x.weight / 10, 0);
  const pend = ev.filter(x => !has(x)).reduce((s, x) => s + x.weight, 0);
  const need = pend ? (pass * G - earned) / (pend / 10) : null;
  const set = (i, v) => setEv(ev.map((x, j) => (j === i ? { ...x, grade: v } : x)));
  async function save() { await api(`/api/courses/${course._id}`, json('PUT', { passGrade: Number(pass), evaluations: ev })); onSaved(); }
  return (
    <div className="modal" role="dialog" aria-label="Notas">
      <div className="card">
        <h2>Notas · {course.name}</h2>
        {!ev.length && <p>Este plano não trazia a composição das notas.</p>}
        {ev.map((x, i) => (
          <label className="row" key={i}>
            <span>{x.group}ª aval. · {x.label} <small>(peso {x.weight})</small></span>
            <input type="number" min="0" max="10" step="0.1" value={x.grade ?? ''} onChange={e => set(i, e.target.value)} />
          </label>
        ))}
        <label className="row"><span>Média para passar</span>
          <input type="number" min="0" max="10" step="0.5" value={pass} onChange={e => setPass(e.target.value)} /></label>
        <p className="result">
          {need === null ? `Todas as notas lançadas. Média final: ${(earned / G).toFixed(2)}.`
            : need <= 0 ? 'Meta já garantida com as notas lançadas.'
            : need > 10 ? `Seriam necessários ${need.toFixed(1)} nos itens pendentes (acima de 10).`
            : `Média necessária nos itens pendentes: ${need.toFixed(1)}.`}
        </p>
        <small>Cálculo: média simples das avaliações, cada uma com nota de 0 a 10. Confira a regra da sua disciplina.</small>
        <div className="actions"><button onClick={save}>Salvar notas</button><button className="ghost" onClick={onClose}>Fechar</button></div>
      </div>
    </div>
  );
}

function Calendar({ user, onLogout }) {
  const [courses, setCourses] = useState([]), [events, setEvents] = useState([]), [previews, setPreviews] = useState([]), [cur, setCur] = useState(0);
  const preview = previews[cur] || null;
  const setPreview = p => setPreviews(p ? previews.map((x, i) => (i === cur ? p : x)) : []);
  const [hidden, setHidden] = useState(new Set()), [cats, setCats] = useState(new Set(Object.keys(CATS)));
  const [form, setForm] = useState(null), [calc, setCalc] = useState(null), [busy, setBusy] = useState(false), [msg, setMsg] = useState(null);
  const dlg = useRef();
  const [share, setShare] = useState(null), [rem, setRem] = useState(false);

  const fail = x => setMsg({ err: x.message });
  const load = async () => { try { const [c, e] = await Promise.all([api('/api/courses'), api('/api/events')]); setCourses(c); setEvents(e); } catch (x) { fail(x); } };
  useEffect(() => {
    (async () => {
      const t = sessionStorage.getItem('pendingCopy'); // veio de um link compartilhado antes de entrar
      if (t) { sessionStorage.removeItem('pendingCopy'); try { await api(`/api/public/${t}/copy`, json('POST', {})); setMsg({ ok: 'Calendário adicionado à sua conta.' }); } catch (x) { fail(x); } }
      await load();
    })();
  }, []);
  useEffect(() => { const d = dlg.current; if (form && !d.open) d.showModal(); else if (!form && d.open) d.close(); }, [form]);
  const toggle = (s, set, k) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); set(n); };

  async function onFile(ev) {
    const files = [...ev.target.files]; ev.target.value = ''; if (!files.length) return;
    setBusy(true); setMsg(null);
    try {
      const fd = new FormData(); files.forEach(f => fd.append('files', f));
      const { results } = await api('/api/import', { method: 'POST', body: fd });
      const ok = results.filter(r => !r.error), failed = results.filter(r => r.error);
      if (failed.length) setMsg({ err: 'Não foi possível ler: ' + failed.map(b => `${b.filename} (${b.error})`).join('; ') });
      if (ok.length) { setPreviews(ok); setCur(0); }
    } catch (x) { fail(x); } finally { setBusy(false); }
  }
  async function confirmar() {
    const ex = previews.filter(p => p.diff?.exists);
    if (ex.length && !window.confirm(`Já existem: ${ex.map(p => `${p.course} ${p.semester}`).join(', ')}. Substituir os eventos dessas disciplinas? Eventos editados à mão serão perdidos.`)) return;
    setBusy(true);
    try {
      for (const p of previews) await api('/api/events/bulk', json('POST', { course: { name: p.course, semester: p.semester, evaluations: p.evaluations }, events: p.events }));
      setMsg({ ok: previews.length > 1 ? `${previews.length} disciplinas salvas.` : 'Calendário salvo.' }); setPreviews([]); await load();
    } catch (x) { fail(x); } finally { setBusy(false); }
  }

  const pc = courses.find(c => c.name === preview?.course && c.semester === preview?.semester)?.color || '#1F4E79';
  const shown = useMemo(() => (preview ? preview.events.map((e, i) => ({ ...e, _id: 'p' + i, _color: pc }))
    : events.filter(e => !hidden.has(e.course))).filter(e => cats.has(e.category)), [preview, events, hidden, cats, pc]);
  const colorOf = e => e._color || courses.find(c => c._id === e.course)?.color || '#5B7C99';
  const fc = shown.map(e => ({ id: e._id, title: (e.aulaNum ? `Aula ${e.aulaNum} · ` : '') + e.title, allDay: !e.startTime,
    start: e.startTime ? `${e.date}T${e.startTime}` : e.date, end: e.endTime ? `${e.date}T${e.endTime}` : undefined,
    backgroundColor: colorOf(e), borderColor: colorOf(e), classNames: ['cat-' + e.category] }));

  const t = today(), left = shown.filter(e => e.date >= t);
  const next = left.filter(e => e.date <= plus(t, 7)).sort((a, b) => a.date.localeCompare(b.date));
  const nAulas = left.filter(e => e.category === 'aula').length, nAval = left.filter(e => ['prova', 'trabalho', 'exame'].includes(e.category)).length;
  const ids = courses.filter(c => !hidden.has(c._id)).map(c => c._id).join(',');

  const openEv = id => { const e = shown.find(x => x._id === id); if (e) setForm({ ...e }); };
  function newEv(date) {
    if (preview) return;
    const c = courses.find(x => !hidden.has(x._id)) || courses[0];
    if (!c) return setMsg({ err: 'Importe um plano de aula antes de criar eventos.' });
    setForm({ date, title: '', category: 'aula', course: c._id });
  }
  async function saveForm() {
    try {
      if (preview) {
        const { _id, _color, ...rest } = form, evs = [...preview.events]; evs[+_id.slice(1)] = rest;
        setPreview({ ...preview, events: evs });
      } else { await api(form._id ? `/api/events/${form._id}` : '/api/events', json(form._id ? 'PUT' : 'POST', form)); await load(); }
      setForm(null);
    } catch (x) { fail(x); }
  }
  async function delForm() {
    try {
      if (preview) setPreview({ ...preview, events: preview.events.filter((_, i) => 'p' + i !== form._id) });
      else { await api(`/api/events/${form._id}`, { method: 'DELETE' }); await load(); }
      setForm(null);
    } catch (x) { fail(x); }
  }
  async function delCourse(c) {
    if (!window.confirm(`Excluir "${c.name}" e todos os seus eventos?`)) return;
    try { await api(`/api/courses/${c._id}`, { method: 'DELETE' }); await load(); } catch (x) { fail(x); }
  }
  const F = (k, v) => setForm({ ...form, [k]: v });
  async function downloadIcs() {
    try {
      const r = await fetch(`/api/export.ics?courses=${ids}`, { headers: { Authorization: 'Bearer ' + token } });
      if (!r.ok) throw new Error('Falha ao exportar.');
      const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = 'calendario.ics'; a.click(); URL.revokeObjectURL(a.href);
    } catch (x) { fail(x); }
  }

  return (
    <main>
      <nav className="top"><span>{user.name}</span><button className="ghost sm" onClick={() => setRem(true)}>Lembretes</button><button className="ghost sm" onClick={onLogout}>Sair</button></nav>
      <header>
        <div>
          <h1>{preview ? preview.course : 'Calendário do semestre'}</h1>
          <p>{preview ? `Semestre ${preview.semester} · ${preview.events.length} datas${preview.source === 'ia' ? ' (lidas com IA)' : ''}. Clique em um evento para corrigir antes de salvar.`
            : 'Envie o plano de aula em PDF e as datas entram no calendário.'}</p>
        </div>
        <div className="actions">
          {preview ? (<><button onClick={confirmar} disabled={busy}>{previews.length > 1 ? 'Salvar tudo' : 'Salvar no calendário'}</button>
            <button className="ghost" onClick={() => setPreview(null)}>Descartar</button></>) : (<>
            <label className="btn">{busy ? 'Lendo arquivo (OCR pode demorar)…' : 'Enviar plano de aula (PDF ou foto)'}<input type="file" accept="application/pdf,image/png,image/jpeg,image/webp" multiple onChange={onFile} hidden /></label>
            {ids && <button className="ghost" onClick={downloadIcs}>Exportar .ics</button>}</>)}
        </div>
      </header>

      {msg && <p className={'msg ' + (msg.err ? 'err' : '')} role="status">{msg.err || msg.ok}</p>}
      {previews.length > 1 && <div className="chips" role="group" aria-label="Arquivos importados">{previews.map((p, i) =>
        <button key={i} className="chip tab" aria-pressed={i === cur} onClick={() => setCur(i)}>{p.course} {p.semester}</button>)}</div>}
      {preview?.diff && <p className="msg">Já existe este plano salvo: {preview.diff.added} datas novas e {preview.diff.removed} removidas em relação à versão salva.</p>}
      {preview?.warnings?.length > 0 && <ul className="msg warn">{preview.warnings.map(w => <li key={w}>{w}</li>)}</ul>}

      {preview?.ocr && <p className="msg warn">Arquivo lido por OCR (texto reconhecido de imagem). Confira todas as datas antes de salvar.</p>}
      <div className="layout">
        <aside>
          {!preview && <section><h2>Disciplinas</h2>
            {!courses.length && <p className="muted">Nenhuma ainda.</p>}
            {courses.map(c => (
              <div className="course" key={c._id}>
                <input type="checkbox" checked={!hidden.has(c._id)} onChange={() => toggle(hidden, setHidden, c._id)} aria-label={`Mostrar ${c.name}`} />
                <input type="color" value={c.color} aria-label="Cor" onChange={e => api(`/api/courses/${c._id}`, json('PUT', { color: e.target.value })).then(load).catch(fail)} />
                <span title={c.semester}>{c.name} <small>{c.semester}</small></span>
                <button className="ghost sm" onClick={() => setCalc(c)}>Notas</button>
                <button className="ghost sm" onClick={() => setShare(c)}>{c.shareToken ? 'Compartilhado' : 'Compartilhar'}</button>
                <button className="ghost sm" onClick={() => delCourse(c)} aria-label={`Excluir ${c.name}`}>×</button>
              </div>))}
          </section>}
          <section><h2>Tipos</h2>
            <div className="chips">{Object.entries(CATS).map(([k, v]) => (
              <button key={k} className={'chip cat-' + k} aria-pressed={cats.has(k)} onClick={() => toggle(cats, setCats, k)}>{v}</button>))}</div>
          </section>
          <section><h2>Próximos 7 dias</h2>
            {next.length ? <ul className="next">{next.map(e => <li key={e._id}><b>{br(e.date)}</b> {e.title}</li>)}</ul> : <p className="muted">Nada marcado.</p>}
            <p className="muted">Faltam {nAulas} aulas e {nAval} avaliações/entregas.</p>
          </section>
        </aside>

        <FullCalendar key={preview ? 'p' + cur + preview.course : 's'} plugins={[dayGrid, timeGrid, list, interaction]}
          initialView="dayGridMonth" initialDate={preview ? preview.events[0]?.date : undefined} locale="pt-br" height="auto"
          headerToolbar={{ left: 'prev,next today', center: 'title', right: 'dayGridMonth,timeGridWeek,listMonth' }}
          buttonText={{ today: 'hoje', dayGridMonth: 'mês', timeGridWeek: 'semana', listMonth: 'lista' }}
          events={fc} eventClick={i => openEv(i.event.id)} dateClick={i => newEv(i.dateStr.slice(0, 10))} />
      </div>

      <dialog ref={dlg} onClose={() => setForm(null)}>
        {form && (<div className="card">
          <h2>{form._id ? 'Editar evento' : 'Novo evento'}</h2>
          <label>Título<input value={form.title} onChange={e => F('title', e.target.value)} /></label>
          <div className="two">
            <label>Data<input type="date" value={form.date} onChange={e => F('date', e.target.value)} /></label>
            <label>Tipo<select value={form.category} onChange={e => F('category', e.target.value)}>
              {Object.entries(CATS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          </div>
          <div className="two">
            <label>Início<input type="time" value={form.startTime || ''} onChange={e => F('startTime', e.target.value)} /></label>
            <label>Fim<input type="time" value={form.endTime || ''} onChange={e => F('endTime', e.target.value)} /></label>
          </div>
          <label>Local ou link<input value={form.location || ''} onChange={e => F('location', e.target.value)} /></label>
          <label>Observações<textarea rows="2" value={form.notes || ''} onChange={e => F('notes', e.target.value)} /></label>
          {!preview && !form._id && <label>Disciplina<select value={form.course} onChange={e => F('course', e.target.value)}>
            {courses.map(c => <option key={c._id} value={c._id}>{c.name} {c.semester}</option>)}</select></label>}
          <div className="actions">
            <button onClick={saveForm}>Salvar</button>
            <button className="ghost" onClick={() => setForm(null)}>Cancelar</button>
            {(form._id) && <button className="danger" onClick={delForm}>Excluir</button>}
          </div>
        </div>)}
      </dialog>
      {share && <Share course={share} onClose={() => setShare(null)} onChanged={load} />}
      {rem && <Reminders onClose={() => setRem(false)} />}
      {calc && <Calc course={calc} onClose={() => setCalc(null)} onSaved={() => { setCalc(null); load(); }} />}
    </main>
  );
}

function Auth({ onAuth }) {
  const [mode, setMode] = useState('login'), [f, setF] = useState({ name: '', email: '', password: '' });
  const [err, setErr] = useState(''), [info, setInfo] = useState(''), [busy, setBusy] = useState(false);
  const reg = mode === 'register', forgot = mode === 'forgot';
  async function submit(e) {
    e.preventDefault(); setBusy(true); setErr(''); setInfo('');
    try {
      if (forgot) { await api('/api/auth/forgot', json('POST', { email: f.email })); setInfo('Se este e-mail estiver cadastrado, enviamos um link para criar uma nova senha. Ele vale por 1 hora.'); }
      else onAuth(await api(`/api/auth/${reg ? 'register' : 'login'}`, json('POST', f)));
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  }
  const set = k => e => setF({ ...f, [k]: e.target.value });
  const go = m => { setMode(m); setErr(''); setInfo(''); };
  return (
    <main className="auth">
      <form className="card" onSubmit={submit}>
        <h1>{reg ? 'Criar conta' : forgot ? 'Recuperar senha' : 'Entrar'}</h1>
        {sessionStorage.getItem('pendingCopy') && <p className="msg">Entre ou crie uma conta para adicionar o calendário compartilhado.</p>}
        {reg && <label>Nome<input value={f.name} onChange={set('name')} autoComplete="name" required /></label>}
        <label>E-mail<input type="email" value={f.email} onChange={set('email')} autoComplete="email" required /></label>
        {!forgot && <label>Senha{reg && <small> (mínimo 8 caracteres)</small>}<input type="password" value={f.password} onChange={set('password')}
          autoComplete={reg ? 'new-password' : 'current-password'} minLength={reg ? 8 : undefined} required /></label>}
        {err && <p className="msg err" role="alert">{err}</p>}
        {info && <p className="msg" role="status">{info}</p>}
        <div className="actions">
          <button disabled={busy}>{reg ? 'Criar conta' : forgot ? 'Enviar link' : 'Entrar'}</button>
          <button type="button" className="ghost" onClick={() => go(reg || forgot ? 'login' : 'register')}>{reg || forgot ? 'Voltar ao login' : 'Criar conta'}</button>
          {mode === 'login' && <button type="button" className="ghost" onClick={() => go('forgot')}>Esqueci a senha</button>}
        </div>
      </form>
    </main>
  );
}

function App() {
  const [user, setUser] = useState(() => { try { return JSON.parse(localStorage.getItem('user')); } catch { return null; } });
  const logout = () => { clearCache(); localStorage.removeItem('token'); localStorage.removeItem('user'); token = null; setUser(null); };
  useEffect(() => { window.addEventListener('auth-expired', logout); return () => window.removeEventListener('auth-expired', logout); }, []);
  const onAuth = d => { clearCache(); localStorage.setItem('token', d.token); localStorage.setItem('user', JSON.stringify(d.user)); token = d.token; setUser(d.user); };
  return user && token ? <Calendar user={user} onLogout={logout} /> : <Auth onAuth={onAuth} />;
}

function clearCache() { navigator.serviceWorker?.controller?.postMessage('clear-api'); } // dados offline são por conta

function Reset() {
  const t = new URLSearchParams(location.search).get('token') || '';
  const [pw, setPw] = useState(''), [err, setErr] = useState(''), [done, setDone] = useState(false);
  async function submit(e) {
    e.preventDefault(); setErr('');
    try { await api('/api/auth/reset', json('POST', { token: t, password: pw })); setDone(true); } catch (x) { setErr(x.message); }
  }
  return (
    <main className="auth"><form className="card" onSubmit={submit}>
      <h1>Nova senha</h1>
      {done ? (<><p className="msg" role="status">Senha alterada. Já pode entrar.</p><a className="btn" href="/">Ir para o login</a></>) : (<>
        <label>Nova senha <small>(mínimo 8 caracteres)</small><input type="password" value={pw} onChange={e => setPw(e.target.value)} minLength={8} autoComplete="new-password" required /></label>
        {err && <p className="msg err" role="alert">{err}</p>}
        <div className="actions"><button>Salvar senha</button></div></>)}
    </form></main>
  );
}

function Shared({ token: st }) {
  const [data, setData] = useState(null), [err, setErr] = useState('');
  useEffect(() => { api(`/api/public/${st}`).then(setData).catch(x => setErr(x.message)); }, [st]);
  async function copy() {
    if (!token) { sessionStorage.setItem('pendingCopy', st); location.href = '/'; return; }
    try { await api(`/api/public/${st}/copy`, json('POST', {})); location.href = '/'; } catch (x) { setErr(x.message); }
  }
  if (!data) return <main className="auth"><div className="card">{err ? (<><h1>Link indisponível</h1><p>{err}</p><a className="btn" href="/">Abrir o app</a></>) : 'Carregando…'}</div></main>;
  const c = data.course;
  return (
    <main>
      <header>
        <div><h1>{c.name}</h1><p>Semestre {c.semester} · calendário compartilhado, somente leitura</p></div>
        <div className="actions"><button onClick={copy}>Adicionar ao meu calendário</button><a className="btn ghost" href={`/api/public/${st}/ics`}>Exportar .ics</a></div>
      </header>
      {err && <p className="msg err" role="alert">{err}</p>}
      <FullCalendar plugins={[dayGrid, timeGrid, list]} initialView="dayGridMonth" initialDate={data.events[0]?.date} locale="pt-br" height="auto"
        headerToolbar={{ left: 'prev,next today', center: 'title', right: 'dayGridMonth,timeGridWeek,listMonth' }}
        buttonText={{ today: 'hoje', dayGridMonth: 'mês', timeGridWeek: 'semana', listMonth: 'lista' }}
        events={data.events.map(e => ({ id: e._id, title: (e.aulaNum ? `Aula ${e.aulaNum} · ` : '') + e.title, allDay: !e.startTime,
          start: e.startTime ? `${e.date}T${e.startTime}` : e.date, end: e.endTime ? `${e.date}T${e.endTime}` : undefined,
          backgroundColor: c.color, borderColor: c.color, classNames: ['cat-' + e.category] }))} />
    </main>
  );
}

function Share({ course, onClose, onChanged }) {
  const [c, setC] = useState(course), [err, setErr] = useState(''), [ok, setOk] = useState('');
  const url = c.shareToken ? `${location.origin}/c/${c.shareToken}` : '';
  const call = async body => { setErr(''); try { setC(await api(`/api/courses/${c._id}/share`, json('POST', body))); onChanged(); } catch (x) { setErr(x.message); } };
  const copy = async () => { try { await navigator.clipboard.writeText(url); setOk('Link copiado.'); } catch { setOk('Selecione o link e copie.'); } };
  return (
    <div className="modal" role="dialog" aria-label="Compartilhar"><div className="card">
      <h2>Compartilhar · {c.name}</h2>
      <p>Quem tiver o link vê as datas desta disciplina, sem suas observações e notas. Pode adicioná-la ao próprio calendário ou assinar o .ics, mas não consegue editar o seu.</p>
      {url ? (<>
        <input readOnly value={url} onFocus={e => e.target.select()} aria-label="Link de compartilhamento" />
        <div className="actions">
          <button onClick={copy}>Copiar link</button>
          <button className="ghost" onClick={() => window.confirm('O link antigo deixará de funcionar. Continuar?') && call({ regenerate: true })}>Gerar novo link</button>
          <button className="danger" onClick={() => call({ enabled: false })}>Desativar</button>
        </div></>) : <div className="actions"><button onClick={() => call({ enabled: true })}>Criar link</button></div>}
      {ok && <p className="msg" role="status">{ok}</p>}{err && <p className="msg err" role="alert">{err}</p>}
      <div className="actions"><button className="ghost" onClick={onClose}>Fechar</button></div>
    </div></div>
  );
}

function Reminders({ onClose }) {
  const [s, setS] = useState(null), [msg, setMsg] = useState(null);
  useEffect(() => { api('/api/me/reminders').then(setS).catch(x => setMsg({ err: x.message })); }, []);
  const run = async (fn, okText) => { try { setMsg({ ok: await fn() || okText }); } catch (x) { setMsg({ err: x.message }); } };
  const save = () => run(async () => { await api('/api/me/reminders', json('PUT', s)); }, 'Lembretes salvos.');
  const test = () => run(async () => {
    const r = await api('/api/me/reminders/test', json('POST', {}));
    return r.dev ? 'O servidor não tem e-mail configurado (SMTP_URL); a mensagem apareceu só no log do servidor.' : `E-mail de teste enviado para ${s.email}.`;
  });
  return (
    <div className="modal" role="dialog" aria-label="Lembretes"><div className="card">
      <h2>Lembretes por e-mail</h2>
      {!s ? <p>{msg?.err || 'Carregando…'}</p> : (<>
        <label className="row"><span>Receber lembretes</span><input type="checkbox" checked={s.enabled} onChange={e => setS({ ...s, enabled: e.target.checked })} /></label>
        <label>Avisar<select value={s.daysBefore} onChange={e => setS({ ...s, daysBefore: +e.target.value })}>
          {[[0, 'no dia'], [1, '1 dia antes'], [2, '2 dias antes'], [3, '3 dias antes'], [7, '1 semana antes']].map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
        <label>Horário do envio<select value={s.hour} onChange={e => setS({ ...s, hour: +e.target.value })}>
          {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}</select></label>
        <p className="muted">Provas, trabalhos/entregas e exame de todas as suas disciplinas, em um único e-mail por dia, para {s.email}.</p>
        <div className="actions"><button onClick={save}>Salvar</button><button className="ghost" onClick={test}>Enviar e-mail de teste</button></div></>)}
      {msg && <p className={'msg ' + (msg.err ? 'err' : '')} role="status">{msg.err || msg.ok}</p>}
      <div className="actions"><button className="ghost" onClick={onClose}>Fechar</button></div>
    </div></div>
  );
}

export default function Root() {
  const m = location.pathname.match(/^\/c\/([\w-]{20,64})$/);
  if (m) return <Shared token={m[1]} />;
  if (location.pathname === '/redefinir') return <Reset />;
  return <App />;
}
