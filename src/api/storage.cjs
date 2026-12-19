'use strict';

function createStorageAdapter(kvs) {
  return {
    get: key => kvs.get(key),
    set: (key, value) => kvs.set(key, value),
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

