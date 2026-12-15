import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findModelingApplication } from '../bridge/platform.mjs';

const blender = await findModelingApplication('blender');
if (!blender) throw new Error('请安装 Blender 或配置 BLENDER_EXE。');
execFileSync(blender, ['--background', '--factory-startup', '--disable-autoexec', '--python-exit-code', '1',
  '--python', fileURLToPath(new URL('./test-blender-scene.py', import.meta.url))],
{ windowsHide: true, stdio: 'inherit', timeout: 90000 });
