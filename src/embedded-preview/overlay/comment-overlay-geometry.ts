import type { PinRect, SliceAnchor } from "../message-protocol"
import { findSliceAtElement, measureSliceMarkerRange } from "./slice-overlay-geometry"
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
 * Where a pin points in the page. An anchored pin keeps its ratios of its slice instance's width
 * and height, so it moves predictably as the slice resizes. Content added to the slice below the
 * pin moves it down too: an accepted trade-off. Placements also keep their pixel offsets and sizes,
 * so the rule can change later.
 *
 * Other pins, and pins whose slice cannot anchor them now (see `findAnchorSliceRange`), use their
 * page ratios.
 */
export function getPinPoint(
	placement: PinPlacement,
	sliceRect: SliceRect | undefined,
	{ width, height }: DocumentSize,
): Point {
	if (placement.anchor && sliceRect && hasSize(sliceRect))
		return getSliceAnchorPoint(placement.anchor, sliceRect)
	return { x: placement.xRatio * width, y: placement.yRatio * height }
}

export function getSliceAnchorPoint(anchor: SliceAnchor, rect: SliceRect): Point {
	return {
		x: rect.left + anchor.sliceXRatio * rect.width,
		y: rect.top + anchor.sliceYRatio * rect.height,
	}
}

/** The slice that anchors comments at `target`, if any: see `findAnchorSliceRange`. */
export function getSliceAnchorAt(
	target: Element | undefined,
	point: Point,
	documentSliceIds: string[] | undefined,
	ranges: SliceMarkerRange[],
): SliceAnchor | undefined {
	const sliceId = findSliceAtElement(ranges, target ?? null)?.sliceId
	const range = sliceId && findAnchorSliceRange(sliceId, documentSliceIds, ranges)
	const rect = range && measureSliceMarkerRange(range)
	if (!sliceId || !rect || !hasSize(rect)) return

	const sliceX = point.x - rect.left
	const sliceY = point.y - rect.top
	return {
		sliceId,
		sliceX,
		sliceY,
		sliceWidth: rect.width,
		sliceHeight: rect.height,
		sliceXRatio: clamp(sliceX / rect.width),
		sliceYRatio: clamp(sliceY / rect.height),
	}
}

/**
 * The marker range of a slice that can anchor comments: one of the document's, rendered once on the
 * page so it cannot be mistaken for a copy. Hidden copies count. It anchors only while it has a
 * size.
 */
export function findAnchorSliceRange(
	sliceId: string,
	documentSliceIds: string[] | undefined,
	ranges: SliceMarkerRange[],
): SliceMarkerRange | undefined {
	if (!documentSliceIds?.includes(sliceId)) return

	const [range, ...copies] = ranges.filter((range) => range.sliceId === sliceId)
	return copies.length > 0 ? undefined : range
}

function hasSize(rect: SliceRect) {
	return rect.width > 0 && rect.height > 0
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
