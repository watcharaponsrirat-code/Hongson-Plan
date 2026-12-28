import {readFileSync} from 'node:fs';
import {inflateRawSync,deflateRawSync,crc32} from 'node:zlib';

// Only the bundled, trusted Excel template is read. Preserve its original OOXML parts.
const template=readFileSync(new URL('./procurement-template.xlsx',import.meta.url));
const parts=new Map();
for(let i=0;template.readUInt32LE(i)===0x04034b50;){
  const n=template.readUInt16LE(i+26),start=i+30+n+template.readUInt16LE(i+28);
  const end=start+template.readUInt32LE(i+18);
  const bytes=template.subarray(start,end);
  parts.set(template.toString('utf8',i+30,i+30+n),template.readUInt16LE(i+8)===8?inflateRawSync(bytes):bytes);
  i=end;
}
function pack(entries){
  const files=[],directory=[];
  let offset=0;
  for(const [name,body] of entries){
    const path=Buffer.from(name),data=deflateRawSync(body);
    const local=Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);local.writeUInt16LE(20,4);local.writeUInt16LE(8,8);
    local.writeUInt16LE(33,12);local.writeUInt32LE(crc32(body),14);
    local.writeUInt32LE(data.length,18);local.writeUInt32LE(body.length,22);local.writeUInt16LE(path.length,26);
    const central=Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50);central.writeUInt16LE(20,4);local.copy(central,6,4);
    central.writeUInt32LE(offset,42);
    files.push(local,path,data);directory.push(central,path);
    offset+=local.length+path.length+data.length;
  }
  const end=Buffer.alloc(22),index=Buffer.concat(directory);
  end.writeUInt32LE(0x06054b50);end.writeUInt16LE(entries.size,8);end.writeUInt16LE(entries.size,10);
  end.writeUInt32LE(index.length,12);end.writeUInt32LE(offset,16);
  return Buffer.concat([...files,index,end]);
}
function xml(value){
  return String(value).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
}
function sheet(number,rows,description){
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
  return Buffer.from(source.replace(/<row r="4"[\s\S]*?<\/sheetData>/,()=>data+'</sheetData>')
    .replace(/(<c r="A2"[^>]*><is><t>).*?(<\/t>)/s,'$1'+xml(description)+'$2')
    .replace(/(ref="A[13]:[PE])\d+"/g,(_,start)=>start+end+'"')
    .replace(/sqref="([HI])5:[HI]\d+"/g,(_,c)=>'sqref="'+c+'4:'+c+end+'"'));
}
export function procurementWorkbook(records,draft=false){
  const files=new Map(parts);
  files.set('xl/workbook.xml',Buffer.from(parts.get('xl/workbook.xml').toString().replace('activeTab="0"','activeTab="1"')));
  files.set('xl/worksheets/sheet2.xml',sheet(2,records.map(r=>r.values),draft?'ตรวจสถานะในคอลัมน์ I และตรวจช่องว่างกับเอกสารเดิมก่อนใช้':'กิจกรรมอนุมัติแล้ว • งบทั้งกิจกรรม • ตรวจช่องว่างกับเอกสารเดิมก่อนใช้'));
  files.set('xl/worksheets/sheet3.xml',sheet(3,records.flatMap(r=>r.lines),'เชื่อมด้วยรหัสกิจกรรม • แสดงเฉพาะรายการที่มีข้อมูลแยกงบ'));
  return pack(files);
}
