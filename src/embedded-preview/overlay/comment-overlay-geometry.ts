import { hasSliceAnchor } from "../message-protocol"
import type { PinPosition, PinRect } from "../message-protocol"
import { findSliceAtElement, measureSliceMarkerRange } from "./slice-overlay-geometry"
import type { SliceMarkerRange, SliceRect } from "./slice-overlay-geometry"

const boundaryPadding = 4
const pinSize = 32

export interface PinDocumentPosition {
	left: number
	top: number
}

export function getPinPosition(
	event: MouseEvent,
	ranges: SliceMarkerRange[],
): PinPosition | undefined {
	const { width, height } = measureDocument()
	if (!width || !height) return

	const page = { xRatio: clamp(event.pageX / width), yRatio: clamp(event.pageY / height) }
	// The placement layer lives inside the overlay's shadow root.
	const target = document
		.elementsFromPoint(event.clientX, event.clientY)
		.find((element) => element.id !== "prismic-embedded-preview-overlay")
	const range = findSliceAtElement(ranges, target ?? null)
	if (!range || !findUniqueRange(ranges, range.sliceId)) return page

	const rect = measureSliceMarkerRange(range)
	if (!rect?.width || !rect.height) return page
	const sliceXRatio = (event.pageX - rect.left) / rect.width
	const sliceYRatio = (event.pageY - rect.top) / rect.height
	if (sliceXRatio < 0 || sliceXRatio > 1 || sliceYRatio < 0 || sliceYRatio > 1) return page
	return { ...page, sliceId: range.sliceId, sliceXRatio, sliceYRatio }
}

// Two renderings of the same slice are ambiguous, even if one is hidden.
function findUniqueRange(ranges: SliceMarkerRange[], sliceId: string) {
	const matches = ranges.filter((range) => range.sliceId === sliceId)
	return matches.length === 1 ? matches[0] : undefined
}

export function getAnchoredRanges(ranges: SliceMarkerRange[], pins: PinPosition[]) {
	const ids = new Set(pins.filter(hasSliceAnchor).map((pin) => pin.sliceId))
	return Array.from(ids, (id) => findUniqueRange(ranges, id)).filter((range) => range !== undefined)
}

export function measurePinLayout(ranges: SliceMarkerRange[]) {
	const slices = new Map<string, SliceRect>()
	for (const range of ranges) {
		const rect = measureSliceMarkerRange(range)
		if (rect?.width && rect.height) slices.set(range.sliceId, rect)
	}
	return { ...measureDocument(), slices }
}

export type PinLayout = ReturnType<typeof measurePinLayout>

export function getPinDocumentPosition(
	position: PinPosition,
	uiScale: number,
	{ width, height, slices }: PinLayout,
): PinDocumentPosition {
	const renderedPinSize = pinSize * uiScale
	const maxLeft = Math.max(boundaryPadding, width - renderedPinSize - boundaryPadding)
	const maxTop = Math.max(boundaryPadding, height - renderedPinSize - boundaryPadding)

	let left = position.xRatio * width
	let top = position.yRatio * height
	if (hasSliceAnchor(position)) {
		const slice = slices.get(position.sliceId)
		if (slice) {
			// Ratios preserve the point on a scaled image. Text reflow within a slice is approximate.
			left = slice.left + position.sliceXRatio * slice.width
			top = slice.top + position.sliceYRatio * slice.height
		}
	}
	return {
		left: clamp(left, boundaryPadding, maxLeft),
		top: clamp(top, boundaryPadding, maxTop),
	}
}

export function getPinRectFromPosition(position: PinPosition, uiScale: number) {
	const { left, top } = getPinDocumentPosition(position, uiScale, {
		...measureDocument(),
		slices: new Map(),
	})
	const renderedPinSize = pinSize * uiScale

	return toPinRect({
		left: left - window.scrollX,
		top: top - window.scrollY,
		width: renderedPinSize,
		height: renderedPinSize,
	})
}

export function measureDocument() {
	return {
		width: Math.max(document.documentElement.offsetWidth, document.body.scrollWidth),
		height: Math.max(document.documentElement.offsetHeight, document.body.scrollHeight),
	}
}

export function isFullyVisible(rect: DOMRect) {
	return (
		rect.top >= 0 &&
		rect.left >= 0 &&
		rect.bottom <= window.innerHeight &&
		rect.right <= window.innerWidth
	)
}

export function isVisible(element: Element) {
	const rect = element.getBoundingClientRect()
	return (
		rect.bottom > 0 &&
		rect.right > 0 &&
		rect.top < window.innerHeight &&
		rect.left < window.innerWidth
	)
}

export function getPinRect(element: Element) {
	return toPinRect(element.getBoundingClientRect())
}

function toPinRect(rect: Pick<DOMRect, "left" | "top" | "width" | "height">): PinRect {
	return {
		xRatio: rect.left / window.innerWidth,
		yRatio: rect.top / window.innerHeight,
		widthRatio: rect.width / window.innerWidth,
		heightRatio: rect.height / window.innerHeight,
	}
}

export function clamp(value: number, min = 0, max = 1) {
	return Math.min(Math.max(value, min), max)
}
