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

export function archiveFunding(text){
  // Some templates number the budget section 16 instead of 17.
  const part=text.split('ประเภทงบประมาณ')[1]?.split(/\n\s*\d+[.)]\s*การประเมิน/)[0].slice(0,450)??text;
  const marks=[...part.matchAll(/(?:[☑✓✔þ🗹\uF052\uF0FE]|(?<![A-Za-z])R)\s*(?:เงิน\s*)?(อุดหนุน|กิจกรรมพัฒนาผู้เรียน|กิจกรรมฯ|บำรุงการศึกษา|ระดมทรัพยากร|ระดม\s*ฯ|อื่น\s*ๆ|บริจาค)/gu)];
  if(marks.length!==1)return '';
  const [mark]=marks;
  if(mark[1]==='กิจกรรมฯ')return 'กิจกรรมพัฒนาผู้เรียน';
  if(mark[1].startsWith('ระดม'))return 'ระดมทรัพยากร';
  if(!mark[1].startsWith('อื่น'))return mark[1];
  const detail=part.slice(mark.index+mark[0].length).match(/^\s*(?:ระบุ\s*)?\(([^)]*)\)/)?.[1]
    .replace(/^\s*(?:ระบุ)?[.\s…:]*/,'').replace(/\s+/g,' ').trim().replace(/\.{2,}$/,'');
  return detail?.replace(/โรงอาหาร\.$/,'โรงอาหาร')||'อื่น ๆ';
}

// Preserve conflicting or malformed periods for review rather than inventing a year.
function archiveMonth(value,year){
  if(!value)return '';
  const short=['ม.ค','ก.พ','มี.ค','เม.ย','พ.ค','มิ.ย','ก.ค','ส.ค','ก.ย','ต.ค','พ.ย','ธ.ค'];
  const clean=value.replace(/กุภาพันธ์/g,'กุมภาพันธ์').replace(/เมายน/g,'เมษายน').replace(/(?:ม\.ค|ก\.พ|มี\.ค|เม\.ย|พ\.ค|มิ\.ย|ก\.ค|ส\.ค|ก\.ย|ต\.ค|พ\.ย|ธ\.ค)\.?/g,t=>months[short.indexOf(t.replace(/\.$/,''))]);
  const raw=clean.replace(/^[\s.…:]+|[\s.…]+$/g,'').trim();
  if(!raw||/^[-–—]+$/.test(raw))return '';
  if(/\d{5,}/.test(raw))return raw;
  const words=[...raw.matchAll(new RegExp(months.join('|'),'g'))];
  if(!words.length)return /^ตลอด|^\d{1,2}\s*\//.test(raw)?raw:'';
  if(words.length>1){
    const explicit=words.map((m,i)=>{
      const part=raw.slice(m.index,words[i+1]?.index);
      const y=part.match(/(?:^|\D)(?:25)?([6-8]\d)(?!\d)/)?.[1];
      return y?Number('25'+y):null;
    });
    const numbers=words.map(m=>months.indexOf(m[0])+1);
    const dates=words.map((m,i)=>{
      const inferred=i===0&&explicit[1]?explicit[1]-Number(numbers[0]>numbers[1]):null;
      return explicit[i]||inferred?String(numbers[i]).padStart(2,'0')+'/'+(explicit[i]||inferred):month(m[0],year);
    });
    if(explicit[0]&&explicit[1]&&explicit[0]*12+numbers[0]>explicit[1]*12+numbers[1])return raw;
    return dates.join(/และ|,/.test(raw)?', ':' – ');
  }
  return month(raw,year)||raw;
}

