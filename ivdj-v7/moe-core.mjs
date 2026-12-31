// SPDX-License-Identifier: MIT
// MoE Generator, Kern ohne DOM und ohne Netz.
// Ein Router gewichtet Stil-Experten je Spur (Softmax, Top-k). Jeder Experte liefert für seine
// Spuren eine Trefferwahrscheinlichkeit pro Schritt, das Pattern entsteht aus der gewichteten Summe.
// Router und Experten sind von Hand gesetzte Regeln, kein trainiertes Netz.

export const TRACKS = ['kick', 'snare', 'hihat', 'clap', 'perc', 'bass', 'fx', 'shaker'];
export const TRACK_NAMES = {
  kick: 'Kick', snare: 'Snare', hihat: 'Hi-Hat', clap: 'Clap', perc: 'Perc', bass: 'Bass', fx: 'FX', shaker: 'Shaker'
};

// Ziffern 0 bis 9 stehen für die Trefferwahrscheinlichkeit 0 bis 100 % pro Sechzehntel.
// lock: Bass darf auf der Kick liegen. steps: Bass-Intervalle in Halbtönen (Moll).
export const EXPERTS = [
  { id: 'house', short: 'House', name: 'House', color: '#ff9d66', bpm: 124, swing: 30, prior: .5, steps: [0, 0, 0, 3, 7, 10, 12],
    p: { kick: '9000900090009000', clap: '0000900000009000', hihat: '0090009000900091', shaker: '6363636363636363', perc: '0002000300020030', bass: '0060003006000630' } },
  { id: 'deep', short: 'Deep', name: 'Deep House', color: '#5b8cff', bpm: 122, swing: 45, prior: .5, steps: [0, 0, 3, 7, 10, 14],
    p: { kick: '9000900090009000', snare: '0002000200020003', clap: '0000700000007000', hihat: '0090009000900090', shaker: '6464646464646464', perc: '0030020003000204', bass: '0008002000700080' } },
  { id: 'progressive', short: 'Prog', name: 'Progressive', color: '#50e3ed', bpm: 125, swing: 10, prior: .5, steps: [0, 0, 0, 0, 12],
    p: { kick: '9000900090009000', clap: '0000800000008000', hihat: '0090009000900090', shaker: '3636363636363636', perc: '0006000000060003', bass: '0677067706770677', fx: '0000000000000006' } },
  { id: 'techno', short: 'Techno', name: 'Techno', color: '#ff4f6d', bpm: 132, swing: 0, prior: .5, steps: [0, 0, 0, 0, 1],
    p: { kick: '9000900090009000', clap: '0000500000005000', hihat: '0091009100910091', shaker: '6666666666666666', perc: '0060000600600006', bass: '0687068706870687', fx: '0000000000000005' } },
  { id: 'minimal', short: 'Minimal', name: 'Minimal', color: '#c3cede', bpm: 126, swing: 20, prior: 0, steps: [0, 0, 7],
    p: { kick: '9000900090009000', clap: '0000000000008000', hihat: '0080008000800082', perc: '0003060000030060', bass: '0000006000000003', fx: '0000000000300000' } },
  { id: 'electro', short: 'Electro', name: 'Electro', color: '#b6f04a', bpm: 128, swing: 0, prior: 0, lock: true, steps: [0, 0, 0, 10, 12],
    p: { kick: '9000009000900000', snare: '0000900000009000', clap: '0000500000005000', hihat: '8181818181818181', perc: '0060060000600060', bass: '8008008000808000' } },
  { id: 'breaks', short: 'Breaks', name: 'Breakbeat', color: '#e0b0ff', bpm: 134, swing: 15, prior: 0, lock: true, steps: [0, 0, -2, 3],
    p: { kick: '9000006000900000', snare: '0000900300009003', hihat: '9090909090909090', perc: '0030000003000030', bass: '8000000700800000' } },
  { id: 'dnb', short: 'DnB', name: 'Drum & Bass', color: '#9b5cff', bpm: 174, swing: 0, prior: 0, lock: true, steps: [0, 0, -5, 3],
    p: { kick: '9000000000900000', snare: '0000900000009000', hihat: '8080808080808080', shaker: '3636363636363636', perc: '0000000400300000', bass: '8003000060600003' } },
  { id: 'afro', short: 'Afro', name: 'Afro House', color: '#2fd28a', bpm: 121, swing: 35, prior: 0, steps: [0, 0, 5, 7, 10],
    p: { kick: '9000900090009000', snare: '0003003000030030', clap: '0000500000005000', hihat: '0080008000800080', shaker: '8686868686868686', perc: '0700700707007007', bass: '0070000700700000' } },
  { id: 'trance', short: 'Trance', name: 'Trance', color: '#ff6ad5', bpm: 138, swing: 0, prior: 0, steps: [0, 0, 0, 12],
    p: { kick: '9000900090009000', clap: '0000800000008000', hihat: '0090009000900090', shaker: '6363636363636363', bass: '0777077707770777', fx: '0000000000000007' } }
];
const registry = new Map(EXPERTS.map(expert => [expert.id, expert]));
export const getExpert = id => registry.get(id);

