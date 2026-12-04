"""Publish a park data file or its notice after all of its bytes are available."""

from pathlib import Path
from tempfile import TemporaryDirectory


def publish(path: Path, content: bytes | str) -> None:
    data = content.encode("utf-8") if isinstance(content, str) else content
    if path.is_file() and path.read_bytes() == data:
        return
    with TemporaryDirectory(dir=path.parent) as folder:
        finished = Path(folder) / path.name
        finished.write_bytes(data)
        finished.replace(path)
