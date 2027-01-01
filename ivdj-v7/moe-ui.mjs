// SPDX-License-Identifier: MIT
import { EXPERTS, KEYS, TRACKS as PARTS, TRACK_NAMES, catchUp, generate, getExpert, keyFromCamelot, stepTime, toMidi } from './moe-core.mjs';
import { encodeWav, peakScale, sampleRate } from './stem-core.mjs';

const byId = id => document.getElementById('moe-' + id);
const fields = { prompt: byId('prompt'), k: byId('k'), variation: byId('variation'), density: byId('density'), bars: byId('bars-count'), key: byId('key'), bpm: byId('bpm') };
const STORE = 'ivdj-moe-v1';
const EXAMPLES = {
  'Drei Stile': 'Techno-Kick mit Afro-Percussion und Deep-House-Bass, 124 BPM',
  Sonnenaufgang: 'Progressive House in 8A, melodisch, zum Sonnenaufgang',
  'Dunkel und reduziert': 'Dunkler, hypnotischer Minimal Techno, reduziert',
  'Electro Breaks': 'Electro mit Breakbeat-Snare, ohne Shaker',
  'Drum and Bass': 'Drum and Bass in F-Moll, dicht'
};
const defaults = { k: '3', variation: '35', density: '0', bars: '1', key: '', bpm: '' };
const percent = value => Math.round(value * 100) + ' %';
let take = 1;
let pins = new Set();
let mutes = new Set();
let pattern;
let cells = [];

// === Klang: Vorhören und WAV teilen sich dieselben Stimmen ===
let context;
let player;
const noiseBuffers = new WeakMap();

function noise(ctx) {
  if (!noiseBuffers.has(ctx)) {
    const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    noiseBuffers.set(ctx, buffer);
  }
  return noiseBuffers.get(ctx);
}

function envelope(ctx, out, at, level, decay, pan = 0) {
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(level, at);
  gain.gain.exponentialRampToValueAtTime(.0001, at + decay);
  const panner = ctx.createStereoPanner();
  panner.pan.value = pan;
  gain.connect(panner).connect(out);
  return gain;
}

function tone(ctx, out, at, { type = 'sine', from, to = from, glide = .05, level, decay, pan, cutoff }) {
  const source = ctx.createOscillator();
  source.type = type;
  source.frequency.setValueAtTime(from, at);
  if (to !== from) source.frequency.exponentialRampToValueAtTime(to, at + glide);
  let node = source;
  if (cutoff) {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 5;
    filter.frequency.setValueAtTime(cutoff, at);
    filter.frequency.exponentialRampToValueAtTime(cutoff / 4, at + decay);
    node = source.connect(filter);
  }
  node.connect(envelope(ctx, out, at, level, decay, pan));
  source.start(at);
  source.stop(at + decay + .01);
}

function hiss(ctx, out, at, { type = 'highpass', cutoff, level, decay, pan, offset = 0 }) {
  const source = ctx.createBufferSource();
  source.buffer = noise(ctx);
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = cutoff;
  source.connect(filter).connect(envelope(ctx, out, at, level, decay, pan));
  source.start(at, offset, decay + .01);
}

const VOICES = {
  kick: (ctx, out, at, v) => {
    tone(ctx, out, at, { from: 165, to: 48, glide: .07, level: .95 * v, decay: .32 });
    hiss(ctx, out, at, { cutoff: 3000, level: .12 * v, decay: .012 });
  },
  snare: (ctx, out, at, v) => {
    tone(ctx, out, at, { type: 'triangle', from: 210, to: 150, level: .3 * v, decay: .11 });
    hiss(ctx, out, at, { cutoff: 1400, level: .4 * v, decay: .16 });
  },
  clap: (ctx, out, at, v) => [0, .011, .023].forEach((delay, i) =>
    hiss(ctx, out, at + delay, { type: 'bandpass', cutoff: 1500, level: .55 * v, decay: i === 2 ? .17 : .02, offset: i * .1 })),
  hihat: (ctx, out, at, v, cell, step) => hiss(ctx, out, at, { cutoff: 7800, level: .3 * v, decay: step % 4 === 2 ? .16 : .045, pan: .15 }),
  shaker: (ctx, out, at, v) => hiss(ctx, out, at, { type: 'bandpass', cutoff: 6200, level: .22 * v, decay: .05, pan: -.35 }),
  perc: (ctx, out, at, v, cell, step) => tone(ctx, out, at, { from: step % 3 ? 410 : 300, to: step % 3 ? 330 : 235, level: .34 * v, decay: .13, pan: step % 2 ? .4 : -.3 }),
  bass: (ctx, out, at, v, cell) => {
    const hz = 440 * 2 ** ((cell.note - 69) / 12);
    tone(ctx, out, at, { type: 'sawtooth', from: hz, level: .34 * v, decay: .19, cutoff: 900 });
    tone(ctx, out, at, { from: hz, level: .4 * v, decay: .2 });
  },
  fx: (ctx, out, at, v) => hiss(ctx, out, at, { type: 'bandpass', cutoff: 3200, level: .3 * v, decay: .5, pan: .3 })
};

