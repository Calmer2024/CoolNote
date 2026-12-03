const interruptEvents = ['wheel', 'pointerdown', 'touchstart', 'keydown'] as const

export function scrollToOutlineHeading(
  scroller: HTMLElement,
  heading: HTMLElement,
  resolveHeading: () => HTMLElement | null,
): () => void {
  const refreshHeading = () => {
    const current = resolveHeading()
    if (!current || !scroller.contains(current)) return false
    if (current !== heading) {
      delete heading.dataset.outlineHighlight
      heading = current
      heading.dataset.outlineHighlight = 'true'
    }
    return true
  }
  const targetTop = () => {
    const box = heading.getBoundingClientRect()
    const viewportTop = scroller.getBoundingClientRect().top + scroller.clientTop
    const centered = scroller.scrollTop + box.top - viewportTop -
      (scroller.clientHeight - box.height) / 2
    return Math.max(0, Math.min(centered, scroller.scrollHeight - scroller.clientHeight))
  }

  // Render the destination before measuring its height. Keep off-screen containment elsewhere.
  heading.dataset.outlineHighlight = 'true'
  const top = targetTop()
  const distance = Math.abs(top - scroller.scrollTop)
  const smooth = distance > 8 && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  let frame = 0

  const stopWatching = () => {
    cancelAnimationFrame(frame)
    for (const event of interruptEvents) scroller.removeEventListener(event, cancel)
  }
  const settle = () => {
    stopWatching()
    if (!refreshHeading()) return
    const correctedTop = targetTop()
    if (Math.abs(correctedTop - scroller.scrollTop) > 8) {
      scroller.scrollTo({ top: correctedTop, behavior: 'instant' })
    }
  }
  const clearHighlight = () => {
    delete heading.dataset.outlineHighlight
  }
  const highlightTimer = window.setTimeout(clearHighlight, 1200)
  const cancel = () => {
    stopWatching()
    window.clearTimeout(highlightTimer)
    clearHighlight()
  }

  const checkLanding = () => {
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(settle)
    })
  }
  for (const event of interruptEvents) scroller.addEventListener(event, cancel, { passive: true })
  if (smooth) {
    const screens = distance / Math.max(1, scroller.clientHeight)
    const duration = Math.min(650, 240 + 85 * Math.log2(1 + screens))
    let startedAt: number | undefined
    let previousProgress = 0
    const animate = (now: number) => {
      if (!scroller.contains(heading) && !refreshHeading()) {
        cancel()
        return
      }
      startedAt ??= now
      const elapsed = Math.min(1, (now - startedAt) / duration)
      const progress = (1 - Math.cos(Math.PI * elapsed)) / 2
      // Ease through the remaining distance so layout changes can move the destination mid-scroll.
      const step = (progress - previousProgress) / (1 - previousProgress)
      const current = scroller.scrollTop
      if (step > 0) scroller.scrollTo({ top: current + (targetTop() - current) * step, behavior: 'instant' })
      previousProgress = progress
      if (elapsed < 1 && progress < 1) frame = requestAnimationFrame(animate)
      else checkLanding()
    }
    frame = requestAnimationFrame(animate)
  } else {
    scroller.scrollTo({ top, behavior: 'instant' })
    checkLanding()
  }
  return cancel
}
