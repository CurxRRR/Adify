import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { access, copyFile, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

const supportedExtensions = new Set(['.3dm', '.blend', '.adbrep']);
const catalogLocks = new Map();

function withCatalogLock(directory, operation) {
  const key = path.resolve(directory).toLowerCase();
  const previous = catalogLocks.get(key) ?? Promise.resolve();
  const current = previous.catch(() => undefined).then(operation);
  catalogLocks.set(key, current);
  return current.finally(() => {
    if (catalogLocks.get(key) === current) catalogLocks.delete(key);
  });
}

function cleanText(value, fallback = '', maxLength = 120) {
  return typeof value === 'string' && value.trim()
    ? value.trim().slice(0, maxLength)
    : fallback;
}

function cleanList(value, maxItems = 24) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value
    .map(item => cleanText(item, '', 48))
    .filter(Boolean))].slice(0, maxItems);
}

function representationDefaults(fileName) {
  if (path.extname(fileName).toLowerCase() === '.adbrep') return { format: 'adbrep', application: 'brep', formatLabel: 'BRep' };
  const blender = path.extname(fileName).toLowerCase() === '.blend';
  return {
    format: blender ? 'blend' : '3dm',
    application: blender ? 'blender' : 'rhino',
    formatLabel: blender ? 'Blender' : 'Rhino 3DM',
  };
}

function normalizeRepresentation(value, fallbackFile, role = 'master') {
  const file = cleanText(value?.file, fallbackFile, 240);
  if (!file || path.basename(file) !== file || !supportedExtensions.has(path.extname(file).toLowerCase())) return null;
  const defaults = representationDefaults(file);
  return {
    ...(value && typeof value === 'object' ? value : {}),
    id: cleanText(value?.id, `rep_${randomUUID()}`, 80),
    file,
    format: cleanText(value?.format, defaults.format, 24).toLowerCase(),
    application: cleanText(value?.application, defaults.application, 40).toLowerCase(),
    role: ['master', 'editable', 'derived', 'exchange'].includes(value?.role) ? value.role : role,
    syncState: ['local', 'synced', 'syncing', 'stale', 'conflict', 'missing', 'error'].includes(value?.syncState)
      ? value.syncState
      : 'local',
    ...(typeof value?.derivedFrom === 'string' && value.derivedFrom ? { derivedFrom: value.derivedFrom } : {}),
    ...(typeof value?.contentHash === 'string' && value.contentHash ? { contentHash: value.contentHash } : {}),
  };
}

function normalizeModel(value) {
  const legacyFile = cleanText(value?.file, '', 240);
  const rawRepresentations = Array.isArray(value?.representations)
    ? value.representations
    : legacyFile ? [{ file: legacyFile, role: 'master' }] : [];
  const representations = rawRepresentations
    .map((representation, index) => normalizeRepresentation(representation, '', index === 0 ? 'master' : 'editable'))
    .filter(Boolean);
  if (!representations.length) return null;
  const stem = path.parse(representations[0].file).name;
  const name = cleanText(value?.name, stem);
  const nameZh = cleanText(value?.nameZh, name);
  const requestedPrimary = cleanText(value?.primaryRepresentationId, '', 80);
  const primary = representations.find(item => item.id === requestedPrimary)
    ?? representations.find(item => item.role === 'master')
    ?? representations[0];
  const origin = value?.origin && typeof value.origin === 'object'
    ? {
        ...value.origin,
        type: cleanText(value.origin.type, 'local', 32).toLowerCase(),
        ...(cleanText(value.origin.sourceName, '', 160) ? { sourceName: cleanText(value.origin.sourceName, '', 160) } : {}),
        ...(cleanText(value.origin.sourceUrl, '', 500) ? { sourceUrl: cleanText(value.origin.sourceUrl, '', 500) } : {}),
        ...(cleanText(value.origin.license, '', 120) ? { license: cleanText(value.origin.license, '', 120) } : {}),
        ...(cleanText(value.origin.importedAt, '', 48) ? { importedAt: cleanText(value.origin.importedAt, '', 48) } : {}),
      }
    : { type: legacyFile ? 'legacy' : 'local' };
  return {
    ...(value && typeof value === 'object' ? value : {}),
    file: undefined,
    id: cleanText(value?.id, `mdl_${randomUUID()}`, 80),
    name,
    nameZh,
    domain: cleanText(value?.domain, 'uncategorized', 48).toLowerCase(),
    kind: cleanText(value?.kind, 'model', 48).toLowerCase(),
    tags: cleanList(value?.tags),
    collections: cleanList(value?.collections),
    capabilities: cleanList(value?.capabilities),
    origin,
    representations,
    primaryRepresentationId: primary.id,
    ...(Number.isFinite(value?.objects) ? { objects: value.objects } : {}),
    ...(Number.isFinite(value?.layers) ? { layers: value.layers } : {}),
    createdAt: cleanText(value?.createdAt, new Date().toISOString(), 48),
    updatedAt: cleanText(value?.updatedAt, new Date().toISOString(), 48),
  };
}

