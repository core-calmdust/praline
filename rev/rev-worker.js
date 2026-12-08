// SPDX-License-Identifier: Apache-2.0
// The one-thread worker of praline-rev.js: engine.js (its own worker messages) and one more, 'levels' — the levels' settings
// (engine.js LEVELS), from which praline-rev.js makes the PRO settings' defaults.
importScripts('engine.js' + ((self.location && self.location.search) || ''));   // (the same ?v= as this file)
self.addEventListener('message', e => { if (e.data && e.data.type === 'levels') self.postMessage({ type: 'levels', levels: self.ReversiEngine.LEVELS }); });
