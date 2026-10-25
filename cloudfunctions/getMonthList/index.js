const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const _ = db.command

exports.main = async (event = {}) => {
  const { OPENID: openid } = cloud.getWXContext()
  if (!openid) return { success: false, message: '用户身份无效' }
  const now = new Date(Date.now() + 28800000)
  const year = event.year === undefined ? now.getUTCFullYear() : event.year
  const month = event.month === undefined ? now.getUTCMonth() + 1 : event.month
  if (!Number.isInteger(year) || year < 2020 || year > 2099 || !Number.isInteger(month) || month < 1 || month > 12) return { success: false, message: '月份参数无效' }
  const start = `${year}-${String(month).padStart(2, '0')}-01`
  const end = month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, '0')}-01`
  const result = await db.collection('records').where({ _openid: openid, date: _.gte(start).and(_.lt(end)) })
    .field({ _id: false, date: true, amount: true, isWin: true }).orderBy('date', 'asc').limit(32).get()
  const dates = new Set()
  const data = []
  for (const r of result.data) {
    const parsed = new Date(r.date + 'T00:00:00Z')
    const amount = r.amount
    if (dates.has(r.date) || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== r.date || !Number.isSafeInteger(amount) || amount < 0 || amount > 99999 || typeof r.isWin !== 'boolean') return { success: false, message: '当月账目存在重复或异常，请核对数据库' }
    dates.add(r.date)
    data.push({ date: r.date, amount, isWin: r.isWin })
  }
  if (data.length > 31) return { success: false, message: '当月账目数量异常，请核对数据库' }
  return { success: true, data }
}
