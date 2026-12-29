"""Pin-verified local build; only extract allowlisted files from npm archives."""
# SPDX-License-Identifier: MIT
import argparse
import base64
import hashlib
import json
from pathlib import Path
import re
import shutil
import tarfile
import tempfile
import urllib.request

PACKAGES = (
    ("ffmpeg", "ffmpeg-ffmpeg-0.12.15.tgz",
     "https://registry.npmjs.org/@ffmpeg/ffmpeg/-/ffmpeg-0.12.15.tgz",
     "1C8Obr4GsN3xw+/1Ww6PFM84wSQAGsdoTuTWPOj2OizsRDLT4CXTaVjPhkw6ARyDus1B9X/L2LiXHqYYsGnRFw==",
     "dist/esm/", ("classes.js","const.js","errors.js","index.js","types.js","utils.js","worker.js")),
    ("core", "ffmpeg-core-0.12.10.tgz",
     "https://registry.npmjs.org/@ffmpeg/core/-/core-0.12.10.tgz",
     "dzNplnn2Nxle2c2i2rrDhqcB19q9cglCkWnoMTDN9Q9l3PvdjZWd1HfSPjCNWc/p8Q3CT+Es9fWOR0UhAeYQZA==",
     "dist/esm/", ("ffmpeg-core.js","ffmpeg-core.wasm")),
    ("onnx", "onnxruntime-web-1.26.0.tgz",
     "https://registry.npmjs.org/onnxruntime-web/-/onnxruntime-web-1.26.0.tgz",
     "LbRr/8zZt2xilI2smrVQGGKINo0U46i8qJp+UXyMBGfqN7KjnH1BiwCwLwyNIVV4i9CKFv7Sf4PwLKWnT8/bEA==",
     "dist/", ("ort.wasm.min.mjs","ort-wasm-simd-threaded.mjs","ort-wasm-simd-threaded.wasm")),
)
FILE_PINS = {'core/ffmpeg-core.js': '67a48f11645f85439f3fde4f2119042c16b374b910206b7a7a24f342e28dcae3', 'core/ffmpeg-core.wasm': '9f57947a5bd530d8f00c5b3f2cb2a3492faa7e5d823315342d6a8656d0a6b7b7', 'ffmpeg/classes.js': '7a829c898bdbc3a8806652a5502d9101178ce4e988a2c50b3abc1306ce4fc919', 'ffmpeg/const.js': '87930465d681d2d89cdca97c7dc6bccc461e9c34764e028ef9a919154b26315d', 'ffmpeg/errors.js': '619310d7ef5fe5fefa0a31927db862b7c291713cfef4d71753fa8aafd18f4db6', 'ffmpeg/index.js': 'cad19572420f7ead17272082d9582ebaed7f2856e19875542f83daf8d25d3b5d', 'ffmpeg/types.js': '72f80e6fd44fcd18b55c9a0deb3bc70b9bb37480cf969045ca4521f5a11300f5', 'ffmpeg/utils.js': '8c2e0e16445f8d3a0acbb812f2c60541a92c88ed0bf9ffe96c52e7fb6c8b1d72', 'ffmpeg/worker.js': 'feff0ac937ea225e997e1fae997a74f8b8d572423a526da59eb56624b1f3cde7', 'onnx/ort-wasm-simd-threaded.mjs': '2de262ca1fe2d6e0ef9236bf77632fa01de232ce7b6a33071c37637ee53f4669', 'onnx/ort-wasm-simd-threaded.wasm': '040d52ce5066707a10d45cb9500c35e70a9c2fb33c4fb63428da9ae45b956b97', 'onnx/ort.wasm.min.mjs': 'aeb30d22447d16a48d2e2f94acf1b85526d9af8dd9791f921482277d78de89c6'}

DEFAULT_CORE = 'export const CORE_URL = `https://unpkg.com/@ffmpeg/core@${CORE_VERSION}/dist/umd/ffmpeg-core.js`;'
LOCAL_CORE = 'export const CORE_URL = new URL("../core/ffmpeg-core.js", import.meta.url).href;'