function playStep(ctx, out, source, step, at) {
  for (const part of PARTS) {
    const cell = source.tracks[part][step];
    if (cell.on) VOICES[part](ctx, out, at, cell.velocity, cell, step);
  }
}

function master(ctx) {
  const gain = ctx.createGain();
  gain.gain.value = .8;
  const glue = ctx.createDynamicsCompressor();
  glue.threshold.value = -10;
  glue.ratio.value = 4;
  glue.attack.value = .004;
  glue.release.value = .12;
  gain.connect(glue).connect(ctx.destination);
  return gain;
}

async function start() {
  const AudioEngine = window.AudioContext || window.webkitAudioContext;
  context ??= new AudioEngine();
  await context.resume();
  stop();
  const out = master(context);
  const state = { out, count: 0, next: context.currentTime + .06, queue: [] };
  const schedule = () => {
    // Im Hintergrund drosselt der Browser Timer, darum weiter vorausplanen.
    const horizon = context.currentTime + (document.hidden ? 1.5 : .12);
    Object.assign(state, catchUp(state, context.currentTime, 15 / pattern.bpm));
    while (state.next < horizon) {
      const step = state.count % pattern.steps;
      const length = 15 / pattern.bpm;
      const at = state.next + (stepTime(step, pattern.swing) - step) * length;
      playStep(context, out, pattern, step, at);
      state.queue.push({ step, at });
      state.next += length;
      state.count++;
    }
  };
  schedule();
  state.timer = setInterval(schedule, 25);
  const draw = () => {
    let current;
    while (state.queue.length && state.queue[0].at <= context.currentTime) current = state.queue.shift();
    if (current) mark(current.step);
    state.frame = requestAnimationFrame(draw);
  };
  draw();
  player = state;
  showPlaying(true);
}

function stop() {
  if (!player) return;
  clearInterval(player.timer);
  cancelAnimationFrame(player.frame);
  player.out.gain.setTargetAtTime(0, context.currentTime, .01);
  const { out } = player;
  setTimeout(() => out.disconnect(), 200);
  player = null;
  mark(-1);
  showPlaying(false);
}

function showPlaying(playing) {
  byId('play').textContent = playing ? 'Stopp' : 'Vorhören';
  byId('play').setAttribute('aria-pressed', String(playing));
}

function mark(step) {
  document.querySelectorAll('.moe-cell.now').forEach(cell => cell.classList.remove('now'));
  cells[step]?.forEach(cell => cell.classList.add('now'));
}

/** Rendert vier Takte. Ein Durchlauf Vorlauf wird abgeschnitten, damit Ausklänge über die Loop-Naht reichen. */
async function renderWav(source) {
  const length = 15 / source.bpm;
  const steps = 64;
  const lead = source.steps;
  const frames = Math.round(steps * length * sampleRate);
  const skip = Math.round(lead * length * sampleRate);
  const offline = new OfflineAudioContext(2, skip + frames, sampleRate);
  const out = master(offline);
  for (let i = 0; i < lead + steps; i++) {
    const step = i % source.steps;
    playStep(offline, out, source, step, (i + stepTime(step, source.swing) - step) * length);
  }
  const buffer = await offline.startRendering();
  const channels = [0, 1].map(channel => buffer.getChannelData(channel).subarray(skip, skip + frames));
  return encodeWav(channels, peakScale([channels]));
}

