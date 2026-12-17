import type {
	RefObject,
	TargetedEvent,
	TargetedFocusEvent,
	TargetedKeyboardEvent,
	TargetedMouseEvent,
} from "preact"
import { useLayoutEffect, useMemo, useRef, useState } from "preact/hooks"

import {
	draftPinIdentity,
	isCommentOverlayMessage,
	isScrollToPinMessage,
} from "../message-protocol"
import type {
	Author,
	PinIdentity,
	PinPosition,
	PostMessage,
	SetCommentOverlayMessage,
	SubscribeToMessages,
	ThreadPinData,
} from "../message-protocol"
import { Avatar } from "./Avatar"
import {
	getAnchoredRanges,
	getPlacement,
	getPinDocumentPosition,
	getPinRect,
	getPinRectFromPosition,
	isFullyVisible,
	isVisible,
	measurePinLayout,
} from "./comment-overlay-geometry"
import type { PinPoint, PinLayout } from "./comment-overlay-geometry"
import type { SliceMarkerRange } from "./slice-overlay-geometry"
import { isSameRect } from "./useSlices"

interface CommentOverlayProps {
	ranges: SliceMarkerRange[]
	layout: EventTarget
	uiScale: number
	subscribeToMessages: SubscribeToMessages
	postMessage: PostMessage
}

export function CommentOverlay(props: CommentOverlayProps) {
	const { uiScale, subscribeToMessages, postMessage, ranges, layout } = props
	const state = useCommentOverlayState(subscribeToMessages)
	const { placementEnabled, pins, draftAuthor, selectedThreadId, draftPin } = state

	const pinLayout = usePinLayout(pins, draftPin, ranges, layout)
	const selectedPin = getSelectedPinIdentity(state)
	useDismissOnClick(placementEnabled ? undefined : selectedPin, postMessage)

	return (
		<>
			{placementEnabled && (
				<PlacementLayer
					ranges={ranges}
					draftAuthor={draftAuthor}
					draftPin={draftPin}
					uiScale={uiScale}
					postMessage={postMessage}
				/>
			)}
			{pinLayout &&
				pins.map((pin) => (
					<ThreadPin
						key={pin.threadId}
						pin={pin}
						position={getPinDocumentPosition(pin, uiScale, pinLayout)}
						selected={!draftPin && pin.threadId === selectedThreadId}
						subscribeToMessages={subscribeToMessages}
						uiScale={uiScale}
						postMessage={postMessage}
					/>
				))}
			{pinLayout && draftPin && draftAuthor && (
				<DraftPin
					position={getPinDocumentPosition(draftPin, uiScale, pinLayout)}
					author={draftAuthor}
					uiScale={uiScale}
					postMessage={postMessage}
				/>
			)}
		</>
	)
}

interface PlacementLayerProps {
	ranges: SliceMarkerRange[]
	draftAuthor: Author | undefined
	draftPin: PinPosition | undefined
	uiScale: number
	postMessage: PostMessage
}

function PlacementLayer(props: PlacementLayerProps) {
	const { draftAuthor, draftPin, uiScale, postMessage, ranges } = props

	const [cursorPosition, setCursorPosition] = useState<{ left: number; top: number }>()

	function placeComment(event: TargetedMouseEvent<HTMLButtonElement>) {
		event.stopPropagation()

		if (draftPin) {
			postMessage({ type: "prismic:embedded-preview:deselect-pin", pin: draftPinIdentity })
			return
		}

		const position = getPlacement(event, ranges)
		if (!position) return
		postMessage({
			type: "prismic:embedded-preview:place-comment",
			...position,
			rect: getPinRectFromPosition(position, uiScale),
		})
	}

	function trackCursor(event: TargetedMouseEvent<HTMLButtonElement>) {
		setCursorPosition({ left: event.clientX, top: event.clientY })
	}

	return (
		<>
			<button
				type="button"
				className="placement-layer"
				aria-label="Place a comment here"
				onClick={placeComment}
				onMouseMove={trackCursor}
				onMouseEnter={trackCursor}
				onMouseLeave={() => setCursorPosition(undefined)}
			/>
			{cursorPosition && draftAuthor && (
				<CursorPin position={cursorPosition} author={draftAuthor} />
			)}
		</>
	)
}

interface CursorPinProps {
	position: { left: number; top: number }
	author: Author
}

function CursorPin(props: CursorPinProps) {
	const { position, author } = props

	return (
		<div
			className="pin cursor-pin"
			style={{ left: `${position.left}px`, top: `${position.top}px` }}
		>
			<Avatar name={author.name || author.id} imageUrl={author.avatarUrl} />
		</div>
	)
}

