/**
 * EN: dte-sdk root entry: documents, stamps, signatures and envelopes, the SII books, and the SII web services client
 * (seed and token, uploads, status queries, acceptance and claims). It runs anywhere and never mentions a `node:` module.
 * The Node adapters, the portal and the printed samples have their own entries: `dte-sdk/node`, `dte-sdk/portal` and
 * `dte-sdk/pdf`.
 * ES: Entrada raíz de dte-sdk: documentos, timbres, firmas y sobres, los libros del SII y el cliente de los servicios web
 * del SII (semilla y token, envíos, consultas de estado, aceptación y reclamos). Corre en cualquier parte y nunca menciona
 * un módulo `node:`. Los adaptadores de Node, el portal y las muestras impresas tienen sus propias entradas: `dte-sdk/node`,
 * `dte-sdk/portal` y `dte-sdk/pdf`.
 */
export { DteError, DTE_ERROR_CODES, errorCode, isDteError } from './errors'
export type { DteErrorCode, DteErrorDetails } from './errors'

export {
  DOCUMENT_TYPES,
  DOCUMENT_TYPE_VALUES,
  isDocumentType,
  isReceipt,
  isExemptType,
  isNote,
  isExport,
  requiresReceiver,
  isTransferable,
  documentTypeName,
} from './catalogs/document-types'
export type { DocumentType } from './catalogs/document-types'
export {
  ENVIRONMENTS,
  isEnvironment,
  REFERENCE_CODES,
  TRANSFER_TYPES,
  DISPATCH_TYPES,
  SERVICE_INDICATORS,
  EXPORT_SERVICE_INDICATORS,
  CURRENCIES,
  isCurrency,
  CHILEAN_PESO,
  PAYMENT_TERMS,
  PAYMENT_MEDIA,
  isPaymentMedium,
  RECEIPT_PAYMENT_MEDIA,
  isReceiptPaymentMedium,
  EXEMPT_INDICATORS,
  WITHHOLDING_TAX_CODES,
  VAT_RATE,
  SII_RUT,
  FINAL_CONSUMER_RUT,
  FOREIGN_RECEIVER_RUT,
  CERTIFICATION_KEY_ID,
} from './catalogs/codes'
export type {
  Environment,
  ReferenceCode,
  TransferType,
  DispatchType,
  ServiceIndicator,
  ExportServiceIndicator,
  Currency,
  PaymentTerms,
  PaymentMedium,
  ReceiptPaymentMedium,
  ExemptIndicator,
} from './catalogs/codes'
export { ADDITIONAL_TAXES, isAdditionalTaxCode } from './catalogs/additional-taxes'
export type { AdditionalTax, AdditionalTaxCode, AdditionalTaxKind } from './catalogs/additional-taxes'
export {
  REFERENCE_DOCUMENT_TYPES,
  isReferenceDocumentType,
  RECEIPT_REFERENCE_DOCUMENT_TYPES,
  isReceiptReferenceDocumentType,
} from './catalogs/reference-types'
export type { ReferenceDocumentType, ReceiptReferenceDocumentType } from './catalogs/reference-types'
export {
  SII_HOSTS,
  SOAP_ENDPOINTS,
  REST_ENDPOINTS,
  ASSIGNMENT_ENDPOINTS,
  CLAIM_WS_ENDPOINTS,
  CLAIM_WSDL_ENDPOINTS,
  UPLOAD_USER_AGENT,
} from './catalogs/endpoints'
export type { SoapEndpoints, RestEndpoints, AssignmentEndpoints } from './catalogs/endpoints'
export {
  classifyUploadStatus,
  uploadVerdict,
  uploadStatusMessage,
  isRetryableStatus,
  classifyDocumentStatus,
  documentStatusMessage,
  isTokenErrorStatus,
  uploadStatusChecks,
} from './catalogs/upload-status'
export type {
  UploadStatusClass,
  UploadVerdictCounts,
  UploadChannel,
  DocumentStatusClass,
  UploadStatusCheck,
  UploadStatusCheckBasis,
} from './catalogs/upload-status'
export { RECEPTION_STATUS, classifyReceptionStatus, receptionStatusMessage } from './catalogs/reception-status'
export type { ReceptionStatusClass } from './catalogs/reception-status'
export {
  CLAIM_ACTIONS,
  CLAIM_DOCUMENT_TYPES,
  CLAIM_EVENT_CODES,
  CLAIM_RESPONSE_CODES,
  claimResponseMessage,
  isClaimDocumentType,
  TRANSFERABILITY_CODES,
  transferabilityMessage,
} from './catalogs/claim-codes'
export type { ClaimAction, ClaimActionCode, ClaimDocumentType } from './catalogs/claim-codes'

