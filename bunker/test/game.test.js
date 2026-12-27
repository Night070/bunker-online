const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { play, view, advance, schedule, decks } = require('../server/game')
function setup(n, story = false) {
  let users = Array.from({ length: n }, (_, i) => ({
    id: 'u' + i,
    name: 'Игрок ' + i,
    av: i,
    ready: true,
    ws: true,
  }))
  let r = {
    users,
    host: 'u0',
    settings: { speech: 30, vote: 60, talk: 60, story },
    note() {},
  }
  play(r, users[0], { a: 'start' })
  return r
}
test('Колоды и таблица', () => {
  assert.deepEqual(
    decks.map((a) => new Set(a.map((x) => x.id ?? x.name)).size),
    [49, 22, 32, 28, 29, 44, 29, 10, 20, 27],
  )
  assert.deepEqual(schedule(2), [0, 0, 0, 0, 1])
  assert.deepEqual(schedule(3), [0, 0, 0, 1, 1])
  for (let i = 4; i <= 16; i++)
    assert.equal(
      schedule(i).join(''),
      [
        '00011',
        '00111',
        '00111',
        '01111',
        '01111',
        '01112',
        '01112',
        '01122',
        '01122',
        '01222',
        '01222',
        '02222',
        '02222',
      ][i - 4],
    )
})
for (let n = 2; n <= 16; n++)
  for (let story of [false, true])
    test('Партия ' + n + ' / ' + story, () => {
      let r = setup(n, story),
        g = r.g,
        N = n
      assert.equal(g.people.length, N)
      assert(view(r, r.users[0]).people[1].cards.every((x) => x === null))
      assert.throws(() => play(r, r.users[1], { a: 'next' }))
      let limit = 300
      while (g.phase !== 'end' && --limit) {
        if (g.phase === 'vote') {
          let id = g.candidates[0]
          play(r, r.users[0], { a: 'vote', id })
          assert.throws(() => play(r, r.users[0], { a: 'vote', id }))
          assert(!('ballots' in view(r, r.users[1]).game))
          for (let u of r.users.slice(1)) play(r, u, { a: 'vote', id })
        } else if (
          g.phase === 'trial' &&
          !g.trial.threat.safe &&
          !g.tests.length
        ) {
          play(r, r.users[1], { a: 'challenge' })
          for (let u of r.users) play(r, u, { a: 'judge', id: true })
        } else advance(r)
      }
      assert(limit)
      assert.equal(g.round, 5)
      assert.equal(g.opened.length, 5)
      assert.equal(new Set(g.tests.map((x) => x.name)).size, story ? N : 0)
      assert.equal(g.people.filter((c) => !c.out).length, Math.floor(N / 2))
      assert(g.people.every((c) => c.open.length === 6))
    })
test('Ничья, защита, повторная ничья и жребий', () => {
  let r = setup(4),
    g = r.g
  while (g.phase !== 'vote') advance(r)
  for (let j = 0; j < 2; j++) {
    r.users.forEach((u, i) => play(r, u, { a: 'vote', id: i % 2 }))
    if (!j) {
      assert.equal(g.phase, 'defense')
      advance(r)
      assert.deepEqual(g.candidates, [0, 1])
    }
  }
  assert.equal(g.phase, 'result')
  assert(g.people.slice(0, 2).some((c) => c.out))
})
test('Пауза, защита хода, отмена', () => {
  let r = setup(4),
    p = r.users[0]
  advance(r)
  play(r, p, { a: 'pause' })
  assert.throws(() => play(r, p, { a: 'next' }))
  play(r, p, { a: 'pause' })
  let u = r.users[r.g.first]
  play(r, u, { a: 'open', id: 0 })
  assert.throws(() => play(r, u, { a: 'show', id: 1 }))
  play(r, u, { a: 'show', id: 0 })
  play(r, p, { a: 'undo' })
  assert(!r.g.shown)
})
for (let card of decks[6])
  test(card.id + ' · ' + card.name, () => {
    const r = setup(6),
      g = r.g,
      [c, t, b] = g.people,
      p = r.users[0]
    c.cards[6] = card
    g.offers[c.uid] = g.pools[5].splice(0, 2)
    g.round = 4
    g.phase = 'turn'
    g.queue = [2, 3, 4, 5]
    g.left = 1
    g.opened = [0, 1, 2, 3]
    c.open = [0, 1, 2, 3, 4, 5]
    t.open = c.open.slice()
    b.open = [0, 1, 2]
    t.cards[1] = decks[1][1]
    let previous = g.people.map((v) => v.cards[card.k]?.name).sort(),
      oldJob = t.cards[0]
    let before = t.cards[card.k],
      prior = c.cards[card.k],
      cmd = { a: 'special', id: 1, from: 0, item: 0 }
    if (['double', 'smear', 'mute'].includes(card.op)) g.phase = 'talk'
    if (['mark', 'revenge', 'revote'].includes(card.op)) {
      g.phase = 'vote'
      g.candidates = g.people.map((x) => x.id)
      for (const u of r.users) play(r, u, { a: 'vote', id: 0 })
      assert(c.out)
    }
    if (card.op === 'repeat') g.lastEffect = decks[6][1]
    if (card.op === 'force') cmd.id = 4
    assert.throws(() => play(r, r.users[1], cmd))
    play(r, p, cmd)
    assert(c.used)
    assert.throws(() => play(r, p, cmd))
    switch (card.op) {
      case 'swap':
        assert.equal(c.cards[card.k], before)
        assert.equal(t.cards[card.k], prior)
        break
      case 'shuffle':
        assert.deepEqual(
          g.people.map((v) => v.cards[card.k]?.name).sort(),
          previous,
        )
        break
      case 'cure':
      case 'pills':
        assert(t.cards[2].empty)
        assert.equal(t.extra.length, Number(card.op === 'pills'))
        break
      case 'silence':
      case 'repeat':
        assert(g.silent)
        break
      case 'expand':
        assert.equal(g.rooms.length, 6)
        assert.equal(g.opened.length, 5)
        break
      case 'friend':
        g.phase = 'vote'
        g.candidates = [0, 1]
        assert.throws(() => play(r, r.users[1], { a: 'vote', id: 0 }))
        break
      case 'second':
        assert.equal(c.extra[0].k, 0)
        break
      case 'claim':
        assert.equal(g.rooms[1].owner, 0)
        break
      case 'age':
        assert.equal(c.cards[1].age, 99)
        break
      case 'job':
        assert.notEqual(t.cards[0], oldJob)
        break
      case 'mark':
        assert.equal(g.marks.length, 6)
        break
      case 'details':
        assert.equal(t.extra.length, 1)
        assert.equal(c.extra.length, 1)
        break
      case 'take':
      case 'revenge':
        assert(t.cards[4].empty)
        assert(c.extra.length)
        break
      case 'revote':
        assert(!c.out)
        assert.equal(g.phase, 'vote')
        assert.throws(() => play(r, p, { a: 'vote', id: 0 }))
        break
      case 'force':
        assert.throws(() => play(r, r.users[2], { a: 'show', id: 3 }))
        advance(r)
        assert(b.open.includes(4))
        break
      case 'mute':
      case 'smear':
      case 'double': {
        advance(r)
        for (let u of r.users) play(r, u, { a: 'vote', id: 1 })
        assert(
          g.results
            .at(-1)
            .scores[1].endsWith(
              '· ' + { mute: 5, smear: 10, double: 7 }[card.op],
            ),
        )
        break
      }
      default:
        assert.fail(card.op)
    }
  })
