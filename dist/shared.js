export const fields = ["name", "role", "years", "email", "bio", "experience", "photo", "languages",
  "format", "price", "telegram", "whatsapp", "project1", "projectUrl1", "project2", "projectUrl2", "times",
  "projectPhoto1", "projectPhoto2", "weekly", "projectSummary1", "projectSummary2"];
export const formatLabels = { online: "Онлайн", offline: "Офлайн", both: "Онлайн, офлайн" };
export const languageLabels = { ky: "Кыргызча", ru: "Орусча", en: "Англисче" };
export const slotPattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
export const emailPattern = /^[^\s@?&#]+@[^\s@?&#]+\.[^\s@?&#]+$/;
export const uploadPath = /^\/api\/images\/[a-f0-9-]{36}$/;

export function timesForDate(profile, date) {
  const day = new Date(date + "T00:00:00Z").getUTCDay();
  const times = profile.weekly ? profile.weekly.split("|")[(day + 6) % 7] : profile.times;
  return (times || "").split(",").filter(Boolean);
}

export function validate(value, onInvalid = () => {}) {
  if (!value || typeof value !== "object") return null;
  const invalid = (field) => { onInvalid(field); return null; };
  const limits = [80, 80, 2, 160, 800, 1200, 500, 12, 8, 7, 32, 16, 100, 500, 100, 500, 32, 500, 500, 230, 400, 400];
  const profile = {};
  for (const [index, field] of fields.entries()) {
    const input = value[field] ?? "";
    if (typeof input !== "string") return invalid(field);
    let trimmed = input.trim();
    if (field === "telegram") trimmed = trimmed.replace(/^(?:https:\/\/(?:t\.me|telegram\.me)\/|@)/i, "").replace(/\/$/, "");
    if (field === "whatsapp") trimmed = trimmed.replace(/[\s().-]/g, "").replace(/^00/, "+");
    if (trimmed.length > limits[index]) return invalid(field);
    profile[field] = trimmed;
  }
  for (const field of ["name", "role", "bio"]) if (!profile[field]) return invalid(field);
  if (!/^\d{1,2}$/.test(profile.years) || Number(profile.years) > 80) return invalid("years");
  if (!emailPattern.test(profile.email)) return invalid("email");
  if (profile.price && !/^\d{1,7}$/.test(profile.price)) return invalid("price");
  if (profile.format && !Object.hasOwn(formatLabels, profile.format)) return invalid("format");
  if (profile.languages && profile.languages.split(",").some((code) => !Object.hasOwn(languageLabels, code))) return invalid("languages");
  if (profile.telegram && !/^[a-z0-9_]{5,32}$/i.test(profile.telegram)) return invalid("telegram");
  if (profile.whatsapp && !/^\+?[1-9]\d{6,14}$/.test(profile.whatsapp)) return invalid("whatsapp");
  profile.times = normalizeTimes(profile.times);
  if (profile.times === null) return invalid("times");
  if (profile.weekly) {
    const days = profile.weekly.split("|");
    if (days.length !== 7) return invalid("weeklyEnabled");
    for (let i = 0; i < days.length; i++) {
      const normalized = normalizeTimes(days[i]);
      if (days[i].length > 32 || normalized === null) return invalid("day" + i);
      days[i] = normalized;
    }
    profile.weekly = days.join("|");
  }
  for (const field of ["photo", "projectUrl1", "projectUrl2", "projectPhoto1", "projectPhoto2"]) {
    if (!profile[field]) continue;
    if (field.startsWith("projectPhoto") && uploadPath.test(profile[field])) continue;
    try { if (new URL(profile[field]).protocol !== "https:") return invalid(field); }
    catch { return invalid(field); }
  }
  return profile;
}

function normalizeTimes(times) {
  const slots = times.split(/[,;\n]/).map((time) => time.trim()).filter(Boolean)
    .map((time) => time.replace(/^(\d):/, "0$1:"));
  if (slots.some((slot) => !slotPattern.test(slot))) return null;
  const normalized = [...new Set(slots)].sort().join(",");
  return normalized.length <= 32 ? normalized : null;
}
