import {DatabaseSync} from 'node:sqlite';
import {readFileSync,writeFileSync,existsSync,mkdirSync} from 'node:fs';
import {evidenceFields} from '../src/archive-evidence.mjs';
import {listArchive} from '../src/project-archive.mjs';
import {createHash} from 'node:crypto';
const db=new DatabaseSync('data/archive-evidence.sqlite',{readOnly:true});
const files=await listArchive('references');
const recheck=existsSync('data/archive-recheck.json')?JSON.parse(readFileSync('data/archive-recheck.json')):{};
const issues=[],docs=[],sheets=[],hashes=new Map(),counts={};
const norm=t=>t.replace(/ภาคเรียน.*$/,'').replace(/^(?:ชื่อ)?กิจกรรม\s*/,'').replace(/[^\p{L}\p{M}\p{N}]/gu,'').toLowerCase();
const term=t=>t.match(/ภาคเรียน\s*(?:ที่)?[\s.]*([12])[\s.]*[/_-][\s.]*(25\d\d)/)?.slice(1).join('/');
const n=v=>/^-?[\d,]+(?:\.\d+)?$/.test(v?.trim())?Number(v.replaceAll(',','')):null;
const duplicates=new Map();
for(const [id,{info:f,path}] of files){
 const r=db.prepare('select * from evidence where id=?').get(id);
 const year=f.year;
 const c=counts[year]??={files:0,hash:0,extracted:0,documents:0,books:0,products:0,sums:0,pairs:0};
 c.files++;
 const issue=(type,loc,note)=>issues.push({year,type,path,loc,note});
 if(!r||r.error||createHash('sha256').update(readFileSync(path)).digest('hex')!==r.sha){issue('ไฟล์ไม่ตรงฐานข้อมูล','–','ตรวจต้นฉบับ');continue}
 c.hash++;if(recheck[id])c.extracted++;
 if(hashes.has(r.sha))issue('สำเนาตรงกัน','SHA-256',hashes.get(r.sha));
 else hashes.set(r.sha,path);
 duplicates.set(r.sha,(duplicates.get(r.sha)||0)+1);
 const rows=JSON.parse(r.body),fields=evidenceFields(r.kind,rows);
 const field=k=>fields.find(a=>a.label===k);
 const expected=term(f.term),key=[year,f.group,f.term].join('|');
 if(!r.kind.startsWith('xls')){
  c.documents++;
  if(field('หลักฐานภาพ')){issue('หลักฐานภาพ','ภาพที่ 1–'+rows.length,'ไม่มีชั้นข้อความ ตรวจภาพจากไฟล์ Word');continue}
  for(const k of ['ผู้รับผิดชอบ','โครงการ'])if(!field(k))issue('ตรวจหัวข้อ','ส่วนต้น',k);
  const actual=term(rows.slice(0,6).map(x=>x[1]).join(' '));
  if(expected&&actual&&expected!==actual)issue('ภาคเรียนในเอกสารต่างจากโฟลเดอร์',rows[0][0],actual+' เทียบกับ '+expected);
  if(expected&&!actual)issue('อ่านภาคเรียนไม่ได้',rows[0][0],'โฟลเดอร์ '+expected);
  const b=field('งบตามเอกสาร'),v=b?.value.split('ประเภทงบ')[0].match(/[\d,]+(?:\.\d+)?/g);
  const amount=v?.length===2&&['16','17'].includes(v[0])?n(v[1]):null;
  if(amount===null)issue('ตรวจงบในเอกสาร',b?.loc||'หัวข้อ 17',b?.value.slice(0,120)||'ไม่พบจำนวนเงินที่อ่านได้ ห้ามตีความเป็นศูนย์');
  if(field('ผู้รับผิดชอบ')?.value.includes('น า ย'))issue('ตรวจข้อความ PDF',field('ผู้รับผิดชอบ').loc,'ชื่อมีช่องว่างระหว่างตัวอักษร');
  docs.push({key,title:norm(field('กิจกรรม')?.value||''),amount,issue,year,path,loc:b?.loc,actual});
  continue;
 }
 c.books++;
 const tabs=Map.groupBy(rows,([loc])=>loc.split(' · แถว ')[0]);
 const titles=fields.filter(x=>x.label==='หัวตารางกิจกรรม');
 if(new Set(titles.map(x=>x.value)).size>1)issue('หลายชื่อในไฟล์เดียว','แถว 2',titles.map(t=>t.loc.split(' · ')[0]+' — '+t.value).join(' / '));
 for(const [tab,lines] of tabs){
  const title=titles.find(f=>f.loc===tab+' · แถว 2')?.value;
  if(!title)continue;
  const actual=term(lines.slice(0,5).map(x=>x[1]).join(' '));
  if(expected&&actual&&actual!==expected)issue('ภาคเรียนในชีตต่างจากโฟลเดอร์',tab,actual+' เทียบกับ '+expected+' · '+title);
  if(expected&&!actual)issue('อ่านภาคเรียนในชีตไม่ได้',tab,title);
  const totals=[],cells=new Map();
  for(const [loc,text] of lines){
   const row=Number(loc.split(' · แถว ')[1]);
   const cols={};
   for(const part of text.split(' | ')){
    const m=part.match(/^([A-Z]+)(\d+) (.*)$/s);
    if(m)cols[m[1]]=n(m[3].split('[=')[0].trim());
   }
   const {C,E,F}=cols;
   cells.set(row,F);
   if(row>=6&&[C,E,F].every(Number.isFinite)){
    c.products++;
    if(Math.abs(C*E-F)>.005){
     const label=text.split(' | ').find(p=>/^B\d+ /.test(p))||'';
     const factor=[...label.matchAll(/(\d+)\s*(วัน|คน)/g)].find(m=>Math.abs(C*E*Number(m[1])-F)<.005);
     if(factor)c.explained=(c.explained||0)+1;
     else issue('จำนวน × ราคาไม่ตรงยอด',loc,label+' · '+C+' × '+E+' = '+(C*E).toFixed(2)+' แต่ F'+row+' = '+F);
    }
   }
   if(/รวม|BAHTTEXT\(|\[=SUM\(|บาทถ้วน\)/i.test(text)&&Number.isFinite(F)&&!Number.isFinite(E))totals.push({loc,F});
   const sum=text.match(/(?:^| \| )F\d+ [^|]*?\[=SUM\(\$?F\$?(\d+):\$?F\$?(\d+)\)\]/i);
   if(sum&&Number.isFinite(F)&&+sum[2]<row&&+sum[1]<=+sum[2]){
    let total=0,valid=true;
    for(let j=+sum[1];j<=+sum[2];j++){if(cells.get(j)===null)valid=false;total+=cells.get(j)??0}
    if(valid){c.sums++;if(Math.abs(total-F)>.005)issue('ยอด SUM ไม่ตรง',loc,'F'+sum[1]+':F'+sum[2]+' รวม '+total.toFixed(2)+' แต่บันทึก '+F)}
   }
  }
  if(totals.length===1&&actual===expected&&expected)sheets.push({key,title:norm(title),...totals[0],path,actual});
 }
}
for(const d of docs){
 if(d.title.length<6||!d.actual||d.amount===null)continue;
 const matches=sheets.filter(s=>s.key===d.key&&s.title===d.title&&s.actual===d.actual);
 if(matches.length!==1||docs.filter(a=>a.key===d.key&&a.title===d.title).length!==1)continue;
 counts[d.year].pairs++;
 const s=matches[0];
 if(Math.abs(d.amount-s.F)>.005)d.issue('งบโครงการต่างจากชีต',d.loc,d.amount+' บาท เทียบกับ '+s.F+' บาท · '+s.path+' · '+s.loc);
}
const groups=Object.groupBy(issues,x=>x.type);
console.log(counts,'distinct',hashes.size,'groups',[...duplicates.values()].filter(n=>n>1).length,'db',db.prepare('select count(*) n from evidence').get().n);
for(const [type,items] of Object.entries(groups))console.log(type,items.length,new Set(items.map(x=>x.path)).size);
db.close();
mkdirSync('reference-review',{recursive:true});
writeFileSync('reference-review/audit-data.json',JSON.stringify({counts,issues}));
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const sum=key=>Object.values(counts).reduce((a,c)=>a+(c[key]||0),0);
const priority=['งบโครงการต่างจากชีต','จำนวน × ราคาไม่ตรงยอด','ตรวจงบในเอกสาร','ภาคเรียนในเอกสารต่างจากโฟลเดอร์','ตรวจข้อความ PDF','หลักฐานภาพ','ภาคเรียนในชีตต่างจากโฟลเดอร์','อ่านภาคเรียนในชีตไม่ได้','หลายชื่อในไฟล์เดียว','สำเนาตรงกัน'];
const rank=t=>priority.includes(t)?priority.indexOf(t):99;
issues.sort((a,b)=>rank(a.type)-rank(b.type)||a.year.localeCompare(b.year));
const link=path=>'<a href="../'+path.split(/[\\/]/).map(encodeURIComponent).join('/')+'">'+esc(path.split(/[\\/]/).pop())+'</a>';
const note=r=>{
 if(r.type==='สำเนาตรงกัน')return 'ตรงกับ '+link(r.note)+'<small>'+esc(r.note)+'</small>';
 if(r.type!=='งบโครงการต่างจากชีต')return esc(r.note);
 const [amount,p,...rest]=r.note.split(' · ');
 return '<b>'+esc(amount)+'</b><br>'+link(p)+'<small>'+esc(rest.join(' · '))+'</small>';
};
const html=`<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ตรวจหลักฐานปี 2569 และ 2570</title>
<style>
[hidden]{display:none!important}*{box-sizing:border-box}body{background:#f2f6f7;color:#173648;margin:0;font:16px/1.65 "Leelawadee UI",Tahoma,sans-serif}main{max-width:1240px;margin:auto;padding:24px}
header{background:#123c48;color:white;border-radius:16px;padding:24px 30px}h1{font-size:28px;margin:4px 0}h2{font-size:20px}header small{color:#b2e8dc}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(185px,1fr));gap:14px;margin:18px 0}.cards div,article{background:white;padding:16px;border-radius:12px}strong{display:block;color:#116855;font-size:26px}
a{color:#075e81}small{display:block;color:#486576}select,input,button{font:inherit;border:1px solid #b3c7ce;background:white;border-radius:7px;padding:7px;max-width:100%}button{cursor:pointer}nav{display:flex;flex-wrap:wrap;gap:8px}input{flex:1;min-width:180px}
table{width:100%;border-collapse:collapse;table-layout:fixed;background:white}th,td{padding:12px;text-align:left;vertical-align:top;border-bottom:1px solid #dde7e8;overflow-wrap:anywhere}th{background:#dbeae9;position:sticky;top:0}th:first-child{width:20%}th:nth-child(2){width:37%}td:first-child{color:#82401b;font-weight:bold}
@media(max-width:680px){main{padding:10px}thead{display:none}table,tbody,tr,td{display:block}tr{border-bottom:6px solid #edf3f5}}
@media print{nav{display:none}tr{break-inside:avoid}th{position:static}}
</style><main><header><small>โรงเรียนห้องสอนศึกษา · งานแผนและงบประมาณ · ${new Date().toLocaleDateString('th-TH')}</small><h1>ผลตรวจหลักฐานปีงบประมาณ 2569 และ 2570</h1>เอกสารภายในโรงเรียน · ใช้ตรวจสอบกับต้นฉบับก่อนรับรองยอด</header>
<section class="cards"><div>ตรวจไฟล์ด้วย SHA-256<strong>${sum('hash')} / ${files.size}</strong>ดึงซ้ำตรงกัน ${sum('extracted')} ไฟล์</div><div>เทียบงบกับชีตได้<strong>${sum('pairs')} คู่</strong>ยอดต่างกัน ${groups['งบโครงการต่างจากชีต']?.length||0} คู่</div><div>ตรวจจำนวน × ราคา<strong>${sum('products').toLocaleString('th-TH')} แถว</strong>ต้องตรวจ ${groups['จำนวน × ราคาไม่ตรงยอด']?.length||0} แถว</div><div>ตรวจสูตร SUM คอลัมน์ F<strong>${sum('sums')} สูตร</strong>ยอดต่างกัน ${groups['ยอด SUM ไม่ตรง']?.length||0} สูตร</div></section>
<article><b>ขอบเขตการตรวจ</b> ${Object.entries(counts).map(([y,c])=>y+' มี '+c.files+' ไฟล์ เทียบได้ '+c.pairs+' คู่').join(' • ')}<br>
จับคู่เมื่อชื่อกิจกรรมหลังตัดช่องว่างและเครื่องหมาย กลุ่มงาน ปี และภาคเรียนตรงกัน โดยต้องมีเอกสารและยอดสรุปที่จับคู่ได้อย่างละหนึ่งรายการ ไฟล์อื่นยังไม่ได้ยืนยันยอดข้ามเอกสาร ตัวเลขใน Excel เป็นค่าที่บันทึกไว้ ตรวจเฉพาะแถวที่อ่านจำนวน ราคา และยอดได้ รวมตัวคูณวันหรือคนที่อธิบายยอดได้ ${sum('explained')} แถว<br>
พบเนื้อหาไม่ซ้ำ ${hashes.size} ชุด ชีตเก่าและชีตตัวอย่างอาจทำให้ปีต่างกัน รายการด้านล่างเป็นจุดให้ตรวจ ไม่ใช่ข้อสรุปว่าต้นฉบับผิด จำนวนรายการอาจซ้ำไฟล์เดียวกัน</article>
<h2>รายการที่ควรตรวจสอบ</h2><nav><select id="yr" aria-label="ปี"><option value="">ทุกปี</option><option>2569</option><option>2570</option></select><select id="cat" aria-label="ประเภท"><option value="">ทุกประเภท</option>${Object.keys(groups).sort((a,b)=>rank(a)-rank(b)).map(k=>'<option value="'+esc(k)+'">'+esc(k)+' ('+groups[k].length+')</option>').join('')}</select><input type="search" placeholder="ค้นหากลุ่มงาน ชื่อไฟล์ หรือยอดเงิน" id="search"><button onclick="window.print()">พิมพ์ผลที่เลือก</button></nav><p id="count"></p>
<table><thead><tr><th>ปีและประเด็น</th><th>ต้นฉบับและตำแหน่ง</th><th>รายละเอียดที่พบ</th></tr></thead><tbody>${issues.map(r=>'<tr data-year="'+r.year+'" data-cat="'+esc(r.type)+'"><td>'+r.year+'<br>'+esc(r.type)+'</td><td>'+link(r.path)+'<small>'+esc(r.path.split(/[\\/]/).slice(2,-1).join(' / '))+'</small>'+esc(r.loc)+'</td><td>'+note(r)+'</td></tr>').join('')}</tbody></table>
<script>
const get=id=>document.getElementById(id);
function filter(){let n=0;for(const row of document.querySelectorAll('tbody tr')){row.hidden=!!((get('yr').value&&row.dataset.year!==get('yr').value)||(get('cat').value&&row.dataset.cat!==get('cat').value)||!row.textContent.toLowerCase().includes(get('search').value.toLowerCase().trim()));if(!row.hidden)n++}get('count').textContent='แสดง '+n+' รายการ'}
document.addEventListener('input',filter);filter()
</script></main></html>`;
writeFileSync('reference-review/archive-audit.html',html);
