import {rationaleParagraphs} from './project-template.js';
function xml(value){
  return String(value).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
}
function sheet(parts,number,rows,description,flat=false){
  const source=parts.get('xl/worksheets/sheet'+number+'.xml').toString();
  const widths=number===2?[25,14,56,42,28,30,22,30,17,32,52,15,24,25,165,84]:[25,10,65,22,42];
  if(flat)widths.push(95);
  const cols=widths.map((w,i)=>'<col width="'+w+'" customWidth="1" min="'+(i+1)+'" max="'+(i+1)+'"/>').join('');
  const styles=[...source.match(/<row r="5".*?<\/row>/s)[0].matchAll(/<c r="[A-P]5" s="(\d+)"/g)].map(m=>m[1]);
  if(flat)styles.push(styles[15]);
  const end=Math.max(4,rows.length+3);
  const data=rows.map((values,i)=>{
    const cells=values.map((v,j)=>{
      const base='<c r="'+String.fromCharCode(65+j)+(i+4)+'" s="'+styles[j]+'"';
      if(typeof v==='number')return base+'><v>'+v+'</v></c>';
      if(String(v).length>32767)throw Object.assign(Error('ข้อความยาวเกินขนาดเซลล์ Excel กรุณาใช้ JSON'),{status:422});
      return base+' t="inlineStr"><is><t xml:space="preserve">'+xml(v)+'</t></is></c>';
    });
    const lines=values.map((v,j)=>String(v).split(/\r?\n/).reduce((n,s)=>n+Math.max(1,Math.ceil(s.length/(widths[j]*0.92))),0));
    const height=Math.min(409,Math.max(66,Math.max(...lines)*21+10));
    return '<row r="'+(i+4)+'" ht="'+height+'" customHeight="1">'+cells.join('')+'</row>';
  }).join('');
  return (source.replace(/<row r="4"[\s\S]*?<\/sheetData>/,()=>data+'</sheetData>')
    .replace(/<cols>.*?<\/cols>/s,'<cols>'+cols+'</cols>')
    .replace(/<row r="3"[^>]*>/,'<row r="3" ht="44" customHeight="1">')
    .replace('</sheetData>','</sheetData><autoFilter ref="A3:'+(flat?'Q':number===2?'P':'E')+end+'"/>')
    .replace(/(<c r="A2"[^>]*><is><t>).*?(<\/t>)/s,'$1'+xml(description)+'$2')
    .replace(/(ref="A[13]:[PE])\d+"/g,(_,start)=>start+end+'"')
    .replace(/sqref="([HI])5:[HI]\d+"/g,(_,c)=>'sqref="'+c+'4:'+c+end+'"'));
}
export function filledTemplate(parts,records,draft=false,flat=false){
  const files=new Map(parts);
  if(flat){
    for(const n of [1,3])files.delete('xl/worksheets/sheet'+n+'.xml');
    for(const [path,pattern] of [['xl/_rels/workbook.xml.rels',/<Relationship [^>]*sheet[13]\.xml"[^>]*\/>/g],['[Content_Types].xml',/<Override [^>]*sheet[13]\.xml"[^>]*\/>/g]])
      files.set(path,parts.get(path).toString().replace(pattern,''));
    files.set('xl/workbook.xml',parts.get('xl/workbook.xml').toString()
      .replace(/<sheet [^>]*sheetId="[13]"[^>]*\/>/g,'').replace(/<definedName [^>]*localSheetId="[02]".*?<\/definedName>/g,'')
      .replace('localSheetId="1"','localSheetId="0"').replaceAll('แบบกรอก','รวมโครงการ'));
    const main=sheet(parts,2,records.map(flatValues),draft?'ฉบับตรวจทาน • ตรวจสอบสถานะก่อนใช้':'กิจกรรมอนุมัติแล้ว • หนึ่งแถวต่อกิจกรรม • ช่องว่างหมายถึงไม่มีข้อมูล',true)
      .replace(/<row r="3"[^>]*>.*?<\/row>/s,row=>row.replace('</row>','<c r="Q3" s="3" t="inlineStr"><is><t>รายการงบย่อย (บาท)</t></is></c></row>'))
      .replace(/ref="A([123]):P/g,'ref="A$1:Q').replace('<pane ySplit="3" topLeftCell="A4" activePane="bottomLeft"','<pane xSplit="1" ySplit="3" topLeftCell="B4" activePane="bottomRight"').replace('selection pane="bottomLeft"','selection pane="bottomRight"');
    files.set('xl/worksheets/sheet2.xml',main);
    return files;
  }
  files.set('xl/workbook.xml',parts.get('xl/workbook.xml').toString().replace('activeTab="0"','activeTab="1"'));
  files.set('xl/worksheets/sheet2.xml',sheet(parts,2,records.map(r=>r.values),draft?'ฉบับตรวจทาน • ตรวจสอบฉบับและสถานะก่อนใช้ ห้ามรวมยอดเอกสารซ้ำ':'กิจกรรมอนุมัติแล้ว • งบทั้งกิจกรรม • ช่วงเดือนแสดงทั้งเดือนเริ่มและเดือนสิ้นสุด • ช่องว่างไม่ใช่ยอดศูนย์'));
  files.set('xl/worksheets/sheet3.xml',sheet(parts,3,records.flatMap(r=>r.lines),'เชื่อมด้วยรหัสกิจกรรม • แสดงเฉพาะรายการที่มีข้อมูลแยกงบ'));
  return files;
}

export function flatValues(record){
  const values=record.values.slice();
  values[14]=rationaleParagraphs(values[14]).join('\n');
  values.push(record.lines.map(([,index,name,amount,note])=>
    index+'. '+name+(note?' ('+note+')':'')+' — '+(typeof amount==='number'?amount.toLocaleString('th-TH',{minimumFractionDigits:2})+' บาท':'ไม่ระบุยอด')).join('\n'));
  return values;
}
