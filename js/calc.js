/*
 * Moteur de calcul de la paie.
 *
 * Aucun accès à la page ni au stockage : uniquement des fonctions pures, testées
 * dans tests/calc.test.js.
 *
 * Le temps est compté en minutes absolues depuis le 1er janvier 1970, en heure
 * « murale » (pas de fuseau ni de changement d'heure) : jour * 1440 + minute.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Calc = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const DAY = 1440;

  // ---------- Dates ----------

  /** "2026-03-14" -> nombre de jours depuis 1970. */
  function dayNum(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    return Date.UTC(y, m - 1, d) / 86400000;
  }

  function isoFromDay(n) {
    return new Date(n * 86400000).toISOString().slice(0, 10);
  }

  /** 0 = dimanche ... 6 = samedi (comme Date.getDay). */
  function weekday(n) {
    return (((n + 4) % 7) + 7) % 7;
  }

  /** Lundi de la semaine qui contient le jour n. */
  function weekStart(n) {
    return n - ((weekday(n) + 6) % 7);
  }

  /** Numéro de semaine ISO : celui du jeudi de la semaine. */
  function weekNumber(n) {
    const thursday = weekStart(n) + 3;
    const year = new Date(thursday * 86400000).getUTCFullYear();
    return Math.floor((thursday - dayNum(year + "-01-01")) / 7) + 1;
  }

  /** "21:30" -> 1290, ou null si l'heure est invalide. */
  function parseTime(text) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(text || "");
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2]);
    return h < 24 && min < 60 ? h * 60 + min : null;
  }

  function formatTime(minutes) {
    const m = ((minutes % DAY) + DAY) % DAY;
    return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
  }

  // ---------- Jours fériés français ----------

  const holidayCache = new Map();

  function easterDay(year) {
    const a = year % 19;
    const b = Math.floor(year / 100);
    const c = year % 100;
    const d = Math.floor(b / 4);
    const e = b % 4;
    const f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4);
    const k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31);
    const day = ((h + l - 7 * m + 114) % 31) + 1;
    return Date.UTC(year, month - 1, day) / 86400000;
  }

  function holidaysOf(year) {
    if (!holidayCache.has(year)) {
      const easter = easterDay(year);
      const fixed = (md) => dayNum(year + "-" + md);
      holidayCache.set(
        year,
        new Map([
          [fixed("01-01"), "Jour de l'an"],
          [easter + 1, "Lundi de Pâques"],
          [fixed("05-01"), "Fête du Travail"],
          [fixed("05-08"), "Victoire 1945"],
          [easter + 39, "Ascension"],
          [easter + 50, "Lundi de Pentecôte"],
          [fixed("07-14"), "Fête nationale"],
          [fixed("08-15"), "Assomption"],
          [fixed("11-01"), "Toussaint"],
          [fixed("11-11"), "Armistice 1918"],
          [fixed("12-25"), "Noël"],
        ])
      );
    }
    return holidayCache.get(year);
  }

  /** Nom du jour férié, ou null. */
  function holidayName(n) {
    return holidaysOf(new Date(n * 86400000).getUTCFullYear()).get(n) || null;
  }

  // ---------- Découpage d'une journée de travail ----------

  /**
   * Bornes absolues d'une journée : début, fin, début et fin de pause.
   * Une fin antérieure au début signifie que le travail se termine le lendemain.
   * Une pause sans heure précise est placée au milieu du poste.
   */
  function shiftBounds(entry) {
    const base = dayNum(entry.date) * DAY;
    const start = parseTime(entry.start);
    const end = parseTime(entry.end);
    const s = base + start;
    const e = base + end + (end <= start ? DAY : 0);
    const pause = Math.min(Math.max(0, entry.breakMin || 0), e - s);

    let bs;
    const given = parseTime(entry.breakStart);
    if (given === null) {
      bs = s + Math.floor((e - s - pause) / 2);
    } else {
      bs = base + given + (given < start ? DAY : 0);
      bs = Math.min(Math.max(bs, s), e - pause);
    }
    return { s, e, bs, be: bs + pause };
  }

  /**
   * Plages absolues où une majoration s'applique entre deux jours.
   * Une plage qui passe minuit appartient au jour où elle commence : « nuit du
   * vendredi » couvre donc aussi les premières heures du samedi.
   */
  function ruleWindows(rule, fromDay, toDay) {
    const start = rule.allDay ? 0 : parseTime(rule.start);
    let end = rule.allDay ? DAY : parseTime(rule.end);
    if (start === null || end === null) return [];
    if (end <= start) end += DAY;

    const windows = [];
    for (let d = fromDay - 1; d <= toDay; d++) {
      const iso = isoFromDay(d);
      if (rule.validFrom && iso < rule.validFrom) continue;
      if (rule.validTo && iso > rule.validTo) continue;
      const matches = rule.days.includes(weekday(d)) || (rule.holidays && holidayName(d) !== null);
      if (matches) windows.push([d * DAY + start, d * DAY + end]);
    }
    return windows;
  }

  /** Découpe le temps payé en morceaux homogènes : [{ from, to, rules }]. */
  function segments(entry, rules) {
    const { s, e, bs, be } = shiftBounds(entry);
    const firstDay = Math.floor(s / DAY);
    const lastDay = Math.floor((e - 1) / DAY);
    const active = rules.map((rule) => ({ rule, windows: ruleWindows(rule, firstDay, lastDay) }));

    const cuts = new Set([s, e, bs, be]);
    for (let d = firstDay + 1; d <= lastDay; d++) cuts.add(d * DAY);
    for (const { windows } of active) for (const w of windows) w.forEach((c) => cuts.add(c));
    const points = [...cuts].filter((c) => c >= s && c <= e).sort((a, b) => a - b);

    const out = [];
    for (let i = 0; i + 1 < points.length; i++) {
      const from = points[i];
      const to = points[i + 1];
      if (from >= bs && to <= be) continue; // pause non payée
      out.push({
        from,
        to,
        rules: active
          .filter(({ windows }) => windows.some(([a, b]) => a <= from && to <= b))
          .map(({ rule }) => rule),
      });
    }
    return out;
  }

  // ---------- Paie ----------

  function overlap(a1, a2, b1, b2) {
    return Math.max(0, Math.min(a2, b2) - Math.max(a1, b1));
  }

  function rulesForMission(rules, mission) {
    const excluded = (mission && mission.excludedRules) || [];
    return rules.filter((r) => r.enabled && !excluded.includes(r.id));
  }

  /**
   * Calcule chaque journée. Il faut passer toutes les journées à la fois : les
   * heures supplémentaires dépendent du cumul de la semaine, par mission.
   * Renvoie une Map id -> détail (montants non arrondis).
   */
  function compute(entries, missions, rules, settings) {
    const missionById = new Map(missions.map((m) => [m.id, m]));
    const weekCounters = new Map();
    const results = new Map();
    const sorted = entries
      .map((entry) => ({ entry, bounds: shiftBounds(entry) }))
      .sort((a, b) => a.bounds.s - b.bounds.s);

    for (const { entry, bounds } of sorted) {
      const mission = missionById.get(entry.missionId);
      const daily = entry.rateType === "day";
      const hourly = daily ? entry.rate / (entry.dayHours || 7) : entry.rate;
      const segs = segments(entry, rulesForMission(rules, mission));
      const gainPerHour = (r) => (r.valueType === "amount" ? r.value : (hourly * r.value) / 100);

      let minutes = 0;
      const bonuses = new Map();
      const ot = [0, 0];

      for (const seg of segs) {
        const len = seg.to - seg.from;
        minutes += len;

        let applied = seg.rules;
        if (!settings.stackRules && applied.length > 1) {
          applied = [applied.reduce((best, r) => (gainPerHour(r) > gainPerHour(best) ? r : best))];
        }
        seg.applied = applied;
        for (const r of applied) {
          const b = bonuses.get(r.id) || { id: r.id, name: r.name, minutes: 0, amount: 0 };
          b.minutes += len;
          b.amount += (len / 60) * gainPerHour(r);
          bonuses.set(r.id, b);
        }

        // Un forfait journée ne génère pas d'heures supplémentaires.
        if (settings.overtime.enabled && !daily) {
          const key = entry.missionId + "|" + weekStart(Math.floor(seg.from / DAY));
          const before = weekCounters.get(key) || 0;
          const t1 = settings.overtime.t1 * 60;
          const t2 = Math.max(t1, settings.overtime.t2 * 60);
          ot[0] += overlap(before, before + len, t1, t2);
          ot[1] += overlap(before, before + len, t2, Infinity);
          weekCounters.set(key, before + len);
        }
      }

      const base = daily ? entry.rate * (entry.halfDay ? 0.5 : 1) : (minutes / 60) * hourly;
      const ot1 = (((ot[0] / 60) * hourly) * settings.overtime.r1) / 100;
      const ot2 = (((ot[1] / 60) * hourly) * settings.overtime.r2) / 100;
      const bonusTotal = [...bonuses.values()].reduce((sum, b) => sum + b.amount, 0);
      const salary = base + bonusTotal + ot1 + ot2 + (entry.prime || 0);
      const ifm = !mission || mission.ifm ? (salary * settings.ifm) / 100 : 0;
      const iccp = !mission || mission.iccp ? ((salary + ifm) * settings.iccp) / 100 : 0;

      results.set(entry.id, {
        entry,
        bounds,
        segments: segs,
        minutes,
        base,
        bonuses: [...bonuses.values()],
        ot1: { minutes: ot[0], amount: ot1 },
        ot2: { minutes: ot[1], amount: ot2 },
        prime: entry.prime || 0,
        salary,
        ifm,
        iccp,
        gross: salary + ifm + iccp,
        meal: entry.meal || 0,
        transport: entry.transport || 0,
      });
    }
    return results;
  }

  function round2(x) {
    return Math.round((x + Number.EPSILON) * 100) / 100;
  }

  /**
   * Additionne des journées. Chaque ligne est arrondie au centime et les totaux
   * partent des lignes arrondies, pour que ce qui est affiché tombe juste.
   */
  function aggregate(results, settings) {
    const t = {
      count: 0, days: 0, minutes: 0, base: 0, prime: 0, ifm: 0, iccp: 0, meal: 0, transport: 0,
      ot1: { minutes: 0, amount: 0 }, ot2: { minutes: 0, amount: 0 }, bonuses: [],
    };
    const dates = new Set();
    const bonuses = new Map();

    for (const r of results) {
      t.count++;
      dates.add(r.entry.date);
      for (const k of ["minutes", "base", "prime", "ifm", "iccp", "meal", "transport"]) t[k] += r[k];
      for (const k of ["ot1", "ot2"]) {
        t[k].minutes += r[k].minutes;
        t[k].amount += r[k].amount;
      }
      for (const b of r.bonuses) {
        const sum = bonuses.get(b.id) || { id: b.id, name: b.name, minutes: 0, amount: 0 };
        sum.minutes += b.minutes;
        sum.amount += b.amount;
        bonuses.set(b.id, sum);
      }
    }

    t.days = dates.size;
    for (const k of ["base", "prime", "ifm", "iccp", "meal", "transport"]) t[k] = round2(t[k]);
    for (const k of ["ot1", "ot2"]) t[k].amount = round2(t[k].amount);
    t.bonuses = [...bonuses.values()].map((b) => ({ ...b, amount: round2(b.amount) }));

    const bonusTotal = t.bonuses.reduce((sum, b) => sum + b.amount, 0);
    t.salary = round2(t.base + bonusTotal + t.ot1.amount + t.ot2.amount + t.prime);
    t.gross = round2(t.salary + t.ifm + t.iccp);
    t.charges = round2((t.gross * settings.charges) / 100);
    t.tax = round2(((t.gross - t.charges) * settings.tax) / 100);
    t.allowances = round2(t.meal + t.transport);
    t.net = round2(t.gross - t.charges - t.tax + t.allowances);
    return t;
  }

  // ---------- Contrôles ----------

  /** Deux journées se chevauchent-elles ? */
  function overlaps(a, b) {
    const x = shiftBounds(a);
    const y = shiftBounds(b);
    return x.s < y.e && y.s < x.e;
  }

  /**
   * Repères du Code du travail : 10 h par jour, 48 h par semaine, 11 h de repos.
   * Toutes missions confondues.
   */
  function alerts(results) {
    const list = [...results].sort((a, b) => a.bounds.s - b.bounds.s);
    const perDay = new Map();
    const perWeek = new Map();
    const out = [];

    list.forEach((r, i) => {
      const day = dayNum(r.entry.date);
      perDay.set(day, (perDay.get(day) || 0) + r.minutes);
      perWeek.set(weekStart(day), (perWeek.get(weekStart(day)) || 0) + r.minutes);
      const prev = list[i - 1];
      if (prev && prev.entry.date !== r.entry.date) {
        const rest = r.bounds.s - prev.bounds.e;
        if (rest < 11 * 60) out.push({ type: "rest", day, minutes: Math.max(0, rest) });
      }
    });
    for (const [day, minutes] of perDay) if (minutes > 600) out.push({ type: "day", day, minutes });
    for (const [day, minutes] of perWeek) if (minutes > 2880) out.push({ type: "week", day, minutes });
    return out.sort((a, b) => b.day - a.day);
  }

  return {
    DAY, dayNum, isoFromDay, weekday, weekStart, weekNumber, parseTime, formatTime, holidayName,
    shiftBounds, segments, compute, aggregate, round2, overlaps, alerts,
  };
});
