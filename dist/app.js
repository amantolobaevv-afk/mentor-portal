import { capturePageLabels, locales, translate } from "./i18n.js";
import { fields, validate, formatLabels, languageLabels, timesForDate } from "./shared.js";
const samples = [
  { id: "aida", name: "Айдана Осмонова", role: "UX/UI дизайн", years: "6", photo: "mentor-0.jpg",
    bio: "Портфолио түзүүгө жана биринчи жумуш маегине даярданууга жардам берем.",
    experience: "Мобилдик колдонмолордун дизайны, колдонуучуларды изилдөө жана прототип түзүү." },
  { id: "bek", name: "Бекжан Токтосунов", role: "Программалоо", years: "8", photo: "mentor-1.jpg",
    bio: "Веб-иштеп чыгууну үйрөнүүгө жана алгачкы долбооруңузду бүтүрүүгө жардам берем.",
    experience: "Веб-тиркемелерди иштеп чыгуу жана командада кодду карап чыгуу." },
  { id: "alina", name: "Алина Садыкова", role: "Карьера", years: "5", photo: "mentor-2.jpg",
    bio: "Карьералык багыт тандап, резюме жазууга жана маекке даярданууга жардам берем.",
    experience: "Карьера боюнча кеңеш берүү жана жумушка талапкерлер менен маектешүү." },
];


Object.assign(samples[0], { languages: "ky,ru", format: "both", price: "1500",
  project1: "Мобилдик тиркеме", project2: "Дизайн системасы", times: "14:00,15:30",
  projectPhoto1: "portfolio-0.jpg", projectPhoto2: "portfolio-1.jpg" });
Object.assign(samples[1], { languages: "ky,ru", format: "online", price: "1800",
  project1: "Веб-тиркеменин прототиби", project2: "Кодду карап чыгуу боюнча колдонмо", times: "10:00,16:00" });
Object.assign(samples[2], { languages: "ky,en", format: "online", price: "0",
  project1: "Резюме үлгүсү", project2: "Маекке даярдануу планы", times: "11:00,17:30" });

const $ = (id) => document.getElementById(id);
const localeKey = "mentor-portal-language";
const languagePicker = $("site-language");
const applyPageLabels = capturePageLabels(document);
let locale = "ky";
try {
  const savedLocale = localStorage.getItem(localeKey);
  if (Object.hasOwn(locales, savedLocale)) locale = savedLocale;
} catch {}
const t = (text) => translate(text, locale);
const number = (value) => new Intl.NumberFormat(locales[locale]).format(Number(value));
const localizedSamples = () => samples.map((person) => {
  const localized = { ...person };
  for (const field of ["name", "role", "bio", "experience", "project1", "project2"]) {
    if (person[field]) localized[field] = t(person[field]);
  }
  return localized;
});

languagePicker.value = locale;
applyPageLabels(locale);
const oldKey = "mentor-portal-profile-v1";
let catalog = [];
let favorites = new Set();
let catalogReady = false;
let editorDirty = false;
let draft;
let legacy;
let routeVersion = 0;
try { legacy = validate(JSON.parse(localStorage.getItem(oldKey))); } catch {}
draft = legacy;

function element(tag, text, classes) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (classes) node.className = classes;
  return node;
}
function link(text, href, classes = "button") {
  const node = element("a", text, classes);
  node.href = href;
  return node;
}
function button(text, action, classes) {
  const node = element("button", text, classes);
  node.type = "button";
  node.addEventListener("click", action);
  return node;
}
function portrait(person) {
  const initials = person.name.split(/\s+/).slice(0, 2).map((word) => word[0]).join("");
  const fallback = element("div", initials, "portrait initials");
  fallback.setAttribute("aria-hidden", "true");
  if (!person.photo) return fallback;
  const image = element("img", "", "portrait");
  image.alt = "";
  image.referrerPolicy = "no-referrer";
  image.addEventListener("error", () => image.replaceWith(fallback), { once: true });
  image.src = person.photo;
  return image;
}
const tag = (person) => element("span", number(person.years) + " " + t("жылдык тажрыйба"), "tag");
const languageText = ({ languages }) => (languages || "").split(",").map((code) => t(languageLabels[code])).filter(Boolean).join(", ");
const priceText = ({ price }) => price === "0" ? t("Акысыз") : price ? number(price) + " " + t("сом / саат") : "";
const mentorUrl = ({ id }) => "#mentor=" + id;
const localDate = (instant = Date.now()) => new Date(instant + 21600000).toISOString().slice(0, 10);
const dateTime = () => new Intl.DateTimeFormat(locales[locale], { dateStyle: "long", timeStyle: "short", timeZone: "Asia/Bishkek" });

