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
