import { electronRuntimeRelativePath } from '../bridge/platform.mjs';
import fs from 'node:fs';
import path from 'node:path';

const electronRoot = path.resolve('node_modules', 'electron');
const relativePath = electronRuntimeRelativePath();
const executable = path.join(electronRoot, 'dist', relativePath);
if (!fs.existsSync(executable)) {
  throw new Error('Electron 当前平台的运行时不存在，请重新运行 npm ci');
}

fs.writeFileSync(path.join(electronRoot, 'path.txt'), relativePath, 'utf8');
console.log(`Electron runtime ready: ${executable}`);
