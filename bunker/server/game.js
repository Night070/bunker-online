const { randomInt } = require('node:crypto')
const decks =
  'professions biology health hobbies baggage facts special disasters threats bunker'
    .split(' ')
    .map((k) => require('../data/' + k + '.json'))
function check(x, msg = 'Сейчас это действие недоступно') {
  if (!x) throw Error(msg)
}
function pick(a) {
  return a[randomInt(a.length)]
}
function draw(a) {
  return a.splice(randomInt(a.length), 1)[0]
}
function schedule(n) {
  if (n === 2) return [0, 0, 0, 0, 1]
  if (n === 3) return [0, 0, 0, 1, 1]
  return [0, ...[7, 5, 4, 4].map((min, i) => +(n >= min) + +(n >= 15 - i * 2))]
}
const live = (g) => g.people.filter((c) => !c.out)
const keys = [0, 1, 2, 3, 4, 5]
function start(r) {
  let users = r.users.filter((p) => !p.removed)
  check(
    users.length >= 2 && users.every((p) => p.ws && p.ready),
    'Нужно от 2 игроков. Все должны быть на связи и готовы',
  )
  let pools = decks.map((a) => a.slice()),
    people = []
  for (let u of users)
    people.push({
      id: people.length,
      uid: u.id,
      name: u.name,
      av: u.av,
      cards: pools.slice(0, 7).map(draw),
      open: [],
      extra: [],
      used: false,
      out: false,
    })
  let n = people.length
  r.users = users
  r.g = {
    people,
    pools,
    disaster: draw(pools[7]),
    rooms: Array.from({ length: 5 }, () => draw(pools[9])),
    opened: [],
    seats: Math.floor(n / 2),
    plan: schedule(n),
    round: 0,
    first: randomInt(n),
    started: Date.now(),
    step: randomInt(1e9),
    ballots: {},
    results: [],
    tests: [],
    boost: [],
    offers: {},
    friends: {},
    marks: [],
    mute: [],
    smear: [],
    queue: [],
    candidates: [],
  }
  for (let c of people)
    if (['details', 'repeat'].includes(c.cards[6].op))
      r.g.offers[c.uid] = [draw(pools[5]), draw(pools[5])]
  r.note('Ведущий начал партию · ' + r.g.disaster.name)
  phase(r, 'intro', 15)
}
function phase(r, name, seconds) {
  let g = r.g
  g.phase = name
  g.step++
  g.end = seconds ? Date.now() + seconds * 1000 : 0
  g.stop = 0
  g.ballots = {}
  g.shown = false
}
function round(r) {
  let g = r.g
  if (g.round === 5) return finale(r)
  if (g.round)
    do {
      g.first = (g.first + 1) % g.people.length
    } while (g.people[g.first].out)
  g.force = null
  g.silent = false
  g.smear = []
  g.round++
  g.left = g.plan[g.round - 1]
  g.queue = g.people
    .slice(g.first)
    .concat(g.people.slice(0, g.first))
    .filter((c) => !c.out)
    .map((c) => c.id)
  r.note('Раунд ' + g.round + ' · начинает ' + g.people[g.first].name)
  phase(r, 'explore', 30)
}
function explore(r, k) {
  let g = r.g
  check(Number.isInteger(k) && g.rooms[k] && !g.opened.includes(k))
  g.opened.push(k)
  r.note('Бункер · ' + g.rooms[k].name)
  phase(r, 'turn', r.settings.speech)
}
function reveal(r, c, k) {
  check(keys.includes(k) && !c.open.includes(k))
  c.open.push(k)
  r.note(c.name + ' открывает карту «' + c.cards[k].name + '»', false)
}
function discuss(r) {
  let g = r.g
  g.previous = null
  g.redone = false
  g.retry = false
  g.candidates = []
  phase(r, 'talk', r.settings.talk)
}
function beginVote(r) {
  let g = r.g
  g.silent = false
  if (!g.retry) g.candidates = live(g).map((c) => c.id)

  phase(r, 'vote', r.settings.vote)
}
function count(r) {
  let g = r.g,
    scores = g.candidates.map((i) => ({
      i,
      n: g.marks.filter((id) => id === i).length,
    })),
    votes = []
  for (let u of r.users) {
    let id = g.ballots[u.id]
    if (id == null) continue
    let weight = g.mute.includes(u.id)
      ? 0
      : (g.boost.includes(u.id) ? 2 : 1) * (g.smear.includes(id) ? 2 : 1)
    scores.find((x) => x.i === id).n += weight
    votes.push(
      u.name + ' → ' + g.people[id].name + (weight !== 1 ? ' ×' + weight : ''),
    )
  }
  g.lastBallots = { ...g.ballots }
  g.previous = null
  for (let id of g.marks)
    if (g.candidates.includes(id))
      votes.push('Чёрная метка → ' + g.people[id].name)
  g.marks = []
  g.boost = []
  g.mute = []
  let leaders = scores
    .filter((x) => x.n === Math.max(...scores.map((y) => y.n)))
    .map((x) => x.i)
  let tie = leaders.length > 1 && !g.retry,
    loser = tie ? null : g.people[pick(leaders)]
  let result = {
    votes,
    scores: scores.map((x) => g.people[x.i].name + ' · ' + x.n),
    title: tie
      ? 'Защита · ' + leaders.map((i) => g.people[i].name).join(', ')
      : 'Изгнан · ' + loser.name + (leaders.length > 1 ? ' (жребий)' : ''),
  }
  g.results.push(result)
  r.note(result.title)
  r.note([...votes, ...result.scores].join(' / '), false)
  if (tie) {
    g.retry = true
    g.candidates = leaders
    phase(r, 'defense', 60)
  } else {
    g.lastLoser = loser.id
    loser.out = true
    g.beforeExile = loser.open.slice()
    if (
      !g.people.some(
        (x) =>
          !x.used &&
          (x.cards[6].op === 'revote' ||
            (x.cards[6].op === 'repeat' && g.lastEffect?.op === 'revote')),
      )
    )
      loser.open = keys.slice()
    g.left--

    g.boost = []
    g.candidates = []
    phase(r, 'result', 18)
  }
}
function finale(r) {
  let g = r.g
  g.people.forEach((c) => (c.open = keys.slice()))
  if (g.people.some((c) => c.extra.some((e) => e.k === 0)))
    return phase(r, 'jobs', 25)
  startTests(r)
}
function startTests(r) {
  const g = r.g
  if (!r.settings.story) return finish(r)
  g.queue = [...live(g), ...g.people.filter((c) => c.out)].map((c) => c.id)
  let room = g.rooms.find((x) => x.effect === 'decade')
  if (room) {
    let i = g.queue.findIndex((id) => accessible(g, g.people[id], room))
    if (i >= 0) g.queue.splice(i + 1, 0, g.queue[i])
  }
  nextTest(r)
}
function resources(x) {
  return [
    ...x.cards.slice(0, 6).filter((_, i) => !x.dead || i === 4),
    ...x.extra
      .filter((e) => (x.dead ? e.k === 4 : e.k !== 0))
      .map((e) => e.card),
  ]
}
function useful(resources, challenge) {
  return resources
    .filter((x) => x.tags.some((t) => challenge.tags.includes(t)))
    .map((x) => x.name)
}
function nextTest(r) {
  let g = r.g,
    c = g.people[g.queue[0]]
  if (c?.dead) {
    g.queue.shift()
    return nextTest(r)
  }
  if (!c) return finish(r)
  let threat = draw(g.pools[8]),
    group = g.people.filter((x) => x.out === c.out).flatMap(resources)
  group.push(...g.rooms.filter((x) => accessible(g, c, x)))
  g.trial = {
    name: c.name,
    out: c.out,
    threat,
    journal: !g.journalUsed && group.some((x) => x.effect === 'journal'),
    help: threat.safe ? ['Всё спокойно'] : useful(group, threat),
  }
  phase(r, 'trial', 25)
  r.note(c.name + ' · ' + threat.name)
}
function resolve(r, skip = false) {
  let g = r.g,
    t = g.trial
  let yes = Object.values(g.ballots).filter(Boolean).length
  t.ok =
    g.phase === 'trial'
      ? !!t.help.length
      : yes >= Math.ceil(r.users.filter((p) => !p.removed).length / 2)
  if (skip) {
    g.journalUsed = true
    t.ok = true
    t.help = ['Загадочный журнал']
    r.note('Угроза отменена журналом')
  }
  if (g.phase === 'jury') t.yes = yes
  g.people[g.queue.shift()].dead = !t.ok
  g.tests.push(t)
  r.note(
    t.name + (t.ok ? ' справляется с угрозой' : ' не переживает испытание'),
  )
  g.trial = null
  nextTest(r)
}
function finish(r) {
  let g = r.g,
    survivors = g.people.filter((c) => (r.settings.story ? !c.dead : !c.out))
  let help = useful(survivors.flatMap(resources), g.disaster)
  const win = !r.settings.story || help.length > 0
  g.final = {
    survivors: survivors.map((c) => c.name),
    winners: win ? survivors.map((c) => c.name) : [],
    help,
    seconds: Math.round((Date.now() - g.started) / 1000),
  }
  phase(r, 'end')
  r.note('Победители · ' + (g.final.winners.join(', ') || 'нет'))
}
function advance(r) {
  let g = r.g
  switch (g.phase) {
    case 'jobs':
      return startTests(r)
    case 'intro':
      return round(r)
    case 'explore':
      return explore(
        r,
        keys.slice(0, 5).find((i) => !g.opened.includes(i)),
      )
    case 'turn': {
      let c = g.people[g.queue.shift()]
      if (!g.shown) reveal(r, c, allowed(g, c)[0])
      if (g.queue.length) return phase(r, 'turn', r.settings.speech)
      return g.left ? discuss(r) : round(r)
    }
    case 'talk':
    case 'defense':
      return beginVote(r)
    case 'vote':
      return count(r)
    case 'result':
      if (g.lastLoser != null) g.people[g.lastLoser].open = keys.slice()
      return g.left ? discuss(r) : round(r)
    case 'trial':
    case 'jury':
      return resolve(r)
    default:
      check(false)
  }
}
function allowed(g, c) {
  if (g.round === 1) return [0]
  let free = keys.filter((i) => !c.open.includes(i))
  return free.includes(g.force) ? [g.force] : free
}
function bundle(c, k) {
  return [
    ...(c.open.includes(k) && !c.cards[k].empty ? [c.cards[k]] : []),
    ...c.extra.filter((v) => v.k === k).map((v) => v.card),
  ]
}
function put(c, k, a) {
  c.extra = c.extra.filter((v) => v.k !== k)
  a = [...a]
  if (c.open.includes(k))
    c.cards[k] = a.shift() || { empty: true, name: 'Карта сброшена', tags: [] }
  for (let card of a) c.extra.push({ k, card })
}
function accessible(g, c, room) {
  return (room.owner == null ? false : g.people[room.owner].out) === c.out
}
function legal(g, p) {
  return g.candidates.filter(
    (i) => !g.friends[p.id]?.includes(i) && g.previous?.[p.id] !== i,
  )
}
function special(r, p, m) {
  let g = r.g,
    c = Number.isInteger(m.from) && g.people[m.from],
    t = Number.isInteger(m.id) && g.people[m.id]
  check(c?.uid === p.id && !c.used)
  const original = c.cards[6],
    x = original.op === 'repeat' ? g.lastEffect : original
  check(x, 'Ещё нет сыгранной карты')
  const { op, k } = x
  const post = ['result', 'defense'].includes(g.phase)
  const normal = ['explore', 'turn', 'talk'].includes(g.phase)
  if (['mark', 'revenge', 'revote'].includes(op))
    check(post, 'Сыграйте сразу после голосования')
  else if (['double', 'smear', 'mute'].includes(op))
    check(
      ['talk', 'vote', 'defense'].includes(g.phase),
      'Сыграйте перед голосованием или во время него',
    )
  else check(normal, 'Дождитесь исследования, хода или обсуждения')
  let label = ''
  function target(other = false) {
    check(t && (!other || t !== c), 'Выберите игрока')
    label = ' → ' + t.name
  }
  const opened = (i) => {
    check(g.opened.includes(i), 'Выберите открытый отсек')
    return g.rooms[i]
  }
  switch (op) {
    case 'cure':
    case 'pills':
      target()
      check(bundle(t, 2).length, 'Нужно открытое здоровье')
      put(t, 2, [])
      if (op === 'pills') {
        let card = draw(g.pools[5])
        t.extra.push({ k: 5, card })
        label += ' · ' + card.name
      }
      break
    case 'silence':
      g.silent = true
      break
    case 'expand': {
      let old = opened(m.id)
      check(old.owner == null, 'Отсек уже присвоен')
      g.rooms[m.id] = draw(g.pools[9])
      g.opened.push(g.rooms.length)
      g.rooms.push(draw(g.pools[9]))
      label = ' · ' + g.rooms[m.id].name + ' и ' + g.rooms.at(-1).name
      break
    }
    case 'swap': {
      target(true)
      let a = bundle(c, k),
        b = bundle(t, k)
      check(a.length && b.length, 'Оба должны открыть эти карты')
      put(c, k, b)
      put(t, k, a)
      break
    }
    case 'shuffle': {
      let group = live(g).filter((v) => bundle(v, k).length)
      check(group.length > 1, 'Нужны открытые карты хотя бы двух игроков')
      let pool = group.flatMap((v) => bundle(v, k))
      for (let v of group)
        put(
          v,
          k,
          bundle(v, k).map(() => draw(pool)),
        )
      break
    }
    case 'double':
      g.boost.push(p.id)
      break
    case 'smear':
      target()
      check(!t.out)
      g.smear.push(t.id)
      g.mute.push(p.id)
      break
    case 'mute':
      target()
      g.mute.push(t.uid)
      break
    case 'revote': {
      check(!g.redone, 'Переголосование уже назначено')
      if (g.phase === 'result') {
        g.people[g.lastLoser].out = false
        g.people[g.lastLoser].open = g.beforeExile
        g.left++
      }
      g.previous = { ...g.lastBallots }
      g.retry = false
      g.redone = true
      g.results.at(-1).title += ' · отменено'
      beginVote(r)
      break
    }
    case 'job':
      target()
      check(t.open.includes(0), 'Профессия ещё закрыта')
      t.cards[0] = draw(g.pools[0])
      label += ' · ' + t.cards[0].name
      break
    case 'friend':
      target(true)
      check(!c.out)
      ;(g.friends[t.uid] ??= []).push(c.id)
      break
    case 'second': {
      let card = draw(g.pools[0])
      c.extra.push({ k: 0, card })
      label = ' · ' + card.name
      break
    }
    case 'claim': {
      let room = opened(m.id)
      check(room.owner == null)
      g.rooms[m.id] = { ...room, owner: c.id }
      label = ' · ' + room.name
      break
    }
    case 'mark':
    case 'revenge': {
      let against = g.people.filter((v) => g.lastBallots[v.uid] === c.id)
      check(against.length, 'Против вас не голосовали')
      if (op === 'mark') {
        check(
          g.phase === 'defense' ||
            g.left ||
            g.plan.slice(g.round).some(Boolean),
          'Голосований больше нет',
        )
        g.marks.push(...against.map((v) => v.id))
      } else {
        let sources = against.filter((v) => v !== c && bundle(v, 4).length)
        check(sources.length, 'У голосовавших нет открытого багажа')
        for (let v of sources) {
          put(c, 4, [...bundle(c, 4), ...bundle(v, 4)])
          put(v, 4, [])
        }
      }
      break
    }
    case 'age': {
      target(true)
      check(
        t.open.includes(1) && t.cards[1].age,
        'Выберите персонажа с открытым возрастом',
      )
      let age = t.cards[1].age
      c.cards[1] = {
        ...c.cards[1],
        age,
        name:
          c.cards[1].name.split(' ')[0] +
          ' ' +
          t.cards[1].name.split(' ').slice(1).join(' '),
      }
      break
    }
    case 'take': {
      target(true)
      let a = bundle(t, 4)
      check(Number.isInteger(m.item) && a[m.item], 'Выберите открытый багаж')
      put(c, 4, [...bundle(c, 4), ...a.splice(m.item, 1)])
      put(t, 4, a)
      break
    }
    case 'force':
      check(
        g.round > 1 &&
          ['turn', 'explore'].includes(g.phase) &&
          keys.includes(m.id) &&
          m.id > 0 &&
          g.queue.some(
            (i, j) => (j || !g.shown) && !g.people[i].open.includes(m.id),
          ),
        'Выберите закрытую категорию до конца круга со второго раунда',
      )
      g.force = m.id
      label =
        ' · ' +
        ['Профессия', 'Биология', 'Здоровье', 'Хобби', 'Багаж', 'Факт'][m.id]
      break
    case 'details': {
      target(true)
      check([0, 1].includes(m.item))
      let a = g.offers[c.uid]
      check(a)
      c.extra.push({ k: 5, card: a[m.item] })
      t.extra.push({ k: 5, card: a[1 - m.item] })
      label +=
        ' · ' + a[1 - m.item].name + ' / ' + c.name + ' · ' + a[m.item].name
      break
    }
    default:
      check(false)
  }
  c.used = true
  g.lastEffect = x
  r.note(
    c.name +
      ' · ' +
      (original.op === 'repeat' ? original.name + ' → ' : '') +
      x.name +
      label,
  )
}

