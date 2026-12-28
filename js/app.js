/*
 * DES 2027 – Digital Heritage Documentation
 * Web runtime that reproduces the FileMaker solution DES_2027.fmp12:
 * layouts, relationships, value lists, calculations and scripts.
 * Data is stored locally in the browser (IndexedDB) and can be exported/imported as JSON.
 */
(function () {
  'use strict';
  const S = window.FM_SPEC;
  const ACCOUNT = 'Admin';

  /* ================================================================ schema */
  const FIELDS = {};
  for (const [t, fs] of Object.entries(S.tables)) { FIELDS[t] = {}; fs.forEach(f => { FIELDS[t][f.name] = f; }); }
  const baseOf = to => S.tos[to] || to;
  const fdef = (to, name) => (FIELDS[baseOf(to)] || {})[name];
  const splitRef = ref => { const i = ref.indexOf('::'); return [ref.slice(0, i), ref.slice(i + 2)]; };

  // relationship graph between table occurrences
  const GRAPH = {};
  S.rels.forEach((rel, i) => {
    (GRAPH[rel.l] = GRAPH[rel.l] || []).push({ to: rel.r, rel, fwd: true });
    (GRAPH[rel.r] = GRAPH[rel.r] || []).push({ to: rel.l, rel, fwd: false });
  });
  const pathCache = {};
  function findPath(from, to) {
    const k = from + '>' + to;
    if (k in pathCache) return pathCache[k];
    const prev = { [from]: null }; const q = [from];
    while (q.length) {
      const n = q.shift();
      if (n === to) break;
      for (const e of GRAPH[n] || []) if (!(e.to in prev)) { prev[e.to] = { from: n, e }; q.push(e.to); }
    }
    if (!(to in prev)) return (pathCache[k] = null);
    const steps = []; let n = to;
    while (prev[n]) { steps.unshift(prev[n].e); n = prev[n].from; }
    return (pathCache[k] = steps);
  }

  /* ================================================================ data store */
  const DB = { data: {}, serials: {}, globals: {}, version: 1 };
  function resetDB() {
    DB.data = {}; DB.serials = {}; DB.globals = {}; DB.serialLast = {};
    for (const t of Object.keys(S.tables)) DB.data[t] = [];
    for (const [t, fs] of Object.entries(S.tables)) fs.forEach(f => { if (f.serial) DB.serials[t + '::' + f.name] = f.serial.next; });
  }
  resetDB();

  const IDB_NAME = 'DES_2027', IDB_STORE = 'kv';
  let idb = null;
  function idbOpen() {
    return new Promise(res => {
      try {
        const rq = indexedDB.open(IDB_NAME, 1);
        rq.onupgradeneeded = () => rq.result.createObjectStore(IDB_STORE);
        rq.onsuccess = () => { idb = rq.result; res(idb); };
        rq.onerror = () => res(null);
      } catch (e) { res(null); }
    });
  }
  function idbGet(key) {
    return new Promise(res => {
      if (!idb) { try { res(JSON.parse(localStorage.getItem(IDB_NAME + ':' + key) || 'null')); } catch (e) { res(null); } return; }
      const rq = idb.transaction(IDB_STORE).objectStore(IDB_STORE).get(key);
      rq.onsuccess = () => res(rq.result || null); rq.onerror = () => res(null);
    });
  }
  function idbPut(key, val) {
    return new Promise(res => {
      if (!idb) { try { localStorage.setItem(IDB_NAME + ':' + key, JSON.stringify(val)); } catch (e) { toast('Storage full: export a backup.'); } res(); return; }
      const tx = idb.transaction(IDB_STORE, 'readwrite'); tx.objectStore(IDB_STORE).put(val, key);
      tx.oncomplete = () => res(); tx.onerror = () => { toast('Could not save data'); res(); };
    });
  }
  let saveTimer = null;
  function persist() { clearTimeout(saveTimer); saveTimer = setTimeout(() => idbPut('db', DB), 250); }
  window.addEventListener('beforeunload', () => { if (saveTimer) { clearTimeout(saveTimer); idbPut('db', DB); } });

  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16);
  })).toUpperCase();
  const nowTS = () => fmtTimestamp(new Date());

  function nextSerial(v, inc) {
    const m = String(v).match(/^(.*?)(\d+)(\D*)$/);
    if (!m) return v;
    const n = String(parseInt(m[2], 10) + inc).padStart(m[2].length, '0');
    return m[1] + n + m[3];
  }

  // Serial numbers (e.g. Heritage Asset ID): like FileMaker, a code that was issued is never
  // issued again, even if its record is deleted. The counter (DB.serialLast) only moves forward;
  // values typed by hand or imported are taken into account. When the table is completely empty
  // numbering restarts from the initial value (HA-0001).
  function serialParts(f) { return String(f.serial.next).match(/^(.*?)(\d+)(\D*)$/); }
  function serialNum(f, v) {
    const m = serialParts(f); if (!m) return null;
    const esc = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const x = String(v ?? '').match(new RegExp('^' + esc(m[1]) + '(\\d+)' + esc(m[3]) + '$'));
    return x ? +x[1] : null;
  }
  function serialFor(table, f) {
    const m = serialParts(f); const k = table + '::' + f.name;
    if (!m) return String(f.serial.next);
    DB.serialLast = DB.serialLast || {};
    let n;
    if (!DB.data[table].length) n = +m[2];
    else {
      let max = DB.serialLast[k] ?? (+m[2] - f.serial.inc);
      for (const rec of DB.data[table]) { const x = serialNum(f, rec[f.name]); if (x !== null && x > max) max = x; }
      n = max + f.serial.inc;
    }
    DB.serialLast[k] = n;
    return m[1] + String(n).padStart(m[2].length, '0') + m[3];
  }
  // keep the counter ahead of values entered by hand / imported
  function noteSerial(table, name, value) {
    const f = (FIELDS[table] || {})[name]; if (!f || !f.serial) return;
    const x = serialNum(f, value); if (x === null) return;
    const k = table + '::' + name; DB.serialLast = DB.serialLast || {};
    if (!(DB.serialLast[k] >= x)) DB.serialLast[k] = x;
  }
  function newRecord(table, init) {
    const r = {};
    for (const f of S.tables[table]) {
      if (f.auto === 'Calculated' && f.name === 'ChiavePrimaria') r[f.name] = uuid();
      else if (f.auto === 'CreationTimestamp' || f.auto === 'ModificationTimestamp') r[f.name] = nowTS();
      else if (f.auto === 'CreationAccountName' || f.auto === 'ModificationAccountName') r[f.name] = ACCOUNT;
      else if (f.auto === 'SerialNumber' && f.serial) {
        r[f.name] = serialFor(table, f);
      }
    }
    Object.assign(r, init || {});
    DB.data[table].push(r); persist();
    return r;
  }
  function deleteRecord(table, rec, seen) {
    seen = seen || new Set();
    if (seen.has(rec)) return; seen.add(rec);
    const arr = DB.data[table]; const i = arr.indexOf(rec); if (i >= 0) arr.splice(i, 1);
    // cascade deletes defined in the relationship graph
    for (const rel of S.rels) {
      const sides = [];
      if (baseOf(rel.l) === table && rel.rDelete) sides.push({ fromTO: rel.l, toTO: rel.r });
      if (baseOf(rel.r) === table && rel.lDelete) sides.push({ fromTO: rel.r, toTO: rel.l });
      for (const s of sides) {
        const kids = relatedRecs(s.fromTO, [rec], s.toTO, true);
        kids.forEach(k => deleteRecord(baseOf(s.toTO), k, seen));
      }
    }
    persist();
  }
  const pk = r => r && r.ChiavePrimaria;
  const byPk = (table, id) => DB.data[table].find(r => r.ChiavePrimaria === id) || null;
  function touch(table, rec) {
    for (const f of S.tables[table]) {
      if (f.auto === 'ModificationTimestamp') rec[f.name] = nowTS();
      if (f.auto === 'ModificationAccountName') rec[f.name] = ACCOUNT;
    }
  }

  /* ================================================================ dates & formatting */
  const pad = n => String(n).padStart(2, '0');
  function fmtDate(d) { return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear(); }
  function fmtTimestamp(d) { return fmtDate(d) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()); }
  function parseDate(s) {
    s = String(s || '').trim(); if (!s) return null;
    let m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/);
    let d, mo, y;
    if (m) { d = +m[1]; mo = +m[2]; y = +m[3]; if (m[3].length <= 2) y += y < 50 ? 2000 : 1900; }
    else if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) { y = +m[1]; mo = +m[2]; d = +m[3]; }
    else if ((m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})$/))) { d = +m[1]; mo = +m[2]; y = new Date().getFullYear(); }
    else return null;
    const dt = new Date(y, mo - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
    return dt;
  }
  const isEmpty = v => v === undefined || v === null || v === '' || (typeof v === 'object' && !v.name && !v.data);
  const str = v => v === undefined || v === null ? '' : (typeof v === 'object' ? (v.name || '') : String(v));
  const num = v => { const m = String(v ?? '').replace(',', '.').match(/-?\d+(\.\d+)?/); return m ? parseFloat(m[0]) : NaN; };

  /* ================================================================ calculations */
  const right = (s, n) => { s = String(s); return s.slice(Math.max(0, s.length - n)); };
  const CALC = {
    'ACTIVITY::Activity_Code': r => 'A-' + right('00' + str(r.Activity_Number), 2),
    'DIGITAL_RESOURCE::Digital_Resource_Code': r => 'DR-' + right('00' + str(r.Digital_Resource_Number), 2),
    'RESTORATION::Restoration_Code': r => 'R-' + right('00' + str(r.Restoration_Number), 2),
    'ACTIVITY::Activity_Date_Display': r => dateRange(r.Activity_Start_Date, r.Activity_End_Date),
    'RESTORATION::Restoration_Date_Dispaly': r => dateRange(r.Restoration_Start_Date, r.Restoration_End_Date),
    'HERITAGE_ASSET::Record': (r, ctx) => ctx && ctx.win ? ctx.win.recordNumber() + ' / ' + ctx.win.foundCount() : '',
  };
  function dateRange(a, b) {
    if (isEmpty(a)) return '';
    if (isEmpty(b) || str(a) === str(b)) return str(a);
    return str(a) + ' – ' + str(b);
  }
  function fieldOf(table, rec, name, ctx) {
    if (!rec) return '';
    const c = CALC[table + '::' + name];
    if (c) return c(rec, ctx);
    if (name === 'g_Quick_Search') return DB.globals[table + '::' + name] || '';
    return rec[name];
  }

  /* ================================================================ relationships */
  function relMatch(rel, L, R) {
    for (const p of rel.preds) {
      const lv = str(fieldOf(baseOf(rel.l), L, p.l)), rv = str(fieldOf(baseOf(rel.r), R, p.r));
      if (p.op === 'Equal') { if (lv === '' || lv !== rv) return false; }
      else if (p.op === 'NotEqual') { if (lv === rv) return false; }
      else return false;
    }
    return true;
  }
  function relatedRecs(fromTO, recs, toTO, directOnly) {
    recs = recs.filter(Boolean);
    if (fromTO === toTO) return recs;
    const steps = findPath(fromTO, toTO);
    if (!steps || (directOnly && steps.length > 1)) return [];
    let cur = recs;
    for (const st of steps) {
      const table = baseOf(st.to);
      cur = DB.data[table].filter(r2 => cur.some(r1 => st.fwd ? relMatch(st.rel, r1, r2) : relMatch(st.rel, r2, r1)));
      if (!cur.length) break;
    }
    return cur;
  }
  // can a record be created in `toTO` through the relationship from `fromTO`? returns key assignments
  function creationKeys(fromTO, rec, toTO) {
    const steps = findPath(fromTO, toTO);
    if (!steps || steps.length !== 1) return null;
    const st = steps[0];
    const allowed = st.fwd ? st.rel.rCreate : st.rel.lCreate;
    if (!allowed) return null;
    const keys = {};
    for (const p of st.rel.preds) {
      if (p.op !== 'Equal') return null;
      if (st.fwd) keys[p.r] = fieldOf(baseOf(fromTO), rec, p.l); else keys[p.l] = fieldOf(baseOf(fromTO), rec, p.r);
    }
    return keys;
  }

  /* ================================================================ value lists */
  function valueList(name, ctx) {
    const vl = S.valuelists[name];
    if (!vl) return [];
    if (vl.type === 'custom') return vl.values.map(v => ({ value: v, display: v }));
    const table = baseOf(vl.to);
    let recs;
    if (vl.related && ctx) {
      // "include only related values starting from" vl.related
      let start = null;
      if (ctx.to === vl.related) start = ctx.rec;
      else if (ctx.parent && ctx.parent.to === vl.related) start = ctx.parent.rec;
      else if (ctx.rec) start = relatedRecs(ctx.to, [ctx.rec], vl.related)[0];
      recs = start ? relatedRecs(vl.related, [start], vl.to) : [];
    } else recs = DB.data[table].slice();
    const out = recs.map(r => ({ value: str(fieldOf(table, r, vl.value)), display: str(fieldOf(table, r, vl.display || vl.value)) }));
    out.sort((a, b) => a.display.localeCompare(b.display, undefined, { numeric: true }));
    return out;
  }

  /* ================================================================ context access */
  // ctx = { to, rec, win, req? }  (req = find request in find mode)
  function targetRec(ctx, ref) {
    const [to] = splitRef(ref);
    if (!ctx.rec) return null;
    if (to === ctx.to) return ctx.rec;
    return relatedRecs(ctx.to, [ctx.rec], to)[0] || null;
  }
  function getVal(ctx, ref) {
    if (ctx.req) return ctx.req.c[ref] || '';
    const [to, name] = splitRef(ref);
    if (name === 'g_Quick_Search') return DB.globals[baseOf(to) + '::' + name] || '';
    const r = targetRec(ctx, ref);
    if (!r && ref === 'HERITAGE_ASSET::Record' && ctx.win) return CALC[ref](null, ctx);   // unstored Get() calculation
    return r ? fieldOf(baseOf(to), r, name, ctx) : '';
  }
  function setVal(ctx, ref, value) {
    if (ctx.req) { if (value === '' || value == null) delete ctx.req.c[ref]; else ctx.req.c[ref] = value; return true; }
    const [to, name] = splitRef(ref);
    if (name === 'g_Quick_Search') { DB.globals[baseOf(to) + '::' + name] = value; persist(); return true; }
    let r = targetRec(ctx, ref);
    if (!r && ctx.rec) {
      const keys = creationKeys(ctx.to, ctx.rec, to);
      if (keys) r = newRecord(baseOf(to), keys);
    }
    if (!r) return false;
    r[name] = value; touch(baseOf(to), r); noteSerial(baseOf(to), name, value); persist();
    return true;
  }

  /* ================================================================ dialogs */
  function dialog(title, message, buttons) {
    buttons = buttons || ['OK'];
    return new Promise(res => {
      const back = el('div', 'fm-dlg-back');
      const box = el('div', 'fm-dlg'); back.appendChild(box);
      if (title) box.appendChild(el('h3', null, title));
      box.appendChild(el('p', null, String(message).replace(/¶/g, '\n')));
      const bar = el('div', 'btns'); box.appendChild(bar);
      // FileMaker (macOS): button 1 is the default and sits on the right
      for (let i = buttons.length - 1; i >= 0; i--) {
        if (!buttons[i]) continue;
        const b = el('button', i === 0 ? 'def' : null, buttons[i]);
        b.onclick = () => { back.remove(); document.removeEventListener('keydown', key, true); res(i + 1); };
        bar.appendChild(b);
      }
      const key = e => {
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); bar.lastChild.click(); }
        if (e.key === 'Escape' && buttons.length > 1) { e.preventDefault(); e.stopPropagation(); [...bar.children].find(b => b.textContent === buttons[buttons.length - 1] || /cancel|annulla/i.test(b.textContent))?.click(); }
      };
      document.addEventListener('keydown', key, true);
      document.body.appendChild(back);
      setTimeout(() => bar.lastChild && bar.lastChild.focus(), 0);
    });
  }
  function toast(msg) {
    const t = el('div', 'fm-toast', msg); document.body.appendChild(t); setTimeout(() => t.remove(), 2600);
  }

  /* ================================================================ DOM helpers */
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function svgEl(markup) { const d = document.createElement('div'); d.innerHTML = markup; return d.firstElementChild; }
  const SVG_FIND = '<svg class="fm-find-icon" viewBox="0 0 24 24"><path d="M9.5 2a7.5 7.5 0 0 1 5.96 12.06l6.24 6.24-1.4 1.4-6.24-6.24A7.5 7.5 0 1 1 9.5 2zm0 2a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11z"/></svg>';
  const SVG_CHEV = '<svg class="fm-chev" viewBox="0 0 9 6"><path d="M.6.8 4.5 4.8 8.4.8"/></svg>';
  const SVG_FILE = '<svg viewBox="0 0 26 32"><path d="M1 1h16l8 8v22H1z" fill="#fff" stroke="#888"/><path d="M17 1v8h8" fill="none" stroke="#888"/></svg>';
  const SVG_X = '<svg viewBox="0 0 12 12"><path d="M1.5 1.5l9 9M10.5 1.5l-9 9" fill="none"/></svg>';
  function place(e, b, dy) { e.style.top = (b[0] - (dy || 0)) + 'px'; e.style.left = b[1] + 'px'; e.style.height = b[2] + 'px'; e.style.width = b[3] + 'px'; }
  const IMAGE_URL = /\.(jpe?g|png|gif|webp|tiff?|bmp|svg|avif)(\?.*)?$/i;
  // guide texts (shown only while the field is empty: the FileMaker layout has no labels here)
  const PLACEHOLDERS = {
    'HERITAGE_ASSET::Model 3D URL': '3D model URL – paste the Sketchfab embed link here (https://sketchfab.com/models/…/embed)',
    'HERITAGE_ASSET::3D_model_Rights': '3D model rights / credits',
    'HERITAGE_ASSET::ICCD_Image_URL': 'ICCD image URL – paste the image link here',
    'HERITAGE_ASSET::ICCD_Image_Rights': 'ICCD image rights / credits',
  };
  const WEBVIEWER_HINTS = {
    'HERITAGE_ASSET::Model 3D URL': 'Enter the 3D model URL in the field below',
    'HERITAGE_ASSET::ICCD_Image_URL': 'Enter the ICCD image URL in the field below',
  };
  function isUrl(s) { return /^(https?:)?\/\//i.test(String(s || '').trim()); }

  const PART_CLASS = { 12: 'fm-top_nav_part', 0: 'fm-title_header', 1: 'fm-header', 4: 'fm-body', 7: 'fm-footer', 6: 'fm-title_footer', 13: 'fm-bottom_nav_part' };
  const FM_CLASS = { text: 'fm-text_box', edit: 'fm-edit_box', popup: 'fm-pop_up', checkbox: 'fm-checkbox_set', container: 'fm-container',
    portal: 'fm-portal', button: 'fm-button', popover: 'fm-button', group: 'fm-group', webviewer: 'fm-web_viewer' };
  const LIST_LAYOUTS = new Set(['Search_Results']);

  /* ================================================================ find */
  const fold = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  function cmpVals(a, b, type) {
    if (type === 'Date') { const x = parseDate(a), y = parseDate(b); if (x && y) return x - y; }
    const na = num(a), nb = num(b);
    if ((type === 'Number' || (!isNaN(na) && !isNaN(nb) && /^\s*-?[\d.,]+\s*$/.test(a) && /^\s*-?[\d.,]+\s*$/.test(b))) && !isNaN(na) && !isNaN(nb)) return na - nb;
    return fold(a).localeCompare(fold(b));
  }
  function wildRe(w) { return new RegExp('(^|[^a-z0-9])' + fold(w).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/@/g, '.').replace(/#/g, '\\d'), 'i'); }
  function matchCrit(value, crit, type) {
    crit = String(crit).trim(); const v = str(value);
    if (crit === '=') return v === '';
    if (crit === '*') return v !== '';
    if (crit.startsWith('==')) { const c = crit.slice(2); return c.includes('*') ? new RegExp('^' + fold(c).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$').test(fold(v)) : fold(v) === fold(c); }
    if (v === '') return false;
    let m;
    if ((m = crit.match(/^(<=|≤|>=|≥|<|>)\s*(.+)$/))) {
      const c = cmpVals(v, m[2], type);
      return { '<': c < 0, '<=': c <= 0, '≤': c <= 0, '>': c > 0, '>=': c >= 0, '≥': c >= 0 }[m[1]];
    }
    if ((m = crit.match(/^(.+?)\s*(?:\.\.\.|…)\s*(.+)$/))) return cmpVals(v, m[1], type) >= 0 && cmpVals(v, m[2], type) <= 0;
    if (crit.startsWith('=')) { const words = fold(crit.slice(1)).split(/\s+/).filter(Boolean); const vw = fold(v).split(/[^a-z0-9]+/); return words.every(w => vw.includes(w)); }
    if (type === 'Date') { const a = parseDate(v), b = parseDate(crit); if (b) return !!a && a - b === 0; }
    if (type === 'Number' && !isNaN(num(crit)) && /^\s*-?[\d.,]+\s*$/.test(crit)) return num(v) === num(crit);
    const phrases = []; crit = crit.replace(/"([^"]*)"/g, (_, p) => { phrases.push(p); return ' '; });
    const fv = fold(v);
    if (!phrases.every(p => fv.includes(fold(p)))) return false;
    return crit.split(/\s+/).filter(Boolean).every(w => wildRe(w).test(fv));
  }
  function recordMatchesRequest(layoutTO, rec, req) {
    for (const [ref, crit] of Object.entries(req.c)) {
      if (crit === '' || crit == null) continue;
      const [to, name] = splitRef(ref);
      const f = fdef(to, name); const type = f ? f.type : 'Text';
      const recs = to === layoutTO ? [rec] : relatedRecs(layoutTO, [rec], to);
      if (crit === '=' && !recs.length) continue;
      if (!recs.some(r => matchCrit(fieldOf(baseOf(to), r, name), crit, type))) return false;
    }
    return true;
  }
  function performFind(layoutTO, requests) {
    const table = baseOf(layoutTO);
    const valid = requests.filter(r => Object.values(r.c).some(v => v !== '' && v != null));
    if (!valid.length) return null;
    const found = new Set();
    // process requests in order: find requests add, omit requests remove
    for (const req of requests) {
      if (!Object.values(req.c).some(v => v !== '' && v != null)) continue;
      if (!req.omit) DB.data[table].forEach(r => { if (recordMatchesRequest(layoutTO, r, req)) found.add(r); });
      else [...found].forEach(r => { if (recordMatchesRequest(layoutTO, r, req)) found.delete(r); });
    }
    // an initial omit request means "all records except"
    if (requests[0] && requests[0].omit && !requests.some(r => !r.omit)) {
      DB.data[table].forEach(r => { if (!requests.some(q => recordMatchesRequest(layoutTO, r, q))) found.add(r); });
    }
    return DB.data[table].filter(r => found.has(r));
  }
  function quickFindFields(layoutName) {
    const out = new Set();
    const walk = o => { if (o.f && !/g_Quick_Search|::Record$/.test(o.f)) out.add(o.f); (o.kids || []).forEach(walk); if (o.panel) o.panel.kids.forEach(walk); };
    S.layouts[layoutName].parts.forEach(p => p.objs.forEach(walk));
    return [...out];
  }
  function quickFind(layoutName, text) {
    const L = S.layouts[layoutName]; const table = baseOf(L.to);
    const words = String(text || '').trim().split(/\s+/).filter(Boolean);
    if (!words.length) return DB.data[table].slice();
    const refs = quickFindFields(layoutName);
    return DB.data[table].filter(rec => words.every(w => refs.some(ref => {
      const [to, name] = splitRef(ref);
      const recs = to === L.to ? [rec] : relatedRecs(L.to, [rec], to);
      return recs.some(r => { const v = fieldOf(baseOf(to), r, name); return typeof v !== 'object' && wildRe(w).test(fold(v)); });
    })));
  }

  /* ================================================================ windows */
  const WINS = [];
  class Win {
    constructor(o) {
      this.layout = o.layout; this.card = !!o.card; this.name = o.name || o.layout;
      this.found = o.found || []; this.index = o.index || 0; this.mode = 'browse';
      this.requests = []; this.reqIndex = 0; this.popover = null; this.parent = o.parent || null;
      this.snap = null;
      if (this.card) {
        this.overlay = el('div', 'fm-overlay'); const card = el('div', 'fm-card'); this.overlay.appendChild(card);
        if (o.width) card.style.width = o.width + 'px'; if (o.height) card.style.height = o.height + 'px';
        this.root = el('div', 'fm-window'); card.appendChild(this.root);
        const x = el('button', 'fm-card-close'); x.title = 'Close'; x.innerHTML = SVG_X; card.appendChild(x);
        x.onclick = () => this.close();
        document.body.appendChild(this.overlay);
      } else {
        this.root = document.getElementById('app'); this.root.classList.add('fm-window');
      }
      WINS.push(this);
    }
    get L() { return S.layouts[this.layout]; }
    get table() { return baseOf(this.L.to); }
    current() { this.found = this.found.filter(r => DB.data[this.table].includes(r)); if (this.index >= this.found.length) this.index = Math.max(0, this.found.length - 1); return this.found[this.index] || null; }
    recordNumber() { return this.found.length ? this.index + 1 : 0; }
    foundCount() { return this.found.length; }
    ctx(rec) { return { to: this.L.to, rec: rec === undefined ? this.current() : rec, win: this }; }
    async close(skipCommit) {
      if (!skipCommit && !(await this.commit())) return;
      const i = WINS.indexOf(this); if (i >= 0) WINS.splice(i, 1);
      if (this.overlay) this.overlay.remove();
      refreshAll();
    }
    async goLayout(name) {
      if (!(await this.commit())) return false;
      const oldTO = this.L.to; this.layout = name; this.popover = null;
      if (S.layouts[name].to !== oldTO) { this.found = DB.data[this.table].slice(); this.index = 0; }
      this.render(); return true;
    }
    async goto(i) {
      if (!(await this.commit())) return;
      this.index = Math.max(0, Math.min(i, this.found.length - 1)); this.render();
    }
    // validation when leaving the record (FileMaker "commit")
    async commit() {
      if (document.activeElement && this.root.contains(document.activeElement)) document.activeElement.blur();
      if (this.mode !== 'browse') return true;
      const rec = this.current(); if (!rec) return true;
      for (const f of S.tables[this.table]) {
        if (!f.valid) continue;
        const v = str(rec[f.name]); let msg = null;
        if (f.valid.notEmpty && v === '') msg = `“${f.name}” is defined to require a value, but it is empty.`;
        else if (f.valid.unique && v !== '' && DB.data[this.table].some(r => r !== rec && str(r[f.name]) === v)) msg = `“${f.name}” is defined to contain only unique values, but this value already exists in another record.`;
        if (!msg) continue;
        if (this.validated === rec) continue;
        const btns = f.valid.override ? ['Revert Record', 'No', 'Yes'] : ['Revert Record', 'OK'];
        const ch = await dialog('', msg + (f.valid.override ? '\n\nAllow this value?' : ''), btns);
        if (ch === 3) { this.validated = rec; continue; }
        if (ch === 1) { this.revert(rec); return true; }
        this.render(); return false;
      }
      return true;
    }
    revert(rec) {
      if (this.snap && this.snap.rec === rec) {
        if (this.snap.isNew) deleteRecord(this.table, rec); else { Object.keys(rec).forEach(k => delete rec[k]); Object.assign(rec, this.snap.data); }
        persist();
      }
      this.render();
    }
    takeSnap(isNew) { const r = this.current(); this.snap = r ? { rec: r, data: JSON.parse(JSON.stringify(r)), isNew: !!isNew } : null; this.validated = null; }

    /* ---------------- rendering ---------------- */
    render() {
      const L = this.L; const root = this.root;
      const keepScroll = this._lastLayout === this.layout ? root.scrollTop : 0;
      this._lastLayout = this.layout;
      root.innerHTML = ''; this.binds = [];
      root.className = `fm-window theme-${L.theme} mode-${this.mode}`;
      const page = el('div', 'fm-page'); root.appendChild(page);
      const cur = this.current();
      if (!this.snap || this.snap.rec !== cur) this.takeSnap(false);
      const ctx = this.mode === 'find' ? { to: L.to, rec: null, win: this, req: this.requests[this.reqIndex] } : this.ctx(cur);
      const isList = LIST_LAYOUTS.has(this.layout) && this.mode === 'browse';
      this.flow = PHONE();
      root.classList.toggle('is-flow', this.flow);
      let height = 0;
      for (const part of L.parts) {
        if (isList && part.kind === 4) {
          const band = el('div', 'fm-band'); page.appendChild(band);
          this.found.forEach((rec, i) => {
            const row = el('div', 'fm-part fm-listrow ' + PART_CLASS[4] + ' o_' + part.id + (i === this.index ? ' active' : ''));
            row.style.height = part.size + 'px';
            const rctx = this.ctx(rec); rctx.rowIndex = i;
            row.addEventListener('mousedown', () => { if (this.index !== i) { this.index = i; band.querySelectorAll('.fm-listrow').forEach((r, j) => r.classList.toggle('active', j === i)); } });
            if (this.flow) { row.style.height = 'auto'; row.appendChild(this.flowObjs(this.listObjs(L, part), rctx, this.binds, part, L.width)); }
            else this.renderObjs(part.objs, row, rctx, part.abs, this.binds);
            band.appendChild(row);
          });
          continue;
        }
        const pe = el('div', 'fm-part ' + (PART_CLASS[part.kind] || 'fm-body') + ' o_' + part.id + (part.style ? ' s-' + part.style : ''));
        pe.style.height = part.size + 'px';
        if (part.kind === 4 && !isList) pe.style.minHeight = part.size + 'px';
        page.appendChild(pe);
        if (this.flow) {
          // phone: header texts of a list are column titles, not needed; empty bands shrink
          const objs = isList && part.kind !== 4 ? part.objs.filter(o => o.t !== 'text') : part.objs;
          pe.style.minHeight = part.kind === 12 ? part.size + 'px' : '0';
          pe.style.height = objs.length ? 'auto' : (part.kind === 12 ? part.size + 'px' : '0');
          if (objs.length) pe.appendChild(this.flowObjs(objs, ctx, this.binds, part, L.width, part.kind === 4));
        } else this.renderObjs(part.objs, pe, ctx, part.abs, this.binds, part);
        height += part.size;
      }
      // body background fills the remainder of the window
      markBars(page);
      page.style.minWidth = this.flow ? '' : L.width + 'px';
      this.page = page; this.fit();
      if (this.mode === 'find') this.renderReqBar(page);
      this.refresh();
      root.scrollTop = keepScroll;
      if (!this.card) updateTitle(this);
    }
    renderObjs(objs, parentEl, ctx, dy, binds, part) {
      for (const o of objs) { const e = this.renderObj(o, ctx, binds, part, dy); if (e) { place(e, o.b, dy); parentEl.appendChild(e); } }
    }
    renderObj(o, ctx, binds, part, dy) {
      const win = this;
      const cls = 'fm-obj ' + (FM_CLASS[o.t] || '') + ' o_' + o.id + (o.style ? ' s-' + o.style : '');
      let e;
      const bindHide = () => {
        if (!o.hideJs) return;
        binds.push({ update: () => e.classList.toggle('is-hidden', win.hidden(o, ctx)) });
      };
      switch (o.t) {
        case 'text': {
          e = el('div', cls); const tx = el('div', 'fm-tx'); e.appendChild(tx);
          if (o.text.includes('{{')) binds.push({ update: () => { tx.textContent = o.text.replace(/\{\{NumeroRecord\}\}/g, ctx.rowIndex != null ? ctx.rowIndex + 1 : win.recordNumber()).replace(/\{\{ContoTrovati\}\}/g, win.foundCount()); } });
          else tx.textContent = o.text;
          break;
        }
        case 'edit': e = this.mkEdit(o, ctx, cls, binds); break;
        case 'popup': e = this.mkPopup(o, ctx, cls, binds); break;
        case 'checkbox': e = this.mkCheckbox(o, ctx, cls, binds); break;
        case 'container': e = this.mkContainer(o, ctx, cls, binds); break;
        case 'webviewer': {
          e = el('div', cls); let last = null;
          const hint = WEBVIEWER_HINTS[o.url];
          binds.push({ update: () => {
            const url = win.mode === 'find' ? '' : str(getVal(ctx, o.url)).trim();
            if (url === last) return; last = url; e.innerHTML = '';
            if (!isUrl(url)) { if (hint && win.mode === 'browse') e.appendChild(el('div', 'fm-wv-hint', hint)); return; }
            const frame = () => { e.innerHTML = ''; const f = el('iframe'); f.src = url; f.allow = 'autoplay; fullscreen; xr-spatial-tracking'; f.setAttribute('allowfullscreen', ''); f.loading = 'lazy'; e.appendChild(f); };
            // pictures are scaled to fit the viewer (a raw image URL would otherwise open at full size)
            if (IMAGE_URL.test(url) || /image/i.test(o.url)) {
              const im = el('img', 'fm-wv-img'); im.alt = ''; im.referrerPolicy = 'no-referrer';
              im.onerror = frame; im.src = url; e.appendChild(im);
            } else frame();
          } });
          break;
        }
        case 'button': case 'popover': {
          e = el('button', cls); e.type = 'button';
          if (o.icon) { const ic = el('span', 'fm-ic'); const s = Math.max(8, Math.min(+o.iconSize || 12, o.b[2] - 4)); ic.style.width = ic.style.height = s + 'px'; ic.appendChild(svgEl(o.icon)); e.appendChild(ic); }
          if (o.label) e.appendChild(el('span', 'fm-tx', o.label));
          if (o.t === 'popover') {
            e.addEventListener('click', ev => { ev.stopPropagation(); win.togglePopover(o, e); });
            if (this.popover === o.id && !this.flow) setTimeout(() => this.openPanel(o, e, ctx, part, dy), 0);
          } else if (o.script || o.step) {
            e.addEventListener('click', ev => { ev.preventDefault(); ev.stopPropagation(); runAction(o, win, ctx); });
          }
          break;
        }
        case 'group': {
          e = el('div', cls);
          if (this.flow) e.appendChild(this.flowObjs(o.kids || [], ctx, binds, part, o.b[3]));
          else this.renderObjs(o.kids || [], e, ctx, 0, binds);
          break;
        }
        case 'portal': e = this.mkPortal(o, ctx, cls, binds); break;
        default: return null;
      }
      bindHide();
      return e;
    }
    hidden(o, ctx) {
      if (!o.hideJs) return false;
      if (this.mode === 'find' && !o.hideFind) return false;
      try {
        const fn = o._fn || (o._fn = new Function('v', 'isEmpty', 'get', 'NumeroRecord', 'ContoTrovati', 'return (' + o.hideJs + ');'));
        return !!fn(ref => str(getVal(ctx, ref)), isEmpty, x => x === 'RecordNumber' ? this.recordNumber() : this.foundCount(), 'RecordNumber', 'FoundCount');
      } catch (err) { console.warn('hide calc', o.hideJs, err); return false; }
    }
    canEdit(o, ctx) {
      if (this.mode === 'find') return true;
      if (o.fopt & 4) return false;               // "Browse mode: do not allow entry"
      const [to, name] = splitRef(o.f); const f = fdef(to, name);
      if (!f) return false;
      if (f.kind === 'Calculated' || (f.auto && f.auto !== 'SerialNumber' && f.auto !== '')) return false;
      if (name === 'g_Quick_Search') return true;
      if (ctx.creating && !ctx.rec) return to === ctx.to;
      if (!ctx.rec) return false;
      if (to !== ctx.to && !targetRec(ctx, o.f) && !creationKeys(ctx.to, ctx.rec, to)) return false;
      return true;
    }
    mkEdit(o, ctx, cls, binds) {
      const multi = o.b[2] >= 30;
      const e = el('div', cls + (multi ? ' multi' : ''));
      const inp = el(multi ? 'textarea' : 'input', 'fm-in'); if (!multi) inp.type = 'text';
      inp.spellcheck = false; inp.autocomplete = 'off';
      e.appendChild(inp);
      if (this.mode === 'find' && !(o.fopt & 0)) e.insertAdjacentHTML('afterbegin', SVG_FIND);
      const [to, name] = splitRef(o.f); const f = fdef(to, name) || {};
      const editable = this.canEdit(o, ctx);
      inp.readOnly = !editable; if (!editable) { e.classList.add('ro'); inp.tabIndex = -1; }
      if (editable && this.mode === 'browse' && PLACEHOLDERS[o.f]) { inp.placeholder = PLACEHOLDERS[o.f]; inp.title = PLACEHOLDERS[o.f]; }
      const update = () => {
        if (document.activeElement === inp) return;
        let v = getVal(ctx, o.f);
        inp.value = typeof v === 'object' && v ? (v.name || '') : str(v);
      };
      binds.push({ update });
      if (editable) {
        inp.addEventListener('change', async () => {
          let v = inp.value;
          if (this.mode === 'browse' && f.type === 'Date' && v.trim()) {
            const d = parseDate(v);
            if (!d) { await dialog('', `“${name}” requires a valid date (dd/mm/yyyy).`, ['OK']); inp.value = str(getVal(ctx, o.f)); return; }
            v = fmtDate(d); inp.value = v;
          }
          if (this.mode === 'browse' && f.type === 'Number' && v.trim() && isNaN(num(v))) { /* FileMaker keeps non-numeric text in number fields */ }
          setVal(ctx, o.f, v); refreshAll(inp);
        });
        if (name === 'g_Quick_Search') inp.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); inp.dispatchEvent(new Event('change')); runScript('Quick_Search', this, ctx); } });
        else if (!multi) inp.addEventListener('keydown', ev => { if (ev.key === 'Enter' && this.mode === 'find') { ev.preventDefault(); inp.dispatchEvent(new Event('change')); runScript('Execute_Advanced_Search', this, ctx); } });
      }
      return e;
    }
    mkPopup(o, ctx, cls, binds) {
      const e = el('div', cls); const sel = el('select'); e.appendChild(sel); e.insertAdjacentHTML('beforeend', SVG_CHEV);
      const editable = this.canEdit(o, ctx); sel.disabled = !editable;
      sel.addEventListener('focus', () => e.classList.add('focus')); sel.addEventListener('blur', () => e.classList.remove('focus'));
      const update = () => {
        if (document.activeElement === sel) return;
        const cur = str(getVal(ctx, o.f));
        const opts = valueList(o.vl, ctx.req ? null : ctx);
        sel.innerHTML = '';
        sel.appendChild(new Option('', ''));
        let has = cur === '';
        for (const op of opts) { sel.appendChild(new Option(op.display, op.value)); if (op.value === cur) has = true; }
        if (!has) sel.appendChild(new Option(cur, cur));
        sel.value = cur;
      };
      binds.push({ update });
      sel.addEventListener('change', () => { setVal(ctx, o.f, sel.value); sel.blur(); refreshAll(); });
      return e;
    }
    mkCheckbox(o, ctx, cls, binds) {
      const e = el('div', cls); const editable = this.canEdit(o, ctx);
      const vals = valueList(o.vl, ctx);
      const items = vals.map(op => { const it = el('div', 'fm-cb'); it.appendChild(el('span', 'fm-cbx')); it.appendChild(el('span', 'fm-cbl', op.display)); e.appendChild(it); return { it, op }; });
      const update = () => { const cur = str(getVal(ctx, o.f)).split(/\r|\n/); items.forEach(({ it, op }) => it.classList.toggle('on', cur.includes(op.value))); };
      binds.push({ update });
      if (editable) items.forEach(({ it, op }) => it.addEventListener('click', () => {
        let cur = str(getVal(ctx, o.f)).split(/\r|\n/).filter(Boolean);
        cur = cur.includes(op.value) ? cur.filter(x => x !== op.value) : cur.concat(op.value);
        setVal(ctx, o.f, cur.join('\r')); refreshAll();
      }));
      return e;
    }
    mkContainer(o, ctx, cls, binds) {
      const e = el('div', cls); const win = this;
      const editable = this.mode === 'browse' && this.canEdit(o, ctx);
      let last;
      const update = () => {
        const v = getVal(ctx, o.f); const key = v && v.data ? v.name + v.data.length : '';
        if (key === last) return; last = key; e.innerHTML = '';
        if (!v || !v.data) { e.appendChild(el('div', 'fm-cont-empty')); e.title = editable ? 'Click or drop a file to insert it' : ''; return; }
        e.title = v.name;
        if (/^data:application\/pdf/.test(v.data)) { const ob = el('iframe'); ob.src = v.data + '#toolbar=0&navpanes=0'; ob.title = v.name; e.appendChild(ob); }
        else if (/^data:image\//.test(v.data)) { const im = el('img'); im.src = v.data; im.alt = v.name; e.appendChild(im); }
        else { const fi = el('div', 'fm-file'); fi.insertAdjacentHTML('beforeend', SVG_FILE); fi.appendChild(el('div', null, v.name)); e.appendChild(fi); }
        if (editable) { const x = el('div', 'fm-cont-clear', '×'); x.title = 'Remove'; x.onclick = ev => { ev.stopPropagation(); setVal(ctx, o.f, ''); refreshAll(); }; e.appendChild(x); }
      };
      binds.push({ update });
      if (editable) {
        const insert = file => { if (!file) return; const rd = new FileReader(); rd.onload = () => { setVal(ctx, o.f, { name: file.name, type: file.type, size: file.size, data: rd.result }); last = null; refreshAll(); }; rd.readAsDataURL(file); };
        e.addEventListener('click', ev => { if (getVal(ctx, o.f) && getVal(ctx, o.f).data) return; const inp = el('input'); inp.type = 'file'; inp.onchange = () => insert(inp.files[0]); inp.click(); });
        e.addEventListener('dragover', ev => { ev.preventDefault(); e.classList.add('drag'); });
        e.addEventListener('dragleave', () => e.classList.remove('drag'));
        e.addEventListener('drop', ev => { ev.preventDefault(); e.classList.remove('drag'); insert(ev.dataTransfer.files[0]); });
      }
      return e;
    }
    /* ---------------- phone layout: the FileMaker layout re-flowed into one column ---------------- */
    // Objects keep their own look (theme + local styles); only their placement changes:
    // label + field pairs are stacked, two-column areas are read column by column,
    // buttons on the same line stay side by side, portals become lists.
    // phone list: each value gets the column title from the header as its label
    listObjs(L, part) {
      if (part._flowObjs) return part._flowObjs;
      const heads = [].concat(...L.parts.filter(p => p.kind !== 4).map(p => p.objs.filter(o => o.t === 'text' && (o.text || '').trim())));
      const out = part.objs.slice();
      for (const f of part.objs) {
        if (!['edit', 'popup'].includes(f.t)) continue;
        const h = heads.find(h => { const c = h.b[1] + h.b[3] / 2; return c >= f.b[1] - 4 && c <= f.b[1] + f.b[3] + 4; });
        if (h) out.push(Object.assign({}, h, { id: h.id, b: [f.b[0] - 18, f.b[1], 16, f.b[3]], hide: null }));
      }
      return (part._flowObjs = out);
    }
    flowObjs(objs, ctx, binds, part, W, top = false) {
      const col = el('div', 'fm-flowcol');
      const FIELD = new Set(['edit', 'popup', 'checkbox', 'container', 'webviewer']);
      const items = objs.map(o => ({ o, t: o.b[0], l: o.b[1], b: o.b[0] + o.b[2], r: o.b[1] + o.b[3], over: [] }));
      const area = i => (i.b - i.t) * (i.r - i.l);
      // 1. overlays: an object drawn inside another one (the "+" on a section bar)
      for (const a of items) {
        if (!['button', 'popover'].includes(a.o.t) || a.o.b[3] > 60 || a.o.b[2] > 40) continue;
        let host = null;
        for (const h of items) {
          if (h === a || !['text', 'group'].includes(h.o.t)) continue;
          if (a.t >= h.t - 2 && a.b <= h.b + 2 && a.l >= h.l - 2 && a.r <= h.r + 2 && area(h) > area(a) * 1.5 && (!host || area(h) < area(host))) host = h;
        }
        if (host) { a.host = host; host.over.push(a); }
      }
      const free = items.filter(i => !i.host);
      // 2. label + field pairs (label on the left on the same line, or just above)
      const used = new Set(); const pairs = new Map();
      const labels = free.filter(i => i.o.t === 'text' && (i.b - i.t) <= 34 && !i.over.length && !/\{\{/.test(i.o.text || ''));
      const fieldsList = free.filter(i => FIELD.has(i.o.t));
      // first pass: labels on the left, on the same line (the usual FileMaker form)
      for (const f of fieldsList) {
        const fc = Math.min(f.t + 11, (f.t + f.b) / 2);
        let best = null;
        for (const lb of labels) {
          if (used.has(lb)) continue;
          const lc = (lb.t + lb.b) / 2, gap = f.l - lb.r;
          if (Math.abs(lc - fc) < 10 && gap >= -70 && lb.l < f.l - 8 && gap < 200 && (!best || Math.abs(gap) < Math.abs(best.gap))) best = { lb, gap };
        }
        if (best) { used.add(best.lb); pairs.set(f, best.lb); }
      }
      // second pass: labels just above a field that still has none
      for (const f of fieldsList) {
        if (pairs.has(f) || f.o.t === 'webviewer') continue;
        let best = null;
        for (const lb of labels) {
          if (used.has(lb)) continue;
          const gap = f.t - lb.b;
          if (gap >= -2 && gap < 9 && Math.abs(lb.l - f.l) < 24 && (!best || gap < best.gap)) best = { lb, gap };
        }
        if (best) { used.add(best.lb); pairs.set(f, best.lb); }
      }
      const units = free.filter(i => !used.has(i)).map(i => {
        const lb = pairs.get(i);
        return { main: i, label: lb || null, t: Math.min(i.t, lb ? lb.t : i.t), l: Math.min(i.l, lb ? lb.l : i.l), b: Math.max(i.b, lb ? lb.b : i.b), r: Math.max(i.r, lb ? lb.r : i.r) };
      });
      // 3. reading order: full-width objects split the layout into bands, gutters split bands into columns
      const order = (us, width) => {
        if (us.length <= 1) return us;
        const wide = u => (u.r - u.l) > 0.7 * width;
        const sorted = us.slice().sort((a, b) => a.t - b.t || a.l - b.l);
        const out = []; let band = [];
        const flush = () => { if (band.length) { out.push(...splitCols(band)); band = []; } };
        for (const u of sorted) { if (wide(u)) { flush(); out.push(u); } else band.push(u); }
        flush(); return out;
      };
      const splitCols = band => {
        const iv = band.map(u => [u.l, u.r]).sort((a, b) => a[0] - b[0]); const merged = [];
        for (const [a, b] of iv) { if (merged.length && a <= merged[merged.length - 1][1] + 4) merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], b); else merged.push([a, b]); }
        if (merged.length <= 1) return band.slice().sort((a, b) => (Math.abs(a.t - b.t) < 8 ? a.l - b.l : a.t - b.t));
        // a "column" made only of one-line items next to each other (a toolbar) is kept in line order
        const cols = merged.map(([a, b]) => band.filter(u => u.l >= a - 0.5 && u.r <= b + 0.5));
        const sameRow = cols.every(c => c.length === 1) && band.every(u => Math.abs(u.t - band[0].t) < 12);
        if (sameRow) return band.slice().sort((a, b) => a.l - b.l);
        return [].concat(...cols.map((c, k) => order(c, merged[k][1] - merged[k][0])));
      };
      let ordered = order(units, W);
      // small buttons drawn just beside a portal (its "+") follow that portal
      const portals = ordered.filter(u => u.main.o.t === 'portal');
      const att = new Map();
      for (const u of ordered) {
        const o = u.main.o; if (u.label || !['button', 'popover'].includes(o.t) || o.b[3] > 44) continue;
        const pt = portals.find(p => u.l >= p.r - 44 && u.l <= p.r + 60 && u.t >= p.t - 4 && u.t <= p.b);
        if (pt) { if (!att.has(pt)) att.set(pt, []); att.get(pt).push(u); }
      }
      if (att.size) {
        const moved = new Set([].concat(...att.values()));
        ordered = [].concat(...ordered.filter(u => !moved.has(u)).map(u => att.has(u) ? [u, ...att.get(u).map(b => Object.assign(b, { t: u.b + 1000 }))] : [u]));
      }
      // command bars (search, RESULTS, record counter, delete, SAVE & CLOSE…): kept together on one line,
      // at the top of the record instead of wherever their column ends up
      if (top) {
        const isCmd = u => !u.label && !u.main.host && ((u.main.o.t === 'button' && u.main.o.b[2] <= 34 && (u.r - u.l) < 0.5 * W) || (u.main.o.t === 'text' && /\{\{/.test(u.main.o.text || '')) || (u.main.o.t === 'edit' && (u.r - u.l) <= 80));
        const cand = ordered.filter(isCmd).sort((a, b) => a.t - b.t);
        const rows = [];
        for (const u of cand) { const r = rows.find(r => Math.abs(r.t - u.t) < 14); if (r) r.items.push(u); else rows.push({ t: u.t, items: [u] }); }
        const bars = rows.filter(r => r.items.filter(u => u.main.o.t === 'button').length >= 2);
        if (bars.length) {
          const moved = new Set(); bars.forEach(r => { r.items.sort((a, b) => a.l - b.l); r.items.forEach(u => { u.t = r.t; moved.add(u); }); });
          const rest = ordered.filter(u => !moved.has(u));
          const t0 = bars[0].t; let at = rest.findIndex(u => u.t > t0 + 14 || (u.t >= t0 - 5 && !u.label && !FIELD.has(u.main.o.t))); if (at < 0) at = rest.length;
          ordered = [...rest.slice(0, at), ...[].concat(...bars.map(r => r.items)), ...rest.slice(at)];
          bars.forEach(r => r.items.forEach((u, i) => { u.cmd = true; if (i && rest.some(o => Math.abs(o.l - u.l) <= 6)) u.cmdBreak = true; }));   // a new layout column starts here: new line
        }
      }
      // 4. build the column: items on the same line (buttons, codes in a portal row) stay side by side
      const isInline = u => u.cmd || !u.label && u.main.o.t !== 'portal' && u.main.o.t !== 'group' && u.main.o.t !== 'webviewer' && (u.r - u.l) < 0.5 * W && !(u.main.o.t === 'text' && u.main.over.length);
      const syncs = []; const after = [];
      const build = (it, inline) => {
        const o = it.o; const e = this.renderObj(o, ctx, binds, part, 0); if (!e) return null;
        e.classList.add('fm-fl', 'fm-fl-' + o.t);
        const h = o.b[2], w = o.b[3];
        if (inline) e.style.width = Math.min(w, W) + 'px'; else e.style.width = '100%';
        if (o.t === 'edit') e.style.height = (h >= 30 ? Math.max(h, 64) : 36) + 'px';
        else if (o.t === 'popup') e.style.height = '36px';
        else if (o.t === 'button' || o.t === 'popover') { e.style.height = Math.max(h, 32) + 'px'; if (!inline) e.style.width = Math.min(w, W) + 'px'; }
        else if (o.t === 'checkbox') { e.style.height = 'auto'; e.style.minHeight = Math.max(h, 22) + 'px'; e.style.width = 'max-content'; e.style.minWidth = '24px'; }
        else if (o.t === 'text') { e.style.height = 'auto'; e.style.minHeight = (h <= 40 ? h : 0) + 'px'; }
        else if (o.t === 'webviewer') { e.style.height = 'auto'; e.style.aspectRatio = w + ' / ' + h; e.style.maxHeight = '62vh'; }
        else if (o.t === 'container') e.style.height = Math.max(Math.min(h, 360), 120) + 'px';
        else { e.style.height = 'auto'; }
        if (o.t === 'popover' && this.popover === o.id) after.push(o);
        if (!it.over.length) return e;
        const host = el('div', 'fm-flhost'); host.appendChild(e);
        for (const ov of it.over) {
          const oe = this.renderObj(ov.o, ctx, binds, part, 0); if (!oe) continue;
          oe.style.top = (ov.t - it.t) + 'px'; oe.style.width = ov.o.b[3] + 'px'; oe.style.height = ov.o.b[2] + 'px';
          if ((ov.l + ov.r) / 2 > (it.l + it.r) / 2) oe.style.right = (it.r - ov.r) + 'px'; else oe.style.left = (ov.l - it.l) + 'px';
          host.appendChild(oe);
        }
        e.style.minHeight = it.o.b[2] + 'px';
        return host;
      };
      let row = null, rowTop = null;
      const flushAfter = () => {
        for (const o of after.splice(0)) {
          const p = o.panel; const pe = el('div', 'fm-obj fm-popover-panel fm-popover fm-flpanel o_' + p.id);
          pe.appendChild(this.flowObjs(p.kids, ctx, binds, null, p.b[3])); col.appendChild(pe);
        }
      };
      for (const u of ordered) {
        const inl = isInline(u);
        if (!(inl && row && Math.abs(u.t - rowTop) < 12 && !!u.cmd === row._cmd && !u.cmdBreak)) { row = null; flushAfter(); }
        const node = build(u.main, inl); if (!node) continue;
        const mainEl = node.classList.contains('fm-flhost') ? node.firstChild : node;
        let unitEl;
        if (u.label) {
          unitEl = el('div', 'fm-flpair');
          const le = this.renderObj(u.label.o, ctx, binds, part, 0);
          if (le) { le.classList.add('fm-fl', 'fm-fllabel'); le.style.height = 'auto'; le.style.width = '100%'; unitEl.appendChild(le); }
          unitEl.appendChild(node);
        } else unitEl = node;
        if (inl) {
          if (!row) { row = el('div', 'fm-flrow' + (u.cmd ? ' fm-flcmd' : '')); row._cmd = !!u.cmd; rowTop = u.t; col.appendChild(row); }
          row.appendChild(unitEl);
        } else { col.appendChild(unitEl); }
        if (unitEl !== mainEl) syncs.push([unitEl, mainEl]);
      }
      flushAfter();
      // a field left alone on its line takes the whole width
      col.querySelectorAll(':scope > .fm-flrow').forEach(r => { if (r.children.length === 1 && /fm-fl-(edit|popup|container)/.test(r.firstChild.className)) r.firstChild.style.width = '100%'; });
      // a pair or a host disappears with its field (FileMaker "hide object when")
      binds.push({ update: () => {
        syncs.forEach(([u, m]) => u.classList.toggle('is-hidden', m.classList.contains('is-hidden')));
        col.querySelectorAll(':scope > .fm-flrow').forEach(r => r.classList.toggle('is-hidden', [...r.children].every(c => c.classList.contains('is-hidden'))));
      } });
      return col;
    }
    mkPortal(o, ctx, cls, binds) {
      const e = el('div', cls); const inner = el('div', 'fm-contents'); e.appendChild(inner);
      const rowH = o.b[2] / (o.rows || 1);
      let sig = null; let rowBinds = [];
      const update = () => {
        let recs = this.mode === 'find' ? [] : relatedRecs(ctx.to, [ctx.rec], o.to);
        const canCreate = this.mode === 'browse' && ctx.rec && creationKeys(ctx.to, ctx.rec, o.to);
        const s = recs.map(pk).join('|') + (canCreate ? '|+' : '');
        if (s !== sig) {
          sig = s; inner.innerHTML = ''; rowBinds = [];
          const rows = this.mode === 'find' ? [null] : recs.concat(canCreate ? [null] : []);
          rows.forEach((rec, i) => {
            const row = el('div', 'fm-row'); row.style.height = rowH + 'px';
            const rctx = rec ? { to: o.to, rec, win: this, parent: ctx } : { to: o.to, rec: null, win: this, parent: ctx, creating: true, req: ctx.req };
            const c2 = !rec && this.mode === 'browse' ? makeCreationCtx(ctx, o.to, rctx) : rctx;   // empty "creation" row: typing creates a related record
            if (this.flow) {
              if (!rec && this.mode === 'browse' && !(o.kids || []).some(k => k.f && this.canEdit(k, c2))) return;   // nothing to type there
              row.style.height = 'auto'; row.appendChild(this.flowObjs(o.kids || [], c2, rowBinds, null, o.b[3]));
            } else this.renderObjs(o.kids || [], row, c2, 0, rowBinds);
            inner.appendChild(row);
          });
          // FileMaker draws every visible portal row, even when it has no record
          if (!this.flow) for (let i = rows.length; i < (o.rows || 1); i++) { const r = el('div', 'fm-row'); r.style.height = rowH + 'px'; inner.appendChild(r); }
          if (this.flow && !inner.children.length) inner.appendChild(el('div', 'fm-row fm-flempty', '—'));
          inner.style.overflowY = rows.length > (o.rows || 1) ? 'auto' : 'hidden';
        }
        rowBinds.forEach(b => b.update());
      };
      binds.push({ update });
      return e;
    }
    /* ---------------- popovers ---------------- */
    togglePopover(o, btn) { this.popover = this.popover === o.id ? null : o.id; this.render(); }
    openPanel(o, btn, ctx, part, dy) {
      const p = o.panel; const host = btn.parentElement; if (!host) return;
      host.querySelectorAll(':scope > .fm-popover-panel').forEach(x => x.remove());
      const pe = el('div', 'fm-obj fm-popover-panel fm-popover o_' + p.id); place(pe, p.b, dy);
      const bx = o.b[1] + o.b[3] / 2 - p.b[1]; pe.style.setProperty('--arrow-x', bx + 'px');
      const pb = []; this.renderObjs(p.kids, pe, ctx, 0, pb);
      host.appendChild(pe); pb.forEach(b => b.update());
      this.binds.push(...pb);
      pe.addEventListener('mousedown', ev => ev.stopPropagation());
      pe.addEventListener('click', ev => ev.stopPropagation());
      const close = ev => { if (!pe.isConnected) { document.removeEventListener('mousedown', close); return; } if (!pe.contains(ev.target) && ev.target !== btn && !btn.contains(ev.target)) { document.removeEventListener('mousedown', close); if (document.activeElement && pe.contains(document.activeElement)) document.activeElement.blur(); this.popover = null; pe.remove(); } };
      setTimeout(() => document.addEventListener('mousedown', close), 0);
    }
    /* ---------------- find mode request bar ---------------- */
    renderReqBar(page) {
      if (this.requests.length <= 1 && !(this.requests[0] && this.requests[0].omit)) return;
      const bar = el('div', 'fm-reqbar'); bar.style.top = '160px'; bar.style.left = '652px';
      if (this.flow) { bar.style.position = 'relative'; bar.style.top = bar.style.left = 'auto'; bar.style.margin = '8px 12px'; }
      const prev = el('button', null, '‹'); const next = el('button', null, '›');
      prev.onclick = () => { if (this.reqIndex > 0) { this.reqIndex--; this.render(); } };
      next.onclick = () => { if (this.reqIndex < this.requests.length - 1) { this.reqIndex++; this.render(); } };
      bar.appendChild(prev); bar.appendChild(el('span', null, `Request ${this.reqIndex + 1} / ${this.requests.length}`)); bar.appendChild(next);
      const req = this.requests[this.reqIndex];
      const om = el('button', req.omit ? 'omit' : null, req.omit ? 'Omit' : 'Find'); om.title = 'Toggle Find / Omit';
      om.onclick = () => { req.omit = !req.omit; this.render(); }; bar.appendChild(om);
      const del = el('button', null, '−'); del.title = 'Delete request';
      del.onclick = () => { this.requests.splice(this.reqIndex, 1); if (!this.requests.length) this.requests.push({ c: {}, omit: false }); this.reqIndex = Math.min(this.reqIndex, this.requests.length - 1); this.render(); };
      bar.appendChild(del);
      if (this.flow && page.children[1]) page.insertBefore(bar, page.children[1]); else page.appendChild(bar);
    }
    refresh() { (this.binds || []).forEach(b => b.update()); }
    // Phones and tablets: scale the FileMaker layout to the screen width (pinch-zoom still works);
    // desktop browsers keep the layout at 100% like FileMaker.
    fit() {
      if (!this.page) return;
      const avail = this.root.clientWidth, need = this.L.width + 12;
      const z = !this.flow && FIT_SCREEN() && avail > 0 && avail < need ? Math.max(0.2, avail / need) : 1;
      this.page.style.zoom = z === 1 ? '' : String(z);
      this.root.classList.toggle('is-fitted', z !== 1);
    }
  }
  // section bars (light text on a dark band): text centred on the band, as in FileMaker
  function markBars(root) {
    root.querySelectorAll('.fm-text_box').forEach(e => {
      if (e.classList.contains('fm-bar')) return;
      const tx = e.querySelector('.fm-tx'); if (!tx || !tx.textContent.trim() || tx.textContent.includes('\n')) return;
      let cs = getComputedStyle(e), m = cs.backgroundColor.match(/[\d.]+/g); if (!m) return;
      if (m.length > 3 && +m[3] < 0.5 && e.closest('.fm-part')) { m = getComputedStyle(e.closest('.fm-part')).backgroundColor.match(/[\d.]+/g); if (!m) return; }
      const [r, g, b, a = 1] = m.map(Number); const c = getComputedStyle(tx).color.match(/[\d.]+/g).map(Number);
      if (a < 0.5 || (r + g + b) / 3 > 160 || (c[0] + c[1] + c[2]) / 3 < 190) return;
      if (e.offsetHeight > 40) return;
      e.classList.add('fm-bar');
    });
  }
  const FIT_SCREEN = () => window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 760;
  const PHONE = () => window.innerWidth < 760;          // phones: one-column layout
  let fitTimer = null;
  window.addEventListener('resize', () => { clearTimeout(fitTimer); fitTimer = setTimeout(() => WINS.forEach(w => { if (w.flow !== PHONE()) w.render(); else w.fit(); }), 150); });
  function makeCreationCtx(parentCtx, to, holder) {
    // context for the empty last portal row: reading gives '', writing creates the related record
    const c = { to, win: parentCtx.win, parent: parentCtx, creating: true };
    Object.defineProperty(c, 'rec', { get: () => holder.rec, set: v => { holder.rec = v; }, enumerable: true });
    return c;
  }
  // patch setVal to support creation rows
  const _setVal = setVal;
  setVal = function (ctx, ref, value) {
    if (ctx.creating && !ctx.rec && !ctx.req) {
      const [to] = splitRef(ref);
      const keys = creationKeys(ctx.parent.to, ctx.parent.rec, ctx.to);
      if (!keys) return false;
      const rec = newRecord(baseOf(ctx.to), keys); ctx.rec = rec;
      return _setVal({ to: ctx.to, rec, win: ctx.win }, ref, value);
    }
    return _setVal(ctx, ref, value);
  };

  function refreshAll(except) { WINS.forEach(w => w.refresh()); }
  function updateTitle(w) { document.title = 'DES 2027 – ' + (w.mode === 'find' ? 'Advanced Search' : w.layout.replace(/_/g, ' ')); }

  /* ================================================================ scripts */
  const maxOf = (recs, f) => { const ns = recs.map(r => num(r[f])).filter(n => !isNaN(n)); return ns.length ? Math.max(...ns) : NaN; };
  function openCard(layout, found, index, opts) {
    const w = new Win(Object.assign({ layout, found, index, card: true }, opts || {}));
    w.takeSnap(opts && opts.isNew); w.render(); return w;
  }
  async function newChild(win, table, childTO, fkField, numField, layout, winName) {
    if (!(await win.commit())) return;
    const asset = win.current(); if (!asset) return;
    const related = relatedRecs(win.L.to, [asset], childTO);
    const mx = maxOf(related, numField);
    const rec = newRecord(table, { [fkField]: pk(asset), [numField]: isNaN(mx) ? 1 : mx + 1 });
    win.render();
    openCard(layout, [rec], 0, { name: winName, width: 1100, height: 750, parent: win, isNew: true });
  }
  const SCRIPTS = {
    'New Activity': win => newChild(win, 'ACTIVITY', 'ACTIVITY', 'fk_Object', 'Activity_Number', 'Activity Detail', 'New Activity'),
    'New Digital Resource': win => newChild(win, 'DIGITAL_RESOURCE', 'DIGITAL_RESOURCE', 'fk_Heritage_Asset', 'Digital_Resource_Number', 'DIGITAL_RESOURCE', 'New Digital Resource'),
    'New Restoration': win => newChild(win, 'RESTORATION', 'RESTORATION', 'fk_Heritage_Asset', 'Restoration_Number', 'RESTORATION', 'Restoration Detail'),
    'Close Activity Detail': win => win.close(),
    'Close Digital Resource': win => win.close(),
    async 'Delete Activity'(win) {
      const ch = await dialog('Delete Activity', 'Are you sure you want to delete this activity?¶¶This action cannot be undone', ['Annulla', 'Elimina']);
      if (ch !== 2) return;
      const r = win.current(); if (r) deleteRecord('ACTIVITY', r);
      win.close(true);
    },
    async 'Delete Heritage Asset'(win) {
      const r = win.current(); if (!r) return;
      const ctx = win.ctx(r);
      if (relatedRecs('HERITAGE_ASSET', [r], 'ACTIVITY').length > 0) { await dialog('Cannot Delete Heritage Asset', 'This Heritage Asset has related activities. Please delete the associated activities before deleting the Heritage Asset.', ['OK']); return; }
      if (relatedRecs('HERITAGE_ASSET', [r], 'DIGITAL_RESOURCE').length > 0) { await dialog('Cannot Delete Heritage Asset', 'This Heritage Asset has related Digital Resources.¶Please delete the associated Digital Resources before deleting the Heritage Asset.', ['OK', 'Annulla']); return; }
      if (relatedRecs('HERITAGE_ASSET', [r], 'RESTORATION').length > 0) { await dialog('Cannot Delete Heritage Asset', 'This Heritage Asset has related Restoration records. Please delete the associated Restoration records before deleting the Heritage Asset', ['OK']); return; }
      const ch = await dialog('Delete Heritage Asset', 'Are you sure you want to permanently delete this Heritage Asset?\nThis action cannot be undone', ['Annulla', 'Elimina']);
      if (ch !== 2) return;
      deleteRecord('HERITAGE_ASSET', r); win.snap = null; win.render();
    },
    async 'Delete Digital Resource'(win) {
      const r = win.current(); if (!r) return;
      if (relatedRecs('DIGITAL_RESOURCE', [r], 'DIGITAL_RESOURCE_DERIVED').length > 0) { await dialog('Cannot Delete Digital Resource', 'This Digital Resource has related derived models. Please remove or reassign the associated resources before deleting it', ['OK']); return; }
      const ch = await dialog('Delete Digital Resource', 'Are you sure you want to delete this Digital Resource?¶¶This action cannot be undone', ['Annulla', 'Elimina']);
      if (ch !== 2) return;
      deleteRecord('DIGITAL_RESOURCE', r); win.close(true);
    },
    async 'Delete Restoration'(win) {
      const ch = await dialog('Delete Restoration', 'Are you sure you want to delete this Restoration? This action cannot be undone', ['Cancel', 'Delete']);
      if (ch !== 2) return;
      const r = win.current(); if (r) deleteRecord('RESTORATION', r);
      win.close(true);
    },
    async 'Add Restoration Activity'(win) {
      const r = win.current(); if (!r) return;
      newRecord('RESTORATION_ACTIVITY', { fk_Restoration: pk(r) }); refreshAll();
    },
    async 'Add Restoration Digital Resource'(win) {
      const r = win.current(); if (!r) return;
      newRecord('RESTORATION_DIGITAL_RESOURCE', { fk_Restoration: pk(r) }); refreshAll();
    },
    async 'Open Restoration Activity'(win, ctx) {
      const id = str(getVal(ctx, 'RESTORATION_ACTIVITY::fk_Activity'));
      const rec = byPk('ACTIVITY', id);
      if (!rec) { await dialog('Activity Not Found', 'The selected Activity could not be found', ['OK']); return; }
      if (!(await win.commit())) return;
      openCard('Activity Detail', [rec], 0, { name: 'Activity from Restoration', parent: win });
    },
    async 'Open Restoration Digital Resource'(win, ctx) {
      const id = str(getVal(ctx, 'RESTORATION_DIGITAL_RESOURCE::fk_Digital_Resource'));
      const rec = byPk('DIGITAL_RESOURCE', id);
      if (!rec) { await dialog('Digital Resource Not Found', 'The selected Digital Resource could not be found', ['OK']); return; }
      if (!(await win.commit())) return;
      openCard('DIGITAL_RESOURCE', [rec], 0, { name: 'Digital Resource from Restoration', parent: win });
    },
    async 'Remove Restoration Activity Link'(win, ctx) {
      const ch = await dialog('Remove Activity Link', 'Are you sure you want to remove this Activity from the Restoration? The original Activity will not be deleted', ['Cancel', 'Remove']);
      if (ch !== 2 || !ctx.rec) return;
      deleteRecord('RESTORATION_ACTIVITY', ctx.rec); refreshAll();
    },
    async 'Remove Restoration Digital Resource Link'(win, ctx) {
      const ch = await dialog('Remove Digital Resource Link', 'Are you sure you want to remove this Digital Resource from the Restoration? The original Digital Resource will not be deleted', ['Cancel', 'Remove']);
      if (ch !== 2 || !ctx.rec) return;
      deleteRecord('RESTORATION_DIGITAL_RESOURCE', ctx.rec); refreshAll();
    },
    async 'Quick_Search'(win) {
      if (!(await win.commit())) return;
      const q = DB.globals['HERITAGE_ASSET::g_Quick_Search'] || '';
      const res = quickFind('Data_Entry_Sheet', q);
      if (!res.length) { await dialog('', 'No records match this find criteria.', ['OK']); return; }
      win.found = res; win.index = 0; win.layout = 'Search_Results'; win.render();
    },
    async 'Reset_Search'(win) {
      DB.globals['HERITAGE_ASSET::g_Quick_Search'] = ''; persist();
      const cur = win.current();
      win.found = DB.data.HERITAGE_ASSET.slice(); win.index = Math.max(0, win.found.indexOf(cur)); win.render();
    },
    async 'Open_Advanced_Search'(win) {
      if (!(await win.commit())) return;
      win.prevFound = { found: win.found, index: win.index };
      win.layout = 'Advanced_Search'; win.mode = 'find'; win.requests = [{ c: {}, omit: false }]; win.reqIndex = 0; win.popover = null; win.render();
    },
    async 'Execute_Advanced_Search'(win) {
      if (win.mode !== 'find') { win.layout = 'Search_Results'; win.render(); return; }
      if (document.activeElement) document.activeElement.blur();
      const res = performFind(win.L.to, win.requests);
      if (res === null) { await dialog('', 'There are no valid criteria in this request. Enter valid criteria and try again.', ['OK']); return; }
      if (!res.length) {
        const ch = await dialog('', 'No records match this set of find requests.', ['Modify Find', 'Cancel']);
        if (ch === 1) return;
        win.mode = 'browse'; win.found = win.prevFound ? win.prevFound.found : DB.data.HERITAGE_ASSET.slice(); win.index = win.prevFound ? win.prevFound.index : 0;
        win.layout = 'Data_Entry_Sheet'; win.popover = null; win.render(); return;
      }
      win.mode = 'browse'; win.found = res; win.index = 0; win.layout = 'Search_Results'; win.popover = null; win.render();
    },
    async 'Cancel_Advanced_Search'(win) {
      win.mode = 'browse'; win.popover = null;
      if (win.prevFound) { win.found = win.prevFound.found; win.index = win.prevFound.index; }
      win.layout = 'Data_Entry_Sheet'; win.render();
    },
    async 'Reset_Advanced_Search'(win) {
      win.mode = 'find'; win.requests = [{ c: {}, omit: false }]; win.reqIndex = 0; win.render();
    },
    async 'Search_OR'(win) {
      if (win.mode !== 'find') return;
      if (document.activeElement) document.activeElement.blur();
      win.requests.push({ c: {}, omit: false }); win.reqIndex = win.requests.length - 1; win.render();
    },
    async 'Search_NOT'(win) {
      if (win.mode !== 'find') return;
      if (document.activeElement) document.activeElement.blur();
      win.requests.push({ c: {}, omit: true }); win.reqIndex = win.requests.length - 1; win.render();
    },
  };
  async function runScript(name, win, ctx) {
    const fn = SCRIPTS[name];
    if (!fn) { console.warn('script not implemented', name); return; }
    try { await fn(win, ctx || win.ctx()); } catch (err) { console.error(err); dialog('', 'Script error in “' + name + '”: ' + err.message); }
  }
  async function runAction(o, win, ctx) {
    if (o.script) return runScript(o.script, win, ctx);
    const st = o.step; if (!st) return;
    switch (st.step) {
      case 'Vai al record correlato': { // Go to Related Record (show only related, new card window)
        if (!ctx.rec) return;
        if (!(await win.commit())) return;
        const parentCtx = ctx.parent || win.ctx();
        const all = relatedRecs(parentCtx.to, [parentCtx.rec], st.to);
        const i = Math.max(0, all.indexOf(ctx.rec));
        openCard(st.layout, all, i, { name: st.winName, width: 1100, height: 750, parent: win });
        return;
      }
      case 'Vai a Record/Richiesta/Pagina':
        if (st.records === 'Precedente') return win.goto(win.index - 1);
        if (st.records === 'Successivo') return win.goto(win.index + 1);
        return;
      case 'Nuovo record/richiesta': {
        if (!(await win.commit())) return;
        const r = newRecord(win.table);
        win.found.push(r); win.index = win.found.length - 1; win.takeSnap(true); win.render();
        const first = win.root.querySelector('.fm-edit_box:not(.ro) > .fm-in'); if (first) first.focus();
        return;
      }
      case 'Vai al formato': {
        if (o.label === 'OPEN' && ctx.rowIndex != null) win.index = ctx.rowIndex;
        await win.goLayout(st.layout); return;
      }
      case 'Imposta campo': { setVal(ctx, st.field, ''); refreshAll(); return; }
      case 'Apri URL': {
        const url = str(getVal(ctx, st.field)).trim();
        if (!url) return;
        window.open(/^[a-z]+:/i.test(url) ? url : 'https://' + url, '_blank', 'noopener');
        return;
      }
      case 'Esporta contenuto campo': {
        const v = getVal(ctx, st.field);
        if (!v || !v.data) { await dialog('', 'There is no file in this field to export.', ['OK']); return; }
        const a = el('a'); a.href = v.data; a.download = v.name || 'file'; document.body.appendChild(a); a.click(); a.remove();
        return;
      }
      default: console.warn('step not implemented', st.step);
    }
  }

  /* ================================================================ Excel / CSV import & export */
  const IMPORT_TABLES = {
    HERITAGE_ASSET: { layout: 'Data_Entry_Sheet', key: 'Heritage Asset ID', names: ['heritage asset', 'heritage assets', 'beni', 'bene', 'asset', 'assets'] },
    ACTIVITY: { layout: 'Activity Detail', parent: 'fk_Object', num: 'Activity_Number', code: 'A-', names: ['activity', 'activities', 'attivita', 'attività'] },
    DIGITAL_RESOURCE: { layout: 'DIGITAL_RESOURCE', parent: 'fk_Heritage_Asset', num: 'Digital_Resource_Number', code: 'DR-', names: ['digital resource', 'digital resources', 'risorse digitali', 'risorsa digitale', 'dr'] },
    RESTORATION: { layout: 'RESTORATION', parent: 'fk_Heritage_Asset', num: 'Restoration_Number', code: 'R-', names: ['restoration', 'restorations', 'restauro', 'restauri'] },
  };
  const LINK_COL = 'Heritage Asset ID';
  // extra link columns for DIGITAL_RESOURCE (codes are resolved inside the same heritage asset)
  const DR_LINKS = { 'Activity_Code': { field: 'fk_Activity', table: 'ACTIVITY', num: 'Activity_Number' },
                     'Related_Digital_Resource_Code': { field: 'Related_Digital_Resource', table: 'DIGITAL_RESOURCE', num: 'Digital_Resource_Number' } };
  const normH = s => fold(String(s ?? '')).replace(/[^a-z0-9]+/g, '');
  const importable = (table, f) => f && f.kind === 'Normal' && !f.global && f.type !== 'Binary' && (f.auto == null || f.auto === 'SerialNumber') && !/^fk_|^ChiavePrimaria$/.test(f.name)
    && !(table === 'DIGITAL_RESOURCE' && f.name === 'Related_Digital_Resource');

  // fields shown on the table's own layout, in reading order, with the label placed next to each field
  const layoutInfo = {};
  function tableLayoutInfo(table) {
    if (layoutInfo[table]) return layoutInfo[table];
    const L = S.layouts[IMPORT_TABLES[table].layout]; const fields = []; const labels = {}; const seen = new Set(); const widgets = {};
    const scan = (objs, ox, oy) => {
      const texts = objs.filter(o => o.t === 'text' && o.text && !o.text.includes('{{'));
      for (const o of objs) {
        const ax = ox + o.b[1], ay = oy + o.b[0];
        if (o.f && (o.t === 'edit' || o.t === 'popup' || o.t === 'checkbox')) {
          const [to, name] = splitRef(o.f);
          if (baseOf(to) === table && to === L.to) {
            if (!seen.has(name)) { seen.add(name); fields.push({ name, y: ay, x: ax }); }
            widgets[name] = widgets[name] || o;
            const cy = o.b[0] + o.b[2] / 2; let best = null;
            for (const t of texts) {
              const dy = Math.abs(t.b[0] + t.b[2] / 2 - cy), gap = o.b[1] - (t.b[1] + t.b[3]);
              if (dy < 9 && gap >= -4 && gap < 170 && (!best || gap < best.gap)) best = { gap, t };
            }
            if (best) labels[normH(best.t.text)] = labels[normH(best.t.text)] || name;
          }
        }
        if (o.kids) scan(o.kids, o.t === 'portal' ? NaN : ax, o.t === 'portal' ? NaN : ay);
        if (o.panel) scan(o.panel.kids, o.panel.b[1], o.panel.b[0]);
      }
    };
    L.parts.forEach(p => scan(p.objs, 0, 0));
    fields.sort((a, b) => (Math.round(a.y / 12) - Math.round(b.y / 12)) || (a.x - b.x));
    return (layoutInfo[table] = { fields: fields.map(f => f.name).filter(n => importable(table, fdef(table, n))), labels, widgets });
  }
  function templateColumns(table) {
    const cfg = IMPORT_TABLES[table]; let cols = tableLayoutInfo(table).fields.slice();
    if (table === 'HERITAGE_ASSET') {   // reading order of the Heritage Asset block: left column, right column, then the viewer URLs
      const first = ['Heritage Asset ID', 'Asset Name', 'Catalogue Number', 'link_Catalogo_Generale', 'Category', 'Autor', 'Title', 'Date', 'Dimension cm',
        'Location', 'Site', 'Origin', 'Material', 'Tecnique', 'Original artwork', 'Conservation Status', 'On Loan', 'Loan Date', 'Loan Location', 'NOTE',
        'Model 3D URL', '3D_model_Rights', 'ICCD_Image_URL', 'ICCD_Image_Rights'];
      cols = first.filter(c => cols.includes(c)).concat(cols.filter(c => !first.includes(c)));
    }
    if (cfg.key) cols = [cfg.key].concat(cols.filter(c => c !== cfg.key));
    if (cfg.parent) cols = [LINK_COL, cfg.num].concat(cols.filter(c => c !== cfg.num));
    if (table === 'DIGITAL_RESOURCE') cols.splice(2, 0, 'Activity_Code', 'Related_Digital_Resource_Code');
    return cols;
  }
  // header text -> target column name for a table (or null)
  function mapHeader(table, h) {
    // FileMaker exports related fields as "TABLE::Field": keep the table name apart
    let prefix = ''; const hs = String(h ?? '');
    if (hs.includes('::')) { prefix = hs.slice(0, hs.lastIndexOf('::')).trim(); h = hs.slice(hs.lastIndexOf('::') + 2); }
    const n = normH(h); if (!n) return null;
    const cfg = IMPORT_TABLES[table];
    if (prefix && baseOf(prefix) === 'HERITAGE_ASSET' && table !== 'HERITAGE_ASSET' && n === normH(LINK_COL)) return LINK_COL;
    if (prefix && table === 'DIGITAL_RESOURCE' && n === 'digitalresourcecode' && prefix !== 'DIGITAL_RESOURCE') return 'Related_Digital_Resource_Code';
    if (prefix && baseOf(prefix) !== table && baseOf(prefix) !== 'HERITAGE_ASSET' && !(table === 'DIGITAL_RESOURCE' && n === 'activitycode')) return null;
    if (cfg.parent && (n === normH(LINK_COL) || n === 'heritageasset' || n === 'haid')) return LINK_COL;
    if (table === 'DIGITAL_RESOURCE') {
      if (['activitycode', 'activity', 'attivita', 'fkactivity'].includes(n)) return 'Activity_Code';
      if (['relateddigitalresourcecode', 'relateddigitalresource', 'derivedfrom', 'relateddr'].includes(n)) return 'Related_Digital_Resource_Code';
    }
    for (const f of S.tables[table]) if (normH(f.name) === n && importable(table, f)) return f.name;
    const lab = tableLayoutInfo(table).labels[n];
    if (lab && importable(table, fdef(table, lab))) return lab;
    return null;
  }
  function guessTable(sheet) {
    const n = normH(sheet.name);
    for (const [t, c] of Object.entries(IMPORT_TABLES)) if (normH(t) === n || c.names.some(x => normH(x) === n)) return t;
    const hdr = headerRow(sheet).cells; let best = null, score = 0;
    for (const t of Object.keys(IMPORT_TABLES)) {
      const sc = hdr.filter(h => mapHeader(t, h)).length - (IMPORT_TABLES[t].parent && !hdr.some(h => mapHeader(t, h) === LINK_COL) ? 3 : 0);
      if (sc > score) { score = sc; best = t; }
    }
    return score >= 2 ? best : '';
  }
  function headerRow(sheet) {
    const i = sheet.rows.findIndex(r => r && r.some(v => v !== undefined && v !== null && String(v).trim() !== ''));
    return { index: i, cells: i < 0 ? [] : sheet.rows[i].map(v => v == null ? '' : String(v).trim()) };
  }
  const isBlank = v => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
  function convertCell(table, name, v, warn) {
    const f = fdef(table, name); if (!f) return v;
    if (v instanceof Date) return fmtDate(v);
    if (typeof v === 'boolean') v = v ? 'Yes' : '';
    if (f.type === 'Date') {
      const d = parseDate(String(v)); if (d) return fmtDate(d);
      warn(`“${name}”: “${v}” is not a valid date, kept as text`); return String(v).trim();
    }
    if (typeof v === 'number') return f.type === 'Number' ? v : String(v);
    v = String(v).replace(/\r\n/g, '\r').replace(/\n/g, '\r').trim();
    const w = tableLayoutInfo(table).widgets[name];
    if (w && w.vl && S.valuelists[w.vl] && S.valuelists[w.vl].type === 'custom') {
      const vals = S.valuelists[w.vl].values;
      const hit = vals.find(x => fold(x) === fold(v)); if (hit) return hit;
      if (w.t === 'checkbox' && vals.length === 1 && /^(si|sì|yes|y|x|1|true|vero)$/i.test(v)) return vals[0];
      if (w.t === 'checkbox' && /^(no|n|0|false|falso)$/i.test(v)) return '';
    }
    if (f.type === 'Number' && /^-?\d+([.,]\d+)?$/.test(v)) return num(v);
    return v;
  }
  function codeNumber(code, prefix) {
    const s = String(code ?? '').trim(); if (!s) return null;
    const m = s.match(new RegExp('^(?:' + prefix.replace('-', '\\-?') + ')?\\s*0*(\\d+)$', 'i'));
    return m ? +m[1] : null;
  }

  function runImport(plan, mode) {
    const order = ['HERITAGE_ASSET', 'ACTIVITY', 'DIGITAL_RESOURCE', 'RESTORATION'];
    const report = {}; const warnings = [];
    const pendingLinks = [];
    for (const table of order) {
      for (const job of plan.filter(j => j.table === table)) {
        const cfg = IMPORT_TABLES[table]; const rep = report[table] = report[table] || { added: 0, updated: 0, skipped: 0 };
        const { index, cells } = headerRow(job.sheet);
        const cols = cells.map(h => mapHeader(table, h));
        for (let ri = index + 1; ri < job.sheet.rows.length; ri++) {
          const row = job.sheet.rows[ri] || []; const line = `${job.sheet.name} row ${ri + 1}`;
          if (row.every(isBlank)) continue;
          const val = c => { const i = cols.indexOf(c); return i < 0 ? undefined : row[i]; };
          const warn = m => warnings.push(`${line}: ${m}`);
          let rec = null, isNew = false;
          if (table === 'HERITAGE_ASSET') {
            const id = isBlank(val(cfg.key)) ? '' : String(val(cfg.key)).trim();
            rec = id ? DB.data.HERITAGE_ASSET.find(r => str(r[cfg.key]) === id) : null;
            if (rec && mode !== 'update') { rep.skipped++; warn(`Heritage Asset ID “${id}” already exists (skipped)`); continue; }
            if (!rec) { rec = newRecord('HERITAGE_ASSET', id ? { [cfg.key]: id } : {}); isNew = true; if (id) noteSerial('HERITAGE_ASSET', cfg.key, id); }
          } else {
            const hid = isBlank(val(LINK_COL)) ? '' : String(val(LINK_COL)).trim();
            const asset = hid && DB.data.HERITAGE_ASSET.find(r => str(r[LINK_COL]) === hid);
            if (!asset) { rep.skipped++; warn(hid ? `Heritage Asset ID “${hid}” not found (skipped)` : 'missing Heritage Asset ID (skipped)'); continue; }
            const siblings = DB.data[table].filter(r => r[cfg.parent] === pk(asset));
            let n = codeNumber(val(cfg.num), cfg.code);
            rec = n != null ? siblings.find(r => num(r[cfg.num]) === n) : null;
            if (rec && mode !== 'update') { rep.skipped++; warn(`${cfg.code}${pad(n)} already exists for ${hid} (skipped)`); continue; }
            if (!rec) {
              if (n == null) { const mx = maxOf(siblings, cfg.num); n = isNaN(mx) ? 1 : mx + 1; }
              rec = newRecord(table, { [cfg.parent]: pk(asset), [cfg.num]: n }); isNew = true;
            }
            if (table === 'DIGITAL_RESOURCE') for (const lc of Object.keys(DR_LINKS)) if (!isBlank(val(lc))) pendingLinks.push({ rec, asset, lc, v: val(lc), line });
          }
          cols.forEach((c, ci) => {
            if (!c || c === LINK_COL || c === cfg.num || c === cfg.key || DR_LINKS[c]) return;
            if (isBlank(row[ci])) return;                        // empty cells never erase existing values
            rec[c] = convertCell(table, c, row[ci], warn);
            noteSerial(table, c, rec[c]);
          });
          touch(table, rec);
          if (isNew) rep.added++; else rep.updated++;
        }
      }
    }
    // resolve A-xx / DR-xx codes once every row exists
    for (const p of pendingLinks) {
      const L = DR_LINKS[p.lc]; const n = codeNumber(p.v, L.table === 'ACTIVITY' ? 'A-' : 'DR-');
      const fk = L.table === 'ACTIVITY' ? 'fk_Object' : 'fk_Heritage_Asset';
      const target = n != null && DB.data[L.table].find(r => r[fk] === pk(p.asset) && num(r[L.num]) === n && r !== p.rec);
      if (target) p.rec[L.field] = pk(target); else warnings.push(`${p.line}: ${p.lc} “${p.v}” not found for this heritage asset`);
    }
    persist();
    return { report, warnings };
  }

  function importDialog(sheets, fileName) {
    return new Promise(res => {
      const back = el('div', 'fm-dlg-back'); const box = el('div', 'fm-dlg fm-imp'); back.appendChild(box);
      box.appendChild(el('h3', null, 'Import from Excel / CSV'));
      box.appendChild(el('p', 'sub', `“${fileName}” – choose which table each sheet goes into. Columns are matched by field name or by the label shown in the layout.`));
      const rowsEl = el('div', 'imp-sheets'); box.appendChild(rowsEl);
      const choices = [];
      sheets.forEach(sh => {
        const { index, cells } = headerRow(sh);
        const n = index < 0 ? 0 : sh.rows.slice(index + 1).filter(r => r && !r.every(isBlank)).length;
        const wrap = el('div', 'imp-sheet'); rowsEl.appendChild(wrap);
        const head = el('div', 'imp-head'); wrap.appendChild(head);
        head.appendChild(el('b', null, sh.name)); head.appendChild(el('span', 'imp-n', `${n} row${n === 1 ? '' : 's'}`));
        const sel = el('select'); sel.appendChild(new Option('— do not import —', ''));
        Object.keys(IMPORT_TABLES).forEach(t => sel.appendChild(new Option(t, t)));
        sel.value = n ? guessTable(sh) : ''; head.appendChild(sel);
        const cols = el('div', 'imp-cols'); wrap.appendChild(cols);
        const draw = () => {
          cols.innerHTML = ''; const t = sel.value; if (!t) return;
          const hits = cells.filter(Boolean).map(h => [h, mapHeader(t, h)]);
          hits.forEach(([h, m]) => { const c = el('span', m ? 'ok' : 'no', m && normH(m) !== normH(h) ? `${h} → ${m}` : h); c.title = m ? 'imported into ' + m : 'not recognised: ignored'; cols.appendChild(c); });
          if (IMPORT_TABLES[t].parent && !hits.some(x => x[1] === LINK_COL)) cols.appendChild(el('div', 'imp-warn', `A “${LINK_COL}” column is required to link these rows to their heritage asset.`));
        };
        sel.onchange = draw; draw();
        choices.push({ sheet: sh, sel });
      });
      const modeWrap = el('div', 'imp-mode'); box.appendChild(modeWrap);
      const mk = (v, t, chk) => { const l = el('label'); const r = el('input'); r.type = 'radio'; r.name = 'impmode'; r.value = v; r.checked = chk; l.appendChild(r); l.appendChild(document.createTextNode(' ' + t)); modeWrap.appendChild(l); return r; };
      mk('add', 'Add new records only (existing codes are skipped)', true);
      const upd = mk('update', 'Add new records and update existing ones with the same code (empty cells keep the current value)', false);
      const bar = el('div', 'btns'); box.appendChild(bar);
      const cancel = el('button', null, 'Cancel'); const go = el('button', 'def', 'Import');
      bar.appendChild(cancel); bar.appendChild(go);
      cancel.onclick = () => { back.remove(); res(null); };
      go.onclick = () => {
        const plan = choices.filter(c => c.sel.value).map(c => ({ sheet: c.sheet, table: c.sel.value }));
        if (!plan.length) return;
        back.remove(); res({ plan, mode: upd.checked ? 'update' : 'add' });
      };
      document.body.appendChild(back);
    });
  }
  async function importSpreadsheet() {
    const inp = el('input'); inp.type = 'file'; inp.accept = '.xlsx,.csv,.txt,.tsv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv';
    inp.onchange = async () => {
      const file = inp.files[0]; if (!file) return;
      let sheets;
      try { sheets = (await XLSXLite.read(file)).filter(s => s.rows.some(r => r && !r.every(isBlank))); }
      catch (err) { dialog('Import from Excel / CSV', 'The file could not be read.\n' + err.message); return; }
      if (!sheets.length) { dialog('Import from Excel / CSV', 'The file is empty.'); return; }
      const ch = await importDialog(sheets, file.name); if (!ch) return;
      const { report, warnings } = runImport(ch.plan, ch.mode);
      await idbPut('db', DB); restart();
      const lines = Object.entries(report).map(([t, r]) => `${t}: ${r.added} added, ${r.updated} updated, ${r.skipped} skipped`);
      let msg = lines.join('\n') || 'Nothing imported.';
      if (warnings.length) msg += `\n\nNotes (${warnings.length}):\n` + warnings.slice(0, 12).join('\n') + (warnings.length > 12 ? `\n… and ${warnings.length - 12} more` : '');
      dialog('Import completed', msg);
    };
    inp.click();
  }
  function sheetFor(table, withData) {
    const cols = templateColumns(table); const cfg = IMPORT_TABLES[table];
    const rows = [cols];
    if (withData) for (const r of DB.data[table]) {
      const asset = cfg.parent ? byPk('HERITAGE_ASSET', r[cfg.parent]) : null;
      rows.push(cols.map(c => {
        if (c === LINK_COL && cfg.parent) return asset ? str(asset[LINK_COL]) : '';
        if (c === 'Activity_Code') { const a = byPk('ACTIVITY', r.fk_Activity); return a ? CALC['ACTIVITY::Activity_Code'](a) : ''; }
        if (c === 'Related_Digital_Resource_Code') { const d = byPk('DIGITAL_RESOURCE', r.Related_Digital_Resource); return d ? CALC['DIGITAL_RESOURCE::Digital_Resource_Code'](d) : ''; }
        const v = r[c]; return typeof v === 'object' && v ? (v.name || '') : (v ?? '');
      }));
    }
    const lists = {};
    cols.forEach((c, i) => { const w = tableLayoutInfo(table).widgets[c]; const vl = w && w.vl && S.valuelists[w.vl];
      if (vl && vl.type === 'custom' && !vl.values.some(v => v.includes(','))) lists[i] = vl.values; });
    return { name: table, rows, lists, widths: cols.map(c => Math.min(40, Math.max(12, c.length + 4))) };
  }
  const TEMPLATE_HELP = [
    ['DES 2027 – import template'],
    [''],
    ['Fill one row per record in the HERITAGE_ASSET, ACTIVITY, DIGITAL_RESOURCE and RESTORATION sheets, then use ≡ → Import from Excel / CSV.'],
    ['HERITAGE_ASSET: leave “Heritage Asset ID” empty to get the next automatic code (HA-0001, HA-0002 …).'],
    ['ACTIVITY / DIGITAL_RESOURCE / RESTORATION: “Heritage Asset ID” links the row to its asset (it must exist in the app or in this file).'],
    ['Activity_Number / Digital_Resource_Number / Restoration_Number: leave empty for the next number of that asset.'],
    ['DIGITAL_RESOURCE: Activity_Code (e.g. A-01) and Related_Digital_Resource_Code (e.g. DR-01) refer to records of the same asset.'],
    ['Dates: dd/mm/yyyy or Excel dates. Columns can be removed or reordered; unknown columns are ignored.'],
  ];
  function downloadBlob(name, blob) {
    const a = el('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function exportTemplate() {
    const sheets = Object.keys(IMPORT_TABLES).map(t => sheetFor(t, false));
    sheets.push({ name: 'Instructions', rows: TEMPLATE_HELP, widths: [120] });
    downloadBlob('DES_2027-import-template.xlsx', XLSXLite.write(sheets));
  }
  function exportExcel() {
    downloadBlob('DES_2027-' + stamp() + '.xlsx', XLSXLite.write(Object.keys(IMPORT_TABLES).map(t => sheetFor(t, true))));
  }

  /* ================================================================ evaluation questionnaire (Google Forms) */
  const SURVEY_URL = 'https://docs.google.com/forms/d/e/1FAIpQLSfBW-ZiPrNFUfeYyQzrHET6bhqpgd4qOntDf2WuX0nmbzfSHA/viewform';
  function showSurvey() {
    try { sessionStorage.setItem('DES_2027:surveyOpened', '1'); } catch (e) { }
    const back = el('div', 'fm-dlg-back fm-intro-back'); const box = el('div', 'fm-intro fm-survey'); back.appendChild(box);
    const close = () => { back.remove(); document.removeEventListener('keydown', key, true); };
    const key = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
    const head = el('div', 'fm-intro-head'); box.appendChild(head);
    const ht = el('div'); ht.appendChild(el('div', 'fm-intro-title', 'Evaluation questionnaire')); ht.appendChild(el('div', 'fm-intro-sub', 'DES 2027 · about 8–10 minutes · anonymous')); head.appendChild(ht);
    const x = el('button', 'fm-survey-x'); x.title = 'Close'; x.innerHTML = SVG_X; x.onclick = close; head.appendChild(x);
    const frameWrap = el('div', 'fm-survey-body'); box.appendChild(frameWrap);
    const loading = el('div', 'fm-survey-loading', 'Loading the questionnaire…'); frameWrap.appendChild(loading);
    const f = el('iframe'); f.src = SURVEY_URL + '?embedded=true'; f.title = 'DES 2027 – Evaluation questionnaire';
    f.onload = () => loading.remove(); frameWrap.appendChild(f);
    const foot = el('div', 'fm-intro-foot'); box.appendChild(foot);
    const ext = el('a', 'fm-intro-link', 'Open the questionnaire in a new tab'); ext.href = SURVEY_URL; ext.target = '_blank'; ext.rel = 'noopener'; foot.appendChild(ext);
    const go = el('button', 'fm-intro-go', 'Close'); go.onclick = close; foot.appendChild(go);
    document.addEventListener('keydown', key, true);
    document.body.appendChild(back);
  }

  /* ---------------- questionnaire reminder: when the visitor is about to leave, or after a few minutes of use */
  const SURVEY_STATE = 'DES_2027:survey';          // 'done' = never remind again
  const REMIND = {
    it: { title: 'Prima di andare…', body: 'Ci aiuti a valutare DES 2027? Il questionario è anonimo, in inglese, e richiede circa 8–10 minuti. Le tue risposte sono preziose per la ricerca.', go: 'Compila il questionario', later: 'Più tardi', done: 'L\'ho già compilato' },
    en: { title: 'Before you go…', body: 'Would you help us evaluate DES 2027? The questionnaire is anonymous and takes about 8–10 minutes. Your answers are valuable for the research.', go: 'Fill in the questionnaire', later: 'Later', done: 'I have already filled it in' },
  };
  const ss = { get: k => { try { return sessionStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { sessionStorage.setItem(k, v); } catch (e) { } } };
  const ls = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { } } };
  const PAGE_START = Date.now();
  function canRemind() {
    if (ls.get(SURVEY_STATE) === 'done' || ss.get('DES_2027:reminded') || ss.get('DES_2027:surveyOpened')) return false;
    if (document.querySelector('.fm-dlg-back')) return false;                 // intro, credits, questionnaire or a dialog is open
    const a = document.activeElement;
    if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return false;       // never interrupt typing
    return true;
  }
  function showReminder() {
    if (!canRemind()) return;
    ss.set('DES_2027:reminded', '1');
    const t = REMIND[/^it\b/i.test(navigator.language || '') ? 'it' : 'en'];
    const back = el('div', 'fm-dlg-back fm-intro-back'); const box = el('div', 'fm-intro fm-remind'); back.appendChild(box);
    const close = () => { back.remove(); document.removeEventListener('keydown', key, true); };
    const key = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
    const head = el('div', 'fm-intro-head'); box.appendChild(head);
    const ht = el('div'); ht.appendChild(el('div', 'fm-intro-title', t.title)); ht.appendChild(el('div', 'fm-intro-sub', 'DES 2027 · Evaluation questionnaire')); head.appendChild(ht);
    const body = el('div', 'fm-intro-body'); box.appendChild(body); body.appendChild(el('p', null, t.body));
    const foot = el('div', 'fm-intro-foot'); box.appendChild(foot);
    const done = el('button', 'fm-intro-link', t.done); done.onclick = () => { ls.set(SURVEY_STATE, 'done'); close(); }; foot.appendChild(done);
    const later = el('button', 'fm-intro-sec', t.later); later.onclick = close; later.style.marginLeft = 'auto'; foot.appendChild(later);
    const go = el('button', 'fm-intro-go', t.go); go.onclick = () => { close(); showSurvey(); }; foot.appendChild(go);
    document.addEventListener('keydown', key, true);
    back.addEventListener('mousedown', e => { if (e.target === back) close(); });
    document.body.appendChild(back);
    setTimeout(() => go.focus(), 0);
  }
  function setupReminder() {
    // 1) "exit intent": the pointer leaves the page towards the tabs / close button, after at least 90 seconds of use
    document.addEventListener('mouseout', e => {
      if (e.relatedTarget || e.clientY > 0) return;
      if (Date.now() - PAGE_START < 90000) return;
      showReminder();
    });
    // 2) after 6 minutes on the page (covers touch devices); retried later if the visitor is busy
    const tick = () => { if (ls.get(SURVEY_STATE) === 'done' || ss.get('DES_2027:reminded') || ss.get('DES_2027:surveyOpened')) return; if (canRemind()) showReminder(); else setTimeout(tick, 30000); };
    setTimeout(tick, 6 * 60000);
  }

  /* ================================================================ demo data & intro */
  function loadDemo() {
    resetDB();
    const demo = window.DES_DEMO && window.DES_DEMO.data ? JSON.parse(JSON.stringify(window.DES_DEMO.data)) : {};
    for (const t of Object.keys(DB.data)) DB.data[t] = demo[t] || [];
    for (const [t, fs] of Object.entries(S.tables)) fs.forEach(f => { if (f.serial) DB.data[t].forEach(r => noteSerial(t, f.name, r[f.name])); });
  }
  const INTRO_KEY = 'DES_2027:hideIntro';
  const INTRO = {
    it: {
      title: 'Benvenuto in DES 2027', sub: 'Digital Heritage Documentation · versione dimostrativa',
      note: '<b>Si suggerisce la consultazione da computer.</b> Dal telefono la demo è disponibile in una versione semplificata.',
      body: [
        ['', 'Questa applicazione mostra come può essere strutturato un sistema di documentazione digitale dei beni culturali. Ogni bene (<b>Heritage Asset</b>) è collegato alle attività di acquisizione e produzione 3D – fotogrammetria, scansione 3D, stampa 3D – alle risorse digitali che ne derivano e agli interventi di restauro, in un\'unica scheda navigabile.'],
        ['Da dove iniziare', 'Trovi già un record compilato come esempio, <b>HA-0001 – Lia</b>, con due attività, due risorse digitali e un restauro collegati. Apri le schede correlate con <b>OPEN</b>, aggiungi nuovi elementi con <b>+</b>, prova la ricerca rapida e la <b>Advanced Research</b>.'],
        ['I tuoi dati restano sul tuo computer', 'Puoi creare, modificare ed eliminare record liberamente. Tutto ciò che inserisci viene salvato solo in questo browser, su questo dispositivo: non viene inviato a nessun server, non viene pubblicato e nessun altro visitatore può vederlo, così come tu non vedi i record degli altri.'],
        ['Un esempio, non un archivio', 'DES 2027 non è un database condiviso né un repository pubblico: è un ambiente di prova per capire come funziona il software. I dati del bene di esempio (Lia, calco in gesso dell\'Accademia di Belle Arti di Firenze) provengono dal Catalogo generale dei Beni Culturali; attività, risorse digitali e restauro collegati sono di fantasia.'],
        ['Meglio da computer', 'La demo è pensata per uno schermo ampio, come la scheda FileMaker da cui nasce. Dal telefono puoi consultarla e provarla in una versione semplificata su una colonna, ma per un\'esperienza completa ti consigliamo di aprirla da un <b>computer</b>.'],
        ['La tua opinione', 'Dopo aver provato il software, ti chiediamo di compilare un breve <b>questionario di valutazione</b> anonimo (circa 8–10 minuti, in inglese): lo apri con il pulsante <b>Evaluate</b> o da qui sotto.'],
        ['', 'Dal menu <b>≡</b> puoi ripristinare il record di esempio (<i>Reset demo data</i>), salvare una copia dei tuoi dati e rivedere questa introduzione.'],
      ],
      hide: 'Non mostrare più all\'avvio', start: 'Inizia', survey: 'Questionario',
    },
    en: {
      title: 'Welcome to DES 2027', sub: 'Digital Heritage Documentation · demo version',
      note: '<b>We suggest viewing this demo on a computer.</b> On a phone it is available in a simplified version.',
      body: [
        ['', 'This application shows how a digital documentation system for cultural heritage can be structured. Each <b>Heritage Asset</b> is linked to its 3D acquisition and production activities – photogrammetry, 3D scanning, 3D printing – to the digital resources they produce and to its restoration treatments, all in one navigable record.'],
        ['Where to start', 'A sample record, <b>HA-0001 – Lia</b>, is already filled in, with two activities, two digital resources and one restoration linked to it. Open the related records with <b>OPEN</b>, add new items with <b>+</b>, and try the quick search and the <b>Advanced Research</b>.'],
        ['Your data stays on your computer', 'You can freely create, edit and delete records. Everything you enter is saved only in this browser, on this device: it is not sent to any server, it is not published and no other visitor can see it – just as you cannot see theirs.'],
        ['A demo, not an archive', 'DES 2027 is not a shared database or a public repository: it is a sandbox to understand how the software works. The sample asset (Lia, a plaster cast at the Accademia di Belle Arti di Firenze) comes from the Italian Catalogo generale dei Beni Culturali; the linked activities, digital resources and restoration are fictitious.'],
        ['Best on a computer', 'The demo is designed for a large screen, like the FileMaker layout it comes from. On a phone you can browse and try it in a simplified one-column view, but for the full experience we recommend opening it on a <b>computer</b>.'],
        ['Your feedback', 'After trying the software, please fill in a short anonymous <b>evaluation questionnaire</b> (about 8–10 minutes): open it with the <b>Evaluate</b> button or from here below.'],
        ['', 'From the <b>≡</b> menu you can restore the sample record (<i>Reset demo data</i>), save a copy of your data and open this introduction again.'],
      ],
      hide: 'Don\'t show this at startup', start: 'Get started', survey: 'Questionnaire',
    },
  };
  const CREDITS = {
    it: {
      title: 'Crediti', sub: 'DES 2027 · Digital Heritage Documentation',
      rows: [
        ['Ideazione, ricerca e progettazione', 'Giulia Vaccari'],
        ['Struttura del database e prototipo FileMaker', 'Giulia Vaccari'],
        ['Contesto', 'Dottorato di Interesse Nazionale in Scienze del Patrimonio Culturale – curriculum <i>New Media per la Comunicazione e la Valorizzazione del Patrimonio Artistico</i>, 39° ciclo (dall\'a.a. 2023/2024)'],
        ['Tutor', 'Juri Ciani'],
        ['Modello 3D di “Lia”', 'Giulia Vaccari, Juri Ciani – licenza <a href="https://creativecommons.org/licenses/by-nc/4.0/" target="_blank" rel="noopener">CC BY-NC 4.0</a>, ospitato su Sketchfab (solo visualizzazione)'],
        ['Dati e immagine del bene', '<a href="https://catalogo.beniculturali.it/detail/HistoricOrArtisticProperty/0900450836" target="_blank" rel="noopener">Catalogo generale dei Beni Culturali</a> – ICCD, Ministero della Cultura. Opera conservata presso l\'Accademia di Belle Arti di Firenze'],
        ['Documentazione e codice sorgente', '<a href="https://github.com/giuliavaccari-alt/DES-2027" target="_blank" rel="noopener">github.com/giuliavaccari-alt/DES-2027</a>'],
      ],
      note: 'Attività, risorse digitali e restauro collegati al record di esempio sono dati dimostrativi di fantasia. © 2027 Giulia Vaccari – licenza <a href="https://creativecommons.org/licenses/by-nc/4.0/deed.it" target="_blank" rel="noopener">CC BY-NC 4.0</a> (uso non commerciale).',
      close: 'Chiudi',
    },
    en: {
      title: 'Credits', sub: 'DES 2027 · Digital Heritage Documentation',
      rows: [
        ['Concept, research and design', 'Giulia Vaccari'],
        ['Database structure and FileMaker prototype', 'Giulia Vaccari'],
        ['Context', 'National PhD Programme in Heritage Science (Dottorato di Interesse Nazionale in Scienze del Patrimonio Culturale) – curriculum <i>New Media per la Comunicazione e la Valorizzazione del Patrimonio Artistico</i>, 39th cycle (from a.y. 2023/2024)'],
        ['Tutor', 'Juri Ciani'],
        ['3D model of “Lia”', 'Giulia Vaccari, Juri Ciani – licensed <a href="https://creativecommons.org/licenses/by-nc/4.0/" target="_blank" rel="noopener">CC BY-NC 4.0</a>, hosted on Sketchfab (view only)'],
        ['Asset data and image', '<a href="https://catalogo.beniculturali.it/detail/HistoricOrArtisticProperty/0900450836" target="_blank" rel="noopener">Catalogo generale dei Beni Culturali</a> – ICCD, Italian Ministry of Culture. Artwork held by the Accademia di Belle Arti di Firenze'],
        ['Project documentation and source code', '<a href="https://github.com/giuliavaccari-alt/DES-2027" target="_blank" rel="noopener">github.com/giuliavaccari-alt/DES-2027</a>'],
      ],
      note: 'The activities, digital resources and restoration linked to the sample record are fictitious demo data. © 2027 Giulia Vaccari – licensed <a href="https://creativecommons.org/licenses/by-nc/4.0/" target="_blank" rel="noopener">CC BY-NC 4.0</a> (non-commercial use).',
      close: 'Close',
    },
  };
  function showCredits(lang) {
    lang = lang || (/^it\b/i.test(navigator.language || '') ? 'it' : 'en');
    const back = el('div', 'fm-dlg-back fm-intro-back'); const box = el('div', 'fm-intro fm-credits'); back.appendChild(box);
    const close = () => { back.remove(); document.removeEventListener('keydown', key, true); };
    const key = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
    const draw = () => {
      const t = CREDITS[lang]; box.innerHTML = '';
      const head = el('div', 'fm-intro-head'); box.appendChild(head);
      const ht = el('div'); ht.appendChild(el('div', 'fm-intro-title', t.title)); ht.appendChild(el('div', 'fm-intro-sub', t.sub)); head.appendChild(ht);
      const sw = el('div', 'fm-intro-lang');
      ['it', 'en'].forEach(l => { const b = el('button', l === lang ? 'on' : null, l.toUpperCase()); b.onclick = () => { lang = l; draw(); }; sw.appendChild(b); });
      head.appendChild(sw);
      const body = el('div', 'fm-intro-body'); box.appendChild(body);
      if (t.note) { const n = el('div', 'fm-intro-note'); n.innerHTML = t.note; body.appendChild(n); }
      const dl = el('dl', 'fm-cred'); body.appendChild(dl);
      t.rows.forEach(([k, v]) => { dl.appendChild(el('dt', null, k)); const dd = el('dd'); dd.innerHTML = v; dl.appendChild(dd); });
      const n = el('p', 'fm-cred-note'); n.innerHTML = t.note; body.appendChild(n);
      const foot = el('div', 'fm-intro-foot'); box.appendChild(foot);
      foot.appendChild(el('span'));
      const go = el('button', 'fm-intro-go', t.close); go.onclick = close; foot.appendChild(go);
      setTimeout(() => go.focus(), 0);
    };
    document.addEventListener('keydown', key, true);
    back.addEventListener('mousedown', e => { if (e.target === back) close(); });
    draw(); document.body.appendChild(back);
  }
  function showIntro() {
    let lang = /^it\b/i.test(navigator.language || '') ? 'it' : 'en';
    const back = el('div', 'fm-dlg-back fm-intro-back'); const box = el('div', 'fm-intro'); back.appendChild(box);
    const draw = () => {
      const t = INTRO[lang]; box.innerHTML = '';
      const head = el('div', 'fm-intro-head'); box.appendChild(head);
      const ht = el('div'); ht.appendChild(el('div', 'fm-intro-title', t.title)); ht.appendChild(el('div', 'fm-intro-sub', t.sub)); head.appendChild(ht);
      const sw = el('div', 'fm-intro-lang');
      ['it', 'en'].forEach(l => { const b = el('button', l === lang ? 'on' : null, l.toUpperCase()); b.onclick = () => { lang = l; draw(); }; sw.appendChild(b); });
      head.appendChild(sw);
      const body = el('div', 'fm-intro-body'); box.appendChild(body);
      if (t.note) { const n = el('div', 'fm-intro-note'); n.innerHTML = t.note; body.appendChild(n); }
      t.body.forEach(([h, p]) => { if (h) body.appendChild(el('h4', null, h)); const para = el('p'); para.innerHTML = p; body.appendChild(para); });
      const foot = el('div', 'fm-intro-foot'); box.appendChild(foot);
      const cr = el('button', 'fm-intro-link', lang === 'it' ? 'Crediti' : 'Credits'); cr.onclick = () => showCredits(lang); foot.appendChild(cr);
      const lab = el('label'); const cb = el('input'); cb.type = 'checkbox';
      try { cb.checked = localStorage.getItem(INTRO_KEY) === '1'; } catch (e) { }
      lab.appendChild(cb); lab.appendChild(document.createTextNode(' ' + t.hide)); foot.appendChild(lab);
      const sv = el('button', 'fm-intro-sec', t.survey); foot.appendChild(sv);
      const go = el('button', 'fm-intro-go', t.start); foot.appendChild(go);
      sv.onclick = () => { try { localStorage.setItem(INTRO_KEY, cb.checked ? '1' : '0'); } catch (e) { } back.remove(); document.removeEventListener('keydown', key, true); showSurvey(); };
      go.onclick = () => { try { localStorage.setItem(INTRO_KEY, cb.checked ? '1' : '0'); } catch (e) { } back.remove(); document.removeEventListener('keydown', key, true); };
      setTimeout(() => go.focus(), 0);
    };
    const key = e => { if (document.querySelector('.fm-credits')) return; if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); const g = box.querySelector('.fm-intro-go'); g && g.click(); } };
    document.addEventListener('keydown', key, true);
    draw(); document.body.appendChild(back);
  }
  function introHidden() { try { return localStorage.getItem(INTRO_KEY) === '1'; } catch (e) { return false; } }

  /* ================================================================ backup / utility menu */
  function download(name, text, type) {
    const a = el('a'); a.href = URL.createObjectURL(new Blob([text], { type: type || 'application/json' })); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function csvOf(table) {
    const fs = S.tables[table].filter(f => f.type !== 'Binary').map(f => f.name);
    const esc = v => { v = str(v); return /[",\n\r;]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    return [fs.map(esc).join(',')].concat(DB.data[table].map(r => fs.map(f => esc(fieldOf(table, r, f))).join(','))).join('\r\n');
  }
  function stamp() { const d = new Date(); return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes()); }
  function buildUtilMenu() {
    const u = el('div', 'fm-util');
    const ev = el('button', 'fm-eval', 'Evaluate'); ev.title = 'Evaluation questionnaire'; ev.onclick = e => { e.stopPropagation(); u.classList.remove('open'); showSurvey(); }; u.appendChild(ev);
    const b = el('button'); b.title = 'Data'; b.innerHTML = '<svg viewBox="0 0 18 16"><rect y="1" width="18" height="2"/><rect y="7" width="18" height="2"/><rect y="13" width="18" height="2"/></svg>';
    const m = el('div', 'menu'); u.appendChild(b); u.appendChild(m);
    const item = (t, fn) => { const d = el('div', null, t); d.onclick = () => { u.classList.remove('open'); fn(); }; m.appendChild(d); };
    item('About this demo…', showIntro);
    item('Credits…', () => showCredits());
    item('Evaluate the software…', showSurvey);
    item('Reset demo data…', async () => {
      const ch = await dialog('Reset demo data', 'Restore the sample record HA-0001?\n\nAll records stored in this browser will be replaced by the demo data. Export a backup first if you want to keep them.', ['Cancel', 'Reset']);
      if (ch !== 2) return; loadDemo(); await idbPut('db', DB); restart(); toast('Demo data restored');
    });
    m.appendChild(el('hr'));
    item('Export backup (JSON)…', () => download('DES_2027-backup-' + stamp() + '.json', JSON.stringify({ app: 'DES_2027', exported: new Date().toISOString(), db: DB })));
    item('Import backup (JSON)…', () => {
      const inp = el('input'); inp.type = 'file'; inp.accept = '.json,application/json';
      inp.onchange = () => { const f = inp.files[0]; if (!f) return; const rd = new FileReader(); rd.onload = async () => {
        try {
          const o = JSON.parse(rd.result); const d = o.db || o;
          if (!d.data || !d.data.HERITAGE_ASSET) throw new Error('not a DES 2027 backup');
          const ch = await dialog('Import backup', 'Replace all current data with the content of “' + f.name + '”?', ['Cancel', 'Replace']);
          if (ch !== 2) return;
          resetDB(); Object.assign(DB.serials, d.serials || {}); Object.assign(DB.globals, d.globals || {}); Object.assign(DB.serialLast, d.serialLast || {});
          for (const t of Object.keys(DB.data)) DB.data[t] = (d.data[t] || []);
          await idbPut('db', DB); restart();
        } catch (err) { dialog('', 'Import failed: ' + err.message); }
      }; rd.readAsText(f); };
      inp.click();
    });
    m.appendChild(el('hr'));
    item('Import from Excel / CSV…', importSpreadsheet);
    item('Download Excel import template', exportTemplate);
    item('Export all to Excel (.xlsx)', exportExcel);
    m.appendChild(el('hr'));
    for (const t of Object.keys(S.tables)) item('Export ' + t + ' (CSV)', () => download(t + '-' + stamp() + '.csv', '\ufeff' + csvOf(t), 'text/csv;charset=utf-8'));
    m.appendChild(el('hr'));
    item('Delete all data…', async () => {
      const ch = await dialog('Delete all data', 'All records stored in this browser will be permanently deleted. Export a backup first if you need it.', ['Cancel', 'Delete All']);
      if (ch !== 2) return; resetDB(); await idbPut('db', DB); restart();
    });
    m.appendChild(el('hr'));
    m.appendChild(el('div', 'info', 'Data is stored in this browser only.'));
    b.onclick = ev => { ev.stopPropagation(); u.classList.toggle('open'); };
    document.addEventListener('mousedown', ev => { if (!u.contains(ev.target)) u.classList.remove('open'); });
    document.body.appendChild(u);
  }

  /* ================================================================ boot */
  let MAIN = null;
  function restart() {
    WINS.slice().forEach(w => { if (w.overlay) w.overlay.remove(); });
    WINS.length = 0;
    const app = document.getElementById('app'); app.innerHTML = '';
    MAIN = new Win({ layout: 'Data_Entry_Sheet', found: DB.data.HERITAGE_ASSET.slice(), index: 0 });
    MAIN.render();
  }
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { const w = WINS[WINS.length - 1]; if (w && w.card && !document.querySelector('.fm-dlg-back')) w.close(); }
  });
  async function boot() {
    await idbOpen();
    const saved = await idbGet('db');
    if (!saved || !saved.data) { loadDemo(); await idbPut('db', DB); }   // first visit: sample record
    else {
      for (const t of Object.keys(DB.data)) DB.data[t] = saved.data[t] || [];
      Object.assign(DB.serials, saved.serials || {}); Object.assign(DB.globals, saved.globals || {});
      Object.assign(DB.serialLast, saved.serialLast || {});
    }
    buildUtilMenu();
    restart();
    if (!introHidden()) showIntro();
    setupReminder();
  }
  window.DES = { showReminder, DB, S, WINS, runImport, templateColumns, mapHeader, relatedRecs, performFind, quickFind, newRecord, runScript, valueList };
  boot();
})();
