"""Adify's per-document Blender bridge. All bpy operations run on the main thread."""
import bpy
import hashlib
from itertools import islice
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
OPEN_EXISTING = os.environ.get('ADIFY_BLENDER_EXISTING') == '1'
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
    result = {'id': object_id(obj), 'name': obj.name, 'type': obj.type,
              'location': list(obj.location), 'dimensions': list(obj.dimensions),
              'bounds': [[min(p[i] for p in points) for i in range(3)],
                         [max(p[i] for p in points) for i in range(3)]],
              'modifiers': [modifier.type for modifier in obj.modifiers]}
    if obj.parent:
        result['parentId'] = object_id(obj.parent)
    if obj.type == 'ARMATURE':
        result['bones'] = [bone.name for bone in obj.data.bones]
    if obj.get('adify_keyframe_count'):
        result['animation'] = {'keyframes': int(obj['adify_keyframe_count']),
                               'frame_start': int(obj.get('adify_frame_start', 1)),
                               'frame_end': int(obj.get('adify_frame_end', 250))}
    cloth = next((modifier for modifier in obj.modifiers if modifier.type == 'CLOTH'), None)
    if cloth:
        result['cloth'] = {'configured': True, 'baked': bool(cloth.point_cache.is_baked),
                           'frame_start': int(cloth.point_cache.frame_start),
                           'frame_end': int(cloth.point_cache.frame_end)}
    return result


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


def finite_number(value, label, minimum=None, maximum=None, integer=False):
    valid_type = type(value) is int if integer else isinstance(value, (float, int)) and not isinstance(value, bool)
    if not valid_type or not math.isfinite(value):
        raise ValueError(label + ' must be a finite ' + ('integer' if integer else 'number'))
    if minimum is not None and value < minimum or maximum is not None and value > maximum:
        raise ValueError(label + ' is outside the supported range')
    return value


def activate_object(obj):
    if bpy.context.object and bpy.context.object.mode != 'OBJECT':
        bpy.ops.object.mode_set(mode='OBJECT')
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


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


def create_armature(args):
    if len(bpy.context.scene.objects) >= 300:
        raise ValueError('The document object limit is 300')
    name = args.get('name')
    bones = args.get('bones')
    if not isinstance(name, str) or not name.strip() or len(name) > 120:
        raise ValueError('Name must contain 1–120 characters')
    if not isinstance(bones, list) or not 1 <= len(bones) <= 128:
        raise ValueError('Armature must have 1–128 bones')
    names = set()
    validated = []
    for item in bones:
        if not isinstance(item, dict):
            raise ValueError('Each bone must be an object')
        bone_name = item.get('name')
        if not isinstance(bone_name, str) or not bone_name.strip() or len(bone_name) > 80 or bone_name in names:
            raise ValueError('Bone names must be unique and contain 1–80 characters')
        head = vector(item.get('head'), None)
        tail = vector(item.get('tail'), None)
        if (Vector(tail) - Vector(head)).length < 0.0001:
            raise ValueError('Bone head and tail must differ by at least 0.0001 meters')
        parent = item.get('parent')
        if parent is not None and (not isinstance(parent, str) or not parent.strip() or len(parent) > 80):
            raise ValueError('Invalid parent bone name')
        if 'connected' in item and not isinstance(item['connected'], bool):
            raise ValueError('connected must be boolean')
        names.add(bone_name)
        validated.append((item, head, tail))
    for item, _, _ in validated:
        if item.get('parent') is not None and item['parent'] not in names:
            raise ValueError('Parent bone is not present in this armature')
        if item.get('parent') == item['name']:
            raise ValueError('A bone cannot parent itself')
    location = vector(args.get('location'), [0, 0, 0])
    rotation = vector(args.get('rotation'), [0, 0, 0])
    display = args.get('display', 'OCTAHEDRAL')
    if display not in ('OCTAHEDRAL', 'STICK', 'BBONE', 'ENVELOPE', 'WIRE'):
        raise ValueError('Unsupported armature display type')
    armature = bpy.data.armatures.new(name + ' data')
    obj = bpy.data.objects.new(name, armature)
    bpy.context.collection.objects.link(obj)
    obj.location = location
    obj.rotation_euler = [math.radians(value) for value in rotation]
    obj.show_in_front = True
    obj.data.display_type = display
    activate_object(obj)
    try:
        bpy.ops.object.mode_set(mode='EDIT')
        created = {}
        for item, head, tail in validated:
            edit_bone = armature.edit_bones.new(item['name'])
            edit_bone.head, edit_bone.tail = head, tail
            created[item['name']] = edit_bone
        for item, _, _ in validated:
            parent_name = item.get('parent')
            if parent_name:
                created[item['name']].parent = created[parent_name]
                created[item['name']].use_connect = bool(item.get('connected', False))
    finally:
        if bpy.context.object == obj and obj.mode != 'OBJECT':
            bpy.ops.object.mode_set(mode='OBJECT')
    bpy.context.view_layer.update()
    return {'success': True, **info(obj)}


