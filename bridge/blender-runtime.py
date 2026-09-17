"""Adify's per-document Blender bridge. All bpy operations run on the main thread."""
import bpy
import hashlib
import json
import math
import os
import queue
import socket
import threading
import time
import uuid
from mathutils import Vector

MODEL_FILE = os.environ['ADIFY_BLENDER_FILE']
TOKEN = os.environ['ADIFY_BLENDER_TOKEN']
READY_FILE = MODEL_FILE + '.ready.json'
PREVIEW_FILE = MODEL_FILE + '.preview.json'
DOCUMENT_ID = str(uuid.uuid4())
commands = queue.Queue(maxsize=64)


def atomic_json(file, value):
    with open(file + '.tmp', 'w', encoding='utf-8') as stream:
        json.dump(value, stream, ensure_ascii=False, allow_nan=False, separators=(',', ':'))
    os.replace(file + '.tmp', file)


def object_id(obj):
    if 'adify_id' not in obj:
        obj['adify_id'] = str(uuid.uuid4())
    return obj['adify_id']


def info(obj):
    points = [obj.matrix_world @ Vector(corner) for corner in obj.bound_box]
    return {'id': object_id(obj), 'name': obj.name, 'type': obj.type,
            'location': list(obj.location), 'dimensions': list(obj.dimensions),
            'bounds': [[min(p[i] for p in points) for i in range(3)],
                       [max(p[i] for p in points) for i in range(3)]]}


def find_object(identifier):
    for obj in bpy.context.scene.objects:
        if obj.get('adify_id') == identifier:
            return obj
    raise ValueError('Object ID not found in this task document')


def vector(value, default, positive=False):
    result = default if value is None else value
    if not isinstance(result, (list, tuple)) or len(result) != 3:
        raise ValueError('Expected a three-number vector')
    if any(isinstance(n, bool) or not isinstance(n, (float, int)) or not math.isfinite(n) or abs(n) > 100000 or (positive and n <= 0) for n in result):
        raise ValueError('Invalid vector values')
    return result


def appearance(obj, args):
    if 'color' in args:
        color = vector(args['color'], [0.7, 0.7, 0.7])
        if any(c < 0 or c > 1 for c in color):
            raise ValueError('Color components must be between 0 and 1')
        material = obj.active_material
        if material is None:
            material = bpy.data.materials.new(obj.name + ' material')
            obj.data.materials.append(material)
        material.diffuse_color = (*color, 1)
        material.use_nodes = True
        shader = material.node_tree.nodes.get('Principled BSDF')
        if shader:
            shader.inputs['Base Color'].default_value = (*color, 1)
        obj.color = (*color, 1)
    if args.get('smooth') and obj.type == 'MESH':
        for polygon in obj.data.polygons:
            polygon.use_smooth = True


def create_object(args):
    if len(bpy.context.scene.objects) >= 300:
        raise ValueError('The document object limit is 300')
    kind = args['type']
    location = vector(args.get('location'), [0, 0, 0])
    dimensions = vector(args.get('dimensions'), [1, 1, 1], positive=True)
    rotation = vector(args.get('rotation'), [0, 0, 0])
    name = args['name']
    if not isinstance(name, str) or not name.strip() or len(name) > 120:
        raise ValueError('Name must contain 1–120 characters')
    if kind == 'MESH':
        vertices, faces = args.get('vertices', []), args.get('faces', [])
        if not 3 <= len(vertices) <= 20000 or not 1 <= len(faces) <= 20000:
            raise ValueError('Custom mesh must have 3–20000 vertices and 1–20000 faces')
        for vertex in vertices:
            vector(vertex, None)
        for face in faces:
            if not 3 <= len(face) <= 64 or any(type(i) is not int or i < 0 or i >= len(vertices) for i in face):
                raise ValueError('Invalid mesh face indices')
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(vertices, [], faces)
        mesh.update()
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        obj.location = location
    else:
        operators = {'BOX': bpy.ops.mesh.primitive_cube_add,
                     'SPHERE': bpy.ops.mesh.primitive_uv_sphere_add,
                     'CYLINDER': bpy.ops.mesh.primitive_cylinder_add,
                     'CONE': bpy.ops.mesh.primitive_cone_add,
                     'TORUS': bpy.ops.mesh.primitive_torus_add}
        if kind not in operators:
            raise ValueError('Unsupported primitive')
        operators[kind](location=location)
        obj = bpy.context.object
        obj.name = name
        obj.dimensions = dimensions
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    obj.rotation_euler = [math.radians(n) for n in rotation]
    appearance(obj, args)
    bpy.context.view_layer.update()
    return {'success': True, **info(obj)}


