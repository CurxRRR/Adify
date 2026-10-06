from pathlib import Path
import xml.etree.ElementTree as ET
from PIL import Image, ImageDraw

root = Path(__file__).resolve().parent.parent
svg = root / 'public/adify-logo.svg'
(root / 'public/favicon.svg').write_bytes(svg.read_bytes())
# Render the same SVG rectangles for Windows, which requires a raster ICO.
scale = 4
canvas = Image.new('RGBA', (256 * scale, 256 * scale), (206, 242, 13, 255))
draw = ImageDraw.Draw(canvas)
for rect in ET.parse(svg).getroot().findall('{http://www.w3.org/2000/svg}rect'):
    x, y, w, h, radius = [float(rect.attrib[k]) for k in ['x', 'y', 'width', 'height', 'rx']]
    draw.rounded_rectangle(((x + 23) * scale, (y + 23) * scale, (x + w + 23) * scale, (y + h + 23) * scale), radius=radius * scale, fill=(0, 0, 0, 255))
canvas = canvas.resize((256, 256), Image.Resampling.LANCZOS)
canvas.save(root / 'electron/adify.ico', sizes=[(16,16), (24,24), (32,32), (48,48), (64,64), (128,128), (256,256)])

# macOS uses ICNS for the application bundle and PNG for the development Dock.
# Use an 832px tile within the 1024px canvas to match neighboring Dock icons.
mac = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))
draw = ImageDraw.Draw(mac)
tile_size = 832
tile_inset = (1024 - tile_size) / 2
icon_scale = tile_size / 896
draw.rounded_rectangle(
    (tile_inset, tile_inset, 1024 - tile_inset, 1024 - tile_inset),
    radius=200 * icon_scale, fill=(206, 242, 13, 255),
)
glyph_size = 640 * icon_scale
glyph_inset = (1024 - glyph_size) / 2
glyph_scale = glyph_size / 210
for rect in ET.parse(svg).getroot().findall('{http://www.w3.org/2000/svg}rect'):
    x, y, w, h, radius = [float(rect.attrib[k]) for k in ['x', 'y', 'width', 'height', 'rx']]
    draw.rounded_rectangle(
        (glyph_inset + x * glyph_scale, glyph_inset + y * glyph_scale,
         glyph_inset + (x + w) * glyph_scale, glyph_inset + (y + h) * glyph_scale),
        radius=radius * glyph_scale, fill=(0, 0, 0, 255),
    )
mac.save(root / 'electron/adify.png')
mac.save(root / 'electron/adify.icns')
