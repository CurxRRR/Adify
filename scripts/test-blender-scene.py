"""Run with the background Blender process created by test-blender-scene.mjs."""
import os
from pathlib import Path
import runpy
import secrets
import tempfile

import bpy

if not bpy.app.background or bpy.data.filepath:
    raise RuntimeError("Expected a fresh background document")

with tempfile.TemporaryDirectory(prefix="adify-scene-") as tmp:
    token = secrets.token_hex(32)
    model = Path(tmp, "scene.blend")
    os.environ.update(ADIFY_BLENDER_FILE=str(model), ADIFY_BLENDER_TOKEN=token,
                      ADIFY_BLENDER_EXISTING="0")
    runtime = runpy.run_path(str(Path(__file__).resolve().parents[1] / "bridge" / "blender-runtime.py"))
    dispatch = runtime["dispatch"]
    request = {"name": "get_scene_info", "token": token}
    assert dispatch(request)["objects"] == []
    scene = bpy.context.scene
    scene.name = "Adify Test"
    for index in range(12):
        obj = bpy.data.objects.new(f"Sample {index}", None)
        obj.location = (1.234, -2.567, 3)
        scene.collection.objects.link(obj)
    summary = dispatch(request)
    assert summary["name"] == scene.name and summary["object_count"] == 12
    assert summary["materials_count"] == len(bpy.data.materials)
    assert len(summary["objects"]) == 10
    assert summary["objects"][0]["location"] == [1.23, -2.57, 3.0]
    assert all("adify_id" not in obj for obj in scene.objects)
    print("PASS: Blender MCP compact summary, counts, sample limit and read-only access")
