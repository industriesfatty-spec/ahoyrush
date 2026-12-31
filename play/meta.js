/* Meta Przystani: monety, doświadczenie i ranga kapitana, dopalacze, codzienne zadania, kalendarz logowania, sklep, zapis.
   Bez grafiki – testowalne w Node (test_meta.js). Gra zgłasza zdarzenia (track/winLevel/...), a meta zwraca, co z nich wyszło
   (nagrody, awanse, wykonane zadania), żeby ekran mógł to pokazać.

   Ekonomia (stan na alfę, do strojenia na danych):
   - wygrana: 20 monet + 2 za każde 5 poziomów (do +30), trudny poziom ×2; za reklamę jeszcze ×2,
   - zadanie dnia: 40–90 monet, komplet trzech: skrzynka 120 monet + holownik,
   - kalendarz 7 dni: 50, 75, holownik, 100, cuma, 150, 250 + 2 holowniki (potem od nowa),
   - awans rangi: 30 + 5 × ranga, co 3. ranga dopalacz,
   - sklep: holownik 120, cuma 180, darmowe 40 monet za reklamę do 5 razy dziennie,
   - ratunek po przegranej: cuma za reklamę albo za 180 monet (albo z zapasu),
   - passa (wygrane pod rząd bez porażki): 2 = +20% monet, 3–4 = +50%, od 5 = +100%; porażka zeruje (strach przed
     utratą passy to dobry powód, żeby ratować poziom),
   - odznaki: 12 rodzajów po 5 stopni (brąz, srebro, złoto, platyna, diament), za stopnie 50 / 150 / 400 / 600 / 1000 monet.
     Pierwsze trzy progi starych odznak bez zmian (zapisy graczy zostają ważne), platyna i diament to cele na 300 poziomów. */
