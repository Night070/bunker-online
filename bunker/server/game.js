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
  for (let j = 0; j < (users.length < 4 ? 2 : 1); j++)
    for (let u of users)
      people.push({
        id: people.length,
        uid: u.id,
        name: u.name + (users.length < 4 ? ' · ' + (j + 1) : ''),
        av: (u.av + 8 * j) % 16,
        cards: pools.slice(0, 7).map(draw),
        open: [],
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
    shield: [],
    queue: [],
    candidates: [],
  }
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
  g.retry = false
  g.candidates = []
  phase(r, 'talk', r.settings.talk)
}
function beginVote(r) {
  let g = r.g
  if (!g.retry)
    g.candidates = live(g)
      .map((c) => c.id)
      .filter((i) => !g.shield.includes(i))
  phase(r, 'vote', r.settings.vote)
}
function count(r) {
  let g = r.g,
    scores = g.candidates.map((i) => ({ i, n: 0 })),
    votes = []
  for (let u of r.users) {
    let id = g.ballots[u.id]
    if (id == null) continue
    let weight = g.boost.includes(u.id) ? 2 : 1
    scores.find((x) => x.i === id).n += weight
    votes.push(u.name + ' → ' + g.people[id].name + (weight > 1 ? ' ×2' : ''))
  }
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
    loser.out = true
    loser.open = keys.slice()
    g.left--
    g.shield = []
    g.boost = []
    g.candidates = []
    phase(r, 'result', 18)
  }
}
function finale(r) {
  let g = r.g
  g.people.forEach((c) => (c.open = keys.slice()))
  if (!r.settings.story) return finish(r)
  g.queue = [...live(g), ...g.people.filter((c) => c.out)].map((c) => c.id)
  nextTest(r)
}
function useful(resources, challenge) {
  return resources
    .filter((x) => x.tags.some((t) => challenge.tags.includes(t)))
    .map((x) => x.name)
}
function nextTest(r) {
  let g = r.g,
    c = g.people[g.queue[0]]
  if (!c) return finish(r)
  let threat = draw(g.pools[8]),
    resources = g.people
      .filter((x) => x.out === c.out)
      .flatMap((x) => (x.dead ? [x.cards[4]] : x.cards.slice(0, 6)))
  if (!c.out) resources.push(...g.rooms)
  g.trial = {
    name: c.name,
    out: c.out,
    threat,
    help: useful(resources, threat),
  }
  phase(r, 'trial', 25)
  r.note(c.name + ' · ' + threat.name)
}
function resolve(r) {
  let g = r.g,
    t = g.trial
  let yes = Object.values(g.ballots).filter(Boolean).length
  t.ok =
    g.phase === 'trial'
      ? !!t.help.length
      : yes >= Math.ceil(r.users.filter((p) => !p.removed).length / 2)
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
  let pair = new Set(survivors.map((c) => c.cards[1].sex)).size === 2
  let help = useful(
    survivors.flatMap((c) => c.cards.slice(0, 6)),
    g.disaster,
  )
  let win = (g.people.length < 8 || pair) && (!r.settings.story || help.length)
  g.final = {
    survivors: survivors.map((c) => c.name),
    winners: win ? survivors.map((c) => c.name) : [],
    pair,
    help,
    seconds: Math.round((Date.now() - g.started) / 1000),
  }
  phase(r, 'end')
  r.note('Победители · ' + (g.final.winners.join(', ') || 'нет'))
}
function advance(r) {
  let g = r.g
  switch (g.phase) {
    case 'intro':
      return round(r)
    case 'explore':
      return explore(
        r,
        keys.slice(0, 5).find((i) => !g.opened.includes(i)),
      )
    case 'turn': {
      let c = g.people[g.queue.shift()]
      if (!g.shown)
        reveal(
          r,
          c,
          keys.find((i) => !c.open.includes(i)),
        )
      if (g.queue.length) return phase(r, 'turn', r.settings.speech)
      return g.left ? discuss(r) : round(r)
    }
    case 'talk':
    case 'defense':
      return beginVote(r)
    case 'vote':
      return count(r)
    case 'result':
      return g.left ? discuss(r) : round(r)
    case 'trial':
    case 'jury':
      return resolve(r)
    default:
      check(false)
  }
}
function special(r, p, m) {
  let g = r.g,
    c = Number.isInteger(m.from) && g.people[m.from],
    t = Number.isInteger(m.id) && g.people[m.id]
  check(
    ['explore', 'turn', 'talk'].includes(g.phase) && c?.uid === p.id && !c.used,
  )
  let { op, k, name } = c.cards[6],
    label = ''
  let other = () => {
    check(t && c !== t, 'Выберите другого персонажа')
    label = ' → ' + t.name
  }
  function eligible(x) {
    return keys.filter((i) => i > 0 && !x.open.includes(i))
  }
  function extra(x, i) {
    let a = eligible(x)
    check(
      g.round > 1 &&
        !x.out &&
        a.length >
          5 -
            g.round +
            Number(g.queue.includes(x.id) && !(g.queue[0] === x.id && g.shown)),
      'Нельзя лишать игрока будущего хода',
    )
    check(i === undefined || a.includes(i), 'Карта уже открыта или недоступна')
    return i ?? pick(a)
  }
  switch (op) {
    case 'self':
    case 'replace': {
      let x = op === 'self' ? c : t
      check(x && g.pools[k].length, 'Колода пуста')
      label = ' → ' + x.name
      let old = x.cards[k]
      x.cards[k] = draw(g.pools[k])
      g.pools[k].push(old)
      if (x.open.includes(k)) label += ' · ' + x.cards[k].name
      break
    }
    case 'swap':
      other()
      check(
        c.open.includes(k) === t.open.includes(k),
        'Обе карты должны быть открыты или обе закрыты',
      )
      ;[c.cards[k], t.cards[k]] = [t.cards[k], c.cards[k]]
      break
    case 'show':
    case 'random':
    case 'both': {
      other()
      let i = extra(t, op === 'show' && k ? k : undefined)
      if (op === 'show' && !k && g.end) g.end += 15000
      let j = op === 'both' ? extra(c) : null
      reveal(r, t, i)
      if (j != null) reveal(r, c, j)
      break
    }
    case 'double':
    case 'ally': {
      if (op === 'ally') {
        other()
        check(t.uid !== c.uid)
      }
      let uid = op === 'ally' ? t.uid : c.uid
      check(!g.boost.includes(uid))
      g.boost.push(uid)
      break
    }
    case 'shield':
      check(
        t &&
          !t.out &&
          !g.shield.includes(t.id) &&
          live(g).length - g.shield.length > 2,
        'Должны остаться хотя бы два кандидата',
      )
      g.shield.push(t.id)
      label = ' → ' + t.name
      break
    case 'time':
      check(g.end)
      g.end += 30000
      break
    case 'room':
      check(g.opened.includes(m.id))
      g.rooms[m.id] = draw(g.pools[9])
      label = ' · ' + g.rooms[m.id].name
      break
    case 'cancel':
      check(r.undo?.special, 'Сразу после другого особого условия')
      r.g = r.undo.g
      r.g.people[c.id].used = true
      break
    default:
      check(false)
  }
  c.used = true
  r.note(c.name + ' · ' + name + label)
  return op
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
        own && g.phase === 'turn' && !g.shown && (g.round > 1 || m.id === 0),
      )
      reveal(r, g.people[g.queue[0]], m.id)
      g.shown = true
      break
    case 'endTurn':
      check(own && g.phase === 'turn' && g.shown)
      advance(r)
      break
    case 'special': {
      let op = special(r, p, m)
      r.undo = op === 'cancel' ? null : { special: true, g: snapshot }
      return
    }
    case 'vote':
    case 'judge':
      check(
        a === 'vote'
          ? g.phase === 'vote' && g.candidates.includes(m.id)
          : g.phase === 'jury' && typeof m.id === 'boolean',
      )
      check(!(p.id in g.ballots), 'Вы уже проголосовали')
      g.ballots[p.id] = m.id
      if (r.users.every((u) => u.removed || u.id in g.ballots)) advance(r)
      break
    case 'challenge':
      check(g.phase === 'trial')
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
      candidates,
      active: g.queue[0],
      count: Object.keys(g.ballots).length,
      voted: p.id in g.ballots,
      boost: g.boost,
      shield: g.shield,
      canCancel: !!r.undo?.special,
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
