# Fixed, read-only viewport export. Never accepts user or model-generated code.
import Rhino
import rhinoscriptsyntax as rs
import scriptcontext as sc
import json

doc = sc.doc
items = []
skipped = []
vertex_count = 0
parameters = Rhino.Geometry.MeshingParameters.FastRenderMesh
for object_id in (rs.AllObjects() or []):
    obj = doc.Objects.FindId(object_id)
    if obj is None or rs.IsObjectHidden(object_id):
        continue
    if not doc.Layers[obj.Attributes.LayerIndex].IsVisible:
        continue
    geometry = obj.Geometry
    meshes = []
    owned = False
    try:
        if isinstance(geometry, Rhino.Geometry.Mesh):
            meshes = [geometry]
        elif isinstance(geometry, Rhino.Geometry.Extrusion):
            brep = geometry.ToBrep()
            try:
                meshes = Rhino.Geometry.Mesh.CreateFromBrep(brep, parameters) or []
            finally:
                brep.Dispose()
            owned = True
        elif isinstance(geometry, Rhino.Geometry.Brep):
            meshes = Rhino.Geometry.Mesh.CreateFromBrep(geometry, parameters) or []
            owned = True
        elif isinstance(geometry, Rhino.Geometry.Surface):
            brep = geometry.ToBrep()
            try:
                meshes = Rhino.Geometry.Mesh.CreateFromBrep(brep, parameters) or []
            finally:
                brep.Dispose()
            owned = True
        color = rs.ObjectColor(object_id)
        item = {"id": str(object_id), "name": str(obj.Attributes.Name or ""), "color": [int(color.R), int(color.G), int(color.B)], "positions": [], "indices": [], "kind": "mesh"}
        positions = item["positions"]
        indices = item["indices"]
        if meshes:
            size = sum(m.Vertices.Count for m in meshes)
            if vertex_count + size > 250000:
                skipped.append({"id": str(object_id), "reason": "vertex-limit"})
                continue
            for mesh in meshes:
                offset = len(positions) // 3
                for p in mesh.Vertices:
                    positions.extend([float(p.X), float(p.Y), float(p.Z)])
                for f in mesh.Faces:
                    indices.extend([int(offset + f.A), int(offset + f.B), int(offset + f.C)])
                    if f.IsQuad:
                        indices.extend([int(offset + f.A), int(offset + f.C), int(offset + f.D)])
        elif isinstance(geometry, Rhino.Geometry.Curve):
            item["kind"] = "curve"
            for i in range(65):
                p = geometry.PointAtNormalizedLength(float(i) / 64)
                positions.extend([float(p.X), float(p.Y), float(p.Z)])
        elif isinstance(geometry, Rhino.Geometry.Point):
            item["kind"] = "point"
            p = geometry.Location
            positions.extend([float(p.X), float(p.Y), float(p.Z)])
        else:
            skipped.append({"id": str(object_id), "reason": str(geometry.ObjectType)})
            continue
        vertex_count += len(positions) // 3
        items.append(item)
    except Exception as error:
        skipped.append({"id": str(object_id), "reason": str(error)})
    finally:
        if owned:
            for mesh in meshes:
                mesh.Dispose()
print(json.dumps({"documentId": str(doc.RuntimeSerialNumber), "name": doc.Name or "Untitled", "units": str(doc.ModelUnitSystem), "objects": items, "skipped": skipped, "vertexCount": vertex_count}, separators=(',', ':')))
