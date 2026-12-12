// Storyboard panels, drawn with rough.js. renderAt(panelId, t, frameUrl) draws the state at local time t.
// Strokes draw on (stroke-dashoffset), highlights and text wipe on (clip rect), and every shape is
// re-seeded 8 times a second so the lines boil like hand animation.
(function () {
  const PAPER = "#f7f3ea", PENCIL = "#3d3b38", RED = "#d6281e", YEL = "#ffd23f", INK = "#151515";
  const NS = "http://www.w3.org/2000/svg";
  const XLINK = "http://www.w3.org/1999/xlink";
  const gen = rough.generator();
  const board = document.getElementById("board");
  const defs = document.getElementById("defs");

  let els = [];
  let current = null;
  let imgNode = null;
  let G = null;
  let uid = 0;
  let SCENE = null;
  const ease = (p) => (p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2);
  const clamp = (v) => Math.min(1, Math.max(0, v));

  function mk(tag, attrs, parent) {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) if (attrs[k] !== undefined) n.setAttribute(k, attrs[k]);
    (parent || board).appendChild(n);
    return n;
  }

  function addEl(kind, o) {
    const g = mk("g", {}, o.parent || board);
    const e = Object.assign({ kind, g, t0: 0, dur: 0.8, reveal: "dash", t1: Infinity, slide: null, built: -1, paths: [] }, o);
    if (e.reveal === "wipe") {
      const id = "c" + uid++;
      const cp = mk("clipPath", { id }, defs);
      e.clipRect = mk("rect", { x: 0, y: 0, width: 0, height: 0 }, cp);
      g.setAttribute("clip-path", `url(#${id})`);
    }
    els.push(e);
    return e;
  }

  // Shape: makeFn(options) returns a rough.js drawable; the seed is set per boil step.
  function shape(makeFn, o = {}) {
    const color = o.color || PENCIL;
    const make = (seed) =>
      makeFn({
        seed,
        roughness: o.roughness ?? 1.2,
        bowing: 1.1,
        stroke: o.stroke ?? color,
        strokeWidth: o.sw ?? 2.4,
        fill: o.fill,
        fillStyle: "solid",
      });
    return addEl("shape", { make, t0: o.t0 || 0, dur: o.dur ?? 0.8, reveal: o.reveal || "dash", slide: o.slide || null, t1: o.t1 ?? Infinity, parent: o.parent });
  }
  const LINE = (x1, y1, x2, y2, o) => shape((op) => gen.line(x1, y1, x2, y2, op), o);
  const LP = (pts, o) => shape((op) => gen.linearPath(pts, op), o);
  const RECT = (x, y, w, h, o) => shape((op) => gen.rectangle(x, y, w, h, op), Object.assign({ reveal: o?.fill ? "wipe" : "dash" }, o));
  const ELL = (cx, cy, w, h, o) => shape((op) => gen.ellipse(cx, cy, w, h, op), o);
  const POLY = (pts, o) => shape((op) => gen.polygon(pts, op), Object.assign({ reveal: "wipe" }, o));

  function TEXT(str, x, y, o = {}) {
    const e = addEl("text", { t0: o.t0 || 0, dur: o.dur ?? 0.6, reveal: "wipe", slide: o.slide || null, t1: o.t1 ?? Infinity, parent: o.parent });
    e.node = mk("text", { x, y, "font-family": "Caveat", "font-size": o.size || 60, fill: o.color || PENCIL, transform: o.rot ? `rotate(${o.rot} ${x} ${y})` : undefined }, e.g);
    e.node.textContent = str;
    return e;
  }

  function build(e, seed) {
    e.g.querySelectorAll("path").forEach((n) => n.remove());
    e.paths = [];
    const ps = gen.toPaths(e.make(seed));
    for (const p of ps) {
      const n = mk("path", {
        d: p.d,
        stroke: p.stroke,
        "stroke-width": p.strokeWidth,
        fill: p.fill || "none",
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      }, e.g);
      const stroked = p.stroke && p.stroke !== "none";
      let len = 0;
      if (stroked && e.reveal === "dash") {
        len = n.getTotalLength();
        n.setAttribute("stroke-dasharray", len);
      }
      e.paths.push({ node: n, len, stroked, filled: !stroked });
    }
    e.built = seed;
  }

  function wipe(e, p) {
    const b = e.g.getBBox();
    const w = (b.width + 24) * p;
    e.clipRect.setAttribute("x", b.x - 12);
    e.clipRect.setAttribute("y", b.y - 12);
    e.clipRect.setAttribute("height", b.height + 24);
    e.clipRect.setAttribute("width", Math.max(0, w));
  }

  function draw(t, seed) {
    for (const e of els) {
      const visible = t >= e.t0 && t < e.t1;
      e.g.style.display = visible ? "" : "none";
      if (!visible) continue;
      if (e.slide) {
        const q = clamp((t - e.slide.t0) / e.slide.dur);
        const k = 1 - ease(q);
        e.g.setAttribute("transform", `translate(${(e.slide.dx * k).toFixed(1)},${(e.slide.dy * k).toFixed(1)})`);
      }
      const p = clamp((t - e.t0) / e.dur);
      if (e.kind === "text") {
        if (e.reveal === "wipe") wipe(e, p);
        continue;
      }
      if (e.built !== seed) build(e, seed);
      if (e.reveal === "wipe") {
        wipe(e, p);
      } else {
        for (const pt of e.paths) {
          if (pt.stroked) pt.node.setAttribute("stroke-dashoffset", (pt.len * (1 - p)).toFixed(1));
          else pt.node.setAttribute("opacity", p > 0.6 ? 1 : 0);
        }
      }
    }
  }

  // ---- shared pieces -------------------------------------------------------

  function frame(num, dur) {
    RECT(60, 50, 1800, 980, { t0: 0, dur: 0.9, sw: 2.2, roughness: 0.9 });
    TEXT(num, 96, 150, { size: 84, t0: 0.2, dur: 0.5 });
  }

  // Stick figure at a desk. cx/cy: centre of the head line; desk sits at cy + 122.
  function body(cx, cy, t0) {
    LP([[cx - 300, cy + 122], [cx + 300, cy + 122]], { t0, dur: 0.8, sw: 3 });
    RECT(cx - 100, cy + 112, 200, 14, { t0: t0 + 0.3, dur: 0.4 });
    RECT(cx - 84, cy + 30, 168, 84, { t0: t0 + 0.4, dur: 0.6 });
    ELL(cx - 150, cy - 60, 140, 150, { t0: t0 + 0.6, dur: 0.9 });
    LP([[cx - 220, cy - 80], [cx - 206, cy - 138], [cx - 150, cy - 150], [cx - 96, cy - 132], [cx - 82, cy - 82]], { t0: t0 + 0.9, dur: 0.7 });
    LP([[cx - 165, cy + 15], [cx - 185, cy + 120]], { t0: t0 + 1.1, dur: 0.6 });
    LP([[cx - 160, cy + 35], [cx - 100, cy + 62]], { t0: t0 + 1.2, dur: 0.5 });
  }

  // Face variants. t1 hides the face when the mood changes.
  function face(cx, cy, mood, t0, t1 = Infinity) {
    const o = { t0, t1, dur: 0.4 };
    if (mood === "sleepy") {
      LP([[cx - 176, cy - 58], [cx - 161, cy - 52], [cx - 146, cy - 58]], o);
      LP([[cx - 132, cy - 58], [cx - 117, cy - 52], [cx - 102, cy - 58]], o);
      LP([[cx - 160, cy - 20], [cx - 140, cy - 22]], o);
    } else if (mood === "wide") {
      ELL(cx - 161, cy - 58, 24, 24, Object.assign({ fill: PENCIL, reveal: "dash" }, o));
      ELL(cx - 117, cy - 58, 24, 24, Object.assign({ fill: PENCIL, reveal: "dash" }, o));
      ELL(cx - 139, cy - 18, 22, 16, o);
      LP([[cx - 196, cy - 96], [cx - 170, cy - 100]], o);
      LP([[cx - 130, cy - 100], [cx - 104, cy - 96]], o);
    } else if (mood === "smile") {
      LP([[cx - 176, cy - 52], [cx - 161, cy - 62], [cx - 146, cy - 52]], o);
      LP([[cx - 132, cy - 52], [cx - 117, cy - 62], [cx - 102, cy - 52]], o);
      LP([[cx - 184, cy - 22], [cx - 150, cy + 2], [cx - 112, cy - 22]], o);
    }
  }

  function scribbleLight(x, y, w, h, t0) {
    for (let i = 0; i < 6; i++) {
      LP([[x + i * (w / 6), y + h], [x + i * (w / 6) + h * 0.5, y]], { t0: t0 + i * 0.12, dur: 0.5, sw: 1.4, color: PENCIL, roughness: 2 });
    }
  }

  function logo(x, y, size, t0, boxX, boxY, boxW, boxH) {
    TEXT("Sub", x, y, { size, t0, dur: 0.5 });
    RECT(boxX, boxY, boxW, boxH, { t0: t0 + 1.0, dur: 0.6, fill: INK, stroke: INK, roughness: 2.2, sw: 2 });
    TEXT("Zero", boxX + 26, y, { size, t0: t0 + 1.8, dur: 0.5, color: YEL });
  }

  // ---- panels ----------------------------------------------------------------

  function panel01() {
    frame("01");
    // desk lamp sketched on, then its light
    LP([[150, 690], [240, 448]], { t0: 0.3, dur: 0.7 });
    RECT(118, 684, 90, 14, { t0: 0.6, dur: 0.4 });
    POLY([[206, 432], [330, 432], [292, 496], [244, 496]], { t0: 0.9, dur: 0.6 });
    [[300, 540, 330, 600], [270, 560, 270, 650], [340, 540, 380, 610]].forEach(([x1, y1, x2, y2], i) =>
      LINE(x1, y1, x2, y2, { t0: 2.2 + i * 0.15, dur: 0.5, sw: 9, color: YEL })
    );
    scribbleLight(1480, 690, 300, 170, 0.5);
    body(960, 580, 1.0);
    face(960, 580, "sleepy", 2.0);
    // laptop screen scribble
    LP([[905, 640], [960, 648], [1010, 636]], { t0: 2.4, dur: 0.4, sw: 1.8 });
    LP([[905, 668], [975, 672], [1020, 664]], { t0: 2.6, dur: 0.4, sw: 1.8 });
    TEXT("11:47 PM", 1400, 260, { size: 110, t0: 3.2, dur: 0.6 });
  }

  function panel02() {
    frame("02");
    // phone with buzz lines
    RECT(1350, 380, 200, 360, { t0: 0.1, dur: 0.7, sw: 3 });
    LP([[1400, 412], [1500, 412]], { t0: 0.5, dur: 0.3, sw: 2 });
    LP([[1380, 460], [1520, 460]], { t0: 0.6, dur: 0.3, sw: 1.6 });
    [0.4, 1.0].forEach((t0) => {
      LP([[1316, 470], [1292, 500], [1316, 530]], { t0, dur: 0.3, sw: 3 });
      LP([[1634, 470], [1658, 500], [1634, 530]], { t0, dur: 0.3, sw: 3 });
    });
    body(960, 580, 0.0);
    face(960, 580, "sleepy", 0.5, 2.8);
    face(960, 580, "wide", 2.8);
    // SMS bubbles slide in from the right, one by one
    const sms = [
      ["₹649 debited: Netflix", 120, 170],
      ["₹1,499 debited: Cult.fit", 170, 390],
      ["₹1,999 debited: ChatGPT", 120, 610],
    ];
    sms.forEach(([txt, x, y], i) => {
      const t0 = 0.9 + i * 0.9;
      const slide = { dx: 240, dy: 0, t0, dur: 0.4 };
      RECT(x, y, 560, 110, { t0, dur: 0.5, sw: 2.6, slide });
      TEXT(txt, x + 26, y + 68, { size: 52, t0: t0 + 0.1, dur: 0.4, slide });
    });
    TEXT("SFX: buzz", 1470, 220, { size: 48, t0: 0.6, dur: 0.5 });
    LP([[1500, 250], [1440, 340]], { t0: 0.9, dur: 0.4, sw: 2.2 });
  }

  function panel03() {
    frame("03");
    body(520, 580, 0.0);
    face(520, 580, "sleepy", 0.5);
    ELL(1260, 360, 820, 330, { t0: 0.1, dur: 1.0, sw: 2.6 });
    ELL(790, 560, 44, 34, { t0: 0.8, dur: 0.4, sw: 2.2 });
    ELL(740, 610, 24, 18, { t0: 0.9, dur: 0.3, sw: 2.2 });
    TEXT("I'll cancel it later.", 900, 350, { size: 84, t0: 0.5, dur: 0.8 });
    LP([[900, 310], [1620, 330]], { t0: 1.4, dur: 0.6, sw: 8, color: RED });
    POLY([[1040, 470], [1470, 470], [1470, 590], [1040, 590]], { t0: 2.4, dur: 0.5, fill: YEL, stroke: YEL, roughness: 1.6 });
    TEXT("you won't.", 1060, 566, { size: 120, t0: 2.6, dur: 0.5, color: INK });
    TEXT("-> strike it", 1460, 860, { size: 52, t0: 3.2, dur: 0.5 });
  }

  function panel04() {
    frame("04");
    logo(520, 650, 240, 0.2, 900, 410, 500, 250);
    TEXT("logo", 1420, 840, { size: 54, t0: 2.6, dur: 0.5 });
  }

  function panel11() {
    frame("11");
    body(960, 580, 0.0);
    face(960, 580, "smile", 0.4);
    RECT(1350, 640, 200, 100, { t0: 0.3, dur: 0.6, sw: 2.6 });
    TEXT("quiet.", 1380, 800, { size: 64, t0: 1.0, dur: 0.5 });
    POLY([[400, 200], [1400, 200], [1400, 360], [400, 360]], { t0: 1.6, dur: 0.6, fill: YEL, stroke: YEL, roughness: 1.6 });
    TEXT("₹2,339 a month back.", 430, 310, { size: 130, t0: 2.0, dur: 0.8, color: INK });
  }

  function panel12() {
    frame("12");
    logo(520, 380, 210, 0.2, 960, 160, 470, 230);
    TEXT("subzero-lyart.vercel.app", 520, 560, { size: 96, t0: 1.6, dur: 0.9 });
    LP([[520, 596], [1400, 602]], { t0: 2.4, dur: 0.6, sw: 2.4 });
    const notes = [["Built with", "OpenUI"], ["Bring your own", "AI"], ["#BurnTheChat", ""]];
    notes.forEach(([a, b], i) => {
      const x = 300 + i * 470;
      POLY([[x, 720], [x + 380, 716], [x + 384, 900], [x + 4, 904]], { t0: 3.0 + i * 0.5, dur: 0.6, fill: YEL, stroke: PENCIL, roughness: 1.6, sw: 2 });
      TEXT(a, x + 30, 800, { size: 58, t0: 3.4 + i * 0.5, dur: 0.4, color: INK });
      if (b) TEXT(b, x + 30, 866, { size: 58, t0: 3.5 + i * 0.5, dur: 0.4, color: INK });
    });
  }

  // ---- real-app shots, inside a hand-drawn browser outline ---------------------

  const X0 = 280, Y0 = 170, W = 1360, H = 765;
  const S = W / 1920;

  function shot(num, s) {
    frame(num);
    G = mk("g", { transform: `rotate(${s.tilt} 960 540)` }, board);
    const pa = { parent: G };
    RECT(X0 - 14, Y0 - 56, W + 28, H + 70, Object.assign({ t0: 0.1, dur: 0.9, sw: 2.6 }, pa));
    LINE(X0 - 14, Y0 - 16, X0 + W + 14, Y0 - 16, Object.assign({ t0: 0.3, dur: 0.4, sw: 2 }, pa));
    [0, 1, 2].forEach((i) => ELL(X0 + 10 + i * 24, Y0 - 36, 12, 12, Object.assign({ t0: 0.4, dur: 0.2, sw: 2 }, pa)));
    imgNode = mk("image", { x: X0, y: Y0, width: W, height: H, preserveAspectRatio: "none" }, G);
    // taped in place: two yellow tape corners
    POLY([[X0 - 70, Y0 - 40], [X0 + 84, Y0 - 66], [X0 + 96, Y0 - 26], [X0 - 58, Y0 + 2]], Object.assign({ t0: 0.5, dur: 0.4, fill: YEL, stroke: YEL, roughness: 1.4 }, pa));
    POLY([[X0 + W - 90, Y0 + H + 40], [X0 + W + 60, Y0 + H + 8], [X0 + W + 70, Y0 + H + 36], [X0 + W - 80, Y0 + H + 64]], Object.assign({ t0: 0.5, dur: 0.4, fill: YEL, stroke: YEL, roughness: 1.4 }, pa));
    const map = (b) => ({ x: X0 + (b.x + b.width / 2) * S, y: Y0 + (b.y + b.height / 2) * S, w: b.width * S, h: b.height * S });
    if (s.circle) {
      const c = map(SCENE.boxes[s.circle]);
      ELL(c.x, c.y, c.w + 70, c.h + 36, Object.assign({ t0: 0.6, dur: 0.9, sw: 3.2 }, pa));
      // note sits in the empty sidebar, with an arrow to the circle
      TEXT(s.note, 310, 720, Object.assign({ size: 58, t0: 1.2, dur: 0.5 }, pa));
      LP([[470, 700], [c.x - (c.w + 70) / 2 - 16, c.y + 6]], Object.assign({ t0: 1.4, dur: 0.6, sw: 2.6 }, pa));
    } else if (s.arrow) {
      const b = SCENE.boxes[s.arrow];
      const tx = X0 + (b.x + b.width) * S + 14, ty = Y0 + (b.y + b.height / 2) * S;
      const fx = tx + 260, fy = ty - 170; // arrow comes from the upper right
      LP([[fx, fy], [tx, ty]], Object.assign({ t0: 0.6, dur: 0.6, sw: 3 }, pa));
      const ang = Math.atan2(ty - fy, tx - fx);
      [-0.45, 0.45].forEach((d) => {
        const ax = tx - 26 * Math.cos(ang + d), ay = ty - 26 * Math.sin(ang + d);
        LINE(tx, ty, ax, ay, Object.assign({ t0: 1.1, dur: 0.2, sw: 3 }, pa));
      });
      TEXT(s.note, fx - 40, fy - 16, Object.assign({ size: 70, t0: 0.9, dur: 0.5, color: PENCIL }, pa));
    } else {
      TEXT(s.note, X0 + W - 300, Y0 + H + 58, Object.assign({ size: 56, t0: 1.2, dur: 0.5 }, pa));
    }
  }

  // ---- panel dispatch -------------------------------------------------------

  function clear() {
    board.innerHTML = "";
    defs.innerHTML = "";
    els = [];
    G = null;
    imgNode = null;
  }

  function buildPanel(id, seg) {
    switch (id) {
      case "01": return panel01();
      case "02": return panel02();
      case "03": return panel03();
      case "04": return panel04();
      case "11": return panel11();
      case "12": return panel12();
      default: return shot(id, seg);
    }
  }

  function setImage(url) {
    return new Promise((resolve) => {
      if (!imgNode) return resolve();
      const i = new Image();
      i.onload = () => { imgNode.setAttributeNS(XLINK, "href", url); imgNode.setAttribute("href", url); resolve(); };
      i.onerror = () => resolve();
      i.src = url;
    });
  }

  window.setScene = function (scenes) {
    SCENE = scenes;
    return document.fonts.load('64px "Caveat"').then(() => true);
  };

  window.renderAt = async function (id, t, frameUrl) {
    if (id !== current) {
      current = id;
      clear();
      const seg = SCENE.segments.find((s) => s.id === id);
      buildPanel(id, seg);
    }
    if (frameUrl) await setImage(frameUrl);
    draw(t, 1000 + Math.floor(t * 8));
    return true;
  };
})();
