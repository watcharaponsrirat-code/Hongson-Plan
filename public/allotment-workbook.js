import { fundingLabels } from './grant-model.js';
// Read only workbook metadata, shared strings and worksheets from an OOXML container.
async function workbookXml(buffer) {
  const bytes = new Uint8Array(buffer), view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = at => view.getUint16(at,true), u32 = at => view.getUint32(at,true);
  const decode = bytes => new TextDecoder().decode(bytes);
  let end = bytes.length - 22;
  while (end >= Math.max(0,bytes.length-65557) && u32(end) !== 0x06054b50) end--;
  if (end < 0 || u32(end) !== 0x06054b50) throw Error('ไม่พบไฟล์ Excel แบบ XLSX');
  const files = new Map();
  let cursor = u32(end+16), total = 0;
  for (let i=0; i<u16(end+10); i++) {
    if (u32(cursor)!==0x02014b50) throw Error('สารบัญ Excel ไม่ถูกต้อง');
    const method=u16(cursor+10), size=u32(cursor+20), plain=u32(cursor+24), local=u32(cursor+42);
    const len=u16(cursor+28), name=decode(bytes.subarray(cursor+46,cursor+46+len));
    cursor+=46+len+u16(cursor+30)+u16(cursor+32);
    if (!/^xl\/(?:workbook\.xml|_rels\/workbook.xml.rels|sharedStrings.xml|worksheets\/sheet\d+.xml)$/.test(name)) continue;
    total+=plain;
    if (total>32000000 || local+30>bytes.length || u32(local)!==0x04034b50) throw Error('โครงสร้างหรือขนาด Excel ไม่ถูกต้อง');
    const offset=local+30+u16(local+26)+u16(local+28);
    if (![0,8].includes(method)) throw Error('รูปแบบการบีบอัดไม่รองรับ');
    let stream=new Blob([bytes.subarray(offset,offset+size)]).stream();
    if (method===8) stream=stream.pipeThrough(new DecompressionStream('deflate-raw'));
    const reader=stream.getReader(), chunks=[];
    let read=0;
    for (;;) {
      const {done,value}=await reader.read(); if(done) break;
      read+=value.length;
      if(read>plain){await reader.cancel();throw Error('ขนาดข้อมูล Excel ไม่ตรง');}
      chunks.push(value);
    }
    if(read!==plain) throw Error('อ่าน Excel ไม่ครบ');
    files.set(name,await new Blob(chunks).text());
  }
  return files;
}
const unescapeXml = s => s.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);/gi,(_,v)=>v.startsWith('#')?String.fromCodePoint(v[1]==='x'?parseInt(v.slice(2),16):Number(v.slice(1))):({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"})[v]);
const attribute=(s,k)=>unescapeXml(s.match(new RegExp('(?:^|\\s)'+k+'="([^"]*)"'))?.[1]||'');
const runs=s=>[...s.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m=>unescapeXml(m[1])).join('');
export async function readGrantWorkbook(file, fiscalYear) {
  const xml=await workbookXml(await file.arrayBuffer());
  const strings=[...(xml.get('xl/sharedStrings.xml')||'').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map(m=>runs(m[1]));
  const links=new Map([...(xml.get('xl/_rels/workbook.xml.rels')||'').matchAll(/<Relationship\s([^>]+)/g)].map(m=>[attribute(m[1],'Id'),attribute(m[1],'Target')]));
  const items=[];
  for(const sheetTag of (xml.get('xl/workbook.xml')||'').matchAll(/<sheet\s([^>]+)/g)){
    const sheet=attribute(sheetTag[1],'name'),target=links.get(attribute(sheetTag[1],'r:id'));
    const content=xml.get(target?.startsWith('/')?target.slice(1):'xl/'+target);
    if(!content)throw Error('ไม่พบชีต '+sheet);
    let blockTotals=Array(10).fill(0);
    let heading='',active=false,verify=false,section='',sectionNote='',item=null;
    for(const row of content.matchAll(/<row\s([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)){
      const n=Number(attribute(row[1],'r')), c={};
      for(const cell of (row[2]||'').matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)){
        const col=attribute(cell[1],'r').replace(/\d/g,''),type=attribute(cell[1],'t'),body=cell[2]||'';
        const value=body.match(/<v>([^<]*)<\/v>/)?.[1];
        if(value!==undefined||type==='inlineStr'||/<f\b/.test(body)) c[col]=String(type==='s'?strings[Number(value)]:type==='inlineStr'?runs(body):value===undefined?'#ไม่มีผลสูตร':unescapeXml(value)).trim();
      }
      if(c.A==='ที่'||c.B==='ชื่อโครงการ/กิจกรรม'){
        const first=c.C?.replace(/\s/g,'')==='ภาคเรียนที่2/'+(fiscalYear-1);
        const second=c.H?.replace(/\s/g,'')==='ภาคเรียนที่1/'+fiscalYear;
        if(first!==second)throw Error(sheet+' แถว '+n+' ปีของสองภาคเรียนไม่สอดคล้องกัน');
        active=first&&second;
        verify=active; blockTotals=Array(10).fill(0); item=null; section='';sectionNote=''; continue;
      }
      if(c.A&&!/^\d+(?:\.0+)?$/.test(c.A)){
        if(active&&c.A.startsWith('รวมงบประมาณ')){
          for(const [i,col] of [...'CDEFGHIJKL'].entries())if(c[col]!==undefined&&Math.round(Number(c[col])*100)!==blockTotals[i])throw Error(sheet+'!'+col+n+' ยอดรวมไม่ตรงรายละเอียด');
        }
        active=false;item=null;heading=c.A.replace(/^\d+(?:\.\d+)?\.?\s*/,'').trim();continue;
      }
      if(!active)continue;
      if(verify){
        for(const [i,col] of [...'CDEFGHIJKL'].entries()) if(c[col]?.replace(/\s/g,'')!==fundingLabels[i%5].replace(/\s/g,''))throw Error(sheet+' แถว '+n+' แหล่งเงินไม่ตรงหัวตาราง');
        verify=false;continue;
      }
      if(c.B?.startsWith('ประเภทเงิน')){section=c.B;sectionNote=c.O||'';item=null;continue;}
      if(!c.A && !Object.keys(c).some(k=>'CDEFGHIJKL'.includes(k)&&Number(c[k]))){
        if(item && (c.B||c.N||c.O)){if(c.B)item.title+=' '+c.B;if(c.N)item.responsible+= ' '+c.N;if(c.O)item.note+=' '+c.O;item.endRow=n;}
        continue;
      }
      if(!c.B)throw Error(sheet+' แถว '+n+' ขาดชื่อกิจกรรม');
      const amounts=[...'CDEFGHIJKL'].map(col=>{
        const value=Number(c[col]||0)*100;
        if(!Number.isSafeInteger(Math.round(value))||value<0||Math.abs(Math.round(value)-value)>0.000001)throw Error(sheet+'!'+col+n+' จำนวนเงินไม่ถูกต้อง');
        return Math.round(value);
      });
      amounts.forEach((v,i)=>blockTotals[i]+=v);
      if(c.M && Number(c.M)*100!==amounts.reduce((a,b)=>a+b,0)) throw Error(sheet+'!M'+n+' ยอดรายละเอียดไม่ตรงยอดแถว');
      item={fiscalYear:String(fiscalYear),group:heading,section,number:c.A?String(Number(c.A)):c.B,title:c.B,responsible:c.N||'',note:[sectionNote,c.O].filter(Boolean).join(' · '),amounts,file:file.name,sheet,row:n,endRow:n};
      items.push(item);
    }
  }
  return items;
}
