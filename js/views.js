/* Les cinq écrans : accueil, heures, bilan, tarifs, réglages. */
(function () {
  "use strict";

  const {
    h, icon, money, number, dur, dateLong, dateShort, dateNumeric, monthLong, monthShort, capital, localIso, today,
    parseNumber, field, numberInput, check, segmented, confirmBox, toast, download,
  } = UI;
  const { entryForm, missionForm, ruleForm, ruleValue, ruleWhen, RULE_MODELS, shiftBar } = Forms;

  // État d'affichage, non enregistré.
  const ui = { month: today().slice(0, 7), day: today(), period: "month", cursor: today() };

  const monthStart = (month) => month + "-01";
  const monthEnd = (month) => {
    const [y, m] = month.split("-").map(Number);
    return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  };
  const shiftMonth = (month, by) => {
    const [y, m] = month.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
  };
  const weekOf = (iso) => {
    const start = Calc.weekStart(Calc.dayNum(iso));
    return [Calc.isoFromDay(start), Calc.isoFromDay(start + 6)];
  };
  const totalsOf = (list) => Calc.aggregate(list, Store.state.settings);
  const plural = (n, word) => n + " " + word + (n > 1 ? "s" : "");
  const dot = (mission) => h("i.dot", { style: { background: mission ? mission.color : "currentColor" } });
  const link = (href, text) => h("a.btn", { href }, text);

  const card = (title, ...children) => h("section.card", null, title ? h("h2", null, title) : null, children);

  function meter(value, max, label) {
    const pct = max ? Math.min(100, (value / max) * 100) : 0;
    return h("div.meter", { role: "img", "aria-label": label }, h("i", { style: { width: pct + "%" } }));
  }

  function entryRow(result, showDate) {
    const { entry } = result;
    const mission = Store.mission(entry.missionId);
    return h("button.row", { type: "button", onclick: () => entryForm(entry) },
      dot(mission),
      h("span.row-main", null,
        h("strong", null, showDate ? capital(dateShort(entry.date)) : mission.name),
        h("small", null, entry.start + " à " + entry.end + (showDate ? ", " + mission.name : "") + (entry.note ? " · " + entry.note : ""))),
      h("span.row-end", null, h("strong", null, dur(result.minutes)), h("small", null, money(result.salary))));
  }

  function alertText(a) {
    const iso = Calc.isoFromDay(a.day);
    if (a.type === "day") return capital(dateLong(iso)) + " : " + dur(a.minutes) + " de travail. La limite habituelle est de 10 h par jour.";
    if (a.type === "week") return "Semaine du " + dateShort(iso) + " : " + dur(a.minutes) + " de travail. La limite est de 48 h par semaine.";
    return capital(dateLong(iso)) + " : seulement " + dur(a.minutes) + " de repos avant ce poste, au lieu de 11 h.";
  }
  function alertList(from, to) {
    const found = Calc.alerts(Store.results().values())
      .filter((a) => {
        const iso = Calc.isoFromDay(a.day);
        return (a.type === "week" ? Calc.isoFromDay(a.day + 6) : iso) >= from && iso <= to;
      })
      .map((a) => h("li", null, alertText(a)));
    return found.length ? h("div.notice", null, icon("alert"), h("ul", null, found)) : null;
  }

  // ---------- Pointeuse ----------

  const timerPause = (t, now) => t.pauses.reduce((sum, [a, b]) => sum + b - a, 0) + (t.pausedAt ? now - t.pausedAt : 0);

  function stopTimer() {
    const t = Store.state.timer;
    const now = Date.now();
    const pauses = t.pausedAt ? [...t.pauses, [t.pausedAt, now]] : t.pauses;
    if (now - t.start < 60000) {
      Store.update((s) => { s.timer = null; });
      toast("Moins d'une minute : rien n'a été enregistré.");
      return;
    }
    const clock = (ms) => new Date(ms).toTimeString().slice(0, 5);
    entryForm({
      missionId: t.missionId, date: localIso(new Date(t.start)), start: clock(t.start), end: clock(now),
      breakMin: Math.round(timerPause(t, now) / 60000), breakStart: pauses.length === 1 ? clock(pauses[0][0]) : "",
    }, { fromTimer: true, keepTimes: true });
    if (now - t.start > 24 * 3600000) toast("La pointeuse tourne depuis plus de 24 h : vérifiez l'heure de fin.");
  }

  function timerCard() {
    const { timer, missions } = Store.state;
    const active = missions.filter((m) => !m.archived);
    if (!timer) {
      const select = h("select", { "aria-label": "Mission à pointer" }, active.map((m) => h("option", { value: m.id }, m.name)));
      const last = [...Store.results().values()].sort((a, b) => b.bounds.s - a.bounds.s)[0];
      if (last && active.some((m) => m.id === last.entry.missionId)) select.value = last.entry.missionId;
      return h("section.vest", null,
        h("h2", null, "Pointeuse"),
        h("p", null, "Vous commencez maintenant ? Lancez le compteur, il remplira la journée à l'arrivée."),
        h("div.actions", null, active.length > 1 ? select : null,
          h("button.btn.hi", {
            type: "button", disabled: !active.length,
            onclick: () => Store.update((s) => { s.timer = { missionId: select.value, start: Date.now(), pausedAt: null, pauses: [] }; }),
          }, "Commencer ma journée")));
    }

    const clock = h("div.clock");
    const tick = () => {
      const now = Date.now();
      const sec = Math.max(0, Math.floor((now - timer.start - timerPause(timer, now)) / 1000));
      clock.textContent = [Math.floor(sec / 3600), Math.floor(sec / 60) % 60, sec % 60].map((n) => String(n).padStart(2, "0")).join(":");
    };
    tick();
    const interval = setInterval(() => (clock.isConnected ? tick() : clearInterval(interval)), 1000);
    const toggle = () => Store.update((s) => {
      const t = s.timer;
      if (t.pausedAt) t.pauses.push([t.pausedAt, Date.now()]);
      t.pausedAt = t.pausedAt ? null : Date.now();
    });
    return h("section.vest", null,
      h("h2", null, timer.pausedAt ? "En pause" : "Journée en cours"),
      clock,
      h("p", null, Store.mission(timer.missionId).name + ", depuis " + new Date(timer.start).toTimeString().slice(0, 5)),
      h("div.actions", null,
        h("button.btn", { type: "button", onclick: toggle }, timer.pausedAt ? "Reprendre" : "Pause"),
        h("button.btn.hi", { type: "button", onclick: stopTimer }, "Terminer ma journée"),
        h("button.btn.ghost", {
          type: "button",
          onclick: () => Store.update((s) => { s.timer = null; }) && toast("Pointage annulé", () => Store.update((s) => { s.timer = timer; })),
        }, "Annuler")));
  }

  // ---------- Accueil ----------

  function home() {
    const { missions, rules, entries, settings, lastBackup } = Store.state;

    if (!missions.length || !entries.length) {
      const step = (done, title, text, action) =>
        h("li", { class: done ? "done" : null }, h("div", null, h("strong", null, title + (done ? " (fait)" : "")), h("p", null, text)), action);
      return [
        h("h1", null, "Vos heures, votre paie"),
        h("section.card", null,
          h("p", null, "Notez vos heures chaque jour : l'application calcule votre paie estimée, majorations comprises. Trois étapes pour commencer."),
          h("ol.steps", null,
            step(missions.length > 0, "Créez votre mission", "L'entreprise, votre tarif à l'heure ou à la journée, vos horaires habituels.",
              h("button.btn", { type: "button", class: missions.length ? null : "primary", onclick: () => missionForm(null) }, missions.length ? "Ajouter une autre" : "Créer ma mission")),
            step(rules.length > 0, "Ajoutez vos majorations", "Nuit, dimanche, jours fériés : avec les taux de votre contrat.",
              h("button.btn", { type: "button", class: missions.length && !rules.length ? "primary" : null, onclick: () => (rules.length ? (location.hash = "tarifs") : ruleForm({ ...RULE_MODELS[0] })) }, rules.length ? "Voir" : "Définir mes heures de nuit")),
            step(false, "Saisissez votre première journée", "L'heure de début, l'heure de fin, la pause. C'est tout.",
              h("button.btn", { type: "button", class: missions.length && rules.length ? "primary" : null, onclick: () => entryForm(null) }, "Ajouter mes heures")))),
        missions.length ? timerCard() : null,
        h("p.hint", null, "Vous avez déjà une sauvegarde ? ", h("a", { href: "#reglages" }, "Restaurez-la dans les réglages"), "."),
      ];
    }

    const now = today();
    const month = now.slice(0, 7);
    const t = totalsOf(Store.between(monthStart(month), monthEnd(month)));
    const [ws, we] = weekOf(now);
    const week = totalsOf(Store.between(ws, we));
    const extraMinutes = week.ot1.minutes + week.ot2.minutes;
    const recent = Store.between("0000", now).reverse().slice(0, 5);
    const ending = missions.filter((m) => !m.archived && m.to && m.to >= now && Calc.dayNum(m.to) - Calc.dayNum(now) <= 7);
    const backupDue = entries.length >= 5 && (!lastBackup || Date.now() - lastBackup > 30 * 86400000);

    return [
      h("h1", null, capital(dateLong(now))),
      h("div.columns", null,
        h("div.stack", null,
          timerCard(),
          h("section.card", null,
            h("h2", null, "Net estimé en " + monthLong(now)),
            h("p.figure", null, money(t.net)),
            h("p.muted", null, money(t.gross) + " brut, " + dur(t.minutes) + " sur " + plural(t.days, "jour")),
            settings.goal
              ? h("div.goal", null, meter(t.net, settings.goal, "Objectif du mois"),
                  h("p.hint", null, t.net >= settings.goal ? "Objectif de " + money(settings.goal) + " atteint." : "Encore " + money(settings.goal - t.net) + " pour atteindre " + money(settings.goal) + "."))
              : null),
          h("section.card", null,
            h("h2", null, "Cette semaine"),
            h("p.figure.small", null, dur(week.minutes)),
            settings.overtime.enabled
              ? [meter(week.minutes, settings.overtime.t1 * 60, "Heures de la semaine"),
                 h("p.hint", null, extraMinutes
                   ? "Dont " + dur(extraMinutes) + " supplémentaires, soit " + money(week.ot1.amount + week.ot2.amount) + " de plus."
                   : "Heures supplémentaires à partir de " + number(settings.overtime.t1) + " h par mission.")]
              : null)),
        h("div.stack", null,
          alertList(ws, we),
          ending.map((m) => h("p.notice", null, icon("calendar"), h("span", null, m.name + " : fin du contrat le " + dateLong(m.to) + "."))),
          backupDue
            ? h("p.notice", null, icon("alert"), h("span", null, "Vos données ne sont que sur cet appareil. ", h("a", { href: "#reglages" }, "Faites une sauvegarde"), "."))
            : null,
          h("section.card", null, h("h2", null, "Dernières journées"), h("div.rows", null, recent.length ? recent.map((r) => entryRow(r, true)) : h("p.muted", null, "Aucune journée passée.")),
            link("#heures", "Voir le calendrier")))),
    ];
  }

  // ---------- Heures ----------

  function pager(label, onmove, isNow, onnow) {
    return h("div.pager", null,
      h("button.icon-btn", { type: "button", "aria-label": "Précédent", onclick: () => onmove(-1) }, icon("left")),
      h("h2", { "aria-live": "polite" }, label),
      h("button.icon-btn", { type: "button", "aria-label": "Suivant", onclick: () => onmove(1) }, icon("right")),
      isNow ? null : h("button.btn.small", { type: "button", onclick: onnow }, "Aujourd'hui"));
  }

  function hours() {
    const first = monthStart(ui.month);
    const last = monthEnd(ui.month);
    const list = Store.between(first, last);
    const byDay = Map.groupBy ? Map.groupBy(list, (r) => r.entry.date) : list.reduce((map, r) => map.set(r.entry.date, [...(map.get(r.entry.date) || []), r]), new Map());
    const go = (month) => {
      ui.month = month;
      ui.day = today().startsWith(month) ? today() : monthStart(month);
      App.render();
    };

    const cells = [];
    const startDay = Calc.weekStart(Calc.dayNum(first));
    const endDay = Calc.weekStart(Calc.dayNum(last)) + 6;
    for (let d = startDay; d <= endDay; d++) {
      const iso = Calc.isoFromDay(d);
      if (!iso.startsWith(ui.month)) {
        cells.push(h("span.day.out", null));
        continue;
      }
      const items = byDay.get(iso) || [];
      const minutes = items.reduce((sum, r) => sum + r.minutes, 0);
      const holiday = Calc.holidayName(d);
      cells.push(h("button.day", {
        type: "button",
        class: [iso === today() && "today", iso === ui.day && "selected", holiday && "holiday", minutes && "worked"].filter(Boolean).join(" ") || null,
        "aria-pressed": iso === ui.day ? "true" : "false",
        "aria-label": dateLong(iso) + (holiday ? ", " + holiday : "") + (minutes ? ", " + dur(minutes) : ""),
        onclick: () => { ui.day = iso; App.render(); },
      },
        h("span.num", null, String(Number(iso.slice(8)))),
        minutes ? h("span.h", null, dur(minutes).replace(" h ", "h").replace(" h", "h")) : null,
        h("span.dots", null, [...new Set(items.map((r) => r.entry.missionId))].slice(0, 3).map((id) => dot(Store.mission(id))))));
    }

    const selected = byDay.get(ui.day) || [];
    const holiday = Calc.holidayName(Calc.dayNum(ui.day));
    const weeks = [];
    for (let d = startDay; d <= endDay; d += 7) {
      const from = Calc.isoFromDay(d);
      const to = Calc.isoFromDay(d + 6);
      const t = totalsOf(Store.between(from, to));
      if (t.count) weeks.push([d, from, t]);
    }

    return [
      h("h1", null, "Mes heures"),
      h("div.columns", null,
        h("section.card", null,
          pager(capital(monthLong(first)), (by) => go(shiftMonth(ui.month, by)), ui.month === today().slice(0, 7), () => go(today().slice(0, 7))),
          h("div.calendar", null, ["lun", "mar", "mer", "jeu", "ven", "sam", "dim"].map((d) => h("span.dow", null, d)), cells)),
        h("div.stack", null,
          h("section.card", null,
            h("h2", null, capital(dateLong(ui.day))),
            holiday ? h("p.muted", null, "Jour férié : " + holiday) : null,
            selected.length
              ? selected.map((r) => h("div.day-detail", null, entryRow(r, false), shiftBar(r)))
              : h("p.muted", null, "Aucune heure saisie ce jour-là."),
            h("button.btn.primary", { type: "button", onclick: () => entryForm({ date: ui.day }) }, selected.length ? "Ajouter un autre poste" : "Ajouter mes heures")),
          alertList(first, last),
          weeks.length
            ? h("section.card", null, h("h2", null, "Par semaine"),
                h("table", null,
                  h("thead", null, h("tr", null, h("th", null, "Semaine"), h("th.n", null, "Heures"), h("th.n", null, "Dont sup."), h("th.n", null, "Brut total"))),
                  h("tbody", null, weeks.map(([d, from, t]) => h("tr", null,
                    h("td", null, "S" + Calc.weekNumber(d) + ", du " + dateShort(from).replace(/^\S+ /, "")),
                    h("td.n", null, dur(t.minutes)), h("td.n", null, t.ot1.minutes + t.ot2.minutes ? dur(t.ot1.minutes + t.ot2.minutes) : "0 h"), h("td.n", null, money(t.gross)))))))
            : null)),
    ];
  }

  // ---------- Bilan ----------

  function periodRange() {
    if (ui.period === "week") {
      const [from, to] = weekOf(ui.cursor);
      return { from, to, label: "Semaine " + Calc.weekNumber(Calc.dayNum(from)) + ", du " + dateNumeric(from).slice(0, 5) + " au " + dateNumeric(to).slice(0, 5) };
    }
    if (ui.period === "year") {
      const y = ui.cursor.slice(0, 4);
      return { from: y + "-01-01", to: y + "-12-31", label: "Année " + y };
    }
    const m = ui.cursor.slice(0, 7);
    return { from: monthStart(m), to: monthEnd(m), label: capital(monthLong(monthStart(m))) };
  }

  function movePeriod(by) {
    if (ui.period === "week") ui.cursor = Calc.isoFromDay(Calc.dayNum(ui.cursor) + 7 * by);
    else ui.cursor = monthStart(shiftMonth(ui.cursor.slice(0, 7), ui.period === "year" ? 12 * by : by));
    App.render();
  }

  function payTable(t) {
    const { settings } = Store.state;
    const row = (label, qty, amount, cls) => h("tr", { class: cls }, h("td", null, label), h("td.n", null, qty || ""), h("td.n", null, money(amount)));
    const opt = (value, ...args) => (value ? row(...args) : null);
    return h("table.pay", null,
      h("tbody", null,
        row("Salaire de base", dur(t.minutes), t.base),
        t.bonuses.map((b) => row(b.name, dur(b.minutes), b.amount)),
        opt(t.ot1.minutes, "Heures sup. à " + number(settings.overtime.r1) + " %", dur(t.ot1.minutes), t.ot1.amount),
        opt(t.ot2.minutes, "Heures sup. à " + number(settings.overtime.r2) + " %", dur(t.ot2.minutes), t.ot2.amount),
        opt(t.prime, "Primes", "", t.prime),
        opt(t.ifm, "Indemnité de fin de mission", number(settings.ifm) + " %", t.ifm),
        opt(t.iccp, "Congés payés", number(settings.iccp) + " %", t.iccp),
        row("Total brut", "", t.gross, "sum"),
        row("Cotisations estimées", number(settings.charges) + " %", -t.charges),
        opt(t.tax, "Impôt à la source", number(settings.tax) + " %", -t.tax),
        opt(t.meal, "Paniers repas", "", t.meal),
        opt(t.transport, "Transport", "", t.transport),
        row("Net estimé", "", t.net, "sum net")));
  }

  function payslipCard(month, t) {
    const current = Store.state.payslips[month] || { net: null, advance: 0 };
    const net = numberInput(current.net === null ? "" : current.net, "€");
    const advance = numberInput(current.advance || "", "€", { placeholder: "0" });
    const out = h("div", { "aria-live": "polite" });
    const show = () => {
      const p = Store.state.payslips[month] || { net: null, advance: 0 };
      const lines = [];
      if (p.net !== null) {
        const gap = Calc.round2(p.net - t.net);
        lines.push(h("p", { class: gap < -t.net * 0.02 ? "notice" : "muted" },
          gap < -t.net * 0.02 ? icon("alert") : null,
          h("span", null, gap === 0 ? "La fiche de paie correspond à l'estimation."
            : "La fiche de paie est " + (gap > 0 ? "supérieure" : "inférieure") + " de " + money(Math.abs(gap)) + " à l'estimation." +
              (gap < -t.net * 0.02 ? " Comparez les lignes ci-dessus avec votre fiche avant de contacter l'agence." : ""))));
      }
      if (p.advance) lines.push(h("p", null, "Reste à recevoir : ", h("strong", null, money(Math.max(0, (p.net === null ? t.net : p.net) - p.advance)))));
      out.replaceChildren(...lines);
    };
    const save = () => {
      const n = parseNumber(net.querySelector("input").value, null);
      const a = parseNumber(advance.querySelector("input").value);
      if (Number.isNaN(n) || Number.isNaN(a)) {
        toast("Ce montant n'est pas un nombre valide.");
        return;
      }
      App.quietly(() => Store.update((s) => { s.payslips[month] = { net: n, advance: a }; }));
      show();
    };
    net.addEventListener("change", save);
    advance.addEventListener("change", save);
    show();
    return h("section.card.no-print", null, h("h2", null, "Comparer avec ma fiche de paie"),
      h("div.grid2", null, field("Net sur la fiche de paie", net, "Avant déduction des acomptes"), field("Acomptes déjà reçus", advance)), out);
  }

  function yearChart(year) {
    const months = Array.from({ length: 12 }, (_, i) => {
      const month = year + "-" + String(i + 1).padStart(2, "0");
      return { month, t: totalsOf(Store.between(monthStart(month), monthEnd(month))) };
    });
    const top = Math.max(...months.map((m) => m.t.net));
    const open = (month) => { ui.period = "month"; ui.cursor = monthStart(month); App.render(); };
    // Graduation ronde : 1, 2, 2,5 ou 5 fois une puissance de dix.
    const raw = top / 4 || 1;
    const power = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].find((k) => k * power >= raw) * power;
    const max = step * Math.ceil(top / step || 1);
    const ticks = [];
    for (let v = 0; v <= max + step / 2; v += step) ticks.push(v);

    return h("section.card", null, h("h2", null, "Net estimé par mois"),
      top > 0
        ? h("div.chart.no-print", null,
            ticks.map((v) => h("div.gridline", { style: { bottom: (v / max) * 100 + "%" } }, h("span", null, number(v) + " €"))),
            h("div.bars", null, months.map(({ month, t }) =>
              h("button.col", { type: "button", disabled: !t.count, "aria-label": monthLong(month + "-01") + " : " + money(t.net), onclick: () => open(month) },
                h("i", { style: { height: (t.net / max) * 100 + "%" } },
                  t.net === top ? h("b", null, number(Math.round(t.net)) + " €") : null),
                h("span.tip", null, h("strong", null, money(t.net)), capital(monthLong(month + "-01")), h("br"), dur(t.minutes)),
                h("span.x", null, monthShort(month + "-01").slice(0, 1).toUpperCase())))))
        : null,
      h("table", null,
        h("thead", null, h("tr", null, h("th", null, "Mois"), h("th.n", null, "Heures"), h("th.n", null, "Brut"), h("th.n", null, "Net estimé"))),
        h("tbody", null, months.filter((m) => m.t.count).map(({ month, t }) => h("tr", null,
          h("td", null, capital(monthLong(month + "-01").replace(/ \d+$/, ""))), h("td.n", null, dur(t.minutes)), h("td.n", null, money(t.gross)), h("td.n", null, money(t.net)))))));
  }

  function csv(list) {
    const n = (x) => number(Calc.round2(x)).replace(/\s/g, "");
    // Une apostrophe devant =, +, - ou @ empêche un tableur d'exécuter le texte comme une formule.
    const text = (s) => '"' + String(s).replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""') + '"';
    const head = ["Date", "Mission", "Agence", "Début", "Fin", "Pause (min)", "Heures", "Tarif", "Type de tarif", "Base", "Majorations",
      "Heures sup.", "Montant heures sup.", "Prime", "Salaire brut", "IFM", "Congés payés", "Total brut", "Panier", "Transport", "Note"];
    const lines = list.map((r) => {
      const e = r.entry;
      const m = Store.mission(e.missionId);
      return [dateNumeric(e.date), text(m.name), text(m.agency), e.start, e.end, e.breakMin, n(r.minutes / 60), n(e.rate), e.rateType === "day" ? "Journée" : "Heure",
        n(r.base), n(r.bonuses.reduce((s, b) => s + b.amount, 0)), n((r.ot1.minutes + r.ot2.minutes) / 60), n(r.ot1.amount + r.ot2.amount), n(r.prime),
        n(r.salary), n(r.ifm), n(r.iccp), n(r.gross), n(r.meal), n(r.transport), text(e.note)].join(";");
    });
    return "﻿" + [head.join(";"), ...lines].join("\r\n");
  }

  async function share(list, label) {
    const t = totalsOf(list);
    const lines = list.map((r) => capital(dateShort(r.entry.date)) + " : " + r.entry.start + " à " + r.entry.end +
      (r.entry.breakMin ? " (pause " + r.entry.breakMin + " min)" : "") + ", " + dur(r.minutes) + ", " + Store.mission(r.entry.missionId).name);
    const text = ["Relevé d'heures, " + label, ...lines, "Total : " + dur(t.minutes)].join("\n");
    try {
      if (navigator.share) await navigator.share({ title: "Relevé d'heures", text });
      else {
        await navigator.clipboard.writeText(text);
        toast("Relevé copié : collez-le dans un message.");
      }
    } catch (err) {
      if (err.name !== "AbortError") toast("Le partage n'a pas fonctionné sur ce navigateur.");
    }
  }

  function report() {
    const { from, to, label } = periodRange();
    const list = Store.between(from, to);
    const t = totalsOf(list);
    const missions = Store.state.missions.map((m) => [m, list.filter((r) => r.entry.missionId === m.id)]).filter(([, l]) => l.length);
    const now = today();

    return [
      h("h1", null, "Bilan"),
      h("div.toolbar.no-print", null,
        segmented("period", "Période", [["week", "Semaine"], ["month", "Mois"], ["year", "Année"]], ui.period, (v) => { ui.period = v; App.render(); })),
      pager(label, movePeriod, now >= from && now <= to, () => { ui.cursor = today(); App.render(); }),
      !list.length
        ? card(null, h("p.muted", null, "Aucune heure saisie sur cette période."), h("button.btn.primary", { type: "button", onclick: () => entryForm(now >= from && now <= to ? null : { date: from }) }, "Ajouter mes heures"))
        : [
            h("div.columns", null,
              h("div.stack", null,
                h("section.card", null,
                  h("p.figure", null, money(t.net)),
                  h("p.muted", null, "net estimé pour " + dur(t.minutes) + " sur " + plural(t.days, "jour")),
                  payTable(t),
                  h("p.hint", null, "Estimation. Seule votre fiche de paie fait foi : les cotisations exactes dépendent de votre contrat."))),
              h("div.stack", null,
                ui.period === "month" ? payslipCard(from.slice(0, 7), t) : null,
                ui.period === "year" ? yearChart(from.slice(0, 4)) : null,
                missions.length > 1
                  ? card("Par mission", h("table", null, h("tbody", null, missions.map(([m, l]) => {
                      const mt = totalsOf(l);
                      return h("tr", null, h("td", null, dot(m), " " + m.name), h("td.n", null, dur(mt.minutes)), h("td.n", null, money(mt.gross) + " brut"));
                    }))))
                  : null,
                h("section.card.no-print", null, h("h2", null, "Garder ou envoyer"),
                  h("div.actions", null,
                    ui.period === "year" ? null : h("button.btn", { type: "button", onclick: () => share(list, label.toLowerCase()) }, "Partager le relevé"),
                    h("button.btn", { type: "button", onclick: () => window.print() }, "Imprimer ou PDF"),
                    h("button.btn", { type: "button", onclick: () => download("heures-" + from + "-" + to + ".csv", "text/csv;charset=utf-8", csv(list)) }, "Tableur (CSV)"))))),
            ui.period === "year" ? null : h("section.card", null, h("h2", null, "Détail des journées"), h("div.scroll", null,
              h("table", null,
                h("thead", null, h("tr", null, ["Date", "Mission", "Horaires"].map((x) => h("th", null, x)), ["Pause", "Heures", "Salaire brut"].map((x) => h("th.n", null, x)))),
                h("tbody", null, list.map((r) => h("tr", null,
                  h("td", null, capital(dateShort(r.entry.date))), h("td", null, Store.mission(r.entry.missionId).name), h("td", null, r.entry.start + " à " + r.entry.end),
                  h("td.n", null, r.entry.breakMin ? r.entry.breakMin + " min" : "0"), h("td.n", null, dur(r.minutes)), h("td.n", null, money(r.salary)))))))),
          ],
    ];
  }

  // ---------- Tarifs ----------

  function rates() {
    const { missions, rules, settings, entries } = Store.state;
    const free = RULE_MODELS.filter((m) => !rules.some((r) => r.name.toLowerCase() === m.name.toLowerCase()));
    const missionRow = (m) => h("button.row", { type: "button", onclick: () => missionForm(m) },
      dot(m),
      h("span.row-main", null, h("strong", null, m.name), h("small", null, [m.agency, m.archived ? "terminée" : "", plural(entries.filter((e) => e.missionId === m.id).length, "journée")].filter(Boolean).join(", "))),
      h("span.row-end", null, h("strong", null, money(m.rate)), h("small", null, m.rateType === "day" ? "par jour" : "par heure")));
    const sorted = [...missions].sort((a, b) => a.archived - b.archived);

    return [
      h("h1", null, "Tarifs"),
      h("div.columns", null,
        h("section.card", null, h("h2", null, "Mes missions"),
          h("div.rows", null, sorted.length ? sorted.map(missionRow) : h("p.muted", null, "Une mission, c'est une entreprise et un tarif.")),
          h("button.btn", { type: "button", class: missions.length ? null : "primary", onclick: () => missionForm(null) }, "Nouvelle mission")),
        h("section.card", null, h("h2", null, "Mes majorations"),
          h("div.rows", null, rules.length
            ? rules.map((r) => h("button.row", { type: "button", class: r.enabled ? null : "off", onclick: () => ruleForm(r) },
                h("span.row-main", null, h("strong", null, r.name), h("small", null, capital(ruleWhen(r)) + (r.enabled ? "" : " (désactivée)"))),
                h("span.row-end", null, h("strong", null, ruleValue(r)))))
            : h("p.muted", null, "Les heures mieux payées : nuit, dimanche, jours fériés… Reprenez les taux de votre contrat.")),
          free.length ? h("div.actions", null, free.map((m) => h("button.btn.small", { type: "button", onclick: () => ruleForm({ ...m }) }, icon("plus"), m.name))) : null,
          h("button.btn", { type: "button", onclick: () => ruleForm(null) }, "Majoration personnalisée"),
          rules.length > 1
            ? h("div.field", null, h("span.label", null, "Quand plusieurs majorations tombent sur la même heure"),
                segmented("stack", "Cumul des majorations", [["yes", "Les additionner"], ["no", "Garder la meilleure"]], settings.stackRules ? "yes" : "no",
                  (v) => Store.update((s) => { s.settings.stackRules = v === "yes"; })))
            : null)),
    ];
  }

  // ---------- Réglages ----------

  function settingsView() {
    const { settings } = Store.state;
    const set = (fn) => App.quietly(() => Store.update((s) => fn(s.settings)));

    const setting = (label, value, unit, max, apply, hint) => {
      const wrap = numberInput(value, unit);
      const input = wrap.querySelector("input");
      let last = input.value;
      input.addEventListener("change", () => {
        const n = parseNumber(input.value);
        if (Number.isNaN(n) || n > max) {
          input.value = last;
          toast("Indiquez un nombre entre 0 et " + number(max) + ".");
          return;
        }
        last = input.value;
        set((s) => apply(s, n));
        toast("Réglage enregistré");
      });
      return field(label, wrap, hint);
    };

    const file = h("input", {
      type: "file", accept: ".json,application/json", hidden: true,
      onchange: async () => {
        const [f] = file.files;
        file.value = "";
        if (!f) return;
        let data;
        try {
          data = Store.parseBackup(await f.text());
        } catch (err) {
          toast("Ce fichier n'est pas une sauvegarde de l'application.");
          return;
        }
        confirmBox("Restaurer cette sauvegarde ?", "Elle contient " + plural(data.entries.length, "journée") + " et " + plural(data.missions.length, "mission") + ". Elle remplacera tout ce qui est enregistré sur cet appareil.", "Remplacer mes données", () => {
          const before = Store.state;
          Store.replace(data);
          toast("Sauvegarde restaurée", () => Store.replace(before));
        });
      },
    });

    return [
      h("h1", null, "Réglages"),
      h("div.columns", null,
        h("div.stack", null,
          card("Heures supplémentaires",
            check("Compter les heures supplémentaires", settings.overtime.enabled, { onchange: (e) => set((s) => { s.overtime.enabled = e.target.checked; }) }),
            h("div.grid2", null,
              setting("1er palier, au-delà de", settings.overtime.t1, "h", 168, (s, n) => { s.overtime.t1 = n; }),
              setting("Majoration", settings.overtime.r1, "%", 500, (s, n) => { s.overtime.r1 = n; }),
              setting("2e palier, au-delà de", settings.overtime.t2, "h", 168, (s, n) => { s.overtime.t2 = n; }),
              setting("Majoration", settings.overtime.r2, "%", 500, (s, n) => { s.overtime.r2 = n; })),
            h("p.hint", null, "Comptées du lundi au dimanche, pour chaque mission. Les journées au forfait n'en génèrent pas.")),
          card("Indemnités et net",
            h("div.grid2", null,
              setting("Fin de mission (IFM)", settings.ifm, "%", 100, (s, n) => { s.ifm = n; }),
              setting("Congés payés (ICCP)", settings.iccp, "%", 100, (s, n) => { s.iccp = n; }),
              setting("Cotisations salariales", settings.charges, "%", 100, (s, n) => { s.charges = n; }, "Environ 22 %. Ajustez avec une fiche de paie."),
              setting("Impôt à la source", settings.tax, "%", 100, (s, n) => { s.tax = n; }, "Votre taux figure sur la fiche de paie.")),
            setting("Objectif net par mois", settings.goal || "", "€", 100000, (s, n) => { s.goal = n; }, "Laissez vide pour ne pas afficher d'objectif."))),
        h("div.stack", null,
          card("Sauvegarde",
            h("p", null, "Vos données restent sur cet appareil et ne sont envoyées nulle part. Effacer l'historique du navigateur peut les supprimer : gardez une copie."),
            h("div.actions", null,
              h("button.btn.primary", {
                type: "button",
                onclick: () => {
                  App.quietly(() => Store.update((s) => { s.lastBackup = Date.now(); }));
                  download("sauvegarde-heures-" + today() + ".json", "application/json", Store.exportJson());
                },
              }, "Télécharger une sauvegarde"),
              h("button.btn", { type: "button", onclick: () => file.click() }, "Restaurer"), file)),
          card("Apparence",
            segmented("theme", "Thème", [["auto", "Automatique"], ["light", "Clair"], ["dark", "Sombre"]], settings.theme, (v) => {
              set((s) => { s.theme = v; });
              App.applyTheme();
            })),
          App.canInstall() ? card("Installer l'application", h("p", null, "Elle s'ouvrira comme les autres, même sans connexion."), h("button.btn", { type: "button", onclick: App.install }, "Installer")) : null,
          card("Tout effacer",
            h("p", null, "Supprime les missions, les heures et les réglages de cet appareil."),
            h("button.btn.quiet-danger", {
              type: "button",
              onclick: () => confirmBox("Tout effacer ?", "Vos missions, vos heures et vos réglages seront supprimés de cet appareil. Téléchargez une sauvegarde avant si vous voulez les garder.", "Tout effacer", () => {
                const before = Store.state;
                Store.replace(Store.empty());
                App.applyTheme();
                toast("Tout a été effacé", () => { Store.replace(before); App.applyTheme(); });
              }),
            }, "Effacer mes données")))),
    ];
  }

  window.Views = { accueil: home, heures: hours, bilan: report, tarifs: rates, reglages: settingsView, selectedDay: () => ui.day };
})();
