// Two people in one file at once.
import { wander } from './wander.mjs';
async function pair(t, name) {
  const owner = await t.makeUser('together-a', { first: 'Ann', last: 'Owner' }); const guest = await t.makeUser('together-b', { first: 'Ben', last: 'Editor' });
  const doc = await t.makeDoc(owner, { name: `Two ${name} ${Date.now() % 1e6}.pdf` });
  await t.rows('share', t.admin.from('document_collaborators').insert({ document_id: doc.id, user_id: guest.id, role: 'editor', email: guest.email, status: 'active', invited_by: owner.id }));
  const a = await t.openWindow({ user: owner }); await t.openDoc(a, doc); const b = await t.openWindow({ user: guest }); await t.openDoc(b, doc); await t.wait(2500); return { doc, a, b, owner, guest };
}
const same = (t, a, b, ms = 12000) => t.until(async () => { const x = await t.marks(a); return x.length > 0 && t.sameMarks(x, await t.marks(b)); }, ms, 100);
export default [
  {
    name: 'a mark shows on the other screen', kind: 'speed',
    async run(t) { const { a, b } = await pair(t, 'speed'); const times = []; for (let i = 0; i < 3; i += 1) { await t.key(a, 'r'); await t.drag(a, await t.at(a, 0.1 + i * 0.2, 0.2), await t.at(a, 0.2 + i * 0.2, 0.3), { after: 0 }); times.push(await t.until(async () => (await t.marks(b)).length === i + 1, 10000, 40)); await t.wait(500); } return times.includes(null) ? t.fast(null) : t.fast(t.middle(times), 700, 4000); },
  },
  {
    name: 'both draw at the same moment: both screens end the same', kind: 'works',
    async run(t) {
      const { a, b, doc, owner } = await pair(t, 'same'); const work = async (p, y, tools) => { for (let i = 0; i < tools.length; i += 1) await t.draw(p, tools[i], [0.08 + i * 0.2, y, 0.2 + i * 0.2, y + 0.12]); await t.idle(p); };
      await Promise.all([work(a, 0.12, ['r', 'p', 'o', 'l']), work(b, 0.4, ['a', 'r', 'h', 'o'])]); const checks = { 'same screens': (await same(t, a, b)) != null }; checks['eight marks'] = (await t.marks(a)).length === 8;
      const third = await t.openWindow({ user: owner }); await t.openDoc(third, doc); await t.wait(2000); checks['same after opening anew'] = t.sameMarks(await t.marks(third), await t.marks(a)); return t.share(checks);
    },
  },
  {
    name: 'each undoes only their own marks', kind: 'works',
    async run(t) {
      const { a, b } = await pair(t, 'undo'); await t.draw(a, 'r', [0.1, 0.1, 0.2, 0.2]); await t.wait(1500); await t.draw(b, 'o', [0.4, 0.1, 0.5, 0.2]); await same(t, a, b); await t.idle(a); await t.key(a, 'Control+z', 1500); const checks = {};
      checks["the other's mark stays"] = (await t.marks(a)).length === 1; checks['same screens'] = (await same(t, a, b)) != null; await t.idle(b); await t.key(b, 'Control+z', 1500); checks['then none'] = (await t.marks(a)).length === 0 && (await t.marks(b)).length === 0; return t.share(checks);
    },
  },
  {
    name: 'one goes offline, both work, then they meet', kind: 'works',
    async run(t) {
      const { a, b } = await pair(t, 'off'); await b.context().setOffline(true); await t.wait(400); await t.draw(a, 'r', [0.1, 0.1, 0.2, 0.2]); await t.draw(b, 'o', [0.4, 0.1, 0.5, 0.2]); await t.draw(b, 'p', [0.6, 0.1, 0.7, 0.2]); await t.draw(a, 'l', [0.1, 0.4, 0.3, 0.5]); await t.idle(a); await t.idle(b);
      await b.context().setOffline(false); const met = await same(t, a, b, 45000); return t.share({ 'same screens': met != null, 'four marks': (await t.marks(a)).length === 4 && (await t.marks(b)).length === 4 });
    },
  },
  {
    name: 'one person, one file in two tabs: online, with no signal, and one tab closed before the signal is back', kind: 'works',
    async run(t) {
      const me = await t.makeUser('together-tabs'); const doc = await t.makeDoc(me, { name: `Tabs ${Date.now() % 1e6}.pdf` }); const checks = {};
      const a = await t.openWindow({ user: me }); await t.openDoc(a, doc); const b = await a.context().newPage(); await t.openDoc(b, doc); await t.wait(2500);
      await t.draw(a, 'r', [0.1, 0.1, 0.2, 0.2]); checks['shows in the other tab'] = (await same(t, a, b)) != null; await t.idle(a);
      await a.context().setOffline(true); await t.wait(600); await t.draw(a, 'o', [0.4, 0.1, 0.5, 0.2]); await t.draw(b, 'p', [0.6, 0.1, 0.7, 0.2]); await t.idle(a); await t.idle(b);
      checks['with no signal both tabs keep their marks'] = (await t.marks(a)).length >= 2 && (await t.marks(b)).length >= 2; checks['and show each other their marks'] = (await same(t, a, b, 6000)) != null && (await t.marks(a)).length === 3;
      await b.close({ runBeforeUnload: false }); await a.context().setOffline(false); const all = await t.until(async () => (await t.marks(a)).length === 3, 45000, 200); checks['the closed tab’s mark is not lost'] = all != null;
      await t.idle(a); await t.settled(doc, 9000); const other = await t.openWindow({ user: me }); await t.openDoc(other, doc); await t.wait(1500); checks['all three on another computer'] = (await t.marks(other)).length === 3; return t.share(checks);
    },
  },
  // Both people do as they like, at once, on the same pages; one loses the signal for a while.
  ...(process.env.SEED ? process.env.SEED.split(',').map(Number) : [1, 2]).flatMap((seed) => [false, true].map((offline) => ({
    name: `both do anything in any order${offline ? ', one with no signal for a while' : ''}: all pages end the same (seed ${seed})`, kind: 'works',
    async run(t) {
      const { a, b, doc, owner } = await pair(t, 'any'); const steps = Number(process.env.STEPS || 25); const wrong = [];
      if (offline) await b.context().setOffline(true);
      const [one, two] = await Promise.all([wander(t, a, doc, seed * 100 + 1, steps), wander(t, b, doc, seed * 100 + 2, steps)]);
      // The rail's own place is the lone walk's question; here only what broke counts.
      for (const [who, walk] of [['Ann', one], ['Ben', two]]) for (const w of walk.wrong) if (!offline || !/Failed to fetch|ERR_INTERNET|network|offline/i.test(w)) wrong.push(`${who}: ${w}`);
      if (offline) await b.context().setOffline(false);
      for (const p of [a, b]) { await t.idle(p); await t.key(p, 'Control+0', 500); } // A thin edge is drawn by the zoom: the same zoom on both.
      const look = async (p) => { const out = []; for (const n of [1, 2, 3]) out.push(await t.marks(p, n)); return out; };
      const how = (m, o) => { const k = m.findIndex((v, i) => !t.sameMarks([v], [o[i]])); const only = (v) => (m[k].paint === o[k]?.paint ? JSON.stringify(v) : `${v?.paint}`); const u = only(m[k]); const w = only(o[k]); let i = 0; while (u[i] === w[i]) i += 1; return `, number ${k} differs: ${u.slice(Math.max(0, i - 60), i + 60)} / ${w.slice(Math.max(0, i - 60), i + 60)}`; };
      const alike = (x, y) => x.map((m, n) => (!m || !y[n] || t.sameMarks(m, y[n]) ? null : `page ${n + 1}: ${m.length} and ${y[n].length} marks${m.length === y[n].length ? how(m, y[n]) : ''}`)).filter(Boolean);
      const seen = async () => alike(await look(a), await look(b)); let apart = await seen(); await t.until(async () => !(apart = await seen()).length, offline ? 45000 : 15000, 300);
      const steps2 = () => `; Ann: ${one.did.join(', ')}; Ben: ${two.did.join(', ')}`;
      if (apart.length) wrong.push(`the two screens differ, ${apart.join('; ')}${steps2()}`);
      await t.settled(doc, 9000); const end = await look(a); const third = await t.openWindow({ user: owner }); await t.openDoc(third, doc); await t.wait(1500); await t.key(third, 'Control+0', 800); const anew = alike(end, await look(third)); if (anew.length) wrong.push(`opened anew it differs, ${anew.join('; ')}${steps2()}`);
      return { score: Math.max(0, 1 - wrong.length / 5), note: wrong.join(' ## ') || `${one.did.length + two.did.length} steps, ${end.map((m) => m?.length ?? '-').join('/')} marks` };
    },
  }))),
  {
    name: 'somebody opens the file: the buttons under the left rail glide, never jump', kind: 'look',
    async run(t) {
      const owner = await t.makeUser('together-a', { first: 'Ann', last: 'Owner' }); const guest = await t.makeUser('together-b', { first: 'Ben', last: 'Editor' }); const doc = await t.makeDoc(owner, { name: `Join ${Date.now() % 1e6}.pdf` });
      await t.rows('share', t.admin.from('document_collaborators').insert({ document_id: doc.id, user_id: guest.id, role: 'editor', email: guest.email, status: 'active', invited_by: owner.id }));
      const a = await t.openWindow({ user: owner }); await t.openDoc(a, doc); await t.wait(1500);
      await a.evaluate(() => { window.foot = {}; const look = () => { document.querySelectorAll('[data-rail-flip]').forEach((e) => { const k = e.dataset.railFlip; const y = e.getBoundingClientRect().top; const list = (window.foot[k] ||= []); if (list.at(-1) !== y) list.push(y); }); requestAnimationFrame(look); }; look(); });
      const b = await t.openWindow({ user: guest }); await t.openDoc(b, doc); await t.until(() => a.evaluate(() => window.foot.presence.length > 1), 15000); await t.wait(600); const foot = await a.evaluate(() => window.foot); const checks = {};
      for (const [k, ys] of Object.entries(foot)) { const far = Math.max(...ys) - Math.min(...ys); const step = Math.max(0, ...ys.slice(1).map((y, i) => Math.abs(y - ys[i]))); checks[`${k}: ${Math.round(far)} px in ${ys.length - 1} steps, the longest ${Math.round(step)}`] = far < 1 || (ys.length > 4 && step < far * 0.7); }
      return t.share(checks);
    },
  },
  {
    name: 'a laptop shut for a night with a document open: the marks of others come, and drawing goes on', kind: 'works',
    async run(t) {
      const user = await t.makeUser('lid'); const doc = await t.makeDoc(user, { name: `Lid ${Date.now() % 1e6}.pdf` }); const shut = await t.openWindow({ user }); const other = await t.openWindow({ user }); const checks = {}; const count = async (page) => (await t.marks(page)).length;
      await shut.clock.install(); await t.openDoc(shut, doc); await t.openDoc(other, doc); await t.draw(shut, 'r', [0.1, 0.1, 0.2, 0.2]); checks['before: both see it'] = (await t.until(async () => await count(other) === 1, 8000)) != null;
      await shut.context().setOffline(true); await shut.clock.pauseAt(new Date(Date.now() + 1000)); await t.draw(other, 'r', [0.3, 0.1, 0.4, 0.2]); await t.idle(other); await t.draw(other, 'r', [0.5, 0.4, 0.6, 0.5]); await t.wait(1200);
      await shut.clock.fastForward(9 * 3600 * 1000); await shut.clock.resume(); await shut.context().setOffline(false); checks['the marks of the night are there'] = (await t.until(async () => await count(shut) === 3, 20000)) != null;
      await t.idle(shut); await t.draw(shut, 'r', [0.1, 0.6, 0.2, 0.7]); checks['a new one reaches the other'] = (await t.until(async () => await count(other) === 4, 15000)) != null; checks['still signed in'] = !/Sign in/.test(await t.said(shut)); checks['no page errors'] = !shut.faults.length;
      return t.share(checks);
    },
  },
];
