"""Read originals without changing them; preserve locators, formulas and page boundaries."""
from pathlib import Path
import json, hashlib, struct, zipfile, xml.etree.ElementTree as ET, io, re
from pypdf import PdfReader
from openpyxl import load_workbook
from PIL import Image
ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'reference-review';OUT.mkdir(exist_ok=True)
from legacy_word import old_doc
manifest=[]
for number,path in enumerate(sorted((ROOT/'references').iterdir()),1):
    if not path.is_file():continue
    raw=path.read_bytes();row={'id':f'R{number:02}', 'name':path.name,'bytes':len(raw),'sha256':hashlib.sha256(raw).hexdigest()};data={};lines=[]
    try:
        if raw.startswith(b'%PDF'):
            row['format']='pdf';reader=PdfReader(io.BytesIO(raw));data['pages']=[];row['pages']=len(reader.pages)
            for i,page in enumerate(reader.pages,1):
                text=page.extract_text() or '';data['pages'].append({'page':i,'text':text});lines.append(f'\n=== PAGE {i} ===\n{text}')
            row['lowTextPages']=[p['page'] for p in data['pages'] if len(re.sub(r'\s','',p['text']))<30]
        elif raw.startswith(b'PK'):
            z=zipfile.ZipFile(io.BytesIO(raw))
            if 'xl/workbook.xml' in z.namelist():
                row['format']='xlsx';wb=load_workbook(io.BytesIO(raw),read_only=False,data_only=False);cached=load_workbook(io.BytesIO(raw),read_only=False,data_only=True);data['sheets']=[]
                for ws in wb:
                    cells=[];lines.append(f'\n=== SHEET {ws.title} {ws.max_row}x{ws.max_column} ===')
                    for values in ws:
                        rowtext=[]
                        for c in values:
                            if c.value is None:continue
                            val=str(c.value) if not isinstance(c.value,(int,float,str,bool)) else c.value
                            cell={'cell':c.coordinate,'value':val}
                            if c.data_type=='f':cell['cached']=cached[ws.title][c.coordinate].value
                            cells.append(cell);rowtext.append(f'{c.coordinate}: {val}'+(f' [cached={cell["cached"]}]' if c.data_type=='f' else ''))
                        if rowtext:lines.append(' | '.join(rowtext))
                    data['sheets'].append({'name':ws.title,'rows':ws.max_row,'columns':ws.max_column,'merged':[str(r) for r in ws.merged_cells.ranges],'cells':cells})
                row['sheets']=[s['name'] for s in data['sheets']]
            elif 'word/document.xml' in z.namelist():
                row['format']='docx';ns={'w':'http://schemas.openxmlformats.org/wordprocessingml/2006/main'};parts=[]
                for name in z.namelist():
                    if re.match(r'word/(document|header\d+|footer\d+|footnotes|endnotes)\.xml$',name):
                        root=ET.fromstring(z.read(name));pars=[]
                        for p in root.findall('.//w:p',ns):pars.append(''.join(t.text or '' for t in p.findall('.//w:t',ns)))
                        text='\n'.join(pars);parts.append({'part':name,'text':text});lines.append(f'=== {name} ===\n{text}')
                data['parts']=parts
            else:raise ValueError('Unknown ZIP document format')
        elif raw.startswith(bytes.fromhex('d0cf11e0a1b11ae1')):
            row['format']='doc';data['text']=old_doc(raw);lines.append(data['text']);row['limitation']='Extracted Word main-story text; pagination/layout not rendered'
        elif raw.startswith(b'\x89PNG'):
            row['format']='png';im=Image.open(io.BytesIO(raw));row['dimensions']=im.size;row['status']='requires_visual_review';lines=['Image: visual review required']
        else:
            row['format']='text';data['text']=raw.decode('utf-8-sig');lines.append(data['text'])
        row.setdefault('status','extracted');text='\n'.join(lines);row['characters']=len(text)
        (OUT/(row['id']+'.txt')).write_text(text,encoding='utf-8');(OUT/(row['id']+'.json')).write_text(json.dumps(data,ensure_ascii=False,indent=2,default=str),encoding='utf-8')
    except Exception as e:row['status']='error';row['error']=f'{type(e).__name__}: {e}'
    manifest.append(row);print(json.dumps(row,ensure_ascii=False))
(OUT/'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf-8')
