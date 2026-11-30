"""Build the west portico and south arcade finishes once per Blender process.

The generator needs ImageMagick 7 and Pillow/NumPy. Use uv or set
FOG_FERRY_TEXTURE_PYTHON to a Python with those two packages installed.
The returned paths live until the current process exits.
"""
from functools import lru_cache
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory


@lru_cache(maxsize=1)
def _bake_python():
    override = os.environ.get("FOG_FERRY_TEXTURE_PYTHON")
    if override:
        return [override]
    # Blender's sys.executable may be the application, not a Python binary.
    candidates = [shutil.which("python3")]
    if Path(sys.executable).name.lower().startswith("python"):
        candidates.insert(0, sys.executable)
    for python in dict.fromkeys(candidates):
        if python and subprocess.run([python, "-c", "import PIL, numpy"],
                                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0:
            return [python]
    uv = shutil.which("uv")
    if uv:
        return [uv, "run", "--offline", "--no-python-downloads", "--python", "3.12",
                "--no-project", "--with", "Pillow==13.0.0", "--with", "numpy==2.3.5", "python"]
    raise RuntimeError(
        "Ferry texture baking needs a local Python with Pillow and NumPy. "
        "Set FOG_FERRY_TEXTURE_PYTHON to a prepared interpreter."
    )


def run_texture_bake(script, *args):
    subprocess.run([*_bake_python(), str(script), *map(str, args)], check=True)


@lru_cache(maxsize=1)
def _generated():
    work = TemporaryDirectory(prefix="fog-city-ferry-")
    try:
        run_texture_bake(Path(__file__).with_name("ferry_south_market_bake.py"), work.name)
    except BaseException:
        work.cleanup()
        raise
    return work


def south_market_textures():
    return Path(_generated().name) / "south-market"


def west_portico_textures():
    return Path(_generated().name) / "portico"


def south_return_textures():
    return Path(_generated().name) / "south-return"
