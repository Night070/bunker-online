const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: true } });
const PORT = process.env.PORT || 3000;
const MAX_PLAYERS = 12;
const rooms = new Map();
const baseCards = JSON.parse(fs.readFileSync(path.join(__dirname, 'cards.json'), 'utf8'));
app.use(express.static(path.join(__dirname, 'public')));
app.get('/health', (_req, res) => res.json({ ok: true, rooms: rooms.size, cards: baseCards.length }));

const clamp = (n, min, max, fallback) => Number.isFinite(Number(n)) ? Math.max(min, Math.min(max, Number(n))) : fallback;
const roomOf = id => [...rooms.values()].find(r => r.players.some(p => p.id === id));
const playerOf = (r, id) => r.players.find(p => p.id === id);
const hostOf = (r, id) => r.hostId === id;
const makeCode = () => crypto.randomBytes(3).toString('hex').toUpperCase();
const systemMsg = (r, text) => {
  const msg = { name: 'Система', text, system: true, at: Date.now() };
  r.chat.push(msg); if (r.chat.length > 120) r.chat.shift();
  io.to(r.code).emit('chat:message', msg);
};
function publicRoom(r) {
  const counts = r.vote ? Object.fromEntries([...r.vote.votes.values()].reduce((m, v) => m.set(v, (m.get(v) || 0) + 1), new Map())) : {};
  return {
    code: r.code, hostId: r.hostId,
    players: r.players.map(p => ({ id: p.id, name: p.name, host: p.id === r.hostId, alive: p.alive, waiting: !!p.waiting, connected: !!p.connected, inGame: !!p.inGame })),
    phase: r.phase, round: r.round, settings: r.settings,
    cardsCount: r.cards.filter(c => c.enabled).length,
    vote: r.vote ? { active: true, targetId: r.vote.targetId, counts, voted: [...r.vote.votes.keys()] } : null,
    timerEndsAt: r.timerEndsAt, timerType: r.timerType, results: r.results
  };
}
function emitRoom(r) { io.to(r.code).emit('room:update', publicRoom(r)); }
function sendHand(socket, r, p) { if (p && p.inGame) socket.emit('game:hand', { cards: p.hand || [], round: r.round }); }
function clearTimer(r) { if (r.timer) clearTimeout(r.timer); r.timer = null; r.timerEndsAt = null; r.timerType = null; }
function startTimer(r, type, seconds, callback) {
  clearTimer(r); r.timerType = type; r.timerEndsAt = Date.now() + seconds * 1000;
  r.timer = setTimeout(callback, seconds * 1000); emitRoom(r);
}
function beginVote(r, targetId = null, automatic = false) {
  if (r.phase !== 'playing') return;
  clearTimer(r); r.phase = 'voting'; r.vote = { targetId, votes: new Map(), automatic };
  systemMsg(r, automatic ? 'Время раунда истекло. Началось голосование: ведущий должен выбрать кандидата.' : 'Началось голосование. Каждый живой игрок может отдать один голос.');
  startTimer(r, 'voting', r.settings.voteDurationSec, () => finishVote(r));
}
function finishVote(r) {
  if (r.phase !== 'voting' || !r.vote) return;
  clearTimer(r);
  const yes = [...r.vote.votes.values()].filter(v => v === 'yes').length;
  const no = [...r.vote.votes.values()].filter(v => v === 'no').length;
  const target = r.vote.targetId ? playerOf(r, r.vote.targetId) : null;
  if (target && target.alive && yes > no) {
    target.alive = false; target.inGame = false;
    systemMsg(r, `${target.name} покидает убежище (${yes} за, ${no} против).`);
  } else if (target) systemMsg(r, `Голосование завершено: ${target.name} остаётся (${yes} за, ${no} против).`);
  else systemMsg(r, `Голосование завершено без выбранного кандидата (${yes} за, ${no} против).`);
  r.vote = null;
  const active = r.players.filter(p => p.inGame && p.alive);
  if (active.length <= 1) return endGame(r, 'Остался только один выживший.');
  r.phase = 'playing'; r.round++;
  systemMsg(r, `Начался раунд ${r.round}.`);
  startTimer(r, 'round', r.settings.roundDurationSec, () => beginVote(r, null, true));
}
function endGame(r, reason = 'Ведущий завершил партию.') {
  clearTimer(r); r.phase = 'ended'; r.vote = null;
  const survivors = r.players.filter(p => p.participated && p.alive).map(p => ({ id: p.id, name: p.name }));
  const eliminated = r.players.filter(p => p.participated && !p.alive).map(p => ({ id: p.id, name: p.name }));
  r.results = { reason, survivors, eliminated, endedAt: Date.now() };
  systemMsg(r, `Партия завершена. ${reason} Выживших: ${survivors.length}.`);
  emitRoom(r);
}
function startGame(r) {
  const participants = r.players.filter(p => p.connected);
  const count = r.settings.cardsPerPlayer;
  const pool = r.cards.filter(c => c.enabled);
  if (pool.length < count * participants.length) return { error: `Недостаточно активных карт. Нужно минимум ${count * participants.length}, сейчас ${pool.length}.` };
  clearTimer(r); r.phase = 'playing'; r.round = 1; r.vote = null; r.results = null;
  participants.forEach(p => { p.alive = true; p.inGame = true; p.participated = true; p.waiting = false; p.hand = []; });
  r.players.filter(p => !p.inGame).forEach(p => { p.waiting = true; });
  const shuffled = [...pool];
  for (let i = shuffled.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]; }
  participants.forEach((p, i) => { p.hand = shuffled.slice(i * count, (i + 1) * count).map(c => ({ ...c, revealed: false })); });
  emitRoom(r);
  participants.forEach(p => { const s = io.sockets.sockets.get(p.id); if (s) sendHand(s, r, p); });
  systemMsg(r, 'Новая партия началась. Открывайте карты и обсуждайте кандидатов.');
  startTimer(r, 'round', r.settings.roundDurationSec, () => beginVote(r, null, true));
  return {};
}
function findBySession(sessionId) {
  if (!sessionId) return null;
  for (const r of rooms.values()) { const p = r.players.find(x => x.sessionId === sessionId); if (p) return { r, p }; }
  return null;
}

