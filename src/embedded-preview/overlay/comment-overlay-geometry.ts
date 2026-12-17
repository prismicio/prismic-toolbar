import { hasSliceAnchor } from "../message-protocol"
import type { PinPosition, PinRect } from "../message-protocol"
import { findSliceAtElement, measureSliceMarkerRange } from "./slice-overlay-geometry"
import type { SliceMarkers, SliceRect } from "./slice-overlay-geometry"

const boundaryPadding = 4
const pinSize = 32

export interface PinPoint {
	left: number
	top: number
}

export function getPlacement(event: MouseEvent, markers: SliceMarkers): PinPosition | undefined {
	const { width, height } = measureDocument()
	if (!width || !height) return

	const page = { xRatio: clamp(event.pageX / width), yRatio: clamp(event.pageY / height) }
	// The placement layer lives inside the overlay's shadow root.
	const target = document
		.elementsFromPoint(event.clientX, event.clientY)
		.find((element) => element.id !== "prismic-embedded-preview-overlay")
	const range = findSliceAtElement(markers.ranges, target ?? null)
	if (!range || markers.byId.get(range.sliceId) !== range) return page

	const rect = measureSliceMarkerRange(range)
	if (!rect?.width || !rect.height) return page
	const sliceXRatio = (event.pageX - rect.left) / rect.width
	const sliceYRatio = (event.pageY - rect.top) / rect.height
	if (sliceXRatio < 0 || sliceXRatio > 1 || sliceYRatio < 0 || sliceYRatio > 1) return page
	return { ...page, sliceId: range.sliceId, sliceXRatio, sliceYRatio }
}

export function measurePinLayout(sliceIds: Set<string>, markers: SliceMarkers) {
	const slices = new Map<string, SliceRect | undefined>()
	for (const id of sliceIds) {
		const range = markers.byId.get(id)
		slices.set(id, range && measureSliceMarkerRange(range))
	}
	return { ...measureDocument(), slices }
}

export type PinLayout = ReturnType<typeof measurePinLayout>

export function getPinDocumentPosition(
	position: PinPosition,
	uiScale: number,
	{ width, height, slices }: PinLayout,
): PinPoint {
	const renderedPinSize = pinSize * uiScale
	const maxLeft = Math.max(boundaryPadding, width - renderedPinSize - boundaryPadding)
	const maxTop = Math.max(boundaryPadding, height - renderedPinSize - boundaryPadding)

	let left = position.xRatio * width
	let top = position.yRatio * height
	if (hasSliceAnchor(position)) {
		const slice = slices.get(position.sliceId)
		if (slice?.width && slice.height) {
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

export function isFullyVisible(element: Element) {
	const rect = element.getBoundingClientRect()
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