interface ThreadPinProps {
	pin: ThreadPinData
	position: PinPoint
	selected: boolean
	subscribeToMessages: SubscribeToMessages
	uiScale: number
	postMessage: PostMessage
}

function ThreadPin(props: ThreadPinProps) {
	const { pin, selected, position, uiScale, postMessage, subscribeToMessages } = props

	const pinRef = useRef<HTMLButtonElement>(null)
	const identity = useMemo(
		() => ({ type: "thread", threadId: pin.threadId }) as const,
		[pin.threadId],
	)

	useScrollToThreadPin(pinRef, pin.threadId, subscribeToMessages)

	function handleClick(event: TargetedMouseEvent<HTMLButtonElement>) {
		event.stopPropagation()

		if (selected) {
			postMessage({ type: "prismic:embedded-preview:deselect-pin", pin: identity })
			return
		}

		postMessage({
			type: "prismic:embedded-preview:select-pin",
			pin: identity,
			rect: getPinRect(event.currentTarget),
		})
	}

	function onEnter(event: TargetedEvent<HTMLButtonElement>) {
		if (selected) return
		postMessage({
			type: "prismic:embedded-preview:show-pin-preview",
			pin: identity,
			rect: getPinRect(event.currentTarget),
		})
	}

	function onLeave(event: TargetedEvent<HTMLButtonElement>) {
		if (!event.currentTarget.matches(":hover, :focus"))
			postMessage({ type: "prismic:embedded-preview:hide-pin-preview", pin: identity })
	}

	function onKeyDown(event: TargetedKeyboardEvent<HTMLButtonElement>) {
		if (event.key === "Escape")
			postMessage({ type: "prismic:embedded-preview:hide-pin-preview", pin: identity })
	}

	return (
		<>
			<Pin
				pinRef={pinRef}
				position={position}
				author={pin.author}
				dimmed={pin.resolved && !selected}
				data-thread-id={pin.threadId}
				aria-label={`Open comment by ${pin.author.name || pin.author.id}`}
				aria-pressed={selected}
				onClick={handleClick}
				onMouseEnter={onEnter}
				onMouseLeave={onLeave}
				onFocus={onEnter}
				onBlur={onLeave}
				onKeyDown={onKeyDown}
			/>
			{selected && (
				<PinPositionReporter
					pinRef={pinRef}
					identity={identity}
					position={position}
					uiScale={uiScale}
					postMessage={postMessage}
				/>
			)}
		</>
	)
}

interface DraftPinProps {
	position: PinPoint
	author: Author
	uiScale: number
	postMessage: PostMessage
}

function DraftPin(props: DraftPinProps) {
	const { position, author, uiScale, postMessage } = props

	const pinRef = useRef<HTMLButtonElement>(null)

	return (
		<>
			<Pin pinRef={pinRef} position={position} author={author} aria-label="New comment" disabled />
			<PinPositionReporter
				pinRef={pinRef}
				identity={draftPinIdentity}
				position={position}
				uiScale={uiScale}
				postMessage={postMessage}
			/>
		</>
	)
}

interface PinProps {
	pinRef: RefObject<HTMLButtonElement | null>
	position: PinPoint
	author: Author
	dimmed?: boolean
	disabled?: boolean
	onClick?: (event: TargetedMouseEvent<HTMLButtonElement>) => void
	onMouseEnter?: (event: TargetedMouseEvent<HTMLButtonElement>) => void
	onMouseLeave?: (event: TargetedMouseEvent<HTMLButtonElement>) => void
	onFocus?: (event: TargetedFocusEvent<HTMLButtonElement>) => void
	onBlur?: (event: TargetedFocusEvent<HTMLButtonElement>) => void
	onKeyDown?: (event: TargetedKeyboardEvent<HTMLButtonElement>) => void
	"aria-label"?: string
	"aria-pressed"?: boolean
	"data-thread-id"?: string
}

function Pin(props: PinProps) {
	const { pinRef, position, author, dimmed, ...rest } = props

	const { left, top } = position

	return (
		<button
			{...rest}
			ref={pinRef}
			type="button"
			className={`pin ${dimmed ? "pin-dimmed" : ""}`}
			style={{ left: `${left}px`, top: `${top}px` }}
		>
			<Avatar name={author.name || author.id} imageUrl={author.avatarUrl} />
		</button>
	)
}

function getSelectedPinIdentity(state: SetCommentOverlayMessage): PinIdentity | undefined {
	const { draftPin, draftAuthor, selectedThreadId, pins } = state

	if (draftPin && draftAuthor) return draftPinIdentity
	if (selectedThreadId === undefined) return
	if (!pins.some((pin) => pin.threadId === selectedThreadId)) return

	return { type: "thread", threadId: selectedThreadId }
}

