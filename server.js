const express = require("express");
const http = require("http");
const path = require("path");
const { Server } = require("socket.io");
const { scoreVote, letters, givesAway } = require("./rules");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
app.use(express.static(path.join(__dirname, "public")));

const GROUPS = [
  "Chai,Coffee,Lassi,Nimbu pani,Cold coffee", "Samosa,Vada pav,Kachori,Momos,Pani puri",
  "Cricket,Football,Badminton,Kabaddi,Carrom", "Slack,Email,WhatsApp,Zoom,Teams",
  "Monsoon,Summer,Winter,Spring,Autumn", "Laptop,Tablet,Desktop,Phone,Smartwatch",
  "Diwali,Holi,Ganeshotsav,Navratri,Christmas", "Train,Flight,Bus,Metro,Auto",
  "Beach,Mountains,Desert,Forest,Waterfall", "Deadline,Meeting,Appraisal,Standup,Demo"
].map(g => g.split(","));

const TIME = { clue: 60, vote: 60, guess: 25 };
const rooms = new Map();
const shuffle = a => a.map(v => [Math.random(), v]).sort((x, y) => x[0] - y[0]).map(x => x[1]);
const online = r => [...r.players.values()].filter(p => p.socket);

function send(r) {
  const hidden = r.phase === "clue";
  for (const p of online(r)) {
    io.to(p.socket).emit("state", {
      code: r.code, phase: r.phase, round: r.round, max: r.max,
      me: p.id, host: r.host, left: r.ends ? Math.max(0, r.ends - Date.now()) : 0,
      players: [...r.players.values()].map(q => ({
        id: q.id, name: q.name, score: q.score, online: !!q.socket,
        done: hidden ? r.clues.has(q.id) : r.votes.has(q.id)
      })),
      word: r.words.get(p.id) || null,
      clues: hidden ? [] : r.order.filter(id => r.clues.has(id)).map(id => ({ id, text: r.clues.get(id) })),
      odd: r.phase === "result" || r.phase === "guess" ? r.odd : null,
      options: r.phase === "guess" && p.id === r.odd ? r.options : [],
      result: r.phase === "result" ? r.result : null
    });
  }
}

function setPhase(r, phase) {
  clearTimeout(r.timer);
  r.phase = phase;
  r.ends = TIME[phase] ? Date.now() + TIME[phase] * 1000 : 0;
  if (r.ends) r.timer = setTimeout(() => { advance(r); send(r); }, TIME[phase] * 1000);
}

function advance(r) {
  if (r.phase === "clue") setPhase(r, "vote");
  else if (r.phase === "vote") {
    const { tally, caught, points } = scoreVote(r.votes, r.odd);
    for (const [id, n] of Object.entries(points)) r.players.get(id).score += n;
    r.result = { caught, tally, stole: false, common: r.common, oddWord: r.words.get(r.odd) };
    setPhase(r, caught ? "guess" : "result");
  } else if (r.phase === "guess") setPhase(r, "result");
}

// Moves on early once everyone still connected has acted
function check(r) {
  const acted = r.phase === "clue" ? r.clues : r.phase === "vote" ? r.votes : null;
  if (acted && online(r).length && online(r).every(p => acted.has(p.id))) advance(r);
}

function begin(r) {
  if (!r.deck.length) r.deck = shuffle(GROUPS);
  const group = shuffle(r.deck.pop());
  const [common, different] = group;
  const ids = online(r).map(p => p.id);
  r.order = shuffle(ids);
  r.odd = ids[Math.floor(Math.random() * ids.length)];
  r.common = common;
  r.options = shuffle(group.filter(w => w !== different));
  r.words = new Map(ids.map(id => [id, id === r.odd ? different : common]));
  r.clues = new Map(); r.votes = new Map(); r.result = null;
  r.round++;
  setPhase(r, "clue");
}

io.on("connection", socket => {
  let room, me;
  const fail = m => socket.emit("notice", m);

  socket.on("enter", (data = {}) => {
    const token = String(data.token || "");
    const name = String(data.name || "").trim().slice(0, 18);
    let code = String(data.code || "").trim().toUpperCase();
    if (!token) return;
    let r = rooms.get(code);
    if (code && !r) return socket.emit("gone");
    let p = r && [...r.players.values()].find(q => q.token === token);
    if (!p) {
      if (!name) return fail("Type your name first.");
      if (!r) {
        do code = Math.random().toString(36).slice(2, 6).toUpperCase(); while (rooms.has(code) || code.length < 4);
        r = { code, players: new Map(), phase: "lobby", round: 0, max: Math.min(10, Number(data.max) || 5),
          deck: [], order: [], words: new Map(), clues: new Map(), votes: new Map() };
        rooms.set(code, r);
      }
      if (r.phase !== "lobby") return fail("That game has already started.");
      if (r.players.size >= 40) return fail("That room is full.");
      if ([...r.players.values()].some(q => q.name.toLowerCase() === name.toLowerCase()))
        return fail("Someone already has that name.");
      p = { id: Math.random().toString(36).slice(2), token, name, score: 0 };
      r.players.set(p.id, p);
      r.host = r.host || p.id;
    }
    clearTimeout(r.expiry);
    p.socket = socket.id; room = r; me = p;
    socket.emit("entered", r.code);
    send(r);
  });

  socket.on("start", () => {
    if (!room || me.id !== room.host || !["lobby", "result", "final"].includes(room.phase)) return;
    if (room.phase === "final") {
      room.round = 0; room.players.forEach(p => p.score = 0); setPhase(room, "lobby");
    } else if (room.round >= room.max) setPhase(room, "final");
    else if (online(room).length < 3) return fail("You need at least 3 players online.");
    else begin(room);
    send(room);
  });

  socket.on("clue", text => {
    if (!room || room.phase !== "clue" || !room.words.has(me.id)) return;
    const clue = String(text || "").trim().slice(0, 32);
    if (!letters(clue)) return fail("Type a clue.");
    if (givesAway(clue, room.words.get(me.id))) return fail("You can't use your own word.");
    room.clues.set(me.id, clue); check(room); send(room);
  });

  socket.on("vote", target => {
    if (!room || room.phase !== "vote" || !room.words.has(me.id) || !room.words.has(target) || target === me.id) return;
    room.votes.set(me.id, target); check(room); send(room);
  });

  socket.on("guess", word => {
    if (!room || room.phase !== "guess" || me.id !== room.odd) return;
    if (word === room.common) { me.score += 2; room.result.stole = true; }
    setPhase(room, "result"); send(room);
  });

  socket.on("disconnect", () => {
    if (!room || me.socket !== socket.id) return;
    me.socket = null;
    const next = online(room)[0];
    if (next && room.host === me.id) room.host = next.id;
    if (!next) room.expiry = setTimeout(() => { clearTimeout(room.timer); rooms.delete(room.code); }, 30 * 60000);
    check(room); send(room);
  });
});

if (require.main === module) {
  const PORT = process.env.PORT || 3000;
  server.listen(PORT, () => console.log(`ClueOut on http://localhost:${PORT}`));
}
module.exports = server;
