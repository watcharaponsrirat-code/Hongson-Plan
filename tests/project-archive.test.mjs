import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApplication } from '../server.mjs';

test('archive lists only school documents and restricts both listing and downloads', async t=>{
  const root=await mkdtemp(join(tmpdir(),'hongson-archive-'));
  const app=createApplication({archiveRoot:root,dbPath:join(root,'test.sqlite'),seed:true});
  t.after(async()=>{await app.close();await rm(root,{recursive:true,force:true})});
  const dir=join(root,'2570','วิชาการ','ภาคเรียนที่ 2_2569','โครงการ');
  await mkdir(dir,{recursive:true});
  await writeFile(join(dir,'เอกสาร.docx'),'example');
  await writeFile(join(dir,'~$draft.docx'),'temporary');
  await writeFile(join(root,'other.pdf'),'outside');
  await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+app.server.address().port;
  async function login(username){
    const response=await fetch(base+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username,password:'Demo@2569'})});
    return {headers:{cookie:response.headers.get('set-cookie').split(';')[0]}};
  }
  const url=base+'/api/project-archive';
  assert.equal((await fetch(url)).status,401);
  const planner=await login('planner'), teacher=await login('teacher');
  const rows=await (await fetch(url,planner)).json();
  assert.equal(rows.length,1);
  assert.equal(rows[0].term,'ภาคเรียนที่ 2_2569');
  assert.equal(rows[0].year,'2570');
  const file=url+'?id='+rows[0].id;
  assert.equal((await fetch(url,teacher)).status,403);
  assert.equal((await fetch(file,teacher)).status,403);
  assert.equal((await fetch(url+'?id=../other.pdf',planner)).status,404);
  assert.equal(await (await fetch(file,planner)).text(),'example');
  await writeFile(join(dir,'ใหม่.xlsx'),'new');
  assert.equal((await (await fetch(url,planner)).json()).length,2);
});
