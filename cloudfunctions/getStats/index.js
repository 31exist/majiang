const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const _ = db.command
const $ = _.aggregate

exports.main = async (event = {}) => {
  const { OPENID: openid } = cloud.getWXContext()
  if (!openid) return { success: false, message: '用户身份无效' }
  const current = new Date(Date.now() + 28800000)
  if (event.identityOnly === true) return { success: true, owner: openid }
  const year = event.year === undefined ? current.getUTCFullYear() : event.year
  const month = event.month === undefined ? current.getUTCMonth() + 1 : event.month
  if (!Number.isInteger(year) || year < 2020 || year > 2099 || !Number.isInteger(month) || month < 1 || month > 12) return { success: false, message: '统计年月无效' }
  const scopes = event.scopes === undefined ? ['total', 'month', 'year'] : event.scopes
  if (!Array.isArray(scopes) || !scopes.length || scopes.some(key => !['total', 'month', 'year'].includes(key)) || new Set(scopes).size !== scopes.length) return { success: false, message: '统计范围无效' }
  const startDate = event.startDate === undefined ? '' : event.startDate
  const today = current.toISOString().slice(0, 10)
  if (typeof startDate !== 'string') return { success: false, message: '累计起始日期无效' }
  if (startDate) {
    const parsed = /^\d{4}-\d{2}-\d{2}$/.test(startDate) ? new Date(startDate + 'T00:00:00Z') : null
    if (!parsed || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== startDate || startDate > today) return { success: false, message: '累计起始日期无效' }
  }
  const yearStart = `${year}-01-01`, yearEnd = `${year + 1}-01-01`
  const monthStart = `${year}-${String(month).padStart(2, '0')}-01`
  const monthEnd = month === 12 ? yearEnd : `${year}-${String(month + 1).padStart(2, '0')}-01`
  // Query only the union of requested ranges. Historical total has no upper bound.
  const starts = scopes.map(key => key === 'total' ? startDate : key === 'year' ? yearStart : monthStart)
  const lowerBound = starts.includes('') ? '' : starts.sort()[0]
  const upperBound = scopes.includes('total') ? '' : scopes.includes('year') ? yearEnd : monthEnd
  const where = { _openid: openid }
  if (lowerBound) where.date = upperBound ? _.gte(lowerBound).and(_.lt(upperBound)) : _.gte(lowerBound)
  const totalsGroup = { _id: null, maxPerDay: $.max('$count'), invalid: $.sum('$invalid') }
  if (scopes.includes('total')) totalsGroup.total = $.sum(startDate ? $.cond({ if: $.gte(['$_id', startDate]), then: '$net', else: 0 }) : '$net')
  if (scopes.includes('month')) totalsGroup.month = $.sum($.cond({ if: $.and([$.gte(['$_id', monthStart]), $.lt(['$_id', monthEnd])]), then: '$net', else: 0 }))
  if (scopes.includes('year')) totalsGroup.year = $.sum($.cond({ if: $.and([$.gte(['$_id', yearStart]), $.lt(['$_id', yearEnd])]), then: '$net', else: 0 }))
  let totals
  try {
    const result = await db.collection('records').aggregate().match(where)
      // The sign is derived inside this single query; no stored signed field.
      .project({ date: 1, numericAmount: $.add(['$amount', 0]), isWin: 1 })
      .group({
        _id: '$date',
        net: $.sum($.cond({ if: $.eq(['$isWin', true]), then: '$numericAmount', else: $.multiply(['$numericAmount', -1]) })),
        count: $.sum(1),
        invalid: $.sum($.cond({ if: $.and([
          $.eq([$.mod(['$numericAmount', 1]), 0]), $.gte(['$numericAmount', 0]), $.lte(['$numericAmount', 99999]),
          $.or([$.eq(['$isWin', true]), $.eq(['$isWin', false])])
        ]), then: 0, else: 1 }))
      })
      .group(totalsGroup).end()
    const row = result.list[0]
    if (row && row.maxPerDay > 1) return { success: false, message: '存在同一天的重复账目，请先核对数据库' }
    if (row && row.invalid > 0) return { success: false, message: '统计中有非整元或缺失金额，请核对数据库' }
    totals = Object.fromEntries(scopes.map(key => [key, row ? row[key] : 0]))
  } catch (error) {
    // Only operator/type compatibility errors use the complete fallback. Network/auth errors still fail.
    const message = String(error.message || '') + String(error.errMsg || '')
    if (!/numeric|number|convert|type|unsupported|not supported|unrecognized|InvalidPipelineOperator|not a function|数值|类型|不支持/i.test(message)) throw error
    console.warn('[getStats] compatible scan:', message)
    const all = await scanNumericFallback(where, startDate, monthStart, monthEnd, yearStart, yearEnd)
    totals = Object.fromEntries(scopes.map(key => [key, all[key]]))
  }
  if (!Object.values(totals).every(Number.isSafeInteger)) return { success: false, message: '统计金额不是安全整数，请核对数据库' }
  return { success: true, data: totals, period: { year, month } }
}

async function scanNumericFallback(where, startDate, monthStart, monthEnd, yearStart, yearEnd) {
  const totals = { total: 0, month: 0, year: 0 }, dates = new Set()
  let cursor = ''
  while (true) {
    const filter = cursor ? { ...where, _id: _.gt(cursor) } : where
    const result = await db.collection('records').where(filter).field({ _id: true, date: true, amount: true, isWin: true }).orderBy('_id', 'asc').limit(100).get()
    for (const record of result.data) {
      if (dates.has(record.date)) throw new Error('存在同一天的重复账目，请先核对数据库')
      dates.add(record.date)
      if (!Number.isInteger(record.amount) || record.amount < 0 || record.amount > 99999 || typeof record.isWin !== 'boolean' || typeof record.date !== 'string') throw new Error('账目数据异常，请核对数据库')
      const signed = record.isWin ? record.amount : -record.amount
      if (!startDate || record.date >= startDate) totals.total += signed
      if (record.date >= monthStart && record.date < monthEnd) totals.month += signed
      if (record.date >= yearStart && record.date < yearEnd) totals.year += signed
    }
    if (result.data.length < 100) return totals
    cursor = result.data[result.data.length - 1]._id
  }
}
