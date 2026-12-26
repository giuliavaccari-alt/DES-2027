/*
 * xlsx-lite – minimal, dependency-free reader/writer for Excel .xlsx and CSV files.
 * Reading uses the browser's native DecompressionStream('deflate-raw').
 * Exposes window.XLSXLite = { read(file) -> Promise<[{name, rows}]>, write(sheets) -> Blob, parseCSV(text) }.
 * A sheet's rows are arrays of cell values: string, number, boolean or Date.
 */
(function () {
  'use strict';

  /* ------------------------------------------------------------------ zip reading */
  async function inflateRaw(bytes) {
    if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot read .xlsx files (DecompressionStream missing). Save the file as CSV.');
    const ds = new DecompressionStream('deflate-raw');
    const stream = new Blob([bytes]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  async function unzip(buf) {
    const u8 = new Uint8Array(buf); const dv = new DataView(buf);
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('Not a valid .xlsx file (zip directory not found).');
    const count = dv.getUint16(eocd + 10, true); let p = dv.getUint32(eocd + 16, true);
    const files = {}; const dec = new TextDecoder();
    for (let n = 0; n < count; n++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
      const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
      const off = dv.getUint32(p + 42, true);
      const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
      files[name] = { method, csize, off };
      p += 46 + nlen + xlen + clen;
    }
    return {
      names: Object.keys(files),
      async text(name) {
        const f = files[name]; if (!f) return null;
        const lnlen = dv.getUint16(f.off + 26, true), lxlen = dv.getUint16(f.off + 28, true);
        const start = f.off + 30 + lnlen + lxlen; const data = u8.subarray(start, start + f.csize);
        const raw = f.method === 0 ? data : f.method === 8 ? await inflateRaw(data) : null;
        if (!raw) throw new Error('Unsupported compression in ' + name);
        return dec.decode(raw);
      },
    };
  }

  /* ------------------------------------------------------------------ xlsx reading */
  const xml = t => new DOMParser().parseFromString(t, 'application/xml');
  const kids = (el, local) => [...el.childNodes].filter(n => n.nodeType === 1 && n.localName === local);
  const all = (el, local) => [...el.getElementsByTagNameNS('*', local)];
  const BUILTIN_DATE = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 30, 36, 45, 46, 47, 50, 57]);
  function isDateFormat(code) {
    if (!code) return false;
    const c = code.replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]/g, '').replace(/\\./g, '');
    return /[dmyhs]/i.test(c) && !/^[#0.,%\sE+-]*$/.test(c);
  }
  function colIndex(ref) { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; }
  function excelDate(serial, d1904) {
    const ms = Math.round((serial + (d1904 ? 1462 : 0) - 25569) * 86400000);
    const d = new Date(ms); // UTC based
    return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds());
  }
  function strText(si) {
    // plain <t> or rich text runs <r><t>; ignore phonetic <rPh>
    const ts = all(si, 't').filter(t => !t.parentNode || t.parentNode.localName !== 'rPh');
    return ts.map(t => t.textContent).join('');
  }
  async function readXlsx(buf) {
    const z = await unzip(buf);
    const wbText = await z.text('xl/workbook.xml'); if (!wbText) throw new Error('Not an Excel workbook.');
    const wb = xml(wbText);
    const d1904 = all(wb, 'workbookPr').some(e => /^(1|true)$/.test(e.getAttribute('date1904') || ''));
    const rels = {}; const relText = await z.text('xl/_rels/workbook.xml.rels');
    if (relText) all(xml(relText), 'Relationship').forEach(r => { rels[r.getAttribute('Id')] = r.getAttribute('Target'); });
    const shared = []; const ssText = await z.text('xl/sharedStrings.xml');
    if (ssText) kids(xml(ssText).documentElement, 'si').forEach(si => shared.push(strText(si)));
    const dateStyles = []; const stText = await z.text('xl/styles.xml');
    if (stText) {
      const st = xml(stText); const fmts = {};
      all(st, 'numFmt').forEach(f => { fmts[+f.getAttribute('numFmtId')] = f.getAttribute('formatCode'); });
      const xfs = all(st, 'cellXfs')[0];
      if (xfs) kids(xfs, 'xf').forEach(xf => { const id = +(xf.getAttribute('numFmtId') || 0); dateStyles.push(BUILTIN_DATE.has(id) || isDateFormat(fmts[id])); });
    }
    const sheets = [];
    for (const s of all(wb, 'sheet')) {
      const rid = s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') || s.getAttribute('r:id');
      let target = rels[rid] || ''; if (!target) continue;
      target = target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
      const t = await z.text(target); if (!t) continue;
      const doc = xml(t); const rows = [];
      for (const row of all(doc, 'row')) {
        const ri = (+row.getAttribute('r') || rows.length + 1) - 1; const out = rows[ri] = rows[ri] || [];
        let ci = -1;
        for (const c of kids(row, 'c')) {
          const ref = c.getAttribute('r'); ci = ref ? colIndex(ref) : ci + 1;
          const type = c.getAttribute('t') || 'n'; const vEl = kids(c, 'v')[0]; const v = vEl ? vEl.textContent : null;
          let val = null;
          if (type === 's') val = v == null ? null : shared[+v];
          else if (type === 'inlineStr') { const is = kids(c, 'is')[0]; val = is ? strText(is) : ''; }
          else if (type === 'str') val = v;
          else if (type === 'b') val = v === '1';
          else if (type === 'e') val = null;
          else if (type === 'd') val = v ? new Date(v) : null;
          else if (v != null && v !== '') {
            const num = +v; const s = +(c.getAttribute('s') || 0);
            val = dateStyles[s] ? excelDate(num, d1904) : num;
          }
          if (val !== null && val !== '') out[ci] = val;
        }
      }
      for (let i = 0; i < rows.length; i++) rows[i] = rows[i] || [];
      sheets.push({ name: s.getAttribute('name'), rows });
    }
    return sheets;
  }

  /* ------------------------------------------------------------------ csv */
  function parseCSV(text) {
    text = text.replace(/^\ufeff/, '');
    const first = text.split(/\r?\n/, 1)[0] || '';
    const counts = [',', ';', '\t'].map(d => [d, first.split(d).length]);
    const delim = counts.sort((a, b) => b[1] - a[1])[0][0];
    const rows = []; let row = [], f = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
        else f += ch;
      } else if (ch === '"' && f === '') q = true;
      else if (ch === delim) { row.push(f); f = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
      else f += ch;
    }
    if (f !== '' || row.length) { row.push(f); rows.push(row); }
    return rows;
  }

  async function read(file) {
    const name = file.name || 'file';
    if (/\.(csv|txt|tsv)$/i.test(name)) {
      const buf = await file.arrayBuffer();
      let text = new TextDecoder('utf-8').decode(buf);
      if (text.includes('\ufffd')) text = new TextDecoder('windows-1252').decode(buf);   // Excel "CSV" saved in ANSI
      return [{ name: name.replace(/\.[^.]+$/, ''), rows: parseCSV(text) }];
    }
    if (/\.xls$/i.test(name)) throw new Error('The old .xls format is not supported. In Excel use “Save As → Excel Workbook (.xlsx)” or CSV.');
    return readXlsx(await file.arrayBuffer());
  }

  /* ------------------------------------------------------------------ xlsx writing (stored zip) */
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  function zip(files) {
    const enc = new TextEncoder(); const parts = []; const central = []; let off = 0;
    for (const [name, content] of files) {
      const nb = enc.encode(name), data = enc.encode(content), crc = crc32(data);
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
      lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, nb.length, true);
      parts.push(new Uint8Array(lh.buffer), nb, data);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
      ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, nb.length, true);
      ch.setUint32(42, off, true);
      central.push(new Uint8Array(ch.buffer), nb);
      off += 30 + nb.length + data.length;
    }
    const csize = central.reduce((a, b) => a + b.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, csize, true); end.setUint32(16, off, true);
    return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
  const colName = i => { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = (i - m - 1) / 26; } return s; };
  // sheets: [{name, rows, widths?, lists?: {colIndex: [values]}}]; first row is written bold as header
  function write(sheets) {
    const files = [];
    files.push(['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      sheets.map((s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') + '</Types>']);
    files.push(['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>']);
    files.push(['xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
      sheets.map((s, i) => `<sheet name="${esc(s.name.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets></workbook>']);
    files.push(['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
      `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`]);
    files.push(['xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<fonts count="2"><font><sz val="11"/><color theme="1"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font></fonts>' +
      '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF4A4A4A"/><bgColor indexed="64"/></patternFill></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>' +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>']);
    sheets.forEach((s, i) => {
      const cols = s.widths ? '<cols>' + s.widths.map((w, c) => `<col min="${c + 1}" max="${c + 1}" width="${w}" customWidth="1"/>`).join('') + '</cols>' : '';
      const rows = s.rows.map((r, ri) => `<row r="${ri + 1}">` + r.map((v, ci) => {
        if (v === null || v === undefined || v === '') return '';
        const ref = colName(ci) + (ri + 1); const st = ri === 0 ? ' s="1"' : ' s="2"';
        if (typeof v === 'number' && isFinite(v)) return `<c r="${ref}"${ri === 0 ? st : ''}><v>${v}</v></c>`;
        return `<c r="${ref}" t="inlineStr"${st}><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
      }).join('') + '</row>').join('');
      let dv = '';
      if (s.lists && Object.keys(s.lists).length) {
        const items = Object.entries(s.lists).map(([c, vals]) => {
          const f = '"' + vals.join(',').replace(/"/g, '""') + '"';
          if (f.length > 255) return '';
          const col = colName(+c);
          return `<dataValidation type="list" allowBlank="1" showErrorMessage="0" sqref="${col}2:${col}5000"><formula1>${esc(f)}</formula1></dataValidation>`;
        }).filter(Boolean);
        if (items.length) dv = `<dataValidations count="${items.length}">${items.join('')}</dataValidations>`;
      }
      const freeze = '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>';
      files.push([`xl/worksheets/sheet${i + 1}.xml`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${freeze}${cols}<sheetData>${rows}</sheetData>${dv}</worksheet>`]);
    });
    return zip(files);
  }

  window.XLSXLite = { read, write, parseCSV };
})();
