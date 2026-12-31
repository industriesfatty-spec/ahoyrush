/* Tłum i pomosty: geometria mapy, rysowanie pomostów i miksera, ustawianie rzędów w kolejkach, ruch bez nachodzenia na siebie.
   Zasady (kto może wsiąść) są w logic.js; tu jest tylko to, gdzie kto stoi i kiedy fizycznie dotarł do bramki. */
(function (root) {
  "use strict";
  const ROWSP = 27;            // odstęp rzędów wzdłuż toru (piksele „po ziemi”)
  const LANESP = 26;           // odstęp marynarzy w rzędzie
  const PAD = 16;              // ile przed końcem toru stoi pierwszy rząd
  const HALF = 63;             // połowa szerokości pomostu (po ziemi)
  const DISC_GAP = 25;         // odstęp marynarzy na krążku (po ziemi); trochę ciaśniej niż w kolejce, żeby tłum był zbity
  const DISC_DY = 6;           // tłum na krążku lekko w dół: postacie rysują się od stóp w górę, a krążek ma być wypełniony równo
  const MOVE = 380;            // największa prędkość przesuwania rzędów (px/s)
  const DISC_SPEED = 1.5;      // obroty miksera (rad/s) gdy nic nie czeka
  const DISC_SPIN = 8;       // obroty, gdy mikser dokręca rząd do wyjścia
  const EXIT_SPEED = 460;
  /* jak mocno kolumny rzędu idą „swoją” linią na zakręcie: 0 = rząd sztywny (wachlarz: szpary od zewnątrz, tłok od
     środka), 1 = równe odstępy w każdej kolumnie (ale na nawrotach rzędy przekrzywiają się tak, że kolory się mieszają) */
  const BEND_FOLLOW = 0.5;
  const JOIN_R = 50;           // promień łuku na złączu toru ze wspólnym pasem (po ziemi)
  /* KOŁO (od 21.12 w całej kampanii; Rafał: „dosłownie to ma w taki sposób funkcjonować”, wzór ruchu: autobusy z tłumem):
     szeroka obręcz, rzędy po czterech obok siebie, wszyscy krążą cały czas z tą samą prędkością. Każdy rząd ma swoje miejsce
     na obręczy. Kto pasuje do łodzi przy cumie, schodzi szerokim trapem na dole, od razu cały blok koloru. Puste miejsce
     jedzie dalej z obręczą i wypełnia się dopiero przy dopływie, rząd po rzędzie, bez zatrzymywania. */
  const RING_V = 190;          // prędkość obręczy (px/s po ziemi): okrążenie ok. 6–7 s
  const RING_FAST = 1.7;       // ile razy szybciej, gdy na wodzie nie ma już żadnej łodzi do wysłania (nie ma na co czekać)
  const RING_YB = 588;         // dół środkowej linii obręczy na ekranie
  const RING_EXIT = 108;       // pół szerokości trapu (po ziemi): schodzą rzędy, które są nad nim
  const FEED_R = 125;          // promień zakrętów dopływu: na ciaśniejszych wewnętrzna kolumna wchodziłaby na siebie
  /* Wejście na skos (22.12, Rafał: „taki dziwny kawałek odstaje”): kolejka dochodzi pod kątem FEED_ANG do kierunku jazdy prosto do
     krawędzi obręczy. Wcześniej szła równolegle do niej i zostawiała długi, pusty pas pomostu na włączanie się. */
  const FEED_ANG = 45;
  const FEED_IN = 70;          // droga wzdłuż obręczy, na której rząd wsuwa się na swoje miejsce
  const JOIN_LEAD = 0.13;      // s: rząd rusza, zanim miejsce się z nim zrówna; jedzie po zewnętrznej, więc miejsce go dogania
  const JOIN_W = 13;
  const RING_HALF = 58;        // połowa szerokości pomostu koła i dopływów: poręcz tuż przy marynarzach
  const FILL_ROWS = 8;         // na tylu rzędach rozkłada się dosunięcie czekających do obręczy (patrz fillGap)
  const FILL_V = 90;           // z taką prędkością się dosuwają
  const RING_CLEAR = 64;       // bliżej niż tyle od środka obręczy czekający marynarz wchodziłby na tych, którzy krążą

  let SE = 0.866, ROW = 4, clamp;
  let state = null, map = null, Q = [], piers = null, pierCanvas = null, now = 0;
  let xmap = (x) => x, pierX0 = 0, pierW = 900, wysoki = false;      // wysoki: komputer, pomost stoi wyżej nad wodą (grubsze belki, dłuższe pale, dalszy cień)
  function setSpread(fn, x0, x1, hi) {
    wysoki = !!hi;
    xmap = fn || ((x) => x);
    pierX0 = x0 || 0;
    pierW = Math.max(900, Math.ceil((x1 || 900) - pierX0));
  }
  const mapPts = (pts) => pts.map((p) => [xmap(p[0]), p[1]]);
  let timeouts = 0;            // ile razy zadziałał bezpiecznik ustępowania (do testów; powinno być 0)

  function init(opts) { SE = opts.SE; ROW = opts.ROW; clamp = (v, a, b) => Math.max(a, Math.min(b, v)); }

  /* ---------- geometria ---------- */
  function rounded(pts, rad, radAt) {
    const out = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) {
      const a = pts[i - 1], b = pts[i], c = pts[i + 1];
      const l1 = Math.hypot(b[0] - a[0], (b[1] - a[1]) / SE), l2 = Math.hypot(c[0] - b[0], (c[1] - b[1]) / SE);
      const r = Math.min(radAt ? radAt(i) : rad, l1 / 2, l2 / 2);
      if (r < 2) { out.push(b); continue; }
      const p0 = [b[0] + (a[0] - b[0]) * r / l1, b[1] + (a[1] - b[1]) * r / l1];
      const p2 = [b[0] + (c[0] - b[0]) * r / l2, b[1] + (c[1] - b[1]) * r / l2];
      for (let k = 0; k <= 12; k++) {
        const t = k / 12, u = 1 - t;
        out.push([u * u * p0[0] + 2 * u * t * b[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * b[1] + t * t * p2[1]]);
      }
    }
    out.push(pts[pts.length - 1]);
    return out;
  }
  function geo(raw, closed) {
    const pts = closed ? raw : rounded(raw, 95);
    const len = [0], th = [0];
    let a0 = null;
    for (let i = 1; i < pts.length; i++) {
      const gx = pts[i][0] - pts[i - 1][0], gy = (pts[i][1] - pts[i - 1][1]) / SE;
      len.push(len[i - 1] + Math.hypot(gx, gy));
      /* skumulowany skręt toru (po ziemi) – z niego liczymy długość toru każdej kolumny rzędu */
      const a = Math.hypot(gx, gy) > 0.01 ? Math.atan2(gy, gx) : a0;
      th.push(th[i - 1] + (a0 === null || a === null ? 0 : ((a - a0 + Math.PI * 3) % (Math.PI * 2)) - Math.PI));
      if (a !== null) a0 = a;
    }
    return { pts, len, th, total: len[len.length - 1] };
  }
  /* Każda z 4 kolumn rzędu idzie własną linią równoległą do toru. Na zakręcie linia wewnętrzna jest krótsza, a zewnętrzna
     dłuższa, więc odstęp liczymy po linii danej kolumny: marynarze w kolumnie stoją wtedy równo co ROWSP także na łuku
     (bez wachlarza: tłoku od środka i szpar od zewnątrz). Rząd na łuku lekko się przekrzywia, jak w prawdziwym tłumie. */
  function colTable(g, k) {
    g.col = g.col || [];
    if (g.col[k]) return g.col[k];
    const o = (k - 1.5) * LANESP, edge = 1.5 * LANESP, L = [0];
    for (let i = 1; i < g.len.length; i++) {
      const seg = g.len[i] - g.len[i - 1], dth = g.th[i] - g.th[i - 1];
      let b = BEND_FOLLOW;
      /* ostre złącze (cały skręt w jednym punkcie): rząd przechodzi sztywno */
      if (Math.abs(dth) > 0.35) b = 0;
      /* ciasny łuk: kolumna po wewnętrznej stronie nie może stać ciaśniej niż 80% zwykłego odstępu */
      else if (seg > 0.01) {
        const x = (edge * Math.abs(dth)) / seg;
        if (x > 0.01) b = clamp((1 - (1 - x) / 0.8) / x, BEND_FOLLOW, 1);
      }
      L.push(L[i - 1] + Math.max(seg * 0.3, seg - b * o * dth));
    }
    /* Twarda gwarancja: dwaj marynarze z tej kolumny, stojący o ROWSP od siebie, są w linii prostej co najmniej COL_MIN
       od siebie (sam łuk tego nie daje: na ciasnym zakręcie cięciwa jest dużo krótsza od łuku). Sprawdzamy na gęstej
       siatce co 3 px i tam, gdzie trzeba, skracamy odcinki tabeli (kolumna wewnętrzna przechodzi wtedy zakręt szybciej). */
    const S = [], T = [];
    for (let i = 1; i < g.len.length; i++) {
      const s0 = g.len[i - 1], s1 = g.len[i], n = Math.max(1, Math.ceil((s1 - s0) / 3));
      for (let m = i === 1 ? 0 : 1; m <= n; m++) { S.push(s0 + ((s1 - s0) * m) / n); T.push(L[i - 1] + ((L[i] - L[i - 1]) * m) / n); }
    }
    const P = S.map((s) => { const p = off(at(g, s), o); return [p[0], p[1] / SE]; });
    const K = ROWSP / COL_MIN, out = [T[0]];
    for (let i = 1; i < S.length; i++) {
      let v = out[i - 1] + (T[i] - T[i - 1]);
      for (let j = i - 1; j >= 0 && v - out[j] <= ROWSP + 1; j--) v = Math.min(v, out[j] + K * Math.hypot(P[i][0] - P[j][0], P[i][1] - P[j][1]));
      out.push(Math.max(out[i - 1] + 1e-4, v));
    }
    return (g.col[k] = { S, L: out });
  }
  const COL_MIN = 22;
  /* pozycja (ekran) marynarza z kolumny k, stojącego d przed końcem toru g (d liczone po linii tej kolumny) */
  function colPos(g, d, k) {
    const C = colTable(g, k), L = C.L, S = C.S, end = L[L.length - 1];
    const t = clamp(end - d, 0, end);
    let lo = 0, hi = L.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (L[m] <= t) lo = m; else hi = m; }
    const s = S[lo] + ((t - L[lo]) / (L[hi] - L[lo] || 1)) * (S[hi] - S[lo]);
    return off(at(g, s), (k - 1.5) * LANESP);
  }
  /* punkt w odległości d od początku łamanej; normalna liczona „po ziemi” */
  function at(g, d) {
    d = clamp(d, 0, g.total);
    let lo = 0, hi = g.len.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (g.len[m] <= d) lo = m; else hi = m; }
    const t = (d - g.len[lo]) / (g.len[hi] - g.len[lo] || 1);
    const a = g.pts[lo], b = g.pts[hi], gx = b[0] - a[0], gy = (b[1] - a[1]) / SE, n = Math.hypot(gx, gy) || 1;
    return { x: a[0] + gx * t, y: a[1] + (b[1] - a[1]) * t, nx: -gy / n, ny: gx / n, tx: gx / n, ty: gy / n };
  }
  const off = (p, o) => [p.x + p.nx * o, p.y + p.ny * o * SE];
  /* odległość punktu ekranu od łamanej, po ziemi */
  function distTo(g, x, y) {
    let best = 1e9;
    for (let i = 1; i < g.pts.length; i++) {
      const a = g.pts[i - 1], b = g.pts[i];
      const ax = a[0], ay = a[1] / SE, bx = b[0], by = b[1] / SE, px = x, py = y / SE;
      const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy || 1;
      const t = clamp(((px - ax) * vx + (py - ay) * vy) / l2, 0, 1);
      best = Math.min(best, Math.hypot(px - ax - vx * t, py - ay - vy * t));
    }
    return best;
  }

  /* ---------- wczytanie mapy ---------- */
  function load(s, m) {
    state = s;
    map = m;
    Q = m.queues.map((mq, qi) => {
      mq = Object.assign({}, mq, {
        lanes: (mq.lanes || []).map(mapPts),
        trunk: mq.trunk ? mapPts(mq.trunk) : mq.trunk,
        exit: mq.exit ? mapPts(mq.exit) : mq.exit,
        disc: mq.disc ? { c: [xmap(mq.disc.c[0]), mq.disc.c[1]], r: mq.disc.r } : mq.disc,
      });
      const lay = mq.ring ? ringLayout(s.queues[qi].w, mq.ring) : null;
      if (lay) mq = Object.assign({}, mq, { lanes: mq.ring.feeds.map((f) => feedLine(lay, f)) });
      const lanes = mq.lanes.map((p) => (lay ? geo(arcs(p, p.r || FEED_R), true) : geo(p)));
      const trunk = mq.trunk ? geo(mq.trunk) : null;
      const q = { qi, mq, lanes, trunk, trunkLen: trunk ? trunk.total : 0, disc: null, exit: null, rows: [], claimed: [], theta: 0, spin: 0 };
      /* pełna droga każdego toru = tor + wspólny pas (odległość liczymy od końca, czyli od bramki albo wejścia do miksera) */
      /* Złącze toru ze wspólnym pasem dostaje mały łuk (JOIN_R): na ostrym kącie skrajna kolumna rzędu wchodziłaby
         w rząd przed sobą, a duży łuk zjadłby krótki pas przed mikserem (tam tory muszą iść już jedną linią). */
      const raw = mq.lanes.map((p) => (mq.trunk ? p.concat(mq.trunk.slice(1)) : p));
      const roundFull = (p, extra) => rounded(p.concat(extra), 95, (i) => (i >= p.length - (mq.trunk ? mq.trunk.length : 1) ? JOIN_R : 95));
      q.full = lanes.map((l, j) => (trunk ? geo(roundFull(raw[j], []), true) : l));
      if (mq.disc) {
        /* krążek pełny po brzegi: każdy rząd to 3 marynarzy na zewnętrznym pierścieniu (pierścień idzie równo dookoła, bez
           przerw między rzędami) i 1 na wewnętrznym; środek zajmuje kabestan. Zewnętrzny pierścień stoi tuż przy obręczy. */
        const cx = mq.disc.c[0], cy = mq.disc.c[1];
        const r = Math.max(HALF + 16, (3 * mq.w * DISC_GAP) / (Math.PI * 2) + 16), R = r - 16;
        q.disc = { cx, cy, R, Ri: R - DISC_GAP + 1, hub: Math.max(15, R - DISC_GAP - 9), r, w: mq.w };
        const dd = q.disc, C = [cx, cy];
        /* drogi rzędów: tor (+ wspólny pas) aż do środka krążka, przycięte do jego krawędzi */
        q.full = raw.map((p) => geo(roundFull(p, [C]), true)).map((f) => {
          let cut = f.total;
          while (cut > 0) { const p = at(f, cut); if (Math.hypot(p.x - cx, (p.y - cy) / SE) >= dd.r + 4) break; cut -= 2; }
          const keep = f.pts.filter((_, i) => f.len[i] < cut);
          const e = at(f, cut);
          keep.push([e.x, e.y]);
          return geo(keep, true);
        });
        if (trunk) q.trunkLen = Math.max(0, q.full[0].total - lanes[0].total);
        /* wyjście zaczyna się na krawędzi krążka */
        const ex = mq.exit, y0 = cy + (dd.r - 4) * SE;
        q.exit = geo([[ex[0][0], y0]].concat(ex.filter((p) => p[1] > y0 + 2)), true);
        /* pomosty pod krążkiem dochodzą do jego środka, żeby nigdzie nie było szpary */
        q.draw = (trunk ? [geo(trunk.pts.concat([C]), true)] : lanes.map((l) => geo(l.pts.concat([C]), true))).concat([geo([C].concat(q.exit.pts), true)]);
        q.entryAng = q.full.map((f) => { const e = f.pts[f.pts.length - 1]; return Math.atan2((e[1] - cy) / SE, e[0] - cx); });
      }
      if (lay) {
        q.ring = lay;
        q.off = 0; q.rate = 1;
        q.wait = q.full.map((f) => waitAt(f, lay));
        lanes.forEach((g) => { g.half = RING_HALF; });
        q.gate = q.full.map((f, j) => { const p = at(f, f.total - q.wait[j]); return project(lay, p.x, p.y); });
        q.draw = [lay.bridge].concat(lanes).concat([lay.g]);
      }
      /* ile rzędów może być widać na torach (dalsze stoją poza ekranem) */
      q.capRows = q.full.reduce((a, f) => a + Math.ceil(f.total / ROWSP), 0) + 8;
      const sq = s.queues[qi];
      /* poziom w toku (zmiana rozdzielczości na wolnym telefonie, obrót): rzędy, które już wsiadły, nie wracają na pomost.
         Wcześniej wracały jako duchy, a na mapach z mikserem zajmowały krążek i poziom stawał na dobre (21.12). */
      const live = new Set(sq.win.map((r) => r.i));
      q.rows = sq.seq.map((e, i) => ({ i, c: e.c, src: e.src, mode: i < sq.ptr && !live.has(i) ? "gone" : "line", d: 0, target: 0, hidden: false, slot: -1, t0: 0, from: null }));
      return q;
    });
    /* wiersze startowe: kolejka stoi już na miejscu, rzędy z okna miksera siedzą na krążku */
    Q.forEach((q) => {
      const sq = state.queues[q.qi];
      if (q.disc) sq.win.forEach((r, k) => { const v = q.rows[r.i]; v.mode = "disc"; v.slot = k; });
      if (q.ring) { startRing(q, sq); return; }
      targets(q, true);
    });
    buildPiers();
  }

  /* ---------- gdzie kto ma stać ---------- */
  /* Zlew bez dziur. Każdy marynarz z czekających torów podchodzi osobno tak blisko, jak się da bez wchodzenia na
     kogokolwiek z wspólnego pasa albo z innego toru, więc rozwidlenie wypełnia się jak prawdziwy ścisk (rząd może się
     przy tym lekko wygiąć). Rzędy ustawiają się w kolejności wejścia na wspólny pas (szczegóły przy spots()). */
  const SQUEEZE = 23;          // najmniejsza odległość dwóch marynarzy z różnych torów (po ziemi; w rzędzie stoją co 26-27)
  const SPOT_BEND = 26;        // najwięcej, o ile jedna kolumna rzędu może stać dalej niż reszta (niecały rząd)
  /* wydajność (21.12): na mapach z rozwidleniem ustawienie tłumu liczy się od nowa przy każdym ruchu kolejki (Redmi: do 120 ms
     przestoju). Tor się nie zmienia, więc punkt (odległość, kolumna) liczymy raz i trzymamy przy torze. */
  function sailorAt(f, d, k) {
    if (d < 0 || d > 8000 || d !== (d | 0)) { const p = colPos(f, d, k); return [p[0], p[1] / SE]; }
    const memo = f.sail || (f.sail = [[], [], [], []]), had = memo[k][d];
    if (had) return had;
    const p = colPos(f, d, k);
    return (memo[k][d] = [p[0], p[1] / SE]);
  }
  /* Część wspólna rozwidlenia: odcinek każdego toru (od wspólnego pasa wstecz), na którym jego marynarze stoją
     bliżej niż SQUEEZE od drogi innego toru. Liczona raz, niezależnie od kolejności torów. */
  function shared(q, lastD) {
    if (q.shared && q.sharedD === lastD) return q.shared;
    const S = q.full.map((f) => {
      const a = [];
      for (let d = lastD; d < Math.min(f.total, lastD + 700); d += 5) for (let k = 0; k < 4; k++) a.push([...sailorAt(f, d, k), d]);
      return a;
    });
    q.sharedMax = [];
    const grids = S.map((pts) => { const g = pointGrid(); for (const p of pts) g.add(p); return g; });
    q.shared = S.map((mine, m) => {
      let D = lastD;
      for (const p of mine) {
        if (p[2] <= D) continue;
        let near = false;
        for (let n = 0; n < S.length && !near; n++) if (n !== m) near = grids[n].near(p);
        if (near) D = p[2];
      }
      q.sharedMax[m] = D;
      return mine.filter((p) => p[2] <= D).map((p) => [p[0], p[1]]);
    });
    q.sharedD = lastD;
    return q.shared;
  }
  /* siatka punktów do szybkiego sprawdzania „czy ktoś stoi bliżej niż SQUEEZE” */
  function pointGrid() {
    const m = new Map(), C = SQUEEZE, key = (x, y) => x * 4096 + y;
    return {
      add(p) { const k = key(Math.floor(p[0] / C), Math.floor(p[1] / C)); let a = m.get(k); if (!a) m.set(k, (a = [])); a.push(p); },
      near(p) {
        const cx = Math.floor(p[0] / C), cy = Math.floor(p[1] / C);
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
          const a = m.get(key(cx + dx, cy + dy));
          if (a) for (const o of a) { const ex = o[0] - p[0], ey = o[1] - p[1]; if (ex * ex + ey * ey < C * C) return true; }
        }
        return false;
      },
    };
  }
  /* Zlew bez dziur i bez przelewania się tłumu. Rzędy ustawiamy w kolejności, w jakiej wejdą na wspólny pas: każdy
     wciska się tak głęboko, jak się da, ale nie staje ani na rzędzie przed sobą, ani na jego drodze do wspólnego pasa.
     Gdy kolejka rusza, przed każdym rzędem robi się tylko więcej miejsca, więc nikt nie musi się cofać. */
  function spots(q, srcs, lastD) {
    const key = srcs.join("");
    q.spotCache = q.spotCache || {};
    if (q.spotCache[key]) return q.spotCache[key];
    /* drogę rzędu trzeba pilnować tylko tam, gdzie da się na nią wejść z innego toru */
    shared(q, lastD);
    const placed = pointGrid();
    for (let k = 0; k < 4; k++) placed.add(sailorAt(q.full[srcs[0]], lastD, k));
    const lastRow = q.full.map(() => [lastD, lastD, lastD, lastD]);
    const out = [];
    for (let r = 0; r < srcs.length; r++) {
      const j = srcs[r], f = q.full[j];
      const free = (p) => !placed.near(p);
      {
        const prev = lastRow[j];
        const row = prev.map((pd, k) => {
          let d = pd + ROWSP;
          while (d < f.total - 1 && !free(sailorAt(f, d, k))) d += 1;
          return d;
        });
        /* rząd może się wygiąć najwyżej o SPOT_BEND: inaczej kolumny rozjeżdżają się o cały rząd i kolory się mieszają */
        for (let pass = 0; pass < 8; pass++) {
          const far = Math.max(...row);
          let moved = false;
          for (let k = 0; k < 4; k++) {
            let d = Math.max(row[k], far - SPOT_BEND);
            while (d < f.total - 1 && !free(sailorAt(f, d, k))) d += 1;
            if (d !== row[k]) { row[k] = d; moved = true; }
          }
          if (!moved) break;
        }
        for (let k = 0; k < 4; k++) placed.add(sailorAt(f, row[k], k));
        /* droga tego rzędu do wspólnego pasa musi zostać wolna dla niego (dalsze rzędy nie mogą na niej stanąć) */
        for (let k = 0; k < 4; k++) for (let d = Math.min(row[k] - 5, q.sharedMax[j] + 25); d > lastD; d -= 5) placed.add(sailorAt(f, d, k));
        out.push(row);
        lastRow[j] = row;
      }
    }
    const keys = Object.keys(q.spotCache);
    if (keys.length > 200) delete q.spotCache[keys[0]];
    return (q.spotCache[key] = out);
  }
  function targets(q, jump) {
    const sq = state.queues[q.qi];
    const reveal = state.level.reveal;
    const first = firstLine(q, sq);
    const multi = q.lanes.length > 1 && q.trunk;
    /* na wspólnym pasie stoją tylko rzędy przed łukiem złącza (na łuku drogi torów jeszcze się różnią) */
    const ntr = multi ? Math.max(1, Math.floor((q.trunkLen - JOIN_R - PAD) / ROWSP) + 1) : 0;
    const lastD = (ntr - 1) * ROWSP + PAD;
    /* z jakiego toru jest każdy z kolejnych rzędów, które jeszcze nie stoją na wspólnym pasie (w kolejności wejścia) */
    let sp = null;
    if (multi) {
      const srcs = [];
      for (let i = first, r = 0; i < q.rows.length; i++) {
        const v = q.rows[i];
        if (v.mode !== "line" && v.mode !== "enter") continue;
        if (r >= ntr) { if (srcs.length >= q.capRows) break; srcs.push(v.src); }
        r++;
      }
      if (srcs.length) sp = spots(q, srcs, lastD);
    }
    const lastTk = q.lanes.map(() => null), afterTk = q.lanes.map(() => 0);
    const perLane = q.lanes.map(() => 0);
    for (let i = first, r = 0; i < q.rows.length; i++) {
      const v = q.rows[i];
      if (v.mode !== "line" && v.mode !== "enter") continue;
      /* zakryte są dalsze rzędy na każdym torze; rzędy na wspólnym pasie zawsze widać */
      v.tk = null;
      if (!multi) { v.hidden = perLane[v.src] >= reveal; v.target = perLane[v.src]++ * ROWSP + PAD; v.chain = false; }
      else if (r < ntr) { v.hidden = false; v.target = r * ROWSP + PAD; v.chain = true; }
      else {
        const n = perLane[v.src]++, rank = r - ntr;
        v.hidden = n >= reveal;
        v.chain = r === ntr;
        if (sp && rank < sp.length) { v.tk = sp[rank].slice(); lastTk[v.src] = v.tk; afterTk[v.src] = 0; }
        else {
          const base = lastTk[v.src] || [lastD, lastD, lastD, lastD];
          afterTk[v.src]++;
          v.tk = base.map((d) => d + afterTk[v.src] * ROWSP);
        }
        v.target = (v.tk[0] + v.tk[1] + v.tk[2] + v.tk[3]) / 4;
      }
      /* start poziomu: kolejka wjeżdża z daleka; przy zlewie rzędy stoją od razu na miejscach (inaczej przepychałyby
         się przez rozwidlenie jeden po drugim i pierwsza łódź długo czekałaby na marynarzy) */
      if (jump) {
        v.wait = null; v.evade = null;
        if (multi) {
          v.d = v.target;
          /* rzędy poza ekranem zostają bez ds (nie liczymy im ruchu, patrz far) */
          if (v.target > q.full[v.src].total + 2 * ROWSP) { v.ds = null; v.vs = null; }
          else { v.ds = v.tk ? v.tk.slice() : [v.target, v.target, v.target, v.target]; v.vs = [0, 0, 0, 0]; }
        }
        else { v.d = v.target + 160 + (r % 4) * 10; v.ds = null; }
      }
      r++;
    }
  }

  /* pierwszy rząd, który stoi jeszcze na torze (w mikserze: także ten, który właśnie czeka na wejście) */
  function firstLine(q, sq) {
    if (!q.disc) return sq.win.length ? sq.win[0].i : sq.ptr;
    let f = sq.ptr;
    for (const r of sq.win) if (q.rows[r.i].mode === "enter") f = Math.min(f, r.i);
    return f;
  }

  /* rząd, którego miejsce jest dalej niż cały tor (poza ekranem): przy długich kolejkach (setki rzędów w prototypie koła)
     nie liczymy dla niego ruchu ani zderzeń */
  const far = (q, v) => !v.ds && v.target > q.full[v.src].total + 2 * ROWSP;
  /* ---------- ruch ---------- */
  function update(dt, t, wantExit) {
    now = t;
    for (const q of Q) {
      if (q.ring) { updateRing(q, Math.min(dt, 0.05)); continue; }
      targets(q, false);
      const sq = state.queues[q.qi];
      const first = firstLine(q, sq);
      /* Każda z 4 kolumn kolejki płynie osobno: gdy z przedniego rzędu wskoczy marynarz z kolumny k, cała kolumna k
         od razu podchodzi o jeden rząd. Ruch ze sprężynką i ograniczonym przyspieszeniem (miękkie ruszanie i hamowanie).
         Marynarz nigdy nie wchodzi w marynarza przed sobą w tej samej kolumnie: na wspólnym pasie pilnuje poprzedniego
         w kolejce, na torze – poprzedniego ze swojego toru. */
      const W = 10, ACC = 2400, VMAX = MOVE * 2.4;
      const multi = q.lanes.length > 1 && q.trunk;
      const front = !q.disc && sq.win.length ? sq.win[0] : null;
      const ft = front ? front.taken : 0;
      const lastInLane = q.lanes.map(() => [-1e9, -1e9, -1e9, -1e9]);
      const lastChain = [-1e9, -1e9, -1e9, -1e9];
      /* Przy zlewie rzędy z różnych torów przechodzą przez rozwidlenie na zmianę. Miejsca (spots) są tak ułożone, że nikt
         nie musi się cofać, ale w trakcie ruchu drogi się mijają. Żeby nikt nie przeszedł przez nikogo: marynarz idący do
         przodu czeka, jeśli zbliżyłby się bliżej niż YIELD do marynarza z innego toru, który jest wcześniej w kolejce albo
         się cofa; a gdy ktoś z pierwszeństwem naprawdę miałby na niego wejść (EVADE_AT), usuwa się z drogi.
         Cofanie się nigdy nie jest blokowane, a z pozostałych pierwszeństwo ma wcześniejszy rząd, więc nic nie może się
         zakleszczyć. */
      /* marynarze i ich drogi w siatce co 20 px: każdy sprawdza tylko najbliższe kratki (liczy się odległość < YIELD) */
      const CELL = 20, grid = new Map();
      const cellKey = (x, y) => (Math.floor(x / CELL) + 512) * 4096 + Math.floor(y / CELL) + 512;
      const others = { push(o) { const key = cellKey(o[0], o[1]); const a = grid.get(key); if (a) a.push(o); else grid.set(key, [o]); } };
      const nearby = (p, fn) => {
        const cx = Math.floor(p[0] / CELL) + 512, cy = Math.floor(p[1] / CELL) + 512;
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
          const a = grid.get((cx + dx) * 4096 + cy + dy);
          if (a) for (const o of a) if (fn(o)) return true;
        }
        return false;
      };
      if (multi) for (let i = first; i < q.rows.length; i++) {
        const v = q.rows[i];
        if ((v.mode !== "line" && v.mode !== "enter") || !v.ds) continue;
        for (let k = 0; k < 4; k++) {
          if (front && v.i === front.i && k < ft) continue;
          const f = q.full[v.src], goal = v.mode !== "enter" && v.tk ? v.tk[k] : v.target;
          /* czy ten marynarz właśnie się wycofuje (cel dalej od bramki niż on sam) */
          const back = goal > v.ds[k] + 1 || !!(v.evade && v.evade[k]);
          others.push([...sailorAt(f, v.ds[k], k), v.src, v.i, back]);
          /* droga, którą ma jeszcze do przejścia do przodu: też jest zajęta (dla tych, którzy mają mu ustąpić) */
          if (goal < v.ds[k] - 2) for (let d = v.ds[k] - 6; d >= goal && d > v.ds[k] - 420; d -= 6) others.push([...sailorAt(f, d, k), v.src, v.i, false]);
          /* droga cofania też jest zarezerwowana – dla wszystkich, bo cofający się nigdy nie czeka */
          if (back) for (let d = v.ds[k] + 6; d <= goal && d < v.ds[k] + 120; d += 6) others.push([...sailorAt(f, d, k), v.src, v.i, true]);
        }
      }
      const YIELD = SQUEEZE - 4;
      const blocked = (v, k, dOld, dNew) => {
        const f = q.full[v.src], pn = sailorAt(f, dNew, k), po = sailorAt(f, dOld, k);
        return nearby(pn, (o) => {
          if (o[2] === v.src || (o[3] > v.i && !o[4])) return false;
          const dn = Math.hypot(pn[0] - o[0], pn[1] - o[1]);
          return dn < YIELD && dn < Math.hypot(po[0] - o[0], po[1] - o[1]) - 0.01;
        });
      };
      /* jak daleko marynarz stojący w d jest od rzędów z pierwszeństwem i od ich drogi (dalej niż kratka = 1e9) */
      const clearance = (v, k, d) => {
        const p = sailorAt(q.full[v.src], d, k);
        let m = 1e9;
        nearby(p, (o) => { if (o[2] !== v.src && o[3] < v.i && !o[4]) m = Math.min(m, Math.hypot(p[0] - o[0], p[1] - o[1])); return false; });
        return m;
      };
      const EVADE = 240;           // jak szybko usuwa się z drogi (px/s)
      const EVADE_AT = 15;         // usuwa się dopiero, gdy ktoś z pierwszeństwem naprawdę by na niego wszedł (mijanie na styk to nie powód)
      for (let i = first; i < q.rows.length; i++) {
        const v = q.rows[i];
        if (v.mode !== "line" && v.mode !== "enter") continue;
        /* rząd daleko za ekranem (dalej niż początek toru): stoi na swoim miejscu bez liczenia ruchu i zderzeń */
        if (far(q, v)) { v.d = v.target; v.ds = null; v.moving = false; continue; }
        if (!v.ds) { v.ds = [v.d, v.d, v.d, v.d]; v.vs = [0, 0, 0, 0]; }
        if (!v.wait) v.wait = [0, 0, 0, 0];
        if (!v.evade) v.evade = [false, false, false, false];
        /* mikser: rząd przy wejściu idzie na sam koniec toru */
        const base = v.mode === "enter" ? PAD : v.target;
        const flows = front && v.i !== front.i && (!multi || v.chain);
        let moving = false, sum = 0;
        for (let k = 0; k < 4; k++) {
          const goal = (v.mode !== "enter" && v.tk ? v.tk[k] : base) - (flows && ft > k ? ROWSP : 0);
          let vd = v.vs[k];
          const acc = clamp(W * W * (goal - v.ds[k]) - 2 * W * vd, -ACC, ACC);
          vd = clamp(vd + acc * dt, -VMAX, VMAX);
          let d = v.ds[k] + vd * dt;
          /* stoisz na drodze rzędu z pierwszeństwem: jeśli zwykły krok cię od niej oddala – idź, inaczej cofnij się po swoim
             torze (on na ciebie poczeka) */
          let clr = 1e9;
          if (multi) clr = clearance(v, k, v.ds[k]);
          v.evade[k] = clr < EVADE_AT && clearance(v, k, d) <= clr;
          if (v.evade[k]) { d = v.ds[k] + EVADE * dt; vd = 0; v.wait[k] = 0; }
          else if (clr < EVADE_AT) v.wait[k] = 0;
          /* ustąp marynarzom z innego toru (najdłużej 4 s – bezpiecznik na wypadek zakleszczenia) */
          else if (multi && d < v.ds[k] - 0.01 && blocked(v, k, v.ds[k], d)) {
            v.wait[k] += dt;
            if (v.wait[k] < 4) { d = v.ds[k]; vd = 0; }
            else if (v.wait[k] - dt < 4) timeouts++;
          } else v.wait[k] = 0;
          /* poprzednik z własnego toru: twarda granica (gdy tor się cofa, rzędy cofają się razem, nie wchodzą w siebie) */
          const minLane = lastInLane[v.src][k] + ROWSP;
          if (d < minLane) { d = minLane; vd = Math.max(0, vd); }
          /* poprzednik na wspólnym pasie: miękko, bo rząd dopiero co dołączył do łańcucha */
          const minD = lastChain[k] + ROWSP;
          if (v.chain && d < minD) {
            if (v.ds[k] >= minD - 0.5) { d = minD; vd = Math.max(0, vd); }
            else d = Math.max(d, v.ds[k] + (minD - v.ds[k]) * Math.min(1, dt * 6));
          }
          v.vs[k] = vd;
          v.ds[k] = d;
          if (Math.abs(vd) > 14) moving = true;
          sum += d;
          /* kolumny przedniego rzędu, z których marynarz już wskoczył, nie blokują tych za nimi */
          const gone = front && v.i === front.i && k < ft;
          lastInLane[v.src][k] = gone ? -1e9 : d;
          if (v.chain) lastChain[k] = gone ? -1e9 : d;
        }
        v.d = sum / 4;
        v.moving = moving;
      }
      if (q.disc) updateDisc(q, dt, wantExit && wantExit[q.qi]);
    }
  }

  /* mikser: rzędy z okna siedzą na krążku; nowy rząd wskakuje, gdy wolne miejsce stanie dokładnie naprzeciw jego toru.
     Na czas przeskoku (wejście albo zejście do wyjścia) krążek stoi: inaczej sąsiedni rząd podjeżdżał pod nogi skaczącym. */
  const TAU = Math.PI * 2;
  const JOIN_T = 0.32, EXIT_T = 0.2;                               // czas przeskoku na krążek i zejścia z niego (s)
  const slotAng = (q, k) => q.theta + (k * TAU) / q.disc.w;
  const wrap = (a) => ((a % TAU) + TAU) % TAU;
  const angDiff = (a, b) => ((a - b + Math.PI * 3) % TAU) - Math.PI;
  /* marynarze w rzędzie wyglądają tak samo, więc przy przeskoku każdy idzie na najbliższe wolne miejsce (bez krzyżowania) */
  const PERMS = [];
  (function perm(a, rest) { if (!rest.length) PERMS.push(a); else rest.forEach((x, i) => perm(a.concat([x]), rest.filter((_, j) => j !== i))); })([], [0, 1, 2, 3]);
  function match(A, B) {
    let best = PERMS[0], bestS = Infinity;
    for (const p of PERMS) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += (A[k][0] - B[p[k]][0]) ** 2 + ((A[k][1] - B[p[k]][1]) / SE) ** 2;
      if (s < bestS) { bestS = s; best = p; }
    }
    return best;
  }
  function updateDisc(q, dt, exitRow) {
    let spin = DISC_SPEED, cap = Infinity;
    const EXIT = Math.PI / 2;                                        // dół krążka (ekran: y w dół)
    const used = new Set(q.rows.filter((v) => v.mode === "disc" || v.mode === "join").map((v) => v.slot));
    const busy = () => q.rows.some((v) => v.mode === "join" || (v.mode === "exit" && now - v.t0 < EXIT_T));
    /* 0) krążek ma być pełny: gdy rząd z niego zejdzie, następny z kolejki od razu idzie na jego miejsce (logika i tak wpuści
       go do gry dopiero po wejściu poprzedniego do łodzi, a kolejność wejścia jest z góry znana: kolejne rzędy z sekwencji) */
    let onDisc = q.rows.filter((v) => v.mode === "disc" || v.mode === "join" || v.mode === "enter").length;
    for (const v of q.rows) { if (onDisc >= q.disc.w) break; if (v.mode === "line") { v.mode = "enter"; onDisc++; } }
    /* 1) wejście: rząd czekający przy krążku wskakuje na wolne miejsce, które stoi naprzeciw jego toru */
    let waiting = null;
    for (const v of q.rows) {
      if (v.mode !== "enter" || v.d > PAD + 1) continue;
      const ea = q.entryAng[v.src];
      let best = -1, bestD = 1e9;
      for (let k = 0; k < q.disc.w; k++) {
        if (used.has(k)) continue;
        const dd = Math.abs(angDiff(slotAng(q, k), ea));
        if (dd < bestD) { bestD = dd; best = k; }
      }
      if (best >= 0 && bestD < 0.05 && !q.rows.some((x) => x.mode === "exit" && now - x.t0 < EXIT_T)) {
        const f = q.full[v.src];
        v.perm = match([0, 1, 2, 3].map((k) => colPos(f, PAD, k)), [0, 1, 2, 3].map((j) => spotPos(q, best, j)));
        v.mode = "join"; v.slot = best; v.t0 = now; used.add(best);
      } else if (best >= 0 && !waiting) waiting = v;
    }
    /* 2) obrót: najpierw dokręcamy do wyjścia rząd, który ma wsiadać; inaczej podsuwamy wolne miejsce czekającemu */
    const v0 = exitRow ? q.rows[exitRow.i] : null;
    if (busy()) { spin = 0; cap = 0; }
    else if (v0 && v0.mode === "disc") {
      const rel = wrap(EXIT - slotAng(q, v0.slot));
      if (rel < 0.04 || rel > TAU - 0.04) {
        const P = [0, 1, 2, 3].map((k) => discPos(q, v0, k)), X = [0, 1, 2, 3].map((c) => off(at(q.exit, 0), (c - 1.5) * LANESP));
        const p = match(X, P);
        v0.from = p.map((j) => P[j]);
        v0.mode = "exit"; v0.d = 0; v0.t0 = now; used.delete(v0.slot); q.claimed.push(v0);
        spin = 0; cap = 0;
      } else { spin = DISC_SPIN; cap = rel; }
    } else if (waiting) {
      const ea = q.entryAng[waiting.src];
      let bestRel = 1e9;
      for (let k = 0; k < q.disc.w; k++) if (!used.has(k)) bestRel = Math.min(bestRel, wrap(ea - slotAng(q, k)));
      if (bestRel < 1e9) { spin = DISC_SPIN; cap = bestRel; }
    }
    q.spin += (spin - q.spin) * Math.min(1, dt * 8);
    if (cap === 0) q.spin = Math.min(q.spin, 0.01);
    q.theta += Math.min(q.spin * dt, cap);
    for (const v of q.rows) {
      if (v.mode === "join" && now - v.t0 > JOIN_T) v.mode = "disc";
      if (v.mode === "exit") { v.d += (now - v.t0 < EXIT_T ? 0 : EXIT_SPEED * dt); if (v.d >= q.exit.total - PAD) { v.d = q.exit.total - PAD; v.mode = "gate"; } }
    }
  }

  /* ---------- koło ---------- */
  const mod = (a, n) => ((a % n) + n) % n;
  /* Środkowa linia obręczy (22.12: różne kształty). Figura = mały wielokąt (szkielet) otoczony pasem o promieniu R, więc każdy łuk ma ten sam
     promień i marynarze nigdzie się nie ściskają. Obwód = dokładnie w rzędów co ROWSP, więc pełna obręcz nie ma szpar.
     ring.shape: kolo, owal (poziomy), pion (wysoki owal), skos (pochylony owal), trojkat, kwadrat; flat = jaka część obwodu to proste.
     Liczymy zawsze ruch jak zegar; dir = -1 to lustro (kręci się odwrotnie). dx = przesunięcie środka od osi ekranu. */
  const SZKIELET = {
    kolo: () => [[0, 0]], owal: () => [[-1, 0], [1, 0]], pion: () => [[0, -1], [0, 1]],
    skos: (o) => { const a = ((o.tilt || 14) * Math.PI) / 180 * (o.dir || 1); return [[-Math.cos(a), -Math.sin(a)], [Math.cos(a), Math.sin(a)]]; },
    trojkat: () => [[0, -1.1], [1, 0.6], [-1, 0.6]], kwadrat: () => [[-1, -1], [1, -1], [1, 1], [-1, 1]],
  };
  const TAU2 = Math.PI * 2;
  function ringLayout(w, o) {
    const P = w * ROWSP, dir = o.dir || 1, V = SZKIELET[o.shape || "owal"](o), n = V.length;
    let R = V.length === 1 ? P / TAU2 : clamp((P * (1 - (o.flat === undefined ? 0.36 : o.flat))) / TAU2, 104, 158);
    if (TAU2 * R > P) R = P / TAU2;
    const edge = (i) => { const a = V[i], b = V[(i + 1) % n]; return [b[0] - a[0], b[1] - a[1]]; };
    let per = 0; if (n > 1) for (let i = 0; i < n; i++) per += Math.hypot(...edge(i));
    const k = per ? (P - TAU2 * R) / per : 0, seg = [];
    /* odcinki: łuk przy wierzchołku, potem prosta; ang = kierunek „na zewnątrz” (0 = w prawo, 90 = w dół) */
    if (n === 1) seg.push({ v: [0, 0], a0: -Math.PI, a1: Math.PI, len: TAU2 * R });
    else for (let i = 0; i < n; i++) {
      const e0 = edge((i + n - 1) % n), e1 = edge(i), a0 = Math.atan2(-e0[0], e0[1]), L1 = Math.hypot(...e1) * k;
      let a1 = Math.atan2(-e1[0], e1[1]); while (a1 < a0 + 1e-6) a1 += TAU2;
      const v = [V[i][0] * k, V[i][1] * k];
      seg.push({ v, a0, a1, len: (a1 - a0) * R }, { v, a0: a1, a1, len: L1, d: [e1[0] * k / L1, e1[1] * k / L1] });
    }
    const T = new Float64Array((Math.ceil(P) + 2) * 4), N = Math.ceil(P);      // tabela co ok. 1 px: x, y, kierunek na zewnątrz
    let si = 0, s0 = 0, minX = 1e9, maxX = -1e9, maxY = -1e9;
    for (let i = 0; i <= N; i++) {
      const s = (P * i) / N;
      while (si < seg.length - 1 && s > s0 + seg[si].len) { s0 += seg[si].len; si++; }
      const g = seg[si], u = Math.min(s - s0, g.len), a = g.d ? g.a0 : g.a0 + u / R, x = g.v[0] + (g.d ? g.d[0] * u : 0) + R * Math.cos(a), y = g.v[1] + (g.d ? g.d[1] * u : 0) + R * Math.sin(a);
      T[i * 4] = x; T[i * 4 + 1] = y; T[i * 4 + 2] = Math.cos(a); T[i * 4 + 3] = Math.sin(a);
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
    }
    const lay = { w, P, R, dir, T, N, seg, cx: xmap(450 + (o.dx || 0)), cy: RING_YB - maxY * SE, ox: -(minX + maxX) / 2, halfW: (maxX - minX) / 2 };
    const pts = [], m = Math.ceil(P / 9);
    for (let i = 0; i <= m; i++) pts.push(ringAt(lay, (P * i) / m, 0));
    const g = geo(pts, true);
    g.half = RING_HALF; g.ring = true;
    /* trap na dole: środek dolnej prostej albo najniższy punkt łuku */
    const sb = sAt(lay, 90), low = seg.find((q) => q.d && Math.abs(Math.cos(q.a0)) < 0.01 && Math.sin(q.a0) > 0), ex = Math.min(RING_EXIT, (low ? low.len / 2 : 0) + R * 0.62), B = ringAt(lay, sb, 0);
    lay.g = g;
    lay.zone = [sb - ex, sb + ex];
    lay.ex = ex; lay.bx = B[0];
    lay.bridge = geo([[B[0], B[1]], [B[0], 752]], true);
    lay.bridge.half = ex + 14; lay.bridge.flat = true;
    lay.bottom = [B[0], B[1] + HALF * SE];
    return lay;
  }
  /* droga s miejsca, w którym obręcz „patrzy” w kierunku deg na ekranie (0 = w prawo, 90 = w dół, 180 = w lewo, -90 = w górę); na prostej jej środek */
  function sAt(l, deg) {
    const want = ((l.dir > 0 ? deg : 180 - deg) * Math.PI) / 180, df = (a) => Math.abs(mod(a - want + Math.PI, TAU2) - Math.PI);
    let s = 0;
    for (const q of l.seg) { if (q.d && df(q.a0) < 0.02) return s + q.len / 2; s += q.len; }
    let best = 0, bd = 9;
    for (let i = 0; i < l.N; i++) { const d = df(Math.atan2(l.T[i * 4 + 3], l.T[i * 4 + 2])); if (d < bd) { bd = d; best = i; } }
    return (best * l.P) / l.N;
  }
  /* punkt obręczy w drodze s, o w bok od środka (o > 0 = w stronę normalnej toru, tak samo jak na dopływach; na zewnątrz jest -dir · o) */
  function ringAt(l, s, o) {
    const u = (mod(s, l.P) * l.N) / l.P, i = Math.min(l.N - 1, u | 0), f = u - i, a = i * 4, T = l.T, r = -l.dir * o;
    const x = T[a] + (T[a + 4] - T[a]) * f + (T[a + 2] + (T[a + 6] - T[a + 2]) * f) * r, y = T[a + 1] + (T[a + 5] - T[a + 1]) * f + (T[a + 3] + (T[a + 7] - T[a + 3]) * f) * r;
    return [l.cx + l.dir * (x + l.ox), l.cy + y * SE];
  }
  /* Dopływ dochodzi do obręczy na skos, w stronę jazdy, więc rząd wsuwa się na puste miejsce bez postoju, a przy krawędzi nie ma pustego pomostu.
     feed.at = kierunek (jak w sAt), z którego wchodzi; back = długość ostatniej prostej; pts od krawędzi ekranu:
     [x, y] = punkt ekranu, null = ta sama współrzędna co początek ostatniej prostej; { a, d } = punkt d od obręczy w kierunku a (x albo y można nadpisać);
     { od, do, d } = łuk równolegle do obręczy. feed.y = na jakiej wysokości zaczyna się ostatnia prosta (zamiast back). */
  function feedLine(l, f) {
    const m = sAt(l, f.at) + (f.slide || 0);
    const a = ringAt(l, m - 1, 0), b = ringAt(l, m + 1, 0), M = ringAt(l, m, 0);
    const n = Math.hypot(b[0] - a[0], (b[1] - a[1]) / SE), I = ringAt(l, m, l.dir * 10), th = ((f.ang || FEED_ANG) * Math.PI) / 180;
    /* kierunek wejścia: styczna obrócona o kąt th do środka obręczy */
    const tx = ((b[0] - a[0]) / n) * Math.cos(th) + ((I[0] - M[0]) / 10) * Math.sin(th), ty = ((b[1] - a[1]) / SE / n) * Math.cos(th) + ((I[1] - M[1]) / SE / 10) * Math.sin(th);
    const back = f.y !== undefined ? (M[1] - f.y) / (ty * SE) : f.back || 230, B = [M[0] - tx * back, M[1] - ty * back * SE], out = [];
    const od = (deg, d) => ringAt(l, sAt(l, deg), -l.dir * d);
    for (const p of f.pts) {
      if (Array.isArray(p)) out.push([p[0] === null ? B[0] : xmap(p[0]), p[1] === null ? B[1] : p[1]]);
      else if (p.od !== undefined) {
        const s0 = sAt(l, p.od), len = mod(sAt(l, p.do) - s0, l.P), c = Math.ceil(len / 30);
        for (let i = 0; i <= c; i++) out.push(ringAt(l, s0 + (len * i) / c, -l.dir * p.d));
      } else { const q = od(p.a, p.d); out.push([p.x === undefined ? q[0] : xmap(p.x), p.y === undefined ? q[1] : p.y]); }
    }
    out.push(B, M);
    out.merge = mod(m, l.P); out.r = f.r;
    return out;
  }
  /* łamana z zakrętami po prawdziwym łuku koła (po ziemi) o promieniu r albo największym, jaki się mieści */
  function arcs(pts, r) {
    const G = pts.map((p) => [p[0], p[1] / SE]), out = [pts[0]], turn = [0], leg = [];
    for (let i = 1; i < G.length; i++) leg.push(Math.hypot(G[i][0] - G[i - 1][0], G[i][1] - G[i - 1][1]));
    for (let i = 1; i < G.length - 1; i++) {
      const a = Math.atan2(G[i][1] - G[i - 1][1], G[i][0] - G[i - 1][0]), b = Math.atan2(G[i + 1][1] - G[i][1], G[i + 1][0] - G[i][0]);
      turn.push(((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
    }
    turn.push(0);
    const need = turn.map((x) => Math.tan(Math.abs(x) / 2) * r);
    for (let i = 1; i < G.length - 1; i++) {
      /* dwa sąsiednie zakręty dzielą się wspólnym odcinkiem według potrzeb */
      const share = (k, j) => (need[k] + need[j] > leg[Math.min(k, j)] ? (leg[Math.min(k, j)] * need[k]) / (need[k] + need[j]) : need[k]);
      const len = Math.min(share(i, i - 1), share(i, i + 1)), th = turn[i];
      if (Math.abs(th) < 0.02) { out.push(pts[i]); continue; }
      const R = len / Math.tan(Math.abs(th) / 2), ux = (G[i][0] - G[i - 1][0]) / leg[i - 1], uy = (G[i][1] - G[i - 1][1]) / leg[i - 1], sg = Math.sign(th);
      const sx = G[i][0] - ux * len, sy = G[i][1] - uy * len, cx = sx - uy * sg * R, cy = sy + ux * sg * R, a0 = Math.atan2(sy - cy, sx - cx), n = Math.max(4, Math.ceil((R * Math.abs(th)) / 9));
      for (let k = 0; k <= n; k++) { const a = a0 + (th * k) / n; out.push([cx + R * Math.cos(a), (cy + R * Math.sin(a)) * SE]); }
    }
    out.push(pts[pts.length - 1]);
    /* dwa zakręty stykające się końcami dają ten sam punkt dwa razy; kierunek z takiego odcinka jest przypadkowy i marynarz zbaczał do środka */
    return out.filter((p, i) => !i || Math.hypot(p[0] - out[i - 1][0], p[1] - out[i - 1][1]) > 0.5);
  }
  /* rzut punktu na obręcz: droga s i odległość w bok (po ziemi) */
  function project(l, x, y) {
    let best = { s: 0, lat: 1e9 };
    for (let s = 0; s < l.P; s += 1) { const p = ringAt(l, s, 0), d = Math.hypot(p[0] - x, (p[1] - y) / SE); if (d < best.lat) best = { s, lat: d }; }
    return best;
  }
  /* gdzie czeka czoło dopływu: najbliżej obręczy, jak się da bez wchodzenia na krążących */
  function waitAt(f, l) {
    let d = 0;
    for (let x = 0; x < f.total; x += 4) { for (const k of [0, 3]) { const p = feedAt(f, x, k); if (distTo(l.g, p[0], p[1]) < RING_CLEAR) d = x; } }
    return d + 4;
  }
  /* marynarz z kolumny k na dopływie, d przed jego końcem; normalna płynnie między odcinkami (na łuku nikt nie przeskakuje) */
  function feedAt(f, d, k) {
    if (!f.nrm) {
      const N = f.pts.length, seg = [];
      for (let i = 1; i < N; i++) { const gx = f.pts[i][0] - f.pts[i - 1][0], gy = (f.pts[i][1] - f.pts[i - 1][1]) / SE, n = Math.hypot(gx, gy) || 1; seg.push([-gy / n, gx / n]); }
      f.nrm = f.pts.map((_, i) => { const a = seg[Math.max(0, i - 1)], b = seg[Math.min(N - 2, i)], x = a[0] + b[0], y = a[1] + b[1], n = Math.hypot(x, y) || 1; return [x / n, y / n]; });
    }
    const o = (k - 1.5) * LANESP, s = f.total - d;
    let lo = 0, hi = f.len.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (f.len[m] <= s) lo = m; else hi = m; }
    const u = (s - f.len[lo]) / (f.len[hi] - f.len[lo] || 1), a = f.pts[lo], b = f.pts[hi], v = clamp(u, 0, 1), na = f.nrm[lo], nb = f.nrm[hi];
    return [a[0] + (b[0] - a[0]) * u + (na[0] + (nb[0] - na[0]) * v) * o, a[1] + (b[1] - a[1]) * u + (na[1] + (nb[1] - na[1]) * v) * o * SE];
  }
  /* start poziomu (i wznowienie po obrocie ekranu): rzędy z okna siedzą na obręczy, najdawniejszy najdalej od dopływu */
  function startRing(q, sq) {
    const l = q.ring, m = q.lanes.map((_, j) => q.mq.lanes[j].merge);
    q.merge = m;
    q.at = new Array(l.w).fill(null);
    sq.win.forEach((r, k) => { const v = q.rows[r.i]; v.mode = "ring"; v.slot = l.w - 1 - k; q.at[v.slot] = v; v.hidden = false; });
    q.off = m[0];
    const n = q.lanes.map(() => 0);
    for (const v of q.rows) if (v.mode === "line") { v.d = q.wait[v.src] + n[v.src]++ * ROWSP; v.vd = 0; v.hidden = false; v.h = null; }
    /* na starcie wszyscy stoją już dosunięci */
    q.lanes.forEach((_, j) => { let front = null, i = 0; for (const v of q.rows) if (v.mode === "line" && v.src === j && i < FILL_ROWS) front = fillGap(q, v, j, q.wait[j] - v.d, i++, front, true, 9); });
  }
  /* Bez pustego trójkąta desek (22.12, Rafał: „ma być całe zapełnione, jednolite”): kolejka stoi do obręczy na skos, więc każda kolumna
     czeka osobno na swoim torze wejścia (joinPos), tak blisko krążących, jak się da. v.h[k] = jak daleko marynarz k już doszedł; nigdy się
     nie cofa: gdy rząd rusza, wysunięty stoi, aż jego rząd go dogoni, więc odstępy w kolumnie zostają co najmniej ROWSP. */
  function fillLimit(q, j) {
    const l = q.ring;
    return [0, 1, 2, 3].map((k) => { let u = 0; while (u < FEED_IN) { const p = joinPos(q, j, u + 1, k); if (distTo(l.g, p[0], p[1]) < RING_CLEAR) break; u++; } return u; });
  }
  function fillGap(q, v, j, x, n, front, rest, dt) {
    if (!v.h) { if (n >= FILL_ROWS || v.mode !== "line") return null; v.h = [x, x, x, x]; }
    q.fill = q.fill || [];
    const S = q.fill[j] || (q.fill[j] = fillLimit(q, j));
    for (let k = 0; k < 4; k++) {
      let h = v.h[k];
      if (rest) {
        const goal = Math.min(x + S[k] * Math.max(0, 1 - n / FILL_ROWS), front ? front[k] - ROWSP : 1e9);
        if (h < goal - 0.5) { v.moving = true; h = Math.min(goal, h + FILL_V * dt); }
      }
      v.h[k] = Math.max(x, h);
    }
    return v.h;
  }
  const slotS = (q, i) => mod(q.off + i * ROWSP, q.ring.P);
  const inZone = (q, v) => { const z = q.ring.zone, s = slotS(q, v.slot); return s >= z[0] && s <= z[1]; };
  function updateRing(q, dt) {
    const l = q.ring, sq = state.queues[q.qi];
    const idle = !state.boats.some((b) => b.where === "water" || b.where === "garage" || b.where === "moving");
    q.rate += clamp((idle ? RING_FAST : 1) - q.rate, -dt, dt);
    const V = RING_V * q.rate;
    q.off = mod(q.off + V * dt, l.P);
    for (let j = 0; j < q.lanes.length; j++) {
      const D = q.wait[j], f = q.full[j], gt = q.gate[j], P = l.P;
      const past = (i) => mod(slotS(q, i) - gt.s + P / 2, P) - P / 2;      // o ile miejsce i minęło już czoło dopływu
      let floor = D, first = true, fv = 0, n = 0, front = null;      // fv = prędkość poprzednika: cała kolejka rusza razem z nim, nie po kolei
      for (const v of q.rows) {
        if (v.src !== j) continue;
        if (v.mode === "join") {
          /* rząd jedzie razem ze swoim pustym miejscem: v.go = droga miejsca od dopływu, v.lag = ile rząd jest za nim (rusza miękko, potem dogania) */
          const a = -JOIN_W * JOIN_W * v.lag - 2 * JOIN_W * v.lv; v.lv += a * dt; v.lag += v.lv * dt;
          v.go += V * dt;
          v.moving = true;
          if (v.go - v.lag >= FEED_IN) { v.mode = "ring"; continue; }
          floor = Math.max(D, D + ROWSP - (v.go - v.lag));
          fv = floor > D ? v.lv - V : 0;
          front = fillGap(q, v, j, v.go - v.lag, 0, front, false, dt);
          continue;
        }
        if (v.mode !== "line") continue;
        if (first) {
          first = false;
          /* czoło dopływu: gdy mija je puste miejsce, a rząd jest już w grze, wsuwa się na nie */
          if (v.i < sq.ptr && v.d < D + 40) {
            const lead = JOIN_LEAD * V, late = v.d - D;
            let best = -1, bg = 99;
            for (let i = 0; i < l.w; i++) { if (q.at[i]) continue; const g = past(i); if (g >= -lead && g + late < 12 && g < bg) { bg = g; best = i; } }
            if (best >= 0) { v.mode = "join"; v.slot = best; q.at[best] = v; v.go = bg; v.lag = bg + (v.d - D); v.lv = V + v.vd; v.moving = true; floor = Math.max(D, v.d + ROWSP); fv = v.vd; front = v.h || null; continue; }
          }
        }
        if (v.d > f.total + 3 * ROWSP && floor > f.total + 3 * ROWSP) { v.d = floor; v.vd = 0; v.moving = false; floor += ROWSP; continue; }      // poza ekranem
        const acc = clamp(324 * (floor - v.d) - 36 * (v.vd - fv), -3200, 3200);
        v.vd = clamp(v.vd + acc * dt, -V * 1.8, V);
        v.d += v.vd * dt;
        if (v.d < floor) { v.d = floor; v.vd = Math.max(0, v.vd); }
        fv = v.vd;
        v.moving = Math.abs(v.vd) > 14;
        front = fillGap(q, v, j, D - v.d, n++, front, !v.moving, dt);
        floor = v.d + ROWSP;
      }
    }
  }
  /* rząd na obręczy albo w drodze na nią (dopływ i obręcz zbiegają się w punkcie wejścia) */
  function ringPos(q, v, k) {
    const o = (k - 1.5) * LANESP;
    if (v.mode === "ring") return ringAt(q.ring, slotS(q, v.slot), o);
    return joinPos(q, v.src, v.h ? v.h[k] : v.mode === "line" ? q.wait[v.src] - v.d : v.go - v.lag, k);
  }
  /* wsuwanie na skos, x za czołem dopływu. Każdy marynarz ma swój tor: najpierw równa się ze swoim miejscem na obręczy (st.d → 0),
     a w bok wchodzi miękko, zewnętrzny najszybciej, żeby pomost nie odstawał. Cały skośny rząd naraz zahaczał końcami o sąsiadów.
     Liczby dobrane symulacją (22.12): najbliżej 15 px, wcześniej 4–10. */
  function joinPos(q, j, x, k) {
    const f = q.full[j], gt = q.gate[j], D = q.wait[j], l = q.ring;
    if (x <= 0) return feedAt(f, D - x, k);
    gt.st = gt.st || {};
    if (!gt.st[k]) { const p = feedAt(f, D, k), r = project(l, p[0], p[1]); gt.st[k] = { d: mod(r.s - gt.s + l.P / 2, l.P) - l.P / 2, lat: r.lat }; }      // skąd rusza: droga względem czoła i odległość od środka obręczy
    const st = gt.st[k], o = -l.dir * (k - 1.5) * LANESP, u = clamp(o / LANESP / 3 + 0.5, 0, 1);      // u: 0 = wewnętrzny, 1 = zewnętrzny
    const w = clamp(x / 45, 0, 1), e = w * w * (3 - 2 * w), t = clamp(x / (FEED_IN * (0.9 - 0.3 * u)), 0, 1), s = t * t * (3 - 2 * t);
    return ringAt(l, gt.s + x + st.d * (1 - e), -l.dir * (st.lat + (o - st.lat) * s));
  }
  /* pomost pod wsuwaniem: środek toru wchodzących rzędów, żeby nikt nie szedł za poręczą */
  function slideDeck(q, j) {
    const pts = [];
    for (let x = -30; x <= FEED_IN; x += 6) pts.push(joinPos(q, j, x, 1.5));
    const g = geo(pts, true);
    g.half = 48; g.under = true;      // jego deski leżą pod obręczą i dopływem
    return g;
  }
  /* który z gotowych rzędów wsiada: zaczęty rząd kończymy, na kole ten, który zaraz zjedzie z trapu */
  function choose(list, cur) {
    if (!list.length) return null;
    const c = cur && list.find((x) => x.row === cur);
    if (c) return c;
    const q0 = Q[list[0].row.q];
    if (!q0 || !q0.ring) return ready(list[0].row) ? list[0] : null;
    let best = null, bestS = -1;
    for (const x of list) {
      const q = Q[x.row.q], v = q.rows[x.row.i];
      if (!q.ring || !ready(x.row)) continue;
      const s = slotS(q, v.slot);
      if (s > bestS) { bestS = s; best = x; }
    }
    return best;
  }
  /* trap koła: środek, pół szerokości dla idących i wysokość zewnętrznej krawędzi obręczy */
  const exitOf = (qi) => ({ x: Q[qi].ring.bx, half: Q[qi].ring.ex - 6, y: Q[qi].ring.bottom[1] });
  const isRing = (qi) => !!(Q[qi] && Q[qi].ring);

  /* ---------- pozycje marynarzy ---------- */
  /* miejsce j rzędu na krążku: j0, j1, j3 na zewnętrznym pierścieniu (z lewej, środek, z prawej patrząc od środka), j2 na wewnętrznym */
  function spotPos(q, slot, j) {
    const d = q.disc, a = slotAng(q, slot), al = TAU / (3 * d.w);
    const ang = j === 0 ? a + al : j === 3 ? a - al : a, rr = j === 2 ? d.Ri : d.R;
    return [d.cx + Math.cos(ang) * rr, d.cy + Math.sin(ang) * rr * SE + DISC_DY];
  }
  function discPos(q, v, k) { return spotPos(q, v.slot, v.perm ? v.perm[k] : k); }
  function rowPos(q, v, k) {
    if (q.ring) return ringPos(q, v, k);
    if (v.mode === "disc") return discPos(q, v, k);
    if (v.mode === "join") {
      const f = q.full[v.src], p = colPos(f, PAD, k), e = discPos(q, v, k);
      const t = clamp((now - v.t0) / JOIN_T, 0, 1), s = t * t * (3 - 2 * t);
      return [p[0] + (e[0] - p[0]) * s, p[1] + (e[1] - p[1]) * s - Math.sin(t * Math.PI) * 10];
    }
    if (v.mode === "exit" || v.mode === "gate") {
      const e = off(at(q.exit, v.d), (k - 1.5) * LANESP);
      /* zejście z krążka: najpierw płynnie z miejsca na krążku do kolumny na pomoście, potem dalej pomostem */
      const t = v.from ? clamp((now - v.t0) / EXIT_T, 0, 1) : 1;
      if (t >= 1) return e;
      const s = t * t * (3 - 2 * t), f = v.from[k];
      return [f[0] + (e[0] - f[0]) * s, f[1] + (e[1] - f[1]) * s];
    }
    return colPos(q.full[v.src], v.ds ? v.ds[k] : v.d, k);
  }

  /* ---------- wsiadanie: który rząd fizycznie stoi przy bramce ---------- */
  function ready(row) {
    const q = Q[row.q], v = q.rows[row.i];
    if (q.disc) return v.mode === "gate";
    if (q.ring) return v.mode === "ring" && inZone(q, v);
    return v.mode === "line" && Math.max(...(v.ds || [v.d])) < PAD + 12;
  }
  function from(ev) { const q = Q[ev.q]; return rowPos(q, q.rows[ev.row], ev.k); }
  function boarded(ev) {
    const q = Q[ev.q];
    if (!ev.done) return;
    const v = q.rows[ev.row];
    v.mode = "gone";
    if (q.ring) { q.at[v.slot] = null; return; }
    q.claimed = q.claimed.filter((x) => x !== v);
    for (const r of ev.enter) {
      const n = q.rows[r.i];
      if (q.disc && n.mode === "line") n.mode = "enter";        // mógł już ruszyć wcześniej (patrz updateDisc)
    }
  }
  /* który rząd z miksera ma się kręcić do wyjścia (najbliższy pasujący, z wolnym miejscem w łodzi) */
  function pickExit(qi, list, seatsFree) {
    const q = Q[qi];
    if (!q.disc || q.claimed.length) return null;
    let best = null, bestRel = 1e9;
    for (const x of list) {
      if (x.row.q !== qi) continue;
      const v = q.rows[x.row.i];
      if (v.mode !== "disc" || seatsFree(x.row.c) < ROW) continue;
      const rel = wrap(Math.PI / 2 - slotAng(q, v.slot));
      if (rel < bestRel) { bestRel = rel; best = x.row; }
    }
    return best;
  }

  /* ---------- rysowanie ---------- */
  /* wpisy tłumu są te same co klatkę (24.12): kilkaset nowych tablic na klatkę wymuszało częste sprzątanie pamięci, a to szarpnięcia */
  const CROWD = [];
  function collect(list, taken) {
    let n = 0;
    for (const q of Q) {
      const sq = state.queues[q.qi];
      for (const v of q.rows) {
        if (v.mode === "gone") continue;
        if ((v.mode === "line" || v.mode === "enter") && !v.ds && v.d > q.full[v.src].total + 2 * ROWSP) continue;
        const tk = taken.get(q.qi * 4096 + v.i) || 0, fast = v.mode === "exit" || v.mode === "join" || v.mode === "enter" || v.mode === "ring" || (v.mode === "disc" && q.spin > 2.5);
        for (let k = tk; k < ROW; k++) {
          const p = rowPos(q, v, k);
          if (p[1] < -60 || p[0] < pierX0 - 60 || p[0] > pierX0 + pierW + 60) continue;      // iPad: pomosty sięgają dalej niż kadr telefonu
          const e = CROWD[n] || (CROWD[n] = [0, 0, "", 0, false]); n++;
          e[0] = p[1]; e[1] = p[0]; e[2] = v.hidden ? "?" : v.c; e[3] = v.i * 0.8 + k * 1.9 + v.src * 3.1 + q.qi * 5.7; e[4] = v.moving || fast;
          list.push(e);
        }
      }
    }
  }

  /* pomosty rysujemy raz do osobnego płótna: cień, grubość, deski, poręcze ze słupkami; przy zlewach poręcze się otwierają */
  function edgePoly(g) {
    const L = [], R = [];
    const hw = g.half || HALF;
    for (let d = 0; d <= g.total; d += 6) { const p = at(g, d); L.push(off(p, hw)); R.push(off(p, -hw)); }
    const p = at(g, g.total); L.push(off(p, hw)); R.push(off(p, -hw));
    return L.concat(R.reverse());
  }
  function fillPoly(c, poly, dy) {
    c.beginPath();
    poly.forEach((p, i) => (i ? c.lineTo(p[0], p[1] + dy) : c.moveTo(p[0], p[1] + dy)));
    c.closePath();
    c.fill();
  }
  function buildPiers() {
    const hi = wysoki, dolP = hi ? 20 : 0;
    /* kolejność ważności przy złączach: wspólny pas i wyjście z miksera rysują deski nad torami */
    const all = [];
    /* tory bez wspólnego pasa przy mikserze rysujemy w wersji przedłużonej do środka krążka (q.draw) */
    Q.forEach((q) => { if (q.ring) q.full.forEach((_, j) => all.push(slideDeck(q, j))); });
    Q.forEach((q) => { if (!q.ring && !(q.draw && !q.trunk)) q.lanes.forEach((l) => all.push(l)); });
    Q.forEach((q) => { if (q.draw) q.draw.forEach((g) => all.push(g)); else if (q.trunk) all.push(q.trunk); });
    const discs = Q.filter((q) => q.disc).map((q) => q.disc);
    pierCanvas = pierCanvas || document.createElement("canvas");
    pierCanvas.width = pierW; pierCanvas.height = 780;
    const c = pierCanvas.getContext("2d");
    c.setTransform(1, 0, 0, 1, -pierX0, 0);
    c.clearRect(pierX0, 0, pierW, 780);
    const polys = all.map(edgePoly);
    /* trap koła zaczyna się pod obręczą: jej wewnętrzna poręcz zostaje cała */
    const inOther = (x, y, self, margin) => all.some((g) => g !== self && !(g.flat && y < g.pts[0][1]) && distTo(g, x, y) < (g.half || HALF) - margin);
    const inDisc = (x, y, m) => discs.some((d) => Math.hypot(x - d.cx, (y - d.cy) / SE) < d.r + m);
    /* cień na wodzie */
    c.save();
    c.filter = "blur(7px)";
    c.fillStyle = hi ? "rgba(6,60,110,0.42)" : "rgba(10,70,110,0.30)";
    polys.forEach((p) => fillPoly(c, p, hi ? 44 : 20));
    discs.forEach((d) => { c.beginPath(); c.ellipse(d.cx, d.cy + 20, d.r + 12, (d.r + 12) * SE, 0, 0, 7); c.fill(); });
    c.restore();
    /* pale pod pomostem: ciemne słupki wchodzące w wodę, z jasnym kręgiem fali */
    all.forEach((g) => {
      for (let d = 30; d < g.total - 10; d += 74) {
        for (const side of [1, -1]) {
          const p = off(at(g, d), side * ((g.half || HALF) - 10));
          if (inOther(p[0], p[1], g, -6) || inDisc(p[0], p[1], 10) || p[1] > 728 || p[1] < -20) continue;
          c.fillStyle = "rgba(255,255,255,0.35)";
          c.beginPath(); c.ellipse(p[0], p[1] + 27 + dolP, hi ? 16 : 13, hi ? 6 : 5, 0, 0, 7); c.fill();
          c.fillStyle = "#7A5636";
          c.fillRect(p[0] - (hi ? 7 : 5), p[1] + 6, hi ? 14 : 10, 22 + dolP);
          c.fillStyle = "#94704A";
          c.fillRect(p[0] - (hi ? 7 : 5), p[1] + 6, hi ? 5 : 4, 22 + dolP);
        }
      }
    });
    /* grubość pomostu */
    if (hi) { c.fillStyle = "#8A5A34"; polys.forEach((p, i) => fillPoly(c, p, all[i].flat ? 11 : 23)); c.fillStyle = "#B97C4C"; polys.forEach((p, i) => fillPoly(c, p, all[i].flat ? 10 : 19)); }
    c.fillStyle = hi ? "#D29A66" : "#C2A27A";
    polys.forEach((p) => fillPoly(c, p, 9));
    if (!hi) { c.fillStyle = "#A9875C"; polys.forEach((p) => fillPoly(c, p, 12)); }
    /* deski: pasy w dwóch odcieniach, na złączach rysuje tylko ważniejszy pomost (bez krzyżowania) */
    c.fillStyle = "#F6ECDA";
    polys.forEach((p) => fillPoly(c, p, 0));
    all.forEach((g, gi) => {
      const better = all.slice(gi + 1);
      let k = 0;
      for (let d = 0; d < g.total; d += 21, k++) {
        const d2 = Math.min(g.total, d + 21), pa = at(g, d), pb = at(g, d2), mid = at(g, (d + d2) / 2);
        const hw = g.half || HALF;
        if (!g.under && better.some((o) => distTo(o, mid.x, mid.y) < (o.half || HALF) - 2) || inDisc(mid.x, mid.y, -4)) continue;
        const q = [off(pa, hw - 1), off(pb, hw - 1), off(pb, -hw + 1), off(pa, -hw + 1)];
        c.fillStyle = k % 2 ? "#F1E3CC" : "#F7EEDD";
        c.beginPath(); q.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]))); c.closePath(); c.fill();
        c.strokeStyle = "rgba(160,118,72,0.30)";
        c.lineWidth = 1.5;
        c.beginPath(); c.moveTo(q[0][0], q[0][1]); c.lineTo(q[3][0], q[3][1]); c.stroke();
        /* gwoździki przy krawędziach deski */
        c.fillStyle = "rgba(150,110,70,0.35)";
        const n1 = off(mid, hw - 12), n2 = off(mid, -hw + 12);
        c.fillRect(n1[0] - 1, n1[1] - 1, 2.4, 2.4); c.fillRect(n2[0] - 1, n2[1] - 1, 2.4, 2.4);
      }
    });
    /* poręcze: tam, gdzie pomost styka się z innym albo z mikserem, poręczy nie ma */
    const rails = [], posts = [];
    all.forEach((g) => {
      for (const side of [1, -1]) {
        let run = [];
        for (let d = 0; d <= g.total; d += 5) {
          const p = off(at(g, d), side * ((g.half || HALF) - 5));
          /* koło: poręcz otwiera się tylko tam, gdzie dochodzi dopływ albo trap (inOther); zapas 8, bo przy 3 zostawała dziura w poręczy na styku */
          if (inOther(p[0], p[1], g, g.half ? 8 : 3) || inDisc(p[0], p[1], 4) || p[1] > 726) { if (run.length > 1) rails.push(run); run = []; continue; }
          run.push(p);
          if (Math.round(d / 5) % 9 === 0) posts.push(p);
        }
        if (run.length > 1) rails.push(run);
      }
    });
    c.lineCap = "round";
    c.lineJoin = "round";
    const stroke = (col, w, dy) => {
      c.strokeStyle = col; c.lineWidth = w;
      rails.forEach((run) => { c.beginPath(); run.forEach((p, i) => (i ? c.lineTo(p[0], p[1] + dy) : c.moveTo(p[0], p[1] + dy))); c.stroke(); });
    };
    stroke("rgba(30,70,110,0.22)", 11, 6);
    posts.forEach((p) => { c.fillStyle = "#C7D2DE"; c.fillRect(p[0] - 3.5, p[1] - 3, 7, 13); });
    stroke("#B9C6D4", 10, 2);
    stroke("#FFFFFF", 7.5, -1);
    c.strokeStyle = "rgba(255,255,255,0.9)";
    posts.forEach((p) => {
      c.fillStyle = "#9FB0C4"; c.beginPath(); c.arc(p[0], p[1] + 1.5, 7, 0, 7); c.fill();
      c.fillStyle = "#FFFFFF"; c.beginPath(); c.arc(p[0], p[1] - 1, 6, 0, 7); c.fill();
    });
  }
  function drawPiers(ctx) {
    if (pierCanvas) ctx.drawImage(pierCanvas, pierX0, 0);
    for (const q of Q) if (q.disc) drawDisc(ctx, q);
  }
  /* mikser: drewniany krążek z obręczą, deski obracają się razem z nim */
  function drawDisc(ctx, q) {
    const d = q.disc;
    ctx.save();
    ctx.translate(d.cx, d.cy);
    ctx.scale(1, SE);
    ctx.fillStyle = "#9C6B3C";
    ctx.beginPath(); ctx.arc(0, 12 / SE, d.r + 6, 0, 7); ctx.fill();
    ctx.fillStyle = "#E7EEF6";
    ctx.beginPath(); ctx.arc(0, 0, d.r + 6, 0, 7); ctx.fill();
    const g = ctx.createRadialGradient(0, -20, 10, 0, 0, d.r);
    g.addColorStop(0, "#F0C890"); g.addColorStop(1, "#D49A5C");
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, d.r - 2, 0, 7); ctx.fill();
    ctx.strokeStyle = "rgba(120,70,30,0.35)";
    ctx.lineWidth = 2.2;
    /* wydajność (20.12): szprychy się nie przecinają, więc jedna ścieżka daje ten sam obraz co 12 osobnych linii */
    ctx.beginPath();
    for (let k = 0; k < 12; k++) {
      const a = q.theta + (k * Math.PI) / 6;
      ctx.moveTo(Math.cos(a) * 16, Math.sin(a) * 16); ctx.lineTo(Math.cos(a) * (d.r - 4), Math.sin(a) * (d.r - 4));
    }
    ctx.stroke();
    /* kabestan na środku: wypełnia miejsce, na którym nikt nie stoi (marynarze stoją w dwóch pierścieniach wokół niego) */
    const h = d.hub;
    /* drewniany, nie niebieski: niebieski środek wyglądał jak dziura do wody */
    ctx.fillStyle = "rgba(90,50,20,0.28)";
    ctx.beginPath(); ctx.arc(0, 5 / SE, h + 2, 0, 7); ctx.fill();
    ctx.fillStyle = "#9C6B3C";
    ctx.beginPath(); ctx.arc(0, 3 / SE, h, 0, 7); ctx.fill();
    ctx.fillStyle = "#C48A50";
    ctx.beginPath(); ctx.arc(0, 0, h - 1, 0, 7); ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.75)";
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(0, 0, h * 0.62, 0, 7); ctx.stroke();
    ctx.fillStyle = "#FFFFFF";
    ctx.beginPath(); ctx.arc(0, 0, h * 0.24, 0, 7); ctx.fill();
    /* strzałki obrotu na obręczy */
    ctx.strokeStyle = "rgba(255,255,255,0.9)";
    ctx.lineWidth = 4;
    const heads = new Path2D();
    ctx.beginPath();
    for (let k = 0; k < 3; k++) {
      const a = q.theta * 0.999 + (k * Math.PI * 2) / 3;
      ctx.moveTo(Math.cos(a) * (d.r + 1), Math.sin(a) * (d.r + 1)); ctx.arc(0, 0, d.r + 1, a, a + 0.5);
      const ex = Math.cos(a + 0.5) * (d.r + 1), ey = Math.sin(a + 0.5) * (d.r + 1);
      const tx = -Math.sin(a + 0.5), ty = Math.cos(a + 0.5), nx = Math.cos(a + 0.5), ny = Math.sin(a + 0.5);
      heads.moveTo(ex + tx * 9, ey + ty * 9); heads.lineTo(ex + nx * 6, ey + ny * 6); heads.lineTo(ex - nx * 6, ey - ny * 6); heads.closePath();
    }
    ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,0.9)"; ctx.fill(heads);
    ctx.restore();
  }
  /* bramki: przy nabrzeżu, tam gdzie kończy się każda kolejka */
  function gates() { return Q.map((q) => (q.ring ? q.ring.bottom : q.exit ? q.exit.pts[q.exit.pts.length - 1] : (q.trunk ? q.trunk.pts[q.trunk.pts.length - 1] : q.lanes[0].pts[q.lanes[0].pts.length - 1]))); }

  root.Tlum = { init, load, setSpread, update, collect, drawPiers, ready, from, boarded, pickExit, gates, rowPos, choose, isRing, exitOf, get queues() { return Q; }, get pierCanvas() { return pierCanvas; }, get timeouts() { return timeouts; } };
})(this);
