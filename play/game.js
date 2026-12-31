/* Widok Przystani: rysowanie, ruch, dotyk, dźwięk. Zasady są w logic.js. */
(function () {
  "use strict";
  const G = window.Gra, A = window.ATLAS, L = window.LUDZIE, P = window.PORT;
  /* języki: tr("…") tłumaczy stały napis, F.nazwa(…) napis z liczbą (i18n.js) */
  const tr = window.I18N.t, F = window.I18N.f;
  const W = P.w, H = P.h, PPU = P.ppu, SE = Math.sin((P.elev * Math.PI) / 180);
  const canvas = document.getElementById("gra");
  const ctx = canvas.getContext("2d");
  /* ---------- wydajność obrazków (20.12) ----------
     Przy wygładzaniu „high” karta graficzna Androida (Skia) rysuje każdy zmniejszany obrazek osobno i filtrem dwusześciennym,
     bez łączenia w paczki: na Redmi 13C ~300 obrazków na klatkę = 30–35 FPS na poziomach. Przy „low” idą paczkami (60 FPS),
     ale duże zmniejszenie (więcej niż 2×) daje poszarpane brzegi. Dlatego płótno działa na „low”, a obrazek zmniejszany
     bardziej niż 2× bierzemy z gotowej kopii o połowę / ćwierć mniejszej, policzonej raz w wysokiej jakości (jak mipmapy).
     Atlas pieczątek (ui.js) rośnie, więc jego kopie odświeżamy po dodaniu pieczątek (nie częściej niż co 0,3 s; w międzyczasie
     nowa pieczątka rysuje się po staremu). Inne płótna mogą się zmieniać w trakcie gry, więc przy dużym zmniejszeniu
     rysujemy je po staremu na „high” (wynik jak wcześniej). */
  const MIP = new Map(), rawDraw = ctx.drawImage;
  const mipStat = { hit: 0, high: 0 };
  let tick = performance.now();      // czas klatki; osobny odczyt zegara przy każdym obrazku kosztował
  /* ---------- położenie rysowania liczone u nas (24.12) ----------
     ctx.getTransform() tworzy w przeglądarce nowy obiekt przy każdym obrazku: ok. 165 na klatkę, 10 tys. na sekundę. Przeglądarka
     sprzątała po nich całą pamięć co ok. 3 s i stawała na 12–28 ms (Redmi), co było widać jako mikrościnki. Liczymy to samo sami.
     Zmiana rozmiaru płótna kasuje ustawienia, więc resize() woła tmReset(). „?macierz” porównuje z przeglądarką (do testów). */
  let ta = 1, tb = 0, tc = 0, td = 1, te = 0, tf = 0, tn = 0;
  const TS = [], fin = (v) => v - v === 0;
  const tmReset = () => { ta = 1; tb = 0; tc = 0; td = 1; te = 0; tf = 0; tn = 0; };
  {
    const R = {};
    for (const k of ["save", "restore", "translate", "scale", "rotate", "transform", "setTransform", "resetTransform", "getTransform"]) R[k] = ctx[k];
    ctx.save = () => { TS[tn] = ta; TS[tn + 1] = tb; TS[tn + 2] = tc; TS[tn + 3] = td; TS[tn + 4] = te; TS[tn + 5] = tf; tn += 6; R.save.call(ctx); };
    ctx.restore = () => { if (tn) { tn -= 6; ta = TS[tn]; tb = TS[tn + 1]; tc = TS[tn + 2]; td = TS[tn + 3]; te = TS[tn + 4]; tf = TS[tn + 5]; } R.restore.call(ctx); };
    ctx.translate = (x, y) => { if (fin(x) && fin(y)) { te += ta * x + tc * y; tf += tb * x + td * y; } R.translate.call(ctx, x, y); };
    ctx.scale = (x, y) => { if (fin(x) && fin(y)) { ta *= x; tb *= x; tc *= y; td *= y; } R.scale.call(ctx, x, y); };
    const mul = (a, b, c, d, e, f) => {
      const A = ta * a + tc * b, B = tb * a + td * b, C = ta * c + tc * d, D = tb * c + td * d;
      te += ta * e + tc * f; tf += tb * e + td * f; ta = A; tb = B; tc = C; td = D;
    };
    ctx.rotate = (r) => { if (fin(r)) { const c = Math.cos(r), s = Math.sin(r); mul(c, s, -s, c, 0, 0); } R.rotate.call(ctx, r); };
    ctx.transform = (a, b, c, d, e, f) => { if (fin(a + b + c + d + e + f)) mul(a, b, c, d, e, f); R.transform.call(ctx, a, b, c, d, e, f); };
    ctx.setTransform = (a, b, c, d, e, f) => {
      if (a && typeof a === "object") ({ a, b, c, d, e, f } = a);
      if (fin(a + b + c + d + e + f)) { ta = a; tb = b; tc = c; td = d; te = e; tf = f; }
      R.setTransform.call(ctx, a, b, c, d, e, f);
    };
    ctx.resetTransform = () => { ta = 1; tb = 0; tc = 0; td = 1; te = 0; tf = 0; R.resetTransform.call(ctx); };
    ctx.getTransform = () => ({ a: ta, b: tb, c: tc, d: td, e: te, f: tf });
    if (/[?&]macierz/.test(location.search)) {
      const M = window.__macierz = { n: 0, zle: 0, max: 0, gdzie: {} };
      ctx.__spr = () => {
        const m = R.getTransform.call(ctx), r = Math.max(Math.abs(m.a - ta), Math.abs(m.b - tb), Math.abs(m.c - tc), Math.abs(m.d - td), Math.abs(m.e - te) / 100, Math.abs(m.f - tf) / 100);
        M.n++; if (r > M.max) M.max = r;
        if (!(r < 1e-3)) { M.zle++; const k = new Error().stack.split("\n").slice(3, 6).join(" < ").replace(/http\S*\//g, ""); M.gdzie[k] = (M.gdzie[k] || 0) + 1; }
      };
    }
  }
  function mipOf(img, L) {
    const UA = window.UI && window.UI.ATLAS, isAtlas = UA && img === UA.cv;
    let m = MIP.get(img);
    if (m && isAtlas && m.ver !== UA.ver) {
      if (performance.now() - m.at < 300) return null;
      m = null;
    }
    if (!m) { m = { ver: isAtlas ? UA.ver : 0, at: performance.now(), lv: [img] }; MIP.set(img, m); }
    m.used = tick;
    for (let i = m.lv.length; i <= L; i++) {
      const p = m.lv[i - 1], pw = p.naturalWidth || p.width, ph = p.naturalHeight || p.height;
      if (pw < 4 || ph < 4) return m.lv[i - 1] === img ? null : m.lv[i - 1];
      /* kopie plików i gotowych obrazków jako „kartki” (ui.js), bez zajmowania płótna; źródło na płótnie zostaje przy płótnie (odczyt z karty graficznej staje grę) */
      const flat = window.UI && window.UI.paper && (img instanceof HTMLImageElement || img instanceof ImageBitmap), kw = Math.ceil(pw / 2), kh = Math.ceil(ph / 2);
      let c, g;
      if (flat) [c, g] = window.UI.paper(kw, kh); else { c = document.createElement("canvas"); c.width = kw; c.height = kh; g = c.getContext("2d"); }
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
      g.drawImage(p, 0, 0, c.width, c.height);
      m.lv.push(flat ? window.UI.seal(c) : c);
    }
    return m.lv[L];
  }
  /* sprzątanie kopii (24.12): max = ile ms kopia może leżeć nieużywana. Na Androidzie zostają (malowanie od nowa szarpałoby
     Redmi przy powrocie do portu), wylatują tylko kopie obrazków, których już nie ma; iPhone odtwarza je w chwilę. */
  function mipTidy(max) {
    const t = performance.now();
    for (const [img, m] of MIP) {
      if ((img.naturalWidth || img.width) && t - m.used < max) continue;
      MIP.delete(img);
      for (let i = 1; i < m.lv.length; i++) window.UI.drop(m.lv[i]);
    }
  }
  /* rozgrzewka (21.12, Redmi: pierwsze wejście do kajuty stało 1,4 s, z czego ~0,4 s to dekodowanie dużych obrazków w wątku gry).
     decode() dekoduje w tle, zanim obrazek będzie potrzebny. createImageBitmap z pomniejszeniem odrzucony: na WebView robi to w wątku gry. */
  function warmImage(img) {
    if (!img || !img.complete || !img.naturalWidth || img.__warm || !img.decode) return;
    img.__warm = true;
    img.decode().catch(() => {});
  }
  ctx.drawImage = function (img, a, b, c_, d, e, f, g, h) {
    const n = arguments.length;
    const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    let sx = 0, sy = 0, sw = iw, sh = ih, dx = a, dy = b, dw = iw, dh = ih;
    if (n >= 9) { sx = a; sy = b; sw = c_; sh = d; dx = e; dy = f; dw = g; dh = h; }
    else if (n >= 5) { dw = c_; dh = d; }
    if (ctx.__spr) ctx.__spr();
    const k = Math.min(Math.sqrt(ta * ta + tb * tb) * Math.abs(dw / sw), Math.sqrt(tc * tc + td * td) * Math.abs(dh / sh));
    if (!(k < 0.5) || this.imageSmoothingEnabled === false) {
      if (n >= 9) rawDraw.call(this, img, sx, sy, sw, sh, dx, dy, dw, dh); else if (n >= 5) rawDraw.call(this, img, dx, dy, dw, dh); else rawDraw.call(this, img, dx, dy);
      return;
    }
    /* „still” = obrazek, który się już nie zmieni (pliki, gotowe warstwy z flagą __still) albo atlas pieczątek (pilnowany wersją) */
    const still = img instanceof HTMLImageElement ? img.complete && iw > 0 : img instanceof ImageBitmap || img.__still === true || (window.UI && window.UI.ATLAS && img === window.UI.ATLAS.cv);
    const L = Math.min(5, Math.floor(-Math.log2(k)));
    const m = still ? mipOf(img, L) : null;
    if (!m) {
      mipStat.high++;
      const q = this.imageSmoothingQuality; this.imageSmoothingQuality = "high";
      rawDraw.apply(this, arguments);
      this.imageSmoothingQuality = q;
      return;
    }
    mipStat.hit++;
    const fx = m.width / iw, fy = m.height / ih;
    rawDraw.call(this, m, sx * fx, sy * fy, sw * fx, sh * fy, dx, dy, dw, dh);
  };
  const atlas = new Image(), people = new Image(), bg = new Image();
  /* garaż (19.12): budka z drewna, render z Blendera (art3d/garaz.py) */
  const GZ = window.GARAZ, garImg = new Image();
  if (GZ) garImg.src = "assets/garaz.webp";
  /* lód i łańcuch na łodziach (19.12): nakładki z Blendera (art3d/przeszkody.py) w tej samej skali co łodzie */
  const PZ = window.PRZESZKODY, pzImg = new Image();
  if (PZ) pzImg.src = "assets/przeszkody.webp";
  const CHAIN_COL = ["#FFC21A", "#B07CFF", "#3FD0C0"];
  /* pora roku: od 1 grudnia do 6 stycznia port jest zimowy i świąteczny (śnieg, choinka, lampki); ?sezon=lato|swieta do testów */
  const SEASON = (() => {
    const m = /sezon=(\w+)/.exec(location.search + location.hash);
    if (m) return m[1];
    const d = new Date();
    return d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= 6) ? "swieta" : "lato";
  })();
  /* WYGLĄD PORTU (20.12): plansza zależy od portu, nie od kalendarza. „zima” = lód z igloo i pingwinami,
     „zatoka” = letnia woda ze skałkami i mewami, „laguna” = turkusowa woda z wysepkami z palmami.
     Kalendarz (SEASON) zostaje dla świąt: czapki marynarzy, boje-choinki, ekran główny. ?wyglad=… do testów. */
  /* 21.12: 10 portów = 10 światów (swiaty.js): woda, światło, atmosfera i wysepka pasują do nazwy portu */
  const SW = window.Swiaty, PORT_LOOK = SW.PORTS;
  const LOOK_URL = (/wyglad=(\w+)/.exec(location.search + location.hash) || [])[1];
  let LOOK = SEASON === "swieta" ? "zima" : "zatoka";
  function lookFor(n, ch) {
    if (LOOK_URL) return LOOK_URL;
    if (DEMO) return demoPoz(n).look;
    if (TIDE) return "rybacy";
    if (ch || KOLO) return SEASON === "swieta" ? "zima" : "zatoka";
    return PORT_LOOK[G.portOf(n).i % PORT_LOOK.length];
  }
  const WORLD = () => SW.get(LOOK);
  const ICE = () => WORLD().base === "zima";
  /* ozdoby (3D jak łodzie), ładowane w tle: gra nie czeka na nie */
  const DEK = {};
  for (const n of ["boja", "igloo", "pingwin1", "pingwin2", "lyzwiarz", "skalka", "bojam", "palma", "lacha", "latarnia", "koral", "chatka", "kotwica", "lampa", "skarb"]) { DEK[n] = new Image(); DEK[n].src = "assets/dek_" + (n === "pingwin1" && SEASON !== "swieta" ? "pingwin2" : n) + ".webp"; }
  let decor = [];
  const T = window.Tlum;
  const U = window.UI(() => ctx, () => now), I = U.I;
  T.init({ SE, ROW: G.ROW });
  const BOARD_S = (G.SCALE * PPU) / A.ppu;
  const SAILOR_S = (PPU / L.ppu) * 1.55;
  const LANE_BOTTOM = 1775, LANE_L = 8, LANE_R = 892;
  let BERTH_Y = 876, LANE_TOP = 1013;                       // na komputerze cumy to zatoczki w murze, więc łodzie stoją niżej (resize)
  const BTN = {
    restart: { x: 62, y: 62, r: 44 }, sound: { x: 838, y: 62, r: 44 },
    tow: { x: 290, y: 1840, r: 62 }, berth: { x: 610, y: 1840, r: 62 }, hint: { x: 450, y: 1840, r: 62 },
  };
  /* bezpieczny obszar u góry (20.12, iPhone: wyspa i zaokrąglone rogi zasłaniały „POZIOM” i przyciski): CSS env() mierzony
     niewidocznym paskiem, przeliczony na jednostki gry; ?safe=59 udaje iPhone'a w przeglądarce */
  const safeProbe = document.createElement("div");
  safeProbe.style.cssText = "position:fixed;left:0;top:0;width:1px;height:env(safe-area-inset-top,0px);visibility:hidden;pointer-events:none";
  document.documentElement.appendChild(safeProbe);
  let hudY = 0, safeCss = 0, safeSrc = "";
  /* zapas, gdy WebView poda 0 (20.12: na iPhonie 15 Pro w 1.0.3 pasek dalej wchodził pod wyspę): wysokość górnego wycięcia
     znanych iPhone'ów po rozmiarze ekranu w punktach (pionowo); 0 = bez wycięcia */
  const IOS_TOP = { "375x812": 50, "390x844": 47, "428x926": 47, "393x852": 59, "430x932": 59, "402x874": 62, "440x956": 62, "414x896": 48, "360x780": 50 };
  const IS_IOS = /iPhone|iPod/.test(navigator.userAgent) || (window.Capacitor && window.Capacitor.getPlatform && window.Capacitor.getPlatform() === "ios" && !/iPad/.test(navigator.userAgent) && Math.min(screen.width, screen.height) < 500);
  function measureSafe() {
    const m = /[?&]safe=(\d+)/.exec(location.search);
    let css = m ? +m[1] : safeProbe.getBoundingClientRect().height;
    safeSrc = m ? "url" : "env";
    if (!m && css < 1 && IS_IOS && !window.AHOY_WEB) {      // w przeglądarce wycięcie zasłania już jej pasek
      const w = Math.min(screen.width, screen.height), h = Math.max(screen.width, screen.height), t = IOS_TOP[w + "x" + h];
      if (t && window.innerHeight > window.innerWidth) { css = t; safeSrc = "tab"; }
    }
    safeCss = Math.round(css);
    const k = canvas.width / Math.max(1, window.innerWidth);
    const g = Math.max(0, css * k - offY) / scale;            // ile jednostek gry od góry zasłania pasek/wyspa
    /* wyspa (duże g): naklejka 20 jednostek pod linią, bo ten obszar ma własny zapas; zwykły pasek statusu (iPad, iPhone SE):
       przyciski zaczynają się tuż pod nim */
    hudY = pcView() ? 0 : Math.max(0, Math.round(g - (g > 80 ? 42 : 14)));
  }
  /* iOS podaje margines dopiero po chwili, a zmiana nie zawsze wywołuje resize: sprawdzamy co pół sekundy */
  setInterval(() => { if (!(scale > 0)) return; const was = hudY; measureSafe(); if (hudY !== was) placeButtons(); }, 500);
  function placeButtons() {
    measureSafe();
    BTN.restart.y = BTN.sound.y = 62 + hudY;
    BTN.restart.x = spreadX(hudY ? 70 : 62); BTN.sound.x = spreadX(hudY ? 830 : 838);
    BTN.tow.x = spreadX(hintOn() ? 240 : 290); BTN.berth.x = spreadX(hintOn() ? 660 : 610); BTN.hint.x = spreadX(450);
    BTN.tow.y = BTN.berth.y = BTN.hint.y = 1840;                // okno zwężone w trakcie gry: wracają na dół, a nie zostają na planszy
    if (pcView()) {
      const bx = viewX1() - 215; BTN.tow.x = BTN.hint.x = BTN.berth.x = bx; BTN.tow.y = PC.y0 + 385; BTN.berth.y = PC.y0 + 725; BTN.hint.y = PC.y0 + 1065;
      BTN.restart.x = bx - 72; BTN.sound.x = bx + 72; BTN.restart.y = BTN.sound.y = PC.y0 + 112;
    }
  }

  const sx = (x) => W / 2 + x * PPU;
  const sy = (y) => H / 2 - y * SE * PPU;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const wrap180 = (a) => ((((a + 180) % 360) + 360) % 360) - 180;
  const back = (t) => 1 + 2.7 * Math.pow(t - 1, 3) + 1.7 * Math.pow(t - 1, 2);

  let level = 1, state, views, particles, hoppers, texts, towMode = false, spec = null, usedBoost = false, won = false, lost = false, guardAt = -9, restartAt = -9, challenge = false, chKey = null, maxCum = 0, czas = 0, medalAt = -9, tries = 0, triedKey = "";
  let intro = null, tagT = -9, exits = {}, nextBoard = 0, combo = 0, comboAt = 0, soundOn = true;
  let now = 0, last = 0, fullSince = 0, scale = 1, offX = 0, offY = 0, started = false;
  /* iPad w pionie (ok. 0,62–0,85) dostaje pełną szerokość: plansza zostaje w tej samej skali pionowej,
     a cumy, łodzie i pomosty rozsuwają się na boki bez rozciągania sprite'ów. Telefon i pulpit bez zmian. */
  /* komputer (30.12): szerokie okno ma własny widok, jedna plansza na całe okno; tylko w wersji przeglądarkowej (?waski wyłącza) */
  const SZEROKO = !!window.AHOY_WEB && !/[?&]waski\b/.test(location.search), SPREAD_MAX = 1500, SPREAD_PC = 1220;
  if (SZEROKO && (window.AHOY_URZADZENIE ? window.AHOY_URZADZENIE === "desktop" : window.matchMedia && window.matchMedia("(pointer: fine)").matches)) window.AHOY_MYSZ = true;      // „Kliknij” zamiast „Stuknij”
  const tabletView = () => {
    const a = canvas.width / Math.max(1, canvas.height);
    return a > 0.62 && (a <= 0.85 || SZEROKO);
  };
  /* próba wyglądu na komputer: kamera bliżej (widać y0..y0+h planszy), własne tło, panele po bokach */
  const PC = { y0: 135, h: 1680, seg: [[0, 0.360, 135, 730], [0.360, 0.565, 730, 960], [0.565, 0.636, 960, 1014], [0.636, 1, 1014, 1815]] };
  /* każdy port ma na komputerze własne tło (ta sama linia brzegu i nabrzeża); następny świat dociąga się w tle */
  const pcTla = {};
  let pcImg = null, pcJuz = "";
  function pcTlo(look) {
    if (!SZEROKO) return null;
    const n = SW.LIST[look] ? (look === "laguna" ? "koral" : look) : "zatoka";
    let im = pcTla[n];
    if (!im) {
      im = pcTla[n] = new Image();
      im.onload = () => { if (pcImg === im) { pcOdswiez(); if (started) buildBase(); } };
      im.src = "assets/pc_" + n + ".webp";
    }
    return im;
  }
  function pcOdswiez() { baseKey = ""; for (const k in tileCache) delete tileCache[k]; }
  function pcSwiat() {
    if (!SZEROKO) return;
    if (pcJuz !== LOOK) { pcJuz = LOOK; pcImg = pcTlo(LOOK); pcOdswiez(); }
    const nast = lookFor(level + 1); if (nast !== LOOK) pcTlo(nast);
  }
  /* zarys wody na tle (ułamki obrazka): efekty świata nie wychodzą na plażę ani na domy */
  const PC_WODA = [[[0.205, 0], [0.195, 0.09], [0.193, 0.15], [0.215, 0.22], [0.245, 0.3], [0.262, 0.36], [0.765, 0.36], [0.745, 0.28], [0.735, 0.2], [0.735, 0.13], [0.745, 0.06], [0.735, 0]],
                   [[0.25, 0.64], [0.225, 0.73], [0.2, 0.81], [0.155, 0.9], [0.135, 1], [0.912, 1], [0.9, 0.92], [0.862, 0.81], [0.832, 0.72], [0.822, 0.64]]];
  function pcWoda(fn) {
    if (!pcView()) { fn(); return; }
    const x0 = viewX0(), w = viewX1() - x0, Y = (v) => { const q = PC.seg.find((e) => v <= e[1]) || PC.seg[3]; return q[2] + (v - q[0]) / (q[1] - q[0]) * (q[3] - q[2]); };
    ctx.save(); ctx.beginPath();
    for (const p of PC_WODA) { p.forEach(([a, b], i) => (i ? ctx.lineTo(x0 + a * w, Y(b)) : ctx.moveTo(x0 + a * w, Y(b)))); ctx.closePath(); }
    ctx.clip(); fn(); ctx.restore();
  }
  function paintPc(g) {
    if (!pcImg || !pcImg.naturalWidth) return;
    const iw = pcImg.naturalWidth, ih = pcImg.naturalHeight, x0 = viewX0(), w = viewX1() - x0;
    const seg = PC.seg;
    g.setTransform(scale, 0, 0, scale, offX, offY);
    for (const [a, b, ya, yb] of seg) g.drawImage(pcImg, 0, a * ih, iw, (b - a) * ih, x0, ya - 0.5, w, yb - ya + 1);
  }
  /* komputer: lampa latarni żyje: poświata, a w nocy, na fiordzie i we mgle obraca się snop światła */
  function pcLatarnia() {
    const moc = { noc: 0.75, fiord: 0.45, mgla: 0.5 }[LOOK]; if (!moc) return;
    const x = viewX0() + 0.071 * (viewX1() - viewX0()), y = PC.seg[0][2] + 0.17 / 0.36 * (PC.seg[0][3] - PC.seg[0][2]);
    ctx.save(); ctx.globalAlpha = moc; Sw.snop(x, y, moc); ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = moc * (0.8 + 0.1 * Math.sin(now * 2.3));
    U.glowS(x, y, 90, "rgba(255,206,110,0.9)", "rgba(255,150,40,0)"); ctx.restore();
  }
  function pcPanel(x, y, w, h, r) {
    ctx.save();
    ctx.fillStyle = "rgba(16,28,84,0.28)"; U.rr(x + 2, y + 20, w - 4, h, r); ctx.fill();
    ctx.fillStyle = U.P.ink; U.rr(x - 8, y - 8, w + 16, h + 20, r + 8); ctx.fill();
    ctx.fillStyle = "#1FA3EE"; U.rr(x, y, w, h + 4, r); ctx.fill();
    ctx.fillStyle = U.vgrad(y, y + h, "#F4FBFF", "#CDEBFF"); U.rr(x + 8, y + 8, w - 16, h - 16, r - 8); ctx.fill();
    ctx.restore();
  }
  const pcMid = () => pcView() ? viewX0() + 250 : spreadX(450);
  const pcBig = (b, k) => { if (!pcView()) return; if (k) { ctx.save(); ctx.translate(b.x, b.y); k *= 1 + 0.06 * (b.hov || 0); ctx.scale(k, k); ctx.translate(-b.x, -b.y); } else ctx.restore(); };
  /* komputer: pasek z podpowiedzią większy i na dole okna, a nie na ujściach zatoczek */
  const pcPas = (on, y) => {
    if (!pcView()) return;
    if (!on) { ctx.restore(); return; }
    const lewo = berthX(state.berths.length - 1) + 80, prawo = BTN.tow.x - 185, k = Math.min(1.2, (prawo - lewo) / 620);      // wolny kawałek nabrzeża na prawo od cum
    ctx.save();
    if (!y && k > 0.72) { ctx.translate((lewo + prawo) / 2, 868); ctx.scale(k, k); } else if (y) { ctx.translate(450, 1090); ctx.scale(1.15, 1.15); } else { ctx.translate(450, PC.y0 + PC.h - 80); ctx.scale(1.5, 1.5); }
    ctx.translate(-450, -(y || 1025));
  };
  const pcView = () => SZEROKO && canvas.width / Math.max(1, canvas.height) > 1.18;      // węższe okno dostaje układ z iPada, bo panel z dopalaczami nachodziłby na cumy
  const bleedView = () => tabletView();
  const pillarView = () => offX > 1 && !tabletView();
  const wideView = () => bleedView();
  const viewX0 = () => -offX / scale, viewX1 = () => (canvas.width - offX) / scale;
  const spreadX = (x) => tabletView() ? 450 + (x - 450) * Math.min(pcView() ? SPREAD_PC : SPREAD_MAX, viewX1() - viewX0()) / 900 : x;
  /* komputer: pomost, który wchodzi z boku, ciągnie się aż do krawędzi okna */
  const pierX = (x) => !pcView() ? spreadX(x) : x <= 0 ? -460 : x >= 900 ? 1330 : spreadX(x);
  /* pachołki na nabrzeżu: na komputerze ten sam odstęp idzie dalej, do obu krawędzi okna */
  const postsWide = (ps) => {
    const out = ps.map(spreadX); if (!pcView()) return out;
    const d = out[1] - out[0]; while (out[0] > viewX0()) out.unshift(out[0] - d); while (out[out.length - 1] < viewX1()) out.push(out[out.length - 1] + d);
    return out;
  };
  let bleedCv = null;
  function extendPlaySides(g) {
    if (!bleedView()) return;
    const src = g.canvas;
    const left = Math.max(2, Math.round(offX));
    const right0 = Math.min(src.width - 2, Math.round(offX + W * scale));
    const sample = (x, y) => {
      const px = Math.max(0, Math.min(src.width - 1, Math.round(x)));
      const py = Math.max(0, Math.min(src.height - 1, Math.round(y)));
      const d = g.getImageData(px, py, 1, 1).data;
      return d;
    };
    /* kolor wody/lodu z krawędzi, z pominięciem białych zasp, żeby bok nie dostał białych pasów */
    const band = (y0, y1) => {
      let r = 0, gc = 0, b = 0, n = 0;
      for (let y = y0; y <= y1; y += 8) {
        const d = sample(left + 6, y);
        if (d[0] > 235 && d[1] > 235 && d[2] > 235) continue;
        r += d[0]; gc += d[1]; b += d[2]; n++;
      }
      if (!n) return ICE() ? "#B9E4F6" : "#48C4EC";
      return "rgb(" + Math.round(r / n) + "," + Math.round(gc / n) + "," + Math.round(b / n) + ")";
    };
    const top = band(offY + 40 * scale, offY + 680 * scale);
    const quay = band(offY + 760 * scale, offY + 980 * scale);
    const bot = band(offY + 1100 * scale, offY + 1800 * scale);
    const yQuay0 = offY + 735 * scale, yQuay1 = offY + 1010 * scale;
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    const paint = (x, w) => {
      g.fillStyle = top; g.fillRect(x, 0, w, yQuay0);
      g.fillStyle = quay; g.fillRect(x, yQuay0, w, yQuay1 - yQuay0);
      g.fillStyle = bot; g.fillRect(x, yQuay1, w, src.height - yQuay1);
    };
    paint(0, left + 1);
    paint(right0 - 1, src.width - right0 + 1);
    g.restore();
  }
  function fadeColumnEdges(y0, y1) {
    if (!bleedView()) return;
    const fade = 42;
    const px = Math.max(0, Math.min(canvas.width - 1, Math.round(offX + (viewX0() + 8) * scale)));
    const py = Math.max(0, Math.min(canvas.height - 1, Math.round(offY + ((y0 + y1) / 2) * scale)));
    const d = ctx.getImageData(px, py, 1, 1).data;
    const water = "rgba(" + d[0] + "," + d[1] + "," + d[2] + ",";
    ctx.save();
    const gl = ctx.createLinearGradient(0, 0, fade, 0);
    gl.addColorStop(0, water + "0.9)"); gl.addColorStop(1, water + "0)");
    ctx.fillStyle = gl; ctx.fillRect(0, y0, fade, y1 - y0);
    const gr = ctx.createLinearGradient(W, 0, W - fade, 0);
    gr.addColorStop(0, water + "0.9)"); gr.addColorStop(1, water + "0)");
    ctx.fillStyle = gr; ctx.fillRect(W - fade, y0, fade, y1 - y0);
    ctx.restore();
  }

  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* tryb bez zapisu */ } },
  };
  /* POSTĘP GRACZA (21.12): główny zapis w localStorage, obok ostatnia dobra kopia, a w aplikacji lustro w pamięci systemu
     (Preferences). Wcześniej uszkodzony albo skasowany przez telefon zapis = gra od zera. */
  const Mirror = (() => {
    const KEY = window.Meta.KEY, COPY = KEY + "_kopia", cap = window.Capacitor;
    const pref = cap && cap.isNativePlatform && cap.isNativePlatform() && cap.Plugins && cap.Plugins.Preferences;
    /* sprawdzane tu, na samym początku: zaraz potem gra zakłada nowy zapis i pamięć już nigdy nie wygląda na pustą */
    let had = true; try { had = !!(localStorage.getItem(KEY) || localStorage.getItem(COPY)); } catch (e) { /* brak dostępu */ }
    let timer = 0, copied = 0, known = had;
    /* gra otwarta w dwóch kartach przeglądarki (31.12): starsza karta kasowała postęp z nowszej. Karta, która dowie się o cudzym zapisie,
       przestaje pisać, a gdy gracz do niej wróci, wczytuje się od nowa z aktualnym postępem. */
    let obca = false, moj = null;
    const localStorageTekst = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
    if (window.AHOY_WEB) {
      const odswiez = () => { if (obca && !document.hidden) location.reload(); };
      window.addEventListener("storage", (e) => { if (e.key === KEY && e.newValue) obca = e.newValue !== moj; });
      window.addEventListener("focus", odswiez);
      window.addEventListener("pointerdown", (e) => { if (obca) { e.stopPropagation(); odswiez(); } }, true);
      document.addEventListener("visibilitychange", odswiez);
    }
    const good = (x) => x && typeof x === "object" && Number.isFinite(x.maxLevel) && Number.isFinite(x.coins);
    const OTHER = ["przystan_lang", "przystan_arena", "przystan_pomiar"], REST = KEY + "_inne";        // wybory gracza poza zapisem gry
    const flush = () => {
      timer = 0;
      if (!pref || !known) return;                    // nie nadpisujemy lustra, dopóki nie wiemy, co w nim jest
      try {
        const v = localStorage.getItem(KEY); if (!v) return;
        const o = {}; for (const k of OTHER) { const x = localStorage.getItem(k); if (x !== null) o[k] = k === "przystan_pomiar" ? window.Pomiar.doKopii(x) : x; }
        pref.set({ key: REST, value: JSON.stringify(o) }).catch(() => {}).then(() => pref.set({ key: KEY, value: v })).catch(() => {});
      } catch (e) { /* bez lustra */ }
    };
    return {
      load() {
        const v = store.get(KEY, null);
        moj = localStorageTekst(KEY);
        if (good(v)) { store.set(COPY, v); return v; }
        const c = store.get(COPY, null);
        return good(c) ? c : v;
      },
      save(v) {
        if (obca) return;                              // nowszy postęp zapisała inna karta: nie nadpisujemy go
        store.set(KEY, v); moj = JSON.stringify(v);
        if (Date.now() - copied > 60000) { copied = Date.now(); store.set(COPY, v); }
        if (pref && !timer) timer = setTimeout(flush, 3000);
      },
      reset(v) { store.set(COPY, v); flush(); },
      flush: () => { if (timer) { clearTimeout(timer); flush(); } },
      teraz: () => { clearTimeout(timer); flush(); },
      /* w telefonie nie ma ani zapisu, ani kopii (wyczyszczone dane przeglądarki): bierzemy lustro, zanim gra ruszy */
      restore(done) {
        if (!pref || had) { known = true; if (pref) setTimeout(flush, 4000); done(); return; }        // lustro powstaje przy każdym starcie: na Androidzie czeka na nie osobny profil (GameWebView.java)
        let once = false; const go = () => { if (!once) { once = true; done(); } };
        /* pierwszy start w nowym profilu bywa wolny (21.12: lustro przyszło po 1,5 s, gra ruszyła z pustym zapisem). Czekamy dłużej,
           a gdyby lustro przyszło jeszcze później, i tak wygrywa, jeśli gracz był w nim dalej. */
        setTimeout(go, 6000);
        const ask = (n) => pref.get({ key: KEY }).then((r) => {
          let v = null; try { v = JSON.parse(r && r.value); } catch (e) { v = null; }
          const cur = store.get(KEY, null);
          if (!good(v) || (good(cur) && cur.maxLevel >= v.maxLevel && cur.xp >= v.xp)) { known = true; go(); return; }
          once = true; store.set(KEY, v); store.set(COPY, v);
          const again = () => location.reload();
          pref.get({ key: REST }).then((q) => { try { const o = JSON.parse(q && q.value) || {}; for (const k of OTHER) if (typeof o[k] === "string") localStorage.setItem(k, o[k]); } catch (e) { /* same wybory */ } }).then(again, again);
        }, () => { if (n < 3) setTimeout(() => ask(n + 1), 700); else { known = true; go(); } });
        ask(0);
      },
    };
  })();
  /* PROTOTYP KOŁA (?kolo albo przełącznik w opcjach, zapamiętany w przystan_tryb): osobne poziomy z dużym kołem nad cumami i osobny zapis (klucze z dopiskiem _kolo),
     żeby próba nowej mechaniki nie ruszała postępu w zwykłej grze */
  /* #kolo w adresie działa też na publicznym linku (claude.ai przekazuje do gry tylko zwykłe #nazwa) */
  /* WERSJA GRY: jedno miejsce; app/kopiuj.js przepisuje ją do Androida (versionName, versionCode) */
  const VERSION = "1.1.1";
  /* aplikacja ze sklepu (Capacitor na telefonie): bez opcji deweloperskich i prototypów */
  const NATIVE = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  /* wersja na strony i portale z grami (app/kopiuj_web.js wpisuje AHOY_WEB do index.html): jak w sklepie, bez prototypów i narzędzi testowych */
  const WEB = !!window.AHOY_WEB, DEV = !NATIVE && !WEB;
  /* wymagania konkretnego portalu (ustawia łącznik z app/portale); w aplikacji i na linku puste */
  const ZASADY = (WEB && window.AHOY_ZASADY) || {};
  /* DEMO na stronę studia (30.12, Rafał: „po 5 lvl i for more play on”): kilka wybranych poziomów kampanii, każdy w innym świecie, a po ostatnim
     okienko ze sklepami. Listę i linki wpisuje app/kopiuj_web.js --demo z app/demo.json; osobny zapis (_demo), żeby nie ruszać pełnej wersji pod tym samym adresem */
  const DEMO = (WEB && window.AHOY_DEMO) || null, DEMO_N = DEMO ? DEMO.poziomy.length : 0;
  const demoPoz = (n) => DEMO.poziomy[Math.max(1, Math.min(DEMO_N, n)) - 1];
  const demoKoniec = () => !!DEMO && META.level > DEMO_N;
  const specOf = (n) => G.levelSpec(DEMO ? demoPoz(n).n : n);
  window.AHOY = { version: VERSION, native: NATIVE, web: WEB, portal: (WEB && window.AHOY_PORTAL) || null,
    /* wersja przeglądarkowa bez reklam (link, próbny start na portalu): nagroda od razu, a zamiast klapsa filmowego ikona prezentu */
    bezReklam: WEB && !(window.Reklamy && window.Reklamy.native),
    /* portal (app/portale): czy gracz właśnie układa poziom, i cisza na żądanie strony, ważniejsza niż opcje gry */
    wGrze: () => started && !!state && !won && !lost && !E.stack.length && !adBusy(),
    cisza: (v) => { mute = !!v; if (outBus) outBus.gain.value = mute ? 0 : 1; } };
  const KOLO = false;      // od 21.12 cała kampania jest na kole; dawny osobny tryb prototypu nie jest już potrzebny
  window.PRZYSTAN_KOLO = KOLO;
  /* PROTOTYP PRZYPŁYWU (?przyplyw albo przełącznik w opcjach, 21.12): 10 osobnych poziomów z mieliznami, osobny zapis (_przyplyw) */
  const TIDE = DEV && !KOLO && (/[?&]przyplyw\b/.test(location.search) || window.I18N.hashTags().includes("przyplyw") || (() => { try { return localStorage.getItem("przystan_tryb") === "przyplyw"; } catch (e) { return false; } })());
  window.PRZYSTAN_PRZYPLYW = TIDE;
  if (TIDE) { DEK.mielizna = new Image(); DEK.mielizna.src = "assets/dek_mielizna.webp"; }
  /* PROTOTYP PEREŁ (?perly albo #perly, 21.12): sklep z drugą walutą do obejrzenia. Zakupy za złotówki są na niby.
     Osobny zapis (klucz z dopiskiem _perly), przy pierwszym wejściu kopia zwykłego postępu, więc prawdziwa gra zostaje nietknięta. */
  const PERLY = DEV && (/[?&]perly\b/.test(location.search) || window.I18N.hashTags().includes("perly"));
  window.PRZYSTAN_PERLY = PERLY;
  /* postęp gracza: monety, exp, dopalacze, zadania (meta.js); stary zapis poziomu i dźwięku przechodzi do niego sam.
     Od 19.12 jeden zapis na oba tryby (Klasyczny i Pętla): monety i reszta wspólne, poziomy liczone osobno.
     Dawny osobny zapis Pętli (klucz z dopiskiem _kolo) daje już tylko numer poziomu Pętli. */
  const oldLoop = store.get(window.Meta.KEY + "_kolo", null);
  const META = window.Meta.create({
    storage: TIDE ? { get: (k) => { const v = store.get(k + "_przyplyw", null); if (v != null) return v; const o = store.get(k, null); return o && typeof o === "object" ? Object.assign({}, o, { maxLevel: 1 }) : o; }, set: (k, v) => store.set(k + "_przyplyw", v) }
           : DEMO ? { get: (k) => store.get(k + "_demo", null), set: (k, v) => store.set(k + "_demo", v) }
           : PERLY ? { get: (k) => { const v = store.get(k + "_perly", null); return v != null ? v : store.get(k, null); }, set: (k, v) => store.set(k + "_perly", v) }
                   : { get: () => Mirror.load(), set: (k, v) => Mirror.save(v) },
    pearls: PERLY,
    legacy: { max: TIDE || DEMO ? null : store.get("przystan_max", null), sound: store.get("przystan_dzwiek", null) },
    mode: KOLO ? "loop" : "classic",
    loopLegacy: oldLoop && Number.isFinite(oldLoop.maxLevel) ? oldLoop.maxLevel : 0,
  });

  /* pomiar graczy (pomiar.js): same liczniki i tylko za zgodą gracza; domyślnie wyłączony (pusty adres) */
  const PM = window.Pomiar.wGrze(VERSION, !DEMO && !TIDE && !PERLY && !KOLO);

  /* ---------- dźwięk: nagrane efekty, muzyka i szum portu z plików (assets/dzwieki); syntezator tylko na czas wczytywania ---------- */
  let ac = null, sfxBus = null, musicBus = null, ambBus = null, musicOn = true, soundVol = 1, musicVol = 1;
  const MUSIC_VOL = 0.3, AMB_VOL = 0.16;
  let outBus = null, mute = false;
  let loaded = false, loops = [], deadSince = 0, loopsStale = false, duckUntil = 0, coinAt = 0;
  function makeCtx() {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    ac = new C();
    outBus = ac.createGain(); outBus.gain.value = mute ? 0 : 1; outBus.connect(ac.destination);
    const bus = (v) => { const g = ac.createGain(); g.gain.value = v; g.connect(outBus); return g; };
    sfxBus = bus(soundOn ? soundVol : 0); musicBus = bus(0); ambBus = bus(0);
    loops = []; loopsStale = false; duckUntil = 0; coinAt = 0;
    for (const k in loopT0) delete loopT0[k];             // nowy kontekst liczy czas od zera
    ac.onstatechange = () => { if (ac.state === "running" && loopsStale) restartLoops(); };
    return ac;
  }
  function audioCtx() {
    if (!ac && !makeCtx()) return null;
    if (!loaded) { loaded = true; loadSounds(); }
    return ac;
  }
  /* 20.12: po zminimalizowaniu iOS zostawia kontekst „interrupted” (albo „suspended”), a jedna próba wznowienia przy powrocie
     czasem nie przechodzi i gra zostawała bez dźwięku i muzyki. Teraz: wznawiamy przy każdym powrocie i każdym dotyku, a gdy
     kontekst mimo dotyku nie rusza przez ponad sekundę, budujemy go od nowa (bufory zostają, pętle grają od początku). */
  /* 20.12 (1.0.5 na iPhonie): po zminimalizowaniu efekty wracały, a muzyka nie. Efekty to za każdym razem nowe źródła,
     a muzyka i szum portu to pętle uruchomione raz; WebKit po przerwaniu potrafi zostawić takie źródło na zawsze ciche.
     Dlatego po każdym powrocie z tła pętle są zatrzymywane i uruchamiane od nowa (w tym samym miejscu utworu). */
  function restartLoops() {
    loopsStale = false;
    const old = loops; loops = [];
    for (const s of old) { try { s.stop(); } catch (e) { /* już stoi */ } try { s.disconnect(); } catch (e) { /* j.w. */ } }
    Object.keys(LOOPS).forEach((n) => { if (BUF[n]) startLoop(n); });
  }
  function wake() {
    if (!ac || document.hidden || (window.Reklamy && window.Reklamy.busy && window.Reklamy.busy())) return;
    if (ac.state === "running") { deadSince = 0; if (loopsStale) restartLoops(); return; }
    const p = ac.resume(); if (p && p.catch) p.catch(() => {});
  }
  function rebuild() {
    try { ac.close(); } catch (e) { /* już zamknięty */ }
    makeCtx(); deadSince = 0;
    Object.keys(LOOPS).forEach((n) => { if (BUF[n]) startLoop(n); });
    const p = ac.resume(); if (p && p.catch) p.catch(() => {});
  }
  function audio() {
    if (!soundOn) return null;
    const a = audioCtx();
    if (a && a.state !== "running") wake();
    return a;
  }
  /* iOS i Android wpuszczają dźwięk dopiero po dotyku: każdy dotyk sprawdza, czy dźwięk działa */
  function unlockAudio() {
    if (!soundOn && !musicOn) return;
    const a = audioCtx();
    if (!a) return;
    if (a.state !== "running") {
      const now = performance.now();
      if (!deadSince) deadSince = now;
      else if (now - deadSince > 1000 && !document.hidden) { rebuild(); return; }
      wake();
    } else deadSince = 0;
    setLoopVols();
  }
  ["pointerdown", "touchend"].forEach((e) => window.addEventListener(e, unlockAudio, true));
  /* warianty: przy kilku plikach losujemy (naturalniej), poza „hop”, który gra gamę na jednym dźwięku */
  const SND = { pop: ["pop_c"], hop: ["hop_a"], thud: ["thud_a"], move: ["move_a"], full: ["full_a"], chime: ["chime_a"],
    win: ["win_a"], lose: ["lose_a"], coin: ["coin_a"], reward: ["reward_a"], horn: ["horn_a"], splash: ["splash_d"] };
  const VOL = { pop: 0.5, hop: 0.45, thud: 0.6, move: 0.4, full: 0.5, chime: 0.42, win: 0.7, lose: 0.6, coin: 0.32, reward: 0.5, horn: 0.55, splash: 0.5 };
  const LOOPS = { muzyka_a: 38.4, port: 26.0 };      // długość pętli w sekundach (pliki: dzwieki_zrodla)
  const MUSIC = "muzyka_a";
  const BUF = {};
  function loadSounds() {
    const names = [...new Set(Object.values(SND).flat())].concat(Object.keys(LOOPS));
    for (const n of names)
      fetch("assets/dzwieki/" + n + ".mp3").then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(r.status)))
        .then((b) => new Promise((ok, no) => ac.decodeAudioData(b, ok, no)))
        .then((buf) => { BUF[n] = buf; if (LOOPS[n]) startLoop(n); })
        .catch(() => { /* brak pliku: zostaje syntezator */ });
  }
  function play(name, o) {
    o = o || {};
    const a = audio();
    if (!a) return true;                                // dźwięk wyłączony: nic nie gra, także zapas
    const list = SND[name], buf = BUF[list[o.v !== undefined ? o.v : Math.floor(Math.random() * list.length)]];
    if (!buf) return false;
    const src = a.createBufferSource(), g = a.createGain();
    src.buffer = buf; src.playbackRate.value = o.rate || 1;
    g.gain.value = VOL[name] * (o.vol || 1);
    src.connect(g).connect(sfxBus);
    src.start(a.currentTime + (o.delay || 0));
    return true;
  }
  /* pętla bez przerwy: dekoder mp3 dokleja ciszę na początku, więc pętla zaczyna się od pierwszej próbki z dźwiękiem */
  function startLoop(n) {
    const b = BUF[n], d = b.getChannelData(0), cap = Math.min(d.length, Math.round(b.sampleRate * 0.1));
    let i = 0; while (i < cap && Math.abs(d[i]) < 1e-5) i++;
    const off = i < cap ? i / b.sampleRate : 0, s = ac.createBufferSource();
    s.buffer = b; s.loop = true; s.loopStart = off; s.loopEnd = Math.min(b.duration, off + LOOPS[n]);
    s.connect(n === MUSIC ? musicBus : ambBus);
    /* po restarcie gramy dalej od miejsca, w którym utwór byłby teraz (czas kontekstu biegnie od pierwszego startu) */
    const at = loopT0[n] === undefined ? (loopT0[n] = ac.currentTime, 0) : (((ac.currentTime - loopT0[n]) % LOOPS[n]) + LOOPS[n]) % LOOPS[n];
    s.start(0, off + at); loops.push(s);
    setLoopVols();
  }
  const loopT0 = {};
  function setLoopVols() {
    if (!ac) return;
    const t = ac.currentTime, duck = t < duckUntil;
    musicBus.gain.setTargetAtTime(musicOn ? MUSIC_VOL * musicVol * (duck ? 0.2 : 1) : 0, t, 0.25);
    ambBus.gain.setTargetAtTime(soundOn ? AMB_VOL * soundVol : 0, t, 0.25);
    sfxBus.gain.setTargetAtTime(soundOn ? soundVol : 0, t, 0.02);
  }
  /* wygrana i przegrana: muzyka cichnie na czas melodyjki i wraca łagodnie */
  function duckMusic(sec) {
    if (!ac) return;
    duckUntil = ac.currentTime + sec;
    setLoopVols();
    musicBus.gain.setTargetAtTime(musicOn ? MUSIC_VOL * musicVol : 0, duckUntil, 0.8);
  }
  function tone(freq, dur, type, vol, slide, delay) {
    if (ZASADY.bezSyntezy) return;
    const a = audio();
    if (!a) return;
    const t = a.currentTime + (delay || 0), o = a.createOscillator(), g = a.createGain();
    o.type = type || "sine";
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol || 0.12, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(sfxBus);
    o.start(t);
    o.stop(t + dur + 0.02);
  }
  const vol01 = (v) => (typeof v === "number" && v >= 0 && v <= 1 ? v : 1);
  /* suwak: 0 = wyłączone; głośność rośnie z kwadratem położenia, bo ucho słyszy głośność logarytmicznie */
  function setVol(kind, v) {
    v = Math.max(0, Math.min(1, v));
    if (kind === "sound") { soundVol = v * v; soundOn = v > 0.02; META.setting("sound", soundOn); META.setting("soundVol", soundVol); if (soundOn) audio(); }
    else { musicVol = v * v; musicOn = v > 0.02; META.setting("music", musicOn); META.setting("musicVol", musicVol); if (musicOn) unlockAudio(); }
    setLoopVols();
  }
  const SEMI = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16];   // gama durowa: kolejni marynarze wskakują coraz wyżej
  const vary = (a) => 1 - a + Math.random() * 2 * a;  // drobna zmiana wysokości, żeby powtórki nie brzmiały jak z taśmy
  const sfx = {
    pop: () => play("pop", { rate: vary(0.04) }) || tone(520, 0.11, "sine", 0.2, 940),
    thud: () => play("thud", { rate: vary(0.05) }) || tone(110, 0.18, "sine", 0.2, 60),
    move: () => play("move", { rate: vary(0.06) }) || tone(240, 0.32, "triangle", 0.07, 620),
    /* dobicie do cumy i odkrycie łodzi są celowo ciche (Rafał 19.12: żaden wariant nie pasował) */
    dock: () => {},
    hop: (n) => play("hop", { v: 0, rate: 0.84 * Math.pow(2, SEMI[Math.min(n, SEMI.length - 1)] / 12) }) || tone(523, 0.11, "triangle", 0.13),
    full: (c) => { play("full", { rate: vary(0.03) }); play("chime", { delay: 0.08, rate: Math.pow(2, Math.min(c, 5) * 2 / 12), vol: c >= 2 ? 1.1 : 0.8 }); },
    win: () => { duckMusic(3.6); play("win"); },
    lose: () => { duckMusic(3.4); play("lose"); },
    coin: () => { if (!ac || ac.currentTime - coinAt < 0.05) { if (!ac) play("coin"); return; } coinAt = ac.currentTime; play("coin", { rate: vary(0.08) }); },
    reward: () => play("reward"),
    reveal: () => {},
    /* ekran główny: klakson łodzi, chlapnięcie, odpłynięcie */
    horn: () => play("horn"),
    splash: () => play("splash", { rate: vary(0.06) }),
    depart: () => play("full"),
  };
  /* wibracje: w aplikacji natywne (Capacitor Haptics, działa też na iPhonie), w przeglądarce navigator.vibrate (Android);
     wzór jak w navigator.vibrate: liczba = jedno stuknięcie, tablica = [stuk, przerwa, stuk, ...] w ms */
  const HAPTICS = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Haptics;
  const CAN_VIB = !!HAPTICS || !!navigator.vibrate;
  /* iPhone: Haptics.impact tworzy przy każdym wywołaniu nowy generator drgań w głównym wątku aplikacji, a wsiadający marynarze
     proszą o drgnięcie do 9 razy na sekundę. Dla nich używamy jednego, stale przygotowanego generatora (selectionStart/Changed). */
  const TICK = !!HAPTICS && window.Capacitor.getPlatform && window.Capacitor.getPlatform() === "ios";
  const quiet = (r) => { if (r && r.catch) r.catch(() => {}); };
  let tickOn = false;
  const buzz = (p) => {
    if (!META.setting("vib")) return;
    if (TICK && p <= 8) {
      try { if (!tickOn) { tickOn = true; quiet(HAPTICS.selectionStart()); } quiet(HAPTICS.selectionChanged()); } catch (e) { /* brak */ }
      return;
    }
    if (HAPTICS) {
      const seq = Array.isArray(p) ? p : [p];
      let t = 0;
      seq.forEach((ms, i) => {
        if (i % 2 === 0) { const style = ms <= 10 ? "LIGHT" : ms <= 24 ? "MEDIUM" : "HEAVY"; setTimeout(() => { try { quiet(HAPTICS.impact({ style })); } catch (e) { /* brak */ } }, t); }
        t += ms;
      });
    } else if (navigator.vibrate) navigator.vibrate(p);
  };

  /* ---------- poziom ---------- */
  /* ch = poziom dnia (true = dzisiejszy, „2026-12-29” = plansza z tego dnia); numer kampanii (level) zostaje bez zmian */
  let arSkip = false;                          // nowy poziom: automatyczna rozdzielczość odczekuje wczytywanie
  /* ŁATWY START (20.12, Rafał: zły klik na początku nie może kończyć gry): na poziomach 1–10 zapchane cumy nie dają
     przegranej, tylko otwiera się darmowa cuma (1–7 za każdym razem, 8–10 raz na poziom). Nie liczy się jako dopalacz. */
  const SAFE_LEVEL = 10;
  let freeBerths = 0;
  let filmRatunek = false;                     // po przegranej wzięto już cumę za reklamę (portal pozwala raz na podejście)
  let lastAct = 0;                             // ostatnie stuknięcie łodzi (podpowiedź rączką po chwili wahania)
  /* łódź, którą warto teraz stuknąć: wolna, w kolorze marynarzy z przodu kolejki, bez czekającej już łodzi tego koloru */
  function hintBoat() {
    if (!state.berths.some((b) => b.type !== "locked" && b.type !== "vip" && b.boat === null)) return null;
    const docked = new Set(state.boats.filter((b) => (b.where === "berth" || b.where === "moving") && b.seats < b.cap).map((b) => b.color));
    /* koło: kolory, których jest na nim najwięcej */
    const many = new Map(); for (const q of state.queues) for (const r of q.w > 12 ? q.win : q.win.slice(0, 1)) many.set(r.c, (many.get(r.c) || 0) + 1);
    const front = [...many.keys()].filter((c) => !docked.has(c)).sort((a, b) => many.get(b) - many.get(a));
    for (const c of front) {
      const v = views.find((w_) => w_.mode === "water" && w_.b.color === c && G.blockedBy(state, w_.b.id) === null && !G.stuck(state, w_.b));
      if (v) return v;
    }
    return null;
  }
  /* PODPOWIEDŹ (22.12.2026, zgoda Rafała): liczy podpowiedz.js, od miejsca, w którym gracz stoi. Najpierw szukamy wygranej, dopiero
     potem pobieramy sztukę; gdy wygranej nie ma, nic nie pobieramy i sprawdzamy, czy pomoże Cuma albo Holownik.
     hint: { phase: "calc" | "cuma" | "hol" | "buy" | "show" | "wait", job, moves, i, left, paid } */
  let hint = null, hintsUsed = 0;
  const hintOn = () => !challenge && !TIDE && !KOLO;
  const HINT = window.Meta.ITEMS.hint;
  function hintCalc(left) { hint = { phase: "calc", job: window.Podpowiedz.start(state), left: left || 0, t: now }; }
  function hintGo(h) {
    if (!h.left) { META.use("hint"); usedBoost = true; hintsUsed++; h.left = HINT.moves; sfx.full(1); }
    h.phase = "show"; h.i = 0; h.t = now;
  }
  function hintLost(h, help, boat) { h.phase = "wait"; E.open("hintNo", { help, boat, sure: h.sure }); sfx.thud(); }
  function hintNext(h) {                                     // brak wygranej: czy któryś ratunek pomaga
    if (h.phase === "calc" && state.berths.some((b) => b.type === "locked")) { h.phase = "cuma"; h.job = window.Podpowiedz.start(state, { prep: (s) => G.unlock(s) }); return; }
    if (h.phase !== "hol") { h.phase = "hol"; h.todo = META.has("tow") && state.berths[0].boat === null ? state.boats.filter((b) => b.where === "water").map((b) => b.id) : []; }
    h.boat = h.todo.shift();
    if (h.boat === undefined || now - h.t > 4) { hintLost(h, null); return; }
    const id = h.boat; h.job = window.Podpowiedz.start(state, { limit: 1500, prep: (s) => G.tow(s, id) });
  }
  /* w każdej klatce: 5 ms liczenia, więc gra dalej płynie */
  function stepHint() {
    const h = hint;
    if (!h || !h.job || won) return;
    const r = h.job.step(5);
    if (!r) return;
    h.job = null;
    if (h.phase === "calc") {
      if (r.ok && r.moves.length) {
        h.moves = r.moves;
        if (h.left || META.has("hint")) hintGo(h); else { h.phase = "buy"; E.open("hintBuy", {}); }
      } else if (r.ok) hint = null;                          // wszystkie łodzie już wysłane, zostało tylko patrzeć
      else { h.sure = r.sure; hintNext(h); }
    } else if (r.ok) hintLost(h, h.phase === "cuma" ? "berth" : "tow", h.boat);
    else hintNext(h);
  }
  function tapHint() {
    if (hint && hint.phase !== "wait") { sfx.pop(); return; }
    if (hint && hint.left) { sfx.pop(); hintCalc(hint.left); return; }
    if (hintsUsed >= HINT.perLevel) { sfx.thud(); float(W / 2, BTN.hint.y - 130, tr("Na tym poziomie już bez podpowiedzi"), "#FFFFFF", 36); return; }
    towMode = false; sfx.pop(); hintCalc(0);
  }
  /* gracz wysłał łódź: zgodnie z podpowiedzią = następna z listy; inną = liczymy od nowa, bez dopłaty */
  function hintSent(id) {
    if (!hint) return;
    if (hint.phase === "show" && hint.moves[hint.i] === id) {
      hint.i++; hint.left--; hint.t = now;
      if (hint.left <= 0 || hint.i >= hint.moves.length) hint = null;
    } else if (hint.left) hintCalc(hint.left);
    else hint = null;
  }
  const hintView = () => (hint && hint.phase === "show" ? views[hint.moves[hint.i]] : hint && hint.phase === "wait" && towMode && hint.boat !== undefined ? views[hint.boat] : null);
  function freeBerth() {
    if (challenge || level > SAFE_LEVEL || freeBerths >= (level <= 7 ? 4 : 1) || G.unlock(state) < 0) return false;
    freeBerths++;
    fullSince = 0;
    float(450, 760, tr("Darmowa cuma!"), "#2FBF22", 60);
    sfx.full(1);
    return true;
  }
  function load(n, ch) {
    arSkip = true;
    level = Math.max(1, Math.floor(n));
    challenge = !!ch;
    chKey = challenge ? (typeof ch === "string" ? ch : META.dzien().key) : null;
    maxCum = 0; czas = 0; medalAt = -9;
    /* podejścia do tego samego poziomu (gwiazdka za wygraną w pierwszym) */
    const tk = challenge ? "c" + chKey : "" + level;
    tries = tk === triedKey ? tries + (state && state.sent > 0 ? 1 : 0) : 0; triedKey = tk;
    spec = challenge ? G.challengeSpec(META.dzienNr(chKey)) : KOLO ? G.koloSpec(level) : TIDE ? G.tideSpec(level) : specOf(level);
    LOOK = lookFor(level, challenge); pcSwiat();
    state = G.create(G.generate(spec));
    fit(state.boats);
    views = state.boats.map((b) => ({
      b, x: bx2(b.x), y: by2(b.y), dir: b.dir, ang: b.dir, s: BOARD_S * zoom, mode: "water", t0: 0, path: null, seats: 0, bump: -1, settle: -1,
      squash: -1, shake: -1, sx: 0, sy: 0, pop: -1, born: now + 0.06 + Math.random() * 0.38, hid: !b.seen, revealAt: -1,
    }));
    /* łodzie czekające w garażu nie pływają i nie da się ich stuknąć; wysuwają się, gdy poprzednia odpłynie */
    for (const v of views) if (v.b.where === "garage") v.mode = "garage";
    particles = [];
    hoppers = [];
    texts = [];
    towMode = false;
    usedBoost = false;
    hint = null; hintsUsed = 0; placeButtons();
    freeBerths = 0; filmRatunek = false;
    lastAct = now;
    won = false;
    lost = false;
    restartAt = -9;
    intro = null;
    T.setSpread(tabletView() ? pierX : null, tabletView() ? viewX0() : 0, tabletView() ? viewX1() : 900, pcView());
    T.load(state, G.mapOf(state.level.map));
    decor = pcView() ? [] : placeDecor().concat(placeIce());
    tideK = 0; tideSeen = 0; tideAt = -9;
    combo = 0;
    fullSince = 0;
    parade = null;
  }
  /* poziom rusza naprawdę: baner z nazwą mapy, a jeśli właśnie odblokował się dopalacz – okienko z prezentem */
  function begin() {
    E.closeAll();
    guardAt = now;
    if (challenge) {
      intro = { t: now + 0.25, title: tr("POZIOM DNIA"), name: F.dataDnia(chKey), tip: tr("Złoto: bez pomocy i najwyżej 2 cumy naraz"), challenge: true };
      META.dzienStart();
      return;
    }
    intro = { t: now + 0.25, title: spec.super ? F.superLevel(level) : spec.hard ? F.hardLevel(level) : tr("POZIOM") + " " + level + (DEMO ? " / " + DEMO_N : ""), name: tr(G.mapOf(state.level.map).name),
              tip: tr((KOLO ? KOLO_TIPS[level] : TIDE ? TIDE_TIPS[level] : TIPS[DEMO ? demoPoz(level).tip : level]) || ""), hard: spec.hard };
    /* pierwszy poziom nowego portu: duże powitanie z nazwą i widokiem świata */
    const port = KOLO || TIDE || DEMO ? null : G.portOf(level);
    if (port && port.i > 0 && port.from === level) { intro.port = port; intro.look = LOOK; sfx.horn(); }
    META.startLevel();
    if (TIDE) return;
    PM.poziom(level);
    const u = META.checkUnlock(level);
    if (u) E.open("unlock", u, 0.3);
    else if (PM.pytac && level >= 2) E.open("pomiar", {}, 0.4);      // pytanie o statystyki: raz, zaraz po pierwszym wygranym poziomie; „Nowość” poczeka na następną okazję
    else E.featurePopup(0.4);                         // nowa funkcja (nagroda dnia, zadania, wyzwanie): krótka informacja
  }

  /* małe floty powiększamy, żeby łodzie zawsze były wygodne do stuknięcia */
  let zoom = 1, fx = W / 2, fy = 1395;
  const WATER_CX = W / 2;
  /* środek parkingu; na poziomie 1 nieco wyżej i niższy obszar, żeby dymek samouczka (y 1668–1734) nie zasłaniał łodzi */
  let waterCY = 1398;
  const bx2 = (x) => spreadX(WATER_CX + (sx(x) - fx) * zoom);
  const by2 = (y) => waterCY + (sy(y) - fy) * zoom;
  function fit(boats) {
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const b of boats) {
      const r = G.rectOf(b.x, b.y, b.kind, b.dir);
      x0 = Math.min(x0, sx(r[0])); x1 = Math.max(x1, sx(r[2]));
      y0 = Math.min(y0, sy(r[3]) - 26); y1 = Math.max(y1, sy(r[1]));
    }
    fx = (x0 + x1) / 2;
    fy = (y0 + y1) / 2;
    /* prototyp koła: duży parking mieści się, bo łodzie są mniejsze (zoom poniżej 1) */
    const tut = level === 1 && !challenge;
    waterCY = pcView() ? 1424 : tut ? 1352 : 1398;
    zoom = clamp(Math.min(850 / (x1 - x0), (tut ? 590 : pcView() ? 640 : 690) / (y1 - y0)), spec && spec.kolo ? 0.55 : 1, 1.6);
  }

  const berthX = (i) => spreadX(P.berths[i]);
  let vipAt = 0;
  function berthScale(kind) {
    const len = G.KINDS[kind].len * A.ppu;
    return Math.min(BOARD_S * 1.1, 172 / (len * SE));
  }

  /* łamana z zaokrąglonymi rogami, spróbkowana gęsto; zwraca też drogę narastającą */
  function smoothPath(pts, rad) {
    const dense = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) {
      const a = pts[i - 1], b = pts[i], c = pts[i + 1];
      const l1 = Math.hypot(b[0] - a[0], b[1] - a[1]), l2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
      const r = Math.min(rad, l1 / 2, l2 / 2);
      if (r < 2) { dense.push(b); continue; }
      const p0 = [b[0] + (a[0] - b[0]) / l1 * r, b[1] + (a[1] - b[1]) / l1 * r];
      const p2 = [b[0] + (c[0] - b[0]) / l2 * r, b[1] + (c[1] - b[1]) / l2 * r];
      for (let k = 0; k <= 10; k++) {
        const t = k / 10, u = 1 - t;
        dense.push([u * u * p0[0] + 2 * u * t * b[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * b[1] + t * t * p2[1]]);
      }
    }
    dense.push(pts[pts.length - 1]);
    const cum = [0];
    for (let i = 1; i < dense.length; i++) cum.push(cum[i - 1] + Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]));
    return { pts: dense, cum, total: cum[cum.length - 1] };
  }
  function atDist(path, d) {
    d = clamp(d, 0, path.total);
    let lo = 0, hi = path.cum.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (path.cum[m] <= d) lo = m; else hi = m; }
    const a = path.pts[lo], b = path.pts[hi], t = (d - path.cum[lo]) / (path.cum[hi] - path.cum[lo] || 1);
    return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, ang: (Math.atan2(-(b[1] - a[1]), b[0] - a[0]) * 180) / Math.PI };
  }

  /* trasa na cumę: prosto w kierunku strzałki, potem torem dookoła planszy */
  function route(v, berth) {
    const bx = berthX(berth), pts = [[v.x, v.y]];
    const d = v.b.dir;
    if (d === 90) pts.push([v.x, LANE_TOP]);
    else if (d === 0) pts.push([spreadX(LANE_R), v.y], [spreadX(LANE_R), LANE_TOP]);
    else if (d === 180) pts.push([spreadX(LANE_L), v.y], [spreadX(LANE_L), LANE_TOP]);
    else {
      const side = bx > spreadX(W / 2) ? spreadX(LANE_R) : spreadX(LANE_L);
      pts.push([v.x, LANE_BOTTOM], [side, LANE_BOTTOM], [side, LANE_TOP]);
    }
    pts.push([bx, LANE_TOP], [bx, BERTH_Y - 20]);          // 20 px za cumę: łódź się cofnie sprężyną
    const p = smoothPath(pts, pcView() ? 74 : 90);
    p.dur = clamp(p.total / 1750, 0.42, 1.0);
    return p;
  }

  function sendBoat(v, berth) {
    v.mode = "toBerth";
    v.path = route(v, berth);
    v.t0 = now + 0.09;
    /* komputer: do zatoczki wpływa się dopiero, gdy poprzednia łódź z niej wyszła (najwyżej ok. pół sekundy) */
    if (pcView()) for (const w of views) if (w !== v && w.mode === "full" && !w.turned && Math.abs(w.x - berthX(berth)) < 30) v.t0 = Math.max(v.t0, w.t0 + 0.55 - 0.6 * v.path.dur);
    v.squash = now;
    v.s0 = v.s;
    sfx.pop();
    setTimeout(sfx.move, 90);
    buzz(12);
  }

  /* POZIOM DNIA: ile cum było zajętych naraz (złoto = najwyżej 2) i jaki medal jest jeszcze do wzięcia */
  function liczCumy() {
    const n = state.berths.filter((b) => b.boat !== null).length, przed = medalTeraz();
    maxCum = Math.max(maxCum, n);
    if (challenge && medalTeraz() !== przed) medalAt = now;
  }
  const medalTeraz = () => (usedBoost ? 1 : maxCum > 2 ? 2 : 3);
  function tapBoat(v) {
    lastAct = now;
    if (towMode) {
      const res = G.tow(state, v.b.id);
      if (res.ok) {
        towMode = false;
        usedBoost = true;
        E.questToasts(META.use("tow").quests);
        sendBoat(v, res.berth);
        hintSent(v.b.id);
        float(v.x, v.y - 40, tr("HOLOWNIK!"), "#FFC400");
      }
      return;
    }
    const res = G.tap(state, v.b.id);
    if (res.ok) { sendBoat(v, res.berth); hintSent(v.b.id); liczCumy(); return; }
    if (res.why === "blocked") {
      const d = v.b.dir;
      v.shake = now;
      v.sx = d === 0 ? 1 : d === 180 ? -1 : 0;
      v.sy = d === 90 ? -1 : d === 270 ? 1 : 0;
      const other = views[res.blocker];
      other.shake = now + 0.09;
      other.sx = v.sx * 0.5;
      other.sy = v.sy * 0.5;
      sfx.thud();
      buzz([14, 40, 14]);
    } else if (res.why === "full") {
      sfx.thud();
      float(W / 2, 760, tr("Cumy zajęte!"), "#FF3B30");
    } else if (res.why === "aground") {
      v.shake = now; v.sx = 1; v.sy = 0;
      sfx.thud(); buzz([14, 40, 14]);
      float(v.x, v.y - 60, tr("Mielizna!"), "#E08A00");
      tidePulse = now;                                                // licznik podskakuje: tu widać, kiedy wróci woda
    } else if (res.why === "frozen" || res.why === "locked") {
      v.shake = now; v.sx = 1; v.sy = 0;
      sfx.thud();
      buzz([14, 40, 14]);
      if (res.why === "frozen") float(v.x, v.y - 60, tr("Zamarznięta!"), "#3BA8E0"); else float(v.x, v.y - 60, tr("Na łańcuchu!"), "#7A8599");
    }
  }

  /* zakryta łódź pokazuje kolor: szary pokrowiec spada, łódź podskakuje, chmurka w jej kolorze */
  function revealBoat(v) {
    v.hid = false;
    v.revealAt = now;
    v.squash = now;
    const col = A.colors[v.b.color];
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      particles.push({ type: "puff", x: v.x + Math.cos(a) * 26, y: v.y - 14 + Math.sin(a) * 16, vx: Math.cos(a) * 140, vy: Math.sin(a) * 90 - 40,
        r: 9 + Math.random() * 6, c: i % 3 ? "#FFFFFF" : col, t: now, life: 0.45 + Math.random() * 0.15 });
    }
    sfx.reveal();
  }

  /* ---------- efekty ---------- */
  function float(x, y, text, color, size) { texts.push({ x, y, text, color, size: size || 52, t: now }); }
  /* Litery 3D tych napisów malujemy zawczasu (start gry, zmiana rozdzielczości), w skalach, przez które przechodzi
     animacja wyskoku. Inaczej pierwsze combo malowałoby kilkanaście obrysów na literę w środku akcji. Rysowane
     przezroczyście poza ekranem: liczy się tylko wypełnienie pamięci liter w ui.js. */
  const FLOATS = [["SUPER!", "#FF7A00", 74], ["EKSTRA!", "#FF7A00", 80], ["OGIEŃ!", "#FF7A00", 86], ["SZAŁ!", "#FF7A00", 92],
    ["HOLOWNIK!", "#FFC400", 52], ["Cumy zajęte!", "#FF3B30", 52], ["Złota cuma zajęta!", "#FF3B30", 52], ["Nowa cuma!", "#2FBF22", 60], ["Darmowa cuma!", "#2FBF22", 60], ["CAŁA NAPRZÓD!", "#2FBF22", 78]];
  function warmTexts() {
    ctx.save(); ctx.globalAlpha = 0;
    for (const sc of [0.2, 0.45, 0.7, 0.9, 1, 1.12])
      for (const [w, col, size] of FLOATS) {
        ctx.setTransform(scale * sc, 0, 0, scale * sc, offX, offY);
        U.title(tr(w), -3000, -3000, size, { fill: ["#FFFFFF", col], sw: size * 0.22, depth: size * 0.08 });
      }
    ctx.restore();
  }
  function foam(x, y) {
    particles.push({ type: "foam", x: x + (Math.random() - 0.5) * 34, y: y + (Math.random() - 0.5) * 24,
      r: 7 + Math.random() * 10, t: now, life: 0.5 + Math.random() * 0.3 });
  }
  function confetti(x, y, n, spread) {
    const cols = ["#FF1F5A", "#FFD000", "#22D31A", "#1E63FF", "#FF7A00", "#B02BFF", "#FFFFFF"];
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = (0.3 + Math.random()) * spread;
      particles.push({ type: "conf", x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - spread * 0.7,
        w: 10 + Math.random() * 10, h: 6 + Math.random() * 6, rot: Math.random() * 6, spin: (Math.random() - 0.5) * 14,
        c: cols[i % cols.length], t: now, life: 1.1 + Math.random() * 0.6 });
    }
  }

  /* przy pierwszym spotkaniu nowej rzeczy jedno zdanie wyjaśnienia */
  const KOLO_TIPS = {
    1: "Marynarze krążą po kole. Do łodzi schodzą tylko mostkiem na dole koła",
    2: "Kilka kolorów naraz: zadokuj łodzie tak, żeby nikt nie czekał",
    5: "Mało cum, duże łodzie. Zaplanuj kolejność",
  };
  const TIDE_TIPS = {
    1: "Przy odpływie łódź nie przepłynie przez piasek. Licznik na dole mówi, kiedy zmieni się woda",
    3: "Odpływ odsłania kolory łodzi ze znakiem ?, które stoją na piasku",
    5: "Zanim woda opadnie, wyślij łodzie, których potrzebujesz na później",
  };
  const TIPS = {
    /* 1: samo zdanie jest na dole ekranu razem z rączką; karta z tekstem zasłaniałaby koło */
    2: "Marynarze krążą cały czas. Kto pasuje do łodzi, schodzi trapem na dole",
    3: "Łódź może poczekać przy cumie, aż jej kolor podjedzie do trapu",
    5: "Łódź ze znakiem ? pokaże kolor, gdy zrobi się jej wolna droga",
    10: "Dwa dopływy: marynarze wchodzą na koło z obu stron",
    20: "Finał portu! Większy parking i więcej łodzi niż zwykle",
    25: "Garaż: łodzie wypływają z niego po kolei, liczba mówi, ile czeka w środku",
    43: "Zamarznięta łódź rusza, gdy odpłynie tyle innych łodzi, ile pokazuje lód",
    62: "Łódź na łańcuchu rusza, gdy odpłynie łódź z kluczem",
  };
  /* baner na starcie poziomu: numer, nazwa mapy i ewentualna wskazówka; znika sam, nie blokuje gry.
     Stoi w miejscu naklejki z numerem poziomu, a na koniec zwija się w nią (22.12, Rafał: nie dwa napisy naraz) */
  const introLife = () => intro.port || intro.challenge ? 3.0 : intro.tip ? 3.2 : intro.hard ? 2.4 : 1.8;
  function drawIntro() {
    if (!intro || now < intro.t) return;
    if (intro.port) { drawPortIntro(); return; }
    const k = now - intro.t, life = introLife();
    if (k > life) { intro = null; return; }
    const a = k < 0.25 ? k / 0.25 : k > life - 0.18 ? Math.max(0, life - 0.04 - k) / 0.14 : 1;
    const q = Math.max(0, (k - life + 0.4) / 0.4), out = q * q, s = (k < 0.3 ? back(k / 0.3) : 1) * (1 - 0.45 * out), P = U.P, tone = intro.challenge ? P.lilac : intro.hard ? P.peach : P.sky;
    ctx.save();
    ctx.globalAlpha = Math.max(0, a);
    if (intro.challenge && k < 1.4) { ctx.fillStyle = "rgba(110,80,220," + 0.28 * (1 - k / 1.4) + ")"; ctx.fillRect(-2500, -500, W + 5000, H + 1000); }
    if (intro.hard && k < 1.2) { ctx.fillStyle = "rgba(255,120,90," + 0.18 * (1 - k / 1.2) + ")"; ctx.fillRect(-2500, -500, W + 5000, H + 1000); }
    ctx.translate(spreadX(450), pcView() ? PC.y0 + 640 : hudY + 204 - 84 * out);
    ctx.scale(s * (pcView() ? 1.5 : 1), s * (pcView() ? 1.5 : 1));
    const h = intro.tip ? (intro.hard ? 266 : 230) : intro.hard ? 210 : 170;
    U.panel(-310, -60, 620, h, { r: 40, frame: tone });
    U.ribbon(0, -118, 440, intro.title, tone, 42);
    if (intro.challenge) U.ico("medal_3", -246, -66, 116);
    U.text(intro.name, 0, 30, 36, P.ink, { max: 560 });
    if (intro.hard) { I.coin(-130, 92, 20); U.text(tr("podwójne monety"), -100, 94, 26, P.peach[2], { align: "left" }); }
    if (intro.tip) U.wrap(intro.tip, 0, intro.hard ? 136 : 92, 560, 25, P.ink2, 32);
    ctx.restore();
  }
  /* medalion świata wpada z góry i odbija się, wstęga „NOWY PORT”, nazwa portu literami 3D */
  function drawPortIntro() {
    const k = now - intro.t, life = introLife(), P = U.P;
    if (k > life) { intro = null; return; }
    const a = k < 0.2 ? k / 0.2 : k > life - 0.4 ? (life - k) / 0.4 : 1, s = k < 0.4 ? back(k / 0.4) : 1, mid = spreadX(450);
    ctx.save();
    ctx.globalAlpha = Math.max(0, a) * 0.5; ctx.fillStyle = "#101C54"; ctx.fillRect(viewX0() - 10, -600, viewX1() - viewX0() + 20, H + 1200);
    ctx.globalAlpha = Math.max(0, a);
    ctx.translate(mid, 840); ctx.scale(s, s);
    U.rays(0, -150, 430, "rgba(255,240,190,0.7)", 14, 0.4);
    const w = SW.get(intro.look), r = 168, bob = Math.sin(now * 2.4) * 5;
    ctx.fillStyle = P.outline; ctx.beginPath(); ctx.arc(0, -150 + bob, r + 16, 0, 7); ctx.fill();
    ctx.fillStyle = "#FFFFFF"; ctx.beginPath(); ctx.arc(0, -150 + bob, r + 10, 0, 7); ctx.fill();
    SW.medal(ctx, U, w, DEK[w.medal[2]], 0, -150 + bob, r);
    U.ribbon(0, 14, 400, tr("NOWY PORT"), P.butter, 44);
    const np = tr(intro.port.name) + (intro.port.lap ? " " + (intro.port.lap + 1) : "");
    U.title(np, 0, 182, 76, { sw: 18, depth: 8, max: 820 });
    ctx.restore();
  }
  /* tu wsiadają: delikatnie pulsujące światło przy końcu każdej kolejki */
  function drawGates() {
    const p = 0.5 + 0.5 * Math.sin(now * 4);
    for (const g of T.gates()) {
      const grd = ctx.createRadialGradient(g[0], g[1] - 6, 6, g[0], g[1] - 6, 80);
      grd.addColorStop(0, "rgba(255,240,170," + (0.35 + 0.25 * p) + ")");
      grd.addColorStop(1, "rgba(255,240,170,0)");
      ctx.fillStyle = grd;
      ctx.beginPath(); ctx.ellipse(g[0], g[1] - 6, 80, 50, 0, 0, 7); ctx.fill();
    }
  }

  /* ---------- sprite'y ---------- */
  function sprite(key, x, y, s, alpha) {
    const f = A.frames[key];
    if (!f) return;
    if (alpha !== undefined) ctx.globalAlpha = alpha;
    ctx.drawImage(atlas, f[0], f[1], f[2], f[3], x - f[4] * s, y - f[5] * s, f[2] * s, f[3] * s);
    if (alpha !== undefined) ctx.globalAlpha = 1;
  }
  let greyCache = null;
  function greySailor() {
    if (greyCache) return greyCache;
    const f = L.frames["marynarz_zolty_0"], c = document.createElement("canvas");
    c.width = f[2]; c.height = f[3];
    const g = c.getContext("2d");
    g.drawImage(people, f[0], f[1], f[2], f[3], 0, 0, f[2], f[3]);
    /* ten sam marynarz bez koloru: jasnoszary z zachowanym cieniowaniem (wyraźny, a nie mgła) */
    const img = g.getImageData(0, 0, f[2], f[3]), d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const l = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
      const v = 150 + l * 0.42;
      d[i] = v * 0.93; d[i + 1] = v * 0.96; d[i + 2] = Math.min(255, v * 1.06);
    }
    g.putImageData(img, 0, 0);
    greyCache = { c, f };
    return greyCache;
  }
  function sailor(color, pose, x, y, s, squash) {
    const k = squash || 1;
    if (color === "?") {
      const gr = greySailor();
      ctx.drawImage(gr.c, 0, 0, gr.f[2], gr.f[3], x - gr.f[4] * s, y - gr.f[5] * s * k, gr.f[2] * s, gr.f[3] * s * k);
      return;
    }
    const f = L.frames["marynarz_" + color + "_" + pose];
    ctx.drawImage(people, f[0], f[1], f[2], f[3], x - f[4] * s, y - f[5] * s * k, f[2] * s, f[3] * s * k);
  }
  /* ---------- tłum przez WebGL (20.12) ----------
     Na dalszych poziomach na pomostach stoi kilkuset marynarzy, a każdy to cień i postać: w Canvas 2D ponad 600 osobnych
     operacji na klatkę (Redmi 13C: poziom 20 34 FPS, 999 30 FPS, a wątek karty graficznej zajęty w 100%). Tu cały tłum
     idzie do karty jedną paczką i wraca na planszę jako jeden obraz, w tym samym miejscu warstw i z tym samym ruchem
     każdego marynarza. Bez WebGL (albo z ?nogl w adresie) rysujemy po staremu. */
  const CG = { ok: null, cv: null, gl: null, uv: null, n: 0, data: new Float32Array(6 * 5 * 256) };
  function crowdGL() {
    if (CG.ok !== null) return CG.ok;
    CG.ok = false;
    if (/[?&]nogl/.test(location.search) || !people.complete || !people.naturalWidth) { if (!/nogl/.test(location.search)) CG.ok = null; return false; }
    try {
      const cv = document.createElement("canvas"), opt = { premultipliedAlpha: true, alpha: true, antialias: false, depth: false, stencil: false };
      const gl = cv.getContext("webgl", opt);
      if (!gl) return false;
      const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
      const pr = gl.createProgram();
      gl.attachShader(pr, sh(gl.VERTEX_SHADER, "attribute vec2 p;attribute vec2 t;attribute float a;uniform vec2 r;uniform vec2 o;varying vec2 vt;varying float va;" +
        "void main(){vec2 q=(p-o)/r;gl_Position=vec4(q.x*2.0-1.0,1.0-q.y*2.0,0.0,1.0);vt=t;va=a;}"));
      gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, "precision mediump float;uniform sampler2D s;varying vec2 vt;varying float va;void main(){gl_FragColor=texture2D(s,vt)*va;}"));
      gl.linkProgram(pr);
      if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
      gl.useProgram(pr);
      /* własny atlas: każda klatka marynarza z odstępem 8 px (pomniejszenia mipmap nie łapią sąsiadów), szary marynarz i cień */
      const keys = Object.keys(L.frames).filter((k) => k.startsWith("marynarz_")), gr = greySailor(), PAD = 8;
      const items = keys.map((k) => ({ k, f: L.frames[k], src: people, sx: L.frames[k][0], sy: L.frames[k][1] }));
      items.push({ k: "?", f: gr.f, src: gr.c, sx: 0, sy: 0 });
      const SHK = 4;                                         // cień: owal 13 × 5,5 w pudełku 28 × 13, w 4× gęściej
      items.push({ k: "cien", f: [0, 0, 28 * SHK, 13 * SHK], src: null });
      let x = PAD, y = PAD, row = 0, AW = 1024;
      for (const it of items) {
        if (x + it.f[2] + PAD > AW) { x = PAD; y += row + PAD; row = 0; }
        it.ax = x; it.ay = y; x += it.f[2] + PAD; row = Math.max(row, it.f[3]);
      }
      let AH = 1; while (AH < y + row + PAD) AH *= 2;
      const ac = document.createElement("canvas"); ac.width = AW; ac.height = AH;
      const ag = ac.getContext("2d");
      for (const it of items) {
        if (it.src) ag.drawImage(it.src, it.sx, it.sy, it.f[2], it.f[3], it.ax, it.ay, it.f[2], it.f[3]);
        else { ag.fillStyle = "rgb(10,50,90)"; ag.beginPath(); ag.ellipse(it.ax + 14 * SHK, it.ay + 6.5 * SHK, 13 * SHK, 5.5 * SHK, 0, 0, 7); ag.fill(); }
      }
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, ac);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      CG.uv = {};
      for (const it of items) CG.uv[it.k] = [it.ax / AW, it.ay / AH, (it.ax + it.f[2]) / AW, (it.ay + it.f[3]) / AH];
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      const at = (n) => gl.getAttribLocation(pr, n);
      gl.enableVertexAttribArray(at("p")); gl.vertexAttribPointer(at("p"), 2, gl.FLOAT, false, 20, 0);
      gl.enableVertexAttribArray(at("t")); gl.vertexAttribPointer(at("t"), 2, gl.FLOAT, false, 20, 8);
      gl.enableVertexAttribArray(at("a")); gl.vertexAttribPointer(at("a"), 1, gl.FLOAT, false, 20, 16);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      CG.res = gl.getUniformLocation(pr, "r"); CG.org = gl.getUniformLocation(pr, "o"); CG.key = "";
      cv.addEventListener("webglcontextlost", (e) => { e.preventDefault(); if (CG.cv === cv) CG.ok = false; });
      cv.addEventListener("webglcontextrestored", () => { if (CG.cv === cv) { CG.ok = null; CG.cv = null; } });      // karta graficzna wróciła: budujemy szybki tłum od nowa
      CG.cv = cv; CG.gl = gl; CG.ok = true;
    } catch (e) { console.warn("tłum bez WebGL:", e && e.message); CG.ok = false; }
    return CG.ok;
  }
  /* prostokąt sprite'a w jednostkach gry -> do bufora, w pikselach płótna */
  const CORNER = [0, 1, 2, 2, 1, 3];
  function cgQuad(key, x0, y0, w, h, a) {
    const t = CG.uv[key]; if (!t) return;
    if ((CG.n + 1) * 30 > CG.data.length) { const d = new Float32Array(CG.data.length * 2); d.set(CG.data); CG.data = d; }
    const X0 = x0 * scale + offX, Y0 = y0 * scale + offY, X1 = (x0 + w) * scale + offX, Y1 = (y0 + h) * scale + offY, d = CG.data;
    /* rogi: 0 = lewy górny, 1 = prawy górny, 2 = lewy dolny, 3 = prawy dolny; dwa trójkąty 0-1-2, 2-1-3 */
    for (let j = 0, i = CG.n * 30; j < 6; j++) {
      const c = CORNER[j];
      d[i++] = c & 1 ? X1 : X0; d[i++] = c & 2 ? Y1 : Y0; d[i++] = c & 1 ? t[2] : t[0]; d[i++] = c & 2 ? t[3] : t[1]; d[i++] = a;
    }
    CG.n++;
  }
  function crowdFlush() {
    const gl = CG.gl, cv = CG.cv, d = CG.data, cw = canvas.width, ch = canvas.height;
    /* 31.12: płótno tłumu obejmuje tylko marynarzy, a nie całe okno. Na szerokim monitorze (3440 px) czyszczenie i kopiowanie
       całego okna co klatkę niepotrzebnie obciążało kartę graficzną. Rozmiar tylko rośnie (w skokach co 64 px),
       bo zmiana rozmiaru płótna też kosztuje; od nowa liczymy go przy zmianie okna i poziomu. */
    let x0 = cw, y0 = ch, x1 = 0, y1 = 0;
    for (let i = 0, n = CG.n * 30; i < n; i += 30) {            // róg 0 = lewy górny, wierzchołek 5 = prawy dolny
      if (d[i] < x0) x0 = d[i]; if (d[i + 1] < y0) y0 = d[i + 1]; if (d[i + 25] > x1) x1 = d[i + 25]; if (d[i + 26] > y1) y1 = d[i + 26];
    }
    x0 = Math.max(0, Math.floor(x0) - 1); y0 = Math.max(0, Math.floor(y0) - 1); x1 = Math.min(cw, Math.ceil(x1) + 1); y1 = Math.min(ch, Math.ceil(y1) + 1);
    if (x1 <= x0 || y1 <= y0) return;                           // wszyscy poza oknem
    const key = cw + "x" + ch + "|" + level + "|" + state.level.map, up = (v) => Math.ceil(v / 64) * 64;
    const nw = Math.max(up(x1 - x0), CG.key === key ? cv.width : 0), nh = Math.max(up(y1 - y0), CG.key === key ? cv.height : 0);
    CG.key = key;
    if (cv.width !== nw || cv.height !== nh) { cv.width = nw; cv.height = nh; }
    gl.viewport(0, 0, cv.width, cv.height);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(CG.res, cv.width, cv.height); gl.uniform2f(CG.org, x0, y0);
    gl.bufferData(gl.ARRAY_BUFFER, CG.data.subarray(0, CG.n * 30), gl.DYNAMIC_DRAW);
    gl.drawArrays(gl.TRIANGLES, 0, CG.n * 6);
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(cv, x0, y0); ctx.restore();
  }
  /* tłum: wszyscy cały czas lekko maszerują w miejscu, a przy przesuwaniu kolejki kroki są żywsze */
  const crowdList = [], crowdTaken = new Map(), byDepth = (a, b) => a[0] - b[0], POSES = {};      // te same co klatkę, żeby nie robić śmieci w pamięci
  function drawCrowd() {
    const list = crowdList, taken = crowdTaken;
    list.length = 0; taken.clear();
    for (const q of state.queues) for (const r of q.win) taken.set(q.id * 4096 + r.i, r.taken);
    T.collect(list, taken);
    list.sort(byDepth);
    if (list.length && crowdGL()) {
      CG.n = 0;
      for (const e of list) cgQuad("cien", e[1] - 14, e[0] + 1 - 6.5, 28, 13, 0.22);
      for (const e of list) {
        const y = e[0], x = e[1], color = e[2], ph = e[3], fast = e[4];
        const hop = fast ? Math.abs(Math.sin(now * 10 + ph)) * 5 : Math.abs(Math.sin(now * 5.5 + ph)) * 2.2;
        const sway = Math.sin(now * 3.1 + ph * 1.3) * 1.4;
        const pose = fast ? (Math.floor(now * 9 + ph) % 2 ? 1 : 2) : 0;
        const k = 1 + Math.sin(now * (fast ? 20 : 11) + ph) * 0.03, s = SAILOR_S;
        const key = color === "?" ? "?" : (POSES[color] || (POSES[color] = [0, 1, 2].map((p) => "marynarz_" + color + "_" + p)))[pose], f = color === "?" ? greySailor().f : L.frames[key];
        if (!f) continue;
        const sx = x + sway, sy = y - hop;
        cgQuad(key, sx - f[4] * s, sy - f[5] * s * k, f[2] * s, f[3] * s * k, 1);
      }
      crowdFlush();
      return;
    }
    for (const e of list) shadow(e[1], e[0], 1);
    for (const [y, x, color, ph, fast] of list) {
      const hop = fast ? Math.abs(Math.sin(now * 10 + ph)) * 5 : Math.abs(Math.sin(now * 5.5 + ph)) * 2.2;
      const sway = Math.sin(now * 3.1 + ph * 1.3) * 1.4;
      const pose = fast ? (Math.floor(now * 9 + ph) % 2 ? 1 : 2) : 0;
      sailor(color, pose, x + sway, y - hop, SAILOR_S, 1 + Math.sin(now * (fast ? 20 : 11) + ph) * 0.03);
    }
  }

  /* ---------- wsiadanie i wypływanie ---------- */
  let hopAt = 0, hopBuzz = 0;
  function step() {
    /* przód kolejki (albo rząd, który wyszedł z miksera) wskakuje do łodzi marynarz po marynarzu */
    /* kolejność wsiadania ustalają zasady (pierwszy pasujący rząd), widok tylko czeka, aż ten rząd fizycznie dojdzie do bramki */
    const list = G.boardable(state);
    if (now >= nextBoard) {
      const ready = T.choose(list, state.cur);
      if (ready && T.isRing(ready.row.q)) boardRow(ready.row);
      else if (ready) {
        const ev = G.board(state, ready.row), boat = views[ev.id], from = T.from(ev);
        /* marynarz zbiega z trapu, biegnie po nabrzeżu do swojej łodzi i wskakuje */
        const gate = T.gates()[ev.q], walk = 750;
        const pts = [[from[0], from[1]], [gate[0] + (ev.k - 1.5) * 14, walk], [boat.x + (ev.k - 1.5) * 10, walk], [boat.x, boat.y - 30]];
        let len = 0;
        for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
        hoppers.push({ v: boat, color: ev.color, pts, len, x: from[0], y: from[1], t: now, dur: clamp(len / 1250, 0.3, 0.72),
                       n: boat.seats + hoppers.filter((h) => h.v === boat).length, full: ev.full, ph: Math.random() * 6 });
        nextBoard = now + Math.max(0.034, 0.058 - (state.boarded % 24) * 0.0012);
        T.boarded(ev);
      }
    }
    /* mikser dokręca do wyjścia rząd, który według zasad wsiada teraz */
    exits = {};
    if (list[0] && T.queues[list[0].row.q].disc) exits[list[0].row.q] = list[0].row;
    let landed = 0;
    for (let i = hoppers.length - 1; i >= 0; i--) {
      const h = hoppers[i];
      if (now - h.t < h.dur) continue;
      hoppers.splice(i, 1);
      h.v.seats++;
      h.v.pop = now;
      h.v.bump = now;
      landed++;
      /* przy dużym strumieniu (kilkadziesiąt osób na sekundę) najwyżej jeden dźwięk co 45 ms */
      if (now - hopAt > 0.045) { hopAt = now; sfx.hop(Math.floor((9.99 * h.v.seats) / h.v.b.cap)); if (now - hopBuzz > 0.11) { hopBuzz = now; buzz(6); } }
      if (h.v.seats === h.v.b.cap) depart(h.v);
    }
    if (landed) E.questToasts(META.sailors(landed));
    const st = G.status(state);
    if (!E.top() && !towMode && st === "full" && !hoppers.length && views.every((v) => v.mode !== "toBerth")) {
      if (!fullSince) fullSince = now;
      if (now - fullSince > 0.7 && !freeBerth()) { lost = true; if (!challenge) PM.przegrana(level); E.open("lose", { challenge }); sfx.lose(); buzz([40, 60, 80]); }
    } else fullSince = 0;
    if (!won && st === "win" && !hoppers.length) {
      won = true;
      startParade();
      const ms = META.state, before = { rank: ms.rank, frac: ms.xp / META.xpNeeded(ms.rank) };
      if (challenge) {
        const r = META.dzienWygrana(chKey, medalTeraz(), czas);
        E.closeAll();
        E.open("dzienWin", r, PARADE);
        E.fly(286, r.najlepszy.m === 3 ? 1492 : 1432, r.coins + r.nagrody.reduce((a, n) => a + (n.coins || 0), 0), PARADE + 1.1);
        r.ups.forEach((u, i) => E.open("rankup", u, PARADE + 2.6 + i * 0.2));
        if (r.gifts) setTimeout(() => E.toast(tr("Świąteczny rejs"), F.dzienPrezenty(r.gifts), "gift"), 3200);
        sfx.win(); buzz([20, 40, 20, 40, 60]);
        for (let k = 0; k < 8; k++) confetti(120 + k * 95, 450 + (k % 2) * 300, 44, 560);
        return;
      }
      PM.wygrana(level);
      const stars = 1 + (tries === 0 ? 1 : 0) + (usedBoost ? 0 : 1);
      const res = META.winLevel(level, { hard: spec.hard, finale: !!spec.finale && !challenge, usedBoost, stars });
      E.closeAll();
      const colors = [...new Set(state.boats.map((b) => b.color))];
      E.open("win", { level, czas: META.czasPoziomu(level, czas), hard: spec.hard, coins: res.coins, bonus: res.bonus, boostCoins: res.boostCoins, passa: res.passa, gifts: res.gifts, colors, xp: res.xp, ups: res.ups, before, after: { rank: ms.rank, xp: ms.xp },
        stars: res.stars, firstTry: tries === 0, clean: !usedBoost, chest: res.chest, chestWins: res.chestWins, season: res.season }, PARADE);
      E.fly(218, 914, res.coins + res.bonus + res.boostCoins, PARADE + 0.95);
      if (res.port) E.open("portDone", { port: G.portOf(level), chest: res.port }, PARADE + 1.65);   // port zdobyty: skrzynia portu nad ekranem wygranej
      res.ups.forEach((u, i) => E.open("rankup", u, PARADE + 2 + i * 0.2));
      E.questToasts(res.quests);
      (res.season || []).forEach((r, i) => setTimeout(() => E.toast(tr("Nagroda sezonu"), (r.coins ? F.coins(r.coins) : "") + (r.coins && r.item ? "  •  " : "") + (r.item ? META.ITEMS[r.item].name + " ×" + r.n : ""), "gift"), 1600 + i * 900));
      sfx.win();
      buzz([20, 40, 20, 40, 60]);
      for (let k = 0; k < 6; k++) confetti(150 + k * 120, 500 + (k % 2) * 300, 40, 520);
    }
  }
  /* KOŁO: cały rząd schodzi naraz, każdy ze swojego miejsca prosto przez trap i nabrzeżem do łodzi. Następny pasujący rząd rusza
     po ROW_GAP, więc blok koloru spływa jednym strumieniem, a koło się nie zatrzymuje. */
  const ROW_GAP = 0.045;
  function boardRow(row) {
    const pts0 = [0, 1, 2, 3].map((k) => T.rowPos(T.queues[row.q], T.queues[row.q].rows[row.i], k));
    const ex = T.exitOf(row.q);
    for (let k = 0; k < 4; k++) {
      const ev = G.board(state, row), boat = views[ev.id], from = pts0[k];
      const gx = clamp(from[0], ex.x - ex.half, ex.x + ex.half), walk = 738 + k * 7, tx = boat.x + (k - 1.5) * 13;
      const pts = [[from[0], from[1]], [gx, Math.max(from[1] + 8, ex.y)], [gx + clamp(tx - gx, -60, 60), walk], [tx, walk], [boat.x + (k - 1.5) * 6, boat.y - 30]];
      let len = 0;
      for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      hoppers.push({ v: boat, color: ev.color, pts, len, x: from[0], y: from[1], t: now, dur: clamp(len / 950, 0.36, 0.85) * (0.94 + 0.12 * Math.random()),
                     n: boat.seats + hoppers.filter((h) => h.v === boat).length, full: ev.full, ph: Math.random() * 6 });
      T.boarded(ev);
    }
    nextBoard = now + ROW_GAP;
  }
  function depart(v) {
    v.mode = "full";
    v.t0 = now + 0.2;
    v.vy = 0;
    v.vx = 0;
    v.turned = false;
    v.squash = now;
    combo = now - comboAt < 2.2 ? combo + 1 : 1;          // 21.12: na kole łodzie zapełniają się szybciej, więc okno kombo krótsze (było 3,2 s)
    comboAt = now;
    confetti(v.x, v.y - 30, 46, 430);
    sfx.full(combo);
    buzz(28);
    const cheer = (combo >= 2 && combo <= 5) || (combo > 5 && combo % 4 === 0);      // długa seria nie krzyczy przy każdej łodzi
    if (cheer) texts = texts.filter((t) => t.y !== 1070);
    if (cheer) float(W / 2, 1070, tr(["", "", "SUPER!", "EKSTRA!", "OGIEŃ!", "SZAŁ!"][Math.min(combo, 5)]), "#FF7A00", 62 + Math.min(combo, 5) * 6);
    G.leave(state, v.b.id);
    E.questToasts(META.boatFilled(v.b.kind).concat(META.combo(combo)));
  }

  /* ---------- finał poziomu (21.12): pełne łodzie z tego poziomu przepływają paradą przez pustą zatokę, marynarze skaczą
     z radości, nad wodą fajerwerki, dopiero potem okienko wygranej. Stuknięcie przewija od razu do okienka. ---------- */
  const PARADE = 1.75;
  let parade = null;
  function startParade() {
    /* najwyżej 7 łodzi, każda w innym kolorze, dopóki starczy; największa płynie środkiem jako okręt flagowy */
    const seen = new Set(), pickB = [];
    const all = state.boats.slice().sort((a, b) => G.KINDS[b.kind].len - G.KINDS[a.kind].len);
    for (const b of all) if (!seen.has(b.color)) { seen.add(b.color); pickB.push(b); }
    for (const b of all) if (pickB.length < 5 && !pickB.includes(b)) pickB.push(b);
    const slot = [[0, 0], [-150, -150], [-150, 150], [-330, -270], [-330, 270], [-330, 0], [-500, -140]];   // klin jak kaczki
    parade = { t: now, boats: pickB.slice(0, 7).map((b, i) => ({ kind: b.kind, color: b.color, dx: slot[i][0] - (i ? 60 : 0), y: 1440 + slot[i][1], ph: i * 1.3 })), shots: 0 };
    texts = [];
    float(W / 2, 1130, tr("CAŁA NAPRZÓD!"), "#2FBF22", 78);
  }
  /* rakieta: leci w górę ze smugą i rozpryskuje się w kulę iskier */
  function firework(x, y, col) {
    particles.push({ type: "rakieta", x, y0: y + 420, y1: y, x0: x + (Math.random() - 0.5) * 120, t: now, life: 0.42, col });
  }
  function boom(x, y, col) {
    sfx.pop();
    for (let r = 0; r < 2; r++) for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + r * 0.2, v = (r ? 460 : 820) * (0.86 + Math.random() * 0.28);
      particles.push({ type: "iskra", x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: r ? 7 : 10, c: r ? "#FFFFFF" : col, t: now, life: 0.75 + Math.random() * 0.3 });
    }
    particles.push({ type: "blysk", x, y, t: now, life: 0.28 });
  }
  function stepParade() {
    if (!parade) return;
    const k = now - parade.t, plan = [0.1, 0.38, 0.62, 0.9, 1.15, 1.4], pos = [[220, 420], [690, 330], [450, 600], [160, 660], [760, 640], [450, 300]];
    while (parade.shots < plan.length && k > plan[parade.shots]) { const i = parade.shots++; firework(pos[i][0], pos[i][1], ["#FFD000", "#FF3B7A", "#38E0FF", "#7CFF4A", "#FF7A00", "#C65BFF"][i]); }
    if (k > 3.4) parade = null;
  }
  function drawParade() {
    if (!parade) return;
    const k = now - parade.t, lead = pcView() ? -420 + k * 760 : -170 + k * 620;
    /* zmierzch na czas parady: na przygaszonej scenie fajerwerki świecą, a łodzie są na pierwszym planie */
    ctx.globalAlpha = 0.5 * Math.min(1, k / 0.3); ctx.fillStyle = "#101C54"; ctx.fillRect(viewX0() - 10, -600, viewX1() - viewX0() + 20, H + 1200); ctx.globalAlpha = 1;
    for (const b of parade.boats.slice().sort((p, q) => p.y - q.y)) {
      const x = lead + b.dx, pu = pcView() ? (x - 450) / 900 : 0;      // komputer: łuk po zatoce od dołu do dołu kadru, bo po bokach są plaże
      const y = b.y + Math.sin(now * 3 + b.ph) * 5 + 780 * pu * pu * pu * pu, s = BOARD_S * 1.5, skret = clamp(3.47 * pu * pu * pu, -0.75, 0.75);
      if (x < viewX0() - 260 || x > viewX1() + 260) continue;
      const f = A.frames[b.kind + "_" + b.color + "_0"], w = f[2] * s, half = w * 0.5;
      /* kilwater: dwa rozchodzące się wąsy piany i bąble za rufą */
      ctx.globalAlpha = 0.75;
      ctx.save(); ctx.translate(x, y); ctx.rotate(skret);
      for (let i = 0; i < 9; i++) { const q = i / 9, wob = Math.sin(now * 9 + i * 1.7 + b.ph) * 3; U.dotS(-half - q * 120, 4 + q * 34 + wob, 8 * (1 - q) + 2, "#FFFFFF"); U.dotS(-half - q * 120, -14 - q * 26 + wob, 7 * (1 - q) + 2, "#FFFFFF"); }
      ctx.restore();
      ctx.globalAlpha = 1;
      ctx.save(); ctx.translate(x, y); ctx.rotate(Math.sin(now * 3.4 + b.ph) * 0.03 + skret);
      sprite(b.kind + "_" + b.color + "_0", 0, 0, s);
      const n = b.kind === "motorowka" ? 2 : b.kind === "kuter" ? 3 : b.kind === "prom" ? 4 : 5;
      for (let i = 0; i < n; i++) {
        const u = n === 1 ? 0.5 : i / (n - 1), hop = Math.abs(Math.sin(now * 7 + i * 1.1 + b.ph));
        sailor(b.color, i % 2, -half * 0.52 + u * half * 0.98, -10 * s / BOARD_S - hop * 20, SAILOR_S * 1.25, 1 + (hop - 0.5) * 0.08);
      }
      ctx.restore();
    }
  }

  /* ---------- PRZYPŁYW (prototyp ?przyplyw) ----------
     tideK: 0 = pełna woda, 1 = odpływ. Zasady liczy logic.js (state.tide), tu tylko obraz i dźwięk. */
  let tideK = 0, tideSeen = 0, tideAt = -9, tidePulse = -9;
  function stepTide(dt) {
    const td = state.tide;
    if (td.flips !== tideSeen) {
      const early = td.early === td.flips;
      tideSeen = td.flips; tideAt = now; tidePulse = now + 0.5;
      if (!won && (td.on || !td.low)) {
        if (td.low) float(W / 2, 1200, tr("ODPŁYW!"), "#E08A00", 84);
        else if (td.on) float(W / 2, 1200, tr(early ? "WODA WRACA!" : "PRZYPŁYW!"), "#0A8FE0", 84);
        if (sfx.splash) sfx.splash();
      }
      if (!td.low) for (const v of views) if (v.b.sand && v.mode === "water") v.lift = now + 0.35 + Math.random() * 0.35;
    }
    /* woda rusza chwilę po wysłaniu łodzi, żeby ta zdążyła zejść z mielizny */
    if (now - tideAt > 0.55) { const to = td.low ? 1 : 0; tideK += clamp(to - tideK, -dt / 0.9, dt / 0.9); }
    for (const v of views) if (v.lift && now >= v.lift) { v.lift = 0; if (v.mode === "water") { v.squash = now; for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283; particles.push({ type: "puff", x: v.x + Math.cos(a) * 34, y: v.y + Math.sin(a) * 18, vx: Math.cos(a) * 90, vy: Math.sin(a) * 50 - 20, r: 6 + Math.random() * 4, c: "#FFFFFF", t: now, life: 0.45 }); } } }
  }
  const bankCv = {};
  /* gotowe wersje obrazka: pod wodą (niebieskawa) i sylwetka piany */
  function bankImg(kind) {
    const im = DEK.mielizna;
    if (!im || !im.naturalWidth) return null;
    if (kind === "sucha") return im;
    if (bankCv[kind]) return bankCv[kind];
    const cv = document.createElement("canvas"), g = cv.getContext("2d");
    cv.width = im.naturalWidth; cv.height = im.naturalHeight;
    g.drawImage(im, 0, 0); g.globalCompositeOperation = "source-atop";
    g.fillStyle = kind === "piana" ? "#FFFFFF" : "rgba(70,196,190,0.2)"; g.fillRect(0, 0, cv.width, cv.height);
    return (bankCv[kind] = cv);
  }
  function drawBanks() {
    if (!state.tide || !state.level.banks) return;
    const k = tideK * tideK * (3 - 2 * tideK), im = bankImg("sucha");
    if (!im) return;
    state.level.banks.forEach((e, i) => {
      const x = (bx2(e.x - e.rx) + bx2(e.x + e.rx)) / 2, w = bx2(e.x + e.rx) - bx2(e.x - e.rx), y = by2(e.y), h = by2(e.y - e.ry) - by2(e.y + e.ry);
      const put = (img, s, dy, a) => { if (a <= 0.01) return; ctx.globalAlpha = a; ctx.save(); ctx.translate(x, y + dy); ctx.scale(i % 2 ? -s : s, s); ctx.drawImage(img, -w / 2, -h / 2, w, h); ctx.restore(); };
      const warn = state.tide.on && !state.tide.low && state.tide.left === 1 ? 0.1 + 0.1 * Math.sin(now * 5) : 0;
      put(bankImg("woda"), 0.91 + 0.012 * Math.sin(now * 1.4 + i), 5 * (1 - k), (0.74 + warn) * (1 - k));
      /* dwie obwódki piany rozchodzą się od brzegu piasku */
      for (let r = 0; r < 2; r++) { const q = (now * 0.35 + r * 0.5 + i * 0.3) % 1; put(bankImg("piana"), 0.94 + q * 0.09, 2, k * (1 - q) * 0.55); }
      put(im, 0.88 + 0.06 * k, 6 * (1 - k), k);
    });
    ctx.globalAlpha = 1;
  }
  /* łódź, która czeka na wodę: przygaszony kolor (dalej go widać), żeby od razu było wiadomo, czego nie klikać */
  const dryBoats = {};
  function dryBoat(b, d4) {
    const key = b.kind + "_" + b.color + "_" + d4;
    if (dryBoats[key]) return dryBoats[key];
    const f = A.frames[key], cv = document.createElement("canvas");
    cv.width = f[2]; cv.height = f[3];
    const g = cv.getContext("2d");
    g.drawImage(atlas, f[0], f[1], f[2], f[3], 0, 0, f[2], f[3]);
    const img = g.getImageData(0, 0, f[2], f[3]), d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const l = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
      d[i] = d[i] * 0.5 + (l * 0.45 + 84) * 0.5; d[i + 1] = d[i + 1] * 0.5 + (l * 0.45 + 76) * 0.5; d[i + 2] = d[i + 2] * 0.5 + (l * 0.45 + 64) * 0.5;
    }
    g.putImageData(img, 0, 0);
    return (dryBoats[key] = { cv, f });
  }
  /* wodowskaz między przyciskami: woda w kółku opada z każdą łodzią, cyfra mówi, ile łodzi do zmiany */
  function drawTideGauge() {
    const td = state.tide;
    if (!td || !td.on) return;
    const P = U.P, B = BTN.tow, x = spreadX(450), y = B.y, r = B.r, T_ = state.level.tide, pk = now - tidePulse;
    const s = pk >= 0 && pk < 0.45 ? 1 + 0.16 * Math.sin(pk / 0.45 * Math.PI) : td.left === 1 ? 1 + 0.035 * Math.sin(now * 7) : 1;
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
    U.roundChunky(0, 0, r, td.low ? P.butter : P.sky, false);
    const R = r - 13, lvl = td.low ? 1 - td.left / (T_.lo + 0.6) : (td.left + 0.35) / (T_.hi + 0.6);
    ctx.save(); ctx.beginPath(); ctx.arc(0, -3, R, 0, 7); ctx.clip();
    ctx.fillStyle = "#FFF1C4"; ctx.fillRect(-R, -R - 3, 2 * R, 2 * R);
    const top = -3 + R - 2 * R * clamp(lvl, 0.1, 0.92);
    ctx.fillStyle = "#1FA2F0"; ctx.beginPath(); ctx.moveTo(-R, R);
    for (let i = 0; i <= 10; i++) { const xx = -R + i * R / 5; ctx.lineTo(xx, top + Math.sin(i * 1.1 + now * 3) * 3); }
    ctx.lineTo(R, R); ctx.closePath(); ctx.fill();
    ctx.restore();
    U.title(String(td.left), 0, -4, 50, { sw: 13, depth: 5, fill: ["#FFFFFF", "#FFFFFF"] });
    ctx.restore();
    U.text(tr(td.low ? "Przypływ" : "Odpływ"), x, y + 64, 25, "#FFFFFF", { max: 130, stroke: P.ink, sw: 7 });
  }

  /* ---------- aktualizacja ---------- */
  /* Czas poziomu: od pierwszej wysłanej łodzi do wygranej. W kampanii okienka go zatrzymują. W poziomie dnia (ranking) idzie też
     w okienkach i po zejściu z gry w tło, bo inaczej można by pauzować i myśleć za darmo; stoi tylko w czasie reklamy. */
  const tykaj = (dt) => { if (state.sent > 0 && !won && (challenge ? !E.has("ad") : !E.top())) czas += dt; };
  let tykAt = 0, tykMs = 0;
  function tykDnia(ms) {
    const d = Date.now(), a = (ms - tykMs) / 1000, b = (d - tykAt) / 1000;
    if (tykMs && challenge && !adBusy()) tykaj(Math.max(0, b > a + 2 ? b : a));      // uśpiony telefon potrafi zatrzymać licznik klatek, wtedy liczy się zegar
    tykMs = ms; tykAt = d;
  }
  function update(dt) {
    if (!challenge) tykaj(dt);
    T.update(dt, now, exits);
    stepHint();
    if (state.tide) stepTide(dt);
    for (const v of views) {
      if (v.hid && v.b.seen) revealBoat(v);
      if (v.b.ice && v.meltAt === undefined && G.thaw(state, v.b) === 0) { v.meltAt = now; burst(v, "#DFF6FF", 16); sfx.reveal(); }
      if (v.b.lock !== undefined && v.freeAt === undefined && !G.chained(state, v.b)) { v.freeAt = now; burst(v, "#B8C2D3", 12); sfx.reveal(); }
      if (v.mode === "garage" && v.b.where === "water") { v.mode = "water"; v.emerge = now + 0.25; v.born = Math.min(v.born, now); }
      if (v.mode === "toBerth") {
        const k = clamp((now - v.t0) / v.path.dur, 0, 1);
        const at = atDist(v.path, ease(k) * v.path.total);
        v.x = at.x;
        v.y = at.y;
        if (k > 0) v.ang += wrap180(at.ang - v.ang) * Math.min(1, dt * 15);
        if (k > 0 && k < 0.96 && Math.random() < Math.min(1, 0.9 * dt * 60)) {
          const r = (v.ang * Math.PI) / 180, back_ = 34 * v.s / BOARD_S;
          foam(v.x - Math.cos(r) * back_, v.y + Math.sin(r) * back_);
        }
        v.s = v.s0 + (berthScale(v.b.kind) - v.s0) * clamp((k - 0.55) / 0.45, 0, 1);
        if (k >= 1) {
          v.mode = "berth";
          v.ang = 90;
          v.squash = now;
          v.settle = now;
          G.arrive(state, v.b.id);
          sfx.dock();
          buzz(10);
          particles.push({ type: "ring", x: v.x, y: BERTH_Y, t: now, life: 0.5 });
        }
      } else if (v.mode === "berth" && v.settle >= 0) {
        const t = now - v.settle;
        v.y = BERTH_Y - 20 * Math.exp(-t * 9) * Math.cos(t * 17);       // sprężyna: łódź wraca na miejsce z lekkim bujnięciem
        if (t > 0.7) { v.y = BERTH_Y; v.settle = -1; }
      } else if (v.mode === "full" && now > v.t0) {
        if (!v.turned) {                                                 // tyłem z cumy na tor
          v.vy += dt * 2400;
          v.y += v.vy * dt;
          if (v.y >= LANE_TOP - 2) { v.y = LANE_TOP; v.turned = true; v.vx = 240; v.squash = now; sfx.move(); }
        } else {
          v.vx += dt * 2600;
          if (pcView() && (v.x > spreadX(LANE_R) || v.sail)) {        // komputer: po prawej jest plaża, więc łódź skręca wodą w dół kadru
            v.sail = true; v.vx = Math.min(v.vx, 1250);
            const a = (v.ang * Math.PI) / 180;
            v.x += Math.cos(a) * v.vx * dt; v.y -= Math.sin(a) * v.vx * dt;
            v.ang = wrap180(v.ang) > -86 ? v.ang - (v.vx / 235) * dt * 57.3 : v.ang;      // ćwierć koła o promieniu 235
            if (v.y > PC.y0 + PC.h + 160) v.mode = "gone";
          } else {
          v.x += v.vx * dt;
          v.ang += wrap180(0 - v.ang) * Math.min(1, dt * 9);
          }
          if (Math.random() < Math.min(1, 0.9 * dt * 60)) { const a = (v.ang * Math.PI) / 180; foam(v.x - Math.cos(a) * 48, v.y + Math.sin(a) * 48); }
          if (v.x > Math.max(W, viewX1()) + 180) v.mode = "gone";
        }
      }
    }
    stepParade();
    updateFx(dt);
  }
  function updateFx(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      if (now - p.t > p.life) { particles.splice(i, 1); if (p.type === "rakieta") boom(p.x, p.y1, p.col); continue; }
      if (p.type === "conf") { p.vy += 900 * dt; p.vx *= Math.pow(0.985, dt * 60); p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.spin * dt; }
      else if (p.type === "iskra") { const damp = Math.pow(0.93, dt * 60); p.vx *= damp; p.vy = p.vy * damp + 260 * dt; p.x += p.vx * dt; p.y += p.vy * dt; }
      else if (p.type === "puff") { const damp = Math.pow(0.9, dt * 60); p.vx *= damp; p.vy *= damp; p.x += p.vx * dt; p.y += p.vy * dt; }
    }
    texts = texts.filter((t) => now - t.t < 1.1);
  }

  /* ---------- rysowanie ---------- */
  function round(x, y, w, h, r, g) {
    g = g || ctx;
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }
  function label(text, x, y, size, color, stroke, sw) {
    ctx.font = U.font(size);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    if (stroke) { ctx.lineJoin = "round"; ctx.lineWidth = sw || size * 0.2; ctx.strokeStyle = stroke; ctx.strokeText(text, x, y); }
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }
  function button(x, y, r, top, rim, pressed) {
    ctx.fillStyle = "rgba(20,50,100,0.28)";
    ctx.beginPath(); ctx.arc(x, y + 9, r, 0, 7); ctx.fill();
    ctx.fillStyle = rim;
    ctx.beginPath(); ctx.arc(x, y + (pressed ? 6 : 0), r, 0, 7); ctx.fill();
    const g = ctx.createLinearGradient(0, y - r, 0, y + r);
    g.addColorStop(0, top[0]); g.addColorStop(1, top[1]);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y - 4 + (pressed ? 6 : 0), r - 7, 0, 7); ctx.fill();
  }
  function badge(x, y, text, color) {
    ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(x, y, 28, 0, 7); ctx.fill();
    ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, 23, 0, 7); ctx.fill();
    label(text, x, y + 1, 28, "#fff");
  }
  /* garaż: rysowany w kolejności „od tyłu” razem z łodziami, zawsze po łodzi stojącej w jego bramie (przykrywa jej rufę) */
  const SEASON_ZIMA = () => ICE();
  function garageSortY(g) {
    const body = g.body;
    let y = Math.max(by2(body[1]), by2(body[3]));
    for (const v of views) if (v.b.gar === g.id && (v.mode === "water" || v.mode === "garage")) y = Math.max(y, v.y + 0.5);
    return y;
  }
  function drawGarage(g) {
    const f = GZ && GZ.frames[g.kind + "_" + g.dir + "_" + (SEASON_ZIMA() ? "zima" : "lato")];
    const x = bx2(g.x), y = by2(g.y), s = BOARD_S * zoom * (A.ppu / GZ.ppu);
    if (f && garImg.complete && garImg.naturalWidth) ctx.drawImage(garImg, f[0], f[1], f[2], f[3], x - f[4] * s, y - f[5] * s, f[2] * s, f[3] * s);
    /* licznik łodzi czekających w środku: biały krążek na dachu */
    const left = G.garageLeft(state, g.id);
    if (left > 0) {
      const b = g.body, cx = bx2((b[0] + b[2]) / 2), cy = by2((b[1] + b[3]) / 2) - 40 * zoom, R = 24 * zoom;
      const pulse = g.bumpAt !== undefined && now - g.bumpAt < 0.35 ? 1 + Math.sin((now - g.bumpAt) / 0.35 * Math.PI) * 0.25 : 1;
      ctx.save(); ctx.translate(cx, cy); ctx.scale(pulse, pulse);
      ctx.fillStyle = "#2B2F6B"; ctx.beginPath(); ctx.arc(0, 0, R + 4 * zoom, 0, 7); ctx.fill();
      ctx.fillStyle = "#FFFFFF"; ctx.beginPath(); ctx.arc(0, 0, R, 0, 7); ctx.fill();
      label(String(left), 0, 1 * zoom, 30 * zoom, "#2B2F6B");
      ctx.restore();
    }
  }
  function drawBoats() {
    const gars = (state.level.garages || []).map((g) => ({ gar: g, y: garageSortY(g) }));
    const list = views.filter((v) => v.mode !== "gone" && v.mode !== "garage").concat(gars).sort((a, b) => a.y - b.y);
    for (const v of list) {
      if (v.gar) { drawGarage(v.gar); continue; }
      const b = v.b;
      let x = v.x, y = v.y, s = v.s, kx = 1, ky = 1, rot = 0;
      if (now < v.born) continue;
      const age = now - v.born;
      if (age < 0.4) s *= back(age / 0.4);
      if (v.squash >= 0 && now - v.squash < 0.34) {
        const t = (now - v.squash) / 0.34, w = Math.sin(t * Math.PI * 2) * (1 - t) * 0.17;
        kx = 1 + w; ky = 1 - w;
      }
      if (v.bump >= 0 && now - v.bump < 0.2) {                        // kuknięcie łodzi, gdy ktoś na nią wskoczy
        const t = (now - v.bump) / 0.2;
        ky *= 1 - Math.sin(t * Math.PI) * 0.05;
        kx *= 1 + Math.sin(t * Math.PI) * 0.03;
      }
      if (v.shake >= 0 && now >= v.shake && now - v.shake < 0.34) {
        const t = (now - v.shake) / 0.34, w = Math.sin(t * Math.PI * 3) * (1 - t) * 18;
        x += v.sx * w; y += v.sy * w;
        rot += Math.sin(t * Math.PI * 4) * (1 - t) * 0.05;
      }
      if (v.emerge !== undefined && now - v.emerge < 0.45) {              // wysuwa się z garażu: z ciemnego wnętrza do bramy
        /* najpierw czeka w środku (poprzednia łódź musi odpłynąć z bramy), potem wysuwa się dziobem naprzód */
        const e = 1 - Math.pow(1 - Math.max(0, now - v.emerge) / 0.45, 3), back = (1 - e) * G.KINDS[b.kind].len * G.SCALE * 0.5;
        const d = b.dir;
        x -= (d === 0 ? 1 : d === 180 ? -1 : 0) * (bx2(back) - bx2(0));
        y -= (d === 90 ? 1 : d === 270 ? -1 : 0) * (by2(back) - by2(0));
      }
      /* na jedną łódź przed odpływem te, które utkną, pulsują: w gęstej flocie piasku pod nimi nie widać */
      const soon = state.tide && state.tide.on && !state.tide.low && state.tide.left === 1 ? 0.32 + 0.32 * Math.sin(now * 5) : 0;
      const dry = b.bank && v.mode === "water" ? Math.max(tideK, soon) : 0;
      if (v.mode === "water") {                                        // łódź kołysze się na wodzie (na piasku stoi przechylona)
        const fl = b.sand ? 1 - tideK : 1;
        y += Math.sin(now * 2 + b.id * 2.3) * 1.8 * fl;
        rot += Math.sin(now * 1.7 + b.id * 1.9) * 0.022 * fl + (1 - fl) * (b.id % 2 ? 0.045 : -0.045);
      } else if (v.mode === "berth") {
        y += Math.sin(now * 2.4 + b.id) * 1.2;
        rot += Math.sin(now * 2 + b.id) * 0.015;
      }
      /* sprite jest w czterech kierunkach; zakręty to obrót kadru o resztę do najbliższego z nich */
      const a = ((v.ang % 360) + 360) % 360, d4 = (Math.round(a / 90) % 4) * 90, res = wrap180(a - d4);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot - (res * Math.PI) / 180);
      if (v.hov) { kx *= 1 + 0.07 * v.hov; ky *= 1 + 0.07 * v.hov; }       // komputer: łódź pod kursorem lekko się podnosi
      ctx.scale(kx, ky);
      if (towMode && v.mode === "water") {
        if (pcView()) { ctx.save(); ctx.globalAlpha = 0.75 + 0.25 * Math.sin(now * 8); U.glowS(0, -8, 84, "rgba(255,226,90,1)", "rgba(255,206,40,0)"); ctx.restore(); }
        else {
          ctx.fillStyle = "rgba(255,196,0," + (0.35 + 0.2 * Math.sin(now * 8)) + ")";
          ctx.beginPath(); ctx.ellipse(0, -10, 50, 40, 0, 0, 7); ctx.fill();
        }
      }
      if (v.hid) mysteryBoat(b.kind, d4, s);
      else {
        /* komputer: łódź w zatoczce stoi niżej niż nabrzeże, więc jej cień kończy się na wodzie, a nie na kamieniu */
        const wZat = pcView() && v.y < 1004 && d4 === 90 && Math.abs(res) < 12 && (v.mode === "berth" || v.mode === "toBerth" || v.mode === "full");
        if (wZat) { ctx.save(); ctx.beginPath(); ctx.rect(-46 - rot * 90, 780 - y, 91, 500); ctx.clip(); }
        if (dry < 1) sprite(b.kind + "_" + b.color + "_" + d4, 0, 0, s);
        if (wZat) ctx.restore();
        if (dry > 0) { const db = dryBoat(b, d4), f = db.f; ctx.globalAlpha = dry; ctx.drawImage(db.cv, 0, 0, f[2], f[3], -f[4] * s, -f[5] * s, f[2] * s, f[3] * s); ctx.globalAlpha = 1; }
        const rk = v.revealAt >= 0 ? (now - v.revealAt) / 0.3 : 1;
        if (rk < 1) { ctx.globalAlpha = 1 - rk; mysteryBoat(b.kind, d4, s, true); ctx.globalAlpha = 1; }
      }
      if ((v.mode === "berth" || v.mode === "full") && v.seats > 0) crew(b, d4, s, v.seats);
      /* lód i łańcuch: nakładka, która po odblokowaniu rośnie i znika */
      if (PZ && (v.mode === "water" || v.mode === "toBerth")) {
        const over = (name, at) => {
          const k = at === undefined ? 0 : (now - at) / 0.35;
          if (k >= 1) return;
          const f = PZ.frames[name + "_" + b.kind + "_" + d4];
          if (!f || !pzImg.complete || !pzImg.naturalWidth) return;
          const ss = s * (1 + k * 0.25);
          /* lód półprzezroczysty: kolor łodzi musi być widać (od niego zależy cała gra) */
          ctx.globalAlpha = (1 - k) * (name === "lod" ? 0.72 : 1);
          ctx.drawImage(pzImg, f[0], f[1], f[2], f[3], -f[4] * ss, -f[5] * ss, f[2] * ss, f[3] * ss);
          ctx.globalAlpha = 1;
        };
        if (b.ice) over("lod", v.meltAt);
        if (b.lock !== undefined) over("lancuch", v.freeAt);
      }
      ctx.restore();
      if (v.mode === "water") boatBadge(v, x, y);
    }
  }
  /* znaczek nad łodzią: licznik lodu, kłódka łańcucha albo klucz (kolor krążka łączy klucz z jego kłódką) */
  function boatBadge(v, x, y) {
    const b = v.b, R = 22 * zoom;
    let kind = null, col = null, n = 0;
    if (b.ice && v.meltAt === undefined) { kind = "ice"; n = G.thaw(state, b); }
    else if (b.lock !== undefined && v.freeAt === undefined) { kind = "lock"; col = CHAIN_COL[b.lock % 3]; }
    else if (b.key !== undefined) { kind = "key"; col = CHAIN_COL[b.key % 3]; }
    if (!kind) return;
    const bx = x, by = y - 34 * zoom + Math.sin(now * 3 + b.id) * 2 * zoom;
    ctx.save();
    ctx.translate(bx, by);
    if (kind === "ice") {
      ctx.fillStyle = "#2B2F6B"; ctx.beginPath(); ctx.arc(0, 0, R + 4 * zoom, 0, 7); ctx.fill();
      ctx.fillStyle = "#BFEFFF"; ctx.beginPath(); ctx.arc(0, 0, R, 0, 7); ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.7)"; ctx.beginPath(); ctx.arc(-R * 0.3, -R * 0.35, R * 0.35, 0, 7); ctx.fill();
      label(String(n), 0, 1 * zoom, 28 * zoom, "#2B2F6B");
    } else {
      ctx.fillStyle = "#2B2F6B"; ctx.beginPath(); ctx.arc(0, 0, R + 4 * zoom, 0, 7); ctx.fill();
      ctx.fillStyle = col; ctx.beginPath(); ctx.arc(0, 0, R, 0, 7); ctx.fill();
      if (kind === "lock") I.lock(0, -1 * zoom, 15 * zoom); else I.key(0, 0, 15 * zoom);
    }
    ctx.restore();
  }
  /* chmurka drobinek wokół łodzi (pęknięty lód, spadający łańcuch) */
  function burst(v, col, n) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      particles.push({ type: "puff", x: v.x + Math.cos(a) * 30, y: v.y - 12 + Math.sin(a) * 18, vx: Math.cos(a) * 150, vy: Math.sin(a) * 90 - 50,
        r: 7 + Math.random() * 6, c: i % 3 ? "#FFFFFF" : col, t: now, life: 0.45 + Math.random() * 0.15 });
    }
  }
  /* zakryta łódź: ten sam kształt w jasnej szarości (strzałka zostaje, bo kierunek trzeba znać) i znak zapytania */
  /* wydajność (21.12): wszystkie szare łodzie powstają naraz na jednym płótnie i z jednym odczytem pikseli (odczyt dla każdej
     łodzi osobno zatrzymywał Redmi na ok. sekundę przy pierwszym wejściu w poziom z „?”) */
  let greyAll = null;
  function greyBoat(kind, d4) {
    if (!greyAll) {
      const keys = Object.keys(A.frames).filter((k) => /_niebieski_(0|90|180|270)$/.test(k)), at = {};
      let w = 0, x = 0, y = 0, row = 0;
      for (const k of keys) { const q = A.frames[k]; if (x + q[2] + 4 > 1400) { x = 0; y += row; row = 0; } at[k] = [x + 2, y + 2]; x += q[2] + 4; row = Math.max(row, q[3] + 4); w = Math.max(w, x); }
      const cv = document.createElement("canvas"); cv.width = w; cv.height = y + row;
      const g = cv.getContext("2d");
      for (const k of keys) { const q = A.frames[k]; g.drawImage(atlas, q[0], q[1], q[2], q[3], at[k][0], at[k][1], q[2], q[3]); }
      const img = g.getImageData(0, 0, cv.width, cv.height), d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        if (!d[i + 3]) continue;
        const l = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2], v = 120 + l * 0.52;
        d[i] = v * 0.9; d[i + 1] = v * 0.95; d[i + 2] = Math.min(255, v * 1.08);
      }
      const out = document.createElement("canvas"); out.width = cv.width; out.height = cv.height;
      out.getContext("2d").putImageData(img, 0, 0);
      out.__still = true;
      greyAll = { cv: out, at };
    }
    const k = kind + "_niebieski_" + d4;
    return { cv: greyAll.cv, f: A.frames[k], at: greyAll.at[k] };
  }
  function mysteryBoat(kind, d4, s, noMark) {
    const gb = greyBoat(kind, d4), f = gb.f;
    ctx.drawImage(gb.cv, gb.at[0], gb.at[1], f[2], f[3], -f[4] * s, -f[5] * s, f[2] * s, f[3] * s);
    if (noMark) return;
    /* znak na rufie, żeby nie zasłaniał strzałki */
    const k = s / BOARD_S, back_ = d4 === 0 || d4 === 180 ? f[2] * s * 0.27 : f[3] * s * 0.22;
    const x = d4 === 0 ? -back_ : d4 === 180 ? back_ : 0, y = -14 * k + (d4 === 90 ? back_ : d4 === 270 ? -back_ * 0.75 : 0);
    /* wydajność (20.12): cień, kółko i „?” jako jedna pieczątka (wcześniej trzy operacje na każdą łódź) */
    U.put("znak?", 40, 44, (g) => {
      g.fillStyle = "rgba(40,60,100,0.25)"; g.beginPath(); g.arc(0, 3, 18, 0, 7); g.fill();
      g.fillStyle = "#FFFFFF"; g.beginPath(); g.arc(0, 0, 18, 0, 7); g.fill();
      g.font = U.font(26); g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#7C8DB5"; g.fillText("?", 0, 1.5);
    }, x, y, k);
  }
  /* załoga na pokładzie: z każdym marynarzem przybywa główka w kolorze łodzi (widać, jak łódź się zapełnia) */
  function crew(b, d4, s, n) {
    const f = A.frames[b.kind + "_" + b.color + "_" + d4];
    if (!f) return;
    const w = f[2] * s, h = f[3] * s, left = -f[4] * s, top = -f[5] * s;
    /* duże łodzie prototypu koła (capx × pojemność): kropek tyle, co w zwykłej łodzi, zapełniają się proporcjonalnie */
    const cx_ = state.level.capx || 1;
    n = Math.ceil(n / cx_);
    const vert = d4 === 90 || d4 === 270, cap = b.cap / cx_, rows = Math.ceil(cap / 2);
    const col = A.colors[b.color];
    for (let i = 0; i < n; i++) {
      const r = Math.floor(i / 2), c = i % 2, t = (r + 0.5) / rows;
      let x, y;
      if (vert) { x = (c - 0.5) * w * 0.3; y = top + h * (0.24 + 0.5 * (d4 === 90 ? t : 1 - t)); }
      else { x = left + w * (0.22 + 0.52 * (d4 === 0 ? 1 - t : t)); y = top + h * (0.38 + c * 0.2); }
      U.put("crew|" + col, 16, 17, (g) => {
        g.fillStyle = "rgba(20,30,60,0.35)"; g.beginPath(); g.arc(0, 1.5, 6.6, 0, 7); g.fill();
        g.fillStyle = col; g.beginPath(); g.arc(0, 0, 6, 0, 7); g.fill();
        g.fillStyle = "rgba(255,255,255,0.75)"; g.beginPath(); g.arc(-2, -2.2, 2, 0, 7); g.fill();
      }, x, y);
    }
  }
  /* cumy jako zamknięte bloki z granatowym obrysem (jak reszta UI): woda z głębią, złota VIP, zamknięte „za reklamę” z ikoną filmu */
  /* wydajność (20.12): kafel cumy (cień, obrys, rama, woda) się nie zmienia, więc rysujemy go raz na typ do osobnego płótna
     w 2× gęstości i dalej tylko wklejamy; ruszają się tylko dwie falki, zbierane z wszystkich cum w jedną linię (berthWaves) */
  const tileCache = {};
  let berthWaves = null;
  function berthTile(x, type) {
    if (pcView()) { slip(x, type); return; }
    const X = x - 50, Y = 784, Wt = 100, Ht = 188;
    let c = tileCache[type];
    if (!c) {
      c = tileCache[type] = document.createElement("canvas");
      c.width = (Wt + 8) * 2; c.height = (Ht + 12) * 2;
      const g = c.getContext("2d"); g.scale(2, 2); g.translate(-(X - 4), -(Y - 4));
      berthBody(g, X, Y, Wt, Ht, type);
      c.__still = true;
    }
    ctx.drawImage(c, X - 4, Y - 4, Wt + 8, Ht + 12);
    if (type === "open") {
      const ix = X + 9, iy = Y + 14, iw = Wt - 18, ih = Ht - 26, own = !berthWaves;
      if (own) { berthWaves = true; ctx.beginPath(); }
      for (let k = 0; k < 2; k++) {
        const wy = iy + ih * (0.45 + k * 0.3) + Math.sin(now * 1.6 + x * 0.05 + k * 2) * 3, wx = ix + iw * (k ? 0.58 : 0.42);
        ctx.moveTo(wx - 13, wy); ctx.quadraticCurveTo(wx - 6, wy - 5, wx, wy); ctx.quadraticCurveTo(wx + 6, wy + 5, wx + 13, wy);
      }
      if (own) { berthWaves = null; ctx.strokeStyle = "rgba(255,255,255,0.45)"; ctx.lineWidth = 3; ctx.lineCap = "round"; ctx.stroke(); }
    }
  }
  /* KOMPUTER: cuma to zatoczka wycięta w kamiennym nabrzeżu i otwarta na dolną wodę. Kamera patrzy lekko z dołu, więc widać tylną
     ścianę zatoczki, a woda w środku leży na poziomie zatoki. Zamknięta cuma jest zakryta deskami. */
  function slip(x, type) {
    const key = "pc" + type + Math.round(x), X = x - 72, Y = 766, Wt = 144, Ht = 300;
    let c = tileCache[key];
    if (!c) {
      const q = Math.max(1, Math.min(2.5, scale));
      c = tileCache[key] = document.createElement("canvas");
      c.width = Math.ceil(Wt * q); c.height = Math.ceil(Ht * q); c.__still = true;
      const g = c.getContext("2d"); g.scale(q, q); g.translate(-X, -Y);
      slipBody(g, x, type);
    }
    ctx.drawImage(c, X, Y, Wt, Ht);
  }
  /* kamień i deski zatoczek w świetle danego świata (noc, fiord, zachód…) */
  const PC_KAMIEN = { noc: "#8796D6", fiord: "#B4BCEB", mgla: "#C6CBC8", zachod: "#FFDCCB", zloto: "#FFF0D0", rybacy: "#FFF0DA" };
  function slipSwiatlo(g, x) {
    const k = PC_KAMIEN[LOOK]; if (!k) return;
    const cv = g.canvas, kop = document.createElement("canvas"); kop.width = cv.width; kop.height = cv.height; kop.getContext("2d").drawImage(cv, 0, 0);
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = "multiply"; g.fillStyle = k; g.fillRect(0, 0, cv.width, cv.height);
    g.globalCompositeOperation = "destination-in"; g.drawImage(kop, 0, 0); g.restore();
  }
  function slipBody(g, x, type) {
    const top = 794, wallH = 40, wl = top + wallH, front = 960, sea = 1014, hw = 45, gold = type === "vip";
    const U_ = (h, t, b, r) => { g.beginPath(); g.moveTo(x - h, b); g.lineTo(x - h, t + r); g.arcTo(x - h, t, x - h + r, t, r); g.lineTo(x + h - r, t); g.arcTo(x + h, t, x + h, t + r, r); g.lineTo(x + h, b); g.closePath(); };
    /* kamienna obwódka na nabrzeżu, z cieniem od słońca z lewej */
    g.save(); g.beginPath(); g.rect(x - 72, 760, 144, front + 5 - 760); g.clip();
    g.fillStyle = "rgba(90,60,70,0.20)"; U_(hw + 15, top - 11, front + 40, 26); g.fill();
    g.fillStyle = gold ? "#D9930F" : "#C9B8B2"; U_(hw + 12, top - 12, front + 40, 24); g.fill();
    let k = g.createLinearGradient(0, top - 14, 0, front);
    k.addColorStop(0, gold ? "#FFE98A" : "#FFFBF7"); k.addColorStop(1, gold ? "#FFC93A" : "#EEE2DB");
    g.fillStyle = k; U_(hw + 12, top - 15, front + 40, 24); g.fill();
    g.restore();
    if (type === "locked") {
      /* deski na zamkniętej zatoczce: widać, że pod spodem jest miejsce na łódź */
      g.save(); U_(hw, top - 2, front - 6, 14); g.clip();
      g.fillStyle = "#6E4426"; g.fillRect(x - hw, top - 4, hw * 2, 190);
      const n = 5, h = (front - 6 - top + 2) / n;
      for (let i = 0; i < n; i++) {
        const y = top - 2 + i * h, d = g.createLinearGradient(0, y, 0, y + h);
        d.addColorStop(0, "#E0A874"); d.addColorStop(0.2, i % 2 ? "#CB8D59" : "#D29762"); d.addColorStop(1, "#B4763F");
        g.fillStyle = d; round(x - hw + 2, y + 1.5, hw * 2 - 4, h - 3, 7, g); g.fill();
        g.fillStyle = "rgba(80,45,20,0.45)";
        for (const s of [-1, 1]) { g.beginPath(); g.arc(x + s * (hw - 11), y + h / 2, 2.6, 0, 7); g.fill(); }
      }
      g.restore(); slipSwiatlo(g, x);
      return;
    }
    /* tylna ściana */
    g.save(); U_(hw, top, sea, 14); g.clip();
    k = g.createLinearGradient(0, top, 0, wl + 4);
    k.addColorStop(0, gold ? "#B97A12" : "#A79A9E"); k.addColorStop(0.7, gold ? "#8E5B0C" : "#8A8290"); k.addColorStop(1, "#4F6E8E");
    g.fillStyle = k; g.fillRect(x - hw, top, hw * 2, wallH + 6);
    g.strokeStyle = "rgba(60,50,70,0.22)"; g.lineWidth = 2;
    g.beginPath(); g.moveTo(x - hw, top + 21); g.lineTo(x + hw, top + 21); g.moveTo(x - 14, top); g.lineTo(x - 14, top + 21); g.moveTo(x + 18, top + 21); g.lineTo(x + 18, wl); g.stroke();
    g.restore();
    slipSwiatlo(g, x);
    /* woda: prawdziwy kawałek zatoki spod muru, przy ujściu przechodzi w nią bez szwu */
    const w = document.createElement("canvas"), WW = 100, HH = 250; w.width = WW * 2; w.height = HH * 2;
    const m = w.getContext("2d"); m.scale(2, 2);
    if (pcImg && pcImg.naturalWidth) {
      const iw = pcImg.naturalWidth, ih = pcImg.naturalHeight, x0 = viewX0(), vw = viewX1() - x0, sg = PC.seg[3], ky = (sg[1] - sg[0]) * ih / (sg[3] - sg[2]);
      m.drawImage(pcImg, (x - WW / 2 - x0) / vw * iw, sg[0] * ih + 70 * ky, WW / vw * iw, HH * ky, 0, 0, WW, HH);
    } else { m.fillStyle = "#2F9BE8"; m.fillRect(0, 0, WW, HH); }
    m.globalCompositeOperation = "destination-out";
    k = m.createLinearGradient(0, sea - wl - 2, 0, sea - wl + 34); k.addColorStop(0, "rgba(0,0,0,0)"); k.addColorStop(1, "rgba(0,0,0,1)");
    m.fillStyle = k; m.fillRect(0, sea - wl - 2, WW, HH);
    g.save(); g.beginPath(); g.rect(x - hw, wl, hw * 2, 260); g.clip();
    g.drawImage(w, x - WW / 2, wl, WW, HH);
    k = g.createLinearGradient(x - hw, 0, x + hw, 0); k.addColorStop(0, "rgba(8,50,120,0.46)"); k.addColorStop(0.3, "rgba(8,50,120,0.10)"); k.addColorStop(1, "rgba(8,50,120,0.02)");
    g.fillStyle = k; g.fillRect(x - hw, wl, hw * 2, sea - wl);
    k = g.createLinearGradient(0, wl, 0, wl + 40); k.addColorStop(0, "rgba(8,50,120,0.40)"); k.addColorStop(1, "rgba(8,50,120,0)");
    g.fillStyle = k; g.fillRect(x - hw, wl, hw * 2, 42);
    /* piana przy murze */
    g.strokeStyle = "rgba(255,255,255,0.85)"; g.lineWidth = 4; g.lineCap = "round"; g.beginPath(); g.moveTo(x - hw, wl + 1);
    for (let i = 1; i <= 6; i++) g.quadraticCurveTo(x - hw + (i - 0.5) * 15, wl + (i % 2 ? 4 : -2), x - hw + i * 15, wl + 1);
    g.stroke(); g.restore();
    /* drewniane odbijacze po obu stronach ujścia */
    for (const s of [-1, 1]) {
      const px = x + s * (hw + 5);
      g.fillStyle = "rgba(255,255,255,0.55)"; g.beginPath(); g.ellipse(px, sea + 8, 15, 5, 0, 0, 7); g.fill();
      k = g.createLinearGradient(px - 9, 0, px + 9, 0); k.addColorStop(0, "#C77F4C"); k.addColorStop(0.45, "#A8623A"); k.addColorStop(1, "#7A4226");
      g.fillStyle = k; round(px - 9, front - 20, 18, sea - front + 28, 6, g); g.fill();
      g.fillStyle = "#E3A878"; g.beginPath(); g.ellipse(px, front - 18, 9, 5.5, 0, 0, 7); g.fill();
      g.fillStyle = "#F4E4C8"; g.fillRect(px - 9.5, front + 2, 19, 5); g.fillRect(px - 9.5, front + 10, 19, 5);
    }
  }
  function berthBody(ctx, X, Y, Wt, Ht, type) {
    const UP = U.P, rr = (a, b, c_, d, e) => round(a, b, c_, d, e, ctx);
    const frame = type === "vip" ? UP.butter : type === "locked" ? UP.grey : ["#FFFFFF", "#E4EEF8", "#B9CCE0"];
    /* cień i obrys */
    ctx.fillStyle = "rgba(28,39,102,0.18)"; rr(X + 2, Y + 7, Wt, Ht, 26); ctx.fill();
    ctx.fillStyle = UP.outline; rr(X - 3, Y - 3, Wt + 6, Ht + 6, 28); ctx.fill();
    /* rama z lekkim połyskiem u góry */
    const gf = ctx.createLinearGradient(0, Y, 0, Y + Ht);
    gf.addColorStop(0, frame[0]); gf.addColorStop(1, frame[1]);
    ctx.fillStyle = gf; rr(X, Y, Wt, Ht, 25); ctx.fill();
    if (type !== "vip") { ctx.fillStyle = "rgba(255,255,255,0.45)"; rr(X + 8, Y + 4, Wt - 16, 8, 4); ctx.fill(); }
    /* środek: woda (zwykła i VIP) albo zamknięta płyta */
    const ix = X + 9, iy = Y + 14, iw = Wt - 18, ih = Ht - 26;
    if (type === "locked") {
      ctx.fillStyle = "#C9D1E3"; rr(ix, iy, iw, ih, 17); ctx.fill();
      ctx.fillStyle = "rgba(28,39,102,0.10)"; rr(ix, iy, iw, 10, 8); ctx.fill();
      return;
    }
    const gw = ctx.createLinearGradient(0, iy, 0, iy + ih);
    if (type === "vip") { gw.addColorStop(0, "#FFF4B8"); gw.addColorStop(1, "#FFE27A"); }
    else { gw.addColorStop(0, "#2A97E6"); gw.addColorStop(1, "#4CC6F7"); }
    ctx.fillStyle = gw; rr(ix, iy, iw, ih, 17); ctx.fill();
    /* cień krawędzi nabrzeża na wodzie (falki rysuje berthTile, bo się ruszają) */
    ctx.fillStyle = type === "vip" ? "rgba(196,114,0,0.16)" : "rgba(10,50,110,0.18)"; rr(ix, iy, iw, 12, 9); ctx.fill();
  }
  function drawBerths() {
    /* ostatnia wolna cuma pulsuje na pomarańczowo: teraz trzeba pomyśleć, którą łódź tam posłać */
    const free = state.berths.filter((b) => b.type === "open" && b.boat === null);
    const lastFree = free.length === 1 && state.berths.some((b) => b.type === "open" && b.boat !== null) ? free[0] : null;
    /* najpierw same kafle i falki (falki wszystkich cum jedną linią), potem dodatki na wierzchu */
    berthWaves = true; ctx.beginPath();
    state.berths.forEach((berth, i) => { if (berth.type !== "vip") berthTile(berthX(i), berth.type === "locked" ? "locked" : "open"); });
    berthWaves = null;
    ctx.save(); ctx.strokeStyle = "rgba(255,255,255,0.45)"; ctx.lineWidth = 3; ctx.lineCap = "round"; ctx.stroke(); ctx.restore();
    state.berths.forEach((berth, i) => {
      const x = berthX(i);
      /* złota cuma wyskakuje dopiero pod łódź z holownika i znika, gdy ta odpłynie */
      if (berth.type === "vip") {
        if (berth.boat === null) { vipAt = 0; return; }
        if (!vipAt) vipAt = now;
        const k = clamp((now - vipAt) / 0.35, 0, 1), sc = k < 1 ? 0.4 + 0.6 * (1 + 2.2 * Math.pow(k - 1, 3) + 1.2 * Math.pow(k - 1, 2)) : 1;
        ctx.save(); ctx.translate(x, BERTH_Y); ctx.scale(sc, sc); ctx.translate(-x, -BERTH_Y);
        berthTile(x, "vip"); ctx.restore();
        return;
      }
      if (berth === lastFree && !E.top()) {
        const p = 0.5 + 0.5 * Math.sin(now * 6);
        ctx.strokeStyle = "rgba(255,140,0," + (0.55 + 0.4 * p) + ")";
        ctx.lineWidth = 7 + p * 3;
        if (pcView()) { ctx.beginPath(); ctx.moveTo(x - 50, 1000); ctx.lineTo(x - 50, 810); ctx.arcTo(x - 50, 788, x - 28, 788, 22); ctx.lineTo(x + 28, 788); ctx.arcTo(x + 50, 788, x + 50, 810, 22); ctx.lineTo(x + 50, 1000); ctx.stroke(); }
        else { round(x - 48, 786, 96, 184, 22); ctx.stroke(); }
        label(tr("ostatnia"), x, BERTH_Y + 2, 21, "#FF8A00", "#fff", 5);
      }
      if (berth.type === "vip" && berth.boat === null) {
        I.star(x, BERTH_Y - 34, 20, "#FFC21A", "#C47200");
        U.title("VIP", x, BERTH_Y + 14, 34, { sw: 9, depth: 4, fill: ["#FFFFFF", "#FFE27A"] });
      }
      if (berth.type === "locked") {
        /* film = otwierasz za obejrzenie reklamy */
        const bob = Math.sin(now * 2.4 + i) * 3, BERTH_Y = pcView() ? 872 : 876;      // na komputerze środek desek leży wyżej niż środek cumy
        if (!META.isUnlocked("berth")) { I.lock(x, BERTH_Y + 2, 26); return; }      // jeszcze nie do otwarcia: kłódka zamiast obietnicy reklamy
        /* sama ikona 3D z miękkim cieniem; granatowa podkładka z czasów płaskiej ikony wystawała spod niej jak źle wycięte tło (Rafał 19.12) */
        ctx.fillStyle = "rgba(28,39,102,0.18)"; ctx.beginPath(); ctx.ellipse(x, BERTH_Y + 2 + bob * 0.3, 24 - bob * 0.6, 6, 0, 0, 7); ctx.fill();
        /* gracz ma cumę w zapasie: kafel bierze ją, a nie reklamę, więc tak też wygląda */
        const own = META.has("berth");
        if (own) I.berth(x, BERTH_Y - 21 + bob, 26); else I.video(x, BERTH_Y - 21 + bob, 24);
        const film = !own && !window.AHOY.bezReklam;                  // wersja bez reklam otwiera cumę od razu, więc nie zapowiada reklamy
        U.title("+1", x, BERTH_Y + (own || film ? 30 : 42), 32, { sw: 9, depth: 4, fill: ["#FFFFFF", "#FFE45C"] });
        if (film) U.title(tr("REKLAMA"), x, BERTH_Y + 70, tr("REKLAMA").length <= 3 ? 24 : 17, { sw: 6, depth: 3, max: 84, fill: ["#FFFFFF", "#E8F0FF"] });
      }
    });
  }
  function drawBubbles() {
    for (const v of views) {
      if (v.mode !== "berth") continue;
      const left = v.b.cap - v.seats;
      if (left <= 0) continue;
      const t = v.pop >= 0 ? clamp((now - v.pop) / 0.18, 0, 1) : 1;
      const k = 1 + (1 - t) * 0.35;
      ctx.save();
      ctx.translate(v.x, BERTH_Y + 100);
      ctx.scale(k, k);
      ctx.fillStyle = "#fff"; round(-34, -24, 68, 48, 20); ctx.fill();
      ctx.fillStyle = A.colors[v.b.color]; round(-29, -19, 58, 38, 16); ctx.fill();
      label(String(left), 0, 2, 28, "#fff", "rgba(0,0,0,0.35)", 5);
      ctx.restore();
    }
  }
  /* biegnący marynarze: kroki co klatkę, na końcu skok z rękami w górze prosto do łodzi */
  function drawHoppers() {
    const list = [];
    for (const h of hoppers) {
      const k = clamp((now - h.t) / h.dur, 0, 1);
      const pts = h.pts;
      const jumpFrom = 0.78;
      let x, y, pose, lift = 0;
      /* ostatni odcinek to skok do łodzi, wcześniejsze to bieg (ścieżka z koła ma o punkt więcej: mostek) */
      const N = pts.length, J = N - 2;
      if (k < jumpFrom) {
        let d = (k / jumpFrom) * (h.len - Math.hypot(pts[N - 1][0] - pts[J][0], pts[N - 1][1] - pts[J][1]));
        let i = 1;
        for (; i < J + 1; i++) { const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); if (d <= l) break; d -= l; }
        i = Math.min(i, J);
        const a = pts[i - 1], b = pts[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, t = clamp(d / l, 0, 1);
        x = a[0] + (b[0] - a[0]) * t; y = a[1] + (b[1] - a[1]) * t;
        pose = Math.floor(now * 14 + h.ph) % 2 ? 1 : 2;
        lift = Math.abs(Math.sin(now * 22 + h.ph)) * 5;
      } else {
        const t = (k - jumpFrom) / (1 - jumpFrom), a = pts[J], b = pts[N - 1];
        x = a[0] + (b[0] - a[0]) * t; y = a[1] + (b[1] - a[1]) * t;
        pose = 3;
        lift = Math.sin(t * Math.PI) * 46;
      }
      list.push([y, x, lift, pose, h.color, k]);
    }
    list.sort((a, b) => a[0] - b[0]);
    for (const [y, x, lift] of list) shadow(x, y, 1 - lift / 70);
    for (const [y, x, lift, pose, color, k] of list) sailor(color, pose, x, y - lift, SAILOR_S * (k > 0.78 ? 1.08 : 1));
  }
  function shadow(x, y, a) {
    const ga = ctx.globalAlpha; ctx.globalAlpha = ga * 0.22 * clamp(a, 0.3, 1);
    U.put("cien", 28, 13, (g) => { g.fillStyle = "rgb(10,50,90)"; g.beginPath(); g.ellipse(0, 0, 13, 5.5, 0, 0, 7); g.fill(); }, x, y + 1);
    ctx.globalAlpha = ga;
  }
  function drawParticles(top) {
    for (const p of particles) {
      if ((p.type === "conf" || p.type === "iskra" || p.type === "rakieta" || p.type === "blysk") !== top) continue;
      const k = (now - p.t) / p.life;
      if (p.type === "foam") {
        ctx.fillStyle = "rgba(255,255,255," + 0.85 * (1 - k) + ")";
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (0.6 + k), 0, 7); ctx.fill();
      } else if (p.type === "puff") {
        ctx.globalAlpha = 0.9 * (1 - k);
        ctx.fillStyle = p.c;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (0.7 + k * 0.8), 0, 7); ctx.fill();
        ctx.globalAlpha = 1;
      } else if (p.type === "iskra") {
        ctx.globalAlpha = k > 0.5 ? (1 - k) * 2 : 1;
        U.dotS(p.x - p.vx * 0.05, p.y - p.vy * 0.05, p.r * 0.5 * (1 - k * 0.6), p.c);   // krótki ogon iskry
        U.dotS(p.x, p.y, p.r * (1 - k * 0.6), p.c);
        ctx.globalAlpha = 1;
      } else if (p.type === "rakieta") {
        const e = 1 - Math.pow(1 - k, 2);
        for (let j = 0; j < 7; j++) { const q = Math.max(0, e - j * 0.035); ctx.globalAlpha = 1 - j / 7; U.dotS(p.x0 + (p.x - p.x0) * q, p.y0 + (p.y1 - p.y0) * q, 6 - j * 0.7, j ? p.col : "#FFFFFF"); }
        ctx.globalAlpha = 1;
      } else if (p.type === "blysk") {
        ctx.globalAlpha = 1 - k; U.put("blysk", 60, 60, (g) => { const gr = g.createRadialGradient(0, 0, 0, 0, 0, 30); gr.addColorStop(0, "rgba(255,255,255,0.95)"); gr.addColorStop(1, "rgba(255,240,190,0)"); g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 30, 0, 7); g.fill(); }, p.x, p.y, 130 / 30); ctx.globalAlpha = 1;
      } else if (p.type === "ring") {
        ctx.strokeStyle = "rgba(255,255,255," + (1 - k) + ")";
        ctx.lineWidth = 9 * (1 - k) + 1;
        ctx.beginPath(); ctx.ellipse(p.x, p.y, 40 + k * 60, 60 + k * 60, 0, 0, 7); ctx.stroke();
      } else {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.globalAlpha = k > 0.75 ? (1 - k) * 4 : 1;
        ctx.fillStyle = p.c;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.rot * 2)) + 2);
        ctx.restore();
        ctx.globalAlpha = 1;
      }
    }
  }
  /* ---------- żywa woda: fale, które pojawiają się i gasną, piana przy pasie cum ---------- */
  const WAVES = [];
  for (let i = 0; i < 120; i++) {
    const r = (k) => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
    const top = i < 52;
    WAVES.push({ x: r(1) * 900, y: top ? 30 + r(2) * 690 : 1035 + r(2) * 900, ph: r(3) * 6.283, sp: 0.45 + r(4) * 0.55, len: 18 + r(5) * 22, top });
  }
  /* refleksy światła na wodzie: kafel z siatką jasnych linii (komórki jak w basenie), zawija się bez szwów */
  let causticPat = null;
  function caustics() {
    if (causticPat) return causticPat;
    const N = 256, cv = document.createElement("canvas"); cv.width = cv.height = N;
    const cx = cv.getContext("2d"), img = cx.createImageData(N, N), pts = [];
    let sd = 7; const rnd = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
    for (let i = 0; i < 18; i++) pts.push([rnd() * N, rnd() * N]);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let d1 = 1e9, d2 = 1e9;
      for (const [px, py] of pts) {
        let dx = Math.abs(x - px), dy = Math.abs(y - py); if (dx > N / 2) dx = N - dx; if (dy > N / 2) dy = N - dy;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
      }
      const e = d2 - d1, v = e < 7 ? Math.pow(1 - e / 7, 1.6) : 0, o = (y * N + x) * 4;
      img.data[o] = img.data[o + 1] = img.data[o + 2] = 255; img.data[o + 3] = Math.round(v * 255);
    }
    cx.putImageData(img, 0, 0);
    /* wydajność (20.12): kafel 4 × 4 powtórzeń rysowany zwykłym drawImage zamiast createPattern. Samo wypełnienie wzorem przełączało
       na WebView (Redmi 13C, Chrome 159) całe płótno gry na rysowanie procesorem, na stałe: poziomy 5–15 FPS zamiast 60 */
    const big = document.createElement("canvas"); big.width = big.height = N * 4;
    const bx = big.getContext("2d");
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) bx.drawImage(cv, i * N, j * N);
    big.__still = true;
    causticPat = big;
    return causticPat;
  }
  /* łuk fali jako pieczątka: kształt (od x-L do x+L, dołek L·0,45) przy długości zaokrąglonej do 2, resztę dociąga skala */
  /* z cieniem (morze): pod białym łukiem niebieski 3 jednostki niżej, w stałej proporcji jasności 0,35 / 0,95 jak wcześniej */
  function waveArc(x, y, L, deep) {
    const Lq = Math.max(2, Math.round(L / 2) * 2), sc = L / Lq, cy = 0.1125 * Lq + (deep ? 1.5 : 0);
    U.put("fala|" + Lq + "|" + (deep ? 1 : 0), 2 * Lq + 10, 0.225 * Lq + (deep ? 13 : 9), (g) => {
      g.lineCap = "round";
      const arc = (dy) => { g.beginPath(); g.moveTo(-Lq, -cy + dy); g.quadraticCurveTo(0, -cy + dy + Lq * 0.45, Lq, -cy + dy); g.stroke(); };
      if (deep) { g.globalAlpha = 0.35 / 0.95; g.strokeStyle = "#2896D7"; g.lineWidth = 6; arc(3); g.globalAlpha = 1; }
      g.strokeStyle = "#FFFFFF"; g.lineWidth = 5; arc(0);
    }, x, y + cy * sc, sc);
  }
  function drawWater() {
    ctx.save();
    /* dwie warstwy refleksów płyną w różne strony: woda „żyje” */
    const pat = caustics(), wo = WORLD(), kCau = wo.cau === undefined ? 1 : wo.cau, kWav = wo.wav === undefined ? 1 : wo.wav;
    const zima = ICE();
    const wx0 = wideView() ? viewX0() : 0, wx1 = wideView() ? viewX1() : 900;
    for (const [y0, y1, a] of zima ? [[1010, 1948, 0.16]] : [[0, 735, 0.16], [1010, 1948, 0.3]]) {
      ctx.save(); ctx.beginPath(); ctx.rect(wx0, y0, wx1 - wx0, y1 - y0); ctx.clip();
      for (const [sx, sy, k, al] of [[13, 6, 1, a], [-9, 11, 1.45, a * 0.7]]) {
        const tx = (now * sx) % (256 * k), ty = (now * sy) % (256 * k), ky = k * 0.62, T = pat.width;
        ctx.save(); ctx.globalAlpha = al * kCau;
        ctx.translate(tx, ty); ctx.scale(k, ky);
        /* kafle pokrywające przycięty pas (w jednostkach kafla, od wielokrotności jego boku) */
        const u0 = Math.floor((wx0 - tx) / k / T) * T, u1 = (wx1 - tx) / k, v0 = Math.floor((y0 - ty) / ky / T) * T, v1 = (y1 - ty) / ky;
        for (let u = u0; u < u1; u += T) for (let v = v0; v < v1; v += T) ctx.drawImage(pat, u, v);
        ctx.restore();
      }
      ctx.restore();
    }
    ctx.lineCap = "round";
    for (const w of WAVES) {
      if (zima && w.top) continue;
      const k = Math.sin(now * w.sp + w.ph);
      if (k <= 0) continue;
      const x = w.x + Math.sin(now * 0.32 + w.ph) * 18, y = w.y + Math.cos(now * 0.27 + w.ph) * 6, L = w.len * (0.7 + 0.3 * k);
      /* wydajność (20.12): łuk z pieczątki zamiast osobnej linii (było 30–36 linii na klatkę) */
      ctx.globalAlpha = k * k * (w.top || zima ? 0.6 : 0.95) * kWav; waveArc(x, y, L, !w.top && !zima && !wo.stars);
    }
    ctx.globalAlpha = 1;
    /* piana wzdłuż pasa cum: z góry i z dołu faluje w przeciwną stronę */
    ctx.strokeStyle = "rgba(255,255,255,0.6)"; ctx.lineWidth = 6;
    for (const [ey, dir] of zima ? [[1012, 1]] : [[733, -1], [1012, 1]]) {
      ctx.beginPath();
      let foam0 = true;
      for (let x = wx0; x <= wx1; x += 12) {
        const yy = ey + dir * (6 + Math.sin(x / 38 + now * 2.2 * dir) * 3 + Math.sin(x / 17 - now * 1.3) * 1.5);
        if (foam0) { ctx.moveTo(x, yy); foam0 = false; } else ctx.lineTo(x, yy);
      }
      ctx.stroke();
    }
    ctx.restore();
  }
  /* zima (od 19.12): marynarze stoją na lodzie, łodzie pływają po zwykłej wodzie (wcześniej było odwrotnie) */
  const ICE_Y = 735, SEA_Y = 1010;
  let iceCv = null;
  function iceLayer() {
    if (iceCv || !bg.naturalWidth) return iceCv;
    const cv = document.createElement("canvas"); cv.width = 900; cv.height = ICE_Y;
    const x = cv.getContext("2d"), kx = bg.naturalWidth / W, ky = bg.naturalHeight / H;
    /* baza: jasna tekstura z dołu tła, przyprószona bielą */
    x.drawImage(bg, 0, SEA_Y * ky, 900 * kx, (H - SEA_Y) * ky, 0, 0, 900, ICE_Y);
    x.fillStyle = "rgba(70,165,220,0.32)"; x.fillRect(0, 0, 900, ICE_Y);
    let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    /* zmrożone plamy: jaśniejsze i ciemniejsze obłoki, lód nie jest jednolity */
    for (let i = 0; i < 26; i++) {
      const px = rnd() * 900, py = rnd() * ICE_Y, r = 60 + rnd() * 130, light = rnd() < 0.6;
      const gr = x.createRadialGradient(px, py, 0, px, py, r);
      gr.addColorStop(0, light ? "rgba(255,255,255,0.22)" : "rgba(40,140,205,0.22)"); gr.addColorStop(1, "rgba(255,255,255,0)");
      x.fillStyle = gr; x.beginPath(); x.ellipse(px, py, r, r * 0.6, 0, 0, 7); x.fill();
    }
    /* pęknięcia: łamane linie z odgałęzieniami, ciemniejsza szczelina i jasna krawędź */
    const crack = (px, py, ang, len, w, depth) => {
      const pts = [[px, py]];
      for (let t = 0; t < len; t += 14) { ang += (rnd() - 0.5) * 0.7; px += Math.cos(ang) * 14; py += Math.sin(ang) * 14; pts.push([px, py]); }
      for (const [col, lw, oy] of [["rgba(90,160,210,0.28)", w + 1, 1], ["rgba(255,255,255,0.85)", w, 0]]) {
        x.strokeStyle = col; x.lineWidth = lw; x.lineJoin = x.lineCap = "round"; x.beginPath();
        pts.forEach(([a, b], i) => (i ? x.lineTo(a, b + oy) : x.moveTo(a, b + oy))); x.stroke();
      }
      if (depth > 0) for (let k = 0; k < 2; k++) { const p = pts[1 + Math.floor(rnd() * (pts.length - 1))]; crack(p[0], p[1], ang + (rnd() < 0.5 ? 1 : -1) * (0.6 + rnd() * 0.6), len * 0.45, w * 0.7, depth - 1); }
    };
    for (let i = 0; i < 6; i++) crack(rnd() * 900, rnd() * ICE_Y, rnd() * 6.28, 90 + rnd() * 140, 2.2, 2);
    /* zaspy przy bokach i przy pasie cum */
    x.fillStyle = "rgba(255,255,255,0.9)";
    for (let i = 0; i < 18; i++) { const side = i % 2, py = rnd() * ICE_Y, r = 26 + rnd() * 40; x.beginPath(); x.ellipse(side ? 900 + r * 0.2 : -r * 0.2, py, r, r * 0.7, 0, 0, 7); x.fill(); }
    iceCv = cv; return cv;
  }
  function drawWinterBase(g) {
    g = g || ctx;
    const kx = bg.naturalWidth / W, ky = bg.naturalHeight / H;
    /* dół: niebieska woda (tekstura z górnej części tła) */
    const x0 = tabletView() ? viewX0() : 0, ww = tabletView() ? viewX1() - viewX0() : 900;
    g.drawImage(bg, 0, 0, 900 * kx, ICE_Y * ky, x0, SEA_Y, ww, H - SEA_Y);
    const ic = iceLayer();
    if (ic && pcView()) {                                 // zaspy przy krawędziach w naturalnej szerokości, rozciąga się sam środek lodu
      const k = ic.width / 900, b = 170;
      g.drawImage(ic, b * k, 0, (900 - 2 * b) * k, ic.height, x0 + b - 1, 0, ww - 2 * b + 2, ICE_Y);
      g.drawImage(ic, 0, 0, b * k, ic.height, x0, 0, b, ICE_Y); g.drawImage(ic, (900 - b) * k, 0, b * k, ic.height, x0 + ww - b, 0, b, ICE_Y);
    } else if (ic) g.drawImage(ic, x0, 0, ww, ICE_Y);
  }
  /* iskierki na lodzie: gwiazdki zapalają się i gasną w stałych miejscach */
  function drawIceSparkles() {
    ctx.save();
    for (let i = 0; i < 16; i++) {
      const span = wideView() ? viewX1() - viewX0() : 900;
      const x = (wideView() ? viewX0() : 0) + ((i * 211.7 + 37) % span + span) % span, y = 20 + (i * 137.3) % (ICE_Y - 40), k = Math.sin(now * 1.6 + i * 2.4);
      if (k <= 0.2) continue;
      const r = 4 + 7 * (k - 0.2);
      ctx.globalAlpha = (k - 0.2) / 0.8;
      U.put("gwiazdka", 24, 24, (g) => {
        const R = 11; g.fillStyle = "#FFFFFF"; g.beginPath(); g.moveTo(0, -R); g.lineTo(R * 0.25, -R * 0.25); g.lineTo(R, 0); g.lineTo(R * 0.25, R * 0.25);
        g.lineTo(0, R); g.lineTo(-R * 0.25, R * 0.25); g.lineTo(-R, 0); g.lineTo(-R * 0.25, -R * 0.25); g.closePath(); g.fill();
      }, x, y, r / 11);
    }
    ctx.restore();
  }
  /* ozdoby zimą: boje-choinki na wodzie wśród łodzi, w wolnych miejscach z dala od łodzi i przycisków */
  function placeDecor() {
    const kind = ICE() && SEASON === "swieta" ? "boja" : "bojam";
    const cand = [];
    const btns = [BTN.tow, BTN.berth, BTN.hint].filter(Boolean);
    /* iPad: całą szerokość widoku, bo flota jest rozsunięta i w kadrze telefonu boja lądowała między łodziami */
    const xa = tabletView() ? viewX0() + 75 : 75, xb = tabletView() ? viewX1() - 75 : 825;
    for (let y = 1150; y <= 1780; y += 20) for (let x = xa; x <= xb; x += 20) {
      let d = 1e9;
      /* odległość od kadłuba (nie od środka łodzi): długie łodzie końcem dochodziły do choinki */
      for (const v of views) {
        const k = G.KINDS[v.b.kind], hz = v.b.dir === 0 || v.b.dir === 180;
        const hx = (hz ? k.len : k.wid) * G.SCALE * PPU / 2, hy = (hz ? k.wid : k.len) * G.SCALE * SE * PPU / 2;
        const dx = Math.max(0, Math.abs(v.x - x) - hx), dy = Math.max(0, Math.abs(v.y - (y - 30)) - hy);
        d = Math.min(d, Math.hypot(dx, dy) + 70);
      }
      for (const b of btns) if (Math.hypot(b.x - x, b.y - y) < 190) d = 0;
      for (const e of state.level.banks || []) if (Math.hypot((x - bx2(e.x)) / ((bx2(e.x + e.rx) - bx2(e.x - e.rx)) / 2 + 60), (y - 20 - by2(e.y)) / (e.ry * SE * PPU * zoom + 60)) < 1) d = 0;
      if (d > 150) cand.push({ x, y, d });
    }
    cand.sort((a, b) => b.d - a.d);
    const out = [];
    for (const c_ of cand) { if (out.length >= (pcView() ? 7 : 2)) break; if (out.every((o) => Math.hypot(o.x - c_.x, o.y - c_.y) > (pcView() ? 520 : 360))) out.push({ kind, x: c_.x, y: c_.y }); }
    return out;
  }
  /* zima: na lodzie igloo i pingwiny, w miejscach z dala od pomostów, kolejek, krążków i paska u góry */
  /* 21.12: na iPadzie pomosty są rozsunięte, więc liczymy na całej szerokości widoku (PW), a nie w kadrze telefonu
     (wysepki i pingwiny wchodziły tam pod pomost) */
  /* wydajność (21.12): miejsca zależą tylko od mapy, wyglądu portu i ekranu, więc liczymy je raz na mapę (odczyt obrazu
     pomostu z karty graficznej zatrzymywał grę na starcie każdego poziomu) */
  const iceMemo = {};
  function placeIce() {
    const X0 = tabletView() ? viewX0() : 0;
    const key = [state.level.map, state.level.queues[0].w, LOOK, X0, hudY, T.pierCanvas && T.pierCanvas.width].concat(T.queues.map((q) => (q.disc ? [q.disc.cx, q.disc.cy, q.disc.r].map(Math.round).join("/") : "-"))).join("|");
    if (!iceMemo[key]) iceMemo[key] = findIce(X0);
    return iceMemo[key].map((o) => Object.assign({}, o));
  }
  function findIce(X0) {
    const pc = T.pierCanvas;
    if (!pc) return [];
    const PW = pc.width;
    let data;
    try { data = pc.getContext("2d").getImageData(0, 0, PW, 780).data; } catch (e) { return []; }
    const GW = Math.floor(PW / 10), GH = 78, occ = new Uint8Array(GW * GH);
    for (let gy = 0; gy < GH; gy++) for (let gx = 0; gx < GW; gx++) {
      let a = 0;
      for (const [dx, dy] of [[1, 1], [8, 1], [1, 8], [8, 8], [5, 5]]) a = Math.max(a, data[((gy * 10 + dy) * PW + gx * 10 + dx) * 4 + 3]);
      occ[gy * GW + gx] = a > 30 ? 1 : 0;
    }
    for (const q of T.queues) if (q.disc) {
      const d = { r: q.disc.r, cx: q.disc.cx - X0, cy: q.disc.cy }, m = d.r + 30;
      for (let yy = d.cy - m; yy <= d.cy + m; yy += 10) for (let xx = d.cx - m; xx <= d.cx + m; xx += 10)
        if (xx >= 0 && xx < GW * 10 && yy >= 0 && yy < 780) occ[(yy / 10 | 0) * GW + (xx / 10 | 0)] = 1;
    }
    /* marynarze stoją na pomoście i głowami wystają do ok. 40 px nad jego krawędź */
    {
      const base = occ.slice();
      for (let gy = 0; gy < GH; gy++) for (let gx = 0; gx < GW; gx++)
        for (let k = 1; k <= 4 && gy + k < GH; k++) if (base[(gy + k) * GW + gx]) { occ[gy * GW + gx] = 1; break; }
    }
    /* lód zamknięty pomostem (środek pętli w trybie koła) nie jest wolny: łyżwiarz jeździłby tam pod tłumem,
       a obok zostaje dużo pustego lodu. Wolny jest tylko lód połączony z brzegiem planszy. */
    {
      const seen = new Uint8Array(GW * GH), st = [];
      for (let gx = 0; gx < GW; gx++) st.push(gx, (GH - 1) * GW + gx);
      for (let gy = 0; gy < GH; gy++) st.push(gy * GW, gy * GW + GW - 1);
      while (st.length) {
        const i = st.pop();
        if (seen[i] || occ[i]) continue;
        seen[i] = 1;
        const gx = i % GW, gy = (i / GW) | 0;
        if (gx > 0) st.push(i - 1); if (gx < GW - 1) st.push(i + 1);
        if (gy > 0) st.push(i - GW); if (gy < GH - 1) st.push(i + GW);
      }
      for (let i = 0; i < GW * GH; i++) if (!seen[i]) occ[i] = 1;
    }
    /* pas u góry (tytuł, przyciski) i dół przy pasie cum są zajęte */
    const block = (x0, y0, x1, y1) => { for (let yy = y0; yy < y1; yy += 10) for (let xx = x0; xx < x1; xx += 10) if (xx >= 0 && xx < GW * 10 && yy >= 0 && yy < 780) occ[(yy / 10 | 0) * GW + (xx / 10 | 0)] = 1; };
    /* na iPhonie naklejka „POZIOM” stoi niżej (hudY), więc zajęty pas u góry rośnie razem z nią */
    block(0, 0, PW, 150 + hudY); block(0, 700, PW, 780);
    /* prostokąt (l, t, r, b) wokół stóp (x, y) z marginesem m musi być cały wolny */
    /* wydajność (21.12): sumy zajętych pól, więc sprawdzenie prostokąta to 4 odczyty zamiast setek (szukanie miejsca dla
       łyżwiarza i pingwinów zatrzymywało grę przy starcie poziomu); sumy liczymy od nowa po każdym zajęciu miejsca */
    const SW1 = GW + 1, sum = new Int32Array(SW1 * (GH + 1));
    let fresh = false;
    const count = () => {
      for (let gy = 0; gy < GH; gy++) for (let gx = 0, row = 0; gx < GW; gx++) { row += occ[gy * GW + gx]; sum[(gy + 1) * SW1 + gx + 1] = sum[gy * SW1 + gx + 1] + row; }
      fresh = true;
    };
    const free = (x, y, l, t, r, b, m) => {
      if (!fresh) count();
      const xa = x - l - m, ya = y - t - m, xb = xa + 10 * Math.floor((x + r + m - xa) / 10), yb = ya + 10 * Math.floor((y + b + m - ya) / 10);
      if (xa < 0 || xb >= GW * 10 || ya < 0 || yb >= 780) return false;
      const i0 = (xa / 10) | 0, i1 = ((xb / 10) | 0) + 1, j0 = (ya / 10) | 0, j1 = ((yb / 10) | 0) + 1;
      return sum[j1 * SW1 + i1] - sum[j0 * SW1 + i1] - sum[j1 * SW1 + i0] + sum[j0 * SW1 + i0] === 0;
    };
    const take = (x, y, l, t, r, b) => { fresh = false; block(x - l - 10, y - t - 10, x + r + 10, y + b + 10); };
    const best = (l, t, r, b) => {
      let pick = null;
      for (let y = 160; y <= 690; y += 10) for (let x = 20; x <= PW - 20; x += 10) {
        let m = -1;
        for (const mm of [0, 15, 30, 50]) { if (free(x, y, l, t, r, b, mm)) m = mm; else break; }
        if (m < 0) continue;
        const sc = m * 10 - Math.abs(y - 430) * 0.05;
        if (!pick || sc > pick.sc) pick = { x, y, sc };
      }
      return pick;
    };
    const out = [];
    /* zatoka i laguna (20.12): na górnej wodzie wysepki (skałka z mewami, palma), dwie, z dala od siebie */
    if (!ICE()) {
      /* 21.12: wysepki świata portu; duża (latarnia) najpierw próbuje pełnego rozmiaru, potem mniejszego */
      for (const kind of pcView() ? [].concat(WORLD().props, WORLD().props, WORLD().props) : WORLD().props) {
        let p = null, S = 152, t = 0;
        for (S of SW.PROP[kind].S) {
          const im = DEK[kind], hw = S / 2;
          t = kind === "palma" || kind === "lacha" ? 150 : kind === "skalka" ? 128 : im && im.naturalWidth ? Math.ceil(S * im.naturalHeight / im.naturalWidth) : Math.ceil(S * (kind === "latarnia" ? 1.6 : kind === "kotwica" || kind === "lampa" ? 1.42 : 1.03));
          for (let i = 0; i < 6 && !p; i++) {                      // za blisko pierwszej wysepki: zajmij to miejsce i szukaj dalej
            const q = best(hw, t, hw, 10); if (!q) break;
            if (out.some((o) => Math.hypot(o.x - q.x, o.y - q.y) < (pcView() ? 430 : 270))) { take(q.x, q.y, hw, t, hw, 10); continue; }
            p = q;
          }
          if (p) break;
        }
        if (!p) continue;
        out.push({ kind, S, x: p.x, y: p.y, flip: out.length % 2 === 1 });
        take(p.x, p.y, 76 + 150, t, 76 + 150, 10);
      }
      /* kapitan (marynarz gracza z szafy) stoi na piasku wysepki z palmą, po stronie bez pnia */
      const isle = out.find((o) => o.kind === "palma" || o.kind === "lacha");
      if (isle) { const dx = isle.kind === "palma" ? 34 : 16; out.push({ kind: "kapitan", x: isle.x + (isle.flip ? dx : -dx), y: isle.y - (isle.kind === "palma" ? 46 : 40), isle: true, off: isle.x * 0.013 }); }
      return out.map((o) => { o.x += X0; return o; });
    }
    /* łyżwiarz: owal, po którym jeździ w kółko; cała trasa (z sylwetką pingwina) musi leżeć na wolnym lodzie */
    let rink = null;
    /* wysokość sylwetki (20.12, zmierzone na grafikach): łyżwiarz 77 px nad łyżwą, w skoku +34; pingwiny 87 i 80, w podskoku +30.
       Najpierw szukamy miejsca z zapasem na skok; jeśli go nie ma, postać stoi niżej pod pomostem i nie skacze (calm). */
    const SKATE_T = [[114, false], [80, true]];
    const COS = [], SIN = [];
    for (let i = 0; i < 32; i++) { COS.push(Math.cos(i / 32 * Math.PI * 2)); SIN.push(Math.sin(i / 32 * Math.PI * 2)); }
    for (const [ST, calm] of SKATE_T) {
      /* najpierw duże i okrągłe, potem coraz bardziej spłaszczone (owal z góry wygląda jak lodowisko w perspektywie) */
      for (let rx = 200; rx >= 70 && !rink; rx -= 10) for (const f of [0.42, 0.34, 0.27, 0.2, 0.14]) {
        const ry = Math.max(18, Math.round(rx * f));
        for (let cy = 160 + ry; cy <= 690 - ry && !rink; cy += 10) for (let cx = 50 + rx; cx <= PW - 50 - rx; cx += 10) {
          let ok = true;
          /* kolejność co 13: punkty po przeciwnych stronach owalu, więc zajęte miejsce wychodzi po 2–3 próbach */
          for (let i = 0; i < 32 && ok; i++) { const j = i * 13 % 32; ok = free(cx + COS[j] * rx, cy + SIN[j] * ry, 34, ST, 34, 8, 10); }   // z zapasem: łyżwiarz nie ociera się o pomost
          if (ok) { rink = { cx, cy, rx, ry, calm }; break; }
        }
        if (rink) break;
      }
      if (rink) break;
    }
    if (rink) {
      out.push({ kind: "lyzwiarz", x: rink.cx, y: rink.cy, rx: rink.rx, ry: rink.ry, th: Math.random() * 6.283, calm: rink.calm });
      take(rink.cx, rink.cy, rink.rx + 30, rink.ry + (rink.calm ? 80 : 114), rink.rx + 30, rink.ry + 6);
    }
    /* igloo: po lodowisku; szerokie 150, wysokie 150 (stopy na dole) */
    const ig = best(75, 135, 75, 12);
    if (ig) { out.push({ kind: "igloo", x: ig.x, y: ig.y }); take(ig.x, ig.y, 75, 135, 75, 12); }
    /* dwa stojące pingwiny: najlepiej obok igloo */
    /* stojący: z zapasem na spacer 34 px w jedną stronę; najpierw z wolnym miejscem na spacer, w ostateczności bez */
    const WALK = 34;
    ["pingwin1", "pingwin2"].forEach((kind, ki) => {
      const HW = kind === "pingwin1" ? 40 : 34, H0 = kind === "pingwin1" ? 88 : 82;
      let pick = null;
      for (const [PT, calm] of [[H0 + 32, false], [H0, true]]) {
        for (let y = 160; y <= 690; y += 10) for (let x = 30; x <= PW - 30; x += 10) {
          if (!free(x, y, HW, PT, HW, 6, 6)) continue;
          const wr = free(x + WALK / 2, y, HW + WALK / 2, PT, HW + WALK / 2, 6, 6), wl = free(x - WALK / 2, y, HW + WALK / 2, PT, HW + WALK / 2, 6, 6);
          const roomy = free(x, y, HW, PT, HW, 6, 24) ? 0 : 60, walkPen = wr || wl ? 0 : 120;
          const d = ig ? Math.hypot(x - ig.x, y - ig.y) : 0, sc = (ig ? -Math.abs(d - 135) : -Math.abs(y - 430)) - roomy - walkPen;
          if (!pick || sc > pick.sc) pick = { x, y, sc, calm, PT, walk: wr && wl ? (x < (ig ? ig.x : PW / 2) ? -WALK : WALK) : wr ? WALK : wl ? -WALK : 0 };
        }
        if (pick) break;
      }
      if (pick) {
        out.push({ kind, x: pick.x, y: pick.y, walk: pick.walk, calm: pick.calm, face: pick.x > (ig ? ig.x : PW / 2) ? -1 : 1, off: ki * 4.3 + pick.x * 0.007 });
        take(pick.x + pick.walk / 2, pick.y, HW + Math.abs(pick.walk) / 2, pick.PT, HW + Math.abs(pick.walk) / 2, 6);
      }
    });
    /* kapitan na lodzie: ok. 60 szeroki, z czapką do 100 wysoki, z zapasem na podskok; najchętniej blisko igloo */
    {
      let pick = null;
      for (const [PT, calm] of [[128, false], [100, true]]) {
        for (let y = 160; y <= 690; y += 10) for (let x = 40; x <= PW - 40; x += 10) {
          if (!free(x, y, 32, PT, 32, 6, 8)) continue;
          const roomy = free(x, y, 32, PT, 32, 6, 24) ? 0 : 60, sc = (ig ? -Math.abs(Math.hypot(x - ig.x, y - ig.y) - 170) : -Math.abs(y - 430)) - roomy;
          if (!pick || sc > pick.sc) pick = { x, y, sc, calm };
        }
        if (pick) break;
      }
      if (pick) { out.push({ kind: "kapitan", x: pick.x, y: pick.y, calm: pick.calm, off: pick.x * 0.013 }); take(pick.x, pick.y, 32, pick.calm ? 100 : 128, 32, 6); }
    }
    return out.map((o) => { o.x += X0; return o; });
  }
  /* animacje na lodzie (19.12, „porządnie”): oś obrotu i skalowania w stopach, przyczajenie przed skokiem,
     zgniecenie przy lądowaniu i sprężynka, kołysanie przy każdym kroku, obrót przez spłaszczenie, cień maleje w locie */
  const easeIO = (k) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);
  const easeOut = (k, p) => 1 - Math.pow(1 - k, p || 3);
  const spring = (k) => 1 - Math.exp(-6 * k) * Math.cos(k * 14);           // dojście do celu z dogasającym drganiem
  function iceShadow(x, y, rx, lift) {
    const k = Math.max(0.45, 1 - lift / 50);
    ctx.fillStyle = "rgba(20,80,130," + (0.24 * k).toFixed(3) + ")";
    ctx.beginPath(); ctx.ellipse(x, y, rx * k, rx * 0.28 * k, 0, 0, 7); ctx.fill();
  }
  function iceSprite(im, S, x, y, lift, rot, sx, sy, eyes) {
    const h = S * im.naturalHeight / im.naturalWidth;
    ctx.save(); ctx.translate(x, y - lift); ctx.rotate(rot); ctx.scale(sx, sy);
    ctx.drawImage(im, -S / 2, -h + 4, S, h);
    if (eyes) drawEyes(im, eyes, -S / 2, -h + 4, S / im.naturalWidth);
    ctx.restore();
  }
  /* oczy pingwinów: środki i promienie tęczówek zmierzone na grafikach (w pikselach obrazka) */
  const EYES = {
    pingwin1: [[66, 74, 6, 6.2], [103, 76.5, 6.4, 6.6]],
    pingwin2: [[39.5, 54.5, 5.8, 6.4], [76, 59.5, 6.4, 6.8]],
    lyzwiarz: [[26.6, 109, 4.8, 7.4], [57.8, 108.2, 5.8, 7.8]],
  };
  const faceCol = {};
  function eyeFaceColor(kind, im) {
    if (faceCol[kind]) return faceCol[kind];
    let col = "#EEF1F6";
    try {
      const c = document.createElement("canvas"); c.width = im.naturalWidth; c.height = im.naturalHeight;
      const x = c.getContext("2d"); x.drawImage(im, 0, 0);
      let r = 0, g = 0, b = 0, n = 0;
      for (const [ex, ey, rx, ry] of EYES[kind]) for (let a = 0; a < 16; a++) {
        const px = Math.round(ex + Math.cos(a / 16 * 6.283) * (rx + 3)), py = Math.round(ey + Math.sin(a / 16 * 6.283) * (ry + 3));
        const d = x.getImageData(px, py, 1, 1).data;
        if (d[0] > 175 && d[1] > 175 && d[2] > 175) { r += d[0]; g += d[1]; b += d[2]; n++; }
      }
      if (n) col = "rgb(" + (r / n | 0) + "," + (g / n | 0) + "," + (b / n | 0) + ")";
    } catch (e) { /* bez dostępu do pikseli zostaje domyślny kolor */ }
    return (faceCol[kind] = col);
  }
  /* E = { kind, open 0..1, lx, ly (przesunięcie tęczówki w pikselach obrazka), happy (zamknięte „uśmiechnięte” oczy) } */
  function drawEyes(im, E, ox, oy, k) {
    const col = eyeFaceColor(E.kind, im);
    for (const [ex, ey, rx, ry] of EYES[E.kind]) {
      const cx = ox + ex * k, cy = oy + ey * k, mx = (rx + 1.3) * k, my = (ry + 1.3) * k;
      ctx.save();
      ctx.beginPath(); ctx.ellipse(cx, cy, mx, my, 0, 0, 7); ctx.clip();
      ctx.fillStyle = col; ctx.fillRect(cx - mx - 1, cy - my - 1, mx * 2 + 2, my * 2 + 2);
      if (E.open > 0.3 && !E.happy) {
        /* tęczówka wycięta z tej samej grafiki, przesunięta w stronę spojrzenia, przy mrugnięciu spłaszczona */
        ctx.translate(cx + E.lx * k, cy + E.ly * k); ctx.scale(1, E.open);
        const px = rx + 0.6, py = ry + 0.6;
        ctx.drawImage(im, ex - px, ey - py, px * 2, py * 2, -px * k, -py * k, px * 2 * k, py * 2 * k);
      }
      ctx.restore();
      if (E.open <= 0.3 || E.happy) {
        /* zamknięta powieka: łuk w dół (mrugnięcie) albo w górę (radość) */
        ctx.strokeStyle = "#3A2418"; ctx.lineWidth = Math.max(1.6, ry * k * 0.42); ctx.lineCap = "round";
        ctx.beginPath();
        if (E.happy) ctx.ellipse(cx, cy + ry * k * 0.35, rx * k * 0.95, ry * k * 0.6, 0, Math.PI * 1.12, Math.PI * 1.88);
        else ctx.ellipse(cx, cy - ry * k * 0.2, rx * k * 0.95, ry * k * 0.55, 0, Math.PI * 0.12, Math.PI * 0.88);
        ctx.stroke();
      }
    }
  }
  /* mruganie i spojrzenie: niezależne od tego, co pingwin robi; czasem podwójne mrugnięcie */
  function eyeLife(d, lookWorld, face) {
    const A = d.eye || (d.eye = { blink: now + 0.5 + Math.random() * 2.5, second: 0, look: 0, lookTo: 0, lookY: 0, lookAt: now + 1, last: now });
    if (now < A.last - 1) { A.blink = now + 1; A.lookAt = now + 1; }
    const dt = Math.min(0.1, Math.max(0, now - A.last)); A.last = now;
    if (now > A.lookAt) {
      const r = Math.random();
      A.lookTo = r < 0.3 ? 0 : r < 0.55 ? -1 : r < 0.8 ? 1 : "lyz"; A.lookY = Math.random() < 0.25 ? 0.8 : 0;
      A.lookAt = now + 0.9 + Math.random() * 2.4;
      if (Math.random() < 0.3) A.blink = Math.min(A.blink, now + 0.05);   // ruch oczu często z mrugnięciem
    }
    const want = lookWorld != null ? lookWorld : A.lookTo === "lyz" ? (skaterNow == null || d.kind === "lyzwiarz" ? 0 : Math.max(-1, Math.min(1, (skaterNow - d.x - (d.ai ? d.ai.x : 0)) / 60))) : A.lookTo;
    A.look += (want - A.look) * Math.min(1, dt * 14);
    let open = 1;
    for (const bt of [A.blink, A.second]) if (bt && now >= bt && now < bt + 0.15) open = Math.min(open, Math.abs(Math.cos((now - bt) / 0.15 * Math.PI)));
    if (now >= A.blink + 0.15) { A.second = Math.random() < 0.22 ? A.blink + 0.24 : 0; A.blink = now + 1.8 + Math.random() * 3.6; }
    const f = Math.sign(face) || 1;
    return { kind: d.kind, open, lx: A.look * 1.7 * f, ly: A.lookY * 1.2 };
  }
  /* stojący pingwin: sam wybiera, co robi (rozgląda się, drepcze w nowe miejsce, podskakuje z radości, dziobie lód,
     otrzepuje się, macha płetwami, odwraca się do sąsiada); każda czynność ma przyczajenie, ruch i dogasanie */
  function standPose(d) {
    const lo = Math.min(0, d.walk || 0), hi = Math.max(0, d.walk || 0);
    const A = d.ai || (d.ai = { act: "idle", t0: now, dur: 0.6 + Math.random() * 1.5, x: 0, face: d.face, q: [] });
    if (now < A.t0 - 1) { A.t0 = now; A.act = "idle"; A.dur = 1; }
    let guard = 0;
    while (now - A.t0 >= A.dur && guard++ < 20) {
      /* koniec czynności: zapisz stan końcowy i wybierz następną */
      if (A.act === "walk") A.x = A.x1;
      if (A.act === "turn") A.face = A.to;
      const t0 = A.t0 + A.dur;
      let nx = A.q.shift();
      if (!nx) {
        if (A.act !== "idle") nx = { act: "idle", dur: 0.7 + Math.random() * 2.2 };
        else {
          const opts = [["look", 16], ["hop", d.calm ? 0 : 13], ["peck", 13], ["shake", 9], ["turn", 12], ["walk", hi - lo > 14 ? 30 : 0], ["flap", d.kind === "pingwin1" ? 12 : 5]];
          let r = Math.random() * opts.reduce((a, o) => a + o[1], 0), pick = "look";
          for (const [n, w] of opts) { if ((r -= w) < 0) { pick = n; break; } }
          if (pick === "walk") {
            let tx = lo + Math.random() * (hi - lo);
            if (Math.abs(tx - A.x) < 12) tx = A.x + (A.x - lo > hi - A.x ? -1 : 1) * Math.min(Math.max(A.x - lo, hi - A.x), 20);
            const dir = Math.sign(tx - A.x) || A.face, steps = Math.max(2, Math.round(Math.abs(tx - A.x) / 9));
            const walk = { act: "walk", dur: steps * 0.36, x0: A.x, x1: tx, steps };
            if (dir !== A.face) { nx = { act: "turn", dur: 0.42, from: A.face, to: dir }; A.q.push(walk); } else nx = walk;
          } else if (pick === "turn") nx = { act: "turn", dur: 0.42, from: A.face, to: -A.face };
          else if (pick === "hop") { nx = { act: "hop", dur: 0.85, happy: Math.random() < 0.6 }; if (Math.random() < 0.4) A.q.push({ act: "hop", dur: 0.75, happy: nx.happy }); }
          else if (pick === "peck") nx = { act: "peck", dur: 1.1 };
          else if (pick === "shake") nx = { act: "shake", dur: 0.9 };
          else if (pick === "flap") nx = { act: "flap", dur: 1.2 };
          else nx = { act: "look", dur: 1.6 + Math.random() * 1.2 };
        }
      }
      Object.assign(A, { from: undefined, to: undefined, x0: undefined, x1: undefined, steps: undefined, happy: false }, nx, { t0 });
    }
    const k = Math.min(1, (now - A.t0) / A.dur), P = { x: A.x, lift: 0, rot: 0, sx: 1, sy: 1, face: A.face, look: null, happy: false, squint: false };
    const b = Math.sin(now * 2.6 + d.off); P.sy *= 1 + b * 0.022; P.sx *= 1 - b * 0.013;   // oddech zawsze pod spodem
    if (A.act === "walk") {
      const p = k * A.steps, f = p % 1, side = Math.floor(p) % 2 ? 1 : -1, arc = Math.sin(f * Math.PI);
      P.x = A.x0 + (A.x1 - A.x0) * (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2) * 0.15 + (A.x0 + (A.x1 - A.x0) * k - A.x0) * 0.85;
      P.rot = side * arc * 0.16; P.lift += arc * 5.5;
      P.sy *= 1 - (1 - arc) * 0.05; P.sx *= 1 + (1 - arc) * 0.04;
      P.look = Math.sign(A.x1 - A.x0);
    } else if (A.act === "turn") {
      const air = Math.sin(Math.min(1, Math.max(0, (k - 0.15) / 0.7)) * Math.PI);
      P.face = (k < 0.5 ? A.from : A.to) * (1 - 0.4 * air); P.lift += air * 11;
      const q = k < 0.15 ? Math.sin(k / 0.15 * Math.PI / 2) : k > 0.85 ? Math.sin((k - 0.85) / 0.15 * Math.PI) : 0;
      P.sy *= 1 - 0.1 * q; P.sx *= 1 + 0.07 * q; P.look = A.to;
    } else if (A.act === "hop") {
      if (k < 0.2) { const q = easeOut(k / 0.2, 2); P.sy *= 1 - 0.18 * q; P.sx *= 1 + 0.12 * q; P.squint = q > 0.6; }
      else if (k < 0.62) { const q = (k - 0.2) / 0.42; P.lift += Math.sin(q * Math.PI) * 30; P.sy *= 1 + 0.14 * (1 - q); P.sx *= 1 - 0.08 * (1 - q); P.rot = Math.sin(q * Math.PI * 2) * 0.07 * A.face; P.happy = A.happy; }
      else if (k < 0.74) { const q = Math.sin((k - 0.62) / 0.12 * Math.PI); P.sy *= 1 - 0.16 * q; P.sx *= 1 + 0.12 * q; P.happy = A.happy; }
      else { const q = (k - 0.74) / 0.26, sp = 1 - spring(q); P.sy *= 1 + sp * 0.12; P.sx *= 1 - sp * 0.06; }
    } else if (A.act === "peck") {
      /* dziobanie lodu: pochylenie w przód, dwa szybkie dziobnięcia, powrót z dogasaniem */
      const lean = k < 0.25 ? easeOut(k / 0.25, 2) : k < 0.75 ? 1 : 1 - easeOut((k - 0.75) / 0.25, 2);
      const tap = k > 0.25 && k < 0.75 ? Math.abs(Math.sin((k - 0.25) / 0.5 * Math.PI * 2)) : 0;
      P.rot = A.face * (0.16 * lean + 0.09 * tap); P.sy *= 1 - 0.07 * lean; P.sx *= 1 + 0.04 * lean;
      P.look = A.face; P.lookDown = lean;
      if (k > 0.75) P.rot -= A.face * Math.sin((k - 0.75) / 0.25 * Math.PI) * 0.04;
    } else if (A.act === "shake") {
      /* otrzepanie: szybkie kręcenie się na boki, zaciśnięte oczy, śnieg leci z boków */
      const env = Math.sin(k * Math.PI);
      P.rot = Math.sin(k * Math.PI * 9) * 0.15 * env; P.sx *= 1 + 0.05 * env * Math.abs(Math.sin(k * Math.PI * 9)); P.squint = env > 0.3;
      P.snow = env;
    } else if (A.act === "flap") {
      /* radosne machanie: podrygi w górę i w dół, przechylanie */
      const env = Math.sin(k * Math.PI), w = Math.sin(k * Math.PI * 10);
      P.sy *= 1 + 0.06 * w * env; P.sx *= 1 - 0.04 * w * env; P.lift += Math.max(0, w) * 4 * env; P.rot = Math.sin(k * Math.PI * 5) * 0.06 * env; P.happy = env > 0.4 && d.kind === "pingwin1";
    } else if (A.act === "look") {
      /* rozglądanie: patrzy w jedną stronę, potem w drugą, lekkie przechylenie w stronę spojrzenia */
      const side = k < 0.45 ? -1 : 1, e = Math.sin(Math.min(1, (k < 0.45 ? k / 0.45 : (k - 0.45) / 0.55)) * Math.PI);
      P.look = side; P.rot = side * 0.05 * e;
    }
    return P;
  }
  /* łyżwiarz: jedzie po owalu przeciwnie do wskazówek zegara; odpycha się na zmianę nogami (przyspieszenie, przysiad),
     pochyla się do środka zakrętu, co jakiś czas skacze; obrót sylwetki przy końcach owalu przez zwężenie */
  function skatePos(d, th) { return [d.x + Math.cos(th) * d.rx, d.y + Math.sin(th) * d.ry]; }
  function skaterPose(d) {
    const S = d.sk || (d.sk = { th: d.th, last: now, jump: now + 5 + Math.random() * 4, spray: [] });
    if (now < S.last - 1) S.last = now;
    const dt = Math.min(0.1, Math.max(0, now - S.last)); S.last = now;
    /* krok co 0,75 s: tuż po odbiciu szybciej, potem wytracanie; okrążenie trwa kilka sekund, spokojnie */
    const SP = 0.75, stroke = (now % SP) / SP, push = Math.pow(1 - stroke, 2);
    const v = 80 + 50 * push;                                   // px/s po obwodzie
    const per = Math.hypot(d.rx * Math.sin(S.th), d.ry * Math.cos(S.th)) || 1;
    S.th -= v * dt / per;                                       // przeciwnie do wskazówek zegara (na ekranie)
    const [x, y] = skatePos(d, S.th);
    const vx = d.rx * Math.sin(S.th), vy = -d.ry * Math.cos(S.th), sp = Math.hypot(vx, vy) || 1;
    const fx = vx / sp;
    /* obrazek patrzy w lewo: jazda w lewo = 1, w prawo = -1; przy końcach owalu zwężenie do 0,55 */
    const face = (fx < 0 ? 1 : -1) * Math.max(0.55, Math.min(1, Math.abs(fx) * 2.4));
    const P = { x, y, lift: 0, rot: 0, sx: 1, sy: 1, face, look: fx < 0 ? -1 : 1, happy: false, push, vx: fx, vy: vy / sp };
    P.rot = ((d.x - x) / d.rx) * 0.16;                          // pochylenie do środka owalu
    P.sy *= 1 - 0.05 * push; P.sx *= 1 + 0.03 * push;           // przysiad przy odbiciu
    P.lift = Math.sin(stroke * Math.PI) * 1.5;
    /* skok: przyczajenie, lot z obrotem tułowia, lądowanie z rozpryskiem */
    const jk = (now - S.jump) / 0.8;
    if (d.calm && jk >= 0) S.jump = now + 1e6;                 // pod pomostem nie ma miejsca na skok
    else if (jk >= 0 && jk < 1) {
      if (jk < 0.18) { const q = jk / 0.18; P.sy *= 1 - 0.15 * q; P.sx *= 1 + 0.1 * q; }
      else if (jk < 0.78) { const q = (jk - 0.18) / 0.6; P.lift += Math.sin(q * Math.PI) * 34; P.sy *= 1 + 0.1 * Math.sin(q * Math.PI); P.rot += Math.sin(q * Math.PI * 2) * 0.12 * Math.sign(face); P.happy = true; }
      else { const q = Math.sin((jk - 0.78) / 0.22 * Math.PI); P.sy *= 1 - 0.16 * q; P.sx *= 1 + 0.1 * q; if (!S.landed) { S.landed = true; for (let i = 0; i < 10; i++) S.spray.push({ x, y, a: Math.PI + Math.random() * Math.PI, v: 40 + Math.random() * 70, t: now }); } }
    } else if (jk >= 1) { S.jump = now + 6 + Math.random() * 6; S.landed = false; }
    /* lód pryska spod łyżwy przy każdym odbiciu */
    if (stroke < dt / SP + 0.001 && S.spray.length < 40) for (let i = 0; i < 3; i++) S.spray.push({ x: x - P.vx * 20, y: y - 2, a: Math.atan2(-P.vy, -P.vx) + (Math.random() - 0.5) * 1.4 - 0.6, v: 30 + Math.random() * 40, t: now });
    S.spray = S.spray.filter((p) => now - p.t < 0.5 && now >= p.t);
    return P;
  }
  function drawRink(d) {
    /* wypolerowany owal i ślady łyżew z wcześniejszych okrążeń (kilka przesuniętych owali) */
    ctx.save();
    ctx.fillStyle = "rgba(255,255,255,0.12)";
    ctx.beginPath(); ctx.ellipse(d.x, d.y, d.rx + 26, d.ry + 16, 0, 0, 7); ctx.fill();
    ctx.lineWidth = 1.6;
    /* wydajność (20.12): owale o tej samej jasności jedną linią (2 zamiast 5) */
    for (const odd of [0, 1]) {
      ctx.strokeStyle = "rgba(255,255,255," + (0.22 + odd * 0.08).toFixed(2) + ")";
      ctx.beginPath();
      for (let i = odd; i < 5; i += 2) {
        const o = (i - 2) * 3.2, cx = d.x + (i % 3 - 1) * 2, cy = d.y + (i % 2) * 1.5;
        ctx.moveTo(cx + d.rx + o, cy); ctx.ellipse(cx, cy, d.rx + o, d.ry + o * 0.5, 0, 0, 7);
      }
      ctx.stroke();
    }
    ctx.restore();
  }
  function drawSkaterTrail(d, P) {
    /* świeży ślad za łyżwiarzem: dwie cienkie rysy po łuku, zanikające */
    const S = d.sk, N = 26;
    ctx.save(); ctx.lineCap = "round";
    /* wydajność (20.12): zamiast 52 osobnych kresek (każda to osobna praca karty graficznej) dwie rysy po dwa odcinki,
       a zanikanie daje gradient przezroczystości wzdłuż odcinka; grubość schodzi jak wcześniej, 2,4 -> 1,4 */
    for (const off of [-3, 3]) {
      for (const [i0, i1] of [[0, 13], [13, N]]) {
        const [xa, ya] = skatePos(d, S.th + i0 * 0.045), [xb, yb] = skatePos(d, S.th + i1 * 0.045);
        const gr = ctx.createLinearGradient(xa, ya, xb, yb);
        gr.addColorStop(0, "rgba(255,255,255," + ((1 - i0 / N) * 0.75).toFixed(3) + ")");
        gr.addColorStop(1, "rgba(255,255,255," + ((1 - i1 / N) * 0.75).toFixed(3) + ")");
        ctx.strokeStyle = gr; ctx.lineWidth = 2.4 - (i0 + i1) / 2 / N;
        ctx.beginPath();
        for (let i = i0; i <= i1; i++) { const [x, y] = skatePos(d, S.th + i * 0.045); if (i === i0) ctx.moveTo(x, y + off * 0.6); else ctx.lineTo(x, y + off * 0.6); }
        ctx.stroke();
      }
    }
    for (const p of S.spray) {
      const k = (now - p.t) / 0.5, dist = p.v * (now - p.t);
      ctx.globalAlpha = Math.max(0, (1 - k) * 0.95);
      U.dotS(p.x + Math.cos(p.a) * dist, p.y + Math.sin(p.a) * dist * 0.5 - Math.sin(k * Math.PI) * 10, 2.6 * (1 - k) + 0.8, "#FFFFFF");
    }
    ctx.restore();
  }
  /* kapitan (21.12): marynarz gracza w rzeczach z szafy stoi przy kolejkach (lód albo piasek wysepki).
     Oddycha (lekkie rozciągnięcie w stopach), mruga, co kilka sekund podskakuje z przyczajeniem i sprężynką.
     Rysowany z warstw garderoby, więc każda kupiona rzecz od razu widać na planszy. */
  function drawCaptain(d) {
    const u = d.isle ? 140 : 165, t = now + d.off * 7, cyc = 6.5, ph = (t % cyc) / cyc;
    let lift = 0, sx = 1, sy = 1 + Math.sin(t * 2.1) * 0.018;
    if (!d.calm && !d.isle) {
      if (ph < 0.05) { const k = ph / 0.05; sy *= 1 - 0.1 * Math.sin(k * Math.PI); sx *= 1 + 0.06 * Math.sin(k * Math.PI); }
      else if (ph < 0.13) { const k = (ph - 0.05) / 0.08; lift = Math.sin(k * Math.PI) * 26; }
      else if (ph < 0.2) { const k = (ph - 0.13) / 0.07, w = Math.exp(-5 * k) * Math.sin(k * 12); sy *= 1 - 0.08 * w; sx *= 1 + 0.05 * w; }
    }
    if (d.isle) { ctx.fillStyle = "rgba(120,80,30,0.25)"; ctx.beginPath(); ctx.ellipse(d.x, d.y + 1, 22, 6, 0, 0, 7); ctx.fill(); }
    else iceShadow(d.x, d.y + 2, 26, lift);
    const L = META.look();
    ctx.save(); ctx.translate(d.x, d.y - lift); ctx.scale(sx, sy);
    const ok = sailorLook(META.state.avatar, L, 0, 0, u, { blink: (t % 4.3) < 0.13 });
    if (!ok) sailorIcon(META.state.avatar, 0, 0, 0, u * 0.39, L.czapka === "mikolaj", "front");
    ctx.restore();
  }
  let skaterNow = null;   // gdzie jest łyżwiarz: stojący pingwiny czasem za nim patrzą
  function drawIce() {
    for (const d of decor) if (d.kind === "lyzwiarz") drawRink(d);
    /* od góry do dołu: kto stoi niżej, ten jest bliżej i rysuje się na wierzchu */
    /* wysepki zatoki i laguny: cień, piana wokół, palma lekko kołysze się na wietrze */
    for (const d of decor) if (SW.PROP[d.kind]) {
      const im = DEK[d.kind];
      if (!im || !im.complete || !im.naturalWidth) continue;
      const S = d.S || 152, kS = S / 152, h = S * im.naturalHeight / im.naturalWidth, rip = (now * 0.45 + d.x * 0.003) % 1;
      ctx.fillStyle = "rgba(10,70,120,0.22)"; ctx.beginPath(); ctx.ellipse(d.x, d.y - 14, 74 * kS, 24, 0, 0, 7); ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255," + (0.55 * (1 - rip)).toFixed(3) + ")"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(d.x, d.y - 18, 70 * kS + rip * 28, 24 + rip * 10, 0, 0, 7); ctx.stroke();
      ctx.save(); ctx.translate(d.x, d.y);
      if (d.flip) ctx.scale(-1, 1);
      if (d.kind === "palma") ctx.transform(1, 0, Math.sin(now * 1.2 + d.x * 0.01) * 0.025, 1, 0, 0);   // wiatr: pochylenie od podstawy
      ctx.drawImage(im, -S / 2, -h + 6, S, h);
      ctx.restore();
    }
    for (const d of decor) if (d.kind === "kapitan" && d.isle) drawCaptain(d);
    const order = decor.filter((d) => /^(igloo|pingwin|lyzwiarz)/.test(d.kind) || (d.kind === "kapitan" && !d.isle)).sort((a, b) => (a.kind === "lyzwiarz" ? a.sk ? Math.sin(a.sk.th) * a.ry + a.y : a.y : a.y) - (b.kind === "lyzwiarz" ? b.sk ? Math.sin(b.sk.th) * b.ry + b.y : b.y : b.y));
    for (const d of order) {
      if (d.kind === "kapitan") { drawCaptain(d); continue; }
      const im = DEK[d.kind];
      if (!im || !im.complete || !im.naturalWidth) continue;
      if (d.kind === "igloo") {
        iceShadow(d.x, d.y + 2, 80, 0);
        iceSprite(im, 150, d.x, d.y + 8, 0, 0, 1, 1);
        continue;
      }
      if (d.kind === "lyzwiarz") {
        const P = skaterPose(d);
        skaterNow = P.x;
        iceShadow(P.x, P.y + 2, 26, P.lift);
        drawSkaterTrail(d, P);
        const E = eyeLife(d, P.look, P.face);
        if (P.happy) E.happy = true;
        iceSprite(im, 62, P.x, P.y + 4, P.lift, P.rot, P.sx * P.face, P.sy, E);
        continue;
      }
      const P = standPose(d), S = d.kind === "pingwin1" ? 78 : 64, X = d.x + P.x;
      iceShadow(X, d.y + 2, 26, P.lift);
      const E = eyeLife(d, P.look, P.face);
      if (P.happy) E.happy = true; else if (P.squint) E.open = Math.min(E.open, 0.1);
      if (P.lookDown) E.ly = 1.6 * P.lookDown;
      iceSprite(im, S, X, d.y, P.lift, P.rot, P.sx * P.face, P.sy, E);
      if (P.snow > 0.05) for (let i = 0; i < 8; i++) {
        const ph = (now * 2.2 + i / 8) % 1, side = i % 2 ? 1 : -1, rn = (Math.sin(i * 78.233) * 43758.5453) % 1;
        ctx.fillStyle = "rgba(255,255,255," + ((1 - ph) * P.snow).toFixed(3) + ")";
        ctx.beginPath(); ctx.arc(X + side * (S * 0.36 + ph * (18 + 10 * Math.abs(rn))), d.y - S * 0.7 + ph * ph * 40 - Math.sin(ph * Math.PI) * 14, 2 + 2 * (1 - ph), 0, 7); ctx.fill();
      }
    }
  }
  function drawDecor() {
    for (const d of decor) if (d.kind === "boja" || d.kind === "bojam") {
      const im = DEK[d.kind], gull = d.kind === "bojam";
      if (!im || !im.complete || !im.naturalWidth) continue;
      const S = gull ? 104 : 112, h = S * im.naturalHeight / im.naturalWidth, t = now + d.x * 0.01;
      const bob = Math.sin(t * 1.5) * 3, tilt = Math.sin(t * 1.1) * 0.06, rip = (t * 0.5) % 1;
      ctx.fillStyle = "rgba(10,70,120,0.25)"; ctx.beginPath(); ctx.ellipse(d.x, d.y + 4, 46, 14, 0, 0, 7); ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255," + (0.6 * (1 - rip)).toFixed(3) + ")"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(d.x, d.y + 2, 46 + rip * 30, 14 + rip * 9, 0, 0, 7); ctx.stroke();
      ctx.save(); ctx.translate(d.x, d.y + bob); ctx.rotate(tilt);
      ctx.drawImage(im, -S / 2, -h * 0.9, S, h);
      /* lampa nawigacyjna: miga co ~1,3 s (krótki błysk i poświata) */
      const lx = 0, ly = -h * 0.9 + h * (gull ? 0.36 : 0.075), ph = (t * 0.75) % 1, on = ph < 0.18 ? Math.sin(ph / 0.18 * Math.PI) : 0;
      if (on > 0.01) {
        ctx.globalCompositeOperation = "lighter";
        const gl = ctx.createRadialGradient(lx, ly, 0, lx, ly, 46);
        gl.addColorStop(0, "rgba(255,236,150," + (0.95 * on).toFixed(3) + ")"); gl.addColorStop(0.35, "rgba(255,200,80," + (0.5 * on).toFixed(3) + ")"); gl.addColorStop(1, "rgba(255,180,60,0)");
        ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(lx, ly, 46, 0, 7); ctx.fill();
        ctx.globalCompositeOperation = "source-over";
      }
      ctx.restore();
    }
    for (const d of decor) if (d.kind === "choinka" || d.kind === "balwan") {
      const im = DEK[d.kind];
      if (!im || !im.complete || !im.naturalWidth) continue;
      const S = 180, bob = Math.sin(now * 1.3 + d.x * 0.01) * 3, rip = (now * 0.6 + d.x * 0.001) % 1;
      /* cień i rozchodzące się kręgi na wodzie */
      ctx.fillStyle = "rgba(10,70,120,0.22)"; ctx.beginPath(); ctx.ellipse(d.x, d.y + 40, 74, 20, 0, 0, 7); ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255," + (0.5 * (1 - rip)).toFixed(3) + ")"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(d.x, d.y + 34, 74 + rip * 34, 22 + rip * 10, 0, 0, 7); ctx.stroke();
      ctx.drawImage(im, d.x - S / 2, d.y - S * 0.73 + bob, S, S);
      if (d.kind === "choinka") U.sparkles(d.x, d.y - 62 + bob, 30, 38, 6, "#FFF4B8");
    }
  }
  /* zimowy pas cum: śnieg na krawędzi, czapki śniegu na pachołkach, girlanda migających lampek */
  const POSTS = (() => { const b = window.PORT.berths; return [b[0] - 55].concat(b.slice(0, -1).map((x, i) => (x + b[i + 1]) / 2), [b[b.length - 1] + 55]); })();
  function drawWinterBand() {
    if (pcView()) return;                                  // komputer ma własne nabrzeże w tle
    const tab = tabletView(), PS = tab ? postsWide(POSTS) : POSTS, bx = tab ? viewX0() : 0, bw = tab ? viewX1() - bx : 900, bk = tab ? "|" + Math.round(bw) : "";
    if (WORLD().pennants) { ctx.save(); Sw.pennants(PS, bx, bw, bk); ctx.restore(); return; }
    if (!WORLD().garland) return;
    const snow = ICE();
    ctx.save();
    /* stała część (śnieżna krawędź, sznury girlandy) rysowana raz do warstwy */
    const BUL = ["#FF4040", "#FFD23A", "#3DDC5A", "#3AA8FF", "#FF5BC0"], y0 = 757, sag = 13;
    const still = (g, x0, x1, garland) => {
      if (snow) { g.fillStyle = "#DDEFFC"; g.fillRect(x0, 737, x1 - x0, 9); }
      g.fillStyle = "#FFFFFF";
      if (snow) for (let x = Math.floor((x0 + 10) / 24) * 24 - 10; x <= x1 + 16; x += 24) { if (x < x0 - 16) continue; g.beginPath(); g.arc(x, 738 + Math.sin(x * 0.37) * 2, 11 + Math.abs(Math.sin(x * 0.11)) * 4, Math.PI, 0); g.fill(); }
      if (snow) g.fillRect(x0, 737, x1 - x0, 5);
      if (!garland) return;
      g.strokeStyle = "rgba(30,60,45,0.75)"; g.lineWidth = 2.5;
      for (let i = 0; i < PS.length - 1; i++) {
        const a = PS[i], b = PS[i + 1];
        g.beginPath(); g.moveTo(a, y0); g.quadraticCurveTo((a + b) / 2, y0 + sag * 2, b, y0); g.stroke();
      }
    };
    U.layer((snow ? "pas" : "pas-noc") + bk, bx, 716, bw, 60, (g) => still(g, bx, bx + bw, true));
    /* migające lampki */
    for (let i = 0; i < PS.length - 1; i++) {
      const a = PS[i], b = PS[i + 1];
      for (let k = 1; k <= 5; k++) {
        const t = k / 6, x = a + (b - a) * t, y = y0 + 4 * sag * t * (1 - t) + 4, col = snow ? BUL[(i * 5 + k) % BUL.length] : "#FFD36B";
        const on = 0.55 + 0.45 * Math.sin(now * 3.4 + i * 1.7 + k * 2.1);
        /* wydajność (20.12): poświata i żarówka jako jeden obrazek (jasność co 0,1) zamiast dwóch */
        const q = Math.round(on * 10) / 10;
        U.put("lampka|" + col + "|" + q, 36, 36, (g) => {
          const gr = g.createRadialGradient(0, 0, 0, 0, 0, 18);
          gr.addColorStop(0, col + "AA"); gr.addColorStop(1, col + "00");
          g.globalAlpha = q; g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 18, 0, 7); g.fill();
          g.globalAlpha = 0.6 + 0.4 * q; g.fillStyle = col; g.beginPath(); g.ellipse(0, 0, 6, 8, 0, 0, 7); g.fill();
          g.globalAlpha = 1;
        }, x, y);
        ctx.globalAlpha = 1;
      }
    }
    /* śnieg na pachołkach */
    if (snow) for (const x of PS) U.put("czapa", 32, 14, (g) => {
      g.fillStyle = "#FFFFFF"; g.beginPath(); g.ellipse(0, 0, 15, 8, 0, Math.PI, 0); g.fill();
      g.beginPath(); g.ellipse(0, 0, 15, 4, 0, 0, Math.PI); g.fill();
    }, x, 759);
    ctx.restore();
  }
  function drawSnowfall() {
    if (!ICE()) return;
    ctx.save();
    for (let i = 0; i < 46; i++) {
      const sp = 26 + (i % 5) * 9, span = wideView() ? viewX1() - viewX0() : 900;
      const x = (wideView() ? viewX0() : 0) + (((i * 173.3 + Math.sin(now * 0.7 + i) * 22) % span) + span) % span, y = (i * 97.7 + now * sp) % 1948;
      ctx.globalAlpha = 0.55 + (i % 3) * 0.15;
      U.dotS(x, y, 2.6 + (i % 3) * 1.3, "#FFFFFF");
    }
    ctx.restore();
  }

  /* pasek w trakcie gry (od 18.12 w stylu ekranów: kremowe pigułki, mięsiste okrągłe przyciski) */
  /* zablokowany dopalacz: szary przycisk ze znakiem zapytania (co to jest, gracz zobaczy dopiero przy odblokowaniu),
     kłódka i poziom odblokowania */
  function lockedBoost(b, at) {
    const P = U.P;
    const dy = U.roundChunky(b.x, b.y, b.r, P.grey, false);
    U.title("?", b.x, b.y + dy - 2, 64, { sw: 12, depth: 5 });
    I.lock(b.x + 36, b.y + 26, 28, P.ink2);
    U.text(F.lvlShort(at), b.x, b.y + 64, 25, "#FFFFFF", { stroke: P.ink, sw: 7 });
  }
  function drawHud() {
    const P = U.P, hard = spec.hard;
    /* numer poziomu i ilu marynarzy czeka; trudny na brzoskwiniowo z płomieniem */
    /* naklejka: mięsisty pasek w kolorze trybu, tytuł 3D, pod spodem pigułka „czeka N” z ludzikiem */
    const tone = challenge ? P.lilac : hard ? P.peach : P.sky, w = challenge ? (pcView() ? 400 : 440) : hard ? 380 : 320, zegar = challenge || META.feature("challenge").unlocked;
    const titleTxt = challenge ? tr("POZIOM DNIA") : (spec && spec.super ? tr("SUPER") : hard ? tr("TRUDNY") : tr("POZIOM")) + " " + level + (DEMO ? " / " + DEMO_N : "");
    const mid = pcMid();
    if (pcView()) {                                            // komputer: poziom w lewym rogu (niski, żeby latarnia była widoczna), po prawej przyciski i pod nimi dopalacze
      pcPanel(BTN.tow.x - 165, PC.y0 + 30, 330, 172, 62); pcPanel(BTN.tow.x - 165, PC.y0 + 246, 330, hintOn() ? 1000 : 660, 70);
    }
    if (intro) tagT = intro.t + introLife() - 0.06;           // naklejka wskakuje dopiero, gdy baner startowy się zwija
    const tk = (now - tagT) / 0.3;
    if (tk > 0) {
    ctx.save(); ctx.translate(0, pcView() ? PC.y0 + 28 : hudY);                       // iPhone: naklejka pod wyspą (hudY = 0 bez wycięcia)
    if (tk < 1) { const ts = back(tk); ctx.translate(mid, 64); ctx.scale(ts, ts); ctx.translate(-mid, -64); }
    /* komputer: ta sama naklejka co na telefonie, tylko większa; biała ramka pod nią robiła dwie warstwy (Rafał 31.12) */
    const kPc = pcView() ? Math.min(1.35, 450 / w) : 1;
    if (kPc !== 1) { ctx.translate(mid, 4); ctx.scale(kPc, kPc); ctx.translate(-mid, -22); }
    U.chunky(mid - w / 2, 22, w, 84, tone, false, { r: 40, lip: 9 });
    if (hard) { I.flame(mid - w / 2 + 38, 64, 21, true); I.flame(mid + w / 2 - 38, 64, 21, true); }
    U.title(titleTxt, mid, 60, 44, { sw: 12, depth: 6, max: w - (challenge ? 70 : hard ? 140 : 110), fill: ["#FFFFFF", "#FFF0A0"] });   // miejsce na płomyki po bokach
    /* pod naklejką zegar, a w poziomie dnia także medal, który jest jeszcze do wzięcia */
    if (zegar) {
      const cw = challenge ? 178 : 136, cx = mid - cw / 2, cy = 118, tx = U.czas(czas);
      if (pcView()) { const kz = 1.4 / kPc; ctx.translate(mid, cy); ctx.scale(kz, kz); ctx.translate(-mid, -cy + 3); }
      U.pill(cx, cy, cw, 42, "#FFFFFF", true);
      I.clock(cx + 27, cy + 21, 16);
      U.text(tx, cx + 86, cy + 22, 25, P.ink, { max: 80, drop: false });
      if (challenge) { const q = clamp((now - medalAt) / 0.5, 0, 1), ks = 1 + Math.sin(q * Math.PI) * 0.5; ctx.save(); ctx.translate(cx + cw - 24, cy + 20); ctx.scale(ks, ks); U.ico("medal_" + medalTeraz(), 0, 0, 58); ctx.restore(); }
    }
    ctx.restore();
    }
    /* licznik „czeka N” usunięty 19.12 (Rafał: zbędny) */
    pcBig(BTN.restart, 1.12);
    const r = BTN.restart, dr = U.roundChunky(r.x, r.y, r.r, P.sky, false);
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 8; ctx.lineCap = "round";
    ctx.beginPath(); ctx.arc(r.x, r.y + dr - 2, 17, -0.3, Math.PI * 1.5); ctx.stroke();
    ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.moveTo(r.x - 2, r.y + dr - 32); ctx.lineTo(r.x + 16, r.y + dr - 19); ctx.lineTo(r.x - 2, r.y + dr - 6); ctx.fill();
    pcBig(r, 0);
    const o = BTN.sound;
    pcBig(o, 1.12);
    U.roundChunky(o.x, o.y, o.r, P.sky, false);
    I.gear(o.x, o.y, 27, "#FFFFFF", P.sky[1]);
    pcBig(o, 0);
    const podpis = pcView() ? 30 : 25;
    /* holownik */
    /* przed odblokowaniem dopalacz stoi szary z kłódką i „Poz. N” (20.12, Rafał: gracz ma widzieć, że coś przyjdzie);
       po odblokowaniu gracz dostaje go 5 sztuk */
    const t = BTN.tow, tUn = META.isUnlocked("tow"), tN = META.state.inv.tow, vipFree = state.berths[0].boat === null;
    pcBig(t, 1.4);
    if (!tUn) lockedBoost(t, M_ITEMS.tow.unlock);
    else {
      U.roundChunky(t.x, t.y, t.r, towMode ? P.butter : P.sky, towMode);
      if (towMode) U.glow(t.x, t.y, 110, "rgba(255,214,110,0.5)");
      sprite("motorowka_zolty_0", t.x, t.y + (towMode ? 4 : -4), 0.54, 1);
      countDot(t.x + 46, t.y - 44, tN, tN > 0 && vipFree);
      U.text(tr("Holownik"), t.x, t.y + 64, podpis, "#FFFFFF", { stroke: P.ink, sw: 7 });
    }
    pcBig(t, 0);
    /* cuma */
    const cb = BTN.berth, cUn = META.isUnlocked("berth"), cN = META.state.inv.berth, locked = state.berths.some((b) => b.type === "locked");
    pcBig(cb, 1.4);
    if (!cUn) lockedBoost(cb, M_ITEMS.berth.unlock);
    else {
      U.roundChunky(cb.x, cb.y, cb.r, !locked ? P.grey : P.sky, false);
      I.berth(cb.x, cb.y - 2, 40);
      countDot(cb.x + 46, cb.y - 44, cN, true, true);
      U.text(tr("Cuma"), cb.x, cb.y + 64, podpis, "#FFFFFF", { stroke: P.ink, sw: 7 });
    }
    pcBig(cb, 0);
    if (hintOn()) { pcBig(BTN.hint, 1.4); drawHintBtn(); pcBig(BTN.hint, 0); }
    drawTideGauge();
    drawHint();
    if (towMode) {
      pcPas(1); U.pill(150, 999, 600, 52, "rgba(255,249,241,0.97)");
      U.text(tr("Stuknij łódź do holowania"), spreadX(450), 1027, pcView() ? 35 : 27, P.butter[2], { max: 570 }); pcPas(0);
    }
    /* samouczek: na 1. poziomie rączka od razu, na 1–3 także po chwili wahania (łatwy start 20.12) */
    const first = level === 1 && state.boarded === 0 && views.every((v) => v.mode === "water");
    if (!challenge && !KOLO && level <= 3 && !E.top() && !towMode && !hoppers.length && (first || now - lastAct > (level === 1 ? 2.5 : 4))) {
      const v = hintBoat();
      if (v) hand(v.x + 10, v.y + 40 + Math.abs(Math.sin(now * 4)) * 22);
    }
    if (level === 1 && !challenge && state.boarded === 0 && !E.top() && views.every((v) => v.mode === "water")) {
      if (KOLO) { const v = hintBoat(); if (v) hand(v.x + 10, v.y + 40 + Math.abs(Math.sin(now * 4)) * 22); }
      pcPas(1, 1701); U.pill(90, 1668, 720, 66, "rgba(255,249,241,0.97)");
      U.text(tr("Stuknij łódź w kolorze marynarzy na kole"), spreadX(450), 1702, 27, P.ink, { max: 680 }); pcPas(0);
    }
  }
  function drawHintBtn() {
    const P = U.P, b = BTN.hint;
    if (!META.isUnlocked("hint")) { lockedBoost(b, HINT.unlock); return; }
    const busy = hint && hint.job, on = hint && hint.phase === "show", used = hintsUsed >= HINT.perLevel && !hint;
    U.roundChunky(b.x, b.y, b.r, used ? P.grey : on ? P.butter : P.sky, !!on);
    ctx.save(); if (used) ctx.globalAlpha = 0.5;
    itemIcon("hint", b.x, b.y - 3 + (busy ? Math.sin(now * 16) * 4 : 0), 0.72);
    ctx.restore();
    if (!used) countDot(b.x + 46, b.y - 44, META.state.inv.hint, true);
    U.text(tr("Podpowiedź"), b.x, b.y + 64, pcView() ? 30 : 25, "#FFFFFF", { stroke: P.ink, sw: 7, max: pcView() ? 205 : 180 });
  }
  /* wskazana łódź: pulsująca złota obwódka i rączka; napis mówi, który to ruch */
  function drawHint() {
    if (!hint || won || E.top()) return;
    const v = hintView();
    if (!v || v.mode !== "water") return;
    const tow_ = hint.phase === "wait";
    if (!tow_ && G.freeBerth(state) < 0) {
      pcPas(1); U.pill(150, 999, 600, 52, "rgba(255,249,241,0.97)");
      U.text(tr("Poczekaj, aż zwolni się cuma"), spreadX(450), 1027, pcView() ? 35 : 27, U.P.ink, { max: 560 }); pcPas(0);
      return;
    }
    const r = G.rectOf(v.b.x, v.b.y, v.b.kind, v.b.dir), m = 12 + Math.sin(now * 6) * 4;
    const x0 = bx2(r[0]) - m, x1 = bx2(r[2]) + m, y0 = by2(r[3]) - 24 * zoom - m, y1 = by2(r[1]) + m;
    ctx.lineJoin = "round";
    ctx.strokeStyle = U.P.outline; ctx.lineWidth = 16; U.rr(x0, y0, x1 - x0, y1 - y0, 30); ctx.stroke();
    ctx.strokeStyle = "#FFD83A"; ctx.lineWidth = 9; U.rr(x0, y0, x1 - x0, y1 - y0, 30); ctx.stroke();
    if (tow_) return;
    hand(v.x + 10, v.y + 40 + Math.abs(Math.sin(now * 4)) * 22);
    pcPas(1); U.pill(150, 999, 600, 52, "rgba(255,249,241,0.97)");
    U.text(F.hintMove(HINT.moves - hint.left + 1, HINT.moves), spreadX(450), 1027, pcView() ? 35 : 27, U.P.butter[2], { max: 560 }); pcPas(0);
  }
  /* liczba dopalaczy w zapasie albo zachęta (plus = kup, film = reklama) */
  function countDot(x, y, n, ready, adIfZero) {
    const P = U.P;
    U.shadowed(6, 3, "rgba(44,53,102,0.3)", () => { ctx.fillStyle = "#FFFFFF"; ctx.beginPath(); ctx.arc(x, y, 27, 0, 7); ctx.fill(); }, [["c", x, y, 27]]);
    ctx.fillStyle = n > 0 ? (ready ? P.mint[1] : P.sky[1]) : P.butter[1]; ctx.beginPath(); ctx.arc(x, y, 22, 0, 7); ctx.fill();
    if (n > 0) U.text(String(n), x, y + 1, 26, "#FFFFFF");
    else if (adIfZero && ZASADY.znakAD && !window.AHOY.bezReklam) U.text("AD", x, y + 1, 21, "#FFFFFF");
    else if (adIfZero && !window.AHOY.bezReklam) I.play(x + 2, y, 13, "#FFFFFF");
    else U.text("+", x, y, 32, "#FFFFFF");
  }
  /* dłoń samouczka */
  function hand(x, y) {
    const P = U.P;
    ctx.save(); ctx.translate(x, y); ctx.rotate(-0.35);
    /* dwa wypełnienia, każde ze swoim cieniem (cień dłoni pada na palec), jak wcześniej */
    U.shadowed(10, 6, "rgba(44,53,102,0.3)", () => { ctx.fillStyle = "#FFFFFF"; U.rr(-16, -46, 32, 70, 16); ctx.fill(); }, [["r", -16, -46, 32, 70, 16]]);
    U.shadowed(10, 6, "rgba(44,53,102,0.3)", () => { ctx.fillStyle = "#FFFFFF"; U.rr(-30, 0, 64, 56, 24); ctx.fill(); }, [["r", -30, 0, 64, 56, 24]]);
    ctx.strokeStyle = P.ink; ctx.lineWidth = 5; U.rr(-16, -46, 32, 70, 16); ctx.stroke(); U.rr(-30, 0, 64, 56, 24); ctx.stroke();
    ctx.fillStyle = "#FFFFFF"; ctx.fillRect(-13, -2, 26, 12);
    ctx.restore();
  }
  const M_ITEMS = window.Meta.ITEMS;
  /* kłódka z numerem poziomu na zablokowanym dopalaczu */
  function lockMark(x, y, lv) {
    U.pill(x - 52, y + 6, 104, 44, "rgba(255,255,255,0.97)");
    I.lock(x - 22, y + 24, 14, U.P.ink2);
    U.text(String(lv), x + 16, y + 29, 26, U.P.ink);
  }
  /* ikona dopalacza w ekranach (sklep, nagrody) */
  /* marynarz do ekranów (awatar, wygrana): stopy w (x, y), wysokość h pikseli */
  /* duzi marynarze (ilustracje, awatar, wygrana): osobny atlas 3× ostrzejszy, z czapką Mikołaja wymodelowaną w 3D
     i widokiem z przodu (front); do czasu wczytania rysujemy małego z atlasu tłumu */
  const LH = window.LUDZIE_HD, peopleHD = new Image();
  let hdReady = false;
  if (LH) { peopleHD.onload = () => { hdReady = true; }; peopleHD.src = "assets/ludzie_hd.webp"; }
  /* view: brak = z góry jak w grze, "front" = z przodu (awatar), "il" = kamera 30° (ilustracje, wygrana) */
  function sailorIcon(color, pose, x, y, h, hat, view) {
    const f = L.frames["marynarz_" + color + "_" + pose] || L.frames["marynarz_" + color + "_0"], s = h / f[3];
    const hk = "marynarz_" + color + "_" + (view === "front" ? "front" : (pose === 3 ? "3" : "0") + (view === "il" ? "_il" : "")) + (hat ? "_cz" : "");
    const fh = hdReady && LH.frames[hk];
    if (fh) {
      const k = s * L.ppu / LH.ppu;
      ctx.drawImage(peopleHD, fh[0], fh[1], fh[2], fh[3], x - fh[4] * k, y - fh[5] * k, fh[2] * k, fh[3] * k);
      return;
    }
    ctx.drawImage(people, f[0], f[1], f[2], f[3], x - f[4] * s, y - f[5] * s, f[2] * s, f[3] * s);
    if (hat) santaHat(x - f[4] * s + f[2] * s * 0.5, y - f[5] * s + (pose === 3 ? h * 0.02 : -h * 0.07), h * 0.44);
  }
  /* marynarz gracza z garderoby: warstwy renderu z przodu (ciało, policzki, oczy, czapka) składane w jedną postać.
     Stopy w (x, y), u = pikseli na jednostkę świata (wzrost bez czapki ≈ 0,46 u). o.blink: na chwilę oczy zamknięte. */
  const SZ = window.SZAFA, szafa = new Image();
  let szReady = false;
  if (SZ) { szafa.onload = () => { szReady = true; }; szafa.src = "assets/szafa.webp"; }
  /* obrót (kajuta, 21.12): te same warstwy z 15 stron co 22,5° (assets/szafa_obrot_*.webp, art3d/szafa_obrot.py).
     Atlasy wczytywane dopiero, gdy kajuta o nie poprosi; do tego czasu marynarz stoi przodem. */
  const OBR = {};
  function lookKeys(color, look, blink) {
    const keys = ["cialo_" + color];
    if (look.stroj && look.stroj !== "brak") keys.push("stroj_" + look.stroj);
    if (look.policzki !== "brak") keys.push(look.policzki === "piegi" ? "policzki_piegi" : "policzki_" + look.policzki + "_" + color);
    keys.push("oczy_" + (blink && ["slodkie", "kropki", "zdziwione"].includes(look.oczy) ? "spiace" : look.oczy));
    if (look.czapka !== "brak") keys.push("czapka_" + look.czapka + (look.czapka === "marynarska" ? "_" + color : ""));
    if (look.zwierzak && look.zwierzak !== "brak") keys.push("zwierzak_" + look.zwierzak);
    return keys;
  }
  /* wczytuje tylko atlasy rzeczy, które marynarz ma na sobie (ciało: tylko jego kolor); true = wszystkie gotowe */
  function obrotReady(color, look) {
    const S = window.SZAFA_OBROT; if (!S || !color || !look) return false;
    let ok = true;
    for (const key of lookKeys(color, look, true).concat(lookKeys(color, look, false))) {
      const f = S.frames[key + "@22.5"] || S.frames[key + "@180"]; if (!f) continue;
      let im = OBR[f[0]];
      if (!im) { im = OBR[f[0]] = new Image(); im.src = "assets/szafa_obrot_" + f[0] + ".webp"; }
      if (!(im.complete && im.naturalWidth)) ok = false; else warmImage(im);
    }
    return ok;
  }
  /* o.yaw: kąt w stopniach, dodatni = przód postaci w stronę prawej krawędzi ekranu */
  /* o.g: inne płótno (gotowe buzie w rankingu) */
  function sailorLook(color, look, x, y, u, o) {
    if (!szReady) return false;
    const ctx_ = (o && o.g) || ctx, S = window.SZAFA_OBROT, yaw = o && o.yaw ? (((Math.round(o.yaw / 22.5) * 22.5) % 360) + 360) % 360 : 0;
    const turned = yaw !== 0 && S && obrotReady(color, look);
    const k = u / (turned ? S.ppu : SZ.ppu), F = SZ.frames, keys = lookKeys(color, look, o && o.blink);
    if (turned) {
      for (const key of keys) {
        const f = S.frames[key + "@" + yaw];          // brak klatki = warstwa schowana za postacią (twarz od tyłu)
        if (f) ctx.drawImage(OBR[f[0]], f[1], f[2], f[3], f[4], x - f[5] * k, y - f[6] * k, f[3] * k, f[4] * k);
      }
      return true;
    }
    for (const key of keys) {
      const f = F[key];
      if (f) ctx_.drawImage(szafa, f[0], f[1], f[2], f[3], x - f[4] * k, y - f[5] * k, f[2] * k, f[3] * k);
    }
    return true;
  }
  /* czapka Mikołaja na głowie marynarza (święta): czerwony stożek z białym otokiem i pomponem */
  function santaHat(cx, top, s) {
    ctx.save();
    const gr = ctx.createLinearGradient(cx - s * 0.5, top - s * 0.4, cx + s * 0.5, top + s * 0.3);
    gr.addColorStop(0, "#FF5A55"); gr.addColorStop(1, "#C3162A");
    ctx.fillStyle = gr;
    ctx.beginPath();
    ctx.moveTo(cx - s * 0.5, top + s * 0.3);
    ctx.quadraticCurveTo(cx - s * 0.32, top - s * 0.42, cx + s * 0.5, top - s * 0.3);
    ctx.quadraticCurveTo(cx + s * 0.3, top - s * 0.05, cx + s * 0.5, top + s * 0.3);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.28)"; ctx.beginPath(); ctx.ellipse(cx - s * 0.12, top - s * 0.06, s * 0.14, s * 0.08, -0.5, 0, 7); ctx.fill();
    const band = ctx.createLinearGradient(0, top + s * 0.16, 0, top + s * 0.44);
    band.addColorStop(0, "#FFFFFF"); band.addColorStop(1, "#D6E6F5");
    ctx.fillStyle = band; ctx.beginPath(); ctx.ellipse(cx, top + s * 0.3, s * 0.6, s * 0.16, 0, 0, 7); ctx.fill();
    ctx.fillStyle = "#FFFFFF"; ctx.beginPath(); ctx.arc(cx + s * 0.52, top - s * 0.3, s * 0.15, 0, 7); ctx.fill();
    ctx.restore();
  }
  function itemIcon(id, x, y, s) {
    if (id === "tow") { sprite("motorowka_zolty_0", x, y + 8 * s, 0.75 * s); return; }
    if (id === "hint") { U.ico("zarowka", x, y, 112 * s); return; }
    if (U.ico("cuma", x, y, 108 * s)) return;
    ctx.fillStyle = "#fff"; round(x - 40 * s, y - 52 * s, 80 * s, 104 * s, 18 * s); ctx.fill();
    ctx.fillStyle = "#37AFEC"; round(x - 31 * s, y - 43 * s, 62 * s, 86 * s, 12 * s); ctx.fill();
    label("+", x, y - 4 * s, 66 * s, "#fff");
  }
  /* Nieruchome tło planszy (kolor wokół, obraz mapy, zimą dolna woda i lód) malujemy raz do płótna w rozdzielczości ekranu
     i w każdej klatce kładziemy je jednym drawImage. Wcześniej to było 3–4 malowania całego ekranu na klatkę, a na słabych
     telefonach o płynności decyduje właśnie liczba malowanych pikseli. Odtwarzane przy zmianie rozmiaru płótna. */
  let baseCv = null, baseKey = "";
  /* laguna: woda na turkusowo (raz, przy budowie tła; pas cum zostaje biały) */
  const Sw = SW.init({ U, ctx: () => ctx, now: () => now, W, H, SE, x0: () => wideView() ? viewX0() : 0, x1: () => wideView() ? viewX1() : 900,
    img: (n) => { if (n !== "ryba") return DEK[n]; if (!DEK.ryba) { DEK.ryba = new Image(); DEK.ryba.src = "assets/dom_ryba.webp"; } return DEK.ryba; },
    fish: (c, im, f, o, tail) => {
      const R = window.DOM_RYBA;
      c.save(); c.translate(R.ogon[0], R.ogon[1]); c.rotate(tail); c.drawImage(im, o[0], o[1], o[2], o[3], -o[4], -(o[5] - R.lift), o[2], o[3]); c.restore();
      c.drawImage(im, f[0], f[1], f[2], f[3], -f[4], -(f[5] - R.lift), f[2], f[3]);
    } });
  let postCv = null;
  /* wersja przeglądarkowa w poziomie: po bokach kolumny port z ekranu głównego, odbity na przemian, rozmyty i przygaszony.
     Rozmycie przez zmniejszenie i powiększenie: działa w każdej przeglądarce, a liczy się raz na rozmiar okna. */
  const sideImg = WEB ? new Image() : null;
  if (sideImg) { sideImg.onload = () => { baseKey = ""; if (started) buildBase(); }; sideImg.src = "assets/dom_tlo.webp"; }
  let sideCv = null, sideKey = "";
  function paintSides(g) {
    if (!sideImg || !sideImg.naturalWidth) return false;
    const cw = canvas.width, ch = canvas.height, k = cw + "x" + ch;
    if (sideKey !== k) {
      const col = W * scale, tw = Math.max(col, ch * sideImg.naturalWidth / sideImg.naturalHeight), q = 150 / ch;
      const m = document.createElement("canvas"); m.width = Math.max(2, Math.round(cw * q)); m.height = 150;
      const mg = m.getContext("2d"); mg.imageSmoothingQuality = "high";
      for (let i = -Math.ceil(cw / tw / 2) - 1; i <= Math.ceil(cw / tw / 2) + 1; i++) {
        mg.setTransform((i % 2 ? -1 : 1) * q, 0, 0, q, (cw / 2 + i * tw) * q, 0);
        mg.drawImage(sideImg, -tw / 2 - 1, 0, tw + 2, ch);
      }
      if (!sideCv) sideCv = document.createElement("canvas");
      sideCv.width = cw; sideCv.height = ch;
      const sg = sideCv.getContext("2d"); sg.imageSmoothingQuality = "high"; sg.drawImage(m, 0, 0, cw, ch);
      sg.fillStyle = "rgba(20,34,96,0.30)"; sg.fillRect(0, 0, cw, ch);
      const x0 = Math.round(offX), x1 = x0 + Math.round(col), c = Math.min(offX, col * 0.12);
      for (const [a, b] of [[x0, x0 - c], [x1, x1 + c]]) {                    // cień pod krawędzią kolumny
        const gr = sg.createLinearGradient(a, 0, b, 0); gr.addColorStop(0, "rgba(10,20,70,0.45)"); gr.addColorStop(1, "rgba(10,20,70,0)");
        sg.fillStyle = gr; sg.fillRect(Math.min(a, b), 0, c, ch);
      }
      sideKey = k;
    }
    const x0 = Math.round(offX), x1 = x0 + Math.round(W * scale), r = cw - x1;
    g.setTransform(1, 0, 0, 1, 0, 0);
    if (x0 > 0) g.drawImage(sideCv, 0, 0, x0, ch, 0, 0, x0, ch);
    if (r > 0) g.drawImage(sideCv, x1, 0, r, ch, x1, 0, r, ch);
    return true;
  }
  function paintBase(g, wide) {
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = ICE() ? "#9FD6F2" : "#43C4EC";
    g.fillRect(0, 0, canvas.width, canvas.height);
    if (!wide) {
      g.fillStyle = ICE() ? "#3DBDEB" : "#BDE6F4";
      g.fillRect(0, offY + 1000 * scale, canvas.width, canvas.height);
    }
    g.setTransform(scale, 0, 0, scale, offX, offY);
    if (tabletView()) {
      const x0 = viewX0(), x1 = viewX1();
      g.drawImage(bg, 0, 0, bg.naturalWidth, bg.naturalHeight * (732 / H), x0, 0, x1 - x0, 732);
      g.fillStyle = "#EDF4FF"; g.fillRect(x0, 732, x1 - x0, 278);
      g.drawImage(bg, 0, bg.naturalHeight * (1010 / H), bg.naturalWidth, bg.naturalHeight * (1 - 1010 / H), x0, 1010, x1 - x0, H - 1010);
      /* 21.12: pachołki między cumami (na telefonie są w obrazku tła, na iPadzie ich brakowało) */
      const kx = bg.naturalWidth / W, ky = bg.naturalHeight / H, b = window.PORT.berths;
      const ps = [b[0] - 55].concat(b.slice(0, -1).map((x, i) => (x + b[i + 1]) / 2), [b[b.length - 1] + 55]);
      if (!postCv) {                                                  // sam pachołek (brązowe piksele), bez kawałka cumy i ściętego cienia
        postCv = document.createElement("canvas"); postCv.width = Math.round(32 * kx); postCv.height = Math.round(28 * ky);
        const pg = postCv.getContext("2d"); pg.drawImage(bg, 215 * kx, 762 * ky, 32 * kx, 28 * ky, 0, 0, postCv.width, postCv.height);
        const im = pg.getImageData(0, 0, postCv.width, postCv.height), d = im.data;
        for (let i = 0; i < d.length; i += 4) d[i + 3] = clamp((d[i] - d[i + 2] - 24) * 6, 0, 255);
        pg.putImageData(im, 0, 0);
      }
      for (const x of postsWide(ps)) {
        const sh = g.createRadialGradient(x + 12, 778, 2, x + 12, 778, 20);
        sh.addColorStop(0, "rgba(50,60,110,0.35)"); sh.addColorStop(1, "rgba(50,60,110,0)");
        g.fillStyle = sh; g.fillRect(x - 10, 756, 44, 44);
        g.drawImage(postCv, x - 16, 762, 32, 28);
      }
    } else g.drawImage(bg, 0, 0, W, H);
    if (ICE()) drawWinterBase(g);
    Sw.paint(g, WORLD());
    if (pcView()) paintPc(g);
    if (wide && !tabletView()) extendPlaySides(g);
    else if (pillarView() && !paintSides(g)) {
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = (WORLD().side || [])[0] || (ICE() ? "#9FD6F2" : "#43C4EC");
      const col = Math.round(W * scale);
      g.fillRect(0, 0, Math.round(offX), canvas.height);
      g.fillRect(Math.round(offX) + col, 0, canvas.width, canvas.height);
    }
    /* pełny ekran (20.12): telefon bywa wyższy niż plansza, więc pas nad nią to przedłużony górny skraj gotowego tła
       (zimą lód, latem woda), a nie inny kolor ze szwem */
    const top = Math.floor(offY);
    if (!wide && top > 0) { g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(g.canvas, 0, top + 1, canvas.width, 1, 0, 0, canvas.width, top + 1); }
  }
  /* budujemy od razu po wczytaniu tła i po zmianie rozmiaru, a nie w pierwszej klatce poziomu (pod menu plansza nie jest rysowana) */
  function buildBase() {
    if (!bg.complete || !bg.naturalWidth) return false;
    const key = canvas.width + "x" + canvas.height + "|" + scale + "|" + offX + "|" + offY + "|" + LOOK;
    if (key === baseKey) return true;
    if (!baseCv) baseCv = document.createElement("canvas");
    baseCv.width = canvas.width; baseCv.height = canvas.height;
    const b = baseCv.getContext("2d");
    b.imageSmoothingEnabled = true; b.imageSmoothingQuality = "high";
    paintBase(b, wideView()); baseKey = key;
    return true;
  }
  function drawBase(wide) {
    if (!buildBase()) { paintBase(ctx, wide); return; }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(baseCv, 0, 0);
  }
  let snapCv = null, snapKey = "";
  /* komputer: plansza jest przybliżona (PC.y0, PC.h), a okienka i menu mają własny układ 900×1948 dopasowany do wysokości okna */
  const pcK = () => PC.h / H;
  function rysujEkrany() {
    if (!pcView()) { E.draw(); return; }
    const k = pcK();
    ctx.save(); ctx.translate(450 * (1 - k), PC.y0); ctx.scale(k, k);
    try { E.draw(); } finally { ctx.restore(); }
    podMysza();
  }
  const naEkran = (x, y) => pcView() ? [450 + (x - 450) / pcK(), (y - PC.y0) / pcK()] : [x, y];
  function draw() {
    const wide = wideView();
    /* menu (Port, Sklep, Profil) zasłania planszę w całości: wtedy jej nie rysujemy */
    if (E.covers()) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = "#36BCE0"; ctx.fillRect(0, 0, canvas.width, canvas.height);
      if (pillarView()) paintSides(ctx);
      ctx.setTransform(scale, 0, 0, scale, offX, offY);
      ctx.save();
      if (pillarView()) { ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip(); }
      pm("tlo");
      rysujEkrany(); pm("ekrany");
      ctx.restore();
      drawProf();
      return;
    }
    /* Okienko z pełnym przyciemnieniem: plansza pod nim jest prawie niewidoczna, a jej rysowanie (setki operacji)
       dławiło słabe telefony (Redmi 13C: 25 FPS pod „Nowością”). Wtedy kopiujemy klatkę planszy zapamiętaną tuż
       przed pełnym przyciemnieniem. Konfetti, napisy i same okienka idą dalej na żywo. */
    const frozen = E.dimmed() && snapCv && snapKey === canvas.width + "x" + canvas.height;
    if (frozen) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(snapCv, 0, 0); pm("tlo");
      ctx.setTransform(scale, 0, 0, scale, offX, offY);
      ctx.save();
      if (pillarView()) { ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip(); }
    } else {
      drawBase(wide); pm("tlo");
      ctx.setTransform(scale, 0, 0, scale, offX, offY);
      ctx.save();
      if (pillarView()) { ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip(); }
      if (!pcView()) drawWater(); pm("woda");
      pcWoda(() => Sw.under(WORLD(), pcView())); pm("swiat");
      if (ICE() && !pcView()) drawIceSparkles();
      drawIce(); pm("lod");
      drawBanks(); drawDecor(); pm("boje");
      T.drawPiers(ctx); pm("pomosty");
      drawGates(); pm("bramy");
      drawCrowd(); pm("tlum");
      drawBerths(); pm("cumy");
      drawWinterBand(); pm("pas");
      drawParticles(false); pm("czastki");
      drawBoats(); drawParade(); pm("lodzie");
      drawHoppers(); pm("skoczki");
      drawBubbles(); pm("babelki");
      drawSnowfall(); pm("snieg");
      Sw.over(WORLD(), decor); if (pcView()) pcLatarnia(); pm("swiat");
      if (!["home", "win", "lose"].some((t) => E.has(t))) drawHud(); pm("hud");
      drawIntro();
      /* jest okienko: zapamiętaj planszę, zanim tło całkiem się przyciemni */
      if (E.stack.some((s) => now >= s.t)) {                 // okienka z opóźnionym startem jeszcze nie: przy paradzie kopiowaliśmy cały ekran co klatkę
        if (!snapCv) snapCv = document.createElement("canvas");
        if (snapCv.width !== canvas.width || snapCv.height !== canvas.height) { snapCv.width = canvas.width; snapCv.height = canvas.height; }
        const sg = snapCv.getContext("2d");
        sg.setTransform(1, 0, 0, 1, 0, 0); sg.globalCompositeOperation = "copy"; sg.drawImage(canvas, 0, 0); sg.globalCompositeOperation = "source-over";
        snapKey = canvas.width + "x" + canvas.height;
      } else snapKey = "";
    }
    drawParticles(true);
    for (const t of texts) {
      const k = (now - t.t) / 1.1;
      ctx.globalAlpha = k > 0.7 ? (1 - k) / 0.3 : 1;
      const s = back(clamp(k * 4, 0, 1));
      /* napis wyskakuje przez skalowanie płótna, a nie przez zmianę rozmiaru czcionki: litery 3D są w pamięci dla jednego
         rozmiaru i nie malują się od nowa w każdej klatce (to dawało szarpnięcia przy combo, iPhone p95 36 ms) */
      const sc = Math.max(0.1, s);
      ctx.save(); ctx.translate(t.x, t.y - k * 70); ctx.scale(sc, sc);
      U.title(t.text, 0, 0, t.size, { fill: ["#FFFFFF", t.color], sw: t.size * 0.22, depth: t.size * 0.08 });
      ctx.restore();
      ctx.globalAlpha = 1;
    }
    pm("napisy");
    rysujEkrany(); pm("ekrany");
    ctx.restore();
    drawProf();
  }
  /* ---------- automatyczna rozdzielczość ----------
     Co 3 s: odświeżanie ekranu = najkrótszy odstęp klatek (8,3 ms przy 120 Hz), najwyżej 16,7 ms, bo każdy telefon ma co najmniej 60 Hz
     (telefon, który równo trzyma 30 FPS, ma też najkrótszy odstęp 33 ms i bez tego limitu uchodziłby za płynny). Gdy typowa (środkowa) klatka
     trwa ponad 1,35× dłużej, telefon nie nadąża z malowaniem pikseli: zmniejszamy rozdzielczość o krok (2 → 1,75 → 1,5).
     Tylko w dół i nie poniżej 1,5× (przy 1,25× napisy na ostrych ekranach są już wyraźnie rozmyte), żeby obraz nie skakał. Pojedyncze szarpnięcia nie liczą się,
     bo patrzymy na medianę. Pomiar pomija schowaną kartę, pierwsze sekundy i okres zaraz po zmianie. */
  const AR = { gaps: [], from: -1 };
  function autoRes(gap, ms) {
    if (AR.from < 0 || arSkip) { AR.from = ms + (AR.from < 0 ? 5000 : 2000); arSkip = false; AR.gaps.length = 0; }   // start gry i nowy poziom: wczytywanie szarpie, nie mierzymy
    if (document.hidden || /[?&]hd/.test(location.search) || /stala/.test(location.hash)) { AR.gaps.length = 0; AR.from = ms + 2000; return; }
    if (!gap || ms < AR.from || gap > 250) return;
    AR.gaps.push(gap);
    if (AR.gaps.length < 150 || ms - AR.from < 3000) return;
    const g = AR.gaps.sort((a, b) => a - b), refresh = Math.min(16.7, Math.max(6.5, g[Math.floor(g.length * 0.03)])), med = g[g.length >> 1];
    AR.gaps.length = 0; AR.from = ms;
    const dev = window.devicePixelRatio || 1;
    if (med > refresh * 1.35 && Math.min(dev, resCap) > 1.5) {
      resCap = Math.max(1.5, Math.min(dev, resCap) - 0.25);
      const top = E.top();
      AR.why = (AR.why ? AR.why + " > " : "w dol: ") + resCap + "x (" + med.toFixed(0) + "/" + refresh.toFixed(0) + "ms " + Math.round(ms / 1000) + "s " + (top ? top.type : "gra") + ")";
      resize(); warmTexts();
      AR.from = ms + 2000;
      if (window.Capacitor) console.log("[fps] rozdzielczość w dół: " + resCap + "x (klatka " + med.toFixed(1) + " ms przy odświeżaniu " + refresh.toFixed(1) + " ms)");
    }
  }
  /* ---------- licznik klatek (ukryty): #fps w adresie albo 5 stuknięć w wersję w Opcjach ----------
     FPS z odstępów requestAnimationFrame (to widzi gracz), p95 i najgorsza klatka z ostatniej sekundy,
     czas logiki i rysowania na CPU oraz najdroższe warstwy. Rasteryzacja na GPU nie wchodzi w czasy warstw. */
  const PROF = { on: /fps/.test(location.hash + location.search) || store.get("przystan_fps", false), acc: {}, gaps: [], t: 0, upd: 0, drw: 0, n: 0, since: 0, lines: [], lastMs: 0 };
  function pm(name) { if (!PROF.on) return; const t = performance.now(); PROF.acc[name] = (PROF.acc[name] || 0) + (t - PROF.t); PROF.t = t; }
  function profFrame(gap, upd, drw) {
    PROF.gaps.push(gap); PROF.upd += upd; PROF.drw += drw; PROF.n++;
    const t = performance.now();
    if (t - PROF.since < 1000) return;
    const g = PROF.gaps.slice().sort((a, b) => a - b), n = PROF.n;
    const p95 = g[Math.floor(g.length * 0.95)] || 0, worst = g[g.length - 1] || 0;
    const top = Object.entries(PROF.acc).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => k + " " + (v / n).toFixed(1)).join("  ");
    PROF.lines = AR.why ? [AR.why] : [];
    PROF.lines.push(
      Math.round((g.length * 1000) / (t - PROF.since)) + " FPS   p95 " + p95.toFixed(1) + " ms   max " + worst.toFixed(1) + " ms",
      "logika " + (PROF.upd / n).toFixed(1) + " ms   rysowanie " + (PROF.drw / n).toFixed(1) + " ms   " + canvas.width + "x" + canvas.height + " (" + Math.min(window.devicePixelRatio || 1, resCap) + "x)",
      top);
    if (window.Capacitor) console.log("[fps] " + PROF.lines.join(" | "));
    PROF.gaps = []; PROF.acc = {}; PROF.upd = PROF.drw = PROF.n = 0; PROF.since = t;
  }
  function drawProf() {
    if (!PROF.on || !PROF.lines.length) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const fs = Math.round(canvas.width / 34);
    ctx.font = "bold " + fs + "px monospace"; ctx.textAlign = "left"; ctx.textBaseline = "top";
    const hh = fs * (0.3 + PROF.lines.length * 1.3);
    ctx.fillStyle = "rgba(0,0,0,0.62)"; ctx.fillRect(0, canvas.height - hh, canvas.width, hh);
    PROF.lines.forEach((l, i) => { ctx.fillStyle = AR.why && i === 0 ? "#FFD34D" : "#7CFF6B"; ctx.fillText(l, fs * 0.4, canvas.height - hh + fs * 0.2 + i * fs * 1.3); });
  }
  window.__prof = PROF;
  window.__fps = (on) => { PROF.on = on === undefined ? !PROF.on : !!on; store.set("przystan_fps", PROF.on); PROF.since = performance.now(); PROF.lines = []; return PROF.on; };
  let clockOffset = 0;                        // przesunięcie zegara po przewinięciu czasu w testach
  /* błąd w jednej klatce nie może zatrzymać gry na zawsze: następna klatka jest zamawiana zawsze */
  let badFrames = 0;
  function frame(ms) {
    requestAnimationFrame(frame);
    try { frameBody(ms); badFrames = 0; }
    catch (e) {
      if (badFrames++ < 3) console.error(e);
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1;
      if (badFrames === 30 && started) { try { E.closeAll(); load(level); E.open("home"); } catch (e2) { /* następna klatka spróbuje znowu */ } }      // ekran, który psuje każdą klatkę: wracamy do portu
    }
  }
  function frameBody(ms) {
    tick = ms;
    now = ms / 1000 + clockOffset;
    const dt = Math.min(0.05, last ? now - last : 1 / 60);
    last = now;
    if (!started) { boot(); warmTexts(); started = true; if (window.Ladowanie) window.Ladowanie.koniec(); }
    const p0 = PROF.on ? performance.now() : 0;
    /* po wygranej plansza gra dalej (fajerwerki, ostatnia łódź), choć w kolejce czeka już awans, skrzynia portu albo koło */
    tykDnia(ms);
    if (adBusy()) { /* reklama na ekranie: nic się nie dzieje pod spodem */ }
    else if (won || !E.pausing()) { step(); update(dt); } else { updateFx(dt); if (intro) intro.t = Math.max(intro.t, now + 0.15); }
    const p1 = PROF.on ? performance.now() : 0; PROF.t = p1;
    draw();
    if (PROF.on) profFrame(PROF.lastMs ? ms - PROF.lastMs : 16.7, p1 - p0, performance.now() - p1);
    autoRes(PROF.lastMs ? ms - PROF.lastMs : 0, ms);
    PROF.lastMs = ms;
    if (ms - tidyAt > 5000) { tidyAt = ms; tidyMemory(); }
  }
  /* pamięć w tle (24.12, iPhone): iOS zamyka zminimalizowane aplikacje zaczynając od najcięższych, a wtedy przepada rozpoczęty
     poziom. Przy schodzeniu w tło oddajemy gotowe napisy, cienie i kopie obrazków; po powrocie malują się od nowa.
     Android zostaje bez tego: tam malowanie od nowa trwa dłużej, a zysk jest mały. „?wtle” włącza wszędzie (do testów). */
  let tidyAt = 0;
  const tidyMemory = () => { U.tidy(); E.tidy(); mipTidy(window.UI.LIGHT ? Infinity : 45000); };      // gra i ekrany mają osobne zestawy napisów
  const FREE_BG = !window.UI.LIGHT || /[?&]wtle/.test(location.search);
  function releaseMemory() {
    U.release(); E.freeMemory(); mipTidy(-1);
    snapKey = ""; if (snapCv) snapCv.width = snapCv.height = 0;
  }
  document.addEventListener("visibilitychange", () => { if (!FREE_BG || !started) return; if (document.hidden) releaseMemory(); else warmTexts(); });

  /* ---------- dotyk ---------- */
  function pick(x, y) {
    let best = null, bestD = 1e9;
    for (const v of views) {
      if (v.mode !== "water") continue;
      const r = G.rectOf(v.b.x, v.b.y, v.b.kind, v.b.dir);
      const x0 = bx2(r[0]), x1 = bx2(r[2]), y0 = by2(r[3]) - 26 * zoom, y1 = by2(r[1]);
      /* małe łodzie (oddalona kamera w prototypie koła) łapią stuknięcie z większego marginesu; wygrywa najbliższa */
      const m = zoom < 1 ? 8 + (1 - zoom) * 40 : 8;
      if (x < x0 - m || x > x1 + m || y < y0 - (m - 8) || y > y1 + 6 + (m - 8)) continue;
      const d = Math.hypot(x - v.x, y - (v.y - 14));
      if (d < bestD) { best = v; bestD = d; }
    }
    return best;
  }
  const hit = (b, x, y) => Math.hypot(x - b.x, y - b.y) <= b.r + 14;
  const adBusy = () => !!(window.Reklamy && window.Reklamy.busy && window.Reklamy.busy());
  /* druga szansa na cumę: przycisk na dole i sam kafel „+1” przy nabrzeżu robią to samo */
  function tapBerthBoost() {
    const locked = state.berths.some((b) => b.type === "locked");
    if (!META.isUnlocked("berth")) { sfx.thud(); float(W / 2, BTN.berth.y - 130, F.unlockAt(M_ITEMS.berth.unlock), "#FFFFFF", 40); }
    else if (!locked) sfx.thud();
    else if (META.has("berth")) { sfx.pop(); META.use("berth"); openBerth(); }
    else { sfx.pop(); const st = state; E.ad(() => { if (st === state) openBerth(); }); }
  }
  function press(x, y) {
    if (!started) return;
    if (adBusy()) { window.Reklamy.nudge(); return; }
    audio();
    /* stuknięcie w czasie parady: zegar gry skacze do okienka wygranej (monety i napisy razem z nim) */
    if (parade && won && now - parade.t < PARADE - 0.05) { if (now - parade.t > 0.35) { clockOffset += PARADE - (now - parade.t); } return; }
    if (E.press(...naEkran(x, y))) return;
    /* drugie, przypadkowe stuknięcie po DALEJ / PONÓW / ratunku trafiało w łódź pod palcem (a holownik potrafił ją zabrać) */
    if (now - guardAt < 0.3) return;
    if (hit(BTN.restart, x, y)) {
      sfx.pop();
      /* w środku poziomu restart za drugim stuknięciem: jedno przypadkowe kasowało cały poziom i użyte dopalacze */
      if (state.sent >= 3 && now - restartAt > 2.5) { restartAt = now; float(W / 2, 300 + hudY, tr("Stuknij jeszcze raz, żeby zacząć od nowa"), "#FFFFFF", 36); return; }
      load(level, chKey); guardAt = now; return;
    }
    if (hit(BTN.sound, x, y)) { sfx.pop(); E.open("settings"); return; }
    /* zablokowany dopalacz: stuknięcie mówi, od którego poziomu będzie */
    if (hintOn() && META.isUnlocked("hint") && hit(BTN.hint, x, y)) { tapHint(); return; }
    for (const id of hintOn() ? ["tow", "berth", "hint"] : ["tow", "berth"]) {
      if (!META.isUnlocked(id) && hit(BTN[id], x, y)) { sfx.thud(); float(W / 2, BTN[id].y - 130, F.unlockAt(M_ITEMS[id].unlock), "#FFFFFF", 40); return; }
    }
    if (META.isUnlocked("tow") && hit(BTN.tow, x, y)) {
      if (META.state.inv.tow <= 0) { sfx.pop(); E.open("shop"); }
      else if (state.berths[0].boat !== null) { sfx.thud(); float(W / 2, 760, tr("Złota cuma zajęta!"), "#FF3B30"); }
      else { towMode = !towMode; sfx.pop(); }
      return;
    }
    if (META.isUnlocked("berth") && hit(BTN.berth, x, y)) { tapBerthBoost(); return; }
    if (y > 780 && y < (pcView() ? 1010 : 975) && state.berths.some((b, i) => b.type === "locked" && Math.abs(x - berthX(i)) < 50)) { tapBerthBoost(); return; }
    const v = pick(x, y);
    if (v) tapBoat(v);
  }
  const toGame = (e) => { const r = canvas.getBoundingClientRect(), k = canvas.width / r.width; return [((e.clientX - r.left) * k - offX) / scale, ((e.clientY - r.top) * k - offY) / scale]; };
  canvas.addEventListener("pointermove", (e) => {
    if (e.buttons || e.pointerType === "touch") E.move(...naEkran(...toGame(e)));
    if (e.pointerType === "mouse" && SZEROKO) mysz = toGame(e);
  });
  /* komputer: kursor-rączka i podświetlenie tego, co pod myszą (łódź, przycisk poziomu, przycisk okienka); liczone raz na klatkę */
  let mysz = null, pod = null, kursor = "";
  if (SZEROKO) canvas.addEventListener("pointerleave", () => { mysz = null; });
  function podMysza() {
    if (!SZEROKO) return;
    let id = null, v = null;
    if (!started || !mysz || !pcView()) E.over(null);
    else {
      const [x, y] = mysz;
      if (E.over(...naEkran(x, y))) id = "ekran";
      else if (!E.top() && !won) {
        const b = [BTN.restart, BTN.sound, BTN.tow, BTN.berth].concat(hintOn() ? [BTN.hint] : []).find((q) => hit(q, x, y));
        if (b) { id = "przycisk"; pod = b; }
        else if ((v = pick(x, y))) id = "lodz";
        else if (y > 780 && y < 1010 && state.berths.some((q, i) => q.type === "locked" && Math.abs(x - berthX(i)) < 50)) id = "cuma";
      }
    }
    if (id !== "przycisk") pod = null;
    for (const q of views) { const cel = q === v ? 1 : 0; if (cel || q.hov) q.hov = Math.abs(cel - (q.hov || 0)) < 0.02 ? cel : (q.hov || 0) + (cel - (q.hov || 0)) * 0.3; }
    for (const k in BTN) { const q = BTN[k], cel = q === pod ? 1 : 0; q.hov = (q.hov || 0) + (cel - (q.hov || 0)) * 0.3; }
    const ks = id ? "pointer" : "default"; if (ks !== kursor) { kursor = ks; canvas.style.cursor = ks; }
  }
  /* komputer: klawisze. Esc wstecz albo pauza, Enter/spacja główny przycisk, R od nowa, 1-3 dopalacze */
  /* gra w ramce na cudzej stronie: kółko i klawisze przewijania nie ruszają tamtej strony (31.12: Firefox i Safari przewijały) */
  if (WEB) {
    window.addEventListener("wheel", (e) => { if (!e.ctrlKey) e.preventDefault(); }, { passive: false });
    window.addEventListener("keydown", (e) => { if (/^(Arrow(Up|Down|Left|Right)|Page(Up|Down)|Home|End)$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey && !/^(input|textarea|select)$/i.test(e.target.tagName || "")) e.preventDefault(); });
  }
  if (SZEROKO) window.addEventListener("keydown", (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || !started || adBusy()) return;
    const k = e.key.toLowerCase(), stuk = (b) => press(b.x, b.y);
    if (k === "escape" && ZASADY.bezEsc) return;
    if (k === "escape") { const r = E.back(); if (r === "pause" && !won) { sfx.pop(); E.open("settings"); } }
    else if (k === "enter" || k === " ") { e.preventDefault(); audio(); if (parade && won) press(W / 2, H / 2); else E.enter(); }
    else if (E.top() || won) return;
    else if (k === "r") stuk(BTN.restart);
    else if (k === "1") stuk(BTN.tow);
    else if (k === "2") stuk(BTN.berth);
    else if (k === "3" && hintOn()) stuk(BTN.hint);
  });
  ["pointerup", "pointercancel"].forEach((t) => canvas.addEventListener(t, () => E.release()));
  canvas.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    if (WEB) window.focus();      // gra w ramce na portalu: preventDefault zabiera jej fokus, a bez niego nie działają klawisze
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* stary WebView */ }
    const r = canvas.getBoundingClientRect(), k = canvas.width / r.width;
    press(((e.clientX - r.left) * k - offX) / scale, ((e.clientY - r.top) * k - offY) / scale);
  });

  /* Rozdzielczość płótna: do 2× piksele ekranu, a na telefonie, który nie nadąża, automatycznie niżej (patrz autoRes). */
  let resCap = 2;
  let lastSize = "", lastView = "";
  function resize() {
    const dpr = /[?&]hd/.test(location.search) ? Math.max(2, 1948 / window.innerHeight) : Math.min(window.devicePixelRatio || 1, resCap);
    const cw = window.innerWidth, ch = window.innerHeight;
    if (cw < 2 || ch < 2) return;
    const size = [cw, ch, dpr].join("|"), h0 = hudY;
    if (size === lastSize) { placeButtons(); if (hudY === h0) return; }      // nic się nie zmieniło (przeglądarka zgłasza to po kilka razy)
    lastSize = size;
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
    tmReset();
    canvas.style.width = cw + "px";
    canvas.style.height = ch + "px";
    scale = Math.min(canvas.width / W, canvas.height / H);
    if (pcView()) scale = canvas.height / PC.h;
    window.UI.minPx = pcView() && ch < 950 ? 11 * canvas.height / ch : 0;      // napisy w małym oknie: co najmniej 11 px (ui.js, atLeast)
    BERTH_Y = pcView() ? 920 : 876; LANE_TOP = pcView() ? 1076 : 1013;
    for (const k in tileCache) delete tileCache[k];
    offX = (canvas.width - W * scale) / 2;
    offY = pcView() ? -PC.y0 * scale : (canvas.height - H * scale) / 2;
    /* zmiana rozmiaru kasuje ustawienia kontekstu; „low” = szybkie paczki na Androidzie, a gładkość przy dużym zmniejszaniu
       dają gotowe pomniejszone kopie obrazków (ctx.drawImage na górze pliku) */
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "low";
    placeButtons();
    buildBase();
    /* sama rozdzielczość (autoRes) nie rusza układu: tłum i ozdoby zostają, przerysowujemy tylko tło */
    const view = [cw, ch, hudY].join("|"), moved = view !== lastView;
    lastView = view;
    if (started && state && moved) {
      T.setSpread(tabletView() ? pierX : null, tabletView() ? viewX0() : 0, tabletView() ? viewX1() : 900, pcView());
      T.load(state, G.mapOf(state.level.map));
      fit(state.boats);
      views.forEach((v) => { if (v.mode === "water") { v.x = bx2(v.b.x); v.y = by2(v.b.y); } else if (v.mode === "berth") { v.x = berthX(state.berths.findIndex((q) => q.boat === v.b.id)); v.y = BERTH_Y; v.settle = -1; } });
      decor = pcView() ? [] : placeDecor().concat(placeIce());                       // obrót lub zmiana okna: ozdoby na nowo, bo pomosty się przesunęły
    }
    if (started) warmTexts();
  }
  window.addEventListener("resize", resize);
  window.addEventListener("load", resize);
  if (window.visualViewport) window.visualViewport.addEventListener("resize", resize);
  resize();

  soundOn = META.setting("sound");
  musicOn = META.setting("music") !== false;
  soundVol = vol01(META.setting("soundVol")); musicVol = vol01(META.setting("musicVol"));

  /* aplikacja na telefon (Capacitor): systemowe „wstecz” i cisza w tle */
  const CapApp = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App;
  if (CapApp) CapApp.addListener("backButton", () => {
    const r = E.back();
    if (r === "pause") { sfx.pop(); E.open("settings"); }                 // w trakcie poziomu „wstecz” = pauza z opcjami
    else if (r === "exit") CapApp.minimizeApp();
  });
  /* reklama na pełnym ekranie: gra cichnie (na iPhonie strona działa pod reklamą) */
  if (window.Reklamy) {
    window.Reklamy.onPause(() => { if (ac) { loopsStale = true; ac.suspend(); } });
    window.Reklamy.onResume(() => { tykMs = 0; wakeBack(); });      // czas reklamy nie liczy się do czasu poziomu
  }
  const wakeBack = () => { if (ac && (soundOn || musicOn)) { wake(); setTimeout(wake, 300); setTimeout(wake, 1000); setTimeout(() => { if (ac && ac.state !== "running" && !document.hidden) deadSince = performance.now() - 2000; }, 1500); setLoopVols(); } };
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) Mirror.flush();
    if (!ac) return;
    if (document.hidden) { loopsStale = true; const p = ac.suspend(); if (p && p.catch) p.catch(() => {}); } else wakeBack();
  });
  window.addEventListener("pageshow", wakeBack); window.addEventListener("focus", wakeBack);
  if (CapApp && CapApp.addListener) CapApp.addListener("appStateChange", (st) => { if (st && st.isActive) wakeBack(); else loopsStale = true; });
  const hash = DEMO ? null : /poziom=(\d+)/.exec(location.hash);
  level = hash ? +hash[1] : DEMO ? Math.min(META.level, DEMO_N) : META.level;

  let pending = 6;
  const ready = () => { --pending; if (window.Ladowanie) window.Ladowanie.krok(6 - pending, 6); if (pending === 0) { requestAnimationFrame(frame); if (window.Reklamy) setTimeout(() => window.Reklamy.start(), 1200); } };
  Mirror.restore(ready);
  /* czcionka Nunito (OFL) w grze: na telefonach nie ma Arial Black i napisy spadały na zwykłe Roboto */
  (function loadFonts() {
    const LAT = "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD";
    const EXT = "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+1E00-1E9F,U+20A0-20AB,U+20AD-20C0,U+2C60-2C7F,U+A720-A7FF";
    if (!window.FontFace || !document.fonts) { ready(); return; }
    const faces = [];
    for (const w of ["800", "900"]) for (const [sub, range] of [["latin", LAT], ["latin-ext", EXT]])
      faces.push(new FontFace("Nunito", "url(assets/fonts/nunito-" + sub + "-" + w + "-normal.woff2) format('woff2')", { weight: w, unicodeRange: range }));
    let done = false;
    const go = () => { if (!done) { done = true; ready(); } };
    Promise.all(faces.map((f) => f.load().then((ff) => document.fonts.add(ff)))).then(go, go);
    setTimeout(go, 2500);                              // bez sieci gra rusza i tak, z czcionką zapasową
  })();
  const hot = window.claude && window.claude.hot;
  const resume = (data) => { if (data && data.level) level = data.level; ready(); };
  if (hot && hot.snapshot) hot.snapshot(() => ({ level }));
  if (hot && hot.ready) hot.ready(resume); else resume((hot && hot.data) || {});
  /* duże arkusze dekodujemy w tle, zanim gra ich użyje (inaczej robi to wątek gry w pierwszej klatce) */
  const decoded = (img) => { let once = false; const go = () => { if (!once) { once = true; ready(); } }; if (img.decode) { img.decode().then(go, go); setTimeout(go, 2000); } else go(); };
  atlas.onload = () => decoded(atlas);
  people.onload = () => decoded(people);
  people.src = "assets/ludzie.webp";
  atlas.src = "assets/atlas.webp";
  bg.onload = () => { buildBase(); ready(); };
  bg.src = "assets/tlo_baza.webp";

  /* dodatkowa cuma do końca poziomu (z zapasu, za reklamę albo za monety) */
  function openBerth() {
    if (G.unlock(state) < 0) return;
    usedBoost = true;
    fullSince = 0;
    if (hint && hint.left) hintCalc(hint.left); else if (hint && hint.phase !== "buy") hint = null;
    /* reklama z kłódki przy cumach mogła się skończyć już po wyskoczeniu „PORT PEŁNY”: nowa cuma zamyka to okienko */
    lost = false;
    { const w = E.stack.find((x) => x.type === "lose"); if (w) E.close(w); }
    float(450, 760, tr("Nowa cuma!"), "#2FBF22", 60);
    sfx.full(1);
  }
  /* opcje ratunku po przegranej: najpierw to, co gracz ma, potem reklama, potem monety */
  function rescueOptions() {
    const out = [], locked = state.berths.some((b) => b.type === "locked"), back_ = () => { E.close(); fullSince = 0; lost = false; guardAt = now; };      // uratowany poziom to nie przegrana (passa zostaje)
    if (locked && META.has("berth"))
      out.push({ text: tr("UŻYJ CUMY"), count: META.state.inv.berth, tone: "mint", icon: "berth", fn: () => { back_(); META.use("berth"); openBerth(); } });
    if (META.has("tow") && state.berths[0].boat === null)
      out.push({ text: tr("HOLOWNIK"), count: META.state.inv.tow, tone: "mint", icon: "tow", fn: () => { back_(); towMode = true; } });
    if (locked) {
      if (!(ZASADY.ratunekRaz && filmRatunek)) out.push({ text: tr("WOLNA CUMA"), tone: "butter", icon: "video", fn: () => { const st = state; E.ad(() => { if (st === state) { filmRatunek = true; back_(); openBerth(); } }); } });
      if (out.length < 3 && !window.AHOY.bezReklam) out.push({ text: tr("Cuma").toUpperCase(), price: M_ITEMS.berth.price, tone: "lilac", icon: "berth",
        fn: META.coins >= M_ITEMS.berth.price ? () => E.open("confirm", { name: tr("Cuma"), price: M_ITEMS.berth.price, cur: "coin", item: "berth", fn: () => { if (META.payRescue()) { back_(); openBerth(); } } }) : null });
    }
    return out.slice(0, 3);
  }
  /* portal z reklamami między poziomami (Reklamy.przerwa jest tylko w jego łączniku): przejście dalej czeka, aż reklama się skończy */
  function przerwa(miejsce, dalej) {
    const R = window.Reklamy, st = state;
    if (R && R.przerwa) R.przerwa(miejsce, level, () => { guardAt = now; if (st === state) dalej(); }); else dalej();
  }
  function countLoss() { if (lost) { if (!challenge) META.loseLevel(); lost = false; } }
  const E = window.Ekrany({
    meta: META, ctx, now: () => now, sfx, itemIcon, sailorIcon, sailorLook, szafaImg: () => (szReady ? szafa : null), obrotReady, warmImage, season: SEASON,
    bleed: () => bleedView(),
    tablet: () => tabletView(),
    pc: () => pcView(),
    safeTop: () => hudY,
    spreadX,
    view: () => pcView() ? { x0: naEkran(viewX0(), 0)[0], x1: naEkran(viewX1(), 0)[0], y0: 0, y1: H } : ({ x0: bleedView() ? viewX0() : 0, x1: bleedView() ? viewX1() : W, y0: bleedView() ? -offY / scale : 0, y1: bleedView() ? (canvas.height - offY) / scale : H }),
    /* sprite z atlasu wpasowany w szerokość w (ikony łodzi w profilu) */
    spriteFit(key, x, y, w) { const f = A.frames[key]; if (!f) return false; const s = w / f[2]; ctx.drawImage(atlas, f[0], f[1], f[2], f[3], x - w / 2, y - f[3] * s / 2, w, f[3] * s); return true; },
    draw: { round, label, button },
    act: {
      play: () => begin(),
      next: () => { if (DEMO && level >= DEMO_N) { E.closeAll(); load(DEMO_N); E.open("home"); E.open("demo", {}); return; } przerwa("level_completed", () => { load(level + 1); begin(); }); },
      /* demo: ile ma poziomów, czy już przeszło, sklepy i start od początku */
      /* zgoda na statystyki gry (null = pomiar wyłączony w tej wersji) */
      pomiar: () => (PM.wlaczony ? PM.zgoda : null),
      pomiarUstaw: (tak) => { PM.ustaw(tak, META.state.created, level); Mirror.teraz(); guardAt = now; },        // kopia od razu: wycofana zgoda nie może wrócić ze starej
      pomiarReklama: (byla) => PM.reklama(byla),
      demo: DEMO ? { n: DEMO_N, looks: DEMO.poziomy.map((p) => p.look), sklepy: DEMO.sklepy, koniec: demoKoniec, odNowa: () => { META.state.maxLevel = 1; load(1); begin(); } } : null,
      retry: () => przerwa("level_failed", () => { countLoss(); load(level, chKey); begin(); }),
      home: () => przerwa("menu", () => { countLoss(); const n = Math.min(won && !challenge ? level + 1 : level, DEMO_N || Infinity); E.closeAll(); load(n); E.open("home"); if (!E.featurePopup(0.5)) E.promo(0.5); }),
      playChallenge: (key) => { load(level, key || true); begin(); },
      levelNow: () => level,
      isHard: (n) => (KOLO ? G.koloSpec(n) : TIDE ? G.tideSpec(n) : specOf(n)).hard,
      /* Rejs: port poziomu n (w trybie koła brak portów) */
      port: (n) => (KOLO || TIDE || DEMO ? null : G.portOf(n)),
      isFinale: (n) => !KOLO && !TIDE && !DEMO && G.isFinale(n),
      dek: (n) => DEK[n === "boja" && SEASON !== "swieta" ? "bojam" : n],   // choinka na boi tylko w święta
      inLevel: () => !E.has("home"),
      rescueOptions,
      /* okienka podpowiedzi */
      hintPaid: () => { if (hint && hint.phase === "buy") hintGo(hint); },
      hintDrop: () => { if (hint && !hint.left) hint = null; guardAt = now; },
      hintBerth: () => { guardAt = now; tapBerthBoost(); },
      hintTow: (boat) => { guardAt = now; if (hint) hint.boat = boat; towMode = true; },
      setSound: (v) => { soundOn = v; META.setting("sound", v); if (v) audio(); setLoopVols(); },
      setMusic: (v) => { musicOn = v; META.setting("music", v); if (v) unlockAudio(); setLoopVols(); },
      /* położenie suwaka 0..1 (pierwiastek z głośności); wyłączony dźwięk = 0 */
      version: VERSION, safeInfo: () => safeSrc + " " + safeCss, dev: DEV, web: WEB, perly: PERLY, canVib: CAN_VIB,
      openUrl: (url) => { if (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()) window.location.href = url; else window.open(url, "_blank", "noopener"); },
      vol: (kind) => (kind === "sound" ? (soundOn ? Math.sqrt(soundVol) : 0) : (musicOn ? Math.sqrt(musicVol) : 0)),
      setVol,
      afterReset: () => { if (!DEMO) Mirror.reset(META.state); E.closeAll(); soundOn = META.setting("sound"); musicOn = META.setting("music") !== false; soundVol = 1; musicVol = 1; setLoopVols(); load(1); E.open("home"); },
    },
  });
  /* start aplikacji: menu nad podglądem poziomu, a jeśli czeka nagroda dnia – kalendarz na wierzchu */
  function boot() {
    load(level);
    /* pierwsza klatka planszy powstaje jeszcze pod ekranem ładowania: łodzie „?”, refleksy wody, tłum w WebGL i pomniejszone kopie
       obrazków tworzą się raz, a na Redmi pierwsze wejście w poziom stało przez to ponad 2 s (21.12) */
    for (const k in DEK) warmImage(DEK[k]);
    ctx.save(); ctx.translate(-900, -900); mysteryBoat("motorowka", 0, BOARD_S); ctx.restore();
    for (let L = 4; L <= 44; L += 2) { waveArc(-900, -900, L, false); waveArc(-900, -900, L, true); }      // wszystkie długości fal od razu: każda nowa pieczątka w trakcie gry to drobne szarpnięcie
    try { draw(); } catch (e) { console.error(e); }
    if (hash) { begin(); return; }
    E.open("home");
    if (E.featurePopup(0.7)) return;
    if (META.feature("daily").unlocked && META.daily().canClaim) E.open("daily", {}, 0.7);
    else E.promo(0.7);
  }

  /* uchwyt do automatycznych testów w przeglądarce */
  /* narzędzia testowe: w przeglądarce i w wersji diagnostycznej (gra wczytana z komputera, http://localhost:8766) */
  if (DEV || location.origin === "http://localhost:8766" || (WEB && location.hostname === "127.0.0.1")) window.__gra = {
    /* tylko do testów: przewija grę o sec sekund bez rysowania (działa też, gdy karta jest schowana) */
    sailor: (c, p, x, y, h, hat, v) => sailorIcon(c, p, x, y, h, hat, v), ctx: () => ctx, decor: () => decor, pier: () => T.pierCanvas,
    float: (t, c, s) => float(W / 2, 1070, t, c || "#FF7A00", s || 92),
    audio: () => ({ ac, sfxBus, musicBus, ambBus, BUF, sfx, musicOn, soundOn }),
    sim(sec) { const dt = 1 / 30; for (let t = 0; t < sec; t += dt) { clockOffset += dt; now += dt; last = now; step(); if (challenge) tykaj(dt); update(dt); } },
    /* tylko do testów: narysuj klatkę od razu (działa też w schowanej karcie) */
    drawNow() { draw(); },
    widok() { return { scale, offX, offY, pc: pcView() }; },
    /* tylko do testów: to samo co zejście w tło i zwykłe sprzątanie */
    release: () => releaseMemory(), tidy: () => tidyMemory(),
    get cg() { return CG; }, get mip() { return mipStat; },
    get state() { return state; }, get views() { return views; }, get level() { return level; }, get now() { return now; },
    get panel() { return E.stack.find((x) => x.type === "win" || x.type === "lose") || null; },
    get screens() { return E.stack.map((x) => x.type); },
    meta: META, ekrany: E, pomiar: PM, begin: () => begin(),
    press, load: (n, ch) => { E.closeAll(); load(n, ch); }, get challenge() { return challenge; }, get dzien() { return { key: chKey, maxCum, czas, medal: medalTeraz() }; },
    tapId: (id) => tapBoat(views[id]), get hint() { return hint; }, tapHint: () => tapHint(), limit0: () => { hintsUsed = 0; }, get btn() { return BTN; },
  };
})();
