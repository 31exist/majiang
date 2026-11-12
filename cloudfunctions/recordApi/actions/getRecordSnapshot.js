const { ensureUserVersion } = require('../shared/userVersion')

const PAGE_SIZE = 500

async function readAllRecords(db, openid, command) {
  const data = [], dates = new Set()
  let cursor = ''
  while (true) {
    const where = cursor ? { _openid: openid, _id: command.gt(cursor) } : { _openid: openid }
    const result = await db.collection('records').where(where)
      .field({ _id: true, date: true, amount: true, isWin: true, updatedAt: true })
      .orderBy('_id', 'asc').limit(PAGE_SIZE).get()
    for (const record of result.data) {
      const parsed = typeof record.date === 'string' ? new Date(record.date + 'T00:00:00Z') : null
      if (dates.has(record.date) || !parsed || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== record.date || !Number.isSafeInteger(record.amount) || record.amount < 0 || record.amount > 99999 || typeof record.isWin !== 'boolean' || !Number.isFinite(record.updatedAt)) {
        return { error: { code: 'INVALID_RECORDS', message: '历史账目存在重复或异常，请核对数据库' } }
      }
      dates.add(record.date)
      data.push({ date: record.date, amount: record.amount, isWin: record.isWin, updatedAt: record.updatedAt })
    }
    if (result.data.length < PAGE_SIZE) break
    cursor = result.data[result.data.length - 1]._id
  }
  data.sort((a, b) => a.date.localeCompare(b.date))
  return { data }
}

module.exports = async (event, { db, openid, command }) => {
  for (let attempt = 0; attempt < 3; attempt++) {
    const recordSnapshotVersion = await ensureUserVersion(db, openid)
    const result = await readAllRecords(db, openid, command)
    if (result.error) return { success: false, ...result.error }
    const confirmedVersion = await ensureUserVersion(db, openid)
    if (confirmedVersion === recordSnapshotVersion) return { success: true, recordSnapshotVersion, data: result.data }
  }
  return { success: false, code: 'SNAPSHOT_BUSY', message: '账目正在更新，请稍后重试' }
}