def digest(path, algorithm):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, algorithm).digest()


def build(archives, output):
    if output.exists():
        raise SystemExit("Vendor destination already exists; use a fresh directory.")
    output.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as tmp:
        stage = Path(tmp) / "vendor"
        stage.mkdir()
        recorded = {}
        for name, filename, url, integrity, prefix, files in PACKAGES:
            archive = archives / filename
            if not archive.exists():
                raise SystemExit("Pinned archive missing: " + filename)
            if base64.b64encode(digest(archive,"sha512")).decode() != integrity:
                raise SystemExit("SHA512 mismatch: " + filename)
            dest = stage / name
            dest.mkdir()
            with tarfile.open(archive, "r:gz") as package:
                for file in files:
                    member = package.getmember("package/"+prefix+file)
                    if not member.isfile() or member.size > 40*1024*1024:
                        raise SystemExit("Unexpected member: " + member.name)
                    stream = package.extractfile(member)
                    if stream is None: raise SystemExit("Missing member: "+member.name)
                    with stream, (dest/file).open("wb") as out: shutil.copyfileobj(stream,out)
            if name == "ffmpeg":
                constant = dest/"const.js"
                source = constant.read_text()
                if source.count(DEFAULT_CORE)!=1:
                    raise SystemExit("Upstream FFmpeg fallback differs from pinned version.")
                constant.write_text(source.replace(DEFAULT_CORE,LOCAL_CORE))
            recorded[filename] = "sha512-"+integrity
        files = {path.relative_to(stage).as_posix():digest(path,"sha256").hex()
                 for path in sorted(stage.rglob("*")) if path.is_file()}
        (stage/"manifest.json").write_text(json.dumps({"archives":recorded,"files":files},indent=2)+"\n")
        verify(stage)
        stage.rename(output)


def verify(directory):
    manifest=json.loads((directory/"manifest.json").read_text())
    expected={f"{name}/{file}" for name,_,_,_,_,files in PACKAGES for file in files}
    if manifest["files"] != FILE_PINS or manifest["archives"] != {
        filename:"sha512-"+integrity for _,filename,_,integrity,_,_ in PACKAGES
    }: raise SystemExit("Vendor manifest scope mismatch.")
    actual={file.relative_to(directory).as_posix() for file in directory.rglob("*") if file.is_file()}
    if actual != expected|{"manifest.json"}: raise SystemExit("Vendor artifact missing or unexpected files.")
    for file,sha in manifest["files"].items():
        if not re.fullmatch("[a-f0-9]{64}",sha) or digest(directory/file,"sha256").hex()!=sha:
            raise SystemExit("Vendor file checksum mismatch: "+file)
    if LOCAL_CORE not in (directory/"ffmpeg/const.js").read_text(): raise SystemExit("Foreign FFmpeg default.")
    print("Vendor artifact verified:",len(expected),"files")


def fetch(archives):
    archives.mkdir(parents=True,exist_ok=True)
    for _, filename,url,integrity,_,_ in PACKAGES:
        dest=archives/filename
        if dest.exists(): continue
        temp=dest.with_suffix(".tmp")
        try:
            with urllib.request.urlopen(url,timeout=90) as response, temp.open("wb") as out:
                size=0
                while True:
                    chunk=response.read(1024*1024)
                    if not chunk: break
                    size+=len(chunk)
                    if size>128*1024*1024: raise SystemExit("Archive exceeds bound.")
                    out.write(chunk)
            if base64.b64encode(digest(temp,"sha512")).decode()!=integrity:
                raise SystemExit("Downloaded archive SHA512 mismatch.")
            temp.rename(dest)
        finally:
            temp.unlink(missing_ok=True)


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--archives",type=Path,default=Path(".vendor-archives"))
    parser.add_argument("--out",type=Path,required=True)
    parser.add_argument("--fetch",action="store_true")
    parser.add_argument("--verify",action="store_true")
    args=parser.parse_args()
    if args.verify: verify(args.out)
    else:
        if args.fetch: fetch(args.archives)
        build(args.archives,args.out)