// Stichwörter des Routers. * am Ende erlaubt Endungen (dunkel, dunkle, dunkler).
const LEXICON = Object.entries({
  'deep house': { deep: 4 }, deephouse: { deep: 4 }, 'progressive house': { progressive: 4 }, progressive: { progressive: 4 },
  'afro house': { afro: 4 }, afrohouse: { afro: 4 }, afro: { afro: 4 }, 'tech house': { house: 3.4, techno: 3 }, techhouse: { house: 3.4, techno: 3 },
  'minimal techno': { minimal: 4, techno: 3 }, 'melodic techno': { progressive: 3.4, techno: 3.4 }, 'acid house': { house: 3.6, electro: 2 },
  'drum and bass': { dnb: 5 }, 'drum und bass': { dnb: 5 }, 'drum & bass': { dnb: 5 }, 'drum n bass': { dnb: 5 }, 'd&b': { dnb: 5 }, dnb: { dnb: 5 }, 'jungle*': { dnb: 4, breaks: 2 },
  house: { house: 4 }, 'techno*': { techno: 4 }, 'minimal*': { minimal: 4 }, 'electro*': { electro: 4 }, 'elektro*': { electro: 4 },
  'breakbeat*': { breaks: 4 }, 'break*': { breaks: 3.6 }, trance: { trance: 4 }, psytrance: { trance: 4 },
  'dunkel*': { techno: 1.6, minimal: 1.2 }, 'dunkl*': { techno: 1.6, minimal: 1.2 }, 'dark*': { techno: 1.6, minimal: 1.2 },
  'treibend*': { techno: 1.4, trance: 1 }, driving: { techno: 1.4, trance: 1 }, 'hart*': { techno: 2 }, hard: { techno: 2 },
  'warm*': { deep: 2, house: 1 }, 'tief*': { deep: 1.6 }, deep: { deep: 2 }, 'soulful*': { deep: 1.6, house: 1.4 },
  'hypnotisch*': { minimal: 1.4, progressive: 1.4 }, hypnotic: { minimal: 1.4, progressive: 1.4 },
  'melodisch*': { progressive: 2, trance: 1 }, 'melodic*': { progressive: 2, trance: 1 }, 'euphorisch*': { trance: 2 },
  'tribal*': { afro: 2.4 }, 'organisch*': { afro: 1.8, deep: 1 }, organic: { afro: 1.8, deep: 1 }, 'funky*': { house: 1.6, breaks: 1.4 },
  'rolling*': { progressive: 1.4, techno: 1 }, 'rollend*': { progressive: 1.4, techno: 1 }, robot: { electro: 1.8 }, '808': { electro: 1.8 }, acid: { electro: 1.4, techno: 1 },
  'peak time': { techno: 1.6, trance: .8 }, 'peaktime': { techno: 1.6, trance: .8 }, 'warm up': { deep: 1.8, minimal: 1.2 }, 'warmup': { deep: 1.8, minimal: 1.2 }, 'warm-up': { deep: 1.8, minimal: 1.2 },
  'closing*': { progressive: 1.6, deep: 1 }, 'sonnenaufgang*': { progressive: 1.8, deep: 1 }, sunrise: { progressive: 1.8, deep: 1 }
});
const TRACK_WORDS = Object.entries({
  bassdrum: 'kick', 'bass drum': 'kick', 'kick*': 'kick', 'snare*': 'snare', 'rimshot*': 'snare', 'hi-hat*': 'hihat', 'hi hat*': 'hihat', 'hihat*': 'hihat', hat: 'hihat', hats: 'hihat',
  'clap*': 'clap', 'perc*': 'perc', 'perk*': 'perc', 'conga*': 'perc', 'bongo*': 'perc', 'bassl*': 'bass', bass: 'bass', 'sub*': 'bass', fx: 'fx', 'effekt*': 'fx', 'shaker*': 'shaker'
});
const FEEL_WORDS = Object.entries({
  'dicht*': { density: .5 }, 'dense*': { density: .5 }, 'voll*': { density: .4 }, busy: { density: .5 },
  'reduziert*': { density: -.5 }, 'sparsam*': { density: -.5 }, 'karg*': { density: -.6 }, 'luftig*': { density: -.4 }, sparse: { density: -.5 },
  'swing*': { swing: 30 }, 'shuffl*': { swing: 40 }, 'groovig*': { swing: 20 }, groovy: { swing: 20 }, straight: { swing: -100 }, 'gerade*': { swing: -100 }
});
const NEGATIONS = ['ohne', 'kein', 'keine', 'keinen', 'keiner', 'no', 'without'];
const SEPARATORS = ['und', 'and', 'oder', 'or', ','];
const CLAUSES = ['mit', 'with', 'plus', 'dazu', 'aber', 'but', ';', '.', ':'];

