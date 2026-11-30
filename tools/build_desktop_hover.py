"""Encode compact full-length desktop card previews from approved, byte-identified catalog videos."""
import hashlib
import json
import os
import re
import shutil
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
SOURCE_PATH = re.compile(r"/images/products/catalog/[\w.-]+/videos/([a-f0-9]{64})/hover\.mp4$")


def approved_sources(products):
    sources = {}
    for product in products:
        url = product.get("video")
        if not url:
            continue
        path = urlsplit(url).path
        if url.startswith("https://cdn.jsdelivr.net/gh/ziewise/daengdabang@"):
            path = path.partition("/public")[2]
        elif not url.startswith("/images/products/catalog/"):
            continue
        match = SOURCE_PATH.fullmatch(path)
        if match:
            sources[match[1]] = ROOT / "public" / path.lstrip("/")
    return sources


def encode(source, target, encoder):
    partial = target.with_suffix(".tmp.mp4")
    try:
        subprocess.run([
            encoder, "-nostdin", "-hide_banner", "-loglevel", "error", "-y", "-threads", "1",
            "-i", str(source), "-map", "0:v:0", "-an", "-sn", "-map_metadata", "-1",
            "-vf", "fps=24,scale=w='min(416,iw)':h='min(416,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
            "-c:v", "libx264", "-threads", "1", "-preset", "fast", "-crf", "25", "-maxrate", "250k",
            "-bufsize", "250k", "-pix_fmt", "yuv420p", "-g", "24", "-movflags", "+faststart", str(partial),
        ], check=True)
        partial.replace(target)
    finally:
        partial.unlink(missing_ok=True)


def main():
    import imageio_ffmpeg
    catalog = json.loads((ROOT / "lib/catalog/runtime-catalog.generated.json").read_text(encoding="utf-8"))
    sources = approved_sources(catalog["products"])
    if not sources:
        raise RuntimeError("No reviewed catalog video sources found")
    cache = ROOT / ".cache/desktop-hover-v1"
    output = ROOT / "out/media/desktop-hover-v1"
    cache.mkdir(parents=True, exist_ok=True)
    output.mkdir(parents=True, exist_ok=True)
    encoder = imageio_ffmpeg.get_ffmpeg_exe()

    def prepare(item):
        digest, source = item
        if hashlib.sha256(source.read_bytes()).hexdigest() != digest:
            raise ValueError(f"Published video identity mismatch: {source}")
        target = cache / (digest + ".mp4")
        if not target.is_file():
            encode(source, target, encoder)
        shutil.copyfile(target, output / target.name)
        return source.stat().st_size, target.stat().st_size

    with ThreadPoolExecutor(max_workers=min(3, os.cpu_count() or 1)) as pool:
        sizes = list(pool.map(prepare, sources.items()))
    print(f"{len(sizes)} desktop clips: {sum(s for s, _ in sizes):,} original bytes, "
          f"{sum(v for _, v in sizes):,} delivered bytes")


if __name__ == "__main__":
    main()
