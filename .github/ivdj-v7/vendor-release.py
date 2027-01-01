"""Technical prerequisite to public binary redistribution, not legal certification.

Without arguments: full evidence check for the complete vendor bundle including the GPL FFmpeg core.
With --site DIR: checks what a staged public site really contains. A site without FFmpeg needs only the
pinned "pages" bundle with its licence texts. As soon as any FFmpeg file is found, the full check applies.
"""
# SPDX-License-Identifier: MIT
import argparse
import hashlib
import json
from pathlib import Path
import re
from vendor import FILE_PINS, PACKAGES, verify

ROOT=Path(__file__).resolve().parents[2]
# The build configuration string inside every GPL-enabled FFmpeg binary, also after renaming or an update.
GPL_MARKER=b"--enable-gpl"


def full_evidence():
    source_dir=ROOT/"ivdj-v7"/"vendor-source"
    metadata_path=source_dir/"redistribution.json"
    if not metadata_path.is_file():
        raise SystemExit("Missing vendor-source/redistribution.json: exact corresponding source and license review required.")
    metadata=json.loads(metadata_path.read_text())
    expected={name:"sha512-"+integrity for name,_,_,integrity,_,_ in PACKAGES}
    if metadata.get("archives")!=expected:
        raise SystemExit("Redistribution proof must bind all pinned runtime archives.")
    if metadata.get("review_state")!="reviewed" or not metadata.get("review_reference"):
        raise SystemExit("Human redistribution review missing.")
    required={"ffmpeg-source","ffmpeg-core-source","onnx-source","licenses","build-instructions"}
    files=metadata.get("evidence")
    if not isinstance(files,dict) or set(files)!=required:
        raise SystemExit("Complete corresponding-source, license and build evidence missing.")
    for category,record in files.items():
        name=record.get("filename","")
        expected_hash=record.get("sha256","")
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]*",name) or not re.fullmatch("[0-9a-f]{64}",expected_hash):
            raise SystemExit("Invalid evidence reference: "+category)
        path=source_dir/name
        if not path.is_file() or path.is_symlink() or not path.stat().st_size:
            raise SystemExit("Missing source/notice file: "+category)
        with path.open("rb") as stream: actual=hashlib.file_digest(stream,"sha256").hexdigest()
        if actual!=expected_hash: raise SystemExit("Evidence hash mismatch: "+category)
    print("Redistribution record and evidence bytes present. Human review is reported, not cryptographically certified.")


def ffmpeg_files(site):
    """Finds FFmpeg by name, pinned hash or GPL build marker."""
    pinned={sha for file,sha in FILE_PINS.items() if file.startswith(("core/","ffmpeg/"))}
    found=[]
    for path in sorted(site.rglob("*")):
        if not path.is_file(): continue
        data=path.read_bytes()
        if path.name.startswith("ffmpeg-core") or hashlib.sha256(data).hexdigest() in pinned or GPL_MARKER in data:
            found.append(path.relative_to(site).as_posix())
    return found


def check_site(site):
    if not (site/"ivdj-v7"/"index.html").is_file(): raise SystemExit("Staged v7 site missing: "+str(site))
    found=ffmpeg_files(site)
    if found:
        print("FFmpeg in public site:",", ".join(found))
        full_evidence()
        return
    verify(site/"ivdj-v7"/"vendor","pages")
    print("Public site contains no FFmpeg. ONNX runtime is pinned and ships with its licence texts.")


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--site",type=Path)
    args=parser.parse_args()
    if args.site: check_site(args.site)
    else: full_evidence()