const NOTES_DE = { c: 0, cis: 1, des: 1, d: 2, dis: 3, es: 3, e: 4, f: 5, fis: 6, ges: 6, g: 7, gis: 8, as: 8, a: 9, ais: 10, b: 10, h: 11 };
const NOTES_EN = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
const KEY_NAMES = {
  minor: ['C', 'Cis', 'D', 'Es', 'E', 'F', 'Fis', 'G', 'Gis', 'A', 'B', 'H'],
  major: ['C', 'Des', 'D', 'Es', 'E', 'F', 'Fis', 'G', 'As', 'A', 'B', 'H']
};
const mod = (value, size) => ((value % size) + size) % size;

/** Tonart aus Camelot-Code, 8A = a-Moll, 8B = C-Dur. */
export function keyFromCamelot(code) {
  const match = /^(1[0-2]|[1-9])([AB])$/i.exec(String(code).trim());
  if (!match) return null;
  const mode = match[2].toUpperCase() === 'A' ? 'minor' : 'major';
  const root = mod((mode === 'minor' ? 9 : 0) + 7 * (Number(match[1]) - 8), 12);
  return { root, mode, camelot: match[1] + match[2].toUpperCase(), name: KEY_NAMES[mode][root] + (mode === 'minor' ? '-Moll' : '-Dur') };
}
export const KEYS = ['A', 'B'].flatMap(side => Array.from({ length: 12 }, (_, i) => keyFromCamelot(i + 1 + side)));
const keyOf = (root, mode) => KEYS.find(key => key.root === mod(root, 12) && key.mode === mode);

