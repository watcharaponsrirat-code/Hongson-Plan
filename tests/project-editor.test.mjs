import { fundingIndex } from '../public/grant-model.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as template from '../public/project-template.js';
import * as referencePicker from '../public/reference-picker.js';
import { validateProject } from '../src/domain.mjs';

// Exercise the real editor functions without a browser. This deliberately does
// not claim to check layout or native browser validation.
const source = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
function editor(stateOverride = {}) {
  const listeners = {};
  const modal = {style:{},open:false,showModal(){this.open=true;}};
  const context = vm.createContext({
    ...template, ...referencePicker, fundingIndex, structuredClone, setTimeout, clearTimeout,
    testState: {references:[],projects:[],requests:[],versions:[],commitments:[],attachments:[],audit:[],...stateOverride},
    document: {
      createElement: () => ({}), head: { append() {} }, querySelector: selector => selector==='#modal'?modal:{},
      addEventListener: (name, listener) => { const previous = listeners[name]; listeners[name] = event => { previous?.(event); listener(event); }; },
    },
    window: { addEventListener() {} },
  });
  const code = source.slice(source.indexOf('\n') + 1, source.lastIndexOf('await startApplication();'));
  vm.runInContext(code + `\nboot={user:{id:'teacher',name:'ครูทดสอบ',roles:['teacher']}};state=testState;globalThis.editor={groupMatches,projectFields,collectProject,recalcResources,compareProject,requestForm,requestPrintHtml,materialPrices,resourceFromPrice,resourceCard,resourceTable,resourcesEditor,updateMaterialPricePicker};`, context);
  return { ...context.editor, listeners, modal };
}
const value = value => ({ value: String(value ?? '') });
const node = (one = {}, many = {}) => ({ querySelector: selector => one[selector] ?? null, querySelectorAll: selector => many[selector] ?? [] });
const plain = value => JSON.parse(JSON.stringify(value));

test('editor renders every SOPAA activity, including repeated and unassigned stages, and empty drafts', () => {
  const { projectFields } = editor();
  const data = {
    implementationSteps: [
      { stage: 'S', activity: 'สำรวจรอบแรก', period: 'พ.ย.', responsible: 'ครู ก' },
      { stage: 'S', activity: 'สำรวจรอบสอง', period: 'ธ.ค.', responsible: 'ครู ข' },
      { stage: '', activity: 'ยังไม่เลือกขั้นตอน', period: '', responsible: '' },
    ],
    evaluationRows: [{ indicator: 'ตัวชี้วัดหนึ่ง', method: 'ตรวจ', tool: 'แบบตรวจ' }, { indicator: 'ตัวชี้วัดสอง', method: 'สำรวจ', tool: 'แบบสำรวจ' }],
  };
  const html = projectFields(data);
  for (const row of data.implementationSteps) assert.ok(html.includes(row.activity));
  assert.equal((html.match(/data-implementation-row/g) || []).length, 7);
  assert.equal((html.match(/data-evaluation-row(?:\s|>)/g) || []).length, 2);
  assert.match(html, /name="step.stage"/);
  assert.match(html, /data-action="add-step"/);
  const blank = projectFields();
  assert.match(blank, /name="p.formTemplate" value="school-project-2569-v1"/);
  assert.doesNotMatch(blank, /required|1,781|126 คน/);
  assert.match(projectFields({ steps: 'วิธีเดิม', evaluation: 'ประเมินเดิม' }), /name="p.formTemplate" value=""/);
});

