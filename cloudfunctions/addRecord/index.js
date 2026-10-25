const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const records = db.collection('records')

exports.main = async (event = {}) => {
  const { OPENID: openid } = cloud.getWXContext()
  if (!openid) return { success: false, message: '用户身份无效，请重新打开小程序' }
  const { date, amount, isWin } = event
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { success: false, message: '日期格式不正确' }
  const parsed = new Date(date + 'T00:00:00Z')
  const today = new Date(Date.now() + 28800000).toISOString().slice(0, 10)
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date || date < '2025-01-01' || date > today) return { success: false, message: '记账日期须在2025年1月1日至今天之间' }
  if (typeof amount !== 'number' || !Number.isInteger(amount) || amount < 0 || amount > 99999 || typeof isWin !== 'boolean') return { success: false, message: '金额须为0到99999的整元数字，输赢选项须有效' }
  const fields = { amount, isWin, updatedAt: Date.now() }
  const findDay = () => records.where({ _openid: openid, date }).field({ _id: true }).limit(2).get()
  const existing = await findDay()
  if (existing.data.length > 1) return { success: false, message: '这一天存在重复账目，请先核对数据库' }
  if (existing.data.length === 1) {
    await records.doc(existing.data[0]._id).update({ data: fields })
    return { success: true, updated: true, date }
  }
  try {
    await records.add({ data: { _openid: openid, date, ...fields, createdAt: fields.updatedAt } })
    return { success: true, updated: false, date }
  } catch (error) {
    // The unique (_openid,date) index is REQUIRED. Resolve only a confirmed duplicate-key race.
    if (!/duplicate|E11000|唯一索引|重复键/i.test(String(error.message || '') + String(error.errMsg || ''))) throw error
    const concurrent = await findDay()
    if (concurrent.data.length !== 1) throw error
    await records.doc(concurrent.data[0]._id).update({ data: fields })
    return { success: true, updated: true, date }
  }
}
