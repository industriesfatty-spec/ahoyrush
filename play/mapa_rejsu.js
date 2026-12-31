/* MAPA REJSU (22.12, Rafał: „statek, który jeździ po mapie, a na niej kolejne porty”).
   Pełny ekran: morze od dołu (start) do góry, wyspa na każdy port, trasa z jedną kropką na poziom. Statek gracza stoi tam,
   gdzie gracz jest w kampanii; po otwarciu dopływa z miejsca, w którym gracz widział go ostatnio. Mapę przewija się palcem.

   Miejsce na trasie: v = numer portu, do którego statek dopłynął; 0 = boja startowa, 1 = port 1, 1,5 = połowa drogi do portu 2.
   Współrzędne świata: x jak na ekranie (0–900), y rośnie w dół, więc kolejne porty mają coraz mniejsze y.
   Wydajność (Redmi 13C): barwa morza to wąski gotowy pasek rozciągany drawImage, reszta to gotowe obrazki i pieczątki. */
(function (root) {
  "use strict";
  function MapaRejsu(env) {
    const { U, P, I, W, H } = env, now = env.now, c = env.ctx;
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mod = (a, n) => ((a % n) + n) % n;
    const rnd = (i, k) => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
    const STEP = 620, SWING = 84, LEN = 20, SE = Math.sin(Math.PI / 3), CARD = 392;
    const PORTS = root.Swiaty.PORTS;
    /* barwa morza przy każdym porcie: [woda, jasny refleks] */
    const SEA = { zima: "#7FD0F6", zatoka: "#25A5EC", fiord: "#5B7CE6", noc: "#2C48AE", rybacy: "#2FC4B4", koral: "#12BFC6", zachod: "#F98A7C", kapitan: "#2A78E2", mgla: "#86BFD0", zloto: "#FFCB66" };
    /* wyspa portu (assets/wyspa_<świat>.webp): szerokość, wysokość brzegu nad dołem obrazka (w częściach szerokości) i światła [x, y, promień] w częściach obrazka */
    const ISLE = {
      zima: { w: 350, b: 0.27, on: [[0.27, 0.53, 46], [0.77, 0.5, 46]] }, zatoka: { w: 372, b: 0.24 }, fiord: { w: 320, b: 0.3 }, noc: { w: 270, b: 0.34, on: [[0.335, 0.19, 120]] },
      rybacy: { w: 384, b: 0.2 }, koral: { w: 330, b: 0.27 }, zachod: { w: 390, b: 0.2 }, kapitan: { w: 330, b: 0.3 }, mgla: { w: 330, b: 0.3, on: [[0.15, 0.47, 62], [0.59, 0.77, 62], [0.78, 0.66, 62]] }, zloto: { w: 384, b: 0.22 },
    };
    const PIER_R = { zima: true };                                                          // pomost na obrazku już po prawej stronie
    const BITS = { zima: ["boja", "igloo"], zatoka: ["skalka", "boja"], fiord: ["igloo", "boja"], noc: ["skalka", "boja"], rybacy: ["boja", "skalka"], koral: ["palma", "koral"],
                   zachod: ["palma", "boja"], kapitan: ["boja", "skalka"], mgla: ["skalka", "boja"], zloto: ["palma", "skalka"] };
    const BIT_W = { boja: 78, igloo: 112, skalka: 118, palma: 128, koral: 108 };
    const world = (i) => PORTS[mod(i, PORTS.length)];

    /* ---------- trasa ---------- */
    const dock = (v) => ({ x: 450 + (v < 1 ? 0 : (v % 2 ? 1 : -1) * SWING), y: -v * STEP });
    const isle = (i) => ({ x: i % 2 ? 676 : 224, y: -(i + 1) * STEP - 6 });           // port i leży przy przystani v = i + 1, po drugiej stronie toru
    const SEG = new Map();
    /* odcinek v..v+1 jako łamana z długością, żeby statek płynął równo, a kropki stały co tyle samo */
    function seg(v) {
      let s = SEG.get(v);
      if (s) return s;
      const a = dock(v), b = dock(v + 1), k = STEP * 0.46, pts = [], L = [0], N = 48;
      for (let i = 0; i <= N; i++) {
        const t = i / N, q = 1 - t, w0 = q * q * q, w1 = 3 * q * q * t, w2 = 3 * q * t * t, w3 = t * t * t;
        pts.push([w0 * a.x + w1 * a.x + w2 * b.x + w3 * b.x, w0 * a.y + w1 * (a.y - k) + w2 * (b.y + k) + w3 * b.y]);
        if (i) L.push(L[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      }
      s = { pts, L, len: L[N] };
      SEG.set(v, s);
      return s;
    }
    function at(v) {
      v = Math.max(0, v);
      const i = Math.floor(v), s = seg(i), d = (v - i) * s.len;
      let k = 1; while (k < s.L.length - 1 && s.L[k] < d) k++;
      const f = (d - s.L[k - 1]) / (s.L[k] - s.L[k - 1] || 1), p = s.pts[k - 1], q = s.pts[k];
      return [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f];
    }
    /* kierunek w radianach w świecie gry (jak klatki z Blendera): 0 = w prawo, 90° = w górę ekranu */
    function heading(v) { const a = at(Math.max(0, v - 0.03)), b = at(v + 0.03); return Math.atan2(-(b[1] - a[1]) / SE, b[0] - a[0]); }

    /* ---------- gotowe obrazki ---------- */
    const baked = {};
    function bake(key, w, h, draw) {
      if (!baked[key]) { const cv = document.createElement("canvas"); cv.width = w; cv.height = h; draw(cv.getContext("2d"), w, h); cv.__still = true; baked[key] = cv; }
      return baked[key];
    }
    /* pasek morza: jedno okrążenie 10 portów, 1 px = 10 jednostek; porty liczone od dołu */
    const LAP = PORTS.length * STEP;
    const seaStrip = () => bake("morze", 8, LAP / 10 + 2, (g, w, h) => {
      const gr = g.createLinearGradient(0, h - 1, 0, 1), n = PORTS.length;
      for (let i = 0; i <= n; i++) gr.addColorStop(i / n, SEA[PORTS[i % n]]);
      /* niebieski ze złotym i różowym daje burą wodę, więc w połowie drogi wchodzi jasna, czysta barwa */
      for (const [k, col] of [[5.5, "#8FD9DA"], [6.5, "#B79AEF"], [8.5, "#CDEBDD"], [9.5, "#D3F0E4"]]) gr.addColorStop(k / n, col);
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    });
    const cloud = () => bake("chmura", 420, 220, (g, w, h) => {
      for (let i = 0; i < 15; i++) {
        const x = 90 + rnd(i, 1) * (w - 180), y = h * 0.56 + (rnd(i, 2) - 0.5) * 60, r = 46 + rnd(i, 3) * 36, gr = g.createRadialGradient(x, y - r * 0.2, r * 0.2, x, y, r);
        gr.addColorStop(0, "rgba(255,255,255,0.95)"); gr.addColorStop(0.62, "rgba(246,250,255,0.72)"); gr.addColorStop(1, "rgba(232,242,255,0)");
        g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
      }
    });
    /* płycizna: jasna, turkusowa woda przy brzegu z białą pianą na krawędzi */
    const shoal = () => bake("mielizna", 512, 512, (g, w, h) => {
      const gr = g.createRadialGradient(w / 2, h / 2, 120, w / 2, h / 2, 254);
      gr.addColorStop(0, "rgba(190,255,246,0.85)"); gr.addColorStop(0.55, "rgba(160,248,240,0.5)"); gr.addColorStop(1, "rgba(150,240,240,0)");
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    });
    /* fala przyboju: nierówny pierścień, który rozchodzi się od brzegu */
    const surf = () => bake("przyboj", 512, 512, (g, w, h) => {
      g.strokeStyle = "#FFFFFF"; g.lineJoin = "round";
      for (const [r, lw, al] of [[226, 13, 1], [206, 6, 0.55]]) {
        g.globalAlpha = al; g.lineWidth = lw; g.beginPath();
        for (let i = 0; i <= 90; i++) { const a = i / 90 * Math.PI * 2, q = r + Math.sin(a * 7) * 6 + Math.sin(a * 11 + 1) * 4; g.lineTo(w / 2 + Math.cos(a) * q, h / 2 + Math.sin(a) * q); }
        g.closePath(); g.stroke();
      }
    });
    const fade = {};                                                                        // obrazek po wczytaniu wchodzi łagodnie zamiast wyskakiwać
    function image(im, x, y, w, flip) {                                                     // (x, y) = środek podstawy
      if (!im || !im.naturalWidth) return 0;
      const g = c(), h = w * im.naturalHeight / im.naturalWidth;
      if (flip) { g.save(); g.translate(x, y); g.scale(-1, 1); g.drawImage(im, -w / 2, -h, w, h); g.restore(); }
      else g.drawImage(im, x - w / 2, y - h, w, h);
      return h;
    }

    /* ---------- morze ---------- */
    function sea(cam, vw) {
      const g = c(), cv = seaStrip(), w = vw.x1 - vw.x0;
      /* okrążenie k zajmuje y od -(k+1)*LAP do -k*LAP; port i ma barwę PORTS[i], a leży przy v = i + 1 */
      const off = STEP, top = cam + vw.y0, bot = cam + vw.y1;
      for (let k = Math.floor((-bot - off) / LAP) - 1; k <= Math.floor((-top - off) / LAP) + 1; k++) {
        if (k < 0) { g.fillStyle = SEA[PORTS[0]]; g.fillRect(vw.x0 - 4, Math.max(vw.y0, -off - cam), w + 8, vw.y1 - Math.max(vw.y0, -off - cam) + 4); continue; }   // przed pierwszym portem
        const y0 = -(k + 1) * LAP - off;
        if (y0 > bot || y0 + LAP < top) continue;
        g.drawImage(cv, 0, 1, 8, cv.height - 2, vw.x0 - 4, y0 - cam, w + 8, LAP + 1);
      }
      /* fale: ciemna dolina pod jasnym grzbietem, płyną w poprzek i trochę szybciej niż przewija się mapa */
      const T = now(), ROW = 118, r0 = Math.floor(top / ROW) - 1, r1 = Math.ceil(bot / ROW) + 1;
      for (let r = r0; r <= r1; r++) for (let i = 0; i < 4; i++) {
        const id = r * 7 + i, x = vw.x0 - 80 + mod(rnd(id, 1) * (w + 160) + T * (10 + rnd(id, 2) * 12) * (r % 2 ? 1 : -1), w + 160), y = r * ROW + rnd(id, 3) * ROW - cam;
        const a = 0.5 + 0.5 * Math.sin(T * (0.8 + rnd(id, 4) * 0.6) + id);
        g.globalAlpha = 0.16 + 0.34 * a;
        U.put("mapa-fala", 92, 34, (q) => {
          q.lineCap = "round"; q.lineWidth = 6;
          for (const [dy, col] of [[5, "rgba(16,60,140,0.5)"], [0, "#FFFFFF"]]) { q.strokeStyle = col; q.beginPath(); q.moveTo(-38, 4 + dy); q.quadraticCurveTo(-19, -12 + dy, 0, 2 + dy); q.quadraticCurveTo(19, -12 + dy, 38, 4 + dy); q.stroke(); }
        }, x, y, 0.62 + rnd(id, 5) * 0.4);
      }
      g.globalAlpha = 1;
    }

    /* ---------- wyspy ---------- */
    function bits(i, cam, vw) {                                                             // drobiazgi na wodzie po drugiej stronie toru niż wyspa portu i
      const w = BITS[world(i)], y = -(i + 1) * STEP, T = now(), left = i % 2 === 1;
      w.forEach((k, j) => {
        const q = i * 3 + j, x = left ? 84 + rnd(q, 6) * 60 : 816 - rnd(q, 6) * 60, yy = y + (j ? 62 : -232) + rnd(q, 7) * 46 - cam;
        if (yy < vw.y0 - 40 || yy > vw.y1 + 200) return;
        image(env.dek(k), x, yy + (k === "boja" ? Math.sin(T * 1.9 + i) * 5 : 0), BIT_W[k], !left);
      });
    }
    function port(i, st, cam, vw, L) {
      const g = c(), p = isle(i), y = p.y - cam, name = world(i), D = ISLE[name], T = now();
      if (y < vw.y0 - 120 || y > vw.y1 + 460) return;
      const im = env.pic("wyspa_" + name), ok = im && im.naturalWidth, sel = L.sel === i;
      const k = 1 + 0.07 * (sel ? Math.max(0, 1 - (T - L.selAt) / 0.35) : 0), w = D.w * k, flip = i % 2 === 0 && !PIER_R[name];
      const bx = p.x, by = y + 34 - D.w * D.b, rx = D.w * 0.6, ry = rx * 0.62;               // środek brzegu
      if (st === "now") { g.globalAlpha = 0.6 + 0.2 * Math.sin(T * 2.6); U.glowS(bx, by, 290, "rgba(255,240,150,0.95)", "rgba(255,240,150,0)"); }
      g.globalAlpha = 0.9; g.drawImage(shoal(), bx - rx * 1.22, by - ry * 1.22, rx * 2.44, ry * 2.44);
      for (let j = 0; j < 2; j++) { const u = (T * 0.22 + j * 0.5 + i * 0.3) % 1, s = 0.9 + u * 0.32; g.globalAlpha = 0.75 * Math.sin(u * Math.PI); g.drawImage(surf(), bx - rx * s * 1.13, by - ry * s * 1.13, rx * s * 2.26, ry * s * 2.26); }
      if (!ok) fade[name] = -1;                                                             // jeszcze się wczytuje
      if (ok) {
        if (fade[name] === undefined) fade[name] = T - 9; else if (fade[name] === -1) fade[name] = T;
        g.globalAlpha = clamp((T - fade[name]) / 0.3, 0, 1);
        const h = image(im, p.x, y + 34, w, flip);
        for (const [fx, fy, r] of D.on || []) {                                             // okna i latarnie migoczą
          g.globalAlpha = 0.5 + 0.22 * Math.sin(T * 3.1 + fx * 20 + i) + 0.08 * Math.sin(T * 11 + fy * 9);
          U.glowS(p.x + (flip ? 0.5 - fx : fx - 0.5) * w, y + 34 - h + fy * h, r, "rgba(255,214,110,0.95)", "rgba(255,170,60,0)");
        }
        g.globalAlpha = 1;
        if (name === "zloto") U.sparkles(p.x, y - 90, 130, 90, 8, "#FFFFFF");
      }
      if (st === "done") flag(p.x + (i % 2 ? 108 : -108), y + 22, i);
      /* dalekie porty wychodzą dopiero zza chmur */
      if (st === "far") for (const [dx, dy, s, q] of [[0, -176, 0.92, 1], [-108, -92, 1.06, 2], [112, -100, 1.06, 3], [0, -30, 1.12, 4]]) {
        const cx = p.x + dx + Math.sin(T * 0.4 + i + q * 1.9) * 14, cy = y + dy + Math.sin(T * 0.5 + q) * 5;
        g.globalAlpha = 0.95; g.drawImage(cloud(), cx - 200 * s, cy - 118 * s, 400 * s, 210 * s);
      }
      g.globalAlpha = 1;
    }
    /* pogoda świata, w którym jest środek ekranu: śnieg, gwiazdy na wodzie, mgła, złote iskry; nad wszystkim płyną chmury */
    function weather(cam, vw) {
      const g = c(), T = now(), w = vw.x1 - vw.x0, h = vw.y1 - vw.y0 - CARD + 40, mid = cam + vw.y0 + h / 2, f = -mid / STEP - 1;
      const amount = (n) => { let a = 0; for (let i = Math.floor(f); i <= Math.ceil(f); i++) if (i >= 0 && world(i) === n) a = Math.max(a, clamp(1.25 - Math.abs(f - i), 0, 1)); return a; };
      const snow = Math.max(amount("zima"), amount("fiord"));
      if (snow > 0.02) for (let i = 0; i < 34; i++) { const s = 0.5 + rnd(i, 31) * 0.9; g.globalAlpha = snow * (0.55 + 0.4 * rnd(i, 32)); U.dotS(vw.x0 + mod(rnd(i, 33) * w + Math.sin(T * 0.7 + i) * 26 + T * 14, w), vw.y0 + mod(rnd(i, 34) * h + T * (60 + 70 * s) - cam * 0.5, h), 4 + s * 4, "#FFFFFF"); }
      const night = amount("noc");
      if (night > 0.02) for (let i = 0; i < 26; i++) { g.globalAlpha = night * Math.pow(0.5 + 0.5 * Math.sin(T * (1 + rnd(i, 41)) + i * 2.4), 2); U.glowS(vw.x0 + rnd(i, 42) * w, vw.y0 + mod(rnd(i, 43) * h - cam, h), 13, "rgba(255,246,190,1)", "rgba(255,246,190,0)"); }
      const gold = Math.max(amount("zloto"), amount("zachod"));
      if (gold > 0.02) for (let i = 0; i < 22; i++) { g.globalAlpha = gold * Math.pow(0.5 + 0.5 * Math.sin(T * (1.3 + rnd(i, 51)) + i * 1.7), 3); U.glowS(vw.x0 + rnd(i, 52) * w, vw.y0 + mod(rnd(i, 53) * h - cam, h), 20, "rgba(255,255,230,1)", "rgba(255,240,170,0)"); }
      const fog = amount("mgla");
      if (fog > 0.02) for (let i = 0; i < 5; i++) { const cw = 760; g.globalAlpha = fog * 0.34; g.drawImage(cloud(), vw.x0 - cw + mod(rnd(i, 61) * (w + cw) + T * (16 + i * 5), w + cw), vw.y0 + h * (i + 0.2) / 5 - 60, cw, 330); }
      g.globalAlpha = 1;
    }
    /* pojedyncze obłoki trzymają się brzegów ekranu (nie zasłaniają trasy); przewijają się szybciej niż morze, więc mapa ma głębię */
    function clouds(cam, vw) {
      const g = c(), T = now(), GAP = 1240, c0 = cam * 1.18;
      for (let r = Math.floor((c0 + vw.y0 - 300) / GAP); r <= Math.ceil((c0 + vw.y1) / GAP); r++) {
        const s = 0.7 + rnd(r, 71) * 0.35, cw = 420 * s, x = (mod(r, 2) ? vw.x1 - cw * 0.62 : vw.x0 - cw * 0.38) + Math.sin(T * 0.16 + r) * 46, y = r * GAP + rnd(r, 73) * 500 - c0;
        g.globalAlpha = 0.8; g.drawImage(cloud(), x, y, cw, 220 * s);
      }
      g.globalAlpha = 1;
    }
    /* chorągiewka na zdobytym porcie, płótno faluje */
    function flag(x, y, i) {
      const g = c(), T = now();
      U.put("mapa-maszt", 16, 120, (q) => { q.lineCap = "round"; q.strokeStyle = P.outline; q.lineWidth = 12; q.beginPath(); q.moveTo(0, -52); q.lineTo(0, 52); q.stroke(); q.strokeStyle = "#FFFFFF"; q.lineWidth = 5; q.stroke(); }, x, y - 56);
      const pt = [];
      for (let j = 0; j <= 6; j++) pt.push([x + 4 + j * 11, Math.sin(T * 5 + j * 0.8 + i) * j * 0.9]);
      g.fillStyle = P.mint[1]; g.strokeStyle = P.outline; g.lineWidth = 6; g.lineJoin = "round"; g.beginPath();
      pt.forEach(([px, d], j) => (j ? g.lineTo(px, y - 108 + d) : g.moveTo(px, y - 108 + d)));
      for (let j = 6; j >= 0; j--) g.lineTo(pt[j][0], y - 64 + pt[j][1]);
      g.closePath(); g.stroke(); g.fill();
      I.check(x + 38, y - 85 + pt[3][1], 17, "#FFFFFF");
    }
    /* tabliczka pod wyspą: nazwa i stan; te same rozmiary napisów co w reszcie gry */
    function plate(i, st, cam, vw, L) {
      const p = isle(i), y = p.y - cam + 76, tone = st === "done" ? P.mint : st === "now" ? P.butter : P.sky;
      if (y < vw.y0 - 60 || y > vw.y1 + 60) return;
      const t = env.name(i), w = Math.min(window.UI.minPx ? 480 : 372, U.measure(t, 28) + 84), x = clamp(p.x, w / 2 + 16, W - w / 2 - 16);
      U.pill(x - w / 2, y - 27, w, 54, st === "far" || st === "next" ? "#E6EEFA" : "#FFFFFF", P.outline);
      if (st === "done") { U.dotS(x - w / 2 + 28, y, 17, tone[1]); I.check(x - w / 2 + 28, y + 1, 16, "#FFFFFF"); }
      else if (st === "now") { U.dotS(x - w / 2 + 28, y, 17, tone[1]); U.text(String(i + 1), x - w / 2 + 28, y + 2, 23, P.ink); }
      else I.lock(x - w / 2 + 28, y + 1, 19, P.ink2);
      U.text(t, x + 20, y + 2, 28, st === "far" || st === "next" ? P.ink2 : P.ink, { max: w - 76 });
      const big = env.big && env.big(i);
      if (st === "now" || st === "next" || (big && st === "far")) {                         // skrzynia portu czeka na końcu odcinka; wielka (co piąty port) kusi z daleka
        const d = dock(i + 1), cx = d.x, cy = d.y - cam - (big ? 72 : 58) + Math.sin(now() * 2.6 + i) * 6;
        if (st === "now" || big) { c().globalAlpha = 0.8; U.glowS(cx, cy, 84, "rgba(255,238,150,0.95)", "rgba(255,238,150,0)"); c().globalAlpha = 1; }
        I.chest(cx, cy, big ? 52 : st === "now" ? 36 : 30, false);
        if (big) U.sparkles(cx, cy - 16, 74, 60, 5, "#FFFFFF");
      }
    }

    /* ---------- trasa: kropka na poziom ---------- */
    function route(v, cam, vw, maxPort) {
      const top = cam + vw.y0 - 30, bot = cam + vw.y1 + 30, a = Math.max(0, Math.floor(-bot / STEP) - 1), b = Math.min(maxPort, Math.ceil(-top / STEP) + 1);
      for (let i = a; i <= b; i++) for (let j = 1; j <= LEN; j++) {
        const u = i + j / LEN, q = at(u), y = q[1] - cam;
        if (q[1] < top || q[1] > bot) continue;
        const done = u <= v + 1e-6, n = i * LEN + j, fin = j === LEN, hard = !fin && env.isHard(n), r = fin ? 20 : hard ? 13 : 9;
        /* cień, obwódka i środek w jednej pieczątce: jedno rysowanie na kropkę */
        U.put("mapa-kropka|" + done + fin + hard, 56, 56, (z) => {
          for (const [dy, rr, col] of [[3, r + 5, "rgba(20,36,96,0.35)"], [0, r + 4, done ? "#FFFFFF" : P.outline], [0, r, done ? P.butter[1] : fin ? P.lilac[1] : hard ? P.peach[1] : "#FFFFFF"]]) { z.fillStyle = col; z.beginPath(); z.arc(0, dy, rr, 0, 7); z.fill(); }
        }, q[0], y);
      }
    }

    /* ---------- statek ---------- */
    const wake = [];
    function boat(v, cam, speed, col, dt) {
      const g = c(), q = at(v), A = root.MAPA_STATEK, im = env.pic("mapa_statek_" + col), a = heading(v), T = now(), K = 1.16;
      const dx = Math.cos(a), dy = -Math.sin(a) * SE, x = q[0], y = q[1] - cam + Math.sin(T * 2.1) * 2.5;
      /* kilwater: bąble zostają w wodzie i gasną */
      if (speed > 40) for (const sd of [-1, 1]) { const off = 26 + Math.random() * 12, k = 74 + Math.random() * 24; wake.push({ x: q[0] - dx * k + dy * sd * off, y: q[1] - dy * k - dx * sd * off, vx: dy * sd * 34, vy: -dx * sd * 34, t: T, r: 4 + Math.random() * 7 }); }   // dwa warkocze, rozchodzą się na boki
      while (wake.length && (T - wake[0].t > 1.5 || wake.length > 150)) wake.shift();
      for (const w of wake) { const k = (T - w.t) / 1.5; if (k < 0 || k > 1) continue; g.globalAlpha = 0.6 * (1 - k); U.put("mapa-piana", 34, 34, (z) => { z.fillStyle = "#FFFFFF"; z.beginPath(); z.arc(0, 0, 16, 0, 7); z.fill(); }, w.x + w.vx * (T - w.t), w.y + w.vy * (T - w.t) - cam, (w.r * (1 + k * 1.3)) / 16); }
      g.globalAlpha = 1;
      if (!speed) { const k = (T * 0.55) % 1; g.globalAlpha = (1 - k) * 0.55; g.strokeStyle = "#FFFFFF"; g.lineWidth = 5; g.beginPath(); g.ellipse(x, y + 6, 74 + k * 46, (74 + k * 46) * 0.62, 0, 0, 7); g.stroke(); g.globalAlpha = 1; }
      const fr = A && A.frames[col];
      if (!fr || !im) return;
      const deg = mod(a * 180 / Math.PI, 360), st = 360 / A.n, idx = Math.round(deg / st) % A.n, rest = mod(deg - idx * st + 180, 360) - 180, f = fr[idx];
      g.save(); g.translate(x, y); g.rotate(-rest * Math.PI / 180 + Math.sin(T * 1.7) * 0.018);
      g.drawImage(im, f[0], f[1], f[2], f[3], -f[4] * K, -f[5] * K, f[2] * K, f[3] * K);
      g.restore();
      /* załoga na dziobie: stoi pionowo niezależnie od kursu, podskakuje, a w porcie się cieszy */
      const u = A.ppu * K, lift = 0.27 * 0.5 * u, crew = [[0.5, 0, 0], [0.12, 0.2, 1], [0.12, -0.2, 2]].map(([fw, side, i]) => [x + (dx * fw - Math.sin(a) * side) * u, y - (Math.sin(a) * fw + Math.cos(a) * side) * SE * u - lift, i]);
      crew.sort((p, r) => p[1] - r[1]);
      for (const [cx, cy, i] of crew) { const hop = Math.abs(Math.sin(T * (speed ? 6 : 2.4) + i * 1.3)) * (speed ? 7 : 3); g.globalAlpha = 0.28; U.ovalS(cx, cy, 13, 6, "#14204F"); g.globalAlpha = 1; env.sailor(col, cx, cy - hop, 58); }
    }

    /* ---------- ekran ---------- */
    let S = null;
    const view = (vw) => vw.y1 - CARD;                                                      // dolna krawędź widocznej mapy (niżej karta)
    const camFor = (v, vw) => at(v)[1] - (view(vw) * 0.6 + vw.y0 * 0.4);
    function start(s, v, last) {
      const from = last !== undefined && last < v && v - last < 3 ? last : v;
      s.data.map = S = { from, to: v, v: from, t0: now() + 0.55, dur: from < v ? clamp(1.1 + (v - from) * 3.2, 1.3, 4.2) : 0, cam: null, vy: 0, drag: null, follow: true, sel: null, selAt: -9, arrived: from >= v, last: now(), rejoice: -9 };
      wake.length = 0;
      return S;
    }
    const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    /* o: { v, last, maxPort, stateOf(i), tap(i), arrived() } */
    function draw(s, o) {
      const g = c(), vw = env.view(), L = s.data.map || start(s, o.v, o.last), T = now(), dt = clamp(T - L.last, 0, 0.05); L.last = T;
      const k = L.dur ? clamp((T - L.t0) / L.dur, 0, 1) : 1, was = L.v;
      L.v = L.from + (L.to - L.from) * ease(k);
      const speed = dt > 0 ? (Math.abs(L.v - was) * STEP) / dt : 0;
      if (L.dur && !L.tooted && k > 0) { L.tooted = true; env.horn(); }
      if (!L.arrived && k >= 1) { L.arrived = true; if (Number.isInteger(Math.round(L.v * 1000) / 1000) && L.v > 0) L.rejoice = T; o.arrived && o.arrived(L.v); }
      /* kamera: jedzie za statkiem, dopóki gracz sam nie przewinie */
      const lo = camFor(o.maxPort + 0.4, vw), hi = 210 - view(vw);                                // najniżej: łódź na starcie tuż nad kartą
      if (L.cam === null) L.cam = clamp(camFor(L.v, vw), lo, hi);
      if (L.drag) { /* palec trzyma */ }
      else if (L.follow) L.cam += (clamp(camFor(L.v, vw), lo, hi) - L.cam) * (1 - Math.exp(-dt * 7));
      else { L.cam += L.vy * dt; L.vy *= Math.exp(-dt * 3.2); if (L.cam < lo) L.cam += (lo - L.cam) * (1 - Math.exp(-dt * 12)); if (L.cam > hi) L.cam += (hi - L.cam) * (1 - Math.exp(-dt * 12)); }
      const cam = L.cam;
      sea(cam, vw);
      const a = Math.max(0, Math.floor(-(cam + vw.y1) / STEP) - 2), b = Math.min(o.maxPort, Math.ceil(-(cam + vw.y0) / STEP) + 1);
      for (let i = b; i >= a; i--) bits(i, cam, vw);
      route(L.v, cam, vw, o.maxPort);
      for (let i = b; i >= a; i--) port(i, o.stateOf(i), cam, vw, L);
      weather(cam, vw);
      clouds(cam, vw);                                                                          // pod tabliczkami: obłok nie zasłania nazwy ani numeru portu (31.12)
      for (let i = b; i >= a; i--) plate(i, o.stateOf(i), cam, vw, L);
      { const p = at(0), y = p[1] - cam; if (y < vw.y1 + 200) image(env.dek("boja"), p[0] - 120, y + 40 + Math.sin(T * 1.9) * 5, 84); }
      boat(L.v, cam, k < 1 ? speed : 0, o.color, dt);
      if (T - L.rejoice < 2.4) { const p = at(L.v); U.sparkles(p[0], p[1] - cam - 30, 150, 110, 14, "#FFF3A0"); }
      /* przewijanie palcem; krótkie stuknięcie wybiera port */
      env.hit("mapa", vw.x0, vw.y0, vw.x1 - vw.x0, vw.y1 - vw.y0 - CARD, () => {}, {
        move(x, y) {
          if (!L.drag) { L.drag = { x, y, cam: L.cam, y0: y, moved: 0, py: y, pt: now() }; L.vy = 0; return; }
          const D = L.drag, dT = Math.max(0.004, now() - D.pt);
          D.moved = Math.max(D.moved, Math.abs(y - D.y0)); D.x = x; D.y = y;
          if (D.moved > 14) { L.follow = false; let n = D.cam - (y - D.y0); if (n < lo) n = lo + (n - lo) * 0.35; if (n > hi) n = hi + (n - hi) * 0.35; L.cam = n; }
          L.vy = L.vy * 0.5 - ((y - D.py) / dT) * 0.5; D.py = y; D.pt = now();
        },
        end() {
          const D = L.drag; L.drag = null;
          if (!D) return;
          if (now() - D.pt > 0.09) L.vy = 0;
          L.vy = clamp(L.vy, -4200, 4200);
          if (D.moved > 14) return;
          L.vy = 0;
          for (let i = a; i <= b; i++) { const p = isle(i), py = p.y - L.cam; if (Math.abs(D.x - p.x) < 190 && D.y > py - 260 && D.y < py + 110) { L.sel = i; L.selAt = now(); env.pop(); return; } }
          const q = at(L.v); if (Math.hypot(D.x - q[0], D.y - (q[1] - L.cam)) < 100) env.horn();
          L.sel = null;
        },
      });
      /* statek poza kadrem: przycisk powrotu */
      const by = at(L.v)[1] - cam;
      return { sel: L.sel, away: !L.follow && (by < vw.y0 + 120 || by > view(vw) - 30), below: by > view(vw) / 2, cardY: vw.y1 - CARD };
    }
    const back = () => { if (S) { S.follow = true; S.sel = null; S.vy = 0; } };
    /* obrazki okolicy wczytane zawczasu na ekranie głównym, żeby wyspy były na mapie od pierwszej klatki */
    const preload = (v, col) => { env.pic("mapa_statek_" + col); for (let i = Math.max(0, Math.floor(v) - 2); i <= v + 3; i++) env.pic("wyspa_" + world(i)); };
    return { draw, back, preload, CARD, at, heading, get state() { return S; } };
  }
  root.MapaRejsu = MapaRejsu;
})(window);
