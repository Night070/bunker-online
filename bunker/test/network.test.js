const { test } = require('node:test')
const assert = require('node:assert/strict')
const http = require('../server')
const WS = require('ws')
const { once } = require('node:events')
test(
  'Две комнаты, 16 клиентов, приватность, чат, возврат, голосование и история выживания',
  { timeout: 45000 },
  async (t) => {
    http.listen(0, '127.0.0.1')
    await once(http, 'listening')
    const sockets = []
    t.after(() => {
      for (let x of sockets) x.terminate()
      http.close()
    })
    async function connect(a, extra = {}) {
      let ws = new WS('ws://127.0.0.1:' + http.address().port + '/ws')
      sockets.push(ws)
      let s = {
        ws,
        chat: [],
        send(a, id, more = {}) {
          ws.send(
            JSON.stringify({ a, id, rev: s.rev, step: s.game?.step, ...more }),
          )
        },
      }
      ws.on('message', (raw) => {
        let m = JSON.parse(raw)
        if (m.patch) {
          let { chat, ...rest } = m.patch
          if (rest.characters) for (let c of rest.characters) s.people[c.id] = c
          Object.assign(s, rest)
          if (chat) s.chat.push(...chat)
        } else Object.assign(s, m)
      })
      await once(ws, 'open')
      s.send(a, null, { name: 'Участник ' + sockets.length, av: 1, ...extra })
      await wait(() => s.me || s.error)
      return s
    }
    async function wait(fn) {
      for (let i = 0; i < 350; i++) {
        if (fn()) return
        await new Promise((r) => setTimeout(r, 10))
      }
      throw Error('Таймаут ' + fn)
    }
    let owner = await connect('create'),
      code = owner.code,
      other = await connect('create')
    owner.send('lock')
    await wait(() => owner.locked)
    assert.match((await connect('join', { code })).error, /закрыл/)
    owner.send('lock')
    await wait(() => !owner.locked)
    let clients = [owner]
    for (let i = 1; i < 16; i++) clients.push(await connect('join', { code }))
    assert((await connect('join', { code })).error)
    assert((await connect('resume', { code, token: 'incorrect' })).error)
    owner.send('settings', null, {
      story: true,
      speech: 30,
      talk: 60,
      vote: 60,
    })
    await wait(() => clients.every((c) => c.settings.story))
    for (let c of clients) c.send('ready')
    await wait(() => owner.users.every((x) => x.ready))
    owner.send('start')
    await wait(() => clients.every((c) => c.game))
    assert.equal(other.users.length, 1)
    assert(!other.game)
    for (let c of clients)
      for (let person of c.people)
        assert(person.cards.every((x) => !!x === (person.uid === c.me)))
    let old = clients[1]
    old.send('chat', null, { text: 'Добрый вечер' })
    await wait(() => owner.chat.some((x) => x.text === 'Добрый вечер'))
    old.ws.close()
    await once(old.ws, 'close')
    clients[1] = await connect('resume', { code, token: old.token })
    assert.deepEqual(clients[1].people, old.people)
    assert(clients[1].chat.some((x) => x.text === 'Добрый вечер'))
    assert.equal(clients[1].users.length, 16)
    let n = 0
    while (owner.game.phase !== 'end' && ++n < 180) {
      let step = owner.game.step
      if (owner.game.phase === 'vote') {
        await wait(() => clients.every((c) => c.game.step === step))
        let id = owner.game.candidates[0]
        clients[1].send('vote', id)
        await wait(() => owner.game.count === 1)
        assert(!owner.game.ballots)
        assert(!owner.game.voted)
        for (let c of clients) if (c !== clients[1]) c.send('vote', id)
      } else {
        await new Promise((r) => setTimeout(r, 155))
        owner.send('next')
      }
      await wait(() => owner.game.step !== step)
    }
    assert.equal(new Set(owner.summary.tests.map((x) => x.name)).size, 16)
    assert.equal(owner.summary.total, 8)
    assert.equal(
      owner.summary.survivors.length,
      owner.people.filter((c) => !c.dead).length,
    )
    t.diagnostic(
      'RSS процесса с клиентами ' +
        Math.round(process.memoryUsage().rss / 1048576) +
        ' МБ',
    )
  },
)
