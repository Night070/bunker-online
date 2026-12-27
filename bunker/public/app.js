const $ = (q) => document.querySelector(q),
  D = $('dialog'),
  ls = localStorage
let S = {},
  g,
  me,
  host,
  socket,
  offset = 0,
  av = ls.av == null ? Math.floor(Math.random() * 16) : Number(ls.av),
  code = location.pathname.split('/')[2]?.toUpperCase() || '',
  mode = '',
  arg,
  choice,
  reply,
  unread = 0,
  tab = 'game',
  pending,
  retry = 0,
  toastTimer,
  answer,
  selected,
  session,
  blocked = false
const phases = {
  intro: 'Катастрофа',
  jobs: 'Выбор профессии',
  explore: 'Исследование',
  turn: 'Раскрытие карт',
  talk: 'Обсуждение',
  vote: 'Тайное голосование',
  defense: 'Защита кандидатов',
  result: 'Итоги голосования',
  trial: 'Испытание',
  jury: 'Спорная угроза',
  end: 'Итоги партии',
}
const kinds = [
    'Профессия',
    'Биология',
    'Здоровье',
    'Хобби',
    'Багаж',
    'Факт',
    'Особое условие',
  ],
  icons = [
    'briefcase-business',
    'dna',
    'heart-pulse',
    'palette',
    'backpack',
    'file-text',
    'zap',
  ]
const esc = (x) =>
  String(x ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
const icon = (k) =>
  k ? `<svg aria-hidden="true"><use href="/i.svg#${k}"/></svg>` : ''
const btn = (a, t = '', i = '', cl = '', id = '', title = t) =>
  `<button type="button" class="${cl}" data-a="${a}" data-id="${id}" title="${esc(title)}" aria-label="${esc(title)}">${icon(i)}${t}</button>`
const face = (i) =>
  `<i class="face" style="background-position:${((i % 4) * 100) / 3}% ${(Math.floor(i / 4) * 100) / 3}%"></i>`
const logo = `<div class="brand"><svg viewBox="0 0 100 56" fill="currentColor" stroke="none"><path fill-rule="evenodd" d="M1 54V47H6A44 44 0 0 1 94 47H99V54H65V26H54V16H46V26H35V54ZM17 36H24V31H17ZM76 36H83V31H76Z"/><path stroke="currentColor" stroke-width="2.7" d="M42 24V54M58 24V54M42 32H58M42 40H58M42 48H58"/></svg>Бункер</div>`
function toast(t) {
  $('#toast').textContent = t
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => ($('#toast').textContent = ''), 3600)
}
function home() {
  $('#home').hidden = false
  $('#room').hidden = true
  $('#home').innerHTML =
    `<div class="start">${logo}<div class="kicker">Игра для компании</div><div class="profile">${btn('profile', face(av), '', 'portrait', '', 'Выбрать аватар')}<label>Ваш позывной<input id="name" autocomplete="nickname" maxlength="18" placeholder="Введите имя" value="${esc(ls.nick)}"></label></div>${btn('create', 'Создать комнату', 'plus', 'primary')}${btn('join', 'Присоединиться', 'door-open', 'join')}<div class="row">${btn('rules', 'Правила игры', 'book-open', 'plain')}${btn('prefs', 'Настройки', 'settings', 'plain')}</div><div class="meta">${icon('users')} 2–16 игроков <b>◆</b> ${icon('layers')} 5 раундов</div></div>`
  $('#name').oninput = (e) => (ls.nick = e.target.value)
}
function transmit(m) {
  if (socket?.readyState === 1) socket.send(JSON.stringify(m))
  else toast('Нет соединения')
}
function act(a, id, more = {}) {
  transmit({ a, id, rev: S.rev, step: g?.step, ...more })
}
function connect(m) {
  if (blocked) return
  blocked = true
  pending = m
  let ws = (socket = new WebSocket(
    (location.protocol === 'https:' ? 'wss://' : 'ws://') +
      location.host +
      '/ws',
  ))
  ws.onopen = () => transmit(m)
  ws.onmessage = (e) => {
    let x = JSON.parse(e.data)
    if (x.bye) {
      reset(x.bye)
      return
    }
    if (x.error) {
      toast(x.error)
      if (D.open) {
        let err = document.createElement('p')
        err.className = 'urgent'
        err.textContent = x.error
        $('#modal').prepend(err)
        D.scrollTop = 0
      }
      if (x.login) {
        if (m.a === 'resume') {
          ls.removeItem('key' + code)
          session = null
          home()
          show('join')
        }
        socket = null
        ws.close()
        blocked = false
      }
      return
    }
    if (x.token) {
      $('#toast').textContent = ''
      session = x.token
      code = x.code
      ls['key' + code] = session
      ls.last = code
      history.replaceState(null, '', '/room/' + code)
      blocked = false
      retry = 0
      S = { chat: [], log: [] }
      closeModal()
      $('#messages').innerHTML = ''
      $('#quote').innerHTML = ''
      $('textarea').value = ''
      reply = null
      unread = 0
      return
    }
    let patch = x.patch
    if (!patch) return
    offset = x.now - Date.now()
    let prev = g,
      old = S.me
    for (let k in patch)
      if (['chat', 'log'].includes(k))
        S[k] = S[k].concat(patch[k]).slice(k === 'chat' ? -100 : -240)
      else if (k === 'characters') {
        for (const c of patch[k]) S.people[c.id] = c
      } else S[k] = patch[k]
    g = S.game
    me = S.users.find((u) => u.id === S.me)
    host = S.me === S.host
    $('#home').hidden = true
    $('#room').hidden = false
    if (g?.step !== prev?.step || !old) {
      if (!g || g?.phase === 'end') closeModal()
      choice = null
      selected = null
      if (['confirm', 'hand', 'special', 'admin'].includes(mode)) closeModal()
      if (!g || !old || g.phase === 'end') tab = 'game'
      if ($('#scene')) $('#scene').scrollTop = 0
    }
    if (Object.keys(patch).some((k) => k !== 'chat' && k !== 'log')) render()
    if (patch.chat) messages(patch.chat, !old)
    if (mode === 'log' && patch.log) show('log')
  }
  ws.onclose = () => {
    if (socket !== ws) return
    blocked = false
    toast('Связь потеряна. Переподключение…')
    setTimeout(
      () => {
        if (socket === ws)
          connect(session ? { a: 'resume', code, token: session } : pending)
      },
      Math.min(8000, 900 * ++retry),
    )
  }
}
function reset(t) {
  socket?.close()
  socket = null
  blocked = false
  session = null
  S = {}
  g = null
  ls.removeItem('last')
  code = ''
  history.replaceState(null, '', '/')
  closeModal()
  home()
  toast(t)
}
function login(a) {
  let name = $('#name').value.trim()
  ls.nick = name
  ls.av = av
  if (!name) {
    closeModal()
    $('#name').focus()
    return toast('Введите имя')
  }
  if (a === 'create') return connect({ a, name, av })
  code = $('#code').value.trim().toUpperCase()
  if (!/^[A-Z0-9]{5}$/.test(code)) return toast('Введите код из пяти символов')
  connect(
    ls['key' + code]
      ? { a: 'resume', code, token: ls['key' + code] }
      : { a: 'join', code, name, av },
  )
}
const format = (n) =>
  String(Math.floor(n / 60)).padStart(2, '0') +
  ':' +
  String(n % 60).padStart(2, '0')
