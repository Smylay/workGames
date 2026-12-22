// Drawn car interiors shared by Apex Circuit and Fast Lane. The 3D world shows through the windscreen
// and side windows. Load after ink.js, with cockpit.css; the colours come from the look's `cabin`.
//
//   const ck = WorkGames.cockpit({ kind: 'street', hand: 'right' });   // or 'race', 'left'
//   parent.append(ck.el);
//   ck.layout(width, height);              // on every resize, in CSS pixels
//   ck.set({ speed, frac, rpm, gear, steer, lat, buzz, dark });
//   ck.mirror                              // { x, y, w, h } of the mirror glass, in CSS pixels
//
// The picture is laid out for the window it is given instead of being stretched or cropped: roof parts
// hang from the top edge, the dashboard stands on the bottom edge, and the gap between them is glass.
// It is drawn once. Only the parts that move (wheel, needles, lever, charm) are separate layers, and
// they only ever get a CSS transform, so a slow PC does not redraw the interior every frame.
(function () {
  'use strict';
  const WG = window.WorkGames || (window.WorkGames = {});

  WG.cockpit = function ({ kind = 'street', hand = 'left', unit = 'km/h' } = {}) {
    const race = kind === 'race';
    const flip = hand === 'right' ? -1 : 1;
    const el = document.createElement('div');
    el.className = `ck ck--${kind}`;
    el.setAttribute('aria-hidden', 'true');
    const layer = (name) => {
      const d = document.createElement('div');
      d.className = `ck-layer ck-${name}`;
      el.append(d);
      return d;
    };
    const cabin = layer('cabin');
    const gauges = layer('gauges');
    const lever = layer('lever');
    const wheel = layer('wheel');
    const charm = layer('charm');
    const dim = layer('dim');

    // Art is drawn for a left-hand-drive car on a 1600 × 900 sheet with x = 0 in the middle.
    let W = 1600;
    let H = 900;
    let s = 1;
    let kx = 1;
    let kr = 1;
    let dialMax = 400;
    let radio = 'FM';
    let mirrorLive = true;
    const mirror = { x: 0, y: 0, w: 0, h: 0 };
    const f1 = (v) => Math.round(v * 10) / 10;
    const X = (u) => W / 2 + u * kx;
    const Y = (y) => (y < 330 ? y : y + H - 900);
    /** Place a path drawn on the sheet: x spreads with the window, y keeps to its nearest edge. */
    const D = (d) => d.replace(/(-?[\d.]+)[ ,](-?[\d.]+)/g, (_, x, y) => `${f1(X(+x))} ${f1(Y(+y))}`);
    const p = (cls, d, more = '') => `<path class="${cls}" d="${D(d)}" ${more}/>`;
    /** The same path on both sides of the car. */
    const both = (cls, d) => p(cls, d) + p(cls, d.replace(/(-?[\d.]+)([ ,])(-?[\d.]+)/g, (_, x, m, y) => `${-x}${m}${y}`));
    /** Parts that must not stretch (dials, knobs) go in here, drawn around their own middle. */
    const at = (u, y, inner, k = kr) => `<g transform="translate(${f1(X(u))} ${f1(Y(y))}) scale(${f1(k * 100) / 100})">${inner}</g>`;
    const circle = (cls, x, y, r) => `<circle class="${cls}" cx="${x}" cy="${y}" r="${r}"/>`;
    const rect = (cls, x, y, w, h, r = 4) => `<rect class="${cls}" x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}"/>`;
    /** Pen shading: short tapered strokes along a slant. */
    function pen(x, y, w, h, n, slant = 0.7) {
      let d = '';
      for (let i = 0; i < n; i++) {
        const j = Math.abs(Math.sin(i * 12.9898 + x) * 43758.5453) % 1;
        const x0 = x + (w * (i + 0.5 * j)) / n;
        const y0 = y + h * (0.12 * j);
        const l = h * (0.62 + 0.38 * (1 - j));
        d += `M${f1(x0)} ${f1(y0 + l)}Q${f1(x0 + l * slant * 0.5 - 2.4)} ${f1(y0 + l * 0.5)} ${f1(x0 + l * slant)} ${f1(y0)}Q${f1(x0 + l * slant * 0.5 + 2.4)} ${f1(y0 + l * 0.5 + 1)} ${f1(x0)} ${f1(y0 + l)}Z`;
      }
      return d;
    }
    const penP = (...a) => p('pen', pen(...a));

    // ---------------------------------------------------------------- parts both cars share
    const WX = -300; // the driver's side
    const GLASS = { w: 296, h: 72, y: 118 };

    function bonnet() {
      return (
        p('paint', 'M-470 566C-400 512 -190 498 0 498C190 498 400 512 470 566Z') +
        p('paint-hi n', 'M-392 536C-300 514 -170 506 -70 505L-90 514C-190 516 -300 524 -372 544Z') +
        p('ink n', 'M-46 499L46 499L62 566L-62 566Z') +
        both('l3', 'M-150 502C-170 520 -186 540 -196 566')
      );
    }
    function pillars() {
      return (
        // Door frame, then the windscreen pillar with its lit inner edge.
        both('mid', 'M-722 104L-636 98C-592 232 -524 414 -452 552L-552 584C-606 430 -676 236 -722 104Z') +
        both('sh n', 'M-722 104L-694 102C-650 236 -582 426 -526 574L-552 584C-606 430 -676 236 -722 104Z') +
        both('lite n', 'M-650 99L-638 98C-594 232 -526 414 -456 550L-468 554C-538 416 -606 234 -650 99Z') +
        both('l1', 'M-722 104C-676 236 -606 430 -552 584') +
        both('l1', 'M-636 98C-592 232 -524 414 -452 552') +
        p('pen', pen(-652, 210, 60, 70, 5, 0.5) + pen(-606, 330, 62, 70, 5, 0.5)) +
        p('pen', pen(596, 210, 60, 70, 5, 0.5) + pen(548, 330, 62, 70, 5, 0.5))
      );
    }
    function wingMirrors() {
      return both('paint', 'M-598 556L-640 574L-640 590L-590 596Z') + both('paint', 'M-756 520C-752 502 -736 496 -704 496C-664 496 -640 506 -634 524L-630 590C-632 604 -646 610 -676 612L-734 616C-750 616 -758 608 -758 592Z') + both('glass', 'M-742 526C-740 514 -728 510 -702 510C-670 510 -652 518 -648 530L-646 584C-648 594 -658 596 -680 598L-730 602C-740 602 -744 596 -744 586Z') + both('shine', 'M-728 590L-690 516L-672 518L-706 594Z');
    }
    function glare() {
      return p('glare n', 'M-560 330L-330 96L-250 92L-520 420Z') + p('glare n', 'M-500 452L-196 90L-172 90L-486 480Z') + p('glare n', 'M330 520L560 210L578 250L400 528Z');
    }
    function mirrorFrame() {
      const { w, h, y } = GLASS;
      const a = w / 2;
      const hole = `M${-a + 12} ${y}H${a - 12}Q${a} ${y} ${a} ${y + 12}V${y + h - 12}Q${a} ${y + h} ${a - 12} ${y + h}H${-a + 12}Q${-a} ${y + h} ${-a} ${y + h - 12}V${y + 12}Q${-a} ${y} ${-a + 12} ${y}Z`;
      const o = a + 15;
      return at(
        0,
        0,
        `<path class="mid" d="M-20 84H20L26 118H-26Z"/>
         <g class="ck-still"><path class="glass n" d="${hole}"/><path class="hide n" opacity=".55" d="M${-a} ${y + h - 26}L-60 ${y + h - 34}L70 ${y + h - 30}L${a} ${y + h - 24}V${y + h}H${-a}Z"/><path class="mid n" d="M-16 ${y + h - 32}L14 ${y + h - 32}L64 ${y + h}H-76Z"/><path class="shine" d="M-96 ${y + h}L-52 ${y}H-26L-70 ${y + h}Z"/></g>
         <path class="top" fill-rule="evenodd" d="M${-o + 16} ${y - 15}H${o - 16}Q${o} ${y - 15} ${o} ${y + 4}L${o - 5} ${y + h}Q${o - 8} ${y + h + 15} ${o - 26} ${y + h + 15}H${-o + 26}Q${-o + 8} ${y + h + 15} ${-o + 5} ${y + h}L${-o} ${y + 4}Q${-o} ${y - 15} ${-o + 16} ${y - 15}Z${hole}"/>
         <path class="l3 lit-line" d="M${-o + 26} ${y - 8}H${o - 26}"/>`,
        1,
      );
    }
    function doors() {
      const trim = 'M-830 690L-552 584L-522 600C-528 628 -540 640 -560 648L-830 752Z';
      return (
        both('mid', 'M-830 690L-552 584L-500 610L-452 930L-830 930Z') +
        both('top', trim) +
        both('lite n', 'M-830 694L-552 588L-536 596L-830 712Z') +
        both('l2', 'M-830 752L-560 648C-540 640 -528 628 -522 600') +
        both('l1', 'M-830 690L-552 584')
      );
    }

    // ---------------------------------------------------------------- the road car
    function streetRoof() {
      return (
        p('lin2', 'M-840 -40L840 -40L840 122L722 104C420 74 210 66 0 66C-210 66 -420 74 -722 104L-840 122Z') +
        p('pen', pen(-820, 40, 90, 60, 6, 0.6) + pen(726, 40, 90, 60, 6, 0.6)) +
        // Sun visors.
        both('lin', 'M-636 -40L-182 -40C-170 20 -172 62 -186 84C-196 96 -214 96 -236 96C-366 98 -500 108 -604 122C-634 126 -650 112 -650 84Z') +
        both('lin2 n', 'M-650 70C-520 58 -340 52 -176 52C-176 66 -180 76 -186 84C-196 96 -214 96 -236 96C-366 98 -500 108 -604 122C-634 126 -650 112 -650 84Z') +
        both('stitch', 'M-634 60C-500 46 -340 40 -192 40') +
        both('l1', 'M-650 -40L-650 84C-650 112 -634 126 -604 122C-500 108 -366 98 -236 96C-214 96 -196 96 -186 84C-172 62 -170 20 -182 -40') +
        p('mid', 'M-520 4L-380 -4L-378 28L-518 36Z') +
        p('hi n', 'M-508 13L-478 11L-477 26L-507 28Z') +
        p('l3', 'M-466 13L-394 9M-466 22L-408 19') +
        p('glass', 'M330 -10L486 -2L484 36L332 28Z') +
        p('shine', 'M372 30L394 -8L420 -6L398 32Z') +
        at(0, 0, `<path class="mid" d="M-158 -40H158L126 56C118 86 86 96 0 96C-86 96 -118 86 -126 56Z"/><path class="sh n" d="M-128 48C-60 62 60 62 128 48L126 56C118 86 86 96 0 96C-86 96 -118 86 -126 56Z"/>
          <path class="l1" d="M-158 -40L-126 56C-118 86 -86 96 0 96C86 96 118 86 126 56L158 -40"/><path class="hi" d="M-96 8Q-60 -4 -34 8L-38 38Q-64 46 -88 36Z"/><path class="hi" d="M96 8Q60 -4 34 8L38 38Q64 46 88 36Z"/>${circle('top', 0, 24, 15)}${circle('a', 0, 24, 6)}<path class="l3" d="M-22 76H22"/>`)
      );
    }
    function streetDoors() {
      let holes = '';
      for (let r = 0; r < 4; r++) for (let q = 0; q < 6; q++) holes += circle('ink n', -34 + q * 13 + (r % 2) * 6, -20 + r * 13, 3);
      return (
        doors() +
        // A leather panel, an armrest with window switches, a handle and a speaker.
        both('hide', 'M-830 772L-566 668C-546 664 -540 676 -538 692L-532 730C-532 746 -542 754 -560 762L-830 862Z') +
        both('hide2 n', 'M-830 822L-536 712L-532 730C-532 746 -542 754 -560 762L-830 862Z') +
        both('stitch', 'M-830 786L-566 684C-556 682 -552 688 -551 698L-546 726') +
        both('top', 'M-830 800L-596 716C-566 708 -552 720 -554 738L-560 768L-830 880Z') +
        both('lite n', 'M-830 804L-596 720C-580 716 -568 718 -562 724L-830 822Z') +
        both('met', 'M-760 700L-668 664C-650 660 -646 672 -658 680L-742 714Z') +
        both('ink', 'M-762 722C-752 706 -700 684 -668 682C-662 694 -676 706 -700 716C-726 726 -750 730 -762 722Z') +
        [0, 1, 2].map((i) => both('mid', `M${-800 + i * 52} ${814 - i * 18.5}L${-764 + i * 52} ${801 - i * 18.5}L${-758 + i * 52} ${815 - i * 18.5}L${-794 + i * 52} ${829 - i * 18.5}Z`)).join('') +
        [-1, 1].map((q) => at(q * 604, 860, `<g transform="scale(${-q} 1) skewY(16)">${circle('top', 0, 0, 58)}${circle('l3', 0, 0, 48)}${holes}</g>`)).join('')
      );
    }
    function vent(w, h) {
      let slats = '';
      for (let y = -h / 2 + 11; y < h / 2 - 4; y += 11) slats += `M${-w / 2 + 6} ${y}H${w / 2 - 6}`;
      return `${rect('met', -w / 2 - 6, -h / 2 - 6, w + 12, h + 12, 12)}${rect('ink', -w / 2, -h / 2, w, h, 7)}<path class="slat" d="${slats}"/>${rect('hi', -5, -7, 10, 14, 3)}`;
    }
    const roundVent = `${circle('met', 0, 0, 36)}${circle('ink', 0, 0, 27)}<path class="slat" d="M-22 -11H22M-25 0H25M-22 11H22"/>${circle('hi', 0, 0, 6)}`;
    function streetDash() {
      return (
        p('sh', 'M-520 700L520 700L560 930L-560 930Z') +
        p('top', 'M-470 552C-310 530 -150 524 0 524C150 524 310 530 470 552L556 594C320 566 160 562 0 562C-160 562 -320 566 -556 594Z') +
        p('lite n', 'M-556 594C-320 566 -160 562 0 562C160 562 320 566 556 594L556 606C320 578 160 573 0 573C-160 573 -320 578 -556 606Z') +
        p('l3', 'M150 530L372 540L420 566M150 530L142 560') +
        p('pen', pen(190, 533, 150, 22, 9, 1.4)) +
        p('mid', 'M-556 604C-320 577 -160 572 0 572C160 572 320 577 556 604L540 716C500 770 330 786 0 786C-330 786 -500 770 -540 716Z') +
        // A leather band and a metal strip run the width of the dash.
        p('hide', 'M-549 648C-320 624 -160 620 0 620C160 620 320 624 549 648L543 690C320 668 160 664 0 664C-160 664 -320 668 -543 690Z') +
        p('hide2 n', 'M-545 676C-320 654 -160 650 0 650C160 650 320 654 545 676L543 690C320 668 160 664 0 664C-160 664 -320 668 -543 690Z') +
        p('stitch', 'M-540 657C-320 634 -160 630 0 630C160 630 320 634 540 657') +
        p('met', 'M-543 690C-320 668 -160 664 0 664C160 664 320 668 543 690L542 699C320 677 160 673 0 673C-160 673 -320 677 -542 699Z') +
        // Glovebox and shading.
        p('l2', 'M150 692C290 696 400 702 500 712L484 758C400 770 280 776 158 778Z') +
        p('met', 'M286 706L366 711L362 722L290 717Z') +
        p('pen', pen(396, 726, 84, 34, 7, 0.9) + pen(-520, 712, 70, 40, 5, 0.8) + pen(166, 744, 60, 30, 5, 0.9)) +
        p('sh n', 'M-520 744C-440 776 -300 784 0 784C300 784 440 776 520 744C480 776 330 790 0 790C-330 790 -480 776 -520 744Z') +
        at(462, 650, roundVent) +
        at(-470, 650, roundVent)
      );
    }
    function binnacle() {
      return (
        p('top', 'M-474 664C-478 566 -424 526 -300 526C-176 526 -122 566 -126 664L-140 772L-460 772Z') +
        p('lite n', 'M-458 610C-446 556 -396 536 -300 536C-204 536 -154 556 -142 610C-164 566 -210 550 -300 550C-390 550 -436 566 -458 610Z') +
        p('ink', 'M-452 662C-454 584 -410 556 -300 556C-190 556 -146 584 -148 662L-158 760L-442 760Z')
      );
    }
    function seats() {
      return (
        both('sh n', 'M-590 930L-560 846L-180 846L-150 930Z') +
        both('hide', 'M-600 940C-592 872 -566 846 -520 838C-430 826 -300 826 -230 840C-196 850 -180 880 -176 940Z') +
        both('hide2 n', 'M-600 940C-592 872 -566 846 -520 838C-534 866 -540 900 -540 940Z') +
        both('hide2 n', 'M-176 940C-180 880 -196 850 -230 840C-222 866 -220 900 -220 940Z') +
        both('l2', 'M-540 940C-540 900 -534 866 -520 838M-220 940C-220 900 -222 866 -230 840') +
        both('stitch', 'M-470 940L-458 842M-380 940L-376 836M-294 940L-300 838')
      );
    }
    function streetStack() {
      const knob = (x, q) => `${circle('met', x, 0, 19)}${circle('top', x, 0, 14)}<path class="hi-line" d="M${x} -3L${x + q} -11"/>`;
      const key = (x, cls = 'mid') => rect(cls, x - 14, -8, 28, 17, 4);
      return (
        p('mid', 'M-196 930C-178 850 -150 806 -128 786L128 786C150 806 178 850 196 930Z') +
        p('top', 'M-112 584C-60 578 60 578 112 584C122 650 132 730 142 800L160 930L-160 930L-142 800C-132 730 -122 650 -112 584Z') +
        both('met n', 'M-112 584L-103 583C-112 650 -122 730 -132 800L-148 930L-160 930L-142 800C-132 730 -122 650 -112 584Z') +
        both('l2', 'M-112 584C-122 650 -132 730 -142 800L-160 930') +
        both('l3', 'M-103 584C-112 650 -122 730 -132 800L-148 930') +
        at(-47, 612, vent(70, 34)) +
        at(47, 612, vent(70, 34)) +
        // The stereo shows the road's radio station.
        at(0, 682, `${rect('met', -108, -40, 216, 80, 9)}${rect('screen', -100, -33, 200, 54, 5)}<path class="l3" d="M-84 31H-52M-40 31H-8M8 31H40M52 31H84"/>`) +
        at(0, 780, knob(-58, -7) + knob(0, 6) + knob(58, 9)) +
        at(0, 742, `${key(-66)}${key(-33, 'hi')}<g transform="translate(0 0)">${key(0, 'a')}<path class="l3 n-fill" d="M-5 5L0 -5L5 5Z"/></g>${key(33)}${key(66)}`) +
        // Handbrake.
        p('top', 'M104 940L82 846L100 842L134 940Z') +
        p('hide', 'M84 862L74 814C74 802 92 798 96 810L110 856Z') +
        at(85, 806, circle('met', 0, 0, 8)) +
        at(0, 902, `<ellipse class="met" cx="-14" cy="0" rx="64" ry="30"/><ellipse class="ink" cx="-14" cy="0" rx="54" ry="23"/>`)
      );
    }

    // ---------------------------------------------------------------- the race car
    /** A roll-cage tube between two points, with a lit edge. */
    function tube(x0, y0, x1, y1, w = 34) {
      const l = Math.hypot((x1 - x0) * kx, y1 - y0) || 1;
      const nx = (-(y1 - y0) / l) * (w / 2);
      const ny = (((x1 - x0) * kx) / l) * (w / 2);
      const q = (x, y, k) => `${f1(X(x) + nx * k)} ${f1(Y(y) + ny * k)}`;
      return `<path class="lin" d="M${q(x0, y0, 1)}L${q(x1, y1, 1)}L${q(x1, y1, -1)}L${q(x0, y0, -1)}Z"/><path class="lin2 n" d="M${q(x0, y0, -0.1)}L${q(x1, y1, -0.1)}L${q(x1, y1, -1)}L${q(x0, y0, -1)}Z"/><path class="l1" d="M${q(x0, y0, 1)}L${q(x1, y1, 1)}M${q(x0, y0, -1)}L${q(x1, y1, -1)}"/>`;
    }
    function rivets(list) {
      return list.map(([u, y]) => at(u, y, circle('met', 0, 0, 5))).join('');
    }
    function raceRoof() {
      return (
        p('sh', 'M-840 -40L840 -40L840 122L722 104C420 74 210 66 0 66C-210 66 -420 74 -722 104L-840 122Z') +
        p('mid', 'M-840 -40L840 -40L840 60C420 26 210 20 0 20C-210 20 -420 26 -840 60Z') +
        tube(-840, 14, 0, -14, 30) +
        tube(840, 14, 0, -14, 30) +
        // Sun strip across the top of the windscreen.
        p('paint', 'M-722 60C-420 36 -210 30 0 30C210 30 420 36 722 60L640 104C420 80 210 72 0 72C-210 72 -420 80 -640 104Z') +
        p('paint-hi n', 'M-722 60C-420 36 -210 30 0 30C210 30 420 36 722 60L712 66C420 44 210 38 0 38C-210 38 -420 44 -712 66Z') +
        rivets([[-690, 26], [-560, 14], [-430, 6], [430, 6], [560, 14], [690, 26]])
      );
    }
    function raceDoors() {
      let net = '';
      for (let i = 0; i < 7; i++) net += `M${-830 + i * 34} 118L${-830 + i * 46} ${676 - i * 22}`;
      for (let i = 0; i < 9; i++) net += `M-840 ${166 + i * 58}L${-712 + i * 18} ${150 + i * 48}`;
      return (
        p('net', net) +
        doors() +
        both('carbon', 'M-830 772L-556 666L-528 700L-500 930L-830 930Z') +
        p('pen', pen(-800, 800, 120, 60, 8, 0.8) + pen(690, 800, 120, 60, 8, 0.8)) +
        both('hide', 'M-690 716L-600 682L-604 708L-684 740Z') +
        tube(-840, 742, -470, 916, 36) +
        tube(840, 742, 470, 916, 36) +
        tube(-840, 916, -548, 706, 32) +
        tube(840, 916, 548, 706, 32)
      );
    }
    function raceDash() {
      let fuses = '';
      for (let i = 0; i < 6; i++) fuses += rect(['a', 'hi', 'mid', 'hi', 'mid', 'a'][i], -58 + i * 20, -12, 14, 24, 2);
      return (
        p('sh', 'M-520 690L520 690L580 930L-580 930Z') +
        // Bare floor on the passenger side, with the extinguisher strapped down.
        p('mid n', 'M170 760L520 742L580 930L190 930Z') +
        p('l3', 'M180 812L540 792M186 866L560 842M300 756L330 930M420 750L470 930') +
        p('top', 'M-470 552C-310 530 -150 524 0 524C150 524 310 530 470 552L556 594C320 570 160 566 0 566C-160 566 -320 570 -556 594Z') +
        p('lite n', 'M-556 594C-320 570 -160 566 0 566C160 566 320 570 556 594L556 603C320 579 160 575 0 575C-160 575 -320 579 -556 603Z') +
        p('carbon', 'M-556 602C-320 578 -160 574 0 574C160 574 320 578 556 602L536 716L140 734L-140 734L-536 716Z') +
        p('pen', pen(200, 540, 180, 20, 9, 1.5) + pen(400, 676, 110, 34, 8, 0.9) + pen(-530, 660, 80, 44, 6, 0.8)) +
        p('l2', 'M176 612L516 628L506 694L182 706Z') +
        at(262, 652, `${rect('ink', -66, -20, 132, 40, 4)}${fuses}`) +
        at(430, 656, `${circle('met', 0, 0, 24)}${circle('ink', 0, 0, 17)}<path class="slat" d="M-13 -6H13M-15 3H15M-11 11H11"/>`) +
        rivets([[186, 620], [506, 637], [498, 686], [190, 698]]) +
        tube(-600, 742, 600, 742, 34) +
        `<g transform="translate(${f1(X(372))} ${f1(Y(838))}) rotate(-13)">${rect('a', -120, -36, 210, 72, 30)}${rect('lite n', -96, -26, 150, 12, 6)}${rect('lin', -60, -36, 76, 72, 0)}<path class="l3" d="M-46 -12H2M-46 2H2M-46 16H-14"/>${rect('met', 88, -14, 26, 28, 3)}<path class="ink" d="M112 -20L148 -34L152 -18L118 -4Z"/><path class="l1" d="M-90 -36V36M66 -36V36"/></g>`
      );
    }
    function raceBinnacle() {
      return p('top', 'M-458 622C-452 560 -400 536 -300 536C-200 536 -148 560 -142 622L-152 750L-448 750Z') + p('lite n', 'M-446 604C-436 562 -390 546 -300 546C-210 546 -164 562 -154 604C-176 572 -214 560 -300 560C-386 560 -424 572 -446 604Z');
    }
    function raceStack() {
      let toggles = '';
      for (let i = 0; i < 4; i++) toggles += `<g transform="translate(${-63 + i * 42} -34)">${rect('top', -14, -20, 28, 40, 4)}${circle('met', 0, 4, 7)}<path class="met" d="M-4 4L-3 -14H3L4 4Z"/><path class="${i % 2 ? 'hi' : 'a'} n" d="M-6 24H6V29H-6Z"/></g>`;
      return (
        p('mid', 'M-190 930L-128 742L128 742L190 930Z') +
        p('carbon', 'M-118 592L118 592L132 800L-132 800Z') +
        p('l1', 'M-118 592L118 592L132 800L-132 800Z') +
        at(0, 668, `${toggles}<g transform="translate(-46 40)">${circle('met', 0, 0, 27)}${circle('a', 0, 0, 20)}<path class="shine" d="M-12 -4Q-8 -14 4 -14L0 -8Q-6 -8 -8 -2Z"/></g><g transform="translate(20 40)">${circle('met', 0, 0, 20)}${circle('top', 0, 0, 14)}<path class="hi-line" d="M0 -2L7 -11"/></g><g transform="translate(68 40)">${circle('met', 0, 0, 20)}${circle('top', 0, 0, 14)}<path class="hi-line" d="M0 -2L-8 -10"/></g>`) +
        rivets([[-106, 602], [106, 602], [-120, 790], [120, 790]]) +
        p('top', 'M-104 940L-74 822L74 822L104 940Z') +
        at(0, 868, `<ellipse class="ink" cx="0" cy="0" rx="48" ry="21"/>`)
      );
    }

    // ---------------------------------------------------------------- moving layers
    const R = 236; // half the wheel sheet
    function streetWheel() {
      return `<svg viewBox="${-R} ${-R} ${2 * R} ${2 * R}">
        <circle class="ring-ink" r="188" stroke-width="50"/><circle class="ring-top" r="188" stroke-width="39"/>
        <path class="ring-hide" d="M-180.200 53.700A188 188 0 0 1 -150 -113.300M180.200 53.700A188 188 0 0 0 150 -113.300" stroke-width="39"/>
        <path class="l2" d="M-199 59L-161 48M-166 -125L-134 -101M199 59L161 48M166 -125L134 -101"/>
        <path class="ring-lite" d="M-146 -141A203 203 0 0 1 60 -194"/>
        <path class="stitch" d="M-168 50A175 175 0 0 1 -140 -105M168 50A175 175 0 0 0 140 -105"/>
        <path class="hi" d="M-11 -209H11L9 -167H-9Z"/>
        <path class="met" d="M-70 -20L-172 8L-172 44L-66 40ZM70 -20L172 8L172 44L66 40ZM-34 56L-48 178L-16 182L-8 66ZM34 56L48 178L16 182L8 66Z"/>
        <path class="ink n" d="M-104 6L-148 18V30L-102 26ZM104 6L148 18V30L102 26Z"/>
        <path class="a n" d="M-128 15L-112 11V21L-128 23Z"/><path class="hi n" d="M128 15L112 11V21L128 23Z"/>
        <path class="top" d="M-78 -36C-60 -46 60 -46 78 -36C88 6 72 62 40 78C20 88 -20 88 -40 78C-72 62 -88 6 -78 -36Z"/>
        <path class="lite n" d="M-70 -30C-50 -38 50 -38 70 -30L68 -21C50 -29 -50 -29 -68 -21Z"/>
        <circle class="met" cy="20" r="25"/><path class="a" d="M-14 32L0 4L14 32L0 23Z"/></svg>`;
    }
    function raceWheel() {
      const btn = (x, y, c) => circle('ink', x, y, 13) + circle(`${c} n`, x, y, 8.5);
      // Open at the top so the display behind it can be read, flat at the bottom.
      const rim = 'M-128 -112C-190 -96 -206 -20 -196 48C-190 104 -164 146 -120 150H120C164 146 190 104 196 48C206 -20 190 -96 128 -112';
      return `<svg viewBox="${-R} ${-R} ${2 * R} ${2 * R}">
        <path class="top" d="M-168 -52L-214 -74L-212 8L-170 14ZM168 -52L214 -74L212 8L170 14Z"/>
        <path class="ring-ink" d="${rim}" stroke-width="54"/><path class="ring-hide" d="${rim}" stroke-width="42"/>
        <path class="ring-top" d="M-196 20C-198 70 -180 146 -120 150H120C180 146 198 70 196 20" stroke-width="42"/>
        <path class="l2" d="M-218 22L-174 18M218 22L174 18"/><path class="ring-lite" d="M-198 -58C-188 -98 -168 -118 -130 -126"/>
        <path class="stitch" d="M-122 -96C-160 -84 -182 -40 -182 8M122 -96C160 -84 182 -40 182 8"/>
        <path class="carbon" d="M-174 -40C-120 -58 -96 -34 -60 -34H60C96 -34 120 -58 174 -40L176 44C140 56 120 84 96 112H-96C-120 84 -140 56 -176 44Z"/>
        <path class="l1" d="M-174 -40C-120 -58 -96 -34 -60 -34H60C96 -34 120 -58 174 -40L176 44C140 56 120 84 96 112H-96C-120 84 -140 56 -176 44Z"/>
        ${btn(-138, -20, 'a')}${btn(-146, 18, 'hi')}${btn(-106, -8, 'lit')}${btn(-108, 30, 'mid')}${btn(138, -20, 'lit')}${btn(146, 18, 'a')}${btn(106, -8, 'hi')}${btn(108, 30, 'mid')}
        <circle class="met" cx="-52" cy="66" r="19"/><circle class="top" cx="-52" cy="66" r="13"/><path class="hi-line" d="M-52 64L-59 55"/>
        <circle class="met" cx="52" cy="66" r="19"/><circle class="top" cx="52" cy="66" r="13"/><path class="hi-line" d="M52 64L60 57"/>
        <circle class="met" cy="14" r="33"/><circle class="paint" cy="14" r="24"/><path class="hi" d="M-13 27L0 -3L13 27L0 18Z"/></svg>`;
    }
    const SWEEP = 116;
    const polar = (a, r) => `${f1(Math.sin((a * Math.PI) / 180) * r)} ${f1(-Math.cos((a * Math.PI) / 180) * r)}`;
    function arc(a0, a1, r) {
      return `M${polar(a0, r)}A${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${polar(a1, r)}`;
    }
    function streetGauges() {
      let ticks = '';
      let labels = '';
      for (let k = 0; k <= 20; k++) {
        const a = -SWEEP + (2 * SWEEP * k) / 20;
        ticks += `M${polar(a, k % 5 ? 69 : 63)}L${polar(a, 75)}`;
        if (k % 5 === 0) labels += `<text x="${polar(a, 50).split(' ')[0]}" y="${+polar(a, 50).split(' ')[1] + 4}">${Math.round((dialMax * k) / 20)}</text>`;
      }
      const small = (x, icon) => `<g transform="translate(${x} 20)">${circle('dial', 0, 0, 42)}<path class="ticks" d="${[-110, -55, 0, 55, 110].map((a) => `M${polar(a, 29)}L${polar(a, 35)}`).join('')}"/><path class="red" d="${arc(62, 112, 34)}"/>${icon}</g>`;
      return `<svg viewBox="-160 -90 320 190">
        ${small(-108, '<text class="unit" y="22">rpm</text>')}${small(108, '<text class="unit" y="22">fuel</text>')}
        ${circle('dial', 0, 0, 82)}<path class="red" d="${arc(70, SWEEP, 72)}"/><path class="ticks" d="${ticks}"/><g class="labels">${labels}</g>
        <text class="digits" y="16">0</text><text class="unit" y="32">${unit}</text></svg>
        <i class="ck-needle ck-needle--speed"><svg viewBox="-9 -80 18 160"><path d="M-6 -44L0 -77L6 -44Z"/></svg></i>
        <i class="ck-needle ck-needle--rpm"><svg viewBox="-9 -80 18 160"><path d="M-6 8L0 -66L6 8Z"/><circle r="8"/></svg></i>
        <i class="ck-needle ck-needle--fuel"><svg viewBox="-9 -80 18 160"><path d="M-6 8L0 -66L6 8Z"/><circle r="8"/></svg></i>`;
    }
    function raceGauges() {
      let leds = '';
      for (let i = 0; i < 12; i++) leds += `<rect class="led" x="${-112 + i * 18.9}" y="-74" width="15" height="13" rx="3"/>`;
      return `<svg viewBox="-160 -90 320 190">
        <path class="ink" d="M-126 -84H126Q136 -84 136 -74V62Q136 72 126 72H-126Q-136 72 -136 62V-74Q-136 -84 -126 -84Z"/><path class="screen n" d="M-126 -54H126V62H-126Z"/>${leds}
        <path class="grid" d="M-46 -48V56M46 -48V56"/>
        <text class="gear" y="44">N</text><text class="digits digits--race" x="-86" y="10">0</text><text class="unit" x="-86" y="30">${unit}</text>
        <text class="digits digits--race" x="88" y="10" data-pos>-</text><text class="unit" x="88" y="30">position</text></svg>`;
    }
    const streetLever = () => `<svg viewBox="-60 -130 120 150"><path class="hide2" d="M-34 6C-30 -26 -14 -44 -8 -50H8C14 -44 30 -26 34 6Q0 20 -34 6Z"/><path class="l3" d="M-26 -12Q0 -2 26 -12M-18 -30Q0 -22 18 -30"/><path class="met" d="M-6 -46L-5 -84H5L6 -46Z"/><path class="top" d="M-21 -100C-21 -120 -12 -126 0 -126C12 -126 21 -120 21 -100C21 -86 12 -78 0 -78C-12 -78 -21 -86 -21 -100Z"/><path class="lite n" d="M-14 -106C-13 -116 -8 -120 -1 -120C-8 -114 -10 -108 -11 -100Z"/><path class="hi-line" d="M-8 -108V-93M0 -108V-93M8 -108V-93M-8 -100.500H8"/></svg>`;
    const raceLever = () => `<svg viewBox="-60 -190 120 210"><path class="hide2" d="M-30 6C-24 -20 -12 -34 -8 -40H8C12 -34 24 -20 30 6Q0 18 -30 6Z"/><path class="met" d="M-8 -36L-6 -150H6L8 -36Z"/><path class="l3" d="M-7 -60H7M-7 -76H7"/><circle class="a" cy="-160" r="23"/><path class="shine" d="M-14 -164Q-10 -176 4 -176L0 -169Q-7 -169 -9 -161Z"/></svg>`;
    function charmArt() {
      const die = (x, y, a, c, dots) => `<g transform="translate(${x} ${y}) rotate(${a})">${rect(c, -17, -17, 34, 34, 7)}${dots.map(([q, w]) => circle('ink n', q * 9, w * 9, 3.4)).join('')}</g>`;
      return `<svg viewBox="-50 0 100 130"><path class="l2" d="M0 0L-15 56M0 0L17 74"/>${die(-18, 72, -10, 'hi', [[-1, -1], [1, 1], [0, 0]])}${die(19, 92, 14, 'a', [[-1, -1], [1, -1], [-1, 1], [1, 1]])}</svg>`;
    }

    // ---------------------------------------------------------------- layout
    const cabinArt = () => {
      const art = race
        ? wingMirrors() + glare() + bonnet() + raceDash() + pillars() + raceDoors() + tube(-726, 60, -470, 640, 38) + tube(726, 60, 470, 640, 38) + raceRoof() + raceBinnacle() + raceStack()
        : wingMirrors() + glare() + bonnet() + streetDash() + pillars() + streetDoors() + streetRoof() + binnacle() + seats() + streetStack();
      const side = flip < 0 ? `<g transform="translate(${f1(W)} 0) scale(-1 1)">${art}</g>` : art;
      const words = race ? `<text class="strip" x="${f1(X(-205))}" y="71" transform="rotate(-2 ${f1(X(-205))} 71)">APEX</text><text class="strip" x="${f1(X(205))}" y="71" transform="rotate(2 ${f1(X(205))} 71)">CIRCUIT</text>` : `<text class="radio" x="${f1(X(0) + flip * (10 + 70 * Math.max(0, 1 - kx)))}" y="${f1(Y(682) + 1)}" data-radio></text>`;
      return `<svg viewBox="0 0 ${f1(W)} ${f1(H)}" preserveAspectRatio="none"><defs>
        <pattern id="ckCarbon" width="12" height="12" patternUnits="userSpaceOnUse"><path class="cf1" d="M0 0H12V12H0Z"/><path class="cf2" d="M0 0H6V6H0ZM6 6H12V12H6Z"/></pattern>
        <pattern id="ckDots" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path class="n" fill="#f8f4ea" d="M0 0H7V7H0Z"/><circle class="n" cx="3.500" cy="3.500" r="2.300" fill="#0c0b0e"/></pattern></defs>${side}${words}${mirrorFrame()}</svg>`;
    };
    /** Put a moving layer's sheet (vw × vh, origin at ox, oy) at a place on the picture. */
    function place(node, u, y, vw, vh, ox, oy, k = kr) {
      node.style.width = `${f1(vw * s * k)}px`;
      node.style.height = `${f1(vh * s * k)}px`;
      node.style.left = `${f1((X(u * flip) - ox * k) * s)}px`;
      node.style.top = `${f1((Y(y) - oy * k) * s)}px`;
      node.style.transformOrigin = `${f1(ox * s * k)}px ${f1(oy * s * k)}px`;
    }
    /** Station name, sized to fit the stereo. */
    function tune(n) {
      n.textContent = radio;
      n.style.fontSize = `${f1(Math.min(22, 250 / radio.length) * kr)}px`;
    }
    let refs = {};
    function build() {
      cabin.innerHTML = cabinArt();
      const r = cabin.querySelector('[data-radio]');
      if (r) tune(r);
      cabin.classList.toggle('is-still', !mirrorLive);
      dim.innerHTML = `<svg viewBox="0 0 ${f1(W)} ${f1(H)}" preserveAspectRatio="none"><path d="${D('M-840 -40L840 -40L840 122L722 104L636 98C592 232 524 414 452 552L552 584L840 690L840 940L-840 940L-840 690L-552 584L-452 552C-524 414 -592 232 -636 98L-722 104L-840 122Z')}M${f1(X(-636))} 98C${f1(X(-592))} 232 ${f1(X(-524))} ${f1(Y(414))} ${f1(X(-452))} ${f1(Y(552))}Q${f1(X(0))} ${f1(Y(505))} ${f1(X(452))} ${f1(Y(552))}C${f1(X(524))} ${f1(Y(414))} ${f1(X(592))} 232 ${f1(X(636))} 98Q${f1(X(0))} 60 ${f1(X(-636))} 98Z" fill-rule="evenodd"/></svg>`;
      gauges.innerHTML = race ? raceGauges() : streetGauges();
      wheel.innerHTML = race ? raceWheel() : streetWheel();
      lever.innerHTML = race ? raceLever() : streetLever();
      charm.innerHTML = race ? '' : charmArt();
      refs = {
        digits: gauges.querySelector('.digits'), pos: gauges.querySelector('[data-pos]'), gear: gauges.querySelector('.gear'),
        leds: [...gauges.querySelectorAll('.led')], speed: gauges.querySelector('.ck-needle--speed'), rpm: gauges.querySelector('.ck-needle--rpm'), fuel: gauges.querySelector('.ck-needle--fuel'),
      };
      last = {};
    }
    function layout(w, hgt) {
      // Work in sheet units: 900 high, or more on a tall window so the sides are not squashed.
      s = Math.min(hgt / 900, w / 1125);
      W = w / s;
      H = hgt / s;
      kx = W / 1600;
      kr = Math.max(0.8, Math.min(1.06, kx * 1.12));
      const g = { x: (X(0) - GLASS.w / 2) * s, y: GLASS.y * s, w: GLASS.w * s, h: GLASS.h * s };
      Object.assign(mirror, g);
      build();
      place(gauges, WX, race ? 652 : 570 + 90 * kr, 320, 190, 160, 90);
      place(wheel, WX, (race ? 562 : 542) + 210 * kr, 2 * R, 2 * R, R, R);
      if (race) place(lever, 0, 872, 120, 210, 60, 190);
      else place(lever, -14, 912, 120, 150, 60, 130);
      place(charm, 0, 190, 100, 130, 50, 0, 1);
      if (!race) {
        const k = s * kr;
        for (const [n, x, y, q] of [[refs.speed, 0, 0, 1], [refs.rpm, -108, 20, 0.52], [refs.fuel, 108, 20, 0.52]]) {
          n.style.cssText = `left:${f1((160 + x - 9 * q) * k)}px;top:${f1((90 + y - 80 * q) * k)}px;width:${f1(18 * q * k)}px;height:${f1(160 * q * k)}px`;
        }
      }
      charmA = charmV = 0;
    }

    // ---------------------------------------------------------------- every frame
    let last = {};
    let charmA = 0;
    let charmV = 0;
    const once = (key, value, apply) => {
      if (last[key] === value) return;
      last[key] = value;
      apply(value);
    };
    /**
     * speed: number to show. frac: 0..1 round the dial. rpm: 0..1. steer: -1..1. lat: sideways pull,
     * about -1..1, which swings the dice. buzz: 0..1 shakes the cabin. dark: 0..1 for tunnels.
     */
    function set({ speed = 0, frac = 0, rpm = 0, gear = 'N', pos = '', steer = 0, lat = 0, buzz = 0, dark = 0, dt = 1 / 60 } = {}) {
      once('speed', String(Math.round(speed)), (v) => (refs.digits.textContent = v));
      once('steer', (Math.max(-1, Math.min(1, steer)) * (race ? 62 : 48)).toFixed(1), (v) => (wheel.style.transform = `scaleY(0.96) rotate(${v}deg)`));
      if (race) {
        once('gear', String(gear), (v) => {
          refs.gear.textContent = v;
          lever.classList.remove('is-shift');
          void lever.offsetWidth;
          lever.classList.add('is-shift');
        });
        once('pos', String(pos), (v) => (refs.pos.textContent = v));
        once('leds', Math.round(Math.max(0, Math.min(1, (rpm - 0.35) / 0.6)) * 12), (n) => refs.leds.forEach((l, i) => l.setAttribute('class', `led${i < n ? (i < 6 ? ' g' : i < 10 ? ' y' : ' r') : ''}`)));
      } else {
        const turn = (f) => (-SWEEP + 2 * SWEEP * Math.max(0, Math.min(1, f))).toFixed(1);
        once('dial', turn(frac), (v) => (refs.speed.style.transform = `rotate(${v}deg)`));
        once('rpm', turn(rpm), (v) => (refs.rpm.style.transform = `rotate(${v}deg)`));
        once('fuel', turn(0.72), (v) => (refs.fuel.style.transform = `rotate(${v}deg)`));
        // The dice are a damped pendulum pulled sideways by the cornering.
        const step = Math.min(0.05, dt);
        charmV += ((-lat * 34 - charmA) * 38 - charmV * 2.6) * step;
        charmA += charmV * step;
        once('charm', charmA.toFixed(1), (v) => (charm.style.transform = `rotate(${v}deg)`));
      }
      const b = buzz * 1.6;
      const t = performance.now() / 1000;
      once('shake', b > 0.02 ? `translate(${(Math.sin(t * 71) * b - steer * 2).toFixed(1)}px,${(Math.sin(t * 57 + 1) * b).toFixed(1)}px)` : '', (v) => (el.style.transform = v));
      once('dark', (dark * 0.5).toFixed(2), (v) => (dim.style.opacity = v));
    }

    return {
      el,
      mirror,
      layout,
      set,
      /** Top reading of the speed dial. */
      dial(max) {
        if (max === dialMax || race) return;
        dialMax = max;
        gauges.querySelectorAll('.labels text').forEach((n, i) => (n.textContent = Math.round((dialMax * i) / 4)));
      },
      unit(u) {
        unit = u;
        const n = race ? gauges.querySelector('.unit') : gauges.querySelector('svg > .unit');
        if (n) n.textContent = u;
      },
      radio(text) {
        radio = text;
        const n = cabin.querySelector('[data-radio]');
        if (n) tune(n);
      },
      /** false paints a still reflection in the mirror, for when the game does not draw a live one. */
      live(on) {
        if (mirrorLive === on) return;
        mirrorLive = on;
        cabin.classList.toggle('is-still', !on);
      },
    };
  };
})();