async function api(path, data) {
  let response;
  try {
    response = await fetch("/api/" + path, data === undefined ? {} : {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
    });
  } catch { throw new Error(t("Туташуу үзүлдү. Кайра аракет кылыңыз.")); }
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(t(result?.message || "Маалыматты жүктөө мүмкүн болгон жок."));
  return result;
}

function renderCatalog() {
  const savedOnly = location.hash === "#favorites";
  $("directory-title").textContent = t(savedOnly ? "Сакталган менторлор" : "Менторлор");
  $("empty").textContent = t(savedOnly ? "Сакталган ментор табылган жок." : "Издөөңүзгө ылайыктуу ментор табылган жок.");
  const all = [...catalog.filter((person) => person.published !== false), ...localizedSamples()]
    .filter((person) => !savedOnly || favorites.has(person.id));
  const role = $("specialty").value;
  const roles = [...new Set(all.map((person) => person.role))].sort();
  $("specialty").replaceChildren(new Option(t("Адистик"), ""), ...roles.map((name) => new Option(name, name)));
  $("specialty").value = roles.includes(role) ? role : "";
  const term = $("query").value.trim().toLowerCase();
  const language = $("language").value;
  const format = $("format").value;
  const price = $("price").value;
  const matches = all.filter((person) => {
    if (savedOnly) return true;
    const original = samples.find(({ id }) => person.id === id);
    const searchable = [person.role, person.name, original?.role, original?.name].join(" ").toLowerCase();
    return searchable.includes(term) &&
      (!$("specialty").value || $("specialty").value === person.role) &&
      (!language || person.languages?.split(",").includes(language)) &&
      (!format || [format, "both"].includes(person.format)) &&
      (!price || (price === "free" ? person.price === "0" : Number(person.price) > 0));
  });
  $("empty").hidden = !!matches.length;
  $("filters").hidden = savedOnly;
  $("cards").replaceChildren(...matches.map((person) => {
    const card = element("article", "", "card");
    const body = element("div", "", "card-body");
    body.append(element("h3", person.name), element("p", person.role, "role"), tag(person));
    const detail = [languageText(person), t(formatLabels[person.format])].filter(Boolean).join(" · ");
    if (detail) body.append(element("p", detail, "card-meta"));
    if (priceText(person)) body.append(element("p", priceText(person), "card-price"));
    body.append(link(t("Профилди көрүү"), mentorUrl(person)));
    card.append(portrait(person), body);
    return card;
  }));
}
function portfolio(person) {
  const section = element("section", "", "panel portfolio-panel");
  section.append(element("h2", t("Портфолио жана жетишкендиктер")));
  const grid = element("div", "", "projects");
  for (const index of [1, 2]) {
    const title = person["project" + index];
    const url = person["projectUrl" + index];
    const photo = person["projectPhoto" + index];
    if (!title) continue;
    const tile = url ? link(title, url, "project") : element("div", title, "project");
    if (photo) {
      const picture = element("img");
      picture.alt = "";
      picture.loading = "lazy";
      picture.referrerPolicy = "no-referrer";
      picture.addEventListener("error", () => picture.remove(), { once: true });
      picture.src = photo;
      tile.prepend(picture);
    }
    grid.append(tile);
    if (person["projectSummary" + index]) tile.append(element("p", person["projectSummary" + index], "project-summary"));
  }
  if (grid.childElementCount) section.append(grid);
  if (person.experience) section.append(element("p", person.experience, "profile-text"));
  if (!grid.childElementCount && !person.experience) section.append(element("p", t("Портфолио азырынча толтурула элек."), "role"));
  return section;
}

