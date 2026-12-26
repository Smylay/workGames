// The asset library: palettes. Every palette has the same roles, so a game written against one can wear any other.
// No page code, so it also runs in Node. Needs core.js.
//
//   const P = L.palettes.reef;
//   ctx.fillStyle = P.bg;  ctx.fillStyle = P.accent;  L.colour.ramp(P.ramp)(0.4)
//   L.palettes.list        every palette, in the order of INDEX.md
//
// The roles:
//   bg        the backdrop behind everything
//   surface   panels and cards on the backdrop
//   ink       text and lines, readable on bg and on surface (tested: contrast 4.5 or more)
//   muted     quieter text, readable on bg (3 or more)
//   dark, mid, light   three tones of the main material, for shading a thing
//   accent    what draws the eye: the player, the button to press
//   accent2   the other side: an enemy, a second player
//   good, bad success and danger
//   ramp      six colours from darkest to lightest, for gradients, textures and height
// A palette is a starting point: a game keeps its own look by changing roles (L.palettes.make(base, changes)).
(function () {
  'use strict';
  const L = (typeof window !== 'undefined' ? window : globalThis).WorkGames.library;

  const ROLES = ['bg', 'surface', 'ink', 'muted', 'dark', 'mid', 'light', 'accent', 'accent2', 'good', 'bad'];

  const list = [
    { id: 'meadow', name: 'Meadow', mood: 'spring fields in the morning', bg: '#e8f1d8', surface: '#f8fbef', ink: '#26341c', muted: '#56664a', dark: '#4d7a32', mid: '#7fae4a', light: '#c4dd8a', accent: '#e8902a', accent2: '#3a78b8', good: '#2f8a3c', bad: '#c43a2e', ramp: ['#1f3318', '#3e6a2a', '#6e9e3e', '#a9cc6a', '#d8eaa8', '#f6fae6'] },
    { id: 'desert', name: 'Dune', mood: 'hot sand at noon', bg: '#f3dfb8', surface: '#fbf0d8', ink: '#3b2414', muted: '#6e5136', dark: '#a8683a', mid: '#d89a5c', light: '#f0c890', accent: '#2d8c96', accent2: '#b0352a', good: '#4b7d2e', bad: '#a62a20', ramp: ['#3b2414', '#7a4a28', '#b97a44', '#e0a868', '#f3d39a', '#fdf2dc'] },
    { id: 'arctic', name: 'Pack Ice', mood: 'cold and clear', bg: '#e4eef6', surface: '#f7fbfe', ink: '#14283c', muted: '#4a6078', dark: '#5f87ad', mid: '#9cc0dc', light: '#d6e8f4', accent: '#e0563a', accent2: '#2a6e66', good: '#257a5a', bad: '#c0392b', ramp: ['#0f2236', '#2d5577', '#5f87ad', '#9cc0dc', '#cfe2f0', '#ffffff'] },
    { id: 'reef', name: 'Reef', mood: 'a shallow tropical sea', bg: '#d4f1ef', surface: '#f0fbfa', ink: '#0b3140', muted: '#3b6470', dark: '#0d7d8c', mid: '#3cbfbf', light: '#a6e6dc', accent: '#ff7a59', accent2: '#ffc93c', good: '#1d8a5e', bad: '#c9342f', ramp: ['#072a3a', '#0b5c72', '#16969e', '#4fcfc2', '#a6e6dc', '#effbf8'] },
    { id: 'abyss', name: 'Abyss', mood: 'deep sea, and things that glow', bg: '#061423', surface: '#0d2236', ink: '#d6f4ff', muted: '#7fa6bd', dark: '#0f2f4a', mid: '#1e5375', light: '#3f8db0', accent: '#5cf2d6', accent2: '#ff5fa8', good: '#58e08a', bad: '#ff6b5b', ramp: ['#02080f', '#081d31', '#123a57', '#1f6283', '#3f9bb8', '#9fe7f2'] },
    { id: 'volcano', name: 'Caldera', mood: 'basalt and lava', bg: '#17110f', surface: '#261b17', ink: '#fbe6d4', muted: '#b39684', dark: '#2e2421', mid: '#4d3d37', light: '#776159', accent: '#ff7a1a', accent2: '#ffd23f', good: '#8fd16a', bad: '#ff4b3e', ramp: ['#0a0706', '#2e2421', '#5a2a1a', '#b83a14', '#ff7a1a', '#ffe08a'] },
    { id: 'neon', name: 'Night Drive', mood: 'a dark city in neon', bg: '#0e0b1e', surface: '#1a1533', ink: '#f2ecff', muted: '#a49bc8', dark: '#231c45', mid: '#3a2f6e', light: '#5d4fa3', accent: '#ff3ea5', accent2: '#2ee6ff', good: '#5dff9a', bad: '#ff5a5a', ramp: ['#07050f', '#1a1533', '#3a2f6e', '#8a3fbf', '#ff3ea5', '#ffc2e6'] },
    { id: 'autumn', name: 'Orchard', mood: 'autumn woods', bg: '#2b1d14', surface: '#3a291d', ink: '#fbead2', muted: '#c6a888', dark: '#6b3a1e', mid: '#b5652a', light: '#e3a24a', accent: '#f2c14e', accent2: '#8fb04a', good: '#a6c95a', bad: '#e2553a', ramp: ['#1c120b', '#4a2a16', '#8a4320', '#c8702e', '#e8b05a', '#f8e2b8'] },
    { id: 'candy', name: 'Sweet Shop', mood: 'pastel and bright', bg: '#fff0f6', surface: '#ffffff', ink: '#3d1f3a', muted: '#7a5674', dark: '#d95d9c', mid: '#f59ac4', light: '#ffd1e6', accent: '#3fb8c9', accent2: '#ffb347', good: '#3fa66b', bad: '#d63a4a', ramp: ['#5a2450', '#a83c80', '#e86aa8', '#f8a8cc', '#ffd8ea', '#fff7fb'] },
    { id: 'noir', name: 'Noir', mood: 'black and white, with one red', bg: '#121212', surface: '#1f1f1f', ink: '#f0f0ec', muted: '#9a9a96', dark: '#2c2c2c', mid: '#5c5c5a', light: '#a8a8a4', accent: '#e02424', accent2: '#e8e0c8', good: '#c8c8c0', bad: '#ff3a3a', ramp: ['#000000', '#1f1f1f', '#4a4a48', '#7c7c78', '#bdbdb8', '#f8f8f4'] },
    { id: 'parchment', name: 'Parchment', mood: 'old maps and brown ink', bg: '#efe2c4', surface: '#f8efd9', ink: '#3a2a18', muted: '#6f5a40', dark: '#8a6a42', mid: '#bf9c6a', light: '#e2c998', accent: '#9e2a20', accent2: '#2e5a6e', good: '#4f6e2a', bad: '#9e2a20', ramp: ['#2a1d10', '#5e4428', '#8a6a42', '#bf9c6a', '#e2c998', '#faf3e2'] },
    { id: 'jungle', name: 'Canopy', mood: 'deep green and humid', bg: '#0f2018', surface: '#173024', ink: '#e8f6dc', muted: '#9dbb98', dark: '#1d4a2c', mid: '#2f7a3e', light: '#5fae4e', accent: '#ffcc33', accent2: '#e8503a', good: '#8ee06a', bad: '#ff6a4a', ramp: ['#06110b', '#123222', '#1f5a34', '#3a8a40', '#7cc256', '#d6f0a0'] },
    { id: 'space', name: 'Deep Field', mood: 'stars and far nebulae', bg: '#05060f', surface: '#10122a', ink: '#e8ecff', muted: '#8c93c4', dark: '#161a3d', mid: '#2c3270', light: '#5a63b8', accent: '#ffb84d', accent2: '#7d5cff', good: '#5ce0a0', bad: '#ff5c7a', ramp: ['#020208', '#10122a', '#2c3270', '#6a4aa8', '#c870b8', '#ffe0c8'] },
    { id: 'blossom', name: 'Blossom', mood: 'cherry trees in spring', bg: '#fbeef0', surface: '#fffafb', ink: '#3a1f2a', muted: '#76525f', dark: '#b34a6a', mid: '#e48aa4', light: '#f8c8d4', accent: '#4a7a5a', accent2: '#5a5aa8', good: '#3f8a52', bad: '#c23a3a', ramp: ['#4a1e30', '#8a3452', '#c85a7c', '#eb98ae', '#f8cfd9', '#fff7f9'] },
    { id: 'foundry', name: 'Foundry', mood: 'iron, brass and soot', bg: '#1a1816', surface: '#27241f', ink: '#f2e8d8', muted: '#ab9f8c', dark: '#3a3631', mid: '#5e574e', light: '#8c8273', accent: '#d9a441', accent2: '#c2502e', good: '#9cc26a', bad: '#e0503a', ramp: ['#0b0a09', '#27241f', '#4a443c', '#7a6a52', '#c89a4a', '#f4dc9a'] },
    { id: 'toybox', name: 'Toy Box', mood: 'primary colours, plastic and paint', bg: '#f4f1ea', surface: '#ffffff', ink: '#1d1d2c', muted: '#55556a', dark: '#2453a8', mid: '#3c7fe0', light: '#a8c8f4', accent: '#e8322a', accent2: '#f7c21a', good: '#2a9a4a', bad: '#d42a2a', ramp: ['#141428', '#2453a8', '#3c7fe0', '#7fb0f0', '#c8dcf8', '#ffffff'] },
  ];

  const palettes = { list, ROLES };
  for (const p of list) palettes[p.id] = Object.freeze({ ...p, ramp: Object.freeze(p.ramp.slice()) });
  palettes.list = list.map((p) => palettes[p.id]);

  /** A palette with some roles changed: make('reef', { accent: '#ff0' }), or make(L.palettes.reef, { … }). */
  palettes.make = (base, changes = {}) => {
    const b = typeof base === 'string' ? palettes[base] : base;
    if (!b) throw new Error(`No palette called ${base}`);
    return Object.freeze({ ...b, ...changes, ramp: Object.freeze((changes.ramp || b.ramp).slice()) });
  };
  /** The palette turned round the colour wheel: a quick variant for a second level or a second team. */
  palettes.turn = (base, degrees, saturation = 1) => {
    const b = typeof base === 'string' ? palettes[base] : base;
    const out = { ...b, id: `${b.id}-${degrees}`, name: `${b.name} (turned)` };
    for (const r of ROLES) out[r] = L.colour.hue(b[r], degrees, saturation);
    out.ramp = b.ramp.map((c) => L.colour.hue(c, degrees, saturation));
    return palettes.make(out);
  };

  L.palettes = palettes;
})();
