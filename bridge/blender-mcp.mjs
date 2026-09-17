import net from 'node:net';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { createSharedConnector } from './rhino-mcp.mjs';

const vector = { type: 'array', items: { type: 'number', minimum: -100000, maximum: 100000 }, minItems: 3, maxItems: 3 };
const transform = {
  location: { ...vector, description: 'Object center in world coordinates, meters.' },
  dimensions: { ...vector, items: { type: 'number', exclusiveMinimum: 0, maximum: 100000 }, description: 'Full width, depth, height in meters. For custom MESH use authored vertices.' },
  rotation: { ...vector, description: 'Euler XYZ rotation in degrees.' },
  color: { ...vector, items: { type: 'number', minimum: 0, maximum: 1 }, description: 'RGB color, each component 0–1.' },
  smooth: { type: 'boolean' },
};
const schema = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
export const blenderTools = [
  { name: 'get_document_summary', description: 'Read this Blender task document, its units and all actual object IDs, dimensions and bounds.', inputSchema: schema({}) },
  { name: 'get_object_info', description: 'Inspect an existing Blender object by its returned ID.', inputSchema: schema({ id: { type: 'string' } }, ['id']) },
  { name: 'create_object', description: 'Create one Blender object. Primitives use center and full dimensions. MESH accepts local-space vertices and polygon faces for custom geometry. Returns real object ID and bounds; saves the blend file and updates the live preview.', inputSchema: schema({
    name: { type: 'string', minLength: 1, maxLength: 120 },
    type: { type: 'string', enum: ['BOX', 'SPHERE', 'CYLINDER', 'CONE', 'TORUS', 'MESH'] },
    ...transform,
    vertices: { type: 'array', items: vector, minItems: 3, maxItems: 20000 },
    faces: { type: 'array', minItems: 1, maxItems: 20000, items: { type: 'array', minItems: 3, maxItems: 64, items: { type: 'integer', minimum: 0 } } },
  }, ['name', 'type']) },
  { name: 'modify_object', description: 'Change one object from this document by ID. Supports transforms, color, smooth shading, bevel, subdivision and boolean modifiers. A boolean hides its operand but preserves it. Saves and updates the preview.', inputSchema: schema({
    id: { type: 'string' }, ...transform,
    modifier: schema({ type: { type: 'string', enum: ['BEVEL', 'SUBSURF', 'BOOLEAN'] }, width: { type: 'number', exclusiveMinimum: 0, maximum: 100 }, levels: { type: 'integer', minimum: 1, maximum: 2 }, targetId: { type: 'string' }, operation: { type: 'string', enum: ['DIFFERENCE', 'UNION', 'INTERSECT'] } }, ['type']),
  }, ['id']) },
  { name: 'save_document', description: 'Save and verify the Blender task document and its preview.', inputSchema: schema({}) },
];

export function sendBlenderCommand(endpoint, name, args, options = 90000) {
  return new Promise((resolve, reject) => {
    const { timeout = 90000, signal } = typeof options === 'number' ? { timeout: options } : options;
    signal?.throwIfAborted();
    if (!Number.isFinite(timeout) || timeout <= 0) throw new RangeError('Blender timeout must be positive');
    // Serialize before allocating a socket: invalid arguments cannot leak an
    // unhandled connection or send a partially serialized mutation.
    const command = JSON.stringify({ token: endpoint.token, name, arguments: args }) + '\n';
    const socket = new net.Socket();
    const chunks = [];
    let bytes = 0, settled = false;
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      signal?.removeEventListener('abort', onAbort);
      socket.destroy();
      if (error) reject(error); else resolve(result);
    };
    const onAbort = () => finish(new Error('Blender command cancelled; outcome unknown', { cause: signal.reason }));
    socket.setEncoding('utf8');
    socket.setNoDelay(true);
    socket.once('connect', () => socket.write(command));
    socket.on('data', chunk => {
      const text = chunk.toString();
      const newline = text.indexOf('\n');
      const part = newline < 0 ? text : text.slice(0, newline);
      bytes += Buffer.byteLength(part, 'utf8');
      if (bytes > 8 * 1024 * 1024) return finish(new Error('Blender response exceeds limit'));
      chunks.push(part);
      if (newline < 0) return;
      try {
        const response = JSON.parse(chunks.join(''));
        if (!response || typeof response !== 'object' || Array.isArray(response) || !('result' in response || 'error' in response)) throw new Error('Invalid response envelope');
        finish(null, response);
      }
      catch { finish(new Error('Invalid Blender response')); }
    });
    socket.once('error', error => finish(error));
    socket.once('close', () => finish(new Error('Blender connection closed; outcome unknown')));
    // This is a total deadline; a trickle of incomplete data cannot extend it.
    const deadline = setTimeout(() => finish(new Error('Blender command timed out; outcome unknown')), timeout);
    signal?.addEventListener('abort', onAbort, { once: true });
    try { socket.connect({ host: '127.0.0.1', port: endpoint.port }); }
    catch (error) { finish(error); }
  });
}

// Use real MCP discovery and calls, with an embedded server to avoid another Python installation.
export async function connectBlenderMcp(endpoint, { signal } = {}) {
  signal?.throwIfAborted();
  // oxlint-disable-next-line typescript/no-deprecated -- This adapter exposes the same raw JSON schemas to MCP discovery and the planner.
  const server = new Server({ name: 'adify-blender-mcp', version: '1.0.0' }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: blenderTools }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }, { signal }) => {
    if (!blenderTools.some(tool => tool.name === params.name)) throw new Error('Unknown Blender tool');
    let response;
    try { response = await sendBlenderCommand(endpoint, params.name, params.arguments || {}, { signal }); }
    catch (error) { return { isError: true, content: [{ type: 'text', text: JSON.stringify({ outcomeUnknown: true, error: error.message }) }] }; }
    return { isError: Boolean(response.error), content: [{ type: 'text', text: JSON.stringify(response.error ? response : response.result) }] };
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'adify-blender-agent', version: '1.0.0' });
  const close = async () => { await Promise.allSettled([client.close(), server.close()]); };
  const controller = new AbortController();
  const onAbort = () => controller.abort(signal.reason);
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    await server.connect(serverTransport);
    await client.connect(clientTransport, { timeout: 10000, signal: controller.signal });
    const { tools } = await client.listTools({}, { timeout: 10000, signal: controller.signal });
    // Apply the same ordered dispatch and cancellation cleanup to Blender.
    return await createSharedConnector(async () => ({ tools,
      call: (name, args, options = {}) => client.callTool({ name, arguments: args }, undefined, { timeout: 95000, ...options }), close,
    }))();
  } catch (error) {
    await close();
    throw error;
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
}
