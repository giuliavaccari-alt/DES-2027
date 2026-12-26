"""Extract FileMaker Save-as-XML into a JSON spec + CSS for the HTML runtime.
usage: python3 extract.py des.xml out_dir   (des.xml = FileMaker "Save a Copy as XML", converted to UTF-8)
"""
import sys, re, json, base64, xml.etree.ElementTree as ET

src, out = sys.argv[1], sys.argv[2]
import os
os.makedirs(out, exist_ok=True)
root = ET.parse(src).getroot()

TYPE_MAP = {
    'Testo': 'text', 'Casella modifica': 'edit', 'Menu a comparsa': 'popup',
    'Gruppo caselle di controllo': 'checkbox', 'Contenitore': 'container',
    'Portale': 'portal', 'Pulsante': 'button', 'Pulsante popover': 'popover',
    'Gruppo': 'group', 'Visualizzatore Web': 'webviewer', 'PopoverPanel': 'panel',
}
FM_CLASS = {'text': 'text_box', 'edit': 'edit_box', 'popup': 'pop_up', 'checkbox': 'checkbox_set',
            'container': 'container', 'portal': 'portal', 'button': 'button', 'popover': 'button',
            'group': 'group', 'webviewer': 'web_viewer', 'panel': 'popover'}

# ---------------------------------------------------------------- CSS conversion
def conv_color(v):
    if 'nan' in v:
        return None
    return v

def grad(v):
    m = re.match(r'-webkit-gradient\(linear,\s*([\d.]+)% ([\d.]+)%,\s*([\d.]+)% ([\d.]+)%,\s*from\((.*?\))\),\s*to\((.*?\))\)\)', v)
    if not m:
        return None
    return f'linear-gradient(to bottom, {m.group(5)}, {m.group(6)})'

def conv_decls(body):
    """FileMaker CSS declarations -> list of (prop, value) browser CSS."""
    res = []
    for prop, val in re.findall(r'([-a-z]+)\s*:\s*((?:[^;()]|\([^)]*\))+);', body):
        val = val.strip()
        if 'nan%' in val:
            continue
        if prop == 'font-family':
            m = re.search(r'-fm-font-family\(([^)]*)\)', val)
            fams = m.group(1).split(';')[0].split(',') if m else [val]
            names = []
            for f in fams:
                f = f.strip()
                if f.lower() in ('sans-serif', 'serif', 'monospace'):
                    names.append(f)
                else:
                    names.append('"' + {'arial': 'Arial', 'arialmt': 'Arial', 'helvetica': 'Helvetica',
                                         'helveticaneue': 'Helvetica Neue', 'helvetica neue': 'Helvetica Neue',
                                         'arial-boldmt': 'Arial'}.get(f.lower(), f) + '"')
            if 'Helvetica' not in ' '.join(names):
                names.insert(1, '"Helvetica"') if len(names) > 1 else None
            res.append(('font-family', ', '.join(names)))
            if 'bold' in val.lower():
                res.append(('font-weight', 'bold'))
            continue
        if prop == 'line-height':
            m = re.match(r'([\d.]+)line', val)
            res.append(('line-height', 'normal' if not m or m.group(1) == '1' else str(float(m.group(1)) * 1.15)))
            continue
        if prop == 'background-image':
            if val == 'none':
                res.append((prop, 'none'))
            else:
                g = grad(val)
                if g:
                    res.append((prop, g))
            continue
        if prop == 'border-image-source':
            continue
        if prop == '-fm-icon-color':
            res.append(('--icon-color', val))
            continue
        if prop == '-fm-text-vertical-align':
            res.append(('--jc', {'center': 'center', 'bottom': 'flex-end'}.get(val.strip(), 'flex-start')))
            continue
        if prop == '-fm-icon-padding':
            res.append(('--icon-padding', val))
            continue
        if prop.startswith('-fm-'):
            continue
        if prop == 'box-shadow':
            continue
        val = re.sub(r'(\d)pt\b', r'\1px', val)
        res.append((prop, val))
    return res

