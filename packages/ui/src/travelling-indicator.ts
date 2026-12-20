import { useLayoutEffect, type RefObject } from "react"

/**
 * Shared recessed track and raised travelling indicator surfaces for segmented ToggleGroup and default TabsList.
 * In dark mode `--muted` sits above `--card` and `--card-shell`, so a recessed track drops to `--background`
 * while the raised indicator takes `--secondary` with `--shadow-sheet` (which carries the dark scheme's faint light line).
 */
export const recessedTrackSurface = "bg-muted dark:bg-background"
export const raisedIndicatorSurface = "bg-background shadow-(--shadow-sheet) dark:bg-secondary"

/** Offset of an element from the padding box of a positioned ancestor, in unscaled layout pixels. */
function offsetWithin(element: HTMLElement, root: HTMLElement) {
  let x = 0, y = 0
  let node: HTMLElement | null = element
  while (node && node !== root) {
    x += node.offsetLeft
    y += node.offsetTop
    const parent = node.offsetParent as HTMLElement | null
    if (!parent || (parent !== root && !root.contains(parent))) break
    node = parent
  }
  return { x, y }
}

/**
 * Places one shared indicator under the current item of a positioned root, written as `--indicator-x`, `--indicator-y`,
 * `--indicator-width`, `--indicator-height`, and `--indicator-opacity` on the root. `data-indicator-ready` is present while
 * the indicator should transition: it appears after the first placement and is withheld while the indicator reappears,
 * so the indicator travels between items, fades in at its first item, and never grows in from the corner.
 * `current` should be a stable function.
 */
export function useTravellingIndicator(root: RefObject<HTMLElement | null>, enabled: boolean, current: (root: HTMLElement) => HTMLElement | null) {
  useLayoutEffect(() => {
    const element = root.current
    if (!enabled || !element) return
    const resize = new ResizeObserver(update)
    let shown = false
    function place(target: HTMLElement) {
      const { x, y } = offsetWithin(target, element!)
      element!.style.setProperty("--indicator-x", `${x}px`)
      element!.style.setProperty("--indicator-y", `${y}px`)
      element!.style.setProperty("--indicator-width", `${target.offsetWidth}px`)
      element!.style.setProperty("--indicator-height", `${target.offsetHeight}px`)
    }
    function update() {
      // Items and the root determine placement; the indicator's own size follows them.
      for (const child of element!.children) if (child.getAttribute("aria-hidden") !== "true") resize.observe(child)
      const target = current(element!)
      if (!target) {
        element!.style.setProperty("--indicator-opacity", "0")
        shown = false
        return
      }
      if (!shown && element!.dataset.indicatorReady) {
        // Reappearing: settle the geometry without a transition, then fade in.
        delete element!.dataset.indicatorReady
        place(target)
        void element!.offsetWidth
        element!.dataset.indicatorReady = "true"
      } else place(target)
      element!.style.setProperty("--indicator-opacity", "1")
      shown = true
    }
    update()
    resize.observe(element)
    const frame = requestAnimationFrame(() => { element.dataset.indicatorReady = "true" })
    const mutation = new MutationObserver(update)
    mutation.observe(element, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-state", "aria-selected"] })
    return () => { cancelAnimationFrame(frame); resize.disconnect(); mutation.disconnect(); delete element.dataset.indicatorReady }
  }, [root, enabled, current])
}
