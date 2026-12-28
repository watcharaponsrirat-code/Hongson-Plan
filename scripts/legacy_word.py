import struct
def u16(b,p):return struct.unpack_from('<H',b,p)[0]
def u32(b,p):return struct.unpack_from('<I',b,p)[0]
def old_doc(raw):
    size=1<<u16(raw,30); mini_size=1<<u16(raw,32)
    sec=lambda n:raw[(n+1)*size:(n+2)*size]
    dif=list(struct.unpack_from('<109I',raw,76)); nxt=u32(raw,68)
    for _ in range(u32(raw,72)):
        z=sec(nxt); dif.extend(struct.unpack('<%dI'%(size//4-1),z[:-4]));nxt=u32(z,size-4)
    fat=[]
    for n in dif:
        if n<0xfffffffa:fat.extend(struct.unpack('<%dI'%(size//4),sec(n)))
    def chain(n,table,reader):
        result=[];seen=set()
        while n<0xfffffffa:
            if n in seen or n>=len(table):raise ValueError('Invalid compound-file chain')
            seen.add(n);result.append(reader(n));n=table[n]
        return b''.join(result)
    directory=chain(u32(raw,48),fat,sec); entries={};root=None
    for pos in range(0,len(directory),128):
        e=directory[pos:pos+128]; ln=u16(e,64)
        if ln<2:continue
        name=e[:ln-2].decode('utf-16le'); rec=(u32(e,116),struct.unpack_from('<Q',e,120)[0]);entries[name]=rec
        if e[66]==5:root=rec
    mini=chain(root[0],fat,sec)[:root[1]]
    mf=chain(u32(raw,60),fat,sec) if u32(raw,64) else b''
    minifat=list(struct.unpack('<%dI'%(len(mf)//4),mf))
    def stream(name):
        n,ln=entries[name]
        return (chain(n,minifat,lambda i:mini[i*mini_size:(i+1)*mini_size]) if ln<u32(raw,56) else chain(n,fat,sec))[:ln]
    word=stream('WordDocument');flags=u16(word,10)
    if flags&0x100:raise ValueError('Encrypted Word document')
    table=stream('1Table' if flags&0x200 else '0Table')
    p=32;p+=2+u16(word,p)*2;p+=2+u16(word,p)*4
    pairs=u16(word,p);p+=2
    if pairs<=33:raise ValueError('Older DOC FIB not supported')
    fc,lcb=struct.unpack_from('<II',word,p+33*8);clx=table[fc:fc+lcb];p=0
    while clx[p]==1:p+=3+u16(clx,p+1)
    if clx[p]!=2:raise ValueError('Missing piece table')
    ln=u32(clx,p+1);plc=clx[p+5:p+5+ln];n=(ln-4)//12;cp=struct.unpack_from('<%dI'%(n+1),plc,0);text=[]
    for i in range(n):
        fc=u32(plc,(n+1)*4+i*8+2);compressed=bool(fc&0x40000000);off=fc&0x3fffffff;count=cp[i+1]-cp[i]
        if compressed:off//=2;text.append(word[off:off+count].decode('cp874' if u16(word,6)==0x041e else 'cp1252',errors='replace'))
        else:text.append(word[off:off+count*2].decode('utf-16le',errors='replace'))
    return ''.join(text).replace('\r','\n').replace('\x07','\t')