test('editor collector preserves typed structured data and satang across domain normalization', () => {
  const { collectProject } = editor();
  const steps = ['S', 'S', 'A1'].map((stage, index) => node({
    '[name="step.stage"]': value(stage), '[name="step.activity"]': value(`กิจกรรม ${index}`),
    '[name="step.period"]': value('พฤศจิกายน'), '[name="step.responsible"]': value('ครูทดสอบ'),
  }));
  const evaluation = node({ '[name="evaluation.indicator"]': value('ร้อยละ 80'), '[name="evaluation.method"]': value('ประเมิน'), '[name="evaluation.tool"]': value('แบบประเมิน') });
  const month = node({ '[name=month]': value('2026-11'), '[name=amount]': value('1.01') });
  const resourceValues = { name: 'กระดาษ', quantity: '1.005', unitPrice: '1.00', unit: 'ชุด', source: 'อุดหนุน', brand: 'เก็บยี่ห้อ', spec: 'รายละเอียด' };
  const resource = { ...node({}, {
    '[name^="r."]': Object.entries(resourceValues).map(([name, val]) => ({ name: `r.${name}`, ...value(val) })), '.spending-row': [month],
  }), dataset: { resourceId: 'r-1' } };
  const form = node({ '[data-strategic-reference]': value('{"code":"S1","origin":"ต้นฉบับ","edition":"2569"}') }, {
    '[name^="p."]': Object.entries({ title: ' แบบทดสอบ ', formTemplate: template.PROJECT_TEMPLATE_ID, standards: 'มาตรฐานหนึ่ง\nมาตรฐานสอง', steps: 'ข้อความเดิม', evaluation: 'ประเมินเดิม' }).map(([name, val]) => ({ name: `p.${name}`, ...value(val) })),
    '[data-implementation-row]': steps, '[data-evaluation-row]': [evaluation],
    '[name="budgetType"]:checked': [value('อุดหนุน')], '[name^="signature."]': [{ name: 'signature.proposerPosition', ...value('หัวหน้างาน') }], '[data-resource]': [resource],
  });
  const collected = plain(collectProject(form));
  const saved = validateProject(collected);
  assert.equal(saved.title, 'แบบทดสอบ');
  assert.deepEqual(saved.implementationSteps.map(row => row.stage), ['S', 'S', 'A1']);
  assert.equal(saved.evaluationRows[0].tool, 'แบบประเมิน');
  assert.equal(saved.signatories.proposerPosition, 'หัวหน้างาน');
  assert.equal(saved.strategicProjectReference.origin, 'ต้นฉบับ');
  assert.deepEqual(saved.standards, ['มาตรฐานหนึ่ง', 'มาตรฐานสอง']);
  assert.equal(saved.resources[0].total, 101);
  assert.equal(saved.resources[0].spending[0].amount, 101);
  assert.equal(saved.resources[0].brand, 'เก็บยี่ห้อ');
  assert.equal(saved.steps, 'ข้อความเดิม');
});

test('live totals show invalid inputs and recover without uncaught errors or stale totals', () => {
  const { recalcResources } = editor();
  const quantity = value('1.005'), price = value('1'), total = {}, check = {}, grand = {};
  const card = node({ '[name="r.quantity"]': quantity, '[name="r.unitPrice"]': price, '[data-resource-total]': total, '[data-spend-check]': check }, { '[name=amount]': [value('1.01')] });
  const form = node({}, { '[data-resource]': [card], '[data-grand-total]': [grand] });
  recalcResources(form);
  assert.equal(total.textContent, '1.01');
  assert.equal(grand.textContent, '1.01');
  quantity.value = '-1';
  assert.doesNotThrow(() => recalcResources(form));
  assert.equal(grand.textContent, 'ยังคำนวณไม่ได้');
  quantity.value = '1.005';
  recalcResources(form);
  assert.equal(grand.textContent, '1.01');
  assert.match(check.textContent, /ตรงกับยอดรายการ/);
});

test('unchanged legacy proposals do not show blank new fields as changes', () => {
  const { compareProject } = editor();
  const before = { title: 'โครงการเดิม', resources: [] };
  const after = { ...before, implementationSteps: [], evaluationRows: [], signatories: { proposer: '', director: '' }, administrationGroup: '', strategicProjectReference: {}, formTemplate: '' };
  const html = compareProject(before, after);
  assert.doesNotMatch(html, /SOPAA|signatories|administrationGroup|formTemplate|\[object Object\]/);
  assert.match(html, /งบประมาณรวม/);
});

test('request editor immediately displays all six types without projects and offers draft save',()=>{
  const {requestForm,modal,requestPrintHtml}=editor();requestForm();
  for(const type of ['unable','items','spend','quarter','purchase','budget'])assert.match(modal.innerHTML,new RegExp(`value="${type}"`));
  assert.match(modal.innerHTML,/ยังไม่เชื่อมโครงการ/);assert.match(modal.innerHTML,/บันทึกฉบับร่าง/);assert.doesNotMatch(modal.innerHTML,/ยังไม่มีกิจกรรมที่อนุมัติ/);
  assert.doesNotMatch(modal.innerHTML,/name="projectId"[^>]*required/);
  const print=requestPrintHtml({type:'spend',status:'draft',projectId:null,reason:'ข้อความร่าง',amount:0,source:'',original:null});
  assert.match(print,/ยังไม่เชื่อมโครงการ/);assert.match(print,/ข้อความร่าง/);assert.doesNotMatch(print,/undefined/);
});

