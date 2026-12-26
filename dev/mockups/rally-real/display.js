// What stands on the screen besides the picture: the next note, the time, the speed. One arrangement for each look.
(() => {
  /** The bend itself, drawn as tightly as it is called: 6 is slight, 1 is tight. */
  function bend(v) {
    if (v.note === 'Crest') return '<svg viewBox="0 0 48 48"><path d="M4 36 Q24 4 44 36"/></svg>';
    const turn = ({ 6: 28, 5: 42, 4: 60, 3: 80, 2: 105, 1: 130 }[v.grade] || 172) * (Math.PI / 180), r = v.grade ? 5 + v.grade * 2.2 : 7;
    let x = 0, y = 0, a = 0, d = 'M0 0 L0 -16';
    y = -16;
    const n = 12, step = (r * turn) / n;
    for (let i = 0; i < n; i++) { a += turn / n; x += Math.sin(a) * step; y -= Math.cos(a) * step; d += ` L${x.toFixed(1)} ${y.toFixed(1)}`; }
    const ex = x + Math.sin(a) * 9, ey = y - Math.cos(a) * 9, b = [2.5, -2.5].map((k) => `${(ex + Math.sin(a + k) * 9).toFixed(1)} ${(ey - Math.cos(a + k) * 9).toFixed(1)}`);
    d += ` L${ex.toFixed(1)} ${ey.toFixed(1)} M${b[0]} L${ex.toFixed(1)} ${ey.toFixed(1)} L${b[1]}`;
    const cx = Math.max(x, ex) / 2;
    return `<svg viewBox="-24 -44 48 48"><path transform="scale(${v.left ? -1 : 1} 1) translate(${-cx.toFixed(1)} 0)" d="${d}"/></svg>`;
  }
  const arc = (from, to, r) => { const p = (a) => `${(Math.cos(a) * r).toFixed(2)} ${(Math.sin(a) * r).toFixed(2)}`; return `M${p(from)} A${r} ${r} 0 ${to - from > Math.PI ? 1 : 0} 1 ${p(to)}`; };
  const FORMS = {
    sun: (v) => `<div class="a">${bend(v)}<p><b>${v.note}</b><i>${v.away} m</i></p></div><div class="b">${v.time}</div><div class="c"><b>${v.speed}</b><i>km/h</i><em>${v.gear}</em><u style="--rev:${v.rev}"></u></div>`,
    film: (v) => `<div class="a"><b>7</b><p>STAGE 4</p><i>${v.time}</i></div><div class="b">${bend(v)}<p>${v.note}<br>${v.away} M</p></div><div class="c">${v.speed} KM/H<em>${v.gear}</em></div>`,
    slate: (v) => `<div class="a">${bend(v)}<p><b>${v.note}</b> ${v.away}</p></div><div class="c"><b>${v.speed}</b><em>${v.gear}</em><i>${v.time}</i></div>`,
    blue: (v) => `<div class="a">${bend(v)}<p><b>${v.note}</b><i>${v.away} m</i></p></div><div class="b">${v.time}</div><div class="c"><svg viewBox="-50 -50 100 70"><path class="dim" d="${arc(Math.PI, 2 * Math.PI, 44)}"/><path class="red" d="${arc(Math.PI * 1.83, 2 * Math.PI, 44)}"/><path d="${arc(Math.PI, Math.PI * (1.001 + 0.998 * v.rev), 44)}"/></svg><b>${v.speed}</b><em>${v.gear}</em></div>`,
    mist: (v) => `<div class="a">${bend(v)}<p>${v.note}<i>${v.away} m</i></p></div><div class="b">${v.time}</div><div class="c"><b>${v.speed}</b><em>${v.gear}</em></div>`,
  };
  window.display = (id, v) => FORMS[id](v);
})();