function tick() {
  let el = $('#timer')
  if (!g || !el) return
  let n = Math.max(
    0,
    Math.ceil(
      (g.end ? g.end - (g.paused ? g.frozen : Date.now() + offset) : g.stop) /
        1000,
    ),
  )
  el.textContent = g.paused
    ? 'Пауза'
    : g.phase === 'end'
      ? 'Финал'
      : format(n) + (g.stop ? ' Ⅱ' : '')
  el.classList.toggle('urgent', n <= 5 && !!g.end)
}
setInterval(tick, 400)
const online = (u) => `<i class="dot ${u.online ? 'on' : ''}"></i>`
const user = (id) => S.users.find((u) => u.id === id)
const info = () =>
  `<div class="info"><strong>${S.settings.story ? 'История выживания' : 'Базовый режим'}</strong><p>Выступление · ${S.settings.speech} с<br>Обсуждение · ${S.settings.talk} с<br>Голосование · ${S.settings.vote} с</p></div>`
const invite = () => location.origin + '/room/' + code
function person(c) {
  let u = user(c.uid || c.id),
    active =
      g &&
      ['explore', 'turn', 'trial', 'jury'].includes(g.phase) &&
      g.active === c.id
  return `<button data-a="person" data-id="${c.id}" class="person ${active ? 'active' : ''} ${c.out ? 'out' : ''}">${face(c.av)}<strong>${online(u)}${esc(c.name)} ${u.id === S.host ? icon('crown') : ''}</strong><small>${g ? (c.dead ? 'Не выжил' : c.out ? 'Изгнан' : active ? 'В центре внимания' : g.marks.includes(c.id) ? 'Чёрная метка' : u.id === S.me ? 'Вы' : u.online ? 'В игре' : 'Не в сети') : !u.online ? 'Не в сети' : c.ready ? '<em>Готов</em>' : 'Ожидание'}</small>${
    g
      ? `<span>${esc(c.open.includes(0) ? c.cards[0].name : 'Профессия скрыта')}</span><div class="backs">${icons
          .slice(1, 6)
          .map(
            (i, k) =>
              `<i title="${c.open.includes(k + 1) ? esc(c.cards[k + 1].name) : 'Закрыто'}" class="${c.open.includes(k + 1) ? 'lit' : ''}">${icon(c.open.includes(k + 1) ? i : 'lock-keyhole')}</i>`,
          )
          .join('')}</div>`
      : ''
  }</button>`
}
function render() {
  let count = S.users.filter((u) => u.online).length,
    settings = S.settings,
    ph = g?.phase
  $('#top').innerHTML =
    logo +
    `<div class="row code">${btn('copy', '<b>' + code + '</b>', 'copy', '', 0, 'Скопировать код')}${btn('link', '', 'link', '', 0, 'Приглашение')}</div><strong class="desktop">${g ? 'Раунд ' + (g.round || 1) + ' из 5' : 'Лобби'}</strong><span class="online">${icon('users')} ${count}</span>` +
    (g ? btn('hand', 'Мои карты', 'layers', 'desktop') : '') +
    btn('admin', '', 'settings', '', 0, 'Настройки') +
    btn('exit', '', 'log-out', '', 0, 'Выход')
  $('#side').innerHTML = g
    ? `<h2>${phases[ph]}</h2><div class="clock">${icon('timer')}<b id="timer"></b></div><div class="rounds" data-round="${g.round || 1}">${g.plan.map((v, i) => `<div class="${g.round === i + 1 ? 'current' : ''}">${i + 1 < g.round || ph === 'end' ? icon('check') : '○'} Раунд ${i + 1}<small>${v ? '×' + v : ''}</small></div>`).join('')}</div><div class="goal">Спасение · Мест ${g.seats}</div>${btn('disaster', esc(g.disaster.name), 'radiation', 'dangertext')}${btn('shelter', 'Бункер · ' + S.rooms.filter(Boolean).length + '/' + S.rooms.length, 'house')}`
    : `<h2>Лобби</h2>${info()}<p>Отправьте друзьям ссылку и отметьте готовность.</p>${btn('link', 'Пригласить', 'link')}${host ? btn('admin', 'Параметры', 'settings') : ''}`
  $('#side').innerHTML += btn('log', 'Журнал', 'book-open', 'desktop')
  $('#chathead').innerHTML =
    icon('message-circle') +
    ' Чат <small><i class="dot on"></i>' +
    count +
    ' онлайн</small>'
  let people = g ? S.people : S.users
  $('#scene').innerHTML =
    `<div class="roster ${people.length > 6 ? 'many' : ''}">${people.map(person).join('')}</div>`
  if (!g)
    $('#scene').innerHTML +=
      `<div class="invite">${S.users.length} из 16 · Готовы ${S.users.filter((u) => u.ready).length}<br>${btn('link', esc(invite()), 'copy', 'plain')}</div>`
  if (ph === 'intro') $('#scene').innerHTML = disaster()
  if (ph === 'end') $('#scene').innerHTML = finale()
  if (g && ['trial', 'jury'].includes(ph))
    $('#scene').insertAdjacentHTML(
      'afterbegin',
      '<div class="invite"><strong>' +
        esc(g.trial.name) +
        ' · ' +
        esc(g.trial.threat.name) +
        '<br>' +
        esc(g.trial.threat.desc) +
        '</strong><br>' +
        esc(g.trial.help.join(' / ') || 'Нет совпавших навыков') +
        '</div>',
    )
  $('#actions').innerHTML = actions()
  if (g?.silent)
    $('#actions').insertAdjacentHTML(
      'afterbegin',
      '<strong>Молчание · без устных подсказок до голосования</strong>',
    )
  if (g?.force && ['turn', 'explore'].includes(ph))
    $('#actions').insertAdjacentHTML(
      'afterbegin',
      '<strong>Прямой вопрос · ' + kinds[g.force] + '</strong>',
    )
  if (
    g &&
    ['turn', 'explore'].includes(ph) &&
    g.round &&
    S.rooms.filter(Boolean).length
  ) {
    let last = S.rooms[g.recent]
    if (last)
      $('#scene').insertAdjacentHTML(
        'beforeend',
        btn(
          'shelter',
          '<span><b>' + esc(last.name) + '</b> · ' + esc(last.desc) + '</span>',
          'house',
          'room-note',
        ),
      )
  }
  renderDeck()
  if (!g) {
    if (host)
      $('#side').insertAdjacentHTML(
        'beforeend',
        btn('lock', S.locked ? 'Открыть вход' : 'Закрыть вход', 'lock-keyhole'),
      )
    if (S.locked)
      $('#scene .invite').insertAdjacentHTML(
        'afterbegin',
        '<em>Вход закрыт</em><br>',
      )
  }
  nav()
  tick()
  if (['person', 'hand', 'players', 'shelter'].includes(mode)) show(mode, arg)
}
function nav() {
  $('nav').innerHTML = [
    ['game', 'Игра', 'house'],
    ['hand', 'Мои карты', 'layers'],
    ['players', 'Игроки', 'users'],
    ['chat', 'Чат' + (unread ? ' ' + unread : ''), 'message-circle'],
    ['log', 'Журнал', 'book-open'],
  ]
    .map(([a, t, i]) => btn(a, t, i, tab === a ? 'lit' : ''))
    .join('')
  $('#room').dataset.tab = tab
}
function actions() {
  if (!g)
    return (
      btn(
        'ready',
        me.ready ? 'Снять готовность' : 'Я готов',
        'check',
        me.ready ? '' : 'primary',
      ) +
      (host
        ? btn('start', 'Начать игру', 'play', me.ready ? 'primary' : '')
        : '<span>Игру начнёт ведущий</span>')
    )
  let c = S.people[g.active],
    own = c?.uid === S.me,
    ph = g.phase
  if (g.paused)
    return host
      ? btn('pause', 'Продолжить', 'play', 'primary')
      : 'Игра на паузе'
  let next = host ? btn('next', 'Далее', 'chevron-right') : ''
  if (ph === 'jobs') {
    let mine = S.people.find((c) => c.uid === S.me),
      jobs = extras(mine, 0)
    return jobs.length > 1 && !mine.chosen
      ? 'Выберите профессию для финала' +
          jobs
            .map((x, i) =>
              btn(
                'profession',
                esc(x.name),
                'briefcase-business',
                'primary',
                i,
              ),
            )
            .join('')
      : 'Ожидаем выбор профессии' + next
  }
  if (ph === 'intro') return 'Изучите катастрофу и свои карты' + next
  if (ph === 'end')
    return host
      ? btn('start', 'Новая партия', 'rotate-ccw', 'primary') +
          btn('lobby', 'В лобби', 'house') +
          btn('players', 'Персонажи', 'users')
      : btn('players', 'Персонажи', 'users')
  if (ph === 'explore')
    return (
      `<strong>${own ? 'Выберите отсек' : 'Выбирает ' + esc(c.name)}</strong>` +
      S.rooms
        .map((x, i) =>
          x
            ? btn('shelter', esc(x.name), 'check', 'lit')
            : btn(
                own ? 'open' : 'shelter',
                '№ ' + (i + 1),
                'lock-keyhole',
                own ? 'primary' : '',
                i,
              ),
        )
        .join('')
    )
  if (ph === 'turn')
    return own
      ? g.shown
        ? 'Объясните, чем вы полезны' +
          btn('endTurn', 'Завершить ход', 'check', 'primary')
        : '<strong>Ваш ход</strong>' +
          (g.round === 1
            ? 'Нажмите на профессию'
            : 'Выберите одну карту для раскрытия')
      : 'Ходит <strong>' +
          esc(c.name) +
          '</strong>' +
          (g.shown ? ' · ' + esc(c.cards[c.open.at(-1)].name) : '') +
          next
  if (ph === 'talk')
    return 'Обсудите кандидатов в чате · Голосований осталось ' + g.left + next
  if (ph === 'vote' || ph === 'jury') {
    let label = `<strong>${ph === 'jury' ? esc(g.trial.name) + ' справится?' : 'Голосование' + (g.boost.includes(S.me) ? ' ×2' : '')} · ${g.count} из ${S.users.filter((u) => !u.removed).length}</strong>`
    if (ph === 'vote' && g.mute.includes(S.me))
      label += ' · Ваш голос не учитывается'
    if (ph === 'vote' && g.smear.length)
      label +=
        ' · Двойные голоса против ' +
        g.smear.map((i) => esc(S.people[i].name)).join(', ')
    if (ph === 'vote' && !g.voted && !g.candidates.length)
      return label + btn('abstain', 'Нет кандидатов · Пропустить')
    if (g.voted) return label + '<em>Ваш голос принят</em>'
    if (ph === 'jury')
      return (
        label +
        '<span>' +
        esc(g.trial.threat.name) +
        '<br>' +
        esc(g.trial.threat.desc) +
        ' · ' +
        esc(g.trial.threat.tags.join(' / ')) +
        '</span>' +
        btn('yes', 'Да', 'check', 'primary') +
        btn('no', 'Нет', 'x')
      )
    return (
      label +
      g.candidates
        .map((i) =>
          btn(
            'choose',
            face(S.people[i].av) + esc(S.people[i].name),
            '',
            choice === i ? 'red' : '',
            i,
          ),
        )
        .join('') +
      btn('cast', 'Подтвердить голос', 'vote', 'red')
    )
  }
  if (ph === 'result' || ph === 'defense')
    return (
      `<div><strong>${esc(S.result.title)}</strong><br>${esc(S.result.scores.join(' • '))}<br>${esc(S.result.votes.join(' / '))} · Осталось ${S.people.filter((x) => !x.out).length} на ${g.seats} мест</div>` +
      next
    )
  let t = g.trial
  if (t.threat.safe) return 'Всё спокойно · Угроза пройдена' + next
  return (
    `<div><strong>${t.out ? 'Изгнанные' : 'Бункер'} · ${esc(t.name)} · ${esc(t.threat.name)}</strong><br>Нужно любое из умений — ${t.threat.tags.join(', ')}. ${t.help.length ? 'Помогает ' + esc(t.help.join(', ')) : 'Помощи нет'}</div>` +
    btn('challenge', 'Оспорить', 'vote') +
    (t.journal && (own || host)
      ? btn('journal', 'Отменить угрозу журналом', 'book-open')
      : '') +
    next
  )
}
const tags = (x) =>
  x.tags?.length ? '<small>' + x.tags.join(' / ') + '</small>' : ''
