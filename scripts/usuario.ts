// Carga en el .env el único usuario del tablero (TABLERO_USUARIO, TABLERO_NOMBRE, TABLERO_PASSWORD_HASH).
//
//   npm run usuario                                   → muestra el usuario actual
//   npm run usuario -- <usuario> "<Nombre y apellido>"  → define el usuario y pide la contraseña
//   npm run usuario -- contrasena                      → cambia solo la contraseña
//
// La contraseña se pide por teclado (no se ve al escribirla ni queda en el historial) y en el .env
// se guarda solo su hash. Después de un cambio hay que reiniciar el servidor; en el hosting, copiar
// las tres variables a sus variables de entorno.

import fs from 'node:fs'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { errorPassword, hashearPassword } from '../src/auth/password'
import { normalizarUsername } from '../src/services/usuario.service'

const AYUDA = `
Uso:
  npm run usuario                                    (muestra el usuario actual)
  npm run usuario -- <usuario> "<Nombre y apellido>"   (define el usuario y pide la contraseña)
  npm run usuario -- contrasena                       (cambia solo la contraseña)

El usuario: entre 3 y 50 caracteres (letras minúsculas, números, punto, guion o guion bajo).
`

class ErrorDeUso extends Error {}

// ---------- El .env ----------

const RUTA_ENV = path.resolve(__dirname, '..', '.env')
const leerEnv = () => (fs.existsSync(RUTA_ENV) ? fs.readFileSync(RUTA_ENV, 'utf8') : '')

function leerVariable(nombre: string) {
  const valor = leerEnv().match(new RegExp(`^${nombre}=(.*)$`, 'm'))?.[1] ?? ''
  return valor.trim().replace(/^(["'])(.*)\1$/, '$2')
}

function guardar(valores: Record<string, string>) {
  let env = leerEnv()
  let nuevas = ''
  for (const [nombre, valor] of Object.entries(valores)) {
    // Comillas simples: el hash tiene "$" y así ningún lector del .env intenta reemplazarlos
    const linea = `${nombre}='${valor}'`
    const regex = new RegExp(`^${nombre}=.*$`, 'm')
    if (regex.test(env)) env = env.replace(regex, () => linea)
    else nuevas += `${linea}\n`
  }
  if (nuevas) env = `${env.trimEnd()}\n\n# Usuario del tablero (npm run usuario)\n${nuevas}`
  fs.writeFileSync(RUTA_ENV, env)
}

// ---------- Lectura de la contraseña ----------

// Sin teclado (por ejemplo, con la contraseña enviada por una tubería): se leen líneas
let lineas: AsyncIterableIterator<string> | null = null
async function leerLinea(): Promise<string> {
  lineas ??= createInterface({ input: process.stdin })[Symbol.asyncIterator]()
  const { value, done } = await lineas.next()
  return done ? '' : String(value)
}

// Con teclado: lo escrito no se muestra
function leerOculto(pregunta: string): Promise<string> {
  if (!process.stdin.isTTY) {
    process.stdout.write(pregunta + '\n')
    return leerLinea()
  }
  return new Promise((resolve) => {
    const entrada = process.stdin
    let valor = ''
    process.stdout.write(pregunta)
    entrada.setRawMode(true)
    entrada.resume()
    entrada.setEncoding('utf8')
    const alEscribir = (texto: string) => {
      for (const c of texto) {
        if (c === '\r' || c === '\n') {
          entrada.setRawMode(false)
          entrada.pause()
          entrada.off('data', alEscribir)
          process.stdout.write('\n')
          resolve(valor)
          return
        }
        if (c === '\u0003') {
          process.stdout.write('\nCancelado.\n')
          process.exit(130)
        }
        if (c === '\u007f' || c === '\b') valor = valor.slice(0, -1)
        else valor += c
      }
    }
    entrada.on('data', alEscribir)
  })
}

async function pedirContrasenaNueva(): Promise<string> {
  console.log('La contraseña debe tener 10 caracteres o más, con mayúscula, minúscula, número y un signo.')
  for (let intento = 1; intento <= 3; intento++) {
    const clave = await leerOculto('Contraseña: ')
    const falta = errorPassword(clave)
    if (falta) {
      console.log(`  ${falta}.`)
      continue
    }
    const repetida = await leerOculto('Repetila: ')
    if (repetida !== clave) {
      console.log('  Las dos contraseñas no coinciden.')
      continue
    }
    return clave
  }
  throw new ErrorDeUso('No se cambió nada (3 intentos sin una contraseña válida).')
}

// ---------- Comandos ----------

const validarUsername = (valor: string | undefined) => {
  const username = normalizarUsername(valor)
  if (!/^[a-z0-9._-]{3,50}$/.test(username)) throw new ErrorDeUso('Usuario inválido.' + AYUDA)
  return username
}

const validarNombre = (valor: string | undefined) => {
  const nombre = (valor ?? '').trim().replace(/\s+/g, ' ')
  if (nombre.length < 2 || nombre.length > 80) throw new ErrorDeUso('Falta el nombre y apellido (entre comillas), por ejemplo: "Ana Pérez".')
  if (nombre.includes("'")) throw new ErrorDeUso('El nombre no puede tener comillas simples.')
  return nombre
}

const RECORDATORIO = 'Reiniciá el servidor para que tome el cambio. En el hosting, copiá TABLERO_USUARIO, TABLERO_NOMBRE y TABLERO_PASSWORD_HASH a sus variables de entorno.'

async function ejecutar(a: string | undefined, b: string | undefined) {
  if (a === 'ayuda') throw new ErrorDeUso(AYUDA)

  if (!a) {
    const usuario = leerVariable('TABLERO_USUARIO')
    if (!usuario) throw new ErrorDeUso('Todavía no hay usuario. Crealo con: npm run usuario -- <usuario> "<Nombre y apellido>"')
    console.log(`Usuario: ${usuario} (${leerVariable('TABLERO_NOMBRE') || 'sin nombre'})`)
    console.log(`Contraseña: ${leerVariable('TABLERO_PASSWORD_HASH') ? 'cargada' : 'FALTA (npm run usuario -- contrasena)'}`)
    return
  }

  if (a === 'contrasena') {
    if (!leerVariable('TABLERO_USUARIO')) throw new ErrorDeUso('Todavía no hay usuario. Crealo con: npm run usuario -- <usuario> "<Nombre y apellido>"')
    guardar({ TABLERO_PASSWORD_HASH: await hashearPassword(await pedirContrasenaNueva()) })
    console.log(`Listo: se cambió la contraseña; las sesiones abiertas dejan de valer. ${RECORDATORIO}`)
    return
  }

  const username = validarUsername(a)
  const nombre = validarNombre(b)
  const passwordHash = await hashearPassword(await pedirContrasenaNueva())
  guardar({ TABLERO_USUARIO: username, TABLERO_NOMBRE: nombre, TABLERO_PASSWORD_HASH: passwordHash })
  console.log(`Listo: el usuario del tablero es "${username}" (${nombre}). ${RECORDATORIO}`)
}

async function main() {
  const [a, b] = process.argv.slice(2)
  try {
    await ejecutar(a, b)
  } catch (error) {
    if (error instanceof ErrorDeUso) console.error(error.message)
    else console.error('No se pudo completar la operación:', error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}

void main()
