import { readFile, rm, writeFile } from 'node:fs/promises';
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