def modify_object(args):
    obj = find_object(args['id'])
    if 'location' in args:
        obj.location = vector(args['location'], None)
    if 'rotation' in args:
        obj.rotation_euler = [math.radians(n) for n in vector(args['rotation'], None)]
    if 'dimensions' in args:
        obj.dimensions = vector(args['dimensions'], None, positive=True)
    appearance(obj, args)
    modifier = args.get('modifier')
    if modifier:
        if len(obj.modifiers) >= 8:
            raise ValueError('Object modifier limit reached')
        kind = modifier['type']
        if kind == 'BEVEL':
            width = modifier.get('width', 0.05)
            if not isinstance(width, (int, float)) or not 0 < width <= 100:
                raise ValueError('Invalid bevel width')
            mod = obj.modifiers.new('Adify bevel', 'BEVEL')
            mod.width, mod.segments = width, 3
        elif kind == 'SUBSURF':
            level = modifier.get('levels', 1)
            if type(level) is not int or not 1 <= level <= 2:
                raise ValueError('Subdivision level must be 1 or 2')
            mod = obj.modifiers.new('Adify subdivision', 'SUBSURF')
            mod.levels = mod.render_levels = level
        elif kind == 'BOOLEAN':
            target = find_object(modifier['targetId'])
            operation = modifier.get('operation', 'DIFFERENCE')
            if target == obj or operation not in ('DIFFERENCE', 'UNION', 'INTERSECT'):
                raise ValueError('Invalid boolean target or operation')
            mod = obj.modifiers.new('Adify boolean', 'BOOLEAN')
            mod.object, mod.operation = target, operation
            target.hide_set(True)
            target.hide_render = True
        else:
            raise ValueError('Unsupported modifier')
    bpy.context.view_layer.update()
    return {'success': True, **info(obj)}


def snapshot():
    depsgraph = bpy.context.evaluated_depsgraph_get()
    objects, skipped, vertex_count = [], [], 0
    for obj in bpy.context.scene.objects:
        if obj.hide_get() or obj.type in ('CAMERA', 'LIGHT'):
            continue
        evaluated, mesh = obj.evaluated_get(depsgraph), None
        try:
            mesh = evaluated.to_mesh()
            if not mesh or not len(mesh.vertices):
                skipped.append({'id': object_id(obj), 'reason': 'No display mesh'})
                continue
            if vertex_count + len(mesh.vertices) > 250000:
                skipped.append({'id': object_id(obj), 'reason': 'Preview vertex limit'})
                continue
            mesh.calc_loop_triangles()
            positions = [float(v) for vertex in mesh.vertices for v in (evaluated.matrix_world @ vertex.co)]
            indices = [int(v) for triangle in mesh.loop_triangles for v in triangle.vertices]
            color = obj.active_material.diffuse_color[:3] if obj.active_material else obj.color[:3]
            item = {'id': object_id(obj), 'name': obj.name, 'kind': 'mesh', 'positions': positions,
                    'indices': indices, 'color': [round(max(0, min(1, c)) * 255) for c in color]}
            item['revision'] = hashlib.sha256(json.dumps(item).encode()).hexdigest()
            objects.append(item)
            vertex_count += len(mesh.vertices)
        except Exception as error:
            skipped.append({'id': object_id(obj), 'reason': str(error)[:160]})
        finally:
            if mesh is not None:
                evaluated.to_mesh_clear()
    data = {'documentId': DOCUMENT_ID, 'name': os.path.basename(MODEL_FILE), 'units': 'Meters',
            'objects': objects, 'skipped': skipped, 'vertexCount': vertex_count}
    data['revision'] = hashlib.sha256(json.dumps(data).encode()).hexdigest()
    return data