function disaster() {
  return `<section class="sheet intro">${icon('radiation')}<div class="kicker">Катастрофа</div><h1>${esc(g.disaster.name)}</h1><p>${esc(g.disaster.desc)}</p>${tags(g.disaster)}<p>Обычный срок в убежище — год. Мест всего ${g.seats}.</p></section>`
}
function finale() {
  let f = S.summary
  return `<section class="sheet"><div class="kicker">Финал · ${format(f.seconds)}</div><h2>Победители</h2><h1>${esc(f.winners.join(', ') || 'Нет победителей')}</h1>Выжившие · ${esc(f.survivors.join(', ') || 'нет')}<p>Изгнаны · ${esc(
    S.people
      .filter((c) => c.out)
      .map((c) => c.name)
      .join(', '),
  )}</p>${S.settings.story ? '<p>Против катастрофы · ' + esc(f.help.join(', ') || 'нет ресурсов') + '</p>' : ''}5 раундов · Голосований ${f.total} · Особых условий ${S.people.filter((c) => c.used).length}${f.tests.map((t) => `<p>${esc(t.name)} · ${esc(t.threat.name)} — ${t.ok ? 'выжил' : 'не выжил'}<br><small>${t.yes != null ? 'Голосов за ' + t.yes : esc(t.help.join(', ') || 'Не хватило навыков')}</small></p>`).join('')}</section>`
}
function hand(c, personal) {
  let mine = c.uid === S.me
  return (
    `<h3>${esc(c.name)} ${c.out ? ' · Изгнан' : ''}</h3><div class="cards">` +
    c.cards
      .map((x, k) => {
        let open = c.open.includes(k) || (k === 6 && c.used)
        let action = ''
        if (mine && !open && personal && !g.paused) {
          if (k === 6 && canUse(c))
            action = btn('special', 'Применить', 'zap', 'primary', c.id)
          if (
            k < 6 &&
            g.active === c.id &&
            g.phase === 'turn' &&
            !g.shown &&
            canReveal(c, k)
          )
            action = btn('reveal', 'Раскрыть', 'eye', 'primary', k)
        }
        return `<div class="card k${k} ${x ? '' : 'back'}">${icon(x ? icons[k] : 'lock-keyhole')}<small>${kinds[k]}</small><b>${x ? esc(x.name) : 'Закрыто'}</b>${x ? tags(x) + (x.desc ? '<div>' + esc(x.desc) + '</div>' : '') + (open ? '<em>Открыто</em>' : action || '<small>Только вы</small>') : ''}</div>`
      })
      .join('') +
    c.extra
      .map(
        (e) =>
          '<div class="card k' +
          e.k +
          '"><small>' +
          kinds[e.k] +
          ' · Дополнительно</small><b>' +
          esc(e.card.name) +
          '</b>' +
          tags(e.card) +
          '<em>Открыто</em></div>',
      )
      .join('') +
    '</div>'
  )
}
function canReveal(c, k) {
  return g.round === 1
    ? k === 0
    : !g.force || c.open.includes(g.force) || g.force === k
}
function effect(c) {
  return c.cards[6].op === 'repeat' ? g.lastEffect : c.cards[6]
}
function canUse(c) {
  const op = effect(c)?.op
  if (!op) return false
  if (['mark', 'revenge', 'revote'].includes(op))
    return ['result', 'defense'].includes(g.phase)
  if (['double', 'smear', 'mute'].includes(op))
    return ['vote', 'talk', 'defense'].includes(g.phase)
  if (op === 'force')
    return g.round > 1 && ['turn', 'explore'].includes(g.phase)
  return ['turn', 'talk', 'explore'].includes(g.phase)
}
function extras(c, k) {
  return [
    ...(c.open.includes(k) && !c.cards[k].empty ? [c.cards[k]] : []),
    ...c.extra.filter((e) => e.k === k).map((e) => e.card),
  ]
}
function special(c) {
  const x = effect(c)
  if (!x) return 'Пока нет эффекта для повтора'
  const { op, k } = x
  let list = null,
    second = ''
  const select = (id, rows) =>
    '<select id="' +
    id +
    '">' +
    rows
      .map((t) => '<option value="' + t.id + '">' + esc(t.name) + '</option>')
      .join('') +
    '</select>'
  if (['claim', 'expand'].includes(op))
    list = S.rooms.flatMap((v, i) =>
      v && v.owner == null ? [{ name: v.name, id: i }] : [],
    )
  if (op === 'force')
    list = kinds.slice(1, 6).map((name, i) => ({ id: i + 1, name }))
  if (
    [
      'cure',
      'pills',
      'job',
      'swap',
      'mute',
      'smear',
      'friend',
      'age',
      'take',
      'details',
    ].includes(op)
  ) {
    list = S.people.filter((t) => {
      if (['swap', 'friend', 'age', 'take', 'details'].includes(op) && t === c)
        return false
      if (op === 'swap') return extras(t, k).length && extras(c, k).length
      if (op === 'age') return t.open.includes(1) && t.cards[1].age
      if (op === 'cure' || op === 'pills') return extras(t, 2).length
      if (op === 'job') return t.open.includes(0)
      if (op === 'smear') return !t.out
      return true
    })
    if (op === 'take')
      list = list.flatMap((t) =>
        extras(t, 4).map((v, j) => ({
          id: t.id + '-' + j,
          name: t.name + ' · ' + v.name,
        })),
      )
    if (op === 'details' && g.offer)
      second =
        '<label>Какой факт оставить себе?</label>' +
        select(
          'item',
          g.offer.map((v, id) => ({ id, name: v.name })),
        )
  }
  return (
    '<h2>' +
    esc(x.name) +
    '</h2><p>' +
    esc(x.desc) +
    '</p>' +
    (list
      ? list.length
        ? select('target', list)
        : '<p>Нет доступных целей. Попробуйте позже.</p>'
      : '') +
    second +
    (!list || list.length
      ? btn('use', 'Подтвердить', 'zap', 'primary', c.id)
      : '')
  )
}

