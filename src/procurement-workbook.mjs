import {filledTemplate} from '../public/procurement-template.js';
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

export function templateText(){
  return [...parts].map(([name,bytes])=>[name,bytes.toString('utf8')]);
}
export function procurementWorkbook(records,draft=false,flat=false){
  const files=filledTemplate(parts,records,draft,flat);
  for(const [name,value] of files)if(typeof value==='string')files.set(name,Buffer.from(value));
  return pack(files);
}
