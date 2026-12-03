import { expect, it, vi } from 'vitest'
import { Schema } from '@tiptap/pm/model'
import { EditorState } from '@tiptap/pm/state'
import { incrementalCodeHighlight } from './incrementalCodeHighlight'

it('limits automatic detection to supported candidates and leaves explicit unknown languages as plain text', () => {
  const schema = new Schema({ nodes: {
    doc: { content: 'codeBlock*' }, text: {},
    codeBlock: { content: 'text*', attrs: { language: { default: null } } },
  } })
  const highlight = vi.fn(() => ({ children: [] }))
  const highlightAuto = vi.fn(() => ({ children: [] }))
  const plugin = incrementalCodeHighlight('codeBlock', { registered: language => language === 'sql', highlight, highlightAuto })
  EditorState.create({ schema, doc: schema.node('doc', null, [
    schema.node('codeBlock', null, schema.text('select 1')),
    schema.node('codeBlock', { language: 'unknown' }, schema.text('plain text')),
  ]), plugins: [plugin] })
  expect(highlightAuto).toHaveBeenCalledExactlyOnceWith('select 1', { subset: ['sql'] })
  expect(highlight).not.toHaveBeenCalled()
})

it('highlights only changed blocks and repositions cached tokens through insertion, deletion and language changes', () => {
  const schema = new Schema({ nodes: {
    doc: { content: 'block*' }, text: { group: 'inline' },
    paragraph: { group: 'block', content: 'text*' },
    codeBlock: { group: 'block', content: 'text*', attrs: { language: { default: 'sql' } } },
  } })
  const highlight = vi.fn((_language: string, text: string) => ({ children: [{ properties: { className: ['hljs-keyword'] }, children: [{ value: text }] }] }))
  const auto = vi.fn((text: string) => ({ children: [{ value: text }] }))
  const plugin = incrementalCodeHighlight('codeBlock', { registered: () => true, highlight, highlightAuto: auto })
  const code = (text: string) => schema.node('codeBlock', null, schema.text(text))
  let state = EditorState.create({ schema, doc: schema.node('doc', null, [code('select 1'), code('select 2')]), plugins: [plugin] })
  expect(highlight).toHaveBeenCalledTimes(2)
  highlight.mockClear()
  state = state.apply(state.tr.insertText('x', 2))
  expect(highlight).toHaveBeenCalledTimes(1)
  highlight.mockClear()
  state = state.apply(state.tr.insert(0, schema.node('paragraph', null, schema.text('prefix'))))
  expect(highlight).not.toHaveBeenCalled()
  const firstPos = state.doc.child(0).nodeSize
  expect(plugin.getState(state)!.find()[0].from).toBe(firstPos + 1)
  state = state.apply(state.tr.setNodeMarkup(firstPos, undefined, { language: 'java' }))
  expect(highlight).toHaveBeenCalledTimes(1)
  expect(highlight.mock.calls[0][0]).toBe('java')
  state = state.apply(state.tr.delete(firstPos, firstPos + state.doc.child(1).nodeSize))
  expect(plugin.getState(state)!.find()).toHaveLength(1)
  expect(auto).not.toHaveBeenCalled()
})
