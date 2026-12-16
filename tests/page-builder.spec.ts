// The Page Builder previews the website in an iframe, where the toolbar draws its slice and comment
// overlays. With `v=5` too: the editor drives the preview, whatever the website's SDK opts into.
import type { JSHandle, Locator, Page } from "@playwright/test"

import { expect, PageBuilder, test, Website } from "./infra/test"

test.use({ viewport: { width: 1920, height: 1080 } })

test.describe("push", () => {
	test("offers slice AI on hovered and selected slices only when enabled on editable documents", async ({
		page,
		doc,
		pageBuilder,
	}) => {
		await pageBuilder.open(doc, { mode: "push" })
		const [first, second] = doc.content.slices
		const action = pageBuilder
			.slice(first!)
			.getByRole("button", { name: "Ask AI about this slice" })
		await pageBuilder.preview.getByText("First slice").click()
		await expect(page.locator('[contenteditable="true"][aria-label="Text"]')).toHaveText(
			"First slice",
		)

		// Close the legacy field panel before interacting with another slice.
		await page.getByRole("button", { name: "Close side panel" }).click()
		await expect(page.getByRole("dialog", { name: "Document fields" })).toBeHidden()

		// Advertise the new capability even when the deployed editor predates it.
		async function advertise(agentEnabled?: boolean, readOnly = false) {
			await page.evaluate(
				({ sliceId, agentEnabled, readOnly }) => {
					document
						.querySelector<HTMLIFrameElement>('iframe[name^="prismic:embedded-preview"]')!
						.contentWindow!.postMessage(
							{
								type: "prismic:embedded-preview:set-slice-overlay",
								selectedSliceId: sliceId,
								readOnly,
								agentEnabled,
							},
							"*",
						)
				},
				{ sliceId: `text_block$${first!.id}`, agentEnabled, readOnly },
			)
		}
		await advertise(true)
		await expect(action).toBeVisible()
		await pageBuilder.preview.getByText("Second slice").hover()
		const hoveredAction = pageBuilder
			.slice(second!)
			.getByRole("button", { name: "Ask AI about this slice" })
		await expect(hoveredAction).toBeVisible()
		const received = await page.evaluateHandle(() => {
			const ids: string[] = []
			addEventListener("message", ({ data }) => {
				if (data?.type === "prismic:embedded-preview:ask-slice-agent") ids.push(data.sliceId)
			})
			return ids
		})
		await hoveredAction.click()
		await pageBuilder.preview.getByText("First slice").hover()
		await action.press("Enter")
		await expect
			.poll(() => received.evaluate((ids) => [...ids]))
			.toEqual([`text_block$${second!.id}`, `text_block$${first!.id}`])
		await advertise(false)
		await expect(action).toHaveCount(0)
		await advertise(true)
		await expect(action).toBeVisible()
		await advertise(true, true)
		await expect(action).toHaveCount(0)
		await pageBuilder.preview.getByText("Second slice").hover()
		await expect(hoveredAction).toHaveCount(0)
		await expect(
			pageBuilder.preview.getByRole("button", {
				name: /^(Move slice (up|down)|Delete slice|Add slice (before|after)|Change variation)$/,
			}),
		).toHaveCount(0)
		await advertise(true)
		await expect(action).toBeVisible()
		await advertise()
		await expect(action).toHaveCount(0)
	})

	test("shows slice highlights but no preview bar", async ({ doc, pageBuilder }) => {
		await pageBuilder.open(doc, { mode: "push" })

		await pageBuilder.preview.getByText("First slice").hover()
		await expect(pageBuilder.slice(doc.content.slices[0]!)).toContainText("TextBlock")
		await expect(pageBuilder.preview.getByRole("region", { name: "Prismic preview" })).toHaveCount(
			0,
		)
	})

	test("updates the website in place as the page is edited", async ({
		doc,
		website,
		pageBuilder,
	}) => {
		await website.handleEvents()
		await pageBuilder.open(doc, { mode: "push" })
		await expect.poll(() => website.previewRef()).toBeDefined()
		await website.mark(pageBuilder.frame)

		await pageBuilder.edit("First slice", " edited")

		await expect(pageBuilder.preview.getByText("First slice edited")).toBeVisible()
		await website.expectSameLoad(pageBuilder.frame)
	})

	test("reloads websites that do not handle edits", async ({ doc, website, pageBuilder }) => {
		await pageBuilder.open(doc, { mode: "push" })
		await expect.poll(() => website.previewRef()).toBeDefined()
		await website.mark(pageBuilder.frame)

		await pageBuilder.edit("First slice", " edited")

		await expect(pageBuilder.preview.getByText("First slice edited")).toBeVisible()
		await expect(pageBuilder.preview.locator("html")).not.toHaveAttribute("data-marker")
	})

	test("highlights, labels and selects the editor's slices", async ({ page, doc, pageBuilder }) => {
		await pageBuilder.open(doc, { mode: "push" })
		const [first, second] = doc.content.slices
		const field = page.locator('[contenteditable="true"][aria-label="Text"]')

		await pageBuilder.preview.getByText("Second slice").hover()
		await expect(pageBuilder.slice(second!)).toContainText("TextBlock • Default")
		await pageBuilder.preview.getByText("Second slice").click()
		await expect(field).toHaveText("Second slice")

		await page.getByRole("button", { name: "Close side panel" }).click()
		await pageBuilder.preview.getByText("First slice").click()
		await expect(field).toHaveText("First slice")
		await expect(pageBuilder.slice(first!)).toBeVisible()
	})

	test("moves slices", async ({ doc, pageBuilder }) => {
		await pageBuilder.open(doc, { mode: "push" })
		const [first, second] = doc.content.slices

		const moveUp = { name: "Move slice up" }
		await pageBuilder.preview.getByText("First slice").hover()
		await expect(pageBuilder.slice(first!).getByRole("button", moveUp)).toBeDisabled()
		await pageBuilder.preview.getByText("Second slice").hover()
		await pageBuilder.slice(second!).getByRole("button", moveUp).press("Enter")

		await expect(pageBuilder.preview.locator("section")).toHaveText(["Second slice", "First slice"])
	})

	test("changes slice variations", async ({ page, doc, pageBuilder }) => {
		await pageBuilder.open(doc, { mode: "push" })
		const [, second] = doc.content.slices

		await pageBuilder.preview.getByText("Second slice").hover()
		await pageBuilder
			.slice(second!)
			.getByRole("button", { name: "Change variation" })
			.press("Enter")
		await page.getByRole("button", { name: "TextBlock > Highlighted" }).click()

		await expect(pageBuilder.preview.locator("section.highlighted")).toHaveText("Second slice")
		await pageBuilder.preview.getByText("Second slice").hover()
		await expect(pageBuilder.slice(second!)).toContainText("TextBlock • Highlighted")
	})

	test("adds slices", async ({ page, doc, pageBuilder }) => {
		await pageBuilder.open(doc, { mode: "push" })
		const [first] = doc.content.slices

		await pageBuilder.preview.getByText("First slice").hover()
		await pageBuilder.slice(first!).getByRole("button", { name: "Add slice after" }).press("Enter")
		await page.getByRole("button", { name: "TextBlock > Default" }).click()

		await expect(pageBuilder.preview.locator("section")).toHaveCount(3)
		await expect(pageBuilder.preview.locator("section").first()).toHaveText("First slice")
	})

	test("deletes slices", async ({ doc, pageBuilder }) => {
		await pageBuilder.open(doc, { mode: "push" })
		const [, second] = doc.content.slices

		await pageBuilder.preview.getByText("Second slice").hover()
		await pageBuilder.slice(second!).getByRole("button", { name: "Delete slice" }).press("Enter")

		await expect(pageBuilder.preview.locator("section")).toHaveText(["First slice"])
	})

	test("sends undo and redo pressed in the preview to the editor", async ({
		page,
		doc,
		pageBuilder,
	}) => {
		await pageBuilder.open(doc, { mode: "push" })
		await pageBuilder.preview.getByText("First slice").hover()
		await expect(pageBuilder.slice(doc.content.slices[0]!)).toBeVisible()
		const received = await page.evaluateHandle(() => {
			const types: string[] = []
			window.addEventListener("message", ({ data }) => {
				if (/^prismic:embedded-preview:(undo|redo)$/.test(data?.type)) types.push(data.type)
			})
			return types
		})

		await pageBuilder.preview.getByText("First slice").click()
		await expect.poll(() => pageBuilder.frame.evaluate(() => document.hasFocus())).toBe(true)
		await page.keyboard.press("ControlOrMeta+z")
		await page.keyboard.press("ControlOrMeta+Shift+z")

		await expect
			.poll(() => received.evaluate((types) => [...types]))
			.toEqual(["prismic:embedded-preview:undo", "prismic:embedded-preview:redo"])
	})

	test("places comments and selects them from their pins", async ({ page, doc, pageBuilder }) => {
		await pageBuilder.open(doc, { mode: "push" })
		await page.getByRole("radio", { name: "Comments" }).click()

		await pageBuilder.preview
			.getByRole("button", { name: "Place a comment here" })
			.click({ position: { x: 300, y: 300 } })
		await expect(pageBuilder.preview.getByRole("button", { name: "New comment" })).toBeVisible()
		await page.getByRole("textbox", { name: "Composer editor" }).fill("Looks good")
		await page.getByRole("button", { name: "Send" }).click()

		// Pins are named after the test account's user.
		const pin = pageBuilder.preview.getByRole("button", { name: /^Open comment by / })
		await expect(pin).toBeVisible()
		await expect(pageBuilder.preview.getByRole("button", { name: "New comment" })).toHaveCount(0)
		await expect(page.getByText("Looks good").first()).toBeVisible()
		// The editor may select the new comment: clicking its pin toggles the selection either way.
		await page.waitForTimeout(3000)
		const selected = await pin.getAttribute("aria-pressed")
		await pin.click()
		await expect(pin).toHaveAttribute("aria-pressed", selected === "true" ? "false" : "true")
	})

	test("places comments over slices without selecting them", async ({ page, doc, pageBuilder }) => {
		await pageBuilder.open(doc, { mode: "push" })
		await page.getByRole("radio", { name: "Comments" }).click()

		const placements = await receivePlacements(page)

		// The placement layer covers the page: click where the slice is.
		const slice = (await pageBuilder.preview.getByText("First slice").boundingBox())!
		await page.mouse.click(slice.x + 10, slice.y + 10)

		await expect(pageBuilder.preview.getByRole("button", { name: "New comment" })).toBeVisible()
		await expect(page.locator('[contenteditable="true"][aria-label="Text"]')).toHaveCount(0)
		// Editors that send no slice IDs get page coordinates only.
		const [placement] = await placements.evaluate((placements) => [...placements])
		expect(placement).toMatchObject({ x: expect.any(Number), y: expect.any(Number) })
		expect(placement).not.toHaveProperty("sliceId")
	})

	test("anchors comments to the slice they were placed on", async ({ page, doc, pageBuilder }) => {
		const [first, second] = doc.content.slices.map((slice) => `text_block$${slice.id}`)
		await anchorComments(page, [first!, second!])
		await pageBuilder.open(doc, { mode: "push" })
		const placements = await receivePlacements(page)
		await page.getByRole("radio", { name: "Comments" }).click()
		const layer = pageBuilder.preview.getByRole("button", { name: "Place a comment here" })
		const draft = pageBuilder.preview.getByRole("button", { name: "New comment" })
		const secondSlice = pageBuilder.preview.locator("section", { hasText: "Second slice" })

		// The pin moves to fit the page, but the editor gets the click.
		const click = await pageBuilder.frame.evaluateHandle(() => {
			scrollTo(0, document.body.scrollHeight)
			const click = { x: 0, y: 0 }
			const record = (event: MouseEvent) => Object.assign(click, { x: event.pageX, y: event.pageY })
			document.addEventListener("click", record, { capture: true, once: true })
			return click
		})
		const frame = (await page.locator('iframe[name^="prismic:embedded-preview"]').boundingBox())!
		const bottom = Math.min(frame.y + frame.height, page.viewportSize()!.height)
		await page.mouse.click(frame.x + frame.width - 24, bottom - 4)
		await expect(draft).toBeVisible()
		const edge = await lastPlacement(placements)
		const size = await documentSize(pageBuilder)
		const slice = await pagePosition(secondSlice)
		expect(edge).toMatchObject({ ...(await click.jsonValue()), ...size, sliceId: second })
		expect(edge.sliceX).toBeCloseTo(edge.x - slice.x)
		expect(edge.sliceY).toBeCloseTo(edge.y - slice.y)
		expect(edge.sliceXRatio).toBeCloseTo((edge.x - slice.x) / slice.width)
		expect(edge.sliceYRatio).toBeCloseTo((edge.y - slice.y) / slice.height)
		const edgePin = await pagePosition(draft)
		expect(edgePin.y).toBeLessThan(edge.y)
		expect(edgePin.x + edgePin.width).toBeLessThanOrEqual(size.width)
		expect(edgePin.y + edgePin.height).toBeLessThanOrEqual(size.height)
		await layer.click({ position: { x: 10, y: 10 } })
		await expect(draft).toHaveCount(0)

		await pageBuilder.preview.getByText("Second slice").scrollIntoViewIfNeeded()
		const text = (await pageBuilder.preview.getByText("Second slice").boundingBox())!
		await page.mouse.click(text.x + 10, text.y + 10)
		await expect(draft).toBeVisible()
		const placement = await lastPlacement(placements)
		expect(placement).toMatchObject({ sliceId: second, sliceWidth: slice.width })
		const offset = { x: placement.sliceX!, y: placement.sliceY! }

		// Content inserted above moves the draft with its slice.
		await pageBuilder.frame.evaluate(() => {
			const banner = document.createElement("div")
			banner.style.height = "200px"
			document.querySelector("main")!.prepend(banner)
		})
		await expectAt(draft, secondSlice, offset)

		await page.getByRole("textbox", { name: "Composer editor" }).fill("Anchored")
		await page.getByRole("button", { name: "Send" }).click()
		const pin = pageBuilder.preview.getByRole("button", { name: /^Open comment by / })
		await expect(pin).toBeVisible()
		await expectAt(pin, secondSlice, offset)

		// Same-type slices swapped without changing the page height.
		await pageBuilder.frame.evaluate((sliceId) => {
			const main = document.querySelector("main")!
			const nodes = [...main.childNodes]
			const start = nodes.findIndex((node) => isMarker(node, `prismic-slice-start:${sliceId}`))
			const end = nodes.findIndex((node) => isMarker(node, `prismic-slice-end:${sliceId}`))
			const firstSlice = nodes.find((node) => isMarker(node, "prismic-slice-start:", true))!
			for (const node of nodes.slice(start, end + 1)) main.insertBefore(node, firstSlice)

			function isMarker(node: Node, data: string, prefix = false) {
				if (!(node instanceof Comment)) return false
				return prefix ? node.data.startsWith(data) : node.data === data
			}
		}, second!)
		await expect(pageBuilder.preview.locator("section")).toHaveText(["Second slice", "First slice"])
		await expectAt(pin, secondSlice, offset)

		// A narrower page reflows the slice: the pin keeps its ratios of it.
		await pageBuilder.frame.evaluate(() => (document.querySelector("main")!.style.width = "390px"))
		await expect
			.poll(async () => (await pagePosition(pin)).x)
			.toBeCloseTo((await pagePosition(secondSlice)).x + placement.sliceXRatio! * 390, 0)
		await pageBuilder.frame.evaluate(() => (document.querySelector("main")!.style.width = ""))
		await expectAt(pin, secondSlice, offset)

		// Removed, the slice leaves the pin at its page ratios. Restored, the pin follows it again.
		const removed = await secondSlice.evaluateHandle((section) => {
			const next = section.nextSibling!
			section.remove()
			return { section, next }
		})
		await expectAtRatios(pin, pageBuilder, placement)
		await removed.evaluate(({ section, next }) => next.parentNode!.insertBefore(section, next))
		await expectAt(pin, secondSlice, offset)

		// Opening the thread scrolls to the slice.
		await pageBuilder.frame.evaluate(() => {
			document.querySelector("main")!.firstElementChild!.setAttribute("style", "height: 4000px")
			scrollTo(0, 0)
		})
		await expect(pin).not.toBeInViewport()
		const threadId = (await pin.getAttribute("data-thread-id"))!
		await postToPreview(page, { type: "prismic:embedded-preview:scroll-to-pin", threadId })
		await expect(pin).toBeInViewport()
		await expectAt(pin, secondSlice, offset)
	})

	test("keeps page ratios for pins no slice anchors", async ({ page, doc, pageBuilder }) => {
		// Only the test shows comments.
		await page.addInitScript(() => {
			if (window.name !== "prismic:embedded-preview") return
			const listener = (event: MessageEvent) => {
				if (event.data?.type === "prismic:embedded-preview:set-comment-overlay" && !event.data.test)
					event.stopImmediatePropagation()
			}
			addEventListener("message", listener, { capture: true })
		})
		await pageBuilder.open(doc, { mode: "push" })
		const [first, second] = doc.content.slices.map((slice) => `text_block$${slice.id}`)
		const secondSlice = pageBuilder.preview.locator("section", { hasText: "Second slice" })
		const slice = await pagePosition(secondSlice)
		// A hidden copy of the first slice, like a header rendering the same page.
		await pageBuilder.frame.evaluate((sliceId) => {
			const copy = `<!--prismic-slice-start:${sliceId}--><section hidden></section><!--prismic-slice-end:${sliceId}-->`
			document.querySelector("main")!.insertAdjacentHTML("beforeend", copy)
		}, first!)
		const anchor = {
			sliceId: second!,
			sliceX: 100,
			sliceY: 50,
			sliceWidth: slice.width,
			sliceHeight: slice.height,
			sliceXRatio: 100 / slice.width,
			sliceYRatio: 50 / slice.height,
		}
		const pins = {
			legacy: { xRatio: 0.5, yRatio: 0.5 },
			anchored: { xRatio: 0.1, yRatio: 0.1, ...anchor },
			malformed: { xRatio: 0.2, yRatio: 0.2, ...anchor, sliceWidth: "wide" },
			unknown: { xRatio: 0.3, yRatio: 0.3, ...anchor, sliceId: "text_block$unknown" },
			copied: { xRatio: 0.4, yRatio: 0.4, ...anchor, sliceId: first },
		}
		const pin = (name: string) =>
			pageBuilder.preview.getByRole("button", { name: `Open comment by ${name}` })
		async function showPins(documentSliceIds?: string[]) {
			await postToPreview(page, {
				type: "prismic:embedded-preview:set-comment-overlay",
				test: true,
				placementEnabled: false,
				documentSliceIds,
				pins: Object.entries(pins).map(([name, position]) => ({
					threadId: name,
					author: { id: name, name },
					resolved: false,
					...position,
				})),
			})
		}

		await showPins([first!, second!])
		await pageBuilder.frame.evaluate(() => {
			const banner = document.createElement("div")
			banner.style.height = "300px"
			document.querySelector("main")!.prepend(banner)
		})

		await expectAt(pin("anchored"), secondSlice, { x: 100, y: 50 })
		for (const name of ["legacy", "malformed", "unknown", "copied"] as const) {
			await expectAtRatios(pin(name), pageBuilder, pins[name])
		}
		// Without the document's slice IDs, nothing anchors.
		await showPins()
		await expectAtRatios(pin("anchored"), pageBuilder, pins.anchored)
	})

	test("follows a slice that resizes when the editor sends no slices", async ({
		page,
		doc,
		pageBuilder,
	}) => {
		// Like a shared preview: no slices to edit, and only the test shows comments.
		await page.addInitScript(() => {
			if (window.name !== "prismic:embedded-preview") return
			const blocked = [
				"prismic:embedded-preview:set-slices",
				"prismic:embedded-preview:set-comment-overlay",
			]
			const listener = (event: MessageEvent) => {
				if (blocked.includes(event.data?.type) && !event.data.test) event.stopImmediatePropagation()
			}
			addEventListener("message", listener, { capture: true })
		})
		await pageBuilder.open(doc, { mode: "push" })
		const [first, second] = doc.content.slices.map((slice) => `text_block$${slice.id}`)
		const secondSlice = pageBuilder.preview.locator("section", { hasText: "Second slice" })
		// The slice resizes, the page does not.
		await pageBuilder.frame.evaluate(
			() => (document.querySelector("main")!.style.height = "4000px"),
		)
		const slice = await pagePosition(secondSlice)
		await postToPreview(page, {
			type: "prismic:embedded-preview:set-comment-overlay",
			test: true,
			placementEnabled: false,
			documentSliceIds: [first, second],
			pins: [
				{
					threadId: "anchored",
					author: { id: "anchored", name: "anchored" },
					resolved: false,
					xRatio: 0.1,
					yRatio: 0.1,
					sliceId: second,
					sliceX: 100,
					sliceY: slice.height / 2,
					sliceWidth: slice.width,
					sliceHeight: slice.height,
					sliceXRatio: 100 / slice.width,
					sliceYRatio: 0.5,
				},
			],
		})
		const pin = pageBuilder.preview.getByRole("button", { name: "Open comment by anchored" })
		await expectAt(pin, secondSlice, { x: 100, y: slice.height / 2 })
		const size = await documentSize(pageBuilder)

		await secondSlice.evaluate((section, height) => {
			section.style.minHeight = `${height}px`
		}, slice.height * 2)

		expect((await pagePosition(secondSlice)).height).toBeGreaterThan(slice.height)
		expect(await documentSize(pageBuilder)).toEqual(size)
		await expectAt(pin, secondSlice, { x: 100, y: (await pagePosition(secondSlice)).height / 2 })
	})

	test("a website tab follows the editor's edits", async ({
		context,
		repository,
		doc,
		website,
		baseURL,
		startPreview,
	}) => {
		await website.handleEvents()
		await startPreview()
		await expect(website.bar).toBeVisible()
		const editor = new PageBuilder(await context.newPage(), repository, baseURL!)
		await editor.open(doc, { mode: "push" })

		await editor.edit("First slice", " edited")

		await expect(website.page.getByText("First slice edited")).toBeVisible()
		expect((await website.events()).map(([type]) => type)).toContain("prismicPreviewUpdate")
		await expect(website.bar).toBeVisible()
	})
})