export { toSiiRut, isSiiRut, splitSiiRut } from './model/rut'
export type { SiiRut } from './model/rut'
export type {
  Issuer,
  IssuerInput,
  ExportGuideIssuer,
  Receiver,
  ReceiverInput,
  ForeignReceiver,
  ItemCode,
  LineItem,
  LineItemInput,
  LineOtherCurrency,
  ShowTicket,
  WithholdingAgentLine,
  Withholding,
  AdditionalTaxInput,
  CommissionTotals,
  Totals,
  ReceiptReference,
  ReceiptReferenceInput,
  Reference,
  ReferenceInput,
  GlobalAdjustment,
  GlobalAdjustmentInput,
  CommissionLine,
  CommissionLineInput,
  Driver,
  Transport,
  TransportInput,
  WoodHandling,
  Customs,
  CustomsInput,
  PackageType,
  Payment,
  HeaderOptions,
  OtherCurrency,
  SubtotalInfo,
  Header,
  Document,
  DocumentInput,
  DocumentWarning,
} from './model/document'
export type {
  SiiDocumento,
  SiiEncabezado,
  SiiIdDoc,
  SiiMntPagos,
  SiiEmisor,
  SiiGuiaExport,
  SiiReceptor,
  SiiExtranjero,
  SiiTransporte,
  SiiAduana,
  SiiTipoBultos,
  SiiTotales,
  SiiOtraMoneda,
  SiiImptoReten,
  SiiComisionesTotales,
  SiiDetalle,
  SiiOtrMnda,
  SiiRetenedor,
  SiiCdgItem,
  SiiInfoTicket,
  SiiSubTotInfo,
  SiiDscRcgGlobal,
  SiiReferencia,
  SiiReferenciaBoleta,
  SiiManejoMadera,
  SiiComisiones,
} from './model/sii'
export { toSiiDocument, fromSiiDocument } from './model/codec'
export type { EnvelopeCover, EnvelopeCoverInput, EnvelopeSubtotal } from './model/cover'

export { sanitizeText, foldToAscii, truncateText, assertMaxLength } from './text/sanitize'
export { encodeLatin1, decodeLatin1 } from './text/latin1'
export { chileDate, chileTimestamp, chileDateTimeParts, toIsoDate, isIsoDate } from './time/chile'
export type { ChileDateTimeParts } from './time/chile'
export { calculateLineAmount, calculateTotals } from './totals/calculate'
export type { LineAmountInput, LineAmount, TotalsOptions } from './totals/calculate'
export { calculateExportLineAmount, calculateExportTotals, convertToPesos } from './totals/export'
export type { ExportLineAmountInput, ExportLineAmount, ExportTotalsOptions } from './totals/export'

