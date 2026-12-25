/**
 * LAS PRUEBAS NO SALEN DE ESTA MÁQUINA. Se carga con `--import` antes que nada (`npm test`) y,
 * por NODE_OPTIONS, también en los procesos que ellas arrancan (el relay, el agente, la CLI):
 *   · solo se conecta a loopback y a sockets locales; lo demás falla y se anota en stderr;
 *   · nada por UDP fuera de loopback (el anuncio en la red local) ni por el D-Bus (Bluetooth);
 *   · la carpeta personal es una temporal: no se lee ni se escribe la del usuario, ni se habla con su Identidad.
 */
import net from 'node:net'
import dgram from 'node:dgram'
import dns from 'node:dns'
import { syncBuiltinESMExports } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const LOCAL = /^(localhost|127\.\d+\.\d+\.\d+|::1|::ffff:127\.\d+\.\d+\.\d+)$/
const said = new Set()
/** @param {string} what */
const blocked = (what) => {
  if (!said.has(what)) process.stderr.write(`[offline] blocked: ${what}\n`)
  said.add(what)
  return Object.assign(new Error(`offline test: ${what}`), { code: 'ENETUNREACH' })
}

const { lookup } = dns
/** @param {string} host @param {any} opts @param {any} [cb] */
const offlineLookup = (host, opts, cb = opts) => {
  // Una IP no se pregunta a nadie; si es de fuera, la para la conexión.
  if (!host || LOCAL.test(host) || net.isIP(host)) return cb === opts ? lookup(host, cb) : lookup(host, opts, cb)
  process.nextTick(cb, blocked(`dns ${host}`))
}
dns.lookup = /** @type {any} */ (offlineLookup)
const { lookup: lookupAsync } = dns.promises
dns.promises.lookup = /** @type {any} */ (async (/** @type {string} */ host, /** @type {any} */ opts) => {
  if (host && !LOCAL.test(host) && !net.isIP(host)) throw blocked(`dns ${host}`)
  return lookupAsync(host, opts)
})

const connect = net.Socket.prototype.connect
/** @param {any[]} args */
net.Socket.prototype.connect = function (...args) {
  // Las dos formas de llamarlo: (opciones | puerto, host) y la ya normalizada ([opciones, cb]).
  const a = Array.isArray(args[0]) ? args[0][0] : args[0]
  const o = a && typeof a === 'object' ? a : typeof a === 'string' && !/^\d+$/.test(a) ? { path: a } : { host: typeof args[1] === 'string' ? args[1] : undefined, port: a }
  const bad = o.path ? /dbus|\/run\/user\/.*\/bus$/.test(o.path) : !LOCAL.test(o.host || 'localhost')
  if (bad) {
    const e = blocked(o.path || `${o.host}:${o.port}`)
    process.nextTick(() => this.destroy(e))
    return this
  }
  return connect.apply(this, /** @type {any} */ (args))
}

const send = dgram.Socket.prototype.send
/** @param {any[]} args */
dgram.Socket.prototype.send = function (...args) {
  const cb = typeof args[args.length - 1] === 'function' ? args[args.length - 1] : null
  const host = args.slice(1).find((a) => typeof a === 'string')
  if (host && !LOCAL.test(host)) {
    const e = blocked(`udp ${host}`)
    if (cb) process.nextTick(cb, e)
    return
  }
  return send.apply(this, /** @type {any} */ (args))
}

// Quien importó la función suelta (`import { lookup } from 'node:dns'`) ve la de aquí.
syncBuiltinESMExports()

if (!process.env.TUNNEL_TEST_HOME) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tunnel-home-'))
  const owner = process.pid
  Object.assign(process.env, {
    TUNNEL_TEST_HOME: home,
    HOME: home,
    XDG_CONFIG_HOME: path.join(home, '.config'),
    XDG_DATA_HOME: path.join(home, '.local', 'share'),
    XDG_CACHE_HOME: path.join(home, '.cache'),
    DOTRINO_AGENT_HOME: path.join(home, 'agent'),
    DOTRINO_IDENTITY_SOCKET: '/nonexistent',
    DBUS_SYSTEM_BUS_ADDRESS: 'unix:path=/nonexistent',
    DBUS_SESSION_BUS_ADDRESS: 'unix:path=/nonexistent',
    NODE_OPTIONS: `${process.env.NODE_OPTIONS || ''} --import ${import.meta.url}`.trim()
  })
  process.on('exit', () => { if (process.pid === owner) fs.rmSync(home, { recursive: true, force: true }) })
}
