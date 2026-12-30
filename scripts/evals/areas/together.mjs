// Two people in one file at once.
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
];
