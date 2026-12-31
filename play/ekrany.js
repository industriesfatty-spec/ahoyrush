/* Ekrany Przystani nad grą (wersja z 18.12: pastelowa, z zakładkami i profilem).
   Menu główne ma trzy zakładki na dole: Sklep, Port (start poziomu) i Profil (statystyki, odznaki, awatar).
   Okienka: wygrana, przegrana, nagroda dnia (seria dni), zadania, sklep w trakcie gry, opcje, awans, nowy dopalacz,
   reklama (na razie udawana), powiadomienia. Rysowane na płótnie gry (900 × 1948) elementami z ui.js.
   Ekrany leżą na stosie: open() kładzie na wierzch, close() zdejmuje; dotyk dostaje tylko ekran na wierzchu.
   Przyciski rejestrują się przy rysowaniu, więc to, co widać, jest tym, co da się stuknąć. */
(function (root) {
  "use strict";
  function Ekrany(env) {
    const M = env.meta, A = env.act;
    /* języki (i18n.js): TX("…") stały napis, FX.nazwa(…) napis z liczbą */
    const TX = window.I18N.t, FX = window.I18N.f;
    const W = 900, H = 1948;
    const view = () => env.view ? env.view() : { x0: 0, x1: W, y0: 0, y1: H };
    const tablet = () => !!(env.tablet && env.tablet());
    const pc = () => !!(env.pc && env.pc());                    // komputer: szerokie okno, większe okienka i układ w dwóch kolumnach
    const midX = () => { const v = view(); return (v.x0 + v.x1) / 2; };
    const U = window.UI(() => env.ctx, () => env.now()), P = U.P, I = U.I;
    let stack = [], toasts = [], flies = [], hits = [], inFlight = 0, pillPop = -1, pressed = null, pressedAt = 0;
    const now = () => env.now();
    const c = () => env.ctx;
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    const back = (t) => 1 + 2.7 * Math.pow(t - 1, 3) + 1.7 * Math.pow(t - 1, 2);
    const easeOut = (t) => 1 - Math.pow(1 - t, 3);
    const since = (s, d) => now() - s.t - (d || 0);
    const COL = { czerwony: P.peach, niebieski: P.sky, zielony: P.mint, zolty: P.butter, fioletowy: P.lilac, rozowy: P.pink, pomaranczowy: ["#FFD2A8", "#FFA45C", "#D97A2E"] };

    /* ---------- ilustracje (eventy, wyzwanie): ładowane w tle, do czasu załadowania rysujemy gradient ---------- */
    const PICS = {};
    function pic(name) {
      let im = PICS[name];
      if (!im) { im = PICS[name] = new Image(); im.src = "assets/" + name + ".webp"; }
      return im.complete && im.naturalWidth ? im : null;
    }
    ["ev_swieta", "dom_tlo", "dom_ludzie", "kajuta_tlo", "kajuta_pilka", "dom_czapka", "dom_ryba", "dom_krzeslo", "dom_lodz_" + M.state.avatar].forEach(pic);   // łódź gracza razem z tłem: wcześniej doskakiwała po ekranie ładowania
    /* obrazek wypełnia prostokąt (przycięty jak background-size: cover); fx, fy – który fragment zostaje (0–1) */
    function cover(name, x, y, w, h, fx, fy, fallback) {
      const g = c(), im = pic(name);
      if (!im) { g.fillStyle = U.vgrad(y, y + h, fallback ? fallback[0] : "#8E7BE8", fallback ? fallback[1] : "#3FA8E8"); g.fillRect(x, y, w, h); return; }
      const iw = im.naturalWidth, ih = im.naturalHeight, sc = Math.max(w / iw, h / ih), sw = w / sc, sh = h / sc;
      g.drawImage(im, clamp((iw - sw) * (fx === undefined ? 0.5 : fx), 0, iw - sw), clamp((ih - sh) * (fy === undefined ? 0.5 : fy), 0, ih - sh), sw, sh, x, y, w, h);
    }
    /* płatki śniegu nad ilustracją */
    function snow(x, y, w, h, n) {
      const g = c(), t = now();
      /* wydajność (20.12): płatki tej samej jasności jedną ścieżką (3 wypełnienia zamiast n) */
      const grp = [new Path2D(), new Path2D(), new Path2D()];
      for (let i = 0; i < n; i++) {
        const sp = 40 + (i % 5) * 14, px = x + ((i * 137.5 + Math.sin(t * 0.8 + i) * 16) % w + w) % w, py = y + ((i * 71.3 + t * sp) % h), r = 3 + (i % 3) * 1.6;
        grp[i % 3].moveTo(px + r, py); grp[i % 3].arc(px, py, r, 0, 7);
      }
      grp.forEach((p, k) => { g.fillStyle = "rgba(255,255,255," + (0.55 + k * 0.15) + ")"; g.fill(p); });
    }

    /* ---------- stos ekranów ---------- */
    function open(type, data, delay) { const s = { type, data: data || {}, t: now() + (delay || 0) }; stack.push(s); return s; }
    function close(s) { const i = stack.indexOf(s || top()); if (i >= 0) stack.splice(i, 1); }
    const top = () => stack[stack.length - 1] || null;
    const has = (type) => stack.some((s) => s.type === type);
    function closeAll() { stack = []; dimLast = 0; }             // bez okien nie ma przyciemnienia: inaczej przez jedną klatkę widać zamrożoną planszę bez paska poziomu
    const pausing = () => stack.some((s) => !["win", "lose"].includes(s.type));

    /* ---------- przyciski ---------- */
    const isDown = (id) => pressed === id && now() - pressedAt < 0.14;
    /* bezpieczny obszar u góry (iPhone: wyspa/wycięcie, 20.12): ile jednostek gry zejść w dół; HT = przesunięcie i skala,
       w jakich rysuje się bieżący kawałek, żeby stuknięcia trafiały tam, gdzie widać przycisk */
    const safeTop = () => (env.safeTop ? env.safeTop() : 0);
    let HT = { dx: 0, dy: 0, k: 1 }, pcOkno = false;
    /* kawałek ekranu przestawiony i powiększony: punkt (sx, sy) układu telefonu ląduje w (x, y) z powiększeniem k; stuknięcia idą za nim */
    function blok(sx, sy, x, y, k, fn) {
      const g = c(), was = HT;
      g.save(); g.translate(x - sx * k, y - sy * k); g.scale(k, k);
      HT = { dx: was.dx + (x - sx * k) * was.k, dy: was.dy + (y - sy * k) * was.k, k: was.k * k };
      try { fn(); } finally { HT = was; g.restore(); }
    }
    function blokStart(sx, sy, x, y, k) {
      const g = c(), was = HT;
      g.save(); g.translate(x - sx * k, y - sy * k); g.scale(k, k);
      HT = { dx: was.dx + (x - sx * k) * was.k, dy: was.dy + (y - sy * k) * was.k, k: was.k * k };
      return () => { HT = was; g.restore(); };
    }
    const PUSTO = () => {};
    /* komputer: podstrona (garderoba, plakietka, kajuta) ma strzałkę i tytuł w lewym górnym rogu okna */
    function naglowek(id, t, max, s) {
      const kon = pc() ? blokStart(0, 0, view().x0 + 30, -10, PCK) : PUSTO;
      roundButton(id, 96, 84, 44, P.sky, (x, y) => { const g = c(); g.save(); g.translate(x, y); g.scale(-1, 1); I.play(0, 0, 30, "#FFFFFF"); g.restore(); }, () => close(s));
      U.title(t, 170, 86, 62, { align: "left", max: pc() ? 700 : max });
      kon();
    }
    /* napis po lewej i po prawej w jednym wierszu: lewy dostaje tyle miejsca, ile zostawi prawy (31.12: w małym oknie powiększone napisy wchodziły na siebie) */
    function wiersz(l, lx, r, rx, y, ls, lc, rs, rc, o) {
      o = o || {};
      const s = U.text(r, rx, y, rs, rc, Object.assign({ align: "right", max: 220 }, o.r)), g = c();
      const pw = g.measureText(r).width;                          // krój został po narysowaniu prawego napisu
      U.text(l, lx, y, ls, lc, Object.assign({ align: "left" }, o.l, { max: Math.min((o.l && o.l.max) || 9999, rx - pw - Math.max(16, s * 0.6) - lx) }));
    }
    const naEkr = (x, y) => [HT.dx + x * HT.k, HT.dy + y * HT.k];
    const PCK = 1.3;                                             // o tyle większe są na komputerze liczniki i ikony przy brzegach
    function hit(id, x, y, w, h, fn, drag) { if (fn) hits.push({ id, x: HT.dx + x * HT.k, y: HT.dy + y * HT.k, w: w * HT.k, h: h * HT.k, fn, drag }); }
    /* rysuje fn pod bezpiecznym obszarem: fit = cały ekran ściśnięty do reszty wysokości, bez fit = tylko zsunięty */
    function belowSafe(fn, fit) {
      const d = safeTop();
      if (!d) { fn(); return; }
      const g = c(), k = fit ? (H - d) / H : 1, dx = (W / 2) * (1 - k), was = HT;
      g.save(); g.translate(dx, d); g.scale(k, k);
      HT = { dx, dy: d, k };
      try { fn(); } finally { HT = was; g.restore(); }
    }
    let dragging = null;                                             // suwak trzymany palcem: { id, drag, end }
    /* mysz na komputerze: przycisk pod kursorem lekko rośnie i jaśnieje */
    let mysz = null, podMysza = null, podOd = 0, zMyszy = null, zOd = 0;
    function naMyszy(id) { const t = now(); return id === podMysza ? easeOut(clamp((t - podOd) / 0.12, 0, 1)) : id === zMyszy ? 1 - clamp((t - zOd) / 0.14, 0, 1) : 0; }
    function szukajMyszy() {
      let id = null;
      if (mysz && top()) for (let i = hits.length - 1; i >= 0; i--) { const h = hits[i]; if (mysz[0] >= h.x && mysz[0] <= h.x + h.w && mysz[1] >= h.y - 6 && mysz[1] <= h.y + h.h + 6) { id = h.id; break; } }
      if (id !== podMysza) { zMyszy = podMysza; zOd = now(); podMysza = id; podOd = now(); }
      return id;
    }
    /* o: icon(x,y) – ikona po lewej, sub – druga linia, price – cena w monetach, size, shine, r */
    function button(id, x, y, w, h, tone, label, o) {
      const hv = pc() && o && o.fn ? naMyszy(id) : 0;
      if (hv > 0) {
        const g = c(), k = 1 + hv * Math.min(0.04, 14 / w);
        g.save(); g.translate(x + w / 2, y + h / 2); g.scale(k, k); g.translate(-x - w / 2, -y - h / 2);
        buttonRys(id, x, y, w, h, tone.map((q, i) => (i < 2 ? jasniej(q, hv * 0.16) : q)), label, o); g.restore();
      } else buttonRys(id, x, y, w, h, tone, label, o);
      if (o && o.fn && hits.length && (tone === P.mint || id === "play" || id === "rejsPlay" || id === "dzOdrob") && id !== "cfYes" && id !== "claim2" && o.price === undefined && hits[hits.length - 1].id === id) hits[hits.length - 1].enter = true;
    }
    const JASNE = {};
    function jasniej(hex, k) {
      const q = Math.round(k * 32) / 32, key = hex + q;
      if (JASNE[key]) return JASNE[key];
      const m = /^#([0-9a-f]{6})$/i.exec(hex); if (!m) return hex;
      const n = parseInt(m[1], 16), f = (v) => Math.round(v + (255 - v) * q);
      return (JASNE[key] = "#" + [f(n >> 16), f((n >> 8) & 255), f(n & 255)].map((v) => v.toString(16).padStart(2, "0")).join(""));
    }
    function buttonRys(id, x, y, w, h, tone, label, o) {
      o = o || {};
      const off = !o.fn, t = off ? P.grey : tone;
      const dy = U.chunky(x, y, w, h, t, isDown(id), { shine: off ? 0 : o.shine, shineDelay: o.shineDelay, r: o.r });
      const cy = y + dy + h / 2 + (o.sub ? -13 : 1);
      let tx = x + w / 2;
      const size = o.size || 42;
      let room = o.icon ? w - Math.max(64, w * 0.18) - (o.iconW || 58) : w - 60;                        // miejsce na napis
      if (o.price !== undefined) {
        const pw = 30 + U.measure(String(o.price), 30) + 34;
        room = o.icon ? room - 150 : w - pw - 64;
        tx -= pw / 2 - 6;
        /* cena we wgłębieniu w ciemnym odcieniu przycisku (wcześniej półprzezroczysta biel dawała brudną jasną plamę, Rafał 19.12) */
        { const g = c(); g.save(); g.globalAlpha = 0.42; g.fillStyle = t[2]; U.rr(x + w - pw - 16, y + dy + h / 2 - 24, pw, 48, 24); g.fill(); g.restore(); }
        if (o.pearl) I.pearl(x + w - pw + 10, y + dy + h / 2, 15); else I.coin(x + w - pw + 10, y + dy + h / 2, 17);
        U.text(String(o.price), x + w - pw / 2 + 6, y + dy + h / 2 + 2, 30, "#FFFFFF", { stroke: t[2], sw: 7 });
      }
      if (o.icon) { const iw = o.iconW || 58; tx += iw / 2; const ix = x + w / 2 - Math.min(room, U.titleW(label, U.atLeast(size))) / 2 - iw / 2; o.icon(o.price !== undefined ? ix - 60 : Math.max(x + w / 2 - room / 2 - 10, ix), y + dy + h / 2); }      // długi napis: ikona razem z nim na środku, z marginesem po bokach
      U.title(label, tx, cy - 2, size, { sw: Math.max(8, size * 0.24), depth: Math.max(3, size * 0.09), max: room, fill: ["#FFFFFF", "#FFF2B0"] });
      if (o.sub) U.text(o.sub, x + w / 2, y + dy + h / 2 + 26, 23, "#FFFFFF", { weight: 800, max: w - 50, stroke: t[2], sw: 5, drop: false });
      hit(id, x, y, w, h + 12, o.fn);
    }
    /* przycisk darmowych monet (wariant A): moneta i „40” na górze, „▶ reklama” pod spodem; pulsuje, gdy można odebrać */
    function freeButton(x, y, w, h, left, fn) {
      const g = c(), on = left > 0, t = on ? P.mint : P.grey, pulse = on && !isDown("free") ? 1 + Math.max(0, Math.sin(now() * 3.2)) * 0.04 : 1;
      g.save(); g.translate(x + w / 2, y + h / 2); g.scale(pulse, pulse); g.translate(-x - w / 2, -y - h / 2);
      const dy = U.chunky(x, y, w, h, t, isDown("free"), { shine: on ? 2.6 : 0 }), top = y + dy;
      if (on) {
        const bez = window.AHOY && window.AHOY.bezReklam, my = bez ? h / 2 : 40;      // wersja bez reklam: sama moneta i liczba
        I.coin(x + w / 2 - 44, top + my, 22);
        U.title(String(M.FREE_COINS.amount), x + w / 2 + 22, top + my - 2, 48, { sw: 10, depth: 4 });
        if (!bez) {
          const nap = U.measure(TX("reklama"), 22), znak = nap < 105;      // małe okno: napis urósł, więc zostaje sam, na środku
          if (znak) I.play(x + w / 2 - 50, top + 80, 11, "#FFFFFF");
          U.text(TX("reklama"), x + w / 2 + (znak ? 8 : 0), top + 80, 22, "#FFFFFF", { stroke: t[2], sw: 6, max: w - 30 });
        }
      } else U.title(TX("JUTRO"), x + w / 2, top + h / 2 - 4, 36, { sw: 8, depth: 3, max: w - 30 });
      g.restore();
      hit("free", x, y, w, h + 12, on ? fn : null);
    }
    function roundButton(id, x, y, r, tone, icon, fn, o) {
      o = o || {};
      const hv = pc() && fn ? naMyszy(id) : 0, g = c();
      if (hv > 0) { const k = 1 + hv * 0.08; g.save(); g.translate(x, y); g.scale(k, k); g.translate(-x, -y); tone = tone.map((q, i) => (i < 2 ? jasniej(q, hv * 0.16) : q)); }
      const dy = U.roundChunky(x, y, r, tone, isDown(id));
      icon(x, y + dy);
      if (hv > 0) g.restore();
      if (o.dot) U.dot(x + r * 0.74, y - r * 0.7, o.dot, o.dotTone);
      if (o.label) U.text(o.label, x, y + r + 36, 26, "#FFFFFF", { stroke: P.outline, sw: 8 });
      hit(id, x - r - 8, y - r - 8, r * 2 + 16, r * 2 + 20, fn);
    }
    function closeBtn(x, y, fn) { roundButton("close", x, y, 38, P.peach, (cx, cy) => I.close(cx, cy, 30), fn); }

    /* ---------- wspólne kawałki ---------- */
    /* jak mocno przyciemnione było tło w ostatniej klatce: przy pełnym przyciemnieniu gra rysuje planszę z zamrożonego obrazka */
    let dimNow = 0, dimLast = 0, dimScreen = 0, topDimLast = 0, freezeCv = null, freezeKey = "";
    function backdrop(a) {
      dimNow = Math.max(dimNow, a); dimScreen = Math.max(dimScreen, a);
      const g = c(), gr = g.createLinearGradient(0, 0, 0, H);
      gr.addColorStop(0, "rgba(16,24,74," + 0.8 * a + ")"); gr.addColorStop(1, "rgba(16,24,74," + 0.9 * a + ")");
      g.fillStyle = gr; g.fillRect(-2500, -500, W + 5000, H + 1000);
    }
    /* licznik monet w prawym górnym rogu: pokazuje stan bez monet, które jeszcze lecą */
    const PILL = { x: 556, y: 48, w: 236, h: 68 };
    function coinsPill(opts) {
      if (tablet()) PILL.x = view().x1 - PILL.w - 126;                // miejsce na plus i zębatkę (na iPadzie zachodziły na siebie)
      else PILL.x = 556;
      PILL.y = 48 + safeTop();
      if (pc()) { PILL.x = view().x1 / PCK - PILL.w - 130; PILL.y = 40; }
      /* licznik stoi zawsze w tym samym miejscu ekranu: cofamy przesunięcie strony, na której go rysujemy */
      const ht = HT;
      if (ht.k !== 1 || ht.dy) { c().save(); c().scale(1 / ht.k, 1 / ht.k); c().translate(-ht.dx, -ht.dy); HT = { dx: 0, dy: 0, k: 1 }; }
      try { if (pc()) blok(0, 0, 0, 0, PCK, () => pillBody(opts)); else pillBody(opts); } finally { if (ht.k !== 1 || ht.dy) { HT = ht; c().restore(); } }
    }
    function pillBody(opts) {
      const g = c(), k = pillPop >= 0 && now() - pillPop < 0.2 ? 1 + Math.sin(((now() - pillPop) / 0.2) * Math.PI) * 0.1 : 1;
      g.save(); g.translate(PILL.x + PILL.w / 2, PILL.y + PILL.h / 2); g.scale(k, k); g.translate(-(PILL.x + PILL.w / 2), -(PILL.y + PILL.h / 2));
      U.pill(PILL.x, PILL.y, PILL.w, PILL.h, "#FFFFFF", true);
      I.coin(PILL.x + 34, PILL.y + PILL.h / 2, 28);
      U.text(String(Math.max(0, M.coins - inFlight)), PILL.x + 136, PILL.y + PILL.h / 2 + 2, 36, P.ink, { max: 130 });
      g.restore();
      /* pod monetami tylko na samym ekranie głównym; okienko nad nim rysuje własny licznik obok monet (inaczej byłyby dwa) */
      if (A.perly && !(opts && opts.noPearl) && !(opts && opts.pearlBelow && stack.length > 1)) pearlPill(opts && opts.pearlBelow ? PPILL_LOW : PPILL);
      if (opts && opts.shop) {
        const bx = PILL.x + PILL.w - 6, by = PILL.y + PILL.h / 2;
        g.fillStyle = P.outline; g.beginPath(); g.arc(bx, by, 29, 0, 7); g.fill();
        g.fillStyle = U.vgrad(by - 24, by + 24, P.mint[0], P.mint[1]); g.beginPath(); g.arc(bx, by, 24, 0, 7); g.fill();
        U.text("+", bx, by + 1, 36, "#FFFFFF");
        hit("pillShop", PILL.x, PILL.y - 8, PILL.w + 30, PILL.h + 16, opts.shop);
      }
    }
    coinsPill.at = () => pc() ? [(PILL.x + 34) * PCK, (PILL.y + PILL.h / 2) * PCK] : [PILL.x + 34, PILL.y + PILL.h / 2];

    /* ---------- PERŁY (prototyp ?perly, 21.12) ----------
       Licznik pereł obok monet z plusem do pakietów; pakiety za złotówki (na niby); zakładka „Perłowe” w sklepiku. */
    const PPILL = { x: 312, y: 48, w: 190, h: 68 }, PPILL_LOW = { x: 556, y: 132, w: 236, h: 68 };   // obok monet albo pod nimi (ekran główny: obok jest ranga)
    let pearlPop = -1;
    const zl = (v) => (window.I18N.lang === "en" ? "PLN " + v.toFixed(2) : v.toFixed(2).replace(".", ",") + " zł");
    /* przybliżona kwota przy rzeczach: pełne złote („≈ 10 zł”), grosze tylko przy pakietach */
    const zlAbout = (v) => (window.I18N.lang === "en" ? "≈ PLN " + Math.max(1, Math.round(v)) : "≈ " + Math.max(1, Math.round(v)) + " zł");
    function pearlPill(PPILL) {
      const g = c(), k = pearlPop >= 0 && now() - pearlPop < 0.25 ? 1 + Math.sin(((now() - pearlPop) / 0.25) * Math.PI) * 0.12 : 1;
      g.save(); g.translate(PPILL.x + PPILL.w / 2, PPILL.y + PPILL.h / 2); g.scale(k, k); g.translate(-(PPILL.x + PPILL.w / 2), -(PPILL.y + PPILL.h / 2));
      U.pill(PPILL.x, PPILL.y, PPILL.w, PPILL.h, "#FFFFFF", true);
      I.pearl(PPILL.x + 34, PPILL.y + PPILL.h / 2, 26);
      U.text(String(M.pearls()), PPILL.x + (PPILL.w > 200 ? 136 : 108), PPILL.y + PPILL.h / 2 + 2, 36, P.ink, { max: 90 });
      g.restore();
      const bx = PPILL.x + PPILL.w - 4, by = PPILL.y + PPILL.h / 2;
      g.fillStyle = P.outline; g.beginPath(); g.arc(bx, by, 27, 0, 7); g.fill();
      g.fillStyle = U.vgrad(by - 22, by + 22, P.lilac[0], P.lilac[1]); g.beginPath(); g.arc(bx, by, 22, 0, 7); g.fill();
      U.text("+", bx, by + 1, 34, "#FFFFFF");
      hit("pillPearl", PPILL.x, PPILL.y - 8, PPILL.w + 28, PPILL.h + 16, () => { if (!stack.some((s) => s.type === "pearls")) open("pearls"); });
    }
    /* trzy pakiety obok siebie: obrazek, liczba pereł, premia, przycisk z ceną w złotówkach */
    function pearlPacks(y) {
      const g = c(), tw = 228, gp = 18, th = 330, gx = 450 - (3 * tw + 2 * gp) / 2;
      M.pearlPacks().forEach((pk, i) => {
        const x = gx + i * (tw + gp), bob = Math.sin(now() * 2.2 + i) * 4;
        U.tile(x, y, tw, th, { r: 32, tone: pk.best ? P.lilac : null, glow: pk.best ? "#D9B8FF" : null });
        U.glow(x + tw / 2, y + 112, 80, "rgba(255,240,255,0.9)");
        I.pearlArt(pk.ico, x + tw / 2, y + 108 + bob, [146, 150, 168][i]);
        if (pk.bonus) { U.pill(x + tw - 96, y + 16, 82, 40, P.peach[1], true); U.text("+" + pk.bonus + "%", x + tw - 55, y + 37, 23, "#FFFFFF", { drop: false }); }
        if (pk.best) { U.pill(x + 14, y + 16, 112, 40, P.mint[1], true); U.text(TX("Najlepsza"), x + 70, y + 37, 20, "#FFFFFF", { drop: false, max: 100 }); }
        const ns = String(pk.n), nw = U.measure(ns, 44);
        I.pearl(x + tw / 2 - nw / 2 - 8, y + 210, 17);
        U.title(ns, x + tw / 2 + 14, y + 208, 44, { sw: 10, depth: 4, fill: ["#FFFFFF", "#F3E6FF"] });
        const id = "pk" + pk.id, bx = x + 14, by = y + th - 92, bw = tw - 28, bh = 74;
        const dy = U.chunky(bx, by, bw, bh, P.mint, isDown(id), { shine: pk.best ? 3 : 0, shineDelay: i * 0.5 });
        U.title(zl(pk.pln), bx + bw / 2, by + dy + bh / 2 - 2, 32, { sw: 8, depth: 3, max: bw - 20, fill: ["#FFFFFF", "#E9FFF2"] });
        hit(id, bx, by, bw, bh + 12, () => {
          M.addPearls(pk.n); pearlPop = now(); env.sfx.reward();
          toast(FX.pearlsGot(pk.n), TX("Prototyp: zakup na niby, bez płacenia"), "bag");
        });
      });
      return th;
    }
    function pearlsScreen(s) {
      const y = 450, h = 760;
      const end = popup(s, y, h, TX("PERŁY"), P.lilac, { rw: 420 });
      U.text(TX("Skrót do rzadkich rzeczy z szafy"), 450, y + 92, 30, P.ink, { weight: 900, max: 700 });
      pearlPacks(y + 140);
      const ly = y + 520;
      [TX("Monety zdobywasz tylko grając"), TX("Kilka pereł dają finały portów"), TX("Za perły kupisz skórki bez długiego zbierania")].forEach((ln, i) => {
        I.pearl(130, ly + i * 56, 12);
        U.text(ln, 158, ly + i * 56 + 2, 27, P.ink2, { align: "left", weight: 800, max: 640, drop: false });
      });
      U.text(TX("Prototyp: zakup na niby, bez płacenia"), 450, y + h - 56, 24, P.ink3, { weight: 800, max: 700, drop: false });
      end();
      closeBtn(806, y - 4, () => close(s));
    }
    /* przycisk ceny w perłach (fioletowy, jak rzadkie rzeczy) */
    function pearlPrice(id, x, y, w, h, n, fn) {
      const dy = U.chunky(x, y, w, h, P.lilac, isDown(id), { shine: 3 });
      const tw2 = U.measure(String(n), 32) + 44;
      I.pearl(x + w / 2 - tw2 / 2 + 16, y + dy + h / 2, 16);
      U.title(String(n), x + w / 2 + 22, y + dy + h / 2 - 2, 32, { sw: 8, depth: 3, fill: ["#FFFFFF", "#F3E6FF"] });
      hit(id, x, y, w, h + 12, fn);
    }
    function pearlBuy(it) {
      if (A.perly && !it.sure && M.pearls() >= it.pp) {
        open("confirm", { name: it.name, price: it.pp, cur: "pearl", pln: it.pln, look: { cat: it.cat, id: it.id }, fn: () => pearlBuy(Object.assign({}, it, { sure: true })) });
        return;
      }
      if (M.buyLookPearls(it.cat, it.id)) { env.sfx.reward(); pearlPop = now(); toast(TX("Nowy wygląd!"), FX.inWardrobe(it.name), "bag"); }
      else { toast(TX("Za mało pereł"), TX("Dobierz perły w sklepie"), "lock"); open("pearls"); }
    }

    /* okienko: tło, karta z wstęgą, wejście sprężyną; zwraca funkcję kończącą (przywraca transformację) */
    /* komputer: okienko (y, h, szerokość w) powiększone do okna i na jego środku; cofa to draw po narysowaniu całego ekranu */
    function pcPowieksz(y, h, w, max) {
      if (pcOkno) return;
      const g = c(), v = view(), kk = clamp(Math.min((H - 130) / (h + 100), ((v.x1 - v.x0) * 0.94) / w), 0.5, max), cy = y + h / 2 - 32;
      pcOkno = true; g.save();
      HT = { dx: 450 - 450 * kk, dy: H / 2 - cy * kk, k: kk };
      g.translate(HT.dx, HT.dy); g.scale(kk, kk);
    }
    function popup(s, y, h, title, tone, o) {
      o = o || {};
      const g = c(), k = clamp(since(s) / 0.32, 0, 1);
      backdrop(clamp(since(s) / 0.22, 0, 1) * (o.dim || 1));
      if (o.coins !== false) coinsPill();
      const sc = 0.86 + 0.14 * back(k);
      const pw = (pc() && o.w) || 780;
      if (pc()) pcPowieksz(y, h, pw, o.w ? 1.6 : 1.42);
      g.save();
      g.globalAlpha = clamp(k * 2.5, 0, 1);
      g.translate(450, y + h / 2); g.scale(sc, sc); g.translate(-450, -(y + h / 2));
      U.panel(450 - pw / 2, y, pw, h, { r: 46, frame: o.frame || tone });
      U.ribbon(450, y - 64, o.rw || 560, title, tone, o.size || 50);
      return () => { g.restore(); };
    }
    /* awatar kapitana: marynarz w wybranym kolorze w okrągłej ramce, z numerem rangi */
    function avatar(x, y, r, o) {
      o = o || {};
      const g = c(), col = M.state.avatar, tone = COL[col] || P.sky;
      U.shadowed(12, 6, "rgba(44,53,102,0.3)", () => { g.fillStyle = "#FFFFFF"; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }, [["c", x, y, r]]);
      g.fillStyle = U.vgrad(y - r, y + r, tone[0], "#FFFFFF"); g.beginPath(); g.arc(x, y, r - 7, 0, 7); g.fill();
      g.save(); g.beginPath(); g.arc(x, y, r - 7, 0, 7); g.clip();
      const bob = o.bob ? Math.abs(Math.sin(now() * 2.4)) * r * 0.06 : 0;
      if (o.pose) env.sailorIcon(col, o.pose, x, y + r * 0.62 - bob, r * 1.45, M.look().czapka === "mikolaj");
      else {
        /* cały marynarz w kółku, stoi na cieniu: przy podskoku nic nie ucina nóg */
        const fy = y + r * 0.66, sk = 1 - bob / (r * 0.12);
        g.fillStyle = "rgba(44,53,102,0.18)"; g.beginPath(); g.ellipse(x, fy + 2, r * 0.34 * (0.75 + 0.25 * sk), r * 0.07, 0, 0, 7); g.fill();
        drawLook(wLook({}), x, fy - bob * 1.6, r * 2.45, { blink: o.bob && now() % 4.1 < 0.14 });
      }
      g.restore();
      g.strokeStyle = tone[1]; g.lineWidth = 6; g.beginPath(); g.arc(x, y, r - 4, 0, 7); g.stroke();
      if (o.rank !== false) {
        const bx = x + r * 0.72, by = y + r * 0.72, br = Math.max(20, r * 0.32);
        U.shadowed(6, 3, "rgba(44,53,102,0.3)", () => { g.fillStyle = "#FFFFFF"; g.beginPath(); g.arc(bx, by, br, 0, 7); g.fill(); }, [["c", bx, by, br]]);
        g.fillStyle = P.butter[1]; g.beginPath(); g.arc(bx, by, br - 5, 0, 7); g.fill();
        U.text(String(M.state.rank), bx, by + 1, br * 0.95, "#FFFFFF", { stroke: P.butter[2], sw: 5, drop: false });
      }
    }

    /* ---------- PLAKIETKA (21.12) ----------
       Wizytówka gracza: marynarz z szafy w kółku z rangą, nick z gotowych słów (napis 3D), tytuł na wstążce,
       tło i ramka z meta (PLATE). Rysowana w układzie 800×196 i skalowana do szerokości w. */
    const PLATE_FRAME = {
      granat: ["#6F9BFF", "#2F5BD9", "#1C3FA8"], niebo: ["#D6F6FF", "#7FD4FF", "#2D9BE0"], lina: ["#F3D79A", "#D9AE5F", "#9C6E2C"],
      mieta: ["#C8FFD9", "#5FE08A", "#23A356"], roz: ["#FFD0EA", "#FF8CC6", "#D9338A"], zlota: ["#FFF2A8", "#FFC93D", "#D98E00"],
    };
    const PLATE_BG = {
      fale(g, w, h, t) {
        g.fillStyle = U.vgrad(0, h, "#8FDDFF", "#1E8FE0"); g.fillRect(0, 0, w, h);
        g.strokeStyle = "rgba(255,255,255,0.32)"; g.lineWidth = 7; g.lineCap = "round";
        for (let row = 0; row < 4; row++) { g.beginPath(); for (let xx = -20; xx < w + 30; xx += 10) g.lineTo(xx, 34 + row * 46 + Math.sin(xx / 26 + row + t * 1.6) * 8); g.stroke(); }
      },
      chmury(g, w, h, t) {
        g.fillStyle = U.vgrad(0, h, "#BFEFFF", "#62C2FF"); g.fillRect(0, 0, w, h);
        g.fillStyle = "rgba(255,255,255,0.85)";
        for (let i = 0; i < 5; i++) {
          const cx = ((i * 190 + t * 14) % (w + 200)) - 100, cy = 40 + (i % 3) * 58, r = 22 + (i % 2) * 8;
          g.beginPath(); g.arc(cx, cy, r, 0, 7); g.arc(cx + r * 1.1, cy - r * 0.45, r * 1.2, 0, 7); g.arc(cx + r * 2.3, cy, r * 0.95, 0, 7); g.fill();
        }
      },
      paski(g, w, h) {
        g.fillStyle = "#FFFFFF"; g.fillRect(0, 0, w, h);
        g.fillStyle = "#3D6BE3"; for (let yy = 14; yy < h; yy += 44) g.fillRect(0, yy, w, 20);
      },
      kotwice(g, w, h, t) {
        g.fillStyle = U.vgrad(0, h, "#9CF0C8", "#2FB88A"); g.fillRect(0, 0, w, h);
        for (let i = 0; i < 12; i++) {
          const ax = 40 + (i % 6) * 140 + (Math.floor(i / 6) % 2) * 70, ay = 50 + Math.floor(i / 6) * 96;
          g.save(); g.translate(ax, ay); g.rotate(Math.sin(t * 1.3 + i) * 0.18); I.anchor(0, 0, 26, "rgba(255,255,255,0.4)"); g.restore();
        }
      },
      zachod(g, w, h, t) {
        g.fillStyle = U.vgrad(0, h, "#FFC27A", "#FF5C86"); g.fillRect(0, 0, w, h);
        g.fillStyle = "rgba(255,240,150,0.9)"; g.beginPath(); g.arc(w * 0.8, h * 0.98, h * 0.55, 0, 7); g.fill();
        g.fillStyle = "rgba(120,40,120,0.25)";
        for (let i = 0; i < 3; i++) { g.beginPath(); for (let xx = 0; xx <= w; xx += 10) g.lineTo(xx, h - 34 + i * 16 + Math.sin(xx / 30 + i + t) * 5); g.lineTo(w, h); g.lineTo(0, h); g.fill(); }
      },
      noc(g, w, h, t) {
        g.fillStyle = U.vgrad(0, h, "#3E2F96", "#151A4A"); g.fillRect(0, 0, w, h);
        for (let i = 0; i < 40; i++) {
          const sx = (i * 97) % w, sy = (i * 53) % h, r = 1.5 + (i % 3), a = 0.35 + 0.35 * (0.5 + 0.5 * Math.sin(t * 2 + i * 1.7));
          g.fillStyle = "rgba(255,255,230," + a.toFixed(2) + ")"; g.beginPath(); g.arc(sx, sy, r, 0, 7); g.fill();
        }
        g.fillStyle = "#FFF3B0"; g.beginPath(); g.arc(w * 0.88, 46, 26, 0, 7); g.fill();
        g.fillStyle = "#3A2C8F"; g.beginPath(); g.arc(w * 0.88 + 12, 38, 24, 0, 7); g.fill();
      },
    };
    /* o: { bg, frame, nick, title, rank, look } (domyślnie: stan gracza); w = szerokość na ekranie */
    function drawPlate(x, y, w, o) {
      o = o || {};
      const g = c(), PL = M.plate(), bg = o.bg || PL.bg, fr = PLATE_FRAME[o.frame || PL.frame] || PLATE_FRAME.granat, t = now();
      const W8 = 800, H8 = 196, k = w / W8;
      g.save(); g.translate(x, y); g.scale(k, k);
      /* obrys i ramka */
      /* ramka 16 jednostek: w małym podglądzie (pół skali) nadal widać jej kolor */
      g.fillStyle = "rgba(20,24,70,0.28)"; U.rr(-22, -10, W8 + 44, H8 + 38, 58); g.fill();
      g.fillStyle = P.outline; U.rr(-22, -22, W8 + 44, H8 + 44, 58); g.fill();
      g.fillStyle = U.vgrad(-16, H8 + 16, fr[0], fr[2]); U.rr(-16, -16, W8 + 32, H8 + 32, 52); g.fill();
      /* połysk na górze ramki, przycięty do jej zaokrąglenia (prosty pasek wychodził na rogach jasną kreską, Rafał 21.12) */
      g.save(); U.rr(-16, -16, W8 + 32, H8 + 32, 52); g.clip();
      g.fillStyle = "rgba(255,255,255,0.4)"; U.rr(40, -13, W8 - 80, 6, 3); g.fill();
      g.restore();
      if ((o.frame || PL.frame) === "lina") { g.strokeStyle = "#7A5220"; g.lineWidth = 4; g.setLineDash([12, 9]); U.rr(-8, -8, W8 + 16, H8 + 16, 46); g.stroke(); g.setLineDash([]); }
      if ((o.frame || PL.frame) === "zlota") { g.fillStyle = "#FFF7C2"; for (const [nx, ny] of [[4, 4], [W8 - 4, 4], [4, H8 - 4], [W8 - 4, H8 - 4]]) { g.beginPath(); g.arc(nx, ny, 8, 0, 7); g.fill(); } }
      /* środek z tłem i połyskiem przelatującym co kilka sekund */
      g.save(); U.rr(0, 0, W8, H8, 38); g.clip();
      (PLATE_BG[bg] || PLATE_BG.fale)(g, W8, H8, t);
      g.fillStyle = "rgba(255,255,255,0.14)"; g.fillRect(0, 0, W8, H8 * 0.42);
      const sw = ((t % 5) / 1.2) * (W8 + 300) - 150;
      if (sw < W8 + 150) { g.save(); g.translate(sw, 0); g.rotate(0.35); g.fillStyle = "rgba(255,255,255,0.22)"; g.fillRect(-30, -80, 44, 400); g.restore(); }
      g.restore();
      g.strokeStyle = P.outline; g.lineWidth = 5; U.rr(0, 0, W8, H8, 38); g.stroke();
      /* awatar w kółku po lewej */
      const ax = 104, ay = H8 / 2, ar = 84;
      g.fillStyle = P.outline; g.beginPath(); g.arc(ax, ay, ar + 6, 0, 7); g.fill();
      g.fillStyle = U.vgrad(ay - ar, ay + ar, fr[0], fr[2]); g.beginPath(); g.arc(ax, ay, ar, 0, 7); g.fill();
      g.fillStyle = U.vgrad(ay - ar, ay + ar, "#EEF9FF", "#A6DCFF"); g.beginPath(); g.arc(ax, ay, ar - 9, 0, 7); g.fill();
      g.save(); g.beginPath(); g.arc(ax, ay, ar - 9, 0, 7); g.clip();
      /* cały marynarz z czapką i stopami (proporcje jak w dawnym awatarze profilu: u ≈ 2,45 r, stopy 0,66 r pod środkiem) */
      const bob = o.still ? 0 : Math.abs(Math.sin(t * 2.4)) * 4, ir = ar - 2, fy = ay + ir * 0.66;
      g.fillStyle = "rgba(44,53,102,0.18)"; g.beginPath(); g.ellipse(ax, fy + 2, ir * 0.3, ir * 0.07, 0, 0, 7); g.fill();
      drawLook(o.look || wLook({}), ax, fy - bob, ir * 2.45, { blink: !o.still && t % 4.1 < 0.14 });
      g.restore();
      const bx = ax + 62, by = ay + 58, rank = o.rank || M.state.rank;
      g.fillStyle = P.outline; g.beginPath(); g.arc(bx, by, 27, 0, 7); g.fill();
      g.fillStyle = P.butter[1]; g.beginPath(); g.arc(bx, by, 22, 0, 7); g.fill();
      U.text(String(rank), bx, by + 1, rank > 99 ? 18 : 24, "#FFFFFF", { stroke: P.butter[2], sw: 5, drop: false });
      /* nick (napis 3D) i tytuł na wstążce */
      const tx = 218, nick = o.nick || M.nick(), title = o.title || M.titleName();
      const nosi = o.odznaka !== undefined ? o.odznaka : o.still ? null : M.dzienNosi(), wolne = W8 - 250 - (nosi ? 132 : 0);      // odznaka miesiąca po prawej (nie w małych podglądach teł)
      if (nosi) krag(odzPic(Number(nosi.slice(5)) - 1), W8 - 88, H8 / 2, 140);
      const moja = !o.nick && !o.still, kr = moja && rkJest() && M.konkurs.korona() ? 66 : 0, kod = moja && rkJest() ? M.konkurs.kod() : null, kw = kod ? 128 : 0;      // korona zwycięzcy dnia i stały kod konta
      if (kr) koronaZnak(tx + 28, 68, 23);
      U.title(nick, tx + kr, 70, 54, { align: "left", max: wolne - kr, sw: 12, depth: 6, fill: ["#FFFFFF", "#E2F4FF"] });
      const tw = Math.min(wolne - kw, U.measure(title, 25) + 56);
      if (kod) U.text("#" + kod, tx + tw + 16, 144, 25, "#FFFFFF", { align: "left", weight: 900, stroke: P.outline, sw: 7, drop: false, max: kw - 14 });
      g.fillStyle = P.outline; U.rr(tx - 4, 118, tw + 8, 50, 25); g.fill();
      g.fillStyle = U.vgrad(122, 164, fr[0], fr[1]); U.rr(tx, 122, tw, 42, 21); g.fill();
      U.text(title, tx + tw / 2, 144, 25, "#FFFFFF", { stroke: P.outline, sw: 6, drop: false, max: tw - 24 });
      g.restore();
      return w * (H8 / W8);
    }

    /* ---------- lecące monety ---------- */
    function fly(x, y, amount, delay) {
      if (amount <= 0) return;
      const n = clamp(Math.round(amount / 8), 4, 14);
      let left = amount;
      for (let i = 0; i < n; i++) {
        const v = i === n - 1 ? left : Math.floor(amount / n);
        left -= v;
        flies.push({ x0: x + (Math.random() - 0.5) * 80, y0: y + (Math.random() - 0.5) * 50, t: now() + (delay || 0) + i * 0.05, dur: 0.55 + Math.random() * 0.15, v,
                     cx: x + (Math.random() - 0.5) * 300, cy: y - 200 - Math.random() * 200 });
      }
      inFlight += amount;
    }
    function landFlies() {
      for (let i = flies.length - 1; i >= 0; i--) {
        const f = flies[i];
        if ((now() - f.t) / f.dur >= 1) { flies.splice(i, 1); inFlight -= f.v; pillPop = now(); env.sfx.coin(); }
      }
    }
    function drawFlies() {
      const [tx, ty] = coinsPill.at();
      for (let i = flies.length - 1; i >= 0; i--) {
        const f = flies[i], k = (now() - f.t) / f.dur;
        if (k < 0 || k >= 1) continue;
        const e = easeOut(k), u = 1 - e;
        const x = u * u * f.x0 + 2 * u * e * f.cx + e * e * tx, y = u * u * f.y0 + 2 * u * e * f.cy + e * e * ty;
        I.coin(x, y, 24 - k * 6);
      }
    }

    /* ---------- powiadomienia ---------- */
    function toast(textLine, sub, icon) { toasts.push({ text: textLine, sub, icon: icon || "check", t: Math.max(now(), toasts.length ? toasts[toasts.length - 1].t + 1.1 : 0) }); }
    function toastIcon(name, x, y) {
      if (name === "gift") I.gift(x, y + 4, 24);
      else if (name === "lock") I.lock(x, y, 24, P.ink2);
      else if (name === "bag") I.bag(x, y + 2, 26);
      else if (name === "medal") I.trophy(x, y + 4, 26);
      else if (name === "video") I.video(x, y, 22);
      else I.check(x, y, 26, P.mint[2]);
    }
    function drawToasts() {
      toasts = toasts.filter((t) => now() - t.t < 2.6);
      for (const t of toasts) {
        const k = now() - t.t;
        if (k < 0) continue;
        const slide = k < 0.3 ? back(k / 0.3) : k > 2.2 ? 1 - easeOut((k - 2.2) / 0.4) : 1;
        const y = -100 + slide * 260, g = c();
        U.shadowed(24, 10, "rgba(44,53,102,0.3)", () => { g.fillStyle = P.cream; U.rr(110, y, 680, 108, 54); g.fill(); }, [["r", 110, y, 680, 108, 54]]);
        g.strokeStyle = P.mint[0]; g.lineWidth = 5; U.rr(112, y + 2, 676, 104, 52); g.stroke();
        g.fillStyle = P.mint[0]; g.beginPath(); g.arc(172, y + 54, 38, 0, 7); g.fill();
        toastIcon(t.icon, 172, y + 54);
        U.text(t.text, 228, y + (t.sub ? 38 : 56), 31, P.ink, { align: "left", max: 530 });
        if (t.sub) U.text(t.sub, 228, y + 76, 24, P.ink2, { align: "left", weight: 800, max: 530 });
      }
    }
    const questToasts = (list) => (M.feature("quests").unlocked ? list || [] : []).forEach((q) => toast(TX("Zadanie wykonane!"), q.text + "  •  +" + q.coins, "check"));

    /* ---------- MENU GŁÓWNE z zakładkami ---------- */
    const NAV = [{ id: "shop", label: TX("Sklep") }, { id: "port", label: TX("Port") }, { id: "profile", label: TX("Profil") }];
    let tab = 1, tabFrom = 1, tabAt = -10;
    /* 20.12 (Rafał: „niepłynny ruch, widać klatkę”): było 0,28 s z ostrym startem (easeOut), więc pierwsza klatka po stuknięciu
       przeskakiwała o 1/6 ekranu. Teraz 0,36 s po sinusie (stałe tempo i łagodne hamowanie), a liczenie zaczyna się od następnej klatki, nie od poprzedniej. Przy zmianie w trakcie ruchu startujemy z bieżącej pozycji. */
    const TAB_T = 0.36;
    const tabEase = (t) => Math.sin(t * Math.PI / 2);         // ~65 px na klatkę od pierwszej, potem równe hamowanie, bez skoku
    function setTab(i) { if (i === tab) return; tabFrom = tabPos(); tab = i; tabAt = now() + 1 / 60; env.sfx.pop(); }
    function tabPos() { const k = tabEase(clamp((now() - tabAt) / TAB_T, 0, 1)); return tabFrom + (tab - tabFrom) * k; }
    const sliding = () => now() - tabAt < TAB_T;

    function pageBg(alpha) {
      const g = c(), gr = g.createLinearGradient(0, 0, 0, H);
      gr.addColorStop(0, "rgba(92,200,255," + alpha + ")"); gr.addColorStop(0.6, "rgba(52,158,240," + alpha + ")"); gr.addColorStop(1, "rgba(36,118,214," + alpha + ")");
      g.fillStyle = gr; g.fillRect(-2500, -500, W + 5000, H + 1000);
      dimScreen = Math.max(dimScreen, alpha);              // pełne tło strony zasłania to, co pod nią (draw może to zamrozić)
      dimNow = Math.max(dimNow, alpha);                    // i planszę gry (21.12, Redmi: pod kajutą i szafą plansza poziomu rysowała się co klatkę, 20 FPS)
      /* delikatne fale w tle */
      g.save(); g.globalAlpha = alpha * 0.35; g.strokeStyle = "rgba(255,255,255,0.8)"; g.lineWidth = 6; g.lineCap = "round";
      /* wydajność (20.12): łuki się nie stykają, więc jedna ścieżka zamiast ~80 osobnych linii */
      g.beginPath();
      for (let row = 0; row < 9; row++) {
        const y = 220 + row * 190, off = (now() * 18 + row * 60) % 120;
        const vx = view();                                 // iPad: fale na całą szerokość widoku
        for (let x = vx.x0 - 120 + off + (row % 2) * 60; x < vx.x1 + 60; x += 120) { g.moveTo(x + 26 * Math.cos(Math.PI * 1.15), y + 26 * Math.sin(Math.PI * 1.15)); g.arc(x, y, 26, Math.PI * 1.15, Math.PI * 1.85); }
      }
      g.stroke();
      g.restore();
    }
    function navBar() {
      const g = c(), y = 1770, pos = tabPos(), v = view();
      const nx0 = Math.min(-20, v.x0 - 20), nx1 = Math.max(W + 20, v.x1 + 20);
      if (pc()) {                                                // komputer: pływający dok na środku zamiast paska przez całe okno
        g.fillStyle = "rgba(16,28,84,0.28)"; U.rr(-40, y + 14, 980, 152, 62); g.fill();
        g.fillStyle = P.outline; U.rr(-48, y - 8, 996, 162, 66); g.fill();
        g.fillStyle = U.vgrad(y, y + 146, "#4BA4FA", "#1F5FC4"); U.rr(-40, y, 980, 146, 58); g.fill();
        g.fillStyle = "rgba(255,255,255,0.28)"; U.rr(10, y + 8, 880, 10, 5); g.fill();
      } else {
      g.fillStyle = P.outline; U.rr(nx0, y - 8, nx1 - nx0, 240, 56); g.fill();
      g.fillStyle = U.vgrad(y, y + 200, "#3A93F0", "#1F5FC4"); U.rr(nx0, y, nx1 - nx0, 220, 52); g.fill(); }
      /* podświetlenie aktywnej zakładki jeździ za palcem */
      const ax = 150 + pos * 300;
      U.chunky(ax - 120, y - 44, 240, 156, P.butter, false, { r: 44, lip: 10 });
      NAV.forEach((n, i) => {
        const x = 150 + i * 300, act = Math.abs(pos - i) < 0.5, lift = act ? -38 : 0, cy = y + 56 + lift;
        const ic = act ? "#FFFFFF" : "rgba(255,255,255,0.72)";
        if (n.id === "shop") { if (act) I.bag(x, cy - 4, 40); else { g.save(); g.globalAlpha = 0.75; I.bag(x, cy - 4, 36); g.restore(); } }
        else if (n.id === "port") { I.anchor(x, cy - 4, act ? 40 : 34, ic); }
        else { I.wheel(x, cy - 4, act ? 40 : 34, ic); }
        if (act) U.text(n.label, x, y + 84, pc() ? 38 : 28, "#FFFFFF", { stroke: P.outline, sw: 8 });
        else U.text(n.label, x, y + (pc() ? 116 : 124), pc() ? 38 : 24, pc() ? "#FFFFFF" : "rgba(255,255,255,0.8)", { weight: 900 });
        if (n.id === "profile" && M.badgesPending()) U.dot(x + 44, cy - 44, M.badgesPending());
        if (!sliding()) hit("nav" + i, x - 150, y - 30, 300, 200, () => setTab(i));
      });
    }

    const SCREENS = {};
    SCREENS.home = (s) => {
      const g = c(), k = clamp(since(s) / 0.35, 0, 1), pos = tabPos();
      /* plansza za menu przyciemniona u góry i u dołu, w środku widać port */
      const gr = g.createLinearGradient(0, 0, 0, H);
      gr.addColorStop(0, "rgba(38,46,96," + 0.45 * k + ")"); gr.addColorStop(0.22, "rgba(38,46,96," + 0.08 * k + ")");
      gr.addColorStop(0.6, "rgba(38,46,96," + 0.12 * k + ")"); gr.addColorStop(1, "rgba(38,46,96," + 0.55 * k + ")");
      g.fillStyle = gr; g.fillRect(-2500, -500, W + 5000, H + 1000);
      /* strony sklepu i profilu wjeżdżają z boku razem ze swoim pełnym tłem (plansza widoczna tylko pod portem) */
      const rest = !sliding(), vv = view(), SW = pc() ? vv.x1 - vv.x0 : W;
      for (let i = 0; i < 3; i++) {
        const off = (i - pos) * SW;
        if (Math.abs(off) >= SW) continue;
        g.save(); g.translate(off, 0);
        if (i !== 1) {
          const x0 = i === 0 || rest ? -2500 : 0, x1 = i === 2 || rest ? W + 2500 : W;
          if (pc()) { g.save(); g.beginPath(); g.rect(vv.x0, -500, SW, H + 1000); g.clip(); pageBg(1); g.restore(); } else {
          g.save(); g.beginPath(); g.rect(x0, -500, x1 - x0, H + 1000); g.clip(); pageBg(1); g.restore(); }
        } else if (pc()) { g.beginPath(); g.rect(vv.x0, -500, SW, H + 1000); g.clip(); }
        const before = hits.length;
        if (i === 0) belowSafe(shopPage, true);
        else if (i === 1) portPage(s, k);
        else belowSafe(profilePage, true);
        if (sliding() || Math.abs(off) > 1) hits.length = before;
        g.restore();
      }
      if (departAt >= 0) {                       // odpływ: pasek nawigacji zjeżdża, stuknięcia nie działają
        g.save(); g.translate(0, clamp((now() - departAt) / 0.35, 0, 1) * 260); navBar(); g.restore();
        hits.length = 0;
      } else { navBar(); if (!sliding()) rkOdbior(s); }
    };

    /* --- zakładka Port (od 18.12, wzór z BTF): jedna akcja. Tło: kanał portowy do horyzontu, na wodzie łódź gracza
       w jego kolorze z załogą; po bokach funkcje (zamknięte z kłódką i numerem poziomu), na dole jeden duży przycisk. --- */
    const HZ = 1060;                                    // linia wody pod keją na tle dom_tlo (900×1948)
    const BOAT_X = 450, BOAT_Y = 1300, BOAT_K = 1;      // linia wody łodzi (środek kadłuba) i jej skala
    const BOLLARDS = [[282, 902], [592, 902]];           // pachołki na kei, do których idą cumy
    let menuScene = null;
    function homeScene() {
      const g = c(), t = now();
      menuScene = null;
      const v0 = view();
      let scene = null;
      if (env.pc && env.pc()) {
        /* komputer: port i łódź w normalnej wielkości na środku, a na boki dalej keja i domki (odbite kawałki bez latarni) */
        const im = pic("dom_tlo"), sc = 1.2, cropY = 188;
        if (im) {
          scene = { sc, cropX: 0, cropY, vx: 450 - 450 * sc, vy: 0 }; menuScene = scene;
          g.save(); g.translate(scene.vx, scene.vy); g.scale(sc, sc); g.translate(0, -cropY);
          const kaf = (sx, w, x, odbij) => { g.save(); if (odbij) { g.translate(x + w, 0); g.scale(-1, 1); } else g.translate(x, 0); g.drawImage(im, sx, 0, w, 1948, -0.6, 0, w + 1.2, 1948); g.restore(); };
          const xl = 450 + (v0.x0 - 450) / sc, xr = 450 + (v0.x1 - 450) / sc;
          const kafle = [];
          for (let x = 0, k = 1; x > xl; k++) { x -= 470; kafle.push({ sx: 0, w: 470, x, odbij: k % 2 === 1 }); }
          for (let x = 900, k = 1; x < xr; k++) { kafle.push({ sx: 665, w: 235, x, odbij: k % 2 === 1 }); x += 235; }
          for (const q of kafle) kaf(q.sx, q.w, q.x, q.odbij);
          kaf(0, 900, 0, false);
          scene.boki = { xl, xr, kafle };               // marynarze chodzą po całej kei, nie tylko po środku (Rafał 31.12)
        } else cover("dom_tlo", v0.x0, 0, v0.x1 - v0.x0, H, 0.5, 0.5, ["#8FD8FF", "#36BCE0"]);
      } else if (tablet()) {
        /* tło portu na całą szerokość iPada; kadr trzyma latarnię, keję i wodę pod łodzią */
        const im = pic("dom_tlo"), vw = v0.x1 - v0.x0, vh = v0.y1 - v0.y0;
        cover("dom_tlo", v0.x0, v0.y0, vw, vh, 0.5, 0.58, ["#8FD8FF", "#36BCE0"]);
        if (im) {
          const sc = Math.max(vw / im.naturalWidth, vh / im.naturalHeight), sw = vw / sc, sh = vh / sc;
          scene = { sc, cropX: clamp((im.naturalWidth - sw) * 0.5, 0, im.naturalWidth - sw), cropY: clamp((im.naturalHeight - sh) * 0.58, 0, im.naturalHeight - sh), vx: v0.x0, vy: v0.y0 };
          menuScene = scene;
          g.save(); g.translate(scene.vx, scene.vy); g.scale(sc, sc); g.translate(-scene.cropX, -scene.cropY);
        }
      } else {
        cover("dom_tlo", 0, 0, W, H, 0.5, 0.5, ["#8FD8FF", "#36BCE0"]);
        /* pełny ekran (20.12): na wyższym telefonie nad kadrem zostaje pas; wypełnia go lustrzane odbicie nieba (rozciągnięty skraj robił smugi z chmury) */
        const im0 = pic("dom_tlo");
        if (im0) { const ks = W / im0.naturalWidth; g.save(); g.beginPath(); g.rect(0, -300, W, 301); g.clip(); g.scale(1, -1); g.drawImage(im0, 0, 0, im0.naturalWidth, 301 / ks, 0, -1, W, 301); g.restore(); }
      }
      /* woda żyje: fale płyną od horyzontu ku graczowi (bliżej = szybciej, szerzej, wyraźniej), do tego błyski i migotanie */
      const persp = (u) => u * u;                                      // 0 = horyzont, 1 = dół ekranu
      g.save(); g.lineCap = "round"; g.lineJoin = "round";
      /* kształt fali liczony raz na dolinę i grzbiet; bliskie fale są długie, więc wystarczą im rzadsze punkty (31.12: na szerokim oknie to była 1/3 czasu klatki) */
      const waveLine = (y, half, amp, wl, ph) => {
        const p = new Path2D(), krok = Math.max(10, wl * 0.2);
        for (let x = 450 - half, i = 0; x <= 450 + half + krok; x += krok, i++) {
          const yy = y + Math.sin((x / wl) + ph) * amp + Math.sin(x / (wl * 0.37) - ph * 1.3) * amp * 0.35;
          if (i) p.lineTo(x, yy); else p.moveTo(x, yy);
        }
        return p;
      };
      for (let i = 0; i < 20; i++) {                                   // fale w poprzek kanału: ciemna dolina + jasny grzbiet
        const u = (i / 20 + t * 0.045) % 1, e = persp(u), y = HZ + 10 + e * (H - HZ);
        const half = Math.max(520, (view().x1 - view().x0) / 2 + 40), amp = 2 + 12 * e, wl = 36 + 140 * e, ph = t * 2.2 + i * 1.7;
        const fade = Math.min(1, u * 5) * Math.min(1, (1 - u) * 4);
        g.globalAlpha = (0.10 + 0.20 * e) * fade; g.strokeStyle = "#0A7FA6"; g.lineWidth = 3 + 10 * e;
        const fala = waveLine(y, half, amp, wl, ph), dol = 4 + 6 * e;
        g.translate(0, dol); g.stroke(fala); g.translate(0, -dol);
        g.globalAlpha = (0.22 + 0.40 * e) * fade; g.strokeStyle = "#FFFFFF"; g.lineWidth = 1.5 + 4 * e;
        g.stroke(fala);
      }
      for (let i = 0; i < 44; i++) {                                   // błyski: krótkie łuki, płyną i mrugają
        const u = ((i * 0.6180339 + t * 0.09) % 1), e = persp(u);
        const y = HZ + 14 + e * (H - HZ), half = Math.max(470, (view().x1 - view().x0) / 2);
        const x = 450 + Math.sin(i * 12.9898) * half * 0.9, len = 6 + 40 * e;
        const tw = 0.5 + 0.5 * Math.sin(t * 5 + i * 2.1);
        g.globalAlpha = (0.18 + 0.4 * tw) * Math.sin(u * Math.PI);
        g.strokeStyle = "#FFFFFF"; g.lineWidth = 2 + 4 * e;
        g.beginPath(); g.moveTo(x - len, y); g.quadraticCurveTo(x, y - 3 - 5 * e, x + len, y); g.stroke();
      }
      for (let i = 0; i < 18; i++) {                                   // iskry słońca na wodzie
        const u = (i * 0.37 + 0.13) % 1, e = persp(u), y = HZ + 20 + e * (H - HZ), x = 450 + Math.sin(i * 7.3) * (view().x1 - view().x0 > W + 2 ? Math.max(420, (view().x1 - view().x0) / 2 - 30) : 420);
        const tw = Math.max(0, Math.sin(t * 3.1 + i * 4.7)), rr = (2 + 5 * e) * tw;
        if (rr < 0.5) continue;
        g.globalAlpha = 0.85 * tw; g.fillStyle = "#FFFFFF";
        g.beginPath(); g.moveTo(x, y - rr * 2.2); g.lineTo(x + rr * 0.5, y); g.lineTo(x, y + rr * 2.2); g.lineTo(x - rr * 0.5, y); g.closePath(); g.fill();
        g.beginPath(); g.moveTo(x - rr * 2.2, y); g.lineTo(x, y + rr * 0.5); g.lineTo(x + rr * 2.2, y); g.lineTo(x, y - rr * 0.5); g.closePath(); g.fill();
      }
      g.restore();
      if (env.season === "swieta") lighthouseHat(t);
      keja.draw(t, scene && scene.boki);                                    // marynarze na kei (za łodzią)
      homeBoat(t);
      if (scene) g.restore();
      if (env.season === "swieta") homeSnow(t);
      /* przyciemnienie u góry pod pasek gracza i u dołu pod przycisk */
      const v = view(), gr = g.createLinearGradient(0, 0, 0, 260);
      gr.addColorStop(0, "rgba(30,60,120,0.32)"); gr.addColorStop(1, "rgba(30,60,120,0)");
      g.fillStyle = gr; g.fillRect(v.x0, -300, v.x1 - v.x0, 560);      // powyżej zera cień jest stały, więc nie robi progu na wysokim telefonie
    }
    /* animacje łodzi: odpływ po „POZIOM” (przysiad rufy, piana, łódź maleje ku horyzontowi, potem poziom)
       i stuknięcie (podskok, chlapnięcie kropel, kręgi na wodzie, klakson) */
    const DEPART = 1.2;
    let departAt = -1, tapAt = -1, drops = [], rings = [];
    const keja = window.Keja ? window.Keja({ ctx: c, pic, U, hat: () => env.season === "swieta" }) : { draw() {}, react() {} };
    function departHome() {
      if (departAt >= 0) return;
      departAt = now(); departHome.done = false;
      if (env.sfx.depart) env.sfx.depart();
      keja.react("pa", now());
    }
    function tapBoat() {
      if (departAt >= 0 || now() - tapAt < 0.25) return;
      tapAt = now();
      if (env.sfx.horn) env.sfx.horn();
      keja.react("hura", now() + 0.3);
    }
    /* łódź przy kei: przechyły z Blendera przenikane płynnie (prawdziwe kołysanie), cumy do pachołków, odbicie w wodzie.
       Odpływ: cumy luzują się i znikają, łódź rusza w prawo i wypływa z kadru, za rufą piana. */
    /* zima na ekranie głównym: czapka Mikołaja na kopule latarni (Blender, dom_czapka) i padający śnieg */
    const LH = [575, 470, 1.05];                       // środek ronda kopuły na tle dom_tlo, skala czapki
    function lighthouseHat(t) {
      const C = window.DOM_CZAPKA, im = pic("dom_czapka");
      if (!C || !im) return;
      const f = C.frames.czapka, g = c(), k = LH[2], sw = Math.sin(t * 1.3) * 0.03;   // szpic lekko kołysze się na wietrze
      g.save(); g.translate(LH[0], LH[1] - 22); g.rotate(sw);
      g.drawImage(im, f[0], f[1], f[2], f[3], -f[4] * k, -f[5] * k, f[2] * k, f[3] * k);
      g.restore();
    }
    /* płatki w trzech warstwach głębi: dalekie małe i wolne, bliskie duże, szybsze i lekko rozmyte; każdy płatek kołysze się na boki */
    const FLAKES = Array.from({ length: 150 }, (_, i) => {
      const d = i % 3, r = (i * 0.618034) % 1, q = (i * 0.414214) % 1;
      return { x: r * 900, y: q * 1948, d, r: [2.6, 4.2, 6.4][d], v: [38, 62, 95][d], sw: 10 + (i % 5) * 5, ph: i * 1.7, a: [0.55, 0.75, 0.9][d] };
    });
    function homeSnow(t) {
      const g = c();
      g.save();
      /* wydajność (20.12): dalsze płatki tej samej wielkości jedną ścieżką (2 wypełnienia zamiast ~100),
         bliskie z miękką krawędzią z gotowej pieczątki zamiast nowego gradientu dla każdego płatka */
      const far = [new Path2D(), new Path2D()];
      for (const f of FLAKES) {
        const y = (f.y + t * f.v) % 2000 - 30, v = view(), span = v.x1 - v.x0 + 40;
        const drift = f.x * Math.max(1, span / 940) + Math.sin(t * 0.9 + f.ph) * f.sw + t * 6 * (f.d + 1);   // iPad: płatki leżały tylko na lewych 900 jednostkach
        const x = (v.x0 > -1 && v.x1 < W + 1) ? drift % 940 - 20 : v.x0 - 20 + ((drift % span) + span) % span;   // iPad: śnieg na całą szerokość
        if (f.d === 2) {                                // bliskie płatki: miękka krawędź
          g.globalAlpha = f.a;
          U.put("platek|" + f.r, f.r * 3.2, f.r * 3.2, (pg) => {
            const gr = pg.createRadialGradient(0, 0, 0, 0, 0, f.r * 1.6);
            gr.addColorStop(0, "#FFFFFF"); gr.addColorStop(0.6, "rgba(255,255,255,0.9)"); gr.addColorStop(1, "rgba(255,255,255,0)");
            pg.fillStyle = gr; pg.beginPath(); pg.arc(0, 0, f.r * 1.6, 0, 7); pg.fill();
          }, x, y);
        } else { far[f.d].moveTo(x + f.r, y); far[f.d].arc(x, y, f.r, 0, 7); }
      }
      g.fillStyle = "#FFFFFF";
      for (const d of [0, 1]) { g.globalAlpha = FLAKES.find((f) => f.d === d).a; g.fill(far[d]); }
      g.restore();
    }
    /* jeden obrazek łodzi; kołysanie liczone w grze (obrót wokół linii wody), więc ruch jest ciągły, bez przełączania klatek */
    function boatFrame() {
      const D = window.DOM_LODZ, col = M.state.avatar, im = pic("dom_lodz_" + col);
      if (!D || !im || !D.frames[col]) return null;
      return { im, a: D.frames[col][0] };
    }
    function drawBoatImg(g, fr, alpha) {
      const q = fr.a; g.globalAlpha = alpha;
      g.drawImage(fr.im, q[0], q[1], q[2], q[3], -q[4], -q[5], q[2], q[3]);
    }
    /* kołysanie: przechył na boki, dziób i rufa na zmianę w górę (dwie fale o różnych okresach, żeby nie było mechanicznie) */
    function boatSway(t) {
      return { roll: Math.sin(t * 1.25) * 0.035 + Math.sin(t * 0.53 + 1) * 0.012, heave: Math.sin(t * 1.6) * 5 + Math.sin(t * 0.9) * 2 };
    }
    function homeBoat(t) {
      const g = c();
      const fr = boatFrame(), sw = boatSway(t);
      const dp = departAt >= 0 ? clamp((t - departAt) / DEPART, 0, 1) : 0;
      const sq = Math.sin(clamp(dp / 0.2, 0, 1) * Math.PI);                 // przysiad rufy przed startem
      const m = clamp((dp - 0.14) / 0.86, 0, 1), em = m * m * (1.5 - 0.5 * m);
      const bx = BOAT_X + em * 980 - 10 * sq, pitch = -0.05 * Math.sin(Math.min(1, m * 1.4) * Math.PI * 0.5) * (1 - em * 0.5);
      /* stuknięcie: podskok z lądowaniem, potem kręgi i krople */
      const tp = tapAt >= 0 ? (t - tapAt) / 0.72 : 1;
      let hop = 0, squash = 0;
      if (tp < 1) {
        const up = clamp(tp / 0.75, 0, 1);
        hop = Math.sin(up * Math.PI) * 110;
        squash = tp < 0.12 ? Math.sin(tp / 0.12 * Math.PI) * 0.1 : tp > 0.75 ? Math.sin((tp - 0.75) / 0.25 * Math.PI) * 0.13 : -0.06;
        if (tp >= 0.75 && !tapBoat.landed) {
          tapBoat.landed = true;
          rings.push({ t0: t, x: bx, y: BOAT_Y + 30 });
          for (let i = 0; i < 26; i++) {
            const a = Math.PI * (0.06 + 0.88 * (i / 25)) + (Math.random() - 0.5) * 0.2, v = 560 + Math.random() * 420;
            drops.push({ t0: t, x: bx + Math.cos(a) * 300, y: BOAT_Y + 20, vx: Math.cos(a) * v * 0.75, vy: -Math.sin(a) * v, r: 8 + Math.random() * 9 });
          }
          if (env.sfx.splash) env.sfx.splash();
        }
      } else tapBoat.landed = false;
      if (tp < 0.05) tapBoat.landed = false;
      const bob = sw.heave, by = BOAT_Y + bob + 12 * sq - hop;
      g.save(); g.lineCap = "round";
      /* odbicie łodzi w wodzie: odwrócone, blade, falujące paskami */
      if (fr && hop < 60) {
        const q = fr.a, h = q[3] - q[5];                                    // część nad linią wody
        for (let yy = 0; yy < 150; yy += 6) {
          const sh = Math.sin(yy * 0.09 + t * 3.2) * (3 + yy * 0.05);
          g.globalAlpha = 0.22 * (1 - yy / 150);
          const sy0 = q[1] + q[5] - (yy / 150) * q[5] * 0.9;               // od linii wody w górę obrazka
          g.drawImage(fr.im, q[0], sy0 - 4, q[2], 4, bx - q[4] + sh, BOAT_Y + 34 + yy, q[2], 6);
        }
      }
      /* piana wokół kadłuba i kilwater przy odpływie (za rufą, w lewo) */
      g.globalAlpha = 0.55; g.fillStyle = "#FFFFFF";
      g.beginPath(); g.ellipse(bx, BOAT_Y + 40 + bob * 0.3, 300 * (1 - hop / 300), 26, 0, 0, 7); g.fill();
      if (dp > 0) {
        for (let i = 0; i < 14; i++) {
          const u = i / 14, x = bx - 300 - u * (bx - 150), y = BOAT_Y + 40 + Math.sin(i * 2.1 + t * 6) * 6;
          if (x < -100) continue;
          g.globalAlpha = 0.75 * (1 - u) * clamp(dp * 4, 0, 1); g.fillStyle = "#FFFFFF";
          g.beginPath(); g.ellipse(x, y, 60 + 40 * u, 18 + 8 * u, 0, 0, 7); g.fill();
        }
        if (dp < 0.6) {                                                    // wybuch piany spod rufy na starcie
          const u = dp / 0.6;
          for (let i = 0; i < 6; i++) {
            g.globalAlpha = 0.85 * (1 - u);
            g.beginPath(); g.ellipse(BOAT_X - 300 - u * 120 + i * 20, BOAT_Y + 20 - Math.sin(i * 1.3) * 40 * (0.5 + u), 40 + 50 * u, 20 + 14 * u, 0, 0, 7); g.fill();
          }
        }
      }
      rings = rings.filter((r) => t - r.t0 < 0.9);
      for (const rg of rings) {
        const u = (t - rg.t0) / 0.9;
        g.globalAlpha = 0.9 * (1 - u); g.strokeStyle = "#FFFFFF"; g.lineWidth = 12 * (1 - u) + 3;
        g.beginPath(); g.ellipse(rg.x, rg.y, 300 + 200 * u, 40 + 40 * u, 0, 0, 7); g.stroke();
      }
      /* cumy: z rufy i dziobu do pachołków na kei; przy odpływie luzują się i znikają */
      const ropeA = 1 - clamp(dp / 0.25, 0, 1);
      if (ropeA > 0) {
        const ends = [[bx - 300, by - 92], [bx + 292, by - 104]];          // rufa i dziób
        ends.forEach(([ex, ey], k) => {
          const [px, py] = BOLLARDS[k], sag = 60 + 60 * (1 - ropeA) + bob;
          for (const [w, col] of [[9, "#6B4A2B"], [5, "#D9B47A"]]) {
            g.globalAlpha = ropeA; g.strokeStyle = col; g.lineWidth = w;
            g.beginPath(); g.moveTo(px, py); g.quadraticCurveTo((px + ex) / 2, Math.max(py, ey) + sag, ex, ey); g.stroke();
          }
        });
      }
      g.restore();
      if (fr) {
        g.save(); g.translate(bx, by); g.rotate(sw.roll * (1 - em) + pitch + (tp < 1 ? Math.sin(tp * Math.PI * 2) * 0.04 : 0));
        g.scale(BOAT_K * (1 + squash), BOAT_K * (1 - squash));
        drawBoatImg(g, fr, 1);
        g.restore();
      }
      drops = drops.filter((d) => t - d.t0 < 1);
      g.save();
      for (const d of drops) {
        const a = t - d.t0, x = d.x + d.vx * a, y = d.y + d.vy * a + 1500 * a * a;
        g.globalAlpha = 0.95 * (1 - a); g.fillStyle = "#FFFFFF";
        g.beginPath(); g.ellipse(x, y, d.r * 0.8, d.r, 0, 0, 7); g.fill();
        g.globalAlpha = 0.5 * (1 - a); g.fillStyle = "#7FD6F0";
        g.beginPath(); g.ellipse(x, y + d.r * 0.35, d.r * 0.55, d.r * 0.5, 0, 0, 7); g.fill();
      }
      g.restore();
      if (dp >= 1 && !departHome.done) { departHome.done = true; A.play(); }
    }
    /* przycisk funkcji z boku: otwarta albo szara z kłódką i „Poz. N” (stuknięcie mówi, kiedy się odblokuje) */
    function lockedSide(id, x, y, r, iconFn, at, name) {
      const g = c();
      roundButton(id, x, y, r, P.grey, (cx, cy) => { g.save(); g.globalAlpha = 0.5; iconFn(cx, cy); g.restore(); I.lock(cx + 30, cy + 26, 18, P.ink2); },
        () => toast(name, FX.unlockAt(at), "lock"));
      sideLabel(x, y + r, FX.lvlShort(at), false);
    }
    function portPage(s, k) {
      const g = c(), st = M.state;
      homeScene();
      const boatHit = menuScene
        ? [menuScene.vx + (BOAT_X - 330 - menuScene.cropX) * menuScene.sc, menuScene.vy + (BOAT_Y - 320 - menuScene.cropY) * menuScene.sc, 660 * menuScene.sc, 400 * menuScene.sc]
        : [BOAT_X - 330, BOAT_Y - 320, 660, 400];
      hit("boat", boatHit[0], boatHit[1], boatHit[2], boatHit[3], tapBoat);       // łódź na wodzie: stuknięcie = podskok i klakson
      /* przy odpływie interfejs znika, a łódź zostaje sama na wodzie */
      const ua = departAt >= 0 ? 1 - clamp((now() - departAt) / 0.28, 0, 1) : 1;
      g.save(); g.globalAlpha = ua;
      if (ua <= 0) { g.restore(); return; }        // interfejs już zniknął: nie rysujemy go (ikony same ustawiają przezroczystość)
      if (pc()) { blok(0, 0, 0, 0, PCK, () => portTop(g)); blok(0, 0, 0, 0, PCK * 1.35, () => portBoki(g)); } else belowSafe(() => { portTop(g); portBoki(g); });
      portBottom(s, k, g);
      g.restore();
    }
    /* górna część ekranu głównego: kapitan, monety, ustawienia i przyciski funkcji po bokach (zsuwane pod wyspę iPhone'a) */
    function portTop(g) {
      const st = M.state;
      /* kapitan: awatar, ranga i pasek doświadczenia (stuknięcie = profil) */
      const vx0 = view().x0 / HT.k, vx1 = view().x1 / HT.k, ax = pc() ? vx0 + 122 : tablet() ? vx0 + 104 : 104;
      if (pc()) U.tile(vx0 + 28, 14, 508, 158, { r: 60 });
      avatar(ax, 92, 62);
      if (pc()) U.text(M.rankName(st.rank), ax + 84, 64, 34, P.ink, { align: "left", weight: 900, max: 310 }); else U.text(M.rankName(st.rank), ax + 82, 64, 30, "#FFFFFF", { align: "left", stroke: P.ink, sw: 8, max: 330 });
      U.bar(ax + 82, 92, 300, 26, st.xp / M.xpNeeded(st.rank), P.mint, pc() ? {} : { track: "rgba(255,255,255,0.55)" });
      U.text(st.xp + " / " + M.xpNeeded(st.rank), ax + 232, 106, pc() ? 23 : 18, P.ink, { weight: 900 });
      hit("profile", ax - 74, 20, 480, 150, () => setTab(2));
      coinsPill({ shop: () => setTab(0), pearlBelow: true });
      roundButton("settings", tablet() ? vx1 - 48 : 852, 82, 32, P.sky, (x, y) => I.gear(x, y, 22, "#FFFFFF", P.sky[1]), () => open("settings"));
    }
    /* funkcje po bokach: lewa – nagroda dnia i zadania, prawa – wyzwanie i event (na komputerze większe, żeby dały się czytać w małym oknie) */
    function portBoki(g) {
      if (A.demo) return;                       // demo: tylko układanka, sklep i szafa; reszta jest w pełnej grze
      const vx0 = view().x0 / HT.k, vx1 = view().x1 / HT.k;
      const SR = 48, Y1 = pc() ? 226 : 300, Y2 = Y1 + 146;
      const LX = tablet() ? vx0 + (pc() ? 106 : 96) : 96, RX = tablet() ? vx1 - (pc() ? 106 : 96) : 804;
      const d = M.daily(), fd = M.feature("daily");
      if (!fd.unlocked) lockedSide("daily", LX, Y1, SR, (x, y) => I.gift(x, y + 6, 34, P.pink), fd.at, TX("Nagroda dnia"));
      else {
        const gb = d.canClaim ? 1 + Math.sin(now() * 5) * 0.05 : 1;
        g.save(); g.translate(LX, Y1); g.scale(gb, gb); g.translate(-LX, -Y1);
        if (d.canClaim) U.rays(LX, Y1, 92, "rgba(255,226,140,0.75)", 10, 0.6);
        roundButton("daily", LX, Y1, SR, d.canClaim ? P.butter : P.sky, (x, y) => I.gift(x, y + 6, 34, d.canClaim ? P.peach : P.pink), () => open("daily"),
          { dot: d.canClaim ? "!" : 0 });
        g.restore();
        sideLabel(LX, Y1 + SR, d.canClaim ? TX("Odbierz!") : untilMidnight(), d.canClaim);
      }
      const fq = M.feature("quests");
      if (!fq.unlocked) lockedSide("quests", LX, Y2, SR, (x, y) => I.scroll(x, y, 36), fq.at, TX("Zadania dnia"));
      else {
        const qp = M.pending(), qDone = M.quests().filter((q) => q.done).length;
        roundButton("quests", LX, Y2, SR, P.sky, (x, y) => I.scroll(x, y, 36), () => open("quests"), { dot: qp || 0, dotTone: P.mint });
        sideLabel(LX, Y2 + SR, FX.tasks(qDone), false);
      }
      /* koło nagród: lewa strona pod zadaniami; darmowy obrót co 12 h, pod spodem licznik */
      const wh = M.wheel(), Y3L = Y2 + 150;
      if (!wh.unlocked) lockedSide("wheel", LX, Y3L, SR, (x, y) => I.fortune(x, y + 2, 36), wh.unlockAt, TX("Koło nagród"));
      else {
        const wp = wh.canSpin ? 1 + Math.sin(now() * 4.4 + 2) * 0.05 : 1;
        g.save(); g.translate(LX, Y3L); g.scale(wp, wp); g.translate(-LX, -Y3L);
        if (wh.canSpin) U.rays(LX, Y3L, 92, "rgba(255,226,140,0.75)", 10, 0.6);
        roundButton("wheelBtn", LX, Y3L, SR, wh.canSpin ? P.butter : P.sky, (x, y) => { g.save(); g.translate(x, y + 2); g.rotate(wh.canSpin ? now() * 0.8 : 0); I.fortune(0, 0, 36); g.restore(); }, () => open("wheel"), { dot: wh.canSpin ? (wh.free ? 1 : 0) + wh.bonus + (wh.adReady ? 1 : 0) : 0 });
        g.restore();
        sideLabel(LX, Y3L + SR, wh.canSpin ? TX("Zakręć!") : hmLeft(wh.nextIn), wh.canSpin);
      }
      /* poziom dnia (29.12): złoty medal, póki dzisiejszy czeka; potem medal, który gracz ma, i czas do następnego */
      const dz = M.dzien();
      if (!dz.unlocked) lockedSide("challenge", RX, Y1, SR, (x, y) => krag(medPic(3), x, y, 78), dz.unlockAt, TX("Poziom dnia"));
      else {
        const hot = !dz.medal, pulse = hot ? 1 + Math.sin(now() * 4.4 + 1) * 0.05 : 1;
        g.save(); g.translate(RX, Y1); g.scale(pulse, pulse); g.translate(-RX, -Y1);
        if (hot) U.rays(RX, Y1, 96, "rgba(255,236,150,0.95)", 12, -0.6);
        roundButton("challenge", RX, Y1, SR, P.lilac, (x, y) => krag(medPic(dz.medal || 3), x, y, 84), () => open("dzien"), { dot: hot ? "!" : 0 });
        g.restore();
        sideLabel(RX, Y1 + SR, hot ? TX("Poziom dnia") : untilMidnight(), hot);
      }
      const ev = M.event();
      if (ev.active && !ev.unlocked) lockedSide("event", RX, Y2, SR, (x, y) => I.gift(x, y + 6, 34, P.peach), ev.unlockAt, TX("Świąteczny rejs"));
      else eventCard(RX, Y2 - 2);
      /* Rejs: port, w którym jest gracz, i postęp do finału (w pasie wody nad barierką) */
      const pt = A.port(A.levelNow());
      if (pt) {
        const Y3 = Y2 + 150, done = A.levelNow() - pt.from;
        { const n0 = A.levelNow(), p0 = A.port(n0); if (p0) MAPA.preload(p0.i + (n0 - p0.from) / 20, M.state.avatar); }
        roundButton("rejs", RX, Y3, SR, P.sky, (x, y) => I.map(x, y + 2, 34), () => open("rejs"));
        sideLabel(RX, Y3 + SR, TX("Rejs") + " " + done + "/" + (pt.to - pt.from + 1), false);
      }
    }
    /* dolna część ekranu głównego: passa, GRAJ i naklejka ×2 (nie przesuwa się) */
    function portBottom(s, k, g) {
      /* passa nad przyciskiem */
      if (M.passa > 0) { if (env.pc && env.pc()) blok(450, 1452, 450, 1436, 1.45, () => passaChip(450, 1452, M.passa)); else passaChip(450, 1452, M.passa); }
      /* GRAJ */
      const n = A.levelNow(), fin = A.isFinale(n), hard = A.isHard(n), pulse = 1 + Math.sin(now() * 3.6) * 0.02, kk = back(k) * pulse;
      const pc = midX(), duze = !!(env.pc && env.pc()), nkX = duze ? 214 : 256, nkY = duze ? 1514 : 1524, nkK = duze ? 1.35 : 1;      // naklejka TRUDNY na rogu przycisku
      g.save(); g.translate(pc, 1590); g.scale(kk, kk); g.translate(-pc, -1590);
      button("play", A.perly ? pc - 330 : pc - 300, 1510, A.perly ? 520 : 600, 150, fin ? P.lilac : hard ? P.peach : P.mint, A.demo && A.demo.koniec() ? TX("CO DALEJ?") : TX("POZIOM") + " " + n + (A.demo ? " / " + A.demo.n : ""),
        { size: 64, fn: A.demo && A.demo.koniec() ? () => open("demo") : departHome, shine: 3.2, r: 54 });
      /* prototyp (?perly, 21.12): tryby gry, okrągły przycisk obok GRAJ */
      if (A.perly) {
        g.save(); g.translate(pc, 1590); g.scale(1 / kk, 1 / kk); g.translate(-pc, -1590);
        roundButton("modes", pc + 296, 1570, 60, P.lilac, (x, y) => I.trophy(x, y, 40), () => open("modes"), { dot: modeBell() ? 0 : "!" });
        sideLabel(pc + 296, 1570 + 60, TX("Tryby"), false);
        g.restore();
      }
      if (fin) {
        g.save(); g.translate(nkX, nkY); g.rotate(-0.12 + Math.sin(now() * 3) * 0.03); g.scale(nkK, nkK);
        U.pill(-104, -30, 208, 60, P.lilac[1], true);
        I.trophy(-68, -2, 22);
        U.text(TX("FINAŁ"), 16, 1, 28, "#FFFFFF", { stroke: P.outline, sw: 7, drop: false, max: 130 });
        g.restore();
      } else if (hard) {
        g.save(); g.translate(nkX, nkY); g.rotate(-0.12); g.scale(nkK, nkK);
        U.pill(-104, -30, 208, 60, P.peach[1], true);
        I.flame(-70, -2, 18, true);
        U.text(TX("TRUDNY"), 14, 1, 28, "#FFFFFF", { stroke: P.outline, sw: 7, drop: false, max: 140 });
        g.restore();
      }
      g.restore();
      /* naklejka ×2, gdy działa podwójne monety z koła albo wyzwania */
      if (M.boost > 0) {
        g.save(); g.translate(690, 1512); g.rotate(0.12 + Math.sin(now() * 3) * 0.04);
        U.pill(-104, -32, 208, 64, P.butter[1], true);
        I.coin(-70, 0, 20);
        U.text(TX("×2 MONETY"), 14, 2, 26, "#FFFFFF", { stroke: P.outline, sw: 7, drop: false, max: 140 });
        g.restore();
        U.dot(790, 1484, M.boost, P.lilac);
      }
    }
    /* kafel eventu: ilustracja w ramce, napis i licznik dni; podskakuje, gdy czeka nagroda */
    function eventCard(x, y) {
      const ev = M.event();
      if (!ev.active || !ev.unlocked) return;
      const g = c(), w = 96, h = 96, hot = ev.ready > 0, k = hot ? 1 + Math.sin(now() * 4.6) * 0.05 : 1 + Math.sin(now() * 1.8) * 0.015;
      g.save(); g.translate(x, y); g.scale(k, k); g.rotate(Math.sin(now() * 1.3) * 0.02); g.translate(-x, -y);
      if (hot) U.rays(x, y, 92, "rgba(255,226,140,0.75)", 10, 0.6);
      U.shadowed(14, 8, "rgba(20,24,70,0.35)", () => { g.fillStyle = P.outline; U.rr(x - w / 2 - 6, y - h / 2 - 6, w + 12, h + 12, 38); g.fill(); }, [["r", x - w / 2 - 6, y - h / 2 - 6, w + 12, h + 12, 38]]);
      g.fillStyle = P.peach[1]; U.rr(x - w / 2, y - h / 2, w, h, 32); g.fill();
      g.save(); U.rr(x - w / 2 + 6, y - h / 2 + 6, w - 12, h - 12, 27); g.clip();
      cover("ev_swieta", x - w / 2 + 6, y - h / 2 + 6, w - 12, h - 12, 0.06, 0.55);
      snow(x - w / 2, y - h / 2, w, h, 9);
      g.restore();
      g.restore();
      /* napis na górnej krawędzi kafla, czas / „Odbierz!” na dolnej: całość mieści się nad barierką */
      U.title(TX("ŚWIĘTA"), x, y - h / 2 + (window.UI.minPx ? 10 : 2), 26, { sw: 9, depth: 4, fill: ["#FFFFFF", "#FFE45C"] });
      if (hot) U.dot(x + w / 2 + 2, y - 4, ev.ready, P.mint);
      sideLabel(x, y + h / 2 + 2, hot ? TX("Odbierz!") : FX.days(ev.daysLeft), hot);
      hit("event", x - w / 2 - 8, y - h / 2 - 20, w + 16, h + 44, () => open("event"));
    }
    function sideLabel(x, y, t, hot) {
      const f = pc() ? 26 : 22, w = Math.max(120, U.measure(t, f) + 30), h = pc() ? 44 : 40;
      if (pc()) { const a = view().x0 / HT.k + 10 + w / 2, b = view().x1 / HT.k - 10 - w / 2; x = clamp(x, a, b); }      // długi napis nie wychodzi poza okno
      U.pill(x - w / 2, y - 20, w, h, hot ? P.butter[1] : "rgba(255,255,255,0.95)");
      U.text(t, x, y + h / 2 - 19, f, hot ? "#FFFFFF" : P.ink, { stroke: hot ? P.butter[2] : null, sw: 5, drop: false });
    }
    /* licznik w godzinach i minutach (koło co 12 h); poniżej godziny: minuty i sekundy */
    function hmLeft(ms) {
      const sec = Math.max(0, Math.ceil(ms / 1000)), m = Math.floor(sec / 60);
      return m >= 60 ? Math.floor(m / 60) + " h " + (m % 60) + " min" : m + " min " + (sec % 60) + " s";
    }
    function untilMidnight() {
      const nd = new Date(), mid = new Date(nd.getFullYear(), nd.getMonth(), nd.getDate() + 1);
      const m = Math.max(0, Math.floor((mid - nd) / 60000));
      return Math.floor(m / 60) + " h " + (m % 60) + " min";
    }
    function passaChip(x, y, passa) {
      const g = c(), bonus = M.passaBonus(passa + 1), t = FX.passaLine(passa, bonus ? Math.round(bonus * 100) : 0);
      const w = U.measure(t, 24) + 90;
      U.pill(x - w / 2, y - 26, w, 52, "#FFFFFF");
      /* płomyk pulsuje (do +4,5%): niżej i odrobinę mniejszy, żeby przy podskoku nie wychodził ponad białą pigułkę */
      I.flame(x - w / 2 + 34, y + 1, 19, passa >= 3);
      U.text(t, x + 22, y + 1, 24, P.ink, { weight: 900 });
    }

    /* --- zakładka Sklep --- */
    let shopSeg = "items";
    const shopDeals = { tab: "okazje" };
    function pcTytul(t) { const v = view(); U.title(t, v.x0 + 80, 98, 84, { align: "left", sw: 18, depth: 8 }); }
    /* treść strony na komputerze: szerokość i wysokość w układzie telefonu -> powiększenie i środek między tytułem a dokiem */
    function pcStrona(w, h, top, fn) {
      const v = view(), k = clamp(Math.min(1500 / h, ((v.x1 - v.x0) * 0.92) / w), 0.7, 1.7);
      blok(450, top, 450, 190 + (1500 - h * k) / 2, k, fn);
    }
    function shopPage() {
      coinsPill();
      if (pc()) {
        pcTytul(TX("Sklep"));
        const n = shopSeg === "szafa" ? (shopDeals.tab === "okazje" ? [Math.max(1, M.deals().length) * 740, 620] : [1212, 240 + Math.ceil(M.lookItems(shopDeals.tab).filter((it) => it.price > 0).length / 5) * 448]) : [1480, 132 + 570];
        pcStrona(n[0], n[1], 156, shopTresc);
        return;
      }
      U.text(TX("Sklep"), 70, 84, 60, "#FFFFFF", { align: "left", stroke: P.outline, sw: 12 });
      shopTresc();
    }
    function shopTresc() {
      {
        /* przełącznik (Rafał 21.12): Przedmioty (dopalacze, darmowe monety) | Szafa (sklepik) | Perły (pakiety; dopiero po premierze, dziś tylko ?perly) */
        const SEG = [{ id: "items", label: TX("Przedmioty"), tone: P.mint, icon: (x, y) => I.bolt(x, y, 24) },
                     { id: "szafa", label: TX("Szafa"), tone: P.butter, icon: (x, y) => I.bag(x, y, 26) },
                     { id: "perly", label: TX("Perły"), tone: P.lilac, icon: (x, y) => I.pearl(x, y, 20) }].slice(0, A.perly ? 3 : 2);
        const SX = 90, SW = 720, SH = 96, SY = 156, gp = 10, sw = (SW - (SEG.length - 1) * gp) / SEG.length;
        SEG.forEach((sg, i) => {
          const x = SX + i * (sw + gp), act = shopSeg === sg.id, g = c();
          g.fillStyle = P.outline; U.rr(x - 5, SY - 5, sw + 10, SH + 10, 34); g.fill();
          g.fillStyle = act ? U.vgrad(SY, SY + SH, sg.tone[0], sg.tone[1]) : U.vgrad(SY, SY + SH, "#FFFFFF", "#D6ECFB"); U.rr(x, SY, sw, SH, 30); g.fill();
          const lw = U.measure(sg.label, 30), cx = x + sw / 2 + 22;
          sg.icon(cx - lw / 2 - 34, SY + SH / 2);
          if (act) U.title(sg.label, cx, SY + SH / 2 - 2, 30, { sw: 8, depth: 3, max: sw - 80, fill: ["#FFFFFF", "#FFF2B0"] });
          else U.text(sg.label, cx, SY + SH / 2 + 1, 30, P.ink, { weight: 900, max: sw - 80, drop: false });
          hit("seg" + sg.id, x, SY - 6, sw, SH + 12, () => { shopSeg = sg.id; });
        });
        const top = SY + SH + 36;
        if (shopSeg === "items") shopBody(top, true);
        else if (shopSeg === "szafa") dealsBody(shopDeals, M.deals(), top - 6, true);
        else {
          U.text(TX("Prototyp: zakup na niby, bez płacenia"), 450, top + 6, 24, "#FFFFFF", { stroke: P.outline, sw: 6, max: 700, drop: false });
          pearlPacks(top + 40);
          /* po co perły: krótko, na białym kaflu */
          const iy = top + 400;
          U.tile(90, iy, 720, 220, { r: 40 });
          [TX("Monety zdobywasz tylko grając"), TX("Kilka pereł dają finały portów"), TX("Za perły kupisz skórki bez długiego zbierania")].forEach((ln, i) => {
            I.pearl(140, iy + 54 + i * 56, 13);
            U.text(ln, 170, iy + 56 + i * 56, 28, P.ink2, { align: "left", weight: 800, max: 610, drop: false });
          });
          /* na co wydać perły: przejście do Szafy na zakładkę „Perłowe” */
          const ky = iy + 260, kh = 210;
          U.tile(90, ky, 720, kh, { r: 40, tone: P.lilac });
          U.glow(196, ky + 105, 100, "rgba(240,225,255,0.9)");
          I.pearlArt("perly_muszla", 196, ky + 104 + Math.sin(now() * 2.4) * 4, 150);
          U.text(TX("Skórki za perły"), 318, ky + 66, 40, P.ink, { align: "left", max: 260 });
          U.wrap(TX("Korona, ośmiornica, piracka czapka i inne"), 318, ky + 112, 250, 24, P.ink2, 30, { align: "left" });
          button("pearlSkins", 590, ky + 62, 196, 96, P.lilac, TX("ZOBACZ"), { size: 36, shine: 3, fn: () => { shopSeg = "szafa"; shopDeals.tab = "perly"; } });
        }
      }
    }
    /* zawartość sklepu (zakładka i okienko w trakcie gry) */
    function shopBody(y0, page) {
      const g = c();
      Object.keys(M.ITEMS).forEach((id, i) => {
        const it = M.ITEMS[id], y = y0 + i * 300, unl = M.isUnlocked(id), tone = id === "tow" ? P.butter : P.sky;
        const kafel = () => {
        U.tile(90, y, 720, 270, { r: 40 });
        /* przed odblokowaniem dopalacz jest tajemnicą (20.12, Rafał): szary krąg ze znakiem zapytania, bez nazwy i opisu */
        g.fillStyle = U.vgrad(y + 30, y + 240, unl ? tone[0] : P.grey[0], "#FFFFFF"); g.beginPath(); g.arc(200, y + 125, 88, 0, 7); g.fill();
        if (unl) env.itemIcon(id, 200, y + 118, 1.0); else U.title("?", 200, y + 122, 96, { sw: 14, depth: 6 });
        U.text(unl ? it.name : TX("Niespodzianka"), 318, y + 56, 40, P.ink, { align: "left" });
        U.wrap(unl ? it.about : TX("Nowy dopalacz. Zobaczysz, co potrafi, gdy go odblokujesz."), 318, y + 104, 460, 24, P.ink2, 32, { align: "left", pas: [y + 84, y + 170] });
        U.pill(150, y + 214, 100, 40, P.cream2);
        U.text("× " + M.state.inv[id], 200, y + 235, 26, P.ink, { weight: 900 });
        const two = unl && A.perly && it.pearls;         // podpowiedź także za perły (prototyp)
        if (two) pearlPrice("buyp" + id, 575, y + 172, 205, 78, it.pearls, () => { if (M.buyPearls(id)) { pearlPop = now(); env.sfx.reward(); toast(TX("Kupione!"), it.name + " ×1", "bag"); } else open("pearls"); });
        if (unl) button("buy" + id, two ? 290 : 470, y + 172, two ? 270 : 310, 78, P.mint, TX("KUP"), { size: 34, price: it.price,
          fn: M.coins >= it.price ? () => { const go = () => { M.buy(id); env.sfx.reward(); toast(TX("Kupione!"), it.name + " ×1", "bag"); };
            open("confirm", { name: it.name + " ×1", price: it.price, cur: "coin", item: id, fn: go }); } : null });
        else { U.pill(470, y + 182, 310, 62, P.grey[0]); I.lock(512, y + 210, 22, P.ink3); U.text(FX.fromLevel(it.unlock), 650, y + 214, 26, P.ink3); }
        };
        if (page && pc()) blok(450, y, 450 + (i % 2 ? 380 : -380), y0 + Math.floor(i / 2) * 300, 1, kafel); else kafel();      // komputer: dwie kolumny
      });
      const nIt = Object.keys(M.ITEMS).length, fy = y0 + nIt * 300, left = M.freeCoinsLeft();
      const darmowe = () => {
      U.tile(90, fy, 720, 230, { r: 40, tone: P.butter });
      /* wariant A z płótna (19.12): stos monet, tytuł w dwóch wierszach, monetki zamiast licznika, zwarty przycisk „40 / reklama” */
      U.glow(196, fy + 115, 105, "rgba(255,226,140,0.8)");
      I.coinPile(196, fy + 118 + (left > 0 ? Math.sin(now() * 2.6) * 4 : 0), 54);
      U.text(FX.freeCoinsTitle(0), 318, fy + 62, 40, P.ink, { align: "left" });
      U.text(FX.freeCoinsTitle(1), 318, fy + 108, 40, P.ink, { align: "left" });
      for (let i = 0; i < M.FREE_COINS.perDay; i++) {
        const used = i >= left;
        g.save(); if (used) { g.globalAlpha = 0.35; g.filter = "grayscale(1)"; }
        I.coin(334 + i * 38, fy + 164, 15);
        g.restore();
      }
      const skad = naEkr(675, fy + 110);
      freeButton(570, fy + 56, 210, 112, left, () => ad(() => { const n = M.claimFreeCoins(); if (n) fly(skad[0], skad[1], n); }));
      };
      if (page && pc()) blok(450, fy, 450 + (nIt % 2 ? 380 : 0), y0 + Math.floor(nIt / 2) * 300 + 20, 1, darmowe); else darmowe();
    }

    /* --- zakładka Profil: awatar, ranga, statystyki, odznaki --- */
    function profilePage() {
      const g = c(), st = M.state, S = st.stats;
      coinsPill({ noPearl: true });
      if (pc()) {
        pcTytul(TX("Profil"));
        const v = view(), k = clamp(Math.min(1500 / 916, ((v.x1 - v.x0) * 0.92) / 1640), 0.6, 1.62), y = 190 + (1500 - 916 * k) / 2;
        blok(450, 144, 450 - 410 * k, y, k, profilLewa);
        blok(450, 1036 + 58, 450 + 410 * k, y + 6 * k, k, profilPrawa);
        return;
      }
      U.text(TX("Profil"), 70, 84, 60, "#FFFFFF", { align: "left", stroke: P.outline, sw: 12 });
      profilLewa(); profilPrawa();
    }
    function profilLewa() {
      const g = c(), st = M.state, S = st.stats;
      if (!pc()) roundButton("settings", 470, 84, 40, P.sky, (x, y) => I.gear(x, y, 26, "#FFFFFF", P.sky[1]), () => open("settings"));
      /* plakietka (21.12): stuknięcie otwiera edycję; pod nią karta rangi z garderobą i plakietką */
      drawPlate(80, 160, 740);                          // z ramką wychodzi na szerokość karty niżej (60–840)
      hit("plate", 50, 150, 800, 210, () => open("plate"));
      hit("plateSailor", 96, 170, 160, 162, () => open("cabin"));    // marynarz w kółku: do kajuty
      if (env.warmImage) {                               // kajuta jest stąd o jedno stuknięcie: jej obrazki rozgrzewamy w tle (21.12)
        env.warmImage(pic(pc() ? "pc_kajuta" : "kajuta_tlo")); env.warmImage(pic("kajuta_pilka"));
        const wl = wLook({}); if (env.obrotReady) env.obrotReady(wl.color, wl);
      }
      const DY = 58;                                     // o tyle reszta profilu zjechała w dół pod plakietkę
      U.panel(60, 380, 780, 234, { r: 44 });              // dół: tyle bieli pod przyciskami, co po bokach (Rafał 21.12)
      U.title(M.rankName(st.rank), 96, 420, 40, { align: "left", max: 400, sw: 9, depth: 4 });
      U.text(FX.rankLevel(st.rank, M.level), 804, 422, 24, P.ink2, { align: "right", weight: 800, max: 300 });
      U.bar(96, 448, 708, 32, st.xp / M.xpNeeded(st.rank), P.mint);
      U.text(st.xp + " / " + M.xpNeeded(st.rank) + " " + TX("exp"), 450, 465, 20, P.ink, { weight: 900 });
      /* trzy przyciski: kajuta (pokój marynarza, 21.12), garderoba, plakietka */
      button("cabin", 92, 498, 229, 78, P.mint, TX("KAJUTA"), { size: 30, shine: 4.2, fn: () => open("cabin") });
      button("wardrobe", 335, 498, 229, 78, P.lilac, TX("GARDEROBA"), { size: 30, shine: 4, fn: () => open("wardrobe") });
      button("plateEdit", 578, 498, 229, 78, P.sky, TX("PLAKIETKA"), { size: 30, shine: 4.6, fn: () => open("plate") });
      /* od kiedy gracz jest w grze (data pierwszego uruchomienia): przy nagłówku statystyk */
      const since_ = String(st.created || "").split("-");
      if (since_.length === 3) U.text(TX("Na pokładzie od") + " " + since_[2] + "." + since_[1] + "." + since_[0], 826, 592 + DY, 22, "#FFFFFF", { align: "right", stroke: P.outline, sw: 6, max: 420 });
      /* statystyki: 4 × 2 kafelki */
      const wins = S.wins, losses = S.losses, rate = wins + losses ? Math.round((100 * wins) / (wins + losses)) : 0;
      const stats = [
        ["trophy", M.passed, "poziomy", P.butter], ["star", M.starTotal, "gwiazdki", P.mint], ["target", rate + "%", "skuteczność", P.peach], ["flame", S.bestPassa, "rekord passy", P.pink],
        ["boat", S.boats, "pełne łodzie", P.sky], ["person", S.sailors, "marynarze", P.mint], ["medal", S.challengeWins, "poziomy dnia", P.lilac], ["calendar", S.bestLogin, "dni z rzędu", P.peach],
      ].map(([ic, v, label, tone]) => { const t = TX(label); return [ic, v, t.charAt(0).toUpperCase() + t.slice(1), tone]; });   // etykieta od wielkiej litery (Rafał 19.12)
      U.text(TX("Statystyki"), 74, 592 + DY, 36, "#FFFFFF", { align: "left", stroke: P.outline, sw: 9 });
      /* kafelek: ikona i liczba na białym, podpis na kolorowym pasku u dołu (biały z granatowym obrysem, jak reszta napisów) */
      stats.forEach(([ic, v, label, tone], i) => {
        const x = 60 + (i % 4) * 198, y = 624 + DY + Math.floor(i / 4) * 194, g = c(), bandY = y + 128;
        U.tile(x, y, 186, 180, { r: 30 });
        g.save(); U.rr(x, y, 186, 180, 30); g.clip();
        g.fillStyle = U.vgrad(bandY, y + 180, tone[1], tone[2]); g.fillRect(x, bandY, 186, 52);
        g.fillStyle = P.outline; g.fillRect(x, bandY - 2, 186, 4);
        g.restore();
        g.strokeStyle = P.outline; g.lineWidth = 4; U.rr(x + 2, y + 2, 182, 176, 28); g.stroke();
        statIcon(ic, x + 93, y + 44);
        U.title(fmt(v), x + 93, y + 100, 42, { max: 166, sw: 9, depth: 3 });
        U.text(label, x + 93, bandY + 26, 22, "#FFFFFF", { weight: 900, stroke: P.outline, sw: 6, max: 168 });
      });
    }
    function profilPrawa() {
      const DY = 58, wiecej = pc() ? 8 : 4, dol = pc() ? 282 : 0;
      /* w profilu cztery odznaki (na komputerze osiem): najpierw do odebrania, potem najbliższe następnego stopnia; cała lista na osobnym ekranie */
      const bl = M.badges(), pend = M.badgesPending();
      seasonCard(60, 1036 + DY, 780, 170);
      U.text(TX("Odznaki"), 74, 1250 + DY, 36, "#FFFFFF", { align: "left", stroke: P.outline, sw: 9 });
      U.text(bl.reduce((n, b) => n + b.tier, 0) + " / " + bl.reduce((n, b) => n + b.max, 0), 826, 1250 + DY, 28, "#FFFFFF", { align: "right", stroke: P.outline, sw: 7 });
      const done = (b) => (b.tier >= b.max ? 1 : 0);
      bl.slice().sort((a, b) => (b.ready - a.ready) || (done(a) - done(b)) || (b.frac - a.frac)).slice(0, wiecej)
        .forEach((b, i) => badgeTile(b, 60 + (i % 4) * 198, 1282 + DY + Math.floor(i / 4) * 282, 186, 270));
      button("allBadges", 60, 1626 + dol, 780, 84, P.sky, TX("WSZYSTKIE ODZNAKI"), { size: 38, fn: () => open("badges") });
      if (pend) U.dot(822, 1628 + dol, pend);
    }
    /* sezon (od 20.12): gwiazdki zdobyte w sezonie prowadzą do nagród; ranking sezonu dojdzie później */
    function seasonCard(x, y, w, h) {
      const se = M.season();
      U.tile(x, y, w, h, { r: 34, tone: P.lilac });
      I.calendar(x + 64, y + 58, 34);
      wiersz(se.name, x + 120, se.active ? FX.seasonLeft(se.daysLeft) : TX("Sezon zakończony"), x + w - 30, y + 44, 30, P.ink, 22, P.lilac[2], { r: { weight: 800, max: 220 } });
      const nx = se.next;
      U.bar(x + 120, y + 84, w - 300, 28, se.frac, P.butter);
      I.star(x + 120 + (w - 300) + 26, y + 98, 22, P.butter[1], P.butter[2]);
      U.text(nx ? se.stars + " / " + nx.at : String(se.stars), x + 120, y + 138, 23, P.ink2, { align: "left", weight: 800, max: w - 340 });
      /* następna nagroda po prawej */
      const rx = x + w - 84, ry = y + 104;
      if (nx) {
        if (nx.item) env.itemIcon(nx.item, rx, ry - 8, 0.5); else I.coinPile(rx, ry - 6, 26);
        U.text(nx.item ? "×" + nx.n : "+" + nx.coins, rx, ry + 40, 24, P.ink, { stroke: "#FFFFFF", sw: 6, drop: false });
      } else I.badgeCheck(rx, ry, 28);
    }
    const fmt = (v) => (typeof v === "number" && v >= 10000 ? (v / 1000).toFixed(v >= 100000 ? 0 : 1).replace(".", window.I18N.lang === "pl" ? "," : ".") + TX(" tys.") : String(v));
    function statIcon(ic, x, y) {
      if (ic === "trophy") I.trophy(x, y + 6, 34);
      else if (ic === "star") I.star(x, y, 32, P.butter[1], P.butter[2]);
      else if (ic === "target") I.target(x, y, 30);
      else if (ic === "flame") I.flame(x, y + 4, 32, true);
      else if (ic === "boat") { if (!env.spriteFit("kuter_niebieski_0", x, y + 4, 92)) I.boatMini(x, y + 6, 34, P.sky[1]); }
      else if (ic === "person") { const cz = env.season === "swieta"; env.sailorIcon("fioletowy", 0, x - 18, y + 30, 40, cz, "front"); env.sailorIcon("niebieski", 0, x + 18, y + 32, 40, cz, "front"); }
      else if (ic === "combo") { U.text("×3", x, y + 2, 40, P.peach[1], { stroke: "#FFFFFF", sw: 6, drop: false }); }
      else if (ic === "calendar") I.calendar(x, y + 4, 34);
      else if (ic === "medal") krag(medPic(3), x, y, 80);
    }
    const TIER = [P.grey, ["#F6D2B0", "#D99A62", "#A86B36"], ["#F1F4FA", "#B9C3D6", "#8A96AE"], ["#FFF0A8", "#FFC23D", "#D98E00"],
      ["#E4FCFF", "#8EDDEB", "#3E9FB4"], ["#F1E8FF", "#B696FF", "#6E4BD8"]];
    const TIER_NAME = ["", "brąz", "srebro", "złoto", "platyna", "diament"].map(TX);
    function badgeIcon(id, x, y, s) {
      if (id === "levels") I.trophy(x, y + 4, s);
      else if (id === "boats") I.boatMini(x, y + 6, s, "#FFFFFF");
      else if (id === "sailors") { I.person(x - s * 0.35, y + 4, s * 0.7); I.person(x + s * 0.35, y + 4, s * 0.7); }
      else if (id === "passa") I.flame(x, y + 4, s * 0.95, true);
      else if (id === "hard") I.anchor(x, y, s * 0.9, "#FFFFFF");
      else if (id === "login") I.calendar(x, y + 4, s * 0.9);
      else if (id === "combo") U.text("×3", x, y + 2, s * 1.1, "#FFFFFF", { stroke: "rgba(0,0,0,0.15)", sw: 5, drop: false });
      else if (id === "clean") I.star(x, y + 2, s * 0.9, "#FFFFFF");
      else if (id === "storm") U.ico("medal_3", x, y, s * 2.1);
      else if (id === "coins") I.coin(x, y + 2, s * 0.8);
      else if (id === "spins") I.fortune(x, y, s * 0.8);
      else if (id === "quests") I.scroll(x, y + 2, s * 0.85);
      else if (id === "stars") I.star(x, y + 2, s * 0.9, "#FFE45C");
      else if (id === "played") I.wheel(x, y, s * 0.85, "#FFFFFF");
      else if (id === "chests") I.chest(x, y + 4, s * 0.8);
      else if (id === "collector") I.bag(x, y + 2, s * 0.85);
      else if (id === "fetch") ballIcon(x, y + 2, s * 0.62);
    }
    /* piłka plażowa z renderu kajuty (ikona odznaki „Aport!”) */
    function ballIcon(x, y, r) {
      const bi = pic("kajuta_pilka"), BP = window.KAJUTA_PILKA, f = BP && BP.frames.pilka_00;
      if (bi && f) { const k = (r * 2) / f[2]; c().drawImage(bi, f[0], f[1], f[2], f[3], x - (f[2] / 2) * k, y - (f[3] / 2) * k, f[2] * k, f[3] * k); }
      else I.coin(x, y, r);
    }
    /* medal na półce: sześciokąt w kolorze stopnia z ikoną; niezdobyty = przerywany zarys */
    function shelfMedal(b, cx, cy, R, wob) {
      const g = c(), tone = TIER[b.tier];
      const hex = (rr) => { g.beginPath(); for (let j = 0; j < 6; j++) { const a = Math.PI / 6 + j * Math.PI / 3; g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); } g.closePath(); };
      if (!b.tier) {
        g.fillStyle = "rgba(120,70,30,0.16)"; hex(R); g.fill();
        g.strokeStyle = "rgba(110,60,25,0.5)"; g.lineWidth = 3; g.setLineDash([6, 5]); hex(R); g.stroke(); g.setLineDash([]);
        return;
      }
      g.save(); g.translate(cx, cy + R); g.rotate(wob || 0); g.translate(-cx, -(cy + R));
      g.fillStyle = P.outline; hex(R + 4); g.fill();
      g.fillStyle = U.vgrad(cy - R, cy + R, tone[0], tone[1]); hex(R); g.fill();
      badgeIcon(b.id, cx, cy, R * 0.55);
      if (b.tier >= 4) U.sparkles(cx, cy, R, R, 2, "#FFFFFF");
      g.restore();
    }
    /* kafel odznaki: medal w kolorze stopnia, pięć gwiazdek, nazwa na środku między gwiazdkami a przyciskiem / paskiem postępu */
    /* nazwa na dwie możliwie równe linie */
    function naDwie(t) {
      const w = t.split(" "); let naj = null, best = 1e9;
      for (let i = 1; i < w.length; i++) { const a = w.slice(0, i).join(" "), b = w.slice(i).join(" "), m = Math.max(a.length, b.length); if (m < best) { best = m; naj = [a, b]; } }
      return naj;
    }
    function badgeTile(b, x, y, w, h, o) {
      o = o || {};
      /* medal mniejszy i wyżej: nazwa i opis nie mogą dotykać przycisku z monetą (Rafał 21.12: „Passa” nachodziła na +50 w Profilu) */
      const g = c(), tier = b.tier, tone = TIER[tier], cx = x + w / 2, ciasno = o.about && window.UI.minPx, R = Math.min(ciasno ? 54 : o.about ? 61 : 46, w * 0.31), cy = y + 16 + R;
      U.tile(x, y, w, h, { r: 30, glow: b.ready ? "rgba(255,194,61," + (0.6 + 0.4 * Math.sin(now() * 6)) + ")" : null });
      if (b.ready) U.rays(cx, cy, R * 1.65, "rgba(255,226,140,0.7)", 10, 0.7);
      /* medal: sześciokąt w kolorze stopnia */
      U.shadowed(8, 5, "rgba(44,53,102,0.25)", () => {
        g.fillStyle = tone[2]; g.beginPath();
        for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + (i * Math.PI) / 3; g.lineTo(cx + Math.cos(a) * (R + 2), cy + 5 + Math.sin(a) * (R + 2)); }
        g.closePath(); g.fill();
      }, [["p", [0, 1, 2, 3, 4, 5].flatMap((i) => { const a = Math.PI / 6 + (i * Math.PI) / 3; return [cx + Math.cos(a) * (R + 2), cy + 5 + Math.sin(a) * (R + 2)]; })]]);
      g.fillStyle = U.vgrad(cy - R, cy + R, tone[0], tone[1]); g.beginPath();
      for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + (i * Math.PI) / 3; g.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); }
      g.closePath(); g.fill();
      if (tier >= 4) U.sparkles(cx, cy, R * 0.9, R * 0.8, tier === 5 ? 5 : 3, "#FFFFFF");
      g.save(); if (!tier) g.globalAlpha = 0.6; badgeIcon(b.id, cx, cy, R * 0.57); g.restore();
      const sy = cy + R + 18, st = Math.min(26, (w - 40) / 4.6);
      for (let i = 0; i < b.max; i++) I.star(cx + (i - (b.max - 1) / 2) * st, sy, st * 0.44, i < tier ? P.butter[1] : "#E3E6EF", i < tier ? P.butter[2] : null);
      const by = y + h - 66, ny = o.about ? sy + (ciasno ? 47 : 37) : (sy + 12 + by) / 2;      // 21.12 (Rafał: „za dużo miejsca między paskiem a napisem”): większy medal i napisy wypełniają kafel, pasek tuż pod opisem
      const mal = window.UI.minPx ? 5 : 0;                        // małe okno: napisy są większe, więc rozsuwamy je w dół
      const dwie = !o.about && b.name.includes(" ") && U.titleW(b.name, 24) > (w - 22) * 1.15 ? naDwie(b.name) : null;
      if (dwie) dwie.forEach((l, i) => U.title(l, cx, ny + mal / 2 + (i ? 13 : -13), U.atLeast(23) > 28 ? 17 : 23, { max: w - 26, sw: 5, depth: 2 }));      // długa nazwa: dwie linie zamiast drobnego druku
      else U.title(b.name, cx, ny + mal, o.about ? 27 : 24, { max: w - 22, sw: 6, depth: 2 });
      if (o.about) U.text(b.about, cx, ny + (ciasno ? 37 : 33) + mal * 1.4, 21, P.ink2, { weight: 800, max: w - 18 });
      const skadB = naEkr(cx, cy);
      if (b.ready) {
        button("bd" + b.id, x + 14, by, w - 28, 54, P.butter, "+" + b.reward, { size: 26, icon: (ix, iy) => I.coin(ix, iy, 15), iconW: 34, fn: () => {
          const r = M.claimBadge(b.id);
          if (!r) return;
          fly(skadB[0], skadB[1], r.coins);
          env.sfx.reward();
          toast(FX.badge(b.name), TIER_NAME[r.tier] + "  •  " + FX.coins(r.coins), "medal");
        } });
      } else if (tier >= b.max) U.title(TX("komplet!"), cx, by + 26, 24, { sw: 6, depth: 2, fill: ["#FFFFFF", "#B8F5D2"] });
      else {
        U.bar(x + 22, by + 6, w - 44, 18, b.frac, P.sky);
        U.text(fmt(b.value) + " / " + fmt(b.nextAt), cx, by + 42, 18, P.ink3, { weight: 800, max: w - 20 });
      }
    }

    /* ---------- WYGRANA ---------- */
    SCREENS.win = (s) => {
      const d = s.data, g = c(), hardT = d.hard ? P.peach : P.mint;
      backdrop(clamp(since(s) / 0.3, 0, 1));
      coinsPill();
      const k = clamp(since(s) / 0.34, 0, 1);
      /* skaczący marynarze w kolorach poziomu za wstęgą */
      /* bez zadań (przed ich odblokowaniem) okienko jest niższe o listę zadań */
      /* wersja A (20.12): gwiazdki, trzy kafle nagród, skrzynia kapitana, ranga, zadania (od ich odblokowania) */
      const cut = M.feature("quests").unlocked ? 0 : 160, szer = pc(), hP = 740 - cut * 0.35, kP = szer ? clamp(Math.min(1700 / (hP + 340), ((view().x1 - view().x0) * 0.94) / 1720), 0.5, 1.7) : 1,
        y = szer ? 450 : 540 + cut / 2, h = szer ? hP : 1230 - cut;   // 21.12: +50 na plakietkę w wierszu rangi
      /* komputer: jedna szeroka tablica, po lewej gwiazdki i przyciski, po prawej nagrody; załoga stoi na górnej krawędzi */
      const cala = szer ? blokStart(450, y - 340 + (h + 340) / 2, 450, H / 2 + 10, kP) : PUSTO;
      U.rays(450, y - 170, 420, "rgba(255,240,190,0.45)", 14, 0.25);
      /* 21.12: w środku marynarz gracza w rzeczach z szafy (większy, „kapitan” załogi), po bokach czterech z poziomu */
      const crew = d.colors && d.colors.length ? d.colors : ["niebieski", "czerwony", "zielony", "zolty", "fioletowy"];
      const SLOT = [150, 280, 450, 620, 750];
      for (let i = 0; i < 5; i++) {
        const t = clamp(since(s, 0.15 + Math.abs(i - 2) * 0.09) / 0.3, 0, 1);
        if (t <= 0) continue;
        const me = i === 2, x = SLOT[i], ground = y - 120;
        const jump = Math.abs(Math.sin(now() * (me ? 4.2 : 5) + i * 1.3)) * (me ? 26 : 34), sy_ = ground - 4 - jump + (1 - back(t)) * 120;
        g.fillStyle = "rgba(0,0,0,0.25)"; g.beginPath(); g.ellipse(x, ground, (me ? 46 : 30) - jump * 0.3, me ? 12 : 9, 0, 0, 7); g.fill();
        if (me) drawLook(wLook({}), x, sy_, 372, { blink: now() % 3.7 < 0.14 });
        else env.sailorIcon(crew[(i < 2 ? i : i - 1) % crew.length], 3, x, sy_, 118, env.season === "swieta", "il");
      }
      g.save();
      const sc = 0.86 + 0.14 * back(k);
      g.globalAlpha = clamp(k * 2.5, 0, 1);
      g.translate(450, y + h / 2); g.scale(sc, sc); g.translate(-450, -(y + h / 2));
      if (szer) U.panel(-380, y, 1660, h, { r: 56, frame: hardT }); else U.panel(60, y, 780, h, { r: 46, frame: hardT });
      U.ribbon(450, y - 64, 600, TX(d.hard ? "TRUDNY ZALICZONY!" : "REJS UDANY!"), hardT, 48);
      let kon = szer ? blokStart(450, y + 60, 40, y + 76, 1.06) : PUSTO;
      U.text(FX.level(d.level) + (d.czas && d.czas.czas ? "  •  " + U.czas(d.czas.czas) : ""), 450, y + 96, szer ? 42 : 32, szer ? P.ink : P.ink2);
      const polW = g.measureText(FX.level(d.level) + (d.czas && d.czas.czas ? "  •  " + U.czas(d.czas.czas) : "")).width / 2;
      if (d.gifts) {
        const pk = back(clamp(since(s, 0.9) / 0.35, 0, 1));
        g.save(); g.translate(Math.max(716, 450 + polW + 102), y + 92); g.rotate(0.1); g.scale(pk, pk);      // plakietka zawsze za czasem, też gdy napis jest długi
        U.pill(-82, -30, 164, 60, P.peach[1], true);
        I.gift(-44, 0, 22, P.butter);
        U.text("+" + d.gifts, 22, 2, 32, "#FFFFFF", { stroke: P.outline, sw: 8, drop: false });
        g.restore();
      }
      /* gwiazdki: wygrana, pierwsze podejście, bez dopalaczy; zdobyte wskakują po kolei */
      const got = [true, d.firstTry !== false, d.clean !== false];
      const STAR_L = [TX("Wygrana"), TX("1. podejście"), TX("Bez dopalaczy")];
      for (let i = 0; i < 3; i++) {
        const sx = 250 + i * 200, mid = i === 1, r = mid ? 64 : 50, sy = y + 196 - (mid ? 14 : 0);
        const t = clamp(since(s, 0.55 + i * 0.28) / 0.4, 0, 1);
        g.save(); g.translate(sx, sy);
        if (got[i]) {
          if (t > 0.6) U.rays(0, 0, r * 1.5, "rgba(255,226,140,0.55)", 10, 0.6);
          const k2 = back(t); g.scale(k2, k2); g.rotate((1 - t) * -0.6);
        }
        I.star(0, 0, r, got[i] && t > 0 ? P.butter[1] : "#E3E6EF", got[i] && t > 0 ? P.butter[2] : null);
        g.restore();
        U.text(STAR_L[i], sx, y + 292, 22, got[i] ? P.ink : P.ink3, { weight: 800, max: 190 });
      }
      kon(); const DP = 326 - 76, prawa = () => (szer ? blokStart(450, y + 326, 860, y + 76, 1) : PUSTO); kon = prawa();
      /* kafle: monety (licznik), exp, passa */
      const t1 = clamp(since(s, 0.7) / 0.8, 0, 1), base = d.coins * (d.doubled ? 2 : 1);
      const total = base + (d.bonus || 0) + (d.boostCoins || 0), passa = d.passa || 0, ty = y + 326;
      const tiles = [
        [P.butter, (x, yy) => I.coin(x, yy, 30), "+" + Math.round(total * easeOut(t1)), P.coin[2], d.bonus ? FX.passaChip(d.bonus) : d.boostCoins ? "×2 +" + d.boostCoins : TX("monety")],
        [P.mint, (x, yy) => I.star(x, yy, 30, P.butter[1], P.butter[2]), "+" + d.xp, P.mint[2], TX("exp")],
        [P.peach, (x, yy) => I.flame(x, yy + 4, 30, passa >= 3), String(passa), P.peach[2], TX("passa")],
      ];
      tiles.forEach(([tone, ic, val, col, lab], i) => {
        const x = 110 + i * 232, pop = back(clamp(since(s, 0.6 + i * 0.12) / 0.35, 0, 1));
        g.save(); g.translate(x + 108, ty + 82); g.scale(pop, pop); g.translate(-(x + 108), -(ty + 82));
        U.tile(x, ty, 216, 164, { r: 30, tone });
        ic(x + 108, ty + 48);
        U.text(val, x + 108, ty + 106, 44, col, { max: 196 });
        U.text(lab, x + 108, ty + 142, 21, P.ink2, { weight: 800, max: 196 });
        g.restore();
      });
      if (!d.bonus && !d.boostCoins && d.doubled) U.text("×2", 300, ty + 30, 30, P.butter[2]);
      /* skrzynia kapitana: co 5 wygranych */
      const cy = y + 520, every = M.CAPTAIN_CHEST.every, opened = !!d.chest;
      U.well(110, cy, 680, 104, 30);
      if (opened) I.chest(176, cy + 62, 34, true); else I.chest(176, cy + 60, 32, false);
      U.text(TX(opened ? "Skrzynia otwarta!" : "Skrzynia kapitana"), 236, cy + 34, 26, opened ? P.butter[2] : P.ink, { align: "left", max: 400 });
      if (opened) {
        const parts = [FX.coins(d.chest.coins)].concat(d.chest.item ? [M.ITEMS[d.chest.item].name + " ×" + d.chest.n] : []);
        U.text(parts.join("  •  "), 236, cy + 74, 24, P.mint[2], { align: "left", weight: 800, max: 530 });
      } else {
        const have = d.chestWins || 0, tb = clamp(since(s, 1.1) / 0.6, 0, 1), fr = (have - 1 + easeOut(tb)) / every;
        U.text(have + " / " + every, 770, cy + 34, 26, P.ink2, { align: "right" });
        U.bar(236, cy + 62, 534, 24, Math.max(0, fr), P.butter);
      }
      /* doświadczenie */
      const t2 = clamp(since(s, 1.0) / 1.0, 0, 1), rk = d.after.rank, need = M.xpNeeded(rk);
      const frac = d.ups.length ? (t2 < 0.5 ? d.before.frac + (1 - d.before.frac) * (t2 / 0.5) : (d.after.xp / need) * ((t2 - 0.5) / 0.5)) : d.before.frac + (d.after.xp / need - d.before.frac) * easeOut(t2);
      const rkNow = d.ups.length && t2 >= 0.5 ? rk : d.before.rank;
      /* 21.12: plakietka gracza po lewej (wjeżdża z lekkim opóźnieniem), ranga i pasek exp po prawej */
      const pt = back(clamp(since(s, 0.8) / 0.4, 0, 1));
      g.save(); g.translate(289, y + 696); g.scale(pt, pt); g.translate(-289, -(y + 696));
      drawPlate(124, y + 656, 330, { rank: rkNow });
      g.restore();
      U.text(M.rankName(rkNow), 492, y + 674, 26, P.ink, { align: "left", max: 160 });
      U.text(Math.round(frac * M.xpNeeded(rkNow)) + " / " + M.xpNeeded(rkNow), 790, y + 674, 22, P.mint[2], { align: "right", max: 130 });
      U.bar(490, y + 700, 300, 30, frac, P.mint);
      /* zadania (dopiero od ich odblokowania) */
      (M.feature("quests").unlocked ? M.quests() : []).forEach((q, i) => {
        const qy = y + 786 + i * 50;
        if (q.done) I.badgeCheck(132, qy, 16); else { g.fillStyle = "#E3E6EF"; g.beginPath(); g.arc(132, qy, 14, 0, 7); g.fill(); }
        U.text(q.text, 162, qy + 1, 24, q.done ? P.mint[2] : P.ink2, { align: "left", weight: 800, max: 470 });
        U.text(Math.min(q.have, q.n) + "/" + q.n, 784, qy + 1, 24, P.ink2, { align: "right" });
      });
      kon();
      g.restore();
      if (since(s) < 0.6) { cala(); return; }
      const lot = szer ? [HT.dx + (218 + 410) * HT.k, HT.dy + (ty + 48 - DP) * HT.k] : [218, ty + 48];
      if (szer) kon = blokStart(450, y + 944 - cut + 258, 40, y + h - 50, 1.1); else kon = PUSTO;
      button("next", 130, y + 944 - cut, 640, 120, P.mint, TX("DALEJ"), { size: 56, fn: () => A.next(), shine: 3, r: 48 });
      if (!d.doubled) button("double", 130, y + 1102 - cut, 470, 100, P.butter, d.bonus || d.boostCoins ? FX.coins(d.coins) : TX("×2 MONETY"), { size: 36, icon: (x, yy) => I.video(x, yy, 24), iconW: 70,   // reklama podwaja bazę bez premii: wtedy piszemy dokładną kwotę
        fn: () => ad(() => { d.doubled = true; M.addCoins(d.coins); fly(lot[0], lot[1], d.coins, 0.2); }) });
      roundButton("menu", d.doubled ? 450 : 696, y + 1152 - cut, 52, P.sky, (x, yy) => I.home(x, yy, 30), () => A.home());
      kon(); cala();
    };

    /* ---------- KONIEC DEMO (strona studia, 30.12) ---------- światy, które gracz właśnie widział, i sklepy z pełną grą.
       Oficjalna plakietka sklepu pojawia się dopiero, gdy gra jest do pobrania (zasady Apple i Google); wcześniej zwykły kafel „WKRÓTCE” */
    const PLAKIETKI = {};
    function sklepKafel(id, nazwa, plik, x, y, w, h) {
      const g = c(), sk = A.demo.sklepy[id];
      if (sk.stan === "dostepna") {
        let im = PLAKIETKI[plik]; if (!im) { im = PLAKIETKI[plik] = new Image(); im.src = "assets/plakietki/" + plik + "-" + window.I18N.lang + ".svg"; }
        if (im.complete && im.naturalWidth) { const q = Math.min(w / im.naturalWidth, h / im.naturalHeight), iw = im.naturalWidth * q, ih = im.naturalHeight * q; g.drawImage(im, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih); }
        hit(id, x, y, w, h, () => A.openUrl(sk.link));
        return;
      }
      U.tile(x, y, w, h, { r: 34 });
      U.text(TX("WKRÓTCE"), x + w / 2, y + 42, 24, P.ink3, { weight: 900, max: w - 30, drop: false });
      U.text(nazwa, x + w / 2, y + 84, 42, P.ink, { weight: 900, max: w - 30, drop: false });
    }
    SCREENS.demo = (s) => {
      const g = c(), y = 450, h = 1030, end = popup(s, y, h, TX("TO BYŁO DEMO!"), P.butter, { rw: 570, size: 42, coins: false });
      U.rays(450, y + 250, 230, "rgba(255,226,140,0.6)", 14, 0.4);
      A.demo.looks.forEach((l, i) => {
        const t = clamp(since(s, 0.15 + i * 0.09) / 0.35, 0, 1); if (t <= 0) return;
        const mx = 170 + i * 140, my = y + 170 - Math.sin(now() * 2 + i * 0.9) * 6;
        g.save(); g.translate(mx, my); g.scale(back(t), back(t)); keepsake(Swiaty.PORTS.indexOf(l), 0, 0, 52); g.restore();
      });
      U.title(TX("999+ POZIOMÓW"), 450, y + 322, 68, { sw: 16, depth: 7, max: 680, fill: ["#FFFFFF", "#FFE45C"] });
      U.wrap(TX("W pełnej grze czeka 10 portów, skrzynie z nagrodami i szafa pełna czapek, strojów i zwierzaków."), 450, y + 408, 640, 30, P.ink2, 40);
      U.text(TX("Po więcej zajrzyj do:"), 450, y + 590, 38, P.ink, { weight: 900, max: 660 });
      sklepKafel("appStore", "App Store", "app-store", 110, y + 632, 330, 126);
      sklepKafel("googlePlay", "Google Play", "google-play", 460, y + 632, 330, 126);
      if (since(s) > 0.4) {
        button("demoOd", 150, y + 846, 600, 124, P.mint, TX("ZAGRAJ JESZCZE RAZ"), { size: 44, fn: () => A.demo.odNowa(), shine: 3, r: 48 });
        closeBtn(806, y - 4, () => close(s));
      }
      end();
    };

    /* ---------- PRZEGRANA ---------- */
    SCREENS.lose = (s) => {
      const opts = A.rescueOptions(), ch = s.data.challenge, passa = ch ? 0 : M.passa, g = c();
      const top = 330 + (passa >= 2 || ch ? 90 : 0), h = top + 20 + opts.length * 146 + 140, y = Math.round((H - h) / 2) + 30;
      const end = popup(s, y, h, TX("PORT PEŁNY!"), P.peach, { rw: 520 });
      /* mała scenka: zajęte cumy */
      U.well(230, y + 92, 440, 130, 30, "#E4F3FF");
      for (let i = 0; i < 4; i++) {
        const x = 290 + i * 107, tone = [P.peach, P.sky, P.lilac, P.butter][i], sh = Math.sin(now() * 20 + i) * (i === 3 ? 0 : 1.5);
        g.fillStyle = "#FFFFFF"; U.rr(x - 40, y + 102, 80, 110, 18); g.fill();
        g.fillStyle = U.vgrad(y + 110, y + 200, tone[0], tone[1]); U.rr(x - 26 + sh, y + 112, 52, 90, 22); g.fill();
        g.fillStyle = "rgba(255,255,255,0.7)"; U.rr(x - 14 + sh, y + 124, 28, 26, 8); g.fill();
      }
      U.text(TX("Wszystkie cumy zajęte, a żadna łódź"), 450, y + 244, 28, P.ink, { max: 680, weight: 800 });
      U.text(TX("nie pasuje do marynarzy na kole."), 450, y + 282, 28, P.ink, { max: 680, weight: 800 });
      if (passa >= 2) {
        const w = 520; U.pill(450 - w / 2, y + 318, w, 60, "#FFE9E2");
        I.flame(450 - w / 2 + 40, y + 346, 22, true);
        U.text(FX.loseStreak(passa), 470, y + 350, 30, P.peach[2]);
      }
      if (ch) {
        const w = 600; U.pill(450 - w / 2, y + 318, w, 60, "#EFE8FF");
        U.ico("medal_3", 450 - w / 2 + 46, y + 347, 66);
        U.text(TX("Medal dalej czeka, próbuj, ile chcesz!"), 486, y + 350, 25, P.lilac[2], { max: 500 });
      }
      end();
      if (since(s) < 0.4) return;
      let by = y + top + 20;
      opts.forEach((o, i) => {
        const tone = P[o.tone] || P.mint, icon = o.icon === "video" ? (x, yy) => I.video(x, yy, 24) : o.icon === "berth" ? (x, yy) => I.berth(x, yy, 24) : o.icon === "tow" ? (x, yy) => env.itemIcon("tow", x, yy - 4, 0.5) : null;
        button("r" + i, 150, by, 600, 116, tone, o.text, { price: o.price, size: 42, fn: o.fn, icon, iconW: o.icon === "video" ? 72 : 60, shine: i === 0 ? 3 : 0 });
        if (o.count) U.dot(736, by + 8, o.count, P.sky);
        by += 146;
      });
      button("retry", 150, by, 440, 104, P.sky, TX("OD NOWA"), { size: 38, fn: () => A.retry() });
      roundButton("menu", 680, by + 48, 52, P.sky, (x, yy) => I.home(x, yy, 30), () => A.home());
    };

    /* ---------- NAGRODA DNIA (seria dni) ---------- */
    SCREENS.daily = (s) => {
      const g = c(), d = M.daily(), h = 1326, y = 322;
      const end = popup(s, y, h, TX("NAGRODA DNIA"), P.butter, { rw: 560 });
      const claimedNow = s.data.claimedAt !== undefined;
      const streak = d.canClaim ? d.streak : M.state.login.streak, idx = d.idx;
      /* nagłówek: płomień z liczbą dni */
      I.flame(170, y + 120, 44, streak >= 3);
      U.text(FX.daysInRow(streak), 230, y + 104, 40, P.ink, { align: "left", max: 560 });
      U.text(d.broken ? FX.streakBroken(d.lostStreak) : TX("Wracaj codziennie po coraz lepsze nagrody"), 230, y + 148, 23,
        d.broken ? P.peach[2] : P.ink2, { align: "left", weight: 800, max: 560 });
      /* dni 1–6: 3 × 2 kafelki, dzień 7: szeroki ze skrzynią */
      for (let i = 0; i < 7; i++) {
        const r = M.DAILY[i], big = i === 6;
        const x = big ? 110 : 110 + (i % 3) * 232, ty = big ? y + 760 : y + 200 + Math.floor(i / 3) * 278;
        const w = big ? 680 : 216, th = big ? 230 : 258;
        const today = i === idx && (d.canClaim || claimedNow), past = i < idx || (i === idx && !d.canClaim);
        const pop = clamp(since(s, 0.12 + i * 0.05) / 0.3, 0, 1);
        if (pop <= 0) continue;
        g.save(); g.translate(x + w / 2, ty + th / 2); g.scale(back(pop), back(pop)); if (today) g.translate(0, Math.sin(now() * 3) * 4); g.translate(-(x + w / 2), -(ty + th / 2));
        if (today && !past) { U.rays(x + w / 2, ty + th / 2, big ? 260 : 170, "rgba(255,214,110,0.55)", 12, 0.5); }
        U.tile(x, ty, w, th, { r: 32, tone: today && !past ? P.butter : big ? P.lilac : null, glow: today && !past ? "rgba(255,170,40," + (0.55 + 0.45 * Math.sin(now() * 6)) + ")" : null, gw: 8 });
        U.text(today && !past ? TX("DZIŚ") : FX.day(i + 1), x + w / 2, ty + 32, today && !past ? 28 : 24, today && !past ? P.butter[2] : P.ink2);
        dayReward(r, x + w / 2, ty + (big ? 128 : 136), big);
        if (past) {
          g.fillStyle = "rgba(240,255,246,0.72)"; U.rr(x, ty, w, th, 32); g.fill();
          const ck = today && claimedNow ? back(clamp((now() - s.data.claimedAt) / 0.35, 0, 1)) : 1;
          g.save(); g.translate(x + w / 2, ty + th / 2); g.scale(ck, ck); I.badgeCheck(0, 0, 40); g.restore();
        }
        g.restore();
      }
      end();
      closeBtn(806, y - 4, () => { close(s); promo(0.3); });
      if (since(s) < 0.45) return;
      if (d.canClaim && !claimedNow) {
        const skad = idx === 6 ? naEkr(450, y + 875) : naEkr(218 + (idx % 3) * 232, y + 330 + Math.floor(idx / 3) * 278);
        const claim = (times) => {
          const r = M.claimDaily(times);
          if (!r) return;
          s.data.claimedAt = now();
          if (r.coins) fly(skad[0], skad[1], r.coins);
          if (r.item) toast(TX("Masz nowe dopalacze!"), M.ITEMS[r.item].name + " ×" + r.n, "gift");
          env.sfx.reward();
          setTimeout(() => { close(s); promo(0.3); }, 1100);
        };
        button("claim", 130, y + 1020, 640, 120, P.mint, TX("ODBIERZ"), { size: 52, fn: () => claim(1), shine: 2.6, r: 48 });
        button("claim2", 130, y + 1180, 640, 104, P.butter, TX("ODBIERZ ×2"), { size: 46, icon: (x, yy) => I.video(x, yy, 26), iconW: 78, fn: () => ad(() => claim(2)) });
      } else if (!claimedNow) {
        U.pill(230, y + 1040, 440, 70, "#FFFFFF");
        I.clock(286, y + 1075, 22);
        U.text(FX.nextIn(untilMidnight()), 470, y + 1077, 27, P.ink);
        button("ok", 200, y + 1150, 500, 112, P.sky, "OK", { size: 46, fn: () => close(s) });
      }
    };
    /* nagroda w kafelku: stos monet rośnie z dniem, dopalacze to ich ikony */
    function dayReward(r, x, y, big) {
      const g = c();
      if (big) {
        const k = 1 + Math.sin(now() * 2.2) * 0.03;
        g.save(); g.translate(x - 130, y); g.scale(k, k);
        U.glow(0, -10, 120, "rgba(255,230,150,0.8)");
        I.chest(0, 10, 62, false);
        g.restore();
        U.sparkles(x - 130, y - 10, 110, 70, 7, "#FFFFFF");
        I.coin(x + 60, y - 30, 30); U.text("+" + r.coins, x + 160, y - 26, 40, P.coin[2]);
        env.itemIcon(r.item, x + 60, y + 50, 0.48); U.text("× " + r.n, x + 160, y + 54, 36, P.ink);
        return;
      }
      if (r.coins) {
        const n = r.coins >= 40 ? 4 : r.coins >= 25 ? 3 : r.coins >= 20 ? 2 : 1;
        /* jedna moneta, potem kupka monet, która rośnie z dniem */
        if (n === 1) I.coin(x, y - 18, 34);
        else { I.coinPile(x + (n > 3 ? 12 : 0), y - 20 + (n === 2 ? 4 : 0), n === 2 ? 29 : n === 3 ? 38 : 41); if (n > 3) I.coin(x - 46, y - 2, 24); }
        U.pill(x - 62, y + 54, 124, 44, P.cream2);
        U.text(String(r.coins), x, y + 77, 30, P.coin[2]);
      } else {
        U.glow(x, y - 12, 70, "rgba(170,220,255,0.7)");
        env.itemIcon(r.item, x, y - 16, 0.72);
        U.pill(x - 62, y + 54, 124, 44, P.cream2);
        U.text("× " + r.n, x, y + 77, 30, P.ink);
      }
    }

    /* ---------- POZIOM DNIA (29.12.2026): album na medale, wygrana, odznaka miesiąca, kolekcja ----------
       Wygląd z wizualek zaakceptowanych przez Rafała (koncept/poziom_dnia/). Zasady w meta.js (DZIEN), zegar i medal w game.js. */
    const MIES = ["Styczeń", "Luty", "Marzec", "Kwiecień", "Maj", "Czerwiec", "Lipiec", "Sierpień", "Wrzesień", "Październik", "Listopad", "Grudzień"].map(TX);
    const MEDAL_ZA = [TX("Wygrana"), TX("Bez pomocy"), TX("Na 2 cumach")];
    const odzPic = (i) => "odznaki/m" + String(i + 1).padStart(2, "0"), medPic = (m) => "ikony/medal_" + m;
    /* obrazek o szerokości d z cieniem; cień jest wpieczony w małą kopię (shadowBlur co klatkę zjadał FPS na Redmi) */
    const KRAG = new Map();
    function krag(name, x, y, d, szary) {
      const im = pic(name); if (!im) return;
      const key = name + "|" + d + (szary ? "s" : "");
      let o = KRAG.get(key);
      if (!o) {
        if (KRAG.size > 48) KRAG.clear();
        const K = 1.5, pad = Math.ceil(d * 0.16), h = d * im.naturalHeight / im.naturalWidth, cv = document.createElement("canvas"), q = cv.getContext("2d");
        cv.width = Math.ceil((d + 2 * pad) * K); cv.height = Math.ceil((h + 2 * pad) * K);
        q.scale(K, K); q.imageSmoothingQuality = "high";
        if (szary) q.globalAlpha = 0.55; else { q.shadowColor = "rgba(8,14,50,0.45)"; q.shadowBlur = d * 0.09 * K; q.shadowOffsetY = d * 0.05 * K; }
        q.drawImage(im, pad, pad, d, h);
        if (szary) { q.globalAlpha = 1; q.globalCompositeOperation = "source-atop"; q.fillStyle = "rgba(120,140,190,0.5)"; q.fillRect(0, 0, d + 2 * pad, h + 2 * pad); }
        o = { cv, w: d + 2 * pad, h: h + 2 * pad }; KRAG.set(key, o);
      }
      c().drawImage(o.cv, x - o.w / 2, y - o.h / 2, o.w, o.h);
    }
    /* wgłębienie w albumie */
    function gniazdo(x, y, r) {
      const g = c();
      g.fillStyle = "#0B1444"; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
      g.fillStyle = "#182768"; g.beginPath(); g.arc(x, y + 3, r - 4, 0, 7); g.fill();
      g.strokeStyle = "rgba(150,190,255,0.35)"; g.lineWidth = 2.5; g.beginPath(); g.arc(x, y, r + 1, 0.25, Math.PI - 0.25); g.stroke();
    }
    /* pasek miesiąca z nagrodami po drodze (progi z meta DZIEN.kroki) */
    function pasekMiesiaca(x, y, w, ile, mm) {
      const g = c(), max = M.DZIEN.cel;
      g.fillStyle = P.outline; U.rr(x - 4, y - 4, w + 8, 34, 17); g.fill();
      U.bar(x, y, w, 26, Math.min(1, ile / max), P.butter, { track: "#5B6BB0" });
      M.DZIEN.kroki.forEach((n) => {
        const last = n.at === max, cx = x + w * n.at / max - (last ? 8 : 0), cy = y + 13, ma = ile >= n.at, R = last ? 42 : 31;
        g.fillStyle = P.outline; g.beginPath(); g.arc(cx, cy, R + 5, 0, 7); g.fill();
        g.fillStyle = ma ? U.vgrad(cy - R, cy + R, P.mint[0], P.mint[1]) : U.vgrad(cy - R, cy + R, "#FFFFFF", "#D2EEFF"); g.beginPath(); g.arc(cx, cy, R, 0, 7); g.fill();
        if (ma) I.check(cx, cy, 20, "#FFFFFF");
        else if (n.odznaka) krag(odzPic(mm - 1), cx, cy, 80);
        else if (n.coins && n.item) I.chest(cx, cy + 2, 21, false);
        else if (n.item) env.itemIcon(n.item, cx, cy - 2, 0.34);
        else I.coin(cx, cy, 19);
      });
    }
    /* kolorowa tabliczka: ikona 3D, mały podpis i duży napis (seria dni, odliczanie do nowej planszy) */
    function tabliczka(x, y, w, h, col, ikona, podpis, napis) {
      const g = c(), r = 34;
      g.fillStyle = P.outline; U.rr(x - 5, y - 5, w + 10, h + 12, r + 5); g.fill();
      g.fillStyle = U.vgrad(y, y + h, col[0], col[1]); U.rr(x, y, w, h, r); g.fill();
      g.strokeStyle = "rgba(255,255,255,0.5)"; g.lineWidth = 3; U.rr(x + 7, y + 7, w - 14, h - 14, r - 7); g.stroke();
      ikona(x + 62, y + h / 2);
      U.text(podpis, x + 118, y + 31, 25, "#FFFFFF", { align: "left", weight: 900, stroke: P.outline, sw: 6, drop: false, max: w - 140 });
      U.title(napis, x + 118, y + 72, 46, { align: "left", max: w - 140 });
    }
    /* odliczanie do północy co sekundę: 13:59:07 */
    function doPolnocy() {
      const d = new Date(), n = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1), s = Math.max(0, Math.ceil((n - d) / 1000)), z = (v) => String(v).padStart(2, "0");
      return Math.floor(s / 3600) + ":" + z(Math.floor(s / 60) % 60) + ":" + z(s % 60);
    }
    /* wciągnięcie okna sprężyną wokół środka (jak popup, ale o własnych wymiarach) */
    function wjazd(s, cy) {
      const g = c(), k = clamp(since(s) / 0.32, 0, 1), sc = 0.86 + 0.14 * back(k);
      g.save(); g.globalAlpha = clamp(k * 2.5, 0, 1); g.translate(450, cy); g.scale(sc, sc); g.translate(-450, -cy);
      return () => g.restore();
    }

    SCREENS.dzien = (s) => { backdrop(clamp(since(s) / 0.22, 0, 1)); belowSafe(() => dzienAlbum(s), true); };
    function dzienAlbum(s) {
      const g = c(), D = M.dzien(), d = s.data, t = now(), rows = Math.ceil((D.pierwszy + D.dni.length) / 7), h = 1548 + (rows - 5) * 122, y0 = Math.round((H - h) / 2) + 24;
      if (d.dla !== D.key) { d.dla = D.key; d.wybr = D.key; }                    // po północy wybór wraca na dziś
      const wyb = D.dni.find((x) => x.key === d.wybr) || D.dni[D.dzis - 1];
      if (env.warmImage) for (let i = 0; i < 12; i++) env.warmImage(pic(odzPic(i)));      // kolekcja jest o jedno stuknięcie stąd: bez tego przez chwilę miała puste kafle
      /* komputer: szeroka tablica, po lewej odznaka, przycisk i seria, po prawej kalendarz */
      const szer = pc(), hS = 86 + rows * 122 + 150, kP = szer ? clamp(Math.min(1660 / (hS + 110), ((view().x1 - view().x0) * 0.94) / 1720), 0.5, 1.7) : 1, PR = 820;
      const cala = szer ? blokStart(450, y0 + hS / 2 - 40, 450, H / 2, kP) : PUSTO;
      const end = wjazd(s, y0 + (szer ? hS : h) / 2);
      if (szer) U.panel(36 - PR / 2, y0, 828 + PR, hS, { r: 54, frame: P.lilac }); else U.panel(36, y0, 828, h, { r: 54, frame: P.lilac });
      U.ribbon(450, y0 - 62, 540, TX("POZIOM DNIA"), P.lilac, 58);
      let kon = szer ? blokStart(0, 0, -PR / 2, 0, 1) : PUSTO;
      /* odznaka miesiąca i droga do niej; stuknięcie otwiera kolekcję */
      const hy = y0 + 76;
      g.fillStyle = P.outline; U.rr(64, hy - 5, 772, 272, 44); g.fill();
      g.save(); U.rr(70, hy + 1, 760, 260, 38); g.clip();
      const gr = g.createLinearGradient(0, hy, 0, hy + 260); gr.addColorStop(0, "#5CC8FF"); gr.addColorStop(1, "#2C6BE0"); g.fillStyle = gr; g.fillRect(70, hy, 760, 262);
      U.rays(196, hy + 118, 260, "rgba(255,255,255,0.42)", 14, 0.3); g.restore();
      krag(odzPic(D.mm - 1), 196, hy + 112 + Math.sin(t * 1.8) * 4, 204);
      { const kt = TX("Kolekcja"), kw = U.measure(kt, 24) + 44; U.pill(196 - kw / 2, hy + 206, kw, 42, P.butter[1], true); U.text(kt, 196, hy + 228, 24, "#FFFFFF", { stroke: P.butter[2], sw: 6, drop: false }); }
      U.title(MIES[D.mm - 1].toUpperCase(), 330, hy + 58, 56, { align: "left", max: 286 });
      U.text(FX.zIlu(Math.min(D.ile, D.cel), D.cel), 804, hy + 60, 36, "#FFFFFF", { align: "right", stroke: P.outline, sw: 9, max: 150 });
      U.text(D.odznaka ? TX("Odznaka tego miesiąca jest Twoja!") : FX.zbierzMedale(D.cel), 332, hy + 114, 25, "#FFFFFF", { align: "left", stroke: P.outline, sw: 6, max: 470 });
      pasekMiesiaca(336, hy + 176, 446, D.ile, D.mm);
      hit("dzKolekcja", 64, hy, 772, 262, () => open("odznakiMies"));
      /* album */
      kon(); if (szer) kon = blokStart(0, 0, PR / 2, 0, 1);
      const ay = szer ? hy + 6 : hy + 296, ah = 86 + rows * 122;
      g.fillStyle = P.outline; U.rr(64, ay - 5, 772, ah + 14, 44); g.fill();
      g.fillStyle = U.vgrad(ay, ay + ah, "#3F5FD0", "#27378F"); U.rr(70, ay + 1, 760, ah, 38); g.fill();
      g.strokeStyle = "rgba(160,196,255,0.45)"; g.lineWidth = 3; U.rr(80, ay + 11, 740, ah - 20, 30); g.stroke();
      FX.dniTyg().split(" ").forEach((n, i) => U.text(n, 144 + i * 102, ay + 46, 24, "#BFD3FF", { weight: 900 }));
      D.dni.forEach((x) => {
        const k = x.d - 1 + D.pierwszy, cx = 144 + (k % 7) * 102, cy = ay + 114 + Math.floor(k / 7) * 122, dzis = x.d === D.dzis, przed = x.d < D.dzis, sel = x.key === wyb.key;
        if (dzis && !x.medal) {
          U.rays(cx, cy, 66, "rgba(255,236,140,1)", 12, 0.6);
          const p = 1 + Math.sin(t * 4.4) * 0.04; g.save(); g.translate(cx, cy - 3); g.scale(p, p); U.roundChunky(0, 0, 43, P.mint, false); I.play(3, 0, 25, "#FFFFFF"); g.restore();
        } else {
          if (sel) { g.fillStyle = "#FFE45C"; g.beginPath(); g.arc(cx, cy, 47, 0, 7); g.fill(); }
          gniazdo(cx, cy, 41);
          if (x.medal) krag(medPic(x.medal), cx, cy, 88);
          else if (przed) { g.save(); g.globalAlpha *= x.otwarty || sel ? 1 : 0.7; I.play(cx + 3, cy, 19, x.otwarty || sel ? "#7DF0A0" : "#8FB0FF"); g.restore(); }
        }
        U.text(String(x.d), cx, cy + 61, 23, dzis || sel ? "#FFE85E" : przed ? "#FFFFFF" : "#8FA5E8", { weight: 900 });
        if (x.d <= D.dzis) hit("dz" + x.d, cx - 50, cy - 52, 100, 120, () => { if (d.wybr !== x.key) { d.wybr = x.key; env.sfx.pop(); } });
      });
      /* za co jaki medal */
      kon(); if (szer) kon = blokStart(0, 0, -PR / 2, 0, 1);
      const luz = szer ? (ah - 260 - 128 - 132 - 104) / 3 : 0, ly = szer ? ay + 256 + luz : ay + ah + 24;
      U.tile(64, ly, 772, 128, { r: 34 });
      MEDAL_ZA.forEach((n, i) => { const cx = 193 + i * 257; krag(medPic(i + 1), cx, ly + 47, 76); U.text(n, cx, ly + 105, 25, P.ink, { weight: 900, max: 236 }); if (i) { g.fillStyle = "#CFE6F7"; U.rr(cx - 130, ly + 24, 3, 80, 2); g.fill(); } });
      /* seria i zegar */
      const by = szer ? ly + 128 + luz : ly + 160, fy = szer ? by + 132 + luz : by + 170, dzisiaj = wyb.key === D.key, czas = M.state.dzien.medale[wyb.key];
      tabliczka(69, fy, 374, 104, ["#FFB35C", "#F2643D"], (x, y) => I.flame(x, y, 38, D.seria > 0, !D.seria), TX("Dni z rzędu:"), String(D.seria));
      tabliczka(457, fy, 374, 104, ["#5CC8FF", "#2C6BE0"], (x, y) => I.clock(x, y + 3, 32), TX(czas && czas.t ? "Twój czas:" : "Następny za:"), czas && czas.t ? U.czas(czas.t) : doPolnocy());
      kon(); end();
      closeBtn(szer ? 824 + PR / 2 : 824, y0 + 6, () => close(s));
      if (since(s) < 0.3) { cala(); return; }
      if (szer) kon = blokStart(0, 0, -PR / 2, 0, 1);
      /* jeden duży przycisk dla wybranego dnia */
      const graj = () => A.playChallenge(wyb.key), rk = rkJest() && dzisiaj, bx = rk ? 69 : 130, bw = rk ? 590 : 640;
      if (rk) {
        RK.odswiez();
        const n = RK.swieze ? RK.dane.miejsce : 0;
        button("dzRanking", 679, by, 152, 132, P.butter, "", { r: 44, fn: () => (RK.zgoda() === null ? open("rkZgoda", { lista: true }) : open("rkLista")) });
        I.trophy(755, by + (n ? 46 : 62), n ? 42 : 52); if (n) U.title(FX.miejsce(n), 755, by + 100, 38, { sw: 9, depth: 4, max: 124 });
      }
      if (wyb.medal) button("dzGraj", bx, by, bw, 132, wyb.medal === 3 ? P.sky : P.butter, TX(wyb.medal === 3 ? "POPRAW CZAS" : "POPRAW MEDAL"), { size: 54, fn: graj, r: 50 });
      else if (dzisiaj || wyb.otwarty) button("dzGraj", bx, by, bw, 132, P.mint, TX("GRAJ"), { size: 68, fn: graj, shine: 3, r: 50 });
      else button("dzOdrob", 130, by, 640, 132, P.lilac, FX.odrob(FX.dataDnia(wyb.key)), { size: 44, icon: (x, yy) => I.video(x, yy, 28), iconW: 78, r: 50, shine: 3, fn: () => ad(() => { if (M.dzienOtworz(wyb.key)) graj(); }) });
      kon(); cala();
    }

    /* ---------- RANKING DNIA (30.12.2026) ----------
       Dane daje ranking.js; bez źródła danych (tak jest w wersji ze sklepu, dopóki nie ma serwera) nic z tego się nie pokazuje. */
    const RK = window.Ranking ? window.Ranking(M, now) : null, rkJest = () => !!(RK && RK.jest);
    /* złota korona z garderoby: znak zwycięzcy poprzedniego dnia, stoi przed nickiem */
    function korona(x, y, w) {
      const im = env.szafaImg && env.szafaImg(), f = window.SZAFA && window.SZAFA.frames.czapka_korona;
      if (im && f) { const h = w * f[3] / f[2]; c().drawImage(im, f[0], f[1], f[2], f[3], x - w / 2, y - h / 2, w, h); }
    }
    /* znaczek zwycięzcy przy nicku: rysowana koronka z obrysem, bo ta z garderoby w małym rozmiarze się zlewa; r = pół szerokości */
    function koronaZnak(x, y, r) {
      const g = c(), h = r * 0.78;
      g.save(); g.translate(x, y); g.lineJoin = "round"; g.lineCap = "round";
      g.beginPath(); g.moveTo(-r * 0.8, h); g.lineTo(-r, -h * 0.55); g.lineTo(-r * 0.42, h * 0.08); g.lineTo(0, -h); g.lineTo(r * 0.42, h * 0.08); g.lineTo(r, -h * 0.55); g.lineTo(r * 0.8, h); g.closePath();
      g.strokeStyle = P.outline; g.lineWidth = r * 0.5; g.stroke();
      g.fillStyle = U.vgrad(-h, h, "#FFF1A0", "#FFB21C"); g.fill();
      g.fillStyle = "#FF5A6E"; g.beginPath(); g.arc(0, h * 0.42, r * 0.17, 0, 7); g.fill();
      g.restore();
    }
    const rkPkt = (o) => window.Ranking.punkty(o.m, o.t), rkKod = (o) => (o.ty ? M.konkurs.kod() : o.kod), rkKorona = (o) => (o.ty ? M.konkurs.korona() : !!o.korona);
    const rkNick = (o) => (o.ty || !window.Slowa ? M.nick() : window.Slowa.nick(o.nick[0], o.nick[1], window.I18N.lang));
    /* buzia marynarza w kółku; gotowy obrazek na każdy wygląd, bo na liście jest ich kilkanaście naraz */
    let BUZIE = new WeakMap(), buziaT = -1, buziaN = 0;
    function rkBuzia(look, x, y, r) {
      const g = c(), K = 2, d = 2 * r + 12;
      let m = BUZIE.get(look); if (!m) BUZIE.set(look, m = {});
      if (!m[r]) {
        /* najwyżej dwie nowe na klatkę: kilkanaście naraz przycinało pierwsze otwarcie listy */
        if (buziaT !== now()) { buziaT = now(); buziaN = 0; }
        const pusta = () => { g.fillStyle = P.outline; g.beginPath(); g.arc(x, y, r + 4, 0, 7); g.fill(); g.fillStyle = "#CDEBFF"; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
        if (++buziaN > 2) { pusta(); return; }
        const cv = document.createElement("canvas"), q = cv.getContext("2d"), o = d / 2;
        cv.width = cv.height = Math.ceil(d * K); q.scale(K, K); q.imageSmoothingQuality = "high";
        q.fillStyle = P.outline; q.beginPath(); q.arc(o, o, r + 4, 0, 7); q.fill();
        const gr = q.createLinearGradient(0, o - r, 0, o + r); gr.addColorStop(0, "#F2FBFF"); gr.addColorStop(1, "#9BD8FF");
        q.fillStyle = gr; q.beginPath(); q.arc(o, o, r, 0, 7); q.fill(); q.clip();
        if (!env.sailorLook || !env.sailorLook(look.color, look, o, o + r * 1.78, r * 4.5, { g: q })) {      // garderoba jeszcze się wczytuje
          pusta(); return;
        }
        m[r] = cv;
      }
      g.drawImage(m[r], x - d / 2, y - d / 2, d, d);
    }
    function rkZlote(x, y, w, h, r) {
      const g = c();
      g.fillStyle = P.butter[2]; U.rr(x, y + 6, w, h, r); g.fill();
      g.fillStyle = U.vgrad(y, y + h, "#FFF3A6", "#FFC93A"); U.rr(x, y, w, h, r); g.fill();
    }
    function rkWiersz(o, y, h) {
      const g = c(), ja = !!o.ty, x = ja ? 58 : 72, w = 900 - 2 * x, cy = y + h / 2;
      if (ja) {
        g.fillStyle = P.outline; U.rr(x - 5, y - 5, w + 10, h + 16, 33); g.fill(); rkZlote(x, y, w, h, 28);
        g.strokeStyle = "rgba(255,255,255,0.75)"; g.lineWidth = 3; U.rr(x + 6, y + 6, w - 12, h - 12, 22); g.stroke();
      } else U.tile(x, y, w, h, { r: 26 });
      U.text(o.czeka ? "…" : FX.miejsce(o.n), 118, cy + 2, ja ? 38 : 33, ja ? P.ink : P.sky[2], { weight: 900, max: 78 });
      rkBuzia(o.look, 200, cy, ja ? 36 : 31);
      const kod = rkKod(o), kr = rkKorona(o) ? 42 : 0;
      if (kr) koronaZnak(267, cy - (kod ? 14 : 0), 14);
      U.text(rkNick(o), 250 + kr, cy - (kod ? 12 : -2), ja ? 33 : 29, P.ink, { align: "left", weight: 900, max: (o.odz ? 288 : 360) - kr });
      if (kod) U.text("#" + kod, 250, cy + 21, ja ? 23 : 21, ja ? "#9A5B00" : P.sky[2], { align: "left", weight: 900, max: 200 });
      if (o.odz) krag(odzPic(o.odz - 1), ja ? 580 : 586, cy, ja ? 74 : 64);
      krag(medPic(o.m), 662, cy, ja ? 74 : 64);
      U.text(String(rkPkt(o)), 810, cy - 11, ja ? 38 : 34, P.ink, { align: "right", weight: 900, max: 108 });
      U.text(U.czas(o.t), 810, cy + 21, ja ? 24 : 22, ja ? "#9A5B00" : P.sky[2], { align: "right", weight: 900, max: 108 });
    }
    /* podium: trzej najlepsi w swoich strojach; wolne miejsca zostają puste */
    const RK_POD = 460, RK_PAS = 116, RK_BLOKI = [[450, 158, ["#FFE98A", "#FFB81F"]], [207, 112, ["#FFFFFF", "#A9BBD6"]], [693, 82, ["#FFD0A0", "#CF7A3E"]]];
    function rkTlo(y, h) {
      const g = c();
      g.fillStyle = P.outline; U.rr(64, y - 6, 772, h + 12, 44); g.fill();
      g.save(); U.rr(70, y, 760, h, 38); g.clip();
      g.fillStyle = U.vgrad(y, y + h, "#6AD0FF", "#2C6BE0"); g.fillRect(70, y, 760, h);
      U.rays(450, y + 180, 520, "rgba(255,255,255,0.34)", 16, 0.25);
    }
    function rkPodium(L, y) {
      const g = c(), t = now(), dol = y + RK_POD - RK_PAS;
      rkTlo(y, RK_POD);
      RK_BLOKI.forEach(([x, bh, col], i) => {
        const w = 236, by = dol - bh;
        g.fillStyle = P.outline; U.rr(x - w / 2 - 5, by - 5, w + 10, bh + 60, 24); g.fill();
        g.fillStyle = U.vgrad(by, dol, col[0], col[1]); U.rr(x - w / 2, by, w, bh + 50, 20); g.fill();
        g.fillStyle = "rgba(255,255,255,0.55)"; U.rr(x - w / 2 + 14, by + 8, w - 28, 8, 4); g.fill();
        U.title(String(i + 1), x, by + bh / 2 + 6, Math.min(84, bh * 0.72), { sw: 14, depth: 6 });
      });
      RK_BLOKI.forEach(([x, bh], i) => {
        const o = L[i], stopy = dol - bh + 8; if (!o) return;
        g.fillStyle = "rgba(20,30,80,0.25)"; g.beginPath(); g.ellipse(x, stopy, 50, 10, 0, 0, 7); g.fill();
        drawLook(o.look, x, stopy - Math.abs(Math.sin(t * 2.6 + i * 1.1)) * (i ? 5 : 10), i ? 262 : 292, {});
      });
      g.fillStyle = "#1B2B74"; g.fillRect(70, dol, 760, RK_POD); g.fillStyle = "rgba(160,196,255,0.4)"; g.fillRect(70, dol, 760, 4);
      RK_BLOKI.forEach(([x], i) => {
        const o = L[i];
        if (i) { g.fillStyle = "rgba(160,196,255,0.3)"; g.fillRect(i === 1 ? 327 : 571, dol + 16, 3, 84); }
        if (!o) { U.text(TX("wolne miejsce"), x, dol + 58, 26, "#8FA5E8", { weight: 900, max: 226 }); return; }
        const cz = String(rkPkt(o)), cw = U.measure(cz, 32), kod = rkKod(o), kr = rkKorona(o), nw = Math.min(U.measure(rkNick(o), 26), kr ? 186 : 230);
        if (kr) koronaZnak(x - nw / 2 - 3, dol + 26, 12);
        U.text(rkNick(o), x + (kr ? 20 : 0), dol + 28, 26, o.ty ? "#FFE85E" : "#FFFFFF", { weight: 900, max: kr ? 186 : 230 });
        if (kod) U.text("#" + kod, x, dol + 55, 20, "#A9CBFF", { weight: 900 });
        krag(medPic(o.m), x - cw / 2 - 8, dol + 88, 42); U.title(cz, x + 20, dol + 87, 34, { sw: 8, depth: 3, max: 130 });
      });
      g.restore();
      if (L.length) U.sparkles(450, y + 90, 130, 70, 6, "#FFFFFF");
      else U.title(TX("Podium czeka!"), 450, y + 90, 54, { max: 680 });
    }
    function rkTabliczka(x, y, w, col, ikona, napis) {
      const g = c(), h = 66, tw = Math.min(U.titleW(napis, 36), w - 110);
      g.fillStyle = P.outline; U.rr(x - 5, y - 5, w + 10, h + 11, 30); g.fill();
      g.fillStyle = U.vgrad(y, y + h, col[0], col[1]); U.rr(x, y, w, h, 25); g.fill();
      ikona(x + w / 2 - tw / 2 - 12, y + h / 2); U.title(napis, x + w / 2 + 28, y + h / 2 - 1, 36, { sw: 9, depth: 4, max: w - 110 });
    }
    const RK_IKONA = { color: "zielony", oczy: "kropki", policzki: "rumience", czapka: "zydwestka", stroj: "sztormiak", zwierzak: "brak" };
    SCREENS.rkLista = (s) => { backdrop(clamp(since(s) / 0.22, 0, 1)); belowSafe(() => rkLista(s), true); };
    function rkLista(s) {
      const g = c(), t = now(), D = M.dzien();
      RK.odswiez();
      const w = RK.dane, moj = w && !RK.swieze ? RK.ja() : null;
      /* nowy wynik jeszcze nie wrócił ze źródła: własny wiersz ma już nowe punkty, a miejsce czeka; wynik cofnięty znika od razu */
      const L = !w ? [] : RK.swieze ? w.rzedy : w.rzedy.filter((o) => !o.ty || moj).map((o) => (o.ty ? Object.assign({}, o, { m: moj.m, t: moj.t, czeka: true }) : o)), reszta = L.filter((o) => o.n > 3), R = 80, przerwa = 34;
      const zg = RK.zgoda(), info = !w ? 0 : zg === false ? 2 : !D.medal ? 1 : zg ? 0 : 2;       // 1: dziś jeszcze bez wyniku, 2: wynik schowany
      const luka = (i) => reszta[i].n - (i ? reszta[i - 1].n : 3) > 1;
      const hR = reszta.reduce((a, o, i) => a + (o.ty ? 127 : R + 9) + (luka(i) ? przerwa : 0), 0) + (info ? 118 : 0);
      const h = 186 + RK_POD + (hR ? 24 + hR : 14) + 160, y0 = Math.round((H - h) / 2) + 34;
      const end = wjazd(s, y0 + h / 2);
      U.panel(36, y0, 828, h, { r: 54, frame: P.butter }); U.ribbon(450, y0 - 62, 560, TX("RANKING DNIA"), P.butter, 58);
      const py = y0 + 70;
      rkTabliczka(70, py, 372, ["#B58CFF", "#7C46E8"], (x, y) => I.calendar(x, y, 25), FX.dataDnia(D.key));
      if (w) rkTabliczka(458, py, 372, ["#5CC8FF", "#2C6BE0"], (x, y) => rkBuzia(RK_IKONA, x, y, 24), FX.graczy(w.ile));
      else rkTabliczka(458, py, 372, ["#5CC8FF", "#2C6BE0"], (x, y) => I.clock(x, y + 2, 22), doPolnocy());
      U.text(TX("Punkty za medal i za szybkość"), 450, py + 91, 26, P.ink2, { weight: 900, max: 740 });
      let y = py + 116;
      if (w) rkPodium(L.filter((o) => o.n <= 3), y);
      else {
        rkTlo(y, RK_POD); g.restore();
        if (RK.stan === "brak") {
          U.title(TX("Brak połączenia"), 450, y + 130, 58, { max: 680 });
          U.wrap(TX("Ranking wróci, gdy złapiesz internet."), 450, y + 204, 640, 32, "#FFFFFF", 42, { stroke: P.outline, sw: 8, weight: 900 });
        } else {
          g.save(); g.translate(450, y + 170); g.rotate(t * 1.6); I.wheel(0, 0, 70); g.restore();
          U.title(TX("Zbieram wyniki…"), 450, y + 330, 50, { max: 680 });
        }
      }
      y += RK_POD + 24;
      reszta.forEach((o, i) => {
        if (luka(i)) { g.fillStyle = "#8FB6DC"; [-1, 0, 1].forEach((k) => { g.beginPath(); g.arc(450 + k * 30, y + 11, 7, 0, 7); g.fill(); }); y += przerwa; }
        rkWiersz(o, y + (o.ty ? 8 : 0), o.ty ? 100 : R); y += o.ty ? 127 : R + 9;
      });
      const iy = y + 6;
      if (info) {
        g.fillStyle = P.outline; U.rr(59, iy - 5, 782, 112, 33); g.fill(); rkZlote(64, iy, 772, 96, 28);
        rkBuzia(rkMoja(), 124, iy + 48, 34);
        U.text(TX(info === 1 ? "Wygraj dziś, a zobaczysz swoje miejsce" : "Twój wynik jest schowany"), 176, iy + 50, 32, P.ink, { align: "left", weight: 900, max: info === 1 ? 640 : 410 });
      }
      end();
      closeBtn(824, y0 + 6, () => close(s));
      if (since(s) < 0.3) return;
      if (w) roundButton("rkZasady", 122, py + 116 + 54, 38, P.butter, (x, yy) => I.gift(x, yy, 25), () => open("rkZasady"));
      if (info === 2) button("rkPokaz", 606, iy + 8, 214, 74, P.mint, TX("POKAŻ"), { size: 34, r: 30, fn: () => open("rkZgoda") });
      if (!w && RK.stan === "brak") button("rkZnowu", 200, py + 116 + 300, 500, 104, P.butter, TX("SPRÓBUJ ZNOWU"), { size: 40, r: 44, fn: () => RK.odNowa() });
      button("rkGraj", 130, y0 + h - 146, 640, 114, P.mint, TX(!D.medal ? "GRAJ" : D.medal === 3 ? "POPRAW CZAS" : "POPRAW MEDAL"), { size: 52, r: 48, shine: D.medal ? 0 : 3, fn: () => A.playChallenge(D.key) });
    }
    /* wygląd gracza jako stały obiekt (klucz gotowej buzi), nowy dopiero po zmianie stroju */
    let rkMojaK = "", rkMojaO = null;
    function rkMoja() { const o = wLook({}), k = Object.values(o).join("|"); if (k !== rkMojaK) { rkMojaK = k; rkMojaO = o; } return rkMojaO; }
    /* kafel w oknie wygranej: "seria" (bez rankingu), "pytaj" (gracz jeszcze nie odpowiedział), "licz", "miejsce" */
    function rkStanWygranej(key) {
      if (!rkJest() || key !== M.dzien().key || RK.zgoda() === false) return "seria";
      if (RK.zgoda() === null) return "pytaj";
      RK.odswiez();
      return RK.swieze && RK.dane.miejsce ? "miejsce" : RK.blad ? "seria" : "licz";
    }
    function rkKafel(y, co) {
      const g = c();
      U.tile(90, y, 720, 190, { r: 34, tone: P.lilac });
      if (co !== "miejsce") {
        I.trophy(190, y + 96, 62);
        if (co === "licz") U.text(TX("Zbieram wyniki…"), 290, y + 97, 38, P.ink, { align: "left", weight: 900, max: 490 });
        else U.text(TX("Które masz dziś miejsce?"), 290, y + 50, 34, P.ink, { align: "left", weight: 900, max: 490 });
        return;
      }
      const w = RK.dane, i = w.rzedy.findIndex((o) => o.ty), ja = w.rzedy[i], L = i > 0 ? [w.rzedy[i - 1], ja] : w.rzedy[1] ? [ja, w.rzedy[1]] : [ja];
      U.title(FX.miejsce(ja.n), 196, y + 78, 92, { max: 176 }); U.text(FX.zIluDzis(w.ile), 196, y + 150, 28, P.lilac[2], { weight: 900, max: 180 });
      L.forEach((o, k) => {
        const hh = 74, x = 308, ww = 484, yy = L.length === 1 ? y + 56 : y + 16 + k * 82;
        if (o.ty) rkZlote(x, yy, ww, hh, 24); else { g.fillStyle = "rgba(255,255,255,0.85)"; U.rr(x, yy, ww, hh, 24); g.fill(); }
        rkBuzia(o.look, x + 44, yy + hh / 2, 27); U.text(rkNick(o), x + 84, yy + hh / 2 + 2, 28, P.ink, { align: "left", weight: 900, max: 222 });
        krag(medPic(o.m), x + 344, yy + hh / 2, 54);
        U.text(String(rkPkt(o)), x + ww - 18, yy + hh / 2 + 2, 33, P.ink, { align: "right", weight: 900, max: 88 });
      });
    }
    /* nagroda jako ikony z liczbą, wyśrodkowana w (x, y); k = skala */
    function rkNagrodaIkony(n, x, y, k) {
      const poz = [];
      if (n.pearls) poz.push([(ix) => I.pearl(ix, y, 24 * k), "+" + n.pearls]);
      if (n.coins) poz.push([(ix) => I.coin(ix, y, 24 * k), "+" + n.coins]);
      if (n.korona) poz.push([(ix) => korona(ix, y, 62 * k), ""]);
      const sz = poz.map(([, t]) => 56 * k + (t ? U.measure(t, 38 * k) + 8 * k : 0)), od = 18 * k;
      let ix = x - (sz.reduce((a, b) => a + b, 0) + od * (poz.length - 1)) / 2;
      poz.forEach(([rys, t], i) => { rys(ix + 28 * k); if (t) U.text(t, ix + 60 * k, y + 2, 38 * k, P.ink, { align: "left", weight: 900 }); ix += sz[i] + od; });
    }
    /* zasady: skąd punkty i co można wygrać */
    SCREENS.rkZasady = (s) => {
      const N = M.NAGRODY_RANKINGU, y = 350, h = 1250, end = popup(s, y, h, TX("PUNKTY I NAGRODY"), P.butter, { rw: 600, size: 50, coins: false }), g = c();
      MEDAL_ZA.forEach((n, i) => {
        const x = 90 + i * 244, ty = y + 80;
        U.tile(x, ty, 232, 230, { r: 34, tone: P.sky }); krag(medPic(i + 1), x + 116, ty + 68, 104);
        U.title(String((i + 1) * 1000), x + 116, ty + 148, 46, { max: 206 }); U.text(n, x + 116, ty + 196, 26, P.ink, { weight: 900, max: 206 });
      });
      tabliczka(94, y + 334, 712, 104, ["#5CC8FF", "#2C6BE0"], (x, yy) => I.clock(x, yy + 3, 32), TX("Im szybciej, tym więcej:"), FX.doPunktow(999));
      const kol = [["#FFE98A", "#FFB81F"], ["#FFFFFF", "#A9BBD6"], ["#FFD0A0", "#CF7A3E"]];
      [0, 1, 2].forEach((i) => {
        const x = 90 + i * 244, ty = y + 478, wy = 236;
        g.fillStyle = P.outline; U.rr(x - 1, ty - 5, 234, wy + 12, 36); g.fill(); g.fillStyle = U.vgrad(ty, ty + wy, kol[i][0], kol[i][1]); U.rr(x + 4, ty, 224, wy, 31); g.fill();
        U.title(FX.miejsce(i + 1), x + 116, ty + 70, 76, { max: 190 });
        g.fillStyle = "rgba(255,255,255,0.86)"; U.rr(x + 18, ty + 140, 196, 74, 24); g.fill();
        rkNagrodaIkony(M.konkurs.nagroda(i + 1, 1000), x + 116, ty + 177, i ? 0.95 : 0.74);
      });
      [[TX("Miejsca od 4 do 10"), M.konkurs.nagroda(4, 1000)], [FX.najlepszeProc(N.procent), M.konkurs.nagroda(11, 1000)]].forEach(([t, n], i) => {
        const ty = y + 746 + i * 104;
        U.tile(90, ty, 720, 88, { r: 30 }); U.text(t, 128, ty + 46, 32, P.ink, { align: "left", weight: 900, max: 460 }); rkNagrodaIkony(n, 716, ty + 45, 0.95);
      });
      U.wrap(FX.nagrodyKiedy(N.odGraczy), 450, y + 988, 660, 28, P.ink2, 38, { weight: 900 });
      end();
      closeBtn(806, y - 4, () => close(s));
      if (since(s) > 0.3) button("rkOk", 200, y + h - 176, 500, 116, P.mint, "OK", { size: 52, r: 46, fn: () => close(s) });
    };
    /* nagroda za miejsce w zamkniętym dniu: marynarz gracza na podium, pod nim to, co wygrał */
    function rkOdbior(s) {
      if (top() !== s || since(s) < 0.8) return;
      if (rkJest()) RK.rozlicz();
      const o = M.konkurs.doOdbioru(); if (o) open("rkNagroda", o);
    }
    SCREENS.rkNagroda = (s) => {
      const o = s.data, g = c(), t = since(s), y = 400, h = 1130, end = popup(s, y, h, TX("RANKING DNIA"), P.butter, { rw: 560, size: 56 });
      const kol = [["#FFE98A", "#FFB81F"], ["#FFFFFF", "#A9BBD6"], ["#FFD0A0", "#CF7A3E"]][o.miejsce - 1] || ["#8FDDFF", "#2D8BE0"], py = y + 74, ph = 500;
      rkTlo(py, ph);
      const by = py + 320;
      g.fillStyle = P.outline; U.rr(265, by - 6, 370, 300, 34); g.fill(); g.fillStyle = U.vgrad(by, by + 190, kol[0], kol[1]); U.rr(271, by, 358, 300, 29); g.fill();
      g.fillStyle = "rgba(255,255,255,0.55)"; U.rr(289, by + 10, 322, 9, 4); g.fill();
      U.title(FX.miejsce(o.miejsce), 450, by + 98, 112, { max: 320, sw: 16, depth: 8 });
      g.fillStyle = "rgba(20,30,80,0.25)"; g.beginPath(); g.ellipse(450, by + 8, 74, 13, 0, 0, 7); g.fill();
      drawLook(rkMoja(), 450, by + 8 - Math.abs(Math.sin(now() * 3.4)) * 16, 440, {});
      g.restore();
      if (o.miejsce <= 3) U.sparkles(450, py + 170, 260, 130, 10, "#FFFFFF");
      U.title(FX.miejsceZ(o.miejsce, o.ile), 450, y + 640, 50, { max: 680 });
      U.text(FX.dataDnia(o.key), 450, y + 702, 32, P.ink2, { weight: 900 });
      U.tile(190, y + 742, 520, 124, { r: 38, tone: P.butter });
      const pk = clamp((t - 0.35) / 0.4, 0, 1);
      if (pk > 0) { g.save(); g.translate(450, y + 804); g.scale(back(pk), back(pk)); g.translate(-450, -(y + 804)); rkNagrodaIkony(o, 450, y + 804, 1.35); g.restore(); }
      if (o.korona) U.text(TX("Korona przy nicku przez cały dzień"), 450, y + 902, 27, P.ink2, { weight: 900, max: 680 });
      end();
      if (!s.data.dzwiek) { s.data.dzwiek = true; env.sfx.reward(); }
      if (t < 0.7) return;
      button("rkOdbierz", 150, y + h - 178, 600, 124, P.mint, TX("ODBIERZ"), { size: 56, r: 50, shine: 3, fn: () => { const n = M.konkurs.odbierz(); close(s); if (n && n.coins) fly(450, y + 804, n.coins); env.sfx.pop(); } });
    };

    /* pierwsze wejście: gracz sam decyduje, czy inni zobaczą jego wynik; zmiana w Opcjach */
    SCREENS.rkZgoda = (s) => {
      const g = c(), y = 400, h = 1136, end = popup(s, y, h, TX("RANKING DNIA"), P.butter, { rw: 540, size: 54, coins: false });
      g.save(); g.beginPath(); U.rr(80, y + 60, 740, 330, 40); g.clip(); U.rays(450, y + 230, 330, "rgba(255,214,90,0.6)", 14, 0.4); g.restore();
      const kto = [{ color: "fioletowy", oczy: "radosne", policzki: "rumience", czapka: "slomkowy", stroj: "hawajska", zwierzak: "krab" }, rkMoja(), RK_IKONA];
      kto.forEach((o, i) => { const x = 450 + (i - 1) * 210, st = y + 372; g.fillStyle = "rgba(44,53,102,0.16)"; g.beginPath(); g.ellipse(x, st, 58, 11, 0, 0, 7); g.fill(); drawLook(o, x, st - Math.abs(Math.sin(now() * 2.5 + i)) * 6, i === 1 ? 400 : 310, {}); });
      U.title(TX("Pokazać Twój wynik?"), 450, y + 452, 54, { max: 700 });
      U.wrap(TX("Inni gracze zobaczą Twój nick, marynarza, odznakę, medal i czas."), 450, y + 520, 640, 31, P.ink, 40);
      drawPlate(150, y + 612, 600);
      end();
      const wybor = (v) => () => { RK.zgoda(v); close(s); if (s.data.lista) open("rkLista"); };
      button("rkTak", 130, y + 806, 640, 116, P.mint, TX("TAK, POKAŻ"), { size: 50, r: 46, shine: 3, fn: wybor(true) });
      button("rkNie", 130, y + 946, 640, 104, P.sky, TX("NIE, DZIĘKI"), { size: 44, r: 44, fn: wybor(false) });
      U.text(TX("Zmienisz to w Opcjach, kiedy chcesz"), 450, y + 1090, 26, P.ink2, { weight: 800, max: 640 });
    };

    /* wygrana: medal spada, odhaczają się warunki, seria albo miejsce w rankingu, droga do odznaki, nagroda */
    SCREENS.dzienWin = (s) => {
      const g = c(), d = s.data, t = since(s), zloto = d.najlepszy.m === 3, h = 1262 - (zloto ? 156 : 0), y = zloto ? 620 : 560, md = zloto ? 380 : 320, my = y - (zloto ? 160 : 130);      // medal zaczyna się pod powiadomieniami
      backdrop(clamp(t / 0.3, 0, 1));
      coinsPill();
      if (t < 0) return;
      U.rays(450, y - 60, 640, "rgba(255,236,150,0.55)", 16, 0.3);
      const end = wjazd(s, y + h / 2), pop = (od, dl) => clamp((t - od) / (dl || 0.35), 0, 1);
      U.panel(50, y, 800, h, { r: 54, frame: P.butter });
      const mk = pop(0.25, 0.45);
      if (mk > 0) {
        if (!d.brzek) { d.brzek = true; env.sfx.reward(); }
        g.save(); g.translate(450, my); const sk = back(mk) * (1 + (1 - mk) * 0.9); g.scale(sk, sk); g.rotate((1 - mk) * -0.5 + Math.sin(t * 1.7) * 0.03); krag(medPic(d.medal), 0, 0, md); g.restore();
        if (mk >= 1) U.sparkles(450, my, 250, 200, 9, "#FFFFFF");
      }
      U.ribbon(450, y + 24, 640, TX(["BRĄZOWY MEDAL!", "SREBRNY MEDAL!", "ZŁOTY MEDAL!"][d.medal - 1]), P.butter, 56);
      { const lin = FX.dataDnia(d.key) + "  •  " + U.czas(d.czas) + (rkJest() ? "  •  " + FX.pkt(window.Ranking.punkty(d.medal, d.czas)) : ""), rt = TX("rekord!"), rw = d.rekordCzasu ? U.measure(rt, 24) + 34 : 0;
        const lw = Math.min(700 - (rw ? rw + 14 : 0), U.measure(lin, 32)), lx = 450 - (rw ? (rw + 14) / 2 : 0);          // data, czas i plakietka rekordu wyśrodkowane razem
        U.text(lin, lx, y + 176, 32, P.ink2, { weight: 900, max: lw });
        if (rw) { const rx = lx + lw / 2 + 14; U.pill(rx, y + 156, rw, 40, P.mint[1], true); U.text(rt, rx + rw / 2, y + 177, 24, "#FFFFFF", { stroke: P.mint[2], sw: 5, drop: false }); } }
      MEDAL_ZA.forEach((n, i) => {
        const x = 90 + i * 244, ty = y + 214, ma = d.medal > i, k = pop(0.6 + i * 0.16);
        U.tile(x, ty, 232, 190, { r: 34, tone: ma ? P.butter : null }); krag(medPic(i + 1), x + 116, ty + 74, 112, !ma);
        if (ma && k > 0) { const q = back(k); g.save(); g.translate(x + 164, ty + 112); g.scale(q, q); I.badgeCheck(0, 0, 21); g.restore(); }
        U.text(n, x + 116, ty + 158, 27, ma ? P.ink : P.ink3, { max: 206 });
      });
      /* ostatnie siedem dni do tego dnia włącznie */
      const sy = y + 432, [ry, rm, rd] = d.key.split("-").map(Number);
      const rk = rkStanWygranej(d.key);
      if (rk !== "seria") rkKafel(sy, rk);
      else {
        U.tile(90, sy, 720, 190, { r: 34, tone: P.peach });
        I.flame(142, sy + 46, 30, true); U.text(FX.daysInRow(d.seria) + (d.seria > 1 ? "!" : ""), 184, sy + 47, 34, P.ink, { align: "left", max: 380 }); U.text(FX.rekordSerii(d.rekord), 780, sy + 47, 26, P.ink2, { align: "right", weight: 800, max: 210 });
        for (let i = 0; i < 7; i++) {
          const x = 152 + i * 99, k = M.dayKey(new Date(ry, rm - 1, rd - 6 + i)), m = M.state.dzien.medale[k];
          if (i === 6) U.rays(x, sy + 124, 58, "rgba(255,190,40,0.9)", 10, 0.6);
          if (m) krag(medPic(m.m), x, sy + 124, i === 6 ? 92 : 74); else { g.fillStyle = "rgba(140,80,60,0.16)"; g.beginPath(); g.arc(x, sy + 124, 32, 0, 7); g.fill(); }
        }
      }
      /* droga do odznaki */
      const oy = y + 650, mi = Number(d.mies.slice(5)) - 1, pk = easeOut(pop(1.0, 0.6)), od = d.pierwsza ? d.ile - 1 : d.ile;
      U.tile(90, oy, 720, 156, { r: 34, tone: P.sky }); krag(odzPic(mi), 172, oy + 78, 128);
      wiersz(FX.odznakaMies(mi), 256, FX.zIlu(Math.min(d.ile, d.cel), d.cel), 780, oy + 46, 32, P.ink, 32, P.sky[2], { l: { max: 390 }, r: { max: 140 } });
      U.bar(256, oy + 86, 524, 36, Math.min(1, (od + (d.ile - od) * pk) / d.cel), P.butter);
      /* nagroda raz na dzień; przy poprawianiu najlepszy wynik */
      const ny = y + 872;
      if (d.pierwsza) { I.coin(286, ny, 31); U.text("+" + d.coins, 330, ny + 2, 46, P.coin[2], { align: "left" }); I.star(502, ny, 31, P.butter[1], P.butter[2]); U.text(FX.xp(d.xp), 546, ny + 2, 46, P.mint[2], { align: "left", max: 230 }); }
      else { const nt = FX.najlepszyCzas(U.czas(d.najlepszy.t)), nw = Math.min(560, U.measure(nt, 34)); krag(medPic(d.najlepszy.m), 450 - nw / 2 - 20, ny, 72); U.text(nt, 474, ny + 2, 34, P.ink, { max: 560 }); }
      end();
      /* nagrody miesiąca (5, 10, 15 medali) już są na koncie: informacja i lecące monety */
      if (!d.tost && t > 1.6) { d.tost = true; d.nagrody.forEach((n) => toast(FX.medaliMies(n.at), [n.coins ? FX.coins(n.coins) : "", n.item ? M.ITEMS[n.item].name + " ×" + n.n : ""].filter(Boolean).join("  •  "), "gift")); }
      if (t < 0.9) return;
      const dalej = () => { if (d.odznaka && !d.pokazana) { d.pokazana = true; open("dzienOdznaka", { mies: d.odznaka }); } else A.home(); };
      if (rk === "pytaj") button("rkSprawdz", 290, sy + 82, 490, 76, P.butter, TX("SPRAWDŹ"), { size: 36, r: 32, fn: () => open("rkZgoda") });
      else if (rk === "miejsce") hit("rkZobacz", 90, sy, 720, 190, () => open("rkLista"));
      if (!zloto) button("dzPopraw", 104, y + 936, 692, 122, P.butter, TX("POPRAW MEDAL"), { size: 48, r: 48, fn: () => A.playChallenge(d.key) });
      button("dzDalej", 104, y + h - 170, 692, 122, P.mint, TX("DALEJ"), { size: 56, r: 48, shine: 3, fn: dalej });
    };

    /* dwudziesty medal: odznaka miesiąca */
    SCREENS.dzienOdznaka = (s) => {
      const g = c(), t = since(s), mi = Number(s.data.mies.slice(5)) - 1, k = clamp((t - 0.15) / 0.5, 0, 1);
      backdrop(clamp(t / 0.25, 0, 1));
      U.rays(450, 700, 620, "rgba(255,236,150,0.6)", 16, 0.3);
      if (k > 0) { g.save(); g.translate(450, 690 + Math.sin(t * 1.9) * 8); const q = back(k); g.scale(q, q); g.rotate(Math.sin(t * 1.3) * 0.04); krag(odzPic(mi), 0, 0, 500); g.restore(); U.sparkles(450, 690, 300, 280, 14, "#FFFFFF"); }
      U.ribbon(450, 1010, 600, TX("NOWA ODZNAKA!"), P.butter, 56);
      U.title(FX.odznakaMies(mi), 450, 1196, 62, { max: 800 });
      U.text(TX("Nosisz ją przy nicku"), 450, 1272, 34, "#FFFFFF", { stroke: P.outline, sw: 9, max: 760 });
      { const pk = clamp((t - 0.6) / 0.4, 0, 1); if (pk > 0) { g.save(); g.translate(450, 1420); g.scale(back(pk), back(pk)); g.translate(-450, -1420); drawPlate(130, 1342, 640, { odznaka: s.data.mies }); g.restore(); } }
      if (t < 0.9) return;
      button("dzSuper", 150, 1586, 600, 132, P.mint, TX("SUPER!"), { size: 58, r: 50, shine: 3, fn: () => A.home() });
    };

    /* kolekcja: dwanaście odznak roku, stuknięcie zdobytej zakłada ją albo zdejmuje */
    SCREENS.odznakiMies = (s) => { backdrop(clamp(since(s) / 0.22, 0, 1)); if (pc()) pcPowieksz(218, 1024, 1640, 1.6); belowSafe(() => odznakiBody(s), true); };
    function odznakiBody(s) {
      const g = c(), D = M.dzien(), rok = s.data.rok || D.rok, L = M.dzienOdznaki(rok), lata = M.dzienLata(), li = lata.indexOf(rok), y0 = 218, kl = pc() ? 6 : 3, wrs = 12 / kl, h = 488 + wrs * 268, pol = kl === 6 ? 820 : 414;      // komputer: 6 odznak w rzędzie
      const end = wjazd(s, y0 + h / 2);
      U.panel(450 - pol, y0, pol * 2, h, { r: 54, frame: P.sky }); U.ribbon(450, y0 - 62, 540, FX.odznakiRok(rok), P.sky, 54);
      U.text(FX.jednaNaMiesiac(D.cel), 450, y0 + 104, 32, P.ink, { max: lata.length > 1 ? 520 : 700 });
      L.forEach((o) => {
        const x = 450 - (kl * 262 - 14) / 2 + (o.i % kl) * 262, y = y0 + 144 + Math.floor(o.i / kl) * 268, cx = x + 124, teraz = o.stan === 2, jasna = o.ma || teraz;
        U.tile(x, y, 248, 252, { r: 36, tone: teraz ? P.butter : o.ma ? P.sky : null, fill: jasna ? null : "#DCEBF7", glow: o.nosi ? "#FFE45C" : null });
        if (teraz) U.rays(cx, y + 98, 104, "rgba(255,190,40,0.8)", 12, 0.5);
        krag(odzPic(o.i), cx, y + 98, 164, !jasna);
        if (o.stan === 3) I.lock(cx, y + 98, 30);
        if (o.ma) I.badgeCheck(cx + 62, y + 152, 22);
        U.text(MIES[o.i], cx, y + (teraz ? 196 : 212), 29, jasna ? P.ink : P.ink3, { max: 226 });
        if (teraz) { U.bar(x + 24, y + 216, 200, 20, Math.min(1, D.ile / D.cel), P.mint); U.text(D.ile + "/" + D.cel, cx, y + 227, 18, P.ink, { weight: 900 }); }
        hit("odz" + o.i, x, y, 248, 252, () => {
          if (o.ma) { M.dzienNosi(o.nosi ? null : o.mies); s.data.zm = now(); env.sfx.pop(); }
          else toast(MIES[o.i], o.stan === 0 ? TX("Ta odznaka już przepadła") : FX.zbierzMedale(D.cel), "lock");
        });
      });
      /* odznaki z poprzednich lat zostają: strzałki przełączają rok */
      const rokNa = (i) => { s.data.rok = lata[i]; env.sfx.pop(); };
      if (li > 0) roundButton("rokWstecz", 112, y0 + 96, 28, P.sky, (x, y) => { g.save(); g.translate(x, y); g.scale(-1, 1); I.play(0, 0, 19, "#FFFFFF"); g.restore(); }, () => rokNa(li - 1));
      if (li >= 0 && li < lata.length - 1) roundButton("rokDalej", 788, y0 + 96, 28, P.sky, (x, y) => I.play(x, y, 19, "#FFFFFF"), () => rokNa(li + 1));
      /* przy nicku */
      const py = y0 + 180 + wrs * 268, nosi = M.dzienNosi(), q = now() - (s.data.zm === undefined ? -9 : s.data.zm), sk = q < 0.4 ? 1 + Math.sin(q / 0.4 * Math.PI) * 0.03 : 1;
      U.text(nosi ? TX("Tę nosisz przy nicku") : TX("Zdobytą odznakę nosisz przy nicku"), 450, py, 32, P.ink, { max: 720 });
      g.save(); g.translate(450, py + 144); g.scale(sk, sk); g.translate(-450, -(py + 144)); drawPlate(90, py + 56, 720, {}); g.restore();
      end();
      closeBtn(450 + pol - 40, y0 + 6, () => close(s));
    }

    /* ---------- REJS: porty po 20 poziomów, finał na kole, skrzynia portu (20.12) ---------- */
    const ROMAN = ["", " II", " III", " IV", " V", " VI", " VII", " VIII", " IX", " X"];
    const portName = (p) => TX(p.name) + (p.lap < ROMAN.length ? ROMAN[p.lap] : " " + (p.lap + 1));
    /* mapa rejsu (22.12): statek płynie między wyspami (mapa_rejsu.js), na dole karta portu */
    const MAPA = window.MapaRejsu({
      ctx: c, now, U, P, I, W, H, view, pic, hit,
      dek: (n) => A.dek(n), isHard: (n) => A.isHard(n), big: (i) => M.portBig(i), name: (i) => portName(A.port(i * 20 + 1)),
      sailor: (col, x, y, h) => env.sailorIcon(col, 0, x, y, h, env.season === "swieta"),
      horn: () => { if (env.sfx.horn) env.sfx.horn(); }, pop: () => env.sfx.pop(),
    });
    SCREENS.rejs = (s) => {
      const g = c(), n = s.data.won ? s.data.won.to + 1 : A.levelNow(), cur = A.port(n), vw = view();   // po zdobyciu portu gra stoi jeszcze na wygranym finale
      if (!cur) { close(s); return; }
      dimScreen = Math.max(dimScreen, 1); dimNow = Math.max(dimNow, 1);          // pełny ekran: plansza i port pod spodem stoją
      const done = n - cur.from, v = cur.i + done / 20, st_ = (i) => (i < cur.i ? "done" : i === cur.i ? "now" : i === cur.i + 1 ? "next" : "far");
      if (s.data.last === undefined) { const l = M.setting("mapaV"); s.data.last = typeof l === "number" ? l : v; if (l !== v) M.setting("mapaV", v); }
      const m = MAPA.draw(s, { v, last: s.data.last, maxPort: Math.max(49, cur.i + 2), stateOf: st_, color: M.state.avatar,
        arrived: (u) => { if (Number.isInteger(u)) env.sfx.reward(); } });
      /* góra: powrót i tytuł */
      const top = safeTop();
      if (pc()) naglowek("cBack", TX("REJS"), 420, s); else {
      roundButton("cBack", 96, 84 + top, 44, P.sky, (x, y) => { g.save(); g.translate(x, y); g.scale(-1, 1); I.play(0, 0, 30, "#FFFFFF"); g.restore(); }, () => close(s));
      U.title(TX("REJS"), 170, 86 + top, 62, { align: "left", max: 420 }); }
      if (m.away) roundButton("mapBoat", 804, m.cardY - 78, 50, P.butter, (x, y) => I.anchor(x, y, 38, "#FFFFFF"), () => MAPA.back());
      /* dół: karta portu, do którego płyniemy, albo tego, w który gracz stuknął */
      const base = s.data.won && cur.i > 0 ? cur.i - 1 : cur.i, i = m.sel === null || m.sel === undefined ? base : m.sel,   // po zdobyciu portu karta mówi o nim
         p = A.port(i * 20 + 1), st = st_(i), y = m.cardY, tone = st === "done" ? P.mint : st === "now" ? P.butter : P.sky;
      const x0 = pc() ? -20 : Math.min(-20, vw.x0 - 20), x1 = pc() ? W + 20 : Math.max(W + 20, vw.x1 + 20);
      if (pc()) U.panel(x0, y, x1 - x0, 376, { r: 56, frame: P.sky });
      else {
        g.fillStyle = P.outline; U.rr(x0, y - 8, x1 - x0, 500, 56); g.fill();
        g.fillStyle = U.vgrad(y, y + 380, "#F4FBFF", "#CFEBFF"); U.rr(x0, y, x1 - x0, 500, 50); g.fill();
      }
      const big = M.portBig(i) && st !== "done";
      const wyz = window.UI.minPx ? 12 : 0;                      // małe okno: większe napisy, więc numer portu wyżej, a nazwa ciut niżej
      U.text(FX.portNo(i + 1) + (big ? "  •  " + TX("WIELKA SKRZYNIA") : ""), 56, y + 50 - wyz, 26, big ? P.lilac[2] : tone[2], { align: "left", weight: 900 });
      U.title(portName(p), 54, y + 100 + wyz / 3, 50, { align: "left", max: 560 });
      const right = st === "done" ? TX("Zdobyty") : st === "now" ? done + " / 20" : FX.lvlShort(p.from);
      U.text(right, 846, y + 50 - wyz, 28, tone[2], { align: "right", weight: 900 });
      if (st === "now") {
        const bw = 640, k = clamp(done / 20, 0, 1);
        U.bar(56, y + 146, bw, 34, k, P.mint);
        if (big) U.glow(772, y + 146, 84, "rgba(255,226,120,0.95)");
        I.chest(772, y + (big ? 142 : 158) + Math.sin(now() * 3) * 3, big ? 48 : 42, false);
      } else {
        if (st === "done") keepsake(i, 786, y + 136, 46); else if (big) { U.glow(780, y + 146, 80, "rgba(255,226,120,0.95)"); I.chest(780, y + 144 + Math.sin(now() * 3) * 3, 48, false); }
        U.text(st === "done" ? FX.lvlShort(p.from) + "–" + p.to : TX(p.news), 56, y + 164, 27, P.ink2, { align: "left", weight: 800, max: 640 });
      }
      if (since(s) < 0.4) return;
      const fin = A.isFinale(n);
      if (s.data.won && i === base) button("mapBack", 130, y + 212, 640, 136, P.mint, TX("DALEJ"), { size: 56, fn: () => close(s), shine: 3, r: 52 });
      else if (i === cur.i) button("rejsPlay", 130, y + 212, 640, 136, fin ? P.lilac : A.isHard(n) ? P.peach : P.mint, TX("POZIOM") + " " + n, { size: 56, fn: () => { close(s); departHome(); }, shine: 3, r: 52 });
      else button("mapBack", 200, y + 218, 500, 122, P.sky, TX("DO STATKU"), { size: 44, fn: () => MAPA.back(), r: 50 });
    };
    /* pamiątka z portu: medalion w barwach jego świata z wysepką (zostaje na mapie przy zdobytym porcie) */
    function keepsake(i, x, y, r) {
      const g = c(), w = Swiaty.get(Swiaty.PORTS[i % 10]);
      g.fillStyle = P.outline; g.beginPath(); g.arc(x, y, r + 9, 0, 7); g.fill();
      g.fillStyle = P.butter[1]; g.beginPath(); g.arc(x, y, r + 5, 0, 7); g.fill();
      Swiaty.medal(g, U, w, A.dek(w.medal[2]), x, y, r);
    }
    /* kafelki nagród ze skrzyni portu, wskakują po kolei od chwili t0 */
    function portTiles(d, ty, t0) {
      const g = c(), ch = d.chest, rew = [
        [FX.coins(ch.coins), P.butter, (x, y) => { I.coin(x - 15, y + 8, 27); I.coin(x + 15, y - 6, 27); }],
        [M.ITEMS[ch.item].name + " ×" + ch.n, P.sky, (x, y) => I.berth(x, y, 50)],
      ];
      if (ch.pearls) rew.push([TX("Perły") + " ×" + ch.pearls, P.lilac, (x, y) => I.pearl(x, y, 34)]);
      rew.push([TX("Pamiątka"), P.mint, (x, y) => keepsake(d.port.i, x, y - 2, 40)]);
      const gp = 14, w = Math.min(216, (700 - gp * (rew.length - 1)) / rew.length), x0 = 450 - (w * rew.length + gp * (rew.length - 1)) / 2;
      rew.forEach(([label, tone, ic], k) => {
        const x = x0 + k * (w + gp), pop = clamp((now() - t0 - k * 0.1) / 0.3, 0, 1);
        if (pop <= 0) return;
        g.save(); g.translate(x + w / 2, ty + 80); g.scale(back(pop), back(pop)); g.translate(-(x + w / 2), -(ty + 80));
        U.tile(x, ty, w, 170, { r: 30, tone });
        ic(x + w / 2, ty + 68);
        U.text(label, x + w / 2, ty + 138, 26, P.ink, { max: w - 18 });
        g.restore();
      });
    }
    SCREENS.portDone = (s) => {
      if (s.data.chest.big) { portBig(s); return; }
      const d = s.data, y = 360, h = 1110, open_ = clamp(since(s, 0.5) / 0.4, 0, 1);
      const end = popup(s, y, h, TX("PORT ZDOBYTY!"), P.butter, { rw: 640, size: 46 });
      U.text(FX.portNo(d.port.i + 1), 450, y + 74, 28, P.butter[2], { weight: 900 });
      U.title(portName(d.port), 450, y + 136, 58, { max: 640 });
      U.rays(450, y + 380, 240, "rgba(255,226,140,0.8)", 12, 0.5);
      I.chest(450, y + 400 + Math.sin(now() * 3) * 6, 120, open_ >= 1);
      U.text(TX("Skrzynia portu"), 450, y + 572, 32, P.ink);
      portTiles(d, y + 612, s.t + 0.6);
      const next = A.port(d.port.to + 1);
      if (next) U.text(TX("Następny port") + ": " + portName(next), 450, y + 830, 27, P.ink2, { weight: 800, max: 680 });
      { const t = TX("Wielka skrzynia czeka w porcie") + " " + (M.bigPort(d.port.i) + 1), w = Math.min(680, U.measure(t, 26) + 104);
        U.pill(450 - w / 2, y + 862, w, 56, "#FFFFFF", true); I.chest(450 - w / 2 + 40, y + 894, 21, false); U.text(t, 474, y + 892, 26, P.lilac[2], { weight: 900, max: w - 96, drop: false }); }
      end();
      if (since(s) < 0.8) return;
      portTake(s, 200, y + h - 158, 500, y + 690);
    };
    /* odbiór: monety lecą do licznika, potem mapa, a statek wpływa do zdobytego portu */
    function portTake(s, x, y, w, from) {
      const d = s.data, skad = naEkr(450, from);
      button("portOk", x, y, w, 122, P.mint, TX("ODBIERZ"), { size: 46, fn: () => { close(s); fly(skad[0], skad[1], d.chest.coins, 0); env.sfx.pop(); open("rejs", { won: d.port }, 0.75); }, shine: 2.6 });
    }
    /* wielka skrzynia (co piąty port, 22.12): gracz sam ją otwiera, a ze środka wyskakuje jego marynarz w nowej rzeczy */
    function portBig(s) {
      const g = c(), d = s.data, ch = d.chest, y = Math.max(210, 204 + safeTop()), h = 1450, T = d.openAt === undefined ? -1 : now() - d.openAt;
      const end = popup(s, y, h, TX("WIELKI PORT!"), P.lilac, { rw: 640, size: 48 });
      U.text(FX.portNo(d.port.i + 1), 450, y + 74, 28, P.lilac[2], { weight: 900 });
      U.title(portName(d.port), 450, y + 136, 58, { max: 640 });
      const cy = y + 560;
      U.rays(450, cy - 40, T < 0 ? 300 : 350, "rgba(255,220,120,0.85)", 14, 0.5);
      U.glow(450, cy - 40, 260, "rgba(255,240,180,0.9)");
      if (T < 0) {                                         /* zamknięta: podskakuje i trzęsie się, coraz mocniej */
        const b = Math.max(0, Math.sin(now() * 2.2)), sh = b > 0.6 ? Math.sin(now() * 46) * 0.045 : 0;
        g.save(); g.translate(450, cy + 130 - b * 22); g.rotate(sh); g.scale(1 + 0.03 * b, 1 - 0.03 * b); I.chest(0, -60, 205, false); g.restore();
        U.sparkles(450, cy, 260, 190, 10, "#FFFFFF");
        U.text(TX("Wielka skrzynia portu"), 450, y + 990, 42, P.ink);
        U.text(ch.full ? TX("Szafa już pełna, w zamian monety") : TX("W środku jest nowa rzecz do szafy"), 450, y + 1050, 30, P.ink2, { weight: 800, max: 680 });
        end();
        if (since(s) < 0.6) return;
        const go = () => { d.openAt = now(); env.sfx.reward(); };
        hit("portChest", 200, cy - 260, 500, 480, go);
        button("portOpen", 150, y + 1180, 600, 150, P.butter, TX("OTWÓRZ"), { size: 56, shine: 2.2, r: 50, fn: go });
        return;
      }
      const up = clamp((T - 0.12) / 0.5, 0, 1), full = ch.look && (ch.look.cat === "zwierzak" || ch.look.cat === "stroj");
      I.chest(450, cy + 60, 175 * (1 + 0.12 * Math.max(0, 1 - T / 0.25)), true);
      if (up > 0) {
        g.save(); g.translate(450, cy + (1 - easeOut(up)) * 130 - Math.abs(Math.sin(now() * 2.4)) * 6); const k = 0.35 + 0.65 * back(up); g.scale(k, k);
        if (ch.look) drawLook(wLook({}, ch.look), 0, full ? 190 : 210, full ? 660 : 700, { blink: now() % 3.3 < 0.14 });
        else I.coinPile(0, 20, 105);
        g.restore();
      }
      if (T < 1.6) U.sparkles(450, cy - 60, 330, 260, 18, "#FFF3A0");
      else U.sparkles(450, cy - 40, 280, 220, 8, "#FFFFFF");
      const lt = clamp((T - 0.45) / 0.3, 0, 1);
      if (lt > 0) {
        g.save(); g.translate(450, y + 868); g.scale(back(lt), back(lt)); g.translate(-450, -(y + 868));
        U.text(ch.look ? TX("NOWA RZECZ W SZAFIE") : TX("Szafa już pełna, w zamian monety"), 450, y + 820, 28, P.lilac[2], { weight: 900, max: 680 });
        U.title(ch.look ? ch.look.name : FX.coins(ch.coins), 450, y + 876, 62, { max: 640 });
        g.restore();
      }
      portTiles(d, y + 936, d.openAt + 0.8);
      end();
      if (T < 1.3) return;
      const wear = ch.look && M.look()[ch.look.cat] !== ch.look.id;
      if (wear) button("portWear", 150, y + 1138, 600, 108, P.lilac, TX("ZAŁÓŻ OD RAZU"), { size: 40, fn: () => { M.wearLook(ch.look.cat, ch.look.id); env.sfx.pop(); } });
      else if (ch.look) { I.check(450 - U.measure(TX("Założone"), 34) / 2 - 26, y + 1194, 22, P.mint[2]); U.text(TX("Założone"), 470, y + 1194, 34, P.mint[2], { weight: 900 }); }
      portTake(s, 150, y + (ch.look ? 1284 : 1220), 600, y + 1010);
    }

    /* ---------- EVENT: ŚWIĄTECZNY REJS ---------- */
    function stepIcon(st, x, y, s) {
      if (st.chest) { U.glow(x, y, s * 1.3, "rgba(255,230,150,0.8)"); I.chest(x, y + s * 0.3, s * 0.72, false); }
      else if (st.item) env.itemIcon(st.item, x, y - s * 0.05, s * 0.011);
      else I.coinPile(x, y - s * 0.05, s * (st.coins >= 50 ? 0.52 : 0.44));
    }
    const stepText = (st) => st.chest ? TX("SKARB") : st.item ? "× " + st.n : "+" + st.coins;
    /* komputer: szeroka karta, po lewej obrazek i zasady, po prawej droga nagród i przycisk */
    SCREENS.event = (s) => {
      backdrop(clamp(since(s) / 0.22, 0, 1));
      coinsPill();
      if (pc()) { pcPowieksz(330, 690, 1580, 1.6); blok(0, 0, -390, 0, 1, () => eventBody(s, true)); } else eventBody(s, false);
    };
    function eventBody(s, szer) {
      const g = c(), ev = M.event(), y = 330, h = szer ? 690 : 1200, x0 = 60, w = 780, ih = 440, mx = szer ? 840 : 450, prawa = () => (szer ? blokStart(0, 0, 780, -590, 1) : PUSTO);
      const k = clamp(since(s) / 0.32, 0, 1);
      g.save();
      const sc = 0.86 + 0.14 * back(k);
      g.globalAlpha = clamp(k * 2.5, 0, 1);
      g.translate(mx, y + h / 2); g.scale(sc, sc); g.translate(-mx, -(y + h / 2));
      U.panel(x0, y, szer ? w * 2 : w, h, { r: 46, frame: P.peach });
      /* ilustracja na całą szerokość u góry karty, płatki śniegu i lekki „oddech” obrazka */
      g.save(); U.rr(x0, y, szer ? w + 80 : w, ih, 46); g.rect(x0, y + 46, w, ih - 46); g.clip();
      g.beginPath(); g.rect(x0, y, w, ih); g.clip();
      const zoom = 1 + Math.sin(now() * 0.5) * 0.012;
      g.save(); g.translate(450, y + ih / 2); g.scale(zoom, zoom); g.translate(-450, -(y + ih / 2));
      cover("ev_swieta", x0, y, w, ih, 0.5, 0.6, ["#9A86F0", "#3FB8E8"]);
      g.restore();
      /* nasi marynarze czekają w kolejce na pomoście (od dalszego do bliższego) */
      const crew = [[0.775, 0.575, "fioletowy"], [0.705, 0.655, "zolty"], [0.625, 0.745, "zielony"], [0.53, 0.84, "niebieski"], [0.41, 0.935, "czerwony"]];
      /* skoki z radości: przysiad, wybicie z rękami w górę, lądowanie z ugięciem; ręce i tułów ruszają się płynnie (postać z części) */
      const lud = pic("dom_ludzie");
      crew.forEach(([fx, fy, col], i) => {
        const hh = 132 * (fy - 0.36) / 0.58, px = x0 + fx * w, py = y + fy * ih;
        const ph = ((now() * 0.75 + i * 0.21) % 1);                // jeden cykl: 0–0.18 przysiad, 0.18–0.62 lot, 0.62–0.78 lądowanie, potem stoi
        const air = ph > 0.18 && ph < 0.62 ? Math.sin((ph - 0.18) / 0.44 * Math.PI) : 0;
        const crouch = ph < 0.18 ? Math.sin(ph / 0.18 * Math.PI) : ph > 0.62 && ph < 0.78 ? Math.sin((ph - 0.62) / 0.16 * Math.PI) : 0;
        const jump = air * hh * 0.2, ease = (v) => v * v * (3 - 2 * v);
        const armsUp = ph < 0.18 ? ease(ph / 0.18) * 0.35 : ph < 0.62 ? 0.35 + ease(clamp((ph - 0.18) / 0.16, 0, 1)) * 2.25 : ph < 0.9 ? 2.6 - ease((ph - 0.62) / 0.28) * 2.45 : 0.15;
        g.fillStyle = "rgba(60,90,140,0.25)"; g.beginPath(); g.ellipse(px, py + 2, hh * 0.3 - jump * 0.3, hh * 0.08, 0, 0, 7); g.fill();
        const ok = window.PostacPrzod && window.PostacPrzod(g, lud, col, px, py, hh * 2.05, {
          arms: armsUp, sq: crouch * 0.12 - air * 0.06, lift: jump, hat: true, mina: air > 0.2 ? "radosne" : "slodkie",
          tilt: Math.sin(now() * 2 + i) * 0.06, wave: air * Math.sin(now() * 14 + i) * 0.12 });
        if (!ok) env.sailorIcon(col, 0, px, py - jump, hh, true, "il");
      });
      const fade = g.createLinearGradient(0, y, 0, y + 170); fade.addColorStop(0, "rgba(40,30,110,0.55)"); fade.addColorStop(1, "rgba(40,30,110,0)");
      g.fillStyle = fade; g.fillRect(x0, y, w, 170);
      snow(x0, y, w, ih, 34);
      g.restore();
      g.fillStyle = P.peach[2]; g.fillRect(x0, y + ih - 3, w, 8); if (szer) g.fillRect(x0 + w - 5, y, 8, ih + 5);
      /* tytuł na ilustracji */
      U.title(TX("ŚWIĄTECZNY"), 450, y + 70, 78, { wave: true, sw: 20, depth: 10, max: 700, fill: ["#FFFFFF", "#FFE45C", "#FFB21E"] });
      U.title(window.I18N.lang === "pl" ? "REJS" : TX("REJS (event)"), 450, y + 158, 96, { wave: true, sw: 24, depth: 12, fill: ["#FFFFFF", "#FF9A7A", "#FF4F3A"] });
      /* termin */
      const tl = FX.endsIn(ev.daysLeft);
      const tw = U.measure(tl, 24) + 76;
      U.pill(x0 + 24, y + ih - 78, tw, 54, "#FFFFFF", true);
      I.clock(x0 + 56, y + ih - 51, 18);
      U.text(tl, x0 + 24 + tw / 2 + 18, y + ih - 49, 24, P.ink);
      /* jak zbierać */
      U.text(TX("Wygrywaj i zbieraj prezenty!"), 450, y + ih + 56, 34, P.ink, { max: 700 });
      const how = [[TX("poziom"), ev.perWin.win, P.sky], [TX("trudny"), ev.perWin.hard, P.peach], [TX("dnia"), ev.perWin.challenge, P.lilac]];
      how.forEach(([label, n, tone], i) => {
        const tx = 110 + i * 232, ty = y + ih + 96;
        U.tile(tx, ty, 216, 96, { r: 26, tone });
        I.gift(tx + 52, ty + 50, 26, P.peach);
        U.text("+" + n, tx + 100, ty + 34, 32, tone[2], { align: "left" });
        U.text(label, tx + 100, ty + 68, 22, P.ink2, { align: "left", weight: 800, max: 106 });
      });
      /* licznik prezentów */
      const kon1 = prawa();
      const ty0 = y + ih + 246, last = ev.steps[ev.steps.length - 1].at, cnt = ev.gifts + " / " + last, cw = U.measure(cnt, 40) + 110;
      U.pill(450 - cw / 2, ty0 - 32, cw, 64, "#FFFFFF", true);
      I.gift(450 - cw / 2 + 44, ty0 - 2, 24, P.peach);
      U.text(cnt, 450 + 26, ty0 + 2, 40, P.ink);
      /* droga nagród: pasek z węzłami */
      const ry = ty0 + 226, rx0 = 140, rx1 = 760;
      const nodeX = (i) => rx0 + ((rx1 - rx0) * i) / (ev.steps.length - 1);
      g.fillStyle = P.outline; U.rr(rx0 - 10, ry - 17, rx1 - rx0 + 20, 34, 17); g.fill();
      let frac = 0;
      for (let i = 0; i < ev.steps.length; i++) {
        const a = i ? ev.steps[i - 1].at : 0, b = ev.steps[i].at;
        if (ev.gifts >= b) frac = i / (ev.steps.length - 1);
        else { if (i) frac = (i - 1 + (ev.gifts - a) / (b - a)) / (ev.steps.length - 1); else frac = 0; break; }
      }
      U.bar(rx0 - 4, ry - 11, rx1 - rx0 + 8, 22, Math.max(0.02, frac), P.mint, { track: "#E4F3FF" });
      ev.steps.forEach((st, i) => {
        const x = nodeX(i), got = i < ev.claimed, ready = !got && ev.gifts >= st.at, cur = !got && !ready && (i === 0 || ev.gifts >= ev.steps[i - 1].at);
        const bob = ready ? Math.sin(now() * 5 + i) * 5 : 0, r = st.chest ? 64 : 54, cy = ry - 108 + bob;
        if (ready) U.rays(x, cy, 110, "rgba(255,214,110,0.7)", 10, 0.6);
        U.shadowed(10, 5, "rgba(20,24,70,0.3)", () => { g.fillStyle = P.outline; U.rr(x - r - 5, cy - r - 5, r * 2 + 10, r * 2 + 10, 30); g.fill(); }, [["r", x - r - 5, cy - r - 5, r * 2 + 10, r * 2 + 10, 30]]);
        const tone = got ? P.mint : ready ? P.butter : st.chest ? P.lilac : P.sky;
        g.fillStyle = U.vgrad(cy - r, cy + r, "#FFFFFF", tone[0]); U.rr(x - r, cy - r, r * 2, r * 2, 26); g.fill();
        g.strokeStyle = tone[1]; g.lineWidth = 5; U.rr(x - r + 3, cy - r + 3, r * 2 - 6, r * 2 - 6, 23); g.stroke();
        g.save(); if (got) g.globalAlpha = 0.45; stepIcon(st, x, cy - 8, st.chest ? 50 : 42); g.restore();
        U.text(stepText(st), x, cy + r - 18, st.chest ? 22 : 24, got ? P.mint[2] : P.ink, { max: r * 2 - 10, stroke: "#FFFFFF", sw: 6, drop: false });
        if (got) I.badgeCheck(x + r - 10, cy - r + 10, 18);
        /* próg pod paskiem */
        g.fillStyle = got || ready ? P.mint[1] : cur ? P.butter[1] : "#C9D6EA"; g.beginPath(); g.arc(x, ry, 22, 0, 7); g.fill();
        g.strokeStyle = P.outline; g.lineWidth = 5; g.beginPath(); g.arc(x, ry, 22, 0, 7); g.stroke();
        U.text(String(st.at), x, ry + 1, 22, "#FFFFFF", { stroke: P.outline, sw: 5, drop: false, max: 34 });
      });
      const skadF = naEkr(nodeX(Math.min(ev.claimed, ev.steps.length - 1)), ty0 + 42);
      kon1();
      g.restore();
      closeBtn(szer ? 1586 : 806, y - 4, () => close(s));
      if (since(s) < 0.4) return;
      const kon2 = prawa(), by = szer ? y + 1086 : y + h - 190;
      if (ev.ready) {
        button("evClaim", 130, by, 640, 136, P.butter, TX("ODBIERZ NAGRODĘ"), { size: 50, shine: 2.6, r: 52, fn: () => {
          const i = ev.claimed, r = M.claimEvent();
          if (!r) return;
          const [fx, fy] = skadF;
          if (r.coins) fly(fx, fy, r.coins);
          if (r.item) toast(TX(r.chest ? "Świąteczny skarb!" : "Prezent z rejsu!"), M.ITEMS[r.item].name + " ×" + r.n, "gift");
          env.sfx.reward();
        } });
      } else if (ev.done) {
        U.text(TX("Wszystkie prezenty zebrane!"), 450, by + 30, 34, P.mint[2]);
        button("evOk", 200, by + 70, 500, 104, P.sky, "OK", { size: 46, fn: () => close(s) });
      } else {
        const left = ev.next ? ev.next.at - ev.gifts : 0;
        U.text(FX.toNextGift(left), 450, by - 34, 26, P.ink2, { weight: 800 });
        button("evPlay", 130, by, 640, 136, P.mint, TX("GRAJ"), { size: 64, shine: 3, r: 52, fn: () => { close(s); if (!has("home")) return; A.play(); } });
      }
      kon2();
    }
    /* pierwsze wejście w czasie eventu: pokaż baner raz */
    function promo(delay) {
      const ev = M.event();
      if (!ev.active || !ev.unlocked || has("event") || M.state.seen["ev_" + ev.id]) return false;
      M.seen("ev_" + ev.id);
      open("event", {}, delay || 0.6);
      return true;
    }

    /* ---------- KOŁO NAGRÓD ---------- */
    const WCOL = [P.sky, P.peach, P.mint, P.lilac, P.butter, P.pink, P.sky, P.butter];
    function prizeIcon(p, x, y, s) {
      /* skrzynia mniejsza i bliżej obręczy: przy 0,75 wychodziła poza pole koła (pole ma tam ok. 130 px szerokości) */
      if (p.jackpot) I.chest(x, y + s * 0.12, s * 0.58, false);
      else if (p.boost) { I.coin(x - s * 0.2, y + s * 0.1, s * 0.5); U.text("×2", x + s * 0.28, y - s * 0.3, s * 0.62, "#FFFFFF", { stroke: P.outline, sw: 7, drop: false }); }
      else if (p.item) env.itemIcon(p.item, x, y, s * 0.012);
      else if (p.coins >= 25) I.coinPile(x, y, s * (p.coins >= 65 ? 0.5 : 0.42)); else I.coin(x, y, s * 0.4);
    }
    const prizeText = (p) => p.jackpot ? TX("SKARB") : p.boost ? FX.x2on(p.boost) : p.item ? M.ITEMS[p.item].name : "+" + p.coins;
    SCREENS.wheel = (s) => {
      const g = c(), d = s.data, W = M.wheel(), n = M.WHEEL.length, seg = (Math.PI * 2) / n;
      backdrop(clamp(since(s) / 0.3, 0, 1));
      coinsPill();
      if (pc()) {                                                // komputer: koło na całą wysokość okna, a gdy dochodzą przyciski, płynnie się odsuwa
        const cel = d.done || (!W.canSpin && d.spinAt === undefined) ? 1 : 0, dt = clamp(now() - (d.zt || now()), 0, 0.1);
        d.zoom = d.zoom === undefined ? cel : d.zoom + (cel - d.zoom) * (1 - Math.exp(-dt * 9)); d.zt = now();
        pcPowieksz(228, 1090 + 480 * d.zoom, 780, 1.6);
      }
      const skadK = naEkr(450, 900);
      const k = clamp(since(s) / 0.4, 0, 1);
      if (d.rot === undefined) d.rot = 0;
      /* obrót: wolniej i wolniej (ease out), tyknięcie przy każdej granicy pola */
      let rot = d.rot;
      if (d.spinAt !== undefined) {
        const t = clamp((now() - d.spinAt) / 4.6, 0, 1), e = 1 - Math.pow(1 - t, 4);
        rot = d.from + (d.to - d.from) * e;
        const tick = Math.floor(rot / seg);
        if (d.tick !== undefined && tick !== d.tick) { env.sfx.coin(); d.flick = now(); }
        d.tick = tick;
        if (t >= 1 && !d.done) { d.done = now(); d.rot = d.to; env.sfx.reward(); }
      }
      /* nagłówek */
      const title = TX("KOŁO NAGRÓD");
      g.save(); g.globalAlpha = clamp(k * 2, 0, 1);
      U.ribbon(450, 196, 620, title, P.butter, 48);
      const tl = TX("Obrotów do pewnego skarbu:") + " " + W.toTreasure, tw2 = U.measure(tl, 28) + 110;
      U.pill(450 - tw2 / 2, 330, tw2, 64, "#FFFFFF", true);
      I.chest(450 - tw2 / 2 + 46, 364, 24, false);
      U.text(tl, 450 + 30, 364, 28, P.ink, { weight: 900, max: tw2 - 100 });
      g.restore();
      /* koło */
      const cx = 450, cy = 940, R = 320, sc = back(k);
      g.save(); g.translate(cx, cy); g.scale(sc, sc);
      U.rays(0, 0, 560, "rgba(255,236,170,0.35)", 16, 0.18);
      U.shadowed(40, 20, "rgba(20,24,70,0.5)", () => { g.fillStyle = P.outline; g.beginPath(); g.arc(0, 0, R + 44, 0, 7); g.fill(); }, [["c", 0, 0, R + 44]]);
      g.fillStyle = U.vgrad(-R - 40, R + 40, "#FFE9A0", "#FFB83A"); g.beginPath(); g.arc(0, 0, R + 36, 0, 7); g.fill();
      for (let i = 0; i < 16; i++) {                       // żarówki na obręczy, mrugają na zmianę
        const a = (i * Math.PI) / 8, on = (Math.floor(now() * (d.spinAt !== undefined && !d.done ? 10 : 3)) + i) % 2 === 0;
        g.fillStyle = on ? "#FFFFFF" : "#FFD86B"; g.beginPath(); g.arc(Math.cos(a) * (R + 18), Math.sin(a) * (R + 18), 9, 0, 7); g.fill();
        if (on) U.glow(Math.cos(a) * (R + 18), Math.sin(a) * (R + 18), 22, "rgba(255,255,255,0.7)");
      }
      g.fillStyle = P.outline; g.beginPath(); g.arc(0, 0, R + 4, 0, 7); g.fill();
      g.rotate(rot);
      for (let i = 0; i < n; i++) {
        const a0 = -Math.PI / 2 - seg / 2 + i * seg, tn = WCOL[i], p = M.WHEEL[i];
        const gr = g.createRadialGradient(0, 0, R * 0.25, 0, 0, R);
        gr.addColorStop(0, tn[0]); gr.addColorStop(0.55, tn[1]); gr.addColorStop(1, tn[1]);
        g.fillStyle = p.jackpot ? U.vgrad(-R, 0, "#FFF4C2", "#FFC94A") : gr;
        g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, R, a0, a0 + seg); g.closePath(); g.fill();
        g.strokeStyle = P.outline; g.lineWidth = 7; g.lineJoin = "round"; g.stroke();
        g.save(); g.clip(); g.strokeStyle = "rgba(255,255,255,0.35)"; g.lineWidth = 10; g.beginPath(); g.arc(0, 0, R - 8, a0, a0 + seg); g.stroke(); g.restore();
        g.save(); g.rotate(a0 + seg / 2 + Math.PI / 2);
        prizeIcon(p, 0, -R * 0.53, 74);
        U.text(prizeText(p), 0, -R * 0.82, 32, "#FFFFFF", { stroke: P.outline, sw: 9, drop: false, max: pc() ? 176 : 140 });
        g.restore();
      }
      g.restore();
      /* wskaźnik u góry, odbija się na granicach pól */
      const fl = d.flick !== undefined ? Math.max(0, 1 - (now() - d.flick) / 0.12) : 0;
      g.save(); g.translate(cx, cy - R * sc - 34); g.rotate(-fl * 0.35);
      U.shadowed(8, 4, "rgba(20,24,70,0.4)", () => {
        g.fillStyle = P.outline; g.beginPath(); g.moveTo(-40, -36); g.lineTo(40, -36); g.lineTo(0, 52); g.closePath(); g.fill();
      }, [["p", [-40, -36, 40, -36, 0, 52]]]);
      g.fillStyle = U.vgrad(-30, 40, "#FFF2B8", P.peach[1]); g.beginPath(); g.moveTo(-30, -28); g.lineTo(30, -28); g.lineTo(0, 38); g.closePath(); g.fill();
      g.restore();
      /* piasta: KRĘĆ */
      const canSpin = W.canSpin && d.spinAt === undefined;
      roundButton("spin", cx, cy - 6, 92, canSpin ? P.mint : P.butter, (x, y) => canSpin ? U.text(TX("KRĘĆ"), x, y + 2, 40, "#FFFFFF", { stroke: P.outline, sw: 9, drop: false }) : I.star(x, y, 40, "#FFFFFF", P.butter[2]),
        canSpin ? () => {
          const r = M.spin();
          if (!r) return;
          d.result = r; d.prize = M.WHEEL[r.idx];
          d.from = d.rot % (Math.PI * 2); d.spinAt = now(); d.done = undefined; d.tick = undefined;
          const off = (Math.random() - 0.5) * seg * 0.6;
          d.to = d.from + Math.PI * 2 * 6 + (((-r.idx * seg - off - d.from) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
          env.sfx.pop();
        } : null);
      if (canSpin) U.sparkles(cx, cy, 110, 110, 6, "#FFFFFF");
      /* wynik */
      if (d.done) {
        const t = clamp((now() - d.done) / 0.35, 0, 1), p = d.prize;
        g.save(); g.globalAlpha = t;
        g.fillStyle = "rgba(22,26,72,0.82)"; g.fillRect(-2500, -500, 5900, H + 1000);      // nie W: tu W to stan koła, a nie szerokość (przez to nic się nie przyciemniało)   /* ciemniej: koło nie prześwituje przez opis nagrody */
        U.rays(450, 900, 520, p.jackpot ? "rgba(255,220,120,0.7)" : "rgba(255,240,190,0.5)", 14, 0.35);
        g.translate(450, 900); g.scale(back(t), back(t));
        U.glow(0, 0, 240, "rgba(255,240,180,0.9)");
        if (d.result.look) {                               /* skarb: rzecz z szafy na marynarzu gracza, za nim otwarta skrzynia */
          I.chest(0, 70, 150, true);
          const lk = wLook({}, d.result.look), full = d.result.look.cat === "zwierzak" || d.result.look.cat === "stroj";
          if (!full && d.result.look.cat !== "czapka") lk.czapka = "brak";
          drawLook(lk, 0, full ? 70 : 170, full ? 520 : 680, { blink: now() % 3.3 < 0.14 });
        } else prizeIcon(p, 0, -10, 230);
        U.sparkles(0, -10, 200, 140, 10, "#FFFFFF");
        g.restore();
        if (t >= 1) {
          U.text(TX(p.jackpot ? "SKRZYNIA SKARBÓW!" : "WYGRYWASZ!"), 450, 1150, 58, "#FFFFFF", { stroke: P.outline, sw: 14 });
          const desc = d.result.look ? d.result.look.name + "  " + FX.coins(d.result.coins) : p.jackpot ? FX.coins(d.result.coins) : p.boost ? FX.x2coinsOn(p.boost) : p.item ? M.ITEMS[p.item].name + " ×" + p.n : FX.coins(p.coins);
          { const dw = Math.min(760, U.measure(desc, 36) + 80); U.pill(450 - dw / 2, 1190, dw, 70, "#FFFFFF", true); U.text(desc, 450, 1226, 36, P.ink, { weight: 900, max: dw - 40, drop: false }); }
          if (!d.claimed) {
            button("wClaim", 150, 1310, 600, 130, P.mint, TX("ODBIERZ"), { size: 54, shine: 2.6, r: 50, fn: () => {
              d.claimed = true;
              if (d.result.coins) fly(skadK[0], skadK[1], d.result.coins);
              if (d.result.item) toast(TX("Masz nowe dopalacze!"), M.ITEMS[d.result.item].name + " ×" + d.result.n, "gift");
              if (d.result.look) toast(TX("Nowy wygląd!"), FX.inWardrobe(d.result.look.name), "bag");
              env.sfx.reward();
            } });
          }
        }
      }
      if (d.claimed || (!W.canSpin && d.spinAt === undefined)) {
        const again = W.canAdSpin, more = W.canSpin && d.claimed;
        let by = d.claimed ? 1310 : 1420;
        const reset = () => { d.spinAt = undefined; d.done = undefined; d.claimed = false; d.rot = d.to || d.rot; };
        if (d.claimed && d.result.look && M.look()[d.result.look.cat] !== d.result.look.id) {
          button("wWear", 150, by, 600, 120, P.lilac, TX("ZAŁÓŻ OD RAZU"), { size: 42, fn: () => { M.wearLook(d.result.look.cat, d.result.look.id); env.sfx.pop(); } });
          by += 150;
        }
        if (more) {
          button("wMore", 150, by, 600, 120, P.butter, TX("KRĘĆ JESZCZE"), { size: 44, shine: 3, fn: reset });
          by += 150;
        } else if (!again && !W.canSpin) {
          U.text(TX("Następny darmowy obrót za") + " " + hmLeft(W.nextIn), 450, by + 30, 32, "#FFFFFF", { stroke: P.outline, sw: 9 });
          by += 90;
        }
        if (again) {
          button("wAgain", 150, by, 600, 120, P.butter, TX("JESZCZE RAZ"), { size: 42, icon: (x, yy) => I.video(x, yy, 26), iconW: 76, shine: 3,
            fn: () => ad(() => { if (M.grantExtraSpin()) reset(); }) });
          by += 150;
        }
        button("wNext", 250, by, 400, 110, P.sky, TX("DALEJ"), { size: 44, fn: () => close(s) });
      }
    };

    /* ---------- ZADANIA DNIA ---------- */
    const QICON = { win: "trophy", boats: "boat", sailors: "person", combo: "combo", big: "boat", clean: "star", streak: "flame", tow: "tow" };
    SCREENS.quests = (s) => {
      const g = c(), y = 450, h = 1100, ql = M.quests(), L = pc() ? -70 : 100, R = pc() ? 970 : 800;      // komputer: szersze okienko, nazwy zadań bez zmniejszania
      const end = popup(s, y, h, TX("ZADANIA DNIA"), P.sky, { rw: 560, w: 1120 });
      U.pill(240, y + 82, 420, 54, P.cream2);
      I.clock(284, y + 108, 21);
      U.text(FX.newIn(untilMidnight()), 476, y + 111, 27, P.ink, { weight: 900, max: 310 });
      ql.forEach((q, i) => {
        const qy = y + 166 + i * 224;
        U.tile(L, qy, R - L, 200, { r: 34, tone: q.done && !q.claimed ? P.mint : null, glow: q.done && !q.claimed ? "rgba(76,203,142," + (0.5 + 0.4 * Math.sin(now() * 6)) + ")" : null });
        g.fillStyle = U.vgrad(qy + 30, qy + 150, P.sky[0], "#FFFFFF"); g.beginPath(); g.arc(L + 78, qy + 84, 52, 0, 7); g.fill();
        const ic = QICON[q.type], skad = naEkr(R - 110, qy + 100);
        if (ic === "tow") env.itemIcon("tow", L + 78, qy + 80, 0.55); else statIcon(ic, L + 78, qy + 80);
        U.text(q.text, L + 154, qy + 50, 29, P.ink, { align: "left", max: R - L - 370 });
        U.bar(L + 154, qy + 86, R - L - 380, 34, q.have / q.n, q.done ? P.mint : P.sky);
        U.text(Math.min(q.have, q.n) + " / " + q.n, L + 154 + (R - L - 380) / 2, qy + 104, 22, P.ink, { weight: 900 });
        I.coin(L + 170, qy + 160, 17);
        U.text("+" + q.coins + "    " + FX.xp(25), L + 196, qy + 162, 24, P.coin[2], { align: "left" });
        if (q.claimed) I.badgeCheck(R - 96, qy + 96, 40);
        else button("q" + i, R - 196, qy + 58, 176, 84, P.mint, TX("ODBIERZ"), { size: 26, shine: q.done ? 2.4 : 0, fn: q.done ? () => {
          const r = M.claimQuest(i);
          if (!r) return;
          fly(skad[0], skad[1], r.reward.coins);
          env.sfx.reward();
          r.ups.forEach((u) => open("rankup", u, 0.5));
        } : null });
      });
      const cy = y + 850, ready = M.chestReady(), got = M.state.day.chest, doneN = ql.filter((q) => q.claimed).length;
      const skadS = naEkr(L + 100, cy + 90);
      U.tile(L, cy, R - L, 210, { r: 34, tone: P.butter, glow: ready ? "rgba(255,170,40," + (0.55 + 0.45 * Math.sin(now() * 6)) + ")" : null });
      if (ready) U.rays(L + 100, cy + 100, 140, "rgba(255,214,110,0.7)", 12, 0.6);
      const wob = ready ? Math.sin(now() * 14) * 0.06 * (Math.sin(now() * 2) > 0.3 ? 1 : 0) : 0;
      g.save(); g.translate(L + 100, cy + 120); g.rotate(wob); I.chest(0, 0, 60, got); g.restore();
      U.text(TX("Skrzynia za komplet"), L + 190, cy + 52, 30, P.ink, { align: "left" });
      U.text(FX.chest(M.CHEST.coins), L + 190, cy + 92, 24, P.coin[2], { align: "left", weight: 800, max: R - L - 400 });
      if (got) I.badgeCheck(R - 96, cy + 104, 40);
      else {
        U.bar(L + 190, cy + 128, R - L - 420, 30, doneN / 3, P.butter);
        U.text(doneN + " / 3", L + 190 + (R - L - 420) / 2, cy + 144, 20, P.ink, { weight: 900 });
        button("chest", R - 196, cy + 62, 176, 84, P.butter, TX("OTWÓRZ"), { size: 26, shine: ready ? 2 : 0, fn: ready ? () => {
          const r = M.claimChest();
          if (!r) return;
          fly(skadS[0], skadS[1], r.coins);
          toast(TX("Skrzynia otwarta!"), TX("Holownik") + " ×1", "gift");
          env.sfx.reward();
        } : null });
      }
      end();
      closeBtn(pc() ? 976 : 806, y - 4, () => close(s));
    };

    /* ---------- WSZYSTKIE ODZNAKI ---------- */
    SCREENS.badges = (s) => {
      /* 17 odznak nie mieści się w okienku: strony po 9 (21.12, wcześniej dolny rząd wychodził pod ekran i nie dało się go odebrać) */
      const pk = pc(), kol = pk ? 6 : 3, all = M.badges(), PER = pk ? 18 : 9, pages = Math.ceil(all.length / PER), y = 330, h = pk && pages === 1 ? 1112 : 1246;      // komputer: wszystkie na jednej stronie
      const page = s.data.page === undefined ? 0 : s.data.page, bl = all.slice(page * PER, page * PER + PER);
      const end = popup(s, y, h, TX("ODZNAKI"), P.sky, { rw: 480, w: 1900 });
      const bw = pk ? 290 : 230, bx0 = 450 - (kol * (bw + 16) - 16) / 2;
      bl.forEach((b, i) => badgeTile(b, bx0 + (i % kol) * (bw + 16), y + 78 + Math.floor(i / kol) * 336, bw, 320, { about: true }));
      if (pages > 1) {
        const py = y + h - 88, turn = (d) => { s.data.page = (page + d + pages) % pages; };
        const arrow = (dir) => (cx, cy) => { const g = c(); g.fillStyle = "#FFFFFF"; g.beginPath(); g.moveTo(cx + dir * 15, cy); g.lineTo(cx - dir * 9, cy - 17); g.lineTo(cx - dir * 9, cy + 17); g.closePath(); g.fill(); };
        roundButton("bPrev", 270, py, 46, P.sky, arrow(-1), () => turn(-1));
        roundButton("bNext", 630, py, 46, P.sky, arrow(1), () => turn(1));
        U.text((page + 1) + " / " + pages, 450, py + 2, 38, P.ink);
        /* na której stronie czeka nagroda */
        const other = all.filter((b, i) => b.ready && Math.floor(i / PER) !== page).length;
        if (other) U.dot(662, py - 34, other);
      }
      end();
      closeBtn(pk ? 1366 : 806, y - 4, () => close(s));
    };

    /* ---------- SKLEP (okienko w trakcie gry) ---------- */
    SCREENS.shop = (s) => {
      const SHOPY = Math.max(330, 204 + (env.safeTop ? env.safeTop() : 0));
      const pk = pc(), end = popup(s, SHOPY, pk ? 700 : 1270, TX("SKLEP"), P.lilac, { rw: 440, w: 1580 });
      shopBody(SHOPY + 80, pk);
      end();
      closeBtn(pk ? 1206 : 806, SHOPY - 4, () => close(s));
    };

    /* ---------- GARDEROBA (od 18.12) ----------
       Duża scena z marynarzem z przodu (warstwy z Blendera, assets/szafa), cztery zakładki i kafelki z podglądem na własnym
       marynarzu. Darmowe i posiadane zakłada się jednym stuknięciem; płatne najpierw się przymierza (scena pokazuje od razu),
       a kupuje przyciskiem na dole. Bez zakładek „wkrótce”: zablokowane rzeczy bez celu tylko przeszkadzają (Natalia, 18.12). */
    const WTABS = [{ id: "kolor", label: TX("Kolor") }, { id: "oczy", label: TX("Oczy") }, { id: "policzki", label: TX("Policzki") }, { id: "czapka", label: TX("Czapka") }, { id: "stroj", label: TX("Strój") }, { id: "zwierzak", label: TX("Zwierzak") }];
    /* zakładki pokazujące całą postać (kamera z daleka); reszta to zbliżenie na głowę */
    const WFULL = (t) => t === "kolor" || t === "stroj" || t === "zwierzak";
    const COLOR_NAME = { niebieski: TX("Niebieski"), czerwony: TX("Czerwony"), zielony: TX("Zielony"), zolty: TX("Żółty"), fioletowy: TX("Fioletowy"), rozowy: TX("Różowy"), pomaranczowy: TX("Pomarańczowy") };
    const WCAM = { kolor: { u: 960, feet: 806 }, head: { u: 1140, feet: 902 } };
    function wItems(cat) {
      if (cat === "kolor") return M.AVATARS.map((id) => ({ id, name: COLOR_NAME[id], owned: true, lock: null, sel: M.state.avatar === id }));
      return M.lookItems(cat);
    }
    function wLook(d, over) {
      const L = M.look(), o = { color: M.state.avatar, oczy: L.oczy, policzki: L.policzki, czapka: L.czapka, stroj: L.stroj, zwierzak: L.zwierzak };
      for (const t of [d.try, over]) if (t) o[t.cat === "kolor" ? "color" : t.cat] = t.id;
      return o;
    }
    function drawLook(o, x, y, u, opt) {
      if (!env.sailorLook || !env.sailorLook(o.color, o, x, y, u, opt)) env.sailorIcon(o.color, 0, x, y, u * 0.39, o.czapka === "mikolaj", "front");
    }
    SCREENS.wardrobe = (s) => {
      const g = c(), d = s.data, k = clamp(since(s) / 0.3, 0, 1);
      if (!d.tab) { d.tab = "kolor"; d.camAt = -10; d.camFrom = "kolor"; d.changed = -10; }
      pageBg(1);                                         // tło jak pod Profilem: od razu pełne, wjeżdża tylko zawartość (bez podwójnej klatki, Rafał 21.12)
      belowSafe(() => wardrobeBody(s, g, d, k), true);
    };
    function wardrobeBody(s, g, d, k) {
      const slide = (1 - easeOut(k)) * 60;
      g.save(); g.translate(0, slide); g.globalAlpha = easeOut(k);
      /* nagłówek */
      naglowek("wBack", TX("MARYNARZ"), 360, s);
      coinsPill();
      /* scena: promienie, podest, marynarz; kamera podjeżdża do głowy na zakładkach z twarzą i czapką */
      const SX = 40, SY = 168, SW = 820, SH = 752;
      /* komputer: scena po lewej, zakładki z rzeczami po prawej, obie tej samej wysokości */
      const kW = pc() ? clamp(Math.min(1610 / 912, ((view().x1 - view().x0) * 0.93) / 1874), 0.5, 1.72) : 1, sW = 912 / 752;
      let kon = pc() ? blokStart(450, SY + SH / 2, 450 - (937 - 410 * sW) * kW, 1050, kW * sW) : PUSTO;
      U.panel(SX, SY, SW, SH, { r: 48, frame: P.sky, fill: "#BFEBFF" });
      g.save(); U.rr(SX, SY, SW, SH, 48); g.clip();
      const bgr = g.createRadialGradient(450, SY + SH * 0.46, 20, 450, SY + SH * 0.46, 520);
      bgr.addColorStop(0, "#FFFFFF"); bgr.addColorStop(0.45, "#C6EEFF"); bgr.addColorStop(1, "#6CCBFF");
      g.fillStyle = bgr; g.fillRect(SX, SY, SW, SH);
      U.rays(450, SY + SH * 0.46, 620, "rgba(255,255,255,0.55)", 16, 0.12);
      const want = WFULL(d.tab) ? WCAM.kolor : WCAM.head, from = WFULL(d.camFrom) ? WCAM.kolor : WCAM.head;
      const ck = easeOut(clamp((now() - d.camAt) / 0.45, 0, 1)), u = from.u + (want.u - from.u) * ck, feet = from.feet + (want.feet - from.feet) * ck;
      /* podest */
      const pw = u * 0.27, ph = u * 0.07;
      g.save(); g.globalAlpha = clamp((WCAM.head.u - u) / (WCAM.head.u - WCAM.kolor.u), 0, 1);   /* przy zbliżeniu na głowę podest znika, nie ucina go ramka */
      g.fillStyle = P.outline; g.beginPath(); g.ellipse(450, feet + 14, pw + 6, ph + 6, 0, 0, 7); g.fill();
      g.fillStyle = "#B9803F"; g.beginPath(); g.ellipse(450, feet + 14, pw, ph, 0, 0, 7); g.fill();
      g.fillStyle = U.vgrad(feet - ph, feet + ph, "#FBE8BE", "#E2B574"); g.beginPath(); g.ellipse(450, feet, pw, ph, 0, 0, 7); g.fill();
      g.fillStyle = "rgba(60,40,20,0.22)"; g.beginPath(); g.ellipse(450, feet + 2, u * 0.11, u * 0.025, 0, 0, 7); g.fill();
      g.restore();
      /* marynarz: oddech, podskok po zmianie, mrugnięcie */
      const tc = now() - d.changed, hop = tc < 0.6 ? Math.sin(tc * 18) * Math.exp(-tc * 6) : 0, br = Math.sin(now() * 2.4) * 0.012;
      g.save(); g.translate(450, feet); g.scale(1 + hop * 0.09 - br * 0.5, 1 - hop * 0.09 + br); g.translate(-450, -feet);
      drawLook(wLook(d), 450, feet, u, { blink: now() % 3.7 < 0.14 });
      g.restore();
      if (tc < 0.9) U.sparkles(450, feet - u * 0.36, u * 0.26, u * 0.2, 14, "#FFFFFF");
      g.restore();
      kon(); kon = pc() ? blokStart(450, 942 + 456, 450 + (937 - 410) * kW, 1050, kW) : PUSTO;
      /* zakładki */
      const TY = 952, TG = 8, TW = Math.floor((808 - TG * (WTABS.length - 1)) / WTABS.length), TH = 100;
      WTABS.forEach((t, i) => {
        const x = 52 + i * (TW + TG), act = d.tab === t.id, y = act ? TY - 10 : TY;
        g.fillStyle = P.outline; U.rr(x - 5, y - 5, TW + 10, TH + 40, 30); g.fill();
        g.fillStyle = act ? "#F2FAFF" : U.vgrad(y, y + TH, "#9FDCFF", "#56B4F2"); U.rr(x, y, TW, TH + 40, 26); g.fill();
        if (act) U.text(t.label, x + TW / 2, y + 48, 28, P.ink, { max: TW - 16 });
        else U.text(t.label, x + TW / 2, y + 48, 26, "#FFFFFF", { stroke: P.outline, sw: 6, max: TW - 16 });
        hit("wTab" + t.id, x, y - 6, TW, TH + 12, () => {
          if (d.tab === t.id) return;
          d.camFrom = WFULL(d.tab) === WFULL(t.id) ? d.camFrom : d.tab;
          if (WFULL(d.tab) !== WFULL(t.id)) d.camAt = now();
          d.tab = t.id; d.try = null;
        });
      });
      /* siatka przedmiotów */
      const GX = 40, GY = 1052, GW = 820, GH = 640;
      g.fillStyle = P.outline; U.rr(GX - 6, GY - 6, GW + 12, GH + 12, 46); g.fill();
      g.fillStyle = U.vgrad(GY, GY + GH, "#F2FAFF", "#CDEBFF"); U.rr(GX, GY, GW, GH, 40); g.fill();
      const act = WTABS.findIndex((t) => t.id === d.tab), ax = 52 + act * (TW + TG);
      g.fillStyle = "#F2FAFF"; g.fillRect(ax, GY - 8, TW, 14);
      const items = wItems(d.tab), n = items.length, cols = n <= 4 ? 2 : n <= 6 ? 3 : 4, rows = Math.ceil(n / cols);
      const gap = 18, pad = 28, tw = (GW - pad * 2 - gap * (cols - 1)) / cols, th = (GH - pad * 2 - gap * (rows - 1)) / rows;
      items.forEach((it, i) => {
        const row = Math.floor(i / cols), inRow = Math.min(cols, n - row * cols), col = i - row * cols;
        const x = GX + pad + (GW - pad * 2 - (inRow * tw + (inRow - 1) * gap)) / 2 + col * (tw + gap), y = GY + pad + row * (th + gap);
        const trying = d.try && d.try.cat === d.tab && d.try.id === it.id;
        U.tile(x, y, tw, th, { r: 30, tone: it.sel ? P.butter : trying ? P.lilac : null, glow: it.sel ? "#FFE45C" : trying ? "#C9B4FF" : null });
        /* podgląd na własnym marynarzu */
        const look = wLook(d, { cat: d.tab, id: it.id });
        g.save(); U.rr(x + 6, y + 6, tw - 12, th - 12, 26); g.clip();
        const top = rows > 2 ? 12 : 0;                     // przy 3 rzędach pasek na górze na cenę, żeby nie zasłaniała czapki ani głowy
        if (d.tab === "stroj" && rows > 2) { look.czapka = "brak"; drawLook(look, x + tw / 2, y + th - 58, Math.min(1140, (th - 62) / 0.47)); }   // dużo strojów: bez czapki, większy (strój ma być widać)
        else if (WFULL(d.tab)) drawLook(look, x + tw / 2, y + th - 64, Math.min(1140, (th - 82 - top) / 0.56));
        else if (d.tab === "czapka") { const uu = Math.min(1140, tw * 2.3, (th - 64 - top) * 2.35); drawLook(look, x + tw / 2, y + top + (th - 64 - top) * 0.74 + uu * 0.34, uu, null); }   // niżej i mniej: wysokie czapki (pompon, piracki) mieszczą się pod plakietką ceny   // głowa z czapką
        else { const uu = Math.min(1140, tw * 3.3, (th - 64 - top) * 3.4); look.czapka = "brak"; drawLook(look, x + tw / 2, y + top + (th - 64 - top) * 0.6 + uu * 0.34, uu, null); }   // twarz na cały kafel, bez czapki: ucięta czapka zostawiała strzępy w rogu
        g.restore();
        if (!it.owned) { g.fillStyle = "rgba(255,255,255,0.22)"; U.rr(x + 4, y + 4, tw - 8, th - 8, 28); g.fill(); }
        /* podpis i stan */
        g.fillStyle = it.sel ? P.butter[1] : trying ? P.lilac[1] : "#5DB4EC"; U.rr(x + 10, y + th - 56, tw - 20, 46, 23); g.fill();
        U.text(it.name, x + tw / 2, y + th - 32, 25, "#FFFFFF", { stroke: it.sel ? P.butter[2] : trying ? P.lilac[2] : "#2D7FC0", sw: 6, max: tw - 30, drop: false });
        if (it.sel) { g.fillStyle = P.outline; g.beginPath(); g.arc(x + tw - 26, y + 26, 25, 0, 7); g.fill(); g.fillStyle = P.mint[1]; g.beginPath(); g.arc(x + tw - 26, y + 26, 20, 0, 7); g.fill(); I.check(x + tw - 26, y + 26, 14, "#FFFFFF"); }
        else if (it.lock) {
          const fs2 = rows > 2 ? 21 : 24, ph2 = rows > 2 ? 36 : 44, py2 = rows > 2 ? 8 : 12, ic = rows > 2 ? 13 : 15;
          const label = it.lock.price ? String(it.lock.price) : it.lock.rank ? FX.rank(it.lock.rank) : TX("Święta"), lw = U.measure(label, fs2) + (it.lock.price ? 52 : 48);
          U.pill(x + tw - lw - 8, y + py2, lw, ph2, "#FFFFFF", true);
          if (it.lock.price) I.coin(x + tw - lw + 13, y + py2 + ph2 / 2, ic); else I.lock(x + tw - lw + 13, y + py2 + ph2 / 2 - 1, ic);
          U.text(label, x + tw - 8 - (lw - 28) / 2 + 2, y + py2 + ph2 / 2 + 1, fs2, P.ink, { drop: false });
        }
        hit("wIt" + d.tab + it.id, x, y, tw, th, () => {
          d.changed = now();
          if (it.owned) { d.try = null; if (d.tab === "kolor") M.setAvatar(it.id); else M.setLook(d.tab, it.id); }
          else d.try = { cat: d.tab, id: it.id };
        });
      });
      /* przycisk na dole: kup przymierzone albo gotowe */
      const tr = d.try && items.find((it) => it.id === d.try.id && d.try.cat === d.tab && !it.owned);
      if (tr && tr.lock && tr.lock.price) {
        button("wBuy", 170, 1726, 560, 128, P.butter, TX("KUP"), { price: tr.lock.price, size: 54, shine: 2.6, fn: () => {
          const cat = d.tab, price = tr.lock.price;
          if (M.coins < price) { toast(TX("Za mało monet"), FX.missingCoins(price - M.coins), "lock"); return; }
          open("confirm", { name: tr.name, price, cur: "coin", look: { cat, id: tr.id }, fn: () => {      // 24.12, Rafał: garderoba i plakietka też pytają
            if (M.buyLook(cat, tr.id)) { d.try = null; d.changed = now(); env.sfx.coin(); toast(TX("Nowy wygląd!"), FX.inWardrobe(tr.name), "bag"); }
          } });
        } });
      } else if (tr) {
        button("wLocked", 170, 1726, 560, 128, P.grey, tr.lock.rank ? FX.fromRank(tr.lock.rank) : TX("Z EVENTU ŚWIĄT"), { size: 44, sub: TX(tr.lock.rank ? "Zdobywaj exp, wygrywając poziomy" : "Wraca w kolejne święta") });
      } else button("wDone", 170, 1726, 560, 128, P.mint, TX("GOTOWE"), { size: 56, fn: () => close(s) });
      kon();
      g.restore();
    }

    /* ---------- EDYCJA PLAKIETKI (21.12) ----------
       Podgląd na górze, zakładki: nick (dwa słowa ze strzałkami i kostka), tło i ramka (przymierz, potem kup jak w szafie),
       tytuł (ranga albo nazwa odznaki od złotego stopnia; nie do kupienia). */
    const PTABS = [{ id: "nick", label: TX("Nick") }, { id: "bg", label: TX("Tło") }, { id: "frame", label: TX("Ramka") }, { id: "title", label: TX("Tytuł") }];
    SCREENS.plate = (s) => {
      const g = c(), d = s.data, k = clamp(since(s) / 0.3, 0, 1);
      if (!d.tab) { d.tab = "nick"; d.changed = -10; }
      pageBg(1);                                         // tło jak pod Profilem: od razu pełne, wjeżdża tylko zawartość (bez podwójnej klatki, Rafał 21.12)
      belowSafe(() => plateBody(s, g, d, k), true);
    };
    function plateBody(s, g, d, k) {
      const slide = (1 - easeOut(k)) * 60, SL = window.Slowa, lang = window.I18N.lang, PL = M.plate();
      g.save(); g.translate(0, slide); g.globalAlpha = easeOut(k);
      naglowek("pBack", TX("PLAKIETKA"), 356, s);
      coinsPill();
      /* podgląd: przymierzane tło albo ramka; podskok po zmianie */
      const tr = d.try && d.try.cat === d.tab ? d.try : null, over = tr ? { [tr.cat]: tr.id } : {};
      const tc = now() - d.changed, hop = tc < 0.5 ? Math.sin(tc * 16) * Math.exp(-tc * 6) : 0;
      const kP = pc() ? clamp(Math.min(1640 / 1412, ((view().x1 - view().x0) * 0.93) / 2260), 0.5, 1.2) : 1, kL = kP * 1.72;      // komputer: wielka plakietka po lewej, wybór po prawej
      let kon = pc() ? blokStart(450, 300, 450 - (1130 - 390 * 1.72) * kP, 1050, kL) : PUSTO;
      if (pc()) U.rays(450, 300, 520, "rgba(255,255,255,0.2)", 18, 0.12);
      g.save(); g.translate(450, 300); g.scale(1 + hop * 0.04, 1 - hop * 0.04); g.translate(-450, -300);
      drawPlate(60, 200, 780, over);
      g.restore();
      if (tc < 0.8) U.sparkles(450, 300, 380, 90, 12, "#FFFFFF");
      kon(); kon = pc() ? blokStart(450, 442 + 706, 450 + (1130 - 410) * kP, 1050, kP) : PUSTO;
      /* zakładki */
      const TY = 452, TG = 10, TW = Math.floor((808 - TG * (PTABS.length - 1)) / PTABS.length), TH = 96;
      PTABS.forEach((t, i) => {
        const x = 52 + i * (TW + TG), act = d.tab === t.id, y = act ? TY - 10 : TY;
        g.fillStyle = P.outline; U.rr(x - 5, y - 5, TW + 10, TH + 40, 30); g.fill();
        g.fillStyle = act ? "#F2FAFF" : U.vgrad(y, y + TH, "#9FDCFF", "#56B4F2"); U.rr(x, y, TW, TH + 40, 26); g.fill();
        if (act) U.text(t.label, x + TW / 2, y + 46, 30, P.ink, { max: TW - 16 });
        else U.text(t.label, x + TW / 2, y + 46, 28, "#FFFFFF", { stroke: P.outline, sw: 6, max: TW - 16 });
        hit("pTab" + t.id, x, y - 6, TW, TH + 12, () => { if (d.tab !== t.id) { d.tab = t.id; d.try = null; env.sfx.pop(); } });
      });
      const GX = 40, GY = 548, GW = 820, GH = 1140;
      g.fillStyle = P.outline; U.rr(GX - 6, GY - 6, GW + 12, GH + 12, 46); g.fill();
      g.fillStyle = U.vgrad(GY, GY + GH, "#F2FAFF", "#CDEBFF"); U.rr(GX, GY, GW, GH, 40); g.fill();
      const act = PTABS.findIndex((t) => t.id === d.tab), ax = 52 + act * (TW + TG);
      g.fillStyle = "#F2FAFF"; g.fillRect(ax, GY - 8, TW, 14);
      const changed = () => { d.changed = now(); env.sfx.pop(); };
      if (d.tab === "nick" && SL) {
        /* dwa bębny słów: strzałki góra/dół, sąsiednie słowa blado; po hiszpańsku rzeczownik pierwszy (jak w nicku) */
        const kn = pc() ? blokStart(0, 0, 0, 140, 1) : PUSTO;
        U.text(TX("Złóż nick z dwóch słów"), 450, GY + 64, 34, P.ink, { max: 740 });
        const cols = [{ key: "adj", n: SL.nAdj, word: (i) => SL.adj(i, lang, PL.noun) }, { key: "noun", n: SL.nNoun, word: (i) => SL.noun(i, lang) }];
        if (lang === "es") cols.reverse();
        cols.forEach((col, ci) => {
          const cx = ci ? 670 : 230, cur = PL[col.key], set = (v) => { const a = col.key === "adj" ? v : PL.adj, n = col.key === "noun" ? v : PL.noun; if (M.setNick(a, n)) changed(); };
          const step = (dv) => set((cur + dv + col.n) % col.n);
          g.fillStyle = "#D6EFFF"; U.rr(cx - 165, GY + 104, 330, 600, 34); g.fill();
          for (const dv of [-2, -1, 1, 2]) {
            const wy = GY + 400 + (Math.abs(dv) === 1 ? dv * 96 : dv * 88);
            g.save(); g.globalAlpha = Math.abs(dv) === 1 ? 0.75 : 0.35;
            U.text(col.word((cur + dv + col.n) % col.n), cx, wy, Math.abs(dv) === 1 ? 30 : 26, "#6F7FB2", { weight: 800, max: 300 });
            g.restore();
            if (Math.abs(dv) === 1) hit("pW" + col.key + dv, cx - 160, wy - 44, 320, 88, () => step(dv));
          }
          g.fillStyle = P.outline; U.rr(cx - 158, GY + 352, 316, 96, 48); g.fill();
          g.fillStyle = U.vgrad(GY + 357, GY + 443, P.mint[0], P.mint[1]); U.rr(cx - 153, GY + 357, 306, 86, 43); g.fill();
          U.text(col.word(cur), cx, GY + 402, 40, "#FFFFFF", { stroke: P.outline, sw: 8, drop: false, max: 276 });
          /* strzałki */
          for (const dv of [-1, 1]) roundButton("pArr" + col.key + dv, cx, GY + 400 + dv * 262, 40, P.sky, (x, y) => { g.save(); g.translate(x, y); g.rotate(dv < 0 ? -Math.PI / 2 : Math.PI / 2); I.play(0, 0, 26, "#FFFFFF"); g.restore(); }, () => step(dv));
        });
        /* kostka: losowy nick */
        const dx = 450, dy = GY + 400, roll = now() - (d.rolled || -10), rot = roll < 0.5 ? (1 - roll / 0.5) * Math.PI * 2 : 0;
        g.save(); g.translate(dx, dy); g.rotate(rot);
        g.fillStyle = P.outline; U.rr(-44, -44, 88, 88, 22); g.fill();
        g.fillStyle = U.vgrad(-38, 38, "#FFFFFF", "#DCE8FF"); U.rr(-38, -38, 76, 76, 18); g.fill();
        g.fillStyle = P.outline; for (const [px, py] of [[-17, -17], [17, 17], [0, 0], [17, -17], [-17, 17]]) { g.beginPath(); g.arc(px, py, 6.5, 0, 7); g.fill(); }
        g.restore();
        U.text(TX("losuj"), dx, dy + 72, 26, P.ink, { weight: 900 });
        hit("pDice", dx - 46, dy - 50, 92, 140, () => {
          let a, n;
          do { a = Math.floor(Math.random() * SL.nAdj); n = Math.floor(Math.random() * SL.nNoun); } while (a === PL.adj && n === PL.noun);
          if (M.setNick(a, n)) { d.rolled = now(); changed(); }
        });
        U.text(TX("Tylko gotowe słowa, bez wpisywania."), 450, GY + 790, 26, P.ink2, { weight: 800, max: 740 });
        kn();
      } else if (d.tab === "bg" || d.tab === "frame") {
        /* sześć wierszy: mała plakietka z tym tłem albo ramką, nazwa i cena */
        const items = M.plateItems(d.tab), rowH = 176;
        items.forEach((it, i) => {
          const y = GY + 24 + i * (rowH + 8), x = GX + 24, w = GW - 48, trying = tr && tr.id === it.id;
          U.tile(x, y, w, rowH, { r: 30, tone: it.sel ? P.butter : trying ? P.lilac : null, glow: it.sel ? "#FFE45C" : trying ? "#C9B4FF" : null });
          drawPlate(x + 30, y + 34, 440, { [d.tab]: it.id, still: true });
          U.text(it.name, x + 500, y + (it.lock ? 62 : rowH / 2), 32, P.ink, { align: "left", max: w - 530 });
          if (it.sel) { const cx = x + w - 46, cy = y + rowH / 2; g.fillStyle = P.outline; g.beginPath(); g.arc(cx, cy, 28, 0, 7); g.fill(); g.fillStyle = P.mint[1]; g.beginPath(); g.arc(cx, cy, 23, 0, 7); g.fill(); I.check(cx, cy, 16, "#FFFFFF"); }
          else if (it.lock) {
            const label = String(it.lock.price), lw = U.measure(label, 28) + 66;
            U.pill(x + 500, y + 96, lw, 52, "#FFFFFF", true);
            I.coin(x + 528, y + 122, 17);
            U.text(label, x + 500 + 40 + (lw - 40) / 2, y + 123, 28, P.ink, { drop: false });
          }
          hit("pIt" + d.tab + it.id, x, y, w, rowH, () => {
            d.changed = now();
            if (it.owned) { d.try = null; M.setPlate(d.tab, it.id); env.sfx.pop(); }
            else d.try = { cat: d.tab, id: it.id };
          });
        });
      } else if (d.tab === "title") {
        /* tytuły: ranga i nazwy odznak (złoty stopień odblokowuje); dwie kolumny */
        const items = M.plateTitles(), cols = 2, rows = Math.ceil(items.length / 2), gap = 12, rowH = Math.min(112, Math.floor((GH - 84 - 16) / rows) - gap + 2), tw = (GW - 48 - gap) / cols;
        U.text(TX("Złota odznaka odblokowuje jej nazwę jako tytuł"), 450, GY + 46, 25, P.ink2, { weight: 800, max: 760 });
        items.forEach((it, i) => {
          const x = GX + 24 + (i % cols) * (tw + gap), y = GY + 84 + Math.floor(i / cols) * (rowH + gap - 2);
          U.tile(x, y, tw, rowH, { r: 28, tone: it.sel ? P.butter : null, glow: it.sel ? "#FFE45C" : null });
          if (!it.owned) { g.fillStyle = "rgba(220,228,240,0.6)"; U.rr(x + 4, y + 4, tw - 8, rowH - 8, 24); g.fill(); }
          U.text(it.name, x + 24, y + (it.owned ? rowH / 2 : 40), 28, it.owned ? P.ink : "#8C97B8", { align: "left", max: tw - 90 });
          if (!it.owned && it.lock) U.text(it.about + ": " + it.lock.badge, x + 24, y + 78, 21, "#8C97B8", { align: "left", weight: 800, max: tw - 90 });
          if (it.sel) { const cx = x + tw - 40, cy = y + rowH / 2; g.fillStyle = P.outline; g.beginPath(); g.arc(cx, cy, 24, 0, 7); g.fill(); g.fillStyle = P.mint[1]; g.beginPath(); g.arc(cx, cy, 19, 0, 7); g.fill(); I.check(cx, cy, 13, "#FFFFFF"); }
          else if (!it.owned) I.lock(x + tw - 40, y + rowH / 2 - 4, 18);
          hit("pT" + it.id, x, y, tw, rowH, () => {
            if (it.owned) { if (M.setTitle(it.id)) changed(); }
            else toast(TX("Tytuł zablokowany"), FX.titleLock(it.name), "lock");
          });
        });
      }
      /* przycisk na dole: kup przymierzone albo gotowe */
      const it = tr && M.plateItems(tr.cat).find((x) => x.id === tr.id && !x.owned);
      if (it) {
        button("pBuy", 170, 1726, 560, 128, P.butter, TX("KUP"), { price: it.lock.price, size: 54, shine: 2.6, fn: () => {
          const price = it.lock.price;
          if (M.coins < price) { toast(TX("Za mało monet"), FX.missingCoins(price - M.coins), "lock"); return; }
          open("confirm", { name: it.name, price, cur: "coin", plate: { [tr.cat]: it.id }, fn: () => {
            if (M.buyPlate(tr.cat, it.id)) { d.try = null; d.changed = now(); env.sfx.coin(); toast(TX("Nowa plakietka!"), it.name, "bag"); }
          } });
        } });
      } else button("pDone", 170, 1726, 560, 128, P.mint, TX("GOTOWE"), { size: 56, fn: () => close(s) });
      kon();
      g.restore();
    }

    /* ---------- KAJUTA (21.12) ----------
       Pokój marynarza: drewniane ściany, iluminator z morzem, półki z trofeami (odznaki gracza), marynarz z szafy na dywanie.
       Stuknięcie w marynarza: podskok z dymkiem, obrót, taniec, łaskotki (po kolei). Piłkę przeciąga się palcem i rzuca;
       zwierzak z szafy leci (papuga, mewa) albo biegnie bokiem (krab) po piłkę i odnosi ją marynarzowi. Bez kar i bez stanu w zapisie. */
    const CAB_TEL = { SX: 20, SY: 200, SW: 860, SH: 1460, FX: 0.93, FEET: 1335, U: 740, BALL_R: 40, BALL_Y: 1478 };
    let CAB = CAB_TEL;
    /* tło assets/kajuta_tlo.webp (21.12, grafiki_event/kajuta/kajuta_e_x2.jpg): wymiary i miejsca w pikselach obrazka.
       glass = środek i promień wyciętej szyby, shelfX = prawy koniec półek (przed latarnią), shelves = blat półek, rug = środek dywanu */
    const CAB_BALL_DIR = -1;  // klatka k = piłka obrócona o k·15° w lewo (sprawdzone porównaniem pikseli), więc obrót w prawo bierze klatki od końca
    const CAB_IMG_TEL = { plik: "kajuta_tlo", w: 1696, h: 2528, glass: [1319, 791, 227], shelfX: 790, shelves: [745, 1035], rug: [848, 1900] };
    /* komputer: ta sama kajuta poszerzona (assets/pc_kajuta.webp z grafiki_event/kajuta/kajuta_pc_x2.jpg), wypełnia całe okno; półki lekko pochyłe: [y z lewej, y z prawej] */
    const CAB_IMG_PC = { plik: "pc_kajuta", w: 1376, h: 768, glass: [842.5, 248.5, 74.5], shelfX0: 262, shelfX: 704, shelves: [219, 330], shelves2: [234, 323], rug: [688, 600] };
    let CAB_IMG = CAB_IMG_TEL;
    function cabUklad() {
      if (!pc()) { CAB = CAB_TEL; CAB_IMG = CAB_IMG_TEL; return; }
      const v = view(), vw = v.x1 - v.x0, sc = Math.max(vw / 1376, H / 768), top = Math.min(0, (H - 768 * sc) * 0.7);      // jak background-size: cover, dywan na środku okna
      CAB_IMG = CAB_IMG_PC;
      CAB = { SX: v.x0, SY: top, SW: vw, SH: 768 * sc, FX: 0.5, FEET: Math.min(1590, top + 625 * sc), U: 1140, BALL_R: 60, BALL_Y: Math.min(1690, top + 672 * sc) };
    }
    /* widok za szybą: horyzont kołysze się z falą, chmury, wysepki i fale płyną w lewo (płyniemy w prawo),
       co kilkanaście sekund mija nas łódź z gry w innym kolorze niż łódź gracza, nad wodą mewy */
    function cabWindow(g, cx, cy, r, t) {
      const roll = Math.sin(t * 0.75) * 0.06, heave = Math.sin(t * 0.75 + 1.2) * 7, R2 = r * 1.6, hz = 6;
      g.save(); g.beginPath(); g.arc(cx, cy, r, 0, 7); g.clip();
      g.save(); g.translate(cx, cy + heave); g.rotate(roll);
      g.fillStyle = U.vgrad(-R2, hz, "#56BEFF", "#D6F4FF"); g.fillRect(-R2, -R2, R2 * 2, R2 + hz);
      g.fillStyle = "rgba(255,246,200,0.5)"; g.beginPath(); g.arc(-r * 0.42, -r * 0.5, 40, 0, 7); g.fill();
      g.fillStyle = "#FFF2A8"; g.beginPath(); g.arc(-r * 0.42, -r * 0.5, 25, 0, 7); g.fill();
      g.fillStyle = "rgba(255,255,255,0.95)";
      for (let i = 0; i < 3; i++) {
        const W = R2 * 2 + 120, x = (((i * 190 - t * (8 + i * 3)) % W) + W) % W - W / 2, y = -r * 0.66 + i * 30, k = 0.75 + i * 0.15;
        g.beginPath(); g.arc(x, y, 15 * k, 0, 7); g.arc(x + 20 * k, y - 9 * k, 20 * k, 0, 7); g.arc(x + 42 * k, y, 14 * k, 0, 7); g.rect(x, y - 2, 42 * k, 16 * k); g.fill();
      }
      g.fillStyle = U.vgrad(hz, R2, "#3AA6EE", "#1660B8"); g.fillRect(-R2, hz, R2 * 2, R2);
      /* wysepka daleko na horyzoncie (na zmianę palma i skałka z mewami) */
      { const per = 24, k = t / per, n = Math.floor(k), p = k - n, ISL = ["dek_palma", "dek_skalka"], im = pic(ISL[n % 2]);
        if (im) { const w = 78, h = (w * im.height) / im.width; g.drawImage(im, R2 * 0.95 - p * R2 * 1.9 - w / 2, hz - h * 0.62, w, h); } }
      const wave = (col, y0, amp, fr, sp) => {
        const path = () => { g.beginPath(); for (let x = -R2; x <= R2; x += 5) g.lineTo(x, y0 + Math.sin((x + t * sp) * fr) * amp + Math.sin((x + t * sp * 0.6) * fr * 2.3 + 1) * amp * 0.35); };
        g.fillStyle = col; path(); g.lineTo(R2, R2); g.lineTo(-R2, R2); g.fill();
        g.strokeStyle = "rgba(255,255,255,0.45)"; g.lineWidth = 3; path(); g.stroke();
      };
      wave("#3AA2EC", hz + 14, 3, 0.07, 16);
      /* łódź, która nas mija: 13 s przejazdu, 4 s przerwy, na zmianę w lewo i w prawo */
      { const D = window.DOM_LODZ, per = 17, k = (t + 9) / per, n = Math.floor(k), p = ((k - n) * per) / 13;
        if (D && p < 1) {
          const cols = Object.keys(D.frames).filter((c) => c !== M.state.avatar), col = cols[n % cols.length], im = pic("dom_lodz_" + col);
          if (im) {
            const q = D.frames[col][0], dir = n % 2 ? 1 : -1, s = 0.17, x = dir * (-R2 * 0.8 + p * R2 * 1.6), y = hz + 40 + Math.sin(t * 2.1) * 3;
            g.save(); g.translate(x, y); g.rotate(Math.sin(t * 1.7 + 1) * 0.05); g.scale(dir * s, s);
            g.drawImage(im, q[0], q[1], q[2], q[3], -q[4], -q[5], q[2], q[3]); g.restore();
          }
        } }
      wave("#2A8EE0", hz + 40, 5, 0.055, 30);
      wave("#1F7AD0", hz + 66, 7, 0.048, 46);
      wave("#1766BC", hz + 96, 9, 0.042, 64);
      /* mewy */
      g.strokeStyle = "#2C3A6B"; g.lineWidth = 3.5; g.lineCap = "round";
      for (let i = 0; i < 2; i++) {
        const per = 10 + i * 5, p = ((t + i * 6) % per) / per, x = R2 * 0.85 - p * R2 * 1.7, y = -r * 0.28 - i * 26 + Math.sin(t * 1.3 + i) * 6, f = Math.sin(t * 8 + i * 2);
        g.beginPath(); g.moveTo(x - 11, y - 3 - f * 6); g.quadraticCurveTo(x - 4, y - 7, x, y); g.quadraticCurveTo(x + 4, y - 7, x + 11, y - 3 - f * 6); g.stroke();
      }
      g.restore();
      /* szkło: cień przy ramie i odblask (nie kołyszą się z morzem) */
      const sh = g.createRadialGradient(cx, cy, r * 0.62, cx, cy, r); sh.addColorStop(0, "rgba(10,40,90,0)"); sh.addColorStop(1, "rgba(10,40,90,0.3)");
      g.fillStyle = sh; g.fillRect(cx - r, cy - r, r * 2, r * 2);
      g.fillStyle = "rgba(255,255,255,0.22)"; g.beginPath(); g.ellipse(cx - r * 0.38, cy - r * 0.42, r * 0.42, r * 0.16, -0.75, 0, 7); g.fill();
      g.restore();
    }
    const CAB_SEA = ["Ląd na horyzoncie!", "Ale fale!", "Płynie łódka!", "Widzę mewy!"].map(TX);
    const CAB_HELLO = ["Ahoj, kapitanie!", "Gotowy do rejsu!", "Ładna dziś pogoda!", "Hej, to łaskocze!", "Płyniemy dalej?"].map(TX);
    function cabPetFrame(id) { const SZ = window.SZAFA; return SZ && SZ.frames["zwierzak_" + id]; }
    /* środek zwierzaka na ramieniu (w układzie strony) dla stóp marynarza fx, fy */
    function cabPetHome(id, fx, fy) {
      const f = cabPetFrame(id), k = CAB.U / window.SZAFA.ppu;
      return { x: fx + (-f[4] + f[2] / 2) * k, y: fy + (-f[5] + f[3] / 2) * k };
    }
    function cabDrawPet(id, cx, cy, o) {
      const f = cabPetFrame(id), g = c(), img = env.szafaImg && env.szafaImg(); if (!f || !img) return;
      const k = CAB.U / window.SZAFA.ppu, w = f[2] * k, h = f[3] * k;
      g.save(); g.translate(cx, cy + h / 2); g.rotate(o.rot || 0); g.scale((o.flip ? -1 : 1) * (o.sx || 1), o.sy || 1);
      g.drawImage(img, f[0], f[1], f[2], f[3], -w / 2, -h, w, h);
      g.restore();
    }
    SCREENS.cabin = (s) => {
      cabUklad();
      const g = c(), d = s.data, k = clamp(since(s) / 0.3, 0, 1);
      if (!d.init) {
        d.init = true; d.react = 0; d.reactAt = -10; d.reactKind = -1; d.bubble = null; d.last = now();
        d.ball = { x: pc() ? -130 : 230, y: CAB.BALL_Y, vx: 0, vy: 0, rot: 0, held: false, hist: [] };
        d.pet = { mode: "home", x: 0, y: 0, t: 0 }; d.happyAt = -10; d.hearts = [];
      }
      pageBg(1);                                         // tło jak pod Profilem: od razu pełne, wjeżdża tylko zawartość (bez podwójnej klatki, Rafał 21.12)
      belowSafe(() => cabinBody(s, g, d, k), true);
    };
    function cabinBody(s, g, d, k) {
      const t = now(), dt = clamp(t - d.last, 0, 0.05); d.last = t;
      const ht = HT, toLocal = (px, py) => ({ x: (px - ht.dx) / ht.k, y: (py - ht.dy) / ht.k });
      const { SX, SY, SW, SH, FEET, U: UU, BALL_R, BALL_Y } = CAB;
      const CX = Math.round(SX + (SW - CAB_IMG.w * (SH / CAB_IMG.h)) * CAB.FX + CAB_IMG.rug[0] * (SH / CAB_IMG.h));   // marynarz na środku dywanu
      const L = M.look(), petId = L.zwierzak && L.zwierzak !== "brak" && cabPetFrame(L.zwierzak) ? L.zwierzak : null;
      const slide = (1 - easeOut(k)) * 60;
      g.save(); g.translate(0, slide); g.globalAlpha = easeOut(k);
      const szer = pc();
      if (!szer) { naglowek("cBack", TX("KAJUTA"), 360, s); coinsPill(); }
      /* ---- scena: tło kajuty z modelu obrazów (zabawkowe 3D jak port na ekranie głównym), szyba iluminatora wycięta;
         za szybą żywe morze widziane z płynącego statku ---- */
      const bgIm = pic(CAB_IMG.plik), sc = SH / CAB_IMG.h, ox = SX + (SW - CAB_IMG.w * sc) * CAB.FX;
      const ip = (x, y) => [ox + x * sc, SY + y * sc];
      if (!szer) { g.fillStyle = P.outline; U.rr(SX - 8, SY - 8, SW + 16, SH + 16, 54); g.fill(); }
      g.save(); if (szer) { g.beginPath(); g.rect(SX, -100, SW, H + 200); } else U.rr(SX, SY, SW, SH, 48); g.clip();
      { const [wx, wy] = ip(CAB_IMG.glass[0], CAB_IMG.glass[1]); cabWindow(g, wx, wy, CAB_IMG.glass[2] * sc + 8, t); }
      if (bgIm) g.drawImage(bgIm, ox, SY, CAB_IMG.w * sc, SH);
      else { g.fillStyle = U.vgrad(SY, SY + SH, "#F0BE80", "#C98B50"); g.fillRect(SX, SY, SW, SH); }
      /* półki z trofeami: odznaki gracza (zdobyty stopień = medal w jego kolorze, brak = pusty zarys) */
      const bl = M.badges(), won = bl.filter((b) => b.tier > 0).length, shelfX = ip(CAB_IMG.shelfX, 0)[0], SHF = M.shelf();
      const polL = szer ? ip(CAB_IMG.shelfX0, 0)[0] : SX;
      { const trofea = szer ? blokStart(shelfX, ip(0, CAB_IMG.shelves[0])[1] - 112, shelfX, ip(0, CAB_IMG.shelves[0])[1] - 160, 1.4) : PUSTO;
        const ly = ip(0, CAB_IMG.shelves[0])[1] - 112, pw = U.measure(TX("Ustaw"), 26) + 40, px = szer ? shelfX + (polL - shelfX) / 1.4 + 30 + U.measure(TX("Trofea") + "  " + won + " / " + bl.length, 32) : shelfX - pw - 6;
        U.text(TX("Trofea") + "  " + won + " / " + bl.length, szer ? shelfX + (polL - shelfX) / 1.4 + 10 : SX + 40, ly, 32, "#FFFFFF", { align: "left", stroke: "#7A4520", sw: 8, max: szer ? 400 : px - SX - 56 });
        const dn = isDown("cShelf") ? 3 : 0;
        g.fillStyle = P.outline; U.rr(px - 4, ly - 26, pw + 8, 56, 28); g.fill();
        g.fillStyle = U.vgrad(ly - 22, ly + 26, "#FFFFFF", "#FFE9B8"); U.rr(px, ly - 22 + dn, pw, 48 - dn, 24); g.fill();
        U.text(TX("Ustaw"), px + pw / 2, ly + 2 + dn, 26, P.ink, { drop: false });
        hit("cShelf", px - 10, ly - 36, pw + 20, 76, () => open("shelf")); trofea(); }
      /* 10 miejsc, 5 na półce; wybrane przez gracza albo samo (najwyższe stopnie najpierw), wolne miejsca puste */
      const perRow = M.SHELF_MAX / 2, gap = szer ? (shelfX - polL) / perRow : (shelfX - SX - 34) / perRow, slots = SHF.ids.map((id) => bl.find((b) => b.id === id));
      CAB_IMG.shelves.forEach((iy, r) => {
        for (let i = 0; i < perRow; i++) {
          const b = slots[r * perRow + i], cx = (szer ? polL : SX + 20) + gap * (i + 0.5), R = Math.min(szer ? 58 : 28, gap * 0.4),
            sy = szer ? ip(0, iy + (CAB_IMG.shelves2[r] - iy) * ((i + 0.5) / perRow))[1] + 6 : ip(0, iy)[1], cy = sy - R - 3;
          if (!b) continue;
          g.fillStyle = "rgba(70,35,10,0.28)"; g.beginPath(); g.ellipse(cx + 3, sy, R * 0.9, 5, 0, 0, 7); g.fill();
          shelfMedal(b, cx, cy, R, d.trophy === b.id ? Math.sin((t - d.trophyAt) * 18) * Math.exp(-(t - d.trophyAt) * 4) * 0.4 : 0);
          hit("cTr" + b.id, cx - gap / 2, cy - R - 8, gap, R * 2 + 16, () => { d.trophy = b.id; d.trophyAt = now(); toast(b.name, b.tier ? TIER_NAME[b.tier] + " • " + b.about : FX.trophyLock(b.about), b.tier ? "check" : "lock"); });
        }
      });
      /* ---- marynarz: chodzi po kajucie i obraca się w 3D (warstwy z 16 stron), reaguje na stuknięcie ----
         Reakcje po kolei: podskok z dymkiem, obrót 360°, taniec z obrotami, salto, spacer do iluminatora, łaskotki.
         Sam z siebie co kilka sekund: przechadzka, wyjrzenie przez iluminator albo rozejrzenie się. */
      const look = wLook({}), turnOK = !!(env.obrotReady && env.obrotReady(look.color, look));
      if (d.mx === undefined) { d.mx = CX; d.yaw = 0; d.yawTo = 0; d.walk = null; d.idleAt = t + 5; }
      const rt = t - d.reactAt, rk = d.reactKind, WIN_X = Math.round(ip(CAB_IMG.glass[0], 0)[0]) - 20;
      const minMX = szer ? Math.max(-330, SX + 200) : SX + 150, maxMX = szer ? Math.min(1230, SX + SW - 200) : SX + SW - 150;
      const busy = (rk === 0 && rt < 0.7) || (rk === 1 && rt < 1) || (rk === 2 && rt < 2.4) || (rk === 3 && rt < 0.85) || (rk === 5 && rt < 1);
      /* spacer: najpierw obrót w stronę celu, potem kroki; po dojściu: przy iluminatorze patrzy na morze, potem wraca przodem */
      const W_ = d.walk;
      if (W_ && !busy) {
        if (W_.phase === "go") {
          const dir = W_.x > d.mx ? 1 : -1; d.yawTo = dir > 0 ? 90 : 270;
          if (Math.abs(((d.yaw - d.yawTo + 540) % 360) - 180) < 25) {
            const st = 190 * dt; if (Math.abs(W_.x - d.mx) <= st) { d.mx = W_.x; W_.phase = W_.then || "face"; W_.at = t; } else d.mx += dir * st;
          }
        } else if (W_.phase === "window") {
          d.yawTo = 180;
          if (!W_.said && t - W_.at > 0.6) { W_.said = true; d.bubble = { text: CAB_SEA[Math.floor(Math.random() * CAB_SEA.length)], t: now() }; }
          if (t - W_.at > 3) { d.walk = { phase: "go", x: CX, then: "face" }; }
        } else if (W_.phase === "face") { d.yawTo = 0; if (Math.abs(((d.yaw + 540) % 360) - 180) < 2) { d.walk = null; d.idleAt = t + 6 + Math.random() * 6; } }
      }
      /* sam z siebie, gdy nic się nie dzieje */
      if (!d.walk && !busy && t > d.idleAt && d.pet.mode === "home" && !d.ball.held && turnOK) {
        const r = Math.random();
        if (r < 0.4) d.walk = { phase: "go", x: WIN_X, then: "window" };
        else if (r < 0.75) d.walk = { phase: "go", x: Math.round(minMX + Math.random() * (maxMX - minMX)), then: "face" };
        else { d.reactKind = 2; d.reactAt = now(); d.react = 3; }
        d.idleAt = t + 8;
      }
      /* obrót: płynnie najkrótszą drogą (600°/s); przy aporcie patrzy w stronę piłki */
      if (!d.walk && d.pet.mode !== "home" && !busy) d.yawTo = d.ball.x > d.mx ? 45 : 315;
      else if (!d.walk && !busy && d.pet.mode === "home") d.yawTo = 0;
      { const diff = ((d.yawTo - d.yaw + 540) % 360) - 180, st = 600 * dt; d.yaw = Math.abs(diff) <= st ? d.yawTo : d.yaw + Math.sign(diff) * st; d.yaw = (d.yaw + 360) % 360; }
      let yaw = d.yaw;
      let sx = 1, sy = 1, rot = 0, lift = 0, pv = 0;   // pv: wysokość punktu obrotu nad stopami (salto kręci się wokół brzucha)
      const br = Math.sin(t * 2.4) * 0.012; sx -= br * 0.5; sy += br;
      if (d.walk && d.walk.phase === "go" && Math.abs(((d.yaw - d.yawTo + 540) % 360) - 180) < 25) { lift = Math.abs(Math.sin(t * 11)) * 12; rot = Math.sin(t * 11) * 0.05; }   // kaczy chód
      if (rk === 0 && rt < 0.7) { const hop = Math.sin(Math.min(rt / 0.5, 1) * Math.PI); lift = hop * 60; sx += (rt < 0.1 ? 0.08 : 0) - hop * 0.04; sy += hop * 0.05; }
      if (rk === 1 && rt < 1) {   /* obrót 360° w 3D z małym podskokiem */
        const p = clamp(rt / 0.9, 0, 1), e = p * p * (3 - 2 * p); yaw = d.yaw + e * 360; lift = Math.sin(p * Math.PI) * 40;
      }
      if (rk === 2 && rt < 2.4) { const w = Math.sin(rt * Math.PI * 3); rot = w * 0.1; lift = Math.abs(w) * 18; yaw = (w * 45 + 360) % 360; }
      if (rk === 3 && rt < 0.85) {   /* salto w powietrzu */
        const p = clamp((rt - 0.1) / 0.7, 0, 1); pv = UU * 0.3; lift = Math.sin(p * Math.PI) * 200; rot = p * p * (3 - 2 * p) * Math.PI * 2;
        if (rt < 0.1) { sy -= Math.sin((rt / 0.1) * Math.PI) * 0.08; sx += Math.sin((rt / 0.1) * Math.PI) * 0.06; }   // przysiad przed wybiciem
      }
      if (rk === 5 && rt < 1.0) { const w = Math.sin(rt * 40) * Math.exp(-rt * 3); sx += w * 0.06; sy -= w * 0.06; }
      const happy = t - d.happyAt < 1.2; if (happy && rk < 0) lift = Math.abs(Math.sin((t - d.happyAt) * 9)) * 28;
      if (!turnOK) yaw = 0;
      const ysnap = (((Math.round(yaw / 22.5) * 22.5) % 360) + 360) % 360, front = ysnap === 0;
      const MX = d.mx;
      g.fillStyle = "rgba(20,30,80,0.25)"; g.beginPath(); g.ellipse(MX, FEET + 4, UU * 0.19 - lift * 0.5, UU * 0.035, 0, 0, 7); g.fill();
      g.save(); g.translate(MX, FEET - lift - pv); g.rotate(rot); g.scale(sx, sy); g.translate(-MX, -(FEET - pv));
      const petHome = petId && d.pet.mode === "home";
      /* przodem zwierzak rysowany osobno (kołysze się na ramieniu); obrócony: jego warstwa obraca się razem z postacią */
      drawLook(front || !petHome ? Object.assign({}, look, { zwierzak: "brak" }) : look, MX, FEET, UU, { yaw: ysnap, blink: t % 3.9 < 0.14 || (rk === 5 && rt < 1) });
      g.restore();
      if (rk === 2 && rt < 2.4) for (let i = 0; i < 3; i++) { const p = ((rt * 0.8 + i / 3) % 1); g.save(); g.globalAlpha = 1 - p; U.text("♪", MX - 180 + i * 180, FEET - UU * 0.5 - p * 160, 54, ["#FF8CC6", "#5FE08A", "#FFC93D"][i], { stroke: P.outline, sw: 6, drop: false }); g.restore(); }
      if (((rk === 1 || rk === 3) && rt < 0.9) || (happy && t - d.happyAt < 0.9)) U.sparkles(MX, FEET - UU * 0.26, 240, 190, 10, "#FFFFFF");
      hit("cSailor", MX - UU * 0.243, FEET - UU * 0.6, UU * 0.486, UU * 0.6 + 12, () => {
        const kinds = turnOK ? [0, 1, 2, 3, 4, 5] : [0, 2, 3, 5];
        const kind = kinds[d.react % kinds.length]; d.react++;
        if (kind === 4) { d.walk = { phase: "go", x: WIN_X, then: "window" }; d.reactKind = -1; d.bubble = { text: TX("Zobaczmy, co słychać!"), t: now() }; env.sfx.hop(); return; }
        d.walk = null; d.yawTo = 0; d.reactKind = kind; d.reactAt = now(); d.idleAt = now() + 8;
        if (kind === 0) { d.bubble = { text: CAB_HELLO[Math.floor(Math.random() * CAB_HELLO.length)], t: now() }; env.sfx.hop(); }
        else if (kind === 5) d.bubble = { text: TX("Hi hi, łaskocze!"), t: now() };
        else if (kind === 2) d.bubble = { text: TX("Taniec marynarza!"), t: now() };
        else { d.bubble = null; env.sfx.hop(); }   // obrót i salto lecą przez miejsce dymka
      });
      /* ---- piłka: przeciąganie, rzut, odbicia ---- */
      const B = d.ball, P_ = d.pet, minX = SX + BALL_R + 6, maxX = SX + SW - BALL_R - 6, minY = SY + 60;
      if (!B.held && P_.mode !== "carry") {
        B.vy += 2600 * dt; B.x += B.vx * dt; B.y += B.vy * dt; B.rot += (B.vx * dt) / BALL_R;
        if (B.x < minX) { B.x = minX; B.vx = -B.vx * 0.6; }
        if (B.x > maxX) { B.x = maxX; B.vx = -B.vx * 0.6; }
        if (B.y < minY) { B.y = minY; B.vy = -B.vy * 0.5; }
        if (B.y > BALL_Y) {
          B.y = BALL_Y;
          if (B.vy > 380) { B.vy = -B.vy * 0.45; if (B.vy < -300) env.sfx.thud(); } else B.vy = 0;
          B.vx *= Math.pow(0.02, dt);                         // podłoga mocno hamuje: piłka staje po ok. sekundzie
          if (Math.abs(B.vx) < 8) B.vx = 0;
        }
      }
      /* ---- zwierzak: na ramieniu, a po rzucie po piłkę ---- */
      const fy = FEET - lift, home = petId ? cabPetHome(petId, MX, fy) : null, flyer = petId === "papuga" || petId === "mewa";   // krab, kot, pingwin i ośmiornica biegają po podłodze
      if (petId) {
        const sp = flyer ? 820 : 520, stepTo = (tx, ty) => { const dx = tx - P_.x, dy = ty - P_.y, dist = Math.hypot(dx, dy), st = sp * dt; if (dist <= st) { P_.x = tx; P_.y = ty; return true; } P_.x += (dx / dist) * st; P_.y += (dy / dist) * st; P_.dir = dx < 0 ? -1 : 1; return false; };
        const petGround = BALL_Y + BALL_R - 40;
        if (P_.mode === "home") { P_.x = home.x; P_.y = home.y; }
        else if (P_.mode === "go") {
          const tx = B.x + (flyer ? 0 : (B.x < P_.x ? 46 : -46)), ty = flyer ? B.y - 46 : petGround;
          if (!flyer && P_.y < petGround - 2) stepTo(P_.x + (tx - P_.x) * 0.3, petGround);
          else if (stepTo(tx, ty) && (flyer ? Math.hypot(B.vx, B.vy) < 1100 : Math.abs(B.vx) < 420 && B.y >= BALL_Y - 30)) { P_.mode = "carry"; env.sfx.pop(); }   // ptak łapie też w locie
          if (t - P_.t > 6) P_.mode = "back";
        } else if (P_.mode === "carry") {
          const tx = flyer ? MX + 150 : MX + 190, ty = flyer ? FEET - 120 : petGround;
          B.x = P_.x + (flyer ? 0 : P_.dir * 40); B.y = P_.y + (flyer ? 44 : -10); B.vx = 0; B.vy = 0;
          if (stepTo(tx, ty)) { P_.mode = "back"; B.vx = 60; B.vy = -200; d.happyAt = now(); d.reactKind = -1; d.bubble = { text: TX("Dobry zwierzak!"), t: now() }; env.sfx.reward(); M.cabinFetch(); for (let i = 0; i < 6; i++) d.hearts.push({ x: MX + (Math.random() - 0.5) * 200, y: FEET - UU * 0.5, t: now() + i * 0.08 }); }
        } else if (P_.mode === "back") { if (stepTo(home.x, home.y)) P_.mode = "home"; }
        /* rysowanie: na ramieniu lekki ruch, w locie machanie skrzydłami, krab drepce */
        const moving = P_.mode !== "home";
        const o = { rot: 0, sx: 1, sy: 1, flip: false };
        if (flyer && moving) { const fl = Math.sin(t * 28); o.sy = 1 - fl * 0.12; o.sx = 1 + fl * 0.06; o.rot = (P_.dir || 1) * 0.12; }
        else if (!flyer && moving) { o.rot = Math.sin(t * 24) * 0.12; }
        else { const bob = Math.sin(t * 3.1) * 0.03; o.sy = 1 + bob; }
        if (P_.mode !== "home") { g.fillStyle = "rgba(20,30,80,0.18)"; g.beginPath(); g.ellipse(P_.x, BALL_Y + BALL_R, 40, 10, 0, 0, 7); g.fill(); }
        if (P_.mode === "home" && !front) {} else {
        g.save(); if (P_.mode === "home") { g.translate(MX, FEET - lift - pv); g.rotate(rot); g.scale(sx, sy); g.translate(-MX, -(FEET - lift - pv)); }   // na ramieniu rusza się razem z marynarzem
        cabDrawPet(petId, P_.x, P_.y, o);
        g.restore(); }
      }
      /* piłka plażowa z Blendera (art3d/kajuta_pilka.py): 24 klatki toczenia co 15°, światło stałe, reszta obrotu dokręcana w 2D */
      g.fillStyle = "rgba(60,30,10,0.28)"; g.beginPath(); g.ellipse(B.x + 4, BALL_Y + BALL_R - 2, BALL_R * (0.55 + 0.45 * clamp(1 - (BALL_Y - B.y) / 600, 0, 1)), 10, 0, 0, 7); g.fill();
      { const bi = pic("kajuta_pilka"), BP = window.KAJUTA_PILKA;
        if (bi && BP) {
          const step = (Math.PI * 2) / BP.n, a = ((B.rot % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2), i = Math.round(a / step) % BP.n;
          const fi = CAB_BALL_DIR > 0 ? i : (BP.n - i) % BP.n, f = BP.frames["pilka_" + String(fi).padStart(2, "0")], s = (BALL_R * 2) / f[2];
          g.save(); g.translate(B.x, B.y); g.rotate(a - i * step);
          g.drawImage(bi, f[0], f[1], f[2], f[3], (-f[2] / 2) * s, (-f[3] / 2) * s, f[2] * s, f[3] * s); g.restore();
        } }
      hit("cBall", B.x - BALL_R * 1.8, B.y - BALL_R * 1.8, BALL_R * 3.6, BALL_R * 3.6, () => {}, {
        move: (px, py) => {
          const p = toLocal(px, py); if (P_.mode === "carry" || P_.mode === "go") P_.mode = "back";
          B.held = true; B.x = clamp(p.x, minX, maxX); B.y = clamp(p.y - slide, minY, BALL_Y);
          B.hist.push({ x: B.x, y: B.y, t: performance.now() / 1000 }); if (B.hist.length > 6) B.hist.shift();
        },
        end: () => {
          const h = B.hist, a = h[0], b = h[h.length - 1]; B.held = false;
          if (a && b && b.t > a.t) { B.vx = clamp((b.x - a.x) / (b.t - a.t), -3200, 3200); B.vy = clamp((b.y - a.y) / (b.t - a.t), -3600, 2400); }
          B.hist = [];
          if (petId && Math.hypot(B.vx, B.vy) > 250) { P_.mode = "go"; P_.t = now(); }
          else if (!petId && Math.hypot(B.vx, B.vy) > 600) d.bubble = { text: TX("Ale rzut!"), t: now() };
        },
      });
      /* serduszka po aporcie */
      d.hearts = d.hearts.filter((h) => t - h.t < 1.2);
      for (const h of d.hearts) { const p = t - h.t; if (p < 0) continue; g.save(); g.globalAlpha = 1 - p / 1.2; U.text("♥", h.x + Math.sin(p * 6 + h.x) * 12, h.y - p * 140, 46, "#FF5C86", { stroke: P.outline, sw: 5, drop: false }); g.restore(); }
      /* dymek */
      if (d.bubble && t - d.bubble.t < 2.2) {
        const p = t - d.bubble.t, pop = back(clamp(p / 0.25, 0, 1)), fade = clamp((2.2 - p) / 0.3, 0, 1), bw = Math.min(560, U.measure(d.bubble.text, 34) + 70), bx = clamp(MX - bw / 2, SX + 16, SX + SW - 16 - bw), by = FEET - UU * 0.62 - 120;   // nad czapką (też pomponem)
        g.save(); g.globalAlpha = fade; g.translate(MX, by + 90); g.scale(pop, pop); g.translate(-MX, -(by + 90));
        g.fillStyle = P.outline; U.rr(bx - 5, by - 5, bw + 10, 94, 34); g.fill(); g.beginPath(); g.moveTo(MX - 20, by + 86); g.lineTo(MX + 20, by + 86); g.lineTo(MX - 4, by + 122); g.fill();
        g.fillStyle = "#FFFFFF"; U.rr(bx, by, bw, 84, 30); g.fill(); g.beginPath(); g.moveTo(MX - 14, by + 80); g.lineTo(MX + 14, by + 80); g.lineTo(MX - 3, by + 110); g.fill();
        U.text(d.bubble.text, MX, by + 44, 34, P.ink, { max: bw - 40 });
        g.restore();
      }
      /* podpowiedź na dole sceny */
      const tip = petId ? TX("Przeciągnij piłkę i rzuć!") : TX("Załóż zwierzaka w szafie, a przyniesie piłkę");
      g.fillStyle = "rgba(255,255,255,0.85)"; const tw = Math.min(740, U.measure(tip, 28) + 60); const tipY = szer ? 170 : SY + SH - 86; U.rr(450 - tw / 2, tipY, tw, 58, 29); if (!szer) g.fill();
      if (!szer) U.text(tip, 450, SY + SH - 56, 28, P.ink, { weight: 800, max: tw - 30 });
      g.restore();
      if (szer) {                                                // komputer: pasek tytułu i przyciski leżą na scenie, podpowiedź nad przyciskami
        const cien = g.createLinearGradient(0, 0, 0, 260); cien.addColorStop(0, "rgba(60,25,5,0.5)"); cien.addColorStop(1, "rgba(60,25,5,0)"); g.fillStyle = cien; g.fillRect(SX, 0, SW, 260);
        naglowek("cBack", TX("KAJUTA"), 360, s); coinsPill();
        const v = view(), kon = blokStart(850, SY + SH + 172, v.x1 - 60, H - 60, 1.25), py = SY + SH + 44;
        button("cWardrobe", 50, py, 390, 128, P.lilac, TX("GARDEROBA"), { size: 46, fn: () => open("wardrobe") });
        button("cDeals", 460, py, 390, 128, P.butter, TX("SKLEPIK"), { size: 46, shine: 3, icon: (x, y) => I.bag(x, y, 40), fn: () => open("deals") });
        kon();
        const kt = blokStart(0, 0, v.x0 + 60, H - 150, 1.35), tw2 = U.measure(tip, 28) + 60;
        g.fillStyle = "rgba(255,255,255,0.92)"; U.rr(0, 0, tw2, 58, 29); g.fill(); U.text(tip, tw2 / 2, 30, 28, P.ink, { weight: 800 });
        kt(); g.restore(); return;
      }
      g.strokeStyle = P.outline; g.lineWidth = 6; U.rr(SX, SY, SW, SH, 48); g.stroke();
      button("cWardrobe", 50, SY + SH + 44, 390, 128, P.lilac, TX("GARDEROBA"), { size: 46, fn: () => open("wardrobe") });
      button("cDeals", 460, SY + SH + 44, 390, 128, P.butter, TX("SKLEPIK"), { size: 46, shine: 3, icon: (x, y) => I.bag(x, y, 40), fn: () => open("deals") });
      g.restore();
    }

    /* ---------- TROFEA NA PÓŁKACH (21.12) ----------
       Gracz wybiera do 10 zdobytych odznak (kolejność = kolejność stuknięć), „Samo” wraca do automatu (najwyższe stopnie). */
    SCREENS.shelf = (s) => {
      const g = c(), d = s.data, bl = M.badges(), pk = pc(), y = 200, h = pk ? 920 : 1500;
      if (!d.sel) { const sh = M.shelf(); d.sel = sh.ids.filter((id) => (bl.find((b) => b.id === id) || {}).tier > 0); d.auto = !sh.custom; }
      const end = popup(s, y, h, TX("TROFEA"), P.butter, { rw: 460, w: 1540 });
      U.text(TX("Stuknij, żeby postawić na półce"), 450, y + 92, 28, P.ink2, { weight: 800, max: 700 });
      const cols = pk ? 6 : 3, tw = 228, gp = 14, th = 170, gx = 450 - (cols * tw + (cols - 1) * gp) / 2, gy = y + 130;
      bl.forEach((b, i) => {
        const x = gx + (i % cols) * (tw + gp), ty = gy + Math.floor(i / cols) * (th + gp), on = d.sel.indexOf(b.id);
        U.tile(x, ty, tw, th, { r: 26, tone: on >= 0 ? P.butter : null, glow: on >= 0 ? "#FFE45C" : null });
        shelfMedal(b, x + tw / 2, ty + 66, 40, 0);
        if (!b.tier) I.lock(x + tw / 2, ty + 66, 20, "rgba(110,60,25,0.6)");
        U.text(b.name, x + tw / 2, ty + 138, 25, b.tier ? P.ink : "rgba(44,53,102,0.45)", { weight: 800, max: tw - 18, drop: false });
        if (on >= 0) {
          g.fillStyle = P.outline; g.beginPath(); g.arc(x + tw - 24, ty + 24, 22, 0, 7); g.fill();
          g.fillStyle = P.mint[1]; g.beginPath(); g.arc(x + tw - 24, ty + 24, 17, 0, 7); g.fill();
          U.text(String(on + 1), x + tw - 24, ty + 25, 22, "#FFFFFF", { drop: false });
        }
        hit("shB" + b.id, x, ty, tw, th, () => {
          if (!b.tier) { toast(b.name, FX.trophyLock(b.about), "lock"); return; }
          d.auto = false;
          if (on >= 0) d.sel.splice(on, 1);
          else if (d.sel.length >= M.SHELF_MAX) toast(TX("Półki pełne"), TX("Zdejmij jakieś trofeum"), "lock");
          else d.sel.push(b.id);
        });
      });
      const fy = gy + Math.ceil(bl.length / cols) * (th + gp) + 6;
      U.text(d.auto ? TX("Układa się samo: najlepsze najpierw") : TX("Na półkach") + "  " + d.sel.length + " / " + M.SHELF_MAX, 450, fy + 16, 28, P.ink, { weight: 800, max: 700 });
      button("shAuto", pk ? 90 : 96, y + h - 160, 340, 120, P.lilac, TX("SAMO"), { size: 44, fn: () => { M.setShelf(null); toast(TX("Półki układają się same"), TX("Najlepsze trofea najpierw"), "check"); close(s); } });
      button("shDone", 464, y + h - 160, 340, 120, P.mint, TX("GOTOWE"), { size: 44, shine: 3, fn: () => { if (!d.auto) M.setShelf(d.sel); close(s); } });
      end();
      closeBtn(pk ? 1186 : 806, y - 4, () => close(s));
    };

    /* ---------- SKLEPIK W KAJUCIE: OKAZJE DNIA (21.12) ----------
       Trzy rzeczy z szafy taniej o 30% (zawsze zwierzak, jeśli jakiegoś brakuje), co dzień nowe; reszta w Garderobie. */
    const CAT_NAME = { zwierzak: TX("Zwierzak"), czapka: TX("Czapka"), stroj: TX("Strój"), oczy: TX("Oczy"), policzki: TX("Policzki") };
    const STABS = [{ id: "okazje", label: TX("Okazje") }, { id: "zwierzak", label: TX("Zwierzaki") }, { id: "czapka", label: TX("Czapki") }, { id: "stroj", label: TX("Stroje") }];
    /* podgląd rzeczy na własnym marynarzu w prostokącie (cała postać dla zwierzaka i stroju, głowa dla reszty) */
    function shopPreview(cat, id, bx, by, bw, bh, bare) {      // bare = bez własnej ramki i tła (scena w okienku zakupu)
      const g = c(), full = cat === "zwierzak" || cat === "stroj";
      if (!bare) {
      g.fillStyle = P.outline; U.rr(bx - 4, by - 4, bw + 8, bh + 8, 26); g.fill();
      const gr = g.createRadialGradient(bx + bw / 2, by + bh * 0.45, 10, bx + bw / 2, by + bh * 0.45, Math.max(bw, bh) * 0.7);
      gr.addColorStop(0, "#FFFFFF"); gr.addColorStop(1, "#8AD5FF"); g.fillStyle = gr; U.rr(bx, by, bw, bh, 22); g.fill();
      }
      g.save(); U.rr(bx, by, bw, bh, 22); g.clip();
      const look = wLook({}, { cat, id });
      if (cat === "zwierzak") { const u = Math.min(bw * 2.3, bh * 1.9); drawLook(look, bx + bw / 2 - u * 0.06, by + bh + u * 0.1, u); }   // zbliżenie na ramię ze zwierzakiem
      else if (full) { const u = Math.min((bh - 24) / 0.56, bw * 1.6); drawLook(look, bx + bw / 2, by + bh - 12, u); }
      else { const uu = Math.min(cat === "czapka" ? bh * 2.1 : bh * 3, bw * (cat === "czapka" ? 2.2 : 3)); if (cat !== "czapka") look.czapka = "brak"; drawLook(look, bx + bw / 2, by + bh * (cat === "czapka" ? 0.66 : 0.56) + uu * 0.34, uu, null); }
      g.restore();
    }
    function shopBuy(it, deal) {
      const price = deal ? deal.price : it.price;
      if (!it.sure) {
        if (M.coins < price) { toast(TX("Za mało monet"), FX.missingCoins(price - M.coins), "lock"); return; }
        open("confirm", { name: it.name, price, cur: "coin", look: { cat: it.cat, id: it.id }, fn: () => shopBuy(Object.assign({}, it, { sure: true }), deal) });
        return;
      }
      const ok = deal ? M.buyDeal(deal.i) : M.buyLook(it.cat, it.id);
      if (ok) { env.sfx.coin(); toast(TX("Nowy wygląd!"), FX.inWardrobe(it.name), "bag"); }
      else toast(TX("Za mało monet"), FX.missingCoins((deal ? deal.price : it.price) - M.coins), "lock");
    }
    /* treść sklepiku (okienko w kajucie i Szafa w zakładce Sklep): zakładki kategorii i kafle; onBlue = na niebieskim tle strony */
    function dealsBody(d, list, TY, onBlue) {
      const g = c();
      /* zakładki */
      const tabs = A.perly ? [STABS[0], { id: "perly", label: TX("Perłowe") }].concat(STABS.slice(1)) : STABS;
      const TW = A.perly ? 140 : 168, TG = A.perly ? 8 : 10, TX0 = 450 - (tabs.length * TW + (tabs.length - 1) * TG) / 2;
      tabs.forEach((tb, i) => {
        const x = TX0 + i * (TW + TG), act = d.tab === tb.id, tt = tb.id === "perly" ? P.lilac : P.butter;
        g.fillStyle = P.outline; U.rr(x - 4, TY - 4, TW + 8, 76, 30); g.fill();
        g.fillStyle = act ? U.vgrad(TY, TY + 68, tt[0], tt[1]) : tb.id === "perly" ? U.vgrad(TY, TY + 68, "#D9BCFF", "#A77CF2") : U.vgrad(TY, TY + 68, "#9FDCFF", "#56B4F2"); U.rr(x, TY, TW, 68, 26); g.fill();
        U.text(tb.label, x + TW / 2, TY + 35, A.perly ? 24 : 26, "#FFFFFF", { stroke: act ? tt[2] : P.outline, sw: 6, max: TW - 14 });
        if (tb.id === "okazje" && list.some((it) => !it.owned)) U.dot(x + TW - 6, TY - 2, list.filter((it) => !it.owned).length, P.peach);
        hit("sTab" + tb.id, x, TY - 6, TW, 80, () => { d.tab = tb.id; });
      });
      const CY = TY + 104;
      if (d.tab === "perly") {
        U.text(TX("Skrót za perły"), 450, CY + 12, 34, onBlue ? "#FFFFFF" : P.ink, onBlue ? { max: 700, stroke: P.outline, sw: 8 } : { weight: 900, max: 700 });
        U.text(TX("Za monety też to kupisz, perły są szybsze"), 450, CY + 54, 25, onBlue ? "#FFFFFF" : P.ink2, onBlue ? { weight: 800, max: 700, stroke: P.outline, sw: 6, drop: false } : { weight: 800, max: 700 });
        const items = M.pearlItems(), cols = 3, gp = 18, tw = 228, th = 352, gx = 450 - (cols * tw + (cols - 1) * gp) / 2;
        items.forEach((it, i) => {
          const x = gx + (i % cols) * (tw + gp), ty = CY + 92 + Math.floor(i / cols) * (th + gp), ph = th - 200;
          U.tile(x, ty, tw, th, { r: 30, tone: it.sel ? P.butter : it.owned ? P.mint : P.lilac });
          shopPreview(it.cat, it.id, x + 14, ty + 14, tw - 28, ph);
          { const cn = CAT_NAME[it.cat] || "", cw = U.measure(cn, 19) + 22; U.pill(x + 22, ty + 22, cw, 32, "rgba(255,255,255,0.92)", true); U.text(cn, x + 22 + cw / 2, ty + 39, 19, P.ink2, { weight: 900, drop: false }); }
          U.text(it.name, x + tw / 2, ty + ph + 42, 28, P.ink, { weight: 900, max: tw - 24 });
          const by = ty + ph + 70;
          if (it.owned) shopWear("pl" + it.cat + it.id, it.cat, it.id, x + 12, by, tw - 24, 60, it.sel);
          else {
            pearlPrice("pl" + it.cat + it.id, x + 12, by, tw - 24, 60, it.pp, () => pearlBuy(it));
            U.text(zlAbout(it.pln), x + tw / 2, by + 92, 23, P.ink2, { weight: 800, drop: false });
          }
        });
      } else if (d.tab === "okazje") {
        U.text(TX("Okazje dnia: -30%"), 450, CY + 12, 34, onBlue ? "#FFFFFF" : P.ink, onBlue ? { max: 700, stroke: P.outline, sw: 8 } : { weight: 900, max: 700 });
        U.text(FX.newIn(untilMidnight()), 450, CY + 54, 25, onBlue ? "#FFFFFF" : P.ink2, onBlue ? { weight: 800, stroke: P.outline, sw: 6, drop: false } : { weight: 800 });
        const cw = 720, ch = 300;
        list.forEach((it, i) => {
          const obok = pc() && onBlue, cx0 = obok ? 90 + (i - (list.length - 1) / 2) * 740 : 90, cy = CY + 92 + (obok ? 0 : i * (ch + 20));
          U.tile(cx0, cy, cw, ch, { r: 34, tone: it.owned ? P.mint : null });
          shopPreview(it.cat, it.id, cx0 + 18, cy + 18, 250, ch - 36);
          const rx = cx0 + 302, rw = cx0 + cw - rx - 22;
          U.text(CAT_NAME[it.cat] || "", rx, cy + 44, 26, P.ink2, { align: "left", weight: 800 });
          U.text(it.name, rx, cy + 88, 42, P.ink, { align: "left", weight: 900, max: rw });
          if (!it.owned) {
            const os = String(it.old), ow = U.measure(os, 28);
            I.coin(rx + 14, cy + 136, 13); U.text(os, rx + 36, cy + 137, 28, "rgba(44,53,102,0.5)", { align: "left", weight: 800, drop: false });
            g.strokeStyle = P.peach[1]; g.lineWidth = 4; g.beginPath(); g.moveTo(rx - 4, cy + 140); g.lineTo(rx + 40 + ow, cy + 132); g.stroke();
            const zw = Math.max(92, U.measure("-30%", 24) + 24); U.pill(rx + ow + 60, cy + 114, zw, 44, P.peach[1], true); U.text("-30%", rx + ow + 60 + zw / 2, cy + 137, 24, "#FFFFFF", { drop: false });
            button("dl" + i, rx, cy + ch - 112, rw, 96, P.butter, TX("KUP"), { size: 40, price: it.price, shine: 3, shineDelay: i * 0.4, fn: () => shopBuy(it, it) });
          } else shopWear("dl" + i, it.cat, it.id, rx, cy + ch - 112, rw, 96);
        });
        if (!list.length) U.text(TX("Masz już wszystko z szafy!"), 450, CY + 400, 34, P.ink, { weight: 900 });
      } else {
        /* katalog kategorii: wszystko, co można kupić (z rabatem, jeśli jest dziś w okazjach) */
        const items = M.lookItems(d.tab).filter((it) => it.price > 0).map((it) => Object.assign({ cat: d.tab }, it));
        const cols = pc() && onBlue ? 5 : 3, gp = 18, tw = 228, th = items.length > 6 && cols === 3 ? 330 : 430, gx = 450 - (cols * tw + (cols - 1) * gp) / 2;
        items.forEach((it, i) => {
          const x = gx + (i % cols) * (tw + gp), ty = CY + Math.floor(i / cols) * (th + gp), deal = list.find((dl) => dl.cat === it.cat && dl.id === it.id && !dl.owned);
          U.tile(x, ty, tw, th, { r: 30, tone: it.sel ? P.butter : it.owned ? P.mint : null });
          const ph = th - 150;
          shopPreview(it.cat, it.id, x + 14, ty + 14, tw - 28, ph);
          U.text(it.name, x + tw / 2, ty + ph + 46, 28, P.ink, { weight: 900, max: tw - 24 });
          if (deal) { U.pill(x + tw - 100, ty + 22, 84, 40, P.peach[1], true); U.text("-30%", x + tw - 62, ty + 45, 22, "#FFFFFF", { drop: false }); }
          const by = ty + th - 74;
          if (it.owned) shopWear("sh" + it.id, it.cat, it.id, x + 12, by, tw - 24, 60, it.sel);
          else shopPrice("sh" + it.id, x + 12, by, tw - 24, 60, deal ? deal.price : it.price, () => shopBuy(it, deal));
        });
      }
    }
    SCREENS.pearls = pearlsScreen;
    /* ---------- POTWIERDZENIE ZAKUPU (21.12, od nowa 24.12: Rafał „krzywe, zrób znacznie lepiej”) ----------
       Rzecz na scenie z promieniami, duża nazwa 3D, cena na zielonym przycisku i ile zostanie po zakupie. */
    SCREENS.confirm = (s) => {
      const d = s.data, g = c(), pearl = d.cur === "pearl", tone = pearl ? P.lilac : P.butter, h = 838, y = Math.round((H - h) / 2) - 40;
      const end = popup(s, y, h, TX("NA PEWNO?"), tone, { rw: 440 });
      /* scena */
      const sx = 100, sy = y + 96, sw = 700, sh = 330, cx = 450, cy = sy + sh / 2, t = now();
      g.fillStyle = P.outline; U.rr(sx - 5, sy - 5, sw + 10, sh + 10, 45); g.fill();
      g.save(); U.rr(sx, sy, sw, sh, 40); g.clip();
      g.fillStyle = U.vgrad(sy, sy + sh, "#5CC4FA", "#C4EDFF"); g.fillRect(sx, sy, sw, sh);
      g.save(); g.translate(cx, cy); g.rotate(t * 0.12); g.fillStyle = "rgba(255,255,255,0.16)";
      for (let i = 0; i < 10; i++) { g.rotate(Math.PI / 5); g.beginPath(); g.moveTo(0, 0); g.lineTo(-62, -430); g.lineTo(62, -430); g.closePath(); g.fill(); }
      g.restore();
      const bob = Math.sin(t * 2.4) * 5;
      if (d.look) shopPreview(d.look.cat, d.look.id, sx + 100, sy, sw - 200, sh, true);
      else if (d.plate) drawPlate(cx - 295, cy - 72 + bob, 590, Object.assign({ still: true }, d.plate));
      else env.itemIcon(d.item, cx, cy + bob, 2);
      g.restore();
      U.title(d.name, cx, y + 494, 62, { sw: 14, depth: 6, max: 680 });
      /* „Zostanie Ci (moneta) 4100”: tekst, moneta i liczba jako jedna wyśrodkowana całość */
      const lab = TX("Zostanie Ci"), left = String((pearl ? M.pearls() : M.coins) - d.price) + (pearl ? " • " + zlAbout(d.pln) : "");
      const lw = U.measure(lab, 30), nw = U.measure(left, 34), tot = lw + 14 + 40 + 8 + nw, px = cx - tot / 2, py = y + 592;
      U.pill(px - 28, py - 32, tot + 56, 64, "#FFFFFF", true);
      U.text(lab, px + lw / 2, py + 1, 30, P.ink2, { drop: false });
      if (pearl) I.pearl(px + lw + 34, py, 18); else I.coin(px + lw + 34, py, 20);
      U.text(left, px + lw + 62 + nw / 2, py + 1, 34, P.ink, { drop: false });
      button("cfNo", 90, y + h - 172, 262, 124, P.sky, TX("ANULUJ"), { size: 36, fn: () => close(s) });
      button("cfYes", 372, y + h - 172, 438, 124, P.mint, TX("KUP"), { size: 54, price: d.price, pearl, shine: 3, fn: () => { close(s); d.fn(); } });
      end();
      closeBtn(806, y - 4, () => close(s));
    };
    /* ---------- TRYBY GRY (prototyp ?perly, 21.12) ----------
       Karty prawdziwych trybów + zapowiedź areny. Zapowiedź ma działający przycisk „Powiadom mnie” (martwy „wkrótce” Apple odrzuca, wytyczna 2.1). */
    const modeBell = () => { try { return localStorage.getItem("przystan_arena") === "1"; } catch (e) { return false; } };
    SCREENS.modes = (s) => {
      const g = c(), y = 420, h = 968, ch = 250, gp = 22, cy0 = y + 70;
      const end = popup(s, y, h, TX("TRYBY GRY"), P.lilac, { rw: 480 });
      const ch0 = M.dzien();
      const cards = [
        { id: "klasyk", name: TX("Klasyczny"), about: TX("Poziom po poziomie, port po porcie"), tone: P.mint, icon: (x, y2) => I.wheel(x, y2, 44),
          btn: TX("GRAJ"), fn: () => { close(s); departHome(); }, on: true },
        { id: "wyzw", name: TX("Poziom dnia"), about: TX("Jedna plansza dziennie, medale i odznaki"), tone: P.peach, icon: (x, y2) => krag(medPic(3), x, y2, 124),
          btn: ch0.unlocked ? TX("GRAJ") : FX.fromLevel(ch0.unlockAt), fn: ch0.unlocked ? () => { close(s); open("dzien"); } : null },
        { id: "arena", name: TX("Arena 1 na 1"), about: TX("Ścigaj się z graczami z całego świata"), tone: P.lilac, icon: (x, y2) => I.trophy(x, y2, 44), soon: true },
      ];
      cards.forEach((cd, i) => {
        const cy = cy0 + i * (ch + gp), x = 90, w = 720;
        U.tile(x, cy, w, ch, { r: 40, tone: cd.on ? P.butter : cd.soon ? P.lilac : null, glow: cd.on ? "#FFE45C" : null });
        g.fillStyle = U.vgrad(cy + 30, cy + ch - 30, cd.tone[0], "#FFFFFF"); g.beginPath(); g.arc(x + 110, cy + ch / 2, 78, 0, 7); g.fill();
        cd.icon(x + 110, cy + ch / 2);
        U.text(cd.name, x + 220, cy + 62, 40, P.ink, { align: "left", max: 330 });
        if (cd.tag || cd.soon) {
          const tg = cd.soon ? TX("Wkrótce") : cd.tag, tw2 = U.measure(tg, 22) + 30;
          U.pill(x + w - tw2 - 22, cy + 20, tw2, 42, cd.soon ? P.lilac[1] : P.peach[1], true);
          U.text(tg, x + w - tw2 / 2 - 22, cy + 42, 22, "#FFFFFF", { drop: false });
        }
        if (cd.on) U.text(TX("Grasz teraz"), x + w - 120, cy + 42, 22, P.ink2, { weight: 900, drop: false });
        U.wrap(cd.about, x + 220, cy + 108, 280, 26, P.ink2, 32, { align: "left" });
        if (cd.soon) {
          const bell = modeBell();
          button("mArena", x + w - 250, cy + ch - 116, 228, 92, bell ? P.mint : P.lilac, bell ? TX("ZAPISANY") : TX("DAJ ZNAĆ"), { size: 30, shine: bell ? 0 : 3,
            fn: () => { const on = !modeBell(); try { if (on) localStorage.setItem("przystan_arena", "1"); else localStorage.removeItem("przystan_arena"); } catch (e) { /* bez zapisu */ }
              if (on) { env.sfx.reward(); toast(TX("Zapisane!"), TX("Damy znać, gdy arena ruszy"), "check"); } } });
        } else button("m" + cd.id, x + w - 250, cy + ch - 116, 228, 92, cd.tone, cd.btn, { size: 32, shine: cd.fn ? 3 : 0, fn: cd.fn });
      });
      U.text(TX("Prototyp: arena jeszcze nie działa"), 450, y + h - 60, 24, P.ink3, { weight: 800, max: 700, drop: false });
      end();
      closeBtn(806, y - 4, () => close(s));
    };
    SCREENS.deals = (s) => {
      const g = c(), d = s.data, y = 196, h = 1520, list = M.deals();
      if (!d.tab) d.tab = "okazje";
      const end = popup(s, y, h, TX("SKLEPIK"), P.butter, { rw: 460 });
      dealsBody(d, list, y + 62);
      button("dlAll", 170, y + h - 150, 560, 112, P.lilac, TX("CAŁA GARDEROBA"), { size: 42, fn: () => { close(s); open("wardrobe"); } });
      end();
      closeBtn(806, y - 4, () => close(s));
    };
    /* wąski przycisk kupna: sama moneta i cena (słowo KUP się nie mieści obok ceny w kafelku na 3 kolumny) */
    function shopPrice(id, x, y, w, h, price, fn) {
      const dy = U.chunky(x, y, w, h, P.butter, isDown(id), { shine: 3 });
      const tw2 = U.measure(String(price), 32) + 44;
      I.coin(x + w / 2 - tw2 / 2 + 16, y + dy + h / 2, 17);
      U.title(String(price), x + w / 2 + 22, y + dy + h / 2 - 2, 32, { sw: 8, depth: 3, fill: ["#FFFFFF", "#FFF2B0"] });
      hit(id, x, y, w, h + 12, fn);
    }
    /* kupione w sklepiku: „Załóż” albo znaczek „Na sobie” */
    function shopWear(id, cat, item, x, y, w, h, sel) {
      if (sel === undefined) sel = M.look()[cat] === item;
      if (sel) button(id, x, y, w, h, P.mint, TX("NA SOBIE"), h > 80 ? { size: 36, icon: (x2, y2) => I.check(x2, y2, 22, "#FFFFFF"), iconW: 40, fn: () => {} } : { size: 30, fn: () => {} });
      else button(id, x, y, w, h, P.sky, TX("ZAŁÓŻ"), { size: h > 80 ? 38 : 30, fn: () => { M.setLook(cat, item); env.sfx.pop(); } });
    }

    /* ---------- OPCJE ---------- */
    SCREENS.settings = (s) => {
      /* wiersze: dźwięk, muzyka, [wibracje, gdy telefon je ma], [prototyp koła, tylko poza aplikacją ze sklepu], język; brakujący wiersz skraca okienko */
      const klaw = pc() && !!window.AHOY_MYSZ, wib = A.canVib && !klaw;      // komputer: zamiast wibracji ściąga z klawiszami (tablet w poziomie ich nie ma)
      const nRows = 3 + (wib || klaw ? 1 : 0) + (rkJest() ? 1 : 0) + (A.dev ? 2 : 0), cut = (5 - nRows) * 134, dod = A.pomiar() !== null && window.Reklamy && window.Reklamy.privacyRequired() ? 50 : 0;     // dod: trzeci rząd linków na dole
      const g = c(), inLevel = A.inLevel(), bezLinkow = window.AHOY && window.AHOY.portal ? 60 : 0, y = 380 + cut / 2 + bezLinkow / 2 - dod / 2, h = 1102 - cut - bezLinkow + dod;
      const end = popup(s, y, h, TX("OPCJE"), P.sky, { rw: 400, coins: false });
      const row = (i, name, on, fn) => {
        const ry = y + 120 + i * 134;
        U.tile(110, ry, 680, 110, { r: 32 });
        U.text(name, 150, ry + 56, 36, P.ink, { align: "left", max: 436 });
        const tx = 610, tw = 140;
        /* przełącznik: granatowy obrys jak reszta UI, cień wewnątrz przycięty do toru (wcześniej prosty pasek wystawał na rogach) */
        g.fillStyle = P.outline; U.rr(tx - 5, ry + 21, tw + 10, 70, 35); g.fill();
        g.fillStyle = on ? P.mint[1] : P.grey[1]; U.rr(tx, ry + 26, tw, 60, 30); g.fill();
        g.save(); U.rr(tx, ry + 26, tw, 60, 30); g.clip();
        g.fillStyle = "rgba(0,0,0,0.12)"; g.fillRect(tx, ry + 26, tw, 12);
        g.restore();
        const kx = on ? tx + tw - 30 : tx + 30;
        U.shadowed(6, 3, "rgba(44,53,102,0.3)", () => { g.fillStyle = "#FFFFFF"; g.beginPath(); g.arc(kx, ry + 56, 25, 0, 7); g.fill(); }, [["c", kx, ry + 56, 25]]);
        g.fillStyle = "rgba(200,215,235,0.9)"; g.beginPath(); g.arc(kx, ry + 59, 17, 0.15, Math.PI - 0.15); g.arc(kx, ry + 56, 21, Math.PI - 0.15, 0.15, true); g.fill();
        hit("t" + i, 110, ry, 680, 110, fn);
      };
      /* suwak głośności: przeciągnij albo stuknij w tor; skrajnie w lewo = wyłączone (tor szary) */
      const slider = (i, name, kind) => {
        const ry = y + 120 + i * 134, cy = ry + 56, tx = 350, tw = 390, v = A.vol(kind);
        U.tile(110, ry, 680, 110, { r: 32 });
        U.text(name, 150, cy, 36, P.ink, { align: "left", max: 190 });
        g.fillStyle = P.outline; U.rr(tx - 5, cy - 19, tw + 10, 38, 19); g.fill();
        g.fillStyle = "#D9E2F2"; U.rr(tx, cy - 14, tw, 28, 14); g.fill();
        if (v > 0) { g.fillStyle = U.vgrad(cy - 14, cy + 14, P.mint[0], P.mint[1]); U.rr(tx, cy - 14, Math.max(28, tw * v), 28, 14); g.fill(); }
        const kx = tx + 14 + (tw - 28) * v;
        U.shadowed(6, 3, "rgba(44,53,102,0.3)", () => { g.fillStyle = P.outline; g.beginPath(); g.arc(kx, cy, 29, 0, 7); g.fill(); }, [["c", kx, cy, 29]]);
        g.fillStyle = "#FFFFFF"; g.beginPath(); g.arc(kx, cy, 24, 0, 7); g.fill();
        g.fillStyle = v > 0 ? P.mint[1] : P.grey[1]; g.beginPath(); g.arc(kx, cy, 9, 0, 7); g.fill();
        const set = (px) => A.setVol(kind, (px - tx - 14) / (tw - 28));
        hit("vol" + kind, tx - 40, ry, tw + 80, 110, () => {}, { move: (px) => set(px), end: () => { if (kind === "sound") env.sfx.pop(); } });
      };
      slider(0, TX("Dźwięk"), "sound");
      slider(1, TX("Muzyka"), "music");
      let ri = 2;
      if (klaw) {
        const ry = y + 120 + ri++ * 134, kl = [["R", TX("od nowa")], ["1 2 3", TX("dopalacze")], ["Esc", TX("wróć")]];
        if (window.AHOY_ZASADY && window.AHOY_ZASADY.bezEsc) kl[2] = ["Enter", TX("dalej")];
        U.tile(110, ry, 680, 110, { r: 32 });
        let f0, sz, luz;
        const licz = () => {
          f0 = Math.min(26, 26 * 590 / kl.reduce((q, [a, b]) => q + U.measure(a, 26) + U.measure(b, 26) + 46, 0));
          sz = kl.map(([a, b]) => [U.measure(a, f0) + 24, b ? U.measure(b, f0) : 0]); luz = (652 - sz.reduce((q, [a, b]) => q + a + b + 10, 0)) / 3;
        };
        licz(); if (luz < 22) { kl[2][1] = ""; licz(); }            // małe okno i długie słowa: Esc bez podpisu, reszta czytelna
        let kx = 124 + luz / 2;
        kl.forEach(([a, b], i) => {
          const [ka, kb] = sz[i];
          g.fillStyle = P.outline; U.rr(kx - 4, ry + 28, ka + 8, 58, 16); g.fill();
          g.fillStyle = "#C9D9EE"; U.rr(kx, ry + 32, ka, 50, 12); g.fill();
          g.fillStyle = "#FFFFFF"; U.rr(kx, ry + 32, ka, 42, 12); g.fill();
          U.text(a, kx + ka / 2, ry + 54, f0, P.ink, { weight: 900, drop: false });
          if (b) U.text(b, kx + ka + 10, ry + 56, f0, P.ink2, { align: "left", weight: 800 });
          kx += ka + kb + 10 + luz;
        });
      }
      if (wib) row(ri++, TX("Wibracje"), M.setting("vib"), () => M.setting("vib", !M.setting("vib")));
      if (rkJest()) row(ri++, TX("Mój wynik w rankingu"), RK.zgoda() === true, () => RK.zgoda(RK.zgoda() !== true));
      /* PROTOTYP PRZYPŁYWU (21.12): 10 poziomów z mieliznami, osobny zapis */
      if (A.dev) row(ri++, TX("Prototyp: przypływ"), !!window.PRZYSTAN_PRZYPLYW, () => {
        const on = !window.PRZYSTAN_PRZYPLYW;
        try { if (on) localStorage.setItem("przystan_tryb", "przyplyw"); else localStorage.removeItem("przystan_tryb"); } catch (e) { /* bez zapisu */ }
        window.I18N.setHashTag("kolo", null); window.I18N.setHashTag("przyplyw", on ? true : null);
        if (!on && /[?&]przyplyw\b/.test(location.search)) location.href = location.pathname + location.search.replace(/([?&])przyplyw\b&?/, "$1") + location.hash; else location.reload();
      });
      /* JĘZYK: rozwijana lista (od 19.12, trzy języki i kolejne w drodze); wybór zapisuje język i przeładowuje grę */
      const I18 = window.I18N, drop = { x: 400, y: y + 120 + ri * 134 + 21, w: 350, h: 70 };
      {
        const ry = y + 120 + ri * 134;
        U.tile(110, ry, 680, 110, { r: 32 });
        U.text(TX("Język"), 150, ry + 56, 36, P.ink, { align: "left", max: 230 });
        const open = !!s.data.langOpen;
        g.fillStyle = P.outline; U.rr(drop.x - 5, drop.y - 5, drop.w + 10, drop.h + 10, 26); g.fill();
        g.fillStyle = open ? P.butter[0] : "#FFFFFF"; U.rr(drop.x, drop.y, drop.w, drop.h, 22); g.fill();
        U.text(I18.names[I18.lang], drop.x + 26, drop.y + 36, 32, P.ink, { align: "left", drop: false, max: drop.w - 100 });
        /* strzałka w dół (w górę, gdy lista otwarta) w granatowym kółku */
        const ax = drop.x + drop.w - 38, ay = drop.y + drop.h / 2;
        g.fillStyle = P.sky[1]; g.beginPath(); g.arc(ax, ay, 22, 0, 7); g.fill();
        g.fillStyle = "#FFFFFF"; g.beginPath();
        if (open) { g.moveTo(ax - 10, ay + 5); g.lineTo(ax + 10, ay + 5); g.lineTo(ax, ay - 7); }
        else { g.moveTo(ax - 10, ay - 5); g.lineTo(ax + 10, ay - 5); g.lineTo(ax, ay + 7); }
        g.closePath(); g.fill();
        hit("langdrop", 110, ry, 680, 110, () => { s.data.langOpen = !s.data.langOpen; });
      }
      end();
      let by = y + 812 - cut;
      if (inLevel) { button("home", 150, by, 600, 104, P.sky, TX("MENU GŁÓWNE"), { size: 36, fn: () => A.home(), icon: (x, yy) => I.home(x, yy, 24), iconW: 50 }); by += 134; }
      /* kasowanie postępu tylko z menu (w poziomie wyglądało jak „zacznij poziom od nowa”); potwierdzenie działa po 0,8 s
         i gaśnie po 5 s, więc szybkie podwójne stuknięcie niczego nie skasuje */
      if (s.data.confirm && now() - s.data.confirm > 5) s.data.confirm = 0;
      if (!inLevel) button("reset", 150, by, 600, 92, P.peach, TX(s.data.confirm ? "NA PEWNO? STUKNIJ JESZCZE RAZ" : "USUŃ POSTĘP"),
          { size: 26, fn: () => { if (!s.data.confirm) s.data.confirm = now(); else if (now() - s.data.confirm > 0.8) { M.reset(); A.afterReset(); } } });
      else by -= 134;
      U.text("Ahoy Rush! " + A.version + (A.dev && A.safeInfo ? " · " + A.safeInfo() : "") + (window.PRZYSTAN_KOLO ? " • " + TX("prototyp koła") : ""), 450, by + (inLevel ? 151 : 140), 24, P.ink3, { weight: 800 });
      /* 5 szybkich stuknięć w wersję włącza/wyłącza licznik klatek (do testów na telefonie) */
      hit("ver", 250, by + 118, 400, 48, () => { const t = now(); s.data.taps = (s.data.tapAt && t - s.data.tapAt < 0.6 ? (s.data.taps || 0) : 0) + 1; s.data.tapAt = t; if (s.data.taps >= 5) { s.data.taps = 0; if (window.__fps) toast(window.__fps() ? "FPS: ON" : "FPS: OFF", "", "check"); } });
      /* polityka prywatności i regulamin (wymagane w sklepach: link także wewnątrz gry); portale z grami nie pozwalają na linki na zewnątrz */
      if (!bezLinkow) {
        const pl = window.I18N.lang === "pl", base = "https://industriesfatty-spec.github.io/ahoyrush/" + (pl ? "pl/" : "");
        const links = [[TX("Polityka prywatności"), base + (pl ? "polityka-prywatnosci.html" : "privacy.html")], [TX("Regulamin"), base + (pl ? "regulamin.html" : "terms.html")]];
        const ly = by + (inLevel ? 201 : 196), w0 = U.measure(links[0][0], 24, 800), w1 = U.measure(links[1][0], 24, 800), gap = 50, x0 = 450 - (w0 + gap + w1) / 2;
        links.forEach(([label, url], i) => {
          const lw = i ? w1 : w0, lx = i ? x0 + w0 + gap : x0;
          U.text(label, lx + lw / 2, ly, 24, P.sky[2], { weight: 800, drop: false });
          g.fillStyle = P.sky[2]; g.fillRect(lx, ly + 15, lw, 3);
          hit("link" + i, lx - 10, ly - 26, lw + 20, 56, () => A.openUrl(url));
        });
        U.text("·", 450 - (w0 + gap + w1) / 2 + w0 + gap / 2, ly, 24, P.ink3, { weight: 800, drop: false });
        /* w UE (RODO) gracz musi móc zmienić zgodę na reklamy w każdej chwili */
        if (window.Reklamy && window.Reklamy.privacyRequired()) {
          const label = TX("Prywatność reklam"), pw = U.measure(label, 24, 800), py = ly + 50;
          U.text(label, 450, py, 24, P.sky[2], { weight: 800, drop: false });
          g.fillStyle = P.sky[2]; g.fillRect(450 - pw / 2, py + 15, pw, 3);
          hit("adprivacy", 450 - pw / 2 - 10, py - 26, pw + 20, 56, () => window.Reklamy.privacyForm());
        }
        /* statystyki gry: zgodę cofa się równie łatwo, jak się ją daje */
        if (A.pomiar() !== null) {
          const on = A.pomiar(), label = TX(on ? "Statystyki gry: włączone" : "Statystyki gry: wyłączone"), pw = U.measure(label, 24, 800), py = ly + (window.Reklamy && window.Reklamy.privacyRequired() ? 100 : 50);
          U.text(label, 450, py, 24, P.sky[2], { weight: 800, drop: false });
          g.fillStyle = P.sky[2]; g.fillRect(450 - pw / 2, py + 15, pw, 3);
          hit("pomiar", 450 - pw / 2 - 10, py - 26, pw + 20, 56, () => { if (on) A.pomiarUstaw(false); else open("pomiar"); });
        }
      }
      closeBtn(806, y - 4, () => close(s));
      if (s.data.langOpen) {
        /* rozwinięta lista języków: pod polem, nad przyciskami; stuknięcie obok zamyka */
        hit("langclose", 0, 0, 900, 1948, () => { s.data.langOpen = false; });
        const L = I18.langs, ih = 84, lx = drop.x, ly = drop.y + drop.h + 14, lh = L.length * ih;
        U.shadowed(24, 10, "rgba(20,24,70,0.35)", () => { g.fillStyle = P.outline; U.rr(lx - 6, ly - 6, drop.w + 12, lh + 12, 28); g.fill(); }, [["r", lx - 6, ly - 6, drop.w + 12, lh + 12, 28]]);
        g.fillStyle = "#FFFFFF"; U.rr(lx, ly, drop.w, lh, 22); g.fill();
        L.forEach((l, i) => {
          const iy = ly + i * ih, act = I18.lang === l;
          if (act) { g.save(); U.rr(lx, ly, drop.w, lh, 22); g.clip(); g.fillStyle = P.butter[0]; g.fillRect(lx, iy, drop.w, ih); g.restore(); }
          if (i) { g.fillStyle = P.line; g.fillRect(lx + 18, iy, drop.w - 36, 3); }
          U.text(I18.names[l], lx + 26, iy + ih / 2 + 2, 32, P.ink, { align: "left", drop: false });
          if (act) I.check ? I.check(lx + drop.w - 40, iy + ih / 2, 18) : U.text("✓", lx + drop.w - 40, iy + ih / 2 + 2, 32, P.mint[2], { drop: false });
          hit("lang" + l, lx, iy, drop.w, ih, () => { s.data.langOpen = false; if (act) return; I18.set(l); if (window.AHOY_ZAPISZ) window.AHOY_ZAPISZ().then(() => location.reload()); else location.reload(); });
        });
      }
    };

    /* ---------- AWANS ---------- */
    SCREENS.rankup = (s) => {
      const g = c(), d = s.data, y = 520, h = 920;
      const end = popup(s, y, h, TX("AWANS!"), P.butter, { rw: 420 });
      const k = clamp(since(s) / 0.4, 0, 1);
      U.rays(450, y + 270, 230, "rgba(255,214,110,0.8)", 14, 0.4);
      g.save(); g.translate(450, y + 270); g.scale(back(k), back(k)); g.rotate(Math.sin(now() * 2) * 0.04);
      U.shadowed(16, 8, "rgba(44,53,102,0.3)", () => { g.fillStyle = P.sky[2]; g.beginPath(); g.arc(0, 8, 118, 0, 7); g.fill(); }, [["c", 0, 8, 118]]);
      g.fillStyle = U.vgrad(-118, 118, P.sky[0], P.sky[1]); g.beginPath(); g.arc(0, 0, 118, 0, 7); g.fill();
      g.strokeStyle = "#FFFFFF"; g.lineWidth = 8; g.beginPath(); g.arc(0, 0, 104, 0, 7); g.stroke();
      U.text(String(d.rank), 0, 4, 104, "#FFFFFF", { stroke: P.sky[2], sw: 16 });
      g.restore();
      U.sparkles(450, y + 270, 200, 150, 9, "#FFFFFF");
      U.text(d.name, 450, y + 460, 50, P.ink, { max: 640 });
      const rw = d.reward;
      U.well(200, y + 506, 500, 90, 30);
      I.coin(310 - (rw.item ? 60 : 0), y + 550, 30);
      U.text("+" + rw.coins, 350 - (rw.item ? 60 : 0), y + 553, 40, P.coin[2], { align: "left" });
      if (rw.item) { env.itemIcon(rw.item, 540, y + 548, 0.45); U.text("×1", 590, y + 553, 36, P.ink, { align: "left" }); }
      end();
      if (!s.flown && since(s) > 0.5) { s.flown = true; { const skad = naEkr(330, y + 550); fly(skad[0], skad[1], rw.coins); } env.sfx.reward(); }
      if (since(s) < 0.6) return;
      button("ok", 200, y + 760, 500, 120, P.mint, TX("SUPER!"), { size: 50, fn: () => close(s), shine: 2.5 });
    };

    /* ---------- ZGODA NA STATYSTYKI (pomiar.js) ----------
       Oba przyciski tej samej wielkości i bez nagrody za „tak”: zgoda ma być dobrowolna. „Wstecz” nic tu nie robi, trzeba wybrać. */
    SCREENS.pomiar = (s) => {
      const g = c(), y = 455, h = 1040, end = popup(s, y, h, TX("POMOŻESZ NAM?"), P.sky, { rw: 560, coins: false });
      const k = clamp(since(s) / 0.4, 0, 1);
      g.save(); g.translate(450, y + 170); g.scale(back(k), back(k));
      /* mały wykres: słupki to poziomy, jeden wyraźnie za niski */
      U.shadowed(16, 8, "rgba(44,53,102,0.22)", () => { g.fillStyle = "#FFFFFF"; U.rr(-170, -96, 340, 192, 34); g.fill(); }, [["r", -170, -96, 340, 192, 34]]);
      [118, 108, 96, 40, 34].forEach((v, i) => {
        const t = clamp(since(s, 0.2 + i * 0.07) / 0.4, 0, 1), hh = v * back(t), x = -136 + i * 58, tone = i === 3 ? P.peach : P.mint;
        if (hh <= 2) return;
        g.fillStyle = P.outline; U.rr(x - 4, 68 - hh, 48, hh + 4, 12); g.fill();
        g.fillStyle = tone[1]; U.rr(x, 72 - hh, 40, hh - 4, 9); g.fill();
      });
      g.restore();
      const w = (t, yy, size, col, lh) => U.wrap(t, 450, yy, 640, size, col, lh);
      w(TX("Czy możemy liczyć, ile osób gra i na których poziomach gracze odpadają? To nam pomoże poprawić trudne miejsca."), y + 330, 33, P.ink, 43);
      w(TX("Wysyłamy same liczby: bez imienia, konta i lokalizacji. Zdanie możesz zmienić w Opcjach."), y + 530, 27, P.ink2, 36);
      {
        const label = TX("Polityka prywatności"), lw = U.measure(label, 26, 800), ly = y + 656, pl = window.I18N.lang === "pl";
        U.text(label, 450, ly, 26, P.sky[2], { weight: 800, drop: false });
        g.fillStyle = P.sky[2]; g.fillRect(450 - lw / 2, ly + 16, lw, 3);
        hit("pmlink", 450 - lw / 2 - 10, ly - 28, lw + 20, 60, () => A.openUrl("https://industriesfatty-spec.github.io/ahoyrush/" + (pl ? "pl/polityka-prywatnosci.html" : "privacy.html")));
      }
      end();
      if (since(s) < 0.6) return;
      button("pmtak", 150, y + 714, 600, 112, P.mint, TX("TAK, ZGODA"), { size: 42, fn: () => { A.pomiarUstaw(true); close(s); } });
      button("pmnie", 150, y + 866, 600, 112, P.sky, TX("NIE, DZIĘKI"), { size: 42, fn: () => { A.pomiarUstaw(false); close(s); } });
    };

    /* ---------- NOWY DOPALACZ ---------- */
    SCREENS.unlock = (s) => {
      const g = c(), it = M.ITEMS[s.data.id], y = 520, h = 920;
      const end = popup(s, y, h, TX("NOWY DOPALACZ!"), P.lilac, { rw: 560, coins: false });
      const k = clamp(since(s) / 0.4, 0, 1), b = back(k) * (1 + Math.sin(now() * 3) * 0.04);
      U.rays(450, y + 250, 220, "rgba(220,200,255,0.9)", 12, 0.5);
      g.save(); g.translate(450, y + 250); g.scale(b, b);
      U.shadowed(16, 8, "rgba(44,53,102,0.25)", () => { g.fillStyle = "#FFFFFF"; g.beginPath(); g.arc(0, 0, 130, 0, 7); g.fill(); }, [["c", 0, 0, 130]]);
      env.itemIcon(s.data.id, 0, -6, 1.3);
      g.restore();
      U.text(it.name, 450, y + 430, 54, P.ink);
      U.wrap(it.about, 450, y + 488, 640, 27, P.ink2, 36, { pas: [y + 468, y + 554] });
      U.pill(170, y + 560, 560, 64, "#E6F9EE");
      U.text(FX.giftStart(s.data.gift), 450, y + 593, 28, P.mint[2], { max: 520 });
      end();
      if (since(s) < 0.6) return;
      button("ok", 200, y + 760, 500, 120, P.mint, TX("WYPRÓBUJ"), { size: 48, fn: () => close(s), shine: 2.5 });
    };

    /* ---------- PODPOWIEDŹ (22.12): zakup w trakcie poziomu; otwiera się dopiero, gdy gra już zna drogę do wygranej ---------- */
    const hintLamp = (y) => { const g = c(); g.fillStyle = U.vgrad(y - 120, y + 120, P.butter[0], "#FFFFFF"); g.beginPath(); g.arc(450, y, 118, 0, 7); g.fill(); env.itemIcon("hint", 450, y - 4 + Math.sin(now() * 2.6) * 4, 1.5); };
    SCREENS.hintBuy = (s) => {
      const it = M.ITEMS.hint, y = 510, h = 850, two = A.perly && it.pearls, out = () => { close(s); A.hintDrop(); };
      const end = popup(s, y, h, TX("PODPOWIEDŹ"), P.butter, { rw: 520 });
      hintLamp(y + 220);
      U.text(TX("Wiem, jak to wygrać!"), 450, y + 392, 44, P.ink, { max: 660 });
      U.text(TX("Pokażę Ci 3 kolejne łodzie do wysłania."), 450, y + 456, 32, P.ink2, { weight: 800, max: 680 });
      end();
      if (since(s) < 0.3) return;
      const go = () => { close(s); env.sfx.reward(); A.hintPaid(); };
      if (M.coins >= it.price) button("hbCoin", 150, y + 530, 600, 116, P.mint, TX("KUP"), { size: 44, price: it.price, shine: 3, fn: () => { if (M.buy("hint")) go(); } });
      else button("hbShop", 150, y + 530, 600, 116, P.butter, TX("ZDOBĄDŹ MONETY"), { size: 38, fn: () => { out(); open("shop"); } });
      if (two) pearlPrice("hbPearl", 150, y + 684, 600, 104, it.pearls, () => { if (M.buyPearls("hint")) { pearlPop = now(); go(); } else { out(); open("pearls"); } });
      else button("hbNo", 230, y + 692, 440, 92, P.sky, TX("NIE TERAZ"), { size: 34, fn: out });
      closeBtn(806, y - 4, out);
    };
    /* z tego miejsca nie ma wygranej: mówimy to wprost, nic nie pobieramy i pokazujemy tylko taki ratunek, który naprawdę pomaga */
    SCREENS.hintNo = (s) => {
      const d = s.data, y = 510, h = 864, out = () => { close(s); A.hintDrop(); };
      const end = popup(s, y, h, TX("PODPOWIEDŹ"), P.peach, { rw: 520, coins: false });
      hintLamp(y + 220);
      U.text(d.sure ? TX("Z tego miejsca nie da się już wygrać.") : TX("Nie widzę stąd drogi do wygranej."), 450, y + 396, 38, P.ink, { max: 680 });
      U.text(d.help === "berth" ? TX("Dodatkowa cuma to naprawi.") : d.help === "tow" ? TX("Holownik to naprawi.") : TX("Najlepiej zacząć od nowa."), 450, y + 452, 32, P.ink2, { weight: 800, max: 660 });
      U.text(TX("Podpowiedź zostaje u Ciebie."), 450, y + 502, 28, P.mint[2], { weight: 800, max: 660, drop: false });
      end();
      if (since(s) < 0.3) return;
      const free = M.has("berth");
      if (d.help === "berth") button("hnGo", 150, y + 562, 600, 116, free ? P.mint : P.butter, free ? TX("UŻYJ CUMY") : TX("WOLNA CUMA"), { size: 42, shine: 3, iconW: free ? 60 : 72, icon: free ? (x, yy) => I.berth(x, yy, 24) : (x, yy) => I.video(x, yy, 24), fn: () => { close(s); A.hintBerth(); } });
      else if (d.help === "tow") button("hnGo", 150, y + 562, 600, 116, P.mint, TX("HOLOWNIK"), { size: 42, shine: 3, iconW: 60, icon: (x, yy) => env.itemIcon("tow", x, yy - 4, 0.5), fn: () => { close(s); A.hintTow(d.boat); } });
      else button("hnGo", 150, y + 562, 600, 116, P.mint, TX("OD NOWA"), { size: 42, shine: 3, fn: () => { close(s); A.retry(); } });
      button("hnNo", 230, y + 714, 440, 92, P.sky, TX("GRAM DALEJ"), { size: 34, fn: out });
      closeBtn(806, y - 4, out);
    };

    /* ---------- NOWOŚĆ: odblokowana funkcja (nagroda dnia, zadania, wyzwanie) ---------- */
    const FEAT_INFO = {
      daily: { title: "Nagroda dnia", about: "Wracaj codziennie po prezent. Siódmy dzień to skrzynia.", tone: P.butter,
               icon: (x, y, k) => I.gift(x, y + 10 * k, 70 * k, P.peach), go: () => open("daily") },
      quests: { title: "Zadania dnia", about: "Trzy zadania na każdy dzień. Za komplet dostajesz skrzynię.", tone: P.sky,
                icon: (x, y, k) => I.scroll(x, y, 76 * k), go: () => open("quests") },
      challenge: { title: "Poziom dnia", about: "Jedna plansza dziennie, ta sama dla wszystkich. Zbieraj medale i odznaki.", tone: P.lilac,
                   icon: (x, y, k) => krag(medPic(3), x, y, Math.round(210 * k)), go: () => open("dzien") },
    };
    SCREENS.feature = (s) => {
      const g = c(), id = s.data.id, f = FEAT_INFO[id], y = 560, h = 860, inLevel = A.inLevel();
      const end = popup(s, y, h, TX("NOWOŚĆ!"), f.tone, { rw: 480, coins: false });
      const k = clamp(since(s) / 0.4, 0, 1), b = back(k) * (1 + Math.sin(now() * 3) * 0.04);
      U.rays(450, y + 250, 220, "rgba(255,226,140,0.85)", 12, 0.5);
      g.save(); g.translate(450, y + 250); g.scale(b, b);
      U.shadowed(16, 8, "rgba(44,53,102,0.25)", () => { g.fillStyle = "#FFFFFF"; g.beginPath(); g.arc(0, 0, 130, 0, 7); g.fill(); }, [["c", 0, 0, 130]]);
      f.icon(0, 0, 1);
      g.restore();
      U.text(TX(f.title), 450, y + 440, 52, P.ink, { max: 680 });
      U.wrap(TX(f.about), 450, y + 500, 640, 28, P.ink2, 38, { pas: [y + 482, y + 672] });
      end();
      if (since(s) < 0.6) return;
      /* w trakcie poziomu tylko informacja (ikonka czeka w porcie), w porcie od razu otwiera nowość */
      if (inLevel) button("ok", 200, y + 690, 500, 120, P.mint, TX("SUPER!"), { size: 50, fn: () => close(s), shine: 2.5 });
      else button("ok", 200, y + 690, 500, 120, P.mint, TX("ZOBACZ"), { size: 50, fn: () => { close(s); f.go(); }, shine: 2.5 });
    };
    /* pokaż nowość, jeśli jakaś funkcja właśnie się odblokowała; zwraca true, gdy okienko się otworzyło */
    function featurePopup(delay) {
      if (has("feature")) return false;
      const nf = M.newFeature();
      if (!nf) return false;
      open("feature", nf, delay || 0.5);
      return true;
    }

    /* ---------- REKLAMA (na razie odliczanie) ---------- */
    SCREENS.ad = (s) => {
      const g = c(), left = Math.ceil(2 - since(s));
      backdrop(1.2);
      U.panel(110, 700, 680, 520, { fill: "#2B3157", border: "rgba(255,255,255,0.15)" });
      I.video(450, 840, 60);
      U.text(TX("TU BĘDZIE REKLAMA"), 450, 960, 44, "#FFFFFF");
      U.text(TX("na razie to tylko próba"), 450, 1018, 26, "#AEB6DA", { weight: 800 });
      g.strokeStyle = "rgba(255,255,255,0.15)"; g.lineWidth = 12; g.beginPath(); g.arc(450, 1120, 50, 0, 7); g.stroke();
      g.strokeStyle = P.butter[1]; g.beginPath(); g.arc(450, 1120, 50, -Math.PI / 2, -Math.PI / 2 + clamp(since(s) / 2, 0, 1) * Math.PI * 2); g.stroke();
      U.text(String(Math.max(0, left)), 450, 1122, 44, "#FFFFFF");
      if (since(s) >= 2) { close(s); s.data.done(); }
    };
    /* w aplikacji prawdziwa reklama (reklamy.js); nagroda tylko za obejrzenie do końca */
    function ad(done) {
      const R = window.Reklamy;
      if (window.AHOY && window.AHOY.bezReklam) { setTimeout(done, 0); return; }
      if (!R || !R.native) { open("ad", { done }); return; }
      R.rewarded((r) => {
        if (r !== "skip") A.pomiarReklama(r === "ok");
        if (r === "ok") done();
        else if (r === "none") toast(TX("Brak reklamy"), TX("Spróbuj za chwilę"), "video");
      });
    }

    /* ---------- pętla ---------- */
    function draw() {
      hits = [];
      dimNow = 0;
      landFlies();
      /* wydajność (20.12): okienko na wierzchu z pełnym przyciemnieniem (80–90% granatu) zasłania port prawie całkiem,
         a sam port pod spodem to ~200 operacji na klatkę (śnieg, fale, łódź). Wtedy ekrany pod okienkiem bierzemy
         z klatki zapamiętanej tuż przed zamrożeniem; okienko, monety i napisy idą dalej na żywo. Jak w game.js pod planszą. */
      const n = stack.length, g0 = env.ctx, cv0 = g0.canvas;
      const fkey = n >= 2 ? cv0.width + "x" + cv0.height + "|" + stack.slice(0, n - 1).map((s) => s.type + ":" + (s.tab || 0)).join(",") : "";
      const frozen = n >= 2 && topDimLast >= 0.99 && freezeCv && freezeKey === fkey && now() >= stack[n - 1].t;
      if (frozen) { g0.save(); g0.setTransform(1, 0, 0, 1, 0, 0); g0.drawImage(freezeCv, 0, 0); g0.restore(); }
      for (let i = frozen ? n - 1 : 0; i < n; i++) {
        const s = stack[i];
        if (!s) break;                                             // ekran pod spodem właśnie zamknął wszystko (koniec odpływania)
        if (now() < s.t) continue;
        const before = hits.length;
        if (i === n - 1) dimScreen = 0;
        SCREENS[s.type](s);
        if (pcOkno) { pcOkno = false; HT = { dx: 0, dy: 0, k: 1 }; g0.restore(); }
        if (i < n - 1) hits.length = before;                       // dotyk tylko dla ekranu na wierzchu
        else topDimLast = dimScreen;
        if (!frozen && i === n - 2 && topDimLast >= 0.99 && typeof document !== "undefined") {
          if (!freezeCv) freezeCv = document.createElement("canvas");
          if (freezeCv.width !== cv0.width || freezeCv.height !== cv0.height) { freezeCv.width = cv0.width; freezeCv.height = cv0.height; }
          const fg = freezeCv.getContext("2d"); fg.globalCompositeOperation = "copy"; fg.drawImage(cv0, 0, 0); fg.globalCompositeOperation = "source-over";
          freezeKey = fkey;
        }
      }
      if (n < 2) { topDimLast = 0; freezeKey = ""; }
      if (flies.length && !stack.some((s) => ["home", "win", "lose", "daily", "quests", "shop", "rankup"].includes(s.type))) coinsPill();
      drawFlies();
      drawToasts();
      dimLast = dimNow;
      if (mysz) szukajMyszy();
    }
    /* Enter i spacja: główny zielony przycisk ekranu (nigdy zakup ani kasowanie postępu) */
    function enter() {
      const s = top();
      if (!s) return false;
      if (now() < s.t + 0.35 || s.type === "ad") return true;
      for (let i = hits.length - 1; i >= 0; i--) if (hits[i].enter) { const h = hits[i]; press(h.x + h.w / 2, h.y + h.h / 2); return true; }
      return true;
    }
    function press(x, y) {
      const s = top();
      if (!s) return false;
      /* nad wygraną czeka jeszcze okienko (awans, skrzynia portu): stuknięcie pokazuje je od razu, zamiast nic nie robić */
      if (now() < s.t && stack.length > 1 && now() > stack[0].t + 0.6) { for (const w of stack) w.t = Math.min(w.t, now()); return true; }
      if (now() < s.t + 0.2 || s.type === "ad") return true;
      for (let i = hits.length - 1; i >= 0; i--) {
        const h = hits[i];
        if (x >= h.x && x <= h.x + h.w && y >= h.y - 6 && y <= h.y + h.h + 6) {
          pressed = h.id; pressedAt = now();
          if (h.drag) { dragging = h; h.drag.move(x, y); return true; }  // suwak: bez kliknięcia, dźwięk po puszczeniu
          env.sfx.pop();
          hits = [];                                                  // lista jest z poprzedniej klatki: drugi palec przed następną trafiłby w przycisk okna, którego już nie ma (podwójny zakup)
          h.fn(x, y);
          return true;
        }
      }
      return true;                                                   // ekran zasłania planszę: stuknięcie obok nic nie robi
    }
    /* przeciąganie suwaka: palec może wyjechać poza wiersz, liczy się tylko poziome położenie */
    function move(x, y) { if (dragging) dragging.drag.move(x, y); }
    function release() { if (dragging) { const d = dragging; dragging = null; if (d.drag.end) d.drag.end(); } }
    /* systemowe „wstecz” (Android): naciska krzyżyk / strzałkę ekranu na wierzchu; w menu wraca na Port, a z Portu wychodzi.
       Ekranów bez krzyżyka (wygrana, przegrana, koło, reklama) nie zamyka, żeby nie przepadła nagroda ani wybór. */
    function sysBack() {
      const s = top();
      if (!s) return "pause";
      if (now() < s.t + 0.2 || s.type === "ad") return "busy";
      for (let i = hits.length - 1; i >= 0; i--) {
        const h = hits[i];
        if (h.id === "close" || h.id === "wBack" || h.id === "cBack" || h.id === "pBack") { pressed = h.id; pressedAt = now(); hits = []; env.sfx.pop(); h.fn(); return "closed"; }
      }
      if (s.type === "home") { if (tab !== 1) { setTab(1); return "tab"; } return "exit"; }
      return "none";
    }
    /* menu zawsze otwiera się na zakładce Port */
    const openHome = () => {
      const l = M.takeLate();
      if (l && (l.coins || l.items.length)) toast(TX("Zaległe nagrody"), [l.coins ? FX.coins(l.coins) : ""].concat(l.items.map((i) => M.ITEMS[i.item].name + " ×" + i.n)).filter(Boolean).join("  •  "), "gift");
      tab = 1; tabFrom = 1; tabAt = -10; departAt = -1; tapAt = -1; drops = []; rings = []; return open("home"); };

    /* gra schodzi w tło (iPhone): zapamiętana klatka pod okienkiem powstanie od nowa przy pierwszym rysowaniu */
    function freeMemory() { U.release(); BUZIE = new WeakMap(); freezeKey = ""; if (freezeCv) freezeCv.width = freezeCv.height = 0; }
    return { freeMemory, tidy: U.tidy, open: (type, data, delay) => (type === "home" ? openHome() : open(type, data, delay)), close, closeAll, top, has, pausing, draw, press, move, release, enter, over: (x, y) => { mysz = x === null ? null : [x, y]; return mysz ? szukajMyszy() : null; }, back: sysBack, covers: () => stack.some((s) => s.type === "home" && now() >= s.t), dimmed: () => dimLast >= 0.99, toast, questToasts, fly, ad, promo, featurePopup,
             setTab, get tab() { return tab; },
             get stack() { return stack; }, get hits() { return hits; }, get ranking() { return RK; } };
  }
  root.Ekrany = Ekrany;
})(this);
