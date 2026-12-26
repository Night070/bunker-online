const express = require('express'),
  { WebSocketServer } = require('ws'),
  { randomBytes, randomInt } = require('node:crypto'),
  path = require('node:path')
const { play, view, advance } = require('./server/game')
const app = express(),
  root = path.join(__dirname, 'public')
app.disable('x-powered-by')
app.use((req, res, next) => {
  res.set(
    'Content-Security-Policy',
    "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
  )
  next()
})
app.get('/health', (_, res) => res.send('ok'))
app.get(['/', '/room/:code'], (_, res) =>
  res.sendFile(path.join(root, 'index.html')),
)
app.use(
  express.static(root, {
    maxAge: '5m',
    setHeaders(res, f) {
      if (/webp|woff2/.test(f))
        res.set('Cache-Control', 'public,max-age=604800')
    },
  }),
)
const http = require('node:http').createServer(app)
const rooms = new Map(),
  limit = Number(process.env.MAX_ROOMS) || 40
const wss = new WebSocketServer({
  server: http,
  maxPayload: 4096,
  path: '/ws',
  verifyClient: ({ origin, req }) => {
    try {
      return !origin || new URL(origin).host === req.headers.host
    } catch {
      return false
    }
  },
})
function check(x, msg = 'Действие недоступно') {
  if (!x) throw Error(msg)
}
function send(ws, o) {
  if (ws?.readyState === 1) {
    if (ws.bufferedAmount > 300000) return ws.terminate()
    ws.send(JSON.stringify(o))
  }
}
function append(a, v, n) {
  a.push(v)
  if (a.length > n) a.shift()
}
function create() {
  check(
    rooms.size < limit && process.memoryUsage().rss < 385 * 1024 ** 2,
    'Сервер занят, попробуйте позже',
  )
  let code
  do {
    code = Array.from(
      { length: 5 },
      () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[randomInt(32)],
    ).join('')
  } while (rooms.has(code))
  const r = {
    code,
    users: [],
    host: null,
    locked: false,
    g: null,
    settings: { story: false, speech: 30, talk: 60, vote: 60 },
    chat: [],
    log: [],
    seq: 0,
    stamp: Date.now(),
    rev: 0,
    note(text, system = true) {
      let line = { id: ++this.seq, time: Date.now(), text }
      append(this.log, line, 240)
      if (system) append(this.chat, line, 100)
    },
  }
  rooms.set(code, r)
  return r
}
function sync(r) {
  clearTimeout(r.timer)
  if (r.g?.end && !r.g.paused) {
    r.timer = setTimeout(
      () => {
        advance(r)
        r.rev++
        r.undo = null
        sync(r)
      },
      Math.max(1, r.g.end - Date.now()),
    ).unref()
  }
  if (
    !r.users.some((p) => p.id === r.host && p.ws) &&
    r.users.some((p) => p.ws)
  ) {
    if (!r.transfer)
      r.transfer = setTimeout(() => {
        r.transfer = null
        let p = r.users.find((x) => x.ws)
        if (p && !r.users.find((x) => x.id === r.host)?.ws) {
          r.host = p.id
          r.note('Ведущий теперь ' + p.name)
          sync(r)
        }
      }, 45000).unref()
  } else {
    clearTimeout(r.transfer)
    r.transfer = null
  }
  let users = r.users
    .filter((u) => !u.removed || r.g?.people.some((c) => c.uid === u.id))
    .map(({ id, name, av, ready, ws, removed }) => ({
      id,
      name,
      av,
      ready,
      online: !!ws,
      removed: !!removed,
    }))
  for (const p of r.users)
    if (p.ws) {
      let ws = p.ws,
        patch = {},
        state = {
          code: r.code,
          me: p.id,
          users,
          host: r.host,
          locked: r.locked,
          settings: r.settings,
          rev: r.rev,
          undo: !!r.undo,
          ...view(r, p),
        }
      // Сравниваем только уже отфильтрованные для этого игрока данные.
      const current = state.people.map((c) => JSON.stringify(c))
      if (ws.people && ws.people.length === current.length) {
        const changes = state.people.filter(
          (_, i) => ws.people[i] !== current[i],
        )
        if (changes.length) patch.characters = changes
        delete state.people
      }
      ws.people = current
      for (let k of Object.keys(state)) {
        if (k === 'people') {
          patch.people = state.people
          continue
        }
        let v = JSON.stringify(state[k])
        if (ws.cache[k] !== v) {
          ws.cache[k] = v
          patch[k] = state[k]
        }
      }
      for (let key of ['chat', 'log']) {
        let items = r[key].filter((x) => x.id > ws.seq)
        if (items.length) patch[key] = items
      }
      ws.seq = r.seq
      if (Object.keys(patch).length) send(ws, { patch, now: Date.now() })
    }
}
function clean(x, n) {
  check(typeof x === 'string')
  let s = x
    .replace(/[\x00-\x09\x0b-\x1f\u202a-\u202e\u2066-\u2069]/g, '')
    .trim()
  check(s && s.length <= n, 'Проверьте длину текста')
  return s
}
function drop(r, p, reason) {
  let old = p.ws
  p.ws = null
  p.token = null
  p.removed = true
  r.note(p.name + ' ' + reason)
  if (!r.g) r.users = r.users.filter((x) => x !== p)
  if (r.host === p.id) {
    let next = r.users.find((x) => x.ws)
    r.host = next?.id
    if (next) r.note('Ведущий теперь ' + next.name)
  }
  send(old, { bye: reason })
  old?.close()
}
wss.on('connection', (ws) => {
  if (wss.clients.size > 500) return ws.close()
  ws.alive = true
  ws.on('pong', () => (ws.alive = true))
  ws.on('error', () => ws.terminate())
  ws.cache = {}
  ws.seq = 0
  let r,
    p,
    credit = 20,
    last = Date.now(),
    idle = setTimeout(() => ws.terminate(), 30000)
  ws.on('message', (raw) => {
    try {
      let now = Date.now()
      credit = Math.min(20, credit + (now - last) / 150)
      last = now
      if (--credit < 0) return send(ws, { error: 'Слишком часто' })
      const m = JSON.parse(raw),
        a = m.a
      if (!p) {
        check(['create', 'join', 'resume'].includes(a))
        let name = a === 'resume' ? '' : clean(m.name, 18).replace(/\s+/g, ' ')
        r = a === 'create' ? create() : rooms.get(m.code)
        check(r, 'Комната не найдена')
        if (a === 'resume') {
          const u = r.users.find((x) => x.token && x.token === m.token)
          check(u, 'Сессия истекла')
          send(u.ws, { bye: 'Игра открыта в другой вкладке' })
          u.ws?.close()
          p = u
        } else {
          check(!r.g, 'Партия уже началась')
          check(!r.locked, 'Ведущий закрыл вход в комнату')
          check(r.users.length < 16, 'Комната заполнена')
          check(
            !r.users.some((x) => x.name.toLowerCase() === name.toLowerCase()),
            'Имя занято',
          )
          p = {
            id: randomBytes(6).toString('hex'),
            token: randomBytes(32).toString('hex'),
            name,
            av: Number.isInteger(m.av) && m.av >= 0 && m.av < 16 ? m.av : 0,
            ready: false,
          }
          r.users.push(p)
          r.host ??= p.id
        }
        clearTimeout(idle)
        p.ws = ws
        r.note(p.name + ' на связи')
        send(ws, { token: p.token, code: r.code })
      } else {
        check(p.ws === ws)
        if (r.g?.end && !r.g.paused && r.g.end <= now) {
          advance(r)
          r.undo = null
          r.rev++
          sync(r)
        }
        let host = p.id === r.host,
          target = r.users.find((x) => x.id === m.id && !x.removed)
        if (a === 'chat') {
          check(!p.last || now - p.last >= 550, 'Подождите немного')
          let text = clean(m.text, 500),
            q = r.chat.find((x) => x.id === m.reply && x.name)
          p.last = now
          append(
            r.chat,
            {
              id: ++r.seq,
              time: now,
              text,
              name: p.name,
              av: p.av,
              uid: p.id,
              quote: q && {
                name: q.name,
                text: q.text.slice(0, 120),
                id: q.id,
              },
            },
            100,
          )
          r.stamp = now
          const payload = JSON.stringify({
            patch: { chat: [r.chat.at(-1)] },
            now,
          })
          for (let u of r.users)
            if (u.ws?.readyState === 1) {
              if (u.ws.bufferedAmount > 300000) u.ws.terminate()
              else {
                u.ws.send(payload)
                u.ws.seq = r.seq
              }
            }
          return
        } else if (a === 'leave') drop(r, p, 'вышел из комнаты')
        else if (a === 'kick' || a === 'transfer') {
          check(host && target && target !== p)
          if (a === 'kick') drop(r, target, 'исключён ведущим')
          else {
            check(target.ws)
            r.host = target.id
            r.note('Роль ведущего передана игроку ' + target.name)
          }
        } else if (a === 'lock') {
          check(host && !r.g)
          r.locked = !r.locked
          r.note(r.locked ? 'Ведущий закрыл вход' : 'Ведущий открыл вход')
        } else if (a === 'ready' && !r.g) p.ready = !p.ready
        else if (a === 'settings' && !r.g && host) {
          let { story, speech, talk, vote } = m
          check(
            [speech, talk, vote].every(
              (n) => Number.isInteger(n) && n >= 10 && n <= 300,
            ),
          )
          r.settings = { story: !!story, speech, talk, vote }
          r.users.forEach((x) => (x.ready = false))
          r.note('Ведущий изменил настройки')
        } else {
          if (!['vote', 'judge'].includes(a))
            check(m.rev === r.rev, 'Этап изменился, повторите действие')
          else check(m.step === r.g?.step, 'Голосование завершено')
          play(r, p, m)
          r.rev++
        }
      }
      r.stamp = now
      sync(r)
    } catch (e) {
      send(ws, {
        error: e.constructor === Error ? e.message : 'Проверьте команду',
        login: !p,
      })
    }
  })
  ws.on('close', () => {
    clearTimeout(idle)
    if (p && p.ws === ws) {
      p.ws = null
      if (!r.g) p.ready = false
      r.stamp = Date.now()
      r.note(p.name + ' не в сети')
      sync(r)
    }
    r = p = null
  })
})
const heartbeat = setInterval(() => {
  for (let ws of wss.clients) {
    if (!ws.alive) ws.terminate()
    else {
      ws.alive = false
      ws.ping()
    }
  }
  for (let [k, r] of rooms)
    if (
      Date.now() - r.stamp > (r.users.some((x) => x.ws) ? 10800000 : 900000) ||
      !r.users.some((x) => !x.removed)
    ) {
      clearTimeout(r.timer)
      clearTimeout(r.transfer)
      rooms.delete(k)
      for (let p of r.users) {
        send(p.ws, { bye: 'Комната закрыта' })
        p.ws?.close()
        p.ws = null
      }
    }
}, 25000).unref()
if (require.main === module)
  http.listen(process.env.PORT || 3000, '0.0.0.0', () =>
    console.log('Бункер • порт ' + http.address().port),
  )
module.exports = http
