// SPDX-License-Identifier: Apache-2.0
// One thread of Praline REV's multi-thread search (praline-rev.js starts these): engine.js on an engine_mt.wasm instance that
// shares one memory (the weights, the transposition table, Praline's split points) with the other threads.
// Thread 0 is the lead: it gets the jobs (think / analyze, engine.js's worker messages). The helpers (id 1, 2, …) get a 'help'
// message for the same position: they wait in engine.c's mt_idle and take the remaining moves at the lead's split points
// (Young Brothers Wait; from the 10th thread on, Lazy SMP: their own search of the root on the shared table), until the page
// stops every thread (ctl[0] = 1 and mt_stop).
self.addEventListener('message', function boot(e) {
  const m = e.data; if (!m || m.type !== 'mtinit') return;
  self.removeEventListener('message', boot);
  try {
    const X = new WebAssembly.Instance(m.module, { env: { memory: m.mem, now: () => Date.now() } }).exports;
    X.mt_stack(m.top); X.mt_thread(m.tls, m.id);   // (id: the busy marks' owner, Praline)
    self.REVERSI_WX = Object.assign({}, X, { memory: m.mem });   // engine.js reads WX.memory
    self.REVERSI_SPLIT = m.ctl;
    importScripts('engine.js' + ((self.location && self.location.search) || ''));   // (the same ?v= as this file)
  } catch (err) { self.postMessage({ type: 'mtready', error: String(err && err.message || err) }); return; }
  const id = m.id, ctl = m.ctl, cnt = m.cnt, R = self.ReversiEngine;
  self.addEventListener('message', e => { if (e.data && e.data.type === 'levels') self.postMessage({ type: 'levels', levels: R.LEVELS }); });   // (as rev-worker.js)
  if (id > 0) {
    const own = self.onmessage;
    self.onmessage = ev => {
      const h = ev.data;
      if (!h || h.type !== 'help') { own(ev); return; }
      let nodes = 0;
      try {
        for (let k = 0; k < 50 && !Atomics.load(ctl, 0); k++) {
          const r = R.think(h.cells, h.toMove, { cfg: h.cfg, time: 1e9, noBook: true, variety: false, rot: id }, p => { cnt[id] = nodes + (p.nodes || 0); });
          nodes += r.nodes || 0; cnt[id] = nodes;
        }
      } catch (err) { console.warn(err); }
      self.postMessage({ type: 'done', job: h.job, nodes });
    };
  }
  self.postMessage({ type: 'mtready' });
});
