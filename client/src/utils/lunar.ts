// 公历 → 农历 转换器（纯计算，内置 1900-2099 年查询表）
// 输出格式：正月十二 / 腊月二十七

// 农历数据：每年一个整数，低4位表示闰月月份，0x8000至0x10表示十二个月大小，0x10000表示闰月大小
const LUNAR_INFO = [
  0x04bd8,0x04ae0,0x0a570,0x054d5,0x0d260,0x0d950,0x16554,0x056a0,0x09ad0,0x055d2, // 1900-1909
  0x04ae0,0x0a5b6,0x0a4d0,0x0d250,0x1d255,0x0b540,0x0d6a0,0x0ada2,0x095b0,0x14977, // 1910-1919
  0x04970,0x0a4b0,0x0b4b5,0x06a50,0x06d40,0x1ab54,0x02b60,0x09570,0x052f2,0x04970, // 1920-1929
  0x06566,0x0d4a0,0x0ea50,0x06e95,0x05ad0,0x02b60,0x186e3,0x092e0,0x1c8d7,0x0c950, // 1930-1939
  0x0d4a0,0x1d8a6,0x0b550,0x056a0,0x1a5b4,0x025d0,0x092d0,0x0d2b2,0x0a950,0x0b557, // 1940-1949
  0x06ca0,0x0b550,0x15355,0x04da0,0x0a5d0,0x14573,0x052d0,0x0a9a8,0x0e950,0x06aa0, // 1950-1959
  0x0aea6,0x0ab50,0x04b60,0x0aae4,0x0a570,0x05260,0x0f263,0x0d950,0x05b57,0x056a0, // 1960-1969
  0x096d0,0x04dd5,0x04ad0,0x0a4d0,0x0d4d4,0x0d250,0x0d558,0x0b540,0x0b6a0,0x195a6, // 1970-1979
  0x095b0,0x049b0,0x0a974,0x0a4b0,0x0b27a,0x06a50,0x06d40,0x0af46,0x0ab60,0x09570, // 1980-1989
  0x04af5,0x04970,0x064b0,0x074a3,0x0ea50,0x06b58,0x055c0,0x0ab60,0x096d5,0x092e0, // 1990-1999
  0x0c960,0x0d954,0x0d4a0,0x0da50,0x07552,0x056a0,0x0abb7,0x025d0,0x092d0,0x0cab5, // 2000-2009
  0x0a950,0x0b4a0,0x0baa4,0x0ad50,0x055d9,0x04ba0,0x0a5b0,0x15176,0x052b0,0x0a930, // 2010-2019
  0x07954,0x06aa0,0x0ad50,0x05b52,0x04b60,0x0a6e6,0x0a4e0,0x0d260,0x0ea65,0x0d530, // 2020-2029
  0x05aa0,0x076a3,0x096d0,0x04afb,0x04ad0,0x0a4d0,0x1d0b6,0x0d250,0x0d520,0x0dd45, // 2030-2039
  0x0b5a0,0x056d0,0x055b2,0x049b0,0x0a577,0x0a4b0,0x0aa50,0x1b255,0x06d20,0x0ada0, // 2040-2049
  0x14b63,0x09370,0x049f8,0x04970,0x064b0,0x168a6,0x0ea50,0x06b20,0x1a6c4,0x0aae0, // 2050-2059
  0x0a2e0,0x0d2e3,0x0c960,0x0d557,0x0d4a0,0x0da50,0x05d55,0x056a0,0x0a6d0,0x055d4, // 2060-2069
  0x052d0,0x0a9b8,0x0a950,0x0b4a0,0x0b6a6,0x0ad50,0x055a0,0x0aba4,0x0a5b0,0x052b0, // 2070-2079
  0x0b273,0x06930,0x07337,0x06aa0,0x0ad50,0x14b55,0x04b60,0x0a570,0x054e4,0x0d160, // 2080-2089
  0x0e968,0x0d520,0x0daa0,0x16aa6,0x056d0,0x04ae0,0x0a9d4,0x0a2d0,0x0d150,0x0f252  // 2090-2099
];

