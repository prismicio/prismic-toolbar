import { useLayoutEffect, useMemo, useState } from "preact/hooks"

import { isSetSlicesMessage } from "../message-protocol"
import type { SliceMetadata, SubscribeToMessages } from "../message-protocol"
import { findSliceMarkerRanges, measureSliceMarkerRange } from "./slice-overlay-geometry"
import type { Slice, SliceMarkerRange, SliceRect } from "./slice-overlay-geometry"

/** Comments can target any rendered range. Editing controls only apply to slices sent by Editor. */
export function useSlices(subscribeToMessages: SubscribeToMessages) {
	const [ranges, setRanges] = useState<SliceMarkerRange[]>([])
	const [metadata, setMetadata] = useState(new Map<string, SliceMetadata>())
	const [layout] = useState(() => new EventTarget())

	const slices = useMemo(
		() =>
			ranges.flatMap((range) => {
				const slice = metadata.get(range.sliceId)
				return slice ? [{ ...range, ...slice }] : []
			}),
		[ranges, metadata],
	)

	useLayoutEffect(() => {
		return subscribeToMessages(({ data }) => {
			if (isSetSlicesMessage(data)) {
				setMetadata(new Map(data.slices.map((slice) => [slice.sliceId, slice])))
			}
		})
	}, [subscribeToMessages])

	useLayoutEffect(() => {
		let observed = new Set<Element>()

		const notifyLayoutChange = () => layout.dispatchEvent(new Event("change"))
		// Any slice resizing can move the highlighted ones.
		const resizeObserver = new ResizeObserver(notifyLayoutChange)

		function updateElements() {
			const nextRanges = findSliceMarkerRanges(document.body)
			setRanges((current) => (isSameRanges(current, nextRanges) ? current : nextRanges))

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
			updateElements()
			notifyLayoutChange()
		})
		mutationObserver.observe(document.body, { childList: true, characterData: true, subtree: true })

		updateElements()

		// ResizeObserver does not detect scrolling or position-only movement.
		window.addEventListener("scroll", notifyLayoutChange, true)
		window.addEventListener("resize", notifyLayoutChange)
		return () => {
			mutationObserver.disconnect()
			resizeObserver.disconnect()
			window.removeEventListener("scroll", notifyLayoutChange, true)
			window.removeEventListener("resize", notifyLayoutChange)
		}
	}, [layout])

	return { slices, ranges, layout }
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

export function isSameRect(a: SliceRect, b: SliceRect) {
	return a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height
}