export { createDocument, FIELD_LIMITS, findTextProblems } from './document/create'
export type { CreateDocumentOptions, TextProblem, TextProblems } from './document/create'
export { buildDocumentXml, documentElementName } from './document/build-xml'
export type { BuildDocumentXmlOptions } from './document/build-xml'
export { signDocument, verifyDocumentSignature } from './document/sign'
export type { SignedDocument } from './document/sign'
export { issueDocument } from './document/issue'
export type { IssueDocumentInput } from './document/issue'
export { verifyReceivedDocuments } from './document/verify-received'
export { readReceivedEnvelope } from './document/received-envelope'
export type { ReceivedEnvelope, ReceivedEnvelopeDocument } from './document/received-envelope'
export {
  createReceptionAnswer,
  createResultAnswer,
  createGoodsReceipts,
  documentKey,
  ENVELOPE_RECEPTION_STATES,
  DOCUMENT_RECEPTION_STATES,
  COMMERCIAL_RESULT_STATES,
} from './document/answer'
export type {
  EnvelopeReceptionState,
  DocumentReceptionState,
  CommercialResultState,
  AnswerContact,
  AnswerInput,
  DocumentDecisions,
  EnvelopeReceptionDecision,
  DocumentReceptionDecision,
  CommercialResultDecision,
  GoodsReceiptDecision,
  ReceptionAnswerInput,
  ResultAnswerInput,
  GoodsReceiptsInput,
} from './document/answer'
export {
  ASSIGNABLE_DOCUMENT_TYPES,
  MAX_ASSIGNMENTS,
  isAssignableDocumentType,
  unstable_createAssignment,
  unstable_createReassignment,
} from './assignment/build'
export type {
  AssignableDocumentType,
  AssignmentCertificate,
  AssignmentParty,
  AssignmentSigner,
  Assignor,
  AssignmentContact,
  AssignmentTerms,
  AssignmentInput,
  ReassignmentInput,
} from './assignment/build'
export { unstable_verifyAssignment } from './assignment/read'
export type { AssignmentVerification } from './assignment/read'
export type {
  VerifyReceivedDocumentsOptions,
  ReceivedDocumentsVerification,
  ReceivedDocument,
  ReceivedSignatureCheck,
  ReceivedSigner,
  ReceivedTedCheck,
  ReceivedCafCheck,
  TedMismatch,
  CafMismatch,
} from './document/verify-received'

export { buildXml } from './xml/build'
export { parseXml, parseXmlWithoutNamespaces, extractTagContent, decodeXmlEntities } from './xml/parse'
export type { ParsedXml } from './xml/parse'
export { escapeXmlText, escapeXmlAttribute } from './xml/escape'
export { wrapBase64, formatBase64Columns } from './xml/format'

export { sha1Base64 } from './crypto/digest'
export type { TextEncoding } from './crypto/digest'
export {
  rsaSha1SignBase64,
  rsaSha1VerifyBase64,
  rsaPublicKeyParts,
  rsaPublicKeyPartsFromCertificatePem,
  rsaSigningEngine,
} from './crypto/rsa'
export type { RsaPublicKeyParts, RsaSigningEngine } from './crypto/rsa'
export { parseCertificatePem, certificateBase64 } from './crypto/x509'
export type { ParsedCertificate } from './crypto/x509'

export { isCertificateExpired, daysUntilExpiry } from './certificate/certificate'
export type { Certificate, LoadCertificateOptions } from './certificate/certificate'
export { loadCertificateFromPem } from './certificate/pem'
export type { PemCertificateInput } from './certificate/pem'
export { loadCertificateFromPkcs12 } from './certificate/pkcs12'

export { parseCaf } from './caf/parse'
export type { Caf } from './caf/parse'
export { cafExpiresAt, isCafExpired, isFolioInRange, assertFolioInRange, availableFolios } from './caf/validity'
export { signWithCaf, verifyWithCaf } from './caf/sign'
export { SII_CAF_KEYS, cafEnvironment, verifyCafSignature } from './caf/sii-signature'
export type { SiiCafKeys, CafSignatureOptions, VerificationStatus } from './caf/sii-signature'

export { stampDocument, verifyTed, buildDdString, buildTedXml, tedText } from './ted/build'
export type { Ted, StampedDocument, StampOptions } from './ted/build'
export {
  buildSignedInfo,
  buildSignatureXml,
  signEnveloped,
  signRootElement,
  verifyEnveloped,
} from './signature/xmldsig'
export type { XmlSignature, SignEnvelopedInput, SignRootElementInput, SignatureVerification } from './signature/xmldsig'

