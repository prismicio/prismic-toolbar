import type { Locator, Page } from "@playwright/test"

import { expect, test } from "./infra/test"

const author = { id: "guest" }
const pagePosition = { xRatio: 0.1, yRatio: 0.15 }
const anchor = { sliceId: "hero$one", sliceXRatio: 0.75, sliceYRatio: 0.25 }
const thread = { threadId: "one", author, resolved: false, ...pagePosition, ...anchor }

// Isolate layout changes in a real iframe. Shared previews never send set-slices.
test.beforeEach(async ({ page }, { project }) => {
	await page.route("https://preview.prismic.io/", (route) =>
		route.fulfill({
			contentType: "text/html",
			body: `<style>body{margin:0}iframe{border:0}</style>
			<script>
				addEventListener("message", ({data, source}) => {
					if (data.type === "prismic:embedded-preview:ready") {
						source.postMessage({type:"prismic:embedded-preview:ack"}, "*")
					}
				})
			</script>
			<iframe name="prismic:embedded-preview" width="800" height="600" srcdoc='
				<style>body{margin:0;height:2000px;overflow-anchor:none}section{height:400px}</style>
				<header style="height:100px"></header>
				<main><!--prismic-slice-start:hero$one--><section>First</section><!--prismic-slice-end:hero$one--></main>
				<main><!--prismic-slice-start:hero$two--><section>Second</section><!--prismic-slice-end:hero$two--></main>
				<script src="https://static.cdn.prismic.io/prismic.js?repo=test&v=${project.name.slice(1)}"></script>
			'></iframe>`,
		}),
	)
	await page.goto("https://preview.prismic.io/")
	await expect(
		page.frameLocator("iframe").locator("#prismic-embedded-preview-overlay"),
	).toBeAttached()
})

async function send(page: Page, type: string, payload: object = {}) {
	await page.evaluate(
		({ type, payload }) => {
			document
				.querySelector("iframe")!
				.contentWindow!.postMessage({ type: "prismic:embedded-preview:" + type, ...payload }, "*")
		},
		{ type, payload },
	)
}

async function trackMessages(page: Page, type: string) {
	const messages = await page.evaluateHandle((type) => {
		const events: unknown[] = []
		window.addEventListener("message", ({ data }) => {
			if (data.type === "prismic:embedded-preview:" + type) events.push(data)
		})
		return events
	}, type)
	return (index = 0) => messages.evaluate((events, index) => events[index], index)
}

async function expectPinAt(pin: Locator, target: Locator, xRatio: number, yRatio: number) {
	const box = (await target.boundingBox())!
	await expect
		.poll(() => pin.boundingBox())
		.toMatchObject({
			x: expect.closeTo(box.x + box.width * xRatio, 0),
			y: expect.closeTo(box.y + box.height * yRatio, 0),
		})
}

test("placement captures the click relative to the page and slice before clamping", async ({
	page,
}) => {
	const frame = page.frameLocator("iframe")
	const placement = await trackMessages(page, "place-comment")
	await send(page, "set-comment-overlay", { placementEnabled: true, draftAuthor: author, pins: [] })
	await expect(frame.getByRole("button", { name: "Place a comment here" })).toBeVisible()

	// Offset the slice so its ratios differ from the page on both axes.
	await frame.getByText("First").evaluate((el) => (el.style.marginLeft = "160px"))
	await frame.locator("body").evaluate(() => scrollTo(0, 100))
	await page.mouse.click(640, 100)
	await expect.poll(() => placement()).toMatchObject({ xRatio: 0.8, yRatio: 0.1, ...anchor })

	await frame.locator("body").evaluate(() => scrollTo(0, 1400))
	await page.mouse.click(799, 599)
	await expect
		.poll(() => placement(1))
		.toEqual({
			type: "prismic:embedded-preview:place-comment",
			xRatio: 799 / 800,
			yRatio: 1999 / 2000,
			rect: { xRatio: 764 / 800, yRatio: 564 / 600, widthRatio: 32 / 800, heightRatio: 32 / 600 },
		})
})

test("a draft stays open when its slice is visible but its page fallback is offscreen", async ({
	page,
}) => {
	const frame = page.frameLocator("iframe")
	const overlay = {
		placementEnabled: true,
		draftAuthor: author,
		pins: [{ ...thread, sliceId: "hero$two" }],
	}
	await send(page, "set-comment-overlay", overlay)
	await expectPinAt(frame.locator('[data-thread-id="one"]'), frame.getByText("Second"), 0.75, 0.25)

	const report = await trackMessages(page, "report-selected-pin-position")
	await send(page, "set-comment-overlay", {
		...overlay,
		draftPin: { ...pagePosition, ...anchor, yRatio: 0.9 },
	})
	// A single stale offscreen report would dismiss the draft in Editor.
	await expect.poll(() => report()).toMatchObject({ pin: { type: "draft" }, visible: true })
	const draft = frame.getByRole("button", { name: "New comment" })
	const slice = frame.getByText("First")
	await expectPinAt(draft, slice, 0.75, 0.25)
	await slice.evaluate((el) => (el.style.height = "800px"))
	await expectPinAt(draft, slice, 0.75, 0.25)
})

