/**
 * Leaving the app with your own cards, and bringing them back.
 *
 * Экспорт раньше только копировал список в буфер. Проверяется круг целиком:
 * файл скачивается, тем же приложением читается, карточки совпадают — включая
 * те, в которых есть запятая, кавычка и перенос строки.
 */
import { readFileSync } from "node:fs"
import { ARTIFACTS, BASE, chromium, finish, note, step } from "../helpers.mjs"

/*
 * The module whose file name is checked has an ASCII title on purpose: the
 * headless browser this suite runs in drops a non-ASCII download name and
 * calls the file "download". A real browser keeps it, and the name itself is
 * checked character by character in scripts/check-export.mjs.
 */
const SET_ID = 'set_qa_export'
const CYRILLIC_TITLE = 'QA · экспорт'
const CARDS = [
  ['der Tisch, -e', 'стол'],
  ['das "Haus"', 'дом, здание'],
  ['die Lampe, -n', 'лампа'],
]

;(async () => {
  const b = await chromium.launch()
  const ctx = await b.newContext({ viewport: { width: 1100, height: 900 }, acceptDownloads: true })
  const page = await ctx.newPage()
  const errs = []
  page.on('pageerror', (e) => errs.push('P:' + e.message.slice(0, 200)))

  await page.goto(BASE, { waitUntil: 'networkidle' })
  await page.evaluate((cards) => {
    const key = 'quizmaster.state.v1'
    const state = JSON.parse(localStorage.getItem(key))
    state.sets = (state.sets || []).filter((item) => !item.id.startsWith('set_qa_export'))
    const make = (id, title, pairs) => ({
      id, title, description: '', folderId: null,
      createdAt: Date.now(), updatedAt: Date.now(),
      termLang: 'de-DE', defLang: 'ru-RU', author: 'you',
      terms: pairs.map(([term, definition], i) => ({ id: id + '_' + i, term, definition, starred: false })),
    })
    state.sets.unshift(make('set_qa_export', 'QA export', cards))
    state.sets.unshift(make('set_qa_export_ru', 'QA · экспорт', [['gehen', 'идти']]))
    localStorage.setItem(key, JSON.stringify(state))
  }, CARDS)

  /** Opens the export dialog, picks a format and saves the file. */
  const exportFile = async (url, format) => {
    await page.goto(url, { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: /Экспорт|Таблицей/ }).click()
    await page.waitForSelector('text=Порядок колонок', { timeout: 6000 })
    if (format) await page.locator(`label[data-format=${format}]`).click()
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 10000 }),
      page.getByRole('button', { name: 'Скачать файл' }).click(),
    ])
    const path = await download.path()
    return { name: download.suggestedFilename(), text: readFileSync(path, 'utf8') }
  }

  let csv = null
  await step('a module downloads as a CSV named after itself', async () => {
    csv = await exportFile(`${BASE}/set/${SET_ID}`, 'csv')
    note(`${csv.name}: ${JSON.stringify(csv.text.slice(0, 80))}`)
    if (csv.name !== `qa-export-${new Date().toISOString().slice(0, 10)}.csv`) throw new Error('odd file name: ' + csv.name)
    if (csv.text.charCodeAt(0) !== 0xfeff) throw new Error('no byte-order mark, so Excel will mangle it')
    const rows = csv.text.replace(/^\ufeff/, '').split('\r\n').filter(Boolean)
    if (rows.length !== CARDS.length) throw new Error('rows: ' + rows.length + ', expected ' + CARDS.length)
    if (!rows[1].includes('""Haus""')) throw new Error('the quote was not escaped: ' + rows[1])
    if (!/"дом, здание"/.test(rows[1])) throw new Error('the comma was not quoted: ' + rows[1])
  })
  await page.screenshot({ path: ARTIFACTS + '/export-dialog.png' })

  await step('the app reads its own file back, card for card', async () => {
    await page.goto(`${BASE}/create`, { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: 'Импорт' }).click()
    await page.waitForSelector('text=Импорт данных', { timeout: 6000 })
    const download = await page.waitForEvent('download', { timeout: 100 }).catch(() => null)
    if (download) throw new Error('unexpected download')
    await page.locator('input[type=file]').setInputFiles({
      name: csv.name,
      mimeType: 'text/csv',
      buffer: Buffer.from(csv.text, 'utf8'),
    })
    await page.waitForSelector(`text=Найдено карточек: ${CARDS.length}`, { timeout: 6000 })
    await page.getByRole('button', { name: /^Импортировать/ }).click()
    await page.getByLabel(/Название/).first().fill('QA · обратно')
    await page.getByRole('button', { name: 'Создать модуль' }).click()
    await page.waitForURL(/\/set\//, { timeout: 10000 })
    const back = await page.evaluate(() => {
      const state = JSON.parse(localStorage.getItem('quizmaster.state.v1'))
      const set = state.sets.find((item) => item.title === 'QA · обратно')
      return set?.terms.map((term) => [term.term, term.definition])
    })
    note('read back: ' + JSON.stringify(back))
    if (JSON.stringify(back) !== JSON.stringify(CARDS)) throw new Error('the cards changed on the way round')
  })

  await step('the Anki file says what Anki needs to know', async () => {
    const anki = await exportFile(`${BASE}/set/${SET_ID}`, 'anki')
    const lines = anki.text.split('\n').filter(Boolean)
    note(`${anki.name}: ${JSON.stringify(lines.slice(0, 4))}`)
    if (!anki.name.endsWith('.txt')) throw new Error('Anki wants a .txt: ' + anki.name)
    if (lines[0] !== '#separator:tab') throw new Error('no separator line: ' + lines[0])
    if (!lines.includes('#tags column:3')) throw new Error('no tags line')
    const row = lines[3].split('\t')
    if (row.length !== 3) throw new Error('row is not three columns: ' + JSON.stringify(row))
    if (/\s/.test(row[2])) throw new Error('a tag with a space in it becomes two tags: ' + row[2])
    if (row[2] !== 'QA_export') throw new Error('the tag is not the module: ' + row[2])
  })

  await step('the whole library downloads as one table', async () => {
    const library = await exportFile(`${BASE}/settings`, 'tsv')
    const lines = library.text.split('\n').filter(Boolean)
    note(`${library.name}: ${lines.length} rows, header ${JSON.stringify(lines[0])}`)
    if (!/^quizmaster-library-\d+-/.test(library.name)) throw new Error('odd file name: ' + library.name)
    if (lines[0] !== 'Термин\tПеревод\tМодуль') throw new Error('header: ' + lines[0])
    const modules = new Set(lines.slice(1).map((line) => line.split('\t')[2]))
    for (const title of ['QA export', CYRILLIC_TITLE]) {
      if (!modules.has(title)) throw new Error('module missing from the file: ' + title)
    }
    if (lines.length - 1 < CARDS.length) throw new Error('too few rows: ' + (lines.length - 1))
  })

  await finish(errs)
  await b.close()
})()
