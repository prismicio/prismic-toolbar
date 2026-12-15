import { z } from "zod/mini"

const ackMessageType = "prismic:embedded-preview:ack"
export const readyMessage = { type: "prismic:embedded-preview:ready" } as const

const setRefMessageType = "prismic:embedded-preview:set-ref"

const setOverlayScaleMessageType = "prismic:embedded-preview:set-overlay-scale"
const setSlicesMessageType = "prismic:embedded-preview:set-slices"

const setCommentOverlayMessageType = "prismic:embedded-preview:set-comment-overlay"
const scrollToPinMessageType = "prismic:embedded-preview:scroll-to-pin"
const placeCommentMessageType = "prismic:embedded-preview:place-comment"
const setSliceOverlayMessageType = "prismic:embedded-preview:set-slice-overlay"
const scrollToSliceMessageType = "prismic:embedded-preview:scroll-to-slice"
const askSliceAgentMessageType = "prismic:embedded-preview:ask-slice-agent"
const selectSliceMessageType = "prismic:embedded-preview:select-slice"
const moveSliceMessageType = "prismic:embedded-preview:move-slice"
const insertSliceMessageType = "prismic:embedded-preview:insert-slice"
const changeSliceVariationMessageType = "prismic:embedded-preview:change-slice-variation"
const deleteSliceMessageType = "prismic:embedded-preview:delete-slice"
const selectPinMessageType = "prismic:embedded-preview:select-pin"
const deselectPinMessageType = "prismic:embedded-preview:deselect-pin"
const showPinPreviewMessageType = "prismic:embedded-preview:show-pin-preview"
const hidePinPreviewMessageType = "prismic:embedded-preview:hide-pin-preview"
const reportSelectedPinPositionMessageType = "prismic:embedded-preview:report-selected-pin-position"
const undoMessageType = "prismic:embedded-preview:undo"
const redoMessageType = "prismic:embedded-preview:redo"

const nonemptyStringSchema = z.string().check(z.minLength(1))
const ratioSchema = z.number().check(z.gte(0), z.lte(1))

const authorSchema = z.object({
	id: z.string(),
	name: z.optional(z.string()),
	avatarUrl: z.optional(z.string()),
})

// Pins keep their page ratios next to it: they fall back to them when the slice cannot anchor them.
const sliceAnchorSchema = z.object({
	sliceId: nonemptyStringSchema,
	sliceX: z.number(),
	sliceY: z.number(),
	sliceWidth: z.number().check(z.gt(0)),
	sliceHeight: z.number().check(z.gt(0)),
	sliceXRatio: ratioSchema,
	sliceYRatio: ratioSchema,
})
export type SliceAnchor = z.infer<typeof sliceAnchorSchema>

/** Reads a pin's slice anchor on its own, so a malformed one only loses the anchor. */
export function parseSliceAnchor(pin: object): SliceAnchor | undefined {
	const result = z.safeParse(sliceAnchorSchema, pin)
	return result.success ? result.data : undefined
}

const threadPinSchema = z.object({
	threadId: nonemptyStringSchema,
	author: authorSchema,
	resolved: z.boolean(),
	xRatio: ratioSchema,
	yRatio: ratioSchema,
})
export type ThreadPinData = z.infer<typeof threadPinSchema>

const ackMessageSchema = z.object({ type: z.literal(ackMessageType) })

const setRefMessageSchema = z.object({
	type: z.literal(setRefMessageType),
	token: nonemptyStringSchema,
	// `false` when the editor keeps the preview mounted and expects an in-place update.
	reload: z.optional(z.boolean()),
})

const overlayScaleMessageSchema = z.object({
	type: z.literal(setOverlayScaleMessageType),
	uiScale: z.number().check(z.gt(0)),
})

const sliceMetadataSchema = z.object({
	sliceId: nonemptyStringSchema,
	zoneId: z.optional(nonemptyStringSchema),
	index: z.optional(z.int().check(z.gte(0))),
	label: z.string(),
	variation: z.optional(z.string()),
	canMoveUp: z.optional(z.boolean()),
	canMoveDown: z.optional(z.boolean()),
})
export type SliceMetadata = z.infer<typeof sliceMetadataSchema>

const slicesMessageSchema = z.object({
	type: z.literal(setSlicesMessageType),
	slices: z.array(sliceMetadataSchema),
})

const draftPinSchema = z.object({
	xRatio: ratioSchema,
	yRatio: ratioSchema,
})

const commentOverlayMessageSchema = z.object({
	type: z.literal(setCommentOverlayMessageType),
	placementEnabled: z.boolean(),
	pins: z.array(threadPinSchema),
	draftAuthor: z.optional(authorSchema),
	selectedThreadId: z.optional(z.string()),
	draftPin: z.optional(draftPinSchema),
	// Slice IDs of the previewed document. Only these slices anchor comments.
	documentSliceIds: z.optional(z.array(z.string())),
})

const scrollToPinMessageSchema = z.object({
	type: z.literal(scrollToPinMessageType),
	threadId: nonemptyStringSchema,
})

const sliceOverlayMessageSchema = z.object({
	type: z.literal(setSliceOverlayMessageType),
	selectedSliceId: z.optional(nonemptyStringSchema),
	readOnly: z.optional(z.boolean()),
	agentEnabled: z.optional(z.boolean()),
})

const scrollToSliceMessageSchema = z.object({
	type: z.literal(scrollToSliceMessageType),
	sliceId: nonemptyStringSchema,
})

export type Author = z.infer<typeof authorSchema>