const prefs = () =>
  btn(
    'motion',
    ls.still === '1' ? 'Включить анимации' : 'Отключить анимации',
    'settings',
  ) +
  btn(
    'large',
    ls.big === '1' ? 'Обычный текст' : 'Увеличить текст',
    'book-open',
  )
function admin() {
  let out = prefs() + btn('rules', 'Правила', 'book-open')
  if (!host) return out + info()
  if (!g)
    return (
      out +
      `<h3>Параметры партии</h3><select id="story"><option>Базовый режим</option><option ${S.settings.story ? 'selected' : ''}>История выживания</option></select>` +
      ['speech', 'talk', 'vote']
        .map(
          (k, i) =>
            `<label>${['Ход', 'Обсуждение', 'Голосование'][i]}, секунд<input type="number" min="10" max="300" id="${k}" value="${S.settings[k]}"></label>`,
        )
        .join('') +
      btn('save', 'Сохранить', 'check', 'primary') +
      btn('players', 'Управление игроками', 'users')
    )
  return (
    out +
    '<h3>Ведущий</h3>' +
    btn('players', 'Управление игроками', 'users') +
    (g.phase === 'end'
      ? btn('lobby', 'В лобби')
      : btn(
          'pause',
          g.paused ? 'Продолжить' : 'Пауза',
          g.paused ? 'play' : 'pause',
        ) +
        (!g.paused
          ? btn('extend', 'Добавить 30 секунд', 'plus') +
            btn(
              'clock',
              g.end ? 'Остановить таймер' : 'Включить таймер',
              'timer',
            ) +
            btn('next', 'Завершить этап', 'chevron-right') +
            (S.undo ? btn('undo', 'Отменить действие', 'rotate-ccw') : '') +
            (g.phase === 'vote'
              ? btn('restart', 'Перезапустить голосование', 'vote')
              : '')
          : '') +
        btn('abort', 'Завершить партию', 'x', 'red'))
  )
}
function closeModal() {
  mode = ''
  D.close()
}
function show(a, id) {
  mode = a
  arg = id
  let h = ''
  switch (a) {
    case 'join':
      h =
        `<h2>Вход в комнату</h2><div class="avatars joinfaces">${Array.from({ length: 16 }, (_, i) => btn('joinAvatar', face(i), '', i === av ? 'active' : '', i, 'Аватар ' + (i + 1))).join('')}</div><label>Ваш позывной<input id="nickname" maxlength="18" value="${esc($('#name').value)}"></label><label>Код комнаты<input id="code" maxlength="5" placeholder="7F3K9" value="${esc(code)}"></label>` +
        btn('enter', 'Войти', 'door-open', 'primary')
      break
    case 'profile':
      h =
        '<h2>Выберите аватар</h2><div class="avatars">' +
        Array.from({ length: 16 }, (_, i) =>
          btn(
            'avatar',
            face(i),
            '',
            i === av ? 'active' : '',
            i,
            'Аватар ' + (i + 1),
          ),
        ).join('') +
        '</div>'
      break
    case 'admin':
      h = '<h2>Настройки</h2>' + admin()
      break
    case 'prefs':
      h = '<h2>Настройки</h2>' + prefs()
      break
    case 'rules':
      h = `<h2>Как играть</h2><p>В бункере хватит воздуха на половину группы с округлением вниз. Убедите остальных, что нужны команде. У каждого игрока один персонаж и один обычный голос. Ведущий может закрыть вход в лобби после сбора друзей.</p><h3>Пять раундов</h3><p>Первый игрок открывает отсек. Затем каждый по очереди раскрывает одну карту и объясняет свой выбор. В первом раунде это профессия. Если время вышло, сервер откроет первую доступную карту. Начинающий меняется по кругу.</p><p>Особое условие применяется один раз, в том числе после изгнания. Карты голосования доступны при обсуждении, защите или голосовании. «План Б», «Месть» и «Черная метка» играются на экране результатов или защиты. Остальные карты используйте при исследовании, раскрытии или обсуждении. Дополнительные карты видны по нажатию на портрет.</p><h3>Голосование</h3><p>Вдвоём голосуйте в пятом раунде. При 3–4 персонажах голосуйте с четвёртого раунда, при 5–6 с третьего, при 7 и более со второго. С 9 персонажей в пятом раунде два голосования, с 11 также в четвёртом, с 13 в третьем, с 15 во втором.</p><p>После обсуждения тайно выберите кандидата. При ничьей даётся минута на защиту, затем повторное голосование и при необходимости жребий. Изгнанные раскрывают все обычные карты и продолжают голосовать.</p><h3>Финал</h3><p>В базовом режиме побеждают все, кто попал в бункер. Это правило действует при любом числе игроков.</p><p>В истории выживания каждая группа отдельно встречает угрозы. Достаточно одного совпавшего навыка. Бункер помогает только основной группе, багаж остаётся даже после гибели. Любой может оспорить прогноз. Нужно не меньше половины голосов за спасение. Побеждают все выжившие, если хотя бы у одного из них есть навык или предмет против катастрофы.</p>`
      break
    case 'players':
      h =
        '<h2>Игроки</h2><div class="roster many">' +
        (g ? S.people : S.users).map(person).join('') +
        '</div>'
      break
    case 'person': {
      let c = g ? S.people[+id] : user(id)
      if (!c) return closeModal()
      let u = user(c.uid || c.id)
      h =
        face(c.av) +
        (g ? hand(c, false) : '<h2>' + esc(u.name) + '</h2>') +
        (u.online ? 'В сети' : 'Не в сети')
      if (host && u !== me && !u.removed)
        h +=
          (u.online
            ? btn('transfer', 'Передать роль', 'crown', '', u.id)
            : '') + btn('kick', 'Исключить', 'x', 'red', u.id)
      break
    }
    case 'hand':
      h =
        '<h2>Мои карты</h2>' +
        (g
          ? S.people
              .filter((c) => c.uid === S.me)
              .sort(
                (a, b) => Number(b.id === g.active) - Number(a.id === g.active),
              )
              .map((c) => hand(c, true))
              .join('')
          : 'Карты появятся после начала партии.')
      break
    case 'special':
      h = special(S.people[+id])
      break
    case 'log':
      h =
        '<h2>Журнал</h2>' +
        S.log
          .slice()
          .reverse()
          .map((x) => `<p><small>${time(x.time)}</small> ${esc(x.text)}</p>`)
          .join('')
      break
    case 'disaster':
      h = disaster()
      break
    case 'shelter':
      h =
        '<h2>Отсеки бункера</h2>' +
        S.rooms
          .map(
            (x, i) =>
              `<p>№ ${i + 1} · ${x ? esc(x.name) + (x.owner != null ? ' · ' + esc(S.people[x.owner].name) : '') + '<br>' + esc(x.desc) + '<br>' + tags(x) : 'Закрыт'}</p>`,
          )
          .join('')
      break
    case 'confirm':
      h =
        '<h2>' +
        esc(id) +
        '</h2>' +
        btn('ok', 'Подтвердить', 'check', 'primary') +
        btn('close', 'Отмена')
      break
  }
  $('#modal').innerHTML = btn('close', '', 'x', 'close', 0, 'Закрыть') + h
  if (!D.open) D.showModal()
  if (
    a === 'hand' &&
    g?.phase === 'turn' &&
    S.people[g.active]?.uid === S.me &&
    id !== undefined
  )
    D.scrollTop = 0
}
function ask(t, fn) {
  answer = fn
  show('confirm', t)
}
const time = (t) =>
  new Date(t).toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' })
