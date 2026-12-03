// Reference solutions for all 25 Atom Works puzzles. The tests run each one in the simulator,
// so every puzzle is proven solvable. Programs are strings: one letter per step, _ for an empty step.
const P = (s) => s.split('').map((c) => (c === '_' ? '' : c));
const arm = (type, q, r, dir, len, prog) => ({ type, q, r, dir, len, prog: P(prog) });
const glyph = (type, q, r, o = 0) => ({ type, q, r, o });
const line = (q0, q1, r) => Array.from({ length: q1 - q0 + 1 }, (_, i) => [q0 + i, r]);

module.exports = {
  delivery: { arms: [arm('arm', 3, 4, 3, 2, 'GRRRDLLL')] },
  h2: {
    glyphs: [glyph('bonder', 5, 4, 0)],
    arms: [arm('arm', 3, 4, 3, 2, 'GRRRDLLLGRRRDLLL'), arm('arm', 6, 3, 2, 1, '_____GL______LLDRRR')],
  },
  water: {
    glyphs: [glyph('bonder', 3, 3, 0), glyph('bonder', 4, 3, 0)],
    arms: [arm('arm', 2, 3, 3, 1, 'GRRRDLLL'), arm('arm', 6, 3, 0, 1, 'GLLLDRRR'), arm('piston', 4, 4, 1, 1, 'GRRREEDCCLLL')],
  },
  relay: {
    tracks: [{ cells: line(1, 8, 4) }],
    arms: [arm('arm', 1, 4, 3, 1, 'GRRRFFFFFFFDX')],
  },
  ammonia: {
    glyphs: [glyph('bonder', 2, 4, 0)],
    arms: [arm('arm', 5, 4, 2, 2, 'GR__PP______PP______PRRDLLL'), arm('arm', 1, 5, 2, 1, 'GRRRDLLLGRRRDLLLGRRRDLLL')],
  },
  split: {
    glyphs: [glyph('unbonder', 3, 2, 1)],
    arms: [arm('piston', 3, 4, 3, 1, 'GRRRDLLEGCRRDLLL')],
  },
  ozone: {
    glyphs: [glyph('tribonder', 4, 4, 5)],
    arms: [arm('arm', 4, 5, 1, 1, 'GLDRGLLDRRGRRRDLLL'), arm('arm', 3, 5, 0, 2, '___GLDR______LGLDRR')],
  },
  cleanup: {
    glyphs: [glyph('unbonder', 4, 3, 1), glyph('unbonder', 4, 4, 1), glyph('disposal', 4, 3), glyph('disposal', 4, 5)],
    arms: [arm('arm', 2, 6, 4, 2, 'GRRDLL')],
  },
  electrolysis: {
    glyphs: [glyph('unbonder', 4, 3, 1), glyph('unbonder', 4, 4, 1), glyph('bonder', 4, 3, 0)],
    arms: [arm('arm', 2, 6, 4, 2, 'GRRDLL'), arm('arm', 5, 4, 2, 1, '___GRRRDLLL')],
  },
  copies: {
    glyphs: [glyph('duplicator', 4, 3, 0), glyph('bonder', 5, 3, 0)],
    arms: [arm('arm', 4, 2, 3, 1, 'GLLDX'), arm('arm', 5, 4, 1, 1, 'GRRRDLLLGRRRDLLL'), arm('arm', 6, 2, 2, 1, '____GL_______LLDRRR')],
  },
  methane: {
    glyphs: [glyph('bonder', 2, 4, 0)],
    // Hydrogen arm: input and bonder are one turn apart, so G L D X delivers every 4 cycles.
    arms: [arm('arm', 5, 4, 2, 2, 'GRP___PP__P___RRDX'), arm('arm', 0, 4, 1, 2, 'GLDXGLDXGLDXGLDX')],
  },
  ring: {
    glyphs: [glyph('bonder', 3, 4, 5), glyph('bonder', 3, 5, 4)],
    arms: [
      arm('hexa', 4, 4, 0, 1, '__GR__GR__GR__GR__GR__D'),
      arm('arm', 2, 5, 4, 1, 'GRDLGRDLGRDLGRDLGRDLGRDL'),
      arm('arm', 6, 4, 3, 1, '______________________GRRDLL'),
    ],
  },
  // Puzzles 13–25: sulfur, metals, sparks and the new glyphs.
  so2: {
    glyphs: [glyph('bonder', 4, 3, 0)],
    arms: [
      arm('arm', 7, 3, 2, 2, 'GR__PP______RRDLLL'),
      arm('arm', 3, 4, 2, 1, 'GRRRDLLLGRRRDLLL'),
    ],
  },
  handoff: {
    arms: [
      arm('arm', 1, 4, 3, 1, 'GRRRDVLLL'),
      arm('arm', 4, 4, 3, 2, 'WGRRRDVLLL'),
      arm('arm', 8, 4, 3, 2, 'WGRRRDLLL'),
    ],
  },
  spark: {
    glyphs: [glyph('charger', 4, 4, 1)],
    arms: [
      arm('arm', 3, 4, 3, 1, 'GRRRLDLL'),
      arm('arm', 3, 6, 3, 1, 'GRRDLL'),
    ],
  },
  fusion: {
    glyphs: [glyph('fuser', 4, 4, 4)],
    arms: [
      arm('arm', 3, 4, 3, 1, 'GRRRDLLLGRRDLL'),
      arm('arm', 6, 3, 3, 1, 'WGRRDLL'),
    ],
  },
  silver: {
    glyphs: [glyph('charger', 8, 3, 1)],
    arms: [
      arm('arm', 7, 3, 3, 1, 'GRRR______LDLL'),
      arm('arm', 7, 5, 3, 1, 'GRRDLLGRRDLL'),
    ],
  },
  neutral: {
    glyphs: [glyph('duplicator', 6, 4, 0), glyph('bonder', 7, 4, 0), glyph('neutralizer', 7, 4, 0)],
    arms: [
      arm('arm', 6, 3, 3, 1, 'GLLDX'),
      arm('arm', 7, 5, 1, 1, 'GRRRDLLLGRRRDLLL'),
      arm('arm', 8, 3, 2, 1, '_____GLL_____RLLDRRR'),
    ],
  },
  patina: {
    glyphs: [glyph('charger', 5, 5, 1), glyph('bonder', 5, 5, 0)],
    arms: [
      arm('arm', 4, 5, 3, 1, 'GRRRLDLL'),
      arm('arm', 4, 7, 3, 1, 'GRRDLL'),
      arm('arm', 7, 5, 0, 1, 'GRRRDLLL'),
    ],
  },
  chain: {
    tracks: [{ cells: line(4, 9, 2) }],
    glyphs: [glyph('bonder', 4, 4, 0)],
    arms: [
      arm('arm', 3, 5, 0, 1, 'GLDRYYY'),
      arm('arm', 4, 2, 1, 2, '__GF__F___F___FFDX'),
    ],
  },
  gold: {
    glyphs: [glyph('charger', 9, 5, 1)],
    arms: [
      arm('arm', 8, 5, 3, 1, 'GRRR____________LDLL'),
      arm('arm', 8, 7, 3, 1, 'GRRDLLYY'),
    ],
  },
  pyrite: {
    glyphs: [glyph('bonder', 5, 5, 0), glyph('bonder', 6, 5, 0)],
    arms: [
      arm('arm', 4, 5, 3, 1, 'GRRRDLLL'),
      arm('arm', 8, 5, 0, 1, 'GLLLDRRR'),
      arm('piston', 6, 6, 1, 1, 'GRRREEDCCLLL'),
    ],
  },
  wire: {
    tracks: [{ cells: line(4, 8, 2) }],
    glyphs: [glyph('bonder', 4, 4, 0), glyph('charger', 4, 4, 4)],
    arms: [
      arm('arm', 3, 5, 0, 1, 'GLDRYY'),
      arm('arm', 3, 3, 1, 1, 'GLDRYY'),
      arm('arm', 4, 2, 1, 2, '__GF___F___FFDX'),
    ],
  },
  brass: {
    glyphs: [glyph('fuser', 4, 6, 4), glyph('bonder', 6, 4, 0)],
    arms: [
      arm('arm', 3, 6, 3, 1, 'GRRRDLLLGRRDLL'),
      arm('arm', 6, 5, 3, 1, 'WGRRDLLWGRRRDLLL'),
    ],
  },
  standard: {
    glyphs: [glyph('charger', 7, 4, 1), glyph('bonder', 7, 4, 0)],
    arms: [
      arm('arm', 6, 4, 3, 1, 'GRRR____________LDLL'),
      arm('arm', 6, 6, 3, 1, 'GRRDLLYY'),
      arm('arm', 9, 4, 0, 1, 'GRRRDLLL'),
    ],
  },
};
