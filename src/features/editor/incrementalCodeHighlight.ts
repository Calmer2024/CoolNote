import type { Node } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

type Token = { value?: string; properties?: { className?: string[] }; children?: Token[] }
type Highlighter = {
  registered: (language: string) => boolean
  highlight: (language: string, text: string) => { children: Token[] }
  highlightAuto: (text: string, options: { subset: string[] }) => { children: Token[] }
}

// Keep automatic detection useful without trying every bundled grammar per key.
const automaticLanguages = ['javascript', 'typescript', 'sql', 'java', 'python', 'bash', 'json', 'css', 'xml']

export function incrementalCodeHighlight(name: string, lowlight: Highlighter, defaultLanguage?: string | null) {
  // ProseMirror preserves unchanged nodes across transactions. Cache relative
  // decorations by node identity so moving a block never re-highlights its text.
  const cache = new WeakMap<Node, { from: number; to: number; classes: string }[]>()
  const build = (doc: Node) => {
    const decorations: Decoration[] = []
    doc.descendants((node, pos) => {
      if (node.type.name !== name) return
      let tokens = cache.get(node)
      if (!tokens) {
        tokens = []
        const language = node.attrs.language || defaultLanguage
        const result = language
          ? lowlight.registered(language) ? lowlight.highlight(language, node.textContent) : { children: [] }
          : lowlight.highlightAuto(node.textContent, { subset: automaticLanguages.filter(value => lowlight.registered(value)) })
        let offset = 1
        const visit = (children: Token[], inherited: string[] = []) => {
          for (const token of children) {
            const classes = [...inherited, ...(token.properties?.className ?? [])]
            if (token.children) visit(token.children, classes)
            else {
              const end = offset + (token.value?.length ?? 0)
              if (end > offset && classes.length) tokens!.push({ from: offset, to: end, classes: classes.join(' ') })
              offset = end
            }
          }
        }
        visit(result.children)
        cache.set(node, tokens)
      }
      for (const token of tokens) decorations.push(Decoration.inline(pos + token.from, pos + token.to, { class: token.classes }))
      return false
    })
    return DecorationSet.create(doc, decorations)
  }
  const plugin: Plugin<DecorationSet> = new Plugin({
    key: new PluginKey('incrementalCodeHighlight'),
    state: {
      init: (_, state) => build(state.doc),
      apply: (transaction, previous) => transaction.docChanged ? build(transaction.doc) : previous,
    },
    props: { decorations: state => plugin.getState(state) },
  })
  return plugin
}
