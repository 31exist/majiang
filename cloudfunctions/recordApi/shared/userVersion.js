async function readUser(users, openid) {
  const result = await users.where({ _openid: openid }).field({ _id: true, recordSnapshotVersion: true }).limit(2).get()
  if (result.data.length > 1) throw new Error('用户表存在重复记录，请核对数据库')
  return result.data[0] || null
}

async function ensureUserVersion(db, openid) {
  const users = db.collection('users')
  let user = await readUser(users, openid)
  if (user) {
    if (!Number.isSafeInteger(user.recordSnapshotVersion) || user.recordSnapshotVersion < 1) throw new Error('用户快照版本异常，请核对数据库')
    return user.recordSnapshotVersion
  }
  try {
    const now = Date.now()
    await users.add({ data: { _openid: openid, recordSnapshotVersion: 1, createdAt: now, updatedAt: now } })
    return 1
  } catch (error) {
    if (!/duplicate|E11000|唯一索引|重复键/i.test(String(error.message || '') + String(error.errMsg || ''))) throw error
    user = await readUser(users, openid)
    if (!user || !Number.isSafeInteger(user.recordSnapshotVersion) || user.recordSnapshotVersion < 1) throw error
    return user.recordSnapshotVersion
  }
}

module.exports = { ensureUserVersion }