def bind_to_armature(args):
    armature = find_object(args.get('armatureId'))
    if armature.type != 'ARMATURE':
        raise ValueError('armatureId must identify an armature object')
    mesh_ids = args.get('meshIds')
    if not isinstance(mesh_ids, list) or not 1 <= len(mesh_ids) <= 64 or len(set(mesh_ids)) != len(mesh_ids):
        raise ValueError('meshIds must contain 1–64 unique object IDs')
    meshes = [find_object(identifier) for identifier in mesh_ids]
    if any(obj.type != 'MESH' for obj in meshes):
        raise ValueError('Every bound object must be a mesh')
    if armature in meshes:
        raise ValueError('The armature cannot be bound as a mesh')
    method = args.get('method', 'AUTOMATIC')
    operator_type = {'AUTOMATIC': 'ARMATURE_AUTO', 'ENVELOPE': 'ARMATURE_ENVELOPE', 'EMPTY': 'ARMATURE_NAME'}.get(method)
    if operator_type is None:
        raise ValueError('Unsupported armature binding method')
    for mesh in meshes:
        activate_object(armature)
        mesh.select_set(True)
        result = bpy.ops.object.parent_set(type=operator_type)
        if 'FINISHED' not in result:
            raise ValueError('Blender could not bind mesh ' + mesh.name)
    bpy.context.view_layer.update()
    return {'success': True, 'armatureId': object_id(armature), 'meshIds': [object_id(obj) for obj in meshes],
            'method': method, 'mesh_count': len(meshes)}


def action_fcurves(action):
    if hasattr(action, 'fcurves'):
        return list(action.fcurves)
    curves = []
    for layer in action.layers:
        for strip in layer.strips:
            if strip.type == 'KEYFRAME':
                for channelbag in strip.channelbags:
                    curves.extend(channelbag.fcurves)
    return curves


