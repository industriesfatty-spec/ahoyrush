/* Ranking poziomu dnia (30.12.2026, etap 1: ekrany lokalnie, serwera jeszcze nie ma).
   Bez źródła danych ranking jest wyłączony: gra nie pokazuje pucharu, pytania o zgodę ani wiersza w Opcjach.
   Dlatego wersja ze sklepu nie pokaże zmyślonych rywali. Przykładowe dane są w osobnym pliku _demo_ranking.js, który nie idzie
   z grą i wczytuje się tylko z serwera testowego (port 8766) po dopisaniu ?ranking do adresu.

   Źródło = { pobierz(key, ja) → Promise(widok) }
            wyniki(dni) → Promise({ dzień: { miejsce, ile } }) }
     key   dzień planszy, „2026-12-30”
     ja    null (gracz jeszcze nie wygrał albo nie chce się pokazywać) albo { m, t, nick: [przymiotnik, rzeczownik], look, odz }
     widok { ile, miejsce, kod, rzedy: [{ n, m, t, kod, nick, look, odz, korona, ty }] }: pierwsza dziesiątka oraz gracz z sąsiadami, po kolei
     Źródło samo rozpoznaje gracza: przy pierwszym zapytaniu dostaje od serwera anonimowe konto (token w telefonie, bez logowania) i dokłada
     token do każdego zapytania. Nowy wynik podmienia stary wpis tego konta, a ja = null usuwa wpis z tego dnia (cofnięta zgoda).
     Serwer sam liczy, który dzień jest otwarty, i nie wierzy dacie z telefonu.
     kod   stały kod konta gracza („K7M2P”), nadaje go źródło; odróżnia graczy z tym samym nickiem i nie zmienia się razem z nickiem
     wyniki: tylko dni już zamknięte. Każdy gra do północy na swoim telefonie, więc dzień kończy się dopiero, gdy minie na całym świecie
             (12:00 UTC następnego dnia). Nagrody z miejsc: meta.js, NAGRODY_RANKINGU.
   UWAGA dla serwera: przed włączeniem nagród musi sam odegrać ruchy i zmierzyć czas, inaczej pierwsze miejsce weźmie zmyślony wynik.
   Punkty: medal × 1000 i do 999 za czas (sekunda szybciej = punkt więcej), więc lepszy medal zawsze wygrywa. Przy równych punktach
   decyduje dokładny czas. Liczy się najlepsza próba z tego samego dnia (dni odrobione za reklamę są z przeszłości). */
