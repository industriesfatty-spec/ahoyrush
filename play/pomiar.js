/* POMIAR GRACZY (31.12.2026, Rafał: najpierw pomiar, potem demo). Same liczniki, bez numeru gracza, nicku i lokalizacji.
   Działa tylko po „TAK” gracza (okienko SCREENS.pomiar, zmiana w Opcjach). Bez zgody w telefonie zostaje jedynie zapamiętane „nie”.
   ADRES pusty = cały pomiar wyłączony: gra o nic nie pyta i nic nie wysyła. Wpisać dopiero po „tak” Rafała, po zmianie polityki
   prywatności i deklaracji w sklepach (lista: reports/Pomiar graczy.md).

   Co leci (dzień -> licznik -> ile):
     akt      gracz grał tego dnia (raz na dzień)
     r0       nowy gracz, zapisany pod dniem pierwszego uruchomienia
     r1 r3 r7 r30   wrócił dokładnie po tylu dniach, zapisany pod dniem PIERWSZEGO uruchomienia (telefon sam liczy, serwer nikogo nie śledzi)
     s.N      pierwszy raz zaczął poziom N        w.N   pierwszy raz go przeszedł        l.N   „port pełny” na poziomie N (każdy raz)
     rek      obejrzał reklamę do końca           brak  chciał reklamę, a jej nie było */
