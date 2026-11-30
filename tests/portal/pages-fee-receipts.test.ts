import {
  declaresScriptValues,
  feeReceiptMenuTaxpayer,
  nextReportPageForm,
  readMonthlyReport,
  type MonthlyReport,
  type MonthlyReportReading,
} from '../../src/portal/pages/fee-receipts'
import { capturedPage } from '../support/captured-pages'
import { feeMenuPage, feeReportPage, feeRow, feeRows } from '../support/fee-receipt-pages'
import { page } from '../support/portal-pages'

const report = (reading: MonthlyReportReading): MonthlyReport => {
  if (reading.kind !== 'report') throw new Error(`not a report: ${JSON.stringify(reading)}`)
  return reading.report
}

const failureOf = (html: string): unknown => {
  const reading = readMonthlyReport(html)
  return reading.kind === 'unreadable' ? reading.failure : reading.kind
}

describe('feeReceiptMenuTaxpayer', () => {
  test('the taxpayer of the session, from the head of the menu', () => {
    expect(feeReceiptMenuTaxpayer(feeMenuPage())).toBe('76543210-3')
    expect(feeReceiptMenuTaxpayer(feeMenuPage('14625621', 'k'))).toBe('14625621-K')
  })

  test('the menu as the SII serves it loads the sign-in scripts, and is still the menu', () => {
    const menu = feeMenuPage()
    expect(menu).toContain('Autenticaci')
    expect(menu).toContain('cgi_AUT2000')
    expect(feeReceiptMenuTaxpayer(menu)).toBe('76543210-3')
  })

  test('the RUT of the menu, its body trimmed', () => {
    expect(feeReceiptMenuTaxpayer(feeMenuPage(' 76543210 ', ' 3 '))).toBe('76543210-3')
  })

  test.each([
    ['a page without the block', page('<p>Ingrese su clave</p>')],
    ['a block without the check digit', feeMenuPage().replace(/xml_values\['dv_arrastre'\].*\n/, '')],
    ['a RUT that does not check', feeMenuPage('76543210', '4')],
    ['a RUT that is not digits', feeMenuPage('7654.3210', '3')],
    // rut.ts drops leading zeros, so nine digits would pass it.
    ['a body of nine digits', feeMenuPage('012345678', '5')],
    ['a value it cannot read', feeMenuPage().replace(`= 2026;`, '= anio();')],
  ])('%s is not the menu', (_name, html) => {
    expect(feeReceiptMenuTaxpayer(html)).toBeNull()
  })
})

describe('declaresScriptValues', () => {
  test('the two pages of the application declare xml_values', () => {
    expect(declaresScriptValues(feeMenuPage())).toBe(true)
    expect(declaresScriptValues(feeReportPage())).toBe(true)
    expect(declaresScriptValues(feeMenuPage().replace(/xml_values\['dv_arrastre'\].*\n/, ''))).toBe(true)
  })

  test.each([
    ['a sign-in page', page('<p>Ingrese su clave</p>')],
    ['a mention that does not start a line', page('<script>x = 1; var xml_values = new Array();</script>')],
    ['another variable', page('<script>\nvar xml_valuesX = 1;\n</script>')],
  ])('%s does not', (_name, html) => {
    expect(declaresScriptValues(html)).toBe(false)
  })

  test('a declaration after blanks, with carriage returns', () => {
    expect(declaresScriptValues('<script>\r \tvar  xml_values = new Array();\r</script>')).toBe(true)
  })
})

