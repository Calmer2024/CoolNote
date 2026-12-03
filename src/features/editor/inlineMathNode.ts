import { InlineMath } from '@tiptap/extension-mathematics'
import { mergeAttributes } from '@tiptap/core'
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import katex from 'katex'

const inlineMathKey = new PluginKey<boolean>('editableInlineMath')

export const EditableInlineMath = InlineMath.extend({
  atom: false,
  selectable: false,
  content: 'text*',

  addAttributes() {
    return { ...this.parent?.(), sourceInitialized: { default: false, rendered: false } }
  },
  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { 'data-type': 'inline-math' }), 0]
  },

  addKeyboardShortcuts() {
    return {
      Backspace: () => {
        const { state, view } = this.editor
        const { $from, empty } = state.selection
        if (!empty || $from.parent.type.name === this.name) return false
        const before = $from.nodeBefore
        if (before?.type.name !== this.name) return false
        // From the right edge, delete just the closing delimiter and leave text.
        const source = before.textContent || `$${before.attrs.latex ?? ''}$`
        const start = $from.pos - before.nodeSize
        const text = source.slice(0, -1)
        const tr = state.tr.replaceWith(start, $from.pos, text ? state.schema.text(text, before.marks) : [])
        view.dispatch(tr.setSelection(TextSelection.create(tr.doc, start + text.length)))
        return true
      },
      Delete: () => {
        const { state, view } = this.editor
        const { $from, empty } = state.selection
        const after = $from.nodeAfter
        if (!empty || after?.type.name !== this.name) return false
        const source = after.textContent || `$${after.attrs.latex ?? ''}$`
        const text = source.slice(1)
        const tr = state.tr.replaceWith($from.pos, $from.pos + after.nodeSize, text ? state.schema.text(text, after.marks) : [])
        view.dispatch(tr.setSelection(TextSelection.create(tr.doc, $from.pos)))
        return true
      },
      ArrowLeft: () => {
        const { $from, empty } = this.editor.state.selection
        const before = $from.nodeBefore
        if (!empty || before?.type.name !== this.name) return false
        return this.editor.commands.setTextSelection($from.pos - 1)
      },
      ArrowRight: () => {
        const { $from, empty } = this.editor.state.selection
        const after = $from.nodeAfter
        if (!empty || after?.type.name !== this.name) return false
        return this.editor.commands.setTextSelection($from.pos + 1)
      },
      Enter: () => {
        const { $from } = this.editor.state.selection
        if ($from.parent.type.name !== this.name) return false
        return this.editor.commands.setTextSelection($from.after())
      },
    }
  },

  addProseMirrorPlugins() {
    return [new Plugin({
      key: inlineMathKey,
      state: {
        init: () => false,
        apply: (tr, focused) => typeof tr.getMeta(inlineMathKey) === 'boolean' ? tr.getMeta(inlineMathKey) : focused,
      },
      // Upgrade legacy attr-only nodes; keep latex compatible with existing saves
      // and exports. Removing either delimiter unwraps into ordinary paragraph text.
      appendTransaction: (transactions, _old, state) => {
        if (!transactions.some(tr => tr.docChanged || tr.getMeta(inlineMathKey) === 'init')) return null
        const changes: Array<{ pos: number; node: typeof state.doc }> = []
        state.doc.descendants((node, pos) => {
          if (node.type.name === this.name) { changes.push({ pos, node }); return false }
        })
        const tr = state.tr
        for (const { pos, node } of changes.reverse()) {
          if (!node.content.size && !node.attrs.sourceInitialized) {
            tr.replaceWith(pos, pos + node.nodeSize, node.type.create({ ...node.attrs, sourceInitialized: true }, state.schema.text(`$${node.attrs.latex ?? ''}$`), node.marks))
            continue
          }
          const source = node.textContent
          if (source.length < 2 || !source.startsWith('$') || !source.endsWith('$') || source.slice(1, -1).includes('$')) {
            tr.replaceWith(pos, pos + node.nodeSize, source ? state.schema.text(source, node.marks) : [])
          } else if (node.attrs.latex !== source.slice(1, -1) || !node.attrs.sourceInitialized) {
            tr.setNodeMarkup(pos, undefined, { ...node.attrs, sourceInitialized: true, latex: source.slice(1, -1) })
          }
        }
        return tr.docChanged ? tr : null
      },
      props: {
        handleDOMEvents: {
          focus: view => { view.dispatch(view.state.tr.setMeta(inlineMathKey, true)); return false },
          blur: view => { view.dispatch(view.state.tr.setMeta(inlineMathKey, false)); return false },
        },
        decorations: state => {
          const decorations: Decoration[] = []
          const { from, to } = state.selection
          state.doc.descendants((node, pos) => {
            if (node.type.name !== this.name) return
            const active = inlineMathKey.getState(state) && from > pos && to < pos + node.nodeSize
            if (active) decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: 'is-editing' }))
            if (node.content.size >= 2) {
              decorations.push(Decoration.inline(pos + 1, pos + 2, { class: 'inline-math-delimiter' }))
              decorations.push(Decoration.inline(pos + node.nodeSize - 2, pos + node.nodeSize - 1, { class: 'inline-math-delimiter' }))
            }
            return false
          })
          return DecorationSet.create(state.doc, decorations)
        },
      },
      view: view => {
        let disposed = false
        queueMicrotask(() => {
          if (!disposed && !view.isDestroyed) view.dispatch(view.state.tr.setMeta(inlineMathKey, 'init').setMeta('addToHistory', false))
        })
        return { destroy: () => { disposed = true } }
      },
    })]
  },

  addNodeView() {
    return ({ node, editor, getPos }) => {
      let current = node
      const dom = document.createElement('span')
      dom.dataset.type = 'inline-math'
      dom.className = 'editable-inline-math'
      const source = document.createElement('span')
      source.className = 'inline-math-source'
      const preview = document.createElement('span')
      preview.className = 'inline-math-preview'
      preview.contentEditable = 'false'
      const error = document.createElement('span')
      error.className = 'block-math-error-message'
      error.contentEditable = 'false'
      error.setAttribute('role', 'alert')
      dom.append(source, preview, error)
      const render = () => {
        const latex = current.content.size ? current.textContent.slice(1, -1) : String(current.attrs.latex ?? '')
        dom.dataset.latex = latex
        error.hidden = true
        error.textContent = ''
        try {
          katex.render(latex, preview, { ...this.options.katexOptions, displayMode: false, throwOnError: true })
        } catch (cause) {
          preview.textContent = latex
          error.hidden = false
          error.textContent = cause instanceof Error ? cause.message : String(cause)
        }
      }
      preview.addEventListener('mousedown', event => {
        if (!editor.isEditable) return
        event.preventDefault()
        const pos = getPos()
        if (typeof pos !== 'number') return
        // The selection remains a text cursor, never a whole-node selection.
        editor.commands.setTextSelection(pos + Math.max(1, current.nodeSize - 2))
        editor.view.focus()
      })
      render()
      return {
        dom, contentDOM: source,
        update(next) {
          if (next.type !== current.type) return false
          current = next
          render()
          return true
        },
        stopEvent: event => preview.contains(event.target as globalThis.Node),
        ignoreMutation: mutation => mutation.type !== 'selection' && !source.contains(mutation.target),
      }
    }
  },
})
