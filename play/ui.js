/* Zestaw elementów interfejsu Przystani (od 18.12): pastelowa paleta, miękkie cienie, „mięsiste” przyciski z wargą,
   wstęgi, paski z ruchomymi paskami, błysk przelatujący po przycisku i ikony rysowane wektorowo (zamiast emoji, które
   na każdym telefonie wyglądają inaczej). Wszystko rysuje na płótnie gry w jednostkach 900 × 1948. */
(function (root) {
  "use strict";
  /* ---------- pieczątki (19.12) ----------
     Drobne, powtarzalne kształty (płatki śniegu, lampki, cienie, ludziki w łodziach) rysujemy raz do wspólnego atlasu
     i potem już tylko kopiujemy. Na słabym Androidzie (Redmi 13C, Mali-G52) setki osobnych fill() na klatkę zjadały
     płynność, a kopie z jednego obrazka karta graficzna robi jedną paczką. Atlas jest wspólny dla gry i ekranów. */
  const ATLAS = { cv: null, g: null, x: 0, y: 0, row: 0, full: false, map: new Map(), K: 2, S: 1024, over: null, ver: 0 };
  const TITLES = new Map();
  const FITS = new Map();     // fit(): dopasowany rozmiar napisu   // całe napisy 3D jako gotowe obrazki (title)
  const LIGHT = typeof OffscreenCanvas !== "undefined" && typeof navigator !== "undefined" && /Chrome\//.test(navigator.userAgent) && !/[?&]plotna/.test(location.search) && !!OffscreenCanvas.prototype.transferToImageBitmap;
  /* „kartka” na obrazek malowany raz (litera, napis, mały cień, pomniejszona kopia); seal() robi z niej nieruchomy obrazek.
     WebView (Redmi 13C, 21.12) przyspiesza kartą graficzną tylko część płócien, a gra miała ich ok. 740, z tego 540 na same litery.
     Po powrocie z tła rozdawał przyspieszenie od nowa, główne płótno zostawało w trybie wolnym i gra schodziła z 60 do 2–11 FPS na stałe.
     Obrazki (ImageBitmap) nie są płótnami. Tylko silnik Chrome; iPhone zostaje przy zwykłych płótnach. „?plotna” wyłącza (do porównań). */
  function paper(w, h) {
    if (LIGHT) { const cv = new OffscreenCanvas(w, h), g = cv.getContext("2d", { willReadFrequently: true }); if (g) return [cv, g]; }
    const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
    return [cv, cv.getContext("2d")];
  }
  const seal = (cv) => { if (cv.transferToImageBitmap) return cv.transferToImageBitmap(); cv.__still = true; return cv; };
  const drop = (im) => { if (im.close) im.close(); else im.width = im.height = 0; };
  const SHADOWS = new Map(); SHADOWS.t0 = -1; SHADOWS.made = 0; SHADOWS.px = 0;      // gotowe cienie (patrz shadowed)
  function UI(getCtx, getNow) {
    const c = () => ATLAS.over || getCtx(), now = getNow;
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

    /* paleta: kremowe karty, atrament granatowy, pastelowe akcenty z ciemniejszą „wargą” do przycisków */
    const P = {
      /* od 18.12 wieczorem jaskrawo (jak topowe gry): mocne kolory, jasnoniebieskie wnętrza okien, białe karty */
      ink: "#1F2B66", ink2: "#4A5A92", ink3: "#8A97BF",
      cream: "#EAF7FF", cream2: "#D2EEFF", paper: "#FFFFFF", line: "#A9D8F7",
      sky: ["#7FD8FF", "#24A8F5", "#0F6CC2"], mint: ["#9CF26A", "#3DC72B", "#1E8618"],
      peach: ["#FFA884", "#FF5C3D", "#C2301E"], butter: ["#FFE85E", "#FFB619", "#C47200"],
      lilac: ["#CDA4FF", "#8E4FF5", "#5422B8"], pink: ["#FFA3D4", "#FF4FA7", "#C01E73"],
      grey: ["#E3E7F0", "#B4BCCF", "#8590A8"], coin: ["#FFE680", "#FFB83A", "#C77800"],
      gold: "#FFC23D", shadow: "rgba(44,53,102,0.22)",
      outline: "#1C2766",                                  // obrys „naklejki” (od 18.12, wg zrzutów Rafała)
    };
    const FONT = '"Nunito", ui-rounded, "Arial Rounded MT Bold", "Arial Black", "Segoe UI Black", system-ui, sans-serif';
    const font = (size, weight) => (weight || 900) + " " + size + "px " + FONT;

    /* ---------- kształty ---------- */
    function rr(x, y, w, h, r) {
      const g = c();
      r = Math.min(r, w / 2, h / 2);
      g.beginPath();
      g.moveTo(x + r, y);
      g.arcTo(x + w, y, x + w, y + h, r);
      g.arcTo(x + w, y + h, x, y + h, r);
      g.arcTo(x, y + h, x, y, r);
      g.arcTo(x, y, x + w, y, r);
      g.closePath();
    }
    /* Miękki cień pod kształtem. Rozmycie shadowBlur liczone w każdej klatce było najdroższą rzeczą na słabym Androidzie
       (Redmi 13C, 19.12: ekran główny 14 FPS z cieniami, 55–60 bez). Gdy wołający poda kształt (shape), cień jest liczony
       raz do osobnego płótna i potem tylko kopiowany; wygląda tak samo, bo rozmycie i przesunięcie są, jak w oryginale,
       w pikselach ekranu, a kształt w aktualnej transformacji. Kształt: lista ["r", x, y, w, h, r] (zaokrąglony prostokąt),
       ["c", x, y, promień], ["p", [x1, y1, x2, y2, …]] (wielokąt). Bez kształtu rysuje po staremu. */
    function shadowed(blur, dy, col, fn, shape) {
      const g = c();
      if (shape && !ATLAS.over && typeof document !== "undefined") {
        const sp = shadowSprite(g, shape, blur, dy, col || P.shadow);
        if (sp) {
          g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(sp.cv, sp.x, sp.y); g.restore();
          fn();
          return;
        }
      }
      g.save();
      g.shadowColor = col || P.shadow; g.shadowBlur = blur; g.shadowOffsetY = dy;
      fn();
      g.restore();
    }
    function shapePath(g, shape, ox, oy) {
      g.beginPath();
      for (const s of shape) {
        if (s[0] === "r") {
          const x = s[1] - ox, y = s[2] - oy, w = s[3], h = s[4], r = Math.min(s[5], w / 2, h / 2);
          g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
          g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
        } else if (s[0] === "c") { g.moveTo(s[1] - ox + s[3], s[2] - oy); g.arc(s[1] - ox, s[2] - oy, s[3], 0, 7); }
        else { const p = s[1]; g.moveTo(p[0] - ox, p[1] - oy); for (let i = 2; i < p.length; i += 2) g.lineTo(p[i] - ox, p[i + 1] - oy); g.closePath(); }
      }
    }
    function shadowSprite(g, shape, blur, dy, col) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const s of shape) {
        if (s[0] === "r") { x0 = Math.min(x0, s[1]); y0 = Math.min(y0, s[2]); x1 = Math.max(x1, s[1] + s[3]); y1 = Math.max(y1, s[2] + s[4]); }
        else if (s[0] === "c") { x0 = Math.min(x0, s[1] - s[3]); y0 = Math.min(y0, s[2] - s[3]); x1 = Math.max(x1, s[1] + s[3]); y1 = Math.max(y1, s[2] + s[3]); }
        else for (let i = 0; i < s[1].length; i += 2) { x0 = Math.min(x0, s[1][i]); y0 = Math.min(y0, s[1][i + 1]); x1 = Math.max(x1, s[1][i]); y1 = Math.max(y1, s[1][i + 1]); }
      }
      if (!(x1 > x0 && y1 > y0)) return null;
      const m = g.getTransform(), q = (v) => Math.round(v * 100) / 100;
      const a = q(m.a), b = q(m.b), cc = q(m.c), d = q(m.d);
      if (!a && !b) return null;
      const rel = shape.map((s) => s[0] === "p" ? ["p", s[1].map((v, i) => q(v - (i % 2 ? y0 : x0)))] : [s[0], q(s[1] - x0), q(s[2] - y0)].concat(s.slice(3).map(q)));
      const key = blur + "|" + dy + "|" + col + "|" + a + "," + b + "," + cc + "," + d + "|" + JSON.stringify(rel);
      let sp = SHADOWS.get(key);
      if (sp) { SHADOWS.delete(key); SHADOWS.set(key, sp); }     // używany: na koniec kolejki, wylatują najdawniej używane
      if (!sp) {
        const t = now();
        if (t - SHADOWS.t0 > 0.5 || t < SHADOWS.t0) { SHADOWS.t0 = t; SHADOWS.made = 0; }
        if (++SHADOWS.made > 24) return null;                  // kształt zmienia się co klatkę: nie zapychamy pamięci
        const bw = x1 - x0, bh = y1 - y0, xs = [0, a * bw, cc * bh, a * bw + cc * bh], ys = [0, b * bw, d * bh, b * bw + d * bh];
        const mnx = Math.min(...xs), mxx = Math.max(...xs), mny = Math.min(...ys), mxy = Math.max(...ys);
        const pad = Math.ceil(blur * 1.6 + Math.abs(dy) + 3), W = Math.ceil(mxx - mnx + pad * 2), H = Math.ceil(mxy - mny + pad * 2);
        if (W * H > 4e6) return null;
        /* limit pamięci (21.12, iPhone): każda klatka animacji okienka (inna skala) robiła nowy cień w pełnym rozmiarze;
           po przejściu przez ekrany było 126 cieni = 126 MB płócien. Teraz najwyżej 6 mln pikseli (24 MB) i 160 sztuk. */
        for (const [k, o] of SHADOWS) { if (SHADOWS.px + W * H <= 6e6 && SHADOWS.size < 160) break; SHADOWS.delete(k); SHADOWS.px -= o.cv.width * o.cv.height; drop(o.cv); }
        /* duże cienie (okienka) rozmywa karta graficzna, procesor robiłby to za długo */
        let cv, sg;
        if (W * H > 160000) { cv = document.createElement("canvas"); cv.width = W; cv.height = H; sg = cv.getContext("2d"); } else [cv, sg] = paper(W, H);
        const OFF = W + 50;
        sg.setTransform(a, b, cc, d, pad - mnx + OFF, pad - mny);
        sg.shadowColor = col; sg.shadowBlur = blur; sg.shadowOffsetX = -OFF; sg.shadowOffsetY = dy;
        shapePath(sg, rel, 0, 0); sg.fillStyle = "#000"; sg.fill();
        sp = { cv: seal(cv), ox: mnx - pad, oy: mny - pad };
        SHADOWS.set(key, sp); SHADOWS.px += W * H;
      }
      return { cv: sp.cv, x: m.a * x0 + m.c * y0 + m.e + sp.ox, y: m.b * x0 + m.d * y0 + m.f + sp.oy };
    }
    /* te same przejścia kolorów co klatkę: jeden obiekt zamiast kilkunastu nowych (24.12) */
    const VGRAD = new Map();
    function vgrad(y0, y1, a, b) {
      const key = y0 + "|" + y1 + "|" + a + "|" + b, old = VGRAD.get(key);
      if (old) return old;
      if (VGRAD.size > 300) VGRAD.clear();
      const gr = c().createLinearGradient(0, y0, 0, y1);
      gr.addColorStop(0, a); gr.addColorStop(1, b);
      VGRAD.set(key, gr);
      return gr;
    }

    /* ---------- tekst ---------- */
    /* wydajność (20.12): wynik zależy tylko od napisu, szerokości i kroju, więc liczymy go raz (było kilka measureText co klatkę) */
    /* małe okno na komputerze (portale wymagają napisów od 11 px w oknie 800×450): napis rośnie do tej wielkości, najwyżej 1,6 raza,
       a gdy ma podaną szerokość, nie wyjdzie poza nią. W dużym oknie i na telefonie UI.minPx = 0 i nic się nie zmienia. */
    function atLeast(s) {
      const minPx = window.UI.minPx; if (!minPx) return s;
      const m = c().getTransform(), k = Math.hypot(m.c, m.d);
      return k > 0 ? Math.max(s, Math.min(s * 1.6, Math.ceil(minPx / k * 2) / 2)) : s;
    }
    function fit(t, maxW, size, weight) {
      const key = t + "|" + maxW + "|" + size + "|" + (weight || "");
      const hit = FITS.get(key);
      if (hit !== undefined) return hit;
      const g = c();
      let s = size;
      do { g.font = font(s, weight); if (g.measureText(t).width <= maxW) break; s -= 1; } while (s > 12);
      if (FITS.size > 500) FITS.clear();
      FITS.set(key, s);
      return s;
    }
    /* o: align, weight, max, stroke, sw, shadow (kolor cienia pod literami, jak wytłoczenie) */
    function text(t, x, y, size, color, o) {
      o = o || {};
      if (!o.gotowy) size = atLeast(size);                       // wrap dobrał już rozmiar
      const g = c(), s = o.max ? fit(t, o.max, size, o.weight) : size;
      g.font = font(s, o.weight);
      g.textAlign = o.align || "center";
      g.textBaseline = "middle";
      g.lineJoin = "round";
      if (o.stroke) {
        const sw = o.sw || s * 0.22;
        if (o.drop !== false) {
          g.lineWidth = sw; g.strokeStyle = "rgba(10,16,60,0.45)"; g.strokeText(t, x, y + s * 0.14);
          g.strokeStyle = o.stroke; g.strokeText(t, x, y + s * 0.08);
        }
        g.lineWidth = sw; g.strokeStyle = o.stroke; g.strokeText(t, x, y);
      } else if (o.shadow) { g.fillStyle = o.shadow; g.fillText(t, x, y + Math.max(2, s * 0.07)); }
      /* biały napis z obrysem: lekki gradient od czystej bieli do ciepłego kremu i połysk u góry */
      if (o.stroke && color === "#FFFFFF" && s >= 26 && o.flat !== true) {
        const gr = g.createLinearGradient(0, y - s * 0.5, 0, y + s * 0.5);
        gr.addColorStop(0, "#FFFFFF"); gr.addColorStop(0.5, "#FFFFFF"); gr.addColorStop(1, "#FFF0B8");
        g.fillStyle = gr;
      } else g.fillStyle = color;
      g.fillText(t, x, y);
      return s;
    }
    /* tytuł jak w grach mobilnych: wytłoczenie 3D pod spodem, gruby ciemny obrys, wypełnienie gradientem
       (biel → kolor), połysk na górnej połowie liter; o.wave – litery lekko falują, o.fill – [góra, dół] */
    /* każda litera tytułu rysowana raz do pamięci (dwie warstwy: spód = cień, wytłoczenie, obrys; wierzch =
       gradient i połysk) w rozdzielczości ekranu; potem tylko kopiowana. Wytłoczenie ma warstwę co 1 piksel,
       więc łuki liter są gładkie, a klatka nie płaci za setki obrysów. */
    const GLYPH = new Map();
    if (typeof document !== "undefined" && document.fonts && document.fonts.addEventListener)
      document.fonts.addEventListener("loadingdone", () => { GLYPH.clear(); TITLES.clear(); QUICK.clear(); FITS.clear(); });   // nowy krój: litery, całe napisy i dopasowania od nowa
    function glyph(ch, s, fill, ol, sw, depth, deep, dsc) {
      const key = [ch, s, fill.join(), ol, sw, depth, deep, dsc].join("|");
      let gl = GLYPH.get(key);
      if (gl) { gl.at = performance.now(); return gl; }
      if (GLYPH.size > 1600) { let n = 400; for (const k of GLYPH.keys()) { GLYPH.delete(k); if (--n <= 0) break; } }   // najstarsze, nie wszystkie naraz
      const m = c(); m.font = font(s);
      const cw = m.measureText(ch).width, pad = sw / 2 + 3, top = s * 0.62 + sw / 2 + 2;
      const w = cw + pad * 2, h = top + s * 0.62 + sw / 2 + depth + s * 0.08 + 4;
      const mk = () => {
        const [cv, x] = paper(Math.max(1, Math.ceil(w * dsc)), Math.max(1, Math.ceil(h * dsc)));
        x.scale(dsc, dsc);
        x.font = font(s); x.textBaseline = "middle"; x.textAlign = "left"; x.lineJoin = "round"; x.lineWidth = sw;
        return [cv, x];
      };
      const [bc, b] = mk(), [fc, f] = mk(), px = pad, py = top;
      b.strokeStyle = "rgba(8,12,48,0.35)"; b.strokeText(ch, px, py + depth + s * 0.06);
      b.strokeStyle = deep;
      for (let k = depth; k > 0; k -= 1 / dsc) b.strokeText(ch, px, py + k);
      b.strokeStyle = ol; b.strokeText(ch, px, py);
      const gr = f.createLinearGradient(0, py - s * 0.45, 0, py + s * 0.42);
      gr.addColorStop(0, fill[0]); gr.addColorStop(0.3, fill[0]); gr.addColorStop(0.78, fill[1]); gr.addColorStop(1, fill[2] || fill[1]);
      f.fillStyle = gr; f.fillText(ch, px, py);
      const sh = f.createLinearGradient(0, py - s * 0.42, 0, py - s * 0.02);
      sh.addColorStop(0, "rgba(255,255,255,0.75)"); sh.addColorStop(1, "rgba(255,255,255,0)");
      f.save(); f.beginPath(); f.rect(0, 0, w, py - s * 0.02); f.clip(); f.fillStyle = sh; f.fillText(ch, px, py); f.restore();
      gl = { b: seal(bc), f: seal(fc), pad, top, w, h, at: performance.now() };
      GLYPH.set(key, gl);
      return gl;
    }
    const QUICK = new Map();
    /* obrys liter (0,24 wysokości) zjadał prawie całą spację i „DAILY REWARD” czytało się jak jedno słowo: w napisach 3D spacja jest szersza */
    const SPACE = 0.13;
    const spaces = (t) => { let n = 0; for (const ch of t) if (ch === " ") n++; return n; };
    function titleW(t, s) { const g = c(); g.font = font(s); return g.measureText(t).width + spaces(t) * s * SPACE; }
    function fitTitle(t, maxW, size) { let s = fit(t, maxW, size); if (spaces(t)) while (s > 12 && titleW(t, s) > maxW) s -= 1; return s; }
    /* sprzątanie pamięci (24.12): litery są potrzebne tylko do złożenia napisu, a po przejściu przez ekrany zostawało ich ok. 1000
       (na iPhonie każda to osobne płótno). Nieużywane od 20 s oddajemy; potrzebne znowu, namalują się same. */
    function tidy() {
      const t = performance.now();
      for (const [k, gl] of GLYPH) if (t - gl.at > 20000) { GLYPH.delete(k); drop(gl.b); drop(gl.f); }
    }
    /* gra schodzi w tło: oddajemy wszystko, co da się namalować od nowa (litery, napisy, cienie) */
    function release() {
      for (const gl of GLYPH.values()) { drop(gl.b); drop(gl.f); }
      for (const tc of TITLES.values()) drop(tc.cv);
      for (const q of QUICK.values()) drop(q.tc.cv);              // napisy, które wypadły z TITLES, a tu jeszcze były
      for (const sp of SHADOWS.values()) drop(sp.cv);
      GLYPH.clear(); TITLES.clear(); QUICK.clear(); SHADOWS.clear(); SHADOWS.px = 0;
    }
    function title(t, x, y, size, o) {
      o = o || {}; size = atLeast(size);
      const g = c();
      /* wydajność (21.12): napis już złożony trafia na ekran bez mierzenia liter (na planszy ok. 50 pomiarów na klatkę) */
      const quick = !o.wave && !ATLAS.over && typeof document !== "undefined";
      let qk = "";
      if (quick) {
        const m = g.getTransform();
        qk = t + "|" + size + "|" + (o.max || "") + "|" + (o.fill || "") + "|" + (o.outline || "") + "|" + (o.sw || "") + "|" + (o.depth === undefined ? "" : o.depth) + "|" + (o.deep || "") + "|" + Math.max(0.5, Math.ceil(Math.hypot(m.c, m.d) * 4) / 4);
        const q = QUICK.get(qk);
        if (q) {
          const x0 = o.align === "left" ? x : o.align === "right" ? x - q.total : x - q.total / 2;
          g.drawImage(q.tc.cv, x0 + q.tc.dx, y + q.tc.dy, q.tc.w, q.tc.h); g.textAlign = "center"; g.textBaseline = "middle"; g.lineJoin = "round"; g.font = q.font;
          return q.s;
        }
      }
      const s = o.max ? fitTitle(t, o.max, size) : size;
      const fill = o.fill || ["#FFFFFF", "#FFE45C"], ol = o.outline || P.outline, sw = o.sw || s * 0.24, depth = o.depth === undefined ? s * 0.11 : o.depth;
      g.font = font(s); g.textBaseline = "middle"; g.lineJoin = "round"; g.textAlign = "left";
      const chars = [...t], total = g.measureText(t).width + spaces(t) * s * SPACE;
      let x0 = o.align === "left" ? x : o.align === "right" ? x - total : x - total / 2;
      let before = 0;
      const pos = chars.map((ch, i) => {
        const px = x0 + g.measureText(chars.slice(0, i).join("")).width + before * s * SPACE;
        if (ch === " ") before++;
        const dy = o.wave ? Math.sin(now() * 3.2 - i * 0.55) * s * 0.045 : 0;
        return [ch, px, y + dy];
      });
      const tr = g.getTransform(), dsc = Math.max(0.5, Math.ceil(Math.hypot(tr.c, tr.d) * 4) / 4);
      /* wydajność (20.12): na tanim Androidzie każdy obrazek to osobna praca karty graficznej, a napis to 2 obrazki na literę
         („REKLAMA” = 14). Napis bez falowania składamy raz do jednego płótna i dalej wklejamy go w całości. */
      if (!o.wave && !ATLAS.over && typeof document !== "undefined") {
        const key = t + "|" + s + "|" + fill + "|" + ol + "|" + sw + "|" + depth + "|" + (o.deep || "") + "|" + dsc;
        let tc = TITLES.get(key);
        if (!tc) {
          const gls0 = pos.map(([ch]) => ch === " " ? null : glyph(ch, s, fill, ol, sw, depth, o.deep || "#0D1447", dsc));
          let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
          pos.forEach(([, px, py], i) => { const q = gls0[i]; if (!q) return; x1 = Math.min(x1, px - q.pad); y1 = Math.min(y1, py - q.top); x2 = Math.max(x2, px - q.pad + q.w); y2 = Math.max(y2, py - q.top + q.h); });
          if (x2 > x1) {
            const R = gls0.find(Boolean).b.width / gls0.find(Boolean).w;
            const [pc, tg] = paper(Math.ceil((x2 - x1) * R) + 2, Math.ceil((y2 - y1) * R) + 2); tg.scale(R, R); tg.translate(1 / R - x1, 1 / R - y1);
            for (let pass = 0; pass < 2; pass++) pos.forEach(([, px, py], i) => { const q = gls0[i]; if (q) tg.drawImage(pass ? q.f : q.b, px - q.pad, py - q.top, q.w, q.h); });
            const cv = seal(pc);
            tc = { cv, dx: x1 - x0 - 1 / R, dy: y1 - y - 1 / R, w: cv.width / R, h: cv.height / R };
            TITLES.set(key, tc);
            if (TITLES.size > 160) TITLES.delete(TITLES.keys().next().value);
          }
        }
        if (tc && quick) { QUICK.set(qk, { tc, total, s, font: font(s) }); if (QUICK.size > 200) QUICK.delete(QUICK.keys().next().value); }
        if (tc) { g.drawImage(tc.cv, x0 + tc.dx, y + tc.dy, tc.w, tc.h); g.textAlign = "center"; return s; }
      }
      const gls = pos.map(([ch]) => ch === " " ? null : glyph(ch, s, fill, ol, sw, depth, o.deep || "#0D1447", dsc));
      for (let pass = 0; pass < 2; pass++)
        pos.forEach(([, px, py], i) => {
          const gl = gls[i]; if (!gl) return;
          g.drawImage(pass ? gl.f : gl.b, px - gl.pad, py - gl.top, gl.w, gl.h);
        });
      g.textAlign = "center";
      return s;
    }
    function measure(t, size, weight) { const g = c(); g.font = font(atLeast(size), weight); return g.measureText(t).width; }
    function wrap(t, x, y, maxW, size, color, lineH, o) {
      o = o || {};
      const g = c(), words = t.split(" ");
      const lam = (s) => {
        g.font = font(s, o.weight || 800);
        const out = []; let line = "";
        for (const w of words) { const tr = line ? line + " " + w : w; if (g.measureText(tr).width > maxW && line) { out.push(line); line = w; } else line = tr; }
        if (line) out.push(line);
        return out;
      };
      let big = atLeast(size), lines = lam(big);
      /* o.pas = [góra, dół]: powiększony opis rośnie tylko tyle, ile zmieści się między nazwą a przyciskiem (31.12, telefon w poziomie) */
      if (big > size && o.pas) while (big > size && (lines.length - 1) * Math.max(lineH, big * 1.12) + big > o.pas[1] - o.pas[0]) lines = lam(big = Math.max(size, big - 1));
      if (big > size) {                                          // powiększony opis: odstęp linii rośnie z nim, a całość zostaje na tym samym środku
        const n0 = lam(size).length, lh = Math.max(lineH, big * 1.12);
        y -= ((lines.length - 1) * lh - (n0 - 1) * lineH) / 2; lineH = lh; size = big;
        if (o.pas) y = Math.max(o.pas[0] + big / 2, Math.min(y, o.pas[1] - big / 2 - (lines.length - 1) * lh));
      }
      lines.forEach((l, i) => text(l, x, y + i * lineH, size, color, Object.assign({ weight: 800, gotowy: true }, o)));
      return lines.length;
    }

    /* ---------- powierzchnie ---------- */
    /* karta: kremowa, z miękkim cieniem i jaśniejszym brzegiem u góry */
    /* o.frame = paleta: gruby ciemny obrys i kolorowa rama wokół kremowego środka (okienka) */
    function panel(x, y, w, h, o) {
      o = o || {};
      const g = c(), r = o.r || 44;
      if (o.frame) {
        const f = o.frame;
        shadowed(36, 16, "rgba(20,24,70,0.4)", () => { g.fillStyle = P.outline; rr(x - 20, y - 20, w + 40, h + 40, r + 20); g.fill(); }, [["r", x - 20, y - 20, w + 40, h + 40, r + 20]]);
        g.fillStyle = vgrad(y - 14, y + h + 14, f[0], f[1]); rr(x - 14, y - 14, w + 28, h + 28, r + 14); g.fill();
        g.fillStyle = f[2]; rr(x - 3, y - 2, w + 6, h + 8, r + 2); g.fill();
        g.fillStyle = o.fill || vgrad(y, y + h, "#F2FAFF", "#CBEBFF"); rr(x, y, w, h, r); g.fill();
        return;
      }
      shadowed(o.blur || 40, o.dy || 18, o.shadow || P.shadow, () => { g.fillStyle = o.fill || P.cream; rr(x, y, w, h, r); g.fill(); }, [["r", x, y, w, h, r]]);
      if (o.border !== false) { g.strokeStyle = o.border || "rgba(255,255,255,0.9)"; g.lineWidth = 4; rr(x + 2, y + 2, w - 4, h - 4, r - 2); g.stroke(); }
    }
    /* wklęsłe pole w karcie (lista, siatka) */
    function well(x, y, w, h, r, fill) {
      const g = c();
      g.fillStyle = fill || P.cream2; rr(x, y, w, h, r || 30); g.fill();
      g.save(); rr(x, y, w, h, r || 30); g.clip();
      g.strokeStyle = "rgba(20,90,170,0.12)"; g.lineWidth = 8; rr(x - 2, y + 2, w + 4, h + 6, r || 30); g.stroke();
      g.restore();
    }
    /* kafelek: biały, lekko uniesiony; tone = jedna z palet (obwódka i tło w odcieniu) */
    function tile(x, y, w, h, o) {
      o = o || {};
      const g = c(), r = o.r || 28, tone = o.tone;
      g.fillStyle = tone ? tone[2] : "#8CC6EE"; rr(x, y + 6, w, h, r); g.fill();
      g.fillStyle = o.fill || (tone ? vgrad(y, y + h, "#FFFFFF", tone[0]) : "#FFFFFF"); rr(x, y, w, h, r); g.fill();
      if (o.outline !== false) { g.strokeStyle = tone ? tone[1] : "#9FD3F5"; g.lineWidth = 4; rr(x + 2, y + 2, w - 4, h - 4, r - 2); g.stroke(); }
      if (o.glow) { g.strokeStyle = o.glow; g.lineWidth = o.gw || 7; rr(x - 2, y - 2, w + 4, h + 4, r + 2); g.stroke(); }
    }
    /* wstęga z tytułem nad kartą, z zawiniętymi końcami */
    function ribbon(cx, y, w, ttl, tone, size) {
      const g = c(), h = 104, x = cx - w / 2;
      g.fillStyle = tone[2]; g.strokeStyle = P.outline; g.lineWidth = 6; g.lineJoin = "round";
      [[x - 34, 1], [x + w + 34, -1]].forEach(([ex, s]) => {
        g.beginPath(); g.moveTo(ex, y + 22); g.lineTo(ex + s * 70, y + 22); g.lineTo(ex + s * 70, y + h + 12); g.lineTo(ex, y + h + 12); g.lineTo(ex + s * 26, y + 67); g.closePath(); g.stroke(); g.fill();
      });
      g.fillStyle = P.outline; rr(x - 6, y - 6, w + 12, h + 12, 36); g.fill();
      g.fillStyle = "rgba(0,0,0,0.18)";
      [[x, 1], [x + w, -1]].forEach(([ex, s]) => { g.beginPath(); g.moveTo(ex, y + h); g.lineTo(ex + s * 36, y + h + 12); g.lineTo(ex + s * 36, y + h); g.closePath(); g.fill(); });
      shadowed(18, 8, "rgba(44,53,102,0.28)", () => { g.fillStyle = vgrad(y, y + h, tone[0], tone[1]); rr(x, y, w, h, 30); g.fill(); }, [["r", x, y, w, h, 30]]);
      title(ttl, cx, y + h / 2 - 2, size || 52, { max: w - 70, sw: 12, depth: 6, fill: ["#FFFFFF", "#FFF3B8"] });
    }
    /* pigułka (licznik monet itp.) */
    function pill(x, y, w, h, fill, outline) {
      const g = c();
      if (outline) shadowed(12, 5, "rgba(44,53,102,0.3)", () => { g.fillStyle = P.outline; rr(x - 5, y - 5, w + 10, h + 10, h / 2 + 5); g.fill(); }, [["r", x - 5, y - 5, w + 10, h + 10, h / 2 + 5]]);
      shadowed(outline ? 0 : 14, outline ? 0 : 6, "rgba(44,53,102,0.25)", () => { g.fillStyle = fill || "rgba(255,255,255,0.97)"; rr(x, y, w, h, h / 2); g.fill(); }, outline ? null : [["r", x, y, w, h, h / 2]]);
    }
    /* pasek postępu z przesuwającymi się skośnymi paskami */
    function bar(x, y, w, h, frac, tone, o) {
      o = o || {};
      const g = c();
      g.fillStyle = o.track || "rgba(44,53,102,0.12)"; rr(x, y, w, h, h / 2); g.fill();
      const fw = Math.max(h, w * clamp(frac, 0, 1));
      if (frac <= 0) return;
      g.save();
      rr(x, y, fw, h, h / 2); g.clip();
      g.fillStyle = vgrad(y, y + h, tone[0], tone[1]); g.fillRect(x, y, fw, h);
      g.fillStyle = "rgba(255,255,255,0.22)";
      const off = (now() * 40) % (h * 2);
      for (let sx = x - h * 2 + off; sx < x + fw; sx += h * 2) { g.beginPath(); g.moveTo(sx, y + h); g.lineTo(sx + h, y); g.lineTo(sx + h * 1.8, y); g.lineTo(sx + h * 0.8, y + h); g.fill(); }
      g.restore();
    }
    /* błysk przelatujący skośnie po prostokącie co kilka sekund */
    function shine(x, y, w, h, r, period, delay) {
      const g = c(), t = ((now() + (delay || 0)) % (period || 3)) / 0.7;
      if (t > 1) return;
      g.save(); rr(x, y, w, h, r); g.clip();
      const sx = x - 120 + (w + 240) * t;
      const gr = g.createLinearGradient(sx - 60, 0, sx + 60, 0);
      gr.addColorStop(0, "rgba(255,255,255,0)"); gr.addColorStop(0.5, "rgba(255,255,255,0.55)"); gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr;
      g.beginPath(); g.moveTo(sx - 40, y + h); g.lineTo(sx + 20, y); g.lineTo(sx + 80, y); g.lineTo(sx + 20, y + h); g.fill();
      g.restore();
    }
    /* obracające się promienie za nagrodą */
    function rays(x, y, r, col, n, speed) {
      const g = c(), a0 = now() * (speed || 0.5);
      n = n || 12;
      g.save();
      const gr = g.createRadialGradient(x, y, r * 0.1, x, y, r);
      gr.addColorStop(0, col); gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr;
      for (let i = 0; i < n; i++) { const a = a0 + (i * Math.PI * 2) / n; g.beginPath(); g.moveTo(x, y); g.arc(x, y, r, a, a + Math.PI / n * 0.9); g.closePath(); g.fill(); }
      g.restore();
    }
    function glow(x, y, r, col) {
      const g = c(), gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, col); gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    }
    /* iskierki wokół nagrody */
    function sparkles(x, y, rx, ry, n, col) {
      const g = c(), t = now();
      for (let i = 0; i < n; i++) {
        const ph = (t * 0.8 + i * 0.37) % 1, a = i * 2.39996;
        const px = x + Math.cos(a) * rx * (0.5 + 0.5 * ((i * 0.618) % 1)), py = y + Math.sin(a) * ry * (0.5 + 0.5 * ((i * 0.31) % 1));
        const s = Math.sin(ph * Math.PI) * 9;
        if (s <= 0.5) continue;
        g.fillStyle = col || "#FFFFFF";
        g.beginPath(); g.moveTo(px, py - s); g.quadraticCurveTo(px, py, px + s, py); g.quadraticCurveTo(px, py, px, py + s);
        g.quadraticCurveTo(px, py, px - s, py); g.quadraticCurveTo(px, py, px, py - s); g.fill();
      }
    }

    /* ---------- przyciski ---------- */
    /* mięsisty przycisk: warga w ciemniejszym odcieniu, wypukła góra, połysk; wciśnięty opada na wargę */
    function chunky(x, y, w, h, tone, down, o) {
      o = o || {};
      const g = c(), r = o.r || Math.min(h / 2, 44), lip = o.lip || 12, dy = down ? lip - 3 : 0;
      if (o.outline !== false) shadowed(16, 9, "rgba(20,24,70,0.3)", () => { g.fillStyle = P.outline; rr(x - 5, y + dy - 5, w + 10, h + lip - dy + 10, r + 5); g.fill(); }, [["r", x - 5, y + dy - 5, w + 10, h + lip - dy + 10, r + 5]]);
      shadowed(o.outline !== false ? 0 : 18, o.outline !== false ? 0 : 10, "rgba(44,53,102,0.25)", () => { g.fillStyle = tone[2]; rr(x, y + lip, w, h, r); g.fill(); }, o.outline !== false ? null : [["r", x, y + lip, w, h, r]]);
      g.fillStyle = vgrad(y + dy, y + dy + h, tone[0], tone[1]); rr(x, y + dy, w, h, r); g.fill();
      g.strokeStyle = "rgba(255,255,255,0.5)"; g.lineWidth = 3; rr(x + 1.5, y + dy + 1.5, w - 3, h - 3, r - 1); g.stroke();
      if (o.shine) shine(x, y + dy, w, h, r, o.shine, o.shineDelay);
      return dy;
    }
    function roundChunky(x, y, rad, tone, down) {
      const g = c(), dy = down ? 7 : 0;
      shadowed(12, 7, "rgba(20,24,70,0.3)", () => { g.fillStyle = P.outline; g.beginPath(); g.arc(x, y + dy, rad + 5, 0, 7); g.arc(x, y + 9, rad + 5, 0, 7); g.fill(); }, [["c", x, y + dy, rad + 5], ["c", x, y + 9, rad + 5]]);
      g.fillStyle = tone[2]; g.beginPath(); g.arc(x, y + 9, rad, 0, 7); g.fill();
      g.fillStyle = vgrad(y - rad + dy, y + rad + dy, tone[0], tone[1]); g.beginPath(); g.arc(x, y + dy, rad, 0, 7); g.fill();
      g.fillStyle = "rgba(255,255,255,0.35)"; g.beginPath(); g.ellipse(x, y + dy - rad * 0.48, rad * 0.62, rad * 0.26, 0, 0, 7); g.fill();
      g.strokeStyle = "rgba(255,255,255,0.65)"; g.lineWidth = 4; g.beginPath(); g.arc(x, y + dy, rad - 2, 0, 7); g.stroke();
      return dy;
    }
    /* kropka powiadomienia z liczbą albo wykrzyknikiem */
    function dot(x, y, label, tone) {
      const g = c(), k = 1 + Math.max(0, Math.sin(now() * 5)) * 0.08;
      g.save(); g.translate(x, y); g.scale(k, k);
      shadowed(6, 3, "rgba(44,53,102,0.3)", () => { g.fillStyle = P.outline; g.beginPath(); g.arc(0, 0, 27, 0, 7); g.fill(); }, [["c", 0, 0, 27]]);
      g.fillStyle = "#FFFFFF"; g.beginPath(); g.arc(0, 0, 23, 0, 7); g.fill();
      g.fillStyle = (tone || P.peach)[1]; g.beginPath(); g.arc(0, 0, 19, 0, 7); g.fill();
      text(String(label), 0, 1, 24, "#FFFFFF");
      g.restore();
    }

    /* ---------- ikony (środek x,y; s = promień w przybliżeniu) ---------- */
    const I = {};
    I.coin = (x, y, r) => {
      const g = c();
      g.fillStyle = P.coin[2]; g.beginPath(); g.arc(x, y + r * 0.14, r, 0, 7); g.fill();
      g.fillStyle = vgrad(y - r, y + r, P.coin[0], P.coin[1]); g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
      g.strokeStyle = "rgba(199,120,0,0.45)"; g.lineWidth = r * 0.12; g.beginPath(); g.arc(x, y, r * 0.7, 0, 7); g.stroke();
      I.anchor(x, y + r * 0.02, r * 0.46, "#D88A00");
      g.fillStyle = "rgba(255,255,255,0.8)"; g.beginPath(); g.ellipse(x - r * 0.38, y - r * 0.42, r * 0.2, r * 0.12, -0.6, 0, 7); g.fill();
    };
    I.anchor = (x, y, s, col) => {
      const g = c();
      g.save(); g.strokeStyle = col; g.fillStyle = col; g.lineWidth = s * 0.26; g.lineCap = "round";
      g.beginPath(); g.arc(x, y - s * 0.78, s * 0.2, 0, 7); g.stroke();
      g.beginPath(); g.moveTo(x, y - s * 0.56); g.lineTo(x, y + s * 0.86); g.stroke();
      g.beginPath(); g.moveTo(x - s * 0.42, y - s * 0.3); g.lineTo(x + s * 0.42, y - s * 0.3); g.stroke();
      g.beginPath(); g.arc(x, y + s * 0.1, s * 0.78, 0.35, Math.PI - 0.35); g.stroke();
      g.restore();
    };
    I.gift = (x, y, s, tone) => {
      const g = c(); tone = tone || P.peach;
      g.fillStyle = tone[2]; rr(x - s * 0.82, y - s * 0.12, s * 1.64, s * 1.0, s * 0.16); g.fill();
      g.fillStyle = vgrad(y - s * 0.2, y + s * 0.9, tone[0], tone[1]); rr(x - s * 0.82, y - s * 0.2, s * 1.64, s * 1.0, s * 0.16); g.fill();
      g.fillStyle = vgrad(y - s * 0.55, y - s * 0.1, "#FFFFFF", tone[0]); rr(x - s * 0.95, y - s * 0.55, s * 1.9, s * 0.42, s * 0.12); g.fill();
      g.fillStyle = P.butter[1]; g.fillRect(x - s * 0.16, y - s * 0.55, s * 0.32, s * 1.35);
      g.strokeStyle = P.butter[1]; g.lineWidth = s * 0.2; g.lineJoin = "round";
      g.beginPath(); g.moveTo(x, y - s * 0.55); g.bezierCurveTo(x - s * 0.2, y - s * 1.1, x - s * 0.85, y - s * 0.95, x - s * 0.5, y - s * 0.6); g.closePath(); g.stroke();
      g.beginPath(); g.moveTo(x, y - s * 0.55); g.bezierCurveTo(x + s * 0.2, y - s * 1.1, x + s * 0.85, y - s * 0.95, x + s * 0.5, y - s * 0.6); g.closePath(); g.stroke();
    };
    I.scroll = (x, y, s) => {
      const g = c();
      g.fillStyle = "#F6E2BC"; rr(x - s * 0.62, y - s * 0.78, s * 1.24, s * 1.56, s * 0.14); g.fill();
      g.fillStyle = "#E8C890"; g.beginPath(); g.ellipse(x, y - s * 0.78, s * 0.74, s * 0.18, 0, 0, 7); g.fill(); g.beginPath(); g.ellipse(x, y + s * 0.78, s * 0.74, s * 0.18, 0, 0, 7); g.fill();
      g.strokeStyle = "#C79A5A"; g.lineWidth = s * 0.1; g.lineCap = "round";
      for (let i = 0; i < 3; i++) { g.beginPath(); g.moveTo(x - s * 0.36, y - s * 0.34 + i * s * 0.34); g.lineTo(x + s * (i === 2 ? 0.1 : 0.36), y - s * 0.34 + i * s * 0.34); g.stroke(); }
      g.strokeStyle = P.mint[2]; g.lineWidth = s * 0.16;
      g.beginPath(); g.moveTo(x + s * 0.1, y + s * 0.38); g.lineTo(x + s * 0.28, y + s * 0.56); g.lineTo(x + s * 0.62, y + s * 0.16); g.stroke();
    };
    I.bag = (x, y, s) => {
      const g = c();
      g.strokeStyle = P.lilac[2]; g.lineWidth = s * 0.16;
      g.beginPath(); g.arc(x, y - s * 0.38, s * 0.36, Math.PI, 0); g.stroke();
      g.fillStyle = P.lilac[2]; rr(x - s * 0.75, y - s * 0.32, s * 1.5, s * 1.2, s * 0.22); g.fill();
      g.fillStyle = vgrad(y - s * 0.4, y + s * 0.8, P.lilac[0], P.lilac[1]); rr(x - s * 0.75, y - s * 0.4, s * 1.5, s * 1.18, s * 0.22); g.fill();
      I.coin(x, y + s * 0.16, s * 0.36);
    };
    I.gear = (x, y, s, col, hole) => {
      const g = c();
      g.fillStyle = col || "#FFFFFF";
      g.beginPath();
      for (let i = 0; i < 16; i++) { const a = (i * Math.PI) / 8, r = i % 2 ? s * 0.72 : s; g.lineTo(x + Math.cos(a - 0.12) * r, y + Math.sin(a - 0.12) * r); g.lineTo(x + Math.cos(a + 0.12) * r, y + Math.sin(a + 0.12) * r); }
      g.closePath(); g.fill();
      g.fillStyle = hole || P.sky[1]; g.beginPath(); g.arc(x, y, s * 0.34, 0, 7); g.fill();
    };
    I.flame = (x, y, s, hot) => {
      const g = c(), w = Math.sin(now() * 9) * s * 0.05;
      g.fillStyle = vgrad(y - s, y + s * 0.8, hot ? "#FFD25A" : "#FFC07A", hot ? "#FF5A2E" : "#FF8C5A");
      g.beginPath(); g.moveTo(x, y + s * 0.8);
      g.bezierCurveTo(x - s * 0.8, y + s * 0.7, x - s * 0.8, y - s * 0.1, x - s * 0.25 + w, y - s * 0.9);
      g.bezierCurveTo(x - s * 0.1, y - s * 0.4, x + s * 0.1, y - s * 0.4, x + s * 0.2 + w, y - s * 1.05);
      g.bezierCurveTo(x + s * 0.85, y - s * 0.3, x + s * 0.85, y + s * 0.7, x, y + s * 0.8); g.fill();
      g.fillStyle = "#FFF3B0"; g.beginPath(); g.ellipse(x, y + s * 0.35, s * 0.3, s * 0.42, 0, 0, 7); g.fill();
    };
    I.check = (x, y, s, col) => {
      const g = c();
      g.strokeStyle = col || "#FFFFFF"; g.lineWidth = s * 0.32; g.lineCap = "round"; g.lineJoin = "round";
      g.beginPath(); g.moveTo(x - s * 0.55, y); g.lineTo(x - s * 0.12, y + s * 0.45); g.lineTo(x + s * 0.6, y - s * 0.45); g.stroke();
    };
    I.badgeCheck = (x, y, r) => {
      const g = c();
      shadowed(6, 3, "rgba(44,53,102,0.25)", () => { g.fillStyle = P.mint[1]; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }, [["c", x, y, r]]);
      g.strokeStyle = "#FFFFFF"; g.lineWidth = r * 0.16; g.beginPath(); g.arc(x, y, r - r * 0.08, 0, 7); g.stroke();
      I.check(x, y + r * 0.02, r * 0.55);
    };
    I.lock = (x, y, s, col) => {
      const g = c();
      g.strokeStyle = col || P.ink3; g.lineWidth = s * 0.2;
      g.beginPath(); g.arc(x, y - s * 0.2, s * 0.42, Math.PI, 0); g.lineTo(x + s * 0.42, y + s * 0.05); g.moveTo(x - s * 0.42, y - s * 0.2); g.lineTo(x - s * 0.42, y + s * 0.05); g.stroke();
      g.fillStyle = col || P.ink3; rr(x - s * 0.66, y, s * 1.32, s * 0.95, s * 0.2); g.fill();
      g.fillStyle = "rgba(255,255,255,0.8)"; g.beginPath(); g.arc(x, y + s * 0.42, s * 0.14, 0, 7); g.fill();
    };
    I.star = (x, y, r, fill, stroke) => {
      const g = c();
      g.beginPath();
      for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, rad = i % 2 ? r * 0.48 : r; g.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad); }
      g.closePath();
      if (stroke) { g.lineJoin = "round"; g.lineWidth = r * 0.22; g.strokeStyle = stroke; g.stroke(); }
      g.fillStyle = fill; g.fill();
    };
    I.trophy = (x, y, s, tone) => {
      const g = c(); tone = tone || P.butter;
      g.strokeStyle = tone[2]; g.lineWidth = s * 0.14;
      g.beginPath(); g.arc(x - s * 0.62, y - s * 0.42, s * 0.24, Math.PI * 0.5, Math.PI * 1.5); g.stroke();
      g.beginPath(); g.arc(x + s * 0.62, y - s * 0.42, s * 0.24, -Math.PI * 0.5, Math.PI * 0.5); g.stroke();
      g.fillStyle = vgrad(y - s * 0.8, y + s * 0.2, tone[0], tone[1]);
      g.beginPath(); g.moveTo(x - s * 0.62, y - s * 0.8); g.lineTo(x + s * 0.62, y - s * 0.8); g.quadraticCurveTo(x + s * 0.6, y + s * 0.15, x, y + s * 0.2); g.quadraticCurveTo(x - s * 0.6, y + s * 0.15, x - s * 0.62, y - s * 0.8); g.fill();
      g.fillStyle = tone[2]; g.fillRect(x - s * 0.12, y + s * 0.15, s * 0.24, s * 0.4); rr(x - s * 0.46, y + s * 0.5, s * 0.92, s * 0.3, s * 0.08); g.fill();
      I.star(x, y - s * 0.34, s * 0.26, "#FFFFFF");
    };
    I.chest = (x, y, s, open, tone) => {
      const g = c(); tone = tone || P.butter;
      const wood = ["#E7A56B", "#C77B45", "#9A5A2E"];
      if (open) { glow(x, y - s * 0.35, s * 1.3, "rgba(255,236,150,0.9)"); }
      g.fillStyle = wood[2]; rr(x - s, y - s * 0.12, s * 2, s * 1.0, s * 0.16); g.fill();
      g.fillStyle = vgrad(y - s * 0.2, y + s * 0.85, wood[0], wood[1]); rr(x - s, y - s * 0.2, s * 2, s * 0.98, s * 0.16); g.fill();
      if (open) {
        g.fillStyle = "#6B3A1A"; rr(x - s * 0.92, y - s * 0.3, s * 1.84, s * 0.2, s * 0.08); g.fill();
        for (let i = 0; i < 5; i++) I.coin(x - s * 0.6 + i * s * 0.3, y - s * 0.32 - (i % 2) * s * 0.1, s * 0.2);
        g.fillStyle = vgrad(y - s * 1.3, y - s * 0.6, wood[0], wood[1]); rr(x - s, y - s * 1.35, s * 2, s * 0.55, s * 0.2); g.fill();
      } else {
        g.fillStyle = vgrad(y - s * 0.9, y - s * 0.2, wood[0], wood[1]);
        g.beginPath(); g.moveTo(x - s, y - s * 0.2); g.lineTo(x - s, y - s * 0.5); g.quadraticCurveTo(x - s, y - s * 0.95, x - s * 0.6, y - s * 0.95); g.lineTo(x + s * 0.6, y - s * 0.95); g.quadraticCurveTo(x + s, y - s * 0.95, x + s, y - s * 0.5); g.lineTo(x + s, y - s * 0.2); g.closePath(); g.fill();
      }
      g.fillStyle = tone[1];
      const ly = open ? -1.35 : -0.95;
      [[-0.72], [0.56]].forEach(([dx]) => { g.fillRect(x + dx * s, y + ly * s, s * 0.16, (0.78 - ly) * s); });
      g.fillStyle = vgrad(y - s * 0.45, y + s * 0.1, "#FFF2B8", tone[1]); rr(x - s * 0.2, y - s * (open ? 0.35 : 0.45), s * 0.4, s * 0.48, s * 0.08); g.fill();
      g.fillStyle = tone[2]; g.beginPath(); g.arc(x, y - s * (open ? 0.15 : 0.25), s * 0.07, 0, 7); g.fill();
    };
    I.person = (x, y, s, col) => {
      const g = c();
      g.fillStyle = col || "#FFFFFF";
      g.beginPath(); g.arc(x, y - s * 0.38, s * 0.38, 0, 7); g.fill();
      g.beginPath(); g.moveTo(x - s * 0.72, y + s * 0.8); g.quadraticCurveTo(x - s * 0.72, y + s * 0.05, x, y + s * 0.05); g.quadraticCurveTo(x + s * 0.72, y + s * 0.05, x + s * 0.72, y + s * 0.8); g.closePath(); g.fill();
    };
    I.home = (x, y, s, col) => {
      const g = c();
      g.fillStyle = col || "#FFFFFF"; g.lineJoin = "round";
      g.beginPath(); g.moveTo(x - s * 0.85, y - s * 0.05); g.lineTo(x, y - s * 0.85); g.lineTo(x + s * 0.85, y - s * 0.05); g.closePath(); g.fill();
      rr(x - s * 0.6, y - s * 0.2, s * 1.2, s * 0.95, s * 0.14); g.fill();
    };
    I.play = (x, y, s, col) => {
      const g = c();
      g.fillStyle = col || "#FFFFFF"; g.lineJoin = "round"; g.lineWidth = s * 0.18; g.strokeStyle = col || "#FFFFFF";
      g.beginPath(); g.moveTo(x - s * 0.45, y - s * 0.62); g.lineTo(x + s * 0.62, y); g.lineTo(x - s * 0.45, y + s * 0.62); g.closePath(); g.fill(); g.stroke();
    };
    I.video = (x, y, s, col) => {   /* col: kolorowa kamerka na jasnym tle (domyślnie biała z żółtym trójkątem) */
      const g = c();
      g.fillStyle = col || "#FFFFFF"; rr(x - s, y - s * 0.66, s * 2, s * 1.32, s * 0.32); g.fill();
      I.play(x + s * 0.06, y, s * 0.55, col ? "#FFFFFF" : P.butter[2]);
    };
    I.close = (x, y, s) => {
      const g = c();
      g.strokeStyle = "#FFFFFF"; g.lineWidth = s * 0.3; g.lineCap = "round";
      g.beginPath(); g.moveTo(x - s * 0.42, y - s * 0.42); g.lineTo(x + s * 0.42, y + s * 0.42); g.moveTo(x + s * 0.42, y - s * 0.42); g.lineTo(x - s * 0.42, y + s * 0.42); g.stroke();
    };
    I.berth = (x, y, s) => {
      const g = c();
      g.fillStyle = "#FFFFFF"; rr(x - s * 0.6, y - s * 0.85, s * 1.2, s * 1.7, s * 0.22); g.fill();
      g.fillStyle = vgrad(y - s * 0.7, y + s * 0.7, "#9FDAFF", "#4FA8EC"); rr(x - s * 0.46, y - s * 0.7, s * 0.92, s * 1.4, s * 0.14); g.fill();
      g.strokeStyle = "#FFFFFF"; g.lineWidth = s * 0.2; g.lineCap = "round";
      g.beginPath(); g.moveTo(x, y - s * 0.32); g.lineTo(x, y + s * 0.32); g.moveTo(x - s * 0.32, y); g.lineTo(x + s * 0.32, y); g.stroke();
    };
    I.clock = (x, y, s, col) => {
      const g = c();
      g.strokeStyle = col || P.ink2; g.lineWidth = s * 0.18; g.lineCap = "round";
      g.beginPath(); g.arc(x, y, s * 0.8, 0, 7); g.stroke();
      g.beginPath(); g.moveTo(x, y - s * 0.45); g.lineTo(x, y); g.lineTo(x + s * 0.32, y + s * 0.2); g.stroke();
    };
    I.wheel = (x, y, s, col) => {                          // ster: profil kapitana, statystyki
      const g = c();
      g.save(); g.translate(x, y); g.rotate(now() * 0.0);
      g.strokeStyle = col || "#FFFFFF"; g.lineWidth = s * 0.16; g.lineCap = "round";
      g.beginPath(); g.arc(0, 0, s * 0.62, 0, 7); g.stroke();
      for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4; g.beginPath(); g.moveTo(Math.cos(a) * s * 0.2, Math.sin(a) * s * 0.2); g.lineTo(Math.cos(a) * s, Math.sin(a) * s); g.stroke(); }
      g.fillStyle = col || "#FFFFFF"; g.beginPath(); g.arc(0, 0, s * 0.24, 0, 7); g.fill();
      g.restore();
    };
    I.boatMini = (x, y, s, col) => {                        // prosty kadłub (statystyki łodzi)
      const g = c();
      g.fillStyle = col || P.sky[1];
      g.beginPath(); g.moveTo(x - s, y - s * 0.1); g.lineTo(x + s, y - s * 0.1); g.lineTo(x + s * 0.66, y + s * 0.55); g.lineTo(x - s * 0.66, y + s * 0.55); g.closePath(); g.fill();
      g.fillStyle = "#FFFFFF"; rr(x - s * 0.4, y - s * 0.6, s * 0.8, s * 0.46, s * 0.1); g.fill();
      g.fillStyle = col || P.sky[1]; g.fillRect(x - s * 0.08, y - s * 0.95, s * 0.16, s * 0.4);
    };
    I.chart = (x, y, s, col) => {
      const g = c();
      g.fillStyle = col || P.sky[1];
      [[-0.6, 0.5], [-0.12, 0.85], [0.36, 1.25]].forEach(([dx, h]) => { rr(x + dx * s, y + s * 0.6 - h * s, s * 0.36, h * s, s * 0.08); g.fill(); });
    };
    I.target = (x, y, s) => {
      const g = c();
      [[1, P.peach[1]], [0.68, "#FFFFFF"], [0.38, P.peach[1]]].forEach(([k, col]) => { g.fillStyle = col; g.beginPath(); g.arc(x, y, s * k, 0, 7); g.fill(); });
    };
    I.calendar = (x, y, s) => {
      const g = c();
      g.fillStyle = "#FFFFFF"; rr(x - s * 0.8, y - s * 0.7, s * 1.6, s * 1.5, s * 0.2); g.fill();
      g.fillStyle = P.peach[1]; rr(x - s * 0.8, y - s * 0.7, s * 1.6, s * 0.45, s * 0.2); g.fill(); g.fillRect(x - s * 0.8, y - s * 0.45, s * 1.6, s * 0.2);
      g.fillStyle = P.ink2;
      for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) { g.beginPath(); g.arc(x - s * 0.45 + i * s * 0.45, y + s * 0.12 + j * s * 0.38, s * 0.1, 0, 7); g.fill(); }
    };

    /* piorun i chmura burzowa: wyzwanie dnia */
    I.bolt = (x, y, s, col) => {
      const g = c();
      g.fillStyle = col || P.butter[1]; g.strokeStyle = P.outline; g.lineWidth = s * 0.12; g.lineJoin = "round";
      g.beginPath(); g.moveTo(x + s * 0.18, y - s); g.lineTo(x - s * 0.5, y + s * 0.12); g.lineTo(x - s * 0.04, y + s * 0.12);
      g.lineTo(x - s * 0.22, y + s); g.lineTo(x + s * 0.52, y - s * 0.18); g.lineTo(x + s * 0.06, y - s * 0.18); g.closePath(); g.stroke(); g.fill();
    };
    I.storm = (x, y, s, flash) => {
      const g = c();
      const puff = (col, dy) => {
        g.fillStyle = col; g.beginPath();
        g.arc(x - s * 0.5, y + dy, s * 0.42, 0, 7); g.arc(x, y - s * 0.22 + dy, s * 0.55, 0, 7); g.arc(x + s * 0.5, y + dy, s * 0.42, 0, 7); g.fill();
        rr(x - s * 0.92, y + dy - s * 0.05, s * 1.84, s * 0.5, s * 0.25); g.fill();
      };
      I.bolt(x + s * 0.08, y + s * 0.72, s * 0.55, flash ? "#FFFFFF" : P.butter[1]);
      puff(P.outline, s * 0.1);
      puff(flash ? "#F1ECFF" : "#C9BFF0", 0);
      g.fillStyle = "rgba(255,255,255,0.6)"; g.beginPath(); g.ellipse(x - s * 0.1, y - s * 0.45, s * 0.26, s * 0.12, -0.3, 0, 7); g.fill();
    };
    /* małe koło nagród */
    I.fortune = (x, y, s) => {
      const g = c(), cols = [P.peach[1], P.butter[1], P.mint[1], P.sky[1], P.lilac[1], P.pink[1], P.mint[1], P.butter[1]];
      g.fillStyle = P.outline; g.beginPath(); g.arc(x, y, s + s * 0.12, 0, 7); g.fill();
      for (let i = 0; i < 8; i++) { g.fillStyle = cols[i]; g.beginPath(); g.moveTo(x, y); g.arc(x, y, s, (i * Math.PI) / 4, ((i + 1) * Math.PI) / 4); g.closePath(); g.fill(); }
      g.fillStyle = "#FFFFFF"; g.beginPath(); g.arc(x, y, s * 0.24, 0, 7); g.fill();
      g.fillStyle = P.butter[1]; g.strokeStyle = P.outline; g.lineWidth = s * 0.1; g.lineJoin = "round";
      g.beginPath(); g.moveTo(x - s * 0.22, y - s * 1.2); g.lineTo(x + s * 0.22, y - s * 1.2); g.lineTo(x, y - s * 0.78); g.closePath(); g.stroke(); g.fill();
    };

    /* ---------- ikony 3D (assets/ikony, od 18.12): obrazek, a do czasu wczytania stara ikona wektorowa ---------- */
    const ICO = {};
    if (typeof Image !== "undefined")
      ["medal_1", "medal_2", "medal_3", "moneta", "monety", "skrzynia", "skrzynia_otw", "plomien", "plomien_off", "prezent", "puchar", "gwiazda", "gwiazda_off", "cuma",
       "zadania", "burza", "kalendarz", "klodka", "kolo", "cel", "piorun", "torba", "ster", "reklama", "klucz", "mapa",
       "zegar", "perla", "perly_garsc", "perly_muszla", "perly_skrzynia", "zarowka"].forEach((n) => {
        const im = new Image(); im.onload = () => { ICO[n] = im; }; im.src = "assets/ikony/" + n + ".webp";
      });
    /* rysuje ikonę tak, by dłuższy bok miał size; sx/sy = lekkie „oddychanie” */
    function ico(n, x, y, size, sx, sy) {
      const im = ICO[n]; if (!im) return false;
      const k = size / Math.max(im.width, im.height), w = im.width * k * (sx || 1), h = im.height * k * (sy || 1);
      c().drawImage(im, x - w / 2, y - h / 2, w, h);
      return true;
    }
    const vec = { coin: I.coin, flame: I.flame, chest: I.chest, gift: I.gift, trophy: I.trophy, star: I.star, berth: I.berth,
      scroll: I.scroll, storm: I.storm, calendar: I.calendar, lock: I.lock, fortune: I.fortune, target: I.target, bolt: I.bolt, bag: I.bag, wheel: I.wheel };
    I.scroll = (x, y, s) => { if (!ico("zadania", x, y, s * 1.95)) vec.scroll(x, y, s); };
    /* reklama: ikona 3D (klaps filmowy; czerwony ekranik z trójkątem za bardzo przypominał YouTube) zamiast płaskiej białej kostki; z kolorem (col) zostaje wektor */
    const videoVec = I.video;
    I.video = (x, y, s, col) => { if (window.AHOY && window.AHOY.bezReklam) { I.gift(x, y, s * 1.15); return; } if (col || !ico("reklama", x, y + s * 0.04, s * 2.5)) videoVec(x, y, s, col);
      /* portal wymaga napisu przy każdej reklamie: „AD” na klapsie w miejscu gwiazdki */
      else if (window.AHOY_ZASADY && window.AHOY_ZASADY.znakAD) { const g = c(); g.fillStyle = "#1F2A5C"; rr(x - s * 0.72, y - s * 0.02, s * 1.62, s * 1.0, s * 0.2); g.fill(); text("AD", x + s * 0.09, y + s * 0.52, s * 1.05, "#FFFFFF", { weight: 900, drop: false }); } };
    I.storm = (x, y, s, flash) => {
      if (!ico("burza", x, y + s * 0.22, s * 2.15)) { vec.storm(x, y, s, flash); return; }
      if (flash) { const g = c(); g.save(); g.globalCompositeOperation = "lighter"; g.globalAlpha = 0.55; ico("burza", x, y + s * 0.22, s * 2.15); g.restore(); }
    };
    const clockVec = I.clock;                              // zegar 3D (30.12, Rafał o cienkim szarym zegarku: brzydkie); z kolorem (col) zostaje wektor
    I.clock = (x, y, s, col) => { if (col || !ico("zegar", x, y - s * 0.12, s * 2.6)) clockVec(x, y, s, col); };
    I.calendar = (x, y, s) => { if (!ico("kalendarz", x, y + s * 0.05, s * 1.8)) vec.calendar(x, y, s); };
    I.lock = (x, y, s, col) => { if (!ico("klodka", x, y + s * 0.15, s * 1.75)) vec.lock(x, y, s, col); };
    /* klucz do łódki na łańcuchu (19.12, w stylu kłódki); bez obrazka zastępczo kłódka */
    I.key = (x, y, s) => { if (!ico("klucz", x, y, s * 1.9)) vec.lock(x, y, s); };
    I.fortune = (x, y, s) => { if (!ico("kolo", x, y + s * 0.12, s * 2.6)) vec.fortune(x, y, s); };
    I.target = (x, y, s) => { if (!ico("cel", x, y, s * 2.15)) vec.target(x, y, s); };
    I.bolt = (x, y, s, col) => { if (!ico("piorun", x, y, s * 2.05)) vec.bolt(x, y, s, col); };
    I.bag = (x, y, s) => { if (!ico("torba", x, y + s * 0.06, s * 1.85)) vec.bag(x, y, s); };
    I.wheel = (x, y, s, col) => { if (!ico("ster", x, y, s * 2.15)) vec.wheel(x, y, s, col); };
    I.map = (x, y, s) => { if (!ico("mapa", x, y, s * 2.3)) I.anchor(x, y, s, "#FFFFFF"); };                 // Rejs (20.12)
    I.coin = (x, y, r) => { if (!ico("moneta", x, y + r * 0.04, r * 2.3)) vec.coin(x, y, r); };
    /* perła (prototyp ?perly): bez obrazka biała kulka z połyskiem; I.pearlArt = garść, muszla, skrzynia do pakietów */
    I.pearl = (x, y, r) => {
      if (ico("perla", x, y, r * 2.15)) return;
      const g = c(); g.fillStyle = P.outline; g.beginPath(); g.arc(x, y, r * 1.02, 0, 7); g.fill();
      const gr = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r); gr.addColorStop(0, "#FFFFFF"); gr.addColorStop(1, "#E3C9F2");
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, r * 0.9, 0, 7); g.fill();
    };
    I.pearlArt = (n, x, y, size) => { if (!ico(n, x, y, size)) I.pearl(x, y, size * 0.3); };
    I.coinPile = (x, y, r) => { if (!ico("monety", x, y, r * 2.6)) { vec.coin(x - r * 0.4, y + r * 0.2, r * 0.8); vec.coin(x + r * 0.4, y - r * 0.2, r * 0.8); } };
    I.flame = (x, y, s, hot, off) => {
      const t = now(), fl = off ? 1 : 1 + Math.sin(t * 7 + x * 0.05) * 0.045;
      if (!ico(off ? "plomien_off" : "plomien", x, y - s * 0.12 - (fl - 1) * s, s * 2.05, 2 - fl, fl)) vec.flame(x, y, s, hot);
    };
    I.chest = (x, y, s, open, tone) => {
      if (open) glow(x, y - s * 0.35, s * 1.3, "rgba(255,236,150,0.9)");
      if (!ico(open ? "skrzynia_otw" : "skrzynia", x, y - s * (open ? 0.2 : 0.08), s * (open ? 2.45 : 2.25))) vec.chest(x, y, s, open, tone);
    };
    I.gift = (x, y, s, tone) => { if (!ico("prezent", x, y - s * 0.02, s * 2.05)) vec.gift(x, y, s, tone); };
    I.trophy = (x, y, s, tone) => { if (!ico("puchar", x, y - s * 0.02, s * 1.95)) vec.trophy(x, y, s, tone); };
    I.star = (x, y, r, fill, stroke) => {
      const n = fill === P.butter[1] || fill === P.gold ? "gwiazda" : fill === "#E3E6EF" ? "gwiazda_off" : null;
      if (!n || !ico(n, x, y + r * 0.05, r * 2.25)) vec.star(x, y, r, fill, stroke);
    };
    I.berth = (x, y, s) => { if (!ico("cuma", x, y, s * 1.75)) vec.berth(x, y, s); };

    /* pieczątka „key” o rozmiarze w × h jednostek gry: draw(g) rysuje ją raz wokół (0, 0); w tym czasie także pomocnicze
       funkcje UI (rr, title…) rysują do atlasu. put() kopiuje ją ze środkiem w (x, y), w skali k. */
    function stampOf(key, w, h, draw) {
      let s = ATLAS.map.get(key);
      if (s || ATLAS.full) return s || null;
      if (typeof document === "undefined") return null;
      const K = ATLAS.K, S = ATLAS.S, pad = 3, pw = Math.ceil(w * K) + pad * 2, ph = Math.ceil(h * K) + pad * 2;
      if (!ATLAS.cv) { ATLAS.cv = document.createElement("canvas"); ATLAS.cv.width = S; ATLAS.cv.height = S; ATLAS.g = ATLAS.cv.getContext("2d"); }
      if (pw > S) return null;
      if (ATLAS.x + pw > S) { ATLAS.x = 0; ATLAS.y += ATLAS.row; ATLAS.row = 0; }
      if (ATLAS.y + ph > S) { if (ph < 100) ATLAS.full = true; return null; }     // pełny: dalej rysujemy po staremu (jedna duża pieczątka, która się nie mieści, nie zamyka atlasu dla małych)
      const g = ATLAS.g, prev = ATLAS.over;
      g.save(); g.translate(ATLAS.x + pad + (w * K) / 2, ATLAS.y + pad + (h * K) / 2); g.scale(K, K);
      ATLAS.over = g;
      try { draw(g); } finally { ATLAS.over = prev; g.restore(); }
      s = { sx: ATLAS.x + pad, sy: ATLAS.y + pad, sw: w * K, sh: h * K, w, h };
      ATLAS.x += pw; ATLAS.row = Math.max(ATLAS.row, ph);
      ATLAS.map.set(key, s);
      ATLAS.ver++;              // zmniejszone kopie atlasu (game.js, mip) wiedzą, że doszła pieczątka
      return s;
    }
    function put(key, w, h, draw, x, y, k) {
      const g = c(), s = stampOf(key, w, h, draw);
      k = k === undefined ? 1 : k;
      if (!s) { g.save(); g.translate(x, y); g.scale(k, k); draw(g); g.restore(); return; }
      g.drawImage(ATLAS.cv, s.sx, s.sy, s.sw, s.sh, x - (s.w * k) / 2, y - (s.h * k) / 2, s.w * k, s.h * k);
    }
    /* najczęstsze pieczątki: kółko, owal i miękka poświata w danym kolorze (przezroczystość dawaj przez globalAlpha) */
    const dotS = (x, y, r, col) => { const q = Math.max(1, Math.round(r * 2)) / 2; put("dot|" + col + "|" + q, q * 2 + 1, q * 2 + 1, (g) => { g.fillStyle = col; g.beginPath(); g.arc(0, 0, q, 0, 7); g.fill(); }, x, y, r / q); };
    const ovalS = (x, y, rx, ry, col) => put("oval|" + col + "|" + rx + "|" + ry, rx * 2 + 1, ry * 2 + 1, (g) => { g.fillStyle = col; g.beginPath(); g.ellipse(0, 0, rx, ry, 0, 0, 7); g.fill(); }, x, y);
    const glowS = (x, y, r, c0, c1) => put("glow|" + c0 + "|" + (c1 || "") + "|" + r, r * 2, r * 2, (g) => {
      const gr = g.createRadialGradient(0, 0, 0, 0, 0, r);
      gr.addColorStop(0, c0); gr.addColorStop(1, c1 || "rgba(255,255,255,0)");
      g.fillStyle = gr; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill();
    }, x, y);
    /* warstwa: większy, nieruchomy kawałek sceny (prostokąt x, y, w, h w jednostkach gry) na własnym płótnie w 2×;
       draw(g) rysuje w zwykłych współrzędnych gry */
    const LAYERS = new Map();
    function layer(key, x, y, w, h, draw) {
      const g = c();
      let L = LAYERS.get(key);
      if (!L && typeof document !== "undefined") {
        const K = 2, cv = document.createElement("canvas"), lg = cv.getContext("2d");
        cv.width = Math.ceil(w * K); cv.height = Math.ceil(h * K);
        lg.scale(K, K); lg.translate(-x, -y);
        const prev = ATLAS.over; ATLAS.over = lg;
        try { draw(lg); } finally { ATLAS.over = prev; }
        cv.__still = true;        // gotowa warstwa się nie zmienia: game.js może brać jej zmniejszone kopie
        L = { cv }; LAYERS.set(key, L);
      }
      if (L) g.drawImage(L.cv, x, y, w, h); else draw(g);
    }

    /* czas poziomu: 0:07, 1:24, 12:05 */
    const czas = (t) => { const n = Math.max(0, Math.floor(t)); return Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0"); };

    return { P, FONT, font, ico, czas, rr, shadowed, vgrad, fit, text, title, titleW, fitTitle, atLeast, measure, wrap, panel, well, tile, ribbon, pill, bar, shine, rays, glow, sparkles,
             chunky, roundChunky, dot, I, clamp, put, dotS, ovalS, glowS, layer, tidy, release };
  }
  root.UI = UI;
  UI.ATLAS = ATLAS; UI.paper = paper; UI.seal = seal; UI.drop = drop; UI.LIGHT = LIGHT;
})(this);
