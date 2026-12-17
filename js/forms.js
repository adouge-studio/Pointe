/* Formulaires : journée travaillée, mission, majoration. */
(function () {
  "use strict";

  const {
    h, icon, money, number, dur, dateNumeric, today, parseNumber, field, numberInput, check, segmented, dialog,
    confirmBox, toast,
  } = UI;

  const WEEKDAYS = [[1, "Lun"], [2, "Mar"], [3, "Mer"], [4, "Jeu"], [5, "Ven"], [6, "Sam"], [0, "Dim"]];
  const RATE_TYPES = [["hour", "À l'heure"], ["day", "À la journée"]];

  const inputOf = (wrap) => (wrap.matches("input") ? wrap : wrap.querySelector("input"));
  const val = (wrap) => parseNumber(inputOf(wrap).value);

  function saved(ok, text, undo) {
    if (ok) toast(text, undo);
    else toast("Enregistrement impossible : le stockage du navigateur est plein ou bloqué.");
  }

  /** Supprime puis propose de revenir en arrière. */
  function removeWithUndo(key, id, text) {
    const list = Store.state[key];
    const index = list.findIndex((x) => x.id === id);
    const item = list[index];
    saved(Store.update((s) => s[key].splice(index, 1)), text, () => Store.update((s) => s[key].splice(index, 0, item)));
  }

  // ---------- Frise d'un poste ----------

  /** Montre le poste heure par heure : heures normales, heures majorées, pause. */
  function shiftBar(result) {
    const { s, e, bs, be } = result.bounds;
    const from = Math.floor(s / 60) * 60;
    const to = Math.ceil(e / 60) * 60;
    const pos = (a, b) => ({ left: ((a - from) / (to - from)) * 100 + "%", width: ((b - a) / (to - from)) * 100 + "%" });

    const hours = (to - from) / 60;
    const step = hours > 14 ? 4 : hours > 7 ? 2 : 1;
    const ticks = [];
    for (let t = from; t <= to; t += step * 60) {
      ticks.push(h("span", { style: { left: ((t - from) / (to - from)) * 100 + "%" } }, Calc.parseTime(Calc.formatTime(t)) / 60 + "h"));
    }
    const bonusMinutes = result.segments.filter((x) => x.applied.length).reduce((sum, x) => sum + x.to - x.from, 0);

    return h("div.shift", null,
      h("div.shift-track", { "aria-hidden": "true" },
        result.segments.map((x) => h("i", { class: x.applied.length ? "bonus" : "base", style: pos(x.from, x.to) })),
        be > bs ? h("i.pause", { style: pos(bs, be) }) : null),
      h("div.shift-ticks", { "aria-hidden": "true" }, ticks),
      h("div.shift-key", null,
        h("span.k-base", null, "Normal " + dur(result.minutes - bonusMinutes)),
        bonusMinutes ? h("span.k-bonus", null, "Majoré " + dur(bonusMinutes)) : null,
        be > bs ? h("span.k-pause", null, "Pause " + dur(be - bs)) : null));
  }

  // ---------- Journée ----------

  function entryForm(source, options = {}) {
    const isNew = !source || !source.id;
    const usable = Store.state.missions.filter((m) => !m.archived || (source && source.missionId === m.id));
    if (!usable.length) {
      missionForm(null, (mission) => entryForm({ ...source, missionId: mission.id }, options));
      toast("Commencez par créer votre mission, vos heures viendront juste après.");
      return;
    }

    // Par défaut : la dernière mission utilisée.
    const last = [...Store.results().values()].sort((a, b) => b.bounds.s - a.bounds.s).find((r) => usable.some((m) => m.id === r.entry.missionId));
    const first = (source && usable.find((m) => m.id === source.missionId)) || (last && Store.mission(last.entry.missionId)) || usable[0];
    const draft = {
      date: today(), start: first.start, end: first.end, breakMin: first.breakMin, breakStart: "",
      rateType: first.rateType, rate: first.rate, dayHours: first.dayHours, meal: first.meal, transport: first.transport,
      halfDay: false, prime: 0, note: "", ...source, missionId: first.id,
    };

    const changed = () => refresh();
    const mission = h("select", { onchange: () => applyMission() }, usable.map((m) => h("option", { value: m.id, selected: m.id === draft.missionId }, m.name)));
    const date = h("input", { type: "date", value: draft.date, required: true, onchange: changed });
    const start = h("input", { type: "time", value: draft.start, oninput: changed });
    const end = h("input", { type: "time", value: draft.end, oninput: changed });
    const pause = numberInput(draft.breakMin || "", "min", { oninput: changed, placeholder: "0" });
    const pauseAt = h("input", { type: "time", value: draft.breakStart, oninput: changed });
    let rateType = draft.rateType;
    const rateChoice = h("div");
    const rate = numberInput(draft.rate || "", "€", { oninput: changed });
    const dayHours = numberInput(draft.dayHours, "h", { oninput: changed });
    const half = check("Demi-journée (moitié du forfait)", draft.halfDay, { onchange: changed });
    const meal = numberInput(draft.meal || "", "€", { oninput: changed, placeholder: "0" });
    const transport = numberInput(draft.transport || "", "€", { oninput: changed, placeholder: "0" });
    const prime = numberInput(draft.prime || "", "€", { oninput: changed, placeholder: "0" });
    const note = h("textarea", { rows: 2, maxlength: 500, value: draft.note });
    const until = h("input", { type: "date" });
    const weekends = check("Sauter les samedis et dimanches", true);
    const preview = h("div.preview", { "aria-live": "polite" });
    const dayOnly = h("div.stack", null, field("Durée d'une journée complète", dayHours, "Sert à calculer la valeur d'une heure pour les majorations."), half);

    function drawRate() {
      rateChoice.replaceChildren(segmented("rateType", "Type de tarif", RATE_TYPES, rateType, (v) => { rateType = v; refresh(); }));
    }

    function applyMission() {
      const m = Store.mission(mission.value);
      rateType = m.rateType;
      inputOf(rate).value = number(m.rate).replace(/\s/g, "");
      inputOf(dayHours).value = number(m.dayHours);
      inputOf(meal).value = m.meal ? number(m.meal) : "";
      inputOf(transport).value = m.transport ? number(m.transport) : "";
      if (isNew && !options.keepTimes) {
        if (m.start) start.value = m.start;
        if (m.end) end.value = m.end;
        inputOf(pause).value = m.breakMin || "";
      }
      drawRate();
      refresh();
    }

    function read() {
      return {
        id: isNew ? "draft" : source.id, missionId: mission.value, date: date.value, start: start.value, end: end.value,
        breakMin: val(pause), breakStart: pauseAt.value, rateType, rate: val(rate), dayHours: val(dayHours) || 7,
        meal: val(meal), transport: val(transport), halfDay: rateType === "day" && inputOf(half).checked,
        prime: val(prime), note: note.value.trim(),
      };
    }

    function problem(e) {
      if (!e.date) return "Indiquez la date.";
      if (!e.start || !e.end) return "Indiquez l'heure de début et l'heure de fin.";
      if (e.start === e.end) return "L'heure de début et l'heure de fin sont identiques.";
      if ([e.breakMin, e.rate, e.dayHours, e.meal, e.transport, e.prime].some(Number.isNaN)) return "Un montant ou une durée n'est pas un nombre valide.";
      if (!Number.isInteger(e.breakMin)) return "Indiquez la pause en minutes entières.";
      if (e.rate === 0) return "Indiquez votre tarif.";
      if (e.dayHours > 24) return "Une journée ne peut pas dépasser 24 heures.";
      const b = Calc.shiftBounds({ ...e, breakMin: 0 });
      if (e.breakMin >= b.e - b.s) return "La pause est plus longue que la journée de travail.";
      if (e.breakMin && e.breakStart) {
        const at = Calc.parseTime(e.breakStart) - Calc.parseTime(e.start);
        const offset = at < 0 ? at + Calc.DAY : at;
        if (offset + e.breakMin > b.e - b.s) return "La pause doit se trouver pendant les heures de travail.";
      }
      return null;
    }

    function refresh() {
      dayOnly.hidden = rateType !== "day";
      const e = read();
      const issue = problem(e);
      if (issue) {
        preview.replaceChildren(h("p.hint", null, issue));
        return;
      }
      const { entries, missions, rules, settings } = Store.state;
      const all = Calc.compute([...entries.filter((x) => x.id !== e.id), e], missions, rules, settings);
      const r = all.get(e.id);
      const clash = entries.some((x) => x.id !== e.id && Calc.overlaps(x, e));
      const t = Calc.aggregate([r], settings);
      const extra = [
        ...t.bonuses.map((b) => b.name + " +" + money(b.amount)),
        t.ot1.amount + t.ot2.amount ? "Heures sup. +" + money(t.ot1.amount + t.ot2.amount) : null,
      ].filter(Boolean);
      preview.replaceChildren(...[
        h("div.preview-head", null,
          h("strong", null, dur(r.minutes)),
          h("span", null, money(t.salary) + " brut"),
          r.bounds.e > (Calc.dayNum(e.date) + 1) * Calc.DAY ? h("span.tag", null, "Fin le lendemain") : null),
        shiftBar(r),
        extra.length ? h("p.hint", null, extra.join(" · ")) : null,
        clash ? h("p.form-error", null, "Ces heures chevauchent une journée déjà saisie.") : null,
      ].filter(Boolean));
    }

    function submit() {
      const e = read();
      const issue = problem(e);
      if (issue) return issue;

      const dates = [e.date];
      if (isNew && until.value) {
        if (until.value < e.date) return "La date de fin de répétition est avant la date de départ.";
        const a = Calc.dayNum(e.date);
        const b = Calc.dayNum(until.value);
        if (b - a > 92) return "La répétition est limitée à 3 mois.";
        for (let d = a + 1; d <= b; d++) {
          if (inputOf(weekends).checked && [0, 6].includes(Calc.weekday(d))) continue;
          dates.push(Calc.isoFromDay(d));
        }
      }

      const others = Store.state.entries.filter((x) => x.id !== e.id);
      const clash = (x) => others.some((o) => Calc.overlaps(o, x));
      if (clash(e)) return "Ces heures chevauchent une journée déjà saisie à cette date.";
      const added = [];
      for (const d of dates) {
        const copy = { ...e, date: d, id: isNew ? Store.uid() : e.id };
        if (!clash(copy) && !added.some((o) => Calc.overlaps(o, copy))) added.push(copy);
      }
      const skipped = dates.length - added.length;

      const ok = Store.update((s) => {
        s.entries = [...others, ...added];
        if (options.fromTimer) s.timer = null;
      });
      saved(ok, (added.length > 1 ? added.length + " journées enregistrées" : "Journée enregistrée") +
        (skipped ? ", " + skipped + " ignorée(s) car déjà remplie(s)" : ""));
      if (ok && options.onSaved) options.onSaved(e.date);
      return ok ? null : "Enregistrement impossible.";
    }

    drawRate();
    const box = dialog({
      title: isNew ? "Ajouter mes heures" : "Modifier la journée",
      onsubmit: submit,
      body: [
        h("div.grid2", null, field("Mission", mission), field("Date", date)),
        h("div.grid3", null, field("Début", start), field("Fin", end), field("Pause", pause)),
        preview,
        h("div.grid2", null, h("div.field", null, h("span.label", null, "Tarif"), rateChoice), field("Montant brut", rate)),
        dayOnly,
        isNew
          ? h("details", null, h("summary", null, "Répéter sur plusieurs jours"),
              h("div.stack", null, field("Répéter jusqu'au", until, "Les jours qui ont déjà ces heures sont laissés tels quels."), weekends))
          : null,
        h("details", { open: Boolean(draft.prime || draft.note || draft.breakStart) }, h("summary", null, "Primes, panier, heure de pause, note"),
          h("div.stack", null,
            h("div.grid3", null, field("Panier repas", meal), field("Transport", transport), field("Prime brute", prime)),
            field("Heure de la pause", pauseAt, "Si vous ne la précisez pas, la pause est comptée au milieu du poste."),
            field("Note", note))),
      ],
      actions: [
        isNew ? null : h("button.btn.quiet-danger", { type: "button", onclick: () => { box.close(); removeWithUndo("entries", source.id, "Journée supprimée"); } }, "Supprimer"),
        isNew ? null : h("button.btn", {
          type: "button",
          onclick: () => {
            box.close();
            const copy = { ...source, id: undefined, date: Calc.isoFromDay(Calc.dayNum(source.date) + 1) };
            entryForm(copy, { keepTimes: true });
          },
        }, "Dupliquer"),
        h("button.btn.primary", { type: "submit" }, "Enregistrer"),
      ],
    });
    refresh();
  }

  // ---------- Mission ----------

  function missionForm(source, onSaved) {
    const isNew = !source;
    const used = new Set(Store.state.missions.map((m) => m.color));
    const m = source || {
      name: "", agency: "", color: Store.COLORS.find((c) => !used.has(c)) || Store.COLORS[0], rateType: "hour", rate: "",
      dayHours: 7, meal: 0, transport: 0, start: "", end: "", breakMin: 0, from: "", to: "", ifm: true, iccp: true,
      excludedRules: [], archived: false,
    };
    const worked = isNew ? 0 : Store.state.entries.filter((e) => e.missionId === m.id).length;

    let rateType = m.rateType;
    let color = m.color;
    const name = h("input", { value: m.name, maxlength: 80, autocomplete: "off", placeholder: "Ex. Entrepôt Dupont" });
    const agency = h("input", { value: m.agency, maxlength: 80, autocomplete: "off" });
    const rate = numberInput(m.rate, "€");
    const dayHours = numberInput(m.dayHours, "h");
    const dayField = field("Durée d'une journée complète", dayHours, "Sert à calculer la valeur d'une heure pour les majorations.");
    dayField.hidden = rateType !== "day";
    const start = h("input", { type: "time", value: m.start });
    const end = h("input", { type: "time", value: m.end });
    const pause = numberInput(m.breakMin || "", "min", { placeholder: "0" });
    const meal = numberInput(m.meal || "", "€", { placeholder: "0" });
    const transport = numberInput(m.transport || "", "€", { placeholder: "0" });
    const from = h("input", { type: "date", value: m.from });
    const to = h("input", { type: "date", value: m.to });
    const ifm = check("Indemnité de fin de mission (IFM)", m.ifm);
    const iccp = check("Indemnité de congés payés (ICCP)", m.iccp);
    const archived = check("Mission terminée (masquée à la saisie)", m.archived);
    const propagate = check("Appliquer ce tarif, le panier et le transport aux journées déjà saisies (" + worked + ")", false);
    const rules = Store.state.rules.map((r) => [r, check(r.name + " (" + ruleValue(r) + ")", !m.excludedRules.includes(r.id))]);

    const swatches = h("div.swatches", { role: "radiogroup", "aria-label": "Couleur" },
      Store.COLORS.map((c, i) => h("label", null,
        h("input", { type: "radio", name: "color", "aria-label": "Couleur " + (i + 1), checked: c === color, onchange: () => { color = c; } }),
        h("span", { style: { background: c } }))));

    function submit() {
      const data = {
        name: name.value.trim(), agency: agency.value.trim(), color, rateType, rate: val(rate), dayHours: val(dayHours) || 7,
        meal: val(meal), transport: val(transport), start: start.value, end: end.value, breakMin: val(pause),
        from: from.value, to: to.value, ifm: inputOf(ifm).checked, iccp: inputOf(iccp).checked,
        archived: inputOf(archived).checked, excludedRules: rules.filter(([, box]) => !inputOf(box).checked).map(([r]) => r.id),
      };
      if (!data.name) return "Donnez un nom à la mission.";
      if ([data.rate, data.dayHours, data.meal, data.transport, data.breakMin].some(Number.isNaN)) return "Un montant ou une durée n'est pas un nombre valide.";
      if (data.rate === 0) return "Indiquez votre tarif.";
      if (data.dayHours > 24) return "Une journée ne peut pas dépasser 24 heures.";
      if (data.from && data.to && data.to < data.from) return "La fin de la mission est avant son début.";

      const mission = { id: isNew ? Store.uid() : m.id, ...data };
      const ok = Store.update((s) => {
        s.missions = isNew ? [...s.missions, mission] : s.missions.map((x) => (x.id === m.id ? mission : x));
        if (worked && inputOf(propagate).checked) {
          const { rateType: rt, rate: r, dayHours: dh, meal: me, transport: tr } = data;
          s.entries = s.entries.map((e) => (e.missionId === m.id ? { ...e, rateType: rt, rate: r, dayHours: dh, meal: me, transport: tr } : e));
        }
      });
      saved(ok, isNew ? "Mission créée" : "Mission enregistrée");
      if (ok && onSaved) setTimeout(() => onSaved(mission));
      return ok ? null : "Enregistrement impossible.";
    }

    const box = dialog({
      title: isNew ? "Nouvelle mission" : "Modifier la mission",
      onsubmit: submit,
      body: [
        h("div.grid2", null, field("Entreprise ou nom de la mission", name), field("Agence d'intérim", agency, "Facultatif")),
        h("div.grid2", null,
          h("div.field", null, h("span.label", null, "Tarif"), segmented("mRateType", "Type de tarif", RATE_TYPES, rateType, (v) => { rateType = v; dayField.hidden = v !== "day"; })),
          field("Montant brut", rate)),
        dayField,
        worked ? propagate : null,
        h("fieldset", null, h("legend", null, "Horaires habituels"),
          h("div.grid3", null, field("Début", start), field("Fin", end), field("Pause", pause)),
          h("p.hint", null, "Ils seront préremplis à chaque nouvelle journée.")),
        rules.length ? h("fieldset", null, h("legend", null, "Majorations payées sur cette mission"), rules.map(([, el]) => el)) : null,
        h("details", null, h("summary", null, "Panier, transport, dates, indemnités, couleur"),
          h("div.stack", null,
            h("div.grid2", null, field("Panier repas par jour", meal), field("Transport par jour", transport)),
            h("div.grid2", null, field("Début du contrat", from), field("Fin du contrat", to)),
            ifm, iccp,
            h("div.field", null, h("span.label", null, "Couleur"), swatches))),
        isNew ? null : archived,
      ],
      actions: [
        isNew ? null : h("button.btn.quiet-danger", {
          type: "button",
          onclick: () => {
            const remove = () => {
              box.close();
              const before = { missions: Store.state.missions, entries: Store.state.entries, timer: Store.state.timer };
              saved(Store.update((s) => {
                s.missions = s.missions.filter((x) => x.id !== m.id);
                s.entries = s.entries.filter((e) => e.missionId !== m.id);
                if (s.timer && s.timer.missionId === m.id) s.timer = null;
              }), "Mission supprimée", () => Store.update((s) => Object.assign(s, before)));
            };
            if (worked) confirmBox("Supprimer la mission ?", "Toutes ses journées enregistrées (" + worked + ") seront supprimées aussi. Pour les garder, cochez plutôt « Mission terminée ».", "Supprimer tout", remove);
            else remove();
          },
        }, "Supprimer"),
        h("button.btn.primary", { type: "submit" }, "Enregistrer"),
      ],
    });
    if (isNew) name.focus();
  }

  // ---------- Majoration ----------

  const ruleValue = (r) => "+" + number(r.value) + (r.valueType === "percent" ? " %" : " €/h");

  function ruleWhen(r) {
    const days = WEEKDAYS.filter(([d]) => r.days.includes(d)).map(([, label]) => label.toLowerCase());
    const when = days.length === 7 ? "tous les jours" : days.join(", ");
    const parts = [when, r.holidays && days.length < 7 ? "jours fériés" : ""].filter(Boolean).join(" et ");
    const hours = r.allDay ? "toute la journée" : "de " + r.start + " à " + r.end;
    const validity = [r.validFrom ? "à partir du " + dateNumeric(r.validFrom) : "", r.validTo ? "jusqu'au " + dateNumeric(r.validTo) : ""].filter(Boolean).join(" ");
    return [parts, hours, validity].filter(Boolean).join(", ");
  }

  const RULE_MODELS = [
    { name: "Nuit", start: "21:00", end: "06:00", days: [0, 1, 2, 3, 4, 5, 6] },
    { name: "Samedi", allDay: true, days: [6] },
    { name: "Dimanche", allDay: true, days: [0] },
    { name: "Jour férié", allDay: true, days: [], holidays: true },
  ];

  function ruleForm(source) {
    const isNew = !source || !source.id;
    const r = { name: "", allDay: false, start: "", end: "", days: [0, 1, 2, 3, 4, 5, 6], holidays: false, valueType: "percent", value: "", validFrom: "", validTo: "", enabled: true, ...source };

    let valueType = r.valueType;
    const name = h("input", { value: r.name, maxlength: 60, autocomplete: "off", placeholder: "Ex. Heures de nuit" });
    const value = numberInput(r.value, valueType === "percent" ? "%" : "€/h");
    const start = h("input", { type: "time", value: r.start });
    const end = h("input", { type: "time", value: r.end });
    const hours = h("div.grid2", null, field("De", start), field("À", end));
    const allDay = check("Toute la journée", r.allDay, { onchange: (e) => { hours.hidden = e.target.checked; } });
    hours.hidden = r.allDay;
    const days = WEEKDAYS.map(([d, label]) => [d, h("label", null, h("input", { type: "checkbox", checked: r.days.includes(d) }), h("span", null, label))]);
    const holidays = check("Jours fériés", r.holidays);
    const from = h("input", { type: "date", value: r.validFrom });
    const to = h("input", { type: "date", value: r.validTo });
    const enabled = check("Majoration active", r.enabled);

    function submit() {
      const data = {
        id: isNew ? Store.uid() : r.id, name: name.value.trim(), enabled: inputOf(enabled).checked, allDay: inputOf(allDay).checked,
        start: start.value, end: end.value, days: days.filter(([, el]) => inputOf(el).checked).map(([d]) => d),
        holidays: inputOf(holidays).checked, valueType, value: val(value), validFrom: from.value, validTo: to.value,
      };
      if (!data.name) return "Donnez un nom à la majoration.";
      if (Number.isNaN(data.value) || data.value === 0) return "Indiquez le taux de la majoration.";
      if (!data.allDay && (!data.start || !data.end)) return "Indiquez les heures, ou cochez « Toute la journée ».";
      if (!data.allDay && data.start === data.end) return "Les deux heures sont identiques. Cochez « Toute la journée » si c'est le cas.";
      if (!data.days.length && !data.holidays) return "Choisissez au moins un jour.";
      if (data.validFrom && data.validTo && data.validTo < data.validFrom) return "La date de fin est avant la date de début.";
      const ok = Store.update((s) => {
        s.rules = isNew ? [...s.rules, data] : s.rules.map((x) => (x.id === r.id ? data : x));
      });
      saved(ok, "Majoration enregistrée");
      return ok ? null : "Enregistrement impossible.";
    }

    const box = dialog({
      title: isNew ? "Nouvelle majoration" : "Modifier la majoration",
      onsubmit: submit,
      body: [
        field("Nom", name),
        h("div.grid2", null,
          h("div.field", null, h("span.label", null, "Majoration"),
            segmented("valueType", "Type de majoration", [["percent", "En %"], ["amount", "En €/h"]], valueType, (v) => {
              valueType = v;
              value.querySelector(".unit").textContent = v === "percent" ? "%" : "€/h";
            })),
          field("Taux en plus du tarif", value, "25 % sur 12 € : l'heure est payée 15 €.")),
        h("fieldset", null, h("legend", null, "Heures concernées"), allDay, hours),
        h("fieldset", null, h("legend", null, "Jours concernés"), h("div.days", null, days.map(([, el]) => el)), holidays,
          h("p.hint", null, "Une plage qui passe minuit compte pour le jour où elle commence.")),
        h("details", { open: Boolean(r.validFrom || r.validTo) }, h("summary", null, "Le taux a changé ? Période de validité"),
          h("div.stack", null,
            h("div.grid2", null, field("Valable à partir du", from), field("Valable jusqu'au", to)),
            h("p.hint", null, "Modifier un taux recalcule aussi les anciennes journées. Pour garder l'historique, mettez une date de fin à celle-ci et créez-en une nouvelle."))),
        isNew ? null : enabled,
      ],
      actions: [
        isNew ? null : h("button.btn.quiet-danger", { type: "button", onclick: () => { box.close(); removeWithUndo("rules", r.id, "Majoration supprimée"); } }, "Supprimer"),
        h("button.btn.primary", { type: "submit" }, "Enregistrer"),
      ],
    });
  }

  window.Forms = { entryForm, missionForm, ruleForm, ruleValue, ruleWhen, RULE_MODELS, shiftBar, icon };
})();
