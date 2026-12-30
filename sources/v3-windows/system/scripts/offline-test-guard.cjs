// Preload for local test runs that must never open a socket or make a request.
// This intentionally fails closed, including loopback connections.
const deny = () => { throw new Error('NETWORK_DISABLED_FOR_LOCAL_TESTS'); };
const denyProcess = () => { throw new Error('CHILD_PROCESS_DISABLED_FOR_LOCAL_TESTS'); };
// Patch the shared CJS exports and synchronize named ESM builtin exports before
// loading application modules. Native scanners and key providers also use these APIs.
const childProcess = require('node:child_process');
for (const name of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) {
  childProcess[name] = denyProcess;
}
childProcess.ChildProcess.prototype.spawn = denyProcess;
require('node:cluster').fork = denyProcess;
require('node:worker_threads').Worker = class { constructor() { denyProcess(); } };
if (typeof process.execve === 'function') process.execve = denyProcess;
const net = require('node:net');
const tls = require('node:tls');
const http = require('node:http');
const https = require('node:https');
const dgram = require('node:dgram');
net.Socket.prototype.connect = deny;
net.Server.prototype.listen = deny;
net.connect = net.createConnection = tls.connect = deny;
http.request = http.get = https.request = https.get = deny;
dgram.createSocket = deny;
for (const name of ['bind','connect','send','sendto']) {
  if (typeof dgram.Socket?.prototype[name] === 'function') dgram.Socket.prototype[name] = deny;
}
globalThis.fetch = deny;
if (typeof globalThis.WebSocket === 'function') globalThis.WebSocket = class { constructor() { deny(); } };
require('node:http2').connect = deny;
const dns = require('node:dns');
for (const name of Object.keys(dns)) {
  if (/^(lookup|resolve|reverse)/.test(name) && typeof dns[name] === 'function') dns[name] = deny;
}
for (const name of Object.keys(dns.promises)) {
  if (/^(lookup|resolve|reverse)/.test(name) && typeof dns.promises[name] === 'function') dns.promises[name] = deny;
}
for (const Resolver of [dns.Resolver, dns.promises.Resolver]) {
  if (!Resolver) continue;
  for (const name of Object.getOwnPropertyNames(Resolver.prototype)) {
    if (/^(lookup|resolve|reverse)/.test(name) && typeof Resolver.prototype[name] === 'function') Resolver.prototype[name] = deny;
  }
}
require('node:module').syncBuiltinESMExports();
