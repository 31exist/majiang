const { ensureUserVersion } = require('../shared/userVersion')

module.exports = async (event, { db, openid }) => ({ success: true, recordSnapshotVersion: await ensureUserVersion(db, openid), data: null })
