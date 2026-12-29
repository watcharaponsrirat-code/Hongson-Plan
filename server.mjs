import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { listArchive, archivePath } from './src/project-archive.mjs';
import { evidenceIndex } from './src/archive-evidence.mjs';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, extname, resolve } from 'node:path';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { openDatabase, ROLES, hashPassword, verifyPassword, publicUser } from './src/database.mjs';
import { applyCatalogBrands, mutate, visibleState, totals, DomainError } from './src/domain.mjs';
import { reportCsvRows } from './src/reports.mjs';
import { headers as activityHeaders, liveRecords } from './src/procurement.mjs';
import { procurementWorkbook } from './src/procurement-workbook.mjs';
import { readSchoolReferenceCatalog, prepareReferenceAction } from './src/project-references.mjs';

const ROOT=dirname(fileURLToPath(import.meta.url));
const has=(u,...roles)=>u.roles.some(r=>roles.includes(r));
const fail=(status,message,details={})=>{throw Object.assign(new Error(message),{status,...details});};
const digest=t=>createHash('sha256').update(t).digest('hex');
const day=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Bangkok',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const csvCell=value=>{let s=String(value??'');if(/^[=+@\-\t\r]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};
const csv=rows=>'\ufeff'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n');

export function createApplication({dbPath=join(ROOT,'data','hongson-demo.sqlite'),seed=false,archiveRoot=join(ROOT,'references')}={}) {
  const canReadArchive = user => has(user,'planner','plan_head','director','admin');
  let archive;
  const evidence=evidenceIndex(join(archiveRoot,'..','data','archive-evidence.sqlite'));
  const store=openDatabase(dbPath,seed), db=store.db, attempts=new Map();
  const materialPath=join(ROOT,'public','material-catalog.json');
  const materialCatalog=existsSync(materialPath)?JSON.parse(readFileSync(materialPath,'utf8')):{schemaVersion:1,version:'unavailable',items:[],sources:[],issues:[]};
  if(!Array.isArray(materialCatalog.items)||materialCatalog.items.some(row=>!row.id||row.kind!=='price'||!row.name||!Number.isSafeInteger(row.data?.unitPrice)||row.data.unitPrice<0)) {
    store.close();throw new Error('รูปแบบบัญชีราคาวัสดุไม่ถูกต้อง');
  }
  const insertReference=db.prepare('INSERT OR IGNORE INTO "references"(id,body) VALUES(?,?)');
  db.exec('BEGIN IMMEDIATE');
  try {
    for(const row of materialCatalog.items)insertReference.run(row.id,JSON.stringify(row));
    db.exec('COMMIT');
  } catch(error) {db.exec('ROLLBACK');store.close();throw error;}
  const setupRequired=()=>!db.prepare('SELECT 1 FROM users LIMIT 1').get();
  function establishSession(res,user) {
    const token=randomBytes(32).toString('hex'),csrf=randomBytes(24).toString('hex');
    db.prepare('DELETE FROM sessions WHERE expires<?').run(Date.now());
    db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(digest(token),user.id,csrf,Date.now()+8*3600*1000);
    res.setHeader('Set-Cookie',`hongson_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800`);
    return json(res,200,{user:publicUser(user),csrf});
  }
  function auth(req) {
    const token=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('hongson_session='))?.slice(16);
    if(!token)return null;
    const session=db.prepare('SELECT * FROM sessions WHERE token_hash=? AND expires>?').get(digest(token),Date.now());
    if(!session)return null;
    const user=store.user(session.user_id);if(!user||user.disabled)return null;
    return {user,session};
  }
  function requireAuth(req) {
    const ctx=auth(req);
    if(!ctx)fail(401,'กรุณาเข้าสู่ระบบ',{setupRequired:setupRequired()});
    if(req.method==='POST'&&req.headers['x-csrf-token']!==ctx.session.csrf)fail(403,'โทเคนความปลอดภัยไม่ถูกต้อง กรุณาโหลดหน้าใหม่');
    return ctx;
  }
  function tasks(state,user) {
    const result=[], today=day();
    const push=(id,project,title,kind,dueDate='')=>result.push({id,projectId:project?.id,title,kind,dueDate,overdue:!!dueDate&&dueDate<today,read:state.notifications.some(n=>n.userId===user.id&&(n.taskId===id||n.id===id))});
    for(const p of state.projects) {
      const mine=p.ownerId===user.id;
      if(mine&&['draft','returned'].includes(p.status))push(`project:${p.id}:${p.version}`,p,`${p.status==='returned'?'แก้ไข':'ส่ง'}โครงการ: ${p.data.title||'ร่างไม่มีชื่อ'}`,'project',state.settings.projectDeadline);
      if(p.status==='submitted'&&has(user,'planner','plan_head'))push(`review:${p.id}:${p.version}`,p,`ตรวจโครงการ: ${p.data.title}`,'review');
      if(p.status==='reviewed'&&has(user,'director'))push(`approve:${p.id}:${p.version}`,p,`อนุมัติโครงการ: ${p.data.title}`,'review');
      if(p.approvedVersionId&&mine) {
        const snap=state.versions.find(v=>v.id===p.approvedVersionId)?.data||p.data;
        if(snap.startDate&&snap.endDate>=today)push(`activity:${p.id}`,p,`จัดกิจกรรม: ${snap.title}`,'activity',snap.startDate);
        const s=state.summaries.find(x=>x.projectId===p.id);
        if(!s||['draft','returned'].includes(s.status))push(`summary:${p.id}:${s?.version||0}`,p,`ส่งสรุปผล: ${snap.title}`,'summary',state.settings.summaryDeadline);
      }
    }
    for(const r of state.requests) {
      const p=state.projects.find(p=>p.id===r.projectId);
      if(r.ownerId===user.id&&['draft','returned'].includes(r.status))push(`request:${r.id}:${r.version}`,p,'จัดทำ/แก้ไขคำขอ: '+(p?.data.title||''),'request');
      if(r.status==='submitted'&&has(user,'planner','plan_head'))push(`request-review:${r.id}:${r.version}`,p,'ตรวจคำขอ: '+(p?.data.title||''),'request');
      if(r.status==='reviewed'&&has(user,'director'))push(`request-approve:${r.id}:${r.version}`,p,'อนุมัติคำขอ: '+(p?.data.title||''),'request');
      if(r.status==='approved'&&['spend','purchase'].includes(r.type)&&!state.commitments.some(c=>c.requestId===r.id||c.requestIds?.includes(r.id))&&has(user,'procurement'))push(`procurement:${r.id}`,p,'ยืนยันพัสดุ: '+(p?.data.title||''),'procurement');
    }
    for(const c of state.commitments)if(c.amount>c.paid&&has(user,'finance'))push(`payment:${c.id}:${c.version}`,state.projects.find(p=>p.id===c.projectId),'บันทึกจ่าย: '+(state.projects.find(p=>p.id===c.projectId)?.data.title||''),'finance');
    for(const s of state.summaries)if(s.status==='submitted'&&has(user,'planner','plan_head'))push(`summary-review:${s.id}:${s.version}`,state.projects.find(p=>p.id===s.projectId),'ตรวจสรุปผล: '+(s.data?.outcome||''),'summary');
    return result;
  }
  function view(user,state=store.load()) {
    const safe=visibleState(state,user);
    safe.schoolReferenceCatalog=readSchoolReferenceCatalog();
    safe.references=applyCatalogBrands(safe.references,materialCatalog.items);
    safe.materialCatalog={...materialCatalog,items:undefined};
    safe.budgets=safe.projects.map(p=>({projectId:p.id,...totals(state,p.id)}));
    const ids=new Set(safe.projects.map(x=>x.id));
    safe.attachments=db.prepare('SELECT id,project_id AS projectId,name,type,size,created_at AS createdAt FROM attachments').all().filter(a=>ids.has(a.projectId));
    return safe;
  }
  function json(res,status,data) {res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));}
  async function body(req) {
    if(!String(req.headers['content-type']||'').startsWith('application/json'))fail(415,'กรุณาส่งข้อมูลแบบ JSON');
    let size=0,chunks=[];
    for await(const chunk of req){size+=chunk.length;if(size>8*1024*1024)fail(413,'ข้อมูลใหญ่เกิน 8 MB');chunks.push(chunk);}
    try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{fail(400,'ข้อมูล JSON ไม่ถูกต้อง');}
  }
  function projectAccess(state,user,id) {if(!view(user,state).projects.some(p=>p.id===id))fail(403,'ไม่มีสิทธิ์เข้าถึงกิจกรรมนี้');}
  function adminSave(user,input) {
    if(!has(user,'admin'))fail(403,'เฉพาะผู้ดูแลระบบ');
    let existing=input.id?store.user(input.id):null;
    if(input.id&&!existing)fail(404,'ไม่พบบัญชี');
    if(existing&&existing.version!==input.version)fail(409,'ข้อมูลบัญชีเปลี่ยนแล้ว กรุณาโหลดใหม่');
    const username=typeof input.username==='string'?input.username.trim().toLowerCase():'';
    const name=typeof input.name==='string'?input.name.trim():'';
    if(!/^[a-z0-9_.-]{3,40}$/.test(username))fail(400,'ชื่อบัญชีใช้ a-z ตัวเลข _ . - ความยาว 3–40 ตัว');
    if(!name||name.length>150)fail(400,'กรุณาระบุชื่อไม่เกิน 150 ตัวอักษร');
    if(!Array.isArray(input.roles)||!input.roles.length||input.roles.some(r=>!ROLES.includes(r)))fail(400,'บทบาทไม่ถูกต้อง');
    const changingPassword=!existing||(input.password!==undefined&&input.password!=='');
    if(changingPassword&&(typeof input.password!=='string'||input.password.length<8||input.password.length>200))fail(400,'รหัสผ่านต้องมีความยาว 8–200 ตัวอักษร');
    if(existing?.roles.includes('admin')&&(!input.roles.includes('admin')||input.disabled)&&store.users().filter(u=>u.id!==existing.id&&!u.disabled&&u.roles.includes('admin')).length===0)fail(400,'ต้องมีผู้ดูแลระบบที่ใช้งานได้อย่างน้อยหนึ่งคน');
    const row={id:existing?.id||randomUUID(),username,name,roles:[...new Set(input.roles)],disabled:!!input.disabled,version:(existing?.version||0)+1,passwordHash:changingPassword?hashPassword(input.password):existing.passwordHash};
    return store.transaction(state=>{
      try{db.prepare('INSERT INTO users(id,username,body) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET username=excluded.username,body=excluded.body').run(row.id,row.username,JSON.stringify(row));}catch(e){if(e.message.includes('UNIQUE'))fail(409,'ชื่อบัญชีนี้ถูกใช้แล้ว');throw e;}
      if(existing)db.prepare('DELETE FROM sessions WHERE user_id=?').run(existing.id);
      state.audit.push({id:randomUUID(),action:'user.save',actorId:user.id,actorName:user.name,entityId:row.id,at:new Date().toISOString(),detail:{username:row.username,roles:row.roles,disabled:row.disabled}});
      return publicUser(row);
    });
  }
  function exportRows(state,type,params) {
    return reportCsvRows(state,type,Object.fromEntries(params));
  }
  const server=http.createServer(async(req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','same-origin');res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    try {
      const host=req.headers.host||'';
      if(!/^(127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/.test(host))fail(403,'อนุญาตเฉพาะการเปิดผ่าน localhost');
      const url=new URL(req.url,`http://${host}`);
      if(req.method==='GET'&&url.pathname==='/api/health')return json(res,200,{ok:true,app:'hongson-plan',mode:'local',database:'sqlite',schemaVersion:1});
      if(req.method==='POST') {
        if(req.headers.origin&&req.headers.origin!==`http://${host}`)fail(403,'แหล่งที่มาของคำขอไม่ถูกต้อง');
        if(req.headers['sec-fetch-site']==='cross-site')fail(403,'ไม่รับคำขอข้ามเว็บไซต์');
      }
      if(url.pathname==='/api/setup'&&req.method==='GET')return json(res,200,{required:setupRequired()});
      if(url.pathname==='/api/setup'&&req.method==='POST') {
        if(!setupRequired())fail(409,'ระบบมีบัญชีผู้ดูแลแล้ว กรุณาเข้าสู่ระบบ');
        const data=await body(req),username=typeof data?.username==='string'?data.username.trim().toLowerCase():'',name=typeof data?.name==='string'?data.name.trim():'',password=data?.password;
        if(!/^[a-z0-9_.-]{3,40}$/.test(username))fail(400,'ชื่อบัญชีใช้ a-z ตัวเลข _ . - ความยาว 3–40 ตัว');
        if(!name||name.length>150)fail(400,'กรุณาระบุชื่อผู้ดูแลไม่เกิน 150 ตัวอักษร');
        if(typeof password!=='string'||password.length<12||password.length>200)fail(400,'รหัสผ่านต้องมีความยาว 12–200 ตัวอักษร');
        const user={id:randomUUID(),username,name,roles:['admin'],passwordHash:hashPassword(password),version:1,disabled:false};
        store.transaction(state=>{
          // Recheck while holding the write lock so two first-run forms cannot
          // create competing administrators after awaiting their request bodies.
          if(!setupRequired())fail(409,'มีการตั้งค่าผู้ดูแลแล้ว กรุณาเข้าสู่ระบบ');
          db.prepare('INSERT INTO users(id,username,body) VALUES(?,?,?)').run(user.id,user.username,JSON.stringify(user));
          state.audit.push({id:randomUUID(),action:'system.setup',actorId:user.id,actorName:user.name,entityId:user.id,at:new Date().toISOString(),detail:{username:user.username}});
        });
        return establishSession(res,user);
      }
      if(url.pathname==='/api/login'&&req.method==='POST') {
        const data=await body(req),username=String(data.username||'').toLowerCase();
        const key=`${req.socket.remoteAddress}:${username}`,entry=attempts.get(key);
        if(entry&&entry.until>Date.now()&&entry.count>=12)fail(429,'ลองเข้าสู่ระบบบ่อยเกินไป กรุณารอหนึ่งนาที');
        const user=store.users().find(u=>u.username.toLowerCase()===username);
        if(!user||user.disabled||!verifyPassword(String(data.password||''),user.passwordHash)) {attempts.set(key,{count:entry&&entry.until>Date.now()?entry.count+1:1,until:Date.now()+60000});fail(401,'ชื่อบัญชีหรือรหัสผ่านไม่ถูกต้อง');}
        attempts.delete(key);return establishSession(res,user);
      }
      if(url.pathname.startsWith('/api/')) {
        const {user,session}=requireAuth(req);
        if(req.method==='GET'&&url.pathname==='/api/bootstrap')return json(res,200,{user:publicUser(user),users:store.users().map(u=>has(user,'admin')?publicUser(u):{id:u.id,name:u.name,username:u.username,roles:u.roles}),state:view(user),csrf:session.csrf,integrations:{sheets:false,phone:false,archive:canReadArchive(user)}});
        if(req.method==='GET' && url.pathname==='/api/procurement-activities'){
          if(!has(user,'procurement','planner','plan_head','director','admin'))fail(403,'ไม่มีสิทธิ์ดึงข้อมูลกิจกรรม');
          const params=url.searchParams, scope=params.get('scope')||'approved';
          if(!['approved','archive','review'].includes(scope))fail(400,'ประเภทข้อมูลไม่ถูกต้อง');
          if(scope==='review'&&!canReadArchive(user))fail(403,'เฉพาะผู้ตรวจสอบแผน');
          const records=scope==='archive'?[]:liveRecords(store.load());
          if(scope!=='review'){
            const archived=await evidence.activities(await listArchive(archiveRoot));
            records.push(...archived.filter(r=>scope==='archive'||!r.duplicates));
          }
          const q=params.get('q')?.trim().toLowerCase();
          const rows=records.filter(({values:v,missing,origin})=>
            (scope!=='approved'||(v[8]==='อนุมัติ'&&(origin||!missing.length)))&&
            (!params.get('year')||String(v[1])===params.get('year'))&&
            (!params.get('term')||v[11]===params.get('term'))&&
            (!params.get('group')||v[5]===params.get('group'))&&
            (!params.get('id')||v[0]===params.get('id'))&&
            (!q||[v[0],v[2],v[3],v[4],v[5],v[7],v[9],v[10]].join(' ').toLowerCase().includes(q)));
          if(params.get('format')==='xlsx'){
            const data=procurementWorkbook(rows.filter(r=>!r.duplicates),scope!=='approved',params.get('layout')==='flat');
            res.writeHead(200,{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':'attachment; filename="activities-'+scope+'.xlsx"','Cache-Control':'no-store'});
            return res.end(data);
          }
          return json(res,200,{scope,headers:activityHeaders,detailHeaders:['รหัสกิจกรรม','ลำดับ','รายการหรือหมวด','งบประมาณ (บาท)','หมายเหตุ'],rows});
        }
        if(req.method==='GET' && url.pathname==='/api/project-archive') {
          if(!canReadArchive(user)) fail(403,'ไม่มีสิทธิ์เข้าถึงคลังโครงการ');
          const id=url.searchParams.get('id');
          if(id===null || !archive) archive=await listArchive(archiveRoot);
          if(id===null) return json(res,200,await evidence.list(archive));
          const file=archive.get(id);
          try {
            const path=await archivePath(archiveRoot,file);
            if(!path) fail(404,'ไม่พบเอกสาร');
            const bytes=await readFile(path);
            if(url.searchParams.get('view')==='details'){
              const detail=evidence.detail(id,bytes);
              if(!detail) fail(409,'ยังไม่มีรายละเอียดที่ตรงกับไฟล์ปัจจุบัน กรุณาดึงข้อมูลอีกครั้ง');
              return json(res,200,{...file.info,...detail});
            }
            res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(file.info.name),'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
            return res.end(bytes);
          } catch(error) {
            if(error.code==='ENOENT') fail(404,'ไม่พบเอกสาร กรุณาโหลดคลังใหม่');
            throw error;
          }
        }
        if(req.method==='POST'&&url.pathname==='/api/logout'){db.prepare('DELETE FROM sessions WHERE token_hash=?').run(session.token_hash);res.setHeader('Set-Cookie','hongson_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');return json(res,200,{ok:true});}
        if(req.method==='POST'&&url.pathname==='/api/action') {
          const data=await body(req),{user}=requireAuth(req);
          // A user can be changed or signed out while a request body arrives.
          // Use the current actor and CSRF token immediately before any write.
          if(!data||typeof data.action!=='string')fail(400,'ไม่ระบุการทำงาน');
          const {state,result}=data.action==='user.save'?adminSave(user,data):store.transaction(s=>{
            prepareReferenceAction(s,data);
            const evidence=data.evidence||data.data?.evidence||[];
            for(const id of evidence){const file=db.prepare('SELECT project_id FROM attachments WHERE id=?').get(id);if(!file)fail(400,'ไม่พบไฟล์หลักฐาน');projectAccess(s,user,file.project_id);const target=data.projectId||s.requests.find(x=>x.id===data.id)?.projectId||s.commitments.find(x=>x.id===(data.commitmentId||data.id))?.projectId||s.summaries.find(x=>x.id===data.id)?.projectId;if(target&&target!==file.project_id)fail(400,'ไฟล์หลักฐานต้องเป็นของกิจกรรมเดียวกัน');}
            return mutate(s,user,data);
          });
          return json(res,200,{result,state:view(user,state)});
        }
        if(req.method==='POST'&&url.pathname==='/api/upload') {
          const data=await body(req),{user}=requireAuth(req);projectAccess(store.load(),user,data.projectId);
          if(!String(data.name||'').trim()||!data.data||!/^[A-Za-z0-9+/]*={0,2}$/.test(data.data))fail(400,'ไฟล์ไม่ถูกต้อง');
          const bytes=Buffer.from(data.data,'base64');if(bytes.length===0||bytes.length>5*1024*1024)fail(400,'ไฟล์ต้องมีขนาดมากกว่า 0 และไม่เกิน 5 MB');
          const id=randomUUID(),name=String(data.name).replace(/[\\/\r\n\x00]/g,'_').slice(0,180);
          db.prepare('INSERT INTO attachments VALUES(?,?,?,?,?,?,?,?)').run(id,data.projectId,user.id,name,String(data.type||'application/octet-stream').slice(0,100),bytes.length,bytes,new Date().toISOString());
          return json(res,201,{id,name});
        }
        if(req.method==='GET'&&url.pathname.startsWith('/api/files/')) {
          const f=db.prepare('SELECT * FROM attachments WHERE id=?').get(url.pathname.slice(11));if(!f)fail(404,'ไม่พบไฟล์');projectAccess(store.load(),user,f.project_id);
          res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Disposition':`attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`,'Cache-Control':'no-store'});return res.end(Buffer.from(f.content));
        }
        if(req.method==='GET'&&url.pathname==='/api/export') {
          const type=url.searchParams.get('type')||'budget';if(!['budget','strategy','quarter','standards','summaries','plan'].includes(type))fail(400,'ประเภทรายงานไม่ถูกต้อง');
          res.writeHead(200,{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':`attachment; filename="hongson-${type}.csv"`,'Cache-Control':'no-store'});return res.end(csv(exportRows(view(user),type,url.searchParams)));
        }
        fail(404,'ไม่พบ API ที่ร้องขอ');
      }
      if(req.method!=='GET'&&req.method!=='HEAD')fail(405,'วิธีเรียกไม่รองรับ');
      const allowed={'/':'index.html','/index.html':'index.html','/app.js':'app.js','/procurement-template.js':'procurement-template.js','/grant-model.js':'grant-model.js','/allotment-workbook.js':'allotment-workbook.js','/dashboard.js':'dashboard.js','/project-template.js':'project-template.js','/reference-picker.js':'reference-picker.js','/style.css':'style.css','/downloads/material-prices-2569.xlsx':'downloads/material-prices-2569.xlsx'};
      const filename=allowed[url.pathname];if(!filename)fail(404,'ไม่พบหน้า');
      const file=join(ROOT,'public',filename);if(!existsSync(file))fail(503,'หน้าจออยู่ระหว่างการติดตั้ง');
      const data=readFileSync(file);res.writeHead(200,{'Content-Type':{'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.xlsx':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}[extname(file)],'Cache-Control':'no-cache'});res.end(req.method==='HEAD'?undefined:data);
    }catch(error){if(!res.headersSent)json(res,error.status||500,{error:error.status?error.message:'เกิดข้อผิดพลาดภายในระบบ กรุณาลองใหม่',...(typeof error.setupRequired==='boolean'?{setupRequired:error.setupRequired}:{}),...(process.env.NODE_ENV==='test'?{detail:error.message}:{})});else res.end();if(!error.status)console.error(error);}
  });
  server.requestTimeout=30000;
  return {server,db,store,close:async()=>{if(server.listening)await new Promise((ok,err)=>server.close(e=>e?err(e):ok()));store.close();}};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const app=createApplication({dbPath:process.env.HONGSON_DB||join(ROOT,'data','hongson-demo.sqlite')});
  const port=Number(process.env.PORT||4310);
  app.server.listen(port,'127.0.0.1',()=>console.log(`Hongson Plan: http://127.0.0.1:${port}\nSQLite: ${process.env.HONGSON_DB||join(ROOT,'data','hongson-demo.sqlite')}\nOpen the app to create your administrator account on first use.`));
  app.server.on('error',e=>{console.error(e.message);process.exitCode=1;});
  for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>app.close().then(()=>process.exit(0)));
}
