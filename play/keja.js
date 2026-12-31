/* Życie na kei na ekranie głównym (18.12, wersja 2 po uwagach Rafała): marynarze chodzą po kei w lewo i w prawo,
   widziani z boku (nie przodem do gracza), wchodzą i schodzą z ekranu, czasem parami, czasem przystają i patrzą na wodę.
   Wędkarz siedzi bokiem na krawędzi kei z zarzuconą wędką. Postaci składane z części z Blendera (assets/dom_ludzie),
   każda część rusza się płynnie (krok, wymach rąk, bujanie, przechył głowy), bez przełączania gotowych klatek.
   Na stuknięcie w łódź przechodnie przystają i podskakują, przy odpływie machają. */
(function (root) {
  "use strict";
  function Keja(o) {
    const c = o.ctx, pic = o.pic;
    const WALK_Y = 946, EDGE_Y = 974, U_PX = 190;      // ścieżka po deskach kei; krawędź pomostu (wędkarz siedzi); px na jednostkę świata
    /* przednie słupki z linami na tle dom_tlo: rysowane jeszcze raz na przechodniach, żeby szli ZA barierką, nie przed nią */
    /* kształt słupka zmierzony na tle: [lewa, prawa, góra czapy, promień zaokrąglenia, lina: lewa, prawa, góra, dół] */
    const POSTS = [[250, 310, 880, 14, 242, 318, 914, 944], [564, 622, 880, 14, 552, 631, 916, 944], [878, 906, 880, 12, 867, 906, 918, 944]];
    function postsOver() {
      const bg = pic("dom_tlo"), g = c();
      if (!bg) return;
      g.save(); g.beginPath();
      for (const [l, rr, top, rad, rl, rr2, rt, rb] of POSTS) {
        g.moveTo(l, 1012); g.lineTo(l, top + rad); g.quadraticCurveTo(l, top, l + rad, top);
        g.lineTo(rr - rad, top); g.quadraticCurveTo(rr, top, rr, top + rad); g.lineTo(rr, 1012); g.closePath();
        g.ellipse((rl + rr2) / 2, (rt + rb) / 2, (rr2 - rl) / 2, (rb - rt) / 2, 0, 0, Math.PI * 2);
      }
      g.clip("nonzero");
      g.drawImage(bg, 230, 870, 680, 150, 230, 870, 680, 150);
      g.restore();
    }
    /* komputer (31.12): keja ciągnie się w bok z odbitych kawałków tła, więc i słupki trzeba tam dorysować.
       kafle: [{ x, w, sx, odbij }] tak, jak rysuje je ekran główny; malujemy tylko te słupki, przy których ktoś idzie */
    function postsBoki(kafle) {
      const bg = pic("dom_tlo"), g = c();
      if (!bg) return;
      for (const k of kafle) for (const [l, rr, top, rad, rl, rr2, rt, rb] of POSTS) {
        const a = Math.max(k.sx, rl), b = Math.min(k.sx + k.w, rr2);
        if (b <= a) continue;
        const s = (l + rr) / 2 - k.sx, X = k.odbij ? k.x + k.w - s : k.x + s;
        if (!walkers.some((p) => p.state !== "poza" && Math.abs(p.x - X) < 110)) continue;
        g.save();
        if (k.odbij) { g.translate(k.x + k.w, 0); g.scale(-1, 1); } else g.translate(k.x, 0);
        g.translate(-k.sx, 0);
        g.beginPath();
        g.moveTo(l, 1012); g.lineTo(l, top + rad); g.quadraticCurveTo(l, top, l + rad, top);
        g.lineTo(rr - rad, top); g.quadraticCurveTo(rr, top, rr, top + rad); g.lineTo(rr, 1012); g.closePath();
        g.ellipse((rl + rr2) / 2, (rt + rb) / 2, (rr2 - rl) / 2, (rb - rt) / 2, 0, 0, Math.PI * 2);
        g.clip("nonzero");
        g.drawImage(bg, a, 870, b - a, 150, a, 870, b - a, 150);
        g.restore();
      }
    }
    /* odcinek kei widoczny w oknie: telefon 0–900, na komputerze do krawędzi okna */
    let XL = 0, XR = 900;
    const ILU = () => Math.max(3, Math.min(9, Math.round((XR - XL) / 270)));
    const CHAIR = 1.5;                               // krzesełko wędkarza większe od modelu, żeby postać nie przykrywała go całego
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    const COLS = ["zielony", "zolty", "rozowy", "pomaranczowy", "czerwony", "niebieski"];   // fioletowy = wędkarz
    let last = -1, seed = 11, walkers = null, fisher = null, fx = [];
    const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    const pick = (arr) => arr[Math.floor(rnd() * arr.length)];

    /* rysuje część z atlasu: punkt zaczepienia części w (x, y), obrót rot */
    function part(im, D, col, key, x, y, rot, k) {
      const f = D.frames[col + "_" + key];
      if (!f) return;
      const g = c();
      g.save(); g.translate(x, y); if (rot) g.rotate(rot); g.scale(k, k);
      g.drawImage(im, f[0], f[1], f[2], f[3], -f[4], -f[5], f[2], f[3]);
      g.restore();
    }

    /* marynarz z boku: idzie w stronę p.face (1 = w prawo). p.walk = faza kroku, p.sit = siedzi na krawędzi */
    function drawSide(p) {
      const D = window.DOM_LUDZIE, im = pic("dom_ludzie");
      if (!D || !im) return;
      const g = c(), k = p.u / D.ppu, S = D.skala, ce = D.ce, u = p.u;
      const hat = o.hat() ? "cz_" : "";
      const stride = 0.05 * S * u, ph = p.walk;
      g.save(); g.translate(p.x, p.y);
      /* cień pod butami (tułów kończy się 5 px pod kotwicą, buty sięgają 11 px): musi wystawać spod postaci, inaczej ona wisi */
      if (!p.sit) { const sk = 1 - p.hop / 90; g.fillStyle = "rgba(70,35,20," + (0.38 * sk).toFixed(3) + ")"; g.beginPath(); g.ellipse(0, 10, 30 * sk, 7 * sk, 0, 0, 7); g.fill(); }
      g.scale(p.face, 1);
      /* siedzący: krzesełko z Blendera (dom_krzeslo) z cieniem na deskach, postać na siedzisku */
      let seatPx = 0;
      if (p.sit) {
        const K = window.DOM_KRZESLO, ki = pic("dom_krzeslo");
        if (K && ki) {
          const f = K.frames.krzeslo, kk = u / K.ppu * CHAIR;
          seatPx = K.seat * K.ce * u * CHAIR;
          { const sh = g.createRadialGradient(0, 0, 0, 0, 0, 34);   // miękki cień pod krzesłem, nie wychodzi poza nogi
            sh.addColorStop(0, "rgba(70,35,20,0.4)"); sh.addColorStop(0.7, "rgba(70,35,20,0.22)"); sh.addColorStop(1, "rgba(70,35,20,0)");
            g.save(); g.scale(1, 0.24); g.fillStyle = sh; g.beginPath(); g.arc(0, 4, 34, 0, 7); g.fill(); g.restore(); }
          g.drawImage(ki, f[0], f[1], f[2], f[3], -f[4] * kk, -f[5] * kk, f[2] * kk, f[3] * kk);
        }
        g.translate(0, -seatPx + 2);
      }
      /* buty: przy chodzie jeden z przodu, drugi z tyłu, unoszone na zmianę; siedzący macha nogami za krawędzią */
      for (const s of [1, -1]) {
        let fxp, fyp;
        if (p.sit) { fxp = 20 + s * 6 + Math.max(0, Math.sin(p.t * 1.7 + s * 2)) * 3; fyp = 21 - Math.max(0, Math.sin(p.t * 1.7 + s * 2)) * 3; }   // stopy na przedniej poprzeczce krzesła, czasem stuka nogą
        else { const a = ph + (s > 0 ? 0 : Math.PI); fxp = Math.sin(a) * stride * p.moving + s * 7 * (1 - p.moving); fyp = 5 - Math.max(0, Math.cos(a)) * 6 * p.moving; }
        if (!p.sit) part(im, D, p.col, "but_bok", fxp, fyp - p.hop * 0.3, 0, k);   // siedzący bez butów: bez nóg wisiały w powietrzu
      }
      /* tułów: bujanie przy kroku, pochylenie do przodu */
      const bob = p.sit ? 0 : Math.abs(Math.sin(ph)) * 3 * p.moving;
      g.translate(0, -bob - p.hop); g.rotate(p.lean);
      const sh = -D.bark[1] * S * ce * u, swing = p.moving * Math.sin(ph) * 0.55;
      const arm = (near) => {
        const a = near ? (p.armNear !== undefined ? p.armNear : swing) : (p.armFar !== undefined ? p.armFar : -swing);
        part(im, D, p.col, "reka", (near ? -1 : 1) * 0.03 * S * u, sh, -a, k);
      };
      arm(false);                                       // dalsza ręka za tułowiem
      part(im, D, p.col, "tulow", 0, 0, 0, k);
      arm(true);                                        // bliższa przed tułowiem
      g.translate(0, -D.glowa_z * S * ce * u + p.headDy); g.rotate(p.tilt);
      const head = p.front ? "glowa_" + hat + p.mina : "glowa_bok_" + hat + (p.mina === "zdziwione" ? "slodkie" : p.mina);
      part(im, D, p.col, head, 0, 0, 0, k);
      g.restore();
    }

    /* ---------- przechodnie ---------- */
    function spawn(p, t, opts) {
      const dir = opts && opts.dir ? opts.dir : (rnd() < 0.5 ? 1 : -1);
      Object.assign(p, {
        col: opts && opts.col ? opts.col : pick(COLS), face: dir, x: dir > 0 ? XL - 50 - (opts && opts.gap || 0) : XR + 50 + (opts && opts.gap || 0),
        y: WALK_Y + (rnd() - 0.5) * 6, speed: opts && opts.speed ? opts.speed : 55 + rnd() * 40, walk: rnd() * 6, moving: 1,
        state: "idzie", until: 0, stopAt: rnd() < 0.35 ? XL + 180 + rnd() * (XR - XL - 360) : null, hop: 0, lean: 0.06, tilt: 0, headDy: 0,
        mina: "slodkie", front: false, armNear: undefined, armFar: undefined, blink: rnd() * 4, wait: 0,
      });
    }
    function makeWalker(t, i) {
      const p = { u: U_PX * (0.96 + rnd() * 0.08), t: 0 };
      spawn(p, t);
      p.x = XR - XL > 901 ? XL + (XR - XL) * (i + 0.3 + rnd() * 0.4) / ILU() : 120 + i * 300; p.face = i % 2 ? -1 : 1;     // na starcie już na kei
      return p;
    }
    function updateWalker(p, t, dt) {
      p.t = t;
      if (p.state === "poza") {                         // za ekranem: po chwili wchodzi znowu (czasem z kolegą)
        if (t >= p.until) {
          spawn(p, t);
          if (rnd() < 0.3) { const mate = walkers.find((q) => q !== p && q.state === "poza"); if (mate) spawn(mate, t, { dir: p.face, speed: p.speed, gap: 105 }); }
        }
        return;
      }
      let want = { lean: 0.06, tilt: 0, headDy: 0 }, mina = "slodkie", front = false, armNear, armFar;
      const target = p.state === "idzie" ? 1 : 0;
      p.moving += (target - p.moving) * (1 - Math.exp(-dt * 8));          // płynne ruszanie i zatrzymywanie
      if (p.state === "idzie") {
        p.x += p.face * p.speed * dt * p.moving;
        p.walk += dt * p.speed / 13;
        if (p.stopAt !== null && Math.abs(p.x - p.stopAt) < 6) { p.state = "patrzy"; p.until = t + 1.6 + rnd() * 2.2; p.stopAt = null; }
        /* znika dopiero za krawędzią, do której idzie (kolega z pary startuje dalej za ekranem i od razu wypadał) */
        if ((p.face > 0 ? p.x > XR + 80 : p.x < XL - 80) || p.x < XL - 260 || p.x > XR + 260) { p.state = "poza"; p.until = t + 0.8 + rnd() * 3; }
      } else if (p.state === "patrzy") {               // przystaje i patrzy na wodę: głowa w dół, kołysze się na piętach
        const a = t - (p.until - 3);
        want.tilt = 0.18 + Math.sin(a * 1.8) * 0.05; want.headDy = 2; want.lean = 0;
        if (t >= p.until) p.state = "idzie";
      } else if (p.state === "hura") {                // stuknięcie w łódź: przystaje, odwraca głowę do łodzi, podskakuje
        const a = t - p.t0;
        front = true; mina = a < 0.3 ? "zdziwione" : "radosne"; want.lean = 0;
        if (a > 0.3 && a < 1.1) { const q = ((a - 0.3) % 0.4) / 0.4; p.hop = Math.sin(q * Math.PI) * 22; armNear = armFar = 2.6; }
        if (t >= p.until) { p.state = "idzie"; p.hop = 0; }
      } else if (p.state === "pa") {                  // odpływ: odwraca się i macha łodzi
        const a = t - p.t0;
        front = true; mina = "radosne"; want.lean = 0;
        armNear = 2.5 + Math.sin(a * 10) * 0.4;
        if (t >= p.until) p.state = "idzie";
      }
      if (p.state !== "hura") p.hop *= Math.pow(0.8, dt * 60);
      const s = 1 - Math.exp(-dt * 10);
      p.lean += (want.lean - p.lean) * s; p.tilt += (want.tilt - p.tilt) * s; p.headDy += (want.headDy - p.headDy) * s;
      p.armNear = armNear === undefined ? undefined : (p.armNear === undefined ? 0 : p.armNear) + (armNear - (p.armNear || 0)) * s;
      p.armFar = armFar === undefined ? undefined : (p.armFar === undefined ? 0 : p.armFar) + (armFar - (p.armFar || 0)) * s;
      if (!front && mina === "slodkie" && (t + p.blink) % 3.6 < 0.13) mina = "spiace";
      p.mina = mina; p.front = front;
    }

    /* ---------- wędkarz: siedzi tyłem do gracza na taborecie przy tylnej krawędzi kei, wędka zarzucona w wodę za keją ---------- */
    const BOBBER = [492, 905];                          // spławik w pasie wody za keją (tło dom_tlo: woda y 900–910)
    const FISH_SPOT = [846, 1096];                      // ryba wyskakuje z wody przed keją
    function makeFisher() {
      return { col: "fioletowy", x: 432, y: 924, u: U_PX, t: 0, lean: 0, tilt: 0, arms: 0, biteAt: 4 + rnd() * 5, jumpAt: 9 + rnd() * 6, bite: -1 };
    }
    function updateFisher(p, t) {
      p.t = t;
      const bite = t > p.biteAt && t < p.biteAt + 1.4, b = t - p.biteAt;
      /* spokojnie: lekkie kołysanie; branie: drgnięcie, potem zacięcie (ręce w górę, odchyla się) */
      p.arms = bite ? (b < 0.7 ? Math.sin(t * 28) * 0.04 : Math.sin(clamp((b - 0.7) / 0.3, 0, 1) * Math.PI * 0.5) * 0.35) : Math.sin(t * 0.8) * 0.03;
      p.tilt = bite ? (b > 0.7 ? -0.06 : 0) : Math.sin(t * 0.45) * 0.07;
      p.lean = bite && b > 0.7 ? -0.05 : Math.sin(t * 0.7) * 0.025;
      if (t > p.biteAt + 1.4) p.biteAt = t + 5 + rnd() * 7;
      p.bite = bite ? b : -1;
    }
    function fisherGeom(p) {
      const D = window.DOM_LUDZIE, K = window.DOM_KRZESLO, u = p.u;
      const seat = K ? K.seat * K.ce * u * CHAIR : 30, S = D ? D.skala : 1.15, ce = D ? D.ce : 0.93;
      const sh = (D ? D.bark[1] : 0.17) * S * ce * u;
      return { seat, sh, bx: (D ? D.bark[0] : 0.094) * S * u, top: p.y - seat + 2 };
    }
    function drawBack(p) {
      const D = window.DOM_LUDZIE, im = pic("dom_ludzie"), K = window.DOM_KRZESLO, ki = pic("dom_krzeslo");
      if (!D || !im) return;
      const g = c(), k = p.u / D.ppu, G = fisherGeom(p);
      g.save(); g.translate(p.x, p.y);
      if (K && ki) {                                    // taboret z miękkim cieniem
        const f = K.frames.taboret, kk = p.u / K.ppu * CHAIR;
        const sh = g.createRadialGradient(0, 0, 0, 0, 0, 40);
        sh.addColorStop(0, "rgba(70,35,20,0.38)"); sh.addColorStop(0.7, "rgba(70,35,20,0.2)"); sh.addColorStop(1, "rgba(70,35,20,0)");
        g.save(); g.scale(1, 0.26); g.fillStyle = sh; g.beginPath(); g.arc(0, 4, 40, 0, 7); g.fill(); g.restore();
        g.drawImage(ki, f[0], f[1], f[2], f[3], -f[4] * kk, -f[5] * kk, f[2] * kk, f[3] * kk);
      }
      g.translate(0, -G.seat + 2); g.rotate(p.lean);
      const hat = o.hat() ? "cz_" : "";
      /* ręce wyciągnięte do przodu (od nas) trzymają wędkę: rysowane za tułowiem, widać tylko łokcie */
      part(im, D, p.col, "reka", -G.bx * 0.8, -G.sh, -(2.3 + p.arms), k);
      part(im, D, p.col, "reka", G.bx * 0.8, -G.sh, 2.3 + p.arms, k);
      part(im, D, p.col, "tulow", 0, 0, 0, k);
      g.translate(0, -D.glowa_z * D.skala * D.ce * p.u); g.rotate(p.tilt);
      part(im, D, p.col, "glowa_tyl_" + hat + "slodkie", 0, 0, 0, k);
      g.restore();
    }
    /* wędka wychodzi zza głowy w górę (zarzucona w stronę wody za keją), żyłka spada do spławika */
    function drawRod(p, t) {
      const g = c(), G = fisherGeom(p);
      const hx = p.x + 4, hy = G.top - G.sh + 14;
      const bent = p.bite > 0.7 ? 1 : p.bite >= 0 ? 0.3 + Math.sin(t * 28) * 0.08 : 0;
      const lift = p.arms * 60;
      const tipX = hx + 52 - bent * 6, tipY = hy - 118 - lift + bent * 26;
      g.save(); g.lineCap = "round";
      for (const [col, w] of [["#5A3B22", 6], ["#8A5A34", 2.5]]) {
        g.strokeStyle = col; g.lineWidth = w;
        g.beginPath(); g.moveTo(hx - 4, hy + 16); g.quadraticCurveTo(hx + 14, hy - 70 - lift, tipX, tipY); g.stroke();
      }
      const dip = p.bite >= 0 && p.bite < 0.7 ? Math.abs(Math.sin(t * 15)) * 4 : p.bite >= 0.7 ? -3 : Math.sin(t * 2.2) * 1.2;
      const bx = BOBBER[0], by = BOBBER[1] + dip;
      g.strokeStyle = "rgba(255,255,255,0.85)"; g.lineWidth = 1.3;
      g.beginPath(); g.moveTo(tipX, tipY); g.quadraticCurveTo(tipX + 14, (tipY + by) / 2, bx, by - 3); g.stroke();
      g.fillStyle = "#FFFFFF"; g.beginPath(); g.arc(bx, by - 2, 4.2, Math.PI, 0); g.fill();
      g.fillStyle = "#F0443A"; g.beginPath(); g.arc(bx, by - 2, 4.2, 0, Math.PI); g.fill();
      g.strokeStyle = "rgba(255,255,255,0.7)"; g.lineWidth = 1.5;
      g.beginPath(); g.ellipse(bx, by + 1.5, 9 + Math.sin(t * 2.2) * 1.2, 2.2, 0, 0, 7); g.stroke();
      g.restore();
    }
    /* ryba, która czasem wyskakuje przy spławiku łukiem i wpada z pluskiem: nos podąża za lotem, ogon macha, krople lecą za nią */
    const JUMP = 1.0;
    /* ryba 3D z Blendera (dom_ryba): tułów i ogon osobno, ogon macha w nasadzie */
    function fishShape(g, wag) {
      const R = window.DOM_RYBA, im = pic("dom_ryba");
      if (!R || !im) return;
      const k = U_PX / R.ppu, B = R.frames.cialo, T = R.frames.ogon;
      g.save(); g.translate(R.ogon[0] * k, R.ogon[1] * k); g.rotate(wag);
      g.drawImage(im, T[0], T[1], T[2], T[3], -T[4] * k, -(T[5] - R.lift) * k, T[2] * k, T[3] * k);
      g.restore();
      g.drawImage(im, B[0], B[1], B[2], B[3], -B[4] * k, -(B[5] - R.lift) * k, B[2] * k, B[3] * k);
    }
    function splash(g, x, y, s, big) {
      const k = s / 0.45, w = big ? 1.25 : 1;
      g.save(); g.globalAlpha = 1 - k;
      g.strokeStyle = "#FFFFFF"; g.lineWidth = 3;
      g.beginPath(); g.ellipse(x, y, (16 + k * 46) * w, (4 + k * 9) * w, 0, 0, 7); g.stroke();
      g.globalAlpha = (1 - k) * 0.6; g.beginPath(); g.ellipse(x, y, (8 + k * 26) * w, (2 + k * 5) * w, 0, 0, 7); g.stroke();
      g.globalAlpha = 1 - k; g.fillStyle = "#FFFFFF";
      for (let i = 0; i < 7; i++) {                   // korona kropel
        const ang = -Math.PI / 2 + (i - 3) * 0.38, v = (60 + (i % 3) * 18) * w;
        const dx = Math.cos(ang) * v * k * 0.8, dy = Math.sin(ang) * v * k + 160 * k * k;
        g.beginPath(); g.arc(x + dx, y - 2 + dy, 3.4 - k * 1.8, 0, 7); g.fill();
      }
      g.restore();
    }
    function fishJump(p, t) {
      if (t > p.jumpAt + JUMP + 0.5) p.jumpAt = t + 7 + rnd() * 9;
      const a = t - p.jumpAt;
      if (a < 0 || a > JUMP + 0.5) return;
      const g = c(), wy = FISH_SPOT[1] + 6, x0 = FISH_SPOT[0] - 185, x1 = FISH_SPOT[0] - 30, H = 92;
      const pos = (q) => [x0 + (x1 - x0) * q, wy + 10 - Math.sin(q * Math.PI) * H];
      const q = a / JUMP;
      if (q > 0 && q < 1) {
        for (let i = 1; i <= 4; i++) {                // krople ciągnięte za rybą
          const qq = q - i * 0.05; if (qq <= 0) continue;
          const [dx, dy] = pos(qq);
          g.save(); g.globalAlpha = 0.85 - i * 0.18; g.fillStyle = "#FFFFFF";
          g.beginPath(); g.arc(dx + Math.sin(i * 7) * 4, dy + 6 + i * 3, 3.2 - i * 0.5, 0, 7); g.fill(); g.restore();
        }
        const [x, y] = pos(q), [nx, ny] = pos(Math.min(1, q + 0.02));
        const rot = Math.atan2(ny - y, nx - x), sq = 1 + Math.sin(q * Math.PI) * 0.08;
        /* wynurza się i zanurza: poniżej linii wody ryba jest ucinana */
        g.save(); g.beginPath(); g.rect(x - 80, y - 80, 160, Math.max(0, wy + 2 - (y - 80))); g.clip();
        g.translate(x, y); g.rotate(rot); g.scale(sq, 1 / sq);
        fishShape(g, Math.sin(a * 26) * 0.35);
        g.restore();
      }
      if (a < 0.45) splash(g, x0 + 6, wy, a, false);
      if (a > JUMP - 0.08 && a < JUMP + 0.37) splash(g, x1 - 4, wy, a - (JUMP - 0.08), true);
    }

    function react(type, t) {
      if (!walkers) return;
      for (const p of walkers) {
        if (p.state === "poza") continue;
        if (type === "hura") { p.state = "hura"; p.t0 = t; p.until = t + 1.3; }
        else { p.state = "pa"; p.t0 = t; p.until = t + 3; }
      }
    }

    function draw(t, boki) {
      XL = boki ? Math.min(0, boki.xl) : 0; XR = boki ? Math.max(900, boki.xr) : 900;
      const dt = last < 0 ? 0.016 : clamp(t - last, 0, 0.05);
      last = t;
      if (!walkers) { walkers = Array.from({ length: ILU() }, (_, i) => makeWalker(t, i)); fisher = makeFisher(); pic("dom_ryba"); pic("dom_krzeslo"); }   // wczytaj z góry, przed pierwszym skokiem
      /* zmiana szerokości okna: dochodzą nowi (wchodzą zza krawędzi), a nadmiarowi nie wracają po zejściu z ekranu */
      while (walkers.length < ILU()) { const p = { u: U_PX * (0.96 + rnd() * 0.08), t: 0 }; spawn(p, t); walkers.push(p); }
      if (walkers.length > ILU()) { const i = walkers.findIndex((p) => p.state === "poza"); if (i >= 0) walkers.splice(i, 1); }
      for (const p of walkers) updateWalker(p, t, dt);
      updateFisher(fisher, t);
      drawRod(fisher, t);                               // wędka za plecami wędkarza (siedzi tyłem): rączka schowana, kij nad ramieniem
      drawBack(fisher);                                 // wędkarz za ścieżką: przechodnie idą przed nim
      walkers.filter((p) => p.state !== "poza").sort((a, b) => a.y - b.y).forEach(drawSide);
      postsOver();
      if (boki) postsBoki(boki.kafle);
      fishJump(fisher, t);
    }
    const api = { draw, react, rybaTeraz: (t) => { if (fisher) fisher.jumpAt = t; }, get ludzie() { return walkers; }, get zakres() { return [XL, XR]; } };   // do testów
    root.__keja = api;
    return api;
  }
  root.Keja = Keja;

  /* marynarz przodem złożony z części (dom_ludzie): ręce obracają się płynnie w barkach, tułów ugina się i rozciąga.
     Stopy w (x, y), u = px na jednostkę świata. o: arms (0 = wzdłuż ciała, ~2.6 = w górze), sq (>0 przysiad, <0 rozciągnięcie),
     lift (uniesienie stóp przy skoku), tilt (przechył głowy), mina, hat. Używane tam, gdzie wcześniej przełączano gotowe pozy. */
  root.PostacPrzod = function (g, im, col, x, y, u, o) {
    const D = root.DOM_LUDZIE;
    if (!D || !im) return false;
    const S = D.skala, ce = D.ce, k = u / D.ppu, sq = o.sq || 0;
    const put = (key, px, py, rot) => {
      const f = D.frames[col + "_" + key];
      if (!f) return;
      g.save(); g.translate(px, py); if (rot) g.rotate(rot); g.scale(k, k);
      g.drawImage(im, f[0], f[1], f[2], f[3], -f[4], -f[5], f[2], f[3]);
      g.restore();
    };
    g.save(); g.translate(x, y);
    const fx = D.stopa[0] * S * u, fy = -D.stopa[1] * S * ce * u, lift = o.lift || 0;
    put("but", -fx, fy - lift, 0); put("but", fx, fy - lift, 0);
    g.translate(0, -lift); g.scale(1 + sq * 0.6, 1 - sq);           // przysiad / rozciągnięcie od stóp
    const bx = D.bark[0] * S * u, by = -D.bark[1] * S * ce * u, a = o.arms || 0;
    put("reka", -bx, by, a + (o.wave || 0)); put("reka", bx, by, -a + (o.wave || 0));   // ręce za tułowiem: staw schowany
    put("tulow", 0, 0, 0);
    g.translate(0, -D.glowa_z * S * ce * u); g.rotate(o.tilt || 0);
    put("glowa_" + (o.hat ? "cz_" : "") + (o.mina || "slodkie"), 0, 0, 0);
    g.restore();
    return true;
  };
})(typeof window !== "undefined" ? window : globalThis);
