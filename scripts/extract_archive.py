"""Build a local evidence index from the same allowlist as the archive API."""
from pathlib import Path
import sys, json, io, hashlib, zipfile, re, os, sqlite3, subprocess, datetime
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'.runtime/archive-libs'))
from legacy_word import old_doc
from lxml import etree as ET
import xlrd
from openpyxl.utils import get_column_letter
from pypdf import PdfReader

def word_text(paragraph):
    chunks=[]
    for node in paragraph.iter():
        tag=node.tag.split('}')[-1]
        if tag=='t':chunks.append(node.text or '')
        elif tag in ('tab','br'):chunks.append(' ')
        elif tag=='sym':
            attrs={k.split('}')[-1]:v for k,v in node.attrib.items()}
            symbol=(attrs.get('font','').lower(),attrs.get('char','').upper().removeprefix('F0').removeprefix('00'))
            if symbol in {('wingdings 2','52'),('wingdings','FE')}:chunks.append('☑')
            elif symbol in {('wingdings 2','A3'),('wingdings','A8'),('wingdings','6F'),('webdings','63')}:chunks.append('☐')
    return ''.join(chunks)

def extract(raw):
    rows=[]
    def add(loc,text):
        if text.strip(): rows.append([loc,text.strip()])
    if raw.startswith(b'%PDF'):
        kind='pdf'
        for i,page in enumerate(PdfReader(io.BytesIO(raw)).pages,1):
            text=page.extract_text() or ''
            add(f'หน้า {i}',text or '[ไม่มีชั้นข้อความ]')
    elif raw.startswith(b'PK'):
        z=zipfile.ZipFile(io.BytesIO(raw))
        def xml(name):
            return ET.fromstring(z.read(name),ET.XMLParser(resolve_entities=False,no_network=True))
        def words(node):
            return ''.join(t.text or '' for t in node.findall('.//{*}t'))
        if 'word/document.xml' in z.namelist():
            kind='docx'
            for part in ['word/document.xml']+sorted(n for n in z.namelist() if re.fullmatch(r'word/(header\d+|footer\d+|footnotes|endnotes)\.xml',n)):
                label='ย่อหน้า' if part=='word/document.xml' else Path(part).stem
                for i,p in enumerate(xml(part).findall('.//{*}p'),1):
                    add(f'{label} {i}', word_text(p))
            if not rows:
                links={r.get('Id'):r.get('Target') for r in xml('word/_rels/document.xml.rels')}
                for i,pic in enumerate(xml('word/document.xml').findall('.//{*}blip'),1):
                    name=links.get(pic.get('{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed'))
                    if name and 'word/'+name in z.namelist():
                        image=z.read('word/'+name)
                        add(f'ภาพที่ {i}',f'{name} · {len(image):,} ไบต์ · SHA-256 {hashlib.sha256(image).hexdigest()}')
        else:
            kind='xlsx'
            strings=[words(s) for s in xml('xl/sharedStrings.xml')] if 'xl/sharedStrings.xml' in z.namelist() else []
            links={r.get('Id'):r.get('Target') for r in xml('xl/_rels/workbook.xml.rels')}
            for sheet in xml('xl/workbook.xml').findall('.//{*}sheet'):
                target=links[sheet.get('{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id')]
                part=target.lstrip('/') if target.startswith('/') else 'xl/'+target
                for row in xml(part).findall('.//{*}sheetData/{*}row'):
                    cells=[]
                    for c in row.findall('{*}c'):
                        val=c.findtext('{*}v') or ''
                        if c.get('t')=='s' and val: val=strings[int(val)]
                        if c.get('t')=='inlineStr': val=words(c)
                        formula=c.find('{*}f')
                        if formula is not None: val+=' [='+(formula.text or 'สูตรร่วม')+']'
                        if val.strip(): cells.append(c.get('r')+' '+val)
                    add(f"{sheet.get('name')} · แถว {row.get('r')}",' | '.join(cells))
    else:
        try:
            book=xlrd.open_workbook(file_contents=raw,on_demand=True)
        except xlrd.XLRDError:
            kind='doc'
            for i,line in enumerate(old_doc(raw).splitlines(),1): add(f'บรรทัด {i}',line)
        else:
            kind='xls'
            for sheet in book.sheets():
                for i in range(sheet.nrows):
                    add(f'{sheet.name} · แถว {i+1}',' | '.join(f'{get_column_letter(j+1)}{i+1} {v}' for j,v in enumerate(sheet.row_values(i)) if str(v).strip()))
            book.release_resources()
    return kind,rows

def build():
    os.chdir(ROOT)
    js="import {listArchive} from './src/project-archive.mjs';console.log(JSON.stringify([...(await listArchive('references')).values()]))"
    files=json.loads(subprocess.check_output(['node','--input-type=module','-e',js]))
    db=sqlite3.connect('data/archive-evidence.sqlite')
    refresh_symbols=db.execute('PRAGMA user_version').fetchone()[0]<1
    db.execute('CREATE TABLE IF NOT EXISTS evidence(id TEXT PRIMARY KEY,sha TEXT,mtime INTEGER,size INTEGER,kind TEXT,body TEXT,extracted TEXT,error TEXT)')
    for i,file in enumerate(files,1):
        path=Path('\\\\?\\'+str(ROOT/file['path'])) if os.name=='nt' else ROOT/file['path']
        fid=file['info']['id']
        kind=sha=error=''
        rows=[]
        size=mtime=0
        try:
            stat=path.stat()
            mtime=stat.st_mtime_ns//1000000
            size=stat.st_size
            raw=path.read_bytes()
            sha=hashlib.sha256(raw).hexdigest()
            cached=db.execute("SELECT kind FROM evidence WHERE id=? AND sha=? AND mtime=? AND error=''",(fid,sha,mtime)).fetchone()
            if cached and not (refresh_symbols and cached[0]=='docx'):continue
            kind,rows=extract(raw)
            if not rows:error='No text'
        except Exception as e:
            error=type(e).__name__+': '+str(e)[:150]
            print(i,error,flush=True)
        db.execute('INSERT OR REPLACE INTO evidence VALUES(?,?,?,?,?,?,?,?)',(fid,sha,mtime,size,kind,json.dumps(rows,ensure_ascii=False),datetime.datetime.now(datetime.timezone.utc).isoformat(),error))
        if i%50==0:db.commit();print(i,flush=True)
    if refresh_symbols:db.execute('PRAGMA user_version=1')
    db.commit()
    print(db.execute('SELECT kind,count(*),sum(error!="") FROM evidence GROUP BY kind').fetchall())
    db.close()

if __name__=='__main__':build()
