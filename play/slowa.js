/* Słowa do nicku na plakietce (21.12): przymiotnik + rzeczownik z gotowych list, bez wolnego tekstu
   (wolny nick widoczny dla innych to treść od użytkownika: filtr, zgłaszanie, moderacja; gotowe słowa tego nie wymagają).
   W zapisie gracza są numery słów, nie tekst: zmiana języka tłumaczy nick od razu.
   Rodzaj: po polsku przymiotnik w formie męskiej, żeńska z końcówki (-y/-i -> -a); po hiszpańsku rzeczownik pierwszy,
   przymiotnik na -o zmienia się na -a przy rzeczowniku żeńskim, reszta bez zmian. Kolejność list = numery w zapisie:
   nowe słowa tylko na końcu. */
(function (root) {
  "use strict";
  const ADJ = [
    { pl: "Dzielny", en: "Brave", es: "Valiente" },
    { pl: "Wesoły", en: "Jolly", es: "Alegre" },
    { pl: "Sprytny", en: "Clever", es: "Listo" },
    { pl: "Senny", en: "Sleepy", es: "Soñoliento" },
    { pl: "Głodny", en: "Hungry", es: "Hambriento" },
    { pl: "Szybki", en: "Speedy", es: "Veloz" },
    { pl: "Wielki", en: "Mighty", es: "Poderoso" },
    { pl: "Mały", en: "Tiny", es: "Pequeño" },
    { pl: "Dziki", en: "Wild", es: "Salvaje" },
    { pl: "Złoty", en: "Golden", es: "Dorado" },
    { pl: "Słony", en: "Salty", es: "Salado" },
    { pl: "Psotny", en: "Cheeky", es: "Travieso" },
    { pl: "Odważny", en: "Bold", es: "Audaz" },
    { pl: "Śmiały", en: "Daring", es: "Atrevido" },
    { pl: "Sztormowy", en: "Stormy", es: "Tormentoso" },
    { pl: "Morski", en: "Seafaring", es: "Marino" },
  ];
  /* g: rodzaj (m/f) w danym języku */
  const NOUN = [
    { pl: ["Śledź", "m"], en: "Herring", es: ["Arenque", "m"] },
    { pl: ["Kraken", "m"], en: "Kraken", es: ["Kraken", "m"] },
    { pl: ["Majtek", "m"], en: "Deckhand", es: ["Grumete", "m"] },
    { pl: ["Pelikan", "m"], en: "Pelican", es: ["Pelícano", "m"] },
    { pl: ["Dorsz", "m"], en: "Cod", es: ["Bacalao", "m"] },
    { pl: ["Delfin", "m"], en: "Dolphin", es: ["Delfín", "m"] },
    { pl: ["Krab", "m"], en: "Crab", es: ["Cangrejo", "m"] },
    { pl: ["Pirat", "m"], en: "Pirate", es: ["Pirata", "m"] },
    { pl: ["Albatros", "m"], en: "Albatross", es: ["Albatros", "m"] },
    { pl: ["Wieloryb", "m"], en: "Whale", es: ["Ballena", "f"] },
    { pl: ["Kotwica", "f"], en: "Anchor", es: ["Ancla", "f"] },
    { pl: ["Meduza", "f"], en: "Jellyfish", es: ["Medusa", "f"] },
    { pl: ["Mewa", "f"], en: "Seagull", es: ["Gaviota", "f"] },
    { pl: ["Foka", "f"], en: "Seal", es: ["Foca", "f"] },
    { pl: ["Ośmiornica", "f"], en: "Octopus", es: ["Pulpo", "m"] },
    { pl: ["Syrena", "f"], en: "Mermaid", es: ["Sirena", "f"] },
    { pl: ["Szprotka", "f"], en: "Sprat", es: ["Sardina", "f"] },
    { pl: ["Papuga", "f"], en: "Parrot", es: ["Loro", "m"] },
    { pl: ["Fala", "f"], en: "Wave", es: ["Ola", "f"] },
    { pl: ["Boja", "f"], en: "Buoy", es: ["Boya", "f"] },
  ];
  const gender = (n, lang) => (lang === "en" ? "m" : NOUN[n][lang][1]);
  const noun = (n, lang) => (lang === "en" ? NOUN[n].en : NOUN[n][lang][0]);
  /* przymiotnik w formie pasującej do rzeczownika (bez rzeczownika: męska) */
  function adj(a, lang, n) {
    const w = ADJ[a][lang] || ADJ[a].en, f = n != null && gender(n, lang) === "f";
    if (!f) return w;
    if (lang === "pl") return w.replace(/[yi]$/, "a");
    if (lang === "es") return w.replace(/o$/, "a");
    return w;
  }
  function nick(a, n, lang) {
    if (!(a >= 0 && a < ADJ.length && n >= 0 && n < NOUN.length)) return "";
    return lang === "es" ? noun(n, lang) + " " + adj(a, lang, n) : adj(a, lang, n) + " " + noun(n, lang);
  }
  const Slowa = { ADJ, NOUN, adj, noun, nick, nAdj: ADJ.length, nNoun: NOUN.length };
  if (typeof module === "object" && module.exports) module.exports = Slowa;
  else root.Slowa = Slowa;
})(this);
