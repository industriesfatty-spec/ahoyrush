/* Mapy dopływu marynarzy: osobna na każdy poziom. Współrzędne w pikselach ekranu (900 x 1948), nabrzeże zaczyna się na y = 732.
   Każda kolejka kończy się bramką (gate) przy nabrzeżu; wsiada przód kolejki.
   lanes  – tory od krawędzi ekranu (góra, lewo, prawo); w kolejce z kilkoma torami tory zlewają się w punkcie merge
   trunk  – wspólny pas od zlewu do bramki (albo do miksera)
   rhythm – ile rzędów po kolei wpuszcza każdy tor przy zlewie
   disc   – mikser: obracający się krąg, na którym kręci się w rzędów (każdy z nich może wsiąść); exit – wyjście z miksera do bramki */
(function (root) {
  "use strict";
  const DY = 120;                        // nabrzeże przesunięte w dół, żeby tłum miał więcej miejsca
  const G = 720;                         // linia bramek tuż nad nabrzeżem (nabrzeże od y = 732)
  const D = (x, y) => ({ c: [x, y], r: 105 });
  const MAPY = [
    { name: "Pierwszy rejs", queues: [
      { lanes: [[[450, -80], [450, 240], [300, 380], [300, 520], [450, 600], [450, G]]] }] },
    { name: "Hak", queues: [
      { lanes: [[[-80, 280], [660, 280], [660, 550], [450, 550], [450, G]]] }] },
    { name: "Dwa trapy", queues: [
      { lanes: [[[180, -80], [180, 420], [260, 540], [260, G]]] },
      { lanes: [[[980, 260], [650, 260], [650, G]]] }] },
    { name: "Zlew", queues: [
      { lanes: [[[-80, 250], [250, 250], [450, 450]], [[980, 250], [650, 250], [450, 450]]], trunk: [[450, 450], [450, G]] }] },
    { name: "Wąż", queues: [
      { lanes: [[[830, -80], [830, 230], [90, 230], [90, 385], [810, 385], [810, 540], [450, 540], [450, G]]] }] },
    { name: "Mikser", queues: [
      { lanes: [[[-80, 230], [300, 230], [450, 310]], [[980, 230], [600, 230], [450, 310]]], trunk: [[450, 310], [450, 414]],
        disc: D(450, 505), exit: [[450, 596], [450, G]], w: 5 }] },
    { name: "Trzy strony", queues: [
      { lanes: [[[-80, 260], [260, 260], [450, 450]], [[450, -80], [450, 450]], [[980, 260], [640, 260], [450, 450]]],
        trunk: [[450, 450], [450, G]] }] },
    { name: "Bliźniacze węże", queues: [
      { lanes: [[[-80, 215], [340, 215], [340, 370], [120, 370], [120, 540], [260, 540], [260, G]]] },
      { lanes: [[[980, 215], [560, 215], [560, 370], [780, 370], [780, 540], [640, 540], [640, G]]] }] },
    { name: "Zlew i trap", queues: [
      { lanes: [[[-80, 260], [150, 260], [270, 450]], [[330, -80], [330, 320], [270, 450]]], trunk: [[270, 450], [270, G]] },
      { lanes: [[[980, 320], [660, 320], [660, G]]] }] },
    { name: "Mikser z trzech stron", queues: [
      { lanes: [[[-80, 260], [250, 260], [450, 320]], [[450, -80], [450, 320]], [[980, 260], [650, 260], [450, 320]]],
        trunk: [[450, 320], [450, 414]], disc: D(450, 505), exit: [[450, 596], [450, G]], w: 6 }] },
    { name: "Pętla", queues: [
      { lanes: [[[-80, 420], [180, 420], [180, 210], [720, 210], [720, 450], [450, 450], [450, G]]] }] },
    { name: "Trzy trapy", queues: [
      { lanes: [[[-80, 240], [120, 240], [120, 520], [190, 600], [190, G]]] },
      { lanes: [[[450, -80], [450, 280], [390, 380], [450, 480], [450, G]]] },
      { lanes: [[[980, 240], [780, 240], [780, 520], [710, 600], [710, G]]] }] },
    { name: "Dwa zlewy", queues: [
      { lanes: [[[-80, 230], [120, 230], [250, 450]], [[260, -80], [260, 300], [250, 450]]], trunk: [[250, 450], [250, G]] },
      { lanes: [[[980, 230], [780, 230], [650, 450]], [[640, -80], [640, 300], [650, 450]]], trunk: [[650, 450], [650, G]] }] },
    { name: "Mikser i trap", queues: [
      { lanes: [[[-80, 260], [130, 260], [250, 320]], [[250, -80], [250, 320]]], trunk: [[250, 320], [250, 414]],
        disc: D(250, 505), exit: [[250, 596], [250, G]], w: 5 },
      { lanes: [[[980, 350], [680, 350], [680, G]]] }] },
    { name: "Długi zlew", queues: [
      { lanes: [[[-80, 210], [560, 210], [560, 310], [450, 460]], [[980, 420], [620, 420], [450, 460]]], trunk: [[450, 460], [450, G]],
        rhythm: [2, 1] }] },
    { name: "Wąż i prosta", queues: [
      { lanes: [[[-80, 210], [300, 210], [300, 355], [110, 355], [110, 510], [450, 550]], [[450, -80], [450, 550]]],
        trunk: [[450, 550], [450, G]] }] },
    { name: "Wielki mikser", queues: [
      { lanes: [[[-80, 505], [345, 505]], [[450, -80], [450, 414]], [[980, 505], [555, 505]]],
        disc: D(450, 505), exit: [[450, 596], [450, G]], w: 6 }] },
    { name: "Mikser i dwa trapy", queues: [
      { lanes: [[[450, -80], [450, 414]]], disc: D(450, 505), exit: [[450, 596], [450, G]], w: 5 },
      { lanes: [[[-80, 250], [140, 250], [140, G]]] },
      { lanes: [[[980, 250], [760, 250], [760, G]]] }] },
    { name: "Kaskada", queues: [
      { lanes: [[[-80, 420], [200, 420], [450, 480]], [[450, -80], [450, 480]], [[980, 240], [600, 240], [450, 480]]],
        trunk: [[450, 480], [450, G]], rhythm: [1, 1, 2] }] },
    { name: "Wielki finał", queues: [
      { lanes: [[[-80, 505], [195, 505]], [[300, -80], [300, 414]]], disc: D(300, 505), exit: [[300, 596], [300, G]], w: 6 },
      { lanes: [[[980, 210], [560, 210], [560, 360], [800, 360], [800, 540], [650, 540], [650, G]]] }] },
  ];
  /* KOŁO (od 21.12 w całej kampanii; od 22.12 różne koła i drogi do nich, Rafał: „kółka mają się czymś różnić, różne dojścia do tych kół”).
     Marynarze krążą cały czas (ruch i opis pól: tlum.js, ringLayout i feedLine). Układ mapy zmienia tylko wygląd i to, ile kolejki widać:
     kolejność kolorów, a więc trudność, zależy od poziomu. Każdy układ ma lustrzane odbicie (koło kręci się wtedy odwrotnie). */
  const K = (name, ring, ...feeds) => ({ name, ring: Object.assign({ dir: 1, dx: 0 }, ring, { feeds }) });
  const UKLADY = [
    K("Karuzela", { shape: "owal", flat: 0.36 }, { at: -28, pts: [[800, -80], [800, 90]] }),
    K("Zjeżdżalnia", { shape: "kolo", dx: 110 }, { at: -45, back: 800, pts: [] }),
    K("Długa prosta", { shape: "kwadrat", flat: 0.38, dx: 160 }, { at: -135, back: 1000, pts: [] }),
    K("Haczyk", { shape: "kolo", dx: 150 }, { at: 180, back: 200, pts: [[110, -80], [110, null]] }),
    K("Wąż", { shape: "kolo", dx: -205 }, { at: -45, y: 172, pts: [[838, -80], [838, 625], [606, 625], [606, 172]] }),
    K("Zakręt", { shape: "owal", flat: 0.42 }, { at: -14, back: 150, pts: [[-80, 205], { a: 0, d: 115, y: 190 }] }),
    K("Ślimak", { shape: "kolo" }, { at: 12, back: 205, r: 95, pts: [[-80, 622], { a: 180, d: 146, y: 622 }, { od: 180, do: -46, d: 146 }] }),
    K("Dwa dopływy", { shape: "owal", flat: 0.46 }, { at: -28, pts: [[800, -80], [800, 90]] }, { at: -90, pts: [[190, -80]] }),
    K("Trójkąt", { shape: "trojkat", flat: 0.4 }, { at: -4, pts: [[980, 170], [770, 170]], back: 235 }),
    K("Baszta", { shape: "pion", flat: 0.3, dx: 175 }, { at: -135, back: 260, pts: [[-80, 610], [150, 610], [150, null]] }),
    K("Z góry i z dołu", { shape: "kolo", dx: 60 }, { at: -45, back: 800, pts: [] }, { at: 180, back: 170, pts: [[-80, null]] }),
    K("Nad głowami", { shape: "kolo", dx: 120 }, { at: 180, back: 190, pts: [[980, 150], [112, 150], [112, null]] }),
    K("Przechył", { shape: "skos", flat: 0.42, tilt: 15 }, { at: -28, pts: [[980, 150]] }),
    K("Trzy strony", { shape: "owal", flat: 0.3 }, { at: -20, pts: [[980, 170]] }, { at: -90, pts: [[200, -80]] }, { at: 180, back: 170, pts: [[-80, null]] }),
    K("Kwadrat", { shape: "kwadrat", flat: 0.38, dx: 130 }, { at: 180, back: 200, pts: [[-80, 200], [120, 200], [120, null]] }),
    K("Brama", { shape: "trojkat", flat: 0.4 }, { at: -4, pts: [[800, -80], [800, 120]], back: 235 }, { at: -150, back: 800, pts: [] }),
  ];
  const lustro = (o) => {
    const p2 = (p) => (Array.isArray(p) ? [p[0] === null ? null : 900 - p[0], p[1]] : Object.assign({}, p, p.a !== undefined ? { a: 180 - p.a } : { od: 180 - p.od, do: 180 - p.do }));
    return Object.assign({}, o, { dir: -o.dir, dx: -o.dx, tilt: o.tilt && -o.tilt, feeds: o.feeds.map((f) => Object.assign({}, f, { at: 180 - f.at, pts: f.pts.map(p2) })) });
  };
  const N = UKLADY.length;
  MAPY.kolo = UKLADY.map((u) => ({ name: u.name, queues: [{ ring: u.ring }] })).concat(UKLADY.map((u) => ({ name: u.name, queues: [{ ring: lustro(u.ring) }] })));
  if (typeof module === "object" && module.exports) module.exports = MAPY;
  else root.MAPY = MAPY;
})(this);
