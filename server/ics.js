const esc = s => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
const d8 = d => d.replace(/-/g, '');
const next = d => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10).replace(/-/g, ''); };

function toICS(events, courses) {
  const cm = new Map(courses.map(c => [String(c._id), c]));
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Calendario do Semestre//PT', 'CALSCALE:GREGORIAN'];
  for (const e of events) {
    const c = cm.get(String(e.course));
    L.push('BEGIN:VEVENT', `UID:${e._id}@calendario`, `DTSTAMP:${stamp}`, `SUMMARY:${esc((c ? c.name + ' – ' : '') + e.title)}`);
    if (e.startTime) {
      L.push(`DTSTART:${d8(e.date)}T${e.startTime.replace(':', '')}00`);
      if (e.endTime) L.push(`DTEND:${d8(e.date)}T${e.endTime.replace(':', '')}00`);
    } else L.push(`DTSTART;VALUE=DATE:${d8(e.date)}`, `DTEND;VALUE=DATE:${next(e.date)}`);
    if (e.location) L.push('LOCATION:' + esc(e.location));
    if (e.notes) L.push('DESCRIPTION:' + esc(e.notes));
    if (['prova', 'trabalho', 'exame'].includes(e.category))
      L.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Lembrete', 'TRIGGER:-P1D', 'END:VALARM'); // lembrete 1 dia antes
    L.push('END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.join('\r\n');
}
module.exports = { toICS };
