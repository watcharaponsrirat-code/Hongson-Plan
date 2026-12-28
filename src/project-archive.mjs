import { readdir, lstat, realpath } from 'node:fs/promises';
import { join, relative, sep, isAbsolute, extname } from 'node:path';
import { createHash } from 'node:crypto';

export async function listArchive(root) {
  const files = new Map();
  async function walk(year, folders) {
    const dir = join(root, year, ...folders);
    for (const entry of await readdir(dir, {withFileTypes:true})) {
      const name = entry.name;
      if (name.startsWith('.') || name.startsWith('~$')) continue;
      if (entry.isDirectory()) {
        await walk(year, [...folders, name]);
      } else if (entry.isFile() && /^(\.docx?|\.xlsx?|\.pdf|\.69|\.70|\.ต้น)$/i.test(extname(name))) {
        const path = join(dir, name);
        const id = createHash('sha256').update(relative(root,path)).digest('hex');
        const [group='',...rest] = folders;
        const term = rest[0]?.startsWith('ภาคเรียน') ? rest.shift() : '';
        files.set(id,{path,info:{id,year,group,term,folder:rest.join(' / '),name}});
      }
    }
  }
  for (const year of ['2570','2569']) {
    const stat = await lstat(join(root,year)).catch(e => {
      if (e.code !== 'ENOENT') throw e;
    });
    if (stat?.isDirectory()) await walk(year,[]);
  }
  return files;
}

export async function archivePath(root, file) {
  if (!file || !(await lstat(file.path)).isFile()) return;
  const actual = await realpath(file.path);
  const rel = relative(await realpath(root),actual);
  if (!isAbsolute(rel) && rel === relative(root,file.path) && rel.startsWith(file.info.year+sep)) return actual;
}