const LUNAR_MONTH = ['正', '二', '三', '四', '五', '六', '七', '八', '九', '十', '冬', '腊'];
const LUNAR_DAY = [
  '初一','初二','初三','初四','初五','初六','初七','初八','初九','初十',
  '十一','十二','十三','十四','十五','十六','十七','十八','十九','二十',
  '廿一','廿二','廿三','廿四','廿五','廿六','廿七','廿八','廿九','三十'
];

// 获取农历闰月月份（0 = 无闰月）
function getLeapMonth(year: number) {
  return LUNAR_INFO[year - 1900] & 0xf;
}

// 获取农历闰月的天数
function getLeapDays(year: number) {
  if (getLeapMonth(year)) {
    return (LUNAR_INFO[year - 1900] & 0x10000) ? 30 : 29;
  }
  return 0;
}

// 获取农历某月的天数
function getMonthDays(year: number, month: number) {
  return (LUNAR_INFO[year - 1900] & (0x10000 >> month)) ? 30 : 29;
}

// 获取农历某年的总天数
function getYearDays(year: number) {
  let sum = 348;
  for (let i = 0x8000; i > 0x8; i >>= 1) {
    sum += (LUNAR_INFO[year - 1900] & i) ? 1 : 0;
  }
  return sum + getLeapDays(year);
}

/**
 * 公历日期转农历
 * @param {number} year 公历年份，如 2026
 * @param {number} month 公历月份 1-12
 * @param {number} day 公历日期 1-31
 * @returns {{ year, month, day, isLeap, monthStr, dayStr, fullStr }}
 */
export function solarToLunar(year: number, month: number, day: number) {
  if (![year, month, day].every(Number.isInteger) || year < 1900 || year > 2099 || month < 1 || month > 12 || day < 1 || day > 31) {
    throw new RangeError('公历日期超出农历换算范围');
  }
  // 只计算公历日期的整日差，不受手机时区、夏令时和历史时区偏移影响。
  const target = Date.UTC(year, month - 1, day);
  const parsed = new Date(target);
  if (parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== day || target < Date.UTC(1900, 0, 31)) {
    throw new RangeError('无效的公历日期');
  }
  let offset = (target - Date.UTC(1900, 0, 31)) / 86400000;
  let lunarYear = 1900;
  while (offset >= getYearDays(lunarYear)) {
    offset -= getYearDays(lunarYear);
    lunarYear++;
  }
  const leapMonth = getLeapMonth(lunarYear);
  // 按实际月份顺序逐段扣减：普通月之后紧接同名闰月。
  // offset为0就是该月初一，不在月末反向猜测是否属于闰月。
  for (let lunarMonth = 1; lunarMonth <= 12; lunarMonth++) {
    for (const isLeap of lunarMonth === leapMonth ? [false, true] : [false]) {
      const days = isLeap ? getLeapDays(lunarYear) : getMonthDays(lunarYear, lunarMonth);
      if (offset < days) {
        const lunarDay = offset + 1;
        const monthStr = (isLeap ? '闰' : '') + LUNAR_MONTH[lunarMonth - 1] + '月';
        const dayStr = LUNAR_DAY[lunarDay - 1];
        return { year: lunarYear, month: lunarMonth, day: lunarDay, isLeap, monthStr, dayStr, fullStr: monthStr + dayStr };
      }
      offset -= days;
    }
  }
  throw new RangeError('公历日期超出农历换算范围');
}

// 便捷方法：'2026-10-21' → '九月初十'
const lunarTextCache = new Map<string, string>();
export function solarStrToLunar(dateStr: string) {
  const cached = lunarTextCache.get(dateStr);
  if (cached !== undefined) return cached;
  const [y, m, d] = dateStr.split('-').map(Number);
  const text = solarToLunar(y, m, d).fullStr;
  if (lunarTextCache.size >= 512) lunarTextCache.delete(lunarTextCache.keys().next().value!);
  lunarTextCache.set(dateStr, text);
  return text;
}
