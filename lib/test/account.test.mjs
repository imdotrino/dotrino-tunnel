/**
 * LA CUENTA DEL TÚNEL, con el relay y un proxio de verdad, los dos en esta máquina (el proxio es
 * el del repo hermano `dotrino-proxy`; sin él estas pruebas se saltan):
 *   · sin bóveda se crea su propia cuenta y, una vez creada, ya no necesita el proxio;
 *   · emparejado con una bóveda recibe otra llave, y con ella otra dirección;
 *   · un enlace viejo, sin acta, la recupera; una identidad del modelo viejo se dice y no se pisa;
 *   · la CLI, de punta a punta.
 * Las cuentas son de prueba y viven en una carpeta temporal (`offline.mjs`).
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { once } from 'node:events'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadLink, saveLink } from '@dotrino/remote-agent/link'
import { createOwnProfile, openOwnVault, hasOwnProfile } from '@dotrino/remote-agent/own-profile'
import { createTunnel, enrollTunnel } from '../index.js'
import { vaultHooks } from '../update.js'
import { tunnelKey } from '../shared.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const RELAY = path.join(HERE, '..', '..', 'server', 'index.js')
const CLI = path.join(HERE, '..', 'bin', 'cli.js')
const PROXY = path.join(HERE, '..', '..', '..', 'dotrino-proxy', 'server.js')
const skip = !fs.existsSync(PROXY) && 'needs ../dotrino-proxy (sibling checkout)'
const PORT = 7795
const SERVER = `http://127.0.0.1:${PORT}`
const PASSWORD = 'caballo bateria grapa'
const DEAD_PROXY = 'ws://127.0.0.1:9'
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tunnel-account-'))

let relay, proxy, proxyUrl, local, vault
/** Lo que hace falta para la bóveda de prueba: la de una cuenta aparte, en su carpeta. */
const vaultOpts = () => ({ dir: path.join(tmp, 'owner'), product: 'tunnel-test', version: '0.0.0', proxyUrl })

test.before(async () => {
  if (skip) return
  relay = spawn(process.execPath, [RELAY], { env: { ...process.env, PORT: String(PORT), PUBLIC_HOST: `127.0.0.1:${PORT}`, AUDIENCE: SERVER }, stdio: ['ignore', 'pipe', 'inherit'] })
  await once(relay.stdout, 'data')
  Object.assign(process.env, { PROXY_DB_FILE: path.join(tmp, 'proxy.db'), USAGE_STATS_FILE: path.join(tmp, 'usage-stats.json') })
  proxy = createRequire(import.meta.url)(PROXY)
  proxyUrl = `ws://127.0.0.1:${await proxy.start(0)}`
  local = http.createServer((req, res) => res.end('local ' + req.url))
  await new Promise((r) => local.listen(0, '127.0.0.1', r))
  await createOwnProfile({ ...vaultOpts(), label: 'owner', password: PASSWORD })
  vault = await openOwnVault(vaultOpts())
})
test.after(async () => {
  vault?.close(); relay?.kill(); local?.close()
  await proxy?.stop()
  fs.rmSync(tmp, { recursive: true, force: true })
})

/** Empareja un túnel con la bóveda de prueba: la invitación sale de ella y el código se teclea en ella. */
async function pair (dir) {
  const { invite } = await vault.pair({ password: PASSWORD, account: 'prueba' })
  let approving
  const link = await enrollTunnel({ qr: invite, dir, onChallenge: ({ code }) => { approving = vault.approve({ code }) } })
  await approving
  return link
}

/** Abre el túnel, comprueba que atiende por el relay y lo cierra. Devuelve su dirección. */
async function serves (dir, opts = {}) {
  let ready
  const up = new Promise((resolve) => { ready = resolve })
  const t = await createTunnel({ server: SERVER, dir, quiet: true, target: `http://127.0.0.1:${local.address().port}/base/`, onReady: ready, ...opts })
  await up
  assert.equal(await (await fetch(`${SERVER}/${t.key}/a?b=1`)).text(), 'local /base/a?b=1')
  t.close()
  return t.key
}

test('sin bóveda crea su cuenta, atiende, y ya no vuelve a necesitar el proxio', { skip, timeout: 60_000 }, async () => {
  const dir = path.join(tmp, 'own')
  const key = await serves(dir, { proxyUrl })
  const link = loadLink(dir)
  assert.ok(hasOwnProfile(dir))
  assert.equal(key, await tunnelKey(link.device.publickey))
  // Con el proxio muerto se abre igual y conserva la dirección.
  link.proxy = DEAD_PROXY
  saveLink(dir, link)
  assert.equal(await serves(dir), key)
  // Su bóveda es él mismo: no hay a quién preguntar si se actualiza, ni a quién avisar.
  const hooks = vaultHooks({ dir, log: () => {} })
  await assert.rejects(hooks.mayUpdate({ version: '9.9.9' }), { code: 'not-linked' })
  await hooks.onUpdated({ version: '9.9.9' })
})

test('emparejarlo con una bóveda le da otra llave y otra dirección, y deja su cuenta propia', { skip, timeout: 60_000 }, async () => {
  const dir = path.join(tmp, 'paired')
  const before = await serves(dir, { proxyUrl })
  const link = await pair(dir)
  assert.equal(link.iss, vault.master)
  assert.equal(hasOwnProfile(dir), false)
  const after = await serves(dir)
  assert.notEqual(after, before)
  assert.equal(after, await tunnelKey(link.device.publickey))
  // Lo que se le cuenta a la bóveda va sellado: sin el acta del enlace no sale (`no-vault-key`).
  await vaultHooks({ dir, log: () => {} }).onUpdated({ version: '9.9.9', from: '9.9.8' })
})

