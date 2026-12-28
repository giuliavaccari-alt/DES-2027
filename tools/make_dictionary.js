// Builds the data dictionary of DES 2027 from js/spec.js (the structure exported from FileMaker).
// Usage: node tools/make_dictionary.js   ->  docs/data_dictionary.csv, docs/value_lists.csv, docs/relationships.csv
'use strict';
const fs = require('fs'), path = require('path');
global.window = {};
require(path.join(__dirname, '..', 'js', 'spec.js'));
const S = window.FM_SPEC;
const out = path.join(__dirname, '..', 'docs');
fs.mkdirSync(out, { recursive: true });

const csv = rows => rows.map(r => r.map(v => {
  const s = v == null ? '' : String(v);
  return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}).join(',')).join('\n') + '\n';

// FileMaker (Italian interface) function names -> English names
const FN = { 'Destra': 'Right', 'Sinistra': 'Left', 'Casi': 'Case', 'EVuoto': 'IsEmpty', 'RicavaComeTesto': 'GetAsText',
  'NumeroRecord': 'RecordNumber', 'ContoTrovati': 'FoundCount', 'Ottieni': 'Get', 'Se': 'If' };
const enCalc = c => (c || '').replace(/\b(Destra|Sinistra|Casi|EVuoto|RicavaComeTesto|NumeroRecord|ContoTrovati|Ottieni|Se)\b/g, m => FN[m]).replace(/\s+/g, ' ').trim();
const TYPE = { Text: 'Text', Number: 'Number', Date: 'Date', Timestamp: 'Timestamp', Binary: 'Container (image/file)', Time: 'Time' };
const CTRL = { edit: 'Edit box', popup: 'Pop-up menu', checkbox: 'Checkbox', container: 'Container', webviewer: 'Web viewer' };

