import { useEffect, useRef } from 'react'
import { FloatingLayer } from '../../shared/components/Overlay'
import { Icon } from '../../shared/components/Icon'
import type { SlashSession } from './slashCommands'
import type { SlashItem } from './slashCommandItems'

type Props = {
  slash: (SlashSession & { left: number; top: number }) | null
  filteredSlashItems: SlashItem[]
  slashIndex: number
  onIndexChange: (index: number) => void
  onChoose: (item: SlashItem) => void
  onDismiss: () => void
}
export function SlashMenu({ slash, filteredSlashItems, slashIndex, onIndexChange, onChoose, onDismiss }: Props) {
  const slashRef = useRef<HTMLDivElement>(null)
  const menuId = `slash-menu-${slash?.id ?? 'closed'}`
  useEffect(() => { slashRef.current?.querySelector('.slash-item.active')?.scrollIntoView({ block: 'nearest' }) }, [slashIndex, slash?.id, slash?.query])
  return (
<FloatingLayer
          open={!!slash}
          point={slash ?? undefined}
          placement="bottom-start"
          gap={4}
          className="slash-menu product-layer"
          onDismiss={onDismiss}
          dismissOnEscape={false}
          role="presentation"
        >
          {slash && (
            <div className="slash-menu-scroll">
              <div className="slash-search">
                <Icon name="search" />
                <span>
                  {slash.query
                    ? `搜索：${slash.query}`
                    : "输入关键词筛选，Enter 使用"}
                </span>
              </div>
              <div ref={slashRef} className="slash-menu-items" role="listbox" id={menuId} aria-label="插入内容块">
                {(["基础块", "媒体与高级内容"] as const).map((section) => {
                  const items = filteredSlashItems.filter(
                    (item) => item.section === section,
                  );
                  return items.length ? (
                    <div className="slash-section" key={section}>
                      <div className="slash-label">{section}</div>
                      {items.map((item) => {
                        const index = filteredSlashItems.indexOf(item);
                        return (
                          <button
                            className={`slash-item${index === slashIndex ? " active" : ""}`}
                            key={item.id}
                            id={`${menuId}-${item.id}`}
                            role="option"
                            aria-selected={index === slashIndex}
                            tabIndex={-1}
                            onMouseDown={(event) => event.preventDefault()}
                            onMouseEnter={() => onIndexChange(index)}
                            onClick={() => onChoose(item)}
                          >
                            {item.badge ? (
                              <span className="slash-type-badge">
                                {item.badge}
                              </span>
                            ) : (
                              <Icon name={item.icon ?? "file-text"} />
                            )}
                            <span className="slash-copy">
                              <span className="slash-name">{item.name}</span>
                              <small>{item.copy}</small>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : null;
                })}
                {!filteredSlashItems.length && (
                  <div className="slash-empty">没有匹配的内容块</div>
                )}
              </div>
            </div>
          )}
        </FloatingLayer>
  )
}
