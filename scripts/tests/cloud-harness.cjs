// In-memory SDK double: executes the actual recordApi source without network/database access.
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const nativeDate = Date;

function runtime(input, { clock = '2026-10-23T03:00:00Z', owner = 'u1', failUserUpdate = false } = {}) {
  const rows = structuredClone(input), users = [], calls = { get: 0, add: 0, update: 0, transaction: 0 };
  let sequence = rows.length;
  const clone = value => structuredClone(value);
  const matches = (row, filter) => Object.entries(filter).every(([key, value]) => value?.__gt !== undefined ? row[key] > value.__gt : row[key] === value);

  function query(source, filter = {}) {
    let fields = null, sort = null, limit = 100;
    return {
      field(value) { fields = value; return this; },
      orderBy(key, direction) { sort = [key, direction]; return this; },
      limit(value) { limit = value; return this; },
      async get() {
        calls.get++;
        let result = source.filter(item => matches(item, filter));
        if (sort) result.sort((a, b) => String(a[sort[0]]).localeCompare(String(b[sort[0]])) * (sort[1] === 'desc' ? -1 : 1));
        result = result.slice(0, limit).map(clone);
        if (fields) result = result.map(item => Object.fromEntries(Object.entries(fields).filter(([, enabled]) => enabled).flatMap(([key]) => Object.hasOwn(item, key) ? [[key, item[key]]] : [])));
        return { data: result };
      }
    };
  }

  const recordCollection = {
    where: filter => query(rows, filter),
    doc: id => ({ async update({ data }) {
      calls.update++;
      const record = rows.find(item => item._id === id);
      if (!record) throw new Error('missing record');
      Object.assign(record, clone(data));
      return { stats: { updated: 1 } };
    } }),
    async add({ data }) {
      calls.add++;
      if (rows.some(item => item._openid === data._openid && item.date === data.date)) throw new Error('E11000 duplicate key');
      const record = { ...clone(data), _id: `n${String(++sequence).padStart(5, '0')}` };
      rows.push(record);
      return { _id: record._id };
    }
  };
  const userCollection = {
    where: filter => ({
      ...query(users, filter),
      async update({ data }) {
        calls.update++;
        if (failUserUpdate) throw new Error('injected user version update failure');
        const selected = users.filter(item => matches(item, filter));
        selected.forEach(item => Object.assign(item, clone(data)));
        return { stats: { updated: selected.length } };
      }
    }),
    async add({ data }) {
      calls.add++;
      if (users.some(item => item._openid === data._openid)) throw new Error('E11000 duplicate key');
      const user = { ...clone(data), _id: `u${String(users.length + 1).padStart(5, '0')}` };
      users.push(user);
      return { _id: user._id };
    }
  };
  const db = { collection: name => name === 'users' ? userCollection : recordCollection, command: { gt: value => ({ __gt: value }) } };
  db.runTransaction = async callback => {
    calls.transaction++;
    const rowsBefore = clone(rows), usersBefore = clone(users), sequenceBefore = sequence;
    try { return { result: await callback(db), errMsg: 'runTransaction:ok' }; }
    catch (error) {
      rows.splice(0, rows.length, ...rowsBefore);
      users.splice(0, users.length, ...usersBefore);
      sequence = sequenceBefore;
      throw error;
    }
  };

  const cloud = { init() {}, getWXContext: () => ({ OPENID: owner }), database: () => db };
  class Clock extends nativeDate {
    constructor(...args) { super(...(args.length ? args : [typeof clock === 'function' ? clock() : clock])); }
    static now() { return new nativeDate(typeof clock === 'function' ? clock() : clock).getTime(); }
  }
  function load(name) {
    const cache = new Map();
    function execute(file) {
      if (cache.has(file)) return cache.get(file).exports;
      const module = { exports: {} };
      cache.set(file, module);
      const context = { module, exports: module.exports, Date: Clock, console: { warn() {} }, require(specifier) {
        if (specifier === 'wx-server-sdk') return cloud;
        let target = path.resolve(path.dirname(file), specifier);
        if (!path.extname(target)) target += '.js';
        return execute(target);
      } };
      vm.runInNewContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
      return module.exports;
    }
    return execute(path.join(root, 'cloudfunctions', name, 'index.js')).main;
  }
  return { rows, users, calls, load };
}

const row = (date, signed, id = 'r1', user = 'u1') => ({ _id: id, _openid: user, date, amount: Math.abs(signed), isWin: signed >= 0, createdAt: 10, updatedAt: 10 });
module.exports = { runtime, row };
