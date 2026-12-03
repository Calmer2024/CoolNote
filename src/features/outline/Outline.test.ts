// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { render } from '@testing-library/react'
const { readFileSync } = await vi.importActual<{ readFileSync: (path: string, encoding: string) => string }>('node:fs')
const appCss = readFileSync('src/app/app.css', 'utf8')
const motionCss = readFileSync('src/app/motion.css', 'utf8')
import { deriveOutline, Outline } from './Outline'

const heading = (blockId:string, text:string) => ({ type:'heading', attrs:{ blockId, level:2 }, content:[{ type:'text', text }] })

describe('outline derivation', () => {
  it('does not render a long list again when toggling and preserves its scroll position', () => {
    const readLevel = vi.fn(() => 2)
    const items = Array.from({ length: 1000 }, (_, index) => ({
      blockId: `heading-${index}`, text: `标题 ${index}`, get level() { return readLevel() },
    }))
    const view = render(createElement(Outline, { items }))
    try {
      const nav = view.container.querySelector('nav')!
      const first = nav.firstElementChild
      nav.scrollTop = 500
      expect(readLevel).toHaveBeenCalledTimes(1000)
      view.rerender(createElement(Outline, { items, collapsed: true }))
      view.rerender(createElement(Outline, { items, collapsed: false }))
      expect(readLevel).toHaveBeenCalledTimes(1000)
      expect(nav.firstElementChild).toBe(first)
      expect(nav.scrollTop).toBe(500)
    } finally { view.unmount() }
  })
  it('keeps the header outside the scrolling region in expanded and collapsed layouts', () => {
    const style = document.createElement('style')
    style.textContent = appCss + motionCss
    document.head.append(style)
    const layout = document.createElement('div')
    layout.className = 'reading-layout'
    layout.innerHTML = '<aside class="outline"><div class="outline-header"><button>文章大纲</button></div><nav><button>标题</button></nav></aside>'
    document.body.append(layout)
    try {
      const outline = layout.querySelector('aside')!
      const nav = layout.querySelector('nav')!
      expect(getComputedStyle(outline).display).toBe('flex')
      expect(getComputedStyle(outline).overflowY).toBe('hidden')
      expect(getComputedStyle(nav).overflowY).toBe('auto')
      expect(getComputedStyle(nav).gridAutoRows).toBe('max-content')
      const width = getComputedStyle(nav).width
      expect(width).not.toBe('')
      expect(getComputedStyle(nav).minHeight).toBe('0px')
      expect(getComputedStyle(layout.querySelector('.outline-header')!).flexShrink).toBe('0')
      layout.dataset.outlineCollapsed = 'true'
      expect(getComputedStyle(outline).overflowY).toBe('hidden')
      expect(getComputedStyle(nav).width).toBe(width)
    } finally { layout.remove(); style.remove() }
  })
  it('keeps document order and ignores non-heading blocks', () => {
    const result = deriveOutline({ schemaVersion:1, type:'doc', content:[
      { type:'paragraph', attrs:{ blockId:'p' }, content:[{ type:'text', text:'正文' }] },
      heading('h-1','第一章'), heading('h-2','第二章'),
    ] as any })
    expect(result.map(item => item.blockId)).toEqual(['h-1','h-2'])
  })

  it('filters duplicate block ids so navigation keys stay unique', () => {
    const result = deriveOutline({ schemaVersion:1, type:'doc', content:[heading('same','甲'), heading('same','乙')] as any })
    expect(result).toHaveLength(1)
  })
})