async function readCatalog(directory) {
  try {
    const parsed = JSON.parse(await readFile(path.join(directory, 'catalog.json'), 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    if (error instanceof SyntaxError) throw new Error('模型目录 catalog.json 格式无效，请修复后重试');
    throw error;
  }
}

async function writeCatalog(directory, catalog) {
  await mkdir(directory, { recursive: true });
  const catalogPath = path.join(directory, 'catalog.json');
  const temporaryPath = path.join(directory, `.catalog-${process.pid}-${randomUUID()}.tmp`);
  await writeFile(temporaryPath, `${JSON.stringify(catalog, null, 2)}\n`, 'utf8');
  try {
    await rename(temporaryPath, catalogPath);
  } catch (error) {
    await rm(temporaryPath, { force: true }).catch(() => undefined);
    throw error;
  }
}

async function modelFiles(directory) {
  await mkdir(directory, { recursive: true });
  const entries = await readdir(directory, { withFileTypes: true });
  return entries
    .filter(entry => entry.isFile() && supportedExtensions.has(path.extname(entry.name).toLowerCase()))
    .map(entry => entry.name)
    .sort((left, right) => left.localeCompare(right, 'en'));
}

async function reconcileCatalog(directory) {
  const [rawCatalog, files] = await Promise.all([readCatalog(directory), modelFiles(directory)]);
  const models = (Array.isArray(rawCatalog.models) ? rawCatalog.models : [])
    .map(normalizeModel)
    .filter(Boolean);
  const claimed = new Set(models.flatMap(model => model.representations.map(item => item.file.toLowerCase())));
  for (const file of files) {
    if (claimed.has(file.toLowerCase())) continue;
    const stem = path.parse(file).name;
    models.push(normalizeModel({
      id: `mdl_${randomUUID()}`,
      name: stem,
      nameZh: stem,
      domain: 'uncategorized',
      kind: 'model',
      origin: { type: file.startsWith('Blender-JOB-') || file.startsWith('Rhino-') ? 'generated' : 'local' },
      representations: [{ file, role: 'master' }],
    }));
  }
  const catalog = { ...rawCatalog, schemaVersion: 2, models };
  if (JSON.stringify(rawCatalog) !== JSON.stringify(catalog)) await writeCatalog(directory, catalog);
  return { catalog, files };
}

function aggregateSyncState(representations) {
  for (const state of ['conflict', 'error', 'syncing', 'stale', 'missing']) {
    if (representations.some(item => item.syncState === state)) return state;
  }
  return representations.length && representations.every(item => item.syncState === 'synced') ? 'synced' : 'local';
}

async function listLibraryModelsUnlocked(directory) {
  const { catalog, files } = await reconcileCatalog(directory);
  const actualFiles = new Map(files.map(file => [file.toLowerCase(), file]));
  return Promise.all(catalog.models.map(async model => {
    const representations = await Promise.all(model.representations.map(async representation => {
      const actualFile = actualFiles.get(representation.file.toLowerCase());
      if (!actualFile) return { ...representation, sizeBytes: 0, syncState: 'missing', available: false };
      const fileStats = await stat(path.join(directory, actualFile));
      const defaults = representationDefaults(actualFile);
      return {
        ...representation,
        file: actualFile,
        formatLabel: defaults.formatLabel,
        sizeBytes: fileStats.size,
        modifiedAt: fileStats.mtime.toISOString(),
        available: true,
      };
    }));
    const requestedPrimary = representations.find(item => item.id === model.primaryRepresentationId);
    const primary = (requestedPrimary?.available ? requestedPrimary : undefined)
      ?? representations.find(item => item.available && item.role === 'master')
      ?? representations.find(item => item.available)
      ?? requestedPrimary
      ?? representations[0];
    return {
      id: model.id,
      name: model.name,
      nameZh: model.nameZh,
      domain: model.domain,
      kind: model.kind,
      tags: model.tags,
      collections: model.collections,
      capabilities: model.capabilities,
      origin: model.origin,
      representations,
      primaryRepresentationId: primary.id,
      file: primary.file,
      format: primary.formatLabel ?? representationDefaults(primary.file).formatLabel,
      objectCount: model.objects,
      layerCount: model.layers,
      sizeBytes: representations.reduce((sum, item) => sum + item.sizeBytes, 0),
      directory,
      syncState: aggregateSyncState(representations),
      available: Boolean(primary.available),
      createdAt: model.createdAt,
      updatedAt: representations
        .map(item => item.modifiedAt)
        .filter(Boolean)
        .sort((left, right) => left.localeCompare(right))
        .at(-1) ?? model.updatedAt,
    };
  }));
}

export function resolveLibraryModel(directory, fileName) {
  if (typeof fileName !== 'string' || !fileName || /[\\/:]/.test(fileName) || fileName.includes('\0') ||
      !supportedExtensions.has(path.extname(fileName).toLowerCase())) {
    throw new Error('Invalid model file name');
  }
  return path.join(directory, fileName);
}

export function listLibraryModels(directory) {
  return withCatalogLock(directory, () => listLibraryModelsUnlocked(directory));
}

async function removeRepresentationFiles(directory, representation) {
  const file = resolveLibraryModel(directory, representation.file);
  await rm(file, { force: true });
  if (representation.file.toLowerCase().endsWith('.blend')) {
    await Promise.all(['.preview.json', '.ready.json'].map(suffix => rm(file + suffix, { force: true })));
  }
  if (representation.file.toLowerCase().endsWith('.adbrep')) await rm(file + '.usda', { force: true });
}

export function deleteLibraryAsset(directory, modelId) {
  return withCatalogLock(directory, async () => {
    const { catalog } = await reconcileCatalog(directory);
    const model = catalog.models.find(item => item.id === modelId);
    if (!model) throw new Error('要删除的模型不存在');
    await Promise.all(model.representations.map(item => removeRepresentationFiles(directory, item)));
    await writeCatalog(directory, { ...catalog, models: catalog.models.filter(item => item.id !== modelId) });
    return { ok: true, files: model.representations.map(item => item.file) };
  });
}

export function deleteLibraryModel(directory, fileName) {
  return withCatalogLock(directory, async () => {
    const file = resolveLibraryModel(directory, fileName);
    await rm(file, { force: true });
    if (fileName.toLowerCase().endsWith('.blend')) {
      await Promise.all(['.preview.json', '.ready.json'].map(suffix => rm(file + suffix, { force: true })));
    }
    const { catalog } = await reconcileCatalog(directory);
    const models = catalog.models.flatMap(model => {
      const representations = model.representations.filter(item => item.file.toLowerCase() !== fileName.toLowerCase());
      if (!representations.length) return [];
      return [{
        ...model,
        representations,
        primaryRepresentationId: representations.some(item => item.id === model.primaryRepresentationId)
          ? model.primaryRepresentationId
          : representations[0].id,
      }];
    });
    await writeCatalog(directory, { ...catalog, models });
    return { ok: true };
  });
}

export function importLibraryModel(directory, sourceFile, targetModelId) {
  return withCatalogLock(directory, async () => {
    if (typeof sourceFile !== 'string' || !sourceFile || !supportedExtensions.has(path.extname(sourceFile).toLowerCase())) {
      throw new Error('请选择 3DM、Blender 或 Adify BRep 模型文件');
    }
    const source = path.resolve(sourceFile);
    await access(source, constants.R_OK);
    await mkdir(directory, { recursive: true });
    const { catalog } = await reconcileCatalog(directory);
    const targetModel = targetModelId ? catalog.models.find(item => item.id === targetModelId) : undefined;
    if (targetModelId && !targetModel) throw new Error('要附加源文件的模型不存在');
    const extension = path.extname(source);
    const stem = path.basename(source, extension);
    let fileName = path.basename(source);
    let imported = false;
    for (let index = 2; ; index += 1) {
      const destination = resolveLibraryModel(directory, fileName);
      if (path.normalize(destination).toLowerCase() === path.normalize(source).toLowerCase()) break;
      try {
        await copyFile(source, destination, constants.COPYFILE_EXCL);
        imported = true;
        break;
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
        fileName = `${stem} (${index})${extension}`;
      }
    }
    const alreadyAttached = catalog.models.find(model => model.representations.some(item => item.file.toLowerCase() === fileName.toLowerCase()));
    if (!imported && alreadyAttached) return { ok: true, file: fileName, imported: false, id: alreadyAttached.id };
    const representation = normalizeRepresentation({ file: fileName, role: targetModel ? 'editable' : 'master' });
    const now = new Date().toISOString();
    let model;
    if (targetModel) {
      model = {
        ...targetModel,
        representations: [...targetModel.representations, representation],
        updatedAt: now,
      };
      catalog.models = catalog.models.map(item => item.id === model.id ? model : item);
    } else {
      model = normalizeModel({
        id: `mdl_${randomUUID()}`,
        name: stem,
        nameZh: stem,
        domain: 'uncategorized',
        kind: 'model',
        origin: { type: 'imported', sourceName: path.basename(source), importedAt: now },
        representations: [representation],
        createdAt: now,
        updatedAt: now,
      });
      catalog.models.push(model);
    }
    await writeCatalog(directory, catalog);
    return { ok: true, file: fileName, imported, id: model.id };
  });
}

export function updateLibraryModel(directory, modelId, patch) {
  return withCatalogLock(directory, async () => {
    const { catalog } = await reconcileCatalog(directory);
    const model = catalog.models.find(item => item.id === modelId);
    if (!model) throw new Error('要更新的模型不存在');
    const updated = normalizeModel({
      ...model,
      ...(Object.hasOwn(patch ?? {}, 'name') ? { name: cleanText(patch.name, model.name) } : {}),
      ...(Object.hasOwn(patch ?? {}, 'nameZh') ? { nameZh: cleanText(patch.nameZh, model.nameZh) } : {}),
      ...(Object.hasOwn(patch ?? {}, 'domain') ? { domain: cleanText(patch.domain, 'uncategorized', 48) } : {}),
      ...(Object.hasOwn(patch ?? {}, 'kind') ? { kind: cleanText(patch.kind, 'model', 48) } : {}),
      ...(Object.hasOwn(patch ?? {}, 'tags') ? { tags: cleanList(patch.tags) } : {}),
      ...(Object.hasOwn(patch ?? {}, 'collections') ? { collections: cleanList(patch.collections) } : {}),
      ...(Object.hasOwn(patch ?? {}, 'primaryRepresentationId') ? { primaryRepresentationId: cleanText(patch.primaryRepresentationId, model.primaryRepresentationId, 80) } : {}),
      updatedAt: new Date().toISOString(),
    });
    catalog.models = catalog.models.map(item => item.id === modelId ? updated : item);
    await writeCatalog(directory, catalog);
    return { ok: true, id: modelId };
  });
}