export { createEnvelope, generateSetId } from './envelope/create'
export type { Envelope, EnvelopeKind, CreateEnvelopeInput } from './envelope/create'
export { buildEnvelopeXml, envelopeRootName } from './envelope/build-xml'
export { signEnvelope, verifyEnvelopeSignature } from './envelope/sign'
export type { SignedEnvelope } from './envelope/sign'
export { verifyTransmittedEnvelope } from './envelope/verify-transmitted'
export type { TransmittedDocumentCheck, TransmittedEnvelopeVerification } from './envelope/verify-transmitted'

export {
  BOOK_OPERATIONS,
  BOOK_KINDS,
  BOOK_SUBMISSIONS,
  BOOK_DOCUMENT_TYPES,
  isBookDocumentType,
  SUMMARY_ONLY_DOCUMENT_TYPES,
  NON_RECOVERABLE_VAT_CODES,
  GUIDE_TRANSFER_TYPES,
  GUIDE_VOID_CODES,
} from './catalogs/book-codes'
export type {
  BookOperation,
  BookKind,
  BookSubmission,
  BookAdjustment,
  BookDocumentType,
  NonRecoverableVatCode,
  GuideTransferType,
  GuideVoidCode,
} from './catalogs/book-codes'
export type {
  BookCoverInput,
  BookCover,
  PurchaseSalesCoverInput,
  PurchaseSalesCover,
  BookNonRecoverableVat,
  BookOtherTax,
  BookForeignReceiver,
  BookSettlementInput,
  BookTaxKind,
  BookEntryInput,
  BookEntry,
  BookTotalMismatch,
  BookWarning,
  BookNonRecoverableVatTotal,
  BookOtherTaxTotal,
  BookSettlementTotals,
  BookTotals,
  BookTotalsInput,
  PurchaseSalesBookInput,
  PurchaseSalesBook,
  GuideBookCoverInput,
  GuideBookCover,
  GuideEntryInput,
  GuideEntry,
  GuideTransferTotal,
  GuideTotals,
  GuideBookInput,
  GuideBook,
  FolioConsumptionCoverInput,
  FolioConsumptionCover,
  FolioConsumptionType,
  FolioConsumptionEntry,
  VoidedFolio,
  FolioRange,
  FolioConsumptionSummary,
  FolioConsumptionInput,
  FolioConsumption,
} from './model/book'
export type {
  SiiCaratulaLibro,
  SiiTotIVANoRec,
  SiiTotOtrosImp,
  SiiTotLiquidaciones,
  SiiTotalesSegmento,
  SiiTotalesPeriodo,
  SiiDetalleLibro,
  SiiEnvioLibro,
  SiiCaratulaLibroGuia,
  SiiResumenLibroGuia,
  SiiDetalleLibroGuia,
  SiiEnvioLibroGuia,
  SiiCaratulaConsumoFolios,
  SiiResumenConsumoFolios,
  SiiDocumentoConsumoFolios,
} from './model/sii-book'
export { toSiiPurchaseSalesBook, toSiiGuideBook, toSiiFolioConsumption } from './model/book-codec'
export { accumulateBookTotals } from './books/totals'
export {
  createPurchaseSalesBook,
  buildPurchaseSalesBookXml,
  signPurchaseSalesBook,
  verifyPurchaseSalesBookSignature,
} from './books/purchase-sales'
export type { SignedPurchaseSalesBook } from './books/purchase-sales'
export {
  createGuideBook,
  buildGuideBookXml,
  signGuideBook,
  verifyGuideBookSignature,
  accumulateGuideTotals,
} from './books/guide'
export type { SignedGuideBook } from './books/guide'
export {
  createFolioConsumption,
  buildFolioConsumptionXml,
  signFolioConsumption,
  verifyFolioConsumptionSignature,
  compactFolioRanges,
} from './books/folio-consumption'
export type { SignedFolioConsumption } from './books/folio-consumption'
export { bookEntryFromDocument, guideEntryFromDocument, folioConsumptionEntryFromDocument } from './books/from-document'
export type { BookEntryFromDocumentOptions } from './books/from-document'