// === Oberfläche ===
function settings() {
  const bpm = fields.bpm.valueAsNumber;
  return {
    prompt: fields.prompt.value, take, pins: [...pins], mutes: [...mutes], bars: Number(fields.bars.value), k: Number(fields.k.value),
    variation: Number(fields.variation.value) / 100, density: Number(fields.density.value) / 100,
    key: fields.key.value ? keyFromCamelot(fields.key.value) : null, bpm: bpm >= 60 && bpm <= 180 ? Math.round(bpm) : null
  };
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Zeigt die Anteile der Experten als gestapelte Farben in einer Zelle. */
function blend(by) {
  let at = 0;
  const order = EXPERTS.map(({ id }) => id);
  const stops = [...by].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)).flatMap(({ id, share }) => {
    const color = getExpert(id).color;
    const from = at;
    at += share * 100;
    return [`${color} ${from}%`, `${color} ${at}%`];
  });
  return stops.length ? `linear-gradient(0deg, ${stops.join(', ')})` : '';
}

function describe(part, step) {
  const cell = pattern.tracks[part][step];
  const place = `${TRACK_NAMES[part]}, Takt ${Math.floor(step / 16) + 1}, Schritt ${step % 16 + 1}`;
  if (!cell.by.length) return cell.on ? `${place}: von einer Grundregel gesetzt.` : `${place}: kein Experte schlägt hier etwas vor.`;
  const who = cell.by.filter(({ share }) => share >= .01).map(({ id, share }) => `${getExpert(id).name} ${percent(share)}`).join(', ');
  return `${place}: ${cell.on ? 'gespielt' : 'still'}. Vorschlag von ${who}, Stärke ${percent(cell.p)}.`;
}

function renderBoard() {
  const focus = document.activeElement?.classList.contains('moe-cell') ? { ...document.activeElement.dataset } : null;
  cells = Array.from({ length: pattern.steps }, () => []);
  const bars = Array.from({ length: pattern.steps / 16 }, (_, bar) => {
    const board = el('div', 'moe-grid');
    board.setAttribute('role', 'grid');
    board.setAttribute('aria-label', `Pattern Takt ${bar + 1}`);
    PARTS.forEach((part, index) => {
      const row = el('div', 'moe-row');
      row.setAttribute('role', 'row');
      const lead = pattern.routing.gates[part][0];
      const label = el('div', 'moe-label');
      label.setAttribute('role', 'rowheader');
      const silent = pattern.routing.parsed.silent.has(part);
      const playing = pattern.tracks[part].some(cell => cell.on);
      const source = el('small', '', silent ? 'aus' : playing ? getExpert(lead.id).short : 'Pause');
      if (playing) source.style.color = getExpert(lead.id).color;
      label.append(el('span', '', TRACK_NAMES[part]), source);
      row.append(label);
      for (let i = 0; i < 16; i++) {
        const step = bar * 16 + i;
        const cell = pattern.tracks[part][step];
        const node = el('div', 'moe-cell' + (cell.on ? ' on' : '') + (Math.floor(i / 4) % 2 ? '' : ' beat'));
        node.setAttribute('role', 'gridcell');
        node.setAttribute('aria-label', `${TRACK_NAMES[part]} ${step + 1}${cell.on ? ', gespielt' : ''}`);
        node.dataset.part = part;
        node.dataset.step = step;
        node.tabIndex = index === 0 && i === 0 ? 0 : -1;
        const fill = el('i');
        fill.style.background = cell.by.length ? blend(cell.by) : cell.on ? '#e7f0f7' : '';
        fill.style.opacity = cell.on ? .45 + cell.velocity * .55 : cell.p * .3;
        node.append(fill);
        cells[step].push(node);
        row.append(node);
      }
      board.append(row);
    });
    return board;
  });
  byId('bars').replaceChildren(...bars);
  if (focus) byId('bars').querySelector(`[data-part="${focus.part}"][data-step="${focus.step}"]`)?.focus();
}

function toggleButton(name, pressed, label, action) {
  const button = el('button', '', name);
  button.type = 'button';
  button.setAttribute('aria-pressed', String(pressed));
  button.setAttribute('aria-label', label);
  button.addEventListener('click', action);
  return button;
}

