"""Local real Chromium test for routing, runtime fetches and real FFmpeg."""
# SPDX-License-Identifier: MIT
import functools
from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
import threading
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[2]

class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        if self.path.split("?",1)[0].startswith("/ivdj/"):
            self.send_header("Cross-Origin-Opener-Policy","same-origin")
            self.send_header("Cross-Origin-Embedder-Policy","require-corp")
        super().end_headers()
    def translate_path(self,path):
        if path.startswith("/ivdj/"):
            path="/ivdj-v7/"+path[len("/ivdj/"):]
        return super().translate_path(path)
    def log_message(self,*_): pass

def main():
    server=ThreadingHTTPServer(("127.0.0.1",0),functools.partial(Handler,directory=ROOT))
    threading.Thread(target=server.serve_forever,daemon=True).start()
    origin=f"http://127.0.0.1:{server.server_port}"
    try:
        with sync_playwright() as pw:
            browser=pw.chromium.launch()
            context=browser.new_context()
            foreign=[]
            # Abort any external request; a runtime that needs one fails the test.
            def route(r):
                if not r.request.url.startswith(origin+"/"):
                    foreign.append(r.request.url)
                    r.abort()
                else: r.continue_()
            context.route("**/*",route)
            page=context.new_page()
            outside=page.goto(origin+"/ivdj-v6/")
            assert "cross-origin-embedder-policy" not in outside.headers
            # Reset because legacy v6 may request fonts, outside scope.
            foreign.clear()
            entry=page.goto(origin+"/ivdj/",wait_until="networkidle")
            assert entry.status==200
            assert entry.headers["cross-origin-opener-policy"]=="same-origin"
            assert entry.headers["cross-origin-embedder-policy"]=="require-corp"
            assert page.evaluate("self.crossOriginIsolated")
            result=page.evaluate("""async () => {
              const {encodeAudioBuffer}=await import('/ivdj/ffmpeg-export.mjs');
              const audio=new AudioBuffer({length:48000,sampleRate:48000,numberOfChannels:2});
              for(let n=0;n<audio.length;n++) for(let c=0;c<2;c++)
                audio.getChannelData(c)[n]=Math.sin(n*Math.PI*2*(c?660:440)/48000)*.1;
              const out={};
              for(const format of ['mp3','opus','aiff','aac']) {
                const blob=await encodeAudioBuffer(audio,format,128);
                const bytes=new Uint8Array(await blob.arrayBuffer());
                out[format]={type:blob.type,size:bytes.length,magic:Array.from(bytes.slice(0,4))};
              }
              return out;
            }""")
            print(result)
            assert result["mp3"]["type"]=="audio/mpeg" and result["mp3"]["size"]>1000
            assert result["opus"]["magic"]==list(b"OggS")
            assert result["aiff"]["magic"]==list(b"FORM")
            assert result["aac"]["magic"][0]==255
            assert not foreign,foreign
            browser.close()
    finally:
        server.shutdown()
        server.server_close()

if __name__=="__main__": main()
