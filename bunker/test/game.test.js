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
    decks.map((a) => new Set(a.map((x) => x.name)).size),
    [50, 32, 32, 32, 32, 50, 32, 20, 21, 30],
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
        } else if (g.phase === 'trial' && !g.tests.length) {
          play(r, r.users[1], { a: 'challenge' })
          for (let u of r.users) play(r, u, { a: 'judge', id: true })
        } else advance(r)
      }
      assert(limit)
      assert.equal(g.round, 5)
      assert.equal(g.opened.length, 5)
      assert.equal(g.tests.length, story ? N : 0)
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
  test(card.name, () => {
    let r = setup(6),
      g = r.g
    while (g.round < 2 || g.phase !== 'turn') advance(r)
    g.people[0].cards[6] = card
    if (card.op === 'cancel') {
      g.people[1].cards[6] = decks[6][24]
      play(r, r.users[1], { a: 'special', from: 1 })
    }
    play(r, r.users[0], { a: 'special', from: 0, id: 1 })
    assert(r.g.people[0].used)
    assert.throws(() => play(r, r.users[0], { a: 'special', from: 0, id: 1 }))
    while (r.g.phase !== 'end') advance(r)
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
        if (g.phase === 'trial') {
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
