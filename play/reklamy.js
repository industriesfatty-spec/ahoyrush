/* Reklamy za nagrodę (19.12.2026).
   W aplikacji: AdMob przez wtyczkę @capacitor-community/admob (zgoda RODO z UMP, na iPhonie pytanie o śledzenie).
   W przeglądarce (link alfy, testy): dotychczasowa udawana reklama na 2 s, rysowana w ekrany.js.
   Gra woła tylko Reklamy.rewarded(): wynik "ok" (nagroda), "skip" (zamknięta przed końcem), "none" (brak reklamy). */
(function () {
  const CAP = window.Capacitor;
  const NATIVE = !!(CAP && CAP.isNativePlatform && CAP.isNativePlatform());
  const AD = NATIVE && CAP.Plugins && CAP.Plugins.AdMob;
  const OS = CAP && CAP.getPlatform ? CAP.getPlatform() : "web";

  /* TEST = true: jednostki testowe Google (bezpieczne do klikania, nie zarabiają).
     Prawdziwe jednostki (AdMob, konto Fatties, 19.12.2026): „Nagroda” w aplikacjach „Ahoy Rush! Android” i „Ahoy Rush! iOS”.
     Testowe są tylko w wersji debug, która czyta grę z serwera na komputerze (port 8766); wersja ze sklepu ma pliki w sobie i nie ma portu.
     Własnych prawdziwych reklam nie klikamy (AdMob blokuje konto). */
  const TEST = typeof location !== "undefined" && location.port === "8766";
  const UNITS = {
    test: { android: "ca-app-pub-3940256099942544/5224354917", ios: "ca-app-pub-3940256099942544/1712485313" },
    real: { android: "ca-app-pub-8674295452963351/7219870538", ios: "ca-app-pub-8674295452963351/8748574627" },
  };
  const unit = () => (TEST || !UNITS.real[OS] ? UNITS.test[OS] : UNITS.real[OS]);

  let canRequest = false, privacyRequired = false, started = false;
  let loaded = false, loading = false, fails = 0, showing = null, loadedAt = 0, ready = false, heard = false;
  const OLD = 50 * 60 * 1000;                          // wczytana reklama traci ważność po ok. godzinie
  const hooks = { pause: () => {}, resume: () => {} };
  const log = (...a) => console.log("[reklamy]", ...a);

  function preload() {
    if (loaded && !showing && Date.now() - loadedAt > OLD) loaded = false;
    if (!AD || !canRequest || !ready || loaded || loading) return;
    loading = true;
    AD.prepareRewardVideoAd({ adId: unit(), isTesting: TEST }).then(() => {
      loading = false; loaded = true; fails = 0; loadedAt = Date.now();
    }, (e) => {
      loading = false; fails++;
      log("nie wczytała się", e && e.message);
      setTimeout(preload, Math.min(60, 5 * 2 ** Math.min(fails, 4)) * 1000);   // 10 s, 20 s, 40 s, potem co minutę
    });
  }

  /* zgoda (UMP), potem pytanie Apple o śledzenie, potem start SDK; bez zgody na żadne reklamy gra działa dalej bez nich */
  async function start() {
    if (!AD || started) return;
    started = true; tried = true;
    try {
      let info = await AD.requestConsentInfo();
      if (info.isConsentFormAvailable && info.status === "REQUIRED") info = await AD.showConsentForm();
      privacyRequired = info.privacyOptionsRequirementStatus === "REQUIRED";
      canRequest = !!info.canRequestAds;
    } catch (e) { log("zgoda", e && e.message); started = false; return; }   // bez sieci: spróbujemy przy następnej reklamie
    if (OS === "ios") {
      try {
        const t = await AD.trackingAuthorizationStatus();
        if (t.status === "notDetermined") await AD.requestTrackingAuthorization();
      } catch (e) { log("ATT", e && e.message); }
    }
    await init();
  }
  async function init() {
    if (!canRequest || ready) return;
    try {
      await AD.initialize({ initializeForTesting: TEST });
      ready = true;
      if (heard) { preload(); return; }
      heard = true;
      AD.addListener("onRewardedVideoAdReward", () => { if (showing) showing.rewarded = true; });
      AD.addListener("onRewardedVideoAdDismissed", () => finish());
      AD.addListener("onRewardedVideoAdFailedToShow", () => finish(true));
      preload();
    } catch (e) { log("start", e && e.message); if (!ready) started = false; }      // spróbujemy znowu, gdy wróci sieć albo gracz
  }
  /* start bez sieci: reklamy włączają się same po powrocie internetu albo gry na ekran */
  function wake() { if (!AD || showing) return; if (!started) start(); else preload(); }
  if (AD) {
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", () => { if (!document.hidden && navigator.onLine !== false && tried) wake(); });
  }
  let tried = false;

  function finish(failed) {
    if (!showing) return;
    const s = showing; showing = null;
    loaded = false; preload();
    hooks.resume();
    s.done(s.rewarded ? "ok" : failed ? "none" : "skip");
  }

  /* reklama za nagrodę; done(wynik) wołane dokładnie raz */
  function rewarded(done) {
    if (!AD) { done("none"); return; }
    if (showing) return;                               // drugie stuknięcie, gdy reklama już się otwiera
    if (!started) start();
    if (loaded && Date.now() - loadedAt > OLD) loaded = false;
    if (!loaded) { preload(); done("none"); return; }
    showing = { done, rewarded: false, at: Date.now() };
    hooks.pause();
    /* zamknięcie przed końcem wtyczka zgłasza jako błąd REWARDED_AD_CANCELLED: to nie jest „brak reklamy” */
    AD.showRewardVideoAd().catch((e) => finish(!(e && (e.code === "REWARDED_AD_CANCELLED" || /REWARDED_AD_CANCELLED/.test(e.message || "")))));
  }

  window.Reklamy = {
    native: !!AD,
    start, rewarded,
    ready: () => !AD || loaded,
    /* reklama się otwiera albo trwa: gra stoi, milczy i nie przyjmuje stuknięć */
    busy: () => !!showing,
    /* stuknięcie doszło do gry, choć reklama powinna ją zasłaniać: po 8 s uznajemy, że się nie otworzyła, i oddajemy grę */
    nudge: () => { if (showing && Date.now() - showing.at > 8000) finish(true); },
    privacyRequired: () => privacyRequired,
    privacyForm: () => (AD ? AD.showPrivacyOptionsForm().then(() => AD.requestConsentInfo()).then((i) => { canRequest = !!i.canRequestAds; if (canRequest) return init().then(preload); loaded = false; }).catch(() => {}) : Promise.resolve()),
    onPause: (fn) => { hooks.pause = fn; },
    onResume: (fn) => { hooks.resume = fn; },
  };
})();
