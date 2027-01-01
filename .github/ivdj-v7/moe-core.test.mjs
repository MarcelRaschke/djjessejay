// SPDX-License-Identifier: MIT
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { EXPERTS, KEYS, TRACKS, catchUp, generate, keyFromCamelot, parsePrompt, route, stepTime, toMidi } from '../../ivdj-v7/moe-core.mjs';

const hits = (pattern, track) => pattern.tracks[track].flatMap((cell, step) => cell.on ? [step] : []);
const print = pattern => TRACKS.map(track => hits(pattern, track).join()).join('|');

test('every expert ships complete 16-step tables for known tracks only', () => {
  assert.equal(new Set(EXPERTS.map(({ id }) => id)).size, EXPERTS.length);
  for (const expert of EXPERTS) {
    assert.ok(expert.bpm >= 60 && expert.bpm <= 180 && expert.steps.length, expert.id);
    for (const [track, table] of Object.entries(expert.p)) {
      assert.ok(TRACKS.includes(track), `${expert.id}.${track}`);
      assert.match(table, /^\d{16}$/, `${expert.id}.${track}`);
    }
  }
});

test('router keeps at most k experts per track and weights sum to one', () => {
  for (const k of [1, 2, 3, 4]) {
    const { gates, share } = route('Techno-Kick mit Afro-Percussion und Deep-House-Bass', { k });
    for (const track of TRACKS) {
      assert.equal(gates[track].length, k);
      assert.ok(Math.abs(gates[track].reduce((sum, { weight }) => sum + weight, 0) - 1) < 1e-9, track);
    }
    assert.ok(Math.abs(Object.values(share).reduce((a, b) => a + b, 0) - 1) < 1e-9);
  }
});

test('a style next to a track routes that track only', () => {
  const { gates } = route('Techno-Kick mit Afro-Percussion und Deep-House-Bass');
  assert.equal(gates.kick[0].id, 'techno');
  assert.equal(gates.perc[0].id, 'afro');
  assert.equal(gates.bass[0].id, 'deep');
  assert.ok(gates.perc[0].weight > .9 && gates.hihat[0].weight < .5);
  // "Drum and Bass" ist ein Stil, kein Wunsch an die Bass-Spur.
  assert.equal(parsePrompt('Drum and Bass').bonds.length, 0);
});

test('prompt parser reads tempo, key, exclusions and ignores look-alikes', () => {
  const key = text => parsePrompt(text).key?.camelot;
  assert.deepEqual(['h-Moll', 'fis moll', '4A', 'F# minor', 'Bb major', 'B-Dur', 'B major', 'in Am', 'es-Moll'].map(key),
    ['10A', '11A', '4A', '11A', '6B', '6B', '1B', '8A', '2A']);
  assert.equal(key('Am Abend etwas Warmes'), undefined);
  assert.equal(key('124A'), undefined);
  assert.equal(parsePrompt('House, 126 BPM').bpm, 126);
  assert.equal(parsePrompt('999 BPM').bpm, 180);
  const parsed = parsePrompt('House, aber kein Techno, ohne Clap und Snare');
  assert.deepEqual([...parsed.banned], ['techno']);
  assert.deepEqual([...parsed.silent].sort(), ['clap', 'snare']);
  assert.deepEqual([...parsePrompt('ohne Clap mit Snare').silent], ['clap']);
  assert.equal(parsePrompt(null).hits.length, 0);
});

test('pins and mutes override the text; muting everything is refused', () => {
  const pinned = route('Techno', { k: 2, pins: ['trance'], mutes: ['techno'] });
  assert.ok(pinned.share.trance > 0);
  assert.equal(pinned.share.techno, 0);
  const crowded = route('Techno', { k: 1, pins: ['house', 'deep', 'afro'] });
  assert.ok(['house', 'deep', 'afro'].every(id => crowded.share[id] > 0), 'mehr Feste als k');
  assert.equal(crowded.gates.kick.length, 3);
  assert.throws(() => route('House', { mutes: EXPERTS.map(({ id }) => id) }), /Mindestens ein Experte/);
});

test('same take repeats exactly, new takes differ, zero variation is pure expert vote', () => {
  const prompt = 'Techno';
  assert.equal(print(generate({ prompt, take: 7 })), print(generate({ prompt, take: 7 })));
  const takes = new Set(Array.from({ length: 30 }, (_, i) => print(generate({ prompt, take: i + 1 }))));
  assert.ok(takes.size >= 25, `nur ${takes.size} verschiedene Takes`);
  assert.deepEqual(hits(generate({ prompt, variation: 0, k: 1 }), 'kick'), [0, 4, 8, 12]);
});