const quoteHtml = (q) =>
  `<button class="citation" data-a="jump" data-id="${q.id}"><b>${esc(q.name)}</b> ${esc(q.text)}</button>`
function messages(items, first) {
  let list = $('#messages'),
    bottom = list.scrollHeight - list.scrollTop - list.clientHeight < 35
  for (let m of items) {
    list.insertAdjacentHTML(
      'beforeend',
      m.name
        ? `<div id="msg${m.id}" class="msg">${face(m.av)}<div><b>${esc(m.name)}</b><small>${time(m.time)}</small>${m.quote ? quoteHtml(m.quote) : ''}<div class="text">${esc(m.text)}</div>${btn('reply', '', 'reply', 'plain', m.id, 'Ответить')}</div></div>`
        : `<div class="system">${esc(m.text)}</div>`,
    )
    if (!first && m.name && m.uid !== S.me && (!bottom || !list.clientHeight))
      unread++
    while (list.children.length > 100) list.firstChild.remove()
  }
  if (first || (bottom && list.clientHeight)) down()
  $('#new').hidden = !unread
  $('#new').textContent = 'Новых сообщений · ' + unread
  nav()
}
function down() {
  let l = $('#messages')
  l.scrollTop = l.scrollHeight
  unread = 0
  $('#new').hidden = true
  nav()
}
function cancelReply() {
  reply = null
  $('#quote').innerHTML = ''
}
$('#say').onsubmit = (e) => {
  e.preventDefault()
  let t = $('textarea')
  if (t.value.trim() && socket?.readyState === 1) {
    act('chat', null, { text: t.value, reply })
    t.value = ''
    cancelReply()
  }
}
$('textarea').onkeydown = (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    $('#say').requestSubmit()
  }
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && mode === 'join' && e.target.tagName === 'INPUT')
    $('[data-a="enter"]').click()
})
D.oncancel = () => (mode = '')
document.addEventListener('click', async (e) => {
  let el = e.target.closest('[data-a]')
  if (!el) return
  let { a, id } = el.dataset,
    i = Number(id)
  switch (a) {
    case 'create':
      return login(a)
    case 'enter':
      $('#name').value = $('#nickname').value
      return login(a)
    case 'joinAvatar':
      av = i
      ls.av = i
      $('.joinfaces .active')?.classList.remove('active')
      el.classList.add('active')
      return
    case 'avatar':
      av = i
      ls.av = i
      closeModal()
      return home()
    case 'close':
      return closeModal()
    case 'ok':
      closeModal()
      return answer()
    case 'motion':
    case 'large': {
      let k = a === 'large' ? 'big' : 'still'
      ls[k] = ls[k] === '1' ? '0' : '1'
      preferences()
      return show(mode)
    }
    case 'copy':
    case 'link':
      try {
        await navigator.clipboard.writeText(a === 'link' ? invite() : code)
        toast('Скопировано')
      } catch {
        prompt('Скопируйте', a === 'link' ? invite() : code)
      }
      return
    case 'game':
    case 'chat':
      tab = a
      nav()
      if (a === 'chat' && (unread || !$('#messages').scrollTop)) down()
      return
    case 'reply': {
      let q = S.chat.find((x) => x.id === i)
      if (!q) return
      reply = i
      $('#quote').innerHTML =
        quoteHtml({ ...q, text: q.text.slice(0, 100) }) +
        btn('cancel', '', 'x', 'plain', 0, 'Отменить ответ')
      $('textarea').focus()
      return
    }
    case 'cancel':
      return cancelReply()
    case 'jump': {
      let m = $('#msg' + i)
      if (!m) return toast('Сообщение уже вне истории')
      m.scrollIntoView({ block: 'center' })
      m.animate(
        [{ background: '#926018' }, { background: 'transparent' }],
        1400,
      )
      return
    }
    case 'down':
      return down()
    case 'save':
      act('settings', null, {
        story: !!$('#story').selectedIndex,
        speech: +$('#speech').value,
        talk: +$('#talk').value,
        vote: +$('#vote').value,
      })
      return closeModal()
    case 'choose':
      choice = i
      $('#actions').innerHTML = actions()
      return
    case 'cast':
      if (choice == null) return toast('Выберите кандидата')
      return act('vote', choice)
    case 'yes':
    case 'no':
      return act('judge', a === 'yes')
    case 'reveal':
      return ask(
        'Открыть карту «' + S.people[g.active].cards[i].name + '»?',
        () => act('show', i),
      )
    case 'abstain':
      return act('vote', null)
    case 'journal':
      return act('journal')
    case 'profession':
      return act('profession', i)
    case 'use':
      const [target, item] = ($('#target')?.value || '').split('-')
      act('special', Number(target), {
        from: i,
        item: Number(item ?? $('#item')?.value),
      })
      return closeModal()
    case 'exit':
      return ask(
        'Покинуть комнату без возможности вернуться на своё место?',
        () => {
          ls.removeItem('key' + code)
          act('leave')
        },
      )
    case 'transfer':
    case 'kick':
      return ask(
        (a === 'kick' ? 'Исключить игрока ' : 'Передать роль игроку ') +
          user(id).name +
          '?',
        () => act(a, id),
      )
    case 'abort':
      return ask('Завершить партию и вернуться в лобби?', () => act(a))
    case 'lock':
    case 'ready':
    case 'start':
    case 'lobby':
    case 'pause':
    case 'extend':
    case 'clock':
    case 'restart':
    case 'undo':
    case 'endTurn':
    case 'next':
    case 'open':
    case 'challenge':
      closeModal()
      return act(a, i)
    default:
      show(a, id)
  }
})
function preferences() {
  document.body.classList.toggle('still', ls.still === '1')
  document.documentElement.classList.toggle('big', ls.big === '1')
}
preferences()
home()
if (code && ls['key' + code]) {
  session = ls['key' + code]
  connect({ a: 'resume', code, token: session })
} else if (code) show('join')
else if (ls.last && ls['key' + ls.last])
  $('.start').insertAdjacentHTML(
    'beforeend',
    `<a href="/room/${esc(ls.last)}">Вернуться в ${esc(ls.last)}</a>`,
  )
