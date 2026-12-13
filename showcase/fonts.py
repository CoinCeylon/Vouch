from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from pathlib import Path

for face, name in [("geist", "Geist"), ("jetbrains-mono", "JetBrains Mono")]:
    f = TTFont(
        Path("../node_modules/@fontsource-variable")
        / face
        / "files"
        / f"{face}-latin-wght-normal.woff2"
    )
    instantiateVariableFont(f, {"wght": 550}, inplace=True)
    f.flavor = None
    f.save(name + ".ttf")
