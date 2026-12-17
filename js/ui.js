/* Petites briques d'interface : éléments, formats, champs, fenêtres, messages. */
(function () {
  "use strict";

  /** h("p.intro", { onclick }, "texte", enfant...) crée un élément. Le texte n'est jamais interprété comme du HTML. */
  function h(tag, props, ...children) {
    const [name, ...classes] = tag.split(".");
    const el = document.createElement(name);
    if (classes.length) el.className = classes.join(" ");
    for (const [key, value] of Object.entries(props || {})) {
      if (value === null || value === undefined || value === false) continue;
      if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
      else if (key === "class") el.className += " " + value;
      else if (key === "style") for (const [k, v] of Object.entries(value)) el.style.setProperty(k, v);
      else if (key === "value" || key === "checked" || key === "selected") el[key] = value;
      else el.setAttribute(key, value === true ? "" : value);
    }
    el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
    return el;
  }

  const ICONS = {
    home: "M4 11 12 4l8 7v9h-5v-6H9v6H4z",
    calendar: "M5 6h14v14H5zM5 10h14M9 3.5V7M15 3.5V7",
    chart: "M4 20h16M7 16v-5M12 16V6M17 16v-8",
    rate: "M17.5 7.5A6.5 6.5 0 1 0 17.5 16.5M4 10.5h9M4 13.5h8",
    settings: "M4 7h10M18 7h2M4 17h2M10 17h10M16 4.5v5M8 14.5v5",
    plus: "M12 5v14M5 12h14",
    left: "M14.5 5.5 8 12l6.5 6.5",
    right: "M9.5 5.5 16 12l-6.5 6.5",
    close: "M6 6l12 12M18 6 6 18",
    alert: "M12 4 2.8 20h18.4zM12 10v4.5M12 17v.5",
  };
  function icon(name) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("class", "icon");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", ICONS[name]);
    svg.append(path);
    return svg;
  }

  // ---------- Formats ----------

  const eur = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
  const dec = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 });
  const money = (n) => eur.format(n);
  const number = (n) => dec.format(n);
  const dur = (min) => {
    const m = Math.round(min);
    if (m > 0 && m < 60) return m + " min";
    return Math.floor(m / 60) + " h" + (m % 60 ? " " + String(m % 60).padStart(2, "0") : "");
  };
  const asDate = (iso) => new Date(iso + "T00:00:00Z");
  const dateFormat = (options) => {
    const f = new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC", ...options });
    return (iso) => f.format(asDate(iso));
  };
  const dateLong = dateFormat({ weekday: "long", day: "numeric", month: "long" });
  const dateShort = dateFormat({ weekday: "short", day: "numeric", month: "short" });
  const dateNumeric = dateFormat({ day: "2-digit", month: "2-digit", year: "numeric" });
  const monthLong = dateFormat({ month: "long", year: "numeric" });
  const monthShort = dateFormat({ month: "short" });
  const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  function localIso(d) {
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  const today = () => localIso(new Date());

  /** Lit "12,50", "12.5" ou "1 200". Champ vide : valeur par défaut. Saisie invalide : NaN. */
  function parseNumber(text, fallback = 0) {
    const t = String(text).replace(/[\s€%]/g, "").replace(",", ".");
    if (t === "") return fallback;
    return /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
  }

  // ---------- Champs ----------

  let fieldCount = 0;

  function field(label, control, hint) {
    const input = control.matches("input,select,textarea") ? control : control.querySelector("input,select,textarea");
    if (!input.id) input.id = "f" + ++fieldCount;
    const note = hint ? h("small.hint", { id: input.id + "-h" }, hint) : null;
    if (note) input.setAttribute("aria-describedby", note.id);
    return h("div.field", null, h("label", { for: input.id }, label), control, note);
  }

  const numberInput = (value, unit, props) => {
    const input = h("input", {
      type: "text", inputmode: "decimal", autocomplete: "off",
      value: value || value === 0 ? String(value).replace(".", ",") : "", ...props,
    });
    return h("div.with-unit", null, input, unit ? h("span.unit", null, unit) : null);
  };

  const check = (label, checked, props) =>
    h("label.check", null, h("input", { type: "checkbox", checked, ...props }), h("span", null, label));

  /** Choix exclusif présenté comme des boutons côte à côte. */
  function segmented(name, label, options, value, onchange) {
    return h(
      "div.segmented", { role: "radiogroup", "aria-label": label },
      options.map(([v, text]) =>
        h("label", null,
          h("input", { type: "radio", name, value: v, checked: v === value, onchange: () => onchange && onchange(v) }),
          h("span", null, text))
      )
    );
  }

  // ---------- Fenêtres et messages ----------

  function dialog({ title, body, actions, onsubmit, wide }) {
    const error = h("p.form-error", { role: "alert", hidden: true });
    const form = h(
      "form", {
        novalidate: true,
        onsubmit: (e) => {
          e.preventDefault();
          const problem = onsubmit && onsubmit();
          error.hidden = !problem;
          error.textContent = problem || "";
          if (problem) error.scrollIntoView({ block: "nearest" });
          else el.close();
        },
      },
      h("header.dialog-head", null,
        h("h2", null, title),
        h("button.icon-btn", { type: "button", "aria-label": "Fermer", onclick: () => el.close() }, icon("close"))),
      h("div.dialog-body", null, body, error),
      h("footer.dialog-foot", null, actions)
    );
    const el = h("dialog", { class: wide ? "wide" : null, "aria-label": title }, form);
    el.addEventListener("close", () => el.remove());
    document.body.append(el);
    el.showModal();
    return el;
  }

  function confirmBox(title, text, actionLabel, action) {
    const d = dialog({
      title,
      body: h("p", null, text),
      actions: [
        h("button.btn", { type: "button", onclick: () => d.close() }, "Annuler"),
        h("button.btn.danger", { type: "submit" }, actionLabel),
      ],
      onsubmit: () => {
        action();
        return null;
      },
    });
  }

  let toastTimer = null;
  function toast(text, undo) {
    const zone = document.getElementById("toast");
    clearTimeout(toastTimer);
    const hide = () => {
      zone.replaceChildren();
      zone.hidePopover();
    };
    zone.replaceChildren(
      h("div.toast", null, h("span", null, text),
        undo ? h("button", { type: "button", onclick: () => { hide(); undo(); } }, "Annuler") : null)
    );
    // Rouvrir la zone la place au-dessus d'une fenêtre ouverte entre-temps.
    if (zone.matches(":popover-open")) zone.hidePopover();
    zone.showPopover();
    toastTimer = setTimeout(hide, undo ? 8000 : 4000);
  }

  function download(name, type, content) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const a = h("a", { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  window.UI = {
    h, icon, money, number, dur, dateLong, dateShort, dateNumeric, monthLong, monthShort, capital, localIso, today,
    parseNumber, field, numberInput, check, segmented, dialog, confirmBox, toast, download,
  };
})();
