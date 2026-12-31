// The Page Builder previews the website in an iframe, where the toolbar draws its slice and comment
// overlays. With `v=5` too: the editor drives the preview, whatever the website's SDK opts into.
import { expect, PageBuilder, test, Website } from "./infra/test"

test.use({ viewport: { width: 1920, height: 1080 } })

test.describe("push", () => {
	test("Content follows the pointer while scrolling and clears on exit", async ({
		repository,
		pageBuilder,
	}) => {
		const doc = await repository.createDocument({
			slices: ["First", "Middle", "Last"].map((text) => ({
				id: crypto.randomUUID(),
				variation: "default",
				text,
			})),
		})
		await pageBuilder.open(doc, { mode: "push" })
		const [first, middle, last] = doc.content.slices
		const sections = pageBuilder.preview.locator("main section")
		await expect(sections).toHaveCount(3)
		await pageBuilder.frame.addStyleTag({
			content: "section { min-height: 100vh }",
		})
		const hovered = await pageBuilder.preview
			.owner()
			.evaluateHandle((iframe: HTMLIFrameElement) => {
				const frame = iframe.contentWindow!
				const state = { sliceId: "" }
				addEventListener("message", ({ data, source }) => {
					if (source === frame && data.type === "prismic:embedded-preview:hovered-slice") {
						state.sliceId = data.sliceId ?? ""
					}
				})
				frame.postMessage(
					{
						type: "prismic:embedded-preview:set-slice-overlay",
						reportHoveredSlice: true,
						readOnly: false,
					},
					"*",
				)
				return state
			})
		const current = () => hovered.evaluate((state) => state.sliceId)

		await sections.first().hover()
		await expect.poll(current).toBe(`text_block$${first!.id}`)
		await sections.nth(1).evaluate((section) => section.scrollIntoView())
		await expect.poll(current).toBe(`text_block$${middle!.id}`)
		await sections.last().evaluate((section) => section.scrollIntoView())
		await expect.poll(current).toBe(`text_block$${last!.id}`)
		await pageBuilder.page.mouse.move(0, 0)
		await expect.poll(current).toBe("")
	})

	test("Content hover highlights a slice alongside the selection and clears independently", async ({
		page,
		doc,
		pageBuilder,
	}) => {
		await pageBuilder.open(doc, { mode: "push" })
		const [first, second] = doc.content.slices
		await page.mouse.move(0, 0)
		const reported = await page.evaluateHandle(() => {
			const hover = { sliceId: undefined as string | undefined }
			addEventListener("message", ({ data }) => {
				if (data?.type === "prismic:embedded-preview:hovered-slice") hover.sliceId = data.sliceId
			})
			return hover
		})

		// The deployed editor may not yet send Content panel hover.
		async function hover(hoveredSliceId?: string) {
			await pageBuilder.preview.owner().evaluate(
				(frame: HTMLIFrameElement, message) => {
					frame.contentWindow!.postMessage(message, "*")
				},
				{
					type: "prismic:embedded-preview:set-slice-overlay",
					selectedSliceId: `text_block$${first!.id}`,
					hoveredSliceId,
					reportHoveredSlice: true,
				},
			)
		}

		await hover(`text_block$${second!.id}`)
		await expect(pageBuilder.slice(second!)).toContainText("TextBlock • Default")
		await expect(pageBuilder.slice(first!)).toBeVisible()
		expect(await reported.evaluate((hover) => hover.sliceId)).toBeUndefined()
		await hover()
		await expect(pageBuilder.slice(second!)).toBeHidden()
		await expect(pageBuilder.slice(first!)).toBeVisible()
		await pageBuilder.preview.getByText("Second slice").hover()
		await expect(pageBuilder.slice(second!)).toBeVisible()
		await expect
			.poll(() => reported.evaluate((hover) => hover.sliceId))
			.toBe(`text_block$${second!.id}`)
		await page.mouse.move(0, 0)
		await expect.poll(() => reported.evaluate((hover) => hover.sliceId)).toBeUndefined()
	})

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

		// The placement layer covers the page: click where the slice is.
		const slice = (await pageBuilder.preview.getByText("First slice").boundingBox())!
		await page.mouse.click(slice.x + 10, slice.y + 10)

		await expect(pageBuilder.preview.getByRole("button", { name: "New comment" })).toBeVisible()
		await expect(page.locator('[contenteditable="true"][aria-label="Text"]')).toHaveCount(0)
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
