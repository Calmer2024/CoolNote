// @vitest-environment jsdom
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { afterEach, expect, it } from 'vitest'
import { EditableMathematics } from './mathNode'

let editor: Editor
afterEach(() => { editor?.destroy(); document.body.replaceChildren() })
function mount(latex = 'x^2', inline = false) {
  const element = document.createElement('div')
  document.body.append(element)
  editor = new Editor({ element, extensions: [StarterKit, EditableMathematics], content: {
    type: 'doc', content: inline
      ? [{ type: 'paragraph', content: [{ type: 'inlineMath', attrs: { latex } }] }]
      : [{ type: 'blockMath', attrs: { latex } }, { type: 'paragraph' }],
  } })
  const block = element.querySelector<HTMLElement>(inline ? '[data-type="inline-math"]' : '[data-type="block-math"]')!
  const source = block.querySelector('textarea')!
  return { element, block, source }
}
it.each(['enter', 'blur', 'outside'])('edits existing formulas and commits on %s', trigger => {
  const { block, source } = mount()
  expect(source.hidden).toBe(true)
  block.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  expect(source.hidden).toBe(false)
  expect(document.activeElement).toBe(source)
  expect(source.value).toBe('x^2')
  source.value = 'y^3'
  if (trigger === 'enter') source.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  if (trigger === 'blur') source.blur()
  if (trigger === 'outside') document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
  expect(source.hidden).toBe(true)
  expect(editor.getJSON().content?.[0].attrs?.latex).toBe('y^3')
  expect(block.querySelector('.katex')).not.toBeNull()
  editor.commands.undo()
  expect(editor.getJSON().content?.[0].attrs?.latex).toBe('x^2')
})
it('shows a separate error below the formula and clears it after correction', () => {
  const { block, source } = mount('\\frac{')
  const error = block.querySelector<HTMLElement>('[role="alert"]')!
  expect(error.hidden).toBe(false)
  expect(error.textContent).toContain('KaTeX parse error')
  expect(block.lastElementChild).toBe(error)
  block.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  source.value = '\\frac{1}{2}'
  source.blur()
  expect(error.hidden).toBe(true)
  expect(error.textContent).toBe('')
  expect(block.querySelector('.katex')).not.toBeNull()
})
it('does not commit Enter while an IME composition is active', () => {
  const { block, source } = mount()
  block.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  source.value = 'z'
  source.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }))
  expect(source.hidden).toBe(false)
  expect(editor.getJSON().content?.[0].attrs?.latex).toBe('x^2')
})

it('opens newly inserted empty formula blocks directly in the source editor', async () => {
  const { source } = mount('')
  await Promise.resolve()
  expect(source.hidden).toBe(false)
  expect(document.activeElement).toBe(source)
  expect(source.wrap).toBe('off')
  source.value = 'x^2'
  source.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  expect(editor.getJSON().content?.[0].attrs?.latex).toBe('x^2')
})