(function (root) {
  const ADRES = "";                                    // adres serwera liczników
  const KEY = "przystan_pomiar", POWROTY = [1, 3, 7, 30], MAX_DNI = 40, MAX_LICZ = 60;
  const dwa = (n) => String(n).padStart(2, "0");
  const dzien = (t) => { const d = new Date(t); return d.getFullYear() + "-" + dwa(d.getMonth() + 1) + "-" + dwa(d.getDate()); };
  const ileDni = (a, b) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 864e5);
  const jestDniem = (d) => /^\d{4}-\d\d-\d\d$/.test(d || "");

  /* o: { adres, gra, wersja, os, storage {get,set}, wyslij(adres, tekst) -> Promise<status>, teraz() } */
  function create(o) {
    const adres = o.adres || "", teraz = o.teraz || (() => Date.now());
    const dobry = (x) => x && typeof x === "object" && (x.z === 0 || x.z === 1);
    let st = adres ? o.storage.get(KEY) : null, wDrodze = false, zegar = 0;
    if (!dobry(st)) st = null;
    if (st && st.z === 1 && (!st.k || typeof st.k !== "object")) st.k = {};
    const zapisz = () => { if (st) o.storage.set(KEY, st); };
    const zgoda = () => !!(adres && st && st.z === 1);

    function dolicz(d, co, ile) {
      const k = st.k, dni = Object.keys(k).sort();
      if (!k[d] && dni.length >= MAX_DNI) { if (d < dni[0]) return; delete k[dni[0]]; }      // miesiące bez sieci: najstarsze przepadają
      const p = (k[d] = k[d] || {});
      if (p[co] === undefined && Object.keys(p).length >= MAX_LICZ) return;
      p[co] = Math.min(50, (p[co] || 0) + (ile || 1));
    }
    function planuj(ms) {
      if (zegar || !o.wyslij) return;
      zegar = setTimeout(() => { zegar = 0; wyslij(); }, ms);
      if (zegar && zegar.unref) zegar.unref();
    }
    /* raz na dzień: gra + powrót po 1, 3, 7, 30 dniach */
    function obecnosc() {
      if (!zgoda()) return;
      const d = dzien(teraz());
      if (st.d === d) return;
      st.d = d; dolicz(d, "akt");
      if (jestDniem(st.od)) { const n = ileDni(st.od, d); if (POWROTY.includes(n)) dolicz(st.od, "r" + n); }
      zapisz(); planuj(3000);
    }
    function wyslij() {
      if (!zgoda() || wDrodze || !o.wyslij || !Object.keys(st.k).length) return Promise.resolve(false);
      /* paczka = najstarsze 10 dni; po udanej wysyłce odejmujemy dokładnie to, co poszło (w międzyczasie mogło dojść nowe) */
      const paczka = {}; let tekst;
      for (const d of Object.keys(st.k).sort().slice(0, 10)) paczka[d] = Object.assign({}, st.k[d]);
      try { tekst = JSON.stringify({ g: o.gra, v: o.wersja, o: o.os, dni: paczka }); } catch (e) { return Promise.resolve(false); }
      wDrodze = true;
      const koniec = (kod) => {
        wDrodze = false;
        const przyjete = kod >= 200 && kod < 300, zepsute = kod === 400 || kod === 413;      // zepsutej paczki nie wysyłamy w kółko
        if ((!przyjete && !zepsute) || !zgoda()) return false;
        for (const d in paczka) {
          const p = st.k[d]; if (!p) continue;
          for (const c in paczka[d]) { p[c] -= paczka[d][c]; if (!(p[c] > 0)) delete p[c]; }
          if (!Object.keys(p).length) delete st.k[d];
        }
        zapisz();
        if (Object.keys(st.k).length) planuj(15000);
        return przyjete;
      };
      return Promise.resolve().then(() => o.wyslij(adres, tekst)).then(koniec, () => koniec(0));
    }

    return {
      get wlaczony() { return !!adres; },
      get zgoda() { return zgoda(); },
      /* jeszcze nie odpowiedział */
      get pytac() { return !!adres && !st; },
      get kolejka() { return st && st.k ? JSON.parse(JSON.stringify(st.k)) : {}; },
      /* odpowiedź gracza; start = dzień założenia zapisu gry, poziom = na którym właśnie jest.
         Kto grał już wcześniej, nie wchodzi do „nowych”, bo zawyżałby powroty (odpadli już o nic nie zapytamy). */
      ustaw(tak, start, poziom) {
        if (!adres) return;
        if (!tak) { st = { z: 0 }; zapisz(); return; }              // „nie” i wycofanie zgody: kasujemy wszystko, co czekało na wysyłkę
        if (zgoda()) return;
        const d = dzien(teraz()), pierwszyRaz = !st;               // kto wycofał zgodę i wrócił, nie liczy się drugi raz jako nowy
        st = { z: 1, od: pierwszyRaz && start === d ? d : null, p: 0, w: 0, d: null, k: {} };
        if (st.od) dolicz(d, "r0");
        obecnosc();
        if (poziom > 0) this.poziom(poziom);
        zapisz(); planuj(3000);
      },
      obecnosc,
      poziom(n) { if (!zgoda()) return; obecnosc(); if (n > st.p) { st.p = n; dolicz(dzien(teraz()), "s." + n); zapisz(); planuj(20000); } },
      wygrana(n) { if (!zgoda()) return; obecnosc(); if (n > st.w && n <= st.p) { st.w = n; dolicz(dzien(teraz()), "w." + n); zapisz(); planuj(20000); } },
      przegrana(n) { if (!zgoda()) return; obecnosc(); dolicz(dzien(teraz()), "l." + n); zapisz(); planuj(20000); },
      reklama(byla) { if (!zgoda()) return; obecnosc(); dolicz(dzien(teraz()), byla ? "rek" : "brak"); zapisz(); planuj(20000); },
      wyslij,
    };
  }

  /* do kopii w pamięci systemu idzie sama odpowiedź i dni, bez liczników: stara kopia wysłałaby je drugi raz */
  const doKopii = (x) => { try { const s = JSON.parse(x); if (s && s.k) s.k = {}; return JSON.stringify(s); } catch (e) { return x; } };

  /* wersja do gry: czyta adres, system i pamięć telefonu */
  function wGrze(wersja, dozwolony) {
    const cap = root.Capacitor, telefon = !!(cap && cap.isNativePlatform && cap.isNativePlatform()), loc = root.location || {};
    /* próby na komputerze: ?pomiar=8774 wysyła na http://127.0.0.1:8774/licz (tylko z adresu lokalnego, nigdy w aplikacji) */
    const m = !telefon && /^(localhost|127\.0\.0\.1)$/.test(loc.hostname || "") && /[?&]pomiar=(\d{2,5})\b/.exec(loc.search || "");
    /* z komputera czytana jest też wersja debug na telefonie (port 8766): ona nie liczy */
    const adres = !dozwolony ? "" : m ? "http://127.0.0.1:" + m[1] + "/licz" : telefon && loc.port !== "8766" ? ADRES : "";
    const P = create({
      adres, gra: "ahoy", wersja, os: telefon ? cap.getPlatform() : "web",
      storage: {
        get(k) { try { return JSON.parse(root.localStorage.getItem(k)); } catch (e) { return null; } },
        set(k, v) { try { root.localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* tryb bez zapisu */ } },
      },
      /* text/plain: bez dodatkowego zapytania CORS; bez ciasteczek i adresu strony */
      wyslij: (a, tekst) => root.fetch(a, { method: "POST", body: tekst, headers: { "Content-Type": "text/plain" }, credentials: "omit", referrerPolicy: "no-referrer", keepalive: true, cache: "no-store" }).then((r) => r.status),
    });
    if (P.wlaczony && root.document) {
      root.document.addEventListener("visibilitychange", () => { if (root.document.hidden) P.wyslij(); else P.obecnosc(); });
      root.addEventListener("online", () => P.wyslij());
      setTimeout(() => { P.obecnosc(); P.wyslij(); }, 4000);
    }
    return P;
  }

  root.Pomiar = { KEY, ADRES, create, wGrze, dzien, doKopii };
  if (typeof module !== "undefined") module.exports = root.Pomiar;
})(typeof window !== "undefined" ? window : globalThis);
