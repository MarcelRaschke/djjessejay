"""Builds the public demo bundle like pages.yml, tries to smuggle FFmpeg past the gate, then runs it in Chromium."""
# SPDX-License-Identifier: MIT
import functools
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import threading
from playwright.sync_api import sync_playwright

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[1]


class Handler(SimpleHTTPRequestHandler):
    def log_message(self,*_): pass


def run(script,*args):
    result=subprocess.run([sys.executable,HERE/script,*map(str,args)],capture_output=True,text=True)
    return result.returncode,(result.stdout+result.stderr).strip()


def stage(folder):
    site=folder/"_site"
    shutil.copytree(ROOT/"ivdj-v7",site/"ivdj-v7",ignore=shutil.ignore_patterns("vendor"))
    shutil.copytree(ROOT/"ivdj-v6"/"assets",site/"ivdj-v6"/"assets")
    vendor=site/"ivdj-v7"/"vendor"
    code,text=run("vendor.py","--profile","pages","--fetch","--archives",folder/"archives","--out",vendor)
    assert code==0,text
    return site,vendor


def check_gate(folder,site,vendor):
    code,text=run("vendor-release.py","--site",site)
    assert code==0 and "contains no FFmpeg" in text,text

    full=folder/"full"
    code,text=run("vendor.py","--fetch","--archives",folder/"archives","--out",full)
    assert code==0,text
    core=(full/"core"/"ffmpeg-core.wasm").read_bytes()
    smuggled={
        "original name":(site/"ivdj-v7"/"ffmpeg-core.wasm",b"placeholder"),
        "renamed copy":(site/"assets.bin",core),
        "changed bytes":(site/"ivdj-v7"/"codec.wasm",core+b"\0"),
        "wrapper only":(vendor/"worker.js",(full/"ffmpeg"/"worker.js").read_bytes()),
    }
    for label,(path,data) in smuggled.items():
        path.write_bytes(data)
        code,text=run("vendor-release.py","--site",site)
        assert code!=0 and "FFmpeg in public site" in text,(label,text)
        path.unlink()

    notice=vendor/"onnx"/"ThirdPartyNotices.txt"
    saved=notice.read_bytes()
    notice.unlink()
    code,text=run("vendor-release.py","--site",site)
    assert code!=0,"missing licence text accepted"
    notice.write_bytes(saved)
    code,text=run("vendor-release.py","--site",site)
    assert code==0,text
    print("gate: Demo ohne FFmpeg erlaubt, vier FFmpeg-Varianten und fehlender Lizenztext abgewiesen")


def check_browser(site):
    server=ThreadingHTTPServer(("127.0.0.1",0),functools.partial(Handler,directory=site))
    threading.Thread(target=server.serve_forever,daemon=True).start()
    origin=f"http://127.0.0.1:{server.server_port}"
    try:
        with sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path=os.environ.get("IVDJ_CHROMIUM") or None)
            page=browser.new_page()
            foreign=[]
            page.route("**/*",lambda r: r.continue_() if r.request.url.startswith(origin+"/") else (foreign.append(r.request.url),r.abort()))
            page.goto(origin+"/ivdj-v7/",wait_until="networkidle")
            result=page.evaluate("""async () => {
              const {encodeAudioBuffer}=await import('./ffmpeg-export.mjs');
              const audio=new AudioBuffer({length:4800,sampleRate:48000,numberOfChannels:2});
              const out={wav:(await encodeAudioBuffer(audio,'wav')).size};
              for(const format of ['mp3','aac','aiff','opus'])
                out[format]=await encodeAudioBuffer(audio,format).then(()=>'encoded',error=>error.message);
              const ort=await import('./vendor/onnx/ort.wasm.min.mjs');
              ort.env.wasm.wasmPaths=new URL('./vendor/onnx/',location.href).href;
              ort.env.wasm.numThreads=1;
              // Kein gültiges Modell: Die Laufzeit muss laden und erst am Inhalt scheitern.
              out.onnx=await ort.InferenceSession.create(new Uint8Array([1,2,3])).then(()=>'loaded',error=>error.message);
              return out;
            }""")
            print(result)
            assert result["wav"]==44+4800*4
            for name in ("mp3","aac","aiff","opus"): assert "nicht enthalten" in result[name],result[name]
            assert "protobuf" in result["onnx"].lower() or "model" in result["onnx"].lower(),result["onnx"]
            assert not foreign,foreign
            browser.close()
    finally:
        server.shutdown()
        server.server_close()
    print("browser: WAV geht, andere Formate erklären sich, ONNX-Laufzeit lädt lokal, keine fremden Ziele")


if __name__=="__main__":
    with tempfile.TemporaryDirectory() as temp:
        folder=Path(temp)
        site,vendor=stage(folder)
        check_gate(folder,site,vendor)
        check_browser(site)