function renderRouter() {
  const { share, words, parsed, matched } = pattern.routing;
  const focus = document.activeElement?.closest?.('#moe-experts') ? document.activeElement.getAttribute('aria-label') : null;
  byId('reason').textContent = matched
    ? 'Stichwörter im Text werden zu Gewichten, hier im Mittel über alle Spuren. Das läuft als Regelwerk auf deinem Gerät, ohne KI-Dienst.'
    : 'Kein Stil im Text erkannt, darum läuft deine Grundmischung. Nenne einen Stil oder setze Experten fest.';
  byId('experts').replaceChildren(...EXPERTS.map(({ id, name, color }) => {
    const item = el('li', share[id] ? 'active' : '');
    const info = el('div', 'moe-expert');
    const found = [...new Set(words.get(id))];
    const why = mutes.has(id) ? 'stumm' : parsed.banned.has(id) && !pins.has(id) ? 'im Text ausgeschlossen'
      : [pins.has(id) && 'fest', found.length && `wegen «${found.join('», «')}»`].filter(Boolean).join(', ') || (share[id] ? 'Grundmischung' : 'nicht gefragt');
    info.append(el('strong', '', name), el('small', '', why));
    const meter = el('div', 'moe-meter');
    const bar = el('i');
    bar.style.width = share[id] * 100 + '%';
    bar.style.background = color;
    meter.append(bar);
    const buttons = el('div', 'moe-switch');
    buttons.append(
      toggleButton('Fest', pins.has(id), `${name} fest`, () => { pins.has(id) ? pins.delete(id) : pins.add(id); mutes.delete(id); update(); }),
      toggleButton('Stumm', mutes.has(id), `${name} stumm`, () => {
        if (!mutes.has(id) && mutes.size === EXPERTS.length - 1) return say('Mindestens ein Experte muss offen bleiben.');
        mutes.has(id) ? mutes.delete(id) : mutes.add(id);
        pins.delete(id);
        update();
      }));
    item.append(info, el('span', 'moe-share', share[id] ? percent(share[id]) : '–'), meter, buttons);
    return item;
  }));
  if (focus) byId('experts').querySelector(`[aria-label="${focus}"]`)?.focus();
}

function say(message) {
  byId('status').textContent = message;
}

function update({ quiet = false } = {}) {
  try {
    pattern = generate(settings());
  } catch (error) {
    return say(error.message);
  }
  byId('take').textContent = 'Take ' + take;
  byId('prev').disabled = take <= 1;
  byId('facts').textContent = `${pattern.bpm} BPM · ${pattern.key.camelot} ${pattern.key.name} · Swing ${pattern.swing} % · ${pattern.hits} Schläge`;
  byId('k-out').textContent = fields.k.value;
  byId('variation-out').textContent = fields.variation.value + ' %';
  byId('density-out').textContent = (Number(fields.density.value) > 0 ? '+' : '') + fields.density.value + ' %';
  byId('detail').textContent = 'Tippe auf einen Schritt, um zu sehen, welche Experten ihn vorschlagen.';
  renderBoard();
  renderRouter();
  if (!quiet) say(pattern.notes.join(' '));
  try {
    localStorage.setItem(STORE, JSON.stringify({ take, pins: [...pins], mutes: [...mutes], ...Object.fromEntries(Object.entries(fields).map(([name, field]) => [name, field.value])) }));
  } catch { /* Speicher gesperrt, die Seite läuft ohne */ }
}

function restore() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE));
    if (!saved) return;
    for (const [name, field] of Object.entries(fields)) if (typeof saved[name] === 'string') field.value = saved[name];
    if (Number.isInteger(saved.take) && saved.take > 0) take = saved.take;
    const known = list => (Array.isArray(list) ? list : []).filter(getExpert);
    pins = new Set(known(saved.pins));
    mutes = new Set(known(saved.mutes).filter(id => !pins.has(id)).slice(0, EXPERTS.length - 1));
  } catch { /* nichts Brauchbares gespeichert */ }
}

function download(data, type, extension, source) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName(extension, source);
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
const fileName = (extension, source) => `moe-take-${source.take}-${source.bpm}bpm-${source.key.camelot}.${extension}`;

// === Übergabe an den Beat Architekt ===
const studioReady = () => typeof grid !== 'undefined' && typeof undoStack !== 'undefined' && typeof renderGrid === 'function';

