/* PODPOWIEDŹ (22.12.2026): szuka wygranej od TEGO miejsca w poziomie i mówi, którą łódź wysłać.
   Liczy na kopii stanu, tymi samymi zasadami co gra (logic.js). Wynik nie zależy od tempa klikania: marynarze i tak wsiądą
   do tych samych łodzi, więc wystarczy policzyć stan „po wszystkim”.
   Praca idzie po kawałku (step(ms) w każdej klatce), żeby gra nie przycinała na wolnym telefonie.
   Wynik: { ok:true, moves:[id łodzi…] } · { ok:false, sure:true } = na pewno nie da się wygrać · { ok:false, sure:false } = nie zdążył. */
(function (root) {
  const G = root.Gra || (typeof require !== "undefined" ? require("./logic.js") : null);

  function clone(s) {
    return {
      level: s.level, boats: s.boats.map((b) => Object.assign({}, b)),
      queues: s.queues.map((q) => ({ id: q.id, seq: q.seq, w: q.w, ptr: q.ptr, gave: q.gave, win: q.win.map((r) => Object.assign({}, r)) })),
      berths: s.berths.map((b) => Object.assign({}, b)),
      arrivals: s.arrivals, cur: null, boarded: s.boarded, total: s.total, sent: s.sent, tide: s.tide ? Object.assign({}, s.tide) : undefined,
    };
  }
  /* stan żywej gry: zaczęty rząd (cur) musi wskazywać na rząd w kopii */
  function copyLive(s) {
    const n = clone(s);
    if (s.cur) { const i = s.queues[s.cur.q].win.indexOf(s.cur); n.cur = i >= 0 ? n.queues[s.cur.q].win[i] : null; }
    return n;
  }
  /* to, co po stuknięciu dzieje się samo: łódź dopływa, marynarze wsiadają, pełna odpływa */
  function settle(s) {
    for (const b of s.boats) if (b.where === "moving") G.arrive(s, b.id);
    for (const b of s.boats) if (b.where === "berth" && b.seats === b.cap) G.leave(s, b.id);
    let ev;
    while ((ev = G.board(s))) if (ev.full) G.leave(s, ev.id);
    return s;
  }
  function depthOf(s, color) {
    let best = 99;
    for (const q of s.queues) {
      if (q.win.some((r) => r.c === color)) return 0;
      for (let i = q.ptr; i < q.seq.length && 1 + i - q.ptr < best; i++) if (q.seq[i].c === color) { best = 1 + i - q.ptr; break; }
    }
    return best;
  }
  function key(s) {
    return s.boats.map((b) => (b.where === "water" ? "w" : b.where === "gone" ? "g" : b.where === "garage" ? "h" : b.seats)).join(",") + "|" +
      s.berths.map((b) => (b.type === "locked" ? "x" : b.boat === null ? "-" : b.boat)).join(".") + "|" + s.queues.map((q) => q.ptr + ":" + q.gave).join(",");
  }
  /* łodzie, które można teraz wysłać, od najbardziej obiecującej */
  function moves(s) {
    if (G.freeBerth(s) < 0) return [];
    const docked = new Set(s.boats.filter((b) => b.where === "berth" && b.seats < b.cap).map((b) => b.color));
    return s.boats.filter((b) => b.where === "water" && !G.stuck(s, b) && G.blockedBy(s, b.id) === null)
      .map((b) => [depthOf(s, b.color) + (docked.has(b.color) ? 30 : 0), b.id]).sort((a, b) => b[0] - a[0]).map((x) => x[1]);   // od końca: pop() bierze najlepszą
  }
  /* zadanie: szukanie w głąb z pamięcią odwiedzonych stanów; opts.limit = ile stanów najwyżej, opts.prep = zmiana na próbę (np. dodatkowa cuma) */
  function start(state, opts) {
    opts = opts || {};
    const seen = new Set(), limit = opts.limit || 6000, first = copyLive(state);
    if (opts.prep) opts.prep(first);
    settle(first);
    const stack = [], path = [];
    let nodes = 0, result = null, cut = false;
    const enter = (s) => {
      const st = G.status(s);
      if (st === "win") { result = { ok: true, moves: path.slice() }; return; }
      const k = key(s);
      if (st === "full" || seen.has(k)) { path.pop(); return; }
      seen.add(k); nodes++;
      stack.push({ s, todo: moves(s) });
    };
    enter(first);
    if (!stack.length && !result) result = { ok: false, sure: true };
    return {
      get nodes() { return nodes; }, get result() { return result; },
      /* liczy najwyżej ms milisekund; zwraca wynik albo null, gdy trzeba liczyć dalej */
      step(ms) {
        const end = Date.now() + ms;
        while (!result) {
          const top = stack[stack.length - 1];
          if (!top) { result = { ok: false, sure: !cut }; break; }
          if (nodes >= limit) { cut = true; result = { ok: false, sure: false }; break; }
          if (!top.todo.length) { stack.pop(); path.pop(); continue; }
          const id = top.todo.pop(), n = clone(top.s);
          G.tap(n, id); settle(n);
          path.push(id); enter(n);
          if (Date.now() >= end) break;
        }
        return result;
      },
    };
  }
  const api = { start, clone, copyLive, settle, moves };
  if (typeof module !== "undefined") module.exports = api; else root.Podpowiedz = api;
})(typeof window !== "undefined" ? window : globalThis);
