import { constants } from 'node:fs';
import { access, copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

export function resolveLibraryModel(directory, fileName) {
  if (typeof fileName !== 'string' || !fileName || /[\\/:]/.test(fileName) || fileName.includes('\0') ||
      !['.3dm', '.blend'].includes(path.extname(fileName).toLowerCase())) {
    throw new Error('Invalid model file name');
  }
  return path.join(directory, fileName);
}

export async function deleteLibraryModel(directory, fileName) {
  const file = resolveLibraryModel(directory, fileName);
  await rm(file, { force: true });
  if (fileName.toLowerCase().endsWith('.blend')) {
    await Promise.all(['.preview.json', '.ready.json'].map(suffix => rm(file + suffix, { force: true })));
  }
  const catalogPath = path.join(directory, 'catalog.json');
  let catalog;
  try {
    catalog = JSON.parse(await readFile(catalogPath, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return { ok: true };
    throw error;
  }
  if (Array.isArray(catalog.models)) {
    await writeFile(catalogPath, JSON.stringify({
      ...catalog,
      models: catalog.models.filter(item => item.file !== fileName),
    }, null, 2));
  }
  return { ok: true };
}

export async function importLibraryModel(directory, sourceFile) {
  if (typeof sourceFile !== 'string' || !sourceFile || !['.3dm', '.blend'].includes(path.extname(sourceFile).toLowerCase())) {
    throw new Error('请选择 3DM 或 Blender 模型文件');
  }
  const source = path.resolve(sourceFile);
  await access(source, constants.R_OK);
  await mkdir(directory, { recursive: true });
  const extension = path.extname(source);
  const stem = path.basename(source, extension);
  let fileName = path.basename(source);
  for (let index = 2; ; index += 1) {
    const destination = resolveLibraryModel(directory, fileName);
    if (path.normalize(destination).toLowerCase() === path.normalize(source).toLowerCase()) {
      return { ok: true, file: fileName, imported: false };
    }
    try {
      await copyFile(source, destination, constants.COPYFILE_EXCL);
      return { ok: true, file: fileName, imported: true };
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      fileName = `${stem} (${index})${extension}`;
    }
  }
}