export const draftPinIdentity = { type: "draft" } as const
type DraftPinIdentity = typeof draftPinIdentity
type ThreadPinIdentity = { type: "thread"; threadId: string }
export type PinIdentity = DraftPinIdentity | ThreadPinIdentity
export type PinRect = {
	xRatio: number
	yRatio: number
	widthRatio: number
	heightRatio: number
}
type ReadyMessage = typeof readyMessage
type AckMessage = z.infer<typeof ackMessageSchema>
type SetRefMessage = z.infer<typeof setRefMessageSchema>
type SetOverlayScaleMessage = z.infer<typeof overlayScaleMessageSchema>
type SetSlicesMessage = z.infer<typeof slicesMessageSchema>
export type SetCommentOverlayMessage = z.infer<typeof commentOverlayMessageSchema>
type ScrollToPinMessage = z.infer<typeof scrollToPinMessageSchema>
type SetSliceOverlayMessage = z.infer<typeof sliceOverlayMessageSchema>
type ScrollToSliceMessage = z.infer<typeof scrollToSliceMessageSchema>

type PlaceCommentMessage = {
	type: typeof placeCommentMessageType
	xRatio: number
	yRatio: number
	/** The click in page CSS pixels, before the pin is moved to fit the page. */
	x: number
	y: number
	width: number
	height: number
	rect: PinRect
} & Partial<SliceAnchor>
type SelectSliceMessage = {
	type: typeof selectSliceMessageType
	sliceId: string
}
type MoveSliceMessage = {
	type: typeof moveSliceMessageType
	sliceId: string
	direction: "up" | "down"
}
type InsertSliceMessage = {
	type: typeof insertSliceMessageType
	sliceId: string
	position: "before" | "after"
}
type ChangeSliceVariationMessage = {
	type: typeof changeSliceVariationMessageType
	sliceId: string
}
type AskSliceAgentMessage = {
	type: typeof askSliceAgentMessageType
	sliceId: string
}
type DeleteSliceMessage = {
	type: typeof deleteSliceMessageType
	sliceId: string
}
type SelectPinMessage = {
	type: typeof selectPinMessageType
	pin: ThreadPinIdentity
	rect: PinRect
}
type DeselectPinMessage = {
	type: typeof deselectPinMessageType
	pin: PinIdentity
}
type ShowPinPreviewMessage = {
	type: typeof showPinPreviewMessageType
	pin: ThreadPinIdentity
	rect: PinRect
}
type HidePinPreviewMessage = {
	type: typeof hidePinPreviewMessageType
	pin: ThreadPinIdentity
}
type ReportSelectedPinPositionMessage = {
	type: typeof reportSelectedPinPositionMessageType
	pin: PinIdentity
	rect: PinRect
	visible: boolean
}
type UndoMessage = { type: typeof undoMessageType }
type RedoMessage = { type: typeof redoMessageType }

export type Message =
	| ReadyMessage
	| AckMessage
	| SetRefMessage
	| SetOverlayScaleMessage
	| SetSlicesMessage
	| SetSliceOverlayMessage
	| ScrollToSliceMessage
	| SetCommentOverlayMessage
	| ScrollToPinMessage
	| PlaceCommentMessage
	| SelectPinMessage
	| SelectSliceMessage
	| AskSliceAgentMessage
	| MoveSliceMessage
	| InsertSliceMessage
	| ChangeSliceVariationMessage
	| DeleteSliceMessage
	| DeselectPinMessage
	| ShowPinPreviewMessage
	| HidePinPreviewMessage
	| ReportSelectedPinPositionMessage
	| UndoMessage
	| RedoMessage

export type MessageHandler = (event: MessageEvent<unknown>) => void
export type SubscribeToMessages = (handler: MessageHandler) => () => void
export type PostMessage = (message: Message) => void

export function isAckMessage(data: unknown): data is AckMessage {
	return z.validate(ackMessageSchema, data)
}

export function isSetRefMessage(data: unknown): data is SetRefMessage {
	return z.validate(setRefMessageSchema, data)
}

export function isOverlayScaleMessage(data: unknown): data is SetOverlayScaleMessage {
	return z.validate(overlayScaleMessageSchema, data)
}

export function isSetSlicesMessage(data: unknown): data is SetSlicesMessage {
	return z.validate(slicesMessageSchema, data)
}

export function isCommentOverlayMessage(data: unknown): data is SetCommentOverlayMessage {
	return z.validate(commentOverlayMessageSchema, data)
}

export function isScrollToPinMessage(data: unknown): data is ScrollToPinMessage {
	return z.validate(scrollToPinMessageSchema, data)
}

export function isSliceOverlayMessage(data: unknown): data is SetSliceOverlayMessage {
	return z.validate(sliceOverlayMessageSchema, data)
}

export function isScrollToSliceMessage(data: unknown): data is ScrollToSliceMessage {
	return z.validate(scrollToSliceMessageSchema, data)
}

const sessionReplayMessageSchema = z.object({
	type: z.literal("prismic:embedded-preview:session-replay"),
	config: z.optional(
		z.object({
			apiKey: nonemptyStringSchema,
			deviceId: nonemptyStringSchema,
			sessionId: z.number().check(z.gt(0)),
			serverZone: z.enum(["US", "EU"]),
			privacyConfig: z.object({
				defaultMaskLevel: z.optional(z.enum(["light", "medium", "conservative"])),
				maskSelector: z.optional(z.array(z.string())),
			}),
		}),
	),
})

export type SessionReplayMessage = z.infer<typeof sessionReplayMessageSchema>

export function isSessionReplayMessage(data: unknown): data is SessionReplayMessage {
	return z.validate(sessionReplayMessageSchema, data)
}
