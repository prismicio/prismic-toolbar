import type { PinRect, SliceAnchor } from "../message-protocol"
import {
	findSliceAtElement,
	findSliceMarkerRanges,
	measureSliceMarkerRange,
} from "./slice-overlay-geometry"
import type { SliceMarkerRange, SliceRect } from "./slice-overlay-geometry"

const boundaryPadding = 4
const pinSize = 32

export interface DocumentSize {
	width: number
	height: number
}

export interface Point {
	x: number
	y: number
}

export interface PinPlacement {
	xRatio: number
	yRatio: number
	anchor?: SliceAnchor
}

/**
 * Where a pin points in the page. An anchored pin follows its slice instance:
 *
 * - X keeps its ratio of the slice width. Full-width images and wrapping text scale with the width.
 * - Y keeps its ratio of the slice height when the width changed, since the content reflowed (an
 *   image scales, text wraps onto more lines). At the same width, the content above the pin did not
 *   reflow, so y keeps its offset in pixels: a slice growing below the pin leaves it in place.
 *
 * Other pins, and pins whose slice cannot anchor them now (see `measureAnchorSlice`), use their
 * page ratios.
 */
export function getPinPoint(
	placement: PinPlacement,
	sliceRect: SliceRect | undefined,
	{ width, height }: DocumentSize,
): Point {
	if (placement.anchor && sliceRect) return getSliceAnchorPoint(placement.anchor, sliceRect)
	return { x: placement.xRatio * width, y: placement.yRatio * height }
}

export function getSliceAnchorPoint(anchor: SliceAnchor, rect: SliceRect): Point {
	const reflowed = Math.abs(rect.width - anchor.sliceWidth) >= 1
	return {
		x: rect.left + anchor.sliceXRatio * rect.width,
		y:
			rect.top +
			(reflowed ? anchor.sliceYRatio * rect.height : clamp(anchor.sliceY, 0, rect.height)),
	}
}

/** The slice that anchors comments at `target`, if any: see `measureAnchorSlice`. */
export function getSliceAnchorAt(
	target: Element | undefined,
	point: Point,
	documentSliceIds: string[] | undefined,
): SliceAnchor | undefined {
	const ranges = findSliceMarkerRanges(document.body)
	const range = findSliceAtElement(ranges, target ?? null)
	if (!range) return

	const rect = measureAnchorSlice(range.sliceId, documentSliceIds, ranges)
	if (!rect) return

	const sliceX = point.x - rect.left
	const sliceY = point.y - rect.top
	return {
		sliceId: range.sliceId,
		sliceX,
		sliceY,
		sliceWidth: rect.width,
		sliceHeight: rect.height,
		sliceXRatio: clamp(sliceX / rect.width),
		sliceYRatio: clamp(sliceY / rect.height),
	}
}

/**
 * Measures a slice that can anchor comments: one of the document's, rendered once on the page so it
 * cannot be mistaken for a copy, and with a size. Hidden copies count.
 */
export function measureAnchorSlice(
	sliceId: string,
	documentSliceIds: string[] | undefined,
	ranges: SliceMarkerRange[],
): SliceRect | undefined {
	if (!documentSliceIds?.includes(sliceId)) return

	const [range, ...copies] = ranges.filter((range) => range.sliceId === sliceId)
	if (!range || copies.length > 0) return

	const rect = measureSliceMarkerRange(range)
	if (!rect || rect.width <= 0 || rect.height <= 0) return
	return rect
}

export function getPinDocumentPosition(
	point: Point,
	uiScale: number,
	{ width, height }: DocumentSize,
) {
	const renderedPinSize = pinSize * uiScale
	const maxLeft = Math.max(boundaryPadding, width - renderedPinSize - boundaryPadding)
	const maxTop = Math.max(boundaryPadding, height - renderedPinSize - boundaryPadding)

	return {
		left: clamp(point.x, boundaryPadding, maxLeft),
		top: clamp(point.y, boundaryPadding, maxTop),
	}
}

export function getPinRectFromPoint(point: Point, uiScale: number, documentSize: DocumentSize) {
	const { left, top } = getPinDocumentPosition(point, uiScale, documentSize)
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
