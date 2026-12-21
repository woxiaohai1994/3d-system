import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { networkInterfaces, tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { WebSocket } from 'ws'
import { startLibrary } from './roam-library.mjs'

const address = Object.values(networkInterfaces())
  .flat()
  .find(
    (n) =>
      n?.family === 'IPv4' &&
      !n.internal &&
      /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(n.address),
  )
const read = async (socket) => JSON.parse((await once(socket, 'message'))[0].toString())
async function request(socket, data) {
  const reply = read(socket)
  socket.send(JSON.stringify(data))
  return reply
}

test(
  'Only approved phones can list, launch a saved project, reconnect and revoke access',
  { timeout: 12000, skip: !address || process.env.PASCAL_ROAM_DISCOVERY === '0' },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'roam-library-'))
    const server = createServer((req, res) => {
      if (req.url !== '/api/scenes?limit=500') return res.writeHead(404).end()
      res.end(
        JSON.stringify({
          scenes: [{ id: 'room1', name: 'Room', nodeCount: 20, ownerId: 'private' }],
        }),
      )
    })
    const connections = []
    let close
    t.after(async () => {
      connections.forEach((s) => s.terminate())
      close?.()
      server.close()
      server.closeAllConnections()
      await rm(dir, { recursive: true, force: true })
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const port = server.address().port
    const origin = 'http://127.0.0.1:' + port
    const desktop = 'ws://127.0.0.1:' + (port + 1)
    const lan = (process.env.PASCAL_PHONE_IP || address.address) + ':' + (port + 1)
    const connect = (url, origin) => {
      const socket = new WebSocket(url, { origin })
      connections.push(socket)
      return socket
    }
    const phone = async () => {
      const s = connect('ws://' + lan + '/library', 'http://' + lan)
      await once(s, 'open')
      return s
    }
    let renderer
    const options = {
      directory: dir,
      quiet: true,
      launch(url) {
        assert.equal(new URL(url).pathname, '/roam-host')
        renderer = connect(desktop + '/render/' + new URL(url).hash.slice(1), origin)
        renderer.once('message', (data) => {
          const { key, id, view } = JSON.parse(data.toString())
          assert.equal(id, 'room1')
          assert.equal(view, 'third')
          renderer.send(JSON.stringify({ key, url: 'http://' + lan + '/join/' + 'a'.repeat(32) }))
        })
      },
    }
    close = await startLibrary(port, options)
    const desk = connect(desktop + '/desk', origin)
    assert.deepEqual(await read(desk), { requests: [] })
    const pad = await phone()
    assert.equal((await request(pad, { list: true })).pair, true)
    assert.equal((await request(pad, { open: 'room1' })).pair, true)
    const pending = read(desk)
    const { code } = await request(pad, { ask: true })
    assert.deepEqual((await pending).requests, [code])
    const joined = read(pad)
    desk.send('accept:' + code)
    const { secret } = await joined
    assert.ok(secret)
    const list = await request(pad, { list: true, secret })
    assert.deepEqual(list.projects, [{ id: 'room1', name: 'Room', nodeCount: 20 }])
    assert.ok((await request(pad, { open: 'other' })).error)
    assert.ok((await request(pad, { open: 'room1' })).url)
    close()
    close = await startLibrary(port, options)
    const again = await phone()
    assert.deepEqual(await request(again, { list: true, secret }), list)
    assert.equal((await request(again, { forget: true })).pair, true)
    assert.equal((await request(again, { list: true, secret })).pair, true)
  },
)
