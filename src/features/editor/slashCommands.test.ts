// @vitest-environment jsdom
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { TableKit } from '@tiptap/extension-table'
import TaskList from '@tiptap/extension-task-list'
import TaskItem from '@tiptap/extension-task-item'
import { afterEach, expect, it, vi } from 'vitest'
import { SlashCommands, slashKey, slashSession, closeSlash, parkSlash, executeSlash } from './slashCommands'
import { slashItems } from './slashCommandItems'

let editor: Editor
afterEach(() => { editor?.destroy(); vi.useRealTimers() })
function create(content = '<p></p>', onKeyDown = (_event: KeyboardEvent) => false) {
  editor = new Editor({ extensions: [StarterKit, TableKit, TaskList, TaskItem, SlashCommands.configure({ onKeyDown })], content, parseOptions: { preserveWhitespace: 'full' } })
  return editor
}
function type(text: string) {
  const { from, to } = editor.state.selection
  const handled = editor.view.someProp('handleTextInput', handler => handler(editor.view, from, to, text, () => editor.state.tr.insertText(text)))
  if (!handled) editor.view.dispatch(editor.state.tr.insertText(text))
}
function key(key: string, isComposing = false) {
  const event = new KeyboardEvent('keydown', { key, isComposing, bubbles: true, cancelable: true })
  return editor.state.plugins.find(plugin => plugin.spec.key === slashKey)!.props.handleKeyDown!.call(null as never, editor.view, event)
}