test('request editor lists own projects in every state and autofills unapproved source data',()=>{
  const projects=['draft','submitted','reviewed','approved','returned'].map(status=>({id:status,status,ownerId:'teacher',approvedVersionId:null,data:{title:`กิจกรรม ${status}`,responsible:'ผู้รับผิดชอบต้นทาง',fiscalYear:'2570',quarter:'ไตรมาสต้นทาง',resources:[{quantity:1,unitPrice:12300,source:'แหล่งเงินต้นทาง'}]}}));
  projects.push({id:'foreign',status:'approved',ownerId:'other',data:{title:'ของครูคนอื่น'}});
  const {requestForm,modal}=editor({projects});requestForm('','reviewed','quarter');
  for(const status of ['draft','submitted','reviewed','approved','returned'])assert.match(modal.innerHTML,new RegExp(`value="${status}"`));
  for(const text of ['ฉบับร่าง','รอตรวจ','รอ ผอ.อนุมัติ','อนุมัติแล้ว','ส่งคืนแก้ไข','ผู้รับผิดชอบต้นทาง','ไตรมาสต้นทาง','123.00'])assert.ok(modal.innerHTML.includes(text),text);
  assert.doesNotMatch(modal.innerHTML,/ของครูคนอื่น/);
  requestForm('','draft','spend');assert.match(modal.innerHTML,/แหล่งเงินต้นทาง/);
});

const priceRows = [
  {id:'paper',kind:'price',name:'กระดาษ A4',origin:'บัญชีวัสดุ',edition:'2569-v1',data:{unitPrice:12550,unit:'รีม',category:'เครื่องเขียน',brand:'ตราต้นทาง',spec:'80 แกรม',sourceRow:12,sourceSheet:'กระดาษ',sourceHash:'source-hash'}},
  {id:'ink',kind:'price',name:'หมึกแท้ Canon',origin:'บัญชีวัสดุ',edition:'2569-v1',data:{unitPrice:31000,unit:'ขวด',category:'หมึกพิมพ์'}},
  {id:'unknown',kind:'price',name:'ช่วงราคาที่ต้องตรวจ',data:{unitPrice:'100–200',category:'เครื่องเขียน'}},
];

test('material search filters usable prices across words and categories without changing source rows',()=>{
  const before=structuredClone(priceRows);
  const {materialPrices}=editor({references:priceRows});
  assert.deepEqual(plain(materialPrices('a4 80','เครื่องเขียน')).map(row=>row.id),['paper']);
  assert.deepEqual(plain(materialPrices('CANON')).map(row=>row.id),['ink']);
  assert.equal(materialPrices('Canon','เครื่องเขียน').length,0);
  assert.equal(materialPrices().length,2);
  assert.deepEqual(priceRows,before);
});

test('material picker clears a filtered-out choice and disables adding a stale price',()=>{
  const {updateMaterialPricePicker,listeners}=editor({references:priceRows});
  const lookup=value('paper'),search=value('A4'),category=value(''),count={},details={},button={};
  const picker=node({'[name=priceLookup]':lookup,'[name=priceSearch]':search,'[name=priceCategory]':category,'[data-price-count]':count,'[data-price-details]':details,'[data-action=add-price]':button});
  const form=node({'[data-price-picker]':picker});
  updateMaterialPricePicker(form,true);
  assert.equal(lookup.value,'paper');assert.equal(button.disabled,false);
  assert.match(details.innerHTML,/125\.50/);assert.match(details.innerHTML,/2569-v1/);
  Object.assign(search,{name:'priceSearch',closest:()=>form,matches:()=>false});
  search.value='not present';listeners.input({target:search});
  assert.equal(lookup.value,'');assert.equal(button.disabled,true);
  assert.match(count.textContent,/0/);assert.doesNotMatch(details.innerHTML,/125\.50/);
  search.value='';category.value='หมึกพิมพ์';updateMaterialPricePicker(form,true);
  assert.match(lookup.innerHTML,/หมึกแท้ Canon/);assert.doesNotMatch(lookup.innerHTML,/กระดาษ A4/);
});

