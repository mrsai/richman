import { readdir, readFile } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import ts from 'typescript'

const root = new URL('../', import.meta.url)
const migrations = new URL('migrations/', root)
const resend = (await readFile(new URL('src/resend.ts', root), 'utf8'))
  .replace("interface ResendEnv {\n  RESEND_API_KEY: string\n  RESEND_FROM_EMAIL?: string\n}\n\n", '')
  .replace('export async function', 'async function')
const transpile = source => ts.transpile(source, { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 })
const moduleUrl = source => `data:text/javascript;base64,${Buffer.from(transpile(source)).toString('base64')}`
const examModule = moduleUrl(await readFile(new URL('client/exam.ts', root), 'utf8'))
const {requiredLabs} = await import(examModule)
const privacyModule = moduleUrl(await readFile(new URL('src/privacy.ts', root), 'utf8'))
const snapshotModule=moduleUrl(await readFile(new URL('client/snapshot.ts',root),'utf8'))
const source = (await readFile(new URL('src/worker.ts', root), 'utf8'))
  .replace("import { sendVerificationCode } from './resend'", resend)
  .replace("from '../client/exam'", `from '${examModule}'`)
  .replace("from '../client/snapshot'", `from '${snapshotModule}'`)
  .replace("from './privacy'", `from '${privacyModule}'`)
class Statement {
  constructor(database, sql, values = []) {
    this.database = database
    this.sql = sql
    this.values = values
  }

  bind(...values) { return new Statement(this.database, this.sql, values.map(value=>value instanceof ArrayBuffer?new Uint8Array(value):value)) }
  execute() {
    return this.database.prepare(this.sql).columns().length ? this.all() : this.run()
  }
  first() { return this.database.prepare(this.sql).get(...this.values) ?? null }
  all() { return { results: this.database.prepare(this.sql).all(...this.values) } }
  run() {
    const result = this.database.prepare(this.sql).run(...this.values)
    return { meta: { changes: Number(result.changes) } }
  }
}

class D1Fixture {
  constructor() { this.sqlite = new DatabaseSync(':memory:') }
  prepare(sql) { return new Statement(this.sqlite, sql) }
  exec(sql) { this.sqlite.exec(sql) }
  batch(statements) {
    this.sqlite.exec('BEGIN IMMEDIATE')
    try {
      const results = statements.map(statement => {
        try { return statement.execute() }
        catch (error) {
          if (!error.message.includes('CHECK constraint failed: affected_rows')) console.error(statement.sql, error.message)
          throw error
        }
      })
      this.sqlite.exec('COMMIT')
      return results
    } catch (error) {
      this.sqlite.exec('ROLLBACK')
      throw error
    }
  }
}

const db = new D1Fixture()
for (const migration of (await readdir(migrations)).filter(file => file.endsWith('.sql')).sort()) {
  db.exec(await readFile(new URL(migration, migrations), 'utf8'))
}
const { handle, default: { scheduled } } = await import(moduleUrl(source))
export {db,handle,scheduled,requiredLabs,moduleUrl,root}
