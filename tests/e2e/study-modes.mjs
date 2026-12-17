import { ARTIFACTS, BASE, chromium, devices, finish, note, seedCourse, step } from "../helpers.mjs"
const LOCAL = !process.env.BASE
;(async () => {
  const b = await chromium.launch()
  const ctx = await b.newContext({ viewport: { width: 420, height: 900 } })
  const page = await ctx.newPage()
  const errs = []
  page.on('pageerror', (e) => errs.push('P:' + e.message.slice(0, 200)))
  
  await step('home renders with the new sections', async () => {
    await page.goto(BASE, { waitUntil: 'networkidle' })
    await page.waitForSelector('text=Тренажёр артиклей')
    const body = await page.locator('body').innerText()
    if (!/Повторение по расписанию|К повторению/.test(body)) throw new Error('review card missing')
  })

  await step('app still works when the account API is unreachable', async () => {
    if (!LOCAL) return
    const body = await page.locator('body').innerText()
    if (/Ошибка|Error|undefined/.test(body)) throw new Error('error surfaced to the user: ' + body.slice(0, 200))
  })

  await step('add the German course', async () => {
    await page.goto(BASE + '/catalog', { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: /Добавить 39 модулей/ }).click()
    await page.waitForURL(/\/folder\/|\/library/, { timeout: 15000 })
  })

  await step('article trainer collects nouns and grades', async () => {
    await page.goto(BASE + '/articles', { waitUntil: 'networkidle' })
    await page.waitForSelector('text=Тренажёр артиклей')
    const body = await page.locator('body').innerText()
    const m = body.match(/Доступно существительных: (\d+)/)
    if (!m) throw new Error('pool count missing')
    const pool = Number(m[1])
    console.log('     nouns found:', pool)
    if (pool < 50) throw new Error('too few nouns: ' + pool)
    await page.getByRole('button', { name: /Начать/ }).click()
    await page.waitForSelector('text=Клавиши 1, 2, 3', { timeout: 8000 })
    const before = await page.locator('body').innerText()
    if (!/1 \/ 20/.test(before)) throw new Error('counter missing: ' + before.slice(0, 150))
    let right = 0, wrong = 0
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press(String((i % 3) + 1))
      await page.waitForTimeout(1800)
      const t = await page.locator('body').innerText()
      right = Number((t.match(/Верно: (\d+)/) || [])[1] ?? 0)
      wrong = Number((t.match(/Ошибок: (\d+)/) || [])[1] ?? 0)
    }
    console.log('     after 5 answers -> correct', right, 'wrong', wrong)
    if (right + wrong !== 5) throw new Error('scoreboard did not track 5 answers: ' + (right + wrong))
  })
  await page.screenshot({ path: ARTIFACTS + '/nf-articles.png' })

  await step('review page: new cards queue works', async () => {
    await page.goto(BASE + '/review', { waitUntil: 'networkidle' })
    await page.waitForSelector('text=Повторение по расписанию')
    const body = await page.locator('body').innerText()
    if (!/Новые карточки/.test(body)) throw new Error('fresh queue missing')
    await page.getByRole('button', { name: /Выучить 20 новых/ }).click()
    await page.waitForSelector('text=/Выберите перевод|Введите перевод|Вспомните слово|Напишите слово/', { timeout: 8000 })
    // answer one
    await page.locator('div.grid > button').first().click()
    await page.waitForTimeout(900)
  })
  await page.screenshot({ path: ARTIFACTS + '/nf-review.png' })

  await step('answering makes cards due later, not immediately', async () => {
    await page.goto(BASE + '/review', { waitUntil: 'networkidle' })
    await page.waitForSelector('text=К повторению сейчас')
    const text = await page.locator('body').innerText()
    const due = Number((text.match(/К повторению сейчас\s+(\d+)/) || [])[1])
    console.log('     due right after answering:', due)
    if (due !== 0) throw new Error('queue should be empty right after answering, got ' + due)
    if (!/Следующее повторение через/.test(text)) throw new Error('next-due time not shown')
  })

  await step('review asks how hard the card was, and the answer sets the interval', async () => {
    await page.goto(BASE + '/review', { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: /Выучить \d+ новы/ }).click()
    await page.waitForSelector('text=/Выберите перевод|Введите перевод|Вспомните слово|Напишите слово/', { timeout: 8000 })

    /* Answer it right: the three buttons are only offered for a word remembered. */
    const prompt = (await page.locator('p.text-2xl').first().innerText()).trim()
    /* Review asks both ways round now, so the prompt may be either side. */
    const card = await page.evaluate((asked) => {
      const state = JSON.parse(localStorage.getItem('quizmaster.state.v1'))
      for (const set of state.sets) {
        for (const term of set.terms) {
          if (term.term.trim() === asked) return { setId: set.id, termId: term.id, answer: term.definition, direction: 'recognise' }
          if (term.definition.trim() === asked) return { setId: set.id, termId: term.id, answer: term.term, direction: 'produce' }
        }
      }
      return null
    }, prompt)
    if (!card) throw new Error('the asked card is not in the library: ' + prompt)
    console.log(`     asked ${card.direction}: "${prompt}" -> "${card.answer}"`)
    await page.locator('div.grid > button').filter({ hasText: card.answer }).first().click()

    await page.waitForSelector('text=Насколько было трудно?', { timeout: 8000 })
    const banner = await page.locator('div.animate-pop-in').first().innerText()
    for (const label of ['Трудно', 'Нормально', 'Легко']) {
      if (!banner.includes(label)) throw new Error('no "' + label + '" button: ' + banner.replace(/\n/g, ' · '))
    }
    console.log('     ' + banner.replace(/\n/g, ' · '))

    await page.getByRole('button', { name: /^Легко/ }).click()
    await page.waitForTimeout(400)
    const saved = await page.evaluate(
      ({ setId, termId, direction }) =>
        JSON.parse(localStorage.getItem('quizmaster.state.v1')).progress?.[setId]?.cards?.[termId + '|' + direction],
      card,
    )
    console.log(`     interval: ${saved?.interval} d, ease: ${saved?.ease}`)
    if (saved?.interval !== 3) throw new Error('"Легко" gave an interval of ' + saved?.interval + ' days, expected 3')
    if (!(saved.ease > 2.5)) throw new Error('"Легко" did not raise the ease: ' + saved?.ease)
    if (saved.correct !== 1) throw new Error('the answer was counted ' + saved.correct + ' times, expected once')
  })

  await step('recognition and production are two cards with their own schedules', async () => {
    /* A clean library, so the counters are about this one word and nothing else. */
    const fresh = await b.newContext({ viewport: { width: 420, height: 880 } })
    const solo = await fresh.newPage()
    await solo.goto(BASE, { waitUntil: 'networkidle' })
    await solo.evaluate(() => {
      const key = 'quizmaster.state.v1'
      const state = JSON.parse(localStorage.getItem(key))
      state.sets = [{
        id: 'set_dir', title: 'QA · направления', description: '', folderId: null,
        createdAt: Date.now(), updatedAt: Date.now(), termLang: 'de-DE', defLang: 'ru-RU', author: 'you',
        terms: [{ id: 't_dir', term: 'das Haus, Häuser', definition: 'дом', starred: false }],
      }]
      /* Recognition was answered a month ago; production has never been asked. */
      state.progress = { set_dir: { cards: { 't_dir|recognise': {
        box: 2, correct: 2, incorrect: 0, streak: 2, status: 'familiar',
        lastSeen: Date.now() - 30 * 86400000, ease: 2.5, interval: 2, reps: 2, lapses: 0,
      } }, rounds: 0, lastStudied: 0, bestMatchTime: null, testHistory: [] } }
      state.verbProgress = {}
      localStorage.setItem(key, JSON.stringify(state))
    })
    await solo.reload({ waitUntil: 'networkidle' })
    const library = await solo.evaluate(() => JSON.parse(localStorage.getItem('quizmaster.state.v1')).sets.length)
    if (library !== 1) throw new Error('the library was not replaced: ' + library + ' modules')

    const counts = async () => {
      await solo.goto(BASE + '/review', { waitUntil: 'networkidle' })
      await solo.waitForSelector('text=К повторению сейчас')
      const body = await solo.locator('main').innerText()
      return {
        due: Number((body.match(/К повторению сейчас\s+(\d+)/) || [])[1]),
        fresh: Number((body.match(/Новые карточки\s+(\d+)/) || [])[1] || 0),
      }
    }

    const both = await counts()
    console.log(`     both ways: due ${both.due}, new ${both.fresh}`)
    if (both.due !== 1) throw new Error('the side learnt a month ago is not due: ' + both.due)
    if (both.fresh !== 1) throw new Error('the side never asked is not offered: ' + both.fresh)

    await solo.evaluate(() => {
      const key = 'quizmaster.state.v1'
      const state = JSON.parse(localStorage.getItem(key))
      state.settings.reviewBothWays = false
      localStorage.setItem(key, JSON.stringify(state))
    })
    const oneWay = await counts()
    console.log(`     one way: due ${oneWay.due}, new ${oneWay.fresh}`)
    if (oneWay.due !== 1) throw new Error('recognition should still be due: ' + oneWay.due)
    if (oneWay.fresh !== 0) throw new Error('production should not be offered with the setting off: ' + oneWay.fresh)

    await fresh.close()
  })

  await step('progress saved by the old version survives the upgrade', async () => {
    const old = await b.newContext({ viewport: { width: 420, height: 880 } })
    const page2 = await old.newPage()
    await page2.goto(BASE, { waitUntil: 'networkidle' })

    /* Exactly what the app wrote before: a flat term id, a box, no interval. */
    await page2.evaluate(() => {
      const key = 'quizmaster.state.v1'
      const state = JSON.parse(localStorage.getItem(key))
      state.sets = [{
        id: 'set_old', title: 'QA · старый прогресс', description: '', folderId: null,
        createdAt: Date.now(), updatedAt: Date.now(), termLang: 'de-DE', defLang: 'ru-RU', author: 'you',
        terms: [
          { id: 't_old_1', term: 'das Haus, Häuser', definition: 'дом', starred: false },
          { id: 't_old_2', term: 'der Tisch, -e', definition: 'стол', starred: false },
        ],
      }]
      state.progress = { set_old: {
        cards: {
          t_old_1: { box: 5, correct: 5, incorrect: 0, streak: 5, lastSeen: Date.now() - 40 * 86400000, status: 'mastered' },
          t_old_2: { box: 2, correct: 3, incorrect: 1, streak: 1, lastSeen: Date.now() - 40 * 86400000, status: 'familiar' },
        },
        rounds: 3, lastStudied: Date.now() - 40 * 86400000, bestMatchTime: null, testHistory: [],
      } }
      state.verbProgress = {}
      localStorage.setItem(key, JSON.stringify(state))
    })
    await page2.reload({ waitUntil: 'networkidle' })

    const cards = await page2.evaluate(
      () => JSON.parse(localStorage.getItem('quizmaster.state.v1')).progress.set_old.cards,
    )
    console.log('     keys after the upgrade: ' + Object.keys(cards).join(', '))
    if (!cards['t_old_1|recognise']) throw new Error('the old progress did not become recognition')
    if (cards.t_old_1) throw new Error('the old key is still there')
    if (cards['t_old_1|recognise'].box !== 5) throw new Error('the box was lost')
    if (cards['t_old_1|recognise'].correct !== 5) throw new Error('the answers were lost')
    /* Box 5 had earnt three weeks of spacing; box 2 had earnt two days. */
    if (cards['t_old_1|recognise'].interval !== 21) throw new Error('mastered card lost its spacing: ' + cards['t_old_1|recognise'].interval)
    if (cards['t_old_2|recognise'].interval !== 2) throw new Error('familiar card lost its spacing: ' + cards['t_old_2|recognise'].interval)

    await page2.goto(BASE + '/set/set_old', { waitUntil: 'networkidle' })
    const body = await page2.locator('main').innerText()
    if (!/Выучено|Изучаю|Прогресс/.test(body)) throw new Error('the module page shows no progress: ' + body.slice(0, 200))
    await old.close()
  })

  await step('a screen reader is told the verdict and the next question', async () => {
    const ctx2 = await b.newContext({ viewport: { width: 420, height: 880 } })
    const sr = await ctx2.newPage()
    await sr.goto(BASE, { waitUntil: 'networkidle' })
    await sr.evaluate(() => {
      const key = 'quizmaster.state.v1'
      const state = JSON.parse(localStorage.getItem(key))
      state.sets = [{
        id: 'set_sr', title: 'QA · озвучивание', description: '', folderId: null,
        createdAt: Date.now(), updatedAt: Date.now(), termLang: 'de-DE', defLang: 'ru-RU', author: 'you',
        terms: [
          { id: 's1', term: 'das Haus, Häuser', definition: 'дом', starred: false },
          { id: 's2', term: 'der Tisch, -e', definition: 'стол', starred: false },
        ],
      }]
      state.progress = {}
      localStorage.setItem(key, JSON.stringify(state))
    })
    await sr.goto(BASE + '/set/set_sr/write', { waitUntil: 'networkidle' })
    await sr.waitForSelector('text=Письмо ·')

    /* Polite, never assertive: assertive cuts the question off mid-sentence. */
    const regions = sr.locator('[role="status"][aria-live="polite"]')
    if ((await regions.count()) < 2) throw new Error('fewer than two polite regions: ' + (await regions.count()))
    /* Next's own route announcer is assertive and is not ours; the app's own must not be. */
    const assertive = await sr.locator('main [aria-live="assertive"]').count()
    if (assertive) throw new Error('an assertive region in the study area would interrupt the question')

    const spoken = async () => (await regions.allInnerTexts()).map((text) => text.trim()).filter(Boolean)
    const asked = await spoken()
    console.log('     on arrival: ' + JSON.stringify(asked))
    if (!asked.some((line) => /Вопрос 1 из 2/.test(line))) throw new Error('the question is not announced: ' + asked.join(' | '))

    /* The region is mounted before it has anything to say. */
    const verdictRegion = regions.first()
    if ((await verdictRegion.innerText()).trim()) throw new Error('the verdict region is not empty before an answer')

    await sr.locator('input').first().fill('нет такого слова')
    await sr.keyboard.press('Enter')
    await sr.waitForTimeout(400)
    const afterWrong = await spoken()
    console.log('     after a wrong answer: ' + JSON.stringify(afterWrong))
    if (!afterWrong.some((line) => /^Неверно\. Правильный ответ: /.test(line))) {
      throw new Error('the verdict is not announced: ' + afterWrong.join(' | '))
    }
    if (afterWrong.some((line) => /Вопрос \d/.test(line))) throw new Error('the question is repeated over the verdict')

    await sr.getByRole('button', { name: /Дальше/ }).click()
    await sr.waitForTimeout(400)
    const afterNext = await spoken()
    console.log('     next question: ' + JSON.stringify(afterNext))
    if (!afterNext.some((line) => /Вопрос 2 из 2/.test(line))) throw new Error('the next question is not announced')

    /* The number on an option is a keyboard hint, not part of the answer. */
    await sr.goto(BASE + '/set/set_sr/learn', { waitUntil: 'networkidle' })
    await sr.waitForSelector('text=Заучивание · раунд 1')
    const choice = sr.locator('div.grid > button').first()
    if (await choice.count()) {
      /* The accessible name, not what is drawn: the badge is there to be seen, not read. */
      const name = (await choice.ariaSnapshot()).replace(/\s+/g, ' ')
      console.log('     an option reads as: ' + name.trim())
      if (/button "\s*\d/.test(name)) throw new Error('an option is read out starting with its number: ' + name)
      const badge = choice.locator('span').first()
      if ((await badge.getAttribute('aria-hidden')) === null) throw new Error('the number badge is not hidden from readers')
    }
    await ctx2.close()
  })

  await step('account page renders both tabs', async () => {
    await page.goto(BASE + '/account', { waitUntil: 'networkidle' })
    await page.getByRole('main').getByRole('heading', { name: 'Профиль' }).waitFor({ timeout: 15000 })
    await page.getByRole('tab', { name: 'Вход' }).click()
    await page.waitForSelector('#login-username')
  })
  await page.screenshot({ path: ARTIFACTS + '/nf-account.png' })

  await step('no horizontal overflow on the new pages', async () => {
    for (const path of ['/review', '/articles', '/account']) {
      await page.goto(BASE + path, { waitUntil: 'networkidle' })
      const sw = await page.evaluate(() => document.documentElement.scrollWidth)
      const cw = await page.evaluate(() => document.documentElement.clientWidth)
      if (sw > cw + 2) throw new Error(`${path}: ${sw} > ${cw}`)
    }
  })

  console.log('\nerrors: ' + errs.length)
  errs.slice(0, 5).forEach((e) => console.log(e))
  await b.close()
})()
