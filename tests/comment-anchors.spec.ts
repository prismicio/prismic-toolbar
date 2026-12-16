// How a pin anchored to a slice follows it as the slice changes: it keeps its ratios of the slice.
// Each case compares where the content under the pin moves with where the pin goes.
import { expect, test } from "@playwright/test"

import { getSliceAnchorPoint } from "../src/embedded-preview/overlay/comment-overlay-geometry"

/** Anchors a click at (`x`, `y`) in a slice at the page origin. */
function anchor(x: number, y: number, width: number, height: number) {
	return {
		sliceId: "hero$1",
		sliceX: x,
		sliceY: y,
		sliceWidth: width,
		sliceHeight: height,
		sliceXRatio: x / width,
		sliceYRatio: y / height,
	}
}

test("stays on the same point of a full-width image on mobile", () => {
	// A 16:9 image scales with the page: its center moves from (640, 360) to (195, 110).
	const pin = getSliceAnchorPoint(anchor(640, 360, 1280, 720), {
		left: 0,
		top: 50,
		width: 390,
		height: 219,
	})

	expect(pin.x).toBeCloseTo(195)
	expect(pin.y).toBeCloseTo(50 + 109.5)
	// Pixel offsets would point outside the image, at (640, 410).
})

test("stays on the same line of text that wraps on mobile", () => {
	// The middle of three lines becomes the middle of nine lines.
	const pin = getSliceAnchorPoint(anchor(320, 150, 1280, 300), {
		left: 0,
		top: 0,
		width: 390,
		height: 900,
	})

	expect(pin.x).toBeCloseTo(97.5)
	expect(pin.y).toBeCloseTo(450)
	// Pixel offsets would point at the first lines, beside the text, at (320, 150).
})

test("keeps its ratio of the height when a slice grows below it", () => {
	// Content added at the end of the slice moves nothing above it, but the pin moves down with the
	// slice height: an accepted trade-off for a rule that resizes predictably.
	const pin = getSliceAnchorPoint(anchor(320, 100, 1280, 1000), {
		left: 0,
		top: 400,
		width: 1280,
		height: 2000,
	})

	expect(pin).toEqual({ x: 320, y: 600 })
	// Pixel offsets would leave the pin on its content, at (320, 500).
})

test("moves continuously as the slice width changes", () => {
	// One pixel narrower moves the pin by a fraction of a pixel, whatever the height did.
	const slice = { left: 0, top: 0, width: 1280, height: 2000 }
	const wide = getSliceAnchorPoint(anchor(320, 100, 1280, 1000), slice)
	const narrow = getSliceAnchorPoint(anchor(320, 100, 1280, 1000), { ...slice, width: 1279 })

	expect(narrow.x).toBeCloseTo(wide.x, 0)
	expect(narrow.y).toBe(wide.y)
})

test("stays in a slice that shrinks above it", () => {
	const pin = getSliceAnchorPoint(anchor(320, 900, 1280, 1000), {
		left: 0,
		top: 0,
		width: 1280,
		height: 500,
	})

	expect(pin).toEqual({ x: 320, y: 450 })
})
