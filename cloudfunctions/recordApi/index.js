const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()
const handlers = {
  getRecordSnapshot: require('./actions/getRecordSnapshot'),
  checkRecordSnapshotVersion: require('./actions/checkRecordSnapshotVersion'),
  getRecord: require('./actions/getRecord'),
  saveRecord: require('./actions/saveRecord')
}

exports.main = async (event = {}) => {
  const action = event.action
  if (typeof action !== 'string' || !Object.prototype.hasOwnProperty.call(handlers, action)) {
    return { success: false, action: typeof action === 'string' ? action : '', code: 'INVALID_ACTION', message: '不支持的账目操作' }
  }
  const { OPENID: openid } = cloud.getWXContext()
  if (!openid) return { success: false, action, code: 'INVALID_OWNER', message: '用户身份无效，请重新打开小程序' }
  const result = await handlers[action](event, { db, openid, command: db.command })
  if (!result || result.success !== true) {
    return { success: false, action, code: result?.code || 'BUSINESS_ERROR', message: result?.message || '账目操作失败' }
  }
  const response = { success: true, action, owner: openid, data: result.data }
  if (Number.isSafeInteger(result.recordSnapshotVersion)) response.recordSnapshotVersion = result.recordSnapshotVersion
  return response
}