describe('readMonthlyReport', () => {
  test('the empty month as the SII served it', () => {
    expect(readMonthlyReport(capturedPage('TMBCOC_InformeMensualBheRec'))).toEqual({
      kind: 'report',
      report: {
        year: 2026,
        month: 11,
        taxpayer: '76543210-3',
        taxpayerName: 'COMERCIAL ANDINA SPA',
        page: 1,
        total: 0,
        receipts: [],
        values: expect.any(Object),
      },
    })
  })

  test('a month with receipts of different states, every field read', () => {
    const rows = [
      feeRow(),
      feeRow({
        nroboleta: '7',
        rutemisor: '11111111',
        dvemisor: '1',
        nombre_emisor: '  ASESORES DEL SUR LIMITADA ',
        fecha_boleta: '28-10-2026',
        totalhonorarios: '1200000',
        honorariosliquidos: '1017000',
        retencion_receptor: '183000',
        es_soc_profesional: ' si ',
        cod_comuna: '05101',
        estado: 'S',
        fechaanulacion: '02/11/2026',
        codigobarras: 'QW98ER76TY54UI32OP10',
      }),
      feeRow({
        nroboleta: '3',
        rutemisor: '14625621',
        dvemisor: 'k',
        nombre_emisor: 'ANA LUISA PEREZ',
        fecha_boleta: '30.11.2026',
        totalhonorarios: '0',
        honorariosliquidos: '0',
        retencion_receptor: '0',
        es_soc_profesional: 'No',
        estado: 'V',
        fechaanulacion: '15/11/2026',
        codigobarras: 'MN00BV11CX22ZL33KJ44',
      }),
    ]
    expect(report(readMonthlyReport(feeReportPage({ rows }))).receipts).toEqual([
      {
        number: 41,
        date: '2026-11-05',
        issuerRut: '12345678-5',
        issuerName: 'PEDRO SOTO ROJAS',
        professionalPartnership: false,
        grossAmount: 500000,
        withheldAmount: 76250,
        paidAmount: 423750,
        status: 'valid',
        statusCode: 'N',
        statusDate: null,
        statusDateText: null,
        barcode: 'AB12CD34EF56GH78IJ90',
        communeCode: '13101',
      },
      {
        number: 7,
        date: '2026-10-28',
        issuerRut: '11111111-1',
        issuerName: 'ASESORES DEL SUR LIMITADA',
        professionalPartnership: true,
        grossAmount: 1200000,
        withheldAmount: 183000,
        paidAmount: 1017000,
        status: 'annulled',
        statusCode: 'S',
        statusDate: '2026-11-02',
        statusDateText: '02/11/2026',
        barcode: 'QW98ER76TY54UI32OP10',
        communeCode: '05101',
      },
      {
        number: 3,
        date: '2026-11-30',
        issuerRut: '14625621-K',
        issuerName: 'ANA LUISA PEREZ',
        professionalPartnership: false,
        grossAmount: 0,
        withheldAmount: 0,
        paidAmount: 0,
        status: 'annulmentPending',
        statusCode: 'V',
        statusDate: '2026-11-15',
        statusDateText: '15/11/2026',
        barcode: 'MN00BV11CX22ZL33KJ44',
        communeCode: '13101',
      },
    ])
  })

  test('the page, its total and its taxpayer', () => {
    const read = report(
      readMonthlyReport(feeReportPage({ year: '2025', month: '03', page: 2, total: 150, rows: feeRows(50, 101) })),
    )
    expect([read.year, read.month, read.page, read.total, read.receipts.length]).toEqual([2025, 3, 2, 150, 50])
    expect(read.receipts[0].number).toBe(101)
  })

  test('amounts with their first argument in single quotes', () => {
    const [receipt] = report(readMonthlyReport(feeReportPage({ rows: [feeRow()], style: { quote: "'" } }))).receipts
    expect([receipt.grossAmount, receipt.withheldAmount, receipt.paidAmount]).toEqual([500000, 76250, 423750])
  })

  test('an amount and a number written as bare integers', () => {
    const html = feeReportPage({ rows: [feeRow()], style: { raw: { field: 'totalhonorarios', rhs: '500000' } } })
    expect(report(readMonthlyReport(html)).receipts[0].grossAmount).toBe(500000)
  })

  test.each([
    ['N', 'valid'],
    ['S', 'annulled'],
    ['V', 'annulmentPending'],
    ['R', 'observedByReceiver'],
    ['U', 'observedAtOffice'],
    ['X', 'unknown'],
    ['', 'unknown'],
    ['n', 'unknown'],
    ['constructor', 'unknown'],
  ])('the state %j is %s, with its code as written', (code, status) => {
    const [receipt] = report(
      readMonthlyReport(feeReportPage({ rows: [feeRow({ estado: code, fechaanulacion: '01/11/2026' })] })),
    ).receipts
    expect([receipt.status, receipt.statusCode]).toEqual([status, code])
  })

  test("the renderer's expressions are not rows", () => {
    const template = capturedPage('TMBCOC_InformeMensualBheRec')
    // The page's own body script reads every field with `'+i` keys, some of them at the start of a line.
    expect(template).toContain("arr_informe_mensual['nroboleta_'+i]")
    const extra = template.replace(
      'CantidadFilas=0;',
      "CantidadFilas=0;\narr_informe_mensual['nroboleta_'+i] = \"9\";\nxml_values['total_'+i] = algo();",
    )
    expect(report(readMonthlyReport(extra)).receipts).toEqual([])
  })

  test('a statement not at the start of a line is not one', () => {
    const html = feeReportPage({ rows: [feeRow()] }).replace(
      '</SCRIPT>',
      'i = 1; arr_informe_mensual[\'nroboleta_1\'] = "99";\n</SCRIPT>',
    )
    expect(report(readMonthlyReport(html)).receipts[0].number).toBe(41)
  })

  test('a later statement replaces an earlier one, in document order', () => {
    const html = feeReportPage({ rows: [feeRow()] }).replace(
      '</SCRIPT>',
      'arr_informe_mensual[\'nroboleta_1\'] = "42";\n</SCRIPT>',
    )
    expect(report(readMonthlyReport(html)).receipts[0].number).toBe(42)
  })

  test('fields the library does not know are ignored', () => {
    const html = feeReportPage({ rows: [feeRow()] }).replace(
      'CantidadFilas=1;',
      "CantidadFilas=1;\narr_informe_mensual['otro_campo_1'] = \"x\";\nxml_values['otro'] = 3;",
    )
    expect(report(readMonthlyReport(html)).receipts).toHaveLength(1)
  })

  test('statements with carriage returns and without a semicolon', () => {
    const html = feeReportPage({ rows: [feeRow()] })
      .replace('xml_values[\'cant_boletas\']              = "1";', 'xml_values[\'cant_boletas\'] = "1"')
      .replace(/\n/g, '\r\n')
    expect(report(readMonthlyReport(html)).receipts).toHaveLength(1)
  })

  test('the name of the taxpayer, trimmed of the blank the field shows inside its quotes', () => {
    expect(report(readMonthlyReport(feeReportPage({ name: 'COMERCIAL ANDINA SPA ' }))).taxpayerName).toBe(
      'COMERCIAL ANDINA SPA',
    )
  })

  test('an issuer RUT whose body comes with blanks', () => {
    const html = feeReportPage({ rows: [feeRow({ rutemisor: ' 12345678 ', dvemisor: ' 5' })] })
    expect(report(readMonthlyReport(html)).receipts[0].issuerRut).toBe('12345678-5')
  })

  test('a page whose lines end in a lone carriage return', () => {
    const html = feeReportPage({ rows: feeRows(2) }).replace(/\n/g, '\r')
    expect(report(readMonthlyReport(html)).receipts.map((receipt) => receipt.number)).toEqual([1, 2])
  })

  describe('a status date', () => {
    test.each([
      [' ', null, null],
      ['', null, null],
      ['02/11/2026', '2026-11-02', '02/11/2026'],
      [' 02-11-2026 ', '2026-11-02', '02-11-2026'],
      ['2026-11-02', null, '2026-11-02'],
      ['30/02/2026', null, '30/02/2026'],
      ['02/11/2026 10:15', null, '02/11/2026 10:15'],
    ])('%j reads as %j, with its text %j', (written, date, text) => {
      const [receipt] = report(
        readMonthlyReport(feeReportPage({ rows: [feeRow({ estado: 'S', fechaanulacion: written })] })),
      ).receipts
      expect([receipt.statusDate, receipt.statusDateText]).toEqual([date, text])
    })
  })

  describe('strings', () => {
    test.each([
      ['\\"', '"'],
      ["\\'", "'"],
      ['\\\\', '\\'],
      ['\\/', '/'],
    ])('the escape %s is %s', (escape, character) => {
      const html = feeReportPage({ rows: [feeRow({ nombre_emisor: `PEDRO ${escape} SOTO` })] })
      expect(report(readMonthlyReport(html)).receipts[0].issuerName).toBe(`PEDRO ${character} SOTO`)
    })

    test('a name with an apostrophe, a semicolon, an equals sign and an ampersand', () => {
      const html = feeReportPage({ rows: [feeRow({ nombre_emisor: "O'HIGGINS; NORTE=SUR & CIA." })] })
      expect(report(readMonthlyReport(html)).receipts[0].issuerName).toBe("O'HIGGINS; NORTE=SUR & CIA.")
    })

    test('text is given as the statement holds it, entities included', () => {
      const html = feeReportPage({ rows: [feeRow({ nombre_emisor: 'SOTO &amp; ROJAS' })] })
      expect(report(readMonthlyReport(html)).receipts[0].issuerName).toBe('SOTO &amp; ROJAS')
    })
  })

  describe('long lines', () => {
    const BLANKS = ' '.repeat(200000)

    test('a statement with blanks that do not end the line is refused', () => {
      const html = feeReportPage({ rows: [feeRow()] }).replace(
        'xml_values[\'cant_boletas\']              = "1";',
        `xml_values['cant_boletas'] = "1"${BLANKS}x;`,
      )
      expect(failureOf(html)).toEqual({ reason: 'unreadableStatement', field: 'cant_boletas' })
    })

    test('a statement with blanks before and after its semicolon reads', () => {
      const html = feeReportPage({ rows: [feeRow()] }).replace(
        'xml_values[\'cant_boletas\']              = "1";',
        `xml_values['cant_boletas'] =${BLANKS}"1"${BLANKS};${BLANKS}`,
      )
      expect(report(readMonthlyReport(html)).receipts).toHaveLength(1)
    })

    test('a row count with blanks that do not end the line is refused', () => {
      const html = feeReportPage({ rows: [feeRow()] }).replace('CantidadFilas=1;', `CantidadFilas=1${BLANKS}x;`)
      expect(failureOf(html)).toEqual({ reason: 'invalidField', field: 'CantidadFilas' })
    })

    test('a row count with blanks around it reads', () => {
      const html = feeReportPage({ rows: [feeRow()] }).replace(
        'CantidadFilas=1;',
        `CantidadFilas${BLANKS}=${BLANKS}1${BLANKS};${BLANKS}`,
      )
      expect(report(readMonthlyReport(html)).receipts).toHaveLength(1)
    })

    test('a name with blanks inside its quotes reads, the blanks kept', () => {
      const html = feeReportPage({ rows: [feeRow({ nombre_emisor: `PEDRO${BLANKS}SOTO` })] })
      expect(report(readMonthlyReport(html)).receipts[0].issuerName).toBe(`PEDRO${BLANKS}SOTO`)
    })

    test('a name followed by blanks reads', () => {
      const html = feeReportPage({
        rows: [feeRow()],
        style: { raw: { field: 'nombre_emisor', rhs: `"PEDRO"${BLANKS}` } },
      })
      expect(report(readMonthlyReport(html)).receipts[0].issuerName).toBe('PEDRO')
    })

    test('a name followed by blanks and something else is refused', () => {
      const html = feeReportPage({
        rows: [feeRow()],
        style: { raw: { field: 'nombre_emisor', rhs: `"PEDRO"${BLANKS}x` } },
      })
      expect(failureOf(html)).toEqual({ reason: 'unreadableStatement', field: 'nombre_emisor_1' })
    })
  })

  describe('indented statements', () => {
    test('a statement of each map read after blanks', () => {
      const html = feeReportPage({ rows: [feeRow()] }).replace(
        '</SCRIPT>',
        ' \t xml_values[\'nombre_contribuyente\'] = "OTRA SPA";\n\t arr_informe_mensual[\'nroboleta_1\'] = "42";\n</SCRIPT>',
      )
      const read = report(readMonthlyReport(html))
      expect([read.taxpayerName, read.receipts[0].number]).toEqual(['OTRA SPA', 42])
    })

    test('a row count read after blanks', () => {
      const html = feeReportPage({ rows: feeRows(2) }).replace('CantidadFilas=2;', ' \t CantidadFilas=2;')
      expect(report(readMonthlyReport(html)).receipts).toHaveLength(2)
    })

    test('the report told by its year and month read after blanks', () => {
      const html = feeReportPage({ rows: [feeRow()] })
        .replace(/^xml_values\['anio_consulta'\]/m, " \t xml_values['anio_consulta']")
        .replace(/^xml_values\['mes_consulta'\]/m, "\t xml_values['mes_consulta']")
      expect(html).toContain(" \t xml_values['anio_consulta']")
      expect(html).toContain("\t xml_values['mes_consulta']")
      expect(report(readMonthlyReport(html)).receipts).toHaveLength(1)
    })
  })

  test('a name with Ñ and an accent', () => {
    const html = feeReportPage({ rows: [feeRow({ nombre_emisor: 'JOSÉ MUÑOZ' })], name: 'PEÑALOLÉN ASESORÍAS SPA' })
    const read = report(readMonthlyReport(html))
    expect([read.taxpayerName, read.receipts[0].issuerName]).toEqual(['PEÑALOLÉN ASESORÍAS SPA', 'JOSÉ MUÑOZ'])
  })

  describe('what is not the report', () => {
    test.each([
      ['a login page', page('<p>Ingrese su clave</p>')],
      ['the menu', feeMenuPage()],
      ['a page without the month', feeReportPage().replace(/xml_values\['mes_consulta'\].*\n/, '')],
      ['a page without the year', feeReportPage().replace(/xml_values\['anio_consulta'\].*\n/, '')],
      ['a page without the rows', feeReportPage().replace('var arr_informe_mensual = new Array();', '')],
      [
        'a page that declares a longer name than the rows',
        feeReportPage().replace('var arr_informe_mensual = new Array();', 'var arr_informe_mensualX = new Array();'),
      ],
    ])('%s', (_name, html) => {
      expect(readMonthlyReport(html)).toEqual({ kind: 'notReport' })
    })
  })

  describe('a report that cannot be read', () => {
    test.each([
      ['a string with a newline escape', `"PEDRO \\n SOTO"`],
      ['a string with a hexadecimal escape', `"PEDRO \\x41 SOTO"`],
      ['a string with a unicode escape', `"PEDRO \\u0041 SOTO"`],
      ['a string whose last quote is escaped', `"PEDRO\\"`],
      ['a string with a quote inside', `"PEDRO "EL" SOTO"`],
      ['a string that never closes', `"PEDRO`],
      ['a string followed by more', `"PEDRO"x`],
      ['a string with two semicolons', `"PEDRO";`],
      ['a variable', 'nombre'],
      ['a call to another function', 'unescape("PEDRO")'],
      ['formatMiles of no digits', `formatMiles("",'.')`],
      ['formatMiles of a variable', `formatMiles(monto,'.')`],
      ['an expression', '"PEDRO" + " SOTO"'],
      ['a negative number', '-5'],
      ['nothing', ''],
    ])('a right-hand side that is %s', (_name, rhs) => {
      const html = feeReportPage({ rows: [feeRow()], style: { raw: { field: 'nombre_emisor', rhs } } })
      expect(failureOf(html)).toEqual({ reason: 'unreadableStatement', field: 'nombre_emisor_1' })
    })

    test('a statement followed by anything', () => {
      const html = feeReportPage({ rows: [feeRow()] }).replace(
        'xml_values[\'cant_boletas\']              = "1";',
        'xml_values[\'cant_boletas\']              = "1"; // uno',
      )
      expect(failureOf(html)).toEqual({ reason: 'unreadableStatement', field: 'cant_boletas' })
    })

    test.each([
      ["xml_values['cant_boletas'] -= 1;"],
      ['xml_values[\'cant_boletas\'] == "1";'],
      ["xml_values['cant_boletas'] == 1"],
      ["xml_values['cant_boletas'] === 1;"],
      ["xml_values['cant_boletas'];"],
    ])('a line on a literal key that is no assignment: %s', (statement) => {
      const html = feeReportPage({ rows: [feeRow()] }).replace('</SCRIPT>', `${statement}\n</SCRIPT>`)
      expect(failureOf(html)).toEqual({ reason: 'unreadableStatement', field: 'cant_boletas' })
    })

    test('+= on a row that holds a number', () => {
      const html = feeReportPage({ rows: [feeRow()] }).replace(
        '</SCRIPT>',
        "arr_informe_mensual['nroboleta_1'] = 41;\narr_informe_mensual['nroboleta_1'] += 1;\n</SCRIPT>",
      )
      expect(failureOf(html)).toEqual({ reason: 'unreadableStatement', field: 'nroboleta_1' })
    })

    test('+= on a row', () => {
      const html = feeReportPage({ rows: [feeRow()] }).replace(
        'CantidadFilas=1;',
        "CantidadFilas=1;\narr_informe_mensual['nroboleta_1'] += 1;",
      )
      expect(failureOf(html)).toEqual({ reason: 'unreadableStatement', field: 'nroboleta_1' })
    })

    test.each([
      ['a string', 'xml_values[\'suma_liquido\'] += "5";'],
      ['a call', `xml_values['suma_liquido'] += formatMiles("5",'.');`],
    ])('+= of %s', (_name, statement) => {
      const html = feeReportPage({ rows: [feeRow()] }).replace('</SCRIPT>', `${statement}\n</SCRIPT>`)
      expect(failureOf(html)).toEqual({ reason: 'unreadableStatement', field: 'suma_liquido' })
    })

    test.each([
      ['a string', `xml_values['pagina_actual'] += 1;`],
      ['nothing', `xml_values['nuevo'] += 1;`],
    ])('+= onto %s', (_name, statement) => {
      const html = feeReportPage({ rows: [feeRow()] }).replace('</SCRIPT>', `${statement}\n</SCRIPT>`)
      expect(failureOf(html)).toMatchObject({ reason: 'unreadableStatement' })
    })

    test('a row missing a field', () => {
      const html = feeReportPage({ rows: [feeRow(), feeRow()], style: { omit: 'retencion_receptor' } })
      expect(failureOf(html)).toEqual({ reason: 'missingField', field: 'retencion_receptor_1' })
    })

    test('more rows declared than written', () => {
      const html = feeReportPage({ rows: [feeRow()] }).replace('CantidadFilas=1;', 'CantidadFilas=2;')
      expect(failureOf(html)).toEqual({ reason: 'missingField', field: 'codigobarras_2' })
    })

    test.each([['CantidadFilasTotal = 2;'], ['CantidadFilas_2 = 2;'], ['CantidadFilas$ = 2;']])(
      'a longer name, %s, is not the row count',
      (statement) => {
        const html = feeReportPage({ rows: [feeRow()] }).replace('</SCRIPT>', `${statement}\n</SCRIPT>`)
        expect(report(readMonthlyReport(html)).receipts).toHaveLength(1)
      },
    )

    test.each([
      ['an increment after it', 'CantidadFilas=1;\nCantidadFilas+=1;'],
      ['a comparison after it', 'CantidadFilas=1;\nCantidadFilas == 1;'],
      ['a ++ after it', 'CantidadFilas=1;\nCantidadFilas++;'],
      ['a second one', 'CantidadFilas=1;\nCantidadFilas=1;'],
      ['a string', 'CantidadFilas="1";'],
      ['an increment alone', 'CantidadFilas+=1;'],
      ['a call', 'CantidadFilas=contar();'],
      ['nothing assigned', 'CantidadFilas=;'],
      ['an exponent', 'CantidadFilas=1e0;'],
      ['a hexadecimal number', 'CantidadFilas=0x1;'],
      ['a decimal', 'CantidadFilas=1.0;'],
    ])('a row count with %s is refused', (_name, statements) => {
      const html = feeReportPage({ rows: [feeRow()] }).replace('CantidadFilas=1;', statements)
      expect(failureOf(html)).toEqual({ reason: 'invalidField', field: 'CantidadFilas' })
    })

    test.each([[101], [10000000], [4294967296]])('a row count of %d is refused before any row is built', (count) => {
      const started = Date.now()
      const html = feeReportPage({ rows: [feeRow()] }).replace('CantidadFilas=1;', `CantidadFilas=${count};`)
      expect(failureOf(html)).toEqual({ reason: 'invalidField', field: 'CantidadFilas' })
      expect(Date.now() - started).toBeLessThan(1000)
    })

    test('a row count of 100 reads its 100 rows', () => {
      expect(report(readMonthlyReport(feeReportPage({ rows: feeRows(100) }))).receipts).toHaveLength(100)
    })

    test.each([
      ['no row count', (html: string) => html.replace('CantidadFilas=1;', ''), 'CantidadFilas'],
      [
        'two row counts',
        (html: string) => html.replace('CantidadFilas=1;', 'CantidadFilas=1;\nCantidadFilas=1;'),
        'CantidadFilas',
      ],
      [
        'a row count that is not a number',
        (html: string) => html.replace('CantidadFilas=1;', 'CantidadFilas=uno;'),
        'CantidadFilas',
      ],
      ['no total', (html: string) => html.replace(/xml_values\['total_boletas'\].*\n/, ''), 'total_boletas'],
      [
        'a total that is not a number',
        (html: string) => html.replace(/(xml_values\['total_boletas'\]\s*=\s*)"1"/, '$1"uno"'),
        'total_boletas',
      ],
      ['no page', (html: string) => html.replace(/xml_values\['pagina_solicitada'\].*\n/, ''), 'pagina_solicitada'],
      ['no taxpayer', (html: string) => html.replace(/xml_values\['rut_arrastre'\].*\n/, ''), 'rut_arrastre'],
      [
        'a taxpayer that does not check',
        (html: string) => html.replace(/(xml_values\['dv_arrastre'\]\s*=\s*)"3"/, '$1"4"'),
        'rut_arrastre',
      ],
      [
        'no name',
        (html: string) => html.replace(/xml_values\['nombre_contribuyente'\].*\n/, ''),
        'nombre_contribuyente',
      ],
      [
        'a month that is not one',
        (html: string) => html.replace(/(xml_values\['mes_consulta'\]\s*=\s*)"11"/, '$1"13"'),
        'mes_consulta',
      ],
      [
        'a month 00',
        (html: string) => html.replace(/(xml_values\['mes_consulta'\]\s*=\s*)"11"/, '$1"00"'),
        'mes_consulta',
      ],
      [
        'a year that is not one',
        (html: string) => html.replace(/(xml_values\['anio_consulta'\]\s*=\s*)"2026"/, '$1"26"'),
        'anio_consulta',
      ],
    ])('%s', (_name, change, field) => {
      expect(failureOf(change(feeReportPage({ rows: [feeRow()] })))).toEqual({ reason: 'invalidField', field })
    })

    test.each([
      ['nroboleta', '4.1'],
      ['nroboleta', ''],
      ['nroboleta', '99999999999999999999'],
      ['fecha_boleta', '2026-11-05'],
      ['fecha_boleta', '31/11/2026'],
      ['fecha_boleta', '5/11/2026'],
      ['fecha_boleta', ''],
      ['totalhonorarios', '1.200'],
      ['retencion_receptor', '-5'],
      ['honorariosliquidos', ''],
      ['es_soc_profesional', 'S'],
      ['es_soc_profesional', ''],
    ])('a %s of %j', (field, value) => {
      const html = feeReportPage({
        rows: [feeRow()],
        style: { raw: { field: field as 'nroboleta', rhs: `"${value}"` } },
      })
      expect(failureOf(html)).toEqual({ reason: 'invalidField', field: `${field}_1` })
    })

    test.each([
      ['a check digit that does not check', { dvemisor: '6' }],
      ['a body that is not digits', { rutemisor: '12.345.678' }],
      ['a check digit that is not one', { dvemisor: '55' }],
      ['an empty RUT', { rutemisor: '', dvemisor: '' }],
      // rut.ts drops leading zeros, so nine digits would pass it.
      ['a body of nine digits', { rutemisor: '012345678', dvemisor: '5' }],
    ])('an issuer RUT with %s', (_name, change) => {
      expect(failureOf(feeReportPage({ rows: [feeRow(change)] }))).toEqual({
        reason: 'invalidField',
        field: 'rutemisor_1',
      })
    })
  })
})

