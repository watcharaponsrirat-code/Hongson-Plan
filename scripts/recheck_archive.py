from extract_archive import ROOT,extract
import os,sqlite3,hashlib,json,subprocess
from pathlib import Path
os.chdir(ROOT)
db=sqlite3.connect('file:data/archive-evidence.sqlite?mode=ro',uri=True)
assert db.execute('pragma integrity_check').fetchone()[0]=='ok'
files=json.loads(subprocess.check_output(['node','--input-type=module','-e',"import {listArchive} from './src/project-archive.mjs';console.log(JSON.stringify([...(await listArchive('references')).values()]))"]))
results={}
for f in files:
    fid=f['info']['id']
    p=ROOT/f['path']
    data=(Path('\\\\?\\'+str(p)) if os.name=='nt' else p).read_bytes()
    result=db.execute('select sha,kind,body from evidence where id=?',(fid,)).fetchone()
    digest=hashlib.sha256(data).hexdigest()
    kind,rows=extract(data)
    results[fid]=bool(result and digest==result[0] and kind==result[1] and rows==json.loads(result[2]))
    if len(results)%100==0:print(len(results),flush=True)
print(len(results),sum(results.values()),flush=True)
Path('data/archive-recheck.json').write_text(json.dumps(results),encoding='utf8')