def persist(save=True):
    if bpy.data.filepath and os.path.normcase(bpy.data.filepath) != os.path.normcase(MODEL_FILE):
        raise ValueError('The task window opened another document; modeling has stopped')
    if save:
        bpy.ops.wm.save_as_mainfile(filepath=MODEL_FILE, check_existing=False)
    data = snapshot()
    atomic_json(PREVIEW_FILE, data)
    return data


def dispatch(command):
    if command.get('token') != TOKEN:
        raise ValueError('Unauthorized document connection')
    if os.path.normcase(bpy.data.filepath) != os.path.normcase(MODEL_FILE):
        raise ValueError('The task window opened another document; modeling has stopped')
    name, args = command.get('name'), command.get('arguments', {})
    if name == 'get_document_summary':
        return {'documentId': DOCUMENT_ID, 'file': os.path.basename(MODEL_FILE), 'units': 'Meters',
                'object_count': len(bpy.context.scene.objects), 'objects': [info(obj) for obj in bpy.context.scene.objects]}
    if name == 'get_object_info':
        return info(find_object(args['id']))
    if name in ('create_object', 'modify_object'):
        # Even a partially failed operator must be saved and reflected in the preview.
        try:
            return create_object(args) if name == 'create_object' else modify_object(args)
        finally:
            persist()
    if name == 'save_document':
        data = persist()
        return {'saved': True, 'object_count': len(bpy.context.scene.objects), 'revision': data['revision']}
    raise ValueError('Unsupported modeling command')


def handle_client(client):
    with client:
        client.settimeout(90)
        data = b''
        try:
            while b'\n' not in data:
                chunk = client.recv(65536)
                if not chunk:
                    return
                data += chunk
                if len(data) > 4 * 1024 * 1024:
                    raise ValueError('Command too large')
            command = json.loads(data.split(b'\n', 1)[0])
            response = queue.Queue(maxsize=1)
            commands.put_nowait((command, response))
            result = response.get(timeout=85)
            client.sendall((json.dumps(result, ensure_ascii=False, allow_nan=False) + '\n').encode())
        except Exception:
            return


listener = socket.socket()
listener.bind(('127.0.0.1', 0))
listener.listen(8)


def serve():
    while True:
        try:
            client, _ = listener.accept()
        except OSError:
            return
        threading.Thread(target=handle_client, args=(client,), daemon=True).start()


# --factory-startup gives this process its own scene; never touch another Blender window.
for existing in list(bpy.data.objects):
    bpy.data.objects.remove(existing, do_unlink=True)
bpy.context.scene.unit_settings.system = 'METRIC'
bpy.context.scene.unit_settings.scale_length = 1
bpy.context.preferences.filepaths.save_version = 0
persist()
atomic_json(READY_FILE, {'port': listener.getsockname()[1], 'documentId': DOCUMENT_ID})
threading.Thread(target=serve, daemon=True).start()
last_preview = time.monotonic()


def tick():
    global last_preview
    try:
        command, response = commands.get_nowait()
    except queue.Empty:
        if time.monotonic() - last_preview > 1:
            try:
                persist(save=False)
            except Exception as error:
                print('Adify preview:', error)
            last_preview = time.monotonic()
        return 0.1
    try:
        response.put({'result': dispatch(command)})
    except Exception as error:
        response.put({'error': str(error), 'mutationFailed': command.get('name') in ('create_object', 'modify_object')})
    last_preview = time.monotonic()
    return 0.1


bpy.app.timers.register(tick, persistent=True)