function play(r, p, m) {
  let g = r.g,
    host = r.host === p.id,
    a = m.a
  if (a === 'start') {
    check(host && (!g || g.phase === 'end'))
    start(r)
    r.undo = null
    return
  }
  if (a === 'lobby' || a === 'abort') {
    check(host && g && (a === 'abort' || g.phase === 'end'))
    r.g = null
    r.undo = null
    r.users = r.users.filter((x) => !x.removed)
    r.users.forEach((x) => (x.ready = false))
    r.note('Ведущий вернул комнату в лобби')
    return
  }
  check(g && g.phase !== 'end')
  if (a === 'pause') {
    check(host)
    if (g.paused) {
      g.paused = false
      if (g.end) g.end += Date.now() - g.frozen
    } else {
      g.paused = true
      g.frozen = Date.now()
    }
    r.note(
      g.paused ? 'Ведущий поставил игру на паузу' : 'Ведущий продолжил игру',
    )
    r.undo = null
    return
  }
  check(!g.paused, 'Игра на паузе')
  let own = g.people[g.queue[0]]?.uid === p.id
  let snapshot = ['open', 'show', 'special', 'endTurn', 'next'].includes(a)
    ? structuredClone(g)
    : null
  switch (a) {
    case 'open':
      check(own && g.phase === 'explore')
      explore(r, m.id)
      break
    case 'show':
      check(
        own &&
          g.phase === 'turn' &&
          !g.shown &&
          allowed(g, g.people[g.queue[0]]).includes(m.id),
      )
      reveal(r, g.people[g.queue[0]], m.id)
      g.shown = true
      break
    case 'endTurn':
      check(own && g.phase === 'turn' && g.shown)
      advance(r)
      break
    case 'special': {
      special(r, p, m)
      r.undo = { g: snapshot }
      return
    }
    case 'profession': {
      let c = g.people.find((x) => x.uid === p.id)
      check(g.phase === 'jobs' && !c.chosen && Number.isInteger(m.id))
      let jobs = bundle(c, 0)
      check(jobs[m.id])
      let chosen = jobs.splice(m.id, 1)[0]
      put(c, 0, [chosen, ...jobs])
      c.chosen = true
      r.note(c.name + ' выбирает профессию · ' + chosen.name)
      if (g.people.every((x) => x.chosen || bundle(x, 0).length < 2))
        startTests(r)
      break
    }
    case 'journal':
      check(g.phase === 'trial' && g.trial.journal && (own || host))
      resolve(r, true)
      break
    case 'vote':
    case 'judge':
      check(
        a === 'vote'
          ? g.phase === 'vote' &&
              (legal(g, p).includes(m.id) ||
                (!legal(g, p).length && m.id === null))
          : g.phase === 'jury' && typeof m.id === 'boolean',
      )
      check(!(p.id in g.ballots), 'Вы уже проголосовали')
      g.ballots[p.id] = m.id
      if (r.users.every((u) => u.removed || u.id in g.ballots)) advance(r)
      break
    case 'challenge':
      check(g.phase === 'trial' && !g.trial.threat.safe)
      phase(r, 'jury', 30)
      r.note(p.name + ' просит голосование по угрозе')
      break
    default:
      check(host)
      switch (a) {
        case 'undo':
          check(r.undo)
          r.g = r.undo.g
          r.g.step = randomInt(1e9)
          if (r.g.end) r.g.end = Math.max(Date.now() + 10000, r.g.end)
          r.note('Ведущий отменил последнее действие')
          break
        case 'next':
          advance(r)
          r.note('Ведущий завершил этап')
          if (
            ['vote', 'trial', 'jury', 'defense'].includes(snapshot.phase) ||
            g.phase === 'end' ||
            g.phase === 'trial'
          )
            snapshot = null
          break
        case 'restart':
          check(g.phase === 'vote')
          beginVote(r)
          r.note('Ведущий перезапустил голосование')
          break
        case 'extend':
          if (g.end) g.end = Math.min(g.end + 30000, Date.now() + 3600000)
          else g.stop = Math.min(3600000, g.stop + 30000)
          r.note('Ведущий добавил 30 секунд')
          break
        case 'clock':
          if (g.end) {
            g.stop = Math.max(1000, g.end - Date.now())
            g.end = 0
          } else {
            g.end = Date.now() + g.stop
            g.stop = 0
          }
          r.note('Ведущий ' + (g.end ? 'включил' : 'остановил') + ' таймер')
          break
        default:
          check(false)
      }
  }
  r.undo = snapshot ? { g: snapshot } : null
}
function view(r, p) {
  let g = r.g
  if (!g)
    return { game: null, people: [], rooms: [], result: null, summary: null }
  let {
    phase,
    round,
    end,
    step,
    paused,
    frozen,
    stop,
    seats,
    plan,
    disaster,
    shown,
    left,
    trial,
    candidates,
  } = g
  return {
    game: {
      phase,
      round,
      end,
      step,
      paused,
      frozen,
      stop,
      seats,
      plan,
      disaster,
      shown,
      left,
      trial,
      candidates: g.phase === 'vote' ? legal(g, p) : candidates,
      recent: g.opened.at(-1),
      active: g.queue[0],
      count: Object.keys(g.ballots).length,
      voted: p.id in g.ballots,
      boost: g.boost,
      force: g.force,
      silent: g.silent,
      lastEffect: g.lastEffect,
      offer: g.people.some(
        (c) =>
          c.uid === p.id &&
          !c.used &&
          (c.cards[6].op === 'details' ||
            (c.cards[6].op === 'repeat' && g.lastEffect?.op === 'details')),
      )
        ? g.offers[p.id]
        : null,
      mute: g.mute,
      smear: g.smear,
      marks: g.marks,
    },
    people: g.people.map(({ cards, used, open, ...rest }) => ({
      ...rest,
      open,
      used,
      cards: cards.map((v, i) =>
        rest.uid === p.id || open.includes(i) || (i === 6 && used) ? v : null,
      ),
    })),
    rooms: g.rooms.map((v, i) => (g.opened.includes(i) ? v : null)),
    result: g.results.at(-1) || null,
    summary: g.final
      ? { ...g.final, tests: g.tests, total: g.results.length }
      : null,
  }
}
module.exports = { schedule, advance, play, view, decks }
