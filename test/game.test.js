const test = require("node:test");
const assert = require("node:assert");
const { io } = require("socket.io-client");
const { scoreVote, givesAway } = require("../rules");
const server = require("../server");

test("a single top vote catches the odd one", () => {
  const r = scoreVote(new Map([["a", "c"], ["b", "c"], ["c", "a"]]), "c");
  assert.strictEqual(r.caught, true);
  assert.deepStrictEqual(r.points, { a: 2, b: 2 });
});
test("a tie lets the odd one escape", () => {
  const r = scoreVote(new Map([["a", "b"], ["b", "a"]]), "a");
  assert.strictEqual(r.caught, false);
  assert.deepStrictEqual(r.points, { b: 2, a: 3 });
});
test("a clue cannot contain the secret word", () => {
  assert.ok(givesAway("Vada-Pav!", "vada pav"));
  assert.ok(!givesAway("spicy", "vada pav"));
});

test("three phones can play a full round", { timeout: 10000 }, async t => {
  await new Promise(ok => server.listen(0, ok));
  const url = `http://localhost:${server.address().port}`;
  const socks = [];
  t.after(() => { socks.forEach(s => s.close()); server.close(); });
  const until = (p, ok) => new Promise(done => {
    const look = () => p.state && ok(p.state) ? done(p.state) : setTimeout(look, 10);
    look();
  });
  const join = async (name, code) => {
    const p = { s: io(url, { forceNew: true }) };
    socks.push(p.s);
    p.s.on("state", s => p.state = s);
    p.s.emit("enter", { token: name, name, code });
    await until(p, () => true);
    return p;
  };
  const host = await join("Asha", "");
  const all = [host, await join("Ravi", host.state.code), await join("Meera", host.state.code)];
  await until(host, s => s.players.length === 3);
  host.s.emit("start");
  for (const p of all) await until(p, s => s.phase === "clue");
  all.forEach(p => p.s.emit("clue", "hmm"));
  for (const p of all) await until(p, s => s.phase === "vote");
  const ids = all.map(p => p.state.me);
  all.forEach((p, i) => p.s.emit("vote", ids[(i + 1) % 3]));
  const end = await until(host, s => s.phase === "result");
  assert.strictEqual(end.result.caught, false);
});
