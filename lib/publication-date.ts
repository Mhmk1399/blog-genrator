export function resolvePublicationInstant(date: string, time: string, timezone: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("A fresh publication date in YYYY-MM-DD is required");
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error("Project publication time must be HH:mm");
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });
  const parts = Object.fromEntries(formatter.formatToParts(new Date(guess)).map((part) => [part.type, part.value]));
  const represented = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute));
  const resolved = new Date(guess - (represented - guess));
  const target = `${date} ${time}`;
  const localValue = (instant: Date) => {
    const local = Object.fromEntries(formatter.formatToParts(instant).map((part) => [part.type, part.value]));
    return `${local.year}-${local.month}-${local.day} ${local.hour}:${local.minute}`;
  };
  if (localValue(resolved) !== target) throw new Error("Requested local publication time does not exist in the project timezone");
  if (localValue(new Date(resolved.getTime() - 3_600_000)) === target || localValue(new Date(resolved.getTime() + 3_600_000)) === target) {
    throw new Error("Requested local publication time is ambiguous in the project timezone; choose a fresh date or project slot");
  }
  return resolved;
}
