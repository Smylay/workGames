// Rally: a recording of a drive, to find out afterwards why the car did what it did. V starts and stops it.
// Everything up to makeTape has no page code, so it also runs in Node (dev/tests/rally-tape.cjs reads the recordings).
//
//   const tape = Rally.makeTape({ canvas, car, driver, about });    // about(): the settings of this moment
//   tape.start();
//   tape.before(raw, dt, steps);       // every frame, right before the car is stepped
//   tape.after({ s, d, time, work });  // and right after the frame is drawn, in the same turn, or the picture is gone
//   tape.note('key', 'KeyR');          // something happened: a key, a hit
//   tape.flag();                       // the driver says: this was wrong
//   tape.stop();  await tape.file(words)   // a zip: drive.json, frames.csv, pictures/
//
// How it can be driven again: the car has no luck in it, so the same start, the same keys in the same steps and the same
// numbers give the same drive. drive.json has the start and all the numbers, frames.csv the keys and the steps of every
// frame. Whenever something else moves the car or changes a setting (R, G, a slider), before() notices by itself and
// keeps a new start. There is also one for every second, to look at a corner without driving up to it.
//
// Twenty pictures a second would be a thousand files a minute, so the pictures of one second share one sheet.
(() => {
  const Rally = (globalThis.Rally = globalThis.Rally || {});
  const DEG = 180 / Math.PI;
  const VERSION = 1;

  // ---------------------------------------------------------------- the state of everything that moves
  const plain = (v) => typeof v === 'number' || typeof v === 'boolean';
  const own = (o) => Object.fromEntries(Object.entries(Object.getOwnPropertyDescriptors(o)).filter(([, d]) => 'value' in d && plain(d.value)).map(([k, d]) => [k, d.value]));

  /** The car and the driver's hands, whole: from here the drive goes on exactly as it did. */
  function freeze(car, driver) {
    return {
      car: own(car),
      wheels: car.wheels.map((w) => ({ ...own(w), cells: [...w.cells], g: own(w.g), surface: { ...own(w.g.surface), a: w.g.surface.a.id, b: w.g.surface.b.id } })),
      driver: own(driver),
    };
  }
  function thaw(car, driver, state) {
    Object.assign(car, state.car);
    state.wheels.forEach(({ cells, g, surface, ...rest }, i) => {
      const w = car.wheels[i];
      Object.assign(w, rest);
      w.cells.set(cells);
      Object.assign(w.g, g);
      Object.assign(w.g.surface, surface, { a: Rally.SURFACES[surface.a], b: Rally.SURFACES[surface.b] });
    });
    Object.assign(driver, state.driver);
    car.load({}); // works out which way it points
  }

  /** Every number that decides how it drives, as it was: they will have been changed by the time somebody looks. */
  const numbers = (car) =>
    JSON.parse(JSON.stringify({ surfaces: Rally.SURFACES, spec: car.spec, brakes: Rally.BRAKES, grips: Rally.GRIPS, hands: Rally.HANDS, help: Rally.HELP }, (k, v) => (v === Infinity ? 'Infinity' : v)));
  /** Put such numbers back in place. */
  function setNumbers(car, all) {
    const real = JSON.parse(JSON.stringify(all), (k, v) => (v === 'Infinity' ? Infinity : v));
    for (const [home, from] of [[Rally.SURFACES, real.surfaces], [Rally.BRAKES, real.brakes], [Rally.GRIPS, real.grips], [Rally.HELP, real.help]]) for (const [id, v] of Object.entries(from)) home[id] = Object.assign(home[id] || {}, v);
    Object.assign(car.spec, real.spec);
    Object.assign(Rally.HANDS, real.hands);
    car.retune();
  }

  // ---------------------------------------------------------------- one line for every frame
  const r1 = (v) => Math.round(v * 10) / 10;
  const r2 = (v) => Math.round(v * 100) / 100;
  const r3 = (v) => Math.round(v * 1000) / 1000;
  const r4 = (v) => Math.round(v * 10000) / 10000;
  // [name, value]. q: the frame { n, clock, dt, steps, picture, work, s, d, time, raw }, c: the car, m: the driver.
  const COLUMNS = [
    ['frame', (q) => q.n], ['clock_ms', (q) => r1(q.clock)], ['dt_ms', (q) => r3(q.dt * 1000)], ['steps', (q) => q.steps], ['picture', (q) => q.picture], ['work_ms', (q) => r1(q.work)],
    ['key_steer', (q) => q.raw.steer], ['key_gas', (q) => q.raw.throttle], ['key_brake', (q) => q.raw.brake], ['key_handbrake', (q) => q.raw.handbrake], ['pad', (q) => +!!q.raw.analog],
    ['lap_s', (q) => r3(q.time)], ['road_m', (q) => r1(q.s)], ['off_middle_m', (q) => r2(q.d)],
    ['x', (q, c) => r4(c.x)], ['y', (q, c) => r4(c.y)], ['z', (q, c) => r4(c.z)],
    ['kmh', (q, c) => r2(c.speed * 3.6)], ['forward_kmh', (q, c) => r2(c.forward * 3.6)], ['slide_deg', (q, c) => r2(c.slide * DEG)], ['turning_deg_s', (q, c) => r1(c.turning * DEG)],
    ['heading_deg', (q, c) => r2(c.heading * DEG)], ['nose_up_deg', (q, c) => r2(Math.asin(Math.max(-1, Math.min(1, c.f[1]))) * DEG)], ['lean_right_deg', (q, c) => r2(-Math.asin(Math.max(-1, Math.min(1, c.r[1]))) * DEG)],
    ['g_forward', (q, c) => r3(c.gLong)], ['g_right', (q, c) => r3(c.gLat)], ['g_up', (q, c) => r3(c.gUp)], ['air_s', (q, c) => r3(c.air)],
    ['gear', (q, c) => c.gear], ['rpm', (q, c) => Math.round(c.rpm)], ['boost', (q, c) => r2(c.boost)], ['gas', (q, c) => r3(c.throttle)], ['brake', (q, c) => r3(c.brake)],
    ['wheel_deg', (q, c, m) => r2(m.wheel * DEG)], ['hand', (q, c, m) => r3(m.hand)], ['catching', (q, c, m) => r3(m.catching)], ['calm', (q, c, m) => r3(m.calm)], ['foot_eases_gas', (q, c, m) => r3(m.easeGas)], ['foot_eases_brake', (q, c, m) => r3(m.easeStop)],
    // Slip is told in shares of the best: 1 is the most grip, more is past it.
    ...['fl', 'fr', 'rl', 'rr'].flatMap((name, i) => [
      [`${name}_load_n`, (q, c) => Math.round(c.wheels[i].load)], [`${name}_slip`, (q, c) => r2(c.wheels[i].rho)], [`${name}_spin_slip`, (q, c) => r2(c.wheels[i].rhoX)],
      [`${name}_slip_deg`, (q, c) => r1(c.wheels[i].down ? Math.atan2(c.wheels[i].vy, Math.abs(c.wheels[i].vx) + 0.01) * DEG : 0)], [`${name}_side_n`, (q, c) => Math.round(c.wheels[i].fy)], [`${name}_drive_n`, (q, c) => Math.round(c.wheels[i].fx)],
      [`${name}_squeeze_m`, (q, c) => r3(c.wheels[i].s)], [`${name}_ground`, (q, c) => { const s = c.wheels[i].g.surface; return c.wheels[i].down ? (s.t > 0.5 ? s.b : s.a).id : 'air'; }],
    ]),
  ];

  // ---------------------------------------------------------------- the recording
  const PER_SECOND = 20;
  const WIDE = 480; // of one picture
  const ACROSS = 4;
  const DOWN = 5;
  const LONGEST = 120; // seconds
  const HEAVIEST = 24e6; // bytes: more than about 30 MB is refused by most chats and mail
  const SHEET = 230e3; // bytes a sheet should stay under
  const RED = '#ff4a38';

  function makeTape({ canvas, car, driver, about, gpu = () => '' }) {
    let on = false;
    let held = null; // the frame between before() and after()
    let got = null;
    let mark = '';
    let q = 0.62;
    const sheet = document.createElement('canvas');
    const g = sheet.getContext('2d', { alpha: false, willReadFrequently: false }); // stays on the graphics chip

    function start() {
      const high = Math.round(WIDE * Math.min(0.75, Math.max(0.4, canvas.clientHeight / (canvas.clientWidth || 1))) / 2) * 2;
      sheet.width = WIDE * ACROSS;
      sheet.height = high * DOWN;
      got = { version: VERSION, when: new Date().toISOString(), lines: [COLUMNS.map(([name]) => name).join(',')], starts: [], events: [], flags: 0, sheets: [], waiting: [], bytes: 0, n: 0, pictures: 0, t0: performance.now(), clock: 0, played: 0, due: 0, high, numbers: numbers(car), gpu: gpu(), costs: [] };
      mark = '';
      held = null;
      q = 0.62;
      on = true;
    }

    /** What cannot change by driving alone. Different from the last frame: something else moved the car or set it up anew. */
    const signature = () => [car.x, car.y, car.z, car.vx, car.vz, car.qy, car.ticks, car.gearTo, car.shifting, car.hold, driver.hand, driver.wheel, driver.reverse].join() + JSON.stringify(about());

    function before(raw, dt, steps) {
      if (!on) return;
      const cut = signature() !== mark;
      const second = Math.floor(got.played);
      if (cut || second !== got.second) {
        got.second = second;
        const now = about();
        const tune = JSON.stringify(now.tune);
        got.starts.push({ frame: got.n, why: cut ? 'changed' : 'second', about: cut ? now : undefined, numbers: got.n && tune !== got.tune ? numbers(car) : undefined, state: freeze(car, driver) });
        got.tune = tune;
      }
      held = { n: got.n, clock: performance.now() - got.t0, dt, steps, picture: '', raw: { ...raw } };
    }

    function after(where) {
      if (!on || !held) return;
      const frame = Object.assign(held, where);
      held = null;
      got.played += frame.dt;
      got.clock = frame.clock;
      got.due += frame.dt;
      if (got.due >= 1 / PER_SECOND - 0.004) {
        got.due = Math.min(0.02, Math.max(0, got.due - 1 / PER_SECOND));
        const t = performance.now();
        shoot(frame);
        got.costs.push(performance.now() - t);
      }
      got.lines.push(COLUMNS.map(([, value]) => value(frame, car, driver)).join(','));
      got.n++;
      mark = signature();
      if (got.played >= LONGEST || got.bytes >= HEAVIEST) stop();
    }

    // ---------------------------------------------------------------- pictures
    function shoot(frame) {
      const at = got.pictures % (ACROSS * DOWN);
      const x = (at % ACROSS) * WIDE;
      const y = Math.floor(at / ACROSS) * got.high;
      frame.picture = ++got.pictures;
      g.fillStyle = '#000';
      g.fillRect(x, y, WIDE, got.high);
      const k = Math.min(WIDE / canvas.width, got.high / canvas.height);
      g.drawImage(canvas, x + (WIDE - canvas.width * k) / 2, y + (got.high - canvas.height * k) / 2, canvas.width * k, canvas.height * k);
      stamp(x, y, frame);
      if (at === ACROSS * DOWN - 1) develop();
    }
    /** What the driver was doing, on the picture itself. */
    function stamp(x, y, frame) {
      const h = 34;
      const top = y + got.high - h;
      const { raw } = frame;
      g.fillStyle = 'rgba(0,0,0,0.72)';
      g.fillRect(x, top, WIDE, h);
      g.font = '600 13px system-ui, sans-serif';
      g.textBaseline = 'middle';
      const line = top + h / 2 + 1;
      const say = (text, at, tone = '#fff') => {
        g.fillStyle = tone;
        g.fillText(text, x + at, line);
      };
      say(`${frame.picture}`, 7, '#9fb0bd');
      say(`${got.played.toFixed(2)} s`, 42);
      say(`${Math.round(car.speed * 3.6)} km/h`, 104);
      const slide = Math.round(car.slide * DEG);
      say(`slide ${slide}°`, 172, Math.abs(slide) > 30 ? RED : Math.abs(slide) > 12 ? '#ffc85a' : '#fff');
      // the keys, as they lie: left, right, gas, brake, handbrake
      const keys = [['◄', Math.max(0, raw.steer)], ['►', Math.max(0, -raw.steer)], ['▲', raw.throttle], ['▼', raw.brake], ['H', raw.handbrake]];
      g.textAlign = 'center';
      keys.forEach(([name, v], i) => {
        const at = x + 252 + i * 24;
        g.fillStyle = 'rgba(255,255,255,0.16)';
        g.fillRect(at, top + 7, 20, 20);
        g.fillStyle = i === 3 || i === 4 ? RED : '#5fd08a';
        g.fillRect(at, top + 27 - 20 * v, 20, 20 * v);
        g.fillStyle = '#fff';
        g.fillText(name, at + 10, line);
      });
      g.textAlign = 'left';
      // the front wheels: which way they point, against which way the car goes
      const mid = x + 424;
      const lock = car.spec.lock;
      g.fillStyle = 'rgba(255,255,255,0.16)';
      g.fillRect(mid - 46, top + 7, 92, 20);
      const px = (a) => mid - Math.max(-1, Math.min(1, a / lock)) * 46;
      g.fillStyle = '#ffc85a';
      g.fillRect(px(driver.travel) - 1.5, top + 7, 3, 20);
      g.fillStyle = '#fff';
      g.fillRect(px(driver.wheel) - 2, top + 7, 4, 20);
      if (got.lit > 0) {
        got.lit--;
        g.strokeStyle = RED;
        g.lineWidth = 6;
        g.strokeRect(x + 3, y + 3, WIDE - 6, got.high - 6);
      }
    }
    /** The sheet is full: turn it into a file while the next one is being filled. */
    function develop() {
      const { sheets, waiting } = got;
      const mine = got;
      const i = sheets.push(null) - 1;
      const t = performance.now();
      waiting.push(new Promise((done) => {
        sheet.toBlob((blob) => {
          sheets[i] = blob;
          if (blob) {
            mine.bytes += blob.size;
            if (blob.size > SHEET) q = Math.max(0.3, q - 0.06);
          }
          done();
        }, 'image/jpeg', q);
      }));
      got.costs.push(performance.now() - t);
      g.fillStyle = '#000';
      g.fillRect(0, 0, sheet.width, sheet.height);
    }

    function stop() {
      if (!on) return;
      on = false;
      held = null;
      if (got.pictures % (ACROSS * DOWN)) develop();
    }

    function flag() {
      if (!on) return 0;
      got.events.push({ frame: got.n, type: 'wrong', number: ++got.flags });
      got.lit = 6;
      return got.flags;
    }
    function note(type, what) {
      if (on) got.events.push({ frame: got.n, type, what });
    }

    const readMe = (words) => [
      'A recording of a drive in the rally game of WorkGames.', '',
      `Recorded ${got.when}, ${got.played.toFixed(1)} seconds, ${got.pictures} pictures, ${got.flags} moments marked as wrong.`, '',
      'drive.json    the settings, every number of the car, the starts and the marked moments',
      'frames.csv    one line for every frame: keys, car, tyres',
      `pictures/     ${ACROSS * DOWN} pictures on a sheet, one second, left to right and then down.`,
      '              Under each: number, time, speed, slide, keys held, and the front wheels',
      '              (white: where they point; yellow: where the car is going)', '',
      'It has the name of the graphics chip and of the browser in it, and the words below. Nothing else about the PC.', '',
      `What the driver wrote: ${words || '(nothing)'}`, '',
    ].join('\r\n');

    /** Everything in one zip. */
    async function file(words = '') {
      await Promise.all(got.waiting);
      const { version, when, starts, events, numbers: figures, high, costs } = got;
      const drive = {
        version, when, words, seconds: r2(got.played), frames: got.n, pictures: { count: got.pictures, perSecond: PER_SECOND, wide: WIDE, high, across: ACROSS, down: DOWN },
        screen: { gpu: got.gpu, browser: navigator.userAgent, window: [innerWidth, innerHeight], ratio: devicePixelRatio, canvas: [canvas.width, canvas.height] },
        recording: { ms: r1(costs.reduce((a, b) => a + b, 0)), worst: r1(Math.max(0, ...costs)) }, // what it cost the game itself
        events, numbers: figures, starts,
      };
      const parts = [['read-me.txt', readMe(words)], ['drive.json', JSON.stringify(drive)], ['frames.csv', got.lines.join('\n')]];
      got.sheets.forEach((blob, i) => blob && parts.push([`pictures/${String(i + 1).padStart(3, '0')}.jpg`, blob]));
      return Rally.zip(parts);
    }

    return {
      start, before, after, stop, flag, note, file,
      get on() {
        return on;
      },
      /** Something is waiting to be saved. */
      get full() {
        return !on && !!got && got.n > 0;
      },
      clear() {
        on = false;
        got = null;
      },
      get seconds() {
        return got ? got.played : 0;
      },
      get size() {
        return got ? got.bytes : 0;
      },
      get flags() {
        return got ? got.flags : 0;
      },
      get pictures() {
        return got ? got.pictures : 0;
      },
      get name() {
        const d = new Date(got.when);
        const two = (v) => String(v).padStart(2, '0');
        return `rally-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}.zip`;
      },
    };
  }

  // ---------------------------------------------------------------- a zip, without a library
  const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1;
    return n >>> 0;
  });
  function crc(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  /** files: [name, text or Blob]. Text is squeezed when the browser can; pictures already are. */
  async function zip(files) {
    const out = [];
    const list = [];
    let at = 0;
    const now = new Date();
    const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    for (const [name, what] of files) {
      const title = new TextEncoder().encode(name);
      const bytes = typeof what === 'string' ? new TextEncoder().encode(what) : new Uint8Array(await what.arrayBuffer());
      let body = bytes;
      let method = 0;
      if (typeof what === 'string' && typeof CompressionStream === 'function') {
        try {
          body = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
          method = 8;
        } catch {
          body = bytes; // an older browser without this kind: then not squeezed
        }
      }
      const sum = crc(bytes);
      const head = (signature, extra) => {
        const v = new DataView(new ArrayBuffer(extra ? 46 : 30));
        let o = 0;
        const two = (n) => (v.setUint16(o, n, true), (o += 2));
        const four = (n) => (v.setUint32(o, n, true), (o += 4));
        four(signature);
        if (extra) two(20);
        two(20);
        two(0x0800); // names are UTF-8
        two(method);
        two(time);
        two(date);
        four(sum);
        four(body.length);
        four(bytes.length);
        two(title.length);
        two(0);
        if (extra) {
          two(0);
          two(0);
          two(0);
          four(0);
          four(at);
        }
        return new Uint8Array(v.buffer);
      };
      list.push(head(0x02014b50, true), title);
      const local = head(0x04034b50, false);
      out.push(local, title, body);
      at += local.length + title.length + body.length;
    }
    const size = list.reduce((n, part) => n + part.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, size, true);
    end.setUint32(16, at, true);
    return new Blob([...out, ...list, new Uint8Array(end.buffer)], { type: 'application/zip' });
  }

  Object.assign(Rally, { makeTape, freeze, thaw, numbers, setNumbers, zip, TAPE: { VERSION, COLUMNS, PER_SECOND, LONGEST } });
})();
