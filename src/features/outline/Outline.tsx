import { memo } from 'react'
import type {
  DocumentNode,
  VersionedDocument,
} from '../../shared/tauri/contracts'
import { Icon } from '../../shared/components/Icon'

export type OutlineItem = {
  blockId: string
  level: number
  text: string
}

function nodeText(node: DocumentNode): string {
  if (typeof node.text === 'string') return node.text
  return node.content?.map(nodeText).join('') ?? ''
}

export function deriveOutline(document: VersionedDocument): OutlineItem[] {
  const seen = new Set<string>()
  return document.content.flatMap((node) => {
    if (node.type !== 'heading') return []
    const blockId = node.attrs?.blockId
    const level = node.attrs?.level
    const text = nodeText(node).trim()
    if (typeof blockId !== 'string' || typeof level !== 'number' || !text || seen.has(blockId)) {
      return []
    }
    seen.add(blockId)
    return [{ blockId, level, text }]
  })
}

type OutlineProps = {
  items: OutlineItem[]
  collapsed?: boolean
  onToggle?: () => void
  onNavigate?: (blockId: string) => void
}

// Toggling the panel must not reconcile every heading in a long document.
const OutlineEntries = memo(function OutlineEntries({ items, onNavigate }: Pick<OutlineProps, 'items' | 'onNavigate'>) {
  return <>{items.map((item) => (
    <button
      className="outline-link"
      type="button"
      key={item.blockId}
      style={{ paddingLeft: `${5 + (item.level - 1) * 12}px` }}
      onClick={() => onNavigate?.(item.blockId)}
    >
      {item.text}
    </button>
  ))}{!items.length && <span className="outline-empty">暂无标题</span>}</>
})

export function Outline({ items, collapsed = false, onToggle, onNavigate }: OutlineProps) {
  return (
    <aside
      className="outline"
      aria-label="文章大纲"
      data-collapsed={collapsed}
    >
      <div className="outline-header">
        <button
          className="outline-title-toggle"
          type="button"
          aria-label={collapsed ? '展开大纲' : '收起大纲'}
          aria-expanded={!collapsed}
          onClick={onToggle}
        >
          <Icon name="list-ordered" testId="outline-toggle-icon" />
          <span>文章大纲</span>
        </button>
      </div>
      <nav aria-label="大纲导航" inert={collapsed} aria-hidden={collapsed}>
        <OutlineEntries items={items} onNavigate={onNavigate} />
      </nav>
    </aside>
  )
}
