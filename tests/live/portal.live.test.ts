import { readFileSync } from 'node:fs'
import { loadCertificateFromPkcs12 } from '../../src/certificate/pkcs12'
import { isDteError } from '../../src/errors'
import { createPortalClient } from '../../src/portal/client'
import { listAccreditationDocuments, unstable_fetchActivityVerification } from '../../src/portal/activity-verification'
import { fetchCompanyResolution, fetchTaxpayerData } from '../../src/portal/company'
import { listFolioRanges } from '../../src/portal/annulment'
import { downloadMipymeBackup } from '../../src/portal/backup'
import { unstable_listReceivedFeeReceipts } from '../../src/portal/fee-receipts'
import { isSiiRut } from '../../src/model/rut'
import { chileDate } from '../../src/time/chile'
import { fetchRegisterSummary, listPeriodDocuments, listPurchaseTypes } from '../../src/portal/rcv'
import { closePortalSession, openPortalSession } from '../../src/portal/session'
import { listStampableTypes, queryFolioQuota } from '../../src/portal/stamping'

/**
 * Live smoke against the SII portal. Never runs in CI: it needs a real certificate enabled as a login method at sii.cl.
 *   SII_LIVE=1 SII_CERT_PFX=/path/to/cert.pfx SII_CERT_PASSWORD=… SII_COMPANY_RUT=… npx jest tests/live/portal
 * It only reads: nothing here stamps or annuls, because those spend folios and quota, and nothing changes the register.
 * The MIPYME backup, the activity verification and the received fee receipts read production even from this
 * certification client. Nothing from here is committed.
 */
const env = process.env
const enabled =
  env.SII_LIVE === '1' &&
  env.SII_CERT_PFX !== undefined &&
  env.SII_CERT_PASSWORD !== undefined &&
  env.SII_COMPANY_RUT !== undefined
const guarded = enabled ? describe : describe.skip

// A refusal is an answer: a company not yet enrolled as an issuer gets one, and that says nothing about the client.
const answered = async (call: Promise<unknown>): Promise<void> => {
  await expect(
    call.catch((error: unknown) => {
      if (isDteError(error) && error.code === 'SII_PORTAL_REJECTED') return error.details.rejection
      throw error
    }),
  ).resolves.toBeDefined()
}

guarded('live: portal', () => {
  const certificate = enabled
    ? loadCertificateFromPkcs12(new Uint8Array(readFileSync(env.SII_CERT_PFX!)), env.SII_CERT_PASSWORD!)
    : null
  const portal = enabled
    ? createPortalClient({ environment: 'certification', certificate: certificate!, companyRut: env.SII_COMPANY_RUT })
    : null

  afterAll(() => closePortalSession(portal!))

  test('login', async () => {
    await expect(openPortalSession(portal!)).resolves.toMatchObject({ reused: false })
  }, 120000)

  test('company data', async () => {
    await answered(fetchCompanyResolution(portal!))
    await expect(fetchTaxpayerData(portal!)).resolves.toBeDefined()
  }, 120000)

  test('folios, read only', async () => {
    await answered(listStampableTypes(portal!))
    await answered(queryFolioQuota(portal!, { type: 33 }))
    await answered(listFolioRanges(portal!, { type: 33 }))
  }, 120000)

  test('RCV, read only', async () => {
    const period = new Date().toISOString().slice(0, 7)
    await answered(listPeriodDocuments(portal!, { period }))
    await answered(listPeriodDocuments(portal!, { period, direction: 'received' }))
    await answered(fetchRegisterSummary(portal!, { period, operation: 'purchase' }))
    await answered(listPurchaseTypes(portal!))
  }, 120000)

  test('MIPYME backup of one day, keeping nothing', async () => {
    const day = new Date(Date.now() - 86400000).toISOString().slice(0, 10)
    await answered(downloadMipymeBackup(portal!, { from: day, to: day, onChunk: () => undefined }))
  }, 120000)

  test('activity verification and its documents, read only, on production', async () => {
    await answered(unstable_fetchActivityVerification(portal!))
    await expect(listAccreditationDocuments(portal!)).resolves.not.toHaveLength(0)
  }, 120000)

  // The report is the one of the taxpayer the menu names for the session, which with a certificate has not been seen,
  // so this asks with no company named, over the same session. The month is Chile's, not UTC's.
  test('received fee receipts of this month, of the session taxpayer, read only, on production', async () => {
    const own = createPortalClient({
      environment: 'certification',
      certificate: certificate!,
      sessionCache: portal!.sessionCache,
      lock: portal!.lock,
    })
    const period = chileDate().slice(0, 7)
    const result = await unstable_listReceivedFeeReceipts(own, { period })
    expect(result.period).toBe(period)
    expect(isSiiRut(result.receiverRut)).toBe(true)
    expect(Array.isArray(result.receipts)).toBe(true)
  }, 120000)

  test('a closed session logs in again on demand', async () => {
    await closePortalSession(portal!)
    await expect(fetchTaxpayerData(portal!)).resolves.toBeDefined()
  }, 120000)
})