function parseKey(text) {
  let match = /(?:^|[^\w#])(1[0-2]|[1-9])([AB])(?![\w])/.exec(text);
  if (match) return keyFromCamelot(match[1] + match[2]);
  match = /(?:^|[^\w])([a-h](?:is|es|s)?)[- ]?(moll|dur)(?!\w)/i.exec(text);
  if (match && match[1].toLowerCase() in NOTES_DE) return keyOf(NOTES_DE[match[1].toLowerCase()], match[2].toLowerCase() === 'moll' ? 'minor' : 'major');
  match = /(?:^|[^\w])([A-Ga-g])([#b]?)[- ]?(minor|major)(?!\w)/i.exec(text) || /(?:^|\s)in ([A-G])([#b]?)(m)(?!\w)/.exec(text);
  if (!match) return null;
  return keyOf(NOTES_EN[match[1].toLowerCase()] + (match[2] === '#' ? 1 : match[2] ? -1 : 0), match[3].toLowerCase() === 'major' ? 'major' : 'minor');
}

const plain = text => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const patternFor = phrase => {
  const open = phrase.endsWith('*');
  const body = plain(open ? phrase.slice(0, -1) : phrase).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '[ -]');
  return '(?<![a-z0-9])' + body + (open ? '[a-z]*' : '') + '(?![a-z0-9])';
};
const MATCHERS = [
  ...LEXICON.map(([phrase, weights]) => ({ type: 'expert', phrase, weights })),
  ...TRACK_WORDS.map(([phrase, track]) => ({ type: 'track', phrase, track })),
  ...FEEL_WORDS.map(([phrase, feel]) => ({ type: 'feel', phrase, feel }))
].sort((a, b) => b.phrase.length - a.phrase.length)
  .map(entry => ({ ...entry, regex: new RegExp('^' + patternFor(entry.phrase)) }));

/** Zerlegt den Text in Stil-, Spur- und Stimmungswörter. Unbekanntes bleibt als "word" stehen. */
function tokenize(text) {
  const source = plain(text);
  const tokens = [];
  for (let at = 0; at < source.length;) {
    if (/[\s\-–—/()"'«»]/.test(source[at])) { at++; continue; }
    const rest = source.slice(at);
    const before = at === 0 || !/[a-z0-9]/.test(source[at - 1]);
    const entry = before && MATCHERS.find(candidate => candidate.regex.test(rest));
    const word = entry ? entry.regex.exec(rest)[0] : (/^[a-z0-9#&]+/.exec(rest) || [source[at]])[0];
    const type = entry ? entry.type : NEGATIONS.includes(word) ? 'not' : SEPARATORS.includes(word) ? 'and' : CLAUSES.includes(word) ? 'clause' : 'word';
    tokens.push({ ...entry, type, word });
    at += word.length;
  }
  return tokens;
}

/** Liest Wunschtempo, Tonart, Dichte, Swing, Ausschlüsse und Spur-Zuordnungen aus dem Text. */
export function parsePrompt(input) {
  const text = String(input ?? '').slice(0, 500);
  const bpmMatch = /(\d{2,3})(?:[.,]\d+)?\s*(?:bpm|beats)/i.exec(text);
  const bpm = bpmMatch ? Math.min(180, Math.max(60, Number(bpmMatch[1]))) : null;
  const tokens = tokenize(bpmMatch ? text.replace(bpmMatch[0], ' ') : text);
  const result = { bpm, key: parseKey(text), density: 0, swing: 0, silent: new Set(), banned: new Set(), hits: [], bonds: [] };

  let negated = 0;
  let clause = 0;
  tokens.forEach((token, index) => {
    token.clause = clause;
    if (token.type === 'not') negated = 3;
    else if (token.type === 'and') clause++;
    else if (token.type === 'clause') { clause++; negated = 0; }
    else if (token.type === 'expert') {
      if (negated && Math.max(...Object.values(token.weights)) >= 3) {
        const top = Math.max(...Object.values(token.weights));
        Object.entries(token.weights).filter(([, weight]) => weight === top).forEach(([id]) => result.banned.add(id));
        token.type = 'word';
        negated = 0;
      } else if (negated) token.type = 'word';
      else result.hits.push(token);
    } else if (token.type === 'track') {
      if (negated) { result.silent.add(token.track); token.type = 'word'; negated = 3; }
    } else if (token.type === 'feel') {
      if (!negated) { result.density += token.feel.density || 0; result.swing += token.feel.swing || 0; }
    } else if (negated) negated--;
    token.index = index;
  });

  // Steht im selben Satzteil ein Stil neben einer Spur ("Techno-Kick"), bekommt nur diese Spur den Zuschlag.
  for (const track of tokens.filter(token => token.type === 'track')) {
    const near = result.hits.filter(hit => hit.clause === track.clause)
      .sort((a, b) => Math.abs(a.index - track.index) - Math.abs(b.index - track.index) || a.index - b.index)[0];
    if (near && Math.abs(near.index - track.index) <= 4) {
      near.bound = true;
      result.bonds.push({ track: track.track, weights: near.weights, word: near.word });
    }
  }
  return result;
}

// Über 1 mischt der Router weicher, darunter gewinnt eher ein einzelner Experte.
const TEMPERATURE = 1.5;
const softmax = logits => {
  const top = Math.max(...logits);
  const raw = logits.map(value => Math.exp((value - top) / TEMPERATURE));
  const sum = raw.reduce((a, b) => a + b, 0);
  return raw.map(value => value / sum);
};

/**
 * Router. Liefert je Spur höchstens k Experten mit Gewichten, die zusammen 1 ergeben.
 * pins: immer aktiv, auch wenn es mehr als k sind. mutes: nie aktiv.
 */
export function route(prompt, { k = 3, pins = [], mutes = [] } = {}) {
  const parsed = typeof prompt === 'string' ? parsePrompt(prompt) : prompt;
  const pinned = new Set(pins);
  const available = EXPERTS.filter(({ id }) => !mutes.includes(id) && (pinned.has(id) || !parsed.banned.has(id)));
  if (!available.length) throw new Error('Mindestens ein Experte muss offen bleiben.');
  const fixed = available.filter(({ id }) => pinned.has(id)).length;
  const limit = Math.max(1, fixed, Math.min(Math.round(k), available.length));
  const words = new Map(EXPERTS.map(({ id }) => [id, []]));
  const base = new Map(available.map(({ id, prior }) => [id, prior + (pinned.has(id) ? 3 : 0)]));
  for (const hit of parsed.hits) {
    for (const [id, weight] of Object.entries(hit.weights)) {
      words.get(id).push(hit.word);
      // An eine Spur gebundene Stile färben den Rest nur leicht ein.
      if (base.has(id)) base.set(id, base.get(id) + weight * (hit.bound ? .3 : 1));
    }
  }

  const gates = {};
  for (const track of TRACKS) {
    const logits = available.map(({ id }) => base.get(id) + parsed.bonds
      .filter(bond => bond.track === track).reduce((sum, bond) => sum + (bond.weights[id] || 0) * 1.8, 0));
    const chosen = available.map(({ id }, index) => ({ id, logit: logits[index] }))
      .sort((a, b) => pinned.has(b.id) - pinned.has(a.id) || b.logit - a.logit).slice(0, limit);
    const weights = softmax(chosen.map(item => item.logit));
    gates[track] = chosen.map(({ id }, index) => ({ id, weight: weights[index] })).sort((a, b) => b.weight - a.weight);
  }
  const share = Object.fromEntries(EXPERTS.map(({ id }) => [id,
    TRACKS.reduce((sum, track) => sum + (gates[track].find(gate => gate.id === id)?.weight || 0), 0) / TRACKS.length]));
  return { gates, share, words, parsed, matched: parsed.hits.length > 0 };
}

/** Wiederholbarer Zufallswert 0..1 je Take, Spur und Schritt. Eine Spur zu ändern verschiebt die anderen nicht. */
function dice(...parts) {
  let hash = 2166136261;
  for (const char of parts.join('|')) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  hash = Math.imul(hash ^ (hash >>> 15), 2246822507);
  hash = Math.imul(hash ^ (hash >>> 13), 3266489909);
  return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
}

const ACCENTS = { kick: [1, .8, .9, .8], hihat: [.7, .5, .95, .55], shaker: [.7, .45, .6, .45], bass: [.9, .75, .9, .8] };
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/** Erzeugt ein Pattern. Gleiche Eingaben und gleicher Take ergeben immer dasselbe Pattern. */
export function generate({ prompt = '', bars = 1, k = 3, variation = .35, density = 0, take = 1, bpm = null, key = null, pins = [], mutes = [] } = {}) {
  const routing = route(prompt, { k, pins, mutes });
  const { gates, share, parsed } = routing;
  const steps = bars === 2 ? 32 : 16;
  const chaos = clamp(variation, 0, 1);
  const fullness = clamp(density + parsed.density, -1, 1);
  const tonic = key || parsed.key || keyFromCamelot('8A');
  const notes = [];
  const tracks = {};

  for (const track of TRACKS) {
    const isKick = track === 'kick';
    const threshold = .5 - (isKick ? 0 : fullness * .28);
    const softness = .015 + chaos * (isKick ? .06 : .3);
    tracks[track] = Array.from({ length: steps }, (_, step) => {
      const parts = gates[track].map(({ id, weight }) => ({ id, part: weight * Number(getExpert(id).p[track]?.[step % 16] || 0) / 9 }))
        .filter(({ part }) => part > 0);
      const p = parts.reduce((sum, { part }) => sum + part, 0);
      const lift = steps === 32 && step >= 28 && (track === 'perc' || track === 'snare') ? .3 * chaos : 0;
      const chance = 1 / (1 + Math.exp(-(p + lift - threshold) / softness));
      const on = !parsed.silent.has(track) && dice(take, track, step) < chance && (p > 0 || lift > 0);
      const accent = (ACCENTS[track] || [1, .7, .85, .7])[step % 4];
      const velocity = clamp(accent * (p < .5 ? .7 : 1) + (dice(take, track, step, 'v') - .5) * .16 * chaos, .2, 1);
      return { on, p, velocity: Math.round(velocity * 100) / 100, by: parts.map(({ id, part }) => ({ id, share: part / p })).sort((a, b) => b.share - a.share) };
    });
  }

  // Grundregeln, immer aktiv, wie ein gemeinsamer Experte neben dem Router.
  if (!parsed.silent.has('kick') && !tracks.kick[0].on) {
    tracks.kick[0].on = true;
    notes.push('Kick auf die Eins gesetzt.');
  }
  const locked = gates.bass.reduce((sum, { id, weight }) => sum + (getExpert(id).lock ? weight : 0), 0) > .5;
  if (!locked) {
    let moved = 0;
    let dropped = 0;
    for (let step = 0; step < steps; step++) {
      const hit = tracks.bass[step];
      if (!hit.on || !tracks.kick[step].on) continue;
      const next = (step + 1) % steps;
      if (!tracks.bass[next].on && !tracks.kick[next].on) {
        tracks.bass[next] = { ...hit, p: tracks.bass[next].p };
        moved++;
      } else dropped++;
      tracks.bass[step] = { ...hit, on: false };
    }
    if (moved) notes.push(`${moved}× Bass hinter die Kick geschoben.`);
    if (dropped) notes.push(`${dropped}× Bass unter der Kick entfernt.`);
  }

  const major = { 1: 2, 3: 4, 10: 9 };
  const root = 28 + mod(tonic.root - 4, 12);
  tracks.bass.forEach((cell, step) => {
    if (!cell.on) return;
    let pick = dice(take, 'bass', step, 'expert');
    const source = gates.bass.find(({ weight }) => (pick -= weight) <= 0) || gates.bass[0];
    const scale = getExpert(source.id).steps;
    const interval = step % 16 === 0 ? 0 : scale[Math.floor(dice(take, 'bass', step, 'note') * scale.length)];
    cell.note = root + (tonic.mode === 'major' ? major[interval] ?? interval : interval);
  });

  // Tempo nur aus Experten nahe am stärksten mitteln: 124 und 174 ergeben nicht 149.
  const active = EXPERTS.filter(({ id }) => share[id] > 0).sort((a, b) => share[b.id] - share[a.id]);
  const close = active.filter(expert => Math.abs(expert.bpm - active[0].bpm) <= 14);
  const mean = (list, field) => list.reduce((sum, expert) => sum + expert[field] * share[expert.id], 0) / list.reduce((sum, { id }) => sum + share[id], 0);
  return {
    steps, take, tracks, routing, notes, key: tonic,
    bpm: Math.round(bpm || parsed.bpm || mean(close, 'bpm')),
    swing: Math.round(clamp(mean(active, 'swing') + parsed.swing, 0, 100)),
    hits: TRACKS.reduce((sum, track) => sum + tracks[track].filter(cell => cell.on).length, 0)
  };
}

/** Zeitpunkt eines Schritts in Sechzehnteln, gleiche Formel wie der Sequencer im Beat Architekt (100 % = Viertelschritt). */
export const stepTime = (step, swing) => step + (step % 2 ? swing / 400 : 0);

/** Überspringt Schritte, deren Zeitpunkt schon vorbei ist, statt sie nach einer Pause alle auf einmal zu spielen. */
export function catchUp({ next, count }, now, length) {
  const late = Math.max(0, Math.ceil((now - next) / length));
  return { next: next + late * length, count: count + late };
}

const DRUM_NOTES = { kick: 36, snare: 38, clap: 39, hihat: 42, fx: 49, perc: 63, shaker: 70 };

/** Standard MIDI File, Format 1, 480 Ticks pro Viertel. Drums auf Kanal 10 (GM), Bass auf Kanal 2. */
export function toMidi(pattern) {
  const sixteenth = 120;
  const length = pattern.steps * sixteenth;
  const bytes = value => [value >>> 24 & 255, value >>> 16 & 255, value >>> 8 & 255, value & 255];
  const variable = value => {
    const out = [value & 127];
    while ((value >>>= 7)) out.unshift(value & 127 | 128);
    return out;
  };
  const chunk = events => {
    const sorted = events.sort((a, b) => a.at - b.at || a.order - b.order);
    let last = 0;
    const body = sorted.flatMap(({ at, data }) => {
      const delta = at - last;
      last = at;
      return [...variable(delta), ...data];
    });
    body.push(...variable(length - last), 0xff, 0x2f, 0);
    return [0x4d, 0x54, 0x72, 0x6b, ...bytes(body.length), ...body];
  };
  const text = (type, value) => ({ at: 0, order: 0, data: [0xff, type, value.length, ...new TextEncoder().encode(value)] });
  const play = (track, channel, noteOf) => pattern.tracks[track].flatMap((cell, step) => {
    if (!cell.on) return [];
    const at = Math.round(stepTime(step, pattern.swing) * sixteenth);
    const note = noteOf(cell);
    return [
      { at, order: 2, data: [0x90 | channel, note, clamp(Math.round(cell.velocity * 127), 1, 127)] },
      { at: Math.min(length, at + (track === 'bass' ? 100 : 60)), order: 1, data: [0x80 | channel, note, 0] }
    ];
  });
  const tempo = Math.round(60000000 / pattern.bpm);
  const chunks = [
    chunk([text(3, 'iVDJ MoE Generator'), { at: 0, order: 0, data: [0xff, 0x51, 3, ...bytes(tempo).slice(1)] }, { at: 0, order: 0, data: [0xff, 0x58, 4, 4, 2, 24, 8] }]),
    chunk([text(3, 'Drums'), ...Object.entries(DRUM_NOTES).flatMap(([track, note]) => play(track, 9, () => note))]),
    chunk([text(3, 'Bass'), ...play('bass', 1, cell => cell.note)])
  ];
  return Uint8Array.from([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, chunks.length, 1, 0xe0, ...chunks.flat()]);
}
