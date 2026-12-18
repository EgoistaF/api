/**
 * Housekeeping around the saved state.
 *
 * Поля, которые объявлены и нигде не используются, должны уйти и из
 * сохранённого состояния, а не только из типов. И главное: когда место в
 * браузере кончилось, приложение обязано сказать об этом, а не продолжать
 * работать в памяти, пока человек не закроет вкладку.
 */
import { ARTIFACTS, BASE, chromium, finish, note, step } from "../helpers.mjs"

const KEY = 'quizmaster.state.v1'

;(async () => {
  const b = await chromium.launch()
  const ctx = await b.newContext({ viewport: { width: 1000, height: 820 } })
  const page = await ctx.newPage()
  const errs = []
  page.on('pageerror', (e) => errs.push('P:' + e.message.slice(0, 200)))

  await step('settings and card fields the app no longer has are dropped on load', async () => {
    await page.goto(BASE, { waitUntil: 'networkidle' })
    await page.evaluate((key) => {
      const state = JSON.parse(localStorage.getItem(key))
      state.settings = { ...state.settings, soundEffects: true, shuffleDefault: true, somethingElse: 1 }
      state.sets = [
        {
          id: 'set_qa_old', title: 'QA · старое состояние', description: '', folderId: null,
          createdAt: Date.now(), updatedAt: Date.now(), termLang: 'de-DE', defLang: 'ru-RU', author: 'you',
          terms: [{ id: 't_old', term: 'der Tisch', definition: 'стол', starred: false, image: 'data:image/png;base64,AAAA' }],
        },
        ...(state.sets || []),
      ]
      localStorage.setItem(key, JSON.stringify(state))
    }, KEY)

    await page.goto(BASE + '/library', { waitUntil: 'networkidle' })
    await page.waitForTimeout(600)
    const after = await page.evaluate((key) => {
      const state = JSON.parse(localStorage.getItem(key))
      const set = state.sets.find((item) => item.id === 'set_qa_old')
      return { settings: Object.keys(state.settings), term: set && Object.keys(set.terms[0]), title: set?.title }
    }, KEY)
    note('settings kept: ' + after.settings.join(', '))
    note('card fields kept: ' + (after.term ?? []).join(', '))
    for (const gone of ['soundEffects', 'shuffleDefault', 'somethingElse']) {
      if (after.settings.includes(gone)) throw new Error('still saved: ' + gone)
    }
    if (after.term?.includes('image')) throw new Error('the unused picture field is still saved')
    if (after.title !== 'QA · старое состояние') throw new Error('the module itself did not survive the migration')
  })

  await step('a device that has stopped saving says so', async () => {
    const warned = await ctx.newPage()
    /* A browser out of room throws exactly here, and only for this app's key. */
    await warned.addInitScript((key) => {
      const original = Storage.prototype.setItem
      Storage.prototype.setItem = function (name, value) {
        if (name === key) throw new DOMException('quota exceeded', 'QuotaExceededError')
        return original.call(this, name, value)
      }
    }, KEY)
    await warned.goto(BASE + '/library', { waitUntil: 'networkidle' })
    const alert = warned.locator('[role=alert]').filter({ hasText: 'кончилось место' })
    await alert.waitFor({ timeout: 8000 })
    note('warning: ' + (await alert.innerText()).replace(/\n+/g, ' ').slice(0, 120))
    if (!(await alert.getByRole('button', { name: /Скачать копию/ }).count())) {
      throw new Error('the warning offers no way to keep the work')
    }
    await warned.screenshot({ path: ARTIFACTS + '/save-warning.png' })

    /* And the app still works: the warning is a warning, not a wall. */
    await warned.goto(BASE + '/catalog', { waitUntil: 'networkidle' })
    await warned.getByRole('button', { name: /Добавить \d+ модул/ }).waitFor({ timeout: 8000 })
    await warned.close()
  })

  await step('a device that saves normally says nothing', async () => {
    await page.goto(BASE + '/library', { waitUntil: 'networkidle' })
    if (await page.locator('[role=alert]').filter({ hasText: 'кончилось место' }).count()) {
      throw new Error('the warning shows when nothing is wrong')
    }
  })

  await finish(errs)
  await b.close()
})()