// Editors with Content API previews push refs with `reload: false`: the website updates in place.
// Website tabs follow the preview session, whose ref can replace the editor's.
test.describe("push in place", () => {
	test("never reloads the website", async ({ doc, website, pageBuilder }) => {
		await website.handleEvents()
		await pageBuilder.open(doc, { mode: "push", inPlace: true })
		await expect.poll(() => website.previewRef()).toBeDefined()
		await website.mark(pageBuilder.frame)

		await pageBuilder.edit("First slice", " edited")

		await expect(pageBuilder.preview.getByText("First slice edited")).toBeVisible()
		await website.expectSameLoad(pageBuilder.frame)
		const ref = await website.previewRef()
		expect(await website.events(pageBuilder.frame)).toContainEqual(["prismicPreviewUpdate", ref])
	})

	test("a website tab follows the editor's edits", async ({
		context,
		repository,
		doc,
		website,
		baseURL,
		startPreview,
	}) => {
		await website.handleEvents()
		await startPreview()
		await expect(website.bar).toBeVisible()
		const editor = new PageBuilder(await context.newPage(), repository, baseURL!)
		await editor.open(doc, { mode: "push", inPlace: true })

		await editor.edit("First slice", " edited")

		await expect(website.page.getByText("First slice edited")).toBeVisible()
		const ref = await website.previewRef()
		expect(await website.events()).toContainEqual(["prismicPreviewUpdate", ref])

		// Exiting deletes the editor's ref too.
		await editor.page.close()
		await website.exit()
		await expect(website.bar).toHaveCount(0)
		await website.page.reload()
		await expect(website.page.getByText("First slice", { exact: true })).toBeVisible()
		await expect(website.bar).toHaveCount(0)
	})

	test("a website tab opened after an edit shows it", async ({
		context,
		doc,
		website,
		pageBuilder,
	}) => {
		await website.handleEvents()
		await pageBuilder.open(doc, { mode: "push", inPlace: true })
		await pageBuilder.edit("First slice", " edited")
		await expect(pageBuilder.preview.getByText("First slice edited")).toBeVisible()
		const tab = new Website(await context.newPage(), website.url, website.repository)

		await tab.goto(doc)

		await expect(tab.page.getByText("First slice edited")).toBeVisible()
		// Following the session keeps the edit.
		await tab.page.waitForTimeout(4000)
		await expect(tab.page.getByText("First slice edited")).toBeVisible()
	})
})

