/**
 * The keyboard in every study mode.
 *
 * Три режима умели в клавиши, четыре — нет. Проверяется и обратное: клавиша,
 * которая срабатывает вместо набора ответа, молча съедает ответ.
 */
import { ARTIFACTS, BASE, chromium, finish, note, step } from "../helpers.mjs"

const SET_ID = 'set_qa_keys'
const CARDS = [
  ['der Tisch, -e', 'стол'],
  ['das Haus, Häuser', 'дом'],
  ['die Lampe, -n', 'лампа'],
  ['der Stuhl, Stühle', 'стул'],
  ['das Fenster, -', 'окно'],
  ['die Tür, -en', 'дверь'],
]

/** A stand-in for speech synthesis, so "say it again" can be counted. */
const FAKE_SPEECH = () => {
  const spoken = []
  Object.defineProperty(window, '__spoken', { get: () => spoken })
  Object.defineProperty(window, 'speechSynthesis', {
    configurable: true,
    value: {
      speak: (utterance) => spoken.push(String(utterance?.text ?? '')),
      cancel: () => {},
      getVoices: () => [],
      onvoiceschanged: null,
      speaking: false,
      pending: false,
      paused: false,
    },
  })
}

;(async () => {
  const b = await chromium.launch()
  const ctx = await b.newContext({ viewport: { width: 1100, height: 900 } })
  await ctx.addInitScript(FAKE_SPEECH)
  const page = await ctx.newPage()
  const errs = []
  page.on('pageerror', (e) => errs.push('P:' + e.message.slice(0, 200)))

  await page.goto(BASE, { waitUntil: 'networkidle' })
  await page.evaluate((cards) => {
    const key = 'quizmaster.state.v1'
    const state = JSON.parse(localStorage.getItem(key))
    state.sets = (state.sets || []).filter((item) => item.id !== 'set_qa_keys')
    state.sets.unshift({
      id: 'set_qa_keys',
      title: 'QA · клавиатура',
      description: '',
      folderId: null,
      createdAt: Date.now(), updatedAt: Date.now(),
      termLang: 'de-DE', defLang: 'ru-RU', author: 'you',
      terms: cards.map(([term, definition], i) => ({ id: 't_qk_' + i, term, definition, starred: false })),
    })
    state.settings = { ...(state.settings || {}), frontIsTerm: true }
    localStorage.setItem(key, JSON.stringify(state))
  }, CARDS)

  const counter = async (pattern) => (await page.locator('body').innerText()).match(pattern)?.[1]

  await step('a digit typed into the answer box is part of the answer', async () => {
    await page.goto(`${BASE}/set/${SET_ID}/write`, { waitUntil: 'networkidle' })
    await page.waitForSelector('text=Напишите перевод')
    const before = await counter(/Письмо · (\d+) из/)
    await page.locator('input').first().fill('')
    await page.keyboard.type('дом 2')
    const value = await page.locator('input').first().inputValue()
    const after = await counter(/Письмо · (\d+) из/)
    note(`typed "дом 2" -> field holds "${value}", question ${before} -> ${after}`)
    if (value !== 'дом 2') throw new Error('the digit never reached the field: ' + value)
    if (before !== after) throw new Error('a digit jumped the question')
  })

  await step('Enter checks the answer, then moves on', async () => {
    await page.locator('input').first().fill('стол')
    await page.keyboard.press('Enter')
    await page.waitForSelector('text=/Верно!|Правильный ответ:/', { timeout: 6000 })
    const before = await counter(/Письмо · (\d+) из/)
    await page.keyboard.press('Enter')
    await page.waitForTimeout(400)
    const after = await counter(/Письмо · (\d+) из/)
    note(`question ${before} -> ${after}`)
    if (Number(after) !== Number(before) + 1) throw new Error('Enter did not move on: ' + before + ' -> ' + after)
  })

  await step('Esc leaves the mode', async () => {
    await page.keyboard.press('Escape')
    await page.waitForURL(new RegExp(`/set/${SET_ID}$`), { timeout: 6000 })
  })

  await step('the mode lists its own shortcuts', async () => {
    await page.goto(`${BASE}/set/${SET_ID}/write`, { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: 'Горячие клавиши' }).click()
    const hint = await page.locator('[data-slot=popover-content]').innerText()
    note('hint: ' + hint.replace(/\n+/g, ' / '))
    if (!/Enter/.test(hint) || !/Esc/.test(hint)) throw new Error('the list says nothing about Enter or Esc')
    await page.keyboard.press('Escape')
    /* Esc closed the popover; it must not also have left the mode. */
    await page.waitForTimeout(300)
    if (!/\/write$/.test(page.url())) throw new Error('Esc closed the popover and the mode at once: ' + page.url())
  })

  await step('the dictation says the word again on Ctrl+Space, and a space is still a space', async () => {
    await page.goto(`${BASE}/set/${SET_ID}/spell`, { waitUntil: 'networkidle' })
    await page.waitForSelector('text=Послушайте и напишите')
    await page.waitForTimeout(400)
    const said = async () => page.evaluate(() => window.__spoken.length)
    const onArrival = await said()
    await page.locator('input').first().click()
    await page.keyboard.type('das ')
    const afterSpace = await said()
    const value = await page.locator('input').first().inputValue()
    await page.keyboard.press('Control+Space')
    await page.waitForTimeout(200)
    const afterCombo = await said()
    note(`spoken: on arrival ${onArrival}, after a typed space ${afterSpace}, after Ctrl+Space ${afterCombo}`)
    if (value !== 'das ') throw new Error('the space never reached the field: ' + JSON.stringify(value))
    if (afterSpace !== onArrival) throw new Error('a typed space replayed the word')
    if (afterCombo !== onArrival + 1) throw new Error('Ctrl+Space did not replay the word')
  })

  await step('digits pick an option in the test, Ctrl+Enter grades it', async () => {
    await page.goto(`${BASE}/set/${SET_ID}/test`, { waitUntil: 'networkidle' })
    await page.waitForSelector('text=Настройте тест')
    for (const label of ['Письменный ответ', 'Верно / неверно', 'Соотнесение']) {
      await page.getByText(label, { exact: true }).click()
    }
    await page.getByRole('button', { name: 'Начать тест' }).click()
    await page.waitForSelector('text=Выбор ответа', { timeout: 8000 })
    /* The digits belong to the question the focus is inside. */
    await page.locator('[data-question] button').first().focus()
    await page.keyboard.press('2')
    await page.waitForTimeout(200)
    const picked = await page.locator('[data-question]').first().locator('button.border-primary').count()
    note('options picked in the first question: ' + picked)
    if (picked !== 1) throw new Error('the digit picked ' + picked + ' options')
    await page.keyboard.press('Control+Enter')
    await page.waitForSelector('text=/Результат: \\d+%/', { timeout: 8000 })
  })
  await page.screenshot({ path: ARTIFACTS + '/keys-test.png' })

  await step('arrows move between the tiles of Подбор, Enter picks one, Esc lets it go', async () => {
    await page.goto(`${BASE}/set/${SET_ID}/match`, { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: /Начать игру/ }).click()
    await page.waitForSelector('text=/осталось пар/', { timeout: 8000 })
    const focused = () => page.evaluate(() => document.activeElement?.innerText?.trim() ?? '')
    await page.keyboard.press('ArrowRight')
    const first = await focused()
    await page.keyboard.press('ArrowRight')
    const second = await focused()
    await page.keyboard.press('ArrowDown')
    const third = await focused()
    note(`focus walked: "${first}" -> "${second}" -> "${third}"`)
    if (!first) throw new Error('the first arrow focused nothing')
    if (first === second) throw new Error('the focus did not move sideways')
    if (second === third) throw new Error('the focus did not move down a row')
    await page.keyboard.press('Enter')
    await page.waitForTimeout(200)
    const selected = await page.locator('[data-tiles] button.ring-2').count()
    if (selected !== 1) throw new Error('Enter selected ' + selected + ' tiles')
    await page.keyboard.press('Escape')
    await page.waitForTimeout(200)
    if (await page.locator('[data-tiles] button.ring-2').count()) throw new Error('Esc did not clear the selection')
    if (!/\/match$/.test(page.url())) throw new Error('Esc left the game instead of clearing: ' + page.url())
  })
  await page.screenshot({ path: ARTIFACTS + '/keys-match.png' })

  await step('a round of Заучивание can be answered with the digits alone', async () => {
    await page.evaluate(() => {
      const key = 'quizmaster.state.v1'
      const state = JSON.parse(localStorage.getItem(key))
      state.settings = { ...(state.settings || {}), learnMode: 'choice' }
      localStorage.setItem(key, JSON.stringify(state))
    })
    await page.goto(`${BASE}/set/${SET_ID}/learn`, { waitUntil: 'networkidle' })
    await page.waitForSelector('text=/Заучивание · раунд/', { timeout: 8000 })
    const before = await counter(/Заучивание · раунд \d+ · (\d+)\//)
    await page.keyboard.press('1')
    await page.waitForTimeout(900)
    await page.keyboard.press('Enter')
    await page.waitForTimeout(400)
    const after = await counter(/Заучивание · раунд \d+ · (\d+)\//)
    note(`question ${before} -> ${after}`)
    if (Number(after) <= Number(before)) throw new Error('the digits did not answer the question')
  })

  await finish(errs)
  await b.close()
})()