test("pins follow a slice when it moves and resizes", async ({ page }) => {
	const frame = page.frameLocator("iframe")
	const slice = frame.getByText("First")
	const pin = frame.locator('[data-thread-id="one"]')
	await send(page, "set-comment-overlay", {
		placementEnabled: false,
		selectedThreadId: thread.threadId,
		pins: [thread, { ...thread, threadId: "top", sliceYRatio: 0 }],
	})
	await expectPinAt(pin, slice, 0.75, 0.25)
	await expectPinAt(frame.locator('[data-thread-id="top"]'), slice, 0.75, 0)

	await frame
		.locator("main")
		.filter({ hasText: "First" })
		.evaluate((el) => el.parentElement!.append(el))
	await expectPinAt(pin, slice, 0.75, 0.25)
	await page.locator("iframe").evaluate((el) => el.setAttribute("width", "320"))
	await expectPinAt(pin, slice, 0.75, 0.25)
	await slice.evaluate((el) => (el.style.height = "800px"))
	await expectPinAt(pin, slice, 0.75, 0.25)

	await expect(pin).not.toBeInViewport()
	await send(page, "scroll-to-pin", { threadId: thread.threadId })
	await expect(pin).toBeInViewport()
})

test("pins fall back to the page while their slice is hidden, duplicated or missing", async ({
	page,
}) => {
	const frame = page.frameLocator("iframe")
	const body = frame.locator("body")
	const first = frame.locator("main").filter({ hasText: "First" })
	const slice = frame.getByText("First")
	const pin = frame.locator('[data-thread-id="one"]')
	await send(page, "set-comment-overlay", { placementEnabled: false, pins: [thread] })
	await expectPinAt(pin, slice, 0.75, 0.25)

	await first.evaluate((el) => el.setAttribute("hidden", ""))
	await expectPinAt(pin, body, 0.1, 0.15)
	await first.evaluate((el) => el.removeAttribute("hidden"))
	await expectPinAt(pin, slice, 0.75, 0.25)

	await first.evaluate((el) => el.after(el.cloneNode(true)))
	await expectPinAt(pin, body, 0.1, 0.15)
	await first.last().evaluate((el) => el.remove())
	await expectPinAt(pin, slice, 0.75, 0.25)

	const markup = await first.evaluate((el) => el.outerHTML)
	await first.evaluate((el) => el.remove())
	await expectPinAt(pin, body, 0.1, 0.15)
	await body.evaluate((el, html) => el.insertAdjacentHTML("beforeend", html), markup)
	await expectPinAt(pin, slice, 0.75, 0.25)
})

test("legacy comments and incomplete anchors keep their page-relative position", async ({
	page,
}) => {
	const frame = page.frameLocator("iframe")
	const body = frame.locator("body")
	const legacy = { threadId: "old", author, resolved: false, ...pagePosition }
	await send(page, "set-comment-overlay", {
		placementEnabled: false,
		pins: [legacy, { ...legacy, threadId: "partial", sliceId: anchor.sliceId, sliceXRatio: 0.75 }],
	})
	const pin = frame.locator('[data-thread-id="old"]')
	await expectPinAt(pin, body, 0.1, 0.15)
	await expectPinAt(frame.locator('[data-thread-id="partial"]'), body, 0.1, 0.15)
	await body.evaluate((el) => (el.style.height = "3000px"))
	await expectPinAt(pin, body, 0.1, 0.15)
})

test("pins follow replaced slices independently of editor highlights", async ({ page }) => {
	const frame = page.frameLocator("iframe")
	const slice = frame.locator("section").first()
	const pin = frame.locator('[data-thread-id="one"]')
	await send(page, "set-comment-overlay", { placementEnabled: false, pins: [thread] })
	await expectPinAt(pin, slice, 0.75, 0.25)

	await send(page, "set-slices", { slices: [{ sliceId: anchor.sliceId, label: "Hero" }] })
	await slice.hover()
	const highlight = frame.locator(".slice-highlight")
	await expect(highlight).toHaveText("Hero")
	await send(page, "set-slices", { slices: [{ sliceId: anchor.sliceId, label: "Banner" }] })
	await expect(highlight).toHaveText("Banner")

	await slice.evaluate((el) => {
		el.outerHTML = '<section style="height:600px">Replacement</section>'
	})
	await expect.poll(() => highlight.boundingBox()).toEqual(await slice.boundingBox())
	await expectPinAt(pin, slice, 0.75, 0.25)

	await send(page, "set-slices", { slices: [] })
	await expect(highlight).toHaveCount(0)
	await expectPinAt(pin, slice, 0.75, 0.25)
})