test.describe("poll", () => {
	test("follows the preview session", async ({ doc, pageBuilder }) => {
		await pageBuilder.open(doc, { mode: "poll" })

		await pageBuilder.edit("First slice", " edited")

		// The editor saves the draft, and the toolbar follows the session to it.
		const edited = pageBuilder.preview.getByText("First slice edited")
		await expect(edited).toBeVisible({ timeout: 30_000 })
		// The preview survives a reload inside the editor's cross-site iframe.
		await pageBuilder.frame.evaluate(() => location.reload())
		await expect(edited).toBeVisible()
		await expect(pageBuilder.preview.getByRole("region", { name: "Prismic preview" })).toHaveCount(
			0,
		)
	})
})

test("ignores editors outside Prismic", async ({ context, doc, website }) => {
	const editor = "https://editor.test"
	await context.grantPermissions(["local-network-access"], { origin: editor })
	await context.route(`${editor}/`, (route) =>
		route.fulfill({
			contentType: "text/html",
			body: `<iframe name="prismic:embedded-preview" src="${website.pageURL(doc)}"></iframe>`,
		}),
	)
	await website.page.goto(`${editor}/`)
	const frame = website.page.frameLocator("iframe")
	await expect(frame.getByTestId("payload")).toHaveText("Published")

	// Like the Prismic editor, but from another origin.
	const slices = [{ sliceId: `text_block$${doc.content.slices[0]!.id}`, label: "TextBlock" }]
	await website.page.evaluate(
		([origin, slices]) => {
			const frame = document.querySelector("iframe")!.contentWindow!
			frame.postMessage({ type: "prismic:embedded-preview:ack" }, origin)
			frame.postMessage({ type: "prismic:embedded-preview:set-slices", slices }, origin)
			frame.postMessage({ type: "prismic:embedded-preview:set-ref", token: "editor-ref" }, origin)
		},
		[website.url, slices] as const,
	)

	await website.page.waitForTimeout(2000)
	await frame.getByText("First slice").hover()
	await expect(frame.locator(".slice-highlight")).toHaveCount(0)
	await frame.locator("body").evaluate(() => location.reload())
	await expect(frame.getByTestId("payload")).toHaveText("Published")
})

