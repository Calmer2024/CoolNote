import assert from 'node:assert/strict'
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge', headless: true })
const page = await browser.newPage()
const errors = []
page.on('pageerror', error => errors.push(error.message))
const checks = []
async function check(name, run) { await run(); checks.push(name); console.log(`PASS ${name}`) }
try {
  await page.goto(`${process.env.SLASH_TEST_URL || 'http://127.0.0.1:4193'}/scripts/fixtures/slash-editor.html`)
  const root = page.locator('.tiptap')
  const menu = page.locator('.slash-menu')
  await root.waitFor()
  const reset = async (html = '<p></p>', position) => {
    await page.evaluate(({ html, position }) => {
      const e = document.querySelector('.tiptap').editor
      e.commands.setContent(html, { parseOptions: { preserveWhitespace: 'full' } }); e.commands.focus(position ?? 'end')
    }, { html, position })
    await page.waitForTimeout(60)
  }
  await check('actual input, filtering, keyboard execution and single undo', async () => {
    await reset(); await page.keyboard.type('/'); await menu.waitFor()
    await page.keyboard.type('h2'); await page.getByRole('option', { name: /二级标题/ }).waitFor()
    await page.keyboard.press('Enter'); await menu.waitFor({ state: 'hidden' }); assert.equal(await root.locator('h2').count(), 1)
    await page.keyboard.press('Control+z'); assert.equal((await root.innerText()).trim(), '/h2'); assert.equal(await menu.count(), 0)
  })
  await check('Escape, refocus, selection and scroll never reopen old input', async () => {
    await reset(); await page.keyboard.type('/'); await menu.waitFor(); await page.keyboard.press('Escape')
    await page.locator('#switch-note').focus()
    await root.click(); await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowRight'); await page.mouse.wheel(0, 400)
    await page.waitForTimeout(80); assert.equal(await menu.count(), 0)
  })
  await check('body text, existing suffix, spaces and soft breaks do not trigger', async () => {
    for (const [html, position] of [['<p>正文</p>', 'end'], ['<p>正文</p>', 1], ['<p> </p>', 'end'], ['<p>正文<br></p>', 'end']]) {
      await reset(html, position); await page.keyboard.type('/'); await page.waitForTimeout(60); assert.equal(await menu.count(), 0, html)
    }
  })
  await check('paste and document load do not activate', async () => {
    await reset('<p>/h2</p>'); assert.equal(await menu.count(), 0)
    await reset(); await root.evaluate(dom => {
      const data = new DataTransfer(); data.setData('text/plain', '/h2')
      dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
    }); await page.waitForTimeout(60); assert.equal(await menu.count(), 0)
  })
  await check('bullet, ordered, task and nested lists never trigger', async () => {
    for (const html of ['<ul><li><p></p></li></ul>', '<ol><li><p></p></li></ol>', '<ul data-type="taskList"><li data-type="taskItem"><p></p></li></ul>', '<ul><li><p>parent</p><ol><li><p></p></li></ol></li></ul>']) {
      await reset(html)
      await root.evaluate(dom => {
        const e = dom.editor; let position = null
        e.state.doc.descendants((node, pos) => { if (position === null && node.type.name === 'paragraph' && node.content.size === 0) position = pos + 1 })
        e.commands.focus(position)
      })
      await page.keyboard.type('/'); await page.waitForTimeout(60)
      assert.equal(await menu.count(), 0, html); assert.match(await root.innerText(), /\//)
    }
  })
  await check('zero-result Enter inserts a new paragraph', async () => {
    await reset(); await page.keyboard.type('/zzzzzzzzz'); await menu.waitFor()
    await page.keyboard.press('Enter'); assert.equal(await menu.count(), 0); assert.equal(await root.locator('p').count(), 2)
  })
  await check('mouse execution and menu navigation preserve focus', async () => {
    await reset(); await page.keyboard.type('/'); await menu.waitFor(); await page.keyboard.press('ArrowDown')
    const selected = page.getByRole('option', { selected: true }); assert.match(await selected.innerText(), /一级标题/)
    await page.getByRole('option', { name: /二级标题/ }).click(); assert.equal(await root.locator('h2').count(), 1)
  })
  await check('selector cancellation preserves slash text', async () => {
    await reset(); await page.keyboard.type('/'); await menu.waitFor(); await page.getByRole('option', { name: /网址卡片/ }).click()
    await page.keyboard.press('Escape'); assert.equal((await root.innerText()).trim(), '/'); assert.equal(await menu.count(), 0)
  })
  await check('switching notes invalidates an active command', async () => {
    await reset(); await page.keyboard.type('/'); await menu.waitFor(); await page.locator('#switch-note').click()
    await page.waitForTimeout(100); assert.equal(await menu.count(), 0); assert.equal((await root.innerText()).trim(), '')
  })
  await check('IME composition updates the query without executing Enter', async () => {
    await reset(); await page.keyboard.type('/'); await menu.waitFor()
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Input.imeSetComposition', { text: '标题', selectionStart: 2, selectionEnd: 2 })
    await root.evaluate(dom => dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229, isComposing: true, bubbles: true, cancelable: true })))
    assert.equal(await root.locator('h1,h2,h3').count(), 0)
    await cdp.send('Input.insertText', { text: '标题' }); await page.waitForTimeout(100)
    assert.equal(await menu.count(), 1); assert.match(await menu.innerText(), /搜索：标题/)
    await cdp.detach()
  })
  await check('attachment selector cancellation and late completion are safe', async () => {
    await reset(); await page.keyboard.type('/'); await menu.waitFor()
    const chooser = page.waitForEvent('filechooser')
    await page.getByRole('option', { name: /图片或附件/ }).click(); await chooser
    await page.locator('input[type=file]').evaluate(input => input.dispatchEvent(new Event('cancel', { bubbles: true })))
    assert.equal((await root.innerText()).trim(), '/')
    await reset(); await page.keyboard.type('/'); await menu.waitFor()
    const nextChooser = page.waitForEvent('filechooser'); await page.getByRole('option', { name: /图片或附件/ }).click()
    await (await nextChooser).setFiles({ name: 'sample.txt', mimeType: 'text/plain', buffer: Buffer.from('test') })
    await page.locator('#switch-note').click(); await page.waitForTimeout(350)
    assert.equal((await root.innerText()).trim(), ''); assert.equal(await root.locator('.editor-media').count(), 0)
  })
  assert.deepEqual(errors, [])
  console.log(`Browser regression passed: ${checks.length} scenarios.`)
} finally { await browser.close() }