def set_keyframes(args):
    obj = find_object(args.get('targetId'))
    keyframes = args.get('keyframes')
    if not isinstance(keyframes, list) or not 1 <= len(keyframes) <= 512:
        raise ValueError('keyframes must contain 1–512 entries')
    interpolation = args.get('interpolation', 'BEZIER')
    if interpolation not in ('BEZIER', 'LINEAR', 'CONSTANT'):
        raise ValueError('Unsupported keyframe interpolation')
    if args.get('clearExisting'):
        obj.animation_data_clear()
        obj['adify_keyframe_count'] = 0
    scene = bpy.context.scene
    if 'fps' in args:
        scene.render.fps = finite_number(args['fps'], 'fps', 1, 120, integer=True)
    validated = []
    for item in keyframes:
        if not isinstance(item, dict):
            raise ValueError('Each keyframe must be an object')
        frame = finite_number(item.get('frame'), 'frame', 0, 10000, integer=True)
        bone_name = item.get('bone')
        if bone_name is not None:
            if obj.type != 'ARMATURE' or not isinstance(bone_name, str) or obj.pose.bones.get(bone_name) is None:
                raise ValueError('Pose bone not found on target armature')
        paths = [path for path in ('location', 'rotation', 'scale') if path in item]
        if not paths:
            raise ValueError('Each keyframe needs location, rotation or scale')
        values = {path: vector(item[path], None) for path in paths}
        validated.append((frame, bone_name, values))
    minimum_frame = min(item[0] for item in validated)
    maximum_frame = max(item[0] for item in validated)
    first_animation = not bool(scene.get('adify_animation_configured'))
    frame_start = args.get('frameStart', minimum_frame if first_animation else min(scene.frame_start, minimum_frame))
    frame_end = args.get('frameEnd', maximum_frame if first_animation else max(scene.frame_end, maximum_frame))
    frame_start = finite_number(frame_start, 'frameStart', 0, 10000, integer=True)
    frame_end = finite_number(frame_end, 'frameEnd', 0, 10000, integer=True)
    if frame_end < frame_start or minimum_frame < frame_start or maximum_frame > frame_end:
        raise ValueError('Playback range must contain every keyframe')
    scene.frame_start, scene.frame_end = frame_start, frame_end
    scene['adify_animation_configured'] = True
    inserted = 0
    for frame, bone_name, values in validated:
        scene.frame_set(frame)
        target = obj.pose.bones[bone_name] if bone_name else obj
        if 'location' in values:
            target.location = values['location']
            if not target.keyframe_insert(data_path='location', frame=frame, group=bone_name or 'Object'):
                raise ValueError('Could not insert location keyframe')
        if 'rotation' in values:
            target.rotation_mode = 'XYZ'
            target.rotation_euler = [math.radians(value) for value in values['rotation']]
            if not target.keyframe_insert(data_path='rotation_euler', frame=frame, group=bone_name or 'Object'):
                raise ValueError('Could not insert rotation keyframe')
        if 'scale' in values:
            target.scale = values['scale']
            if not target.keyframe_insert(data_path='scale', frame=frame, group=bone_name or 'Object'):
                raise ValueError('Could not insert scale keyframe')
        inserted += 1
    action = obj.animation_data.action if obj.animation_data else None
    try:
        for curve in action_fcurves(action) if action else []:
            for point in curve.keyframe_points:
                if any(abs(point.co.x - frame) < 0.001 for frame, _, _ in validated):
                    point.interpolation = interpolation
    except (AttributeError, RuntimeError):
        pass
    obj['adify_keyframe_count'] = int(obj.get('adify_keyframe_count', 0)) + inserted
    obj['adify_frame_start'], obj['adify_frame_end'] = frame_start, frame_end
    preview_frame = finite_number(args.get('previewFrame', frame_start), 'previewFrame', frame_start, frame_end, integer=True)
    scene.frame_set(preview_frame)
    bpy.context.view_layer.update()
    return {'success': True, 'id': object_id(obj), 'inserted': inserted, 'frame_start': frame_start,
            'frame_end': frame_end, 'fps': scene.render.fps, 'preview_frame': preview_frame}


def cache_override(obj, modifier):
    return bpy.context.temp_override(scene=bpy.context.scene, active_object=obj, object=obj,
                                     point_cache=modifier.point_cache)


def free_cloth_cache(obj, modifier):
    if modifier.point_cache.is_baked:
        activate_object(obj)
        with cache_override(obj, modifier):
            result = bpy.ops.ptcache.free_bake()
        if 'FINISHED' not in result:
            raise ValueError('Could not clear the existing cloth bake')


