# @dotrino/tunnel

Túnel reverso autohospedado del ecosistema [Dotrino](https://dotrino.com).
Expón un puerto o servicio local en una URL pública — como código o como CLI.

**Cada túnel es un aparato con su propia llave**, y su dirección sale de ella: nadie puede
elegir la dirección de otro ni atenderla. **No hace falta bóveda**: la primera vez crea su
propia cuenta, con él como único aparato, y para eso necesita llegar al proxio (después ya no).
Nadie más puede entrar en esa cuenta: su contraseña es al azar y no se guarda. Emparejarlo después con tu bóveda lo pasa a tu
cuenta con **una llave nueva**, así que la dirección cambia: una llave vive en una sola
cuenta. Para un segundo túnel, otro
aparato (`--name`).

## CLI

Los paquetes `@dotrino/*` no están en npmjs: salen del registro de Dotrino. Díselo a npm una vez por máquina:

```bash
npm config set @dotrino:registry https://dotrino-deps.s3.amazonaws.com/npm/
```

```sh
npx @dotrino/tunnel 3000                       # expone http://localhost:3000 (sin bóveda)
npx @dotrino/tunnel http://localhost:8080/api  # expone esa URL local
npx @dotrino/tunnel 3000 --name api            # otro túnel = otro aparato de tu cuenta
npx @dotrino/tunnel enroll [--name api]        # lo empareja con tu bóveda (dirección nueva)
npx @dotrino/tunnel info [--name api] [--json] # qué aparato es: su ID
npx @dotrino/tunnel list                       # los túneles de esta máquina
```

Emparejar pide la invitación de tu bóveda (`dotrino-vault pair`, o el código de
`profile.dotrino.com/myvault`) y un código que escribes en ella para aprobarlo. Al emparejarlo,
el túnel recibe una llave y una dirección nuevas (también si ya era de una cuenta). El aparato necesita el permiso `sign`, que es el que trae
por defecto. El enlace vive en `~/.dotrino/agent/tunnel/<name>/` (o `--dir`).

## Se actualiza solo

Instalado con `npm i -g @dotrino/tunnel` (en un prefijo de tu usuario), el túnel mira una
vez al día si hay versión nueva, la verifica contra el `npm-integrity.json` de su release de
GitHub, la instala y se reinicia si hay quien lo levante (pm2, systemd). Con `npx` lo dice y
no instala nada. Por defecto no pide permiso y avisa a tu bóveda; cada túnel lo cambia:

```sh
dotrino-tunnel update [--name api] --approval on   # pide permiso a tus aparatos «aprueba»
dotrino-tunnel update [--name api] --notify off    # no avisa de que se actualizó
```

## Librería

```js
import { createTunnel, enrollTunnel } from '@dotrino/tunnel'

// 1) exponer un puerto local (el aparato «default»; sin enlace, crea su identidad)
const t = await createTunnel({ target: 3000 })
console.log(t.url)            // https://r.dotrino.com/<llave del aparato>

// 2) otro aparato, con una URL local con base
await createTunnel({ name: 'api', target: 'http://localhost:8080/api' })

// 3) responder con un handler (sin servidor local)
await createTunnel({ target: (req) => ({ status: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ok: true, path: req.path }) }) })

t.close()
```

### Opciones
| opción | descripción |
|---|---|
| `target` | número (puerto), URL string, o función `(req) => { status, headers, body }`. Por defecto `3000`. |
| `name` / `dir` | qué aparato (`~/.dotrino/agent/tunnel/<name>`, o una carpeta). |
| `identity` | en vez del enlace del disco: cualquier objeto con `me.publickey` y un `signData` que devuelva la cadena del acta. |
| `proxyUrl` | proxio con el que se crea la cuenta propia (`--proxy` en la CLI). Por defecto `wss://proxy.dotrino.com`. |
| `server` | relay a usar. Por defecto `https://r.dotrino.com`. |
| `cors` | añade CORS a las respuestas (`'*'` o un origen). |
| `onReady(url)` / `onRequest(req)` | callbacks opcionales. |
| `onRejected(reason, message)` | el relay no aceptó la prueba; el túnel se para. |
| `onReplaced(key)` | otro proceso abrió el mismo aparato; este se para. |
| `quiet` | silencia logs. |

`req` = `{ method, path, headers, body }` (body es `Buffer|null`).

Errores con `code`: `TUNNEL_NO_CHAIN` (la bóveda no contestó y no
hay cadena guardada), `TUNNEL_KEY_IN_USE` (ese aparato ya está abierto en esta máquina),
`TUNNEL_NO_ACCOUNT` (no se pudo crear la cuenta propia: el proxio no contestó) y
`TUNNEL_OLD_IDENTITY` (la identidad sin bóveda es de la 0.5.7 o anterior y ya no sirve: hay que
emparejar el túnel o borrar su carpeta, y la dirección cambia).

## Cómo viajan los datos

Las peticiones y las respuestas van **en binario y por partes** (tramas de 64 KB) por el
WebSocket del túnel: varios pedidos se intercalan, así que un archivo grande no frena a los
pequeños, y no hay base64 de por medio. Si quien descarga lee despacio, el agente deja de
leer el servicio local hasta que se pone al día. Tope por pedido: **50 MB** (`MAX_STREAM` en
el relay). Un agente anterior a 0.5.0 sigue funcionando con el formato viejo (JSON, 1 MB).

## Cómo se prueba que el túnel es tuyo

1. La dirección es `tunnelKey(publickey)`: SHA-256 de la pública del aparato, 32 base62.
2. Al conectar, el relay manda un reto. El agente lo firma con `signedFor`
   (`@dotrino/identity/assertion`) para el origen del relay, con la cadena del acta.
3. El relay comprueba con `verifySignedFor` que la firma es de esa llave, que la cadena es
   de una cuenta y que el aparato tiene `sign` en ella. Si no, cierra con 4003 y el motivo.

## Notas
- Quien tenga la URL puede mandarle peticiones: es un tool de dev/testing.
- Tope de **50 MB** por request/response; 30 s sin datos cortan el pedido.
- Reconecta solo si el WebSocket se cae, y trae la cadena fresca antes de cada intento.

MIT · parte de Dotrino.