function bookingPanel(person, taken, isSample, unavailable, movingId) {
  const box = element("section", "", "panel mint");
  const ownerView = person.mine && !movingId;
  const canBook = !ownerView && !isSample;
  const heading = movingId ? "Убакытты жылдыруу" : ownerView ? "Жолугушуу календары" : "Жолугушууга жазылуу";
  box.append(element("h2", t(heading)));
  if (unavailable || !(person.times || person.weekly?.replaceAll("|", ""))) {
    box.append(element("p", t(unavailable || "Ментор бош убакыттарын азырынча кошо элек."), "role"));
    if (person.mine) box.append(link(t("Резюмени оңдоо"), "#edit", "button secondary"));
    return box;
  }
  const form = element("form", "", "booking-form");
  const day = element("input");
  day.type = "date";
  day.min = localDate();
  day.max = localDate(Date.now() + 44 * 86400000);
  day.value = day.min;
  day.required = true;
  const dayLabel = element("label", t("Күн (Бишкек убактысы)"));
  dayLabel.append(day);
  const dates = element("div", "", "calendar-days");
  dates.setAttribute("aria-label", t("Кийинки 14 күн"));
  const choices = [];
  const dateLabel = new Intl.DateTimeFormat(locales[locale], { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Bishkek" });
  for (let offset = 0; offset < 14; offset++) {
    const instant = Date.now() + offset * 86400000;
    const date = localDate(instant);
    const choice = button(dateLabel.format(instant), () => {
      day.value = date;
      renderHours();
    }, "secondary");
    choices.push({ date, choice });
    dates.append(choice);
  }
  const hours = element("div", "", "slots");
  const status = element("p", "", "booking-status");
  status.setAttribute("role", "status");
  const confirm = element("button", t("Убакытты тандоо"));
  const name = element("input");
  name.required = true; name.placeholder = t("Аты-жөнүңүз"); name.maxLength = 80;
  name.setAttribute("aria-label", t("Аты-жөнүңүз"));
  const email = element("input");
  email.required = true; email.placeholder = t("Электрондук почтаңыз"); email.type = "email"; email.maxLength = 160;
  email.setAttribute("aria-label", t("Электрондук почтаңыз"));
  let selected = "";
  function renderHours() {
    for (const { date, choice } of choices) choice.setAttribute("aria-pressed", String(date === day.value));
    selected = "";
    confirm.disabled = true;
    hours.replaceChildren();
    for (const time of timesForDate(person, day.value)) {
      const slot = new Date(day.value + "T" + time + ":00+06:00");
      if (!Number.isFinite(+slot)) continue;
      const past = +slot <= Date.now();
      const booked = taken.includes(slot.toISOString());
      if (ownerView) {
        const label = past ? "Өтүп кетти" : booked ? "Бош эмес" : "Бош";
        hours.append(element("span", time + " · " + t(label), "calendar-slot"));
        continue;
      }
      const chip = button(time, () => {
        for (const node of hours.children) node.setAttribute("aria-pressed", String(node === chip));
        selected = time;
        confirm.disabled = isSample;
      }, "secondary");
      chip.disabled = past || booked;
      chip.setAttribute("aria-pressed", "false");
      hours.append(chip);
    }
    if (!hours.children.length) hours.append(element("p", t("Бул күнгө бош убакыт көрсөтүлгөн эмес."), "role"));
  }
  day.addEventListener("change", renderHours);
  renderHours();
  if (isSample) status.textContent = t("Үлгү календарь");
  form.append(dayLabel, dates, hours);
  if (canBook && !movingId) form.append(name, email);
  if (canBook) form.append(confirm);
  if (!ownerView) form.append(status);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!selected || !canBook) return;
    confirm.disabled = true;
    try {
      const slot = { date: day.value, time: selected };
      if (movingId) {
        await api("bookings/move", { id: movingId, ...slot });
        if (box.isConnected) renderBookings(routeVersion);
      } else {
        await api("bookings", { mentor: person.id, ...slot, name: name.value, email: email.value });
        location.hash = "bookings";
      }
    } catch (error) {
      status.textContent = error.message;
      confirm.disabled = false;
    }
  });
  box.append(form);
  return box;
}
function reviewsPanel(reviews) {
  const section = element("section", "", "panel");
  section.append(element("h2", t("Пикирлер")));
  if (!reviews.length) section.append(element("p", t("Азырынча пикир жок."), "role"));
  for (const review of reviews) {
    const card = element("div", "", "review");
    card.append(element("strong", review.name), element("p", review.body, "profile-text"));
    section.append(card);
  }
  return section;
}


