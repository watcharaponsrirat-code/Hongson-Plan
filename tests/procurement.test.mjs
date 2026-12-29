import {flatValues} from '../public/procurement-template.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {inflateRawSync} from 'node:zlib';
import {liveRecords,archiveRecord,headers} from '../src/procurement.mjs';
import {procurementWorkbook} from '../src/procurement-workbook.mjs';
import {createApplication} from '../server.mjs';

function snapshot(){
  const data={title:'=A7 & <ทดสอบ>',fiscalYear:'2570',term:'2',academicYear:'2569',strategicProjectName:'โครงการหลัก',strategicProjectReference:{code:'1.2'},group:'ภาษาไทย',administrationGroup:'กลุ่มบริหารงานวิชาการ',responsible:'ครู ก, ครู ข; ครู ค',procurementMonth:'ตุลาคม',activityMonth:'02/2570',rationale:'หนึ่ง\nสอง',objectives:'ก\nข',resources:[{name:'กระดาษ',source:'อุดหนุน',unitPrice:101,quantity:1.5},{name:'หมึก',source:'เงินอุดหนุน',unitPrice:200,quantity:2}]};
  return {projects:[{id:'fixed',approvedVersionId:'v',data:{title:'pending'}}],versions:[{id:'v',projectId:'fixed',data}],requests:[]};
}
function unzip(bytes){
  const files={};
  for(let i=0;bytes.readUInt32LE(i)===0x04034b50;){
    const start=i+30+bytes.readUInt16LE(i+26);
    const end=start+bytes.readUInt32LE(i+18);
    files[bytes.toString('utf8',i+30,start)]=inflateRawSync(bytes.subarray(start,end)).toString();
    i=end;
  }
  return files;
}
test('one activity per approved snapshot, stable identity, dates, budget and linked sub-budgets',()=>{
  const state=snapshot();
  const [r]=liveRecords(state);
  assert.equal(headers.length,16);
  assert.deepEqual(r.values,['fixed',2570,'1.2 โครงการหลัก','=A7 & <ทดสอบ>','กลุ่มบริหารงานวิชาการ','ภาษาไทย',5.52,'อุดหนุน','อนุมัติ','ครู ก','ครู ข; ครู ค','2/2569','10/2569','02/2570','หนึ่ง\nสอง','ก\nข']);
  assert.deepEqual(r.missing,[]);
  assert.deepEqual(r.lines.map(l=>l.slice(0,4)),[['fixed',1,'กระดาษ',1.52],['fixed',2,'หมึก',4]]);
  state.versions[0].data.title='เปลี่ยนชื่อ';
  state.versions[0].data.resources[1].source='กิจกรรม';
  assert.equal(liveRecords(state)[0].values[0],'fixed');
  assert.deepEqual(liveRecords(state)[0].missing,['ประเภทงบประมาณ']);
  state.requests.push({projectId:'fixed',type:'unable',status:'approved'});
  assert.equal(liveRecords(state)[0].values[8],'ยกเลิก');
});
test('template keeps 3 sheets, expands ranges, writes typed amounts and treats formulas as text',()=>{
  const rows=Array.from({length:50},()=>liveRecords(snapshot())[0]);
  const files=unzip(procurementWorkbook(rows));
  assert.match(files['xl/workbook.xml'],/งบย่อย \(ถ้ามี\)/);
  const main=files['xl/worksheets/sheet2.xml'];
  assert.match(main,/A1:P53/);assert.match(main,/I4:I53/);
  assert.match(main,/G4" s="8"><v>5.52<\/v>/);
  assert.ok(main.includes('=A7 &amp; &lt;ทดสอบ&gt;'));
  assert.ok(!main.includes('<f>'));
  assert.match(files['xl/worksheets/sheet3.xml'],/A1:E103/);
});
test('archive never claims approval or chooses an unmarked funding source',()=>{
  const rows=['1. ชื่อกิจกรรม เปิดบ้าน ภาคเรียนที่ 2/2569','2. ชื่อผู้รับผิดชอบกิจกรรม ครู ก กลุ่มบริหารงานวิชาการ','3. ชื่อโครงการ 1.2 ทดสอบ','4. กลยุทธ์','16. ระยะเวลา','จัดซื้อในเดือน กุมภาพันธ์ 2570','17. งบประมาณ 300,000 บาท อุดหนุน กิจกรรมพัฒนาผู้เรียน','18. การประเมินผล'].map(t=>['',t]);
  const r=archiveRecord({id:'abc',year:'2570',group:'1.วิชาการ'},rows);
  assert.deepEqual(r.values.slice(6,9),[300000,'','']);
  assert.equal(r.values[12],'02/2570');
});
test('procurement can pull JSON and Excel, cannot access draft projects or other archive files',async t=>{
  const app=createApplication({dbPath:':memory:',seed:true,archiveRoot:'tests/fixtures/no-archive'});
  t.after(()=>app.close());
  await new Promise(done=>app.server.listen(0,'127.0.0.1',done));
  const base='http://127.0.0.1:'+app.server.address().port+'/api/';
  async function session(username){
    const res=await fetch(base+'login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username,password:'Demo@2569'})});
    return {headers:{cookie:res.headers.get('set-cookie').split(';')[0]}};
  }
  const url=base+'procurement-activities';
  const p=await session('procurement');
  assert.equal((await fetch(url)).status,401);
  assert.equal((await fetch(url,await session('teacher'))).status,403);
  assert.equal((await fetch(url+'?scope=review',p)).status,403);
  assert.equal((await fetch(base+'project-archive',p)).status,403);
  const state=snapshot();
  app.db.prepare('INSERT INTO projects(id,body) VALUES(?,?)').run('fixed',JSON.stringify(state.projects[0]));
  app.db.prepare('INSERT INTO versions(id,project_id,body) VALUES(?,?,?)').run('v','fixed',JSON.stringify(state.versions[0]));
  assert.equal((await (await fetch(url+'?year=2570',p)).json()).rows.length,1);
  assert.equal((await (await fetch(url+'?year=2569',p)).json()).rows.length,0);
  const file=await fetch(url+'?format=xlsx&id=fixed',p);
  assert.equal(file.status,200);
  assert.ok(unzip(Buffer.from(await file.arrayBuffer()))['xl/worksheets/sheet2.xml'].includes('fixed'));
});

test('activity download panel switches to archive, filters, shows all rows and displays escaped details',async()=>{
  const {readFileSync}=await import('node:fs');
  const {runInNewContext}=await import('node:vm');
  const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
  const panel={isConnected:true},elements=new Map(),controls=Array.from({length:4},()=>({value:''}));
  controls[0].value='approved';
  const buttons=[{},{}];
  const $=key=>{if(!elements.has(key))elements.set(key,{value:''});return elements.get(key)};
  const rows=Array.from({length:12},(_,i)=>{const row=liveRecords(snapshot())[0];row.values[0]='ARC-'+i;return row});
  let preview;
  const context={flatValues,panel,$,$$:key=>key==='select'?controls:buttons,boot:{integrations:{}},select:()=>'',input:()=>'',opts:()=>'',empty:()=>'',money:String,esc:s=>String(s).replaceAll('<','&lt;'),showModal:(title,body)=>{preview=body},URLSearchParams,location:{},api:async url=>({headers,rows:url.endsWith('archive')?rows:[]})};
  runInNewContext(source.slice(source.indexOf('function activityDownloads('),source.indexOf('function renderProcurement('))+';activityDownloads(panel)',context);
  await new Promise(done=>setImmediate(done));
  assert.equal($('[data-excel]').disabled,true);
  controls[0].value='archive';await controls[0].onchange();
  assert.equal($('[data-excel]').disabled,false);
  assert.match($('.table-wrap').innerHTML,/ARC-0/);assert.match($('.table-wrap').innerHTML,/ARC-11/);
  $('input').value='ARC-10';$('input').oninput();
  assert.doesNotMatch($('.table-wrap').innerHTML,/ARC-11/);
  $('.table-wrap').onclick({target:{closest:()=>({dataset:{view:'0'}})}});
  assert.ok(preview.includes('&lt;ทดสอบ'));
  $('[data-excel]').onclick();assert.match(context.location.href,/scope=archive.*q=ARC-10&format=xlsx&layout=flat/);
});

test('funding names follow explicit markers and preserve named other sources',async()=>{
  const {archiveFunding}=await import('../src/procurement.mjs');
  for(const mark of ['☑','🗹','R','þ','✓','✔','\uF052','\uF0FE']){
    assert.equal(archiveFunding('ประเภทงบประมาณ ☐ อุดหนุน '+mark+' กิจกรรมพัฒนาผู้เรียน ☐ อื่นๆ'),'กิจกรรมพัฒนาผู้เรียน');
  }
  assert.equal(archiveFunding('☑ อื่น ๆ (ระบุ..เงินสวัสดิการ..)'),'เงินสวัสดิการ');
  assert.equal(archiveFunding('☑ อื่น ๆ (ระบุ...........)'),'อื่น ๆ');
  assert.equal(archiveFunding('☑ อุดหนุน ☑ บำรุงการศึกษา'),'');
  assert.equal(archiveFunding('☐ อุดหนุน ☐ ระดมทรัพยากร'),'');
});

test('objective boundaries survive inline Word headings and missing section 14 title',()=>{
  const file={id:'inline',year:'2570',group:'งาน'};
  for(const end of ['14. เป้าหมาย','14.1 เป้าหมายเชิงปริมาณ','14.1.เป้าหมายเชิงปริมาณ']){
    const rows=['1. ชื่อกิจกรรม ทดลอง','2. ชื่อผู้รับผิดชอบกิจกรรม ครู ก','3. ชื่อโครงการ ตัวอย่าง','4. กลยุทธ์',
      '12. หลักการและเหตุผล ข้อความเดิม13. วัตถุประสงค์','13.1 เพื่อเรียนรู้   13.2 เพื่อฝึกปฏิบัติ'+end,'ข้อมูลเป้าหมาย'].map(value=>['',value]);
    assert.equal(archiveRecord(file,rows).values[15],'13.1 เพื่อเรียนรู้\n13.2 เพื่อฝึกปฏิบัติ');
  }
});

test('old project forms retain long project names and sections 11 and 12 in full',()=>{
  const project='ชื่อโครงการยาว'.repeat(35);
  const rows=['1. ชื่อโครงการ ปีใหม่ ภาคเรียนที่ 2/2569','2. ผู้รับผิดชอบกิจกรรม ครู ก','3. ชื่อโครงการ '+project,'4. กลยุทธ์',
    '11. หลักการและเหตุผล','ย่อหน้าแรก','ย่อหน้าถัดไป12. วัตถุประสงค์','12.1 เพื่อพัฒนา','13. เป้าหมาย','13.1 เป้าหมายเชิงปริมาณ'].map(value=>['',value]);
  const {values}=archiveRecord({id:'older',year:'2570',group:'งาน'},rows);
  assert.equal(values[2],project);
  assert.equal(values[3],'ปีใหม่');
  assert.equal(values[14],'ย่อหน้าแรก\nย่อหน้าถัดไป');
  assert.equal(values[15],'12.1 เพื่อพัฒนา');
});

test('single worksheet keeps all published activities, narrative text and budgets in one row each',async()=>{
  const {readFileSync}=await import('node:fs');
  const {rows}=JSON.parse(readFileSync(new URL('../public/activities-2569-2570.pages.json',import.meta.url)));
  const files=unzip(procurementWorkbook(rows,false,true));
  assert.equal(Object.keys(files).filter(k=>k.startsWith('xl/worksheets/')).length,1);
  const sheet=files['xl/worksheets/sheet2.xml'];
  assert.equal(sheet.match(/<row /g).length,rows.length+3);
  assert.ok(sheet.includes('autoFilter ref="A3:Q'+(rows.length+3)+'"'));
  for(const row of rows){
    const values=flatValues(row);
    assert.equal(values[14].split('\n').length,3);
    assert.equal(values[14].replace(/\s/g,''),row.values[14].replace(/\s/g,''));
    assert.equal(values[6],row.values[6]);
    assert.equal(values[16].length>0,row.lines.length>0);
  }
});