/** Collects the comments the toolbar asks the editor to place. */
async function receivePlacements(page: Page) {
	return page.evaluateHandle(() => {
		const placements: Placement[] = []
		addEventListener("message", ({ data }) => {
			if (data?.type === "prismic:embedded-preview:place-comment") placements.push(data)
		})
		return placements
	})
}

type Placement = {
	x: number
	y: number
	width: number
	height: number
	xRatio: number
	yRatio: number
	sliceId?: string
	sliceX?: number
	sliceY?: number
	sliceWidth?: number
	sliceHeight?: number
	sliceXRatio?: number
	sliceYRatio?: number
}

async function lastPlacement(placements: JSHandle<Placement[]>) {
	await expect.poll(() => placements.evaluate((placements) => placements.length)).toBeGreaterThan(0)
	return placements.evaluate((placements) => placements.at(-1)!)
}

/**
 * Plays the editor's part in slice anchors, which it does not have yet: sends the document's slice
 * IDs with the comment overlay, and saves the slice fields of each placement on its draft and
 * thread.
 */
async function anchorComments(page: Page, documentSliceIds: string[]) {
	await page.addInitScript((documentSliceIds) => {
		const sliceFields = ["sliceId", "sliceX", "sliceY", "sliceWidth", "sliceHeight"]
		sliceFields.push("sliceXRatio", "sliceYRatio")

		// The editor: pass placements on to the preview before handling them.
		if (window === window.top) {
			addEventListener(
				"message",
				({ data, source }) => {
					if (data?.type !== "prismic:embedded-preview:place-comment") return
					;(source as Window).postMessage({ type: "test:placement", placement: data }, "*")
				},
				{ capture: true },
			)
			return
		}

		if (window.name !== "prismic:embedded-preview") return
		const placements: Record<string, unknown>[] = []
		// Runs before the toolbar's listener.
		addEventListener(
			"message",
			({ data }) => {
				if (data?.type === "test:placement") placements.push(data.placement)
				if (data?.type !== "prismic:embedded-preview:set-comment-overlay") return

				data.documentSliceIds = documentSliceIds
				for (const pin of [...data.pins, data.draftPin].filter(Boolean)) {
					const placement = placements.find(
						(placement) =>
							Math.abs((placement.xRatio as number) - pin.xRatio) < 1e-6 &&
							Math.abs((placement.yRatio as number) - pin.yRatio) < 1e-6,
					)
					if (!placement) continue
					for (const field of sliceFields) pin[field] = placement[field]
				}
			},
			{ capture: true },
		)
	}, documentSliceIds)
}

