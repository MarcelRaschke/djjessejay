// SPDX-License-Identifier: MIT
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRateLimiter,createAiHandler} from './rate-limit.mjs';
import {pcmWav} from '../../ivdj-v7/ffmpeg-export.mjs';

test('exact POST scope; 11th request blocked 600s; IP isolated',()=>{
  let time=0; const limit=createRateLimiter({now:()=>time});
  const post=(peer='192.0.2.1')=>limit('POST','/api/ai/messages',peer);
  for(let i=0;i<10;i++)assert.equal(post().allowed,true);
  assert.deepEqual(post(),{allowed:false,retryAfter:600});
  assert.equal(limit('GET','/api/ai/messages','192.0.2.1').allowed,true);
  assert.equal(limit('POST','/api/ai/messages/other','192.0.2.1').allowed,true);
  assert.equal(post('192.0.2.2').allowed,true);
  time=599999;assert.equal(post().allowed,false);
  time=600000;assert.equal(post().allowed,true);
});

test('auth absent and no provider fail closed; spoofed headers do not change limiter identity',async()=>{
  const make=()=>new Request('https://example.test/api/ai/messages',{method:'POST',headers:{'Content-Type':'application/json','Origin':'https://example.test','CF-Connecting-IP':'198.51.100.7'},body:JSON.stringify({model:'claude-opus-4-1',max_tokens:1024,messages:[{role:'user',content:'fixture'}]})});
  const missing=createAiHandler();
  for(let i=0;i<10;i++)assert.equal((await missing(make(),'192.0.2.1')).status,503);
  const blocked=await missing(make(),'192.0.2.1');
  assert.equal(blocked.status,429);assert.equal(blocked.headers.get('Retry-After'),'600');
  let called=0;
  const denied=createAiHandler({provider:async()=>{called++;return 'not called';}});
  assert.equal((await denied(make(),'192.0.2.2')).status,401);assert.equal(called,0);
  const enabled=createAiHandler({authorize:async()=>true,provider:async()=>{called++;return 'fixture';}});
  assert.deepEqual(await (await enabled(make(),'192.0.2.2')).json(),{content:[{type:'text',text:'fixture'}]});
  assert.equal(called,1);
});

test('PCM export retains stereo channels and real RIFF header',()=>{
 const wav=pcmWav({numberOfChannels:2,sampleRate:48000,length:2,getChannelData:c=>c?[0.5,0.25]:[-1,1]});
 const view=new DataView(wav.buffer);
 assert.equal(new TextDecoder().decode(wav.slice(0,4)),'RIFF');
 assert.equal(view.getUint16(22,true),2);
 assert.equal(view.getUint32(40,true),8);
 assert.deepEqual([44,46,48,50].map(i=>view.getInt16(i,true)),[-32768,16384,32767,8192]);
});

export function enforceLoader(source) {
  if (/createElement\(\s*['"]script['"]/.test(source)) throw Error('Dynamic DOM script loader forbidden; use local module imports.');
  if (/(?:https?:\/\/)?(?:esm\.sh|unpkg\.com|cdn\.jsdelivr\.net)/.test(source)) throw Error('Foreign runtime origin.');
}
export function enforceHeaders(source) {
  const lines=source.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
  assert.deepEqual(lines,['/ivdj/*','Cross-Origin-Opener-Policy: same-origin','Cross-Origin-Embedder-Policy: require-corp']);
}
test('actual v7 sources use same-origin modules only; negative injected loader rejected',async()=>{
  const html=await readFile(new URL('../../ivdj-v7/index.html',import.meta.url),'utf8');
  const worker=await readFile(new URL('../../ivdj-v7/stem-worker.mjs',import.meta.url),'utf8');
  const exporter=await readFile(new URL('../../ivdj-v7/ffmpeg-export.mjs',import.meta.url),'utf8');
  [html,worker,exporter].forEach(enforceLoader);
  assert.doesNotMatch(html,/https:\/\/api\.anthropic\.com|localStorage\.getItem\(['"]anthropicApiKey/);
  assert.throws(()=>enforceLoader(html+"document.createElement('script')"));
  assert.throws(()=>enforceLoader(worker+"import('https://esm.sh/test')"));
});
test('only /ivdj/* header scope is accepted, wildcard negative test',async()=>{
 const headers=await readFile(new URL('../../_headers',import.meta.url),'utf8');
 enforceHeaders(headers);
 assert.throws(()=>enforceHeaders(headers.replace('/ivdj/*','/*')));
});
