import type { NodeViewRenderer } from '@tiptap/core'
import { BlockMath, Mathematics } from '@tiptap/extension-mathematics'
import { EditableInlineMath } from './inlineMathNode'
import katex, { type KatexOptions } from 'katex'
import './mathNode.css'

function mathNodeView(inline: boolean, options?: KatexOptions): NodeViewRenderer {
  return ({ node, getPos, editor }) => {
    let current = node
    let editing = false
    let disposed = false
    const dom = document.createElement(inline ? 'span' : 'div')
    dom.dataset.type = inline ? 'inline-math' : 'block-math'
    dom.className = 'tiptap-mathematics-render'
    dom.contentEditable = 'false'
    const preview = document.createElement(inline ? 'span' : 'div')
    preview.className = 'block-math-inner'
    const source = document.createElement('textarea')
    source.className = 'block-math-source'
    source.setAttribute('aria-label', '公式源码')
    source.setAttribute('data-editor-shortcuts', 'ignore')
    source.spellcheck = false
    source.rows = inline ? 1 : 2
    source.wrap = 'off'
    source.hidden = true
    const error = document.createElement(inline ? 'span' : 'div')
    error.className = 'block-math-error-message'
    error.setAttribute('role', 'alert')
    dom.append(preview, source, error)
    const render = () => {
      const latex = String(current.attrs.latex ?? '')
      dom.dataset.latex = latex
      error.textContent = ''
      error.hidden = true
      try {
        katex.render(latex, preview, { ...options, displayMode: !inline, throwOnError: true })
      } catch (cause) {
        preview.textContent = latex
        error.textContent = cause instanceof Error ? cause.message : String(cause)
        error.hidden = false
      }
      if (!editing) source.value = latex
    }
    const commit = () => {
      if (!editing) return
      editing = false
      source.hidden = true
      dom.classList.remove('is-editing')
      preview.hidden = false
      const pos = getPos()
      if (typeof pos === 'number' && source.value !== current.attrs.latex) {
        editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, latex: source.value }))
      }
      render()
    }
    const edit = () => {
      if (disposed || !editor.isEditable || editing) return
      editing = true
      dom.classList.add('is-editing')
      source.value = String(current.attrs.latex ?? '')
      source.hidden = false
      preview.hidden = true
      source.focus()
    }
    dom.addEventListener('dblclick', event => {
      if (!editor.isEditable) return
      event.preventDefault()
      edit()
    })
    source.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) {
        event.preventDefault()
        commit()
        editor.view.focus()
      }
    })
    source.addEventListener('blur', commit)
    const outside = (event: Event) => {
      if (!dom.contains(event.target as globalThis.Node)) commit()
    }
    document.addEventListener('pointerdown', outside, true)
    render()
    // Empty blocks inserted through the slash menu start directly in source mode.
    // No transient attribute is saved, so reopening a populated formula keeps its preview.
    if (!current.attrs.latex) queueMicrotask(edit)
    return {
      dom,
      update(next) {
        if (next.type !== current.type) return false
        current = next
        render()
        return true
      },
      stopEvent: event => source.contains(event.target as globalThis.Node),
      ignoreMutation: () => true,
      destroy: () => {
        disposed = true
        document.removeEventListener('pointerdown', outside, true)
      },
    }
  }
}

export const EditableBlockMath = BlockMath.extend({
  addNodeView() { return mathNodeView(false, this.options.katexOptions) },
})

export const EditableMathematics = Mathematics.extend({
  addExtensions() {
    return [
      EditableBlockMath.configure({ ...this.options.blockOptions, katexOptions: this.options.katexOptions }),
      EditableInlineMath.configure({ ...this.options.inlineOptions, katexOptions: this.options.katexOptions }),
    ]
  },
})