function renderProfile(person, preview, version) {
  const heading = element("div", "", "profile-head");
  const details = element("div");
  details.append(element("h1", person.name), element("p", person.role, "role"), tag(person));
  const metadata = [languageText(person), t(formatLabels[person.format]), priceText(person)].filter(Boolean);
  if (metadata.length) details.append(element("p", metadata.join(" · "), "card-meta"));
  heading.append(portrait(person), details);
  $("profile-content").replaceChildren(heading, element("h2", t("Өзүм жөнүндө")), element("p", person.bio, "profile-text"));
  const actions = $("profile-actions");
  const extra = $("profile-extra");
  const status = $("notice");
  const urlField = $("share-url");
  actions.replaceChildren();
  extra.replaceChildren();
  status.textContent = "";
  urlField.hidden = true;
  extra.append(portfolio(person));
  if (preview) {
    const publish = button(t("Профилди жарыялоо"), async () => {
      publish.disabled = true;
      try {
        const updated = await api("profile", person);
        catalog = [updated, ...catalog.filter(({ id }) => id !== updated.id)];
        draft = updated;
        try { localStorage.removeItem(oldKey); } catch {}
        location.hash = mentorUrl(updated);
      } catch (error) {
        status.textContent = error.message;
        publish.disabled = false;
      }
    });
    status.textContent = t("Жарыялагандан кийин сайтка кирүү укугу бар адамдар резюмеңизди жана байланыш маалыматыңызды көрө алышат.");
    actions.append(publish, link(t("Оңдоо"), "#edit", "button secondary"));
    return;
  }
  if (person.email) actions.append(link(t("Менторго жазуу"), "mailto:" + encodeURIComponent(person.email).replace("%40", "@")));
  if (person.telegram) actions.append(link("Telegram", "https://t.me/" + person.telegram, "button secondary"));
  if (person.whatsapp) actions.append(link("WhatsApp", "https://wa.me/" + person.whatsapp.replace(/^\+/, ""), "button secondary"));
  if (person.id && !person.mine) {
    const favoriteLabel = () => t(favorites.has(person.id) ? "Сакталгандардан алып салуу" : "Менторду сактоо");
    const save = button(favoriteLabel(), async () => {
      save.disabled = true;
      try {
        const { saved } = await api("favorites", { mentor: person.id, saved: !favorites.has(person.id) });
        if (saved) favorites.add(person.id);
        else favorites.delete(person.id);
        save.textContent = favoriteLabel();
      } catch (error) {
        status.textContent = error.message;
      } finally { save.disabled = false; }
    }, "secondary");
    actions.append(save);
    if (person.id.length === 36) api("views", { mentor: person.id }).catch(() => {});
  }
  actions.append(button(t("Шилтемени көчүрүү"), async () => {
    urlField.value = location.href;
    try {
      await navigator.clipboard.writeText(urlField.value);
      status.textContent = t("Шилтеме көчүрүлдү.");
    } catch {
      urlField.hidden = false;
      urlField.focus();
      urlField.select();
      status.textContent = t("Тандалган шилтемени көчүрүп алыңыз.");
    }
  }, "secondary"));
  if (person.mine) {
    actions.append(link(t("Резюмени оңдоо"), "#edit", "button secondary"));
    if (person.id) {
      const published = person.published !== false;
      const visibility = button(t(published ? "Профилди жашыруу" : "Профилди кайра жарыялоо"), async () => {
        visibility.disabled = true;
        try {
          const updated = await api("profile/visibility", { published: !published });
          catalog = catalog.map((item) => item.id === updated.id ? { ...item, published: updated.published } : item);
          if (version === routeVersion) route({ scroll: false });
        } catch (error) {
          if (version === routeVersion) status.textContent = error.message;
          visibility.disabled = false;
        }
      }, "secondary");
      actions.append(visibility);
      if (!published) status.textContent = t("Профиль каталогдон жашырылды.");
      const stats = element("section", "", "panel");
      stats.append(element("h2", t("Профиль статистикасы")));
      const metrics = element("p", t("Жүктөлүүдө…"));
      stats.append(metrics);
      extra.append(stats);
      api("stats").then(({ views, bookings }) => {
        metrics.textContent = t("Көрүүлөр") + " " + number(views) + " · " + t("Катталган жолугушуулар") + " " + number(bookings);
      }).catch((error) => { metrics.textContent = error.message; });
    }
  }
  if (samples.some(({ id }) => id === person.id)) {
    const reviews = person.id === "aida" ? [
      { name: t("Үлгү пикир"), body: t("Портфолиомду жакшыртууга жардам берди.") },
    ] : [];
    extra.append(bookingPanel(person, [], true), reviewsPanel(reviews));
  } else if (person.id?.length === 36) {
    const calendar = bookingPanel(person, [], false, (person.times || person.weekly) ? "Жүктөлүүдө…" : "");
    extra.append(calendar);
    api("mentors/" + person.id).then(({ taken, reviews }) => {
      if (version !== routeVersion) return;
      calendar.replaceWith(bookingPanel(person, taken, false));
      extra.append(reviewsPanel(reviews));
    }).catch((error) => {
      if (version === routeVersion) calendar.replaceWith(bookingPanel(person, [], false, error.message));
    });
  } else {
    extra.append(bookingPanel(person, [], false, "Бул профиль үчүн сайттан жазылуу жеткиликтүү эмес."));
  }
}

