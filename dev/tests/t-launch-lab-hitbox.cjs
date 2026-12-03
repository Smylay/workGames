// Launch Lab ground hitboxes: skimming low over a trampoline, boost pad, mine or rare booster
// counts as touching it, but hazards (mud, spikes) still need a real landing.
const { run } = require('./harness.cjs');

const assert = (ok, message) => {
  if (!ok) throw new Error(message);
};

run(
  'll-hitbox',
  async (page, { shot }) => {
    await page.evaluate(() => (location.hash = '/play/launch-lab'));
    await page.waitForFunction(() => window.__launchLab);
    const probe = (start, ground, seconds) => page.evaluate(([s, g, t]) => window.__launchLab.probe(s, g, t), [start, ground, seconds]);

    // A low, flat skim: feet 14 px up at x = 900, falling slowly. It crosses the objects at x = 945
    // between 14 and 7 px up, and touches down near x = 1030, past all of them.
    const skim = { x: 900, y: 14, vx: 800, vy: -10 };
    const cases = [
      // [label, object, should it count?]
      ['trampoline under a skim', { kind: 'trampoline', x: 945, w: 70 }, true],
      ['boost pad under a skim', { kind: 'boostpad', x: 945, w: 70 }, true],
      ['mine under a skim', { kind: 'mine', x: 945, w: 30 }, true],
      ['spikes under a skim', { kind: 'spikes', x: 945, w: 54 }, false],
      ['mud under a skim', { kind: 'mud', x: 945, w: 110 }, false],
      // Rare boosters use the same touch rule.
      ['geyser under a skim', { kind: 'geyser', x: 945, w: 80, rare: true }, true],
      ['stunt ramp under a skim', { kind: 'ramp', x: 945, w: 80, rare: true }, true],
      ['relay cannon under a skim', { kind: 'relay', x: 945, w: 80, rare: true }, true],
    ];
    for (const [label, object, expected] of cases) {
      const r = await probe(skim, [object], 0.25);
      const hit = r.hits.includes(object.kind) || r.endReason === 'Landed on spikes';
      console.log(`${label}: ${hit ? 'hit' : 'missed'} | callouts ${r.callouts.join(', ') || 'none'} | ends at y ${r.y}, vy ${r.vy}`);
      assert(hit === expected, `${label} should ${expected ? '' : 'not '}count`);
    }

    // Clearly above it: no contact.
    const high = await probe({ x: 900, y: 60, vx: 700, vy: 0 }, [{ kind: 'trampoline', x: 1000, w: 70 }], 0.2);
    console.log('trampoline 60 px below the dummy:', high.hits.join(', ') || 'missed');
    assert(!high.hits.length, 'a dummy well above a trampoline should not trigger it');

    // The geyser's steam column reaches well above the vent; a trampoline at that height misses.
    const column = await probe({ x: 900, y: 100, vx: 700, vy: 0 }, [{ kind: 'geyser', x: 1000, w: 80, rare: true }], 0.2);
    console.log('geyser 100 px below the dummy:', column.hits.join(', ') || 'missed', '| vy', column.vy);
    assert(column.hits.includes('geyser') && column.vy > 1000, 'flying through the steam column should launch the dummy upwards');
    // The relay cannon holds the dummy for a moment, then fires it up and away.
    const relay = await probe({ x: 900, y: 14, vx: 500, vy: -10 }, [{ kind: 'relay', x: 945, w: 80, rare: true }], 0.8);
    console.log(`relay cannon: ${relay.callouts.join(', ')} | leaves at vx ${relay.vx}, vy ${relay.vy}`);
    assert(relay.callouts.includes('RELAY CANNON!') && relay.vx > 400 && relay.vy > 300, 'the relay cannon should fire the dummy again');

    // Landing on things still works as before.
    const land = await probe({ x: 990, y: 80, vx: 100, vy: -500 }, [{ kind: 'spikes', x: 1010, w: 54 }], 0.5);
    console.log('landing on spikes:', land.endReason);
    assert(land.endReason === 'Landed on spikes', 'landing on spikes should still end the run');
    const roll = await probe({ x: 900, y: 0, vx: 400, vy: 0, rolling: true }, [{ kind: 'trampoline', x: 1000, w: 70 }], 0.4);
    console.log('rolling into a trampoline:', roll.callouts.join(', '));
    assert(roll.callouts.includes('BOING!'), 'rolling into a trampoline should bounce');
    await shot('after');
  },
  { query: '?debug' },
);
