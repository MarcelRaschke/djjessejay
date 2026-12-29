// SPDX-License-Identifier: MIT
// Actual vendored WASM core, locally shimmed worker globals. Browser wrapper,
// network, physical audio and release acceptance are separate tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {pcmWav} from '../../ivdj-v7/ffmpeg-export.mjs';

test('pinned WASM codec core encodes and decodes four real audio containers',async()=>{
  globalThis.self=globalThis;
  globalThis.location={href:new URL('../../ivdj-v7/vendor/core/ffmpeg-core.js',import.meta.url).href};
  const {default:createFFmpegCore}=await import('../../ivdj-v7/vendor/core/ffmpeg-core.js');
  const wasmBinary=await readFile(new URL('../../ivdj-v7/vendor/core/ffmpeg-core.wasm',import.meta.url));
  const rate=48000, frames=rate;
  const samples=[440,660].map(hz=>Float32Array.from({length:frames},(_,i)=>.1*Math.sin(i*Math.PI*2*hz/rate)));
  const pcm=pcmWav({numberOfChannels:2,sampleRate:rate,length:frames,getChannelData:c=>samples[c]});
  const formats=[
    ['mp3','libmp3lame','mp3',[73,68,51]],['opus','opus','opus',[79,103,103,83]],
    ['aac','aac','aac',[255]],['aiff','pcm_s24be','pcm_s24be',[70,79,82,77]]
  ];
  for(const [format,encoder,codec,magic] of formats) {
    const core=await createFFmpegCore({wasmBinary});
    core.FS.writeFile('fixture.wav',pcm);
    const out='fixture.'+format;
    const args=['-i','fixture.wav','-c:a',encoder];
    if(format!=='aiff')args.push('-b:a','128k');
    if(format==='opus')args.push('-strict','experimental','-f','ogg');
    core.exec(...args,out); assert.equal(core.ret,0,format);
    const bytes=core.FS.readFile(out);assert.ok(bytes.length>1024,format);
    assert.deepEqual(Array.from(bytes.slice(0,magic.length)),magic,format);
    // The production wrapper likewise creates a fresh worker for each export.
    const decoder=await createFFmpegCore({wasmBinary});
    decoder.FS.writeFile(out,bytes);
    decoder.exec('-i',out,'-c:a','pcm_s16le','decoded-'+format+'.wav');
    assert.equal(decoder.ret,0,format+' decode');
    const decoded=decoder.FS.readFile('decoded-'+format+'.wav');
    assert.equal(new TextDecoder().decode(decoded.slice(0,4)),'RIFF');
    assert.ok(decoded.length>rate*2,format+' decoded PCM');
    // Independent host ffprobe where available; not an implied physical/device check.
    const probe=spawnSync('ffprobe',['-v','error','-show_entries','stream=codec_name,channels','-of','json','pipe:0'],{input:bytes,encoding:'utf8'});
    if(probe.error?.code!=='ENOENT') {
      assert.equal(probe.status,0,probe.stderr);
      const stream=JSON.parse(probe.stdout).streams[0];
      assert.equal(stream.codec_name,codec,format);
      assert.equal(stream.channels,2,format);
    }
    console.log(format,bytes.length,'bytes','verified');
  }
});
