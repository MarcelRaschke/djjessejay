"""Technical prerequisite to public binary redistribution, not legal certification."""
# SPDX-License-Identifier: MIT
import hashlib
import json
from pathlib import Path
import re
from vendor import PACKAGES

ROOT=Path(__file__).resolve().parents[2]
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
