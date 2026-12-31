import { useLayoutEffect, useState } from "preact/hooks"

import { isSetSlicesMessage } from "../message-protocol"
import type { SliceMetadata, SubscribeToMessages } from "../message-protocol"
import { findSliceMarkerRanges, measureSliceMarkerRange } from "./slice-overlay-geometry"
import type { Slice, SliceMarkerRange, SliceRect } from "./slice-overlay-geometry"

/** Comments can target any rendered range. Editing controls only apply to slices sent by Editor. */
export function useSlices(subscribeToMessages: SubscribeToMessages) {
	const [ranges, setRanges] = useState<SliceMarkerRange[]>([])
	const [slices, setSlices] = useState<Slice[]>([])
	const [layout] = useState(() => new EventTarget())

	useLayoutEffect(() => {
		let metadata = new Map<string, SliceMetadata>()
		let currentRanges: SliceMarkerRange[] = []
		let observed = new Set<Element>()

		const notifyLayoutChange = () => layout.dispatchEvent(new Event("change"))
		// Any slice resizing can move the highlighted ones.
		const resizeObserver = new ResizeObserver(notifyLayoutChange)

		function updateSlices() {
			const nextSlices = currentRanges.flatMap((range) => {
				const slice = metadata.get(range.sliceId)
				return slice ? [{ ...range, ...slice }] : []
			})
			setSlices((current) => (isSameSlices(current, nextSlices) ? current : nextSlices))
		}

		function updateElements(nextRanges: SliceMarkerRange[]) {
			currentRanges = nextRanges
			setRanges(nextRanges)
			updateSlices()

			const next = new Set([
				document.body,
				document.documentElement,
				...nextRanges.flatMap((range) => range.elements),
			])

			for (const element of observed) {
				if (!next.has(element)) resizeObserver.unobserve(element)
			}

			for (const element of next) {
				if (!observed.has(element)) resizeObserver.observe(element, { box: "border-box" })
			}

			observed = next
		}

		const mutationObserver = new MutationObserver(() => {
			const nextRanges = findSliceMarkerRanges(document.body)
			if (!isSameRanges(currentRanges, nextRanges)) updateElements(nextRanges)
			notifyLayoutChange()
		})
		mutationObserver.observe(document.body, { childList: true, characterData: true, subtree: true })

		const unsubscribe = subscribeToMessages(({ data }) => {
			if (!isSetSlicesMessage(data)) return

			metadata = new Map(data.slices.map((slice) => [slice.sliceId, slice]))
			updateSlices()
		})

		updateElements(findSliceMarkerRanges(document.body))

		// ResizeObserver does not detect scrolling or position-only movement.
		window.addEventListener("scroll", notifyLayoutChange, true)
		window.addEventListener("resize", notifyLayoutChange)
		return () => {
			unsubscribe()
			mutationObserver.disconnect()
			resizeObserver.disconnect()
			window.removeEventListener("scroll", notifyLayoutChange, true)
			window.removeEventListener("resize", notifyLayoutChange)
		}
	}, [subscribeToMessages, layout])

	return { slices, ranges, layout }
}

export function subscribeToLayoutChanges(layout: EventTarget, update: () => void) {
	let frame: number | undefined

	function schedule() {
		// Batch layout events to avoid measuring and rerendering overlays repeatedly in one frame.
		if (frame !== undefined) return
		frame = requestAnimationFrame(() => {
			frame = undefined
			update()
		})
	}

	layout.addEventListener("change", schedule)
	return () => {
		layout.removeEventListener("change", schedule)
		if (frame !== undefined) cancelAnimationFrame(frame)
	}
}

/** Measures a highlighted slice, again whenever `layout` fires. */
export function useSliceRect(slice: Slice, layout: EventTarget) {
	const [rect, setRect] = useState<SliceRect>()

	useLayoutEffect(() => {
		function updateRect() {
			const next = measureSliceMarkerRange(slice)
			setRect((rect) => (rect && next && isSameRect(rect, next) ? rect : next))
		}

		updateRect()
		layout.addEventListener("change", updateRect)
		document.addEventListener("pointermove", updateRect, { passive: true })
		document.addEventListener("pointerover", updateRect, { passive: true })
		return () => {
			layout.removeEventListener("change", updateRect)
			document.removeEventListener("pointermove", updateRect)
			document.removeEventListener("pointerover", updateRect)
		}
	}, [slice, layout])

	return rect
}

function isSameRanges(a: SliceMarkerRange[], b: SliceMarkerRange[]) {
	return (
		a.length === b.length &&
		a.every((slice, i) => {
			const other = b[i]!
			return (
				slice.sliceId === other.sliceId &&
				slice.elements.length === other.elements.length &&
				slice.elements.every((element, j) => element === other.elements[j])
			)
		})
	)
}

function isSameSlices(a: Slice[], b: Slice[]) {
	return (
		isSameRanges(a, b) &&
		a.every((slice, i) => {
			const other = b[i]!
			return (
				slice.zoneId === other.zoneId &&
				slice.index === other.index &&
				slice.label === other.label &&
				slice.variation === other.variation &&
				slice.canMoveUp === other.canMoveUp &&
				slice.canMoveDown === other.canMoveDown
			)
		})
	)
}

export function isSameRect(a: SliceRect, b: SliceRect) {
	return a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height
}
