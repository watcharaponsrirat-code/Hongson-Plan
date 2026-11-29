export const grantImportYear='2570';
export const fundingLabels=['อุดหนุน','กิจกรรม','ระดม','บำรุง','อื่น ๆ'];
export function fundingIndex(source) {
  const aliases=[['อุดหนุน','เงินอุดหนุน'],['กิจกรรม','เงินกิจกรรม','กิจกรรมพัฒนาผู้เรียน','เงินกิจกรรมพัฒนาผู้เรียน'],['ระดม','ระดมทรัพยากร','เงินระดมทรัพยากร'],['บำรุง','บำรุงการศึกษา','เงินบำรุงการศึกษา'],['อื่น ๆ','อื่นๆ','เงินอื่น ๆ']];
  return aliases.findIndex(names=>names.includes(source));
}
export function grantKey(row){return JSON.stringify([row.fiscalYear,row.group,row.section,row.number]);}
export function grantContent(row){return JSON.stringify([row.title,row.responsible,row.note,row.amounts]);}
export function grantSlot(year,term,source){
  const i=fundingIndex(source);
  return i<0?-1:term==='2/'+(year-1)?i:term==='1/'+year?5+i:-1;
}
export function grantPeriod(year,i){return i<5?'2/'+(year-1):'1/'+year;}
export function grantUsed(state,id,i){
  return state.commitments.filter(c=>c.grantId===id&&c.grantSlot===i).reduce((t,c)=>({paid:t.paid+c.paid,reserved:t.reserved+c.amount-c.paid}),{paid:0,reserved:0});
}
export function sameClassroomBudget(a,b) {
  const clean=s=>s.replace(/[\s().]/g,'');
  return a.fiscalYear===b.fiscalYear && clean(a.title)===clean(b.title) && a.amounts.every((v,i)=>v===b.amounts[i]);
}
export function previewGrants(rows,existing){
  const seen=new Map(existing.map(r=>[grantKey(r),r]));
  const academic=[...existing,...rows].filter(r=>r.group==='กลุ่มบริหารงานวิชาการ');
  const versions=new Map();
  for(const row of rows){
    const key=grantKey(row);
    if(!versions.has(key))versions.set(key,new Set());
    versions.get(key).add(grantContent(row));
  }
  return rows.map(row=>{
    const prior=seen.get(grantKey(row));
    const competing=versions.get(grantKey(row)).size>1;
    const status=competing?'conflict':prior?(grantContent(prior)===grantContent(row)?'duplicate':'conflict'):row.group.startsWith('ห้องเรียน')?'pending':'new';
    if(!prior)seen.set(grantKey(row),row);
    const match=row.group.startsWith('ห้องเรียน')?academic.find(r=>sameClassroomBudget(r,row)):null;
    return {row,prior:prior||(competing?rows.find(r=>grantKey(r)===grantKey(row)&&grantContent(r)!==grantContent(row)):null),status,match};
  });
}