(function (root) {
  "use strict";
  const GORA = 10, SWIEZE = 60, PONOW = 15, CZEKAJ = 8000;             // ile miejsc od góry; po ilu sekundach pytamy znowu (po błędzie szybciej)
  const kolejnosc = (a, b) => b.m - a.m || a.t - b.t;
  const punkty = (m, t) => m * 1000 + Math.max(0, 999 - Math.floor(t));
  /* 27 znaków: bez samogłosek (nie ułożą się w słowo) i bez 0, 1, L, które łatwo pomylić; 5 znaków = 14 mln kont */
  const KOD = /^[2-9BCDFGHJKMNPQRSTVWXZ]{5,7}$/;
  /* wiersz ze źródła musi mieć wszystko, co rysuje ekran; zepsuty pomijamy, zamiast wywracać listę */
  const dobry = (o) => !!o && typeof o === "object" && o.n >= 1 && o.m >= 1 && o.m <= 3 && o.t > 0 && Number.isFinite(o.t) && !!o.look && typeof o.look === "object" && typeof o.look.color === "string" &&
    (o.ty || (Array.isArray(o.nick) && Number.isInteger(o.nick[0]) && Number.isInteger(o.nick[1]) && KOD.test(o.kod || "")));
  /* lista graczy (z graczem oznaczonym ty) → to, co widać na ekranie */
  function widok(gracze) {
    const L = gracze.slice().sort(kolejnosc).map((o, i) => Object.assign({}, o, { n: i + 1 })), ja = L.find((o) => o.ty), miejsce = ja ? ja.n : 0;
    return { ile: L.length, miejsce, rzedy: L.filter((o) => o.n <= GORA || (ja && Math.abs(o.n - miejsce) <= 1)) };
  }
  function Ranking(M, zegar) {
    zegar = zegar || (() => Date.now() / 1000);
    let zrodlo = null, pytaneO = -1e9, stan = "laduje", dane = null, klucz = "", kiedy = -1e9, nr = 0, blad = false;
    const R = {
      get jest() { return !!zrodlo; }, get stan() { return stan; }, get dane() { return dane; },
      /* lista uwzględnia już ostatni wynik gracza (po wygranej przez chwilę mamy jeszcze starą) */
      get swieze() { return !!dane && dane.klucz === M.dzien().key + JSON.stringify(R.ja()); }, get blad() { return blad; },
      podlacz(z) { zrodlo = z; pytaneO = -1e9; R.odNowa(); },
      odNowa() { klucz = ""; kiedy = -1e9; },
      /* null = gracz jeszcze nie odpowiedział */
      zgoda(v) { if (v !== undefined) { M.setting("ranking", !!v); R.odNowa(); } const z = M.setting("ranking"); return z === true || z === false ? z : null; },
      /* wynik, który wysyłamy: tylko za zgodą i tylko z dzisiejszej planszy */
      ja() {
        const D = M.dzien(), PL = M.plate(), L = M.look(), w = M.state.dzien.medale[D.key];
        if (R.zgoda() !== true || !w || !(w.t > 0)) return null;
        const nosi = M.dzienNosi();
        return { m: w.m, t: w.t, nick: [PL.adj, PL.noun], look: { color: M.state.avatar, oczy: L.oczy, policzki: L.policzki, czapka: L.czapka, stroj: L.stroj, zwierzak: L.zwierzak }, odz: nosi ? Number(nosi.slice(5)) : 0 };
      },
      /* można wołać co klatkę: pyta źródło tylko po zmianie wyniku lub wyglądu, po minucie albo po błędzie */
      odswiez() {
        if (!zrodlo) return;
        const t = zegar(), dzien = M.dzien().key;
        if (dane && dane.key !== dzien) { dane = null; kiedy = -1e9; }                       // po północy nowa lista
        if (t - kiedy < 1) return;                                                          // najwyżej raz na sekundę
        const ja = R.ja(), k = dzien + JSON.stringify(ja);
        if (k === klucz && t - kiedy < (blad ? PONOW : SWIEZE)) return;
        klucz = k; kiedy = t;
        if (!dane) stan = "laduje";
        const moje = ++nr;
        let p; try { p = zrodlo.pobierz(dzien, ja); } catch (e) { p = Promise.reject(e); }
        Promise.race([p, new Promise((_, zle) => setTimeout(() => zle(new Error("ranking: za długo")), CZEKAJ))]).then((w) => {
          if (moje !== nr) return;                                                          // przyszła odpowiedź na starsze pytanie
          if (!w || !Array.isArray(w.rzedy)) throw new Error("ranking: zła odpowiedź");
          if (KOD.test(w.kod || "")) M.konkurs.kod(w.kod);
          if (ja && w.miejsce) M.konkurs.zglos(dzien);                                       // jesteśmy na liście: po zamknięciu dnia zapytamy o miejsce
          blad = false; dane = { key: dzien, klucz: k, ile: w.ile | 0, miejsce: w.miejsce | 0, rzedy: w.rzedy.filter(dobry) }; stan = "ok";
        }).catch(() => { if (moje === nr) { blad = true; if (!dane) stan = "brak"; } });      // bez sieci zostaje ostatnia lista
      },
    };
    /* miejsca z zamkniętych dni; można wołać co klatkę, źródło pytamy najwyżej raz na 10 minut */
    R.rozlicz = () => {
      if (!zrodlo || !zrodlo.wyniki) return;
      const t = zegar(), dni = M.konkurs.czeka();
      if (!dni.length || t - pytaneO < 600) return;
      pytaneO = t;
      Promise.resolve().then(() => zrodlo.wyniki(dni)).then((w) => { for (const k of dni) if (w && w[k]) M.konkurs.wynik(k, w[k].miejsce | 0, w[k].ile | 0); }).catch(() => {});
    };
    /* dane przykładowe: tylko z serwera testowego i tylko na życzenie */
    if (typeof location !== "undefined" && location.port === "8766" && /[?&]ranking\b/.test(location.search)) {
      const s = document.createElement("script"); s.src = "_demo_ranking.js"; s.onload = () => { if (window.DemoRankingu) R.podlacz(window.DemoRankingu); }; document.head.appendChild(s);
    }
    return R;
  }
  Ranking.widok = widok; Ranking.kolejnosc = kolejnosc; Ranking.punkty = punkty; Ranking.KOD = KOD;
  if (typeof module === "object" && module.exports) module.exports = Ranking; else root.Ranking = Ranking;
})(this);
