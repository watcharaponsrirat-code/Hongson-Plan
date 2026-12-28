// Store OOXML entries without compression so filtered exports work offline.
export function browserWorkbook(entries){
  const encode=new TextEncoder(), files=[], directory=[];
  const table=Uint32Array.from({length:256},(_,i)=>{
    for(let bit=0;bit<8;bit++)i=(i>>>1)^((i&1)?0xedb88320:0);
    return i;
  });
  let offset=0, size=0;
  for(const [name,xml] of entries){
    const path=encode.encode(name),body=encode.encode(xml);
    let crc=0xffffffff;
    for(const byte of body)crc=(crc>>>8)^table[(crc^byte)&255];
    const local=new DataView(new ArrayBuffer(30));
    local.setUint32(0,0x04034b50,true);local.setUint16(4,20,true);
    local.setUint16(12,33,true);local.setUint32(14,~crc,true);
    local.setUint32(18,body.length,true);local.setUint32(22,body.length,true);
    local.setUint16(26,path.length,true);
    const central=new DataView(new ArrayBuffer(46));
    central.setUint32(0,0x02014b50,true);central.setUint16(4,20,true);
    new Uint8Array(central.buffer).set(new Uint8Array(local.buffer,4),6);
    central.setUint32(42,offset,true);
    files.push(local,path,body);directory.push(central,path);
    offset+=30+path.length+body.length;size+=46+path.length;
  }
  const end=new DataView(new ArrayBuffer(22));
  end.setUint32(0,0x06054b50,true);end.setUint16(8,entries.size,true);
  end.setUint16(10,entries.size,true);end.setUint32(12,size,true);end.setUint32(16,offset,true);
  return new Blob([...files,...directory,end],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}