def decl_str(decls, important=False):
    imp = ' !important' if important else ''
    return ''.join(f'{p}:{v}{imp};' for p, v in decls)

STATE = {'normal': '', 'hover': ':hover', 'focus': ':focus', 'pressed': ':active'}

def theme_css(css, scope):
    """Convert a theme stylesheet into browser CSS scoped by `.theme-<scope>`."""
    out_rules = []
    for sel, body in re.findall(r'([^{}]+)\{([^}]*)\}', css):
        sel = sel.strip()
        if sel.startswith('/*'):
            sel = re.sub(r'/\*.*?\*/', '', sel, flags=re.S).strip()
        m = re.match(r'^(?:([a-z_0-9]+)\s+)?([a-z_0-9]+)(?:\.([A-Za-z_0-9-]+))?:(normal|hover|focus|pressed|checked|placeholder|disabled|droptarget)\s+\.([a-z_]+)$', sel)
        if not m:
            continue
        part, el, sty, state, sub = m.groups()
        if state not in STATE:
            continue
        decls = conv_decls(body)
        if not decls:
            continue
        cls = f'.fm-{el}' + (f'.s-{sty}' if sty else '')
        s = f'.theme-{scope} ' + (f'.fm-{part} ' if part else '')
        if sub == 'self':
            target = cls + STATE[state]
        elif sub == 'text':
            target = cls + STATE[state] + ' .fm-tx'
            # margins of the text box act as padding inside the object
            decls = [('padding' + p[6:], v) if p.startswith('margin') else (p, v) for p, v in decls]
        elif sub == 'icon':
            target = cls + STATE[state] + ' .fm-ic'
        elif sub in ('row', 'row_alt', 'row_active', 'contents', 'inner_border'):
            target = cls + STATE[state] + f' .fm-{sub}'
        else:
            continue
        out_rules.append(f'{s}{target}{{{decl_str(decls)}}}')
    return '\n'.join(out_rules)

themes = {}
for th in root.iter('Theme'):
    css = ''.join(th.find('CSS').itertext())
    name = th.get('name').split('.')[-1]
    themes[th.get('name')] = name
    with open(f'{out}/theme-{name}.css', 'w') as f:
        f.write(theme_css(css, name))

# ---------------------------------------------------------------- fields & value lists
tables = {}
for fc in root.iter('FieldCatalog'):
    bt = fc.find('BaseTableReference')
    if bt is None:
        continue
    flds = []
    for f in fc.iter('Field'):
        if f.get('name') is None:
            continue
        d = {'id': int(f.get('id')), 'name': f.get('name'), 'kind': f.get('fieldtype'), 'type': f.get('datatype')}
        calc = f.find('Calculation')
        if calc is not None and f.get('fieldtype') == 'Calculated':
            d['calc'] = ''.join(calc.find('.//Text').itertext())
        ae = f.find('AutoEnter')
        if ae is not None and ae.get('type'):
            d['auto'] = ae.get('type')
        if f.find('Storage') is not None and f.find('Storage').get('global') == 'True':
            d['global'] = True
        sn = f.find('AutoEnter/SerialNumber')
        if sn is not None and ae.get('type') == 'SerialNumber':
            d['serial'] = {'next': sn.get('nextvalue'), 'inc': int(sn.get('increment') or 1)}
        va = f.find('Validation')
        if va is not None and f.get('fieldtype') == 'Normal' and d.get('auto') in (None, 'SerialNumber'):
            v = {k: True for k in ('notEmpty', 'unique') if va.get(k) == 'True'}
            if v:
                v['override'] = va.get('allowOverride') == 'True'
                d['valid'] = v
        flds.append(d)
    if flds:
        tables.setdefault(bt.get('name'), flds)