async function renderBookings(version) {
  const list = $("booking-list");
  const status = $("bookings-status");
  list.replaceChildren();
  status.textContent = t("Жүктөлүүдө…");
  const notices = $("notification-list");
  notices.textContent = t("Жүктөлүүдө…");
  api("notifications").then((entries) => {
    if (version !== routeVersion) return;
    notices.textContent = entries.length ? "" : t("Азырынча билдирүү жок.");
    if (!entries.length) return;
    const labels = { created: "Жолугушуу катталды.", moved: "Жолугушуу жылдырылды.",
      cancelled: "Жолугушуу жокко чыгарылды.", reminder: "Жолугушууга 24 сааттан аз калды." };
    const items = element("ul", "", "notice-list");
    for (const { kind, mentor, slot, previous_slot } of entries) {
      const previous = previous_slot ? " → " + dateTime().format(new Date(slot)) : "";
      items.append(element("li", t(labels[kind]) + " " + mentor + " · " +
        dateTime().format(new Date(previous_slot || slot)) + previous));
    }
    notices.append(items);
  }).catch((error) => { if (version === routeVersion) notices.textContent = error.message; });
  try {
    const bookings = await api("bookings");
    if (version !== routeVersion) return;
    status.textContent = bookings.length ? "" : t("Азырынча жолугушуу жок.");
    for (const booking of bookings) {
      const panel = element("article", "", "panel");
      panel.append(element("h2", booking.own ? booking.mentor : booking.name),
        element("p", dateTime().format(new Date(booking.slot)) + " · " + t("Бишкек убактысы"), "role"));
      if (booking.cancelled_at) {
        panel.append(element("p", t("Жолугушуу жокко чыгарылды."), "role"));
        list.append(panel);
        continue;
      }
      if (!booking.own) panel.append(link(t("Катышуучуга жазуу"), "mailto:" + encodeURIComponent(booking.email).replace("%40", "@"), "button secondary"));
      if (Date.parse(booking.slot) > Date.now()) {
        const feedback = element("p");
        feedback.setAttribute("role", "status");
        const cancel = button(t("Жолугушууну жокко чыгаруу"), async () => {
          if (!window.confirm(t("Бул жолугушууну жокко чыгарасызбы?"))) return;
          cancel.disabled = true;
          try {
            await api("bookings/cancel", { id: booking.id });
            if (version === routeVersion) renderBookings(version);
          } catch (error) {
            feedback.textContent = error.message;
            cancel.disabled = false;
          }
        }, "secondary");
        panel.append(cancel, feedback);
        const mentor = catalog.find((item) => item.id === booking.mentor_id && item.published !== false);
        if (booking.own && mentor) {
          const move = button(t("Убакытты жылдыруу"), async () => {
            move.disabled = true;
            try {
              const { taken } = await api("mentors/" + mentor.id);
              if (version === routeVersion) panel.append(bookingPanel(mentor, taken, false, "", booking.id));
            } catch (error) {
              feedback.textContent = error.message;
              move.disabled = false;
            }
          }, "secondary");
          panel.insertBefore(move, feedback);
        }
      }
      if (booking.own && booking.reviewed) panel.append(element("p", t("Пикириңиз жарыяланган.")));
      if (booking.own && !booking.reviewed && Date.parse(booking.slot) <= Date.now()) {
        const form = element("form", "", "booking-form");
        const review = element("textarea");
        review.required = true;
        review.maxLength = 600;
        const label = element("label", t("Жолугушуу тууралуу пикириңиз"));
        label.append(review);
        const submit = element("button", t("Пикирди жарыялоо"));
        const feedback = element("p");
        feedback.setAttribute("role", "status");
        form.append(label, submit, feedback);
        form.addEventListener("submit", async (event) => {
          event.preventDefault();
          submit.disabled = true;
          try {
            await api("reviews", { booking: booking.id, body: review.value });
            form.replaceWith(element("p", t("Пикириңиз жарыяланды.")));
          } catch (error) {
            feedback.textContent = error.message;
            submit.disabled = false;
          }
        });
        panel.append(form);
      }
      list.append(panel);
    }
  } catch (error) {
    if (version === routeVersion) status.textContent = error.message;
  }
}

