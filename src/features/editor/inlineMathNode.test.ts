// @vitest-environment jsdom
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { TextSelection } from '@tiptap/pm/state'
import { afterEach, expect, it } from 'vitest'
import { EditableMathematics } from './mathNode'
import { MarkdownSyntaxNormalizer } from './markdownShortcuts'
import { createSnapshotSerializer } from './editorSnapshot'
import { StableBlockIds } from './NoteEditor'

let editor: Editor
afterEach(() => { editor?.destroy(); document.body.replaceChildren() })
async function mount(latex = 'a+b') {
  const element = document.createElement('div')
  document.body.append(element)
  editor = new Editor({ element, extensions: [StarterKit, StableBlockIds, EditableMathematics, MarkdownSyntaxNormalizer], content: {
    type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'text', text: '前' }, { type: 'inlineMath', attrs: { latex } }, { type: 'text', text: '后' },
    ] }],
  } })
  await Promise.resolve()
  const formula = element.querySelector<HTMLElement>('[data-type="inline-math"]')!
  return { element, formula }
}
const math = () => {
  let pos = 0
  editor.state.doc.descendants((node, at) => { if (node.type.name === 'inlineMath') pos = at })
  return { pos, node: editor.state.doc.nodeAt(pos)! }
}
it('roundtrips initialized legacy math without changing the saved source on reopen', async () => {
  await mount('x')
  const first = createSnapshotSerializer()(editor.state.doc, '公式')
  const formula = first.documentJson.content[0].content?.find(node => node.type === 'inlineMath')
  expect(formula?.content).toEqual([{ type: 'text', text: '$x$' }])
  editor.commands.setContent(first.documentJson, { emitUpdate: false })
  await Promise.resolve()
  expect(createSnapshotSerializer()(editor.state.doc, '公式')).toEqual(first)
  const { pos, node } = math()
  editor.commands.insertContentAt(pos + node.nodeSize - 2, '+y')
  expect(math().node.attrs.latex).toBe('x+y')
  editor.commands.undo()
  expect(math().node.attrs.latex).toBe('x')
  editor.commands.redo()
  expect(math().node.attrs.latex).toBe('x+y')
  const edited = createSnapshotSerializer()(editor.state.doc, '公式')
  editor.commands.setContent(edited.documentJson, { emitUpdate: false })
  await Promise.resolve()
  expect(createSnapshotSerializer()(editor.state.doc, '公式')).toEqual(edited)
})
it('opens a legacy formula with one click and edits native source characters', async () => {
  const { formula } = await mount()
  expect(math().node.isAtom).toBe(false)
  expect(formula.querySelector('textarea')).toBeNull()
  expect(formula.querySelector('.inline-math-source')?.textContent).toBe('$a+b$')
  formula.querySelector('.inline-math-preview')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
  expect(editor.state.selection).toBeInstanceOf(TextSelection)
  expect(formula.classList.contains('is-editing')).toBe(true)
  editor.commands.insertContent('c')
  expect(math().node.textContent).toBe('$a+bc$')
  expect(math().node.attrs.latex).toBe('a+bc')
  editor.commands.setTextSelection(editor.state.doc.content.size - 1)
  expect(formula.classList.contains('is-editing')).toBe(false)
})
it('Backspace from the right removes only the closing dollar, and typing it again restores math', async () => {
  await mount()
  const { pos, node } = math()
  editor.commands.setTextSelection(pos + node.nodeSize)
  expect(editor.commands.keyboardShortcut('Backspace')).toBe(true)
  expect(editor.state.doc.textContent).toBe('前$a+b后')
  expect(editor.state.doc.firstChild?.childCount).toBe(1)
  editor.commands.insertContent('$')
  expect(math().node.attrs.latex).toBe('a+b')
  expect(editor.state.doc.textContent).toBe('前$a+b$后')
})
it('deleting a delimiter inside the source keeps the remaining characters as plain text', async () => {
  await mount()
  const { pos, node } = math()
  editor.commands.deleteRange({ from: pos + node.nodeSize - 2, to: pos + node.nodeSize - 1 })
  expect(editor.state.doc.textContent).toBe('前$a+b后')
  expect(editor.state.doc.firstChild?.childCount).toBe(1)
  editor.commands.undo()
  expect(math().node.attrs.latex).toBe('a+b')
})
it('allows selecting and deleting all source without resurrecting it', async () => {
  await mount()
  const { pos, node } = math()
  editor.commands.deleteRange({ from: pos + 1, to: pos + node.nodeSize - 1 })
  expect(editor.state.doc.textContent).toBe('前后')
})
it('Delete from the left removes only the opening delimiter', async () => {
  await mount()
  editor.commands.setTextSelection(math().pos)
  expect(editor.commands.keyboardShortcut('Delete')).toBe(true)
  expect(editor.state.doc.textContent).toBe('前a+b$后')
  expect(editor.state.doc.firstChild?.childCount).toBe(1)
})
it('keeps parse errors below the source and clears them after editing', async () => {
  const { formula } = await mount('\\frac{')
  const error = formula.querySelector<HTMLElement>('[role="alert"]')!
  expect(error.hidden).toBe(false)
  expect(error.textContent).toContain('KaTeX parse error')
  const { pos, node } = math()
  editor.commands.insertContentAt({ from: pos + 2, to: pos + node.nodeSize - 2 }, '\\frac{1}{2}')
  expect(error.hidden).toBe(true)
  const saved = createSnapshotSerializer()(editor.state.doc, 'Test')
  expect(saved.markdownSnapshot).toContain('$\\frac{1}{2}$')
  const snapshot = saved.documentJson
  editor.commands.setContent(snapshot)
  expect(math().node.attrs.latex).toBe('\\frac{1}{2}')
})
