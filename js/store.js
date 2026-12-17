/*
 * Données de l'utilisateur : lecture, enregistrement, sauvegarde et restauration.
 * Tout reste dans le navigateur (localStorage), rien n'est envoyé sur internet.
 */
(function () {
  "use strict";

  const KEY = "interim-heures";
  const COLORS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];

  // ---------- Nettoyage ----------
  // Utilisé au chargement et à l'import : un fichier abîmé ne doit pas casser l'appli.

  const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
  const isTime = (v) => Calc.parseTime(v) !== null;
  const str = (v, max = 200) => (typeof v === "string" ? v.slice(0, max) : "");
  const num = (v, fallback = 0, max = 100000) => {
    const n = Number(v);
    return v !== null && v !== "" && Number.isFinite(n) && n >= 0 && n <= max ? n : fallback;
  };
  const bool = (v, fallback) => (typeof v === "boolean" ? v : fallback);
  const date = (v) => (isDate(v) ? v : "");
  const time = (v) => (isTime(v) ? v : "");
  const list = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : []);
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  const cleanRate = (o) => ({
    rateType: o.rateType === "day" ? "day" : "hour",
    rate: num(o.rate),
    dayHours: num(o.dayHours, 7, 24) || 7,
    meal: num(o.meal),
    transport: num(o.transport),
  });

  const cleanMission = (m, i) => ({
    id: str(m.id) || uid(),
    name: str(m.name, 80) || "Mission",
    agency: str(m.agency, 80),
    color: COLORS.includes(m.color) ? m.color : COLORS[i % COLORS.length],
    ...cleanRate(m),
    start: time(m.start),
    end: time(m.end),
    breakMin: num(m.breakMin, 0, 600),
    from: date(m.from),
    to: date(m.to),
    ifm: bool(m.ifm, true),
    iccp: bool(m.iccp, true),
    excludedRules: Array.isArray(m.excludedRules) ? m.excludedRules.filter((x) => typeof x === "string") : [],
    archived: bool(m.archived, false),
  });

  const cleanRule = (r) => ({
    id: str(r.id) || uid(),
    name: str(r.name, 60) || "Majoration",
    enabled: bool(r.enabled, true),
    allDay: bool(r.allDay, false) || !isTime(r.start) || !isTime(r.end),
    start: time(r.start),
    end: time(r.end),
    days: Array.isArray(r.days) ? r.days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6) : [],
    holidays: bool(r.holidays, false),
    valueType: r.valueType === "amount" ? "amount" : "percent",
    value: num(r.value),
    validFrom: date(r.validFrom),
    validTo: date(r.validTo),
  });

  const cleanEntry = (e) => ({
    id: str(e.id) || uid(),
    missionId: str(e.missionId),
    date: e.date,
    start: e.start,
    end: e.end,
    breakMin: num(e.breakMin, 0, 1439),
    breakStart: time(e.breakStart),
    ...cleanRate(e),
    halfDay: bool(e.halfDay, false),
    prime: num(e.prime),
    note: str(e.note, 500),
  });

  function clean(raw) {
    const data = raw && typeof raw === "object" ? raw : {};
    const s = data.settings || {};
    const o = s.overtime || {};
    const missions = list(data.missions).map(cleanMission);
    const ids = new Set(missions.map((m) => m.id));

    const payslips = {};
    for (const [month, p] of Object.entries(data.payslips || {})) {
      if (!/^\d{4}-\d{2}$/.test(month) || !p || typeof p !== "object") continue;
      payslips[month] = { net: p.net === null || p.net === undefined ? null : num(p.net, null), advance: num(p.advance) };
    }

    let timer = null;
    if (data.timer && ids.has(data.timer.missionId) && num(data.timer.start, 0, Infinity)) {
      timer = {
        missionId: data.timer.missionId,
        start: data.timer.start,
        pausedAt: num(data.timer.pausedAt, 0, Infinity) || null,
        pauses: Array.isArray(data.timer.pauses)
          ? data.timer.pauses.filter((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))
          : [],
      };
    }

    return {
      version: 1,
      missions,
      rules: list(data.rules).map(cleanRule),
      entries: list(data.entries)
        .filter((e) => isDate(e.date) && isTime(e.start) && isTime(e.end) && e.start !== e.end && ids.has(e.missionId))
        .map(cleanEntry),
      payslips,
      timer,
      lastBackup: num(data.lastBackup, 0, Infinity) || null,
      settings: {
        theme: ["light", "dark"].includes(s.theme) ? s.theme : "auto",
        stackRules: bool(s.stackRules, true),
        ifm: num(s.ifm, 10, 100),
        iccp: num(s.iccp, 10, 100),
        charges: num(s.charges, 22, 100),
        tax: num(s.tax, 0, 100),
        goal: num(s.goal, 0),
        overtime: {
          enabled: bool(o.enabled, true),
          t1: num(o.t1, 35, 168),
          r1: num(o.r1, 25, 500),
          t2: num(o.t2, 43, 168),
          r2: num(o.r2, 50, 500),
        },
      },
    };
  }

  // ---------- État ----------

  const listeners = [];
  let cache = null;

  function load() {
    try {
      return clean(JSON.parse(localStorage.getItem(KEY)));
    } catch (err) {
      console.error("Données illisibles", err);
      // On garde une copie du contenu illisible avant de repartir de zéro.
      try {
        localStorage.setItem(KEY + "-illisible", localStorage.getItem(KEY) || "");
      } catch (ignored) { /* stockage indisponible */ }
      return clean(null);
    }
  }

  const Store = {
    COLORS,
    uid,
    state: load(),

    /** Modifie l'état, l'enregistre puis rafraîchit l'affichage. Renvoie false si l'enregistrement échoue. */
    update(change) {
      change(Store.state);
      cache = null;
      let saved = true;
      try {
        localStorage.setItem(KEY, JSON.stringify(Store.state));
      } catch (err) {
        console.error("Enregistrement impossible", err);
        saved = false;
      }
      listeners.forEach((fn) => fn(saved));
      return saved;
    },

    onChange(fn) {
      listeners.push(fn);
    },

    /** Détail de toutes les journées, gardé en mémoire tant que rien ne change. */
    results() {
      const { entries, missions, rules, settings } = Store.state;
      if (!cache) cache = Calc.compute(entries, missions, rules, settings);
      return cache;
    },

    /** Journées entre deux dates incluses, triées par date. */
    between(from, to) {
      return [...Store.results().values()]
        .filter((r) => r.entry.date >= from && r.entry.date <= to)
        .sort((a, b) => a.bounds.s - b.bounds.s);
    },

    mission(id) {
      return Store.state.missions.find((m) => m.id === id);
    },

    exportJson() {
      return JSON.stringify(Store.state, null, 2);
    },

    /** Lit une sauvegarde sans l'appliquer. Lève une erreur si ce n'en est pas une. */
    parseBackup(text) {
      const raw = JSON.parse(text);
      if (!raw || !Array.isArray(raw.entries) || !Array.isArray(raw.missions)) throw new Error("format");
      return clean(raw);
    },

    replace(state) {
      return Store.update(() => {
        Store.state = state;
      });
    },

    empty: () => clean(null),
  };

  // Garde deux onglets ouverts synchronisés.
  window.addEventListener("storage", (e) => {
    if (e.key !== KEY) return;
    Store.state = load();
    cache = null;
    listeners.forEach((fn) => fn(true));
  });

  window.Store = Store;
})();
