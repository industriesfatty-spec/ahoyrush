/* ŚWIATY PORTÓW (21.12): każdy z 10 portów kampanii ma własną wodę, światło, atmosferę i wysepkę, zgodnie z nazwą.
   Zasady wydajności (Redmi 13C): barwa wody i nabrzeża malowana raz do gotowego tła (paint), a wszystko, co się rusza,
   to gotowe obrazki kopiowane przez drawImage. Bez shadowBlur, createPattern i gradientów liczonych co klatkę.
   Zasada czytelności: pod łodziami woda jest spokojna i mało nasycona, bo o grze decyduje kolor łodzi.

   base  – z czego startuje tło: "zima" (lód z pingwinami) albo "woda"
   tint  – kolejne nakładki na wodę: [tryb, [góra, dół] nad cumami, [góra, dół] pod łodziami]
   quay  – barwa nabrzeża z cumami (mnożenie), side – kolor boków na komputerze
   cau/wav – mnożnik jasności refleksów i fal; props – wysepki (kolejność = ważność) */
(function (root) {
  "use strict";
  const LIST = {
    zima:     { base: "zima", garland: true, snow: true, props: [], medal: ["#D9F3FF", "#6CC4EE", "igloo"] },
    zatoka:   { base: "woda", props: ["lacha", "skalka"], medal: ["#8FE3FF", "#2BA8EA", "skalka"], gulls: true },
    fiord:    { base: "zima", garland: true, snow: true, props: [], aurora: 0.85, side: ["#4F66BE", "#3258BE"], cau: 0.7, wav: 0.8,
                tint: [["multiply", ["#4C56B4", "#8094E4"], ["#7E90E2", "#6E8CE4"]]], quay: "#CBD3F6", medal: ["#7FF0C8", "#4A5FC9", "igloo"] },
    noc:      { base: "woda", garland: true, props: ["latarnia", "lacha"], stars: true, beam: true, side: ["#143C98", "#2A55B4"], cau: 0.55, wav: 0.6,
                tint: [["multiply", ["#2C4496", "#4865BE"], ["#4A68C0", "#3A55AC"]]], quay: "#A5B2EA", medal: ["#4C6BD6", "#16245E", "latarnia"] },
    rybacy:   { base: "woda", props: ["chatka", "lacha"], fishJump: true, glints: "#FFF6CF", side: ["#58CDBE", "#C6F0DC"],
                tint: [["source-over", ["rgba(255,222,150,0.88)", "rgba(66,222,188,0.86)"], ["rgba(196,250,222,0.86)", "rgba(150,240,212,0.86)"]]], quay: "#FFF3DF", medal: ["#FFE3B0", "#4CCBB8", "chatka"] },
    koral:    { base: "woda", props: ["koral", "palma"], shoal: true, side: ["#2FD9CF", "#B6F2EA"],
                tint: [["color", ["rgba(20,214,196,0.72)", "rgba(20,214,196,0.62)"], ["rgba(20,214,196,0.6)", "rgba(20,214,196,0.6)"]],
                       ["multiply", ["#FFFFFF", "#D8FFF6"], ["#B4F2E8", "#A2ECE2"]]], medal: ["#8BF7E6", "#17B7B4", "koral"] },
    zachod:   { base: "woda", props: ["palma", "skalka"], glints: "#FFF0B0", sun: true, side: ["#FF9F8E", "#FFD9C6"], cau: 0.8,
                tint: [["source-over", ["rgba(255,158,96,0.97)", "rgba(244,112,160,0.95)"], ["rgba(255,212,190,0.86)", "rgba(246,190,206,0.86)"]]],
                quay: "#FFE9DC", medal: ["#FFD27A", "#F0688E", "palma"] },
    kapitan:  { base: "woda", props: ["kotwica", "lacha"], pennants: true, side: ["#1F73D8", "#8FC4F6"], cau: 1,
                tint: [["multiply", ["#5E9BEE", "#78B0F4"], ["#B4D2FA", "#A2C6F8"]]], quay: "#FFF6DC", medal: ["#6FB2FF", "#1D4FB4", "kotwica"] },
    mgla:     { base: "woda", props: ["lampa", "skalka"], fog: true, side: ["#7FB2B8", "#C2DADB"], cau: 0.45, wav: 0.6,
                tint: [["source-over", ["rgba(150,186,194,0.82)", "rgba(112,166,176,0.78)"], ["rgba(196,218,220,0.85)", "rgba(172,203,208,0.85)"]]],
                quay: "#E3ECEC", medal: ["#DDEBEA", "#7CA6AE", "lampa"] },
    zloto:    { base: "woda", props: ["skarb", "palma"], glints: "#FFFFFF", gold: true, side: ["#FFC94A", "#FFE9AE"], cau: 1,
                tint: [["source-over", ["rgba(255,226,96,0.97)", "rgba(255,178,38,0.96)"], ["rgba(255,244,196,0.95)", "rgba(255,226,142,0.95)"]]],
                quay: "#FFF2CF", medal: ["#FFF0A0", "#F5A623", "skarb"] },
  };
  /* porty po kolei, jak PORT_NAMES w logic.js */
  const PORTS = ["zima", "zatoka", "fiord", "noc", "rybacy", "koral", "zachod", "kapitan", "mgla", "zloto"];
  LIST.laguna = LIST.koral;                                          // stara nazwa z ?wyglad=
  /* wysepki: S szerokość, L miejsce lampy (ułamek szerokości od środka i wysokości od góry) */
  const PROP = {
    latarnia: { S: [150, 124, 100], lamp: [0.03, 0.25, 0.9] }, koral: { S: [150, 126] }, chatka: { S: [160, 132] }, kotwica: { S: [118, 100] },
    lampa: { S: [124, 104], lamp: [0.14, 0.31, 0.75] }, skarb: { S: [150, 126] }, palma: { S: [152] }, skalka: { S: [152] }, lacha: { S: [152] },
  };

  function init(env) {
    const { U, now, img, W, H, SE } = env, ctx = env.ctx, rnd = (i, k) => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
    const baked = {};
    /* obrazek malowany raz; dalej tylko kopiowany */
    function bake(key, w, h, draw) {
      if (!baked[key]) { const cv = document.createElement("canvas"); cv.width = w; cv.height = h; draw(cv.getContext("2d"), w, h); baked[key] = cv; }
      return baked[key];
    }
    /* barwa świata na gotowym tle: g w jednostkach gry, x0..x1 szerokość widoku */
    function paint(g, w) {
      const x0 = -1400, ww = W + 2800, zones = [[-400, 1135], [1010, H - 1010 + 400]];
      g.save();
      for (const [mode, top, bot] of w.tint || []) [top, bot].forEach((c, i) => {
        const [y, h] = zones[i], gr = g.createLinearGradient(0, i ? y : 0, 0, i ? H : 735);
        gr.addColorStop(0, c[0]); gr.addColorStop(1, c[1]);
        g.globalCompositeOperation = mode; g.fillStyle = gr; g.fillRect(x0, y, ww, h);
      });
      if (w.quay) { g.globalCompositeOperation = "multiply"; g.fillStyle = w.quay; g.fillRect(x0, 735, ww, 275); }
      g.globalCompositeOperation = "source-over";
      if (w.sun) {                                                   // odbicie zachodzącego słońca: jasna smuga od górnej krawędzi
        const gr = g.createRadialGradient(450, -40, 20, 450, -40, 620);
        gr.addColorStop(0, "rgba(255,244,190,0.95)"); gr.addColorStop(0.35, "rgba(255,214,130,0.5)"); gr.addColorStop(1, "rgba(255,190,120,0)");
        g.save(); g.beginPath(); g.rect(x0, -400, ww, 1135); g.clip(); g.fillStyle = gr; g.fillRect(-200, -400, 1300, 1135); g.restore();
      }
      if (w.stars) {                                                 // księżyc odbity w wodzie
        const gr = g.createRadialGradient(450, 60, 10, 450, 60, 560);
        gr.addColorStop(0, "rgba(190,214,255,0.5)"); gr.addColorStop(1, "rgba(150,180,255,0)");
        g.save(); g.beginPath(); g.rect(x0, -400, ww, 1135); g.clip(); g.fillStyle = gr; g.fillRect(-200, -400, 1300, 1135); g.restore();
      }
      g.restore();
    }
    /* zorza: dwie wstęgi odbite w lodzie, przesuwają się i falują jasnością */
    function aurora(a) {
      const c = ctx(), T = now(), cv = bake("zorza", 640, 256, (g, w, h) => {
        for (let x = 0; x < w; x += 2) {
          const k = Math.sin(x / w * Math.PI), y = h * 0.5 + Math.sin(x / w * 6.283 * 1.5) * 44, len = 90 + 40 * Math.sin(x / 23) + 24 * Math.sin(x / 9);
          const gr = g.createLinearGradient(0, y - len, 0, y + 34);
          gr.addColorStop(0, "rgba(210,70,255,0)"); gr.addColorStop(0.4, "rgba(190,80,235," + 0.4 * k + ")"); gr.addColorStop(0.85, "rgba(60,255,110," + 0.95 * k + ")"); gr.addColorStop(1, "rgba(60,255,110,0)");
          g.fillStyle = gr; g.fillRect(x, y - len, 2.6, len + 34);
        }
      });
      c.save(); c.beginPath(); c.rect(env.x0(), 0, env.x1() - env.x0(), 735); c.clip(); c.globalCompositeOperation = "lighter";
      for (let i = 0; i < 2; i++) {
        const s = i ? 1.7 : 2.0, x = 450 + Math.sin(T * 0.11 + i * 2.4) * 190, y = 190 + i * 250 + Math.sin(T * 0.17 + i) * 24;
        c.globalAlpha = a * (0.62 + 0.2 * Math.sin(T * 0.6 + i * 1.9));
        c.save(); c.translate(x, y); c.rotate(i ? -0.1 : 0.14); c.scale(i ? -1 : 1, 1); c.drawImage(cv, -320 * s, -128 * s, 640 * s, 256 * s); c.restore();
      }
      c.restore();
    }
    /* gwiazdy odbite w wodzie: zapalają się i gasną */
    function stars() {
      const c = ctx(), T = now(), x0 = env.x0(), span = env.x1() - x0;
      for (let i = 0; i < 34; i++) {
        const k = Math.sin(T * (0.7 + rnd(i, 3)) + i * 2.1); if (k <= 0.05) continue;
        c.globalAlpha = k * 0.85; const top = i < 20;
        U.dotS(x0 + rnd(i, 1) * span, top ? 20 + rnd(i, 2) * 690 : 1040 + rnd(i, 2) * 880, 1.6 + rnd(i, 4) * 1.6, "#EAF2FF");
      }
      c.globalAlpha = 1;
    }
    /* błyski słońca na wodzie: krótkie kreski, gęściej pośrodku */
    function glints(col, n) {
      const c = ctx(), T = now(), x0 = env.x0(), span = env.x1() - x0;
      for (let i = 0; i < n; i++) {
        const k = Math.sin(T * (1.3 + rnd(i, 3) * 1.4) + i * 1.7); if (k <= 0.1) continue;
        const u = rnd(i, 1), xx = x0 + (0.5 + (u - 0.5) * (0.45 + 0.55 * rnd(i, 5))) * span, y = i % 3 ? 20 + rnd(i, 2) * 690 : 1040 + rnd(i, 2) * 860;
        c.globalAlpha = k * (i % 3 ? 0.85 : 0.6);
        U.put("blysk|" + col, 46, 10, (g) => { g.fillStyle = col; g.beginPath(); g.moveTo(-22, 0); g.quadraticCurveTo(0, -5, 22, 0); g.quadraticCurveTo(0, 5, -22, 0); g.fill(); }, xx, y, 0.5 + k * 0.7);
      }
      c.globalAlpha = 1;
    }
    /* ławica: cienie rybek płyną pod powierzchnią łukiem, jedna za drugą; ogony pracują */
    function shoal() {
      const c = ctx(), T = now();
      const path = (t, j) => [450 + Math.sin(t * 0.21 + j * 2.6) * 520, (j ? 1480 : 380) + Math.sin(t * 0.37 + j) * (j ? 330 : 230)];
      for (let j = 0; j < 2; j++) for (let i = 0; i < 7; i++) {
        const t = T - i * 0.42 - (i % 2) * 0.12, [x, y] = path(t, j), [x2, y2] = path(t + 0.05, j), off = ((i % 3) - 1) * 26;
        if (j === 0 && y > 712) continue;
        c.save(); c.translate(x + off, y + off * 0.7); c.rotate(Math.atan2(y2 - y, x2 - x)); c.globalAlpha = 0.3;
        U.put("ryba-cien", 44, 22, (g) => { g.fillStyle = "#0A5C7A"; g.beginPath(); g.ellipse(4, 0, 15, 7, 0, 0, 7); g.fill(); }, 0, 0);
        c.translate(-9, 0); c.rotate(Math.sin(T * 9 + i) * 0.4);
        U.put("ryba-ogon", 24, 22, (g) => { g.fillStyle = "#0A5C7A"; g.beginPath(); g.moveTo(2, 0); g.lineTo(-10, -8); g.lineTo(-6, 0); g.lineTo(-10, 8); g.closePath(); g.fill(); }, 0, 0);
        c.restore();
      }
      c.globalAlpha = 1;
    }
    /* ryba wyskakuje łukiem obok chatki rybaka (ten sam sprite 3D co na ekranie głównym) */
    function fishJump(d) {
      const R = root.DOM_RYBA, im = img("ryba"); if (!R || !im || !im.naturalWidth) return;
      const c = ctx(), T = (now() + d.x * 0.01) % 5.2, dur = 0.95, side = d.x < 450 ? 1 : -1, x0 = d.x + side * 92, x1 = d.x + side * 178, y0 = d.y - 4;
      const splash = (x, k) => { if (k < 0 || k > 1) return; c.strokeStyle = "#FFFFFF"; c.globalAlpha = (1 - k) * 0.8; c.lineWidth = 3; c.beginPath(); c.ellipse(x, y0, 10 + k * 26, (10 + k * 26) * 0.42, 0, 0, 7); c.stroke(); c.globalAlpha = 1; };
      splash(x0, T / 0.6); splash(x1, (T - dur) / 0.7);
      if (T > dur) return;
      const k = T / dur, x = x0 + (x1 - x0) * k, y = y0 - Math.sin(k * Math.PI) * 92, a = Math.atan2(-Math.cos(k * Math.PI) * 92 * Math.PI, (x1 - x0)), f = R.frames.cialo, o = R.frames.ogon, s = 0.2;
      c.save(); c.translate(x, y); c.rotate(side > 0 ? a : a - Math.PI); c.scale(side * s, s);
      env.fish(c, im, f, o, Math.sin(now() * 26) * 0.35); c.restore();
    }
    /* mgła: miękkie pasma suną nad wodą; nad łodziami tylko delikatnie, żeby kolory były czytelne */
    function fog(y0, y1, n, al, sp) {
      const c = ctx(), T = now(), cv = bake("mgla", 512, 200, (g, w, h) => {
        for (let i = 0; i < 26; i++) {
          const x = 90 + rnd(i, 1) * (w - 180), y = h * 0.5 + (rnd(i, 2) - 0.5) * 60, r = 40 + rnd(i, 3) * 48, gr = g.createRadialGradient(x, y, 0, x, y, r);
          gr.addColorStop(0, "rgba(255,255,255,0.3)"); gr.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
        }
      });
      const x0 = env.x0() - 760, span = env.x1() - env.x0() + 1520;
      for (let i = 0; i < n; i++) {
        const dir = i % 2 ? 1 : -1, x = x0 + ((((rnd(i, 7) * span + dir * T * (sp + rnd(i, 8) * sp)) % span) + span) % span), y = y0 + (y1 - y0) * (i + 0.5) / n;
        c.globalAlpha = al * (0.8 + 0.2 * Math.sin(T * 0.4 + i)); c.drawImage(cv, x - 380, y - 120, 760, 240);
      }
      c.globalAlpha = 1;
    }
    /* snop latarni morskiej: dwa stożki światła obracają się wokół lampy, spłaszczone jak cała plansza */
    function beam(x, y, moc) {
      const c = ctx(), cv = bake("snop", 512, 160, (g, w, h) => {
        const img_ = g.createImageData(w, h);
        for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
          const t = xx / w, half = 5 + t * (h / 2 - 6), d = Math.abs(yy - h / 2) / half; if (d >= 1) continue;
          const v = Math.pow(1 - d, 1.4) * Math.pow(1 - t, 1.25) * Math.min(1, t * 14), o = (yy * w + xx) * 4;
          img_.data[o] = 255; img_.data[o + 1] = 226; img_.data[o + 2] = 120; img_.data[o + 3] = v * 235;
        }
        g.putImageData(img_, 0, 0);
      });
      c.save(); c.globalCompositeOperation = "lighter"; c.translate(x, y); c.scale(1, SE);
      const a = now() * 0.55;
      const m = moc === undefined ? 1 : moc; c.globalAlpha = 0.55 * m; c.rotate(a); c.drawImage(cv, 0, -170, 1050, 340); c.rotate(Math.PI); c.globalAlpha = 0.35 * m; c.drawImage(cv, 0, -170, 1050, 340);
      c.restore();
    }
    function lampOf(d) { const p = PROP[d.kind], im = img(d.kind); if (!p || !p.lamp || !im || !im.naturalWidth) return null; const h = d.S * im.naturalHeight / im.naturalWidth; return [d.x + p.lamp[0] * d.S * (d.flip ? -1 : 1), d.y + 6 - h * (1 - p.lamp[1]), p.lamp[2]]; }
    /* chorągiewki nad cumami w porcie kapitanów */
    function pennants(posts, bx, bw, bk) {
      const c = ctx(), T = now(), COL = ["#FF3B4E", "#FFFFFF", "#FFC21A", "#2F7BFF"], y0 = 756;
      U.layer("sznur-choragwi" + bk, bx, 740, bw, 50, (g) => { g.strokeStyle = "#1C2766"; g.lineWidth = 3; for (let i = 0; i < posts.length - 1; i++) { const a = posts[i], b = posts[i + 1]; g.beginPath(); g.moveTo(a, y0); g.quadraticCurveTo((a + b) / 2, y0 + 18, b, y0); g.stroke(); } });
      let n = 0;
      for (let i = 0; i < posts.length - 1; i++) for (let k = 1; k <= 3; k++, n++) {
        const t = k / 4, x = posts[i] + (posts[i + 1] - posts[i]) * t, y = y0 + 36 * t * (1 - t), col = COL[n % 4];
        c.save(); c.translate(x, y); c.transform(1, 0, Math.sin(T * 3 + n * 0.8) * 0.22, 1, 0, 0);
        U.put("choragiewka|" + col, 26, 52, (g) => { g.fillStyle = "#1C2766"; g.beginPath(); g.moveTo(-11, 0); g.lineTo(11, 0); g.lineTo(0, 24); g.closePath(); g.fill(); g.fillStyle = col; g.beginPath(); g.moveTo(-7.5, 2); g.lineTo(7.5, 2); g.lineTo(0, 18.5); g.closePath(); g.fill(); }, 0, 0);
        c.restore();
      }
    }
    return {
      paint, pennants, snop: beam,
      /* pod pomostami */
      under(w, kom) {                                  // kom: komputer ma zorzę i mgłę już w tle, więc ruch tylko delikatny
        if (w.aurora) aurora(w.aurora * (kom ? 0.4 : 1));
        if (w.stars) stars();
        if (w.shoal) shoal();
        if (w.glints) glints(w.glints, w.gold ? 60 : 44);
        if (w.fog) fog(110, 700, 8, kom ? 0.45 : 1, 14);
      },
      /* nad łodziami i tłumem, pod paskiem gry */
      over(w, decor) {
        const c = ctx();
        for (const d of decor) {
          if (d.kind === "chatka" && w.fishJump) fishJump(d);
          const L = lampOf(d); if (!L) continue;
          if (w.beam && d.kind === "latarnia") beam(L[0], L[1]);
          c.save(); c.globalCompositeOperation = "lighter"; c.globalAlpha = L[2] * (0.72 + 0.1 * Math.sin(now() * 2.3) + 0.05 * Math.sin(now() * 7.1));
          U.glowS(L[0], L[1], 64, "rgba(255,196,90,0.9)", "rgba(255,150,40,0)"); c.restore();
        }
        if (w.gold) for (const d of decor) if (d.kind === "skarb") U.sparkles(d.x, d.y - 80, 66, 52, 8, "#FFFFFF");
        if (w.fog) fog(1080, 1850, 4, 0.2, 18);
      },
    };
  }
  /* medalion świata na mapie rejsu: kółko w barwach portu z jego wysepką */
  function medal(g, U, w, im, x, y, r, grey) {
    const m = w.medal;
    g.save(); g.beginPath(); g.arc(x, y, r, 0, 7); g.clip();
    g.fillStyle = U.vgrad(y - r, y + r, m[0], m[1]); g.fillRect(x - r, y - r, 2 * r, 2 * r);
    g.fillStyle = "rgba(255,255,255,0.35)"; g.beginPath(); g.ellipse(x, y + r * 0.62, r * 0.8, r * 0.2, 0, 0, 7); g.fill();
    if (im && im.naturalWidth) { const k = Math.min(1.5 * r / im.naturalWidth, 1.55 * r / im.naturalHeight), ww = im.naturalWidth * k, hh = im.naturalHeight * k; g.drawImage(im, x - ww / 2, y + r * 0.72 - hh, ww, hh); }
    if (grey) { g.fillStyle = "rgba(226,233,246,0.45)"; g.fillRect(x - r, y - r, 2 * r, 2 * r); }
    g.restore();
  }
  root.Swiaty = { LIST, PORTS, PROP, init, medal, get: (k) => LIST[k] || LIST.zatoka };
})(window);
