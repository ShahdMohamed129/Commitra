'use strict';

function createStorageAdapter(kvs, whereConditions) {
  return {
    get: key => kvs.get(key),
    async listGrants(cursor, idPrefix = '') {
      let query = kvs.query().where('key', whereConditions.beginsWith('grant:' + idPrefix)).limit(20);
      if (cursor) query = query.cursor(cursor);
      return query.getMany();
    },
    set: (key, value) => kvs.set(key, value),
    setExpiring: (key, value, minutes) => kvs.set(key, value, { ttl: { unit: 'MINUTES', value: minutes } }),
    remove: key => kvs.delete(key),
    async acquire(key, token) {
      // Atomic create-if-absent. Lease outlasts the normal resolver timeout.
      try {
        await kvs.set(key, { token }, { keyPolicy: 'FAIL_IF_EXISTS', ttl: { unit: 'MINUTES', value: 2 } });
        return true;
      } catch (error) {
        if (await kvs.get(key)) return false;
        throw error;
      }
    },
    async release(key, token) {
      const lock = await kvs.get(key);
      if (lock?.token === token) await kvs.delete(key);
    },
  };
}

module.exports = { createStorageAdapter };