export function archiveRecord(file,rows){
  const paragraphs=rows.map(([,text])=>text.trim()).join('\n')
    .replace(/^ส1\./,'1.').replace(/([^\n])([23]\s*[.)]\s*(?:(?:ชื่อ)?ผู้รับผิดชอบกิจกรรม|ชื่อโครงการ))/g,'$1\n$2')
    .replace(/\s*([34]\s*[.)]\s*(?:ชื่อโครงการ|สนองกลยุทธ์))/g,'\n$1')
    .replace(/^[ \t]*([1-4])\s+\./gm,'$1.')
    .replaceAll('','้').replaceAll('','ั').replaceAll('','็')
    .replace(/^ชื่อกิจกรรม/,'1. ชื่อกิจกรรม').replace(/\nชื่อผู้รับผิดชอบกิจกรรม/,'\n2. ชื่อผู้รับผิดชอบกิจกรรม')
    .replace(/([^\n])4\.\s*สนองกลยุทธ์/g,'$1\n4. สนองกลยุทธ์')
    .replaceAll('','้').replaceAll('','่').replaceAll('','์');
  const section=(n,end=n+1)=>{
    const re=new RegExp('(?:^|\\n)\\s*'+n+'[.)](?!\\d)([\\s\\S]*?)(?=\\n\\s*'+end+'[.)](?!\\d))');
    return paragraphs.match(re)?.[1].trim()||'';
  };
  const title=section(1).replace(/^ชื่อ(?:กิจกรรม|โครงการ)\s*[:：]?\s*/,'').split('ภาคเรียน')[0].trim();
  if(!title||!/^ชื่อ(?:กิจกรรม|โครงการ)/.test(section(1)))return;
  const intro=paragraphs.split(/4[.)]\s*(?:สนอง)?กลยุทธ์/)[0];
  const owner=(intro.match(/2[.)]\s*(?:ชื่อ)?ผู้รับผิดชอบกิจกรรม\s*[:：]?\s*([\s\S]*?)(?=3[.)]\s*ชื่อโครงการ|\nโครงการที่|$)/)?.[1]||section(2)).trim();
  const group=intro.match(/(?:กลุ่ม|ฝ่าย)บริหาร\s*(?:งาน\s*){0,2}(วิชาการ|งบประมาณ|บุคคล|ทั่วไป|กิจการนักเรียน|อำนวยการ)/)?.[1];
  const period=(intro+' '+section(16)).match(/ภาคเรียนที่\s*([12])\s*\/\s*(25\d\d)/);
  const beforeBudget=paragraphs.split('ประเภทงบประมาณ')[0];
  const timing=beforeBudget.split(/1[56]\s*[.)]\s*ระยะเวลา/).at(-1).split(/1[67]\s*[.)]\s*งบประมาณ/)[0];
  const budgetPart=beforeBudget.split(/1[67]\s*[.)]\s*งบประมาณ/).at(-1);
  const money=budgetPart!==beforeBudget?budgetPart.match(/^[\s.…:]*?(?:รวม\s*)?([\d,]+(?:\.\d{1,2})?)(?=[\s.…]*(?:บาท|$))/):null;
  const type=archiveFunding(paragraphs.includes('ประเภทงบประมาณ')?paragraphs:section(17));
  const projectText=(intro.match(/3[.)]\s*ชื่อโครงการ(?:ที่)?\s*[:：]?\s*([\s\S]+)/)?.[1]||section(3).replace(/^ชื่อโครงการ(?:ที่)?\s*[:：]?\s*/,''))
    .replace(/^โครงการที่\s*/,'').trim();
  const rationale=paragraphs.match(/หลักการและเหตุผล\s*([\s\S]*?)(?=1[23]\s*[.)]\s*วัตถุประสงค์)/)?.[1].trim()||section(12).replace(/^หลักการและเหตุผล\s*/,'');
  const objectives=(paragraphs.match(/1[23]\s*[.)]\s*วัตถุประสงค์\s*([\s\S]*?)(?=1[34]\s*[.)](?:1[.)]?)?\s*(?:เป้าหมาย|วิธีดำเนินการ))/)?.[1]||section(13).replace(/^วัตถุประสงค์\s*/,''))
    .trim().replace(/\s+(?=1[23]\.\d+\.?\s*เพื่อ)/g,'\n');
  const d={title,fiscalYear:file.year,term:period?.[1],academicYear:period?.[2],
    group:owner.match(/\n(งาน\s+[^\n]+?)\s+(?:กลุ่ม|ฝ่าย)บริหาร/)?.[1]||file.group.replace(/^\d+\.\s*/,''),administrationGroup:group?'กลุ่มบริหารงาน'+group:'',
    responsible:owner.split(/(?:กลุ่ม|ฝ่าย)บริหาร|กลุ่มสาระ|ภาคเรียนที่|\nงาน\s+/)[0].replace(/และ(?=นาย|นาง|คณะ|ครู)/g,';').trim(),strategicProjectName:projectText,
    rationale,objectives};
  const row=record('ARC-'+file.id,d,file.evidence?.approved?'อนุมัติ':'',money?Number(money[1].replaceAll(',','')):'',type);
  const activityPattern=/(?:ดำเนิน(?:การ)?\s*(?:จัด)?|จัด)กิจกรรม\s*(?:ใน)?\s*(?:ช่วง)?\s*(?:เดือน)?/;
  const purchase=timing.split(activityPattern)[0].match(/(?:จัด)?ซื้อ(?:วัสดุ)?(?:อุปกรณ์)?\s*(?:ใน)?\s*(?:ช่วง)?\s*(?:เดือน)?\s*([^\n]*)/);
  const activity=timing.split(activityPattern)[1]?.split('\n')[0];
  row.values[12]=archiveMonth(purchase?.[1],file.year);
  row.values[13]=archiveMonth(activity,file.year);
  row.origin=file.name;
  return row;
}
