import type { Page } from "@playwright/test"

import { expect, test } from "./infra/test"

const author = { id: "guest" }
const pagePosition = { xRatio: 0.1, yRatio: 0.1 }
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

async function trackPinVisibility(page: Page) {
	return page.evaluateHandle(() => {
		const events: boolean[] = []
		window.addEventListener("message", ({ data }) => {
			if (data.type === "prismic:embedded-preview:report-selected-pin-position")
				events.push(data.visible)
		})
		return events
	})
}

test("a scrolled placement captures the point before clamping and the draft follows resizing", async ({
	page,
}) => {
	const frame = page.frameLocator("iframe")
	const overlay = { placementEnabled: true, draftAuthor: author, pins: [] }
	await send(page, "set-comment-overlay", overlay)
	const layer = frame.getByRole("button", { name: "Place a comment here" })
	await expect(layer).toBeVisible()
	const visibility = await trackPinVisibility(page)
	const placements = await page.evaluateHandle(() => {
		const events: unknown[] = []
		window.addEventListener("message", ({ data }) => {
			if (data.type === "prismic:embedded-preview:place-comment") events.push(data)
		})
		return events
	})
	await frame.locator("body").evaluate(() => scrollTo(0, 100))
	await page.mouse.click(600, 100)
	const position = { xRatio: 0.75, yRatio: 0.1, ...anchor }
	await expect.poll(() => placements.evaluate((events) => events[0])).toMatchObject(position)
	await send(page, "set-comment-overlay", { ...overlay, draftPin: position })
	const draft = frame.getByRole("button", { name: "New comment" })
	await expect(draft).toHaveCSS("left", "600px")
	await page.locator("iframe").evaluate((el) => el.setAttribute("width", "400"))
	await expect(draft).toHaveCSS("left", "300px")
	await frame
		.locator("section")
		.first()
		.evaluate((el) => (el.style.height = "800px"))
	await expect(draft).toHaveCSS("top", "300px")
	expect(await visibility.evaluate((events) => events.includes(false))).toBe(false)

	await send(page, "set-comment-overlay", overlay)
	await expect(draft).toHaveCount(0)
	await frame.locator("body").evaluate(() => scrollTo(0, 1400))
	await page.mouse.click(399, 599)
	await expect
		.poll(() => placements.evaluate((events) => events[1]))
		.toEqual({
			type: "prismic:embedded-preview:place-comment",
			xRatio: 399 / 400,
			yRatio: 1999 / 2000,
			rect: { xRatio: 364 / 400, yRatio: 564 / 600, widthRatio: 32 / 400, heightRatio: 32 / 600 },
		})
})

test("a draft on a newly anchored slice stays open even when its page fallback is offscreen", async ({
	page,
}) => {
	const frame = page.frameLocator("iframe")
	const overlay = {
		placementEnabled: true,
		draftAuthor: author,
		pins: [{ ...thread, sliceId: "hero$two" }],
	}
	await send(page, "set-comment-overlay", overlay)
	await expect(frame.locator('[data-thread-id="one"]')).toHaveCSS("top", "600px")

	const visibility = await trackPinVisibility(page)
	await send(page, "set-comment-overlay", {
		...overlay,
		draftPin: { ...pagePosition, ...anchor, yRatio: 0.9 },
	})
	await expect(frame.getByRole("button", { name: "New comment" })).toHaveCSS("top", "200px")
	await expect.poll(() => visibility.evaluate((events) => events[0])).toBe(true)
})

