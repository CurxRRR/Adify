import fs from 'node:fs';
import path from 'node:path';

const electronRoot = path.resolve('node_modules', 'electron');
const executable = path.join(electronRoot, 'dist', 'electron.exe');
if (!fs.existsSync(executable)) {
  throw new Error('Electron Windows 运行时不存在');
}

fs.writeFileSync(path.join(electronRoot, 'path.txt'), 'electron.exe', 'utf8');
console.log(`Electron runtime ready: ${executable}`);
