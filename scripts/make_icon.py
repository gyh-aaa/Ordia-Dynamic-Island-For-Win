from pathlib import Path
from PIL import Image

assets = Path(__file__).resolve().parents[1] / 'assets'
sizes = [(size, size) for size in (16, 24, 32, 48, 64, 128, 256)]

# The approved square cover already includes the transparent corners.
with Image.open(assets / 'ordia-cover.png') as icon:
    if icon.width != icon.height or icon.width < 256 or 'A' not in icon.getbands():
        raise ValueError('Expected a square RGBA cover of at least 256 pixels')
    icon.save(assets / 'app.ico', format='ICO', sizes=sizes)
