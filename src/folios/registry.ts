import forge from 'node-forge'
import type { Environment } from '../catalogs/codes'
import {
  emptyLedger,
  holdInLedger,
  markAnnulledInLedger,
  markSentInLedger,
  releaseInLedger,
  remainingInLedger,
  reserveInLedger,
  statsOfLedger,
  type FolioLedger,
  type FolioScope,
  type FolioStats,
  type ReserveOptions,
} from './ledger'

/**
 * EN: Local control of folios: which were reserved, sent and annulled. A service with its own database implements these
 * functions with its own transactions; the rest build one with `createFolioRegistry`.
 * ES: Control local de folios: cuáles se reservaron, enviaron y anularon. Un servicio con su propia base implementa estas
 * funciones con sus propias transacciones; el resto arma una con `createFolioRegistry`.
 */
export type FolioRegistry = {
  /** EN: Reserves the next free folio: after the last one reserved, or from the lowest reserved and not sent; never one that is used or annulled. With `lowestFree` it is the lowest free folio of the whole range, which the certification run asks for: an implementation of its own must honour the option to be used in a run. ES: Reserva el siguiente folio libre: después del último reservado, o desde el menor reservado y no enviado; nunca uno usado o anulado. Con `lowestFree` es el menor folio libre de todo el rango, que es lo que pide la corrida de certificación: una implementación propia debe respetar la opción para usarse en una corrida. */
  readonly reserve: (scope: FolioScope, options?: ReserveOptions) => Promise<number>
  /** EN: Records a folio as sent. ES: Registra un folio como enviado. */
  readonly markSent: (
    scope: FolioScope,
    folio: number,
    sent?: { readonly trackId?: string; readonly sentAt?: string; readonly extra?: Readonly<Record<string, unknown>> },
  ) => Promise<void>
  /** EN: Holds a folio for a holder, and says whether it is held: a free folio is recorded as sent for the holder, one already sent for it stays held, and one that is another document's (reserved, sent for another or for none, annulled) is not held and is left as it is. What an implementation owes: true only for a folio it has recorded as held for that very holder, now or before; false for a folio used by another holder or by none, for an empty holder, and for any folio it did not record; and the record and the answer made at once, so two calls never both hold one folio for two holders. `createFolioRegistry` does that inside one process; across processes it depends on its store, as for its other calls. The certification run holds with it the folios of an envelope it keeps to send again, before it asks for or hands out any folio; with a registry without it, the run sends no kept envelope again: it issues each anew, and leaves its folios as that registry has them. `createFolioRegistry` has it. ES: Retiene un folio para un tenedor, y dice si quedó retenido: un folio libre se registra como enviado para el tenedor, uno ya enviado para él sigue retenido, y uno que es de otro documento (reservado, enviado para otro o para ninguno, anulado) no se retiene y queda como está. Lo que una implementación debe: true solo para un folio que registró como retenido para ese mismo tenedor, ahora o antes; false para un folio usado por otro tenedor o por ninguno, para un tenedor vacío, y para cualquier folio que no registró; y el registro y la respuesta hechos a la vez, así dos llamadas nunca retienen un folio para dos tenedores. `createFolioRegistry` lo hace dentro de un proceso; entre procesos depende de su almacén, como sus otras llamadas. La corrida de certificación retiene con esto los folios de un sobre que guarda para enviar de nuevo, antes de pedir o entregar cualquier folio; con un registro sin esto, la corrida no envía de nuevo ningún sobre guardado: emite cada uno otra vez, y deja sus folios como ese registro los tenga. `createFolioRegistry` lo tiene. */
  readonly hold?: (scope: FolioScope, folio: number, holder: string) => Promise<boolean>
  /** EN: Records folios as annulled at the SII. ES: Registra folios como anulados en el SII. */
  readonly markAnnulled: (scope: FolioScope, folios: readonly number[]) => Promise<void>
  /** EN: Gives folios back. ES: Devuelve folios. */
  readonly release: (scope: FolioScope, folios: readonly number[]) => Promise<void>
  /** EN: Folios of the range still unused. ES: Folios del rango aún sin usar. */
  readonly remaining: (scope: FolioScope) => Promise<number>
  /** EN: Totals of a company and type. ES: Totales de una empresa y tipo. */
  readonly stats: (query: {
    readonly companyRut: string
    readonly type: number
    readonly environment?: Environment
  }) => Promise<FolioStats>
}

/**
 * EN: Where a ledger is kept.
 * ES: Dónde se guarda un libro.
 */
