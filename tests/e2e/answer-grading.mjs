import { ARTIFACTS, BASE, chromium, devices, finish, note, seedCourse, step } from "../helpers.mjs"
// A purpose-built set reproducing exactly the four cards from the screenshots.
const CARDS = [
  ['verheiratet', 'женат / замужем'],
  ['geschieden', 'разведён / разведена'],
  ['Ich komme aus …', 'я из …'],
  ['Ich wohne in …', 'я живу в …'],
]

;(async () => {
  const b = await chromium.launch()
  const ctx = await b.newContext({ viewport: { width: 420, height: 880 } })
  const page = await ctx.newPage()
  const errs = []
  page.on('pageerror', (e) => errs.push('P:' + e.message.slice(0, 200)))
  
  await page.goto(BASE, { waitUntil: 'networkidle' })

  // seed a dedicated set straight into storage, then reload
  await page.evaluate((cards) => {
    const key = 'quizmaster.state.v1'
    const state = JSON.parse(localStorage.getItem(key))
    state.sets.unshift({
      id: 'set_qa_answers',
      title: 'QA · проверка ответов',
      description: '',
      folderId: null,
      createdAt: Date.now(), updatedAt: Date.now(),
      termLang: 'de-DE', defLang: 'ru-RU', author: 'you',
      terms: cards.map(([term, definition], i) => ({ id: 't_qa_' + i, term, definition, starred: false })),
    })
    localStorage.setItem(key, JSON.stringify(state))
  }, CARDS)

  // force written questions so every card is typed
  await page.evaluate(() => {
    const key = 'quizmaster.state.v1'
    const state = JSON.parse(localStorage.getItem(key))
    state.settings.learnMode = 'written'
    localStorage.setItem(key, JSON.stringify(state))
  })

  const answerAndRead = async (text) => {
    await page.locator('input').first().fill(text)
    await page.keyboard.press('Enter')
    await page.waitForSelector('text=/Верно!|Почти — опечатка|Почти — пропущен артикль|Неверный артикль|Правильный ответ:/', { timeout: 6000 })
    const banner = await page.locator('div.animate-pop-in').first().innerText()
    const verdict = /Верно!/.test(banner)
      ? 'correct'
      : /пропущен артикль/.test(banner)
        ? 'missing-article'
        : /Неверный артикль/.test(banner)
          ? 'wrong-article'
          : /Почти/.test(banner)
            ? 'typo'
            : 'wrong'
    return verdict
  }

  /* A one-card set whose answer is a German noun, so the article is graded. */
  const seedArticleSet = async () => {
    await page.evaluate(() => {
      const key = 'quizmaster.state.v1'
      const state = JSON.parse(localStorage.getItem(key))
      state.sets = state.sets.filter((set) => set.id !== 'set_qa_article')
      state.sets.unshift({
        id: 'set_qa_article',
        title: 'QA · артикли',
        description: '',
        folderId: null,
        createdAt: Date.now(), updatedAt: Date.now(),
        termLang: 'ru-RU', defLang: 'de-DE', author: 'you',
        terms: [{ id: 't_qa_article', term: 'дом', definition: 'das Haus, Häuser', starred: false }],
      })
      localStorage.setItem(key, JSON.stringify(state))
    })
  }

  /* Each answer starts a fresh round: the set holds a single card. */
  const gradeArticleAnswer = async (text) => {
    await page.goto(BASE + '/set/set_qa_article/write', { waitUntil: 'networkidle' })
    await page.waitForSelector('text=Письмо ·')
    return answerAndRead(text)
  }

  const prompts = new Map(CARDS)

  await step('all four screenshot cards accept the full answer', async () => {
    await page.goto(BASE + '/set/set_qa_answers/learn', { waitUntil: 'networkidle' })
    await page.waitForSelector('text=Заучивание · раунд 1')
    const seen = new Set()
    for (let i = 0; i < 4; i++) {
      const prompt = (await page.locator('p.text-2xl').first().innerText()).trim()
      const expected = prompts.get(prompt)
      if (!expected) throw new Error('unexpected prompt: ' + prompt)
      seen.add(prompt)
      // type the answer exactly as the card shows it
      const verdict = await answerAndRead(expected)
      if (verdict !== 'correct') throw new Error(`"${expected}" graded ${verdict}`)
      await page.getByRole('button', { name: /Дальше/ }).click()
      await page.waitForTimeout(250)
    }
    if (seen.size !== 4) throw new Error('only saw ' + seen.size + ' distinct cards')
  })

  await step('answers typed without the slash / ellipsis are accepted', async () => {
    await page.goto(BASE + '/set/set_qa_answers/write', { waitUntil: 'networkidle' })
    await page.waitForSelector('text=Письмо ·')
    const variants = {
      'женат / замужем': 'женат замужем',
      'разведён / разведена': 'разведён разведена',
      'я из …': 'я из',
      'я живу в …': 'я живу в',
    }
    for (let i = 0; i < 4; i++) {
      const prompt = (await page.locator('p.text-2xl').first().innerText()).trim()
      const expected = prompts.get(prompt)
      const verdict = await answerAndRead(variants[expected])
      if (verdict !== 'correct') throw new Error(`"${variants[expected]}" for "${expected}" graded ${verdict}`)
      await page.getByRole('button', { name: /Дальше/ }).click()
      await page.waitForTimeout(250)
    }
  })

  await step('the typo from the screenshot counts as "почти"', async () => {
    await page.goto(BASE + '/set/set_qa_answers/write', { waitUntil: 'networkidle' })
    await page.waitForSelector('text=Письмо ·')
    for (let i = 0; i < 4; i++) {
      const prompt = (await page.locator('p.text-2xl').first().innerText()).trim()
      if (prompts.get(prompt) === 'разведён / разведена') {
        const verdict = await answerAndRead('резведён / разведена')
        if (verdict !== 'typo') throw new Error('graded ' + verdict + ', expected typo')
        await page.screenshot({ path: ARTIFACTS + '/ans-typo.png' })
        return
      }
      await page.locator('input').first().fill('x')
      await page.keyboard.press('Enter')
      await page.getByRole('button', { name: /Дальше/ }).click()
      await page.waitForTimeout(250)
    }
    throw new Error('card not reached')
  })

  await step('a format hint is shown before answering', async () => {
    await page.goto(BASE + '/set/set_qa_answers/write', { waitUntil: 'networkidle' })
    await page.waitForSelector('text=Письмо ·')
    const body = await page.locator('body').innerText()
    if (!/Достаточно одного варианта|Многоточие в конце|Текст в скобках/.test(body)) {
      throw new Error('no hint rendered: ' + body.slice(0, 300))
    }
    await page.screenshot({ path: ARTIFACTS + '/ans-hint.png' })
  })

  await step('a plainly wrong answer is still wrong', async () => {
    const verdict = await answerAndRead('собака')
    if (verdict !== 'wrong') throw new Error('graded ' + verdict)
  })

  await step('a wrong article is a wrong answer, a missing one only "почти"', async () => {
    await seedArticleSet()
    const cases = [
      ['das Haus', 'correct'],
      ['der Haus', 'wrong-article'],
      ['Haus', 'missing-article'],
      ['Häuser', 'correct'],
      ['собака', 'wrong'],
    ]
    for (const [answer, want] of cases) {
      const got = await gradeArticleAnswer(answer)
      if (got !== want) throw new Error(`"${answer}" graded ${got}, expected ${want}`)
      note(`${answer} -> ${got}`)
    }
    await page.screenshot({ path: ARTIFACTS + '/ans-article.png' })
  })

  await step('turning "Требовать артикль" off accepts any article again', async () => {
    await page.goto(BASE + '/settings', { waitUntil: 'networkidle' })
    const row = page.locator('text=Требовать артикль')
    if (!(await row.count())) throw new Error('the setting is missing from /settings')
    await page.evaluate(() => {
      const key = 'quizmaster.state.v1'
      const state = JSON.parse(localStorage.getItem(key))
      state.settings.requireArticle = false
      localStorage.setItem(key, JSON.stringify(state))
    })
    const got = await gradeArticleAnswer('der Haus')
    if (got !== 'correct') throw new Error('graded ' + got + ' with the setting off')
    await page.evaluate(() => {
      const key = 'quizmaster.state.v1'
      const state = JSON.parse(localStorage.getItem(key))
      state.settings.requireArticle = true
      localStorage.setItem(key, JSON.stringify(state))
    })
  })

  console.log('\nerrors: ' + errs.length)
  errs.slice(0, 5).forEach((e) => console.log(e))
  await b.close()
})()
