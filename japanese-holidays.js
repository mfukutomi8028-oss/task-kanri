// 日本の祝日の名前。画面と、サーバーのお知らせ（security/board-push.mjs）で共用する。
const toISODate = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const addDays = (date, days) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
const parseISODate = value => new Date(`${value}T00:00:00`);

export function getNthMondayDayOfMonth(year, month, nth) {
  const first = new Date(year, month - 1, 1);
  const offset = (8 - first.getDay()) % 7;
  return 1 + offset + (nth - 1) * 7;
}

export function getJapaneseHolidayName(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "";
  const y = date.getFullYear();
  const m = date.getMonth() + 1;
  const d = date.getDate();
  const iso = toISODate(date);

  const fixed = {
    [`${y}-01-01`]: "元日",
    [`${y}-02-11`]: "建国記念の日",
    [`${y}-02-23`]: "天皇誕生日",
    [`${y}-04-29`]: "昭和の日",
    [`${y}-05-03`]: "憲法記念日",
    [`${y}-05-04`]: "みどりの日",
    [`${y}-05-05`]: "こどもの日",
    [`${y}-08-11`]: "山の日",
    [`${y}-11-03`]: "文化の日",
    [`${y}-11-23`]: "勤労感謝の日"
  };
  if (fixed[iso]) return fixed[iso];

  if (m === 1 && d === getNthMondayDayOfMonth(y, 1, 2)) return "成人の日";
  if (m === 7 && d === getNthMondayDayOfMonth(y, 7, 3)) return "海の日";
  if (m === 9 && d === getNthMondayDayOfMonth(y, 9, 3)) return "敬老の日";
  if (m === 10 && d === getNthMondayDayOfMonth(y, 10, 2)) return "スポーツの日";

  if (m === 3 && d === springEquinoxDay(y)) return "春分の日";
  if (m === 9 && d === autumnEquinoxDay(y)) return "秋分の日";

  // 振替休日・国民の休日の簡易判定
  const holidayMap = buildJapaneseHolidayMap(y);
  return holidayMap[iso] || "";
}

export function buildJapaneseHolidayMap(year) {
  const key = `jp-holidays-${year}`;
  if (!buildJapaneseHolidayMap.cache) buildJapaneseHolidayMap.cache = {};
  if (buildJapaneseHolidayMap.cache[key]) return buildJapaneseHolidayMap.cache[key];

  const map = {};
  const add = (month, day, name) => {
    const iso = `${year}-${String(month).padStart(2,"0")}-${String(day).padStart(2,"0")}`;
    map[iso] = name;
  };
  add(1, 1, "元日");
  add(2, 11, "建国記念の日");
  add(2, 23, "天皇誕生日");
  add(4, 29, "昭和の日");
  add(5, 3, "憲法記念日");
  add(5, 4, "みどりの日");
  add(5, 5, "こどもの日");
  add(8, 11, "山の日");
  add(11, 3, "文化の日");
  add(11, 23, "勤労感謝の日");

  add(1, getNthMondayDayOfMonth(year, 1, 2), "成人の日");
  add(7, getNthMondayDayOfMonth(year, 7, 3), "海の日");
  add(9, getNthMondayDayOfMonth(year, 9, 3), "敬老の日");
  add(10, getNthMondayDayOfMonth(year, 10, 2), "スポーツの日");
  add(3, springEquinoxDay(year), "春分の日");
  add(9, autumnEquinoxDay(year), "秋分の日");

  // 振替休日
  Object.keys({ ...map }).sort().forEach(iso => {
    const date = parseISODate(iso);
    if (date?.getDay() === 0) {
      let substitute = addDays(date, 1);
      while (map[toISODate(substitute)]) substitute = addDays(substitute, 1);
      map[toISODate(substitute)] = "振替休日";
    }
  });

  // 国民の休日：祝日と祝日に挟まれた平日
  const yearStart = new Date(year, 0, 1);
  const yearEnd = new Date(year + 1, 0, 1);
  for (let date = new Date(yearStart); date < yearEnd; date = addDays(date, 1)) {
    const iso = toISODate(date);
    if (map[iso]) continue;
    const prev = toISODate(addDays(date, -1));
    const next = toISODate(addDays(date, 1));
    if (map[prev] && map[next] && date.getDay() !== 0) map[iso] = "国民の休日";
  }

  buildJapaneseHolidayMap.cache[key] = map;
  return map;
}

function springEquinoxDay(year) {
  return Math.floor(20.8431 + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4));
}

function autumnEquinoxDay(year) {
  return Math.floor(23.2488 + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4));
}
