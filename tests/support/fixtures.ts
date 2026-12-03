import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const FIXTURES_DIR = join(__dirname, '..', 'fixtures')

export const fixturePath = (name: string): string => join(FIXTURES_DIR, name)
export const fixtureText = (name: string): string => readFileSync(fixturePath(name), 'utf8')
export const fixtureBytes = (name: string): Uint8Array => new Uint8Array(readFileSync(fixturePath(name)))

/** Fixed instant for deterministic tests: 2026-11-15 15:30:00 Chile time (UTC-3 in November). */
export const FIXED_NOW = new Date('2026-11-15T18:30:00.000Z')
export const FIXTURE_PASSWORD = 'secret'
export const ISSUER_RUT = '76543210-3'
export const RECEIVER_RUT = '12345678-5'
/** A documentation RUT, as the principal on whose behalf a document is issued (`RUTMandante`). */
export const PRINCIPAL_RUT = '11111111-1'
/** A documentation RUT, as whoever asks for an invoice in a sale to the public (`RUTSolicita`). */
export const REQUESTER_RUT = '10000004-0'
/** A documentation RUT, as the supplier the issuer names (`RUTProveedor`). */
export const SUPPLIER_RUT = '18264950-3'
