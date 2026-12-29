import { createHash } from 'node:crypto'
import { verificarToken } from '../auth/jwt'
import { verificarPassword } from '../auth/password'
import { env } from '../config/env'
import type { UsuarioSesion } from '../interfaces/usuario.interface'

// El tablero tiene un solo usuario, definido en el .env (no hay base de datos):
// TABLERO_USUARIO, TABLERO_NOMBRE y TABLERO_PASSWORD_HASH. Se cargan con "npm run usuario".

export const normalizarUsername = (username: unknown) => (typeof username === 'string' ? username.trim().toLowerCase() : '')

export const esHashValido = (hash: string) => /^\$2[aby]\$\d{2}\$.{53}$/.test(hash)

const usuario = {
  username: normalizarUsername(env.usuario.username),
  nombre: env.usuario.nombre.trim() || env.usuario.username.trim(),
  passwordHash: env.usuario.passwordHash.trim(),
}

// Qué falta para que se pueda ingresar (null = está todo)
export const problemaDelUsuario = (): string | null => {
  if (!usuario.username) return 'Falta TABLERO_USUARIO en el .env'
  if (!usuario.passwordHash) return 'Falta TABLERO_PASSWORD_HASH en el .env'
  if (!esHashValido(usuario.passwordHash)) return 'TABLERO_PASSWORD_HASH no es un hash bcrypt válido'
  return null
}

const sesion: UsuarioSesion = { id: usuario.username, username: usuario.username, nombre: usuario.nombre }

// Versión de la sesión: cambia si cambia la contraseña, así las sesiones abiertas dejan de valer
const version = createHash('sha256').update(usuario.passwordHash).digest('hex').slice(0, 16)

// Hash de una contraseña cualquiera: si el usuario no coincide se compara contra este,
// para que la respuesta tarde lo mismo y no revele cuál de los dos datos está mal.
const HASH_FALSO = '$2b$12$C6UzMDM.H6dfI/f/IKcEeO5vZJ0n6Q9tUu0eZyVv8bC9yJvR6m5lO'

// Login: los datos de la sesión si usuario y contraseña son correctos; si no, null
export const validarCredencialesService = async (username: unknown, password: unknown) => {
  const nombre = normalizarUsername(username)
  if (!nombre || typeof password !== 'string' || !password || password.length > 72) return null

  const esElUsuario = problemaDelUsuario() === null && nombre === usuario.username
  const coincide = await verificarPassword(password, esElUsuario ? usuario.passwordHash : HASH_FALSO)
  if (!esElUsuario || !coincide) return null
  return { usuario: sesion, version }
}

// Usuario de una sesión (cookie): firma válida y vigente, mismo usuario y misma contraseña.
// Devuelve también cuándo vence (milisegundos), para cortar el tiempo real a esa hora.
export const usuarioDeTokenService = async (token: string | undefined): Promise<{ usuario: UsuarioSesion; vence: number } | null> => {
  const datos = token ? verificarToken(token) : null
  if (!datos || problemaDelUsuario() || datos.sub !== usuario.username || datos.tv !== version) return null
  return { usuario: sesion, vence: (datos.exp ?? 0) * 1000 }
}