async function postToPreview(page: Page, message: Record<string, unknown>) {
	await page.evaluate((message) => {
		document
			.querySelector<HTMLIFrameElement>('iframe[name^="prismic:embedded-preview"]')!
			.contentWindow!.postMessage(message, "*")
	}, message)
}

/** An element's bounds in the preview's page coordinates. */
function pagePosition(locator: Locator) {
	return locator.evaluate((element) => {
		const rect = element.getBoundingClientRect()
		return { x: rect.left + scrollX, y: rect.top + scrollY, width: rect.width, height: rect.height }
	})
}

/** The preview's page size, measured like the toolbar measures it. */
function documentSize(pageBuilder: PageBuilder) {
	return pageBuilder.frame.evaluate(() => ({
		width: Math.max(document.documentElement.offsetWidth, document.body.scrollWidth),
		height: Math.max(document.documentElement.offsetHeight, document.body.scrollHeight),
	}))
}

/** Expects `pin` at `offset` from the top-left corner of `slice`, to the pixel. */
async function expectAt(pin: Locator, slice: Locator, offset: { x: number; y: number }) {
	await expect
		.poll(async () => {
			const [pinPosition, slicePosition] = [await pagePosition(pin), await pagePosition(slice)]
			return distance(pinPosition, {
				x: slicePosition.x + offset.x,
				y: slicePosition.y + offset.y,
			})
		})
		.toBeLessThan(1)
}

/** Expects `pin` at its page ratios, to the pixel. */
async function expectAtRatios(
	pin: Locator,
	pageBuilder: PageBuilder,
	ratios: { xRatio: number; yRatio: number },
) {
	await expect
		.poll(async () => {
			const [pinPosition, size] = [await pagePosition(pin), await documentSize(pageBuilder)]
			return distance(pinPosition, {
				x: ratios.xRatio * size.width,
				y: ratios.yRatio * size.height,
			})
		})
		.toBeLessThan(1)
}

function distance(a: { x: number; y: number }, b: { x: number; y: number }) {
	return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y))
}
