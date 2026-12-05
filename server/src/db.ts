import type { DatabaseSync } from 'node:sqlite'
import { plainFinding } from '../../shared/findingCopy.js'
import type { Dataset } from './dataset.js'

const schemaVersion = 1
export const dataNames = ['catalog', 'hourly', 'profiles', 'monthly', 'bills', 'findings', 'summary', 'topology'] as const

export function withPlainFindings(data: Dataset): Dataset {
  return { ...data, findings: data.findings.map(plainFinding) }
}

export function openReadonlyDatabase(path: string): DatabaseSync {
  // La resolución perezosa deja disponible el respaldo JSON en runtimes sin node:sqlite.
  const sqlite = process.getBuiltinModule?.('node:sqlite')
  if (!sqlite) throw new Error('Este runtime de Node no incluye SQLite.')
  const db = new sqlite.DatabaseSync(path, { readOnly: true })
  try {
    db.exec('PRAGMA query_only = ON')
    return db
  } catch (error) {
    db.close()
    throw error
  }
}

export function loadDatasetFromSqlite(path: string): Dataset {
  const db = openReadonlyDatabase(path)
  try {
    if (db.prepare('PRAGMA user_version').get()?.user_version !== schemaVersion) {
      throw new Error('La versión del dataset SQLite no es compatible.')
    }
    if (db.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok') {
      throw new Error('El dataset SQLite está dañado.')
    }
    const read = db.prepare('SELECT json FROM documents WHERE name = ?')
    const data = Object.fromEntries(dataNames.map((name) => {
      const row = read.get(name)
      if (typeof row?.json !== 'string') throw new Error(`Falta el documento SQLite ${name}.`)
      const document: unknown = JSON.parse(row.json)
      if (!document || typeof document !== 'object' ||
          Array.isArray(document) !== (name === 'bills' || name === 'findings')) {
        throw new Error(`El documento SQLite ${name} no tiene el formato esperado.`)
      }
      return [name, document]
    })) as unknown as Dataset
    return withPlainFindings(data)
  } finally {
    db.close()
  }
}
