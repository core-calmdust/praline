// SPDX-License-Identifier: Apache-2.0
// Runs a browser worker script of Praline REV (engine.js, mt-worker.js) in a Node.js worker thread: the few things a Web Worker
// has (self, postMessage, onmessage / addEventListener('message'), importScripts) on top of worker_threads. praline-rev.js
// starts these when it runs in Node.
'use strict';
const { parentPort, workerData } = require('worker_threads');
const fs = require('fs'), path = require('path'), vm = require('vm');
globalThis.self = globalThis;
const listeners = [];
self.addEventListener = (t, f) => { if (t === 'message') listeners.push(f); };
self.removeEventListener = (t, f) => { const i = listeners.indexOf(f); if (i >= 0) listeners.splice(i, 1); };
self.postMessage = (m, tr) => parentPort.postMessage(m, tr);
self.importScripts = (...urls) => { for (const u of urls) { const f = path.join(__dirname, String(u).split('?')[0]); vm.runInThisContext(fs.readFileSync(f, 'utf8'), { filename: f }); } };
parentPort.on('message', data => {
  const ev = { data }, om = self.onmessage;   // (the handler as it was when the message came: a listener may set a new one)
  for (const f of listeners.slice()) f(ev);
  if (typeof om === 'function') om(ev);
});
self.importScripts(workerData.script);
