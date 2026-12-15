"""Isolated USD BRep worker. Only validated operations are accepted over stdin.

Adify projects embed native SMLib bodies and tessellated previews. Geometry stays
in SMLib; preview arrays follow usd-brep/tools/scripts/example_generate_asset.py.
No generated Python is evaluated, and no pxr runtime is loaded into this process.
"""
import base64
import json
import math
import os
from pathlib import Path
import sys
import tempfile
import uuid


def number(value, label, minimum=-1e6, maximum=1e6):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or not minimum <= value <= maximum:
        raise ValueError(f"{label}: expected finite number in [{minimum}, {maximum}]")
    return float(value)


def vector(value, label, minimum=-1e6, maximum=1e6):
    if not isinstance(value, list) or len(value) != 3:
        raise ValueError(f"{label}: expected three numbers")
    return tuple(number(v, label, minimum, maximum) for v in value)


def read_project(file):
    if file.stat().st_size > 64 * 1024 * 1024:
        raise ValueError("BRep project exceeds 64 MB")
    project = json.loads(file.read_text(encoding="utf-8"))
    if project.get("format") != "adify-brep" or project.get("version") != 1 or project.get("units") != "Millimeters":
        raise ValueError("Unsupported Adify BRep project")
    objects = project.get("objects")
    if not isinstance(objects, list) or len(objects) > 100:
        raise ValueError("Invalid BRep object list")
    return project


def atomic_json(file, project):
    data = json.dumps(project, ensure_ascii=False, allow_nan=False)
    if len(data.encode("utf-8")) > 64 * 1024 * 1024:
        raise ValueError("BRep project exceeds 64 MB; previous saved geometry is unchanged")
    temporary = file.with_name(f".{file.name}-{uuid.uuid4().hex}.tmp")
    try:
        temporary.write_text(data, encoding="utf-8")
        os.replace(temporary, file)
    finally:
        temporary.unlink(missing_ok=True)


def describe(item):
    return {key: item[key] for key in ("id", "name", "bounds", "faces", "edges", "solid", "color") if key in item}


