// Testläge: kopplar appen i en ram till simulatorn i föräldersidan via postMessage.
(function () {
  const params = new URLSearchParams(location.hash.slice(1));
  let seq = 0;
  const pending = {}, subs = {};
  const send = m => parent.postMessage(Object.assign({ pas: 1 }, m), '*');
  const sim = {
    id: params.get('id') || 'x',
    name: params.get('name') || '',
    role: params.get('role') || '',
    onPrefill: null,
    transport: {
      call(action, payload) {
        return new Promise((resolve, reject) => { const n = ++seq; pending[n] = { resolve, reject }; send({ type: 'call', n, action, payload }); });
      },
      subscribe(code, token, onView, onGone) {
        const n = ++seq; subs[n] = { onView, onGone }; send({ type: 'sub', n, code, token });
        return () => { delete subs[n]; send({ type: 'unsub', n }); };
      },
    },
  };
  addEventListener('message', e => {
    const m = e.data;
    if (e.source !== parent || !m || !m.pas) return;
    if (m.type === 'result' && pending[m.n]) { const p = pending[m.n]; delete pending[m.n]; m.ok ? p.resolve(m.data) : p.reject(new Error(m.error)); }
    else if (m.type === 'view' && subs[m.n]) subs[m.n].onView(m.view);
    else if (m.type === 'gone' && subs[m.n]) subs[m.n].onGone();
    else if (m.type === 'prefill' && sim.onPrefill) sim.onPrefill(m.code);
  });
  window.PA_SPARET_SIM = sim;
})();
