/**
 * Frases fijas que la interfaz envía al agente como si la persona las hubiera escrito.
 * Viven aquí para que la web (el chip), el prompt del servidor y el modo sin conexión reconozcan EXACTAMENTE la misma.
 */

/** Chip bajo cada respuesta: pide re-explicar la última respuesta con una analogía cotidiana. */
export const EXPLAIN_SIMPLER = 'Explícamelo más simple'

/** ¿El mensaje es el chip (sin tildes ni mayúsculas, con o sin signos)? */
export function isExplainSimpler(message: string): boolean {
  const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[¿?¡!.\s]+/g, ' ').trim()
  return norm(message) === norm(EXPLAIN_SIMPLER)
}