export { silentLogger } from './sii/logger'
export type { Logger, LogFn, LogContext } from './sii/logger'
export { tokenCacheKey, createMemoryTokenCache } from './sii/token-cache'
export type { TokenChannel, CachedToken, TokenCache } from './sii/token-cache'
export { DEFAULT_RETRY_POLICY, isRetryableError } from './sii/retry'
export type { RetryPolicy, RetryOptions } from './sii/retry'
export { createFetchTransport } from './sii/transport'
export type { HttpMethod, HttpRequest, HttpResponse, HttpTransport, BodyEncoding, FetchLike } from './sii/transport'
export { redactExchange, createMemoryCapture } from './sii/capture'
export type {
  HttpChannel,
  HttpExchange,
  HttpExchangeRequest,
  HttpExchangeResponse,
  HttpExchangeError,
  HttpCapture,
} from './sii/capture'
export { createMemoryUploadArchive } from './sii/archive'
export type { UploadKind, UploadRecord, UploadArchive } from './sii/archive'
export { createSiiClient } from './sii/client'
export type { SiiClient, SiiClientOptions, SiiTimeouts, SiiEndpoints, CallOverrides, SleepFn } from './sii/client'
export { buildSoapEnvelope, parseSoapResponse } from './sii/soap'
export type { SoapParam, SoapEnvelopeInput, SoapFault, SoapResponse } from './sii/soap'
export { buildMultipartBody } from './sii/multipart'
export type { MultipartField, MultipartFile, MultipartBodyInput } from './sii/multipart'
export { getSeed, signSeed, getToken, invalidateToken } from './sii/auth'
export { uploadEnvelope, uploadBook, uploadFolioConsumption } from './sii/upload'
export type {
  UploadReceipt,
  UploadableEnvelope,
  UploadEnvelopeInput,
  UploadXmlInput,
  UploadCheck,
  UploadCheckFile,
  ReceptionOutcome,
} from './sii/upload'
export { queryUploadStatus, waitForUploadStatus, queryDocumentStatus, folioReceived } from './sii/status'
export type {
  UploadStatus,
  UploadStatusCounts,
  UploadStatusTypeCounts,
  UploadStatusDocument,
  UploadStatusDocumentError,
  QueryUploadStatusInput,
  WaitForUploadStatusInput,
  DocumentStatus,
  QueryDocumentStatusInput,
  FolioReceivedInput,
} from './sii/status'
export {
  registerClaim,
  listClaimEvents,
  queryTransferable,
  queryReceptionDate,
  receiverStatus,
  receiverAnswer,
} from './sii/claims'
export type {
  ClaimDocumentInput,
  RegisterClaimInput,
  ClaimResult,
  ClaimEvent,
  ClaimEventsResult,
  TransferabilityResult,
  ReceptionDateResult,
  ReceiverStatus,
  ReceiverStatusResult,
  ReceiverAnswer,
  ReceiverAnswerResult,
} from './sii/claims'
export {
  unstable_uploadAssignment,
  unstable_queryAssignmentUploadStatus,
  unstable_queryAssignmentState,
  unstable_queryRelatedAssignmentState,
} from './sii/assignment'
export type {
  AssignmentUploadInput,
  AssignmentUploadStatusInput,
  AssignmentUploadStatus,
  AssignmentUploadStatusClass,
  AssignedDocumentQuery,
  AssignmentStateInput,
  RelatedAssignmentStateInput,
  AssignmentState,
} from './sii/assignment'
export { queryAuthorizedIssuer } from './sii/issuer-registry'
export type { AuthorizedIssuer, IssuerRegistryClient } from './sii/issuer-registry'
export type { AuthorizedDocumentType, IssuerRegistryEntry } from './portal/pages/issuer-registry'
