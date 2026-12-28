function xml(value){
  return String(value).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
}
function sheet(parts,number,rows,description){
  const source=parts.get('xl/worksheets/sheet'+number+'.xml').toString();
  const styles=[...source.match(/<row r="5".*?<\/row>/s)[0].matchAll(/<c r="[A-P]5" s="(\d+)"/g)].map(m=>m[1]);
  const end=Math.max(4,rows.length+3);
  const data=rows.map((values,i)=>{
    const cells=values.map((v,j)=>{
      const base='<c r="'+String.fromCharCode(65+j)+(i+4)+'" s="'+styles[j]+'"';
      if(typeof v==='number')return base+'><v>'+v+'</v></c>';
      if(String(v).length>32767)throw Object.assign(Error('ข้อความยาวเกินขนาดเซลล์ Excel กรุณาใช้ JSON'),{status:422});
      return base+' t="inlineStr"><is><t xml:space="preserve">'+xml(v)+'</t></is></c>';
    });
    return '<row r="'+(i+4)+'" ht="66" customHeight="1">'+cells.join('')+'</row>';
  }).join('');
  return (source.replace(/<row r="4"[\s\S]*?<\/sheetData>/,()=>data+'</sheetData>')
    .replace(/(<c r="A2"[^>]*><is><t>).*?(<\/t>)/s,'$1'+xml(description)+'$2')
    .replace(/(ref="A[13]:[PE])\d+"/g,(_,start)=>start+end+'"')
    .replace(/sqref="([HI])5:[HI]\d+"/g,(_,c)=>'sqref="'+c+'4:'+c+end+'"'));
}
export function filledTemplate(parts,records,draft=false){
  const files=new Map(parts);
  files.set('xl/workbook.xml',parts.get('xl/workbook.xml').toString().replace('activeTab="0"','activeTab="1"'));
  files.set('xl/worksheets/sheet2.xml',sheet(parts,2,records.map(r=>r.values),draft?'ตรวจสถานะในคอลัมน์ I และตรวจช่องว่างกับเอกสารเดิมก่อนใช้':'กิจกรรมอนุมัติแล้ว • งบทั้งกิจกรรม • ตรวจช่องว่างกับเอกสารเดิมก่อนใช้'));
  files.set('xl/worksheets/sheet3.xml',sheet(parts,3,records.flatMap(r=>r.lines),'เชื่อมด้วยรหัสกิจกรรม • แสดงเฉพาะรายการที่มีข้อมูลแยกงบ'));
  return files;
}