function useCommentOverlayState(subscribeToMessages: SubscribeToMessages) {
	const [state, setState] = useState<SetCommentOverlayMessage>({
		type: "prismic:embedded-preview:set-comment-overlay",
		placementEnabled: false,
		pins: [],
	})

	useLayoutEffect(() => {
		return subscribeToMessages(({ data }) => {
			if (isCommentOverlayMessage(data)) setState(data)
		})
	}, [subscribeToMessages])

	return state
}

function usePinLayout(
	pins: ThreadPinData[],
	draftPin: PinPosition | undefined,
	ranges: SliceMarkerRange[],
	layout: EventTarget,
) {
	const [pinLayout, setPinLayout] = useState<PinLayout & { ranges: SliceMarkerRange[] }>()
	const measuredRanges = pinLayout?.ranges

	useLayoutEffect(() => {
		if (!pins.length && !draftPin) {
			setPinLayout(undefined)
			return
		}

		const anchoredRanges = getAnchoredRanges(ranges, draftPin ? [...pins, draftPin] : pins)
		if (
			measuredRanges?.length === anchoredRanges.length &&
			anchoredRanges.every((range, i) => range === measuredRanges[i])
		)
			return

		setPinLayout({ ranges: anchoredRanges, ...measurePinLayout(anchoredRanges) })
	}, [pins, draftPin, ranges, measuredRanges])

	useLayoutEffect(() => {
		if (!measuredRanges) return
		let frame: number | undefined

		const schedule = () => {
			if (frame !== undefined) return
			frame = requestAnimationFrame(() => {
				frame = undefined
				const next = measurePinLayout(measuredRanges)
				setPinLayout((current) =>
					current && sameLayout(current, next) ? current : { ranges: measuredRanges, ...next },
				)
			})
		}

		layout.addEventListener("change", schedule)
		return () => {
			layout.removeEventListener("change", schedule)
			if (frame !== undefined) cancelAnimationFrame(frame)
		}
	}, [measuredRanges, layout])

	return pinLayout
}

function sameLayout(a: PinLayout, b: PinLayout) {
	if (a.width !== b.width || a.height !== b.height || a.slices.size !== b.slices.size) return false
	for (const [id, rect] of a.slices) {
		const other = b.slices.get(id)
		if (!other || !isSameRect(rect, other)) return false
	}
	return true
}

function useDismissOnClick(pin: PinIdentity | undefined, postMessage: PostMessage) {
	useLayoutEffect(() => {
		if (!pin) return

		const deselectPin = () => postMessage({ type: "prismic:embedded-preview:deselect-pin", pin })
		document.addEventListener("click", deselectPin)
		return () => document.removeEventListener("click", deselectPin)
	}, [pin, postMessage])
}

function useScrollToThreadPin(
	pinRef: RefObject<HTMLButtonElement | null>,
	threadId: string,
	subscribeToMessages: SubscribeToMessages,
) {
	useLayoutEffect(() => {
		return subscribeToMessages(({ data }) => {
			if (!isScrollToPinMessage(data) || data.threadId !== threadId) return
			const rect = pinRef.current?.getBoundingClientRect()
			if (!rect || isFullyVisible(rect)) return

			window.scrollTo({
				top: window.scrollY + rect.top - window.innerHeight / 2,
				left: window.scrollX + rect.left - window.innerWidth / 2,
				behavior: "smooth",
			})
		})
	}, [threadId, pinRef, subscribeToMessages])
}

interface PinPositionReporterProps {
	pinRef: RefObject<HTMLButtonElement | null>
	identity: PinIdentity
	position: PinPoint
	uiScale: number
	postMessage: PostMessage
}

function PinPositionReporter(props: PinPositionReporterProps) {
	const { pinRef, identity, position, uiScale, postMessage } = props

	useLayoutEffect(() => {
		// Wait for the pin layout to settle. Reporting stale bounds can close a visible draft.
		function reportPosition() {
			if (!pinRef.current) return

			postMessage({
				type: "prismic:embedded-preview:report-selected-pin-position",
				pin: identity,
				rect: getPinRect(pinRef.current),
				visible: isVisible(pinRef.current),
			})
		}

		let frame = requestAnimationFrame(reportPosition)
		function scheduleReport() {
			cancelAnimationFrame(frame)
			frame = requestAnimationFrame(reportPosition)
		}

		window.addEventListener("scroll", scheduleReport, true)
		window.addEventListener("resize", scheduleReport)
		return () => {
			cancelAnimationFrame(frame)
			window.removeEventListener("scroll", scheduleReport, true)
			window.removeEventListener("resize", scheduleReport)
		}
	}, [identity, pinRef, postMessage, position.left, position.top, uiScale])

	return null
}
