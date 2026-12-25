// Launch Lab hitboxes: skimming low over a trampoline, boost pad, mine or rare booster counts as
// touching it, but mud and spikes still need a real landing. Then every obstacle with rules of its
// own (swinging, pulsing, moving, pulling), one by one: what it does, and how it can be avoided.
const { run } = require('./harness.cjs');

const assert = (ok, message) => {
  if (!ok) throw new Error(message);
};

run(
  'll-hitbox',
  async (page, { shot }) => {
    await page.evaluate(() => (location.hash = '/play/launch-lab'));
    await page.waitForFunction(() => window.__launchLab);
    const probe = (start, objects, seconds, opts) => page.evaluate(([s, g, t, o]) => window.__launchLab.probe(s, g, t, o), [start, objects, seconds, opts]);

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

    // ---- obstacles with rules of their own
    const check = (label, r, ok, why) => {
      console.log(`${label}: ${r.callouts.join(', ') || 'no callout'} | vx ${r.vx}, vy ${r.vy}, y ${r.y}`);
      assert(ok, `${label}: ${why}, got ${JSON.stringify(r)}`);
    };
    const said = (r, word) => r.callouts.includes(word);
    let r = await probe({ x: 900, y: 40, vx: 500, vy: -300 }, [{ kind: 'fireworks', x: 1000 }], 0.4);
    check('fireworks crate', r, said(r, 'FIREWORKS!') && r.vx > 650 && r.vy > 700, 'should throw the dummy up and on');
    r = await probe({ x: 900, y: 60, vx: 500, vy: -100 }, [{ kind: 'bumpers', x: 1040 }], 0.4);
    check('pinball bumpers', r, said(r, 'PING!') && r.vx > 550 && r.y > 150, 'should knock the dummy up and on');

    // The coils: live for the first half of each 1.8 s, then off.
    const gate = [{ kind: 'tesla', x: 1000 }];
    r = await probe({ x: 900, y: 40, vx: 900, vy: 100 }, gate, 0.3);
    check('coils, live', r, said(r, 'HIGH VOLTAGE!') && r.vx < 500, 'should shock the dummy');
    r = await probe({ x: 900, y: 40, vx: 900, vy: 100 }, gate, 0.3, { clock: 1 });
    check('coils, off', r, !r.hits.length && r.vx > 800, 'should let it through');
    r = await probe({ x: 900, y: 150, vx: 900, vy: 300 }, gate, 0.3);
    check('coils, flown over', r, !r.hits.length, 'should not reach that high');

    // The wrecking ball swings forward from the bottom at 0 s and back again half a period later.
    const crane = [{ kind: 'wrecker', x: 1000 }];
    r = await probe({ x: 940, y: 90, vx: 600, vy: 0 }, crane, 0.4);
    check('wrecking ball, swinging forward', r, said(r, 'WRECKING BALL!') && r.vx > 1300, 'should bat the dummy on');
    r = await probe({ x: 940, y: 90, vx: 600, vy: 0 }, crane, 0.4, { clock: 1.25 });
    check('wrecking ball, swinging back', r, said(r, 'SWATTED!') && r.vx < 300, 'should stop the dummy');
    r = await probe({ x: 900, y: 0, vx: 600, vy: 0, rolling: true }, crane, 0.4);
    check('wrecking ball, rolled under', r, !r.hits.length, 'should pass overhead');

    r = await probe({ x: 900, y: 400, vx: 400, vy: -300 }, [{ kind: 'hotair', x: 1000, y: 300 }], 0.4);
    check('hot-air balloon', r, said(r, 'UP YOU GO!') && r.vy > 400, 'should bounce the dummy');
    r = await probe({ x: 900, y: 900, vx: 600, vy: 0 }, [{ kind: 'twister', x: 1000, y: 900 }], 0.72);
    check('twister', r, said(r, 'TWISTER!') && said(r, 'FLUNG!') && r.vx > 800 && r.vy > 600, 'should hold the dummy, then fling it');

    // Ice: no jetpack or steering until it melts, but a slingshot hit breaks it.
    r = await probe({ x: 900, y: 1200, vx: 600, vy: 0 }, [{ kind: 'frost', x: 1000, y: 1200 }], 0.5, { steer: { x: 1, y: 0 } });
    check('frost cloud', r, said(r, 'FROZEN!') && r.vx < 400, 'should freeze and slow the dummy');
    const ice = await page.evaluate(async () => {
      const L = window.__launchLab;
      document.querySelector('.kit-overlay').hidden = true;
      const wait = (ms) => new Promise((done) => setTimeout(done, ms));
      L.stage({ dummy: { x: 5000, y: 3000, vx: 500, vy: 0 }, objects: [], ice: 1.6, boosts: 1 });
      L.stage(null);
      await wait(100);
      const before = L.frozen;
      const c = L.clientAtDummy(0, 0);
      const canvas = document.querySelector('.kit-canvas');
      canvas.dispatchEvent(new PointerEvent('pointerdown', { clientX: c.x, clientY: c.y, bubbles: true }));
      await wait(500);
      return { before, after: L.frozen, callouts: L.floaters };
    });
    console.log('pellet at the ice:', JSON.stringify(ice));
    assert(ice.before > 1 && ice.after === 0, 'a slingshot hit should break the ice early');

    // Height labels all sit in the same place on the gauge, so there is only ever one.
    r = await probe({ x: 900, y: 60, vx: 300, vy: 2400 }, [], 0.3);
    check('climbing through two heights', r, r.y > 500 && r.callouts.join() === 'CLOUDS', 'should show only the last height label');

    // The missile homes a little. From one and the same start, steering decides whether it hits.
    const missile = [{ kind: 'missile', x: 1900, y: 5000 }];
    const cruise = { x: 900, y: 5000, vx: 900, vy: 330 };
    r = await probe(cruise, missile, 0.8, { steer: { x: 1, y: 0 } });
    check('missile, steered into', r, said(r, 'MISSILE HIT!') && r.vx < 500, 'should hit');
    r = await probe(cruise, missile, 0.8, { steer: { x: 0, y: -1 } });
    check('missile, dodged', r, !r.hits.length, 'should miss a dummy that dives');

    r = await probe({ x: 700, y: 2000, vx: 900, vy: 0 }, [{ kind: 'slip', x: 1100, y: 1990 }], 0.6);
    check('slipstream', r, said(r, 'SLIPSTREAM!') && r.vx > 1200 && r.y > 1900, 'should carry the dummy faster without falling');
    r = await probe({ x: 700, y: 4000, vx: 1500, vy: 0 }, [{ kind: 'comet', x: 1000, y: 4000 }], 0.5);
    check('comet', r, said(r, 'COMET RIDE!') && r.vx > 2300, 'should carry the dummy off');
    const hole = [{ kind: 'hole', x: 1000, y: 4000 }];
    r = await probe({ x: 700, y: 4000, vx: 1500, vy: 100 }, hole, 0.4);
    check('black hole, straight in', r, said(r, 'SPAGHETTIFIED!') && r.vx < 400, 'should stop the dummy');
    r = await probe({ x: 700, y: 4120, vx: 1500, vy: 150 }, hole, 0.5);
    check('black hole, skimmed', r, said(r, 'GRAVITY ASSIST!') && r.vx > 1800, 'should sling the dummy on');
    r = await probe({ x: 700, y: 4420, vx: 1500, vy: 100 }, hole, 0.5);
    check('black hole, well clear', r, !r.hits.length, 'should leave it alone');

    // The crash cage takes one hit from any of the new hazards.
    const saved = await page.evaluate(() => {
      const L = window.__launchLab;
      L.save.levels.shield = 1;
      const out = {};
      for (const [kind, start, object, opts] of [
        ['tesla', { x: 900, y: 40, vx: 900, vy: 100 }, { x: 1000 }],
        ['wrecker', { x: 940, y: 90, vx: 600, vy: 0 }, { x: 1000 }, { clock: 1.25 }],
        ['frost', { x: 900, y: 1200, vx: 600, vy: 0 }, { x: 1000, y: 1200 }],
        ['missile', { x: 900, y: 5000, vx: 900, vy: 330 }, { x: 1550, y: 5000 }],
        ['hole', { x: 700, y: 4000, vx: 1500, vy: 100 }, { x: 1000, y: 4000 }],
      ]) out[kind] = L.probe(start, [{ kind, ...object }], 0.8, opts).callouts.includes('CAGE SAVED YOU');
      L.save.levels.shield = 0;
      return out;
    });
    console.log('crash cage:', JSON.stringify(saved));
    assert(Object.values(saved).every(Boolean), `the crash cage should absorb every new hazard, got ${JSON.stringify(saved)}`);
    await shot('after');
  },
  { query: '?debug' },
);