test('brand picker filters the real catalog and only procurement prints the separate brand',()=>{
  const references=JSON.parse(readFileSync(new URL('../public/material-catalog.json',import.meta.url),'utf8')).items;
  const ui=editor({references});
  const rows=ui.materialPrices('กบเหลาดินสอ','เครื่องเขียน','Masterart');
  assert.ok(rows.length);
  assert.equal(ui.materialPrices('กบเหลาดินสอ','เครื่องเขียน','Canon').length,0);
  const item=ui.resourceFromPrice(rows[0]);
  assert.equal(item.name,'กบเหลาดินสอ');
  assert.equal(item.brand,'Masterart');
  const html=ui.resourcesEditor([item]);
  assert.match(html,/name="priceBrand"/);
  assert.match(html,/กบเหลาดินสอ · ยี่ห้อ Masterart/);
  assert.match(html,/name="r.brand"[^>]*value="Masterart"/);
  assert.doesNotMatch(ui.resourceTable({resources:[item]},false),/Masterart/);
  assert.match(ui.resourceTable({resources:[item]},true),/<td>Masterart<\/td>/);
});

test('selected material carries exact satang and source snapshot; reopening shows its saved provenance',()=>{
  const {resourceFromPrice,resourceCard}=editor({references:priceRows});
  const resource=plain(resourceFromPrice(priceRows[0]));
  assert.equal(resource.quantity,1);assert.equal(resource.unitPrice,12550);
  assert.equal(resource.brand,'ตราต้นทาง');assert.equal(resource.source,'');
  assert.equal(resource.priceReference.sourceRow,12);assert.equal(resource.priceReference.sourceHash,'source-hash');
  resource.priceReference.origin='<img src=x onerror=alert(1)>';
  const html=resourceCard({...resource,unitPrice:13000});
  assert.match(html,/value="130"/);assert.match(html,/ราคาอ้างอิงที่บันทึกไว้: 125\.50/);
  assert.match(html,/2569-v1/);assert.doesNotMatch(html,/<img/);
  assert.match(html,/&lt;img/);
});

test('drafts can be incomplete but submission needs three nonblank rationale paragraphs',()=>{
  const draft=validateProject({rationaleFormat:3,rationale:'ที่มา\n\nปัญหา'});
  assert.throws(()=>validateProject(draft,true),/3 ย่อหน้า/);
  assert.throws(()=>validateProject({...draft,rationale:'ที่มา\nปัญหา\nแนวทาง\nอื่น ๆ'},true),/3 ย่อหน้า/);
});

test('writing a project shows only resource amounts while change requests retain monthly controls',()=>{
  const {resourcesEditor}=editor();
  const items=[{name:'กระดาษ',quantity:2,unit:'ห่อ',unitPrice:1200,source:'อุดหนุน'}];
  const html=resourcesEditor(items,true);
  assert.match(html,/รายการทรัพยากร/);
  assert.match(html,/24.00/);
  assert.doesNotMatch(html,/เดือนใช้เงิน|data-spending|add-month|data-spend-check|name="r.priceDate"/);
  assert.match(resourcesEditor(items),/data-spending/);
});

test('writing uses one source for manual and catalog resources and keeps existing mixed drafts intact',()=>{
  const {projectFields,resourcesEditor,collectProject}=editor();
  const items=['อุดหนุน','ระดม'].map((source,i)=>({source,id:'item'+i,name:'รายการ',unit:'ชุด',unitPrice:100,quantity:1}));
  const html=projectFields({resources:items},'p',true)+resourcesEditor(items,true);
  assert.equal(html.match(/name="projectFunding"/g).length,1);
  assert.doesNotMatch(html,/name="r.source"/);
  assert.match(html,/คงแหล่งเงินเดิมตามรายการ/);
  assert.match(resourcesEditor(items),/name="r.source"/);
  const select=value('');
  const funding=node({select});funding.dataset={mixed:'true',projectFunding:JSON.stringify(['อุดหนุน','ระดมทรัพยากร'])};
  const cards=items.map(r=>Object.assign(node({},{'[name^="r."]':['name','unit','quantity','unitPrice'].map(k=>({name:'r.'+k,value:k==='unitPrice'?'1':String(r[k])}))}),{dataset:{resourceId:r.id,projectResource:JSON.stringify({source:r.source,total:100,spending:[]})}}));
  const form=node({'[data-project-funding]':funding},{'[data-resource]':cards});
  assert.deepEqual(plain(collectProject(form).resources.map(r=>r.source)),['อุดหนุน','ระดม']);
  select.value='กิจกรรมพัฒนาผู้เรียน';
  const data=plain(collectProject(form));
  assert.deepEqual(data.budgetTypes,[select.value]);
  assert.deepEqual(data.resources.map(r=>r.source),[select.value,select.value]);
});

