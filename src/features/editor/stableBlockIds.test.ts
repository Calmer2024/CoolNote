import { Editor } from '@tiptap/core'
import { TableKit } from '@tiptap/extension-table'
import StarterKit from '@tiptap/starter-kit'
import { describe, expect, it } from 'vitest'

import { StableBlockIds } from './NoteEditor'

describe('StableBlockIds', () => {
  it('preserves table block IDs without making tables focus targets', () => {
    const editor = new Editor({
      extensions: [StarterKit, TableKit, StableBlockIds],
      content: '<h2 data-block-id="heading-id">Heading</h2><table data-block-id="table-id"><tr><td>Cell</td></tr></table>',
    })

    try {
      const table = editor.view.dom.querySelector('table')
      expect(table?.getAttribute('data-block-id')).toBe('table-id')
      expect(table?.hasAttribute('tabindex')).toBe(false)
      expect(editor.view.dom.querySelector('h2')?.getAttribute('tabindex')).toBe('-1')
    } finally {
      editor.destroy()
    }
  })

  it('assigns a unique block id to every paragraph created by Enter', () => {
    const originalId = crypto.randomUUID()
    const editor = new Editor({
      extensions: [StarterKit, StableBlockIds],
      content: {
        type: 'doc',
        content: [{
          type: 'paragraph',
          attrs: { blockId: originalId },
          content: [{ type: 'text', text: 'first' }],
        }],
      },
    })

    for (let index = 0; index < 5; index += 1) {
      editor.commands.setTextSelection(editor.state.doc.content.size - 1)
      expect(editor.commands.splitBlock()).toBe(true)
    }

    const blockIds: string[] = []
    editor.state.doc.forEach(node => blockIds.push(node.attrs.blockId))
    expect(blockIds).toHaveLength(6)
    expect(new Set(blockIds).size).toBe(blockIds.length)
    expect(blockIds[0]).toBe(originalId)
    editor.destroy()
  })
})
// @vitest-environment jsdom
