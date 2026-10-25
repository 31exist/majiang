#!/usr/bin/env node
// Offline, read-only audit. Export records first. This script never connects to or writes a database.
const fs = require('node:fs');
const path = process.argv[2];
if (!path) { console.error('Usage: node scripts/audit-records.cjs /absolute/path/records.json'); process.exit(1); }
const raw = fs.readFileSync(path, 'utf8').replace(/^\uFEFF/, '').trim();
let parsed;
try { parsed = JSON.parse(raw); }
catch (_) { parsed = raw.split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line)); }
const rows = Array.isArray(parsed) ? parsed : Array.isArray(parsed.data) ? parsed.data : [parsed];
const groups = new Map(), invalid = [], obsoleteFields = [];
let total = 0;
for (const record of rows) {
  const reasons = [];
  const date = record.date;
  const parsedDate = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(date + 'T00:00:00Z') : null;
  if (typeof record._openid !== 'string' || !record._openid) reasons.push('_openid缺失或不是字符串');
  if (!parsedDate || !Number.isFinite(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date || date < '2020-01-01') reasons.push('日期无效或早于2020年');
  const today = new Date(Date.now() + 28800000).toISOString().slice(0, 10);
  if (typeof date === 'string' && date > today) reasons.push('未来日期');
  const amount = record.amount;
  if (!Number.isInteger(amount) || amount < 0 || amount > 99999) reasons.push('amount须为Number类型的0至99999整元金额');
  if (typeof record.isWin !== 'boolean') reasons.push('isWin不是布尔值');
  const signed = record.isWin === true ? amount : -amount;
  if (Object.prototype.hasOwnProperty.call(record, 'signed')) obsoleteFields.push({ _id: record._id, field: 'signed', note: '已废弃；新代码不读取此字段，可清空测试数据后重新创建' });
  const key = JSON.stringify([record._openid, date]);
  const group = groups.get(key) || [];
  group.push({ _id: record._id, date, amount: record.amount, isWin: record.isWin, createdAt: record.createdAt, updatedAt: record.updatedAt }); groups.set(key, group);
  if (reasons.length) invalid.push({ _id: record._id, reasons });
  if (Number.isSafeInteger(signed)) total += signed;
}
const duplicates = [...groups].filter(([,list]) => list.length > 1).map(([key,records]) => ({ userAndDate: JSON.parse(key), records }));
console.log(JSON.stringify({ readOnly: true, count: rows.length, readyForUniqueIndex: duplicates.length === 0 && invalid.length === 0, sumSignedForReview: total, duplicates, invalid, obsoleteFields }, null, 2));
if (duplicates.length || invalid.length) process.exitCode = 2;