io.on('connection', socket => {
  const sessionId = String(socket.handshake.auth?.sessionId || '');
  const restored = findBySession(sessionId);
  if (restored) {
    const { r, p } = restored;
    const oldPlayerId = p.id;
    if (r.hostId === oldPlayerId) r.hostId = socket.id;
    if (p.reconnectTimer) clearTimeout(p.reconnectTimer);
    p.id = socket.id; p.connected = true; p.reconnectTimer = null;
    socket.join(r.code);
    socket.emit('room:joined', { code: r.code, host: hostOf(r, socket.id), restored: true });
    emitRoom(r); sendHand(socket, r, p);
    systemMsg(r, `${p.name} восстановил подключение.`);
  }

  socket.on('room:create', ({ name, settings, sessionId: sid } = {}) => {
    name = String(name || '').trim().slice(0, 24);
    if (!name) return socket.emit('error:message', 'Введи своё имя.');
    let code = makeCode(); while (rooms.has(code)) code = makeCode();
    const r = { code, hostId: socket.id, players: [{ id: socket.id, sessionId: String(sid || sessionId || crypto.randomUUID()), name, alive: true, hand: [], connected: true, inGame: false, participated: false, waiting: false }],
      cards: baseCards.map(c => ({ ...c })), phase: 'lobby', round: 0, vote: null, chat: [], timer: null, timerEndsAt: null, timerType: null, results: null,
      settings: { cardsPerPlayer: 5, roundDurationSec: 180, voteDurationSec: 60, ...settings } };
    r.settings.cardsPerPlayer = clamp(r.settings.cardsPerPlayer, 3, 8, 5);
    r.settings.roundDurationSec = clamp(r.settings.roundDurationSec, 30, 3600, 180);
    r.settings.voteDurationSec = clamp(r.settings.voteDurationSec, 15, 600, 60);
    rooms.set(code, r); socket.join(code); socket.emit('room:joined', { code, host: true }); emitRoom(r);
  });

  socket.on('room:join', ({ code, name, sessionId: sid } = {}) => {
    const c = String(code || '').trim().toUpperCase(), r = rooms.get(c);
    name = String(name || '').trim().slice(0, 24);
    if (!r) return socket.emit('error:message', 'Комната не найдена. Проверь код или ссылку.');
    if (!name) return socket.emit('error:message', 'Введи своё имя.');
    if (r.players.length >= MAX_PLAYERS) return socket.emit('error:message', 'В комнате уже 12 игроков.');
    if (r.players.some(p => p.name.toLowerCase() === name.toLowerCase())) return socket.emit('error:message', 'Это имя уже занято.');
    const inGame = r.phase === 'lobby';
    const p = { id: socket.id, sessionId: String(sid || sessionId || crypto.randomUUID()), name, alive: true, hand: [], connected: true, inGame: false, participated: false, waiting: !inGame };
    r.players.push(p); socket.join(c); socket.emit('room:joined', { code: c, host: false, waiting: !inGame }); emitRoom(r);
    systemMsg(r, inGame ? `${name} присоединился к убежищу.` : `${name} подключился и будет участвовать в следующей партии.`);
  });

  socket.on('chat:send', ({ text } = {}) => {
    const r = roomOf(socket.id), p = r && playerOf(r, socket.id); const msg = String(text || '').trim().slice(0, 500);
    if (!r || !p || !msg) return;
    const item = { name: p.name, text: msg, at: Date.now() }; r.chat.push(item); if (r.chat.length > 120) r.chat.shift(); io.to(r.code).emit('chat:message', item);
  });
  socket.on('cards:get', () => { const r = roomOf(socket.id); if (r && hostOf(r, socket.id)) socket.emit('cards:list', r.cards); });
  socket.on('cards:toggle', ({ id, enabled } = {}) => {
    const r = roomOf(socket.id); if (!r || !hostOf(r, socket.id) || !['lobby', 'ended'].includes(r.phase)) return;
    const c = r.cards.find(x => x.id === id); if (c) c.enabled = !!enabled; emitRoom(r); socket.emit('cards:list', r.cards);
  });
  socket.on('cards:add', ({ category, text } = {}) => {
    const r = roomOf(socket.id); if (!r || !hostOf(r, socket.id) || !['lobby', 'ended'].includes(r.phase)) return;
    category = String(category || 'Своя карта').trim().slice(0, 48); text = String(text || '').trim().slice(0, 500);
    if (!text) return socket.emit('error:message', 'Напиши текст карты.');
    r.cards.push({ id: `custom_${crypto.randomBytes(6).toString('hex')}`, category, text, enabled: true, custom: true }); socket.emit('cards:list', r.cards); emitRoom(r);
  });
  socket.on('cards:edit', ({ id, category, text } = {}) => {
    const r = roomOf(socket.id); if (!r || !hostOf(r, socket.id) || !['lobby', 'ended'].includes(r.phase)) return;
    const c = r.cards.find(x => x.id === id); if (!c) return;
    const nextText = String(text || '').trim(), nextCategory = String(category || '').trim();
    if (!nextText || !nextCategory) return socket.emit('error:message', 'Категория и текст карты не должны быть пустыми.');
    c.text = nextText.slice(0, 500); c.category = nextCategory.slice(0, 48); socket.emit('cards:list', r.cards); emitRoom(r);
  });
  socket.on('cards:delete', ({ id } = {}) => {
    const r = roomOf(socket.id); if (!r || !hostOf(r, socket.id) || !['lobby', 'ended'].includes(r.phase)) return;
    r.cards = r.cards.filter(x => x.id !== id); socket.emit('cards:list', r.cards); emitRoom(r);
  });
  socket.on('settings:update', settings => {
    const r = roomOf(socket.id); if (!r || !hostOf(r, socket.id) || !['lobby', 'ended'].includes(r.phase)) return;
    r.settings.cardsPerPlayer = clamp(settings.cardsPerPlayer, 3, 8, 5);
    r.settings.roundDurationSec = clamp(settings.roundDurationSec, 30, 3600, 180);
    r.settings.voteDurationSec = clamp(settings.voteDurationSec, 15, 600, 60);
    emitRoom(r); socket.emit('settings:saved', r.settings);
  });
  socket.on('game:start', () => { const r = roomOf(socket.id); if (!r || !hostOf(r, socket.id) || !['lobby', 'ended'].includes(r.phase)) return; const result = startGame(r); if (result.error) socket.emit('error:message', result.error); });
  socket.on('game:end', () => { const r = roomOf(socket.id); if (r && hostOf(r, socket.id) && ['playing', 'voting'].includes(r.phase)) endGame(r); });
  socket.on('round:extend', ({ seconds } = {}) => {
    const r = roomOf(socket.id); if (!r || !hostOf(r, socket.id) || r.phase !== 'playing' || !r.timerEndsAt) return;
    const extra = clamp(seconds, 15, 1800, 60); const remain = Math.max(0, Math.ceil((r.timerEndsAt - Date.now()) / 1000));
    startTimer(r, 'round', remain + extra, () => beginVote(r, null, true)); systemMsg(r, `Ведущий продлил раунд на ${extra} сек.`);
  });
  socket.on('vote:start', ({ targetId } = {}) => { const r = roomOf(socket.id); if (!r || !hostOf(r, socket.id) || r.phase !== 'playing') return; const target = playerOf(r, targetId); if (!target || !target.alive || !target.inGame) return socket.emit('error:message', 'Выбери участника текущей партии.'); beginVote(r, targetId, false); });
  socket.on('vote:target', ({ targetId } = {}) => { const r = roomOf(socket.id); if (!r || !hostOf(r, socket.id) || r.phase !== 'voting' || !r.vote) return; const target = playerOf(r, targetId); if (!target || !target.alive || !target.inGame) return socket.emit('error:message', 'Выбери живого участника текущей партии.'); r.vote.targetId = targetId; emitRoom(r); systemMsg(r, `Кандидат на исключение: ${target.name}.`); });
  socket.on('vote:cast', ({ choice } = {}) => { const r = roomOf(socket.id); if (!r || r.phase !== 'voting' || !r.vote) return; const p = playerOf(r, socket.id); if (!p || !p.alive || !p.inGame || r.vote.votes.has(socket.id)) return; if (!r.vote.targetId) return socket.emit('error:message', 'Ведущий ещё не выбрал кандидата.'); if (!['yes', 'no'].includes(choice)) return; r.vote.votes.set(socket.id, choice); emitRoom(r); });
  socket.on('vote:finish', () => { const r = roomOf(socket.id); if (r && hostOf(r, socket.id)) finishVote(r); });
  socket.on('card:reveal', ({ id } = {}) => { const r = roomOf(socket.id); if (!r || r.phase !== 'playing') return; const p = playerOf(r, socket.id); if (!p || !p.inGame) return; const c = (p.hand || []).find(x => x.id === id); if (!c || c.revealed) return; c.revealed = true; io.to(r.code).emit('card:revealed', { playerId: p.id, playerName: p.name, card: { category: c.category, text: c.text } }); sendHand(socket, r, p); });
  socket.on('game:reset', () => { const r = roomOf(socket.id); if (!r || !hostOf(r, socket.id)) return; clearTimer(r); r.phase = 'lobby'; r.round = 0; r.vote = null; r.results = null; r.players.forEach(p => { p.alive = true; p.hand = []; p.inGame = false; p.participated = false; p.waiting = false; }); emitRoom(r); systemMsg(r, 'Комната возвращена в лобби. Можно начать новую партию.'); });
  socket.on('disconnect', () => {
    const r = roomOf(socket.id); if (!r) return; const p = playerOf(r, socket.id); if (!p) return;
    p.connected = false; if (r.vote) r.vote.votes.delete(socket.id);
    p.reconnectTimer = setTimeout(() => {
      const idx = r.players.findIndex(x => x.sessionId === p.sessionId && !x.connected);
      if (idx >= 0) { const wasHost = r.hostId === p.id; r.players.splice(idx, 1); if (wasHost && r.players.length) r.hostId = r.players[0].id; if (!r.players.length) { clearTimer(r); rooms.delete(r.code); } else emitRoom(r); }
    }, 120000);
    systemMsg(r, `${p.name} временно отключился. Можно вернуться в течение 2 минут.`); emitRoom(r);
  });
});
server.listen(PORT, () => console.log(`Bunker server listening on ${PORT}`));