export type FolioLedgerStore = {
  /** EN: The stored ledger, or null. ES: El libro guardado, o null. */
  readonly load: () => Promise<FolioLedger | null>
  /** EN: Replaces the stored ledger. ES: Reemplaza el libro guardado. */
  readonly save: (ledger: FolioLedger) => Promise<void>
  /** EN: Runs one change, its `load`, its change and its `save`, holding a lock that other processes or registries on the same store respect; without it, changes are exclusive inside this registry only. The registry expects it to call `run` exactly once, to return what `run` returns or throw what it throws, and to release the lock on every path: a `lock` that never settles holds up every later change of the registry, with no error. The reads never take the `lock`, so the store must replace the ledger whole, and a read sees it as it was before or after a change of another process or registry; a read still waits its turn behind the changes already asked of its own registry, so it sees them, and it can wait as long as one of them waits for the lock. ES: Corre un cambio, su `load`, su cambio y su `save`, con un lock que respetan los otros procesos o registros sobre el mismo almacén; sin él, los cambios son exclusivos solo dentro de este registro. El registro espera que llame a `run` exactamente una vez, que devuelva lo que `run` devuelve o lance lo que lanza, y que libere el lock en todo camino: un `lock` que nunca termina detiene todos los cambios siguientes del registro, sin error. Las lecturas nunca toman el `lock`, así que el almacén debe reemplazar el libro entero, y una lectura lo ve como estaba antes o después de un cambio de otro proceso o registro; una lectura igual espera su turno detrás de los cambios ya pedidos a su propio registro, así los ve, y puede esperar tanto como uno de ellos espera por el lock. */
  readonly lock?: <T>(run: () => Promise<T>) => Promise<T>
}

/**
 * EN: First 12 hex characters of the SHA-256 of a CAF file, to tell apart two files for one range.
 * ES: Primeros 12 caracteres hexadecimales del SHA-256 de un archivo CAF, para distinguir dos archivos de un mismo rango.
 */
export const cafFingerprint = (xml: string): string => {
  const md = forge.md.sha256.create()
  md.update(xml, 'utf8')
  return md.digest().toHex().slice(0, 12)
}

/**
 * EN: A registry over a store. Calls run one after another inside this registry, each reading the ledger fresh; several
 * processes, or several registries on one store, need a store with a `lock` or a registry of their own that takes care
 * of it. Only the changes take the `lock`; a read keeps its turn, so it sees the changes asked before it.
 * ES: Un registro sobre un almacén. Las llamadas corren una tras otra dentro de este registro, cada una leyendo el libro
 * de nuevo; varios procesos, o varios registros sobre un almacén, necesitan un almacén con `lock` o un registro propio
 * que se haga cargo. Solo los cambios toman el `lock`; una lectura conserva su turno, así ve los cambios pedidos antes.
 * @param store EN: where the ledger lives. ES: dónde vive el libro.
 * @param now EN: clock. ES: reloj.
 */
export const createFolioRegistry = (store: FolioLedgerStore, now: () => Date = () => new Date()): FolioRegistry => {
  const queue = { tail: Promise.resolve() as Promise<unknown> }
  const exclusive = <T>(run: () => Promise<T>): Promise<T> => {
    const turn = queue.tail.then(run, run)
    queue.tail = turn
    return turn
  }
  const locked = store.lock ?? (<T>(run: () => Promise<T>) => run())
  const update = <T>(
    change: (ledger: FolioLedger, at: string) => { readonly ledger: FolioLedger; readonly value: T },
  ) =>
    exclusive(() =>
      locked(async () => {
        const { ledger, value } = change((await store.load()) ?? emptyLedger(), now().toISOString())
        await store.save(ledger)
        return value
      }),
    )
  const read = async (): Promise<FolioLedger> => (await store.load()) ?? emptyLedger()
  return {
    reserve: (scope, options) =>
      update((ledger, at) => {
        const reserved = reserveInLedger(ledger, scope, at, options)
        return { ledger: reserved.ledger, value: reserved.folio }
      }),
    markSent: (scope, folio, sent = {}) =>
      update((ledger, at) => ({ ledger: markSentInLedger(ledger, scope, folio, sent, at), value: undefined })),
    hold: (scope, folio, holder) =>
      update((ledger, at) => {
        const held = holdInLedger(ledger, scope, folio, holder, at)
        return { ledger: held.ledger, value: held.held }
      }),
    markAnnulled: (scope, folios) =>
      update((ledger, at) => ({ ledger: markAnnulledInLedger(ledger, scope, folios, at), value: undefined })),
    release: (scope, folios) =>
      update((ledger, at) => ({ ledger: releaseInLedger(ledger, scope, folios, at), value: undefined })),
    remaining: (scope) => exclusive(async () => remainingInLedger(await read(), scope)),
    stats: (query) => exclusive(async () => statsOfLedger(await read(), query)),
  }
}

/**
 * EN: A registry that lives in memory: for tests and short runs.
 * ES: Un registro que vive en memoria: para tests y corridas cortas.
 * @param now EN: clock. ES: reloj.
 */
export const createMemoryFolioRegistry = (now?: () => Date): FolioRegistry => {
  const box: { ledger: FolioLedger | null } = { ledger: null }
  return createFolioRegistry(
    {
      load: async () => box.ledger,
      save: async (ledger) => {
        box.ledger = ledger
      },
    },
    now,
  )
}