def main(request):
    import usd_brep as sm
    if request.get("command") == "probe":
        return {"ready": True, "kernel": "USD BRep / SMLib"}
    file = Path(request["file"]).resolve()
    if file.suffix.lower() != ".adbrep":
        raise ValueError("Expected .adbrep project")
    command = request.get("command")
    if command == "init":
        if not file.exists():
            atomic_json(file, {"format": "adify-brep", "version": 1, "units": "Millimeters", "revision": uuid.uuid4().hex, "objects": [], "history": []})
        else:
            read_project(file)
        return {"ready": True}
    project = read_project(file)
    items = project["objects"]
    args = request.get("arguments", {})
    if not isinstance(args, dict):
        raise ValueError("Tool arguments must be an object")
    if command == "get_document_summary":
        return {"object_count": len(items), "units": project["units"], "objects": [describe(item) for item in items]}
    if command == "get_object_info":
        return describe(next(item for item in items if item["id"] == args.get("id")))
    if command == "save_document":
        if not items:
            raise ValueError("The project has no solids to save")
        # Publish standard mesh USD from already tessellated SMLib geometry.
        lines = ['#usda 1.0', '(', '    defaultPrim = "Model"', '    metersPerUnit = 0.001', '    upAxis = "Z"', ')', 'def Xform "Model" {']
        for index, item in enumerate(items):
            preview = item["preview"]
            points = [tuple(preview["positions"][i:i + 3]) for i in range(0, len(preview["positions"]), 3)]
            indices = preview["indices"]
            color = tuple(c / 255 for c in item["color"])
            lines += [f'    def Mesh "part_{index}" {{', f'        string displayName = {json.dumps(item["name"], ensure_ascii=False)}', f'        point3f[] points = {points}', f'        int[] faceVertexCounts = {[3] * (len(indices) // 3)}', f'        int[] faceVertexIndices = {indices}', '        uniform token subdivisionScheme = "none"', f'        color3f[] primvars:displayColor = [{color}]', '    }']
        lines.append('}')
        output = file.with_name(file.name + ".usda")
        temporary = output.with_name(f".{output.name}-{uuid.uuid4().hex}.tmp")
        try:
            temporary.write_text('\n'.join(lines) + '\n', encoding="utf-8")
            os.replace(temporary, output)
        finally:
            temporary.unlink(missing_ok=True)
        return {"saved": True, "object_count": len(items), "export_file": output.name}
    if command not in ("create_object", "modify_object"):
        raise ValueError("Unsupported BRep tool")
    with tempfile.TemporaryDirectory(prefix="adify-brep-") as folder:
        native_file = Path(folder) / "body.smb"

        def load(item):
            native_file.write_bytes(base64.b64decode(item["native"], validate=True))
            return sm.read_brep_from_file(str(native_file))

        if command == "create_object":
            if len(items) >= 100:
                raise ValueError("BRep project supports up to 100 objects")
            origin = vector(args.get("origin", [0, 0, 0]), "origin")
            shape = args.get("type", "BOX")
            if shape == "BOX":
                dimensions = vector(args.get("dimensions"), "dimensions", 0.001)
                body = sm.create_box(origin, *dimensions)
            elif shape == "SPHERE":
                body = sm.create_sphere(origin, number(args.get("radius"), "radius", 0.001))
            elif shape == "CYLINDER":
                body = sm.create_cylinder(origin, number(args.get("radius"), "radius", 0.001), number(args.get("height"), "height", 0.001))
            elif shape == "CONE":
                body = sm.create_cone(origin, number(args.get("radius"), "radius", 0.001), number(args.get("topRadius", 0), "topRadius", 0), number(args.get("height"), "height", 0.001))
            elif shape == "TORUS":
                major = number(args.get("radius"), "radius", 0.001)
                minor = number(args.get("minorRadius"), "minorRadius", 0.001, major * 0.99)
                body = sm.create_torus(origin, major, minor)
            else:
                raise ValueError("Supported primitives: BOX, SPHERE, CYLINDER, CONE, TORUS")
            item = {"id": uuid.uuid4().hex, "name": str(args.get("name", shape))[:120], "color": [190, 205, 180]}
            items.append(item)
        else:
            item = next((item for item in items if item["id"] == args.get("id")), None)
            if not item:
                raise ValueError("Object ID does not exist")
            body = load(item)
            operation = args.get("operation")
            if operation == "translate":
                sm.translate(body, vector(args.get("translation"), "translation"))
            elif operation == "rotate":
                axis = vector(args.get("axis"), "axis")
                if sum(v * v for v in axis) < 1e-12:
                    raise ValueError("Rotation axis must not be zero")
                sm.rotate(body, vector(args.get("origin", [0, 0, 0]), "origin"), axis, number(args.get("angle"), "angle", -36000, 36000))
            elif operation == "scale":
                sm.scale_about_point(body, vector(args.get("origin", [0, 0, 0]), "origin"), vector(args.get("scale"), "scale", 0.001, 1000))
            elif operation in ("union", "difference", "intersection"):
                tool = next((other for other in items if other["id"] == args.get("toolId") and other is not item), None)
                if not tool:
                    raise ValueError("Boolean tool must be a different existing object")
                # Both arguments are freshly loaded. The consuming API owns them.
                body = getattr(sm, f"boolean_{operation}")(body, load(tool))
                if args.get("removeTool", True):
                    items.remove(tool)
            elif operation == "fillet":
                edges = body.edges()
                selection = args.get("edges")
                if selection is not None:
                    if not isinstance(selection, list) or not selection or any(type(index) is not int or not 0 <= index < len(edges) for index in selection):
                        raise ValueError("Invalid edge indices")
                    edges = [edges[index] for index in sorted(set(selection))]
                sm.fillet_edges(body, edges, radius=number(args.get("radius"), "radius", 0.001))
            elif operation != "appearance":
                raise ValueError("Unsupported BRep modification")
            if "name" in args:
                item["name"] = str(args["name"])[:120]
        if "color" in args:
            item["color"] = list(vector(args["color"], "color", 0, 255))
        if not body.is_manifold_solid():
            raise ValueError("Operation did not produce a closed solid; previous saved geometry is unchanged")
        poly = sm.tessellate(body, chord_height_tolerance=0.0, curve_angle_tolerance_deg=15.0, surface_angle_tolerance_deg=15.0)
        mesh = poly.to_mesh_arrays(face_varying_normals=True)
        points = [[float(v) for v in p] for p in mesh["points"]]
        # SMLib encodes faces as [count, i0, i1, i2, count, ...].
        packed = mesh["faces"]
        faces = []
        cursor = 0
        while cursor < len(packed):
            count = packed[cursor]
            if count != 3 or cursor + count >= len(packed):
                raise ValueError("Expected triangular SMLib tessellation")
            faces.append(packed[cursor + 1:cursor + count + 1])
            cursor += count + 1
        if not points or len(points) > 200000 or any(len(face) != 3 for face in faces):
            raise ValueError("Preview must be a non-empty triangular mesh with at most 200000 vertices")
        item["preview"] = {"positions": [v for p in points for v in p], "indices": [int(v) for face in faces for v in face]}
        item["preview"]["normals"] = [float(v) for normal in mesh["normals"] for v in normal]
        if any(not math.isfinite(v) for v in item["preview"]["positions"]) or any(v < 0 or v >= len(points) for v in item["preview"]["indices"]):
            raise ValueError("Invalid preview geometry")
        item.update({"bounds": [list(p) for p in body.bounding_box()], "faces": body.face_count(), "edges": body.edge_count(), "solid": True})
        body.write_to_file(str(native_file), ascii=False)
        item["native"] = base64.b64encode(native_file.read_bytes()).decode("ascii")
        project["revision"] = uuid.uuid4().hex
        project["history"] = (project.get("history", []) + [{"tool": command, "arguments": args, "objectId": item["id"]}])[-200:]
        atomic_json(file, project)
        return {"success": True, **describe(item), "object_count": len(items)}


if __name__ == "__main__":
    try:
        result = {"ok": True, "result": main(json.load(sys.stdin))}
    except Exception as error:
        result = {"ok": False, "error": f"{type(error).__name__}: {error}"}
    print("ADIFY_RESULT=" + json.dumps(result, ensure_ascii=True, allow_nan=False), flush=True)
