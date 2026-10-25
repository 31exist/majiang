const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()

exports.main = async (event = {}) => {
  const { OPENID: openid } = cloud.getWXContext()
  if (!openid) return { success: false, message: '用户身份无效' }
  const { date } = event
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { success: false, message: '日期格式不正确' }
  const parsed = new Date(date + 'T00:00:00Z')
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) return { success: false, message: '日期无效' }
  const result = await db.collection('records').where({ _openid: openid, date }).field({ _id: false, date: true, amount: true, isWin: true }).limit(2).get()
  if (result.data.length > 1) return { success: false, message: '这一天存在重复账目，请核对数据库' }
  const record = result.data[0]
  if (!record) return { success: true, data: null }
  const amount = record.amount
  if (!Number.isSafeInteger(amount) || amount < 0 || amount > 99999 || typeof record.isWin !== 'boolean') return { success: false, message: '这一天账目数据异常，请核对数据库' }
  return { success: true, data: { date: record.date, amount, isWin: record.isWin } }
}
