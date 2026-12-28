import test from 'node:test';
import assert from 'node:assert/strict';
import { evidenceFields, evidenceIndex } from '../src/archive-evidence.mjs';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';

test('archive fields preserve paragraph, page and sheet provenance',()=>{
  const lines=[['หน้า 1','1. ชื่อกิจกรรม ภาษาไทย\n2. ผู้รับผิดชอบกิจกรรม ครู ก\n3. ชื่อโครงการ\nพัฒนาผู้เรียน'],['หน้า 2','17. งบประมาณ 500 บาท']];
  const fields=evidenceFields('pdf',lines);
  assert.deepEqual(fields.map(f=>f.value),['ภาษาไทย','ครู ก','พัฒนาผู้เรียน','17. งบประมาณ 500 บาท']);
  assert.equal(fields.at(-1).loc,'หน้า 2');
  const sheets=[['ก · แถว 2','A2 กิจกรรม ภาษาไทย'],['ก · แถว 9','A9 รวม | F9 500 [=SUM(F5:F8)]'],['ข · แถว 10','A10 รวม | F10 500']];
  assert.deepEqual(evidenceFields('xlsx',sheets).map(f=>f.loc),sheets.map(r=>r[0]));
  assert.equal(evidenceFields('docx',[['ภาพที่ 1','photo']])[0].label,'หลักฐานภาพ');
});

test('detail requires original bytes and a matching record',async t=>{
  const {mkdtemp,rm}=await import('node:fs/promises');
  const {join}=await import('node:path');
  const {tmpdir}=await import('node:os');
  const dir=await mkdtemp(join(tmpdir(),'evidence-test-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const path=join(dir,'index.sqlite');
  const db=new DatabaseSync(path);
  db.exec('CREATE TABLE evidence(id,kind,sha,body,extracted,error)');
  const sha=createHash('sha256').update('original').digest('hex');
  db.prepare("INSERT INTO evidence VALUES('a','docx',?,?,'now','')").run(sha,JSON.stringify([['ย่อหน้า 1','ชื่อกิจกรรม ก']]));
  db.close();
  const index=evidenceIndex(path);
  assert.equal(index.detail('a','original').fields[0].value,'ก');
  assert.equal(index.detail('a','changed'),undefined);
  assert.equal(index.detail('b','original'),undefined);
});

test('only the confirmed file and year inherit approval, without inventing the funding type',async t=>{
  const {mkdtemp,writeFile,rm,stat}=await import('node:fs/promises');
  const {join}=await import('node:path');
  const {tmpdir}=await import('node:os');
  const dir=await mkdtemp(join(tmpdir(),'confirmed-archive-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const path=join(dir,'index.sqlite'),file=join(dir,'activity.docx');
  await writeFile(file,'bytes');
  const s=await stat(file);
  const db=new DatabaseSync(path);
  db.exec('CREATE TABLE evidence(id,kind,sha,body,mtime,size,error)');
  const sha=createHash('sha256').update('bytes').digest('hex');
  db.prepare("INSERT INTO evidence VALUES('a','docx',?,?,?,?,'')").run(sha,JSON.stringify([['1','1. ชื่อกิจกรรม ทดสอบ'],['2','2. ชื่อผู้รับผิดชอบกิจกรรม ครู ก']]),s.mtimeMs,s.size);
  db.close();
  const index=evidenceIndex(path);
  const files=new Map([['a',{path:file,info:{id:'a',name:'activity.docx',year:'2570',group:'วิชาการ'}}]]);
  for(const [year,hash,status] of [['2569',sha,''],['2570','changed',''],['2570',sha,'อนุมัติ']]){
    await writeFile(join(dir,'archive-approvals.json'),JSON.stringify({documents:{a:{year,sha:hash}}}));
    const [row]=await index.activities(files);
    assert.equal(row.values[8],status);
    assert.equal(row.values[7],'');
    assert.equal(row.missing.includes('สถานะโครงการ'),!status);
  }
});

test('supplemental material sheets require a marked type, period, title and positive total',async()=>{
  const {sheetFunding}=await import('../src/archive-evidence.mjs');
  const file={year:'2570',group:'วิชาการ'};
  const rows=['A2 โครงการเปิดบ้าน','A3 ภาคเรียนที่ 2 / 2569','A6 1 | G6 ( /) เงินอุดหนุน','A31 รวม | F31 1000.0'].map(t=>['หน้าแรก · แถว 1',t]);
  assert.deepEqual(sheetFunding(file,rows),[[JSON.stringify(['2570','วิชาการ','2/2569','เปิดบ้าน',1000]),'อุดหนุน']]);
  assert.deepEqual(sheetFunding(file,rows.slice(0,3)),[]);
  assert.deepEqual(sheetFunding(file,[...rows,['หน้าแรก · แถว 7','A7 2 | G7 þ เงินกิจกรรมฯ']]),[]);
});
