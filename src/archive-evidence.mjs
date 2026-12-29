import { DatabaseSync } from 'node:sqlite';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { archiveRecord } from './procurement.mjs';

function fundingKey(year,group,term,title,amount){
  const name=title.replace(/[^\p{L}\p{M}\p{N}]/gu,'').replace(/^(โครงการ|กิจกรรม)/,'').replace(/^การแข่งขัน/,'แข่งขัน').replace('สนใจในด้าน','สนใจด้าน');
  return JSON.stringify([String(year),group,term,name,amount]);
}

// Use an explicitly marked resource sheet only when all five identifiers agree.
export function sheetFunding(file,rows,details=new Map()){
  const sheets=new Map(),result=[];
  for(const [loc,text] of rows){
    const sheet=loc.split(' · แถว ')[0];
    if(!sheets.has(sheet))sheets.set(sheet,[]);
    sheets.get(sheet).push(text);
  }
  for(const lines of sheets.values()){
    const title=lines.find(t=>t.startsWith('A2 '))?.slice(3);
    const term=lines.find(t=>t.startsWith('A3 '))?.replace(/[.\s…]/g,'').match(/[12]\/25\d\d/)?.[0];
    const totals=lines.filter(t=>/^A\d+ รวม/.test(t)).map(t=>Number(t.match(/\| F\d+ ([\d.]+)/)?.[1])).filter(n=>n>0);
    const marks=lines.flatMap(t=>[...t.matchAll(/\| G(?:[6-9]|10)\s+(?:\(\s*[\/ü✓✔]\s*\)|[☑þR])\s*เงิน(อุดหนุน|กิจกรรมฯ|บำรุงฯ|ระดมฯ|อื่น)/g)]);
    if(!title||!term||totals.length!==1)continue;
    const key=fundingKey(file.year,file.group,term,title,totals[0]);
    const items=[];
    for(const line of lines){
      const cells={};
      for(const part of line.split(' | ')){
        const cell=part.match(/^([A-G])\d+ (.*)$/s);
        if(cell)cells[cell[1]]=cell[2].replace(/\s*\[=.*$/s,'').trim();
      }
      if(!/^\d+(?:\.0+)?$/.test(cells.A)||!cells.B||!/^\d+(?:\.\d+)?$/.test(cells.F))continue;
      const amount=Number(cells.F);
      if(amount>0)items.push([cells.B,amount,[cells.C,cells.D].filter(Boolean).join(' ')]);
    }
    const reconciled=items.length&&items.reduce((s,item)=>s+Math.round(item[1]*100),0)===Math.round(totals[0]*100);
    if(!reconciled||marks.length>1)details.set(key,null);
    else if(!details.has(key))details.set(key,items);
    else if(JSON.stringify(details.get(key))!==JSON.stringify(items))details.set(key,null);
    if(marks.length!==1)continue;
    const type=({'อุดหนุน':'อุดหนุน','กิจกรรมฯ':'กิจกรรมพัฒนาผู้เรียน','บำรุงฯ':'บำรุงการศึกษา','ระดมฯ':'ระดมทรัพยากร'})[marks[0][1]];
    if(type)result.push([key,type]);
  }
  return result;
}

export function evidenceFields(kind,rows){
  const fields=[];
  const put=(label,loc,value)=>{
    if(value) fields.push({label,loc,value:value.trim()});
  };
  if(rows[0]?.[0].startsWith('ภาพที่ ')){
    put('หลักฐานภาพ','เอกสาร Word',`พบ ${rows.length} ภาพ ไม่มีชั้นข้อความ กรุณาตรวจภาพในต้นฉบับก่อนยืนยันกิจกรรม`);
    return fields;
  }
  if(kind.startsWith('xls')){
    for(const [loc,text] of rows){
      const value=text.replace(/^[A-Z]+\d+\s+/,'').trim();
      if(/แถว 2$/.test(loc) && /[ก-ฮa-z]/i.test(value) && !/^(ลำดับ|ที่\s*\||รายการ\s*\|)/.test(value)) put('หัวตารางกิจกรรม',loc,value);
      if(/^ภาคเรียน/.test(value)) put('ภาคเรียนในเอกสาร',loc,value);
      if(/^รวม| \| [A-Z]+\d+ รวม|BAHTTEXT\(|\[=SUM\(|บาทถ้วน\)/i.test(value)) put('แถวสรุปยอด',loc,text);
    }
  } else {
    const lines=rows.flatMap(([loc,text])=>text.split(/\r?\n|\s+(?=(?:2\.\s*(?:ชื่อ)?ผู้รับผิดชอบ|3\.\s*ชื่อโครงการ|17\.\s*งบประมาณ))/).map(t=>[loc,t.trim()])).filter(([,t])=>t);
    for(let i=0;i<lines.length;i++){
      const [loc,text]=lines[i];
      const value=text.replace(/^ส?(?=[\d๐-๙])[\d๐-๙]+\s*[.)]?\s*/,'');
      if(i<20){
        if(/^2\./.test(text)&&/^ชื่อผู้รับผิดชอบกิจกรรม/.test(value.replace(/\s/g,''))&&!value.startsWith('ชื่อผู้รับผิดชอบ')){
          put('ผู้รับผิดชอบ',loc,value.replace(/^ชื่\s*อ\s*ผู้\s*รั\s*บ\s*ผิ\s*ด\s*ช\s*อ\s*บ\s*กิ\s*จ\s*ก\s*ร\s*ร\s*ม\s*/,''));
        }
        if(/^โครงการที่\s*\d/.test(value)&&!fields.some(f=>f.label==='โครงการ'))put('โครงการ',loc,value);
        for(const [label,pattern] of [
          ['กิจกรรม',/^ชื่อกิจกรรม\s*[:：]?\s*/],
          ['ผู้รับผิดชอบ',/^(?:ชื่อ)?ผู้รับผิดชอบ(?:กิจกรรม|โครงการ)?\s*[:：]?\s*/],
          ['โครงการ',/^(?:ชื่อโครงการ(?:ที่)?|โครงการที่)\s*[:：]?\s*/]
        ]){
          if(!pattern.test(value)||fields.some(f=>f.label===label)) continue;
          const rest=value.replace(pattern,'').trim();
          if(rest) put(label,loc,rest);
          else if(lines[i+1]&&!/^[0-9๐-๙]+[.)](?![0-9๐-๙])/.test(lines[i+1][1])) put(label,...lines[i+1]);
        }
        if(/^ภาคเรียน/.test(value)) put('ภาคเรียนในเอกสาร',loc,value);
      }
      if(/^(?:งบประมาณ|จำนวนเงิน|รวมเป็นเงิน|รวมทั้งสิ้น)/.test(value)&&/[0-9๐-๙]/.test(value))put('งบตามเอกสาร',loc,text);
    }
  }
  return fields;
}

export function evidenceIndex(path){
  let cache;
  const approvalsPath=join(dirname(path),'archive-approvals.json');
  function read(fn){
    const db=new DatabaseSync(path,{readOnly:true});
    try{return fn(db)}finally{db.close()}
  }
  async function list(files){
    const entries=[...files.values()];
    if(!existsSync(path))return entries.map(f=>f.info);
    const version=(await stat(path)).mtimeMs;
    if(cache?.version!==version){
      const map=new Map();
      read(db=>{
        for(const r of db.prepare("SELECT id,kind,mtime,size,body,sha FROM evidence WHERE error=''").iterate()){
          const rows=JSON.parse(r.body);
          const fields=evidenceFields(r.kind,rows);
          const multiple=new Set(fields.filter(f=>f.label==='หัวตารางกิจกรรม').map(f=>f.value)).size>1;
          const title=multiple?undefined:fields.find(f=>['กิจกรรม','หัวตารางกิจกรรม'].includes(f.label))?.value||fields.find(f=>f.label==='โครงการ')?.value;
          const keywords=fields.filter(f=>['โครงการ','หัวตารางกิจกรรม'].includes(f.label)&&f.value!==title).map(f=>f.value).join(' ');
          const owner=fields.find(f=>f.label==='ผู้รับผิดชอบ')?.value;
          const review=rows.some(([,t])=>t==='[ไม่มีชั้นข้อความ]')||!title;
          map.set(r.id,{mtime:r.mtime,size:r.size,summary:{title,owner,keywords,review,sha:r.sha,kind:r.kind}});
        }
      });
      cache={version,map};
    }
    const {map}=cache;
    const approvals=existsSync(approvalsPath)?JSON.parse(readFileSync(approvalsPath,'utf8')).documents:{};
    return Promise.all(entries.map(async f=>{
      const r=map.get(f.info.id);
      if(!r)return f.info;
      const s=await stat(f.path).catch(()=>null);
      if(!s||s.size!==r.size||Math.abs(s.mtimeMs-r.mtime)>=2)return f.info;
      const confirmed=approvals[f.info.id];
      const approved=confirmed?.year===f.info.year&&confirmed?.sha===r.summary.sha;
      return {...f.info,evidence:{...r.summary,approved}};
    }));
  }
  function detail(id,bytes){
    if(!existsSync(path))return;
    const row=read(db=>db.prepare("SELECT kind,sha,body,extracted FROM evidence WHERE id=? AND error=''").get(id));
    if(!row||row.sha!==createHash('sha256').update(bytes).digest('hex'))return;
    const rows=JSON.parse(row.body);
    return {kind:row.kind,sha:row.sha,extracted:row.extracted,fields:evidenceFields(row.kind,rows),rows};
  }
  async function activities(files){
    const current=await list(files);
    const docs=new Map(current.filter(f=>/^docx?$/.test(f.evidence?.kind)).map(f=>[f.id,f]));
    if(!docs.size)return [];
    const result=new Map();
    read(db=>{
      const funding=new Map(),details=new Map();
      const books=new Map(current.filter(f=>f.evidence?.approved&&/^xlsx?$/.test(f.evidence.kind)).map(f=>[f.id,f]));
      for(const row of db.prepare("SELECT id,sha,body FROM evidence WHERE kind IN ('xls','xlsx') AND error=''").iterate()){
        const file=books.get(row.id);
        if(!file||file.evidence.sha!==row.sha)continue;
        for(const [key,type] of sheetFunding(file,JSON.parse(row.body),details))funding.set(key,funding.has(key)?null:type);
      }
      for(const row of db.prepare("SELECT id,sha,body FROM evidence WHERE kind IN ('doc','docx') AND error='' ORDER BY id").iterate()){
        const f=docs.get(row.id);
        if(!f||row.sha!==f.evidence.sha)continue;
        const item=archiveRecord(f,JSON.parse(row.body));
        if(!item)continue;
        const v=item.values;
        if(v[6]>0&&f.evidence.approved){
          const match=fundingKey(f.year,f.group,v[11],v[3],v[6]);
          const type=funding.get(match);
          if(!v[7]&&type){
            v[7]=type;
            item.missing=item.missing.filter(label=>label!=='ประเภทงบประมาณ');
          }
          if(!funding.has(match)||type===v[7]){
            item.lines=(details.get(match)||[]).map(([name,amount,note],i)=>[v[0],i+1,name,amount,note]);
          }
        }
        const key=JSON.stringify([f.year,f.group,item.values[11],item.values[3].replace(/\s/g,'')]);
        const prior=result.get(key);
        if(!prior)result.set(key,item);
        else if(prior.origin!==f.name||JSON.stringify(item.values.slice(1))!==JSON.stringify(prior.values.slice(1))){
          prior.duplicates=(prior.duplicates||1)+1;
        }
      }
    });
    return [...result.values()];
  }
  return {list,detail,activities};
}