valuelists = {}
for vl in root.iter('ValueList'):
    if vl.get('name') is None or vl.find('Source') is None:
        continue
    src = vl.find('Source').get('value')
    if src == 'Custom':
        txt = vl.find('CustomValues/Text').text or ''
        # web demo is in English: the Italian "SI" checkbox value becomes "Yes"
        valuelists[vl.get('name')] = {'type': 'custom', 'values': [('Yes' if v == 'SI' else v) for v in re.split(r'\r\n|\r|\n', txt) if v != '']}
    else:
        fld = vl.find('Field')
        pf = fld.find('PrimaryField/FieldReference'); sf = fld.find('SecondaryField/FieldReference')
        sr = fld.find('ShowRelated/TableOccurrenceReference')
        valuelists[vl.get('name')] = {
            'type': 'field', 'to': pf.find('TableOccurrenceReference').get('name'),
            'value': pf.get('name'), 'display': sf.get('name') if sf is not None else None,
            'showOnlySecond': fld.find('SecondaryField').get('show') == 'True' and fld.find('PrimaryField').get('show') == 'False',
            'related': sr.get('name') if sr is not None else None}

tos = {}
for to in root.iter('TableOccurrence'):
    b = to.find('.//BaseTableReference')
    if to.get('name'):
        tos[to.get('name')] = b.get('name')

rels = []
for rel in root.iter('Relationship'):
    L = rel.find('LeftTable'); R = rel.find('RightTable')
    if L is None:
        continue
    preds = []
    for jp in rel.iter('JoinPredicate'):
        preds.append({'op': jp.get('type'), 'l': jp.find('LeftField/FieldReference').get('name'),
                      'r': jp.find('RightField/FieldReference').get('name')})
    rels.append({'l': L.find('TableOccurrenceReference').get('name'), 'r': R.find('TableOccurrenceReference').get('name'),
                 'lCreate': L.get('cascadeCreate') == 'True', 'lDelete': L.get('cascadeDelete') == 'True',
                 'rCreate': R.get('cascadeCreate') == 'True', 'rDelete': R.get('cascadeDelete') == 'True', 'preds': preds})

# ---------------------------------------------------------------- calc -> js
FUNCS = {'EVuoto': 'isEmpty', 'Get': 'get'}
def calc_js(calc):
    js = []
    for ch in calc.find('ChunkList'):
        t = ch.get('type')
        if t == 'FieldRef':
            fr = ch.find('FieldReference')
            js.append('v(%s)' % json.dumps(fr.find('TableOccurrenceReference').get('name') + '::' + fr.get('name')))
        elif t == 'FunctionRef':
            js.append(FUNCS.get(ch.text, ch.text))
        else:
            txt = ch.text or ''
            txt = re.sub(r'\bNumeroRecord\b', '"RecordNumber"', txt)
            txt = re.sub(r'\bContoTrovati\b', '"FoundCount"', txt)
            parts = re.split(r'("[^"]*")', txt)
            out = []
            for i, p in enumerate(parts):
                if i % 2 == 0:
                    p = p.replace('≠', '!=').replace('≤', '<=').replace('≥', '>=')
                    p = re.sub(r'(?<![!<>=])=(?!=)', '==', p)
                    p = re.sub(r'\band\b', '&&', p); p = re.sub(r'\bor\b', '||', p); p = re.sub(r'\bnot\b', '!', p)
                out.append(p)
            js.append(''.join(out))
    return ''.join(js)

# ---------------------------------------------------------------- layouts
local_css = []

def cdata_text(e):
    if e is None:
        return ''
    d = e.find('.//Data')
    return d.text if d is not None and d.text else ''

def svg_of(obj):
    for st in obj.iter('Stream'):
        if st.get('name') == 'SVG ' and st.get('type') == 'Base64':
            try:
                svg = base64.b64decode(st.text).decode('utf-8', 'replace')
                svg = re.sub(r'<\?xml.*?\?>', '', svg).strip()
                return svg
            except Exception:
                return None
    return None

