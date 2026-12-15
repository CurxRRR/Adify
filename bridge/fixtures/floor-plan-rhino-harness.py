"""Execute the fixed renderer against a small, in-memory Rhino API double.

This checks the Python branch, metre/document/mm conversions and readback
failures without opening or mutating the user's Rhino document.
"""
import json
import math
import sys
import types

request = json.load(sys.stdin)
objects, layers, styles = {}, {}, {}
rs = types.ModuleType('rhinoscriptsyntax')
sc = types.ModuleType('scriptcontext')
sc.doc = types.SimpleNamespace(Path=request.get('path', ''), Name=request.get('name', ''))
factor = request.get('factor', 1)

def add_object(kind, start, end, middle=None):
    object_id = 'object-' + str(len(objects))
    if request.get('distort') and kind == 'line':
        end = (end[0] + factor * 0.01, end[1], end[2])
    objects[object_id] = {'kind': kind, 'start': start, 'end': end, 'middle': middle, 'layer': 'Default'}
    return object_id

def add_layer(name, color):
    assert name not in layers
    layers[name] = color
    return name

def object_layer(object_id, layer=None):
    old = objects[object_id]['layer']
    if layer is not None:
        assert layer in layers
        objects[object_id]['layer'] = layer
    return old

def add_style(name):
    styles[name] = {}
    return name

def style_function(field):
    def call(name, value=None):
        old = styles[name].get(field, 1)
        if value is not None:
            styles[name][field] = value
        return old
    return call

def dimension(start, end, location, style):
    assert math.isclose(styles[style]['DimStyleLengthFactor'], 1000 / factor)
    assert styles[style]['DimStyleLinearPrecision'] == 0
    assert styles[style]['DimStyleNumberFormat'] == 0
    assert styles[style]['DimStylePrefix'] == '' and styles[style]['DimStyleSuffix'] == ''
    assert math.isclose(styles[style]['DimStyleTextHeight'], 0.12 * factor)
    object_id = add_object('dimension', start, end)
    objects[object_id]['value'] = math.dist(start, end)
    return object_id

rs.UnitSystem = lambda: request.get('unitSystem', 4)
rs.UnitScale = lambda to_system, from_system: factor
rs.AddLayer = add_layer
rs.AddLine = lambda start, end: add_object('line', start, end)
rs.AddArc3Pt = lambda start, end, middle: add_object('arc', start, end, middle)
rs.ObjectLayer = object_layer
rs.ObjectName = lambda object_id, name: objects[object_id].update(name=name)
rs.CurveStartPoint = lambda object_id: objects[object_id]['start']
rs.CurveEndPoint = lambda object_id: objects[object_id]['end']
rs.ArcMidPoint = lambda object_id: objects[object_id]['middle']
rs.AddDimStyle = add_style
rs.AddAlignedDimension = dimension
rs.DimensionValue = lambda object_id: objects[object_id]['value']
rs.LayerVisible = lambda layer, value: True
rs.EnableRedraw = lambda value: True
for key in ['DimStyleScale', 'DimStyleLengthFactor', 'DimStyleLinearPrecision', 'DimStyleNumberFormat', 'DimStylePrefix', 'DimStyleSuffix', 'DimStyleTextHeight', 'DimStyleArrowSize', 'DimStyleTextGap', 'DimStyleOffset', 'DimStyleExtension']:
    setattr(rs, key, style_function(key))
sys.modules['rhinoscriptsyntax'] = rs
sys.modules['scriptcontext'] = sc
exec(compile(request['code'], '<fixed-floor-plan-renderer>', 'exec'))
