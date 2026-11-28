(() => {
  "use strict";

  const { days, places, queues, icons, labels, dayMinutes } = miniAppData;
  const get = id => document.getElementById(id);
  const content = get("screen-content");
  const title = get("page-title");
  const dayPicker = get("day-picker");
  const systemTheme = matchMedia("(prefers-color-scheme: dark)");
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const themeKey = "svitlo-miniapp-demo-theme";
  const themes = { auto: "Auto", dark: "Dark Neon", light: "Light Neon" };
  const views = {
    dashboard: ["Ваші графіки", "План електропостачання за ГПВ"],
    overview: ["Повний ГПВ", ""],
    settings: ["Налаштування", ""],
  };
  const statusIcons = { warning: "alert", unknown: "unknown", confirmed: "overview" };
  const extraIcons = {
    right: "m9 5 7 7-7 7",
    left: "m15 5-7 7 7 7",
    calendar: "M4 5h16v15H4V5Zm0 5h16M8 3v4m8-4v4",
    clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4v5l3 2",
    sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0-5v2m0 14v2M3 12h2m14 0h2M6 6l1 1m10 10 1 1M6 18l1-1M17 7l1-1",
    moon: "M20 15A9 9 0 0 1 9 4a8.5 8.5 0 1 0 11 11Z",
  };
  const routeRoot = { miniApp: true, view: "dashboard", day: 0 };
  let route = history.state?.miniApp ? history.state : routeRoot;
  let telegram;
  let theme = "auto";
  let minute;
  let activeTile = -1;
  let statusMarkup;

  try {
    const saved = localStorage.getItem(themeKey);
    if (Object.hasOwn(themes, saved)) theme = saved;
  } catch {
    // The theme remains available for this session without storage.
  }

  function escapeText(value) {
    return String(value).replace(/[&<>"']/g, char => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[char]);
  }

  function icon(name, size = 20) {
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true">
      <path d="${icons[name] || extraIcons[name]}" fill="none" stroke="currentColor"
        stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"></path></svg>`;
  }

  function timeLabel(value) {
    const pad = number => String(number).padStart(2, "0");
    return `${pad(Math.floor(value / 60))}:${pad(value % 60)}`;
  }

  function duration(value) {
    const hours = Math.floor(value / 60);
    const minutes = value % 60;
    return [hours && `${hours} год`, (minutes || !hours) && `${minutes} хв`].filter(Boolean).join(" ");
  }

  function changeTime(value) {
    return value > dayMinutes
      ? `${timeLabel(value % dayMinutes)} завтра`
      : timeLabel(value);
  }

  function applyTheme() {
    const telegramTheme = telegram?.colorScheme;
    const automatic = ["dark", "light"].includes(telegramTheme)
      ? telegramTheme
      : systemTheme.matches ? "dark" : "light";
    const resolved = theme === "auto" ? automatic : theme;
    document.documentElement.dataset.theme = resolved;
    const paper = getComputedStyle(document.documentElement).getPropertyValue("--paper").trim();
    telegram?.setHeaderColor?.(paper);
    telegram?.setBackgroundColor?.(paper);
  }

  function chooseTheme(value) {
    theme = value;
    applyTheme();
    try {
      localStorage.setItem(themeKey, theme);
    } catch {
      // Storage can be unavailable in a browser or WebView.
    }
    content.querySelectorAll("[data-theme-choice]").forEach(button => {
      button.setAttribute("aria-pressed", String(button.dataset.themeChoice === theme));
    });
  }

  function updateTelegramBack() {
    const back = telegram?.BackButton;
    if (route.view === "dashboard") back?.hide();
    else back?.show();
  }

  function connectTelegram() {
    const bridge = window.Telegram?.WebApp;
    if (telegram || !bridge || (!bridge.initData && (!bridge.platform || bridge.platform === "unknown"))) return;
    telegram = bridge;
    telegram.BackButton?.onClick(back);
    telegram.onEvent?.("themeChanged", applyTheme);
    applyTheme();
    updateTelegramBack();
    telegram.ready();
    telegram.expand?.();
  }

  function todayIndex(schedule) {
    return route.day === 0 && minute !== null
      ? schedule.intervals.findIndex(slot => slot.start <= minute && minute < slot.end)
      : -1;
  }

  function scheduleStatus(schedule) {
    if (schedule.mode === "emergency") return ["alert", "Екстрений режим"];
    if (!schedule.intervals.length) return ["unknown", "Графік не підтверджено"];
    if (!schedule.totals) return ["unknown", "Підтверджено частково"];
    if (!schedule.hasOutage) return ["on", "Без планових відключень"];
    return ["confirmed", "ГПВ підтверджено"];
  }

  function activeState(schedule, warning, placeId) {
    const index = todayIndex(schedule);
    const slot = schedule.intervals[index];
    const [kind, status] = scheduleStatus(schedule);
    if (warning) return { kind: "warning", status: labels.warning, note: warning };
    if (kind === "alert") {
      return { kind, status: labels.alert, note: "ГПВ тимчасово не діє. Час відновлення невідомий." };
    }
    if (!schedule.intervals.length) {
      return { kind, status, note: "Час наступної зміни не підтверджено." };
    }
    if (route.day !== 0) {
      return {
        kind, status,
        note: kind === "on"
          ? "На цю добу відключень за ГПВ не заплановано."
          : "Інтервали на обрану добу наведено нижче.",
      };
    }
    if (!slot) {
      return { kind: "unknown", status: labels.unknown, note: "На цей час підтверджених даних ГПВ немає." };
    }

    // An address warning on the next day makes the queue's change time
    // unreliable for that place, while the queue timetable still has it.
    const next = slot.next >= dayMinutes && days[1].warnings[placeId] ? null : slot.next;
    const transition = next === null ? "" : changeTime(next);
    const action = slot.state === "on" ? "Наступне відключення" : "Наступне увімкнення";
    return {
      kind: slot.state,
      status: schedule.hasOutage || !schedule.totals ? labels[slot.state] : "Планових відключень немає",
      transition,
      note: transition
        ? `${action} · ${transition}`
        : schedule.hasOutage || !schedule.totals ? "Час наступної зміни не підтверджено." : "",
    };
  }

  function dateForRoute() {
    return days[route.day];
  }

  function placeCard(placeId) {
    const place = places[placeId];
    const { schedules, warnings } = dateForRoute();
    const status = activeState(schedules[place.queue], warnings[placeId], placeId);
    return `<button type="button" class="menu-card place ${status.kind}" data-open="${placeId}">
      <span class="card-top"><span class="card-icon">${icon(placeId, 22)}</span>
        <span class="status-dot" aria-hidden="true"></span></span>
      <strong>${place.label}</strong>
      <span class="card-desc">${status.status}</span>
      <small>Підчерга ${place.queue}${status.transition ? ` · До ${status.transition}` : ""}</small>
    </button>`;
  }

  function toolCard(view, description) {
    return `<button type="button" class="menu-card tool" data-open="${view}">
      <span class="card-top"><span class="card-icon">${icon(view, 22)}</span>${icon("right", 15)}</span>
      <strong>${views[view][0]}</strong><small>${description}</small>
    </button>`;
  }

  function dashboard() {
    return `<div class="menu-grid">${placeCard("home")}${placeCard("work")}
      ${toolCard("overview", "12 підчерг")}${toolCard("settings", "Тема й місця")}</div>`;
  }

  function legend({ revised = false, marker = false } = {}) {
    return `<div class="legend">
      <span class="on"><i aria-hidden="true"></i>Є світло за ГПВ</span>
      <span class="off"><i aria-hidden="true"></i>Планове відключення</span>
      ${revised ? "<span><b class='revised' aria-hidden='true'>✳︎</b> Уточнено ЦЕК</span>" : ""}
      ${marker ? '<span class="now-key" id="overview-key"><i aria-hidden="true"></i>Зараз</span>' : ""}
    </div>`;
  }

  function statusPanel(status) {
    return `<div class="state-panel ${status.kind}">
      <span class="state-icon">${icon(statusIcons[status.kind] || status.kind, 23)}</span>
      <div><h2>${status.status}</h2>${status.note ? `<p>${escapeText(status.note)}</p>` : ""}</div>
    </div>`;
  }

  function scheduleContext() {
    const day = dateForRoute();
    const place = places[route.view];
    const queue = place?.queue || route.queue;
    return {
      schedule: day.schedules[queue],
      warning: day.warnings[route.view],
    };
  }

  function intervalTile(slot) {
    const from = timeLabel(slot.start);
    const to = timeLabel(slot.end);
    const revised = slot.revised ? " · Уточнено ЦЕК" : "";
    return `<li class="interval ${slot.state}" aria-label="${from}–${to} · ${labels[slot.state]}${revised}">
      <span class="tile-face"><span class="tile-now" aria-hidden="true">Зараз</span>
        ${icon(slot.state, 24)}${slot.revised ? '<b class="tile-revised revised" aria-hidden="true">✳︎</b>' : ""}</span>
      <span class="tile-time" aria-hidden="true">${from}<span>–${to}</span></span>
    </li>`;
  }

  function totals(schedule) {
    const [on, off] = schedule.totals;
    return `<section class="totals-section" aria-label="Добові підсумки">
      <h2>Добові підсумки</h2>
      <div class="totals-grid">
        <div class="total on"><span>Зі світлом за ГПВ</span><strong>${duration(on)}</strong></div>
        <div class="total off"><span>Без світла за ГПВ</span><strong>${duration(off)}</strong></div>
      </div>
    </section>`;
  }

  function scheduleCard() {
    const { schedule, warning } = scheduleContext();
    const revised = schedule.intervals.some(slot => slot.revised);
    return `<div id="schedule-status" aria-live="polite"></div>
      ${schedule.intervals.length ? `<section class="timeline" aria-labelledby="timeline-title">
        <div class="timeline-heading"><h2 id="timeline-title">Інтервали за ГПВ</h2>
          <div class="rail-nav" id="rail-nav" hidden>
            <button type="button" data-slide="-1" aria-label="Попередні інтервали">${icon("left", 16)}</button>
            <span id="rail-count"></span>
            <button type="button" data-slide="1" aria-label="Наступні інтервали">${icon("right", 16)}</button>
          </div>
        </div>
        <div class="rail-scroll" id="interval-rail" tabindex="0" aria-labelledby="timeline-title" role="region">
          <ul class="intervals">${schedule.intervals.map(intervalTile).join("")}</ul>
        </div>
        ${legend({ revised })}
      </section>` : ""}
      ${schedule.totals && !warning ? totals(schedule) : ""}`;
  }

  function track(schedule) {
    const segments = [];
    const add = (length, state, revised = false) => {
      segments.push(`<span class="segment ${state}${revised ? " corrected" : ""}" style="flex-grow:${length}"></span>`);
    };
    let cursor = 0;
    for (const slot of schedule.intervals) {
      if (slot.start > cursor) add(slot.start - cursor, "unknown");
      add(slot.end - slot.start, slot.state, slot.revised);
      cursor = slot.end;
    }
    if (cursor < dayMinutes) {
      add(dayMinutes - cursor, schedule.mode === "emergency" ? "alert" : "unknown");
    }
    return `<span class="overview-track" aria-hidden="true">${segments.join("")}</span>`;
  }

  function overview() {
    const { schedules } = dateForRoute();
    const revised = queues.some(queue => schedules[queue].intervals.some(slot => slot.revised));
    const rows = queues.map(queue => {
      const schedule = schedules[queue];
      const [kind, status] = scheduleStatus(schedule);
      const hasCorrection = schedule.intervals.some(slot => slot.revised);
      return `<button type="button" class="queue-row ${kind}" data-open="queue" data-queue="${queue}"
        aria-label="Підчерга ${queue} · ${status}${hasCorrection ? " · Уточнено ЦЕК" : ""}">
        <strong>${queue}</strong>
        <span class="queue-summary">${track(schedule)}<span class="queue-status">${status}
          ${hasCorrection ? '<b class="revised" aria-hidden="true">✳︎</b>' : ""}</span></span>
        <span class="queue-arrow">${icon("right", 15)}</span>
      </button>`;
    });
    return `<section class="overview" aria-label="Добові графіки підчерг">
      ${legend({ revised, marker: route.day === 0 })}
      <div class="overview-scale" aria-hidden="true"><span>Черга</span>
        <div><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div>
      </div>
      <div class="overview-rows">${rows.join("")}
        <div id="overview-marker" class="overview-marker" aria-hidden="true" hidden><span></span></div>
      </div>
    </section>`;
  }

  function settings() {
    const choices = Object.entries(themes).map(([value, label]) =>
      `<button type="button" data-theme-choice="${value}" aria-pressed="${theme === value}">
        ${icon({ auto: "settings", dark: "moon", light: "sun" }[value], 18)} ${label}</button>`
    );
    const profiles = Object.entries(places).map(([key, place]) => `<div class="profile-row">
      <span class="card-icon">${icon(key)}</span><strong>${place.label}</strong>
      <span class="queue-pill">Підчерга ${place.queue}</span></div>`);
    return `<section class="settings-section"><h2>Тема інтерфейсу</h2>
      <div class="theme-grid" role="group" aria-label="Тема інтерфейсу">${choices.join("")}</div>
      <p>Auto використовує тему Telegram або браузера.</p>
    </section>
    <section class="settings-section"><h2>Демонстраційні місця</h2>
      <div class="profiles">${profiles.join("")}</div>
      <p>Підчерги задані для демо. Реальні адреси налаштовуються в боті.</p>
    </section>`;
  }

  function updateRail() {
    const rail = get("interval-rail");
    if (!rail) return;
    const nav = get("rail-nav");
    const tiles = [...rail.querySelectorAll(".interval")];
    const limit = rail.scrollWidth - rail.clientWidth;
    nav.hidden = limit < 2;
    if (nav.hidden) return;
    const left = rail.scrollLeft;
    const right = left + rail.clientWidth;
    const visible = tiles.filter(tile => tile.offsetLeft + tile.offsetWidth > left + 4 && tile.offsetLeft < right - 4);
    if (visible.length) {
      get("rail-count").textContent = `${tiles.indexOf(visible[0]) + 1}–${tiles.indexOf(visible.at(-1)) + 1} із ${tiles.length}`;
    }
    nav.querySelector('[data-slide="-1"]').disabled = left < 2;
    nav.querySelector('[data-slide="1"]').disabled = left >= limit - 1;
  }

  function updateScheduleClock() {
    const { schedule, warning } = scheduleContext();
    const rail = get("interval-rail");
    const index = todayIndex(schedule);
    if (rail && activeTile !== index) {
      const tiles = rail.querySelectorAll(".interval");
      tiles[activeTile]?.classList.remove("active");
      tiles[activeTile]?.removeAttribute("aria-current");
      const tile = tiles[index];
      if (tile) {
        tile.classList.add("active");
        tile.setAttribute("aria-current", "time");
        const left = tile.offsetLeft - rail.scrollLeft;
        if (left < 0 || left + tile.offsetWidth > rail.clientWidth) {
          rail.scrollLeft = tile.offsetLeft - (rail.clientWidth - tile.offsetWidth) / 2;
        }
      }
      activeTile = index;
    }
    const markup = statusPanel(activeState(schedule, warning, route.view));
    if (statusMarkup !== markup) {
      get("schedule-status").innerHTML = markup;
      statusMarkup = markup;
    }
    updateRail();
  }

  function updateOverviewClock() {
    const marker = get("overview-marker");
    const show = route.day === 0 && minute !== null;
    marker.hidden = !show;
    if (get("overview-key")) get("overview-key").hidden = !show;
    if (show) marker.style.setProperty("--now", `${minute / dayMinutes * 100}%`);
  }

  function draw() {
    const place = places[route.view];
    const isSchedule = Boolean(place) || route.view === "queue";
    const [name, subtitle] = isSchedule
      ? [place?.label || `Підчерга ${route.queue}`, "Графік електропостачання за ГПВ"]
      : views[route.view];
    title.textContent = name;
    get("page-subtitle").textContent = subtitle;
    get("page-subtitle").hidden = !subtitle;
    const backButton = get("screen-back");
    backButton.hidden = route.view === "dashboard";
    backButton.innerHTML = icon("left", 16) + (route.view === "queue" ? "Повний ГПВ" : "Головна");
    dayPicker.hidden = route.view === "settings";
    get("date-line").hidden = route.view === "settings";
    dayPicker.querySelectorAll("[data-day]").forEach(button => {
      button.setAttribute("aria-pressed", String(Number(button.dataset.day) === route.day));
    });
    const date = get("selected-date");
    date.dateTime = dateForRoute().date;
    date.innerHTML = icon("calendar", 15) + escapeText(dateForRoute().label);
    get("date-detail").innerHTML = place
      ? `<span class="queue-pill">Підчерга ${place.queue}</span>`
      : route.view === "overview" ? "12 підчерг" : "";
    activeTile = -1;
    statusMarkup = undefined;
    content.innerHTML = isSchedule ? scheduleCard() : { dashboard, overview, settings }[route.view]();
    if (isSchedule) updateScheduleClock();
    if (route.view === "overview") updateOverviewClock();
    updateTelegramBack();
  }

  function open(view, queue, trigger) {
    history.replaceState({
      ...route, scroll: window.scrollY,
      focus: { view: trigger.dataset.open, queue: trigger.dataset.queue },
    }, "");
    route = { miniApp: true, view, day: route.day, queue };
    history.pushState(route, "");
    draw();
    window.scrollTo(0, 0);
    title.focus({ preventScroll: true });
  }

  function back() {
    if (route.view !== "dashboard") history.back();
  }

  get("brand-icon").innerHTML = icon("on", 23);
  get("screen-back").addEventListener("click", back);
  dayPicker.addEventListener("click", event => {
    const button = event.target.closest("[data-day]");
    if (!button || Number(button.dataset.day) === route.day) return;
    route = { ...route, day: Number(button.dataset.day) };
    history.replaceState(route, "");
    draw();
  });
  content.addEventListener("click", event => {
    const trigger = event.target.closest("button");
    if (!trigger) return;
    const { open: view, queue, slide, themeChoice } = trigger.dataset;
    if (view) open(view, queue, trigger);
    if (themeChoice) chooseTheme(themeChoice);
    if (slide) {
      const rail = get("interval-rail");
      const step = Math.max(rail.clientWidth - rail.querySelector("li").offsetWidth, 48);
      rail.scrollBy({ left: Number(slide) * step, behavior: reducedMotion.matches ? "auto" : "smooth" });
    }
  });
  content.addEventListener("scroll", updateRail, true);
  window.addEventListener("resize", updateRail);
  window.addEventListener("popstate", event => {
    route = event.state?.miniApp ? event.state : routeRoot;
    draw();
    window.scrollTo(0, route.scroll || 0);
    const opener = [...content.querySelectorAll("[data-open]")].find(button =>
      button.dataset.open === route.focus?.view && button.dataset.queue === route.focus?.queue
    );
    (opener || title).focus({ preventScroll: true });
  });
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";
  history.replaceState(route, "");
  if (systemTheme.addEventListener) systemTheme.addEventListener("change", applyTheme);
  else systemTheme.addListener(applyTheme);
  get("telegram-sdk").addEventListener("load", connectTelegram);
  applyTheme();
  connectTelegram();
  runClock((currentDay, currentMinute) => {
    const first = minute === undefined;
    minute = currentDay ? currentMinute : null;
    get("demo-time").textContent = currentDay ? `${timeLabel(minute)} за Києвом` : "Час Києва";
    if (first) draw();
    else if (route.view === "overview") updateOverviewClock();
    else if (places[route.view] || route.view === "queue") updateScheduleClock();
    else if (route.view === "dashboard" && route.day === 0) {
      for (const placeId of Object.keys(places)) {
        const card = content.querySelector(`[data-open="${placeId}"]`);
        const status = activeState(days[0].schedules[places[placeId].queue], days[0].warnings[placeId], placeId);
        if (card.classList.contains(status.kind) && card.querySelector(".card-desc").textContent === status.status) continue;
        const focused = document.activeElement === card;
        card.outerHTML = placeCard(placeId);
        if (focused) content.querySelector(`[data-open="${placeId}"]`).focus({ preventScroll: true });
      }
    }
  });
})();