def step_of(st):
    d = {'step': st.get('name'), 'id': int(st.get('id'))}
    for e in st.iter():
        if e.tag == 'LayoutReference' and 'layout' not in d:
            d['layout'] = e.get('name')
        elif e.tag == 'TableOccurrenceReference' and 'to' not in d:
            d['to'] = e.get('name')
        elif e.tag == 'FieldReference' and 'field' not in d:
            to = e.find('TableOccurrenceReference')
            d['field'] = (to.get('name') if to is not None else '') + '::' + e.get('name')
        elif e.tag == 'Style' and e.get('name'):
            d['winStyle'] = e.get('name')
    name = st.find('.//WindowReference/Name//Text')
    if name is not None:
        d['winName'] = name.text.strip('"')
    calc = st.find('.//Parameter[@type="Calculation"]//Text')
    if calc is not None:
        d['calc'] = calc.text
    for p in st.iter('Parameter'):
        if p.get('type') == 'Calculation' or p.get('type') == 'URL':
            t = p.find('.//Text')
            if t is not None:
                d['calc'] = t.text
    nav = st.find('.//Parameter[@type="Go to Record"]')
    for p in st.iter('Parameter'):
        if p.get('type') in ('RecordPageNavigation', 'Go to Record', 'RecordNavigation', 'Navigation'):
            d['nav'] = ET.tostring(p, encoding='unicode')[:300]
    lst = st.find('.//Parameter[@type="Records"]/List')
    if lst is not None:
        d['records'] = lst.get('name')
    opts = st.find('Options')
    if opts is not None:
        d['opts'] = opts.text
    return d

def parse_css(obj, oid):
    lc = obj.find('LocalCSS')
    style = None
    if lc is None:
        return None
    if lc.get('name'):
        style = lc.get('name')
    css = lc.text or ''
    for sel, body in re.findall(r'([^{}]+)\{([^}]*)\}', css):
        sel = sel.strip()
        m = re.match(r'^self(?:\.([A-Za-z_0-9-]+))?(?::(normal|hover|focus|pressed)\s+\.([a-z_]+))?$', sel)
        if not m:
            continue
        sty, state, sub = m.groups()
        decls = conv_decls(body)
        if not decls or state is None:
            continue
        st = STATE.get(state, '')
        if sub == 'self':
            local_css.append(f'.o_{oid}.o_{oid}.o_{oid}{st}{{{decl_str(decls)}}}')
        elif sub == 'text':
            decls = [('padding' + p[6:], v) if p.startswith('margin') else (p, v) for p, v in decls]
            local_css.append(f'.o_{oid}.o_{oid}.o_{oid}{st} .fm-tx{{{decl_str(decls)}}}')
        elif sub == 'icon':
            local_css.append(f'.o_{oid}.o_{oid}.o_{oid}{st} .fm-ic{{{decl_str(decls)}}}')
    return style

