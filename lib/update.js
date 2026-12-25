/**
 * update.js — el túnel SE ACTUALIZA SOLO (CONVENCIONES §15, dueño 2026-10-08).
 *
 * Lo común de todo agente (mirar, verificar, instalar, preguntar y avisar a su bóveda) es
 * `@dotrino/remote-agent/update`. Aquí va lo propio de un túnel: su paquete, su repo y a quién
 * pregunta (cada `--name` es un aparato, con sus propios ajustes).
 *
 * Los dos ajustes son de CADA túnel (`dotrino-tunnel update --approval|--notify`), no de la
 * bóveda: por defecto se actualiza sin preguntar y avisa de que lo hizo. Solo se instala si
 * el paquete es una instalación global de este usuario: con `npx` lo dice y no intenta nada.
 */
import * as agentUpdate from '@dotrino/remote-agent/update'
import { loadLink } from '@dotrino/remote-agent/link'
import { hasOwnProfile } from '@dotrino/remote-agent/own-profile'

export const PKG = '@dotrino/tunnel'
export const REPO = 'imdotrino/dotrino-tunnel'

/**
 * Lo que este túnel le pregunta y le cuenta a SU bóveda. Con cuenta propia no hay a quién: su
 * bóveda es él mismo y no tiene ningún otro aparato, así que cuenta como sin enlace.
 *
 * @param {{ dir: string, log?: (m: string) => void }} o
 * @returns {import('@dotrino/vault/service').UpdateHooks}  sin bóveda, `mayUpdate` lanza `not-linked`
 */
export function vaultHooks ({ dir, log = console.log }) {
  return agentUpdate.vaultHooks({ dir, product: PKG, log, load: (d) => hasOwnProfile(d) ? null : loadLink(d) })
}

/**
 * Enciende la autoactualización del túnel que ya corre. `dir` es la carpeta del aparato y
 * `version` la que está en marcha.
 *
 * @param {{ dir: string, version: string, tunnel: { close: () => void }, log?: (m: string) => void }} o
 * @returns {() => void} para dejar de mirar
 */
export function startSelfUpdate ({ dir, version, tunnel, log = console.log }) {
  return agentUpdate.startSelfUpdate({
    pkg: PKG,
    repo: REPO,
    tag: (v) => `v${v}`,
    label: 'tunnel',
    dir,
    version,
    // Reiniciar solo corta los pedidos en curso, y la dirección es la misma: no espera a nada.
    busy: () => 0,
    close: () => tunnel.close(),
    hooks: vaultHooks({ dir, log }),
    log
  })
}

export default { startSelfUpdate, vaultHooks, PKG, REPO }