function route({ scroll = true } = {}) {
  const version = ++routeVersion;
  const hash = location.hash.slice(1);
  let page = "catalog";
  let person;
  if (hash === "edit") {
    page = "editor";
    const own = catalog.find((item) => item.mine);
    const manage = $("manage-profile");
    manage.hidden = !own;
    if (own) manage.href = mentorUrl(own);
    const current = draft || own;
    if (current && !editorDirty) {
      const controls = $("resume").elements;
      for (const field of fields.filter((field) => field !== "languages" && field !== "weekly")) controls[field].value = current[field] || "";
      for (const checkbox of controls.languageCode) checkbox.checked = current.languages?.split(",").includes(checkbox.value);
      controls.weeklyEnabled.checked = !!current.weekly;
      $("week-fields").hidden = !current.weekly;
      $("daily-times").hidden = !!current.weekly;
      const days = (current.weekly || "").split("|");
      for (let i = 0; i < 7; i++) controls["day" + i].value = days[i] || "";
    }
  } else if (hash === "bookings") {
    page = "bookings";
    renderBookings(version);
  } else if (hash === "preview") {
    person = draft;
  } else if (hash.startsWith("mentor=")) {
    const id = hash.slice(7);
    person = [...catalog, ...localizedSamples()].find((item) => item.id === id);
    if (id === "mine") person = catalog.find((item) => item.mine) || legacy;
  } else if (hash.startsWith("profile=") && hash.length <= 30000) {
    try { person = validate(JSON.parse(decodeURIComponent(hash.slice(8)))); } catch {}
  }
  if (person) {
    page = "profile";
    renderProfile(person, hash === "preview", version);
  }
  const unavailableProfile = catalogReady && !person && hash.startsWith("mentor=");
  $("profile-link-status").hidden = !unavailableProfile;
  if (unavailableProfile) $("profile-link-status").textContent = t("Бул профиль жеткиликтүү эмес.");
  for (const id of ["catalog", "editor", "profile", "bookings"]) $(id).hidden = id !== page;
  if (page === "catalog") renderCatalog();
  $("hero").hidden = hash === "favorites";
  document.title = person ? person.name + " · " + t("МенторПортал") : t("МенторПортал");
  if (scroll) window.scrollTo(0, 0);
}

$("search").addEventListener("submit", (event) => {
  event.preventDefault();
  renderCatalog();
});
$("query").addEventListener("input", renderCatalog);
$("filters").addEventListener("change", renderCatalog);
$("resume").elements.weeklyEnabled.addEventListener("change", (event) => {
  $("week-fields").hidden = !event.target.checked;
  $("daily-times").hidden = event.target.checked;
  clearResumeError();
});

let resumeError;
function clearResumeError() {
  if (!resumeError) return;
  resumeError.control.removeAttribute("aria-invalid");
  resumeError.control.removeAttribute("aria-describedby");
  resumeError.message.remove();
  resumeError = undefined;
}