function renderDeck() {
  const deck = $('#deck')
  const c = S.people?.find((person) => person.uid === S.me)
  deck.hidden = !g || !c || g.phase === 'end'
  if (deck.hidden) {
    deck.innerHTML = ''
    return
  }
  deck.innerHTML = c.cards
    .map((x, k) => {
      const open = c.open.includes(k) || (k === 6 && c.used)
      const reveal =
        !open &&
        !g.paused &&
        g.phase === 'turn' &&
        !g.shown &&
        g.active === c.id &&
        k < 6 &&
        canReveal(c, k)
      const special = k === 6 && !open && !g.paused && canUse(c)
      const label = open
        ? k === 6
          ? 'Сыграно'
          : 'Открыто'
        : reveal
          ? 'Раскрыть'
          : special
            ? 'Применить'
            : 'Только вы'
      return btn(
        reveal ? 'reveal' : special ? 'special' : 'hand',
        '<small>' +
          icon(icons[k]) +
          kinds[k] +
          '</small><b>' +
          esc(x.name) +
          '</b><span>' +
          icon(
            open ? 'check' : reveal ? 'eye' : special ? 'zap' : 'lock-keyhole',
          ) +
          label +
          '</span>',
        '',
        'personal tile' +
          k +
          (open ? ' publicCard' : reveal || special ? ' available' : ''),
        special ? c.id : k,
        kinds[k] + ' · ' + x.name + ' · ' + label,
      )
    })
    .join('')
}
