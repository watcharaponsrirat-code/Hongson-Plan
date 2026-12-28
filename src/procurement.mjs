import { fundingIndex } from '../public/grant-model.js';
import { resourceLineTotal } from '../public/project-template.js';

export const headers=['รหัสกิจกรรม','ปีงบประมาณ','ชื่อโครงการ','ชื่อกิจกรรม','กลุ่มบริหารที่รับผิดชอบ','หน่วยงานรับผิดชอบ','งบประมาณที่ได้รับ (บาท)','ประเภทงบประมาณ','สถานะโครงการ','ผู้รับผิดชอบหลัก','ผู้รับผิดชอบร่วม','ภาคเรียน','เดือนที่จัดซื้อ','เดือนที่จัดกิจกรรม','หลักการและเหตุผล','วัตถุประสงค์'];
const months='มกราคม กุมภาพันธ์ มีนาคม เมษายน พฤษภาคม มิถุนายน กรกฎาคม สิงหาคม กันยายน ตุลาคม พฤศจิกายน ธันวาคม'.split(' ');
function month(value,year){
  const text=String(value||'').trim();
  const numeric=text.match(/^(\d{1,2})\s*\/\s*(25\d\d)$/);
  const n=numeric?Number(numeric[1]):months.findIndex(m=>text.includes(m))+1;
  if(!n||n>12||(!numeric&&months.filter(m=>text.includes(m)).length>1))return '';
  const y=numeric?.[2]||text.match(/25\d\d/)?.[0]||(Number(year)-(n>=10?1:0));
  return y?String(n).padStart(2,'0')+'/'+y:'';
}
function funding(value,other){
  const name=['อุดหนุน','กิจกรรมพัฒนาผู้เรียน','ระดมทรัพยากร','บำรุงการศึกษา'][fundingIndex(value)];
  if(name)return name;
  const detail=fundingIndex(value)===4?other:value;
  return detail?'อื่น ๆ ('+detail+')':'';
}
function record(id,d,status,budget,type,lines=[]){
  const [lead='',...team]=String(d.responsible||'').split(/[,;\n]+|\s+(?:และ\s*)?(?=นางสาว|นาง|นาย)/).map(x=>x.trim()).filter(Boolean);
  const code=d.strategicProjectReference?.code||d.strategicProjectId?.match(/^strategicProject:(.+)$/)?.[1];
  const project=d.strategicProjectName||'';
  const values=[id,Number(d.fiscalYear)||'',code&&project&&!project.includes(code)?code+' '+project:project,d.title,d.administrationGroup,d.group,budget,type,status,lead,team.join('; '),
    d.term&&d.academicYear?d.term+'/'+d.academicYear:'',month(d.procurementMonth,d.fiscalYear),month(d.activityMonth,d.fiscalYear),d.rationale,d.objectives].map(x=>x??'');
  const missing=[0,1,2,3,4,6,7,8].filter(i=>!String(values[i]).trim()).map(i=>headers[i]);
  return {values,lines,missing};
}
export function liveRecords(state){
  const versions=new Map(state.versions.map(v=>[v.id,v]));
  return state.projects.map(p=>{
    const snapshot=versions.get(p.approvedVersionId);
    const approved=snapshot&&snapshot.projectId===p.id;
    const d=approved?snapshot.data:p.data;
    const cancelled=p.status==='cancelled'||state.requests.some(r=>r.projectId===p.id&&r.type==='unable'&&r.status==='approved');
    const sources=new Set(),lines=[];
    let total=0;
    for(const r of d.resources||[]){
      const price=resourceLineTotal(r);
      total+=price;
      const source=funding(r.source,d.budgetOther);
      sources.add(source);
      lines.push([p.id,lines.length+1,r.name,price/100,source]);
    }
    const type=sources.size===1?[...sources][0]:'';
    return record(p.id,d,cancelled?'ยกเลิก':approved?'อนุมัติ':'รออนุมัติ',total/100,type,lines);
  });
}

// Archive text cannot establish approval. Never infer a checked box from a list of options.
export function archiveRecord(file,rows){
  const paragraphs=rows.map(([,text])=>text.trim()).join('\n')
    .replace(/^ชื่อกิจกรรม/,'1. ชื่อกิจกรรม').replace(/\nชื่อผู้รับผิดชอบกิจกรรม/,'\n2. ชื่อผู้รับผิดชอบกิจกรรม')
    .replace(/([^\n])4\.\s*สนองกลยุทธ์/g,'$1\n4. สนองกลยุทธ์')
    .replaceAll('','้').replaceAll('','่').replaceAll('','์');
  const section=(n,end=n+1)=>{
    const re=new RegExp('(?:^|\\n)\\s*'+n+'[.)](?!\\d)([\\s\\S]*?)(?=\\n\\s*'+end+'[.)](?!\\d))');
    return paragraphs.match(re)?.[1].trim()||'';
  };
  const title=section(1).replace(/^ชื่อกิจกรรม\s*[:：]?\s*/,'').split('ภาคเรียน')[0].trim();
  if(!title||!section(1).includes('กิจกรรม')||title.length>600)return;
  const owner=section(2).replace(/^ชื่อผู้รับผิดชอบกิจกรรม\s*[:：]?\s*/,'');
  const group=owner.match(/กลุ่มบริหาร(?:งาน)?\s*(วิชาการ|งบประมาณ|บุคคล|ทั่วไป|กิจการนักเรียน|อำนวยการ)/)?.[1];
  const period=(section(1)+' '+section(16)).match(/ภาคเรียนที่\s*([12])\s*\/\s*(25\d\d)/);
  const timing=section(16).split('\n');
  const money=section(17).match(/งบประมาณ[^\d]*?([\d,]+(?:\.\d{1,2})?)\.*\s*บาท/);
  const checked=[...section(17).matchAll(/[☑✓✔þ]\s*(อุดหนุน|กิจกรรมพัฒนาผู้เรียน|บำรุงการศึกษา|ระดมทรัพยากร)/g)];
  const projectText=section(3).replace(/^ชื่อโครงการ\s*[:：]?\s*/,'').replace(/^(?:ที่\s*)?โครงการที่\s*/,'').split(/\n(?:ข้อที่|กลยุทธ์ที่|[45]\.\s)/)[0].trim();
  const d={title,fiscalYear:file.year,term:period?.[1],academicYear:period?.[2],
    group:file.group.replace(/^\d+\.\s*/,''),administrationGroup:group?'กลุ่มบริหารงาน'+group:'',
    responsible:owner.split(/กลุ่มบริหาร|กลุ่มสาระ/)[0].trim(),strategicProjectName:projectText.length<=250?projectText:'',
    procurementMonth:timing.find(t=>t.includes('จัดซื้อ')),activityMonth:timing.find(t=>t.includes('จัดกิจกรรม')),
    rationale:section(12).replace(/^หลักการและเหตุผล\s*/,''),objectives:section(13).replace(/^วัตถุประสงค์\s*/,'')};
  const row=record('ARC-'+file.id,d,file.evidence?.approved?'อนุมัติ':'',money?Number(money[1].replaceAll(',','')):'',checked.length===1?checked[0][1]:'');
  row.origin=file.name;
  return row;
}
