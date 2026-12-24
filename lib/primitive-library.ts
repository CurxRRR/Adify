import {
  parseProject,
  primitiveKinds,
  type Project,
} from './primitive-model.ts';
import { parseFlow, type FlowGraph } from './model-flow.ts';
import type { ReferenceFeatures } from './primitive-reference';

export type StudioDocument = {
  project: Project;
  flow?: FlowGraph;
  caseId?: string;
  references?: Record<string, ReferenceFeatures>;
};
let connection: Promise<IDBDatabase> | undefined;

function database() {
  if (!connection)
    connection = new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('adify-primitive-studio', 2);
      let blocked = false;
      open.onupgradeneeded = () => {
        for (const name of ['documents', 'canvasCards']) {
          if (!open.result.objectStoreNames.contains(name))
            open.result.createObjectStore(name);
        }
      };
      open.onblocked = () => {
        blocked = true;
        connection = undefined;
        reject(new Error('请关闭其他仍打开旧版素体工程的窗口，然后重试。'));
      };
      open.onsuccess = () => {
        const db = open.result;
        if (blocked) {
          db.close();
          return;
        }
        db.onversionchange = () => {
          db.close();
          connection = undefined;
        };
        resolve(db);
      };
      open.onerror = () => {
        connection = undefined;
        reject(open.error);
      };
    });
  return connection;
}

export function parseDocument(raw: unknown): StudioDocument {
  if (typeof raw !== 'object' || !raw) throw new Error('不是有效的素体工程。');
  if (!('project' in raw)) return { project: parseProject(raw) };
  const project = parseProject(raw.project);
  const references: Record<string, ReferenceFeatures> = {};
  if (
    'references' in raw &&
    typeof raw.references === 'object' &&
    raw.references
  ) {
    for (const [id, item] of Object.entries(raw.references)) {
      if (
        !project.snapshots.some((s) => s.id === id) ||
        !item ||
        typeof item !== 'object'
      )
        continue;
      if (
        typeof item.name === 'string' &&
        typeof item.thumbnail === 'string' &&
        /^data:image\/png;base64,[a-zA-Z0-9+/=]+$/.test(item.thumbnail) &&
        typeof item.color === 'string' &&
        /^#[a-f0-9]{6}$/i.test(item.color) &&
        Number.isFinite(item.aspect) &&
        item.aspect > 0 &&
        primitiveKinds.includes(item.silhouette) &&
        [null, 'horizontal', 'vertical'].includes(item.orientation) &&
        Number.isInteger(item.repeats) &&
        item.repeats >= 0 &&
        item.repeats <= 8
      )
        references[id] = item;
    }
  }
  return {
    project,
    ...('flow' in raw && raw.flow !== undefined
      ? { flow: parseFlow(raw.flow, project) }
      : {}),
    caseId:
      'caseId' in raw && typeof raw.caseId === 'string'
        ? raw.caseId
        : undefined,
    references,
  };
}

export async function loadDocuments(): Promise<StudioDocument[]> {
  const db = await database();
  const items = await new Promise<unknown[]>((resolve, reject) => {
    const request = db
      .transaction('documents')
      .objectStore('documents')
      .getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return items.map(parseDocument);
}

// A draft is not a committed model version. Store it beside the canvas
// binding so closing the editor doesn't create artificial model snapshots.
const draftKey = (id: string) => 'model-flow/v1/' + id;
export async function readFlowDraft(
  doc: StudioDocument,
): Promise<FlowGraph | undefined> {
  const db = await database();
  const raw = await new Promise<unknown>((resolve, reject) => {
    const request = db
      .transaction('canvasCards', 'readonly')
      .objectStore('canvasCards')
      .get(draftKey(doc.project.id));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return raw ? parseFlow(raw, doc.project) : doc.flow;
}
export async function saveFlowDraft(id: string, graph: FlowGraph) {
  const db = await database();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('canvasCards', 'readwrite');
    tx.objectStore('canvasCards').put(graph, draftKey(id));
    tx.oncomplete = () => resolve();
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
}

// Compare the last revision inside the same read/write transaction. Another window
// must not silently overwrite a newer branch or its reference evidence.
export async function saveDocument(doc: StudioDocument, expectedHead?: string) {
  const db = await database();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction('documents', 'readwrite');
    const store = tx.objectStore('documents');
    const prior = store.get(doc.project.id);
    let conflict = false;
    prior.onsuccess = () => {
      const previous: StudioDocument | undefined = prior.result;
      if (previous?.project.snapshots.at(-1)?.id !== expectedHead) {
        conflict = true;
        tx.abort();
      } else store.put(doc, doc.project.id);
    };
    tx.oncomplete = () => resolve();
    tx.onabort = tx.onerror = () =>
      reject(
        conflict
          ? new Error('此工程已在其他窗口更新，请重新载入后再修改。')
          : tx.error || new Error('本机存储失败，请检查磁盘空间。'),
      );
  });
}

export const canvasModelKey = (sessionId: string, files: string[] = []) =>
  JSON.stringify([sessionId, [...files].sort()]);

/** Clearing a chat unpins its cards, not the reusable models in the asset library. */
export async function detachPrimitiveSession(sessionId: string) {
  const prefix = '[' + JSON.stringify(sessionId) + ',';
  const db = await database();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('canvasCards', 'readwrite');
    tx.objectStore('canvasCards').delete(
      IDBKeyRange.bound(prefix, prefix + '\uffff'),
    );
    tx.oncomplete = () => resolve();
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
  window.dispatchEvent(
    new CustomEvent('adify:primitive-session-cleared', { detail: prefix }),
  );
}

export async function loadCanvasDocument(
  key: string,
): Promise<StudioDocument | null> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['canvasCards', 'documents']);
    const binding = tx.objectStore('canvasCards').get(key);
    binding.onsuccess = () => {
      if (!binding.result) {
        resolve(null);
        return;
      }
      const read = tx.objectStore('documents').get(binding.result);
      read.onsuccess = () => {
        try {
          resolve(parseDocument(read.result));
        } catch (error) {
          reject(error);
        }
      };
    };
    tx.onerror = () => reject(tx.error);
  });
}

export const recentCaseKey = (slot: string, caseId: string) =>
  slot + '.case.' + caseId;
// Bind a new or existing document to the canvas and save the first snapshot atomically.
export async function attachCanvasDocument(
  key: string,
  doc: StudioDocument,
  create: boolean,
  original?: StudioDocument,
  rememberCases = false,
) {
  const db = await database();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['documents', 'canvasCards'], 'readwrite');
    const documents = tx.objectStore('documents');
    // Keep the unedited starter available in the library when deriving its first copy.
    if (original) documents.add(original, original.project.id);
    if (create) documents.add(doc, doc.project.id);
    else {
      const check = documents.count(doc.project.id);
      check.onsuccess = () => {
        if (!check.result) tx.abort();
      };
    }
    const bindings = tx.objectStore('canvasCards');
    bindings.put(doc.project.id, key);
    if (rememberCases)
      for (const item of [original, doc]) {
        if (item?.caseId)
          bindings.put(item.project.id, recentCaseKey(key, item.caseId));
      }
    tx.oncomplete = () => resolve();
    tx.onabort = tx.onerror = () =>
      reject(tx.error || new Error('无法将工程保存到画布。'));
  });
}
