// SPDX-License-Identifier: MIT
// Files are built from exact package hashes by .github/ivdj-v7/vendor.py.
// Never instantiate FFmpeg without explicit same-origin core and WASM URLs.
const types = Object.freeze({
  mp3: ['libmp3lame', 'audio/mpeg', 'mp3'],
  aiff: ['pcm_s24be', 'audio/aiff', 'aiff'],
  aac: ['aac', 'audio/aac', 'aac'],
  opus: ['opus', 'audio/ogg', 'opus']
});

export function pcmWav(buffer) {
  const {numberOfChannels: channels, sampleRate: rate, length: frames} = buffer;
  if (![1,2].includes(channels) || !Number.isInteger(rate) || rate < 8000 || rate > 192000 ||
      !Number.isInteger(frames) || frames < 1 || frames > rate * 600) throw new Error('Ungültiger Audio-Puffer (max. 10 Min., Mono/Stereo).');
  const size = frames * channels * 2;
  if (size > 96 * 1024 * 1024) throw new Error('Audio-Puffer zu gross.');
  const wav = new Uint8Array(44+size);
  const view = new DataView(wav.buffer);
  const text = (offset, value) => wav.set(new TextEncoder().encode(value), offset);
  text(0,'RIFF'); view.setUint32(4,36+size,true); text(8,'WAVE'); text(12,'fmt ');
  view.setUint32(16,16,true); view.setUint16(20,1,true); view.setUint16(22,channels,true);
  view.setUint32(24,rate,true); view.setUint32(28,rate*channels*2,true);
  view.setUint16(32,channels*2,true); view.setUint16(34,16,true);
  text(36,'data'); view.setUint32(40,size,true);
  const arrays = Array.from({length:channels},(_,channel)=>buffer.getChannelData(channel));
  for (let frame=0;frame<frames;frame++) for(let channel=0;channel<channels;channel++) {
    const raw=arrays[channel][frame];
    const sample=Number.isFinite(raw)?Math.max(-1,Math.min(1,raw)):0;
    view.setInt16(44+2*(frame*channels+channel),Math.round(sample*(sample<0?32768:32767)),true);
  }
  return wav;
}

/** Die öffentliche Demo wird ohne FFmpeg gebaut. Das Manifest des Builds sagt, was wirklich dabei ist. */
async function requireCodecs() {
  const response = await fetch(new URL('./vendor/manifest.json', import.meta.url));
  const manifest = response.ok ? await response.json() : { files: {} };
  if (!Object.hasOwn(manifest.files, 'core/ffmpeg-core.wasm')) {
    throw new Error('MP3, AAC, AIFF und Opus sind in dieser Demo nicht enthalten. WAV geht.');
  }
}

export async function encodeAudioBuffer(buffer, format, bitrate = 320) {
  if (format === 'wav') return new Blob([pcmWav(buffer)],{ type:'audio/wav' });
  if (!Object.hasOwn(types,format)) throw new Error('Audioformat nicht unterstützt.');
  await requireCodecs();
  const [codec,mime,ext]=types[format];
  const input=pcmWav(buffer);
  let ffmpeg;
  try {
    const { FFmpeg } = await import('./vendor/ffmpeg/index.js');
    ffmpeg = new FFmpeg();
    await ffmpeg.load({
      coreURL: new URL('./vendor/core/ffmpeg-core.js',import.meta.url).href,
      wasmURL: new URL('./vendor/core/ffmpeg-core.wasm',import.meta.url).href
    },{signal:AbortSignal.timeout(120000)});
    await ffmpeg.writeFile('input.wav',input);
    const args=['-i','input.wav','-c:a',codec];
    if (format !== 'aiff') {
      const kbps=Number(bitrate);
      if (!Number.isInteger(kbps) || kbps<32 || kbps>320) throw new Error('Ungültige Bitrate.');
      args.push('-b:a',kbps+'k');
    }
    // Pinned core's libopus stereo encoder traps; native Opus is tested below.
    if (format==='opus') args.push('-strict','experimental','-f','ogg');
    if (await ffmpeg.exec([...args,'output.'+ext],120000) !== 0) throw new Error('FFmpeg konnte das Format nicht encodieren.');
    const bytes=await ffmpeg.readFile('output.'+ext);
    if (!(bytes instanceof Uint8Array) || !bytes.length) throw new Error('Encoder-Ausgabe leer.');
    return new Blob([bytes],{type:mime});
  } catch(error) {
    throw new Error('Export nicht verfügbar: '+error.message);
  } finally {
    ffmpeg?.terminate();
  }
}