/** Schreibt das Pattern in den Sequencer. Ein einziges Rückgängig stellt den alten Stand wieder her. */
function send() {
  stop();
  const before = { label: 'Vor MoE Generator', grid: JSON.parse(JSON.stringify(grid)), bpm, steps: STEPS, swing: swingAmount, timestamp: Date.now() };
  const history = undoStack.slice(1 - MAX_UNDO_DEPTH);
  setStepLength(pattern.steps);
  setBPM(pattern.bpm);
  setSwing(pattern.swing);
  document.getElementById('stepLengthSelect').value = pattern.steps;
  document.getElementById('bpmSlider').value = pattern.bpm;
  document.getElementById('swingSlider').value = pattern.swing;
  for (const part of PARTS) {
    grid[part] = pattern.tracks[part].map(cell => ({ active: cell.on, velocity: cell.on ? cell.velocity : 1, pan: 0 }));
  }
  renderGrid(true);
  undoStack.splice(0, undoStack.length, ...history, before);
  document.getElementById('patternNameInput').value = `MoE Take ${pattern.take}`;
  showPanel('beat');
  document.getElementById('playBtn').focus();
  say(`Take ${pattern.take} liegt im Beat Architekt. Rückgängig mit Ctrl+Z.`);
}

// === Verdrahtung ===
byId('examples').append(...Object.entries(EXAMPLES).map(([name, text]) => {
  const button = el('button', '', name);
  button.type = 'button';
  button.title = text;
  button.addEventListener('click', () => { fields.prompt.value = text; take = 1; update(); });
  return button;
}));
fields.key.append(...KEYS.map(key => {
  const option = el('option', '', `${key.camelot} · ${key.name}`);
  option.value = key.camelot;
  return option;
}));
// Nur Tippen wird gebündelt. Wer vorher schon abspielt, sichert oder übergibt, bekommt den aktuellen Text.
let typing = 0;
const settle = () => {
  if (!typing) return;
  clearTimeout(typing);
  typing = 0;
  update();
};
for (const field of Object.values(fields)) field.addEventListener('input', () => {
  clearTimeout(typing);
  typing = setTimeout(settle, 250);
  if (field !== fields.prompt) settle();
});
for (const id of ['play', 'midi', 'wav', 'send']) byId(id).addEventListener('click', settle, true);
byId('play').addEventListener('click', () => {
  if (player) stop();
  else start().catch(error => say('Wiedergabe fehlgeschlagen: ' + error.message));
});
byId('next').addEventListener('click', () => { take++; update(); });
byId('prev').addEventListener('click', () => { if (take > 1) take--; update(); });
byId('reset').addEventListener('click', () => {
  for (const [name, value] of Object.entries(defaults)) fields[name].value = value;
  pins.clear();
  mutes.clear();
  update();
});
byId('midi').addEventListener('click', () => download(toMidi(pattern), 'audio/midi', 'mid', pattern));
byId('wav').addEventListener('click', async event => {
  const button = event.currentTarget;
  const source = pattern;
  button.disabled = true;
  say('WAV wird gerechnet …');
  try {
    const wav = await renderWav(source);
    await download(wav, 'audio/wav', 'wav', source);
    say(`WAV bereit: 4 Takte, ${source.bpm} BPM, 44,1 kHz, 24 Bit, nahtloser Loop.`);
  } catch (error) {
    say('WAV fehlgeschlagen: ' + error.message);
  } finally {
    button.disabled = false;
  }
});
byId('bars').addEventListener('click', event => {
  const cell = event.target.closest('.moe-cell');
  if (cell) cell.focus();
});
byId('bars').addEventListener('focusin', event => {
  const { part, step } = event.target.dataset;
  if (part) byId('detail').textContent = describe(part, Number(step));
});
byId('bars').addEventListener('keydown', event => {
  const move = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[event.key];
  if (!move || !event.target.dataset.part) return;
  event.preventDefault();
  const step = Number(event.target.dataset.step) + move[1];
  const row = PARTS.indexOf(event.target.dataset.part) + move[0];
  cells[step]?.[row]?.focus();
});
document.querySelectorAll('[data-panel]').forEach(button => button.addEventListener('click', () => {
  if (button.dataset.panel !== 'moe') stop();
}));
window.addEventListener('pagehide', stop);

byId('send').hidden = !studioReady();
byId('send').addEventListener('click', send);
restore();
update({ quiet: true });
