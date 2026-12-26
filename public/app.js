const sessionId = localStorage.getItem('bunkerSession') || (() => { const v = (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`); localStorage.setItem('bunkerSession', v); return v; })();
const socket = io({ auth: { sessionId } });
const $ = id => document.getElementById(id);
let myId = null, roomCode = null, isHost = false, roomState = null, myHand = [], allCards = [], timerTick = null;
const landing = $('landing'), room = $('room');
function toast(t) { const el = $('toast'); el.textContent = t; el.classList.add('show'); setTimeout(() => el.classList.remove('show'), 2600); }
function name() { return $('nameInput').value.trim(); }
function joinRoom(code) { socket.emit('room:join', { code, name: name(), sessionId }); }
$('createBtn').onclick = () => { if (!name()) return toast('Сначала введи своё имя.'); socket.emit('room:create', { name: name(), sessionId }); };
$('joinBtn').onclick = () => joinRoom($('codeInput').value);
$('codeInput').addEventListener('keydown', e => { if (e.key === 'Enter') joinRoom($('codeInput').value); });
socket.on('connect', () => { myId = socket.id; const code = new URLSearchParams(location.search).get('room'); if (code) { $('codeInput').value = code; toast('Если это твоя прежняя комната, подключение восстановится автоматически. Для нового участника введи имя и нажми «Войти».'); } });
socket.on('room:joined', ({ code, host, restored, waiting }) => {
  roomCode = code; isHost = !!host; history.replaceState(null, '', `?room=${code}`); landing.classList.add('hidden'); room.classList.remove('hidden');
  $('roomCodeLabel').textContent = code; $('hostPanel').classList.toggle('hidden', !isHost); $('hostTimerControls').classList.toggle('hidden', !isHost);
  $('startGame').classList.toggle('hidden', !isHost); $('resetGame').classList.toggle('hidden', !isHost);
  if (isHost) socket.emit('cards:get'); toast(restored ? 'Подключение восстановлено.' : waiting ? 'Ты в комнате. Сыграешь в следующей партии.' : host ? 'Убежище создано. Приглашай друзей!' : 'Ты в убежище.');
});
socket.on('room:update', r => { roomState = r; renderRoom(r); });
socket.on('error:message', toast);
socket.on('settings:saved', s => { $('cardsPerPlayer').value = s.cardsPerPlayer; $('roundDuration').value = s.roundDurationSec; $('voteDuration').value = s.voteDurationSec; toast('Настройки сохранены.'); });
$('copyLink').onclick = async () => { const url = location.origin + `/?room=${roomCode}`; try { await navigator.clipboard.writeText(url); toast('Ссылка скопирована! Отправь её друзьям.'); } catch { prompt('Скопируй ссылку:', url); } };
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function renderRoom(r) {
  isHost = r.hostId === myId;
  $('hostPanel').classList.toggle('hidden', !isHost); $('hostTimerControls').classList.toggle('hidden', !isHost);
  $('playerCount').textContent = `${r.players.length} / 12`; $('players').innerHTML = '';
  r.players.forEach(p => { const d = document.createElement('div'); d.className = 'player' + (p.participated && !p.alive ? ' dead' : ''); d.innerHTML = `<div class="avatar">${escapeHtml(p.name.slice(0, 1).toUpperCase())}</div><strong>${escapeHtml(p.name)}</strong><small>${p.host ? 'ВЕДУЩИЙ' : p.waiting ? 'СЛЕДУЮЩАЯ ПАРТИЯ' : !p.connected ? 'НЕТ СВЯЗИ' : p.participated && !p.alive ? 'ИСКЛЮЧЁН' : p.inGame ? 'В УБЕЖИЩЕ' : 'В КОМНАТЕ'}</small>`; $('players').append(d); });
  $('phaseLabel').textContent = ({ lobby: 'ЛОББИ', playing: `РАУНД ${r.round}`, voting: 'ГОЛОСОВАНИЕ', ended: 'ПАРТИЯ ЗАВЕРШЕНА' })[r.phase] || r.phase;
  $('lobbyMessage').classList.toggle('hidden', r.phase !== 'lobby'); $('waitingNotice').classList.toggle('hidden', !(r.players.some(p => p.id === myId && p.waiting) && ['playing', 'voting'].includes(r.phase)));
  $('handArea').classList.toggle('hidden', !['playing', 'voting'].includes(r.phase) || (r.players.find(p => p.id === myId)?.waiting));
  $('startGame').classList.toggle('hidden', !isHost || !['lobby', 'ended'].includes(r.phase)); $('startGame').textContent = r.phase === 'ended' ? 'НОВАЯ ПАРТИЯ ↗' : 'НАЧАТЬ ИГРУ ↗';
  $('startVote').classList.toggle('hidden', !isHost || r.phase !== 'playing'); $('voteArea').classList.toggle('hidden', r.phase !== 'voting');
  $('finishVote').classList.toggle('hidden', !isHost || r.phase !== 'voting'); $('setVoteTarget').classList.toggle('hidden', !isHost || r.phase !== 'voting' || !!r.vote?.targetId);
  $('targetSelect').innerHTML = r.players.filter(p => p.alive && p.inGame && p.id !== myId).map(p => `<option value="${p.id}">${escapeHtml(p.name)}</option>`).join('');
  $('voteText').textContent = r.vote?.targetId ? `Кандидат на исключение: ${r.players.find(p => p.id === r.vote.targetId)?.name || 'игрок'}.` : 'Ведущий выбирает кандидата. Голосование начнётся после его выбора.';
  const yes = r.vote?.counts?.yes || 0, no = r.vote?.counts?.no || 0; $('voteTally').textContent = `Голосов за: ${yes} · против: ${no}`;
  const voted = r.vote?.voted?.includes(myId); $('voteYes').disabled = !!voted || !r.vote?.targetId; $('voteNo').disabled = !!voted || !r.vote?.targetId; $('voteStatus').textContent = voted ? 'Твой голос уже учтён.' : '';
  $('timerPanel').classList.toggle('hidden', !['playing', 'voting'].includes(r.phase)); $('timerLabel').textContent = r.phase === 'voting' ? 'ДО КОНЦА ГОЛОСОВАНИЯ' : 'ДО КОНЦА РАУНДА';
  $('resultsPanel').classList.toggle('hidden', r.phase !== 'ended'); $('newGame').classList.toggle('hidden', !isHost || r.phase !== 'ended'); $('resetGame').classList.toggle('hidden', !isHost || r.phase === 'ended');
  if (r.results) { $('resultsReason').textContent = r.results.reason; $('survivorsList').innerHTML = r.results.survivors.map(p => `<li>${escapeHtml(p.name)}</li>`).join('') || '<li>Нет выживших</li>'; $('eliminatedList').innerHTML = r.results.eliminated.map(p => `<li>${escapeHtml(p.name)}</li>`).join('') || '<li>Нет выбывших</li>'; }
  if (isHost) { $('cardsPerPlayer').value = r.settings.cardsPerPlayer; $('roundDuration').value = r.settings.roundDurationSec; $('voteDuration').value = r.settings.voteDurationSec; }
  updateTimer(); if (isHost && ['lobby', 'ended'].includes(r.phase)) socket.emit('cards:get');
}
function updateTimer() { if (!roomState?.timerEndsAt) { $('timerValue').textContent = '—'; return; } const sec = Math.max(0, Math.ceil((roomState.timerEndsAt - Date.now()) / 1000)); $('timerValue').textContent = `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`; }
setInterval(updateTimer, 500);
function renderDeck() {
  const q = $('deckSearch').value.trim().toLowerCase(), cat = $('deckCategory').value;
  const filtered = allCards.filter(c => (!cat || c.category === cat) && (!q || `${c.text} ${c.category}`.toLowerCase().includes(q)));
  $('deckCount').textContent = `${allCards.filter(c => c.enabled).length} АКТИВНЫХ / ${allCards.length} ВСЕГО`;
  $('deckList').innerHTML = '';
  filtered.forEach(c => {
    const d = document.createElement('div'); d.className = 'deck-item';
    d.innerHTML = `<input type="checkbox" ${c.enabled ? 'checked' : ''} aria-label="Активна"><span title="${escapeHtml(c.category)}: ${escapeHtml(c.text)}"><b>${escapeHtml(c.category)}:</b> ${escapeHtml(c.text)}${c.custom ? ' · СВОЯ' : ''}</span><button class="edit-card" title="Изменить" aria-label="Изменить">✎</button><button class="delete-card" title="Удалить" aria-label="Удалить">×</button>`;
    d.querySelector('input').onchange = e => socket.emit('cards:toggle', { id: c.id, enabled: e.target.checked });
    d.querySelector('.edit-card').onclick = () => { const category = prompt('Категория карты:', c.category); if (category === null) return; const text = prompt('Текст карты:', c.text); if (text !== null) socket.emit('cards:edit', { id: c.id, category, text }); };
    d.querySelector('.delete-card').onclick = () => { if (confirm(`Удалить карту «${c.text}»?`)) socket.emit('cards:delete', { id: c.id }); };
    $('deckList').append(d);
  });
}
socket.on('cards:list', cards => {
  allCards = cards; const cats = [...new Set(cards.map(c => c.category))].sort((a, b) => a.localeCompare(b, 'ru'));
  const old = $('deckCategory').value; $('deckCategory').innerHTML = '<option value="">Все категории</option>' + cats.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join(''); $('deckCategory').value = cats.includes(old) ? old : ''; renderDeck();
});
$('deckSearch').oninput = renderDeck; $('deckCategory').onchange = renderDeck;
$('addCard').onclick = () => { socket.emit('cards:add', { category: $('newCategory').value, text: $('newCard').value }); $('newCard').value = ''; };
$('saveSettings').onclick = () => socket.emit('settings:update', { cardsPerPlayer: $('cardsPerPlayer').value, roundDurationSec: $('roundDuration').value, voteDurationSec: $('voteDuration').value });
$('startGame').onclick = () => socket.emit('game:start'); $('newGame').onclick = () => socket.emit('game:start');
socket.on('game:hand', ({ cards }) => { myHand = cards; renderHand(); });
function renderHand() { $('hand').innerHTML = ''; myHand.forEach(c => { const b = document.createElement('button'); b.className = 'card' + (c.revealed ? ' opened' : ''); b.innerHTML = `<b>${c.revealed ? escapeHtml(c.category) : 'ЗАПЕЧАТАНО'}</b><span>${c.revealed ? escapeHtml(c.text) : 'Нажми, чтобы раскрыть'}</span>`; b.onclick = () => { if (!c.revealed) socket.emit('card:reveal', { id: c.id }); }; $('hand').append(b); }); }
socket.on('card:revealed', d => { const m = document.createElement('div'); m.className = 'message system'; m.textContent = `${d.playerName} открыл карту «${d.card.category}: ${d.card.text}»`; $('chatMessages').append(m); $('chatMessages').scrollTop = $('chatMessages').scrollHeight; });
$('startVote').onclick = () => { const targetId = $('targetSelect').value; if (!targetId) return toast('Некого выбирать.'); socket.emit('vote:start', { targetId }); };
$('setVoteTarget').onclick = () => { const targetId = $('targetSelect').value; if (targetId) socket.emit('vote:target', { targetId }); else toast('Нет доступных кандидатов.'); };
$('voteYes').onclick = () => socket.emit('vote:cast', { choice: 'yes' }); $('voteNo').onclick = () => socket.emit('vote:cast', { choice: 'no' }); $('finishVote').onclick = () => socket.emit('vote:finish');
$('extendRound').onclick = () => socket.emit('round:extend', { seconds: 60 }); $('endGame').onclick = () => { if (confirm('Завершить партию для всех игроков?')) socket.emit('game:end'); };
$('resetGame').onclick = () => { if (confirm('Вернуть комнату в лобби?')) socket.emit('game:reset'); };
$('chatForm').onsubmit = e => { e.preventDefault(); const text = $('chatInput').value.trim(); if (text) { socket.emit('chat:send', { text }); $('chatInput').value = ''; } };
socket.on('chat:message', m => { const d = document.createElement('div'); d.className = 'message' + (m.system ? ' system' : m.name === name() ? ' mine' : ''); if (m.system) d.textContent = m.text; else d.innerHTML = `<strong>${escapeHtml(m.name)}</strong><p>${escapeHtml(m.text)}</p><time>${new Date(m.at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}</time>`; $('chatMessages').append(d); $('chatMessages').scrollTop = $('chatMessages').scrollHeight; });
