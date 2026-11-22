import { MongoMemoryServer, MongoMemoryReplSet } from 'mongodb-memory-server';

// Raise mongodb-memory-server launch timeout to 60000ms to prevent Windows startup flakes
const origServerCreate = MongoMemoryServer.create;
MongoMemoryServer.create = function (opts = {}) {
  const instance = { launchTimeout: 60000, ...(opts.instance || {}) };
  return origServerCreate.call(this, { ...opts, instance });
};

const origReplSetCreate = MongoMemoryReplSet.create;
MongoMemoryReplSet.create = function (opts = {}) {
  const instanceOpts = Array.isArray(opts.instanceOpts)
    ? opts.instanceOpts.map((o) => ({ launchTimeout: 60000, ...o }))
    : [{ launchTimeout: 60000 }];
  return origReplSetCreate.call(this, { ...opts, instanceOpts });
};
