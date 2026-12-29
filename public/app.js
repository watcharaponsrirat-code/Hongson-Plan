import { SOPAA_STAGES, PROJECT_TEMPLATE_ID, PROJECT_PRINT_CSS, projectTemplateHtml, resourceLineTotal } from './project-template.js'; import { projectReferenceEditor, collectProjectReferences, installReferencePickers } from './reference-picker.js'; import { buildDashboard } from './dashboard.js'; import { grantImportYear, previewGrants, grantPeriod, fundingLabels, fundingIndex, grantKey } from './grant-model.js'; import { readGrantWorkbook } from './allotment-workbook.js'; import { flatValues } from './procurement-template.js';
const templateStyles = document.createElement('style');
templateStyles.textContent = PROJECT_PRINT_CSS;
document.head.append(templateStyles);
const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clone = value => structuredClone(value);
const money = n => (Number(n || 0) / 100).toLocaleString('th-TH', {minimumFractionDigits:2,maximumFractionDigits:2});
const baht = n => Number(n || 0) / 100;
const satang = n => Math.round(Number(n || 0) * 100);
const dateText = d => d ? new Date(d).toLocaleDateString('th-TH', {day:'numeric',month:'short',year:'numeric'}) : 'ยังไม่กำหนด';
const roleNames = {teacher:'ครูผู้รับผิดชอบ',planner:'เจ้าหน้าที่งานแผน',plan_head:'หัวหน้างานแผน',director:'ผู้อำนวยการ',procurement:'พัสดุ',finance:'การเงิน',admin:'ผู้ดูแลระบบ'};
const statusNames = {draft:'ฉบับร่าง',submitted:'รอตรวจ',reviewed:'รอ ผอ.อนุมัติ',approved:'อนุมัติแล้ว',returned:'ส่งคืนแก้ไข',accepted:'ตรวจรับแล้ว',blocked:'ยังไม่เชื่อมจริง',pending:'รอดำเนินการ',active:'กันไว้รอจ่าย',paid:'จ่ายครบแล้ว',cancelled:'ยกเลิกแล้ว',released:'คืนวงเงินแล้ว'};
const requestNames = {unable:'รายงานไม่สามารถจัดกิจกรรม',items:'ขอเปลี่ยนรายการ',spend:'ขอใช้เงิน',quarter:'ขอเปลี่ยนไตรมาส',purchase:'ขอจัดซื้อจัดจ้าง',budget:'ขอเปลี่ยนงบประมาณ'};
const categories = ['บุคลากร','งบประมาณ','วัสดุ','การประสานงาน/บริหาร','สถานที่','อื่น ๆ'];
let boot, state, page = 'dashboard', pageArgs = {}, projectTab = 'details', reportType = 'budget', reportFilters = {}, projectFilter = '', dashboardFilters = {}, selected = new Set(), toastTimer, sessionRecovery = null;
let projectStorageNote = 'บันทึกข้อมูลบนเซิร์ฟเวอร์';
const app = $('#app'), modal = $('#modal');
const has = (...roles) => boot?.user?.roles?.some(role => roles.includes(role));
const my = p => p.ownerId === boot?.user?.id;
const project = id => state.projects.find(p => p.id === id);
const title = id => project(id)?.data?.title || 'ไม่พบโครงการ';
const approved = p => state.versions.find(v => v.id === p.approvedVersionId)?.data;
const totalData = d => (d?.resources || []).reduce((sum,r) => sum + resourceLineTotal(r),0);
const badge = status => `<span class="badge ${esc(status)}">${esc(statusNames[status] || status)}</span>`;
const empty = (heading = 'ยังไม่มีรายการ', note = 'เมื่อมีข้อมูล รายการจะแสดงที่นี่') => `<div class="empty"><div class="empty-symbol">▤</div><h3>${heading}</h3><p>${note}</p></div>`;
const btn = (label, action, id = '', cls = '', extra = '') => `<button type="button" class="${cls}" data-action="${action}" data-id="${esc(id)}" ${extra}>${label}</button>`;
const input = (name,label,value='',type='text',extra='') => `<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;
const area = (name,label,value='',extra='') => `<label class="full">${label}<textarea name="${name}" ${extra}>${esc(value)}</textarea></label>`;
const opts = (values,chosen='',blank='เลือกข้อมูล') => `${blank !== null ? `<option value="">${blank}</option>`:''}${values.map(v => {const a=typeof v==='object'?v:{value:v,label:v};return `<option value="${esc(a.value)}" ${String(chosen)===String(a.value)?'selected':''}>${esc(a.label)}</option>`}).join('')}`;
const select = (name,label,values,value='',blank='เลือกข้อมูล') => `<label>${label}<select name="${name}">${opts(values,value,blank)}</select></label>`;
const uniqueOptions = values => [...new Set(values.filter(value=>value!==undefined&&value!==null&&String(value).trim()).map(String))];
const withCurrent = (values,current) => uniqueOptions([...values,current]);
const monthOptions = ['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน','กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม'];
const administrationOptions = ['กลุ่มบริหารงานวิชาการ','กลุ่มบริหารงานงบประมาณ','กลุ่มบริหารงานบุคคล','กลุ่มบริหารงานทั่วไป'];
const unitOptions = ['ชิ้น','อัน','ชุด','เล่ม','เล่ม/ชุด','แผ่น','รีม','กล่อง','แพ็ค','ด้าม','แท่ง','ม้วน','ขวด','ถุง','คู่','เครื่อง','ตัว','เมตร','กิโลกรัม','ลิตร','คน','ครั้ง','วัน'];
const yearOptions = current => {const year=Number(new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Bangkok',year:'numeric'}).format(new Date()))+543;return withCurrent(Array.from({length:7},(_,i)=>year-3+i),current).sort()};
const referenceOptions = kind => uniqueOptions((state?.references||[]).filter(row=>row.kind===kind).map(row=>row.name));
const personOptions = () => uniqueOptions([boot?.user?.name,...(boot?.users||[]).map(user=>user.name),...(state?.projects||[]).map(item=>item.data?.responsible)]);
let choiceCounter=0;
function suggestedInput(name,label,value='',values=[],extra='') {const id=`choices-${name.replace(/[^a-zA-Z0-9_-]/g,'-')}-${++choiceCounter}`;return input(name,label,value,'text',`list="${id}" ${extra}`)+`<datalist id="${id}">${withCurrent(values,value).map(option=>`<option value="${esc(option)}"></option>`).join('')}</datalist>`}
const notice = (text,info=false) => `<div class="notice ${info?'info':''}"><span>ⓘ</span><div>${text}</div></div>`;
const attachmentLinks = ids => `<div class="attachment-list">${(ids || []).map(id => `<a href="/api/files/${encodeURIComponent(id)}" target="_blank" rel="noopener">↧ ${esc(state.attachments?.find(a=>a.id===id)?.name || 'ไฟล์หลักฐาน')}</a>`).join('')}</div>`;
function budget(p) {
  const d=approved(p), bySource={};
  for(const r of d?.resources || []) {bySource[r.source] ||= {approved:0,paid:0,reserved:0,available:0};bySource[r.source].approved+=resourceLineTotal(r)}
  for(const c of state.commitments.filter(c=>c.projectId===p.id)){bySource[c.source] ||= {approved:0,paid:0,reserved:0,available:0};bySource[c.source].paid+=c.paid;bySource[c.source].reserved+=c.amount-c.paid}
  const b={approved:0,paid:0,reserved:0,available:0,bySource};
  for(const row of Object.values(bySource)){row.available=row.approved-row.paid-row.reserved;for(const k of ['approved','paid','reserved','available'])b[k]+=row[k]}
  return b;
}
async function api(path, data) {
  const response = await fetch(path, {method:data?'POST':'GET',headers:data?{'Content-Type':'application/json','X-CSRF-Token':boot?.csrf || ''}:{},credentials:'same-origin',body:data?JSON.stringify(data):undefined});
  const result=await response.json().catch(()=>({}));
  if(!response.ok) {
    const error=Object.assign(new Error(result.error || result.message || `เกิดข้อผิดพลาด (${response.status})`),{status:response.status,setupRequired:result.setupRequired===true});
    if(response.status===401&&path!=='/api/login'){expireSession();error.sessionExpired=true;}
    throw error;
  }
  return result;
}
async function refresh(){boot=await api('/api/bootstrap');state=boot.state;return boot}
async function act(action,payload={}){
  await api('/api/action',{action,...payload});
  try{await refresh()}catch(error){
    if(error.sessionExpired){sessionRecovery=null;renderLogin('บันทึกการทำงานสำเร็จแล้ว กรุณาเข้าสู่ระบบใหม่เพื่อดูข้อมูลล่าสุด');}
    throw error;
  }
}
function signedOut(message=''){
  grantPreview=[];grantFilters={};boot=null;state=null;page='dashboard';pageArgs={};projectTab='details';selected.clear();reportFilters={};projectFilter='';dashboardFilters={};
  modal.close();modal.replaceChildren();$('#print-area')?.replaceChildren();
  clearTimeout(toastTimer);$('#toast')?.classList.remove('visible');
  renderLogin(message);
}
function clearSession(){sessionRecovery=null;signedOut()}
function expireSession(){
  if(!boot?.user){const error=$('#login-form .error');if(error&&!error.textContent)error.textContent='กรุณาเข้าสู่ระบบใหม่เพื่อใช้งานต่อ';return;}
  const pageForm=$('#project-form'),modalForm=modal.open&&$('form',modal);
  sessionRecovery=pageForm||modalForm?{
    user:clone(boot.user),page,pageArgs:clone(pageArgs),projectTab,
    pageNodes:pageForm?[...$('#page').childNodes]:null,
    modalNodes:modalForm?[...modal.childNodes]:null,modalWidth:modal.style.width,
  }:null;
  signedOut('เซสชันหมดอายุหรือไม่สามารถใช้งานได้ กรุณาเข้าสู่ระบบใหม่'+(sessionRecovery?'ด้วยบัญชีเดิมเพื่อกลับไปกรอกต่อ ข้อมูลในแบบฟอร์มเก็บไว้ชั่วคราวในหน้านี้ กรุณาอย่ารีเฟรชหรือปิดแท็บ':''));
}
async function logout(){
  try{await api('/api/logout',{})}catch(error){if(error.status!==401)throw error;}
  clearSession();
}
async function completeLogin(){
  await refresh();
  const recovery=sessionRecovery;sessionRecovery=null;
  const sameUser=recovery?.user.id===boot.user.id&&[...recovery.user.roles].sort().join(',')===[...boot.user.roles].sort().join(',');
  if(sameUser){page=recovery.page;pageArgs=recovery.pageArgs;projectTab=recovery.projectTab;}
  render();
  if(sameUser){
    if(recovery.pageNodes)$('#page').replaceChildren(...recovery.pageNodes);
    if(recovery.modalNodes){modal.replaceChildren(...recovery.modalNodes);modal.style.width=recovery.modalWidth;modal.showModal();}
    const form=recovery.modalNodes?$('form',modal):$('#project-form');
    $('.error',form)?.replaceChildren();
    toast('เข้าสู่ระบบแล้ว ข้อมูลที่กรอกยังอยู่ กรุณาตรวจทานแล้วกดบันทึกอีกครั้ง');
  }
}
async function startApplication(){
  try{await refresh();render()}catch(error){if(error.setupRequired){renderSetup();return}renderLogin();if(error.status!==401)showError(error,$('#login-form'));}
}
function toast(text){$('#toast').textContent=text;$('#toast').classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('visible'),4500)}
function showError(error,form){if(error.sessionExpired)return;const target=form?.querySelector('.error') || modal.open && $('.error',modal) || $('#page-error');if(target){target.textContent=error.message || String(error);target.scrollIntoView({block:'nearest',behavior:'smooth'})}else toast(error.message || String(error))}
function showModal(heading,body,wide=false){modal.innerHTML=`<header class="modal-head"><h2 id="modal-title">${heading}</h2>${btn('×','close','','icon','aria-label="ปิดหน้าต่าง"')}</header><div class="modal-content">${body}</div>`;modal.style.width=wide?'min(1100px,96vw)':'';if(!modal.open)modal.showModal()}
function navigate(next,args={}){page=next;pageArgs=args;selected.clear();render();window.scrollTo({top:0,behavior:'instant'})}
function heading(name,subtitle='',actions=''){return `<div class="page-heading"><div><div class="eyebrow">HONGSON · PLAN & BUDGET</div><h1>${name}</h1>${subtitle?`<p>${subtitle}</p>`:''}</div><div class="actions">${actions}</div></div>`}
const menu=[['dashboard','ภาพรวม','◫'],['projects','เขียนโครงการ','▤',['teacher','planner','plan_head','director','procurement','finance']],['archive','คลังโครงการ','▤'],['review','ตรวจ / อนุมัติ','✓',['planner','plan_head','director']],['requests','บันทึกข้อความ / คำขอ','↗',['teacher','planner','plan_head','director','procurement','finance']],['procurement','งานพัสดุ','▣',['procurement','planner','plan_head','director','admin']],['finance','งานการเงิน','฿',['finance','planner','plan_head','director']],['grants','งบจัดสรร','▥'],['budget','งบประมาณ','▥',['planner','plan_head','director','finance','procurement']],['summaries','สรุปโครงการ','▧',['teacher','planner','plan_head','director']],['reports','รายงานงานแผน','▦',['planner','plan_head','director','finance','procurement']],['tasks','งานที่ฉันต้องทำ','◷'],['integrations','การเชื่อมต่อ','⇄',['planner','plan_head','admin']],['admin','ผู้ใช้ / ข้อมูลอ้างอิง','⚙',['admin']]];
function showEvidence(file,copies){
  const path=[file.year,file.group,file.term,file.folder,file.name].filter(Boolean).join(' / ');
  const fields=file.fields.map(f=>`<tr><th>${esc(f.label)}</th><td>${esc(f.value)}</td><td>${esc(f.loc)}</td></tr>`).join('');
  showModal('รายละเอียดหลักฐาน',`<article id="archive-detail">
    <strong>${esc(path)}</strong>
    ${copies>1?`<p>พบไฟล์ที่มีเนื้อหาตรงกันทุกไบต์ ${copies} ไฟล์ในคลัง โปรดตรวจสอบก่อนนับจำนวนกิจกรรม</p>`:''}
    <p><a download href="/api/project-archive?id=${file.id}">ดาวน์โหลดต้นฉบับ</a> · ดึงข้อมูลเมื่อ ${esc(new Date(file.extracted).toLocaleString('th-TH'))}</p>
    <details><summary>ตรวจสอบไฟล์ต้นฉบับ</summary>SHA-256 · ${esc(file.sha)}</details>
    <h3>ข้อมูลที่พบในเอกสาร</h3>
    <p>ตรวจสอบกับต้นฉบับก่อนใช้อ้างอิง ยอดในแต่ละแถวอาจซ้ำกัน ตัวเลขจาก Excel เป็นค่าที่บันทึกไว้ในไฟล์</p>
    ${fields?'<div class="table-wrap"><table><tbody>'+fields+'</tbody></table></div>':'โปรดตรวจรายละเอียดจากข้อความด้านล่าง'}
    <h3>ข้อความและตำแหน่งต้นทาง</h3>
    <input type="search" aria-label="ค้นหาในเอกสาร" placeholder="ค้นหาในเอกสารนี้">
    <div class="evidence-lines"></div></article>`,true);
  const input=$('#archive-detail input');
  function drawLines(){
    const query=input.value.trim().toLowerCase();
    const rows=file.rows.filter(row=>row.join(' ').toLowerCase().includes(query));
    $('.evidence-lines',modal).innerHTML=rows.map(([loc,text])=>`<section><small>${esc(loc)}</small><div>${esc(text)}</div></section>`).join('')||'ไม่พบข้อความ';
  }
  input.oninput=drawLines;
  drawLines();
}
async function renderArchive(){
  $('#page').innerHTML=heading('คลังโครงการ','หลักฐานปี 2569 และ 2570 • ดึงข้อมูลจากต้นฉบับโดยไม่เปลี่ยนยอดงบประมาณ',btn('โหลดคลังใหม่','navigate','archive'))+'<section class="panel" id="archive">กำลังอ่านรายชื่อไฟล์…</section>';
  const panel=$('#archive');
  try {
    const files=await api('/api/project-archive');
    if(!panel.isConnected)return;
    const copies=new Map();
    for(const f of files)if(f.evidence)copies.set(f.evidence.sha,(copies.get(f.evidence.sha)||0)+1);
    const compare=new Intl.Collator('th',{numeric:true}).compare;
    files.sort((a,b)=>compare(b.year,a.year)||compare(a.group,b.group)||compare(a.term,b.term)||compare(a.name,b.name));
    panel.innerHTML=`<div class="archive-controls"><label>ปีงบประมาณ<select><option value="">ทุกปี</option></select></label>
      <label>กลุ่มงาน<select></select></label><label>ภาคเรียน<select></select></label>
      <label>ค้นหา<input type="search" placeholder="กิจกรรม ผู้รับผิดชอบ หรือไฟล์"></label></div>
      <p aria-live="polite"></p><div class="table-wrap"></div>
      <div class="actions"><button type="button">ก่อนหน้า</button><span></span><button type="button">ถัดไป</button></div>`;
    const [year,group,term]=$$('select',panel), search=$('input',panel);
    const [prev,next]=$$('button',panel);
    let offset=0;
    function options(key,rows){
      return [...new Set(rows.map(f=>f[key]).filter(Boolean))].sort(compare).map(v=>`<option>${esc(v)}</option>`).join('');
    }
    year.insertAdjacentHTML('beforeend',options('year',files));
    function updateFilters(){
      const rows=files.filter(f=>!year.value||f.year===year.value);
      group.innerHTML='<option value="">ทุกกลุ่ม</option>'+options('group',rows);
      term.innerHTML='<option value="">ทุกภาคเรียน</option>'+options('term',rows);
    }
    function draw(){
      const q=search.value.trim().toLowerCase();
      const rows=files.filter(f=>(!year.value||year.value===f.year)&&(!group.value||group.value===f.group)&&(!term.value||term.value===f.term)&&[f.name,f.folder,f.group,f.evidence?.title||"",f.evidence?.owner||"",f.evidence?.keywords||""].some(s=>s.toLowerCase().includes(q)));
      $('p',panel).textContent=`พบ ${rows.length.toLocaleString('th-TH')} ไฟล์ • มีรายละเอียด ${rows.filter(f=>f.evidence).length.toLocaleString('th-TH')} ไฟล์`;
      $('.table-wrap',panel).innerHTML=rows.length?`<table><thead><tr><th>ปี / ภาคเรียน</th><th>กลุ่มงาน</th><th>เอกสาร</th></tr></thead><tbody>${rows.slice(offset,offset+30).map(f=>`<tr><td>${esc(f.year)}<br>${esc(f.term.replace('_','/'))}</td><td>${esc(f.group)}</td><td>${esc(f.folder)}<br>${f.evidence?`<strong>${esc(f.evidence.title||f.name)}</strong><br><button class="small" data-evidence="${f.id}">ดูหลักฐาน${f.evidence.approved?" · อนุมัติแล้ว":""}${f.evidence.review?" · ตรวจเพิ่มเติม":""}</button> `:"ยังไม่ได้ดึงข้อมูล · "}<a download href="/api/project-archive?id=${f.id}">${esc(f.name)}</a></td></tr>`).join('')}</tbody></table>`:'ไม่พบเอกสาร';
      prev.disabled=!offset;
      next.disabled=offset+30>=rows.length;
      $('.actions span',panel).textContent=rows.length?`หน้า ${offset/30+1} จาก ${Math.ceil(rows.length/30)}`:'';
    }
    panel.onclick=async e=>{
      const id=e.target.closest('[data-evidence]')?.dataset.evidence;
      if(!id)return;
      try{
        const detail=await api('/api/project-archive?view=details&id='+id);
        if(panel.isConnected)showEvidence(detail,copies.get(detail.sha));
      }catch(error){showError(error)}
    };
    panel.oninput=e=>{if(e.target===year)updateFilters();offset=0;draw()};
    function move(step){offset+=step;draw();panel.scrollIntoView({block:'start'})}
    prev.onclick=()=>move(-30);
    next.onclick=()=>move(30);
    updateFilters();
    draw();
  } catch(error){if(panel.isConnected)panel.textContent=error.message}
}
function render(){
  if(!boot?.user){renderLogin();return}
  const nav=menu.filter(m=>m[0]==='archive'?boot.integrations?.archive:(!m[3]||has(...m[3]))).map(m=>`<button data-action="navigate" data-id="${m[0]}" class="${page===m[0]?'active':''}"><span class="nav-icon" aria-hidden="true">${m[2]}</span>${m[1]}${m[0]==='tasks'&&state.tasks?.length?`<span class="nav-count">${state.tasks.length}</span>`:''}</button>`).join('');
  app.innerHTML=`<div class="shell"><aside class="sidebar"><div class="brand"><div class="brand-mark">H</div><div><strong>ห้องสอนศึกษา</strong><small>PLAN & BUDGET</small></div></div><div class="nav-label">พื้นที่ปฏิบัติงาน</div><nav class="nav" aria-label="เมนูหลัก">${nav}</nav><div class="sidebar-foot"><span class="status-dot"></span>ระบบงานแผนและงบประมาณ<br><span style="padding-left:13px">บันทึกข้อมูลบนเซิร์ฟเวอร์</span></div></aside><div class="mobile-overlay" data-action="toggle-menu"></div><main class="main"><header class="topbar">${btn('☰','toggle-menu','','mobile-menu','aria-label="เปิดเมนู"')}<div class="school">โรงเรียนห้องสอนศึกษา ในพระอุปถัมภ์ฯ<small>ระบบงานแผนและงบประมาณ</small></div><div class="user-area"><div class="avatar">${esc(boot.user.name.slice(0,1))}</div><div class="user-name">${esc(boot.user.name)}<small>${boot.user.roles.map(r=>roleNames[r]).join(' · ')}</small></div>${btn('ออกจากระบบ','logout','','small')}</div></header><div class="content"><div id="page-error" class="error" role="alert"></div><div id="page"></div></div></main></div>`;
  const renderers={archive:renderArchive,dashboard:renderDashboard,projects:renderProjects,review:renderReview,requests:renderRequests,procurement:renderProcurement,finance:renderFinance,grants:renderGrants,budget:renderBudget,summaries:renderSummaries,reports:renderReports,tasks:renderTasks,admin:renderAdmin,integrations:renderIntegrations};
  (renderers[page] || renderDashboard)();
}
function renderLogin(message=''){app.innerHTML=`<div class="login"><div class="login-hero"><div class="brand"><div class="brand-mark">H</div><div><strong>ห้องสอนศึกษา</strong><small>PLAN & BUDGET</small></div></div><div class="login-story"><div class="eyebrow">วางแผนอย่างเป็นระบบ</div><h1>จากแผนงานที่ตั้งใจ<br>สู่ผลลัพธ์ที่ติดตามได้</h1><p>พื้นที่ทำงานร่วมกันของครู งานแผน ผู้บริหาร พัสดุ และการเงิน เชื่อมทุกขั้นตอนของโครงการไว้ในที่เดียว</p><div class="workflow"><span>เขียนโครงการ</span>→<span>ตรวจและอนุมัติ</span>→<span>ดำเนินงาน</span></div></div><div class="login-footer">โรงเรียนห้องสอนศึกษา ในพระอุปถัมภ์ฯ · งานแผนและงบประมาณ</div></div><div class="login-form-wrap"><form class="login-form" id="login-form"><h2>เข้าสู่พื้นที่ทำงาน</h2><p>เข้าสู่ระบบด้วยบัญชีที่ผู้ดูแลจัดเตรียมให้</p>${input('username','ชื่อผู้ใช้',sessionRecovery?.user.username||'','text','autocomplete="username" required')}${input('password','รหัสผ่าน','','password','autocomplete="current-password" required')}<div class="error" role="alert">${esc(message)}</div><button class="primary" type="submit">เข้าสู่ระบบ</button><p class="login-help">หากยังไม่มีบัญชีหรือลืมรหัสผ่าน กรุณาติดต่อผู้ดูแลระบบของโรงเรียน</p></form></div></div>`}
function renderSetup(){app.innerHTML=`<main class="setup-page"><form id="setup-form" class="setup-card"><div class="eyebrow">HONGSON · PLAN & BUDGET</div><h1>เริ่มใช้งานระบบงานแผน</h1><p>สร้างบัญชีผู้ดูแลระบบคนแรก จากนั้นเพิ่มบัญชีและกำหนดสิทธิ์ให้บุคลากรได้ในเมนูผู้ใช้</p><div class="form-grid">${input('name','ชื่อ–นามสกุลผู้ดูแล','','text','autocomplete="name" required maxlength="150"')}${input('username','ชื่อผู้ใช้','','text','autocomplete="username" required minlength="3" maxlength="40"')}${input('password','รหัสผ่านอย่างน้อย 12 ตัวอักษร','','password','autocomplete="new-password" required minlength="12" maxlength="200"')}${input('passwordConfirm','ยืนยันรหัสผ่าน','','password','autocomplete="new-password" required minlength="12" maxlength="200"')}</div><div class="error" role="alert"></div><button type="submit" class="primary">สร้างบัญชีและเริ่มใช้งาน</button></form></main>`}
function metric(label,value,note='',dark=false){return `<div class="metric ${dark?'dark':''}"><div class="metric-label">${label}<span>↗</span></div><div class="metric-number">${value}</div><small>${note}</small></div>`}
function dashboardModel(){return buildDashboard(state,boot.user,dashboardFilters)}
function dashboardStatusButton(status,label,count){
  const active=(dashboardFilters.status||'')===status;
  return btn('<strong>'+count+'</strong><span>'+label+'</span>','dashboard-status',status,'dashboard-status'+(active?' active':''),'aria-pressed="'+active+'"');
}
function dashboardBudgetBars(groups){
  return groups.length?groups.map(b=>'<div class="budget-line"><div><strong>'+esc(b.group||'ไม่ระบุกลุ่มงาน')+'</strong><span>'+money(b.paid+b.reserved)+' / '+money(b.approved)+' บาท</span></div><div class="progress-track"><div class="progress-fill" style="width:'+Math.max(0,Math.min(100,b.approved?(b.paid+b.reserved)/b.approved*100:0))+'%"></div></div></div>').join(''):empty('ยังไม่มีงบอนุมัติในขอบเขตนี้','เลือกปีงบประมาณหรือกลุ่มงานอื่นเพื่อดูข้อมูล');
}
function renderDashboard(){
  const model=dashboardModel(),b=model.budgetTotals;
  const canReview=has('planner','plan_head','director');
  const statusOptions=[['','ทั้งหมด',model.scopeProjects.length],...['draft','submitted','reviewed','returned','approved'].map(s=>[s,statusNames[s],model.statusCounts[s]||0])];
  const queueLabels={projects:'โครงการรอพิจารณา',requests:'คำขอรอพิจารณา',summaries:'สรุปผลรอตรวจ'};
  $('#page').innerHTML=heading('ภาพรวมงานแผน','ติดตามโครงการและงานรอดำเนินการในปีงบประมาณที่เลือก',btn('รีเฟรชข้อมูล','refresh','','small')+(has('teacher')?btn('＋ เขียนโครงการ','new-project','','primary'):btn('ดูงานของฉัน','navigate','tasks','primary')))+

    '<div class="dashboard-workspace">'+
    '<section class="dashboard-filter-panel" aria-label="กรองภาพรวม"><form id="dashboard-filter-form" class="filters">'+
    select('fiscalYear','ปีงบประมาณ',model.options.fiscalYears,dashboardFilters.fiscalYear||'','ทุกปีงบประมาณ')+
    select('group','กลุ่มงาน',model.options.groups,dashboardFilters.group||'','ทุกกลุ่มงาน')+
    input('query','ค้นหาชื่อกิจกรรม / ผู้รับผิดชอบ',dashboardFilters.query||'','search','placeholder="พิมพ์ชื่อกิจกรรมหรือผู้รับผิดชอบ"')+
    '<div class="actions"><button type="submit" class="primary">แสดงข้อมูล</button>'+btn('ล้างตัวกรอง','dashboard-reset','','small')+'</div></form><p class="dashboard-scope">'+
    esc(dashboardFilters.fiscalYear?'ปีงบประมาณ '+dashboardFilters.fiscalYear:'ทุกปีงบประมาณ')+' · '+esc(dashboardFilters.group||'ทุกกลุ่มงาน')+' · ข้อมูลตามสิทธิ์ของคุณ</p></section>'+
    '<section aria-label="งบจัดสรร"><div class="dashboard-section-heading"><h2>งบจัดสรร</h2>'+btn('ดูรายละเอียดงบจัดสรร','navigate','grants','small')+'</div>'+
    (model.grantYears.length ? model.grantYears.map(row=>'<div class="metrics dashboard-grant-totals">'+
      metric('รวมปีงบประมาณ '+esc(row.year),money(row.term2+row.term1),row.count+' รายการ · บาท',true)+
      metric('ภาคเรียน '+grantPeriod(row.year,0),money(row.term2),'บาท')+
      metric('ภาคเรียน '+grantPeriod(row.year,5),money(row.term1),'บาท')+'</div>').join('') :
      '<p class="dashboard-budget-note">ยังไม่มีรายการจัดสรรสำหรับปีและกลุ่มงานที่เลือก</p>')+'</section>'+
    (canReview?'<section class="dashboard-queues" aria-label="งานรอพิจารณา">'+Object.entries(queueLabels).filter(([key])=>key!=='summaries'||has('planner','plan_head')).map(([key,label])=>btn('<span>'+label+'</span><strong>'+model.queue[key]+'</strong><small>เปิดรายการตามตัวกรอง</small>','dashboard-queue',key,'dashboard-queue')).join('')+'</section>':'')+
    '<section aria-label="งบประมาณตามปีและกลุ่มงาน"><div class="dashboard-section-heading"><h2>งบประมาณที่อนุมัติแล้ว</h2><span>ตามปีงบประมาณและกลุ่มงาน · หน่วย: บาท</span></div><div class="metrics">'+
    metric('วงเงินอนุมัติ',money(b.approved),'จากฉบับอนุมัติล่าสุด')+metric('กันไว้รอจ่าย',money(b.reserved),'พัสดุยืนยันดำเนินการ')+metric('จ่ายจริงสะสม',money(b.paid),'การเงินยืนยันแล้ว')+metric('คงเหลือใช้ได้',money(b.available),'หักจ่ายจริงและกันไว้แล้ว',true)+
    '</div><p class="dashboard-budget-note">ยอดเงินอิงปีและกลุ่มงานในฉบับอนุมัติ ไม่เปลี่ยนตามข้อความค้นหาหรือสถานะที่เลือก</p></section>'+
    '<section class="panel dashboard-projects"><div class="panel-header"><div><h2>ติดตามโครงการ</h2><p>เลือกสถานะเพื่อดูรายการ และกดชื่อกิจกรรมเพื่อเปิดรายละเอียด</p></div><span class="dashboard-result-count" role="status">'+model.projects.length+' รายการ</span></div><div class="dashboard-statuses" aria-label="สถานะโครงการ">'+statusOptions.map(args=>dashboardStatusButton(...args)).join('')+'</div>'+
    (model.projects.length?projectTable(model.projects):empty('ไม่พบโครงการตามตัวกรอง','ลองเปลี่ยนปีงบประมาณ กลุ่มงาน คำค้น หรือเลือกสถานะทั้งหมด'))+'</section>'+
    '<div class="grid-2 dashboard-lower"><section class="panel"><div class="panel-header"><div><h2>งานที่ต้องดำเนินการ</h2><p>เรียงงานเลยกำหนดก่อน · ตามปี กลุ่มงาน และคำค้น</p></div><span class="badge submitted">'+model.tasks.length+' งาน</span></div><div class="panel-body">'+taskList(model.tasks)+'</div></section>'+
    '<section class="panel"><div class="panel-header"><div><h2>การใช้วงเงินตามกลุ่มงาน</h2><p>เฉพาะงบที่อนุมัติตามปีและกลุ่มงาน</p></div></div><div class="panel-body">'+dashboardBudgetBars(model.budgetGroups)+'<div class="legend"><span><i></i>จ่ายจริง + กันไว้</span><span><i style="background:#edf2f3"></i>คงเหลือใช้ได้</span></div></div></section></div></div>';
}
function showDashboardQueue(kind){
  const model=dashboardModel(),rows=model.queueItems[kind]||[];
  const labels={projects:'โครงการรอพิจารณา',requests:'คำขอรอพิจารณา',summaries:'สรุปผลรอตรวจ'};
  let content=empty('ไม่มีรายการรอดำเนินการตามตัวกรอง');
  if(rows.length){
    if(kind==='projects')content=projectTable(rows);
    else if(kind==='requests')content=requestTable(rows);
    else content='<div class="table-wrap"><table><thead><tr><th>กิจกรรม</th><th>สถานะ</th><th></th></tr></thead><tbody>'+rows.map(s=>'<tr><td>'+esc(title(s.projectId))+'</td><td>'+badge(s.status)+'</td><td>'+btn('เปิดดู','view-summary',s.id,'small')+'</td></tr>').join('')+'</tbody></table></div>';
  }
  showModal(labels[kind]||'งานรอดำเนินการ',notice('แสดง '+rows.length+' รายการตามปีงบประมาณ กลุ่มงาน และคำค้นที่เลือก เฉพาะขั้นตอนที่คุณมีสิทธิ์พิจารณา',true)+content,true);
}
function budgetBars(){const groups={};for(const p of state.projects.filter(p=>p.approvedVersionId)){const d=approved(p),b=budget(p);groups[d.group] ||= {approved:0,used:0};groups[d.group].approved+=b.approved;groups[d.group].used+=b.paid+b.reserved}return Object.entries(groups).map(([g,b])=>`<div class="budget-line"><div><strong>${esc(g)}</strong><span>${money(b.used)} / ${money(b.approved)} บาท</span></div><div class="progress-track"><div class="progress-fill" style="width:${b.approved?Math.min(100,b.used/b.approved*100):0}%"></div></div></div>`).join('') || empty('ยังไม่มีงบอนุมัติ','เมื่อ ผอ.อนุมัติ ระบบจะแสดงภาพรวมที่นี่')}
function projectTable(rows,check=false){return rows.length?`<div class="table-wrap"><table><thead><tr>${check?'<th><input type="checkbox" data-select-all aria-label="เลือกทุกรายการที่แสดง"></th>':''}<th>ชื่อกิจกรรม / กลุ่มงาน</th><th>ปีงบประมาณ</th><th class="number">งบประมาณ (บาท)</th><th>สถานะ</th><th></th></tr></thead><tbody>${rows.map(p=>`<tr>${check?`<td><input type="checkbox" data-select="${p.id}" ${selected.has(p.id)?'checked':''} aria-label="เลือก ${esc(p.data.title)}"></td>`:''}<td><button class="link" data-action="view-project" data-id="${p.id}"><strong>${esc(p.data.title || 'ร่างยังไม่ระบุชื่อ')}</strong></button><small>${esc(p.data.group || 'ยังไม่ระบุกลุ่มงาน')} · ${esc(p.data.responsible || '')}</small></td><td>${esc(p.data.fiscalYear || '—')}<small>ภาคเรียน ${esc(p.data.term || '—')}</small></td><td class="number">${money(totalData(p.data))}</td><td>${badge(p.status)}</td><td>${btn('เปิดดู','view-project',p.id,'small')}</td></tr>`).join('')}</tbody></table></div>`:empty('ยังไม่มีโครงการ','เริ่มเขียนโครงการ แล้วบันทึกฉบับร่างได้ทันที')}
function renderProjects(){if(pageArgs.edit){renderProjectEditor(project(pageArgs.edit));return}if(pageArgs.new){renderProjectEditor();return}const rows=state.projects.filter(p=>`${p.data.title} ${p.data.group} ${p.data.responsible}`.toLowerCase().includes(projectFilter.toLowerCase()));$('#page').innerHTML=heading('เขียนโครงการ','รายละเอียดกิจกรรมและทรัพยากรอยู่ในโครงการเดียวกัน',has('teacher')?btn('＋ เขียนโครงการ','new-project','','primary'):'')+`<div class="filters"><label class="search">ค้นหากิจกรรม / กลุ่มงาน / ผู้รับผิดชอบ<input id="project-search" value="${esc(projectFilter)}" placeholder="พิมพ์เพื่อค้นหา…"></label></div><section class="panel">${projectTable(rows)}</section>`}
const budgetTypeOptions = ['อุดหนุน','กิจกรรมพัฒนาผู้เรียน','บำรุงการศึกษา','ระดมทรัพยากร','อื่นๆ'];
const signatureLabels = {proposer:'ผู้เสนอโครงการ',proposerPosition:'ตำแหน่งผู้เสนอ / หัวหน้ากลุ่มสาระ / หัวหน้างาน',planningHead:'หัวหน้างานแผนงานและงบประมาณ',budgetHead:'หัวหน้ากลุ่มบริหารงานงบประมาณ',budgetDeputy:'รองผู้อำนวยการกลุ่มบริหารงานงบประมาณ',administrationHead:'หัวหน้ากลุ่มบริหารงานที่สังกัด',administrationDeputy:'รองผู้อำนวยการกลุ่มบริหารงานที่สังกัด',director:'ผู้อำนวยการโรงเรียน'};
function implementationEditorRow(row={},stage=''){
  return `<div class="implementation-editor-row" data-implementation-row>${stage?`<input type="hidden" name="step.stage" value="${esc(stage)}">`:select('step.stage','เลือกขั้นตอน SOPAA',SOPAA_STAGES,row.stage)}<div class="form-grid">${area('step.activity','กิจกรรม',row.activity)}${suggestedInput('step.period','ระยะเวลาดำเนินงาน',row.period,[...monthOptions,'ตลอดปีการศึกษา','ตลอดภาคเรียน'])}${suggestedInput('step.responsible','ผู้รับผิดชอบ',row.responsible,personOptions())}</div><div class="actions implementation-actions">${btn('ลบกิจกรรมในขั้นตอนนี้','remove-step','','small danger')}</div></div>`;
}
function implementationEditor(rows=[]){
  const unassigned=rows.filter(r=>!SOPAA_STAGES.some(stage=>stage.value===r.stage));
  return `<div class="sopaa-editor">${SOPAA_STAGES.map(stage=>{const matches=rows.filter(r=>r.stage===stage.value);return `<fieldset data-sopaa-group="${stage.value}"><legend>${esc(stage.label)}</legend><div data-step-rows>${(matches.length?matches:[{}]).map(row=>implementationEditorRow(row,stage.value)).join('')}</div>${btn('＋ เพิ่มกิจกรรมในขั้นตอนนี้','add-step',stage.value,'small')}</fieldset>`}).join('')}${unassigned.length?`<fieldset><legend>กิจกรรมที่ยังไม่ระบุขั้นตอน</legend>${unassigned.map(row=>implementationEditorRow(row)).join('')}</fieldset>`:''}</div>`;
}
function evaluationEditorRow(row={}) {
  return `<div class="evaluation-editor-row" data-evaluation-row>${area('evaluation.indicator','ตัวชี้วัดความสำเร็จ',row.indicator)}${suggestedInput('evaluation.method','วิธีการประเมิน',row.method,['การสังเกต','การสอบถาม','การสัมภาษณ์','การทดสอบ','การประเมินผลงาน','การประเมินความพึงพอใจ','การตรวจเอกสาร'])}${suggestedInput('evaluation.tool','เครื่องมือที่ใช้',row.tool,['แบบสังเกต','แบบสอบถาม','แบบสัมภาษณ์','แบบทดสอบ','แบบประเมินผลงาน','แบบประเมินความพึงพอใจ','แบบบันทึกผล'])}${btn('ลบแถว','remove-evaluation','','small danger')}</div>`;
}
const schoolGroups=[
  ...['ภาษาไทย','คณิตศาสตร์','วิทยาศาสตร์และเทคโนโลยี','สังคมศึกษา ศาสนา และวัฒนธรรม','สุขศึกษาและพลศึกษา','ศิลปะ','การงานอาชีพ','ภาษาต่างประเทศ'].map(name=>'กลุ่มสาระการเรียนรู้'+name),
  ...['วิชาการ','อำนวยการ','กิจการนักเรียน','งบประมาณ','บุคคล','ทั่วไป'].map(name=>'กลุ่มบริหารงาน'+name),
  ...['วิชาการ','อำนวยการ','กิจการนักเรียน','งบประมาณ','บุคคล','ทั่วไป'].map(name=>'งานสำนักงานกลุ่มบริหารงาน'+name),
  'งานวัดผลและประเมินผล','งานทะเบียนนักเรียน','งานพัฒนาหลักสูตร','งานจัดการเรียนการสอน','งานนิเทศติดตามการสอน','งานกิจกรรมพัฒนาผู้เรียน','งานรับนักเรียน','งานพัฒนาสื่อ/นวัตกรรมและเทคโนโลยีการศึกษา','งานห้องสมุดและแหล่งเรียนรู้','งานแนะแนว/ศูนย์แนะแนว','งานห้องเรียนพิเศษวิทยาศาสตร์ คณิตศาสตร์ เทคโนโลยี',
  'งานเครือข่ายของโรงเรียน','งานสวนพฤกษศาสตร์โรงเรียน','งานพัฒนาเด็กและเยาวชนในถิ่นทุรกันดารฯ (กพด.)','งานเครือข่ายรัชกาลที่ 6','งานประชาสัมพันธ์','งานธุรการและงานสารบรรณ','งาน TO BE NUMBER ONE',
  'งานระบบดูแลช่วยเหลือนักเรียน','งานส่งเสริมคุณธรรม - จริยธรรม','งานส่งเสริมประชาธิปไตยในโรงเรียนและสภานักเรียน','งานป้องกันและแก้ไขปัญหายาเสพติด','งานนักศึกษาวิชาทหาร','งานส่งเสริมความประพฤตินักเรียน (พสน.)','งานรักษาความปลอดภัย',
  'งานแผนงานและงบประมาณ','งานการเงิน / บัญชี','งานพัสดุและสินทรัพย์','งานตรวจสอบภายใน','งานควบคุมภายใน','งานประกันคุณภาพการศึกษา','งานสารสนเทศ','งานสวัสดิการครูและบุคลากร',
  'งานอัตรากำลัง','งานทะเบียนประวัติครูและบุคลากร','งานพัฒนาและส่งเสริมประสิทธิภาพครูและบุคลากร','งานวินัยและการรักษาวินัย','งานอาคารสถานที่และสาธารณูปโภค','งานอนามัยโรงเรียน','งานหอพักนักเรียน','งานโสตทัศนูปกรณ์และเทคโนโลยี','งานโภชนาการ','งานยานพาหนะ','งานปฏิคม','งานชุมชนสัมพันธ์และกิจกรรมนอกหลักสูตร'
];
function groupMatches(query){
  const key=s=>s.trim().toLowerCase().replace(/\s+/g,'');
  const q=key(query);
  if(!q)return [];
  const options=uniqueOptions([...referenceOptions('group'),...schoolGroups,...(state.grants||[]).map(g=>g.group),...(state.projects||[]).map(p=>p.data?.group)]);
  const matches=[];
  for(const name of options){
    const full=key(name),short=full.replace(/^(กลุ่มสาระการเรียนรู้|กลุ่มสาระ|กลุ่มบริหารงาน|งาน)/,'');
    const rank=short.startsWith(q)?0:short.replace(/^[เแโใไ]/,'').startsWith(q)?1:full.startsWith(q)?2:short.includes(q)?3:full.includes(q)?4:5;
    if(rank<5)matches.push({name,rank});
  }
  return matches.sort((a,b)=>a.rank-b.rank).map(r=>r.name);
}
function installGroupPicker(form){
  const field=$('[data-group-picker]',form),list=$('[role=listbox]',field),control=$('input',field);
  let index=-1,items=[];
  function close(){
    index=-1;list.hidden=true;control.setAttribute('aria-expanded','false');control.removeAttribute('aria-activedescendant');
  }
  function update(){
    close();items=groupMatches(control.value);
    list.innerHTML=items.map((name,i)=>`<div role="option" aria-selected="false" id="group-option-${i}" data-index="${i}">${esc(name)}</div>`).join('');
    list.scrollTop=0;
    if(items.length){list.hidden=false;control.setAttribute('aria-expanded','true')}
  }
  function choose(i){
    control.value=items[i];close();
    control.dispatchEvent(new Event('change',{bubbles:true}));
  }
  control.addEventListener('input',update);
  control.addEventListener('focus',update);
  control.addEventListener('keydown',e=>{
    if(e.isComposing)return;
    if(e.key==='Escape'){close();return}
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      if(list.hidden)update();
      if(!items.length)return;
      e.preventDefault();
      if(index>=0)list.children[index].setAttribute('aria-selected','false');
      index=e.key==='ArrowDown'?(index+1)%items.length:index<=0?items.length-1:index-1;
      const option=list.children[index];
      option.setAttribute('aria-selected','true');control.setAttribute('aria-activedescendant',option.id);
      option.scrollIntoView({block:'nearest'});
    }else if(e.key==='Enter'&&!list.hidden){
      e.preventDefault();if(index>=0)choose(index);else close();
    }
  });
  list.addEventListener('mousedown',e=>e.preventDefault());
  list.addEventListener('click',e=>{const option=e.target.closest('[data-index]');if(option)choose(Number(option.dataset.index))});
  control.addEventListener('blur',()=>setTimeout(()=>{if(document.activeElement!==control)close()},180));
}

function projectFundingField(d){
  const sources=uniqueOptions((d.resources||[]).map(r=>r.source));
  const types=d.budgetTypes||[];
  const mixed=sources.length>1||types.length>1;
  const selected=mixed?'':sources[0]||types[0]||'';
  const options=uniqueOptions([...budgetTypeOptions,...sources]);
  const keep=mixed?'คงแหล่งเงินเดิมตามรายการ':'เลือกแหล่งงบประมาณ';
  return `<div data-project-funding="${esc(JSON.stringify(types))}" data-mixed="${mixed}">
    ${select('projectFunding','แหล่งงบประมาณทั้งโครงการ',options,selected,keep)}
    <p class="form-help">${mixed?'โครงการนี้มีหลายแหล่งเงิน หากเลือกใหม่จะใช้แหล่งเดียวกันทุกรายการ':'เลือกครั้งเดียวสำหรับทุกรายการทรัพยากร'}</p>
  </div>`;
}
function projectFields(d={},prefix='p',writing=false){
  const quarter=writing?({'1':'1-2','2':'1-2','3':'3-4','4':'3-4','1–2':'1-2','3–4':'3-4'}[d.quarter]||d.quarter):d.quarter;
  const quarterOptions=writing
    ?withCurrent(['1-2','3-4'],quarter).map(value=>({value,label:({'1-2':'ไตรมาส 1–2 · ตุลาคม–มีนาคม','3-4':'ไตรมาส 3–4 · เมษายน–กันยายน'})[value]||value}))
    :withCurrent(['1','2','3','4'],d.quarter).map(value=>({value,label:({'1':'ไตรมาส 1 · ตุลาคม–ธันวาคม','2':'ไตรมาส 2 · มกราคม–มีนาคม','3':'ไตรมาส 3 · เมษายน–มิถุนายน','4':'ไตรมาส 4 · กรกฎาคม–กันยายน'})[value]||value}));
  const refs=kind=>state.references.filter(r=>r.kind===kind).map(r=>({value:kind==='strategic_project'?r.id:r.name,label:r.name}));
  const field=(key,label,type='text',extra='')=>input(`${prefix}.${key}`,label,d[key],type,extra);
  const text=(key,label)=>area(`${prefix}.${key}`,label,d[key]);
  const section=(number,label)=>`<h3 class="form-section">${number}. ${label}</h3>`;
  const template=d.formTemplate || (Object.keys(d).length ? '' : PROJECT_TEMPLATE_ID);
  const reference=category=>projectReferenceEditor(d,state.schoolReferenceCatalog,category);
  return `<input type="hidden" name="${prefix}.formTemplate" value="${esc(template)}"><input type="hidden" name="${prefix}.strategicProjectName" value="${esc(d.strategicProjectName||'')}"><input type="hidden" data-strategic-reference value="${esc(JSON.stringify(d.strategicProjectReference||{}))}">
  ${notice('เลือกโครงการตามกลยุทธ์ในข้อ 3 ระบบเติมกลยุทธ์ให้โดยอัตโนมัติ หัวข้อที่เกี่ยวข้องเลือกได้หลายรายการ ช่องที่มีรายการแนะนำสามารถเลือกหรือพิมพ์ข้อมูลเพิ่มเติมได้',true)}
  ${section(1,'ชื่อกิจกรรม')}<div class="form-grid three">${field('title','ชื่อกิจกรรม *','text','class="activity-title"')}${select(`${prefix}.term`,'ภาคเรียน *',['1','2'],d.term||'', 'เลือกภาคเรียน')}${select(`${prefix}.academicYear`,'ปีการศึกษา *',yearOptions(d.academicYear),d.academicYear)}${select(`${prefix}.fiscalYear`,'ปีงบประมาณ *',yearOptions(d.fiscalYear),d.fiscalYear)}</div>
  ${section(2,'ชื่อผู้รับผิดชอบกิจกรรม')}<div class="form-grid">${suggestedInput(`${prefix}.responsible`,'ผู้รับผิดชอบ * (คนแรกเป็นผู้รับผิดชอบหลัก คั่นรายชื่อด้วย ;)',d.responsible ?? boot.user.name,personOptions())}${select(`${prefix}.administrationGroup`,'กลุ่มบริหารงาน',withCurrent([...administrationOptions,...referenceOptions('administration_group')],d.administrationGroup),d.administrationGroup)}${writing?`<div class="group-picker" data-group-picker>${field('group','กลุ่มสาระ / งาน *','text','role="combobox" autocomplete="off" aria-autocomplete="list" aria-expanded="false" aria-controls="project-groups" placeholder="พิมพ์เพื่อค้นหาหรือกรอกชื่อเอง"')}<div role="listbox" aria-label="กลุ่มสาระและงานที่พบ" id="project-groups" hidden></div></div>`:field('group','กลุ่มสาระ / งาน *','text',`list="${prefix}-group-options"`)}</div>
  ${section(3,'ชื่อโครงการ (โครงการตามกลยุทธ์)')}${reference('strategicProject')}
  ${section(4,'สนองกลยุทธ์โรงเรียน')}${reference('strategy')}
  ${section(5,'ลักษณะของโครงการ')}<div class="form-grid">${select(`${prefix}.projectType`,'ลักษณะโครงการ *',['โครงการต่อเนื่อง','โครงการใหม่',...(!['โครงการต่อเนื่อง','โครงการใหม่','',undefined].includes(d.projectType)?[d.projectType]:[])],d.projectType)}</div>
  ${section(6,'สนองมาตรฐานการศึกษาขั้นพื้นฐาน')}${reference('standards')}
  ${section(7,'สนองนโยบายและจุดเน้นของสำนักงานคณะกรรมการการศึกษาขั้นพื้นฐาน')}${reference('obecPolicy')}
  ${section(8,'สนองมาตรฐาน สมศ.')}${reference('onesqa')}
  ${section(9,'สนองมาตรฐานสากล')}${reference('worldClass')}
  ${section(10,'สนองแผนพัฒนาเด็กและเยาวชนในถิ่นทุรกันดารฯ')}${reference('kpd')}
  ${section(11,'HONGSON Model')}${reference('hongson')}
  ${section(12,'หลักการและเหตุผล')}<div class="form-grid">${area(prefix+'.rationale','หลักการและเหตุผล 3 ย่อหน้า * (ขึ้นบรรทัดใหม่เพื่อแยกย่อหน้า)',d.rationale,'rows="10"')}<small class="full">1. ที่มาและความสำคัญ · 2. ปัญหาและความจำเป็น · 3. แนวทางดำเนินงานและผลที่คาดหวัง</small></div>
  ${section(13,'วัตถุประสงค์')}<div class="form-grid">${text('objectives','วัตถุประสงค์ * (แยกข้อคนละบรรทัด)')}</div>
  ${section(14,'เป้าหมาย')}<div class="form-grid">${text('quantitativeTarget','14.1 เป้าหมายเชิงปริมาณ *')}${text('qualitativeTarget','14.2 เป้าหมายเชิงคุณภาพ *')}</div>
  ${section(15,'วิธีดำเนินการ/ขั้นตอนดำเนินการ')}<p class="form-help">กรอกกิจกรรม ระยะเวลาดำเนินงาน และผู้รับผิดชอบในแต่ละขั้น SOPAA</p>
  ${implementationEditor(d.implementationSteps||[])}
  <details ${d.steps?'open':''}><summary>รายละเอียดขั้นตอนเดิม / หมายเหตุเพิ่มเติม</summary><div class="form-grid">${text('steps','รายละเอียดขั้นตอนเพิ่มเติม')}</div></details>
  ${section(16,'ระยะเวลาดำเนินการช่วงเดือน')}<div class="form-grid three">${field('startDate','วันเริ่มกิจกรรม *','date')}${field('endDate','วันสิ้นสุดกิจกรรม *','date')}${suggestedInput(`${prefix}.activityPeriod`,'ช่วงเดือนดำเนินการ',d.activityPeriod,[...monthOptions,'ตลอดปีการศึกษา','ตลอดภาคเรียน'])}${select(`${prefix}.quarter`,'ไตรมาสที่',quarterOptions,quarter)}${suggestedInput(`${prefix}.procurementMonth`,'จัดซื้อวัสดุอุปกรณ์ในเดือน',d.procurementMonth,monthOptions)}${suggestedInput(`${prefix}.activityMonth`,'ดำเนินการจัดกิจกรรมในเดือน',d.activityMonth,monthOptions)}</div><p class="form-help">ไตรมาสอ้างอิงปีงบประมาณ</p>
  ${section(17,'งบประมาณ')}<p>งบประมาณรวม <strong data-grand-total>${money(totalData(d))}</strong> บาท</p>${writing?projectFundingField(d):`<p class="form-help">คำนวณจากรายการทรัพยากร เลือกประเภทงบประมาณตามเอกสารโครงการ</p><div class="budget-types">${budgetTypeOptions.map(value=>`<label class="inline-check"><input type="checkbox" name="budgetType" value="${value}" ${(d.budgetTypes||[]).includes(value)?'checked':''}>${value}</label>`).join('')}</div>`}<div class="form-grid">${field('budgetOther','งบประมาณอื่น ๆ ระบุ')}</div>
  ${section(18,'การประเมินผล')}<div data-evaluation-rows>${(d.evaluationRows?.length?d.evaluationRows:[{}]).map(evaluationEditorRow).join('')}</div>${btn('＋ เพิ่มตัวชี้วัด','add-evaluation','','small')}<details ${d.evaluation?'open':''}><summary>รายละเอียดการประเมินเดิม / หมายเหตุเพิ่มเติม</summary><div class="form-grid">${text('evaluation','รายละเอียดการประเมินเพิ่มเติม')}</div></details>
  ${section(19,'ผลที่คาดว่าจะได้รับ')}<div class="form-grid">${text('expectedResults','ผลที่คาดว่าจะได้รับ *')}</div>
  <details class="signature-editor"><summary>รายชื่อในช่องลงนามและหน้าพิจารณาโครงการ</summary><p class="form-help">เว้นว่างเพื่อเขียนชื่อภายหลังได้ รายชื่อส่วนนี้ใช้ในแบบพิมพ์ การตรวจและอนุมัติในระบบดำเนินการตามสิทธิ์ผู้ใช้</p><div class="form-grid">${Object.entries(signatureLabels).map(([key,label])=>suggestedInput(`signature.${key}`,label,d.signatories?.[key]||'',key==='proposerPosition'?['ครู','หัวหน้ากลุ่มสาระการเรียนรู้','หัวหน้างาน','รองผู้อำนวยการ']:personOptions())).join('')}</div></details>
  <datalist id="${prefix}-group-options">${refs('group').map(r=>`<option value="${esc(r.value)}">`).join('')}</datalist>`;
}
function projectResourceCard(r={},index=0){
  const kept={source:r.source||'',spec:r.spec||'',brand:r.brand||'',priceVersion:r.priceVersion||'',priceDate:r.priceDate||'',spending:r.spending||[],total:resourceLineTotal(r)};
  return `<div class="resource-card" data-resource data-resource-id="${esc(r.id||'')}" data-price-reference="${esc(JSON.stringify(r.priceReference||null))}" data-project-resource="${esc(JSON.stringify(kept))}">
    <div class="resource-head"><strong>รายการที่ ${index+1}</strong>${btn('ลบรายการ','remove-resource','','small danger')}</div>
    <div class="resource-fields">
      ${input('r.name','รายการ *',r.name)}
      ${input('r.quantity','จำนวน *',r.quantity??1,'number','min="0" step="0.001" data-calc')}
      ${suggestedInput('r.unit','หน่วย *',r.unit,withCurrent([...unitOptions,...materialPrices().map(ref=>ref.data?.unit)],r.unit))}
      ${input('r.unitPrice','ราคาต่อหน่วย (บาท) *',baht(r.unitPrice),'number','min="0" step="0.01" data-calc')}
      <div class="resource-total">จำนวนเงิน <span data-resource-total>${money(kept.total)}</span> บาท</div>
    </div></div>`;
}
function appendResource(form,resource){
  const project=form.id==='project-form';
  if(project)resource={...resource,source:''};
  const render=project?projectResourceCard:resourceCard;
  $('[data-resources]',form).insertAdjacentHTML('beforeend',render(resource,$$('[data-resource]',form).length));
  recalcResources(form);
}
function resourceCard(r={},index=0){return `<div class="resource-card" data-resource data-resource-id="${esc(r.id || '')}" data-price-reference="${esc(JSON.stringify(r.priceReference||null))}"><div class="resource-head"><strong>รายการทรัพยากร ${index+1}</strong>${btn('ลบรายการ','remove-resource','','small danger')}</div><div class="resource-fields">${input('r.name','ชื่อทั่วไป *',r.name)}${input('r.spec','คุณลักษณะ',r.spec)}${suggestedInput('r.brand','ยี่ห้อ (แสดงในใบพัสดุ)',r.brand,materialBrands(materialPrices()),'placeholder="เลือกหรือพิมพ์ยี่ห้อ"')}${input('r.quantity','จำนวน *',r.quantity ?? 1,'number','min="0" step="0.001" data-calc')}${suggestedInput('r.unit','หน่วย *',r.unit,withCurrent([...unitOptions,...materialPrices().map(ref=>ref.data?.unit)],r.unit))}${input('r.unitPrice','ราคาต่อหน่วย (บาท) *',baht(r.unitPrice),'number','min="0" step="0.01" data-calc')}${suggestedInput('r.source','แหล่งเงิน *',r.source,['อุดหนุน','กิจกรรม','ระดม','บำรุง','อื่น ๆ','เงินนอก',...referenceOptions('source')])}${input('r.priceVersion','รุ่นข้อมูลราคาที่ใช้อ้างอิง',r.priceVersion)}${input('r.priceDate','วันที่ข้อมูลราคา',r.priceDate,'date')}</div>${r.priceReference?`<p class="resource-reference">ราคาอ้างอิงที่บันทึกไว้: ${money(r.priceReference.unitPrice)} บาท / ${esc(r.priceReference.unit||r.unit)}<br>${esc(priceReferenceText(r.priceReference))}</p>`:''}<div class="resource-total">ยอดรวม <span data-resource-total>${money(resourceLineTotal(r))}</span> บาท</div><label class="form-help">เดือนใช้เงินและยอดแต่ละเดือน (แยกจากวันจัดกิจกรรม ยอดรวมต้องเท่ารายการ)</label><div data-spending>${(r.spending?.length?r.spending:[{}]).map(s=>spendingRow(s)).join('')}</div>${btn('＋ เพิ่มเดือนใช้เงิน','add-month','','small')}<div class="form-help" data-spend-check></div></div>`}
function spendingRow(s={}){return `<div class="spending-row"><input name="month" type="month" value="${esc(s.month||'')}" aria-label="เดือนใช้เงิน"><input name="amount" type="number" min="0" step="0.01" value="${s.amount===undefined?'':baht(s.amount)}" placeholder="จำนวนเงิน (บาท)" data-calc aria-label="จำนวนเงินเดือนนี้">${btn('×','remove-month','','icon','aria-label="ลบเดือน"')}</div>`}
function materialBrands(rows){return uniqueOptions(rows.map(ref=>ref.data?.brand)).sort((a,b)=>a.localeCompare(b,'th'))}
function materialPrices(query='',category='',brand=''){
  const words=String(query).trim().normalize('NFC').toLocaleLowerCase('th-TH').split(/\s+/).filter(Boolean);
  return (state.references||[]).filter(ref=>ref.kind==='price'&&Number.isSafeInteger(ref.data?.unitPrice)&&ref.data.unitPrice>=0&&(!category||ref.data?.category===category)&&(!brand||ref.data?.brand===brand)).filter(ref=>{const text=[ref.name,ref.code,ref.data?.spec,ref.data?.brand,ref.data?.unit,ref.data?.category,ref.origin].filter(Boolean).join(' ').normalize('NFC').toLocaleLowerCase('th-TH');return words.every(word=>text.includes(word))});
}
function materialPriceOptions(rows){return rows.map(ref=>({value:ref.id,label:`${ref.isDemo?'[ยังไม่ยืนยันที่มา] ':''}${ref.name}${ref.data?.brand?' · ยี่ห้อ '+ref.data.brand:''} · ${money(ref.data?.unitPrice)} บาท / ${ref.data?.unit||'ยังไม่ระบุหน่วย'}`}))}
function priceReferenceText(reference){return [reference.origin,reference.edition&&`รุ่น ${reference.edition}`].filter(Boolean).join(' · ')}
function materialPriceDetails(ref){
  if(!ref)return '<p class="form-help">เลือกรายการเพื่อดูคุณลักษณะ ราคา และที่มาก่อนเพิ่ม</p>';
  const data=ref.data||{};
  return `<div class="price-selection-details"><strong>${esc(ref.name)}</strong><p>${esc([data.spec,data.brand&&`ยี่ห้อ ${data.brand}`].filter(Boolean).join(' · '))}</p><p><strong>${money(data.unitPrice)} บาท / ${esc(data.unit||'ยังไม่ระบุหน่วย')}</strong>${ref.isDemo?' · ยังไม่ยืนยันที่มา':''}</p><p class="form-help">ที่มา: ${esc(ref.origin||'ยังไม่ระบุที่มา')}<br>รุ่นข้อมูล: ${esc(ref.edition||data.priceVersion||'ยังไม่ระบุ')}${data.priceDate?` · วันที่ราคา ${esc(data.priceDate)}`:' · ต้นทางไม่ระบุวันที่ราคา'}</p></div>`;
}
function resourceFromPrice(ref){
  const data=ref.data||{};
  return {name:ref.name,spec:data.spec||'',brand:data.brand||'',quantity:1,unit:data.unit||'',unitPrice:data.unitPrice,source:data.source||'',priceVersion:String(ref.edition||data.priceVersion||ref.version||''),priceDate:data.priceDate||'',priceReference:{id:ref.id,origin:ref.origin||'',edition:String(ref.edition||data.priceVersion||ref.version||''),sourceFile:data.sourceFile||'',sourceSheet:data.sourceSheet||'',sourceRow:data.sourceRow??null,sourceColumn:data.sourceColumn||'',sourceHash:data.sourceHash||'',unitPrice:data.unitPrice,unit:data.unit||''}};
}
function updateMaterialPricePicker(form,filterChanged=false){
  const picker=$('[data-price-picker]',form);if(!picker)return;
  const lookup=$('[name=priceLookup]',picker),search=$('[name=priceSearch]',picker),rows=materialPrices(search?.value||'',$('[name=priceCategory]',picker)?.value||'',$('[name=priceBrand]',picker)?.value||'');
  if(filterChanged){const selectedId=rows.some(ref=>ref.id===lookup.value)?lookup.value:'';lookup.innerHTML=opts(materialPriceOptions(rows),selectedId,rows.length?'เลือกรายการวัสดุ':'ไม่พบรายการตามคำค้น');lookup.value=selectedId;}
  const selected=rows.find(ref=>ref.id===lookup.value);
  $('[data-price-count]',picker).textContent=`พบ ${rows.length} รายการ`;
  $('[data-price-details]',picker).innerHTML=materialPriceDetails(selected);
  $('[data-action=add-price]',picker).disabled=!selected;
}
function resourcesEditor(resources=[],project=false){const rows=materialPrices();return `${project?'':notice('กรอกยี่ห้อแยกจากชื่อทั่วไปและคุณลักษณะ เพื่อให้ใบสำหรับเล่มโครงการไม่แสดงยี่ห้อ หากบัญชีราคาไม่ได้ระบุยี่ห้อ สามารถกรอกเองได้ กรุณาระบุแหล่งเงินและเดือนใช้เงินให้ครบ',true)}<section class="price-picker" data-price-picker aria-label="บัญชีราคากลางวัสดุ"><div class="price-picker-heading"><h3>${project?'รายการทรัพยากร':'บัญชีราคากลางวัสดุ'}</h3><span class="form-help" data-price-count role="status">พบ ${rows.length} รายการ</span></div><div class="form-grid">${input('priceSearch','ค้นหาวัสดุ / คุณลักษณะ / ยี่ห้อ','','search','placeholder="ค้นหาชื่อหรือรายละเอียดวัสดุ" autocomplete="off"')}${select('priceCategory','หมวดวัสดุ',uniqueOptions(rows.map(ref=>ref.data?.category)),'','ทุกหมวดวัสดุ')}${select('priceBrand','ยี่ห้อ',materialBrands(rows),'','ทุกยี่ห้อ')}<div class="full">${select('priceLookup','เลือกวัสดุและราคาต่อหน่วย',materialPriceOptions(rows),'',rows.length?'เลือกรายการวัสดุ':'ยังไม่มีบัญชีราคา')}</div></div><div data-price-details aria-live="polite">${materialPriceDetails()}</div><div class="actions">${btn('เพิ่มจากบัญชีราคา','add-price','','primary','disabled')}${btn('＋ เพิ่มรายการเอง','add-resource','','small')}<a href="/downloads/material-prices-2569.xlsx" download>ดาวน์โหลดไฟล์ราคาต้นฉบับ</a></div><p class="form-help">รายการที่ระบุช่วงราคาหรือราคาไม่ครบ ให้ตรวจไฟล์ต้นฉบับแล้วเพิ่มรายการเองตามราคาที่ตรวจสอบแล้ว</p></section><div data-resources>${resources.map(project?projectResourceCard:resourceCard).join('')}</div><datalist id="source-options">${state.references.filter(r=>r.kind==='source').map(r=>`<option value="${esc(r.name)}">`).join('')}</datalist><div class="resource-total">งบประมาณรวม <span data-grand-total>${money(totalData({resources}))}</span> บาท</div>`}
function renderProjectEditor(p){const d=p?.data || {};$('#page').innerHTML=heading(p?'แก้ไขฉบับร่าง':'เขียนโครงการใหม่','บันทึกร่างได้ก่อนกรอกครบ ระบบจะตรวจความครบถ้วนเมื่อส่งตรวจ',btn('← รายการโครงการ','navigate','projects'))+`<section class="panel"><div class="panel-body"><form id="project-form" data-id="${p?.id || ''}" data-version="${p?.version || ''}">${projectFields(d,'p',true)}${resourcesEditor(d.resources||[],true)}<div class="error" role="alert"></div><div class="editor-footer"><div><strong>งบประมาณ <span data-grand-total>${money(totalData(d))}</span> บาท</strong><div class="form-help">${esc(projectStorageNote)}</div></div><div class="actions"><button type="submit" class="primary">บันทึกฉบับร่าง</button></div></div></form></div></section>`;installGroupPicker($('#project-form'));recalcResources($('#project-form'))}
function compareProject(before,after){const keys=[...new Set([...Object.keys(before||{}),...Object.keys(after||{})])].filter(k=>!['resources','total','formTemplate','strategicProjectReference','referenceSelections','referenceDataVersion','legacyReferences','legacyReferenceResolutions'].includes(k)&&JSON.stringify(comparableProjectValue(before?.[k]))!==JSON.stringify(comparableProjectValue(after?.[k])));return `<div class="table-wrap"><table><thead><tr><th>รายการ</th><th>ฉบับเดิม</th><th>เสนอเปลี่ยน</th></tr></thead><tbody>${keys.map(k=>`<tr><td>${esc(projectFieldLabels[k]||k)}</td><td class="text-pre">${esc(projectValue(k,before?.[k],before))}</td><td class="text-pre">${esc(projectValue(k,after[k],after))}</td></tr>`).join('')}<tr><td>งบประมาณรวม</td><td>${money(totalData(before))} บาท</td><td>${money(totalData(after))} บาท</td></tr></tbody></table></div><details style="margin:15px 0"><summary>ทรัพยากรฉบับเดิม</summary>${resourceTable(before)}</details><details style="margin:15px 0"><summary>ทรัพยากรฉบับเสนอ</summary>${resourceTable(after)}</details>`}
function comparableProjectValue(value){
  if(value===undefined||value===null)return '';
  if(Array.isArray(value)){const rows=value.map(comparableProjectValue).filter(row=>row!=='');return rows.length?rows:'';}
  if(typeof value==='object'){const entries=Object.entries(value).map(([key,item])=>[key,comparableProjectValue(item)]).filter(([,item])=>item!=='').sort(([a],[b])=>a.localeCompare(b));return entries.length?Object.fromEntries(entries):'';}
  return value;
}
function collectProject(form,prefix='p'){
  const data={};
  for(const el of $$(`[name^="${prefix}."]`,form))data[el.name.slice(prefix.length+1)]=el.value.trim();
  data.rationale=(data.rationale||'').split(/\r?\n/).map(s=>s.trim()).filter(Boolean).join('\n');
  data.rationaleFormat=3;
  data.standards=(data.standards||'').split('\n').map(x=>x.trim()).filter(Boolean);
  data.implementationSteps=$$('[data-implementation-row]',form).map(row=>({stage:$('[name="step.stage"]',row).value,activity:$('[name="step.activity"]',row).value.trim(),period:$('[name="step.period"]',row).value.trim(),responsible:$('[name="step.responsible"]',row).value.trim()})).filter(row=>row.activity||row.period||row.responsible);
  data.evaluationRows=$$('[data-evaluation-row]',form).map(row=>({indicator:$('[name="evaluation.indicator"]',row).value.trim(),method:$('[name="evaluation.method"]',row).value.trim(),tool:$('[name="evaluation.tool"]',row).value.trim()})).filter(row=>row.indicator||row.method||row.tool);
  data.budgetTypes=$$('[name="budgetType"]:checked',form).map(el=>el.value);
  const funding=$('[data-project-funding]',form);
  const shared=funding?$('select',funding).value:'';
  if(funding){
    const type=shared&&budgetTypeOptions.find(option=>fundingIndex(option)===fundingIndex(shared));
    data.budgetTypes=shared?[type||'อื่นๆ']:funding.dataset.mixed==='true'?JSON.parse(funding.dataset.projectFunding):[];
    if(shared&&!type&&!data.budgetOther)data.budgetOther=shared;
  }
  data.signatories=Object.fromEntries($$('[name^="signature."]',form).map(el=>[el.name.slice(10),el.value.trim()]));
  data.strategicProjectReference=JSON.parse($('[data-strategic-reference]',form)?.value||'{}');
  Object.assign(data,collectProjectReferences(form,state.schoolReferenceCatalog));
  data.resources=$$('[data-resource]',form).map(card=>{const r={};for(const el of $$('[name^="r."]',card))r[el.name.slice(2)]=el.value.trim();r.quantity=Number(r.quantity);r.unitPrice=satang(r.unitPrice);if(card.dataset.priceReference)r.priceReference=JSON.parse(card.dataset.priceReference);if(card.dataset.resourceId)r.id=card.dataset.resourceId;if(card.dataset.projectResource){
      const {spending,total,...metadata}=JSON.parse(card.dataset.projectResource);
      Object.assign(r,metadata);
      if(shared||funding?.dataset.mixed==='false')r.source=shared;
      else if(funding&&!r.id&&funding.dataset.mixed==='true')throw Error('กรุณาเลือกแหล่งงบประมาณในข้อ 17 ก่อนเพิ่มรายการในโครงการที่มีหลายแหล่งเงิน');
      r.spending=total===resourceLineTotal(r)?spending:[];
      if(!r.spending.length)r.noMonthlySplit=true;
    }else r.spending=$$('.spending-row',card).map(row=>({month:$('[name=month]',row).value,amount:satang($('[name=amount]',row).value)})).filter(s=>s.month);return r});
  return data;
}
function recalcResources(form){
  let total=0,invalid=false;
  for(const card of $$('[data-resource]',form)){
    try {
      const quantity=Number($('[name="r.quantity"]',card).value), unitPrice=satang($('[name="r.unitPrice"]',card).value);
      const n=resourceLineTotal({quantity,unitPrice});total+=n;
      $('[data-resource-total]',card).textContent=money(n);
      if(!$('[data-spend-check]',card))continue;
      const spent=$$('[name=amount]',card).reduce((a,el)=>a+satang(el.value),0);
      $('[data-spend-check]',card).textContent=`รวมแผนใช้เงิน ${money(spent)} บาท${spent!==n?` · ยังต่างจากยอดรายการ ${money(n-spent)} บาท`:' · ตรงกับยอดรายการ'}`;
    }catch(error){invalid=true;$('[data-resource-total]',card).textContent='ตรวจสอบจำนวน / ราคา';const check=$('[data-spend-check]',card);if(check)check.textContent=error.message}
  }
  $$('[data-grand-total]',form).forEach(el=>el.textContent=invalid?'ยังคำนวณไม่ได้':money(total));
}
const projectFieldLabels={title:'ชื่อกิจกรรม',academicYear:'ปีการศึกษา',fiscalYear:'ปีงบประมาณ',term:'ภาคเรียน',responsible:'ผู้รับผิดชอบ',group:'กลุ่มสาระ / งาน',administrationGroup:'กลุ่มบริหารงาน',strategicProjectId:'โครงการเชิงกลยุทธ์',strategy:'กลยุทธ์',projectType:'ลักษณะโครงการ',standards:'มาตรฐานการศึกษาขั้นพื้นฐาน',obecPolicy:'นโยบายและจุดเน้น สพฐ.',onesqa:'มาตรฐาน สมศ.',worldClass:'มาตรฐานสากล',kpd:'แผนพัฒนาเด็กและเยาวชนในถิ่นทุรกันดารฯ',hongson:'HONGSON Model',rationale:'หลักการและเหตุผล',objectives:'วัตถุประสงค์',quantitativeTarget:'เป้าหมายเชิงปริมาณ',qualitativeTarget:'เป้าหมายเชิงคุณภาพ',implementationSteps:'วิธีดำเนินการ / SOPAA',steps:'รายละเอียดขั้นตอนเพิ่มเติม',activityPeriod:'ช่วงเดือนดำเนินการ',startDate:'วันเริ่มกิจกรรม',endDate:'วันสิ้นสุดกิจกรรม',quarter:'ไตรมาสที่',procurementMonth:'จัดซื้อวัสดุอุปกรณ์ในเดือน',activityMonth:'ดำเนินการจัดกิจกรรมในเดือน',budgetTypes:'ประเภทงบประมาณ',budgetOther:'งบประมาณอื่น ๆ',evaluationRows:'ตารางประเมินผล',evaluation:'รายละเอียดการประเมินเพิ่มเติม',expectedResults:'ผลที่คาดว่าจะได้รับ',signatories:'รายชื่อในช่องลงนาม'};
function projectValue(key,value,data={}){
  if(key==='strategicProjectId')return data.strategicProjectName||state.references.find(r=>r.id===value)?.name||value||'';
  if(key==='implementationSteps')return (value||[]).map(r=>`${SOPAA_STAGES.find(s=>s.value===r.stage)?.label||r.stage}\nกิจกรรม: ${r.activity}\nระยะเวลา: ${r.period}\nผู้รับผิดชอบ: ${r.responsible}`).join('\n\n');
  if(key==='evaluationRows')return (value||[]).map((r,i)=>`${i+1}. ${r.indicator}\nวิธีการ: ${r.method}\nเครื่องมือ: ${r.tool}`).join('\n\n');
  if(key==='signatories')return Object.entries(signatureLabels).filter(([k])=>value?.[k]).map(([k,label])=>`${label}: ${value[k]}`).join('\n');
  if(Array.isArray(value))return value.join('\n');
  if(value&&typeof value==='object')return JSON.stringify(value,null,2);
  return value||'';
}
function projectDetails(d){return `<dl class="detail-grid">${Object.entries(projectFieldLabels).map(([key,label])=>{const value=projectValue(key,d?.[key],d);return `<div class="${['title','rationale','objectives','steps','quantitativeTarget','qualitativeTarget','evaluation','expectedResults','implementationSteps','evaluationRows','signatories','obecPolicy','onesqa','worldClass','kpd'].includes(key)?'full':''}"><dt>${label}</dt><dd>${esc(value||'—')}</dd></div>`}).join('')}</dl>`}
function resourceFundingText(d){
  const amounts=uniqueOptions((d.resources||[]).map(r=>r.source));
  const types=uniqueOptions(d.budgetTypes||[]);
  const labels=types.length?types:amounts;
  const other=(d.budgetOther||'').trim();
  const names=labels.map(value=>{
    const index=fundingIndex(value);
    if(index===4&&other)return 'อื่นๆ ('+other+')';
    return budgetTypeOptions.find(type=>fundingIndex(type)===index)||value;
  });
  return uniqueOptions(names).join(' · ')||other||'ยังไม่ระบุ';
}
function resourceTable(d,brand=true,printing=false){
  const rows=d?.resources||[];
  const detail=!printing||uniqueOptions(rows.map(r=>r.source)).length>1||rows.some(r=>r.spending?.length);
  const columns=(brand?6:5)+(detail?1:0);
  const funding=printing?`<tr><th colspan="${columns}" data-print-funding style="text-align:left;white-space:normal;font-size:1.15em">ประเภทงบประมาณ · ${esc(resourceFundingText(d))}</th></tr>`:'';
  return `<div class="table-wrap"><table><thead>${funding}<tr><th>ชื่อ / คุณลักษณะ</th>${brand?'<th>ยี่ห้อ</th>':''}<th class="number">จำนวน</th><th>หน่วย</th><th class="number">ราคา/หน่วย</th><th class="number">รวม (บาท)</th>${detail?'<th>แหล่งเงิน / เดือนใช้เงิน</th>':''}</tr></thead><tbody>${(d?.resources||[]).map(r=>`<tr><td><strong>${esc(r.name)}</strong><small>${esc(r.spec)}</small><small>ราคา ${esc(r.priceVersion || 'กรอกเอง')} · ${esc(r.priceDate || '')}</small></td>${brand?`<td>${esc(r.brand || '—')}</td>`:''}<td class="number">${r.quantity}</td><td>${esc(r.unit)}</td><td class="number">${money(r.unitPrice)}</td><td class="number">${money(resourceLineTotal(r))}</td>${detail?`<td>${esc(r.source)}${(r.spending||[]).map(s=>`<small>${esc(s.month)} · ${money(s.amount)}</small>`).join('')}</td>`:''}</tr>`).join('')}<tr><td colspan="${brand?5:4}"><strong>รวมงบประมาณ</strong></td><td class="number"><strong>${money(totalData(d))}</strong></td>${detail?'<td></td>':''}</tr></tbody></table></div>`}
function historyHtml(id){const rows=state.audit.filter(a=>a.entityId===id || a.projectId===id || a.targetId===id).slice().reverse();return rows.length?`<div class="history">${rows.slice(0,30).map(a=>`<div class="history-item"><strong>${esc(a.action)}</strong><small>${esc(a.actorName || boot.users?.find(u=>u.id===a.actorId)?.name || a.actorId || '')} · ${dateText(a.at || a.createdAt)} ${a.reason?`· ${esc(a.reason)}`:''}</small>${a.details?`<small class="text-pre">${esc(typeof a.details==='string'?a.details:JSON.stringify(a.details))}</small>`:''}</div>`).join('')}</div>`:empty('ยังไม่มีประวัติ','ประวัติจะถูกสร้างเมื่อมีการบันทึกหรือเปลี่ยนสถานะ')}
function projectActionButtons(p){let actions='';if(my(p)&&['draft','returned'].includes(p.status))actions+=btn('แก้ไขร่าง','edit-project',p.id)+btn('ส่งให้งานแผนตรวจ','transition',p.id,'primary','data-kind="project" data-decision="submit"');if(['planner','plan_head'].some(r=>has(r))&&p.status==='submitted')actions+=btn('ส่งคืนแก้ไข','transition',p.id,'danger','data-kind="project" data-decision="return"')+btn('เสนอ ผอ.','transition',p.id,'primary','data-kind="project" data-decision="forward"');if(has('director')&&p.status==='reviewed')actions+=btn('ส่งคืนแก้ไข','transition',p.id,'danger','data-kind="project" data-decision="return"')+btn('อนุมัติโครงการ','transition',p.id,'primary','data-kind="project" data-decision="approve"');return actions}
function viewProject(id){const p=project(id),b=budget(p);showModal('รายละเอียดโครงการ',`<div class="actions"><h2>${esc(p.data.title)}</h2>${badge(p.status)}</div><p class="muted">ฉบับข้อมูล ${p.version} · ${esc(p.id.slice(0,8))}</p>${p.lastReason||p.reason||p.reviewReason?notice(esc(p.lastReason||p.reason||p.reviewReason)):''}<div class="metrics">${metric('อนุมัติ',money(b.approved))}${metric('กันไว้',money(b.reserved))}${metric('จ่ายจริง',money(b.paid))}${metric('คงเหลือ',money(b.available),'',true)}</div><div class="actions">${projectActionButtons(p)}${btn('ดู / พิมพ์โครงการ','print-project',p.id)}${btn('ทรัพยากรมียี่ห้อ','print-resources',p.id,'','data-brand="yes"')}${btn('ทรัพยากรไม่มียี่ห้อ','print-resources',p.id,'','data-brand="no"')}</div><hr class="thin-divider">${projectDetails(p.data)}<h3 class="form-section">รายการทรัพยากร</h3>${resourceTable(p.data)}<h3 class="form-section">ฉบับที่อนุมัติและประวัติ</h3><div class="actions">${state.versions.filter(v=>v.projectId===id).map(v=>btn(`ฉบับอนุมัติ ${v.number} · ${dateText(v.approvedAt)}`,'view-version',v.id,'small')).join('')}</div><br>${historyHtml(id)}<div class="error" role="alert"></div>`,true)}
function renderReview(){const rows=state.projects.filter(p=>has('director')?p.status==='reviewed':p.status==='submitted');const batch=has('director','plan_head');$('#page').innerHTML=heading(has('director')?'พิจารณาอนุมัติ':'ตรวจโครงการ','ตรวจรายละเอียด งบประมาณ กลยุทธ์ มาตรฐาน และเดือนใช้เงินก่อนดำเนินการ')+notice('ตรวจเฉพาะรายการในขั้นตอนที่ตรงกับบทบาทของคุณ การส่งคืนต้องระบุเหตุผล และการอนุมัติจะเก็บฉบับเอกสารไว้ถาวร',true)+`${batch?`<div class="selected-bar"><div><strong>เลือก <span id="selected-count">${selected.size}</span> รายการ</strong> <span class="muted">จาก ${rows.length} รายการที่แสดง</span></div>${btn(has('director')?'ตรวจสอบรายการก่อนอนุมัติ':'ตรวจสอบรายการก่อนเสนอ ผอ.','batch-preview','','primary')}</div>`:''}<section class="panel">${projectTable(rows,batch)}</section><section class="panel"><div class="panel-header"><h2>คำขอที่รอ${has('director')?'อนุมัติ':'ตรวจ'}</h2></div>${requestTable(state.requests.filter(r=>r.status===(has('director')?'reviewed':'submitted')))}</section>`}
function transitionDialog(kind,id,decision){const entity=kind==='project'?project(id):kind==='request'?state.requests.find(r=>r.id===id):state.summaries.find(s=>s.id===id);const labels={submit:'ส่งตรวจ',return:'ส่งคืนแก้ไข',forward:'เสนอผู้อำนวยการ',approve:'อนุมัติ',accept:'ตรวจรับสรุป'};showModal(`ยืนยัน${labels[decision]}`,`<form id="transition-form" data-kind="${kind}" data-id="${id}" data-version="${entity.version}" data-decision="${decision}" data-status="${entity.status}"><p><strong>${esc(kind==='project'?entity.data.title:title(entity.projectId))}</strong></p><p class="muted">${kind==='request'?esc(requestNames[entity.type]):kind==='summary'?'สรุปผลโครงการ':'รายละเอียดและทรัพยากรจะถูกส่งพร้อมกัน'}</p>${decision==='return'?area('reason','เหตุผลที่ส่งคืน *','','required'):area('reason','หมายเหตุ (ถ้ามี)')}${decision==='submit'?notice('ระบบจะตรวจความครบถ้วนก่อนส่ง หากมีข้อมูลขาดให้กลับไปแก้ไขฉบับร่าง',true):''}<div class="error" role="alert"></div><div class="modal-footer">${btn('ยกเลิก','close')}<button class="${decision==='return'?'danger':'primary'}" type="submit">ยืนยัน${labels[decision]}</button></div></form>`)}
function requestProjectData(p){return p ? approved(p) || p.data : null}
function requestTitle(r){return r.original?.title || (r.projectId ? title(r.projectId) : 'ยังไม่เชื่อมโครงการ')}
function requestPrintHtml(r){const original=r.original || state.versions.find(v=>v.id===r.baseApprovedVersionId)?.data;return `${printTitle(requestNames[r.type])}<h2>${esc(requestTitle(r))}</h2><p>สถานะคำขอ: ${esc(statusNames[r.status] || r.status)}</p>${original?`<p>ผู้รับผิดชอบ ${esc(original.responsible)} · ปีงบประมาณ ${esc(original.fiscalYear)}</p>`:''}<p class="text-pre">${esc(r.reason)}</p><p>จำนวนเงิน ${money(r.amount)} บาท · ${esc(r.source)}</p>${r.proposed?compareProject(original,r.proposed):''}`}
function changeRequestSelection(form,target){
  const values=Object.fromEntries(new FormData(form)),files=$('[name=evidence]',form)?.files;
  const retained={reason:values.reason,evidence:JSON.parse(form.dataset.evidence || '[]'),amount:satang(values.amount),source:target.name==='projectId'?'':values.source,linkedCommitmentId:target.name==='projectId'?null:values.linkedCommitmentId};
  if(target.name==='type'&&$('[name="p.title"]',form))retained.proposed=collectProject(form);
  requestForm(form.dataset.id || '',values.projectId,values.type,retained);
  const fileInput=$('[name=evidence]',modal);if(fileInput&&!fileInput.disabled&&files?.length)fileInput.files=files;
}
function requestTable(rows){return rows.length?`<div class="table-wrap"><table><thead><tr><th>ประเภทคำขอ / กิจกรรม</th><th>เหตุผล</th><th class="number">จำนวนเงิน (บาท)</th><th>สถานะ</th><th></th></tr></thead><tbody>${rows.slice().reverse().map(r=>`<tr><td><strong>${esc(requestNames[r.type])}</strong><small>${esc(requestTitle(r))}</small>${r.projectId?badge(project(r.projectId)?.status):'<small>เชื่อมโครงการก่อนส่งตรวจ</small>'}</td><td>${esc(r.reason.slice(0,80))}</td><td class="number">${money(r.amount)}</td><td>${badge(r.status)}</td><td>${btn('เปิดดู','view-request',r.id,'small')}</td></tr>`).join('')}</tbody></table></div>`:empty('ยังไม่มีคำขอ','สร้างคำขอได้ทันที และเชื่อมโครงการก่อนส่งตรวจ')}
function renderRequests(){$('#page').innerHTML=heading('บันทึกข้อความ / คำขอ','สร้างร่างและส่งตรวจได้ทุกสถานะโครงการ',has('teacher')?btn('＋ สร้างคำขอ','new-request','','primary'):'')+notice('สร้างคำขอได้ก่อนโครงการอนุมัติ หากยังไม่มีโครงการให้บันทึกร่างแล้วเชื่อมก่อนส่งตรวจ การสร้างหรือส่งคำขอไม่อนุมัติโครงการ ไม่เปลี่ยนงบหรือไตรมาส และไม่ตัดงบ ระบบกันงบเมื่อพัสดุยืนยันตามวงเงินอนุมัติเท่านั้น',true)+`<section class="panel">${requestTable(state.requests)}</section>`}
function requestForm(id='',pid=undefined,type='spend',draft=null){
  const r=state.requests.find(row=>row.id===id),myProjects=state.projects.filter(my);
  pid=r?.projectId || (pid===undefined ? (r ? '' : myProjects[0]?.id || '') : pid);
  type=r?.type || type;
  const p=project(pid),initial=requestProjectData(p),values=draft || r || {};
  const d=values.proposed || initial || {};
  const change=['items','quarter','budget'].includes(type);
  const sources=[...new Set([...(initial?.resources || []).map(row=>row.source),...state.references.filter(row=>row.kind==='source').map(row=>row.name),values.source].filter(Boolean))];
  const projectSelect=r?.projectId?`<input type="hidden" name="projectId" value="${esc(pid)}"><label>โครงการที่เชื่อม<div>${esc(p?.data.title)} · ${badge(p?.status)}</div></label>`:select('projectId','เชื่อมโครงการ / กิจกรรม (ก่อนส่งตรวจ)',myProjects.map(row=>({value:row.id,label:`${row.data.title || 'ร่างไม่มีชื่อ'} · ${statusNames[row.status] || row.status}`})),pid,'ยังไม่เชื่อมโครงการ — บันทึกร่างได้');
  const typeSelect=r?`<input type="hidden" name="type" value="${esc(type)}"><label>ประเภทคำขอ<div>${esc(requestNames[type])}</div></label>`:select('type','ประเภทคำขอ',Object.entries(requestNames).map(([value,label])=>({value,label})),type,null);
  showModal(r?'แก้ไขคำขอ':'สร้างบันทึกข้อความ / คำขอ',`<form id="request-form" data-id="${id}" data-version="${r?.version || ''}" data-evidence="${esc(JSON.stringify(values.evidence || []))}">
    <div class="form-grid">${projectSelect}${typeSelect}${area('reason','เหตุผล / รายละเอียดคำขอ (จำเป็นก่อนส่งตรวจ)',values.reason)}</div>
    ${p?`<div class="notice info"><div><strong>ข้อมูลโครงการที่เติมอัตโนมัติ: ${esc(initial.title)}</strong><p>ผู้รับผิดชอบ ${esc(initial.responsible || 'ยังไม่ระบุ')} · ปีงบประมาณ ${esc(initial.fiscalYear || 'ยังไม่ระบุ')} · งบตาม${p.approvedVersionId?'ฉบับอนุมัติ':'ฉบับปัจจุบัน'} ${money(totalData(initial))} บาท · ${badge(p.status)}</p></div></div>`:notice('ยังไม่เชื่อมโครงการ: กรอกและบันทึกฉบับร่างได้ เลือกโครงการของคุณก่อนส่งตรวจและแนบหลักฐาน',true)}
    ${['spend','purchase'].includes(type)?`<div class="form-grid">${p?.grantId?select('period','ภาคเรียนใช้วงเงิน',[grantPeriod(initial.fiscalYear,0),grantPeriod(initial.fiscalYear,5)],values.period):''}${select('source','แหล่งเงิน (จำเป็นก่อนส่งตรวจ)',sources,values.source || sources[0] || '',null)}${input('amount','วงเงินขอใช้ / จัดซื้อ (บาท)',baht(values.amount),'number','min="0" step="0.01"')}${select('linkedCommitmentId','เชื่อมรายการกันงบเดิม (ถ้ามี)',state.commitments.filter(c=>c.projectId===pid).map(c=>({value:c.id,label:`${c.source} · ${money(c.amount)} บาท · ${c.id.slice(0,8)}`})),values.linkedCommitmentId)}</div>${notice('คำขอใช้เงินและจัดซื้อที่ดำเนินการเดียวกันเชื่อมรายการกันงบเดิมได้ เพื่อไม่ตัดงบซ้ำ คำขอของโครงการที่ยังไม่อนุมัติส่งตรวจได้ และพัสดุจะกันวงเงินได้เมื่อมีงบอนุมัติเพียงพอ',true)}`:''}
    ${change?`<h3 class="form-section">ข้อมูลเสนอเปลี่ยนแปลง</h3>${notice('ระบบเติมจากฉบับอนุมัติล่าสุด หรือฉบับปัจจุบันหากโครงการยังไม่อนุมัติ คำขอที่อ้างอิงฉบับก่อนอนุมัติไม่แก้ไขหรืออนุมัติโครงการอัตโนมัติ',true)}${projectFields(d)}<h3 class="form-section">ทรัพยากรและแผนใช้เงินฉบับที่เสนอ</h3>${resourcesEditor(d.resources || [])}`:''}
    <h3 class="form-section">หลักฐานประกอบ</h3>${attachmentLinks(values.evidence)}<label>แนบไฟล์หลักฐาน (เชื่อมโครงการก่อน ไฟล์ละไม่เกิน 5 MB)<input type="file" name="evidence" multiple accept="image/*,.pdf,.docx,.xlsx,.csv,.txt" ${p?'':'disabled'}></label><div class="error" role="alert"></div><div class="modal-footer">${btn('ยกเลิก','close')}<button class="primary" type="submit">บันทึกฉบับร่าง</button></div></form>`,true)
}
function viewRequest(id){
  const r=state.requests.find(row=>row.id===id);let buttons='';
  if(r.ownerId===boot.user.id&&['draft','returned'].includes(r.status))buttons+=btn(r.projectId?'แก้ไขร่าง':'แก้ไขร่าง / เชื่อมโครงการ','edit-request',id)+(r.projectId?btn('ส่งตรวจ','transition',id,'primary','data-kind="request" data-decision="submit"'):'');
  if(has('planner','plan_head')&&r.status==='submitted')buttons+=btn('ส่งคืน','transition',id,'danger','data-kind="request" data-decision="return"')+btn('เสนอ ผอ.','transition',id,'primary','data-kind="request" data-decision="forward"');
  if(has('director')&&r.status==='reviewed')buttons+=btn('ส่งคืน','transition',id,'danger','data-kind="request" data-decision="return"')+btn('อนุมัติ','transition',id,'primary','data-kind="request" data-decision="approve"');
  if(has('procurement')&&r.status==='approved'&&['spend','purchase'].includes(r.type))buttons+=btn('ยืนยันพัสดุ / กันงบ','confirm-commitment',id,'primary');
  const original=r.original || state.versions.find(v=>v.id===r.baseApprovedVersionId)?.data;
  showModal(requestNames[r.type],`<div class="actions"><h2>${esc(requestTitle(r))}</h2>${badge(r.status)}</div>${r.projectId?`<p>สถานะโครงการ ${badge(project(r.projectId)?.status)}</p>`:notice('บันทึกเป็นฉบับร่างแล้ว กรุณาเชื่อมโครงการก่อนส่งตรวจ',true)}${r.amendmentApplied===false?notice('อนุมัติคำขอแล้ว โดยไม่เปลี่ยนข้อมูลหรือสถานะอนุมัติโครงการ เนื่องจากคำขออ้างอิงฉบับก่อนอนุมัติ การแก้ไขโครงการยังต้องผ่านขั้นตอนโครงการ',true):''}<div class="text-pre" style="margin:18px 0">${esc(r.reason)}</div>${r.amount?`<p>จำนวนเงิน <strong>${money(r.amount)}</strong> บาท · ${esc(r.source)}</p>`:''}${r.linkedCommitmentId?`<p class="muted">เชื่อมรายการกันงบ ${esc(r.linkedCommitmentId.slice(0,8))}</p>`:''}${attachmentLinks(r.evidence)}<div class="actions">${buttons}${btn('พิมพ์คำขอ','print-request',id)}</div>${r.proposed?`<h3 class="form-section">เปรียบเทียบฉบับเดิมและฉบับเสนอ</h3>${compareProject(original,r.proposed)}<details><summary>ดูรายละเอียดฉบับที่เสนอทั้งหมด</summary>${projectDetails(r.proposed)}${resourceTable(r.proposed)}</details>`:''}<h3 class="form-section">ประวัติคำขอ</h3>${historyHtml(id)}<div class="error" role="alert"></div>`,true)
}
function commitmentTable(rows,finance=false){return rows.length?`<div class="table-wrap"><table><thead><tr><th>กิจกรรม / แหล่งเงิน</th><th class="number">วงเงินดำเนินการ</th><th class="number">จ่ายแล้ว</th><th class="number">กันไว้ค้างจ่าย</th><th></th></tr></thead><tbody>${rows.map(c=>`<tr><td>${btn(esc(title(c.projectId)),'view-project',c.projectId,'link')}<small>${esc(c.source)} · ${c.id.slice(0,8)}</small></td><td class="number">${money(c.amount)}</td><td class="number">${money(c.paid)}</td><td class="number">${money(c.amount-c.paid)}</td><td><div class="actions">${finance&&has('finance')&&c.amount>c.paid?btn('บันทึกจ่าย','new-payment',c.id,'small primary'):!finance&&has('procurement')?btn('ปรับ / คืนวงเงิน','adjust-commitment',c.id,'small'):''}${btn('ประวัติ','commitment-history',c.id,'small')}</div></td></tr>`).join('')}</tbody></table></div>`:empty('ยังไม่มีรายการกันงบ','วงเงินจะถูกกันเมื่อพัสดุยืนยันคำขอที่อนุมัติแล้ว')}
function activityDownloads(panel,published=null,saveExcel=null){
  const endpoint='/api/procurement-activities';
  const scopes=[{value:'approved',label:'อนุมัติแล้ว • รวมคลังเดิม'}, {value:'archive',label:'คลังย้อนหลัง • รวมรายการหลายฉบับ'}];
  if(published)scopes.splice(0,scopes.length,{value:'approved',label:'อนุมัติแล้ว • ปี 2569–2570'});
  else if(boot.integrations?.archive)scopes.push({value:'review',label:'ตรวจข้อมูลในระบบ • ทุกสถานะ'});
  panel.innerHTML=`<div class="panel-header"><h2>ข้อมูลกิจกรรมสำหรับงานพัสดุ</h2><span class="badge approved">16 ช่อง + งบย่อย</span></div>
    <div class="archive-controls">${select('scope','ชุดข้อมูล',scopes,'approved',null)}
    ${select('year','ปีงบประมาณ',[],'','ทุกปี')}${select('term','ภาคเรียน',[],'','ทุกภาคเรียน')}${select('group','หน่วยงาน',[],'','ทุกหน่วยงาน')}</div>
    <div class="actions">${input('q','ค้นหากิจกรรม โครงการ ประเภทงบ หรือผู้รับผิดชอบ','','search','placeholder="พิมพ์เพื่อค้นหา"')}
    <button type="button" class="primary" data-excel disabled>Excel รวมหน้าเดียว</button><button type="button" data-original disabled>Excel แบบเดิม 3 ชีต</button><button type="button" data-json disabled>ดาวน์โหลด JSON</button></div>
    <p class="form-help" data-note></p><p role="status"></p><div class="table-wrap procurement-wide" tabindex="0" aria-label="ตารางรวมกิจกรรม เลื่อนแนวนอนเพื่อดูทุกช่อง"></div>`;
  const [scope,year,term,group]=$$('select',panel),query=$('input',panel);
  const excel=$('[data-excel]',panel),json=$('[data-json]',panel),table=$('.table-wrap',panel);
  const original=$('[data-original]',panel),status=$('[role=status]',panel);
  let data,filtered=[],sequence=0;
  function filters(){
    const params=new URLSearchParams({scope:scope.value,year:year.value,term:term.value,group:group.value,q:query.value.trim()});
    return endpoint+'?'+params;
  }
  function draw(){
    const q=query.value.toLowerCase().trim();
    filtered=data.rows.filter(({values:v})=>(!year.value||year.value===String(v[1]))&&(!term.value||term.value===v[11])&&(!group.value||group.value===v[5])&&[0,2,3,4,5,7,9,10].map(i=>v[i]).join(' ').toLowerCase().includes(q));
    const count=filtered.filter(r=>!r.duplicates).length;
    status.textContent=`พบ ${filtered.length} กิจกรรม · ดาวน์โหลดได้ ${count} กิจกรรม`+(count!==filtered.length?' • แยกรายการซ้ำไว้ให้ตรวจต้นฉบับ':'');
    original.disabled=excel.disabled=json.disabled=!count;
    const columns=[...data.headers,'รายการงบย่อย (บาท)'];
    table.innerHTML=filtered.length?`<table><thead><tr>${columns.map(h=>'<th>'+esc(h)+'</th>').join('')}<th>ตรวจสอบ / ดาวน์โหลด</th></tr></thead><tbody>${filtered.map(({values:v,lines,missing,duplicates},i)=>`<tr>${flatValues({values:v,lines}).map((value,j)=>`<td>${j===6&&typeof value==='number'?money(Math.round(value*100)):esc(value===''?'—':value)}</td>`).join('')}
      <td>${duplicates?'<strong>พบ '+duplicates+' ฉบับ</strong>':''}<small>${esc(missing.join(' · '))}</small><button type="button" class="small" data-view="${i}">ดูข้อมูล</button> ${duplicates?'':published?`<button type="button" class="small" data-single="${i}">Excel</button>`:`<a download href="${esc(endpoint+'?'+new URLSearchParams({scope:scope.value,id:v[0],format:'xlsx',layout:'flat'}))}">Excel</a>`}</td></tr>`).join('')}</tbody></table>`:empty('ยังไม่พบกิจกรรม',scope.value==='approved'?'เลือกคลังย้อนหลังเพื่อดูเอกสารเดิม หรือให้งานแผนตรวจข้อมูลบังคับและสถานะอนุมัติ':'ลองเปลี่ยนปี ภาคเรียน หรือคำค้น');
  }
  async function load(){
    const token=++sequence;
    data=null;table.innerHTML='';status.textContent='กำลังดึงข้อมูล…';original.disabled=excel.disabled=json.disabled=true;
    $('[data-note]',panel).textContent=scope.value==='archive'?'เอกสารชุดปี 2569 และ 2570 ได้รับการยืนยันอนุมัติแล้ว รายการที่มีหลายฉบับต้องตรวจฉบับที่จะใช้ก่อนส่งออก':'รหัส ARC มาจากเอกสารในคลัง ช่องว่างหมายถึงอ่านข้อมูลไม่ได้ โปรดตรวจช่องที่ขาดก่อนใช้ การดาวน์โหลดไม่กันงบ';
    try{
      const result=published||await api(endpoint+'?scope='+scope.value);
      if(!panel.isConnected||token!==sequence)return;
      data=result;
      for(const [el,index,blank] of [[year,1,'ทุกปี'],[term,11,'ทุกภาคเรียน'],[group,5,'ทุกหน่วยงาน']]){
        el.innerHTML=opts([...new Set(data.rows.map(r=>r.values[index]).filter(Boolean))].sort(),'',blank);
      }
      draw();
    }catch(error){if(token===sequence)status.textContent=error.message}
  }
  scope.onchange=load;
  for(const el of [year,term,group,query])el.oninput=()=>{if(data){draw()}};
  function download(flat){
    if(saveExcel)saveExcel(filtered.filter(r=>!r.duplicates),flat);
    else location.href=filters()+'&format=xlsx'+(flat?'&layout=flat':'');
  }
  excel.onclick=()=>download(true);
  original.onclick=()=>download(false);
  json.onclick=()=>{
    const url=URL.createObjectURL(new Blob([JSON.stringify({...data,rows:filtered.filter(r=>!r.duplicates)})],{type:'application/json'}));
    const a=document.createElement('a');a.href=url;a.download='activities-'+scope.value+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
  };
  table.onclick=e=>{
    const single=published&&e.target.closest('[data-single]');
    if(single){saveExcel([filtered[Number(single.dataset.single)]],true);return}
    const target=e.target.closest('[data-view]');if(!target)return;
    const r=filtered[Number(target.dataset.view)];
    const display=flatValues(r);
    showModal('ข้อมูลกิจกรรมสำหรับงานพัสดุ',`${r.origin?notice(esc(r.origin)+(r.duplicates?' • มีหลายฉบับ โปรดตรวจสอบกับงานแผน':'')):''}
      <div class="table-wrap"><table><tbody>${data.headers.map((h,i)=>`<tr><th>${esc(h)}</th><td style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(display[i]|| (display[i]===0?'0':'—'))}</td></tr>`).join('')}</tbody></table></div>
      ${r.lines.length?`<h3>งบย่อย</h3><table>${r.lines.map(l=>`<tr><td>${esc(l[2])}</td><td>${esc(l[4])}</td><td class="number">${money(Math.round(l[3]*100))}</td></tr>`).join('')}</table>`:''}`,true);
  };
  load();
}

function renderProcurement(){const ready=state.requests.filter(r=>r.status==='approved'&&['spend','purchase'].includes(r.type)&&!state.commitments.some(c=>c.requestId===r.id || c.requestIds?.includes(r.id)));$('#page').innerHTML=heading('งานพัสดุ','ยืนยันดำเนินการ กันงบ และปรับคืนวงเงินพร้อมหลักฐาน')+'<section class="panel" id="procurement-export"></section>'+notice('<strong>ตัดงบเมื่อพัสดุยืนยันดำเนินการ</strong> วงเงินจะเป็นยอดกันไว้รอจ่ายจริง การเงินจ่ายจากรายการเดียวกันโดยไม่ตัดซ้ำ',true)+`<section class="panel"><div class="panel-header"><h2>คำขอพร้อมดำเนินการ</h2><span class="badge approved">${ready.length} รายการ</span></div>${requestTable(ready)}</section><section class="panel"><div class="panel-header"><h2>ทะเบียนกันงบ</h2></div>${commitmentTable(state.commitments)}</section>`;if(boot.mode)showPublishedActivities($("#procurement-export"));else activityDownloads($("#procurement-export"))}
function renderFinance(){$('#page').innerHTML=heading('งานการเงิน','จ่ายบางส่วนหรือจ่ายครบจากวงเงินที่พัสดุกันไว้')+`<section class="panel"><div class="panel-header"><h2>รายการพร้อมบันทึกจ่าย</h2></div>${commitmentTable(state.commitments,true)}</section><section class="panel"><div class="panel-header"><h2>ประวัติการจ่ายเงินจริง</h2></div>${state.payments.length?`<div class="table-wrap"><table><thead><tr><th>กิจกรรม</th><th>เอกสารอ้างอิง</th><th>วันที่บันทึก</th><th class="number">จ่ายจริง (บาท)</th><th>หลักฐาน</th></tr></thead><tbody>${state.payments.slice().reverse().map(p=>`<tr><td>${esc(title(p.projectId || state.commitments.find(c=>c.id===p.commitmentId)?.projectId))}</td><td>${esc(p.reference)}</td><td>${dateText(p.createdAt)}</td><td class="number">${money(p.amount)}</td><td>${attachmentLinks(p.evidence)}</td></tr>`).join('')}</tbody></table></div>`:empty('ยังไม่มีการจ่ายเงินจริง')}</section>`}
function paymentForm(id){const c=state.commitments.find(c=>c.id===id);showModal('บันทึกจ่ายเงินจริง',`<form id="payment-form" data-id="${id}" data-version="${c.version}" data-project="${c.projectId}" data-key="${crypto.randomUUID()}"><h3>${esc(title(c.projectId))}</h3><p>${esc(c.source)} · กันไว้ค้างจ่าย ${money(c.amount-c.paid)} บาท</p><div class="form-grid" style="margin-top:18px">${input('amount','ยอดจ่ายครั้งนี้ (บาท) *',baht(c.amount-c.paid),'number',`min="0.01" step="0.01" max="${baht(c.amount-c.paid)}" required`)}${input('reference','เลขที่เอกสาร / อ้างอิง *','','text','required')}</div><label style="margin-top:16px">หลักฐานการจ่าย<input name="evidence" type="file" multiple accept="image/*,.pdf,.txt,.csv"></label><div class="error" role="alert"></div><div class="modal-footer">${btn('ยกเลิก','close')}<button type="submit" class="primary">ยืนยันบันทึกจ่าย</button></div></form>`)}
function adjustmentForm(id){const c=state.commitments.find(c=>c.id===id);showModal('ปรับส่วนต่าง / คืนวงเงิน',`<form id="adjustment-form" data-id="${id}" data-version="${c.version}" data-project="${c.projectId}"><h3>${esc(title(c.projectId))}</h3><p class="muted">วงเงินเดิม ${money(c.amount)} บาท · จ่ายแล้ว ${money(c.paid)} บาท</p>${notice(`เมื่อต้องการคืนยอดที่ยังไม่จ่ายทั้งหมด ให้กำหนดวงเงินใหม่เท่ากับยอดจ่ายแล้ว ${money(c.paid)} บาท ระบบเก็บประวัติและไม่ลบรายการเดิม`,true)}${input('amount','วงเงินดำเนินการรวมใหม่ (รวมยอดจ่ายแล้ว) *',baht(c.amount),'number',`min="${baht(c.paid)}" step="0.01" required`)}${area('reason','เหตุผลการปรับ / ยกเลิก *','','required')}<label>หลักฐานประกอบ *<input type="file" name="evidence" multiple required accept="image/*,.pdf,.txt,.csv"></label><div class="error" role="alert"></div><div class="modal-footer">${btn('ยกเลิก','close')}<button type="submit" class="primary">ยืนยันปรับวงเงิน</button></div></form>`)}
function renderSummaries(){const rows=state.summaries;$('#page').innerHTML=heading('สรุปโครงการ','ผลดำเนินงาน ความสำเร็จ ความพึงพอใจ และปัญหาที่พบ',has('teacher')?btn('＋ สร้างสรุปโครงการ','new-summary','','primary'):'')+notice('ยอดใช้จริงดึงจากรายการที่การเงินยืนยัน ไม่รวมยอดกันไว้ที่ยังไม่จ่าย สรุปที่ส่งแล้วจะแสดงในรายงานงานแผนพร้อมสถานะรอตรวจ',true)+`<section class="panel">${rows.length?`<div class="table-wrap"><table><thead><tr><th>กิจกรรม</th><th>วันจัดจริง</th><th class="number">ความสำเร็จ</th><th class="number">ความพึงพอใจ</th><th>สถานะ</th><th></th></tr></thead><tbody>${rows.map(s=>`<tr><td><strong>${esc(title(s.projectId))}</strong><small>${esc(project(s.projectId)?.data.group)}</small></td><td>${dateText(s.data.actualDate)}</td><td class="number">${s.data.success ?? '—'}%</td><td class="number">${scorePercent(s.data)}%</td><td>${badge(s.status)}</td><td>${btn('เปิดดู','view-summary',s.id,'small')}</td></tr>`).join('')}</tbody></table></div>`:empty('ยังไม่มีสรุปโครงการ','เลือกกิจกรรมที่อนุมัติแล้วเพื่อบันทึกผลดำเนินงาน')}</section>`}
const scorePercent = d => d?.scores?.length===8&&d.scores.every(s=>Number(s)>=1&&Number(s)<=4)?Number((d.scores.reduce((a,b)=>a+Number(b),0)/32*100).toFixed(2)):'—';
function summaryForm(id='',pid=''){const s=state.summaries.find(s=>s.id===id);const available=state.projects.filter(p=>my(p)&&p.approvedVersionId&&(!state.summaries.some(s=>s.projectId===p.id)||p.id===s?.projectId));pid=s?.projectId||pid||available[0]?.id;const p=project(pid);if(!p){showModal('สร้างสรุปโครงการ',empty('ยังไม่มีกิจกรรมให้สรุป','ต้องเป็นกิจกรรมที่อนุมัติแล้วและยังไม่มีสรุป หากเคยบันทึกไว้ให้เปิดรายการเดิม'));return}const d=s?.data || {};showModal(s?'แก้ไขสรุปโครงการ':'สร้างสรุปโครงการ',`<form id="summary-form" data-id="${id}" data-version="${s?.version || ''}" data-evidence="${esc(JSON.stringify(d.evidence || []))}">${select('projectId','กิจกรรมที่อนุมัติ',available.map(p=>({value:p.id,label:p.data.title})),pid,null)}<details style="margin:17px 0"><summary>ข้อมูลจากฉบับอนุมัติที่ใช้สรุป</summary>${projectDetails(s?.projectSnapshot || approved(p))}</details>${notice(`งบอนุมัติ ${money(budget(p).approved)} บาท · จ่ายจริงที่การเงินยืนยัน ${money(budget(p).paid)} บาท`,true)}<div class="form-grid">${input('actualDate','วันที่จัดกิจกรรมจริง *',d.actualDate,'date')}${input('participants','ผู้เข้าร่วมจริง (คน) *',d.participants ?? '', 'number','min="0" step="1"')}${input('success','ความสำเร็จของกิจกรรม (%) *',d.success ?? '', 'number','min="0" max="100" step="0.01"')}${select('coverType','รูปแบบหน้าปก',[{value:'subject',label:'แบบกลุ่มสาระ'},{value:'administration',label:'แบบงานตามกลุ่มบริหาร'}],d.coverType || 'subject',null)}${area('outcome','ผลดำเนินงานจริง *',d.outcome)}</div><h3 class="form-section">แบบประเมินความพึงพอใจ</h3>${notice('แบบประเมิน 8 ข้อ ข้อละ 1–4 คะแนน · ขณะนี้ใช้หัวข้อหมายเลข รอปรับข้อความตามแบบประเมินต้นฉบับโรงเรียน')}<div class="score-grid">${Array.from({length:8},(_,i)=>select(`score${i}`,`ข้อ ${i+1}`,[{value:1,label:'1 คะแนน'},{value:2,label:'2 คะแนน'},{value:3,label:'3 คะแนน'},{value:4,label:'4 คะแนน'}],d.scores?.[i] ?? '','ยังไม่ตอบ')).join('')}</div><p class="muted" style="margin-top:12px">ร้อยละความพึงพอใจ = คะแนนรวม ÷ 32 × 100 <strong id="score-preview">${scorePercent(d)}%</strong></p><h3 class="form-section">ปัญหาและการแก้ไข</h3><p class="form-help">เลือก “ไม่มีปัญหา” เมื่อตรวจแล้วไม่มีปัญหา ช่องที่ยังไม่ตอบจะไม่ถูกนับว่าไม่มีปัญหา</p>${categories.map(category=>{const p=d.problems?.find(p=>p.category===category)||{};return `<div class="problem-card" data-problem="${category}"><h3>${category}</h3>${select('problemStatus','สถานะ',[{value:'unanswered',label:'ยังไม่ตอบ'},{value:'none',label:'ไม่มีปัญหา'},{value:'problem',label:'มีปัญหา'}],p.status||'unanswered',null)}<div class="form-grid" style="margin-top:12px">${input('cause','ปัญหา / สาเหตุ',p.cause)}${input('solution','แนวทางแก้ไข',p.solution)}${input('result','ผลการแก้ไข',p.result)}${input('suggestion','ข้อเสนอแนะ',p.suggestion)}</div></div>`}).join('')}${area('suggestions','ข้อเสนอแนะเพิ่มเติม',d.suggestions)}<h3 class="form-section">ภาพและหลักฐาน</h3>${attachmentLinks(d.evidence)}<label>แนบหลักฐาน (ไฟล์ละไม่เกิน 5 MB)<input type="file" name="evidence" multiple accept="image/*,.pdf,.txt,.csv"></label><div class="error" role="alert"></div><div class="modal-footer">${btn('ยกเลิก','close')}<button type="submit" class="primary">บันทึกฉบับร่าง</button></div></form>`,true)}
function summaryDetails(s){return `<dl class="detail-grid"><div><dt>วันที่จัดจริง</dt><dd>${dateText(s.data.actualDate)}</dd></div><div><dt>ผู้เข้าร่วม</dt><dd>${s.data.participants ?? '—'} คน</dd></div><div><dt>จ่ายเงินจริง ณ วันส่งสรุป</dt><dd>${money(s.actualPaid)} บาท</dd></div><div><dt>ความสำเร็จ</dt><dd>${s.data.success ?? '—'}%</dd></div><div><dt>ความพึงพอใจ</dt><dd>${scorePercent(s.data)}%</dd></div><div class="full"><dt>ผลดำเนินงาน</dt><dd>${esc(s.data.outcome)}</dd></div></dl><h3 class="form-section">ผลประเมิน 8 ข้อ</h3><p>${(s.data.scores||[]).map((v,i)=>`ข้อ ${i+1}: ${esc(v||'ยังไม่ตอบ')}`).join(' · ')}</p><h3 class="form-section">ปัญหาและข้อเสนอแนะ</h3><div class="table-wrap"><table><thead><tr><th>หมวด</th><th>สถานะ / สาเหตุ</th><th>การแก้ไข / ผล / ข้อเสนอแนะ</th></tr></thead><tbody>${(s.data.problems||[]).map(p=>`<tr><td>${esc(p.category)}</td><td>${({none:'ไม่มีปัญหา',problem:'มีปัญหา',unanswered:'ยังไม่ตอบ'})[p.status]}<small>${esc(p.cause)}</small></td><td>${esc(p.solution)}<small>ผล: ${esc(p.result || '—')}</small><small>ข้อเสนอแนะ: ${esc(p.suggestion || '—')}</small></td></tr>`).join('')}</tbody></table></div><p class="text-pre" style="margin:16px 0">${esc(s.data.suggestions)}</p>${attachmentLinks(s.data.evidence)}`}
function viewSummary(id){const s=state.summaries.find(s=>s.id===id);let actions='';if(s.ownerId===boot.user.id&&['draft','returned'].includes(s.status))actions+=btn('แก้ไขร่าง','edit-summary',id)+btn('ส่งตรวจ','transition',id,'primary','data-kind="summary" data-decision="submit"');if(has('planner','plan_head')&&s.status==='submitted')actions+=btn('ส่งคืน','transition',id,'danger','data-kind="summary" data-decision="return"')+btn('ตรวจรับสรุป','transition',id,'primary','data-kind="summary" data-decision="accept"');showModal('สรุปผลโครงการ',`<div class="actions"><h2>${esc(title(s.projectId))}</h2>${badge(s.status)}</div><div class="actions" style="margin:18px 0">${actions}${btn('ดู / พิมพ์สรุปพร้อมหน้าปก','print-summary',id)}</div>${summaryDetails(s)}<h3 class="form-section">ประวัติ</h3>${historyHtml(id)}<div class="error" role="alert"></div>`,true)}
function filtersHtml(){const data=state.projects.map(p=>approved(p)||p.data);const unique=key=>[...new Set(data.map(d=>d[key]).filter(Boolean))].sort();return `<form id="report-filter-form" class="filters">${select('fiscalYear','ปีงบประมาณ',unique('fiscalYear'),reportFilters.fiscalYear,'ทุกปีงบประมาณ')}${select('academicYear','ปีการศึกษา',unique('academicYear'),reportFilters.academicYear,'ทุกปีการศึกษา')}${select('term','ภาคเรียน',['1','2'],reportFilters.term,'ทุกภาคเรียน')}${select('group','กลุ่มงาน',unique('group'),reportFilters.group,'ทุกกลุ่มงาน')}${select('projectId','กิจกรรม',state.projects.map(p=>({value:p.id,label:p.data.title})),reportFilters.projectId,'ทุกกิจกรรม')}${select('source','แหล่งเงิน',[...new Set(data.flatMap(d=>(d.resources||[]).map(r=>r.source)))],reportFilters.source,'ทุกแหล่งเงิน')}<button type="submit" class="primary">กรองข้อมูล</button>${btn('ล้าง','clear-filters','','small')}</form>`}
function filteredProjects(){return state.projects.filter(p=>{const d=approved(p);return d&&(!reportFilters.projectId||p.id===reportFilters.projectId)&&['fiscalYear','academicYear','term','group'].every(k=>!reportFilters[k]||String(d[k])===reportFilters[k])&&(!reportFilters.source||d.resources.some(r=>r.source===reportFilters.source))})}
function budgetRows(){return filteredProjects().flatMap(p=>Object.entries(budget(p).bySource).filter(([source])=>!reportFilters.source||source===reportFilters.source).map(([source,b])=>({p,source,...b})))}
function budgetTable(){const rows=budgetRows();return rows.length?`<div class="table-wrap"><table><thead><tr><th>กิจกรรม / กลุ่มงาน</th><th>แหล่งเงิน</th><th class="number">อนุมัติ</th><th class="number">กันไว้</th><th class="number">จ่ายจริง</th><th class="number">คงเหลือใช้ได้</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${btn(esc(r.p.data.title),'view-project',r.p.id,'link')}<small>${esc(approved(r.p).group)} · ปี ${esc(approved(r.p).fiscalYear)} / ภาค ${esc(approved(r.p).term)}</small></td><td>${esc(r.source)}</td>${['approved','reserved','paid','available'].map(k=>`<td class="number">${money(r[k])}</td>`).join('')}</tr>`).join('')}<tr><td colspan="2"><strong>รวมทั้งหมด (บาท)</strong></td>${['approved','reserved','paid','available'].map(k=>`<td class="number"><strong>${money(rows.reduce((a,r)=>a+r[k],0))}</strong></td>`).join('')}</tr></tbody></table></div>`:empty('ยังไม่มีงบอนุมัติตามเงื่อนไข')}
function allocationTable(){const rows=state.allocations.filter(a=>['fiscalYear','term','group','source'].every(k=>!reportFilters[k]||String(a[k])===reportFilters[k]));return rows.length?`<div class="table-wrap"><table><thead><tr><th>ปี / ภาคเรียน / กลุ่มงาน</th><th>แหล่งเงิน</th><th class="number">ประมาณรายรับ</th><th class="number">กรอบจัดสรร</th><th></th></tr></thead><tbody>${rows.map(a=>`<tr><td>${esc(a.fiscalYear)} / ${esc(a.term)}<small>${esc(a.group)}</small></td><td>${esc(a.source)}</td><td class="number">${money(a.income)}</td><td class="number">${money(a.allocated)}</td><td>${has('planner','plan_head')?btn('แก้ไข','edit-allocation',a.id,'small'):''}</td></tr>`).join('')}</tbody></table></div>`:empty('ยังไม่มีข้อมูลประมาณรายรับและจัดสรร','งานแผนบันทึกข้อมูลนี้แยกจากยอดอนุมัติโครงการ')}
let grantPreview=[],grantFilters={};
function grantBreakdown(g){
  return g.amounts.map((v,i)=>v?grantPeriod(g.fiscalYear,i)+' '+fundingLabels[i%5]+' '+money(v)+' บาท':'').filter(Boolean).join(' · ');
}
function grantOptions(){return (state.grants||[]).map(g=>({value:g.id,label:g.group+' · '+g.title+' ('+g.fiscalYear+')'}));}
function pendingGrants(){
  const known=new Set((state.grants||[]).map(grantKey));
  const pending=new Map();
  for(const batch of state.grantImports||[])for(const e of batch.entries){
    if(e.decision==='included'&&e.rowData)pending.delete(grantKey(e.rowData));
    if(e.decision==='pending'&&e.rowData&&!known.has(grantKey(e.rowData)))pending.set(grantKey(e.rowData),e.rowData);
  }
  return [...pending.values()];
}
function renderGrants(){
  const planning=has('planner','plan_head'),lines=[];
  for(const g of state.grants||[])g.amounts.forEach((v,i)=>{
    if(v){const u=g.usage[i];lines.push({kind:'plan',name:g.title,group:g.group,term:grantPeriod(g.fiscalYear,i),source:fundingLabels[i%5],amount:v,...u,note:[g.responsible,g.note,g.file,g.sheet+'!'+g.row+'–'+g.endRow].filter(Boolean).join(' · ')});}
  });
  for(const p of state.projects.filter(p=>p.planGroup==='new'&&p.approvedVersionId&&approved(p)?.fiscalYear===grantImportYear)){
    const d=approved(p);
    for(const [source,b] of Object.entries(budget(p).bySource||{}))lines.push({kind:'new',name:d.title,group:d.group,term:d.term+'/'+d.academicYear,source,amount:b.approved,paid:b.paid,reserved:b.reserved,note:'วงเงินโครงการเพิ่มใหม่ที่อนุมัติ'});
  }
  const shown=lines.filter(r=>(!grantFilters.grantTerm||grantFilters.grantTerm===r.term)&&(!grantFilters.grantGroup||grantFilters.grantGroup===r.kind));
  const sums=shown.reduce((t,r)=>t.map((v,i)=>v+[r.amount,r.reserved,r.paid][i]),[0,0,0]);
  const formError='<div class="error" role="alert"></div>';
  $('#page').innerHTML=heading('งบจัดสรร','ปีงบประมาณ '+grantImportYear+' · วงเงินตามกิจกรรม ภาคเรียน และแหล่งเงิน')+
    (planning?`<section class="panel panel-body"><form id="grant-upload"><label>ไฟล์ Excel รวมถึงไฟล์ไม่มีนามสกุล<input type="file" name="files" multiple required></label>${formError}<button type="submit">ดูตัวอย่างก่อนนำเข้า</button></form></section>
    ${pendingGrants().length?btn('ตรวจงบห้องเรียนพิเศษที่รออยู่ ('+pendingGrants().length+' รายการ)','pending-grants'):''}<details class="panel panel-body"><summary>เชื่อมโครงการที่มีอยู่</summary><form id="grant-link">${select('projectId','โครงการ',state.projects.filter(p=>p.data.fiscalYear===grantImportYear).map(p=>({value:p.id,label:p.data.title+' · '+p.id})))}${grantPicker()}${formError}<button type="submit">บันทึกการเชื่อม</button></form></details>`:'')+
    '<section class="panel panel-body"><div class="filters">'+select('grantGroup','กลุ่มโครงการ',[{value:'plan',label:'โครงการตามแผนเดิม'},{value:'new',label:'โครงการเพิ่มใหม่'}],grantFilters.grantGroup,'ทั้งสองกลุ่ม')+select('grantTerm','ภาคเรียน',[...new Set(lines.map(r=>r.term))],grantFilters.grantTerm,'ทั้งปี')+'</div>'+
    `<div class="metrics">${metric('วงเงิน',money(sums[0]))}${metric('กันไว้ค้างจ่าย',money(sums[1]))}${metric('จ่ายจริง',money(sums[2]))}${metric('คงเหลือใช้ได้',money(sums[0]-sums[1]-sums[2]))}</div><div class="table-wrap"><table><thead><tr><th>กิจกรรม / กลุ่ม</th><th>เทอม / แหล่งเงิน</th><th>วงเงิน</th><th>กันไว้</th><th>จ่ายจริง</th><th>คงเหลือ</th></tr></thead><tbody>${shown.map(r=>`<tr><td>${esc(r.name)}<small>${esc(r.group)} · ${esc(r.note)}</small></td><td>${esc(r.term)} · ${esc(r.source)}</td><td>${money(r.amount)}</td><td>${money(r.reserved)}</td><td>${money(r.paid)}</td><td>${money(r.amount-r.reserved-r.paid)}</td></tr>`).join('')}</tbody></table></div></section>`+
    (planning?(state.grantImports||[]).slice().reverse().map(b=>'<details class="panel panel-body"><summary>รอบนำเข้า '+esc(b.createdAt)+' · '+b.entries.length+' รายการ</summary>'+b.entries.map(e=>esc([e.file,e.sheet+'!'+e.row,({new:'นำเข้าใหม่',adjust:'ปรับวงเงิน',skip:'ข้าม',included:'รวมในงบเดิม',pending:'รอตรวจ',duplicate:'ซ้ำ'})[e.decision],e.reason,e.proof,e.before?'เดิม '+e.before.map(money).join(' / '):'',e.after?'ใหม่ '+e.after.map(money).join(' / '):''].filter(Boolean).join(' · '))).join('<br>')+'</details>').join(''):'');
}
function updatePreviewTotal(form){
  const projected=new Map((state.grants||[]).map(g=>[grantKey(g),g]));
  grantPreview.forEach(({row,status},i)=>{const decision=form.elements.namedItem('choice'+i)?.value||status;if(['adjust','new'].includes(decision))projected.set(grantKey(row),row);});
  const amounts=Array(10).fill(0);for(const g of projected.values())g.amounts.forEach((v,i)=>amounts[i]+=v);
  form.querySelector('[data-preview-total]').textContent='วงเงินหลังยืนยัน '+money(amounts.reduce((a,b)=>a+b,0))+' บาท · '+grantBreakdown({amounts,fiscalYear:grantImportYear});
}
function showGrantPreview(rows){
  grantPreview=previewGrants(rows,state.grants||[]);
  const labels={new:'ใหม่',duplicate:'ซ้ำ',conflict:'ขัดแย้ง',pending:'ห้องเรียนพิเศษรอตรวจ'};
  showModal('ตรวจรายการงบจัดสรร',`<form id="grant-review"><p>${Object.entries(labels).map(([k,v])=>v+' '+grantPreview.filter(e=>e.status===k).length).join(' · ')}</p><p data-preview-total></p>${grantPreview.map(({row,prior,status,match},i)=>{
    const special=row.group.startsWith('ห้องเรียน');
    const decisions=status==='duplicate'?'':select('choice'+i,'เลือกฉบับ',status==='new'?[{value:'new',label:'นำเข้า'},{value:'skip',label:'ข้าม'}]:[{value:special?'pending':'skip',label:special?'รอตรวจ ไม่รวมวงเงิน':'คงฉบับเดิม'},...(status==='pending'?[{value:'included',label:'ตรวจแล้วว่ารวมอยู่ในงบเดิม'}]:[]),{value:'adjust',label:'ยืนยันใช้ฉบับนี้'}],undefined,null);
    const detail=r=>esc([r.title,r.group,r.responsible,r.note,grantBreakdown(r),r.file,r.sheet+'!'+r.row+'–'+r.endRow].filter(Boolean).join(' · '));
    return '<details'+(status==='conflict'?' open':'')+'><summary>'+labels[status]+' · '+esc(row.title)+'</summary><p>'+detail(row)+'</p>'+(special?'<p>'+ (match?'พบชื่อและวงเงินตรงกับ '+detail(match):'ยังยืนยันไม่ได้ว่าเป็นเงินเพิ่มเติมจากกรอบวิชาการ')+'</p>':'')+(status==='conflict'?'<p>ฉบับเดิม '+detail(prior)+'</p>':'')+decisions+'</details>';
  }).join('')}${input('reason','เหตุผลเมื่อปรับงบหรือยืนยันห้องเรียนพิเศษ')}${input('proof','เลขที่เอกสารหรือที่อยู่หลักฐานประกอบการเปลี่ยนแปลง')}<div class="error" role="alert"></div><button type="submit">ยืนยันนำเข้าตามที่เลือก</button></form>`,true);
  updatePreviewTotal($('#grant-review',modal));
}
function renderBudget(){$('#page').innerHTML=heading('งบประมาณและยอดคงเหลือ','คงเหลือใช้ได้ = งบอนุมัติล่าสุด − จ่ายจริงสะสม − กันไว้ค้างจ่าย',has('planner','plan_head')?btn('＋ รายรับ / กรอบจัดสรร','new-allocation','','primary'):'')+filtersHtml()+`<section class="panel"><div class="panel-header"><h2>งบตามกิจกรรมและแหล่งเงิน</h2>${btn('ส่งออก CSV','export','budget','small')}</div>${budgetTable()}</section><section class="panel"><div class="panel-header"><h2>ประมาณการรายรับและกรอบจัดสรร</h2></div>${allocationTable()}</section>`}
function allocationForm(id=''){const a=state.allocations.find(a=>a.id===id)||{};showModal('ประมาณรายรับ / กรอบจัดสรร',`<form id="allocation-form" data-id="${id}" data-version="${a.version || ''}"><div class="form-grid">${select('fiscalYear','ปีงบประมาณ *',yearOptions(a.fiscalYear),a.fiscalYear||'')}${select('term','ภาคเรียน *',['1','2'],a.term||'2',null)}${suggestedInput('group','กลุ่มงาน *',a.group,referenceOptions('group'),'required')}${suggestedInput('source','แหล่งเงิน *',a.source,referenceOptions('source'),'required')}${input('income','ประมาณการรายรับ (บาท)',baht(a.income),'number','min="0" step="0.01" required')}${input('allocated','กรอบจัดสรร (บาท)',baht(a.allocated),'number','min="0" step="0.01" required')}${area('note','หมายเหตุ / ที่มา',a.note)}</div><div class="error" role="alert"></div><div class="modal-footer">${btn('ยกเลิก','close')}<button type="submit" class="primary">บันทึกข้อมูล</button></div></form>`)}
function groupedReport(kind){const rows={};for(const p of filteredProjects()){const d=approved(p);for(const r of d.resources.filter(r=>!reportFilters.source||r.source===reportFilters.source)){const total=resourceLineTotal(r);let entries=kind==='strategy'?[[d.strategy || 'ยังไม่ระบุ',total]]:kind==='standards'?(d.standards.length?d.standards:['ยังไม่ระบุ']).map(s=>[s,total]):r.spending.map(s=>{const [y,m]=s.month.split('-').map(Number);return [`ปีงบประมาณ ${y+543+(m>=10?1:0)} · ไตรมาส ${Math.floor(((m+2)%12)/3)+1}`,s.amount]});for(const [key,amount] of entries){rows[key] ||= {ids:new Set(),amount:0};rows[key].ids.add(p.id);rows[key].amount+=amount}}}return Object.keys(rows).length?`<div class="table-wrap"><table><thead><tr><th>${{strategy:'กลยุทธ์',quarter:'ไตรมาสใช้เงิน',standards:'มาตรฐาน'}[kind]}</th><th class="number">จำนวนกิจกรรม</th><th class="number">งบประมาณ (บาท)</th><th>กิจกรรมต้นทาง</th></tr></thead><tbody>${Object.entries(rows).sort().map(([key,v])=>`<tr><td>${esc(key)}</td><td class="number">${v.ids.size}</td><td class="number">${money(v.amount)}</td><td>${[...v.ids].map(id=>btn(esc(title(id)),'view-project',id,'link')).join('<br>')}</td></tr>`).join('')}</tbody></table></div>`:empty('ยังไม่มีข้อมูลอนุมัติตามเงื่อนไข')}
function summaryReport(problems=false){const ids=new Set(filteredProjects().map(p=>p.id));const summaries=state.summaries.filter(s=>ids.has(s.projectId)&&['submitted','accepted','returned'].includes(s.status));if(!summaries.length)return empty('ยังไม่มีสรุปที่ส่งตรวจตามเงื่อนไข');if(problems)return `<div class="table-wrap"><table><thead><tr><th>หมวด / กิจกรรม</th><th>สถานะสรุป</th><th>ปัญหา / สาเหตุ</th><th>การแก้ไข</th><th>ผล / ข้อเสนอแนะ</th></tr></thead><tbody>${summaries.flatMap(s=>(s.data.problems||[]).map(p=>`<tr><td><strong>${esc(p.category)}</strong><small>${esc(title(s.projectId))}</small></td><td>${badge(s.status)}</td><td>${p.status==='none'?'ไม่มีปัญหา':p.status==='unanswered'?'ยังไม่ตอบ':esc(p.cause)}</td><td>${esc(p.solution)}</td><td>${esc(p.result)}<small>${esc(p.suggestion)}</small></td></tr>`)).join('')}</tbody></table></div>`;const groups={};for(const s of summaries){const key=approved(project(s.projectId)).group;groups[key] ||= [];groups[key].push(s)}return `<div class="metrics">${metric('กิจกรรมในรายงาน',summaries.length,'นับสรุปล่าสุดของแต่ละกิจกรรม')}${metric('สำเร็จ ≥ 80%',summaries.filter(s=>Number(s.data.success)>=80).length,'กิจกรรม')}${metric('พึงพอใจ ≥ 80%',summaries.filter(s=>Number(scorePercent(s.data))>=80).length,'กิจกรรม')}${metric('รอตรวจ',summaries.filter(s=>s.status==='submitted').length,'กิจกรรม',true)}</div><div class="table-wrap"><table><thead><tr><th>กลุ่มงาน</th><th class="number">กิจกรรม</th><th class="number">สำเร็จ ≥ 80%</th><th class="number">พึงพอใจ ≥ 80%</th></tr></thead><tbody>${Object.entries(groups).map(([g,ss])=>`<tr><td>${esc(g)}</td><td class="number">${ss.length}</td><td class="number">${ss.filter(s=>Number(s.data.success)>=80).length}</td><td class="number">${ss.filter(s=>Number(scorePercent(s.data))>=80).length}</td></tr>`).join('')}</tbody></table><table><thead><tr><th>กิจกรรม</th><th>สถานะ</th><th class="number">สำเร็จ (%)</th><th class="number">พึงพอใจ (%)</th><th class="number">ใช้เงินจริง ณ ส่งสรุป</th></tr></thead><tbody>${summaries.map(s=>`<tr><td>${btn(esc(title(s.projectId)),'view-summary',s.id,'link')}</td><td>${badge(s.status)}</td><td class="number">${s.data.success}</td><td class="number">${scorePercent(s.data)}</td><td class="number">${money(s.actualPaid)}</td></tr>`).join('')}</tbody></table></div>`}
function renderReports(){const tabs={budget:'งบประมาณ',strategy:'กลยุทธ์',quarter:'ไตรมาส',standards:'วิเคราะห์มาตรฐาน',summaries:'ผลสรุป / ความพึงพอใจ',problems:'รวมปัญหา',plan:'เล่มแผน'};$('#page').innerHTML=heading('รายงานงานแผน','ข้อมูลอนุมัติในระบบ · ไม่ส่งไป Google Sheets จนกว่าจะตั้งค่าการเชื่อมต่อ',btn('ส่งออก CSV','export',reportType,'primary'))+filtersHtml()+`<div class="tabbar">${Object.entries(tabs).map(([key,label])=>btn(label,'report-tab',key,key===reportType?'active':'')).join('')}</div>${reportType==='standards'?notice('กิจกรรมอาจเชื่อมหลายมาตรฐาน งบในแต่ละมาตรฐานจึงอาจซ้อนกัน ไม่ควรบวกรวมข้ามมาตรฐาน'):''}<section class="panel"><div class="panel-header"><h2>${tabs[reportType]}</h2>${reportType==='plan'?btn('ดู / พิมพ์เล่มแผน','print-plan','','small'):''}</div>${reportType==='budget'?budgetTable():['strategy','quarter','standards'].includes(reportType)?groupedReport(reportType):['summaries','problems'].includes(reportType)?summaryReport(reportType==='problems'):projectTable(filteredProjects())}</section>`}
function taskList(tasks){return tasks.length?tasks.map(t=>`<div class="task-row"><div class="task-symbol">${t.overdue?'!':'◷'}</div><div class="task-info"><strong>${esc(t.title)}</strong><small>${t.dueDate?`กำหนด ${dateText(t.dueDate)}${t.overdue?' · เลยกำหนด':''}`:'งานรอดำเนินการ'}${t.projectId?` · ${esc(title(t.projectId))}`:''}</small></div>${btn('เปิด','open-task',t.id,'small')}</div>`).join(''):empty('ไม่มีงานค้างในขณะนี้','งานจะแสดงตามบทบาทและสถานะปัจจุบัน')}
function renderTasks(){const settings=state.settings||{};$('#page').innerHTML=heading('งานที่ฉันต้องทำ','รายการงานเปลี่ยนตามขั้นตอน และหยุดแสดงเมื่องานเสร็จ')+notice('แจ้งเตือนในแอปใช้งานได้ · การส่งผ่านโทรศัพท์ยังไม่เชื่อมจริง รอบแจ้งเตือนตั้งได้ด้านล่าง',true)+`<div class="grid-2"><section class="panel"><div class="panel-header"><h2>งานปัจจุบัน</h2>${btn('รีเฟรช','refresh','','small')}</div><div class="panel-body">${taskList(state.tasks||[])}</div></section><section class="panel"><div class="panel-header"><h2>กำหนดส่งและรอบแจ้งเตือน</h2></div><div class="panel-body">${has('planner','admin')?`<form id="settings-form"><div class="form-grid">${input('projectDeadline','กำหนดส่งโครงการ',settings.projectDeadline,'date')}${input('summaryDeadline','กำหนดส่งสรุป',settings.summaryDeadline,'date')}${input('reminderDays','แจ้งเตือนล่วงหน้า / รอบ (วัน)',settings.reminderDays || 7,'number','min="1" max="90" required')}</div><div class="error" role="alert"></div><button class="primary" type="submit" style="margin-top:16px">บันทึกกำหนดการ</button></form>`:`<p>ส่งโครงการ: ${dateText(settings.projectDeadline)}</p><p>ส่งสรุป: ${dateText(settings.summaryDeadline)}</p><p>รอบแจ้งเตือน: ${settings.reminderDays || 7} วัน</p>`}</div></section></div><section class="panel"><div class="panel-header"><h2>ประวัติการแจ้งเตือน</h2></div><div class="panel-body">${state.notifications?.length?state.notifications.slice().reverse().map(n=>`<div class="task-row"><div class="task-info"><strong>${esc(n.title || n.message || n.kind)}</strong><small>${dateText(n.createdAt || n.at)}</small></div>${n.readAt?badge('accepted'):btn('อ่านแล้ว','read-notification',n.id,'small')}</div>`).join(''):empty('ยังไม่มีการแจ้งเตือนใหม่')}</div></section>`}
const refNames={strategic_project:'โครงการเชิงกลยุทธ์',strategy:'กลยุทธ์',standard:'มาตรฐาน',price:'บัญชีราคา',group:'กลุ่มงาน',source:'แหล่งเงิน',other:'ข้อมูลอื่น'};
function renderAdmin(){$('#page').innerHTML=heading('ผู้ใช้และข้อมูลอ้างอิง','กำหนดหลายบทบาทต่อคน และเก็บข้อมูลอ้างอิงพร้อมที่มา')+`<section class="panel"><div class="panel-header"><h2>บัญชีผู้ใช้งาน</h2>${btn('＋ เพิ่มผู้ใช้','new-user','','primary')}</div><div class="table-wrap"><table><thead><tr><th>ชื่อ / บัญชี</th><th>บทบาท</th><th>สถานะ</th><th></th></tr></thead><tbody>${boot.users.map(u=>`<tr><td><strong>${esc(u.name)}</strong><small>${esc(u.username)}</small></td><td>${u.roles.map(r=>esc(roleNames[r])).join(' · ')}</td><td>${u.disabled?'ระงับใช้งาน':'ใช้งาน'}</td><td>${btn('แก้ไข','edit-user',u.id,'small')}</td></tr>`).join('')}</tbody></table></div></section><section class="panel"><div class="panel-header"><div><h2>ทะเบียนข้อมูลอ้างอิง</h2><p>การเปลี่ยนราคาไม่เปลี่ยนเอกสารที่บันทึกไว้แล้ว</p></div>${btn('＋ เพิ่มข้อมูลอ้างอิง','new-reference','','primary')}</div><div class="table-wrap"><table><thead><tr><th>รายการ / ประเภท</th><th>ที่มา / ฉบับ</th><th>ประเภทข้อมูล</th><th></th></tr></thead><tbody>${state.references.map(r=>`<tr><td><strong>${esc(r.name)}</strong><small>${esc(refNames[r.kind])} · ${esc(r.code)}</small></td><td>${esc(r.origin)}<small>${esc(r.edition)}</small></td><td><span class="badge ${r.isDemo?'demo':'approved'}">${r.isDemo?'ยังไม่ยืนยันที่มา':'ระบุที่มาแล้ว'}</span></td><td>${btn('แก้ไข','edit-reference',r.id,'small')}</td></tr>`).join('')}</tbody></table></div></section>`}
function userForm(id=''){const u=boot.users.find(u=>u.id===id)||{};showModal(id?'แก้ไขผู้ใช้งาน':'เพิ่มผู้ใช้งาน',`<form id="user-form" data-id="${id}" data-version="${u.version || ''}"><div class="form-grid">${input('username','ชื่อบัญชี *',u.username,'text','required autocomplete="off"')}${input('name','ชื่อที่แสดง *',u.name,'text','required maxlength="150"')}${input('password',id?'รหัสผ่านใหม่ (เว้นว่างเพื่อใช้เดิม)':'รหัสผ่าน *','','password',`${id?'':'required'} minlength="8" maxlength="200" autocomplete="new-password"`)}</div><h3 class="form-section">บทบาท (เลือกได้มากกว่าหนึ่ง)</h3><div class="form-grid">${Object.entries(roleNames).map(([role,name])=>`<label class="inline-check"><input type="checkbox" name="roles" value="${role}" ${u.roles?.includes(role)?'checked':''}>${name}</label>`).join('')}</div>${id?`<label class="inline-check" style="margin-top:18px"><input name="disabled" type="checkbox" ${u.disabled?'checked':''}>ระงับบัญชีนี้</label>`:''}<div class="error" role="alert"></div><div class="modal-footer">${btn('ยกเลิก','close')}<button type="submit" class="primary">บันทึกผู้ใช้</button></div></form>`)}
function referenceForm(id=''){
  const r=state.references.find(r=>r.id===id)||{},data=r.data||{};
  showModal(id?'แก้ไขข้อมูลอ้างอิง':'เพิ่มข้อมูลอ้างอิง',`<form id="reference-form" data-id="${id}" data-version="${r.version || ''}"><div class="form-grid">${select('kind','ประเภท',Object.entries(refNames).map(([value,label])=>({value,label})),r.kind||'price',null)}${input('name','ชื่อรายการ *',r.name,'text','required')}${input('code','รหัส',r.code)}${input('origin','ไฟล์ / แหล่งที่มา *',r.origin,'text','required')}${input('edition','ฉบับ / รุ่นข้อมูล',r.edition)}${select('parentId','เชื่อมโครงการเชิงกลยุทธ์',state.references.filter(r=>r.kind==='strategic_project').map(r=>({value:r.id,label:r.name})),r.parentId)}</div>
  <fieldset class="reference-price-fields" data-reference-price ${r.kind&&r.kind!=='price'?'hidden':''}><legend>รายละเอียดราคา</legend><div class="form-grid">${input('price.unitPrice','ราคาต่อหน่วย (บาท)',data.unitPrice===undefined?'':baht(data.unitPrice),'number','min="0" step="0.01"')}${suggestedInput('price.unit','หน่วย',data.unit,unitOptions)}${input('price.spec','คุณลักษณะ',data.spec)}${input('price.brand','ยี่ห้อ',data.brand)}${suggestedInput('price.source','แหล่งเงิน',data.source,referenceOptions('source'))}${input('price.priceDate','วันที่ข้อมูลราคา',data.priceDate,'date')}${suggestedInput('price.category','หมวดวัสดุ',data.category,materialPrices().map(ref=>ref.data?.category))}</div></fieldset>
  <label class="inline-check" style="margin:16px 0"><input name="isDemo" type="checkbox" ${r.isDemo?'checked':''}>ยังไม่ยืนยันแหล่งที่มา</label><details><summary>ข้อมูลเพิ่มเติมสำหรับผู้ดูแลระบบ</summary>${area('data','ข้อมูลเพิ่มเติม (JSON)',JSON.stringify(data,null,2),'rows="7"')}<p class="form-help">ข้อมูลราคาจะใช้ค่าจากช่องรายละเอียดราคาด้านบน</p></details><div class="error" role="alert"></div><div class="modal-footer">${btn('ยกเลิก','close')}<button type="submit" class="primary">บันทึกข้อมูล</button></div></form>`);
}
function renderIntegrations(){$('#page').innerHTML=heading('การเชื่อมต่อและคิวรายงาน','แสดงสถานะตามจริง ไม่ส่งข้อมูลออกนอกเครื่องในโหมดนี้')+`<div class="integration-card"><h2>⇄ Google Sheets ${badge('blocked')}</h2><p>เตรียมคิวรายงาน 4 ชุด: กลยุทธ์ งบประมาณ ไตรมาส และวิเคราะห์มาตรฐาน เฉพาะฉบับที่ ผอ.อนุมัติแล้ว</p><p>ต้องตั้งค่าบัญชีบริการ / สิทธิ์เข้าถึง, Spreadsheet ID, ชื่อแท็บ, การจับคู่คอลัมน์ และทดสอบการส่งจริงก่อนเปิดการเชื่อมต่อ</p></div><div class="integration-card"><h2>◉ แจ้งเตือนผ่านโทรศัพท์ ${badge('blocked')}</h2><p>ยังไม่มีผู้ให้บริการและบัญชีส่งข้อความ ต้องกำหนดช่องทาง ผู้รับ ความยินยอม และข้อมูลเชื่อมต่อก่อนใช้งาน การแจ้งเตือนในแอปใช้งานแยกได้</p></div><section class="panel"><div class="panel-header"><h2>คิวรายงานฉบับอนุมัติ</h2><small>คีย์ไม่ซ้ำ: โครงการ + ฉบับ + ชุดรายงาน</small></div>${state.outbox.length?`<div class="table-wrap"><table><thead><tr><th>กิจกรรม</th><th>ชุดรายงาน / ฉบับ</th><th>สถานะ</th><th></th></tr></thead><tbody>${state.outbox.slice().reverse().map(o=>`<tr><td>${esc(title(o.projectId))}</td><td>${esc(o.destination)}<small>${esc((o.versionId||o.approvedVersionId||'').slice(0,8))}</small></td><td>${badge(o.status)}<small>${esc(o.error || o.lastError || '')}</small></td><td>${has('planner','admin')?btn('ลองใหม่','retry-outbox',o.id,'small'):''}</td></tr>`).join('')}</tbody></table></div>`:empty('ยังไม่มีคิวรายงาน','คิวจะถูกสร้างหลังอนุมัติโครงการ')}</section>`}
function showPrint(heading,html,projectForm=false){showModal(heading,`${notice(projectForm?'แบบโครงการเรียง 19 หัวข้อตามต้นฉบับ พ.ศ. 2569 พร้อมหน้าพิจารณาแยกแผ่น ตรวจเอกสารก่อนพิมพ์ และแนบรายการทรัพยากรจากปุ่มพิมพ์ทรัพยากร':'เอกสารจากข้อมูลที่บันทึกในระบบ กรุณาตรวจชื่อ รายการ และยอดเงินก่อนพิมพ์')}<div class="actions">${btn('พิมพ์ / บันทึก PDF','print-now','','primary')}</div><hr class="thin-divider"><div id="print-preview" class="print-doc">${html}</div>`,true)}
const printTitle=text=>`<h1>${esc(text)}</h1><p class="provisional">โรงเรียนห้องสอนศึกษา ในพระอุปถัมภ์ฯ · งานแผนและงบประมาณ</p>`;
function printProject(id,resourceOnly=false,brand=false){const p=project(id);if(resourceOnly){showPrint('รายการทรัพยากร',`${printTitle(`รายการทรัพยากร${brand?'สำหรับพัสดุ (มียี่ห้อ)':'สำหรับเล่มแผน (ไม่มียี่ห้อ)'}`)}<h2>${esc(p.data.title)}</h2>${resourceTable(p.data,brand,true)}`);return}showPrint('แบบโครงการ',projectTemplateHtml(p.data,{references:state.references,statusLabel:statusNames[p.status],versionLabel:`ฉบับข้อมูล ${p.version}`}),true)}
function printVersion(id){const v=state.versions.find(v=>v.id===id);showPrint('แบบโครงการฉบับอนุมัติ',projectTemplateHtml(v.data,{references:state.references,statusLabel:'ฉบับอนุมัติ',versionLabel:`ฉบับ ${v.number} · ${dateText(v.approvedAt)}`}),true)}
async function uploadEvidence(form,pid){const ids=JSON.parse(form.dataset.evidence || '[]');const files=$('[name=evidence]',form)?.files || [];for(const file of files){if(file.size>5*1024*1024)throw new Error(`ไฟล์ ${file.name} ใหญ่เกิน 5 MB`);const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=()=>reject(new Error('อ่านไฟล์ไม่สำเร็จ'));reader.readAsDataURL(file)});const result=await api('/api/upload',{projectId:pid,name:file.name,type:file.type || 'application/octet-stream',data});ids.push(result.id);form.dataset.evidence=JSON.stringify(ids)}return ids}
function batchPreview(){const rows=state.projects.filter(p=>selected.has(p.id));if(!rows.length){toast('เลือกรายการที่ต้องการดำเนินการก่อน');return}showModal('ตรวจสอบก่อนดำเนินการหลายรายการ',`${notice(`ขอบเขต: เฉพาะ ${rows.length} รายการที่เลือกจากหน้าตรวจ / อนุมัติ ยอดรวม ${money(rows.reduce((a,p)=>a+totalData(p.data),0))} บาท`,true)}${projectTable(rows)}<form id="batch-form" data-items="${esc(JSON.stringify(rows.map(p=>({id:p.id,version:p.version}))))}" data-decision="${has('director')?'approve':'forward'}"><div class="error" role="alert"></div><div class="modal-footer">${btn('ยกเลิก','close')}<button class="primary" type="submit">ยืนยัน${has('director')?'อนุมัติ':'เสนอ ผอ.'} ${rows.length} รายการ</button></div></form>`,true)}
function exportCsv(type){if(type==='problems'){const table=$('#page table');if(!table){toast('ไม่มีข้อมูลสำหรับส่งออก');return}const csv='\uFEFF'+$$('tr',table).map(tr=>$$('th,td',tr).map(cell=>`"${cell.innerText.replace(/"/g,'""').replace(/^[=+@-]/,"'")}"`).join(',')).join('\r\n');const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='hongson-problems.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);return}const params=new URLSearchParams({type,...reportFilters});window.location.href=`/api/export?${params}`}
document.addEventListener('click',async event=>{const control=event.target.closest('[data-action]');if(!control)return;const {action,id}=control.dataset;try{
  if(action==='navigate'){modal.close();navigate(id)}
  else if(action==='dashboard-reset'){dashboardFilters={};renderDashboard()}
  else if(action==='dashboard-status'){dashboardFilters.status=id;renderDashboard()}
  else if(action==='dashboard-queue')showDashboardQueue(id);
  else if(action==='close')modal.close();
  else if(action==='toggle-menu'){$('.sidebar').classList.toggle('open');$('.mobile-overlay').classList.toggle('shown')}
  else if(action==='logout')await logout();
  else if(action==='refresh'){await refresh();render();toast('ข้อมูลเป็นปัจจุบันแล้ว')}
  else if(action==='new-project'){projectTab='details';navigate('projects',{new:true})}
  else if(action==='edit-project'){modal.close();projectTab='details';navigate('projects',{edit:id})}
  else if(action==='view-project')viewProject(id);
  else if(action==='add-step'){$('[data-step-rows]',control.closest('[data-sopaa-group]')).insertAdjacentHTML('beforeend',implementationEditorRow({},id))}
  else if(action==='remove-step'){control.closest('[data-implementation-row]').remove()}
  else if(action==='add-evaluation'){$('[data-evaluation-rows]',control.closest('form')).insertAdjacentHTML('beforeend',evaluationEditorRow())}
  else if(action==='remove-evaluation'){control.closest('[data-evaluation-row]').remove()}
  else if(action==='print-version')printVersion(id);
  else if(action==='add-resource'){const form=control.closest('form');appendResource(form,{})}
  else if(action==='remove-resource'){const form=control.closest('form');control.closest('[data-resource]').remove();$$('[data-project-resource] .resource-head strong',form).forEach((el,i)=>el.textContent='รายการที่ '+(i+1));recalcResources(form)}
  else if(action==='add-month')control.closest('[data-resource]').querySelector('[data-spending]').insertAdjacentHTML('beforeend',spendingRow());
  else if(action==='remove-month'){const form=control.closest('form');control.closest('.spending-row').remove();recalcResources(form)}
  else if(action==='add-price'){const form=control.closest('form'),ref=materialPrices().find(r=>r.id===$('[name=priceLookup]',form).value);if(!ref)throw new Error('เลือกรายการจากบัญชีราคาก่อน');appendResource(form,resourceFromPrice(ref));toast(`เพิ่ม ${ref.name} แล้ว`)}
  else if(action==='transition')transitionDialog(control.dataset.kind,id,control.dataset.decision);
  else if(action==='batch-preview')batchPreview();
  else if(action==='new-request')requestForm();
  else if(action==='edit-request')requestForm(id);
  else if(action==='view-request')viewRequest(id);
  else if(action==='confirm-commitment'){const r=state.requests.find(r=>r.id===id);showModal('ยืนยันดำเนินการและกันงบ',`<form id="commitment-form" data-id="${id}" data-version="${r.version}"><h3>${esc(title(r.projectId))}</h3><p>${esc(requestNames[r.type])} · ${esc(r.source)} · ${esc(r.period||'')}</p><p style="font-size:24px;margin:18px 0">${money(r.amount)} บาท</p>${notice(r.linkedCommitmentId?'คำขอนี้เชื่อมรายการกันงบเดิม ระบบจะผูกคำขอและไม่ตัดงบซ้ำ':'เมื่อยืนยันจะกันวงเงินตามแหล่งเงิน เพื่อนำไปบันทึกจ่ายจริงต่อไป',true)}<div class="error" role="alert"></div><div class="modal-footer">${btn('ยกเลิก','close')}<button type="submit" class="primary">ยืนยันพัสดุดำเนินการ</button></div></form>`)}
  else if(action==='new-payment')paymentForm(id);
  else if(action==='adjust-commitment')adjustmentForm(id);
  else if(action==='commitment-history'){const c=state.commitments.find(c=>c.id===id);showModal('ประวัติรายการกันงบ',`<h3>${esc(title(c.projectId))}</h3><p>${esc(c.source)} · ${money(c.amount)} บาท</p>${historyHtml(id)}<h3 class="form-section">การจ่ายเงินจริง</h3>${state.payments.filter(p=>p.commitmentId===id).map(p=>`<p>${dateText(p.createdAt)} · ${money(p.amount)} บาท · ${esc(p.reference)}</p>${attachmentLinks(p.evidence)}`).join('')||'<p class="muted">ยังไม่มีการจ่าย</p>'}`)}
  else if(action==='new-summary')summaryForm();
  else if(action==='edit-summary')summaryForm(id);
  else if(action==='view-summary')viewSummary(id);
  else if(action==='pending-grants')showGrantPreview(pendingGrants());
  else if(action==='new-allocation')allocationForm();
  else if(action==='edit-allocation')allocationForm(id);
  else if(action==='report-tab'){reportType=id;renderReports()}
  else if(action==='clear-filters'){reportFilters={};page==='budget'?renderBudget():renderReports()}
  else if(action==='export')exportCsv(id);
  else if(action==='new-user')userForm();
  else if(action==='edit-user')userForm(id);
  else if(action==='new-reference')referenceForm();
  else if(action==='edit-reference')referenceForm(id);
  else if(action==='retry-outbox'){await act('outbox.retry',{id});render();toast('ตรวจคิวแล้ว: ยังไม่เชื่อม Google Sheets จริง')}
  else if(action==='read-notification'){await act('notification.read',{id});render()}
  else if(action==='open-task'){
    const task=state.tasks.find(t=>t.id===id);
    if(!task){toast('ไม่พบงานนี้แล้ว กรุณารีเฟรชข้อมูล');return}
    if(task.type==='summary.submit'){
      const summary=state.summaries.find(s=>s.projectId===task.projectId);
      summaryForm(summary?.id||'',task.projectId);
    }
    else if(task.type==='summary.review')viewSummary(task.entityId);
    else if(task.type==='payment.create')paymentForm(task.entityId);
    else if(task.requestId)viewRequest(task.requestId);
    else if(task.summaryId)viewSummary(task.summaryId);
    else if(task.projectId)viewProject(task.projectId);
    else navigate(task.kind?.includes('summary')?'summaries':task.kind?.includes('request')?'requests':has('planner','plan_head','director')?'review':'projects');
  }
  else if(action==='view-version'){const v=state.versions.find(v=>v.id===id);showModal(`ฉบับอนุมัติ ${v.number}`,`${notice(`ฉบับคงที่ อนุมัติเมื่อ ${dateText(v.approvedAt)}`,true)}${btn('พิมพ์ฉบับอนุมัตินี้','print-version',v.id)}${projectDetails(v.data)}${resourceTable(v.data)}`,true)}
  else if(action==='print-project')printProject(id);
  else if(action==='print-resources')printProject(id,true,control.dataset.brand==='yes');
  else if(action==='print-request'){const r=state.requests.find(row=>row.id===id);showPrint('เอกสารคำขอ',requestPrintHtml(r))}
  else if(action==='print-summary'){const s=state.summaries.find(s=>s.id===id);showPrint('สรุปโครงการพร้อมหน้าปก',`<div class="cover">${printTitle('รายงานสรุปผลการดำเนินโครงการ')}<h1>${esc(title(s.projectId))}</h1><p>${s.data.coverType==='subject'?'แบบกลุ่มสาระ':'แบบงานตามกลุ่มบริหาร'} · ${esc(project(s.projectId).data.group)}</p><p>ผู้รับผิดชอบ ${esc(project(s.projectId).data.responsible)}</p><p>ปีการศึกษา ${esc(project(s.projectId).data.academicYear)}</p></div>${summaryDetails(s)}`)}
  else if(action==='print-plan')showPrint('เล่มแผนปฏิบัติการ',`${printTitle('แผนปฏิบัติการประจำปี')}${filteredProjects().map(p=>`${projectTemplateHtml(approved(p),{references:state.references,statusLabel:'ฉบับอนุมัติ'})}<section class="plan-resource-sheet" style="break-before:page"><h2>รายการทรัพยากร: ${esc(approved(p).title)}</h2>${resourceTable(approved(p),false)}</section>`).join('')}`,true);
  else if(action==='print-now'){$('#print-area').innerHTML=`<div class="print-doc">${$('#print-preview').innerHTML}</div>`;window.print()}
}catch(error){showError(error,control.closest('form'))}});
document.addEventListener('input',event=>{if(event.target.name==='priceSearch')updateMaterialPricePicker(event.target.closest('form'),true);if(event.target.matches('[data-calc]'))recalcResources(event.target.closest('form'));if(event.target.id==='project-search'){const position=event.target.selectionStart;projectFilter=event.target.value;renderProjects();$('#project-search').focus();$('#project-search').setSelectionRange(position,position)}});
document.addEventListener('change',event=>{const target=event.target;
  if(target.name==='grantGroup'||target.name==='grantTerm'){grantFilters[target.name]=target.value;renderGrants();}
  if(target.closest('#grant-review')&&target.name.startsWith('choice'))updatePreviewTotal(target.form);
  if(['priceLookup','priceCategory','priceBrand'].includes(target.name))updateMaterialPricePicker(target.closest('form'),target.name!=='priceLookup');if(target.name==='kind'&&target.closest('#reference-form')){const section=$('[data-reference-price]',target.closest('form'));if(section)section.hidden=target.value!=='price';}if(target.name==='p.strategicProjectId'){const form=target.closest('form');$('[name="p.strategicProjectName"]',form).value='';$('[data-strategic-reference]',form).value='{}'}if(target.matches('[data-select]')){target.checked?selected.add(target.dataset.select):selected.delete(target.dataset.select);$('#selected-count').textContent=selected.size}if(target.matches('[data-select-all]')){$$('[data-select]').forEach(el=>{el.checked=target.checked;target.checked?selected.add(el.dataset.select):selected.delete(el.dataset.select)});$('#selected-count').textContent=selected.size}if(target.closest('#request-form')&&['type','projectId'].includes(target.name))changeRequestSelection(target.closest('form'),target);if(target.closest('#summary-form')&&target.name==='projectId')summaryForm('',target.value);if(target.name?.startsWith('score')){const scores=Array.from({length:8},(_,i)=>$(`[name=score${i}]`,target.closest('form')).value);$('#score-preview').textContent=`${scorePercent({scores})}%`}});
document.addEventListener('submit',async event=>{const form=event.target;event.preventDefault();if(!form.id)return;const submit=$('[type=submit]',form);if(submit?.disabled)return;const values=Object.fromEntries(new FormData(form));const record={...(form.dataset.id?{id:form.dataset.id}:{}),...(form.dataset.version?{version:Number(form.dataset.version)}:{})};if(submit)submit.disabled=true;$('.error',form)?.replaceChildren();try{
  if(form.id==='grant-upload'){
    const rows=[];
    for(const file of form.elements.files.files){
      const records=await readGrantWorkbook(file,grantImportYear);
      if(!records.length)throw Error(file.name+' ไม่พบรายละเอียดของเทอม 2/2569 และ 1/2570');
      rows.push(...records);
    }
    showGrantPreview(rows);return;
  }
  if(form.id==='grant-review'){
    const entries=grantPreview.map(({row,prior,status},i)=>({row,version:prior?.version,decision:values['choice'+i]||status,reason:values.reason,proof:values.proof}));
    const chosen=new Set();
    for(const entry of entries.filter(e=>['adjust','new'].includes(e.decision))){
      const key=grantKey(entry.row);if(chosen.has(key))throw Error('เลือกได้หนึ่งฉบับต่อกิจกรรม '+entry.row.title);chosen.add(key);
    }
    await act('grant.import',{entries});grantPreview=[];modal.close();render();toast('บันทึกรอบนำเข้าแล้ว');return;
  }
  if(form.id==='grant-link'){
    const p=project(values.projectId);if(!p||!values.selection)throw Error('เลือกโครงการและกิจกรรมจัดสรร');
    await act('grant.link',{id:p.id,version:p.version,selection:values.selection});render();return;
  }
  if(form.id==='setup-form'){if(values.password!==values.passwordConfirm)throw new Error('รหัสผ่านทั้งสองช่องไม่ตรงกัน');try{await api('/api/setup',{username:values.username,name:values.name,password:values.password})}catch(error){if(error.status===409){renderLogin(error.message);return}throw error}await completeLogin();return}
  if(form.id==='login-form'){await api('/api/login',{username:values.username,password:values.password});await completeLogin();return}
  if(form.id==='dashboard-filter-form'){dashboardFilters={...Object.fromEntries(Object.entries(values).map(([k,v])=>[k,String(v).trim()]).filter(([,v])=>v)),status:dashboardFilters.status||''};renderDashboard();return}
  if(form.id==='report-filter-form'){reportFilters=Object.fromEntries(Object.entries(values).filter(([,v])=>v));page==='budget'?renderBudget():renderReports();return}
  if(form.id==='project-form'){await act('project.save',{...record,data:collectProject(form)});navigate('projects');toast('บันทึกฉบับร่างลงฐานข้อมูลแล้ว');return}
  if(form.id==='transition-form'){const {kind,decision,status}=form.dataset;const action=decision==='submit'?`${kind}.submit`:kind==='summary'?'summary.review':status==='reviewed'?`${kind}.approve`:`${kind}.review`;await act(action,{...record,decision,reason:values.reason||''})}
  else if(form.id==='batch-form')await act('project.batch',{items:JSON.parse(form.dataset.items),decision:form.dataset.decision});
  else if(form.id==='request-form'){const evidence=await uploadEvidence(form,values.projectId);await act('request.save',{...record,projectId:values.projectId,type:values.type,reason:values.reason,evidence,proposed:['items','quarter','budget'].includes(values.type)?collectProject(form):null,source:values.source||'',period:values.period,amount:satang(values.amount),linkedCommitmentId:values.linkedCommitmentId||null})}
  else if(form.id==='commitment-form')await act('commitment.confirm',{requestId:form.dataset.id,requestVersion:Number(form.dataset.version)});
  else if(form.id==='payment-form'){const evidence=await uploadEvidence(form,form.dataset.project);await act('payment.create',{commitmentId:form.dataset.id,version:Number(form.dataset.version),amount:satang(values.amount),reference:values.reference,evidence,idempotencyKey:form.dataset.key})}
  else if(form.id==='adjustment-form'){const evidence=await uploadEvidence(form,form.dataset.project);await act('commitment.adjust',{...record,amount:satang(values.amount),reason:values.reason,evidence})}
  else if(form.id==='summary-form'){const evidence=await uploadEvidence(form,values.projectId);const data={actualDate:values.actualDate,participants:values.participants===''?'':Number(values.participants),outcome:values.outcome,success:values.success===''?'':Number(values.success),scores:Array.from({length:8},(_,i)=>values[`score${i}`]===''?'':Number(values[`score${i}`])),problems:$$('[data-problem]',form).map(card=>({category:card.dataset.problem,status:$('[name=problemStatus]',card).value,...Object.fromEntries(['cause','solution','result','suggestion'].map(k=>[k,$(`[name=${k}]`,card).value]))})),suggestions:values.suggestions,coverType:values.coverType,evidence};await act('summary.save',{...record,projectId:values.projectId,data})}
  else if(form.id==='allocation-form')await act('allocation.save',{...record,...values,income:satang(values.income),allocated:satang(values.allocated)});
  else if(form.id==='settings-form'){await act('settings.save',{projectDeadline:values.projectDeadline,summaryDeadline:values.summaryDeadline,reminderDays:Number(values.reminderDays)});render();toast('บันทึกกำหนดการแล้ว');return}
  else if(form.id==='user-form'){const roles=$$('[name=roles]:checked',form).map(el=>el.value);await act('user.save',{...record,username:values.username,name:values.name,...(values.password?{password:values.password}:{}),roles,disabled:$('[name=disabled]',form)?.checked||false})}
  else if(form.id==='reference-form'){let data;try{data=JSON.parse(values.data||'{}')}catch{throw new Error('ข้อมูลเพิ่มเติม JSON ไม่ถูกต้อง')}if(!data||Array.isArray(data)||typeof data!=='object')throw new Error('ข้อมูลเพิ่มเติมต้องเป็น JSON object');if(values.kind==='price'){if(values['price.unitPrice']===''||!Number.isFinite(Number(values['price.unitPrice']))||Number(values['price.unitPrice'])<0)throw new Error('กรุณาระบุราคาต่อหน่วยตั้งแต่ 0 บาทขึ้นไป');if(!String(values['price.unit']||'').trim())throw new Error('กรุณาระบุหน่วยของรายการราคา');data={...data,unitPrice:satang(values['price.unitPrice']),...Object.fromEntries(['unit','spec','brand','source','priceDate','category'].map(key=>[key,String(values[`price.${key}`]||'').trim()])),priceVersion:values.edition||data.priceVersion||''}}await act('reference.save',{...record,kind:values.kind,name:values.name,code:values.code,parentId:values.parentId||null,origin:values.origin,edition:values.edition,isDemo:$('[name=isDemo]',form).checked,data})}
  else return;
  selected.clear();modal.close();render();toast('บันทึกข้อมูลสำเร็จ');
}catch(error){showError(error,form)}finally{if(submit)submit.disabled=false}});
window.addEventListener('keydown',event=>{if(event.key==='Escape'){$('.sidebar')?.classList.remove('open');$('.mobile-overlay')?.classList.remove('shown')}});
installReferencePickers(document,()=>state?.schoolReferenceCatalog);
await startApplication();