def parse_obj(o, lname, parent_abs):
    t = TYPE_MAP.get(o.get('type'), o.get('type'))
    oid = f'{re.sub(r"[^A-Za-z0-9]", "_", lname)}_{o.get("id")}'
    b = o.find('Bounds')
    top, left, bottom, right = (float(b.get(k)) for k in ('top', 'left', 'bottom', 'right'))
    d = {'id': oid, 't': t, 'b': [top, left, bottom - top, right - left]}
    style = parse_css(o, oid)
    if style:
        d['style'] = style
    fr = o.find('Field/FieldReference')
    if fr is not None:
        d['f'] = fr.find('TableOccurrenceReference').get('name') + '::' + fr.get('name')
        disp = o.find('Field/Display')
        vl = o.find('Field/ValueListReference')
        if vl is None:
            vl = o.find('.//ValueListReference')
        if vl is not None:
            d['vl'] = vl.get('name')
        fo = o.find('Field/Options')
        if fo is not None:
            d['fopt'] = int(fo.text)
        us = o.find('Field/Usage')
    if t == 'text':
        d['text'] = cdata_text(o.find('Text'))
    if t in ('button', 'popover'):
        lab = o.find('*/Label')
        d['label'] = cdata_text(lab)
        svg = svg_of(o.find('Button') if o.find('Button') is not None else o.find('PopoverButton'))
        if svg:
            d['icon'] = svg
        ic = o.find('*/IconData')
        if ic is not None:
            d['iconType'] = ic.get('type'); d['iconSize'] = ic.get('size')
    act = o.find('*/action')
    if act is not None:
        sr = act.find('ScriptReference')
        if sr is not None:
            d['script'] = sr.get('name')
        else:
            st = act.find('Step')
            if st is not None and not st.get('name').startswith('<'):
                d['step'] = step_of(st)
    h = o.find('Conditions/Hide')
    if h is not None:
        d['hide'] = h.find('Calculation/Text').text
        d['hideJs'] = calc_js(h.find('Calculation'))
        d['hideFind'] = h.get('findMode') == 'True'
    if t == 'webviewer':
        d['url'] = o.find('.//WebViewer//Text').text
    kids = []
    if t == 'portal':
        p = o.find('Portal')
        d['to'] = p.find('TableOccurrenceReference').get('name')
        opt = p.find('Options')
        d['rows'] = int(opt.get('show')); d['popt'] = int(opt.text)
        kids = p.findall('ObjectList/LayoutObject')
    elif t == 'group':
        kids = o.findall('GroupedButton/ObjectList/LayoutObject') + o.findall('ObjectList/LayoutObject')
    elif t == 'popover':
        pan = o.find('PopoverButton/PopoverPanel')
        pb = pan.find('Bounds')
        pt, pl, pbm, pr = (float(pb.get(k)) for k in ('top', 'left', 'bottom', 'right'))
        pd = {'id': oid + '_panel', 'b': [pt, pl, pbm - pt, pr - pl], 'pos': pan.get('position'),
              'title': cdata_text(pan.find('Title'))}
        # panel local css
        fake = ET.Element('x'); lc = pan.find('LocalCSS')
        if lc is not None:
            fake.append(lc); parse_css(fake, pd['id'])
        pd['kids'] = [parse_obj(k, lname, None) for k in pan.findall('ObjectList/LayoutObject')]
        d['panel'] = pd
    if kids:
        d['kids'] = [parse_obj(k, lname, None) for k in kids]
    return d

layouts = {}
for lay in root.iter('Layout'):
    if lay.get('width') is None:
        continue
    name = lay.get('name')
    th = lay.find('LayoutThemeReference').get('name')
    L = {'name': name, 'width': int(lay.get('width')), 'to': lay.find('TableOccurrenceReference').get('name'),
         'theme': themes.get(th, 'enlightened'), 'parts': []}
    for part in lay.iter('Part'):
        df = part.find('Definition')
        pd = {'type': df.get('type'), 'kind': int(df.get('kind')), 'size': int(df.get('size')), 'abs': int(df.get('absolute'))}
        lc = part.find('Definition/LocalCSS')
        pid = f'{re.sub(r"[^A-Za-z0-9]", "_", name)}_part{pd["kind"]}'
        pd['id'] = pid
        if lc is not None:
            fake = ET.Element('x'); fake.append(lc); pd['style'] = parse_css(fake, pid)
        pd['objs'] = [parse_obj(o, name, None) for o in part.findall('ObjectList/LayoutObject')]
        L['parts'].append(pd)
    layouts[name] = L

spec = {'tables': tables, 'valuelists': valuelists, 'tos': tos, 'rels': rels, 'layouts': layouts}
with open(f'{out}/spec.json', 'w') as f:
    json.dump(spec, f, ensure_ascii=False, indent=1)
with open(f'{out}/spec.js', 'w') as f:
    f.write('/* Generated from DES_2027.fmp12 (FileMaker Save-as-XML). Do not edit by hand. */\nwindow.FM_SPEC = ')
    json.dump(spec, f, ensure_ascii=False, separators=(',', ':'))
    f.write(';\n')
with open(f'{out}/local.css', 'w') as f:
    f.write('\n'.join(local_css))
print('layouts', list(layouts), 'css rules', len(local_css))