def configure_cloth(args):
    obj = find_object(args.get('id'))
    if obj.type != 'MESH':
        raise ValueError('Cloth can only be configured on a mesh')
    modifier = next((item for item in obj.modifiers if item.type == 'CLOTH'), None)
    if modifier:
        free_cloth_cache(obj, modifier)
    elif len(obj.modifiers) >= 8:
        raise ValueError('Object modifier limit reached')
    else:
        modifier = obj.modifiers.new('Adify cloth', 'CLOTH')
    settings = modifier.settings
    scalar_settings = {
        'quality': ('quality', 1, 30, True),
        'mass': ('mass', 0.000001, 100, False),
        'airDamping': ('air_damping', 0, 10, False),
        'tensionStiffness': ('tension_stiffness', 0, 10000, False),
        'compressionStiffness': ('compression_stiffness', 0, 10000, False),
        'shearStiffness': ('shear_stiffness', 0, 10000, False),
        'bendingStiffness': ('bending_stiffness', 0, 10000, False),
    }
    for argument, (attribute, minimum, maximum, integer) in scalar_settings.items():
        if argument in args:
            setattr(settings, attribute, finite_number(args[argument], argument, minimum, maximum, integer=integer))
    if 'damping' in args:
        damping = finite_number(args['damping'], 'damping', 0, 50)
        for attribute in ('tension_damping', 'compression_damping', 'shear_damping', 'bending_damping'):
            if hasattr(settings, attribute):
                setattr(settings, attribute, damping)
    if 'selfCollision' in args:
        if not isinstance(args['selfCollision'], bool):
            raise ValueError('selfCollision must be boolean')
        modifier.collision_settings.use_self_collision = args['selfCollision']
    if 'pinVertices' in args:
        indices = args['pinVertices']
        if not isinstance(indices, list) or len(indices) > 20000 or len(set(indices)) != len(indices) or any(type(index) is not int or index < 0 or index >= len(obj.data.vertices) for index in indices):
            raise ValueError('pinVertices contains invalid mesh vertex indices')
        group = obj.vertex_groups.get('Adify cloth pin') or obj.vertex_groups.new(name='Adify cloth pin')
        if len(obj.data.vertices):
            group.remove(range(len(obj.data.vertices)))
        if indices:
            group.add(indices, 1.0, 'REPLACE')
            settings.vertex_group_mass = group.name
        else:
            settings.vertex_group_mass = ''
    collision_ids = args.get('collisionIds', [])
    if not isinstance(collision_ids, list) or len(collision_ids) > 64 or len(set(collision_ids)) != len(collision_ids):
        raise ValueError('collisionIds must contain unique object IDs')
    collisions = [find_object(identifier) for identifier in collision_ids]
    if obj in collisions:
        raise ValueError('A cloth mesh cannot be its own collision object')
    for collision in collisions:
        if not any(item.type == 'COLLISION' for item in collision.modifiers):
            if len(collision.modifiers) >= 8:
                raise ValueError('Collision object modifier limit reached')
            collision.modifiers.new('Adify collision', 'COLLISION')
    cache = modifier.point_cache
    frame_start = finite_number(args.get('frameStart', bpy.context.scene.frame_start), 'frameStart', 0, 10000, integer=True)
    frame_end = finite_number(args.get('frameEnd', bpy.context.scene.frame_end), 'frameEnd', 0, 10000, integer=True)
    if frame_end <= frame_start or frame_end - frame_start > 500:
        raise ValueError('Cloth cache range must span 1–500 frames')
    cache.frame_start, cache.frame_end = frame_start, frame_end
    bpy.context.scene.frame_start = min(bpy.context.scene.frame_start, frame_start)
    bpy.context.scene.frame_end = max(bpy.context.scene.frame_end, frame_end)
    bpy.context.scene.frame_set(frame_start)
    bpy.context.view_layer.update()
    return {'success': True, 'id': object_id(obj), 'pin_count': len(args.get('pinVertices', [])),
            'collisionIds': [object_id(item) for item in collisions], 'frame_start': frame_start,
            'frame_end': frame_end, 'baked': False}


