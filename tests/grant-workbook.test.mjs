import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync,readdirSync,statSync} from 'node:fs';
import {join,basename} from 'node:path';
import {readGrantWorkbook} from '../public/allotment-workbook.js';
import {previewGrants} from '../public/grant-model.js';
import {mutate} from '../src/domain.mjs';

test('competing editions require a decision even when neither was previously imported',()=>{
  const a={fiscalYear:'2570',group:'งาน',section:'ประเภทเงินอุดหนุน',number:'1',title:'กิจกรรม',amounts:[10000,...Array(9).fill(0)]};
  const b={...a,amounts:[20000,...Array(9).fill(0)]};
  const preview=previewGrants([a,b],[]);
  assert.deepEqual(preview.map(e=>e.status),['conflict','conflict']);
  assert.deepEqual(preview.map(e=>e.prior.amounts[0]),[20000,10000]);
});
const files=existsSync('references')?readdirSync('references',{recursive:true}).filter(f=>f.includes('ส่งให้กลุ่มบริหาร และ กลุ่มสาระ 16 กรกฎาคม 2569')&&statSync(join('references',f)).isFile()):[];
test('July workbooks reconcile by detail, excluding previous-year blocks and six unconfirmed classrooms',{skip:files.length===0?'Private school workbooks are absent':false},async()=>{
  const rows=[];
  for(const f of files){
    const file=new File([readFileSync(join('references',f))],basename(f));
    rows.push(...await readGrantWorkbook(file,2570));
  }
  const entries=previewGrants(rows,[]);
  const totals=group=>Array.from({length:10},(_,i)=>entries.filter(e=>e.status===group).reduce((sum,e)=>sum+e.row.amounts[i],0)/100);
  assert.equal(entries.filter(e=>e.status==='new').length,53);
  assert.equal(entries.filter(e=>e.status==='pending').length,6);
  assert.deepEqual(totals('new'),[2747420,1085750,640000,2081300,0,2747420,1085750,640000,2134600,0]);
  assert.deepEqual(totals('pending'),[0,0,0,1122000,0,0,0,0,1356000,0]);
  const state={}, actor={id:'planner',roles:['planner']};
  for(let i=0;i<2;i++){
    const entries=previewGrants(rows,state.grants||[]).map(({row,status})=>({row,decision:status}));
    mutate(state,actor,{action:'grant.import',entries});
  }
  assert.equal(state.grants.length,53);assert.equal(state.projects.length,0);
  assert.equal(state.grantImports[1].entries.filter(r=>r.decision==='duplicate').length,53);
  assert.equal(state.grantImports[1].entries.filter(r=>r.decision==='pending').length,6);
});