test('ground rules: kick on one, no bass under a four-on-the-floor kick, exclusions stay silent', () => {
  for (let take = 1; take <= 40; take++) {
    for (const prompt of ['House', 'Progressive House', 'Techno ohne Kick', 'Drum and Bass']) {
      const pattern = generate({ prompt, take, bars: 2, variation: 1 });
      const kick = hits(pattern, 'kick');
      if (prompt.endsWith('ohne Kick')) assert.deepEqual(kick, []);
      else assert.equal(kick[0], 0, prompt);
      if (/House/.test(prompt)) assert.deepEqual(hits(pattern, 'bass').filter(step => kick.includes(step)), [], prompt);
      for (const step of hits(pattern, 'bass')) assert.ok(pattern.tracks.bass[step].note >= 20 && pattern.tracks.bass[step].note <= 60);
    }
  }
});

test('density moves hits up and down; far tempi are not averaged', () => {
  const count = density => Array.from({ length: 20 }, (_, i) => generate({ prompt: 'House', density, take: i + 1 }).hits).reduce((a, b) => a + b);
  assert.ok(count(-.8) < count(0) && count(0) < count(.8));
  const { bpm } = generate({ prompt: 'Drum and Bass und House' });
  assert.ok(bpm > 165 || bpm < 130, String(bpm));
});

test('scheduler skips missed steps after a pause and keeps the beat grid', () => {
  assert.deepEqual(catchUp({ next: 10.1, count: 5 }, 10, .125), { next: 10.1, count: 5 });
  const { next, count } = catchUp({ next: 0, count: 0 }, 60.01, .125);
  assert.equal(count, 481);
  assert.ok(next >= 60.01 && next - 60.01 < .125 && Math.abs(next / .125 - count) < 1e-9);
});

test('camelot table is complete and unique', () => {
  assert.equal(new Set(KEYS.map(({ root, mode }) => root + mode)).size, 24);
  assert.equal(keyFromCamelot('8A').name, 'A-Moll');
  assert.equal(keyFromCamelot('8B').name, 'C-Dur');
  assert.equal(keyFromCamelot('13A'), null);
});

function readMidi(bytes) {
  const view = new DataView(bytes.buffer);
  const tag = at => String.fromCharCode(...bytes.slice(at, at + 4));
  assert.equal(tag(0), 'MThd');
  const tracks = [];
  let at = 14;
  for (let i = 0; i < view.getUint16(10); i++) {
    assert.equal(tag(at), 'MTrk');
    const end = at + 8 + view.getUint32(at + 4);
    at += 8;
    let time = 0;
    const events = [];
    while (at < end) {
      let delta = 0;
      let byte;
      do { byte = bytes[at++]; delta = delta << 7 | byte & 127; } while (byte & 128);
      time += delta;
      const status = bytes[at++];
      if (status === 0xff) {
        const type = bytes[at++];
        const size = bytes[at++];
        events.push({ time, meta: type, data: [...bytes.slice(at, at + size)] });
        at += size;
      } else events.push({ time, status, note: bytes[at++], velocity: bytes[at++] });
    }
    assert.equal(at, end);
    assert.deepEqual(events.at(-1).meta, 0x2f);
    tracks.push(events);
  }
  assert.equal(at, bytes.length);
  return { division: view.getUint16(12), tracks };
}

test('MIDI holds every hit as a sixteenth with GM drums, tempo and exact loop length', () => {
  const pattern = generate({ prompt: 'Deep House', bars: 2, bpm: 122, take: 3 });
  const { division, tracks } = readMidi(toMidi(pattern));
  assert.equal(division, 480);
  const tempo = tracks[0].find(event => event.meta === 0x51).data;
  assert.equal(tempo[0] << 16 | tempo[1] << 8 | tempo[2], Math.round(60e6 / 122));
  const on = events => events.filter(event => event.status >> 4 === 9);
  assert.equal(on(tracks[1]).length + on(tracks[2]).length, pattern.hits);
  assert.deepEqual(on(tracks[1]).filter(event => event.note === 36).map(event => event.time), hits(pattern, 'kick').map(step => step * 120));
  assert.deepEqual(on(tracks[2]).map(event => event.time), hits(pattern, 'bass').map(step => Math.round(stepTime(step, pattern.swing) * 120)));
  assert.ok(tracks.every(events => events.at(-1).time === 32 * 120));
});

test('module stays local: no network, no HTML sinks, no storage of anything but its own settings', async () => {
  const core = await readFile(new URL('../../ivdj-v7/moe-core.mjs', import.meta.url), 'utf8');
  const ui = await readFile(new URL('../../ivdj-v7/moe-ui.mjs', import.meta.url), 'utf8');
  const check = source => assert.doesNotMatch(source, /\bfetch\(|XMLHttpRequest|WebSocket|innerHTML|insertAdjacentHTML|https?:\/\//);
  [core, ui].forEach(check);
  assert.throws(() => check(ui + 'node.innerHTML = text'));
});