test('both resource printouts show project funding once, including custom and legacy sources',()=>{
  const {resourceTable}=editor();
  const item={name:'กระดาษ',unit:'ห่อ',quantity:1,unitPrice:500,source:'อุดหนุน',brand:'BrandX'};
  for(const brand of [true,false]){
    const html=resourceTable({resources:[item,item],budgetTypes:['อุดหนุน']},brand,true);
    assert.equal(html.match(/อุดหนุน/g).length,1);
    assert.match(html,/ประเภทงบประมาณ · อุดหนุน/);
    assert.equal(html.includes('BrandX'),brand);
    assert.doesNotMatch(html,/เดือนใช้เงิน/);
    assert.match(resourceTable({budgetTypes:['อื่นๆ'],budgetOther:'ทุน <ก>'},brand,true),/อื่นๆ \(ทุน &lt;ก&gt;\)/);
    assert.match(resourceTable({resources:[item,{...item,source:'ระดม'}]},brand,true),/อุดหนุน · ระดมทรัพยากร/);
    assert.match(resourceTable({},brand,true),/ยังไม่ระบุ/);
  }
});

test('project writing offers two fiscal half-years and recognizes earlier quarter choices',()=>{
  const {projectFields}=editor();
  for(const [old,expected] of [['1','1-2'],['2','1-2'],['3','3-4'],['4','3-4'],['1-2','1-2'],['3-4','3-4']]){
    const html=projectFields({quarter:old},'p',true);
    const field=html.match(/<select name="p\.quarter"[^>]*>([\s\S]*?)<\/select>/)[1];
    assert.equal(field.match(/<option /g).length,3);
    assert.ok(field.includes('value="'+expected+'" selected'));
    assert.match(field,/ตุลาคม–มีนาคม/);
    assert.match(field,/เมษายน–กันยายน/);
  }
});

test('group search matches the first Thai consonant, saved names and school work units',()=>{
  const {groupMatches}=editor({references:[{kind:'group',name:'งานแผนงานและงบประมาณ'}],projects:[{data:{group:'งานทดสอบเพิ่มเติม'}}]});
  assert.equal(groupMatches('ค')[0],'กลุ่มสาระการเรียนรู้คณิตศาสตร์');
  assert.ok(groupMatches('พ').slice(0,5).includes('งานพัสดุและสินทรัพย์'));
  assert.equal(groupMatches('ผ')[0],'งานแผนงานและงบประมาณ');
  assert.equal(groupMatches('ทดสอบ')[0],'งานทดสอบเพิ่มเติม');
  assert.equal(groupMatches('แผนงาน').filter(name=>name==='งานแผนงานและงบประมาณ').length,1);
  assert.equal(groupMatches('  ').length,0);
});

test('administration choices cover all school groups in the grant register and keep existing entries',()=>{
  const grants=JSON.parse(readFileSync(new URL('../public/grants-2570.pages.json',import.meta.url),'utf8'));
  const groups=[...new Set(grants.map(g=>g.group).filter(g=>g.startsWith('กลุ่มบริหารงาน')))];
  assert.equal(groups.length,6);
  const {projectFields,groupMatches}=editor();
  const html=projectFields({administrationGroup:'กลุ่มเดิม'},'p',true);
  const select=html.match(/<select name="p\.administrationGroup"[^>]*>([\s\S]*?)<\/select>/)[1];
  for(const name of groups){
    assert.equal(select.split('value="'+name+'"').length,2);
    assert.ok(groupMatches(name).includes(name));
  }
  assert.match(select,/value="กลุ่มเดิม" selected/);
});
