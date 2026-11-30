"""Prepare Microsoft's pinned iOS binary before Capacitor resolves the local Swift package."""
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.request import urlopen
from zipfile import ZipFile
import hashlib
import shutil

PACKAGE = "https://api.nuget.org/v3-flatcontainer/microsoft.ml.onnxruntime/1.24.2/microsoft.ml.onnxruntime.1.24.2.nupkg"
PACKAGE_SHA256 = "782564d3d68e87269ea1812cc94710ad06fe014faf093f01a6f89d0bd58719d3"
BINARY_SHA256 = "a161fe8628ed3bf8d97915bd34063fe115f58a1b9b0f4f0baec78c62487ac3ee"
DESTINATION = Path(__file__).resolve().parents[1] / "ios/App/OnnxRuntime/Artifacts"


def sha256(path):
    result = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            result.update(block)
    return result.hexdigest()


def main():
    DESTINATION.mkdir(parents=True, exist_ok=True)
    binary = DESTINATION / "onnxruntime.xcframework.zip"
    notices = ("LICENSE", "ThirdPartyNotices.txt")
    if binary.is_file() and sha256(binary) == BINARY_SHA256 and all((DESTINATION / n).is_file() for n in notices):
        return
    with TemporaryDirectory(dir=DESTINATION) as directory:
        scratch = Path(directory)
        package = scratch / "runtime.nupkg"
        with urlopen(PACKAGE, timeout=90) as response, package.open("wb") as output:
            shutil.copyfileobj(response, output)
        if sha256(package) != PACKAGE_SHA256:
            raise ValueError("Microsoft.ML.OnnxRuntime package digest mismatch")
        with ZipFile(package) as archive:
            with archive.open("runtimes/ios/native/" + binary.name) as source, (scratch / binary.name).open("wb") as output:
                shutil.copyfileobj(source, output)
            if sha256(scratch / binary.name) != BINARY_SHA256:
                raise ValueError("iOS XCFramework digest mismatch")
            for name in notices:
                (scratch / name).write_bytes(archive.read(name))
                (scratch / name).replace(DESTINATION / name)
        (scratch / binary.name).replace(binary)


if __name__ == "__main__":
    main()
