// Preload for local test runs that must never open a socket or make a request.
// This intentionally fails closed, including loopback connections.
const deny = () => { throw new Error('NETWORK_DISABLED_FOR_LOCAL_TESTS'); };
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
globalThis.fetch = deny;
require('node:module').syncBuiltinESMExports();
