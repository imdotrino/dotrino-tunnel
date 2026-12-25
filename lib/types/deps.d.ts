// `@dotrino/vault` no publica tipos: aquí va lo que se usa de él. Los demás pilares sí los
// publican y se usan los suyos: declararlos aquí a mano escondió que `isSelfLink` ya no existía.

declare module '@dotrino/vault/device-info' {
  export interface DeviceInfo {
    id: string
    vault: string | null
    scope: string[]
    record: number | null
    legacyExpires: number | null
    proxy: string | null
    publickey: string
    [extra: string]: unknown
  }
  export function deviceInfo (link: object, extra?: Record<string, unknown>): Promise<DeviceInfo>
  export function formatDeviceInfo (info: DeviceInfo): string
}

declare module '@dotrino/vault/node' {
  /** El candado de la carpeta de una bóveda. Lanza `vault-locked` si lo tiene otro proceso vivo. */
  export function takeLock (dir: string): { release: () => void }
}

declare module '@dotrino/vault/service' {
  export type UpdateInfo = { version: string, from?: string | null }
  /** Los ganchos de la autoactualización que preguntan y avisan a la bóveda. */
  export interface UpdateHooks {
    mayUpdate: (u: UpdateInfo) => Promise<boolean>
    onUpdated: (u: UpdateInfo) => Promise<void>
    onNeedsRoot: (u: UpdateInfo) => Promise<void>
  }
  export function vaultUpdateHooks (opts: {
    product: string
    log?: (m: string) => void
    dir?: string
    proxyUrl?: string
    masterPubkey?: string
    device?: object
    cert?: object
    acta?: object
  }): UpdateHooks
}