(function (root) {
  "use strict";
  const VERSION = 1;
  const KEY = "przystan_meta";
  /* języki: nazwy i opisy przechodzą przez słownik (i18n.js) w chwili wczytania; zmiana języka przeładowuje grę */
  const I18N = root.I18N || (typeof require !== "undefined" ? require("./i18n.js") : null);
  const T = I18N ? I18N.t : (x) => x, F = I18N.f;

  const RANKS = ["Majtek", "Marynarz", "Starszy marynarz", "Bosman", "Sternik", "Nawigator", "Oficer", "Porucznik",
                 "Kapitan", "Komandor", "Kontradmirał", "Admirał"].map(T);
  const ROMAN = ["", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];
  function rankName(r) {
    if (r <= RANKS.length) return RANKS[r - 1];
    const extra = r - RANKS.length + 1;
    return F.adm(ROMAN[extra - 1] || extra);
  }
  const xpNeeded = (r) => 100 + 50 * (r - 1);
  /* MONETY (21.12, Rafał: „żeby nie nabijały się tak hurtowo”; na stałe od 1.1.0): nagrody i ceny dopalaczy to ¼ dawnych, zaokrąglone do 5.
     Tabele niżej mają już nowe liczby; kc przelicza tylko wzory (awans, zadania dnia). Stan konta starych graczy zostaje bez zmian. */
  const COIN_K = 0.25;
  const kc = (v) => Math.max(5, Math.round((v * COIN_K) / 5) * 5);
  function rankReward(r) {
    const item = r % 3 === 0 ? (r % 6 === 0 ? "berth" : "tow") : null;
    return { coins: kc(30 + 5 * r), item, n: item ? 1 : 0 };
  }

  const ITEMS = {
    tow: { name: T("Holownik"), price: 30, unlock: 3, gift: 5, about: T("Bierze dowolną łódź, nawet zastawioną, na złotą cumę.") },
    berth: { name: T("Cuma"), price: 45, unlock: 5, gift: 5, about: T("Otwiera dodatkową cumę do końca poziomu.") },
    /* 22.12 (zgoda Rafała): żarówka prowadzi przez 3 ruchy, najwyżej 2 razy na poziom, nie w wyzwaniu dnia */
    hint: { name: T("Podpowiedź"), price: 25, pearls: 2, unlock: 11, gift: 3, moves: 3, perLevel: 2, about: T("Pokazuje 3 kolejne łodzie, które prowadzą do wygranej.") },
  };
  const DAILY = [
    { coins: 15 }, { coins: 20 }, { item: "tow", n: 1 }, { coins: 25 }, { item: "berth", n: 1 }, { coins: 40 },
    { coins: 65, item: "tow", n: 2 },
  ];
  const FREE_COINS = { amount: 10, perDay: 5 };
  /* passa: próg wygranych pod rząd i premia do monet za wygraną */
  const PASSA = [{ at: 2, bonus: 0.1 }, { at: 3, bonus: 0.2 }, { at: 5, bonus: 0.3 }];
  const passaBonus = (n) => PASSA.reduce((b, p) => (n >= p.at ? p.bonus : b), 0);
  /* odznaki: skąd liczba, progi brąz / srebro / złoto / platyna / diament */
  const BADGES = [
    { id: "levels", name: T("Kapitan floty"), about: T("Zaliczone poziomy"), of: (s) => s.maxLevel - 1 + (s.loopMax || 1) - 1, at: [10, 30, 100, 200, 300] },
    { id: "boats", name: T("Pełne łodzie"), about: T("Wypełnione łodzie"), of: (s) => s.stats.boats, at: [50, 250, 1000, 2500, 5000] },
    { id: "sailors", name: T("Tłum na pokładzie"), about: T("Marynarze w rejsie"), of: (s) => s.stats.sailors, at: [2500, 12500, 50000, 125000, 250000] },
    { id: "passa", name: T("Passa"), about: T("Wygrane z rzędu"), of: (s) => s.stats.bestPassa, at: [3, 7, 15, 25, 40] },
    { id: "hard", name: T("Twardy rejs"), about: T("Trudne poziomy"), of: (s) => s.stats.hardWins, at: [1, 5, 20, 50, 100] },
    { id: "login", name: T("Wierny port"), about: T("Dni z rzędu"), of: (s) => s.stats.bestLogin, at: [3, 7, 30, 60, 100] },
    { id: "storm", name: T("Łowca medali"), about: T("Wygrane poziomy dnia"), of: (s) => s.stats.challengeWins, at: [1, 5, 20, 50, 100] },
    { id: "clean", name: T("Czysta robota"), about: T("Wygrane bez dopalaczy"), of: (s) => s.stats.cleanWins, at: [5, 25, 100, 200, 300] },
    { id: "combo", name: T("Mistrz kombo"), about: T("Potrójne kombo"), of: (s) => s.stats.combos, at: [5, 25, 100, 250, 500] },
    { id: "coins", name: T("Skarbnik"), about: T("Zarobione monety"), of: (s) => s.stats.coinsEarned, at: [600, 3000, 12500, 30000, 60000] },
    { id: "spins", name: T("Koło fortuny"), about: T("Zakręcenia kołem"), of: (s) => s.stats.spins, at: [3, 10, 30, 75, 150] },
    { id: "quests", name: T("Pracuś"), about: T("Wykonane zadania"), of: (s) => s.stats.quests, at: [5, 25, 100, 250, 500] },
    /* 21.12: druga paczka (więcej trofeów na półki w kajucie); dopisywać tylko na końcu */
    { id: "stars", name: T("Gwiazdor"), about: T("Zebrane gwiazdki"), of: (s) => Object.keys(s.stars).reduce((a, k) => a + s.stars[k], 0), at: [30, 100, 300, 600, 900] },
    { id: "played", name: T("Wilk morski"), about: T("Rozegrane rejsy"), of: (s) => s.stats.played, at: [20, 100, 400, 1000, 2000] },
    { id: "chests", name: T("Łowca skarbów"), about: T("Otwarte skrzynie"), of: (s) => s.stats.chests, at: [1, 5, 20, 50, 100] },
    { id: "collector", name: T("Kolekcjoner"), about: T("Kupione rzeczy"), of: (s) => boughtCount(s), at: [1, 3, 7, 12, 20] },
    { id: "fetch", name: T("Aport!"), about: T("Przyniesione piłki"), of: (s) => s.stats.fetches, at: [3, 15, 50, 150, 300] },
  ];
  const SHELF_MAX = 10;                                  // miejsca na półkach w kajucie (po 5: przy 6 medale stykały się obrysami)
  /* okazje dnia w sklepiku kajuty (21.12): 3 rzeczy z szafy taniej, zawsze zwierzak, jeśli jakiegoś brak */
  /* PERŁY (prototyp ?perly, 21.12): druga waluta kupowana za złotówki (kilka z finałów portów), skrót do skórek.
     Bez wymiany na monety. Po premierze (Rafał 22.12: „najpierw premiera, potem paid”). Przy perłowych rzeczach pokazujemy też kwotę w zł. */
  /* Cennik (21.12, Rafał: „zwierzak za dychę”, ubranka trochę droższe, za monety ma nie być za łatwo):
     [monety, perły]; perły ≈ 5 gr, więc zwierzak 200 pereł ≈ 10 zł = jedna muszla. Ceny w monetach są już w LOOK; tu bierzemy tylko drugą liczbę. */
  const PEARL_PRICES = {
    zwierzak: { mewa: [4000, 140], krab: [4500, 160], kot: [5500, 180], papuga: [5500, 180], pingwin: [7000, 200], osmiornica: [7000, 200] },
    stroj: { paski: [2000, 100], sweter: [2500, 110], kamizelka: [2500, 110], hawajska: [3000, 120], sztormiak: [3500, 130], ogrodniczki: [3500, 130], pirat: [4500, 150] },
    czapka: { pompon: [1200, 60], zydwestka: [1200, 60], bandana: [1200, 60], slomkowy: [1600, 80], piracki: [3000, 100], korona: [9000, 240] },
    oczy: { radosne: [600, 40], spiace: [600, 40], zdziwione: [900, 50] },
    policzki: { duze: [600, 40], piegi: [900, 50] },
  };
  /* monety za wygraną: za każdą nową gwiazdkę 5–8, za trzecią 10, powtórka 2 */
  const WIN_COINS = { starMin: 5, starMax: 8, star3: 10, replay: 2 };
  const PEARL = {
    start: 40,
    packs: [
      { id: "garsc", n: 100, bonus: 0, pln: 4.99, ico: "perly_garsc" },
      { id: "muszla", n: 220, bonus: 10, pln: 9.99, ico: "perly_muszla" },
      { id: "skrzynia", n: 600, bonus: 20, pln: 24.99, ico: "perly_skrzynia", best: true },
    ],
    /* katalog „Perłowe”: najrzadsze rzeczy z szafy (za monety nadal są, perły to skrót) */
    picks: [["zwierzak", "osmiornica"], ["zwierzak", "pingwin"], ["zwierzak", "papuga"], ["czapka", "korona"], ["stroj", "pirat"], ["czapka", "piracki"],
            ["zwierzak", "kot"], ["stroj", "ogrodniczki"], ["stroj", "hawajska"]],
  };
  PEARL.zlPer = PEARL.packs[0].pln / PEARL.packs[0].n;   // złotówki za perłę z najmniejszego pakietu (uczciwie: najdroższa stawka)
  const DEALS = { n: 3, off: 0.3, cats: ["zwierzak", "czapka", "stroj", "oczy", "policzki"] };                                  // miejsca na półkach w kajucie
  /* rzeczy kupione za monety: szafa (bez darmowych, za rangę i z eventu) i plakietka */
  function boughtCount(s) {
    const paid = (list, cat, id) => { const it = (list[cat] || []).find((x) => x.id === id); return it && it.price > 0; };
    const n = (own, list) => own.filter((k) => { const [cat, id] = String(k).split(":"); return paid(list, cat, id); }).length;
    return n(s.look.own || [], LOOK) + n(s.plate.own || [], PLATE);
  }
  const BADGE_COINS = [15, 40, 100, 150, 250];
  const AVATARS = ["niebieski", "czerwony", "zielony", "zolty", "fioletowy", "rozowy", "pomaranczowy"];
  /* garderoba marynarza (od 18.12): kolor to s.avatar, reszta to warstwy z renderu z przodu (assets/szafa).
     Za darmo: podstawy. Płatne monetami (pierwszy sensowny wydatek monet poza dopalaczami), czapka kapitańska za rangę,
     czapka Mikołaja zostaje na zawsze u każdego, kto grał w czasie świątecznego eventu. */
  const LOOK = {
    oczy: [
      { id: "slodkie", name: T("Słodkie"), price: 0 }, { id: "kropki", name: T("Kropki"), price: 0 },
      { id: "radosne", name: T("Radosne"), price: 600 }, { id: "spiace", name: T("Śpiące"), price: 600 }, { id: "zdziwione", name: T("Zdziwione"), price: 900 },
    ],
    policzki: [
      { id: "rumience", name: T("Rumieńce"), price: 0 }, { id: "brak", name: T("Bez"), price: 0 },
      { id: "duze", name: T("Duże"), price: 600 }, { id: "piegi", name: T("Piegi"), price: 900 },
    ],
    czapka: [
      { id: "marynarska", name: T("Marynarska"), price: 0 }, { id: "brak", name: T("Bez czapki"), price: 0 },
      { id: "mikolaj", name: T("Mikołaja"), price: 0, event: true }, { id: "kapitanska", name: T("Kapitańska"), price: 0, rank: 5 },
      { id: "pompon", name: T("Z pomponem"), price: 1200 }, { id: "zydwestka", name: T("Rybacka"), price: 1200 },
      { id: "piracki", name: T("Piracki"), price: 3000 },
      /* 21.12: druga paczka */
      { id: "bandana", name: T("Bandana"), price: 1200 }, { id: "slomkowy", name: T("Słomkowy"), price: 1600 },
      { id: "korona", name: T("Korona"), price: 9000 },
    ],
    /* Etap 0 (20.12): skiny drogie w monetach (decyzja: na skiny trzeba się nagrać); mundur za rangę Kapitana */
    stroj: [
      { id: "brak", name: T("Zwykły"), price: 0 }, { id: "paski", name: T("W paski"), price: 2000 },
      { id: "kamizelka", name: T("Kamizelka"), price: 2500 }, { id: "sztormiak", name: T("Sztormiak"), price: 3500 },
      { id: "pirat", name: T("Piracki"), price: 4500 }, { id: "mundur", name: T("Mundur"), price: 0, rank: 9 },
      { id: "hawajska", name: T("Hawajska"), price: 3000 }, { id: "sweter", name: T("Sweter"), price: 2500 },
      { id: "ogrodniczki", name: T("Ogrodniczki"), price: 3500 },
    ],
    zwierzak: [
      { id: "brak", name: T("Bez zwierzaka"), price: 0 }, { id: "mewa", name: T("Mewa"), price: 4000 },
      { id: "krab", name: T("Krab"), price: 4500 }, { id: "papuga", name: T("Papuga"), price: 5500 },
      { id: "kot", name: T("Kot"), price: 5500 }, { id: "pingwin", name: T("Pingwin"), price: 7000 }, { id: "osmiornica", name: T("Ośmiornica"), price: 7000 },
    ],
  };
  /* plakietka (Etap 0, 21.12): nick z gotowych słów (slowa.js), tło i ramka za monety, tytuł tylko za osiągnięcie.
     Tytuł „rank” = nazwa obecnej rangi (zawsze dostępny); pozostałe to nazwy odznak, odblokowane od złotego stopnia. */
  const SLOWA = root.Slowa || (typeof require !== "undefined" ? require("./slowa.js") : null);
  const PLATE = {
    bg: [
      { id: "fale", name: T("Fale"), price: 0 }, { id: "chmury", name: T("Chmury"), price: 0 },
      { id: "paski", name: T("W paski"), price: 600 }, { id: "kotwice", name: T("Kotwice"), price: 900 },
      { id: "zachod", name: T("Zachód słońca"), price: 1200 }, { id: "noc", name: T("Gwiezdna noc"), price: 1500 },
    ],
    frame: [
      { id: "granat", name: T("Granatowa"), price: 0 }, { id: "niebo", name: T("Błękitna"), price: 0 },
      { id: "lina", name: T("Z liny"), price: 600 }, { id: "mieta", name: T("Miętowa"), price: 800 },
      { id: "roz", name: T("Różowa"), price: 800 }, { id: "zlota", name: T("Złota"), price: 2500 },
    ],
    titleTier: 3,
  };
  const CHEST = { coins: 30, item: "tow", n: 1 };
  /* gwiazdki za poziom (od 20.12): 1 za wygraną, 1 za wygraną w pierwszym podejściu, 1 za wygraną bez dopalaczy.
     Liczy się najlepszy wynik na poziomie; dobrane gwiazdki idą do sezonu. */
  const STARS = 3;
  /* skrzynia kapitana: co 5 wygranych (dowolne poziomy) */
  const CAPTAIN_CHEST = { every: 5, coins: 15, item: "tow", n: 1 };
  /* skrzynia portu: za pierwsze wygranie finału (co 20. poziom), od 20.12 */
  const PORT_CHEST = { coins: 50, item: "berth", n: 2, pearls: 5 };             // perły tylko w prototypie (?perly)
  /* wielka skrzynia (22.12, zgoda Rafała): w co piątym porcie do zwykłej nagrody dochodzi pewna, losowa rzecz z szafy, której gracz nie ma.
     W każdym porcie byłoby za często: 14 poziomów dziennie = cała szafa w miesiąc. Tej skrzyni nie sprzedajemy (ani za złotówki, ani za perły). */
  const PORT_LEN = 20, PORT_BIG = { every: 5 };
  /* sezon (od 20.12): nagrody za gwiazdki zdobyte w czasie sezonu, przyznawane od razu. Ranking sezonu przyjdzie później. */
  const SEASON = {
    id: "s1", name: T("Sezon 1: Zimowy rejs"), from: "2026-12-15", to: "2027-02-28",
    steps: [{ at: 15, coins: 40 }, { at: 35, item: "tow", n: 2 }, { at: 60, coins: 75 }, { at: 90, item: "berth", n: 2 }, { at: 130, coins: 150, item: "tow", n: 2 }],
  };
  /* POZIOM DNIA (29.12, zamiast bardzo trudnego wyzwania): jedna plansza na dzień, ta sama dla wszystkich, próby bez limitu.
     Medal: 1 brąz = wygrana, 2 srebro = bez pomocy, 3 złoto = bez pomocy i najwyżej na dwóch cumach naraz. Monety i exp raz na dzień,
     medal i czas można potem poprawiać. Za medale w miesiącu nagrody od razu po wygranej, za 20 odznaka miesiąca do nicku. */
  /* Funkcje odkrywane po kolei (18.12, wzór z BTF): co poziom jedna nowa rzecz, zamiast wszystkiego od startu.
     Zamknięte są widoczne w porcie z kłódką i numerem poziomu. Dopalacze mają własne progi w ITEMS (3 i 5). */
  /* demo na stronie studia (window.AHOY_DEMO): kilka poziomów, więc bez nagród dnia, zadań, koła, eventu i poziomu dnia */
  const FEAT = root.AHOY_DEMO ? { daily: 999, wheel: 999, quests: 999, event: 999, challenge: 999 } : { daily: 2, wheel: 3, quests: 4, event: 6, challenge: 7 };
  const DZIEN = { unlock: FEAT.challenge, coins: 15, xp: 80, cel: 20, kroki: [{ at: 5, coins: 25 }, { at: 10, item: "tow", n: 1 }, { at: 15, coins: 50, item: "berth", n: 1 }, { at: 20, odznaka: true }] };
  /* nagrody za miejsce w rankingu dnia (30.12, Rafał): podium dostaje perły, a dopóki perły są wyłączone, monety. Od 20 graczy, bo przy
     siedmiu dostawałby każdy. „Procent” to najlepsza część graczy poza dziesiątką. Korona przy nicku zwycięzcy przez dobę od odbioru */
  const NAGRODY_RANKINGU = { odGraczy: 20, perly: [3, 2, 1], podium: [100, 75, 50], dziesiatka: 30, procent: 10, zaProcent: 15, korona: 24 * 3600e3, dni: 14 };
  function nagrodaRankingu(miejsce, ile, perly) {
    const N = NAGRODY_RANKINGU;
    if (!(miejsce >= 1) || ile < N.odGraczy || miejsce > ile) return null;
    if (miejsce <= 3) return perly ? { coins: 0, pearls: N.perly[miejsce - 1], korona: miejsce === 1 } : { coins: N.podium[miejsce - 1], pearls: 0, korona: miejsce === 1 };
    const c = miejsce <= 10 ? N.dziesiatka : miejsce <= Math.ceil(ile * N.procent / 100) ? N.zaProcent : 0;
    return c ? { coins: c, pearls: 0, korona: false } : null;
  }
  /* koło nagród: 8 pól, waga = szansa; ×2 to podwójne monety na tyle wygranych.
     Skarb (21.12): losowa rzecz z szafy, której gracz nie ma, plus monety; gdy ma wszystko, same monety.
     Darmowy obrót co 12 godzin (2× dziennie, Rafał 21.12), jeden za reklamę na każde okno 12 godzin. */
  const WHEEL = [
    { coins: 15, w: 20 }, { item: "tow", n: 1, w: 15 }, { coins: 25, w: 18 }, { boost: 3, w: 12 },
    { coins: 40, w: 12 }, { item: "berth", n: 1, w: 13 }, { coins: 65, w: 6 }, { coins: 50, w: 4, jackpot: true, treasure: true },
  ];
  const WHEEL_RULES = { everyH: 12, pity: 15, treasureFull: 375 };   // pity: skarb najpóźniej przy tym obrocie od ostatniego

  /* event sezonowy (od 18.12): „Świąteczny rejs”. Prezenty za wygrane (trudny ×2, wyzwanie ×3), na drodze 5 nagród.
     Termin i progi w jednym miejscu; kolejne eventy to nowy id i nowe daty, postęp zaczyna się od zera. */
  const EVENT = {
    id: "swieta26", name: T("Świąteczny rejs"), from: "2026-12-15", to: "2027-01-06", unlock: FEAT.event,
    gifts: { win: 1, hard: 2, challenge: 3 },
    steps: [{ at: 4, coins: 25 }, { at: 10, item: "tow", n: 1 }, { at: 18, coins: 50 }, { at: 28, item: "berth", n: 2 }, { at: 40, coins: 125, item: "tow", n: 2, chest: true }],
  };

  /* polska odmiana: 1 łódź, 2–4 łodzie, 5+ łodzi (12–14 też „łodzi”) */
  /* zadania dnia: rodzaj, progi (łatwiej → trudniej, zależnie od rangi), nagroda, opis */
  const QUESTS = {
    win: { ns: [2, 3, 4], coins: (n) => kc(20 * n), text: F.qWin },
    boats: { ns: [12, 20, 30], coins: (n) => kc(2 * n + 10), text: F.qBoats },
    sailors: { ns: [900, 1500, 2400], coins: (n) => kc(n / 28), text: F.qSailors },
    combo: { ns: [2, 3, 5], coins: (n) => kc(20 * n + 10), text: F.qCombo },
    big: { ns: [3, 5, 8], coins: (n) => kc(10 * n + 10), text: F.qBig },
    clean: { ns: [1, 2, 3], coins: (n) => kc(35 * n), text: F.qClean },
    streak: { ns: [2, 3, 4], coins: (n) => kc(25 * n), text: F.qStreak },
    tow: { ns: [1, 2, 2], coins: () => kc(45), text: F.qTow, needs: "tow" },
  };

  /* ---------- data i losowanie ---------- */
  function dayKey(d) {
    const p = (x) => String(x).padStart(2, "0");
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
  }
  function daysBetween(a, b) {
    const pa = a.split("-").map(Number), pb = b.split("-").map(Number);
    return Math.round((Date.UTC(pb[0], pb[1] - 1, pb[2]) - Date.UTC(pa[0], pa[1] - 1, pa[2])) / 86400000);
  }
  function hash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), a | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ---------- stan ---------- */
  /* dwa tryby (od 19.12): Klasyczny (maxLevel) i Pętla (loopMax) mają wspólne monety, XP, dopalacze, zadania i passę,
     a osobny licznik poziomów. Odblokowania liczą się od dalszego z dwóch, odznaka „Kapitan floty” od sumy. */
  const top = (s) => Math.max(s.maxLevel, s.loopMax || 1);
  function fresh(nowDate) {
    return {
      v: VERSION, id: Math.floor(Math.random() * 1e9), created: dayKey(nowDate),
      coins: 0, xp: 0, rank: 1, maxLevel: 1, loopMax: 1,
      inv: { tow: 0, berth: 0, hint: 0 }, unlocked: { tow: false, berth: false, hint: false },
      day: null, login: { last: null, streak: 0, claimed: null, days: 0, byly: [] }, darmowe: {},
      streakWins: 0,
      stats: { wins: 0, losses: 0, boats: 0, sailors: 0, combos: 0, coinsEarned: 0, played: 0, bestPassa: 0, bestLogin: 0, hardWins: 0, cleanWins: 0, challengeWins: 0, spins: 0, quests: 0, chests: 0, fetches: 0 },
      /* poziom dnia: medale { "2026-12-29": { m: 1–3, t: najlepszy czas w s na ten medal } }, otwarte = dni odrobione za reklamę,
         kroki = ile nagród miesiąca wydanych, nosi = odznaka przy nicku („2026-12” albo null), rekord = najdłuższa seria */
      dzien: { medale: {}, otwarte: {}, kroki: {}, nosi: null, rekord: 0 }, czasy: {}, boost: 0,
      /* ranking dnia: kod = stały kod konta, czeka = zgłoszone dni bez wyniku, odbior = nagrody do odebrania, korona = do kiedy (ms) */
      konkurs: { kod: null, czeka: [], odbior: [], korona: 0 },
      event: { id: null, gifts: 0, claimed: 0 },
      stars: {}, chestWins: 0, season: { id: null, stars: 0, claimed: 0 },
      badges: {}, avatar: "niebieski", shelf: null, wheel: { at: 0, bonus: 0, ad: 0, adReady: false, since: 0 },
      look: { oczy: "slodkie", policzki: "rumience", czapka: "marynarska", stroj: "brak", zwierzak: "brak", own: [], picked: false, auto: false },
      plate: { adj: -1, noun: -1, bg: "fale", frame: "granat", title: "rank", own: [] },
      settings: { sound: true, music: true, soundVol: 1, musicVol: 1, vib: true, ranking: null },
      seen: {},
    };
  }
  /* wczytanie z przeniesieniem postępu ze starszej wersji gry (osobne klucze poziomu i dźwięku) i naprawą uszkodzonych danych */
  function migrate(raw, nowDate, legacy, loopLegacy) {
    const s = fresh(nowDate);
    if (raw && typeof raw === "object") {
      for (const k of ["id", "created", "coins", "xp", "rank", "maxLevel", "loopMax", "streakWins", "avatar", "boost", "chestWins", "shelf", "pearls"]) if (raw[k] !== undefined) s[k] = raw[k];
      for (const k of ["inv", "unlocked", "login", "darmowe", "stats", "settings", "seen", "badges", "dzien", "czasy", "konkurs", "event", "look", "plate", "stars", "season", "wheel"]) if (raw[k] && typeof raw[k] === "object") Object.assign(s[k], raw[k]);
      if (raw.day && typeof raw.day === "object" && Array.isArray(raw.day.quests) && raw.day.quests.every((q) => q && QUESTS[q.type] && [q.n, q.have, q.coins].every(Number.isFinite))) s.day = raw.day;   // uszkodzone zadania: losujemy od nowa
    } else if (legacy) {
      if (legacy.max) s.maxLevel = Math.max(1, legacy.max | 0);
      if (legacy.sound === false) s.settings.sound = false;
    }
    const num = (x, d) => (Number.isFinite(x) ? x : d);
    /* górne granice: absurdalna liczba w uszkodzonym zapisie zawieszała naliczanie rang */
    s.coins = Math.max(0, Math.min(1e9, Math.floor(num(s.coins, 0))));
    s.xp = Math.max(0, Math.min(1e6, Math.floor(num(s.xp, 0))));
    s.rank = Math.max(1, Math.min(1e4, Math.floor(num(s.rank, 1))));
    s.maxLevel = Math.max(1, Math.min(1e6, Math.floor(num(s.maxLevel, 1))));
    s.loopMax = Math.max(1, Math.floor(num(s.loopMax, 1)));
    /* poziom z dawnego osobnego zapisu Pętli (do 19.12 tryb koła miał własne monety i postęp) */
    if (loopLegacy > s.loopMax) s.loopMax = Math.floor(loopLegacy);
    s.streakWins = Math.max(0, Math.floor(num(s.streakWins, 0)));
    s.boost = Math.max(0, Math.min(20, Math.floor(num(s.boost, 0))));
    /* poziom dnia i czasy: zostają tylko poprawne wpisy */
    const DZ = s.dzien, ob = (x) => (x && typeof x === "object" && !Array.isArray(x) ? x : {});
    DZ.medale = ob(DZ.medale); DZ.otwarte = ob(DZ.otwarte); DZ.kroki = ob(DZ.kroki);
    for (const k of Object.keys(DZ.medale)) {
      const m = DZ.medale[k];
      if (!/^\d{4}-\d\d-\d\d$/.test(k) || !m || !(m.m >= 1 && m.m <= 3)) delete DZ.medale[k];
      else DZ.medale[k] = { m: Math.floor(m.m), t: m.t > 0 && Number.isFinite(m.t) ? m.t : 0 };
    }
    for (const k of Object.keys(DZ.otwarte)) if (k.slice(0, 7) !== dayKey(nowDate).slice(0, 7)) delete DZ.otwarte[k];
    for (const k of Object.keys(DZ.kroki)) DZ.kroki[k] = Math.max(0, Math.min(DZIEN.kroki.length, Math.floor(num(DZ.kroki[k], 0))));
    if (typeof DZ.nosi !== "string" || DZ.kroki[DZ.nosi] !== DZIEN.kroki.length) DZ.nosi = null;
    DZ.rekord = Math.max(0, Math.floor(num(DZ.rekord, 0)));
    s.czasy = ob(s.czasy);
    for (const k of Object.keys(s.czasy)) if (!(s.czasy[k] > 0 && Number.isFinite(s.czasy[k]))) delete s.czasy[k];
    const KN = s.konkurs, dzienOk = (k) => typeof k === "string" && /^\d{4}-\d\d-\d\d$/.test(k);
    if (typeof KN.kod !== "string" || !/^[2-9A-Z]{5,7}$/.test(KN.kod)) KN.kod = null;
    KN.czeka = Array.isArray(KN.czeka) ? [...new Set(KN.czeka.filter(dzienOk))].slice(-NAGRODY_RANKINGU.dni) : [];
    KN.odbior = Array.isArray(KN.odbior) ? KN.odbior.filter((o) => o && dzienOk(o.key) && o.miejsce >= 1 && o.ile >= o.miejsce).slice(-NAGRODY_RANKINGU.dni) : [];
    KN.korona = Math.max(0, num(KN.korona, 0));
    const E = s.event;
    E.gifts = Math.max(0, Math.floor(num(E.gifts, 0))); E.claimed = Math.max(0, Math.min(EVENT.steps.length, Math.floor(num(E.claimed, 0))));
    if (typeof E.id !== "string") E.id = null;
    for (const k of Object.keys(s.stars)) { const v = Math.floor(num(s.stars[k], 0)); if (v >= 1 && v <= STARS) s.stars[k] = v; else delete s.stars[k]; }
    s.chestWins = Math.max(0, Math.min(CAPTAIN_CHEST.every - 1, Math.floor(num(s.chestWins, 0))));
    { const Wh = s.wheel; for (const k of ["at", "bonus", "ad", "since"]) Wh[k] = Math.max(0, Math.floor(num(Wh[k], 0))); Wh.adReady = Wh.adReady === true;
      if (raw && raw.challenge && raw.challenge.won && !raw.wheel && (raw.challenge.spins | 0) === 0) Wh.bonus = 1; }   // wygrane wyzwanie sprzed 21.12: obrót czeka dalej
    s.shelf = Array.isArray(s.shelf) ? [...new Set(s.shelf.filter((id) => BADGES.some((b) => b.id === id)))].slice(0, SHELF_MAX) : null;
    const SS = s.season;
    SS.stars = Math.max(0, Math.floor(num(SS.stars, 0))); SS.claimed = Math.max(0, Math.min(SEASON.steps.length, Math.floor(num(SS.claimed, 0))));
    if (typeof SS.id !== "string") SS.id = null;
    for (const k of Object.keys(s.stats)) s.stats[k] = Math.max(0, Math.floor(num(s.stats[k], 0)));
    s.stats.bestPassa = Math.max(s.stats.bestPassa, s.streakWins);
    s.stats.bestLogin = Math.max(s.stats.bestLogin, s.login && s.login.streak ? s.login.streak | 0 : 0);
    s.login.byly = Array.isArray(s.login.byly) ? s.login.byly.filter(dzienOk).slice(-60) : [];
    for (const k of Object.keys(s.darmowe)) if (!dzienOk(k) || !(s.darmowe[k] > 0)) delete s.darmowe[k];
    s.login.days = Math.max(0, Math.floor(num(s.login.days, 0)));
    if (!s.login.days && s.login.streak > 0) s.login.days = s.login.streak | 0;      // zapis sprzed 18.12
    if (!AVATARS.includes(s.avatar)) s.avatar = "niebieski";
    const LK = s.look;
    LK.own = Array.isArray(LK.own) ? LK.own.filter((k) => typeof k === "string") : [];
    LK.picked = LK.picked === true;
    /* auto = czapkę Mikołaja założyła gra, nie gracz; zapisy sprzed 25.12 tego nie mają, wtedy decyduje picked */
    LK.auto = LK.czapka === "mikolaj" && (raw && raw.look && typeof raw.look.auto === "boolean" ? raw.look.auto : !LK.picked);
    for (const cat of Object.keys(LOOK)) if (!LOOK[cat].some((it) => it.id === LK[cat])) LK[cat] = LOOK[cat][0].id;
    /* plakietka: nowy gracz (i zapis sprzed 21.12) dostaje losowy nick, który może zmienić */
    const PL_ = s.plate && typeof s.plate === "object" ? s.plate : (s.plate = fresh(nowDate).plate);
    PL_.own = Array.isArray(PL_.own) ? PL_.own.filter((k) => typeof k === "string") : [];
    const nA = SLOWA ? SLOWA.nAdj : 1, nN = SLOWA ? SLOWA.nNoun : 1;
    if (!(Number.isInteger(PL_.adj) && PL_.adj >= 0 && PL_.adj < nA)) PL_.adj = Math.floor(Math.random() * nA);
    if (!(Number.isInteger(PL_.noun) && PL_.noun >= 0 && PL_.noun < nN)) PL_.noun = Math.floor(Math.random() * nN);
    for (const cat of ["bg", "frame"]) if (!PLATE[cat].some((it) => it.id === PL_[cat])) PL_[cat] = PLATE[cat][0].id;
    if (PL_.title !== "rank" && !BADGES.some((b) => b.id === PL_.title)) PL_.title = "rank";
    for (const k of Object.keys(ITEMS)) {
      s.inv[k] = Math.max(0, Math.floor(num(s.inv[k], 0)));
      /* gracze, którzy byli już dalej niż próg odblokowania, dostają dopalacz od razu */
      if (k !== "hint" && top(s) > ITEMS[k].unlock && !s.unlocked[k])   // podpowiedź: także stary gracz widzi okienko „nowy dopalacz”
        { s.unlocked[k] = true; s.inv[k] += ITEMS[k].gift; s.seen["unlock_" + k] = true; }
    }
    /* zapis sprzed odkrywania funkcji: to, co gracz już miał, nie wyskakuje jako „nowość” */
    if (!s.seen.feat_v1) {
      for (const id of Object.keys(FEAT)) if (top(s) > FEAT[id]) s.seen["feat_" + id] = true;
      s.seen.feat_v1 = true;
    }
    s.v = VERSION;
    return s;
  }

  /* ---------- obiekt meta ---------- */
  function create(opts) {
    const storage = opts.storage;                       // { get(key), set(key, value) }
    const clock = opts.now || (() => new Date());
    const legacy = opts.legacy || null;
    let raw = null;
    try { raw = storage.get(KEY); } catch (e) { raw = null; }      // przeglądarka bez dostępu do zapisu
    const loop = opts.mode === "loop", key = loop ? "loopMax" : "maxLevel";
    let s = migrate(raw, clock(), legacy, opts.loopLegacy || 0);
    const proto = !!opts.pearls;                        // perły: dopiero po premierze (zakupy za złotówki), na razie tylko strona ?perly
    if (opts.pearls && !Number.isFinite(s.pearls)) s.pearls = PEARL.start;   // prototyp pereł: na start kilka „z finałów”
    const pearlOf = (cat, id) => (PEARL_PRICES[cat] && PEARL_PRICES[cat][id] ? PEARL_PRICES[cat][id][1] : 0);
    const save = () => { try { storage.set(KEY, s); } catch (e) { /* gra działa dalej bez zapisu */ } };

    function give(r) {
      const out = { coins: 0, item: null, n: 0 };
      if (r.coins) { s.coins += r.coins; s.stats.coinsEarned += r.coins; out.coins = r.coins; }
      if (r.item) { s.inv[r.item] = (s.inv[r.item] || 0) + (r.n || 1); out.item = r.item; out.n = r.n || 1; }
      return out;
    }
    function addXp(x) {
      s.xp += x;
      const ups = [];
      while (s.xp >= xpNeeded(s.rank)) {
        s.xp -= xpNeeded(s.rank);
        s.rank++;
        const r = rankReward(s.rank);
        give(r);
        ups.push({ rank: s.rank, name: rankName(s.rank), reward: r });
      }
      return ups;
    }

    /* nowy dzień: losujemy 3 różne zadania (dla każdego gracza inne), progi rosną z rangą */
    function rollQuests(key) {
      const r = rng(hash(key + ":" + s.id));
      const tier = s.rank >= 7 ? 2 : s.rank >= 3 ? 1 : 0;
      const pool = Object.keys(QUESTS).filter((k) => !QUESTS[k].needs || s.unlocked[QUESTS[k].needs]);
      const picked = [];
      while (picked.length < 3 && pool.length) picked.push(pool.splice(Math.floor(r() * pool.length), 1)[0]);
      return picked.map((type) => {
        const q = QUESTS[type], n = q.ns[Math.min(q.ns.length - 1, tier + (r() < 0.25 ? 1 : 0))];
        return { type, n, have: 0, coins: q.coins(n), done: false, claimed: false };
      });
    }
    /* ukończone, a nieodebrane nagrody nie przepadają: wypłacamy je przy zmianie dnia i po końcu eventu */
    let late = null;
    function payLate(r) {
      const g = give(r);
      late = late || { coins: 0, items: [] };
      late.coins += g.coins;
      if (g.item) late.items.push({ item: g.item, n: g.n });
    }
    function today() {
      const key = dayKey(clock());
      if (!s.day || s.day.key !== key) {
        for (const q of (s.day && s.day.quests) || []) if (q.done && !q.claimed) { q.claimed = true; s.stats.quests++; payLate({ coins: q.coins }); addXp(25); }
        /* darmowe monety z tego dnia pamiętamy, żeby przestawianie zegara nie zerowało limitu */
        if (s.day && s.day.freeCoins > 0) { s.darmowe[s.day.key] = s.day.freeCoins; for (const k of Object.keys(s.darmowe).sort().slice(0, -60)) delete s.darmowe[k]; }
        s.day = { key, quests: rollQuests(key), chest: false, freeCoins: s.darmowe[key] || 0 };
        save();
      }
      return s.day;
    }
    const questText = (q) => QUESTS[q.type].text(q.n);

    /* event: aktywny między datami (włącznie), od poziomu EVENT.unlock; nowy id zeruje postęp */
    function eventState() {
      const key = dayKey(clock());
      if (s.event.id !== EVENT.id) s.event = { id: EVENT.id, gifts: 0, claimed: 0 };
      const active = daysBetween(EVENT.from, key) >= 0 && daysBetween(key, EVENT.to) >= 0;
      if (daysBetween(EVENT.to, key) > 0) {
        const n0 = s.event.claimed;
        while (s.event.claimed < EVENT.steps.length && s.event.gifts >= EVENT.steps[s.event.claimed].at) { const st = EVENT.steps[s.event.claimed++]; payLate({ coins: st.coins || 0, item: st.item, n: st.n || 0 }); }
        if (s.event.claimed !== n0) save();
      }
      return { key, active, unlocked: top(s) >= EVENT.unlock };
    }
    /* garderoba: co gracz ma; czapka Mikołaja przypisuje się na zawsze w czasie eventu */
    function lookOwned(cat, it) {
      if (s.look.own.includes(cat + ":" + it.id)) return true;
      if (it.rank) return s.rank >= it.rank;
      if (it.event) return false;
      return !it.price;
    }
    /* skarb: losowa rzecz z szafy, której gracz jeszcze nie ma (koło, wielka skrzynia portu); null = ma już wszystko.
       Wynik zależy od gracza i ziarna, więc odświeżenie strony go nie zmieni. */
    function treasure(seed) {
      const pool = [];
      for (const cat of ["zwierzak", "czapka", "stroj"]) for (const it of LOOK[cat]) if (it.price > 0 && !it.rank && !it.event && !lookOwned(cat, it)) pool.push({ cat, id: it.id, name: it.name });
      if (!pool.length) return null;
      const look = pool[Math.floor(rng(hash(s.id + seed))() * pool.length)];
      s.look.own.push(look.cat + ":" + look.id);
      return look;
    }
    function lookSeason() {
      const e = eventState();
      if (e.active && !s.look.own.includes("czapka:mikolaj")) {
        s.look.own.push("czapka:mikolaj");
        if (!s.look.picked) { s.look.czapka = "mikolaj"; s.look.auto = true; }   // kto jeszcze nic nie wybierał, dostaje świąteczny wygląd
        save();
      }
      /* 7 stycznia (Rafał, 25.12): czapka, którą założyła gra, wraca do szafy; wybrana przez gracza zostaje */
      if (s.look.auto && daysBetween(EVENT.to, e.key) > 0) {
        if (s.look.czapka === "mikolaj") s.look.czapka = "marynarska";
        s.look.auto = false; save();
      }
    }
    /* sezon: aktywny między datami (włącznie); nowy id zeruje postęp */
    function seasonState() {
      const key = dayKey(clock());
      if (s.season.id !== SEASON.id) s.season = { id: SEASON.id, stars: 0, claimed: 0 };
      const active = daysBetween(SEASON.from, key) >= 0 && daysBetween(key, SEASON.to) >= 0;
      return { key, active, daysLeft: Math.max(0, daysBetween(key, SEASON.to) + 1) };
    }
    function seasonStars(n) {
      const st = seasonState(), out = [];
      if (!st.active || n <= 0) return out;
      s.season.stars += n;
      while (s.season.claimed < SEASON.steps.length && s.season.stars >= SEASON.steps[s.season.claimed].at) {
        out.push(give(SEASON.steps[s.season.claimed]));
        s.season.claimed++;
      }
      return out;
    }
    function eventGift(kind) {
      const e = eventState();
      if (!e.active || !e.unlocked) return 0;
      const n = EVENT.gifts[kind] || 0;
      s.event.gifts += n;
      return n;
    }

    /* postęp zadań; zwraca te, które właśnie się wykonały (do powiadomienia) */
    function bump(type, by) {
      const done = [];
      for (const q of today().quests) {
        if (q.type !== type || q.done) continue;
        q.have = Math.min(q.n, q.have + by);
        if (q.have >= q.n) { q.done = true; done.push({ text: questText(q), coins: q.coins }); }
      }
      return done;
    }
    function resetType(type) { for (const q of today().quests) if (q.type === type && !q.done) q.have = 0; }

    const api = {
      VERSION, SHELF_MAX, DEALS, ITEMS, FEAT, STARS, CAPTAIN_CHEST, PORT_CHEST, SEASON, DAILY, FREE_COINS, CHEST, PASSA, BADGES, AVATARS, DZIEN, NAGRODY_RANKINGU, dayKey, WHEEL, WHEEL_RULES, EVENT, rankName, xpNeeded, pl: I18N.pl,
      get state() { return s; },
      get coins() { return s.coins; },
      /* następny poziom do zagrania w bieżącym trybie i suma przejść w obu trybach */
      get level() { return s[key]; },
      get passed() { return s.maxLevel - 1 + s.loopMax - 1; },

      /* --- poziomy --- */
      startLevel() { s.stats.played++; save(); },
      /* wygrana: nagrody, awans, zadania; usedBoost – czy w tym poziomie był dopalacz */
      winLevel(n, o) {
        o = o || {};
        const mult = o.finale ? 3 : o.hard ? 2 : 1;
        /* monety (21.12, Rafał): monety za NOWE gwiazdki, każda losowo 5–8, trzecia zawsze 10 (było 15–20, za szybko); powtórka bez nowych gwiazdek: 2 */
        const got = Math.max(1, Math.min(STARS, o.stars || 1)), was0 = s.stars[(loop ? "p" : "k") + n] || 0;
        let c = 0;
        for (let k = was0 + 1; k <= got; k++) c += k === 3 ? WIN_COINS.star3 : WIN_COINS.starMin + Math.floor(rng(hash(s.id + ":gw:" + n + ":" + k))() * (WIN_COINS.starMax - WIN_COINS.starMin + 1));
        const coins = (c || WIN_COINS.replay) * mult;
        const xp = 30 + Math.min(40, n) + (o.finale ? 60 : o.hard ? 20 : 0);
        s.stats.wins++;
        s.streakWins++;
        s.stats.bestPassa = Math.max(s.stats.bestPassa, s.streakWins);
        if (o.hard) s.stats.hardWins++;
        if (!o.usedBoost) s.stats.cleanWins++;
        const passa = s.streakWins, bonus = Math.round(coins * passaBonus(passa));
        /* podwójne monety z koła albo wyzwania: dokładamy drugie tyle podstawy, póki starcza wygranych */
        const boostCoins = s.boost > 0 ? coins : 0;
        const gifts = eventGift(o.hard ? "hard" : "win");
        /* gwiazdki: najlepszy wynik na poziomie w tym trybie; nowe gwiazdki liczą się do sezonu */
        const stars = Math.max(1, Math.min(STARS, o.stars || 1)), sk = (loop ? "p" : "k") + n, had = s.stars[sk] || 0;
        if (stars > had) s.stars[sk] = stars;
        const season = seasonStars(Math.max(0, stars - had));
        /* skrzynia kapitana */
        s.chestWins++;
        let chest = null;
        if (s.chestWins >= CAPTAIN_CHEST.every) {
          s.chestWins = 0; s.stats.chests++;
          chest = give({ coins: CAPTAIN_CHEST.coins, item: s.unlocked[CAPTAIN_CHEST.item] ? CAPTAIN_CHEST.item : null, n: CAPTAIN_CHEST.n });
          if (!chest.item) { const extra = give({ coins: CAPTAIN_CHEST.coins }); chest.coins += extra.coins; }
        }
        if (boostCoins) s.boost--;
        give({ coins: coins + bonus + boostCoins });
        const quests = [].concat(bump("win", 1), o.usedBoost ? [] : bump("clean", 1), bump("streak", 1));
        const ups = addXp(xp);
        const was = s[key];
        /* port zdobyty: skrzynia tylko za pierwsze przejście finału */
        let port = null;
        if (o.finale && n + 1 > was) {
          const big = api.portBig(Math.round(n / PORT_LEN) - 1), look = big ? treasure(":port:" + n) : null, full = big && !look;
          port = Object.assign(give({ coins: PORT_CHEST.coins + (full ? WHEEL_RULES.treasureFull : 0), item: PORT_CHEST.item, n: PORT_CHEST.n }), { big, look, full, pearls: proto ? PORT_CHEST.pearls : 0 });
          if (port.pearls) s.pearls = api.pearls() + port.pearls;
        }
        if (o.finale) s.stats.finales = (s.stats.finales || 0) + 1;
        s[key] = Math.max(s[key], n + 1);
        save();
        return { coins, bonus, boostCoins, boostLeft: s.boost, passa, xp, ups, quests, gifts, newMax: s[key] > was,
          stars, newStars: Math.max(0, stars - had), chest, chestWins: s.chestWins, season, port };
      },
      loseLevel() { const lost = s.streakWins; s.stats.losses++; s.streakWins = 0; resetType("streak"); save(); return lost; },
      passaBonus,
      get passa() { return s.streakWins; },
      /* gwiazdki i sezon (profil) */
      get starTotal() { return Object.keys(s.stars).reduce((a, k) => a + s.stars[k], 0); },
      season() {
        const st = seasonState(), i = s.season.claimed, next = SEASON.steps[i] || null, prev = i ? SEASON.steps[i - 1].at : 0;
        return { name: SEASON.name, active: st.active, daysLeft: st.daysLeft, stars: s.season.stars, claimed: i, steps: SEASON.steps, next,
          frac: next ? Math.max(0, Math.min(1, (s.season.stars - prev) / (next.at - prev))) : 1 };
      },
      /* zdarzenia w trakcie gry; zwracają wykonane zadania */
      boatFilled(kind) {
        s.stats.boats++;
        const out = bump("boats", 1).concat(kind === "prom" || kind === "liniowiec" ? bump("big", 1) : []);
        save();
        return out;
      },
      sailors(n) { s.stats.sailors += n; const out = bump("sailors", n); if (out.length) save(); return out; },
      combo(c) { if (c !== 3) return []; s.stats.combos++; const out = bump("combo", 1); save(); return out; },

      /* --- dopalacze --- */
      has(id) { return s.unlocked[id] && s.inv[id] > 0; },
      isUnlocked(id) { return !!s.unlocked[id]; },
      /* przy wejściu na poziom: czy coś się właśnie odblokowało (raz, z prezentem) */
      checkUnlock(n) {
        for (const id of Object.keys(ITEMS)) {
          if (!s.unlocked[id] && n >= ITEMS[id].unlock) {
            s.unlocked[id] = true;
            s.inv[id] += ITEMS[id].gift;
            save();
            return { id, gift: ITEMS[id].gift };
          }
        }
        return null;
      },
      use(id) {
        if (!api.has(id)) return { ok: false, quests: [] };
        s.inv[id]--;
        const quests = id === "tow" ? bump("tow", 1) : [];
        save();
        return { ok: true, quests };
      },
      buy(id) {
        const it = ITEMS[id];
        if (!it || s.coins < it.price) return false;
        s.coins -= it.price;
        s.inv[id]++;
        if (!s.unlocked[id]) s.unlocked[id] = true;
        save();
        return true;
      },
      buyPearls(id) {
        const pp = ITEMS[id] && ITEMS[id].pearls;
        if (!proto || !pp || api.pearls() < pp) return false;
        s.pearls = api.pearls() - pp;
        s.inv[id]++;
        s.unlocked[id] = true;
        save();
        return true;
      },
      /* ratunek po przegranej za monety (cuma od razu w grze, nie do zapasu) */
      payRescue() {
        if (s.coins < ITEMS.berth.price) return false;
        s.coins -= ITEMS.berth.price;
        save();
        return true;
      },
      addCoins(n) { give({ coins: n }); save(); return n; },

      /* --- zadania dnia --- */
      quests() { return today().quests.map((q) => Object.assign({ text: questText(q) }, q)); },
      claimQuest(i) {
        const q = today().quests[i];
        if (!q || !q.done || q.claimed) return null;
        q.claimed = true; s.stats.quests++;
        const r = give({ coins: q.coins });
        const ups = addXp(25);
        save();
        return { reward: r, ups };
      },
      chestReady() { const d = today(); return !d.chest && d.quests.every((q) => q.claimed); },
      claimChest() {
        if (!api.chestReady()) return null;
        today().chest = true;
        const r = give(CHEST);
        save();
        return r;
      },
      /* ile rzeczy czeka na odebranie (kropka na przycisku) */
      pending() { const d = today(); return d.quests.filter((q) => q.done && !q.claimed).length + (api.chestReady() ? 1 : 0); },

      /* --- kalendarz logowania --- */
      daily() {
        const key = dayKey(clock()), L = s.login;
        /* zegar cofnięty o dzień (lot na zachód): czekamy do nowej daty, passa zostaje; większy skok = poprawiony zegar, liczymy normalnie */
        /* dzień raz odebrany nie wraca po przestawieniu zegara tam i z powrotem */
        const canClaim = L.claimed !== key && !(L.byly || []).includes(key) && !(L.last && daysBetween(L.last, key) === -1);
        let streak = L.streak;
        if (canClaim) streak = L.last && daysBetween(L.last, key) === 1 ? L.streak + 1 : 1;
        /* łagodny kalendarz (od 18.12): przerwa nie cofa nagród do dnia 1, tylko zeruje licznik dni z rzędu.
           Reset do zera gracze odbierają jako karę (Unity LevelUp), a płomień z serią i tak motywuje. */
        const idx = canClaim ? L.days % DAILY.length : (L.days - 1 + DAILY.length) % DAILY.length;
        const broken = canClaim && L.last && L.streak > 1 && daysBetween(L.last, key) > 1;
        return { canClaim, streak, idx, reward: DAILY[idx], broken, lostStreak: broken ? L.streak : 0 };
      },
      claimDaily(times) {
        const d = api.daily();
        if (!d.canClaim) return null;
        const key = dayKey(clock()), L0 = s.login;
        s.login = { last: key, streak: d.streak, claimed: key, days: (L0.days || 0) + 1, byly: (L0.byly || []).concat(key).slice(-60) };
        s.stats.bestLogin = Math.max(s.stats.bestLogin, d.streak);
        const r = DAILY[d.idx], k = times || 1;
        const out = give({ coins: (r.coins || 0) * k, item: r.item, n: (r.n || 0) * k });
        save();
        return Object.assign({ day: d.idx + 1 }, out);
      },

      /* --- sklep --- */
      freeCoinsLeft() { return FREE_COINS.perDay - today().freeCoins; },
      claimFreeCoins() {
        if (api.freeCoinsLeft() <= 0) return 0;
        today().freeCoins++;
        give({ coins: FREE_COINS.amount });
        save();
        return FREE_COINS.amount;
      },

      /* --- poziom dnia --- */
      get boost() { return s.boost; },
      dzien() {
        const key = dayKey(clock()), D = s.dzien, mies = key.slice(0, 7), dzis = Number(key.slice(8)), [r, mm] = mies.split("-").map(Number);
        const pierwszy = (new Date(r, mm - 1, 1).getDay() + 6) % 7, ileDni = new Date(r, mm, 0).getDate(), dni = [];
        for (let d = 1; d <= ileDni; d++) { const k = mies + "-" + String(d).padStart(2, "0"); dni.push({ d, key: k, medal: D.medale[k] ? D.medale[k].m : 0, otwarty: !!D.otwarte[k] }); }
        const ile = dni.filter((x) => x.medal).length, m = D.medale[key];
        return { key, mies, mm, rok: r, dzis, unlocked: top(s) >= DZIEN.unlock, unlockAt: DZIEN.unlock, medal: m ? m.m : 0, czas: m ? m.t : 0,
                 dni, pierwszy, ile, cel: DZIEN.cel, seria: api.dzienSeria(key), rekord: D.rekord, odznaka: D.kroki[mies] === DZIEN.kroki.length };
      },
      dzienNr(key) { return daysBetween("2026-01-01", key); },
      /* seria dni z medalem do dnia key; dzisiejszy brak jeszcze jej nie przerywa. Dzień odrobiony za reklamę też się liczy */
      dzienSeria(key) {
        const [r, m, d] = key.split("-").map(Number), dzien = (i) => dayKey(new Date(r, m - 1, d - i)), M_ = s.dzien.medale;
        let i = M_[key] ? 0 : 1, n = 0;
        while (M_[dzien(i)]) { n++; i++; }
        return n;
      },
      /* wolno grać: dziś zawsze, wcześniejszy dzień tego miesiąca po reklamie albo gdy ma już medal */
      dzienWolno(key) { const k = dayKey(clock()); return key === k || (key < k && key.slice(0, 7) === k.slice(0, 7) && !!(s.dzien.otwarte[key] || s.dzien.medale[key])); },
      dzienOtworz(key) {
        const k = dayKey(clock());
        if (!/^\d{4}-\d\d-\d\d$/.test(key) || key >= k || key.slice(0, 7) !== k.slice(0, 7)) return false;
        s.dzien.otwarte[key] = true; save(); return true;
      },
      dzienStart() { s.stats.played++; save(); },
      /* koniec planszy z dnia key (zaczęta przed północą liczy się na swój dzień): pierwsza wygrana daje nagrody, następne tylko lepszy medal i czas */
      dzienWygrana(key, medal, czas) {
        const D = s.dzien, stary = D.medale[key], t = czas > 0 ? Math.round(czas * 10) / 10 : 0, mies = key.slice(0, 7);
        const out = { key, medal, czas: t, pierwsza: !stary, poprawa: !!stary && medal > stary.m, rekordCzasu: !!(stary && stary.t && t && medal >= stary.m && t < stary.t), coins: 0, xp: 0, ups: [], gifts: 0, nagrody: [], odznaka: null };
        /* czas należy do medalu (jak w rankingu: najpierw medal, potem czas): lepszy medal przynosi swój czas, choćby dłuższy, gorszy niczego nie zmienia */
        if (!stary || medal > stary.m) D.medale[key] = { m: medal, t };
        else if (medal === stary.m && t && (!stary.t || t < stary.t)) stary.t = t;
        if (!stary) {
          s.stats.wins++; s.stats.challengeWins++;
          out.gifts = eventGift("challenge");
          give({ coins: DZIEN.coins }); out.coins = DZIEN.coins; out.xp = DZIEN.xp; out.ups = addXp(DZIEN.xp);
        }
        const ile = Object.keys(D.medale).filter((k) => k.startsWith(mies)).length;
        let kr = D.kroki[mies] || 0;
        while (kr < DZIEN.kroki.length && ile >= DZIEN.kroki[kr].at) {
          const n = DZIEN.kroki[kr++];
          if (n.odznaka) { out.odznaka = mies; if (!D.nosi) D.nosi = mies; }
          else { give({ coins: n.coins || 0, item: n.item, n: n.n || 0 }); out.nagrody.push(n); }
        }
        if (kr) D.kroki[mies] = kr;
        const dzis = dayKey(clock());
        D.rekord = Math.max(D.rekord, api.dzienSeria(key), api.dzienSeria(dzis));
        save();
        return Object.assign(out, { ile, cel: DZIEN.cel, mies, najlepszy: D.medale[key], seria: api.dzienSeria(dzis > key ? dzis : key), rekord: D.rekord });
      },
      /* odznaki miesięcy danego roku; stan: 1 zdobyta, 2 ten miesiąc, 3 przed nami, 0 bez odznaki */
      dzienOdznaki(rok) {
        const now_ = dayKey(clock()).slice(0, 7), D = s.dzien;
        return Array.from({ length: 12 }, (_, i) => { const mies = rok + "-" + String(i + 1).padStart(2, "0"), ma = D.kroki[mies] === DZIEN.kroki.length;
          return { mies, i, ma, stan: ma ? 1 : mies === now_ ? 2 : mies > now_ ? 3 : 0, nosi: D.nosi === mies }; });
      },
      /* lata, w których gracz ma jakąś odznakę, i bieżący, rosnąco */
      dzienLata() {
        const L = new Set([Number(dayKey(clock()).slice(0, 4))]);
        for (const m in s.dzien.kroki) if (s.dzien.kroki[m] === DZIEN.kroki.length && /^\d{4}-\d\d$/.test(m)) L.add(Number(m.slice(0, 4)));
        return [...L].sort((a, b) => a - b);
      },
      dzienNosi(mies) {
        if (mies !== undefined) { if (mies !== null && s.dzien.kroki[mies] !== DZIEN.kroki.length) return s.dzien.nosi; s.dzien.nosi = mies; save(); }
        return s.dzien.nosi;
      },
      /* --- nagrody rankingu dnia --- */
      konkurs: {
        kod(v) { if (v && s.konkurs.kod !== v) { s.konkurs.kod = v; save(); } return s.konkurs.kod; },
        zglos(key) { const K = s.konkurs; if (!K.czeka.includes(key) && !K.odbior.some((o) => o.key === key)) { K.czeka = K.czeka.concat(key).slice(-NAGRODY_RANKINGU.dni); save(); } },
        /* tylko minione dni: dzisiejszy jeszcze trwa */
        czeka() { const dzis = dayKey(clock()); return s.konkurs.czeka.filter((k) => k < dzis); },
        /* wynik zamkniętego dnia: dzień schodzi z listy oczekujących, więc nagroda przychodzi najwyżej raz */
        wynik(key, miejsce, ile) {
          const K = s.konkurs; if (!K.czeka.includes(key)) return false;
          K.czeka = K.czeka.filter((k) => k !== key);
          const n = !!nagrodaRankingu(miejsce, ile, proto); if (n) K.odbior.push({ key, miejsce, ile });
          save(); return n;
        },
        nagroda: (miejsce, ile) => nagrodaRankingu(miejsce, ile, proto),
        doOdbioru() { const o = s.konkurs.odbior[0]; return o ? Object.assign({}, o, nagrodaRankingu(o.miejsce, o.ile, proto)) : null; },
        odbierz() {
          const o = api.konkurs.doOdbioru(); if (!o) return null;
          s.konkurs.odbior.shift();
          if (o.coins) give({ coins: o.coins });
          if (o.pearls) s.pearls = api.pearls() + o.pearls;
          if (o.korona) s.konkurs.korona = clock().getTime() + NAGRODY_RANKINGU.korona;
          save(); return o;
        },
        korona() { const d = s.konkurs.korona - clock().getTime(); return d > 0 && d <= NAGRODY_RANKINGU.korona; },
      },
      /* najlepszy czas na poziomie kampanii (na razie tylko w telefonie gracza) */
      czasPoziomu(n, t) {
        t = Math.round(t * 10) / 10;
        if (!(t > 0)) return { czas: 0, najlepszy: s.czasy[n] || 0, rekord: false };
        const st = s.czasy[n] || 0, rekord = !!st && t < st;
        if (!st || t < st) { s.czasy[n] = t; save(); }
        return { czas: t, najlepszy: s.czasy[n], rekord };
      },
      /* koło: darmowy obrót co 12 h (licznik), jeden za reklamę na okno; bonus = obroty z dawnego wyzwania, które ktoś ma jeszcze w zapisie */
      wheel() {
        const W = s.wheel, t = clock().getTime(), every = WHEEL_RULES.everyH * 3600000, free = t - W.at >= every || W.at - t > every;      // „ostatni obrót” w przyszłości = zegar był przestawiony
        const unlocked = top(s) >= FEAT.wheel;
        return { unlocked, unlockAt: FEAT.wheel, free: unlocked && free, bonus: W.bonus, adReady: W.adReady,
                 canSpin: unlocked && (free || W.bonus > 0 || W.adReady), canAdSpin: unlocked && !free && !W.bonus && !W.adReady && W.ad !== W.at,
                 nextIn: free ? 0 : W.at + every - t, toTreasure: Math.max(1, WHEEL_RULES.pity - W.since) };
      },
      /* wynik zależy od gracza i numeru obrotu, więc odświeżenie strony go nie zmieni */
      spin() {
        const w = api.wheel();
        if (!w.canSpin) return null;
        const W = s.wheel;
        if (w.free) W.at = clock().getTime(); else if (W.bonus > 0) W.bonus--; else W.adReady = false;
        const r = rng(hash(s.id + ":koło:" + s.stats.spins))();
        const total = WHEEL.reduce((a, p) => a + p.w, 0);
        let acc = 0, idx = WHEEL.length - 1;
        for (let i = 0; i < WHEEL.length; i++) { acc += WHEEL[i].w; if (r * total < acc) { idx = i; break; } }
        if (W.since + 1 >= WHEEL_RULES.pity) idx = WHEEL.findIndex((p) => p.treasure);
        const p = WHEEL[idx];
        s.stats.spins++;
        W.since = p.treasure ? 0 : W.since + 1;
        if (p.boost) s.boost += p.boost;
        let look = null, coins = p.coins || 0;
        if (p.treasure) {
          look = treasure(":skarb:" + s.stats.spins);
          if (!look) coins = WHEEL_RULES.treasureFull;
        }
        const out = give({ coins, item: p.item, n: p.n || 0 });
        save();
        return Object.assign({ idx, boost: p.boost || 0, jackpot: !!p.jackpot, look }, out);
      },
      /* reklama: jeden dodatkowy obrót na każde okno 12 godzin (W.ad pamięta, w którym oknie już był) */
      grantExtraSpin() { const w = api.wheel(); if (!w.canAdSpin) return false; s.wheel.adReady = true; s.wheel.ad = s.wheel.at; save(); return true; },
      /* wielka skrzynia w porcie i (od 0); bigPort = najbliższy port z wielką skrzynią, od portu i włącznie */
      portBig: (i) => (i + 1) % PORT_BIG.every === 0,
      bigPort: (i) => Math.ceil((i + 1) / PORT_BIG.every) * PORT_BIG.every - 1,
      wearLook(cat, id) { return api.setLook(cat, id); },
      /* --- perły (prototyp) --- */
      pearls() { return Math.max(0, Math.floor(s.pearls || 0)); },
      pearlPacks() { return PEARL.packs; },
      addPearls(n) { s.pearls = api.pearls() + Math.max(0, Math.floor(n)); save(); return s.pearls; },
      pearlPrice(cat, id) { return pearlOf(cat, id); },
      pearlPln(pearls) { return Math.round(pearls * PEARL.zlPer * 100) / 100; },
      pearlItems() {
        return PEARL.picks.map(([cat, id]) => {
          const it = (LOOK[cat] || []).find((x) => x.id === id); if (!it) return null;
          const pp = pearlOf(cat, id);
          return Object.assign({}, it, { cat, pp, pln: api.pearlPln(pp), owned: lookOwned(cat, it), sel: s.look[cat] === id });
        }).filter(Boolean);
      },
      buyLookPearls(cat, id) {
        const it = (LOOK[cat] || []).find((x) => x.id === id);
        const pp = pearlOf(cat, id);
        if (!it || !pp || lookOwned(cat, it)) return false;
        if (api.pearls() < pp) return false;
        s.pearls = api.pearls() - pp;
        s.look.own.push(cat + ":" + id); s.look[cat] = id; s.look.picked = true; if (cat === "czapka") s.look.auto = false;
        save();
        return true;
      },

      /* --- event sezonowy --- */
      event() {
        const e = eventState(), E = s.event, reached = EVENT.steps.filter((st) => E.gifts >= st.at).length;
        return { id: EVENT.id, name: EVENT.name, active: e.active, unlocked: e.unlocked, unlockAt: EVENT.unlock, gifts: E.gifts, claimed: E.claimed,
                 steps: EVENT.steps, perWin: EVENT.gifts, ready: Math.max(0, reached - E.claimed), done: E.claimed >= EVENT.steps.length,
                 daysLeft: Math.max(0, daysBetween(e.key, EVENT.to) + 1), next: EVENT.steps[reached] || null };
      },
      claimEvent() {
        const e = api.event();
        if (!e.active || !e.ready) return null;
        const idx = s.event.claimed, st = EVENT.steps[idx];
        s.event.claimed++;
        const out = give({ coins: st.coins || 0, item: st.item, n: st.n || 0 });
        save();
        return Object.assign({ idx, chest: !!st.chest }, out);
      },

      /* --- profil i odznaki --- */
      setAvatar(col) { if (AVATARS.includes(col)) { s.avatar = col; s.look.picked = true; save(); } },
      /* --- garderoba --- */
      look() { lookSeason(); return s.look; },
      /* lista przedmiotów kategorii: owned (można założyć), lock (co trzeba zrobić), sel (założone) */
      lookItems(cat) {
        lookSeason();
        return (LOOK[cat] || []).map((it) => {
          const owned = lookOwned(cat, it);
          let lock = null;
          if (!owned) lock = it.rank ? { rank: it.rank } : it.event ? { event: EVENT.name } : { price: it.price };
          return Object.assign({}, it, { owned, lock, sel: s.look[cat] === it.id });
        });
      },
      setLook(cat, id) {
        const it = (LOOK[cat] || []).find((x) => x.id === id);
        if (!it || !lookOwned(cat, it)) return false;
        s.look[cat] = id; s.look.picked = true; if (cat === "czapka") s.look.auto = false; save();
        return true;
      },
      buyLook(cat, id) {
        const it = (LOOK[cat] || []).find((x) => x.id === id);
        if (!it || !it.price || lookOwned(cat, it) || s.coins < it.price) return false;
        s.coins -= it.price;
        s.look.own.push(cat + ":" + id);
        s.look[cat] = id; s.look.picked = true; if (cat === "czapka") s.look.auto = false;
        save();
        return true;
      },
      /* okazje dnia: lista ustalana raz na dzień (kupno nie przetasowuje), cena po rabacie zaokrąglona do 50 */
      deals() {
        const D = today();
        if (!Array.isArray(D.deals)) {
          const r = rng(hash(D.key + ":deals:" + s.id)), pool = (cat) => (LOOK[cat] || []).filter((it) => it.price > 0 && !it.rank && !it.event && !lookOwned(cat, it)).map((it) => ({ cat, id: it.id }));
          const pick = (arr) => arr.splice(Math.floor(r() * arr.length), 1)[0], out = [];
          const pets = pool("zwierzak"); if (pets.length) out.push(pick(pets));
          const rest = DEALS.cats.slice(1).map(pool);
          while (out.length < DEALS.n && rest.some((a) => a.length)) {
            const cats = rest.filter((a) => a.length), fresh = cats.filter((a) => !out.some((o) => o.cat === a[0].cat));
            out.push(pick((fresh.length ? fresh : cats)[Math.floor(r() * (fresh.length ? fresh : cats).length)]));
          }
          if (out.length < DEALS.n && pets.length) out.push(pick(pets));
          D.deals = out; save();
        }
        return D.deals.map((o, i) => {
          const it = (LOOK[o.cat] || []).find((x) => x.id === o.id); if (!it) return null;
          return { i, cat: o.cat, id: o.id, name: it.name, old: it.price, price: Math.max(50, Math.round(it.price * (1 - DEALS.off) / 50) * 50), owned: lookOwned(o.cat, it) };
        }).filter(Boolean);
      },
      buyDeal(i) {
        const d = api.deals().find((x) => x.i === i);
        if (!d || d.owned || s.coins < d.price) return false;
        s.coins -= d.price; s.look.own.push(d.cat + ":" + d.id); s.look[d.cat] = d.id; s.look.picked = true; if (d.cat === "czapka") s.look.auto = false; save();
        return true;
      },
      /* --- plakietka (21.12) --- */
      plate() { return s.plate; },
      nick(lang) { return SLOWA ? SLOWA.nick(s.plate.adj, s.plate.noun, lang || (I18N && I18N.lang) || "pl") : ""; },
      setNick(a, n) {
        if (!SLOWA || !(Number.isInteger(a) && a >= 0 && a < SLOWA.nAdj && Number.isInteger(n) && n >= 0 && n < SLOWA.nNoun)) return false;
        s.plate.adj = a; s.plate.noun = n; save(); return true;
      },
      /* tła i ramki: jak garderoba (owned/lock/sel) */
      plateItems(cat) {
        return (PLATE[cat] || []).map((it) => {
          const owned = !it.price || s.plate.own.includes(cat + ":" + it.id);
          return Object.assign({}, it, { owned, lock: owned ? null : { price: it.price }, sel: s.plate[cat] === it.id });
        });
      },
      setPlate(cat, id) {
        const it = (PLATE[cat] || []).find((x) => x.id === id);
        if (!it || !(!it.price || s.plate.own.includes(cat + ":" + id))) return false;
        s.plate[cat] = id; save(); return true;
      },
      buyPlate(cat, id) {
        const it = (PLATE[cat] || []).find((x) => x.id === id);
        if (!it || !it.price || s.plate.own.includes(cat + ":" + id) || s.coins < it.price) return false;
        s.coins -= it.price; s.plate.own.push(cat + ":" + id); s.plate[cat] = id; save();
        return true;
      },
      /* tytuły: ranga zawsze; nazwa odznaki od złotego stopnia (nie do kupienia) */
      plateTitles() {
        const out = [{ id: "rank", name: rankName(s.rank), owned: true, lock: null, sel: s.plate.title === "rank" }];
        for (const b of BADGES) {
          const tier = b.at.filter((t) => b.of(s) >= t).length, owned = tier >= PLATE.titleTier;
          out.push({ id: b.id, name: b.name, about: b.about, owned, lock: owned ? null : { badge: b.at[PLATE.titleTier - 1], tier }, sel: s.plate.title === b.id });
        }
        return out;
      },
      setTitle(id) {
        const t = this.plateTitles().find((x) => x.id === id);
        if (!t || !t.owned) return false;
        s.plate.title = id; save(); return true;
      },
      /* tytuł do wyświetlenia (gdy wybrana odznaka spadła z listy albo nie jest zdobyta: ranga) */
      titleName() {
        const t = this.plateTitles().find((x) => x.id === s.plate.title);
        return t && t.owned ? t.name : rankName(s.rank);
      },
      /* stan odznak: ile zdobyte (tier 0–3), ile odebrane, postęp do następnego stopnia */
      badges() {
        return BADGES.map((b) => {
          const v = b.of(s), tier = b.at.filter((t) => v >= t).length, claimed = s.badges[b.id] || 0;
          const nextAt = b.at[Math.min(tier, b.at.length - 1)], prevAt = tier ? b.at[tier - 1] : 0;
          const frac = tier >= b.at.length ? 1 : (v - prevAt) / (nextAt - prevAt);
          return { id: b.id, name: b.name, about: b.about, value: v, tier, claimed, nextAt, frac, ready: claimed < tier, reward: BADGE_COINS[Math.min(claimed, BADGE_COINS.length - 1)], max: b.at.length };
        });
      },
      claimBadge(id) {
        const b = api.badges().find((x) => x.id === id);
        if (!b || !b.ready) return null;
        s.badges[id] = b.claimed + 1;
        const r = give({ coins: BADGE_COINS[b.claimed] });
        save();
        return Object.assign({ tier: b.claimed + 1 }, r);
      },
      badgesPending() { return api.badges().filter((b) => b.ready).length; },
      /* półki w kajucie: wybór gracza (tylko zdobyte, najwyżej 10) albo samo: najwyższe stopnie najpierw */
      shelf() {
        const bl = api.badges(), won = (id) => (bl.find((b) => b.id === id) || {}).tier > 0;
        if (s.shelf) return { custom: true, ids: s.shelf.filter(won) };
        return { custom: false, ids: bl.map((b, i) => [b, i]).sort((a, b) => b[0].tier - a[0].tier || a[1] - b[1]).slice(0, SHELF_MAX).map((x) => x[0].id) };
      },
      setShelf(ids) {
        s.shelf = Array.isArray(ids) ? [...new Set(ids.filter((id) => BADGES.some((b) => b.id === id)))].slice(0, SHELF_MAX) : null;
        save(); return api.shelf();
      },
      cabinFetch() { s.stats.fetches++; save(); },

      /* --- ustawienia i pierwsze razy --- */
      setting(k, v) { if (v !== undefined) { s.settings[k] = v; save(); } return s.settings[k]; },
      seen(k) { if (s.seen[k]) return true; s.seen[k] = true; save(); return false; },
      /* --- odkrywanie funkcji --- */
      feature(id) { return { unlocked: top(s) >= FEAT[id], at: FEAT[id] }; },
      /* pierwsza świeżo odblokowana funkcja, której gracz jeszcze nie widział (event ma własne okienko „promo”) */
      newFeature() {
        for (const id of ["daily", "quests", "challenge"]) {
          const sk = id === "challenge" ? "feat_dzien" : "feat_" + id;      // poziom dnia (29.12) to nowość także dla tych, którzy znali wyzwanie
          if (top(s) >= FEAT[id] && !s.seen[sk]) { s.seen[sk] = true; save(); return { id, at: FEAT[id] }; }
        }
        return null;
      },
      flush() { save(); },
      /* nowy zapis musi przejść przez migrate(): ono losuje nick na plakietkę (bez tego ekran Plakietka zawieszał grę po resecie) */
      reset() { s = migrate(null, clock(), null, 0); if (proto) s.pearls = PEARL.start; late = null; save(); },
      /* nagrody dopłacone automatycznie (zadania sprzed północy, prezenty po evencie): do pokazania raz w menu */
      takeLate() { today(); eventState(); const l = late; late = null; return l; },
    };
    today();
    return api;
  }

  const Meta = { create, KEY, PEARL, VERSION, ITEMS, FEAT, PORT_CHEST, PORT_BIG, PORT_LEN, WHEEL_RULES, LOOK, PLATE, DAILY, DZIEN, NAGRODY_RANKINGU, WHEEL, EVENT, QUESTS, RANKS, PASSA, BADGES, BADGE_COINS, AVATARS, passaBonus, rankName, xpNeeded, rankReward, dayKey, daysBetween, pl: I18N.pl, migrate };
  if (typeof module === "object" && module.exports) module.exports = Meta;
  else root.Meta = Meta;
})(this);
