module.exports = async (event, { db, openid }) => {
  const { date } = event
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { success: false, code: 'INVALID_DATE', message: '日期格式不正确' }
  const parsed = new Date(date + 'T00:00:00Z')
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) return { success: false, code: 'INVALID_DATE', message: '日期无效' }
  const result = await db.collection('records').where({ _openid: openid, date }).field({ _id: false, date: true, amount: true, isWin: true, updatedAt: true }).limit(2).get()
  if (result.data.length > 1) return { success: false, code: 'DUPLICATE_RECORD', message: '这一天存在重复账目，请核对数据库' }
  const record = result.data[0]
  if (!record) return { success: true, data: null }
  if (!Number.isSafeInteger(record.amount) || record.amount < 0 || record.amount > 99999 || typeof record.isWin !== 'boolean' || !Number.isFinite(record.updatedAt)) return { success: false, code: 'INVALID_RECORD', message: '这一天账目数据异常，请核对数据库' }
  return { success: true, data: { date: record.date, amount: record.amount, isWin: record.isWin, updatedAt: record.updatedAt } }
}
