/* Tests du moteur de calcul : ouvrir tests/index.html dans un navigateur. */
(function () {
  "use strict";
  const results = [];

  function test(name, fn) {
    try {
      fn();
      results.push({ name, ok: true });
    } catch (err) {
      results.push({ name, ok: false, message: err.message });
    }
  }
  function equal(actual, expected, label) {
    const same =
      typeof expected === "number" ? Math.abs(actual - expected) < 1e-6 : JSON.stringify(actual) === JSON.stringify(expected);
    if (!same) throw new Error((label ? label + " : " : "") + "attendu " + JSON.stringify(expected) + ", obtenu " + JSON.stringify(actual));
  }

  const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
  const settings = (over) => ({
    stackRules: true, ifm: 10, iccp: 10, charges: 22, tax: 0,
    overtime: { enabled: true, t1: 35, r1: 25, t2: 43, r2: 50 }, ...over,
  });
  const mission = (over) => ({ id: "m", ifm: true, iccp: true, excludedRules: [], ...over });
  const rule = (over) => ({
    id: "night", name: "Nuit", enabled: true, allDay: false, start: "21:00", end: "06:00",
    days: ALL_DAYS, holidays: false, valueType: "percent", value: 25, validFrom: "", validTo: "", ...over,
  });
  let n = 0;
  const entry = (over) => ({
    id: "e" + ++n, missionId: "m", date: "2026-03-10", start: "08:00", end: "16:00", breakMin: 0,
    breakStart: "", rateType: "hour", rate: 12, dayHours: 7, halfDay: false, meal: 0, transport: 0, prime: 0, ...over,
  });
  const one = (e, rules, s, m) => Calc.compute([e], [m || mission()], rules || [], s || settings()).get(e.id);

  // 2026-03-10 est un mardi.
  test("Journée simple à l'heure", () => {
    const r = one(entry({}));
    equal(r.minutes, 480);
    equal(r.base, 96);
  });

  test("La pause n'est pas payée", () => equal(one(entry({ breakMin: 45 })).base, 12 * 7.25));

  test("Poste qui passe minuit", () => {
    const r = one(entry({ start: "22:00", end: "06:00" }));
    equal(r.minutes, 480);
  });

  test("Seules les heures de nuit sont majorées", () => {
    const r = one(entry({ start: "17:00", end: "01:00" }), [rule()]);
    equal(r.bonuses[0].minutes, 240);
    equal(r.bonuses[0].amount, 4 * 12 * 0.25);
  });

  test("Poste du matin qui commence dans la nuit de la veille", () => {
    equal(one(entry({ start: "05:00", end: "13:00" }), [rule()]).bonuses[0].minutes, 60);
  });

  test("Majoration en euros par heure", () => {
    equal(one(entry({ start: "21:00", end: "23:00" }), [rule({ valueType: "amount", value: 1.5 })]).bonuses[0].amount, 3);
  });

  test("Pause placée à une heure précise dans la nuit", () => {
    const e = entry({ start: "17:00", end: "01:00", breakMin: 30, breakStart: "22:00" });
    equal(one(e, [rule()]).bonuses[0].minutes, 210);
  });

  test("Pause après minuit", () => {
    const e = entry({ start: "20:00", end: "04:00", breakMin: 30, breakStart: "01:00" });
    const b = Calc.shiftBounds(e);
    equal(b.bs - b.s, 300);
  });

  test("Pause sans heure : au milieu du poste", () => {
    const b = Calc.shiftBounds(entry({ breakMin: 60 }));
    equal(b.bs - b.s, 210);
  });

  test("Dimanche : seules les heures après minuit comptent", () => {
    const sunday = rule({ id: "sun", name: "Dimanche", allDay: true, days: [0], value: 100 });
    const r = one(entry({ date: "2026-03-14", start: "20:00", end: "04:00" }), [sunday]); // samedi soir
    equal(r.bonuses[0].minutes, 240);
  });

  test("Nuit du vendredi : couvre le samedi matin, pas le samedi soir", () => {
    const friday = rule({ days: [5] });
    equal(one(entry({ date: "2026-03-13", start: "22:00", end: "06:00" }), [friday]).bonuses[0].minutes, 480);
    equal(one(entry({ date: "2026-03-14", start: "22:00", end: "23:00" }), [friday]).bonuses.length, 0);
  });

  test("Jours fériés, dont ceux liés à Pâques", () => {
    const names = (iso) => Calc.holidayName(Calc.dayNum(iso));
    equal(names("2026-04-06"), "Lundi de Pâques");
    equal(names("2026-05-14"), "Ascension");
    equal(names("2026-05-25"), "Lundi de Pentecôte");
    equal(names("2025-04-21"), "Lundi de Pâques");
    equal(names("2026-04-07"), null);
    const holiday = rule({ allDay: true, days: [], holidays: true, value: 100 });
    equal(one(entry({ date: "2026-07-14" }), [holiday]).bonuses[0].amount, 96);
  });

  test("Cumul de majorations ou plus avantageuse seulement", () => {
    const sunday = rule({ id: "sun", name: "Dimanche", allDay: true, days: [0], value: 50 });
    const e = entry({ date: "2026-03-15", start: "21:00", end: "23:00" });
    const total = (s) => one(e, [rule(), sunday], s).bonuses.reduce((sum, b) => sum + b.amount, 0);
    equal(total(settings()), 24 * 0.75);
    equal(total(settings({ stackRules: false })), 24 * 0.5);
  });

  test("Majoration désactivée, exclue de la mission ou hors période", () => {
    const e = entry({ start: "21:00", end: "23:00" });
    equal(one(e, [rule({ enabled: false })]).bonuses.length, 0);
    equal(one(e, [rule()], null, mission({ excludedRules: ["night"] })).bonuses.length, 0);
    equal(one(e, [rule({ validFrom: "2026-03-11" })]).bonuses.length, 0);
    equal(one(e, [rule({ validTo: "2026-03-10" })]).bonuses.length, 1);
  });

  const week = (hours, count, over) =>
    Array.from({ length: count }, (_, i) =>
      entry({ date: Calc.isoFromDay(Calc.dayNum("2026-03-09") + i), start: "08:00", end: Calc.formatTime(480 + hours * 60), rate: 10, ...over })
    );
  const totals = (list, s, missions) => Calc.aggregate(Calc.compute(list, missions || [mission()], [], s || settings()).values(), s || settings());

  test("Heures supplémentaires : 25 % puis 50 %", () => {
    const t = totals(week(9, 5)); // 45 h
    equal(t.ot1.minutes, 480);
    equal(t.ot1.amount, 20);
    equal(t.ot2.minutes, 120);
    equal(t.ot2.amount, 10);
    equal(t.salary, 480);
  });

  test("Le compteur repart à zéro le lundi, même en plein poste de nuit", () => {
    const list = week(7, 5);
    list.push(entry({ date: "2026-03-15", start: "20:00", end: "04:00", rate: 10 })); // dimanche soir
    equal(totals(list).ot1.minutes, 240);
  });

  test("Heures supplémentaires comptées par mission", () => {
    const list = [...week(7, 5), entry({ missionId: "n", date: "2026-03-14" })];
    equal(totals(list, null, [mission(), mission({ id: "n" })]).ot1.minutes, 0);
  });

  test("L'ordre de saisie ne change pas le résultat", () => {
    const list = week(9, 5);
    equal(totals([...list].reverse()).salary, totals(list).salary);
  });

  test("Forfait journée, demi-journée et nuit", () => {
    const day = { rateType: "day", rate: 140, dayHours: 7 };
    equal(one(entry(day)).base, 140);
    equal(one(entry({ ...day, halfDay: true })).base, 70);
    equal(one(entry({ ...day, start: "21:00", end: "23:00" }), [rule()]).bonuses[0].amount, 2 * 20 * 0.25);
    equal(totals(week(10, 5, day)).ot1.minutes, 0);
  });

  test("IFM, congés payés, net et indemnités", () => {
    const t = totals([entry({ start: "08:00", end: "18:00", rate: 10, meal: 10, transport: 5 })]);
    equal(t.ifm, 10);
    equal(t.iccp, 11);
    equal(t.gross, 121);
    equal(t.charges, 26.62);
    equal(t.net, 109.38);
  });

  test("Mission sans IFM ni congés payés", () => {
    equal(totals([entry({})], null, [mission({ ifm: false, iccp: false })]).gross, 96);
  });

  test("Impôt à la source calculé après les cotisations", () => {
    const t = totals([entry({ start: "08:00", end: "18:00", rate: 10 })], settings({ ifm: 0, iccp: 0, charges: 20, tax: 5 }));
    equal(t.tax, 4);
    equal(t.net, 76);
  });

  test("Chevauchement de deux journées", () => {
    const a = entry({ start: "22:00", end: "06:00" });
    equal(Calc.overlaps(a, entry({ date: "2026-03-11", start: "05:00", end: "12:00" })), true);
    equal(Calc.overlaps(a, entry({ date: "2026-03-11", start: "06:00", end: "12:00" })), false);
  });

  test("Alertes : journée de plus de 10 h, semaine de plus de 48 h, repos", () => {
    const types = (list) => Calc.alerts(Calc.compute(list, [mission()], [], settings()).values()).map((a) => a.type).sort();
    equal(types(week(10, 4)), []);
    equal(types(week(11, 1)), ["day"]);
    equal(types(week(10, 5)), ["week"]);
    equal(types([entry({ start: "14:00", end: "22:00" }), entry({ date: "2026-03-11", start: "06:00", end: "12:00" })]), ["rest"]);
  });

  test("Semaines ISO", () => {
    equal(Calc.weekNumber(Calc.dayNum("2026-01-01")), 1);
    equal(Calc.weekNumber(Calc.dayNum("2027-01-01")), 53);
    equal(Calc.isoFromDay(Calc.weekStart(Calc.dayNum("2026-03-15"))), "2026-03-09");
  });

  const failed = results.filter((r) => !r.ok);
  window.testResults = { total: results.length, failed };
  const summary = document.createElement("h1");
  summary.textContent = failed.length ? failed.length + " échec(s) sur " + results.length : results.length + " tests réussis";
  const list = document.createElement("ul");
  for (const r of results) {
    const li = document.createElement("li");
    li.textContent = (r.ok ? "OK : " : "ÉCHEC : ") + r.name + (r.message ? " (" + r.message + ")" : "");
    li.style.color = r.ok ? "inherit" : "#b3261e";
    list.append(li);
  }
  document.body.append(summary, list);
})();