it('starts only on actual slash input and updates the same session', () => {
  create(); type('/'); const id = slashSession(editor)!.id
  type('标题'); expect(slashSession(editor)).toMatchObject({ id, from: 1, to: 4, query: '标题' })
  editor.commands.deleteRange({ from: 3, to: 4 })
  expect(slashSession(editor)?.query).toBe('标')
  editor.commands.deleteRange({ from: 1, to: 3 })
  expect(slashSession(editor)).toBeNull()
})
it.each(['<p>正文</p>', '<p> </p>', '<h2></h2>', '<pre><code></code></pre>', '<p>正文<br></p>', '<table><tr><td><p></p></td></tr></table>'])('does not activate in %s', content => {
  create(content); editor.commands.setTextSelection(editor.state.doc.content.size - 1); type('/')
  expect(slashSession(editor)).toBeNull()
})
it('does not activate before existing text or in inline code', () => {
  create('<p>正文</p>'); editor.commands.setTextSelection(1); type('/'); expect(slashSession(editor)).toBeNull()
  editor.commands.setContent('<p></p>'); editor.commands.toggleCode(); type('/'); expect(slashSession(editor)).toBeNull()
})
it.each(['<blockquote><p></p></blockquote>'])('allows an empty paragraph in %s', content => {
  create(content); editor.commands.setTextSelection(editor.state.doc.content.size - 1); type('/'); expect(slashSession(editor)).not.toBeNull()
})
it.each([
  '<ul><li><p></p></li></ul>',
  '<ol><li><p></p></li></ol>',
  '<ul data-type="taskList"><li data-type="taskItem"><p></p></li></ul>',
  '<ul><li><p>parent</p><ol><li><p></p></li></ol></li></ul>',
  '<ul><li><p>parent</p><blockquote><p></p></blockquote></li></ul>',
])('does not start inside any list ancestor: %s', content => {
  create(content)
  let position = 0
  editor.state.doc.descendants((node, pos) => { if (node.type.name === 'paragraph' && node.content.size === 0) position ||= pos + 1 })
  editor.commands.setTextSelection(position)
  type('/'); expect(slashSession(editor)).toBeNull()
  expect(editor.getText()).toContain('/')
})
it('closes an active session when its paragraph is converted to a list', () => {
  create(); type('/'); editor.commands.toggleBulletList(); expect(slashSession(editor)).toBeNull()
})
it('does not activate from loading, pasting, selection, focus or undo/redo', () => {
  create('<p>/标题</p>'); editor.commands.setTextSelection(editor.state.doc.content.size - 1); expect(slashSession(editor)).toBeNull()
  editor.commands.setContent('<p></p>'); editor.commands.insertContent('/标题'); expect(slashSession(editor)).toBeNull()
  editor.commands.undo(); editor.commands.redo(); expect(slashSession(editor)).toBeNull()
})
it('Escape closes permanently until another actual trigger', () => {
  create(); type('/'); type('标题'); key('Escape'); expect(slashSession(editor)).toBeNull()
  editor.commands.setTextSelection(2); editor.commands.setTextSelection(4)
  editor.view.dispatch(editor.state.tr.setMeta('focus', true))
  type('字'); expect(slashSession(editor)).toBeNull()
  editor.commands.setContent('<p></p>'); type('/'); expect(slashSession(editor)).not.toBeNull()
})
it('closes when the selection leaves the range or expands', () => {
  create(); type('/'); editor.commands.setTextSelection(1); expect(slashSession(editor)).toBeNull()
  editor.commands.setContent('<p></p>'); type('/'); editor.commands.setTextSelection({ from: 1, to: 2 }); expect(slashSession(editor)).toBeNull()
})
it('closes on blur and pointer selection, preserving literal input', () => {
  create(); type('/'); editor.view.someProp('handleDOMEvents', handlers => handlers.blur?.(editor.view, new FocusEvent('blur')))
  expect(slashSession(editor)).toBeNull(); expect(editor.getText()).toBe('/')
  editor.commands.setContent('<p></p>'); type('/'); editor.view.dispatch(editor.state.tr.setMeta('pointer', true)); expect(slashSession(editor)).toBeNull()
})
it('maps its range when content is inserted before the command', () => {
  create('<p>正文</p><p></p>'); editor.commands.setTextSelection(editor.state.doc.content.size - 1); type('/')
  const previous = slashSession(editor)!
  editor.view.dispatch(editor.state.tr.insertText('新增', 1))
  expect(slashSession(editor)).toMatchObject({ id: previous.id, from: previous.from + 2, to: previous.to + 2 })
})
it('does not consume IME candidate confirmation or navigation', () => {
  const callback = vi.fn(() => true); create('<p></p>', callback); type('/')
  expect(key('Enter', true)).toBeFalsy(); expect(callback).not.toHaveBeenCalled()
  expect(key('ArrowDown')).toBe(true)
})
it('starts from a composition commit of slash, but never from a cancelled or replaced composition', () => {
  vi.useFakeTimers(); create()
  const event = (name: 'compositionstart' | 'compositionend') => editor.view.someProp('handleDOMEvents', handlers => handlers[name]?.(editor.view, new CompositionEvent(name)))
  event('compositionstart'); editor.view.dispatch(editor.state.tr.insertText('/')); event('compositionend'); vi.runAllTimers()
  expect(slashSession(editor)).not.toBeNull()
  closeSlash(editor); editor.commands.setContent('<p></p>')
  event('compositionstart'); editor.view.dispatch(editor.state.tr.insertText('/')); event('compositionend')
  editor.commands.setContent('<p>/</p>'); vi.runAllTimers(); expect(slashSession(editor)).toBeNull()
})
it('keeps a query session through composition updates', () => {
  create(); type('/'); const id = slashSession(editor)!.id
  editor.view.dispatch(editor.state.tr.insertText('标').setMeta('composition', 1))
  editor.view.dispatch(editor.state.tr.insertText('标题', 2, 3).setMeta('composition', 1))
  expect(slashSession(editor)).toMatchObject({ id, query: '标题' })
})
it('invalidates a pending selector when the original command is edited', () => {
  create(); type('/'); const id = slashSession(editor)!.id; parkSlash(editor, id)
  editor.view.dispatch(editor.state.tr.insertText('新正文', 2))
  expect(slashSession(editor)).toBeNull()
  expect(executeSlash(editor, id, chain => chain.setHeading({ level: 2 }))).toBe(false)
  expect(editor.getText()).toBe('/新正文')
})
it('returns zero-result Enter to the editor and closes the session', () => {
  create(); type('/'); type('不存在的命令'); expect(key('Enter')).toBeFalsy(); expect(slashSession(editor)).toBeNull()
})
it('tracks a pending selector, consumes only the mapped range and rejects stale IDs', () => {
  create('<p>正文</p><p></p>'); editor.commands.setTextSelection(editor.state.doc.content.size - 1); type('/')
  const id = slashSession(editor)!.id; expect(parkSlash(editor, id)).toBe(true)
  editor.commands.setTextSelection(1); editor.view.dispatch(editor.state.tr.insertText('新增', 1))
  expect(executeSlash(editor, id, chain => chain.setHeading({ level: 2 }))).toBe(true)
  expect(editor.getHTML()).toContain('<h2></h2>'); expect(editor.getText()).toContain('新增正文')
  expect(executeSlash(editor, id, chain => chain.insertContent('错误'))).toBe(false)
})
it('cancelling pending input preserves the query; replacing the document invalidates it', () => {
  create(); type('/'); type('图片'); const id = slashSession(editor)!.id; parkSlash(editor, id); closeSlash(editor)
  expect(editor.getText()).toBe('/图片'); expect(executeSlash(editor, id, chain => chain)).toBe(false)
  editor.commands.setContent('<p></p>'); type('/'); const next = slashSession(editor)!.id; parkSlash(editor, next)
  editor.commands.setContent('<p>/其他内容</p>'); expect(slashSession(editor)).toBeNull()
})
it('does not delete command input when the requested edit cannot execute', () => {
  create(); type('/'); type('命令'); const id = slashSession(editor)!.id
  expect(executeSlash(editor, id, chain => chain.command(() => false))).toBe(false)
  expect(editor.getText()).toBe('/命令'); expect(slashSession(editor)?.id).toBe(id)
})
it.each(['paragraph', 'heading-2', 'bullet-list', 'ordered-list', 'blockquote', 'code-block'])('executes %s in one undoable transaction', id => {
  create(); type('/'); type('命令');
  const session = slashSession(editor)!; const command = slashItems.find(item => item.id === id)!
  expect(executeSlash(editor, session.id, chain => command.run!(editor, chain))).toBe(true)
  expect(slashSession(editor)).toBeNull(); expect(editor.getText()).not.toContain('/命令')
  editor.commands.undo(); expect(editor.getText()).toBe('/命令'); expect(slashSession(editor)).toBeNull()
  editor.commands.redo(); expect(slashSession(editor)).toBeNull()
})