// ---- what each layout shows: label, section, control, value list, visibility ----
const isSection = o => o.t === 'text' && /[A-Z]{3}/.test(o.text || '') && (o.text || '').trim() === (o.text || '').trim().toUpperCase() && !/\{\{/.test(o.text);
const uses = {};   // "TABLE::Field" -> [{layout,label,section,control,vl,cond}]
for (const L of Object.values(S.layouts)) {
  const flat = [];
  const walk = (objs, dy, dx, cond) => objs.forEach(o => {
    const t = o.b[0] + dy, l = o.b[1] + dx;
    let c = cond;
    const m = (o.hide || '').match(/Activity_Type\s*≠\s*"([^"]+)"/); if (m) c = 'Shown only when Activity_Type = ' + m[1];
    flat.push({ o, t, l, b: t + o.b[2], r: l + o.b[3], cond: c });
    if (o.kids) walk(o.kids, o.t === 'portal' ? 0 : t, o.t === 'portal' ? 0 : l, c);
    if (o.panel) walk(o.panel.kids, 0, 0, c);
  });
  L.parts.forEach(p => walk(p.objs, 0, 0, null));
  const texts = flat.filter(x => x.o.t === 'text' && (x.o.text || '').trim() && !/\{\{/.test(x.o.text));
  const secs = flat.filter(x => isSection(x.o));
  for (const f of flat.filter(x => x.o.f && CTRL[x.o.t])) {
    const fc = Math.min(f.t + 11, (f.t + f.b) / 2);
    let lab = null, best = 1e9;
    const same = x => (x.cond || '') === (f.cond || '');   // overlapping groups (photogrammetry / scanner / printing): same group only
    for (const x of texts) {
      if (!same(x) || (isSection(x.o) && (x.b - x.t) > 20)) continue;
      const lc = (x.t + x.b) / 2, gap = f.l - x.r;
      if (Math.abs(lc - fc) < 10 && gap >= -70 && x.l < f.l - 8 && gap < 200 && Math.abs(gap) < best) { lab = x; best = Math.abs(gap); }
    }
    if (!lab) for (const x of texts) { if (!same(x)) continue; const gap = f.t - x.b; if (gap >= -2 && gap < 9 && Math.abs(x.l - f.l) < 24) { lab = x; break; } }
    const above = secs.filter(x => (!x.cond || same(x)) && x.b <= f.t + 2 && x.l < f.r && x.r > f.l).sort((a, b) => b.t - a.t);
    const section = above.length ? above[0].o.text.trim().replace(/\s+/g, ' ') : '';
    (uses[f.o.f] = uses[f.o.f] || []).push({ layout: L.name, label: lab ? lab.o.text.trim().replace(/\s+/g, ' ') : '', section, control: CTRL[f.o.t], vl: f.o.vl || '', cond: f.cond || '' });
  }
}

// ---- keys ----
const fk = {};   // "TABLE::field" -> text
for (const r of S.rels) {
  const lt = S.tos[r.l], rt = S.tos[r.r];
  for (const p of r.preds) {
    if (p.op !== 'Equal') continue;
    if (p.l === 'ChiavePrimaria' && p.r !== 'ChiavePrimaria') fk[rt + '::' + p.r] = fk[rt + '::' + p.r] || `Foreign key -> ${lt}.ChiavePrimaria`;
    if (p.r === 'ChiavePrimaria' && p.l !== 'ChiavePrimaria') fk[lt + '::' + p.l] = fk[lt + '::' + p.l] || `Foreign key -> ${rt}.ChiavePrimaria`;
  }
}
const SYS = {
  ChiavePrimaria: 'Primary key (unique identifier, generated automatically)',
  IndicatoreDataOraCreazione: 'Creation timestamp (automatic)', CreatoDa: 'Account that created the record (automatic)',
  IndicatoreDataOraModifica: 'Modification timestamp (automatic)', ModificatoDa: 'Account that last modified the record (automatic)'
};

const rows = [['table', 'field', 'data_type', 'field_kind', 'key', 'label_on_layout', 'layout', 'section', 'input_control', 'value_list', 'auto_enter_or_calculation', 'validation', 'visibility', 'description']];
for (const [table, fields] of Object.entries(S.tables)) {
  for (const f of fields) {
    const id = table + '::' + f.name;
    const all = uses[id] || [];
    const u = all.find(x => x.label && !/Search/.test(x.layout)) || all.find(x => !/Search/.test(x.layout)) || all[0] || {};
    const key = f.name === 'ChiavePrimaria' ? 'Primary key' : (fk[id] || '');
    let auto = '';
    if (f.kind === 'Calculated') auto = 'Calculation: ' + enCalc(f.calc);
    else if (f.auto === 'SerialNumber') auto = 'Serial number, starting from ' + (f.name === 'Heritage Asset ID' ? 'HA-0001' : 'the next value') + ', increment ' + f.serial.inc;
    else if (f.auto === 'Calculated') auto = 'Auto-enter calculation (unique identifier)';
    else if (f.auto) auto = 'Auto-enter: ' + f.auto.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
    const v = f.valid ? [f.valid.notEmpty && 'not empty', f.valid.unique && 'unique', f.valid.override && 'user can override'].filter(Boolean).join(', ') : '';
    const label = u.label || '';
    let desc = SYS[f.name] || '';
    if (!desc && key) desc = 'Link to the related ' + key.split('-> ')[1].split('.')[0] + ' record';
    if (!desc && f.kind === 'Calculated') desc = 'Calculated automatically';
    if (!desc && f.auto === 'SerialNumber') desc = 'Progressive number assigned automatically';
    if (!desc && !uses[id]) desc = 'Not shown on the layouts (technical or reserved field)';
    const forms = (uses[id] || []).filter(x => !/Search/.test(x.layout));
    const types = forms.map(x => (x.cond.match(/= (.+)$/) || [])[1]);
    const vis = forms.length && types.every(Boolean) ? 'Shown only when Activity_Type = ' + [...new Set(types)].join(' or ') : '';
    rows.push([table, f.name, TYPE[f.type] || f.type, f.kind, key, label, u.layout || '', u.section || '', u.control || '', u.vl || '', auto, v, vis, desc]);
  }
}
fs.writeFileSync(path.join(out, 'data_dictionary.csv'), csv(rows));

const vrows = [['value_list', 'type', 'values_or_source']];
for (const [n, vl] of Object.entries(S.valuelists)) {
  vrows.push([n, vl.type === 'custom' ? 'Custom values' : 'Values from field',
    vl.type === 'custom' ? vl.values.join(' | ') : `${S.tos[vl.to] || vl.to}.${vl.value}` + (vl.display ? ` (displayed as ${vl.display})` : '') + (vl.related ? `, only records related to ${vl.related}` : '')]);
}
fs.writeFileSync(path.join(out, 'value_lists.csv'), csv(vrows));

const rrows = [['table_occurrence_1', 'base_table_1', 'table_occurrence_2', 'base_table_2', 'match_condition', 'create_related_records_from_1', 'delete_related_records_with_1']];
for (const r of S.rels) {
  rrows.push([r.l, S.tos[r.l], r.r, S.tos[r.r], r.preds.map(p => `${r.l}.${p.l} ${p.op === 'Equal' ? '=' : p.op === 'NotEqual' ? '≠' : p.op} ${r.r}.${p.r}`).join(' AND '), r.rCreate ? 'yes' : 'no', r.rDelete ? 'yes' : 'no']);
}
fs.writeFileSync(path.join(out, 'relationships.csv'), csv(rrows));
console.log('fields', rows.length - 1, 'value lists', vrows.length - 1, 'relationships', rrows.length - 1);