describe('nextReportPageForm', () => {
  test("the empty month's form, as the page's own button would post it", () => {
    const read = report(readMonthlyReport(capturedPage('TMBCOC_InformeMensualBheRec')))
    const form = nextReportPageForm(read)
    expect(Object.entries(form)).toEqual([
      ['rut_arrastre', '76543210'],
      ['dv_arrastre', '3'],
      ['cbanoinformemensual', '2026'],
      ['cbmesinformemensual', '11'],
      ['pagina_solicitada', '2'],
      ['pagina_actual', '1'],
      ['pagina_sig_codigo', '00000000000000'],
      ['pagina_lista', '00000000000000;'],
      ['CmdXls', 'no'],
    ])
  })

  test('the sums and the codes a page with receipts holds', () => {
    const rows = feeRows(2)
    const read = report(readMonthlyReport(feeReportPage({ rows, total: 150, sigCode: '00000000000123', antCode: '0' })))
    expect(Object.entries(nextReportPageForm(read))).toEqual([
      ['rut_arrastre', '76543210'],
      ['dv_arrastre', '3'],
      ['cbanoinformemensual', '2026'],
      ['cbmesinformemensual', '11'],
      ['pagina_solicitada', '2'],
      ['pagina_actual', '1'],
      // A string "0" is a value the page writes; the number 0 and the empty string are not.
      ['pagina_ant_codigo', '0'],
      ['pagina_sig_codigo', '00000000000123'],
      ['pagina_lista', '00000000000000;'],
      ['liquido1', '1000000'],
      ['liquido3', '152500'],
      ['liquido4', '847500'],
      ['CmdXls', 'no'],
    ])
  })
})