test('Журнал, дополнительное испытание и вторая профессия', () => {
  const r = setup(4, true),
    g = r.g
  g.rooms = [5, 24, 0, 1, 2].map((i) => decks[9][i])
  g.phase = 'result'
  g.round = 5
  g.left = 0
  g.people[0].extra.push({ k: 0, card: decks[0][1] })
  advance(r)
  assert.equal(g.phase, 'jobs')
  play(r, r.users[0], { a: 'profession', id: 1 })
  assert.equal(g.people[0].cards[0].name, decks[0][1].name)
  assert.equal(g.queue.length, 5)
  play(r, r.users[0], { a: 'journal' })
  assert(g.tests[0].ok)
  assert(!g.trial.journal)
  assert.equal(g.queue[0], 0)
})

for (const n of [2, 3, 6])
  test('Личные карты и один персонаж на игрока: ' + n, () => {
    const r = setup(n),
      g = r.g
    for (const u of r.users) {
      const people = view(r, u).people,
        mine = people.filter((c) => c.uid === u.id)
      assert.equal(mine.length, 1)
      assert.equal(mine[0].name, u.name)
      assert.equal(mine[0].cards.filter(Boolean).length, 7)
      assert(
        people
          .filter((c) => c.uid !== u.id)
          .every((c) => c.cards.every((x) => x === null)),
      )
    }
    while (g.phase !== 'end') {
      if (g.phase !== 'turn') {
        advance(r)
        continue
      }
      const c = g.people[g.queue[0]],
        user = r.users.find((u) => u.id === c.uid),
        other = r.users.find((u) => u.id !== c.uid)
      let k = g.round === 1 ? 0 : 6 - g.round + 1
      assert.equal(c.open.length, g.round - 1)
      play(r, user, { a: 'show', id: k })
      assert.equal(
        view(r, other).people[c.id].cards.filter(Boolean).length,
        g.round,
      )
      assert.throws(() => play(r, user, { a: 'show', id: 1 }))
      play(r, user, { a: 'endTurn' })
    }
  })

for (let n of [7, 8, 16]) {
  for (let mode of ['base', 'help', 'noHelp']) {
    test('Единая цель спасения · ' + n + ' · ' + mode, () => {
      const r = setup(n, mode !== 'base')
      const g = r.g
      // Идентичные анкеты не должны влиять на исход.
      for (let c of g.people) {
        c.cards[1] = decks[1][0]
        if (mode === 'help') c.cards[0] = { ...c.cards[0], tags: ['поддержка'] }
      }
      g.disaster = { ...g.disaster, tags: ['поддержка'] }
      while (g.phase !== 'end') {
        if (g.phase === 'trial' && !g.trial.threat.safe) {
          play(r, r.users[0], { a: 'challenge' })
          for (let p of r.users) play(r, p, { a: 'judge', id: true })
        } else advance(r)
      }
      assert.equal(
        g.final.survivors.length,
        mode === 'base' ? Math.floor(n / 2) : n,
      )
      assert.deepEqual(
        g.final.winners,
        mode === 'noHelp' ? [] : g.final.survivors,
      )
      assert.deepEqual(Object.keys(g.final).sort(), [
        'help',
        'seconds',
        'survivors',
        'winners',
      ])
    })
  }
}