def bake_cloth(args):
    obj = find_object(args.get('id'))
    modifier = next((item for item in obj.modifiers if item.type == 'CLOTH'), None)
    if modifier is None:
        raise ValueError('The target mesh has no cloth modifier')
    cache = modifier.point_cache
    free_cloth_cache(obj, modifier)
    frame_start = finite_number(args.get('frameStart', cache.frame_start), 'frameStart', 0, 10000, integer=True)
    frame_end = finite_number(args.get('frameEnd', cache.frame_end), 'frameEnd', 0, 10000, integer=True)
    if frame_end <= frame_start or frame_end - frame_start > 500:
        raise ValueError('Cloth bake range must span 1–500 frames')
    cache.frame_start, cache.frame_end = frame_start, frame_end
    scene = bpy.context.scene
    scene.frame_start, scene.frame_end = min(scene.frame_start, frame_start), max(scene.frame_end, frame_end)
    scene.frame_set(frame_start)
    activate_object(obj)
    with cache_override(obj, modifier):
        result = bpy.ops.ptcache.bake(bake=True)
    if 'FINISHED' not in result or not cache.is_baked:
        raise ValueError('Blender did not finish the cloth bake')
    preview_frame = finite_number(args.get('previewFrame', frame_end), 'previewFrame', frame_start, frame_end, integer=True)
    scene.frame_set(preview_frame)
    bpy.context.view_layer.update()
    return {'success': True, 'id': object_id(obj), 'baked': True, 'frame_start': frame_start,
            'frame_end': frame_end, 'preview_frame': preview_frame}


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


def scene_info():
    """Read Blender MCP's compact scene summary without assigning object IDs.

    Adapted from the archived Blender MCP 1.9.1 get_scene_info interface.
    Copyright (c) 2025 Siddharth Ahuja. See licenses/blender-mcp/LICENSE.
    """
    scene = bpy.context.scene
    return {
        'name': scene.name,
        'object_count': len(scene.objects),
        'materials_count': len(bpy.data.materials),
        'objects': [
            {'name': obj.name, 'type': obj.type,
             'location': [round(float(value), 2) for value in obj.location]}
            for obj in islice(scene.objects, 10)
        ],
    }


def dispatch(command):
    if command.get('token') != TOKEN:
        raise ValueError('Unauthorized document connection')
    if os.path.normcase(bpy.data.filepath) != os.path.normcase(MODEL_FILE):
        raise ValueError('The task window opened another document; modeling has stopped')
    name, args = command.get('name'), command.get('arguments', {})
    if name == 'get_scene_info':
        return scene_info()
    if name == 'get_document_summary':
        return {'documentId': DOCUMENT_ID, 'file': os.path.basename(MODEL_FILE), 'units': 'Meters',
                'object_count': len(bpy.context.scene.objects), 'objects': [info(obj) for obj in bpy.context.scene.objects]}
    if name == 'get_object_info':
        return info(find_object(args['id']))
    mutations = {
        'create_object': create_object,
        'modify_object': modify_object,
        'create_armature': create_armature,
        'bind_to_armature': bind_to_armature,
        'set_keyframes': set_keyframes,
        'configure_cloth': configure_cloth,
        'bake_cloth': bake_cloth,
    }
    if name in mutations:
        # Even a partially failed operator must be saved and reflected in the preview.
        try:
            return mutations[name](args)
        finally:
            persist()
    if name == 'save_document':
        data = persist()
        cloth = [modifier for obj in bpy.context.scene.objects for modifier in obj.modifiers if modifier.type == 'CLOTH']
        return {'saved': True, 'object_count': len(bpy.context.scene.objects), 'revision': data['revision'],
                'animation_count': sum(1 for obj in bpy.context.scene.objects if obj.get('adify_keyframe_count')),
                'cloth_count': len(cloth), 'baked_cloth_count': sum(1 for modifier in cloth if modifier.point_cache.is_baked),
                'frame_start': bpy.context.scene.frame_start, 'frame_end': bpy.context.scene.frame_end,
                'current_frame': bpy.context.scene.frame_current}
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
            result = response.get(timeout=295 if command.get('name') == 'bake_cloth' else 85)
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


# A fresh task starts from --factory-startup. An imported library model is
# opened on Blender's command line and must be preserved for continued editing.
if OPEN_EXISTING:
    if os.path.normcase(bpy.data.filepath) != os.path.normcase(MODEL_FILE):
        raise ValueError('Blender did not open the requested model file')
else:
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
        response.put({'error': str(error), 'mutationFailed': command.get('name') in {
            'create_object', 'modify_object', 'create_armature', 'bind_to_armature',
            'set_keyframes', 'configure_cloth', 'bake_cloth'
        }})
    last_preview = time.monotonic()
    return 0.1


bpy.app.timers.register(tick, persistent=True)