test("pins follow a unique instance through reorder, removal and restoration", async ({ page }) => {
	const frame = page.frameLocator("iframe")
	const legacy = { threadId: "old", author, resolved: false, ...pagePosition }
	await send(page, "set-comment-overlay", {
		placementEnabled: false,
		selectedThreadId: thread.threadId,
		pins: [
			thread,
			legacy,
			{ ...legacy, threadId: "partial", sliceId: anchor.sliceId, sliceXRatio: 0.75 },
			{ ...thread, threadId: "top", sliceYRatio: 0 },
		],
	})
	const pin = frame.locator('[data-thread-id="one"]')
	await expect(pin).toHaveCSS("top", "200px")
	await expect(frame.locator('[data-thread-id="old"]')).toHaveCSS("left", "80px")
	await expect(frame.locator('[data-thread-id="partial"]')).toHaveCSS("left", "80px")
	await expect(frame.locator('[data-thread-id="top"]')).toHaveCSS("top", "100px")
	const first = frame.locator("main").filter({ hasText: "First" })
	await first.evaluate((el) => el.parentElement!.append(el))
	await expect(pin).toHaveCSS("top", "600px")
	await send(page, "scroll-to-pin", { threadId: "one" })
	await expect(pin).toBeInViewport()
	await first.evaluate((el) => el.setAttribute("hidden", ""))
	await expect(pin).toHaveCSS("left", "80px")
	await first.evaluate((el) => el.removeAttribute("hidden"))
	await expect(pin).toHaveCSS("left", "600px")
	await first.evaluate((el) => el.parentElement!.append(el.cloneNode(true)))
	await expect(pin).toHaveCSS("left", "80px")
	await first.last().evaluate((el) => el.remove())
	await expect(pin).toHaveCSS("left", "600px")
	await first.evaluate((el) => {
		const template = document.createElement("template")
		el.replaceWith(template)
		template.content.append(el)
	})
	await expect(pin).toHaveCSS("left", "80px")
	await frame
		.locator("template")
		.evaluate((el) => el.replaceWith((el as HTMLTemplateElement).content))
	await expect(pin).toHaveCSS("top", "600px")
})

test("replacing a slice updates its pin independently of editor highlights", async ({ page }) => {
	const frame = page.frameLocator("iframe")
	await send(page, "set-comment-overlay", { placementEnabled: false, pins: [thread] })
	const pin = frame.locator('[data-thread-id="one"]')
	await expect(pin).toHaveCSS("top", "200px")

	await send(page, "set-slices", { slices: [{ sliceId: anchor.sliceId, label: "Hero" }] })
	await frame.getByText("First").hover()
	const highlight = frame.locator(".slice-highlight")
	await expect(highlight).toHaveText("Hero")

	await send(page, "set-slices", { slices: [{ sliceId: anchor.sliceId, label: "Banner" }] })
	await expect(highlight).toHaveText("Banner")
	await expect(pin).toHaveCSS("top", "200px")

	await frame.getByText("First").evaluate((element) => {
		element.outerHTML = '<section style="height:600px">Replacement</section>'
	})
	await expect(highlight).toHaveCSS("height", "600px")
	await expect(pin).toHaveCSS("top", "250px")

	await send(page, "set-slices", { slices: [] })
	await expect(highlight).toHaveCount(0)
	await expect(pin).toHaveCSS("top", "250px")
})

test("ratios scale with an image, wrapped text and extra content below the pin", async ({
	page,
}) => {
	const frame = page.frameLocator("iframe")
	const section = frame.locator("section").first()
	await section.evaluate((el) => {
		el.style.height = "auto"
		el.innerHTML = '<img style="display:block;width:100%;aspect-ratio:2" alt="">'
	})
	await send(page, "set-comment-overlay", { placementEnabled: false, pins: [thread] })
	const pin = frame.locator('[data-thread-id="one"]')
	await expect(pin).toHaveCSS("top", "200px")
	await page.locator("iframe").evaluate((el) => el.setAttribute("width", "320"))
	await expect(pin).toHaveCSS("left", "240px")
	await expect(pin).toHaveCSS("top", "140px")

	await section.evaluate((el) => {
		el.style.font = "16px/24px monospace"
		el.textContent = "Feedback on the page. ".repeat(10)
	})
	const wrapped = (await section.boundingBox())!
	expect(wrapped.height).toBeGreaterThan(24)
	await expect(pin).toHaveCSS("top", `${100 + wrapped.height / 4}px`)
	await section.evaluate((el) => (el.style.paddingBottom = "800px"))
	await expect(pin).toHaveCSS("top", `${300 + wrapped.height / 4}px`)
})