function showResumeError(field, forcedText) {
  const control = $("resume").elements[field];
  const messages = {
    name: "Аты-жөнүңүздү жазыңыз.", role: "Адистигиңизди жазыңыз.", bio: "Өзүңүз жөнүндө кыскача жазыңыз.",
    years: "Тажрыйбаны 0 менен 80дин ортосунда бүтүн сан менен жазыңыз.",
    email: "Почта дарегин толук жазыңыз. Мисалы, mentor@example.com.",
    telegram: "Telegram колдонуучу атын же t.me шилтемесин жазыңыз.",
    whatsapp: "WhatsApp номерин өлкө коду менен жазыңыз. Мисалы, +996 700 123 456.",
    price: "Бааны бүтүн сан менен жазыңыз. Акысыз болсо, 0 коюңуз.",
  };
  let text = messages[field] || "Бул талаадагы маалыматты текшериңиз.";
  if (field === "times" || field.startsWith("day")) text = "Убакытты саат:мүнөт түрүндө жазыңыз. Мисалы, 09:00, 14:30.";
  if (["photo", "projectUrl1", "projectUrl2", "projectPhoto1", "projectPhoto2"].includes(field)) {
    text = "Шилтеме https:// менен башталышы керек.";
  }
  if (!control?.closest) {
    $("resume-status").textContent = forcedText || t(text);
    return;
  }
  const message = element("small", forcedText || t(text), "field-error");
  message.id = "resume-field-error";
  message.setAttribute("role", "alert");
  control.closest("label").append(message);
  control.setAttribute("aria-invalid", "true");
  control.setAttribute("aria-describedby", message.id);
  resumeError = { control, message };
  control.focus();
}

$("resume").addEventListener("input", (event) => {
  editorDirty = true;
  if (event.target === resumeError?.control) clearResumeError();
});
$("resume").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  const values = Object.fromEntries(fields.map((field) => [field, String(data.get(field) || "").trim()]));
  values.weekly = data.has("weeklyEnabled") ? Array.from({ length: 7 }, (_, index) => data.get("day" + index)).join("|") : "";
  if (values.weekly) values.times = "";
  values.languages = data.getAll("languageCode").join(",");
  values.telegram = values.telegram.replace(/^@/, "");
  clearResumeError();
  $("resume-status").textContent = "";
  const person = validate(values, showResumeError);
  if (!person) return;
  const status = $("resume-status");
  const submit = form.querySelector("button");
  submit.disabled = true;
  status.textContent = "";
  try {
    for (const index of [1, 2]) {
      const file = data.get("file" + index);
      if (!file?.size) continue;
      if (file.size > 3 * 1024 * 1024) throw new Error(t("Сүрөт 3 МБдан ашпашы керек."));
      status.textContent = t("Сүрөт жүктөлүүдө…");
      const response = await fetch("/api/images", { method: "POST", headers: { "Content-Type": file.type }, body: file });
      const result = await response.json();
      if (!response.ok) throw new Error(t(result.message));
      const field = "projectPhoto" + index;
      person[field] = result.path;
      form.elements[field].value = result.path;
      form.elements["file" + index].value = "";
    }
    status.textContent = "";
    draft = person;
    editorDirty = false;
    if (location.hash === "#edit") location.hash = "preview";
  } catch (error) {
    status.textContent = error.message;
  } finally { submit.disabled = false; }
});
window.addEventListener("hashchange", route);
languagePicker.addEventListener("change", () => {
  const previous = localizedSamples();
  const specialty = $("specialty");
  const selected = previous.find((person) => person.role === specialty.value);
  locale = languagePicker.value;
  try { localStorage.setItem(localeKey, locale); } catch {}
  applyPageLabels(locale);
  if (selected && !catalog.some((person) => person.role === selected.role)) {
    const updated = localizedSamples().find((person) => person.id === selected.id);
    specialty.add(new Option(updated.role, updated.role));
    specialty.value = updated.role;
  }
  if (location.hash === "#edit") {
    document.title = t("МенторПортал");
    clearResumeError();
    $("resume-status").textContent = "";
  } else {
    route({ scroll: false });
  }
});
route();
api("favorites").then((ids) => {
  favorites = new Set(ids);
  if (location.hash === "#favorites" || location.hash.startsWith("#mentor=")) route({ scroll: false });
}).catch((error) => {
  if (location.hash === "#favorites") $("catalog-status").textContent = error.message;
});
api("catalog").then((people) => {
  catalog = people;
  catalogReady = true;
  route({ scroll: false });
}).catch((error) => { $("catalog-status").textContent = error.message; });