test('un enlace de antes, sin acta guardada, la recupera y atiende', { skip, timeout: 60_000 }, async () => {
  const dir = path.join(tmp, 'no-record')
  const { acta, actaSeq, actaTrusted, sealerChain, ...old } = await pair(dir)
  assert.ok(acta)
  saveLink(dir, old)
  await serves(dir)
  assert.equal(loadLink(dir).acta?.profileId, acta.profileId)
})

test('una identidad propia del modelo viejo se dice, y no se pisa', async () => {
  const dir = path.join(tmp, 'old')
  // Lo que guardaba `selfLink` hasta 0.5.7: ni bóveda ni papel.
  saveLink(dir, { device: { publickey: 'x', privateJwk: {} }, label: 'tunnel', self: true, sealerChain: [], at: 1 })
  const file = path.join(dir, 'link.json')
  const saved = fs.readFileSync(file, 'utf8')
  await assert.rejects(createTunnel({ server: SERVER, dir, quiet: true, target: 1 }), { code: 'TUNNEL_OLD_IDENTITY' })
  assert.equal(fs.readFileSync(file, 'utf8'), saved)
})

test('sin proxio no puede crear su cuenta: falla y no deja nada a medias', { timeout: 60_000 }, async () => {
  const dir = path.join(tmp, 'no-proxy')
  await assert.rejects(createTunnel({ server: SERVER, dir, quiet: true, target: 1, proxyUrl: DEAD_PROXY }), { code: 'TUNNEL_NO_ACCOUNT' })
  assert.equal(loadLink(dir), null)
  assert.equal(hasOwnProfile(dir), false)
})

test('si se corta mientras crea su cuenta, el siguiente arranque empieza de nuevo', { skip, timeout: 60_000 }, async () => {
  const dir = path.join(tmp, 'cut')
  const vaultDir = path.join(dir, 'vault')
  const code = `import(${JSON.stringify(new URL('../index.js', import.meta.url).href)}).then((m) => m.createTunnel(${JSON.stringify({ server: SERVER, dir, quiet: true, target: 1, proxyUrl })}))`
  const p = spawn(process.execPath, ['-e', code], { stdio: 'ignore' })
  while (!fs.existsSync(path.join(vaultDir, 'profiles.json'))) {
    assert.equal(p.exitCode, null)
    await new Promise((r) => setTimeout(r, 5))
  }
  p.kill('SIGKILL')
  await once(p, 'exit')
  assert.equal(loadLink(dir), null)
  // El candado reciente puede ser de otro proceso que la está creando: no se le quita la carpeta.
  await assert.rejects(createTunnel({ server: SERVER, dir, quiet: true, target: 1, proxyUrl }), { code: 'vault-locked' })
  assert.ok(fs.existsSync(vaultDir))
  // Pasado el minuto sin latido, ya no es de nadie.
  const old = new Date(Date.now() - 120_000)
  fs.utimesSync(path.join(vaultDir, 'vault.lock'), old, old)
  await serves(dir, { proxyUrl })
  assert.ok(hasOwnProfile(dir))
})

/** Corre la CLI hasta que termina, sin terminal delante. */
async function cli (...args) {
  const p = spawn(process.execPath, [CLI, ...args], { stdio: ['ignore', 'pipe', 'pipe'] })
  let out = '', err = ''
  p.stdout.on('data', (d) => { out += d })
  p.stderr.on('data', (d) => { err += d })
  const [code] = await once(p, 'close')
  return { code, out, err }
}

test('la CLI abre un túnel, lo atiende y dice qué aparato es', { skip, timeout: 60_000 }, async () => {
  const p = spawn(process.execPath, [CLI, String(local.address().port), '--name', 'demo', '--server', SERVER, '--proxy', proxyUrl], { stdio: ['ignore', 'pipe', 'inherit'] })
  try {
    let out = ''
    const url = await new Promise((resolve, reject) => {
      p.stdout.on('data', (d) => { out += d; const m = out.match(/público → (\S+)/); if (m) resolve(m[1]) })
      p.on('exit', (code) => reject(new Error(`the CLI exited with ${code}: ${out}`)))
    })
    const key = url.split('/').pop()
    assert.equal(await (await fetch(`${SERVER}/${key}/cli`)).text(), 'local /cli')
  } finally { p.kill('SIGINT') }
  await once(p, 'close')
  const info = await cli('info', '--name', 'demo')
  assert.equal(info.code, 0, info.err)
  assert.match(info.out, /Bóveda: +ninguna/)
  assert.equal((await cli('list')).out.trim(), 'demo')
})

test('los errores de la CLI van en inglés (§8.1)', async () => {
  const [enroll, info, update] = await Promise.all([cli('enroll', '--name', 'nadie'), cli('info', '--name', 'nada'), cli('update')])
  assert.match(enroll.err, /^Enrolling needs an interactive terminal/)
  assert.match(info.err, /^This tunnel has no identity yet/)
  for (const r of [enroll, info]) assert.equal(r.code, 1)
  assert.doesNotMatch(update.err, /^uso:/)
})

test('la descripción pública de la web no usa argot (§9.1)', () => {
  const config = fs.readFileSync(path.join(HERE, '..', '..', 'web', 'vite.config.js'), 'utf8')
  assert.doesNotMatch(config, /autohosped|self-host/i)
})
