// På spåret – spellogik. Delas av servern (server.js) och testläget i Claude.
// Allt som avgör vem som ser vad finns här: hostView/playerView.
(function (root) {
'use strict';
const LEVELS = [10, 8, 6, 4, 2];
const TIMER_GRACE_MS = 800; // spelarnas sista tangenttryck hinner fram innan svaren låses

// ---------- Inläsning av frågedokument ----------
// Klarar t.ex.
//   Destination 1: Paris            (eller "Svar: Paris" före/efter ledtrådarna)
//   10 poäng: Första ledtråden ...
//   8p: ...   6. ...   4) ...   2 - ...
//   Hint: / Note: ...  -> allt efter ordet tas bort, även följande rader fram till nästa ledtråd
const RX_LEVEL = /^(10|8|6|4|2)\s*(?:p(?:oäng|oints?|ts|\.)?|po)?\s*[:.)\-–—]\s*(.*)$/i;
const RX_LEVEL_P = /^(10|8|6|4|2)\s*(?:p|poäng|points?|pts)\b\s*(.*)$/i;
const RX_DEST = /^(?:destination|resmål|resa|stad|plats)\s*(?:nr\.?\s*)?(\d+)?\s*(?:[:.)\-–—]\s*(.*))?$/i;
const RX_ANSWER = /^(?:svar|rätt svar|answer|facit)\s*[:\-–—]\s*(.*)$/i;
const RX_NOTE = /(^|[\s(\[])(?:hint|hints|note|notes|notering)\b.*$/i;

function tidyLine(line) {
  return line.replace(/\*\*|__/g, '').replace(/^\s*(?:#+|[-*•]|>)\s*/, '').replace(/\s+/g, ' ').trim();
}
function cutNote(text) {
  const m = text.match(RX_NOTE);
  return { text: (m ? text.slice(0, m.index) : text).replace(/[\s(\[:\-–—]+$/, '').trim(), hadNote: !!m };
}
function parseQuestions(raw) {
  const blocks = [];
  let cur = null, lastIdx = -1, skipping = false;
  const fresh = () => { cur = { answer: '', clues: ['', '', '', '', ''] }; blocks.push(cur); lastIdx = -1; skipping = false; };
  const hasClues = b => b && b.clues.some(Boolean);
  for (const rawLine of String(raw || '').split(/\r?\n/)) {
    const line = tidyLine(rawLine);
    if (!line) continue;
    let m;
    if (/^(?:hint|hints|note|notes|notering)\b/i.test(line)) { skipping = true; continue; }
    if ((m = line.match(RX_LEVEL) || line.match(RX_LEVEL_P))) {
      const idx = LEVELS.indexOf(Number(m[1]));
      if (!cur || (cur.clues[idx] && idx <= lastIdx) || (idx === 0 && hasClues(cur))) {
        // Ny destination om tio-poängaren kommer igen, men behåll ett svar som stod precis före.
        const pendingAnswer = cur && !hasClues(cur) ? cur.answer : '';
        if (!cur || hasClues(cur)) fresh(); 
        if (pendingAnswer) cur.answer = pendingAnswer;
      }
      const { text, hadNote } = cutNote(m[2]);
      cur.clues[idx] = text; lastIdx = idx; skipping = hadNote;
      continue;
    }
    if ((m = line.match(RX_DEST)) && (m[1] || m[2])) {
      if (!cur || hasClues(cur) || cur.answer) fresh();
      const { text } = cutNote(m[2] || '');
      cur.answer = text; lastIdx = -1; skipping = false;
      continue;
    }
    if ((m = line.match(RX_ANSWER))) {
      if (!cur || cur.answer) fresh();
      const { text } = cutNote(m[1]);
      cur.answer = text; skipping = false;
      continue;
    }
    if (skipping || !cur || lastIdx < 0) continue; // rubriker och annat brus
    const { text, hadNote } = cutNote(line);
    if (text) cur.clues[lastIdx] = (cur.clues[lastIdx] + ' ' + text).trim();
    if (hadNote) skipping = true;
  }
  return blocks
    .filter(b => b.answer || hasClues(b))
    .map(b => ({ answer: b.answer.slice(0, 120), clues: b.clues.map(c => c.slice(0, 600)) }));
}
const normalize = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '');

function createEngine(games, opts = {}) {
  const online = opts.isOnline || (() => false);
  const webcrypto = (typeof globalThis !== 'undefined' && globalThis.crypto && globalThis.crypto.getRandomValues) ? globalThis.crypto : require('crypto').webcrypto;
    const randInt = n => { const a = new Uint32Array(1); webcrypto.getRandomValues(a); return a[0] % n; };
    const token = () => Array.from(webcrypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('');
  function newCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let c;
    do { c = Array.from({ length: 5 }, () => chars[randInt(chars.length)]).join(''); } while (games[c]);
    return c;
  }
  const clean = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

  // ---------- Vyer (vad varje roll får se) ----------
  function currentDest(g) { return g.destinations[g.destinations.length - 1] || null; }
  const questionFor = (g, d) => (g.questions || [])[d.qIdx ?? g.destinations.indexOf(d)] || null;
  const timerView = d => d.timer ? { remainingMs: Math.max(0, d.timer.endsAt - Date.now()), seconds: d.timer.seconds } : null;
  const revealed = (q, d) => q ? q.clues.slice(0, d.levelIdx + 1).map((text, i) => ({ level: LEVELS[i], text })) : [];

  function hostView(g) {
    const d = currentDest(g);
    return {
      role: 'host',
      code: g.code,
      title: g.title,
      status: g.status,
      levels: LEVELS,
      destinationNumber: g.destinations.length,
      questions: g.questions || [],
      destination: d && {
        phase: d.phase,
        level: LEVELS[d.levelIdx],
        levelIdx: d.levelIdx,
        timer: timerView(d),
        question: questionFor(g, d),
        answers: g.order.map(pid => {
          const a = d.answers[pid];
          return { playerId: pid, name: g.players[pid].name, locked: !!a, text: a?.text ?? null, level: a?.level ?? null, correct: a?.correct ?? null, auto: !!a?.auto };
        }),
      },
      players: g.order.map(pid => ({ id: pid, name: g.players[pid].name, score: g.players[pid].score, online: online(g.code, pid) })),
      history: g.destinations.filter(x => x.phase === 'scored').map((x, i) => ({
        number: i + 1,
        results: g.order.map(pid => ({ name: g.players[pid].name, points: x.answers[pid]?.correct ? x.answers[pid].level : 0, text: x.answers[pid]?.text ?? null, level: x.answers[pid]?.level ?? null })),
      })),
    };
  }

  function playerView(g, pid) {
    const d = currentDest(g);
    const p = g.players[pid];
    const a = d && d.answers[pid];
    return {
      role: 'player',
      code: g.code,
      title: g.title,
      status: g.status,
      levels: LEVELS,
      me: { id: pid, name: p.name },
      playerCount: g.order.length,
      playerNames: g.status === 'lobby' ? g.order.map(id => g.players[id].name) : undefined,
      destinationNumber: g.destinations.length,
      destination: d && {
        phase: d.phase,
        level: LEVELS[d.levelIdx],
        levelIdx: d.levelIdx,
        timer: timerView(d),
        // Spelaren ser bara ledtrådarna som lästs upp hittills – aldrig rätt svar, rätt/fel eller poäng.
        clues: revealed(questionFor(g, d), d),
        myAnswer: a ? { text: a.text, level: a.level, auto: !!a.auto } : null,
        myDraft: a ? '' : (d.drafts?.[pid] || ''),
      },
    };
  }

  // ---------- Behörighet ----------
  function auth(code, tok) {
    const g = games[String(code || '').toUpperCase()];
    if (!g || !tok) return null;
    if (tok === g.hostToken) return { g, role: 'host' };
    const pid = Object.keys(g.players).find(id => g.players[id].token === tok);
    if (pid) return { g, role: 'player', pid };
    return null;
  }

  // ---------- Åtgärder ----------
  class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
  const fail = (status, msg) => { throw new HttpError(status, msg); };

  function newDest(g) { return { phase: 'playing', levelIdx: 0, answers: {}, drafts: {}, timer: null, qIdx: g.destinations.length }; }

  function closeDest(g, d) {
    d.phase = 'judging';
    d.timer = null;
    const q = questionFor(g, d);
    for (const a of Object.values(d.answers)) {
      if (a.correct === undefined) a.correct = null;
      // Förslag: exakt rätt stavat svar markeras som rätt. Hosten kan ändra.
      if (a.correct === null && q && q.answer && normalize(a.text) === normalize(q.answer)) a.correct = true;
    }
  }

  // Körs regelbundet av servern/testläget. När timern gått ut: nästa nivå, eller på sista nivån låses utkasten in. Returnerar ändrade grupper.
  function tick(now = Date.now()) {
    const changed = [];
    for (const g of Object.values(games)) {
      const d = currentDest(g);
      if (g.status !== 'playing' || !d || d.phase !== 'playing' || !d.timer || now < d.timer.endsAt + TIMER_GRACE_MS) continue;
      if (d.levelIdx < LEVELS.length - 1) {
        // Före sista nivån avslutar timern bara nivån: spelet går vidare till nästa, inget skickas in.
        d.timer = null;
        d.levelIdx++;
        changed.push(g.code);
        continue;
      }
      // På 2 poäng: lås in allas påbörjade svar och stäng destinationen.
      for (const pid of g.order) {
        const text = clean(d.drafts?.[pid], 80);
        if (!d.answers[pid] && text) d.answers[pid] = { text, level: LEVELS[d.levelIdx], lockedAt: now, correct: null, auto: true };
      }
      d.drafts = {};
      closeDest(g, d);
      changed.push(g.code);
    }
    return changed;
  }

  const actions = {
    create(body) {
      const code = newCode();
      const g = {
        code,
        title: clean(body.title, 60) || 'På spåret',
        hostToken: token(),
        status: 'lobby',
        players: {},
        order: [],
        destinations: [],
        createdAt: Date.now(),
      };
      games[code] = g;
      return { code, token: g.hostToken, role: 'host' };
    },

    join(body) {
      const g = games[String(body.code || '').toUpperCase().trim()];
      if (!g) fail(404, 'Hittade ingen grupp med den koden.');
      const name = clean(body.name, 30);
      if (!name) fail(400, 'Skriv ett namn eller lagnamn.');
      if (g.status !== 'lobby') fail(409, 'Spelet har redan börjat. Be hosten om en ny grupp.');
      if (g.order.some(id => g.players[id].name.toLowerCase() === name.toLowerCase())) fail(409, 'Det namnet är redan taget i gruppen.');
      if (g.order.length >= 50) fail(409, 'Gruppen är full.');
      const id = token().slice(0, 8);
      g.players[id] = { id, name, token: token(), score: 0 };
      g.order.push(id);
      return { code: g.code, token: g.players[id].token, role: 'player', name };
    },

    kick({ g, role }, body) {
      if (role !== 'host') fail(403, 'Bara hosten kan göra det.');
      if (g.status !== 'lobby') fail(409, 'Man kan bara ta bort spelare i lobbyn.');
      if (!g.players[body.playerId]) fail(404, 'Spelaren finns inte.');
      delete g.players[body.playerId];
      g.order = g.order.filter(id => id !== body.playerId);
    },

    start({ g, role }) {
      if (role !== 'host') fail(403, 'Bara hosten kan starta.');
      if (g.status !== 'lobby') fail(409, 'Spelet har redan startat.');
      if (g.order.length === 0) fail(409, 'Minst en spelare måste gå med först.');
      g.status = 'playing';
      g.destinations.push(newDest(g));
    },

    nextLevel({ g, role }) {
      if (role !== 'host') fail(403, 'Bara hosten kan byta nivå.');
      const d = currentDest(g);
      if (g.status !== 'playing' || !d || d.phase !== 'playing') fail(409, 'Ingen pågående destination.');
      if (d.levelIdx >= LEVELS.length - 1) fail(409, 'Redan på sista nivån (2 poäng).');
      d.levelIdx++;
      d.timer = null;
    },

    closeDestination({ g, role }) {
      if (role !== 'host') fail(403, 'Bara hosten kan göra det.');
      const d = currentDest(g);
      if (!d || d.phase !== 'playing') fail(409, 'Destinationen är inte öppen.');
      closeDest(g, d);
    },

    reopenDestination({ g, role }) {
      if (role !== 'host') fail(403, 'Bara hosten kan göra det.');
      const d = currentDest(g);
      if (!d || d.phase !== 'judging') fail(409, 'Går bara innan poängen delats ut.');
      d.phase = 'playing';
      d.timer = null;
    },

    judge({ g, role }, body) {
      if (role !== 'host') fail(403, 'Bara hosten kan rätta.');
      const d = currentDest(g);
      if (!d || d.phase !== 'judging') fail(409, 'Stäng destinationen innan du rättar.');
      const a = d.answers[body.playerId];
      if (!a) fail(404, 'Spelaren har inget svar.');
      a.correct = body.correct === null ? null : !!body.correct;
    },

    award({ g, role }) {
      if (role !== 'host') fail(403, 'Bara hosten kan dela ut poäng.');
      const d = currentDest(g);
      if (!d || d.phase !== 'judging') fail(409, 'Inget att dela ut.');
      if (Object.values(d.answers).some(a => a.correct === null)) fail(409, 'Markera alla svar som rätt eller fel först.');
      for (const [pid, a] of Object.entries(d.answers)) {
        if (a.correct && g.players[pid]) g.players[pid].score += a.level;
      }
      d.phase = 'scored';
    },

    nextDestination({ g, role }) {
      if (role !== 'host') fail(403, 'Bara hosten kan gå vidare.');
      const d = currentDest(g);
      if (g.status !== 'playing' || !d || d.phase !== 'scored') fail(409, 'Dela ut poängen innan nästa destination.');
      g.destinations.push(newDest(g));
    },

    finish({ g, role }) {
      if (role !== 'host') fail(403, 'Bara hosten kan avsluta.');
      const d = currentDest(g);
      if (d && d.phase !== 'scored') fail(409, 'Dela ut poängen för destinationen först.');
      g.status = 'finished';
    },

    lock({ g, role, pid }, body) {
      if (role !== 'player') fail(403, 'Bara spelare kan låsa svar.');
      const d = currentDest(g);
      if (g.status !== 'playing' || !d || d.phase !== 'playing') fail(409, 'Det går inte att svara just nu.');
      if (d.answers[pid]) fail(409, 'Du har redan låst ett svar för den här destinationen.');
      const text = clean(body.text, 80);
      if (!text) fail(400, 'Skriv vart ni tror att resan går.');
      d.answers[pid] = { text, level: LEVELS[d.levelIdx], lockedAt: Date.now(), correct: null };
      if (d.drafts) delete d.drafts[pid];
    },

    // Spelarens påbörjade svar sparas löpande så att det kan skickas in när timern tar slut.
    draft({ g, role, pid }, body) {
      if (role !== 'player') fail(403, 'Bara spelare har utkast.');
      const d = currentDest(g);
      if (g.status !== 'playing' || !d || d.phase !== 'playing' || d.answers[pid]) return { ok: true, silent: true };
      d.drafts = d.drafts || {};
      d.drafts[pid] = clean(body.text, 80);
      return { ok: true, silent: true };
    },

    startTimer({ g, role }, body) {
      if (role !== 'host') fail(403, 'Bara hosten kan starta timern.');
      const d = currentDest(g);
      if (g.status !== 'playing' || !d || d.phase !== 'playing') fail(409, 'Timern kan bara startas när destinationen är öppen.');
      const seconds = Math.round(Number(body.seconds));
      if (!(seconds >= 3 && seconds <= 600)) fail(400, 'Välj mellan 3 och 600 sekunder.');
      d.timer = { seconds, endsAt: Date.now() + seconds * 1000 };
    },

    stopTimer({ g, role }) {
      if (role !== 'host') fail(403, 'Bara hosten kan stoppa timern.');
      const d = currentDest(g);
      if (d) d.timer = null;
    },

    importQuestions({ g, role }, body) {
      if (role !== 'host') fail(403, 'Bara hosten kan läsa in frågor.');
      if (g.status === 'finished') fail(409, 'Spelet är slut.');
      const text = String(body.text || '').slice(0, 200000);
      const qs = parseQuestions(text);
      if (text.trim() && !qs.length) fail(400, 'Hittade inga ledtrådar. Varje ledtråd behöver börja med poängen, t.ex. "10 poäng: ...".');
      g.questions = qs.slice(0, 100);
      return { ok: true, count: g.questions.length };
    },
  };


  function viewFor(code, tok) {
    const a = auth(code, tok);
    if (!a) return null;
    return a.role === 'host' ? hostView(a.g) : playerView(a.g, a.pid);
  }

  function perform(name, body) {
    const fn = Object.prototype.hasOwnProperty.call(actions, name) ? actions[name] : null;
    if (!fn) fail(404, 'Okänd åtgärd.');
    let result;
    if (name === 'create' || name === 'join') {
      result = fn(body);
    } else {
      const a = auth(body.code, body.token);
      if (!a) fail(401, 'Okänd grupp eller sessionen har gått ut.');
      result = fn(a, body);
    }
    const silent = !!(result && result.silent);
    if (result) delete result.silent;
    return { code: (result && result.code) || String(body.code || '').toUpperCase(), result: result || { ok: true }, silent };
  }

  return { games, auth, viewFor, perform, tick, HttpError };
}

const api = { createEngine, parseQuestions, LEVELS };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else root.PaSparetEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
