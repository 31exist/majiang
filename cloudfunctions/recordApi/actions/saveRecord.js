const { ensureUserVersion } = require('../shared/userVersion')

const retryableTransactionError = error => /duplicate|E11000|唯一索引|重复键|transaction conflict|write conflict|事务冲突/i.test(String(error?.message || '') + String(error?.errMsg || ''))

module.exports = async (event, { db, openid }) => {
  const { date, amount, isWin } = event
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { success: false, code: 'INVALID_DATE', message: '日期格式不正确' }
  const parsed = new Date(date + 'T00:00:00Z')
  const today = new Date(Date.now() + 28800000).toISOString().slice(0, 10)
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date || date < '2026-01-01' || date > today) return { success: false, code: 'INVALID_DATE', message: '记账日期须在2026年1月1日至今天之间' }
  if (!Number.isInteger(amount) || amount < 0 || amount > 99999 || typeof isWin !== 'boolean') return { success: false, code: 'INVALID_AMOUNT', message: '金额须为0到99999的整元数字，输赢选项须有效' }

  await ensureUserVersion(db, openid)
  const updatedAt = Date.now()
  let committed
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const transactionResult = await db.runTransaction(async transaction => {
        const records = transaction.collection('records')
        const users = transaction.collection('users')
        const [dayResult, userResult] = await Promise.all([
          records.where({ _openid: openid, date }).field({ _id: true }).limit(2).get(),
          users.where({ _openid: openid }).field({ _id: true, recordSnapshotVersion: true }).limit(2).get()
        ])
        if (dayResult.data.length > 1) return { error: { code: 'DUPLICATE_RECORD', message: '这一天存在重复账目，请先核对数据库' } }
        if (userResult.data.length !== 1) return { error: { code: 'INVALID_USER', message: '用户快照记录异常，请核对数据库' } }
        const user = userResult.data[0]
        if (!Number.isSafeInteger(user.recordSnapshotVersion) || user.recordSnapshotVersion < 1 || user.recordSnapshotVersion >= Number.MAX_SAFE_INTEGER) {
          return { error: { code: 'INVALID_SNAPSHOT_VERSION', message: '用户快照版本异常，请核对数据库' } }
        }

        const fields = { amount, isWin, updatedAt }
        let operation
        if (dayResult.data.length === 1) {
          const result = await records.doc(dayResult.data[0]._id).update({ data: fields })
          if (result.stats?.updated !== 1) throw new Error('账目更新失败')
          operation = 'updated'
        } else {
          await records.add({ data: { _openid: openid, date, ...fields, createdAt: updatedAt } })
          operation = 'created'
        }

        const recordSnapshotVersion = user.recordSnapshotVersion + 1
        const versionResult = await users.where({ _id: user._id }).update({ data: { recordSnapshotVersion, updatedAt } })
        if (versionResult.stats?.updated !== 1) throw new Error('用户快照版本更新失败')
        return { operation, recordSnapshotVersion }
      })
      committed = transactionResult && Object.prototype.hasOwnProperty.call(transactionResult, 'result') ? transactionResult.result : transactionResult
      break
    } catch (error) {
      if (attempt === 0 && retryableTransactionError(error)) continue
      throw error
    }
  }

  if (committed?.error) return { success: false, ...committed.error }
  if (!committed || !Number.isSafeInteger(committed.recordSnapshotVersion)) throw new Error('保存事务未返回快照版本')
  return {
    success: true,
    recordSnapshotVersion: committed.recordSnapshotVersion,
    data: { date, amount, isWin, updatedAt, operation: committed.operation }
  }
}
