"""Generate Android launcher aliases with shared adaptive icon layers."""

import json
import sys
from pathlib import Path
from xml.etree import ElementTree as ET

from PIL import Image


def generate(output):
    output.mkdir(parents=True, exist_ok=True)
    root = Path(__file__).resolve().parents[1]
    namespace = "http://schemas.android.com/apk/res/android"
    ET.register_namespace("android", namespace)

    def android(**values):
        return {f"{{{namespace}}}{key}": value for key, value in values.items()}

    def resource(path):
        item = output / "res" / path
        item.parent.mkdir(parents=True, exist_ok=True)
        return item

    atlas = Image.open(root / "src/icon-balls.webp").convert("RGBA")
    palette = json.loads((root / "src/launcher-colors.json").read_text(encoding="utf-8"))
    colors = [color for group in palette.values() for color in group]
    manifest = ET.parse(root / "android/AndroidManifest.xml")
    application = manifest.getroot().find("application")
    values = ET.Element("resources")
    for color in colors:
        if color["hex"] == "transparent":
            continue
        ET.SubElement(values, "color", name=f"launcher_{color['id']}").text = color["hex"]
    ET.ElementTree(values).write(resource("values/launcher_colors.xml"), encoding="utf-8")

    for pattern in ("drawable-nodpi/launcher_ball_*.webp", "drawable-nodpi/launcher_clear_ball_*.webp", "drawable/launcher_icon_*.xml"):
        for old in (output / "res").glob(pattern):
            old.unlink()

    columns, rows = atlas.width // 160, atlas.height // 160
    count = 0
    for i in range(columns * rows):
        x, y = i % columns * 160, i // columns * 160
        tile = atlas.crop((x, y, x + 160, y + 160))
        if not tile.getbbox():
            continue
        # Leave the standard adaptive-icon inset around the visible artwork.
        foreground = Image.new("RGBA", (216, 216))
        foreground.alpha_composite(tile.resize((104, 104), Image.Resampling.LANCZOS), (56, 56))
        foreground.save(resource(f"drawable-nodpi/launcher_ball_{i}.webp"), lossless=True)
        clear = Image.new("RGBA", (216, 216))
        clear.alpha_composite(tile.resize((184, 184), Image.Resampling.LANCZOS), (16, 16))
        clear.save(resource(f"drawable-nodpi/launcher_clear_ball_{i}.webp"), lossless=True)
        for color in colors:
            suffix = f"{i}_{color['id']}"
            drawable = f"@drawable/launcher_clear_ball_{i}"
            if color["hex"] != "transparent":
                icon = ET.Element("adaptive-icon")
                ET.SubElement(icon, "background", android(drawable=f"@color/launcher_{color['id']}"))
                ET.SubElement(icon, "foreground", android(drawable=f"@drawable/launcher_ball_{i}"))
                ET.ElementTree(icon).write(resource(f"drawable/launcher_icon_{suffix}.xml"), encoding="utf-8")
                drawable = f"@drawable/launcher_icon_{suffix}"
            alias = ET.SubElement(application, "activity-alias", android(
                name=f".LauncherIcon{suffix}", targetActivity=".MainActivity", enabled="false",
                exported="true", icon=drawable))
            intent = ET.SubElement(alias, "intent-filter")
            ET.SubElement(intent, "action", android(name="android.intent.action.MAIN"))
            ET.SubElement(intent, "category", android(name="android.intent.category.LAUNCHER"))
            count += 1
    manifest.write(output / "AndroidManifest.xml", encoding="utf-8", xml_declaration=True)
    print(f"Generated {count} launcher presets from {len(colors)} backgrounds")


if __name__ == "__main__":
    generate(Path(sys.argv[1]))
