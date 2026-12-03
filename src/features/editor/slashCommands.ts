import { Extension, type Editor, type ChainedCommands } from '@tiptap/core'
import { Plugin, PluginKey, TextSelection, type EditorState } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { closeHistory } from '@tiptap/pm/history'
import type { ResolvedPos } from '@tiptap/pm/model'

export type SlashSession = { id: number; from: number; to: number; query: string; pending?: boolean }
export const slashKey = new PluginKey<SlashSession | null>('coolnoteSlashCommands')
let nextId = 0
const allowedAncestors = new Set(['doc', 'blockquote', 'highlightBlock'])
function allowedSlashAncestors(position: ResolvedPos) {
  for (let depth = 0; depth < position.depth; depth++) {
    if (!allowedAncestors.has(position.node(depth).type.name)) return false
  }
  return true
}

export function emptySlashContext(state: EditorState) {
  const { selection } = state
  const { $from } = selection
  if (!(selection instanceof TextSelection) || !selection.empty ||
      $from.parent.type.name !== 'paragraph' || $from.parent.content.size !== 0 ||
      state.storedMarks?.some(mark => mark.type.spec.code)) return false
  return allowedSlashAncestors($from)
}

export const slashSession = (editor: Editor) => slashKey.getState(editor.state) ?? null
export function closeSlash(editor: Editor) {
  if (!editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(slashKey, { close: true }))
}
export function parkSlash(editor: Editor, id: number) {
  if (slashSession(editor)?.id !== id) return false
  editor.view.dispatch(editor.state.tr.setMeta(slashKey, { pending: true }))
  return true
}

/** Consume the tracked command and apply the edit in the same history transaction. */
export function executeSlash(editor: Editor, id: number, apply: (chain: ChainedCommands) => ChainedCommands) {
  const session = slashSession(editor)
  if (!session || session.id !== id || !editor.isEditable) return false
  const probe = editor.can().chain().deleteRange({ from: session.from, to: session.to }).setTextSelection(session.from)
  if (!apply(probe).run()) return false
  const chain = editor.chain().command(({ tr }) => {
    closeHistory(tr)
    tr.setMeta(slashKey, { close: true })
    return true
  }).deleteRange({ from: session.from, to: session.to }).setTextSelection(session.from)
  return apply(chain).run()
}

type Options = {
  onChange: (session: SlashSession | null, view: EditorView) => void
  onKeyDown: (event: KeyboardEvent) => boolean
}

export const SlashCommands = Extension.create<Options>({
  name: 'slashCommands',
  priority: 1100,
  addOptions: () => ({ onChange: () => {}, onKeyDown: () => false }),
  addProseMirrorPlugins() {
    const options = this.options
    let compositionFrom: number | null = null
    let compositionTimer: ReturnType<typeof setTimeout> | undefined
    return [new Plugin<SlashSession | null>({
      key: slashKey,
      state: {
        init: () => null,
        apply(tr, previous, _old, state) {
          const meta = tr.getMeta(slashKey)
          if (meta?.close || tr.getMeta('preventUpdate')) return null
          if (meta?.start) {
            const from = meta.start.from as number
            return { id: ++nextId, from, to: from + 1, query: '' }
          }
          if (!previous) return null
          const start = tr.mapping.mapResult(previous.from, 1)
          const end = tr.mapping.mapResult(previous.to, 1)
          if (start.deleted || end.deletedAcross || start.pos >= end.pos) return null
          const $start = state.doc.resolve(start.pos)
          const $end = state.doc.resolve(end.pos)
          if (!allowedSlashAncestors($start) || !$start.sameParent($end) || $start.parent.type.name !== 'paragraph' ||
              $start.parentOffset !== 0 || $end.parentOffset !== $end.parent.content.size) return null
          const text = state.doc.textBetween(start.pos, end.pos, '\n', '\0')
          if (!/^\/[^/\n\0]*$/.test(text)) return null
          if (previous.pending && text !== '/' + previous.query) return null
          const pending = meta?.pending || previous.pending
          if (!pending && (!state.selection.empty || state.selection.from < start.pos + 1 ||
              state.selection.from > end.pos || tr.getMeta('pointer'))) return null
          return { ...previous, from: start.pos, to: end.pos, query: text.slice(1), pending }
        },
      },
      props: {
        handleTextInput(view, from, to, text) {
          if (view.composing || text !== '/' || from !== to || !view.editable || !emptySlashContext(view.state)) return false
          view.dispatch(view.state.tr.insertText('/', from, to).setMeta(slashKey, { start: { from } }))
          return true
        },
        handleKeyDown(view, event) {
          const session = slashKey.getState(view.state)
          if (!session || session.pending || event.isComposing || event.keyCode === 229 || view.composing) return false
          if (event.key === 'Escape') {
            view.dispatch(view.state.tr.setMeta(slashKey, { close: true }))
            return true
          }
          if (options.onKeyDown(event)) return true
          if (event.key === 'Enter' || event.key === 'Tab') view.dispatch(view.state.tr.setMeta(slashKey, { close: true }))
          return false
        },
        handleDOMEvents: {
          blur(view) {
            if (!slashKey.getState(view.state)?.pending) view.dispatch(view.state.tr.setMeta(slashKey, { close: true }))
            return false
          },
          compositionstart(view) {
            compositionFrom = emptySlashContext(view.state) ? view.state.selection.from : null
            return false
          },
          compositionend(view) {
            const from = compositionFrom
            const committedState = view.state
            compositionFrom = null
            clearTimeout(compositionTimer)
            compositionTimer = setTimeout(() => {
              if (from === null || view.isDestroyed || !view.editable || view.state !== committedState) return
              const { selection, doc } = view.state
              if (selection.empty && selection.from === from + 1 && allowedSlashAncestors(selection.$from) && selection.$from.parent.type.name === 'paragraph' &&
                  selection.$from.parent.content.size === 1 && doc.textBetween(from, from + 1) === '/') {
                view.dispatch(view.state.tr.setMeta(slashKey, { start: { from } }))
              }
            }, 0)
            return false
          },
        },
        decorations(state) {
          const session = slashKey.getState(state)
          return session && !session.pending ? DecorationSet.create(state.doc, [
            Decoration.inline(session.from, session.to, { 'data-slash-session': String(session.id) }),
          ]) : null
        },
      },
      view(view) {
        return {
          update(current, previous) {
            const session = slashKey.getState(current.state) ?? null
            if (session !== slashKey.getState(previous)) options.onChange(session?.pending ? null : session, current)
          },
          destroy() { clearTimeout(compositionTimer); options.onChange(null, view) },
        }
      },
    })]
  },
})
