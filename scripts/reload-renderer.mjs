import { once } from 'node:events';

// Loading an identical URL with a fragment can be same-document navigation.
// Persistence checks must destroy JS state while retaining the workspace hash.
export async function reloadRenderer(window) {
  const loaded = once(window.webContents, 'did-finish-load');
  window.webContents.reload();
  await loaded;
}
