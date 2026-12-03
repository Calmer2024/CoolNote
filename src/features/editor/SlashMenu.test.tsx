// @vitest-environment jsdom
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { SlashMenu } from './SlashMenu'
import { slashItems } from './slashCommandItems'

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  Element.prototype.scrollIntoView = vi.fn()
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const session = { id: 1, from: 1, to: 2, query: '', left: 20, top: 40 }
it('renders selectable options without moving focus and delegates execution', () => {
  const choose = vi.fn(), index = vi.fn()
  render(<SlashMenu slash={session} filteredSlashItems={slashItems} slashIndex={1} onIndexChange={index} onChoose={choose} onDismiss={() => {}} />)
  const list = screen.getByRole('listbox', { name: '插入内容块' })
  expect(list.id).toBe('slash-menu-1')
  const options = screen.getAllByRole('option')
  expect(options[1].getAttribute('aria-selected')).toBe('true')
  expect(fireEvent.mouseDown(options[1])).toBe(false)
  fireEvent.click(options[1]); expect(choose).toHaveBeenCalledWith(slashItems[1])
  fireEvent.mouseEnter(options[2]); expect(index).toHaveBeenCalledWith(2)
})
it('leaves Escape to the editor plugin, including during IME composition', () => {
  const dismiss = vi.fn()
  render(<SlashMenu slash={session} filteredSlashItems={[]} slashIndex={0} onIndexChange={() => {}} onChoose={() => {}} onDismiss={dismiss} />)
  fireEvent.keyDown(document, { key: 'Escape', isComposing: true })
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(dismiss).not.toHaveBeenCalled()
  expect(screen.getByText('没有匹配的内容块')).toBeTruthy()
  fireEvent.pointerDown(document.body); expect(dismiss).toHaveBeenCalledOnce()
})
