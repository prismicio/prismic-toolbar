import type { RefObject, TargetedEvent, TargetedKeyboardEvent, TargetedMouseEvent } from "preact"
import { useLayoutEffect, useMemo, useRef, useState } from "preact/hooks"

import {
	draftPinIdentity,
	hasSliceAnchor,
	isCommentOverlayMessage,
	isScrollToPinMessage,
} from "../message-protocol"
import type {
	Author,
	PinPosition,
	PostMessage,
	SubscribeToMessages,
	ThreadPinData,
} from "../message-protocol"
import { Avatar } from "./Avatar"
import {
	getPlacement,
	getPinDocumentPosition,
	getPinRect,
	getPinRectFromPosition,
	isFullyVisible,
	isVisible,
	measurePinLayout,
} from "./comment-overlay-geometry"
import type { PinPoint, PinLayout } from "./comment-overlay-geometry"
import type { SliceMarkers } from "./slice-overlay-geometry"
import { isSameRect } from "./useSlices"

interface CommentOverlayProps {
	markersRef: RefObject<SliceMarkers>
	layout: EventTarget
	uiScale: number
	subscribeToMessages: SubscribeToMessages
	postMessage: PostMessage
}

export function CommentOverlay(props: CommentOverlayProps) {
	const { uiScale, subscribeToMessages, postMessage, markersRef, layout } = props
	const overlay = useCommentOverlayState(subscribeToMessages, markersRef, layout)
	if (!overlay) return null
	const { state, pinLayout } = overlay
	const { placementEnabled, pins, draftAuthor, selectedThreadId, draftPin } = state
	const pinProps = { placementEnabled, subscribeToMessages, uiScale, postMessage }

	return (
		<>
			{placementEnabled && (
				<PlacementLayer
					markersRef={markersRef}
					draftAuthor={draftAuthor}
					draftPin={draftPin}
					uiScale={uiScale}
					postMessage={postMessage}
				/>
			)}
			{pins.map((pin) => (
				<Pin
					{...pinProps}
					key={pin.threadId}
					thread={pin}
					author={pin.author}
					position={getPinDocumentPosition(pin, uiScale, pinLayout)}
					selected={!draftPin && pin.threadId === selectedThreadId}
				/>
			))}
			{draftPin && draftAuthor && (
				<Pin
					{...pinProps}
					selected
					position={getPinDocumentPosition(draftPin, uiScale, pinLayout)}
					author={draftAuthor}
				/>
			)}
		</>
	)
}

interface PlacementLayerProps {
	markersRef: RefObject<SliceMarkers>
	draftAuthor: Author | undefined
	draftPin: PinPosition | undefined
	uiScale: number
	postMessage: PostMessage
}

function PlacementLayer(props: PlacementLayerProps) {
	const { draftAuthor, draftPin, uiScale, postMessage, markersRef } = props

	const [cursorPosition, setCursorPosition] = useState<{ left: number; top: number }>()

	function placeComment(event: TargetedMouseEvent<HTMLButtonElement>) {
		event.stopPropagation()

		if (draftPin) {
			postMessage({ type: "prismic:embedded-preview:deselect-pin", pin: draftPinIdentity })
			return
		}

		const position = getPlacement(event, markersRef.current)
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

interface PinProps {
	placementEnabled: boolean
	thread?: ThreadPinData
	author: Author
	position: PinPoint
	selected: boolean
	subscribeToMessages: SubscribeToMessages
	uiScale: number
	postMessage: PostMessage
}

function Pin(props: PinProps) {
	const {
		thread,
		author,
		selected,
		placementEnabled,
		position,
		uiScale,
		postMessage,
		subscribeToMessages,
	} = props
	const pinRef = useRef<HTMLButtonElement>(null)
	const threadId = thread?.threadId
	const identity = useMemo(
		() => (threadId ? ({ type: "thread", threadId } as const) : draftPinIdentity),
		[threadId],
	)

	useScrollToThreadPin(pinRef, threadId, subscribeToMessages)

	function handleClick(event: TargetedMouseEvent<HTMLButtonElement>) {
		event.stopPropagation()
		if (identity.type === "draft") return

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
		if (selected || identity.type === "draft") return
		postMessage({
			type: "prismic:embedded-preview:show-pin-preview",
			pin: identity,
			rect: getPinRect(event.currentTarget),
		})
	}

	function onLeave(event: TargetedEvent<HTMLButtonElement>) {
		if (identity.type === "thread" && !event.currentTarget.matches(":hover, :focus"))
			postMessage({ type: "prismic:embedded-preview:hide-pin-preview", pin: identity })
	}

	function onKeyDown(event: TargetedKeyboardEvent<HTMLButtonElement>) {
		if (identity.type === "thread" && event.key === "Escape")
			postMessage({ type: "prismic:embedded-preview:hide-pin-preview", pin: identity })
	}

	useLayoutEffect(() => {
		if (!selected) return

		function reportPosition() {
			if (!pinRef.current) return
			postMessage({
				type: "prismic:embedded-preview:report-selected-pin-position",
				pin: identity,
				rect: getPinRect(pinRef.current),
				visible: isVisible(pinRef.current),
			})
		}

		// Let the layout update move the pin first. Reporting stale bounds can close a visible draft.
		let frame = 0
		function scheduleReport() {
			cancelAnimationFrame(frame)
			frame = requestAnimationFrame(reportPosition)
		}
		function dismiss() {
			postMessage({ type: "prismic:embedded-preview:deselect-pin", pin: identity })
		}
		reportPosition()
		if (!placementEnabled) document.addEventListener("click", dismiss)
		window.addEventListener("scroll", scheduleReport, true)
		window.addEventListener("resize", scheduleReport)
		return () => {
			cancelAnimationFrame(frame)
			document.removeEventListener("click", dismiss)
			window.removeEventListener("scroll", scheduleReport, true)
			window.removeEventListener("resize", scheduleReport)
		}
	}, [selected, placementEnabled, identity, postMessage, position.left, position.top, uiScale])

	return (
		<button
			type="button"
			ref={pinRef}
			className={thread?.resolved && !selected ? "pin pin-dimmed" : "pin"}
			style={{ left: `${position.left}px`, top: `${position.top}px` }}
			data-thread-id={threadId}
			disabled={!thread}
			aria-label={thread ? `Open comment by ${author.name || author.id}` : "New comment"}
			aria-pressed={thread && selected}
			onClick={handleClick}
			onMouseEnter={onEnter}
			onMouseLeave={onLeave}
			onFocus={onEnter}
			onBlur={onLeave}
			onKeyDown={onKeyDown}
		>
			<Avatar name={author.name || author.id} imageUrl={author.avatarUrl} />
		</button>
	)
}

type CommentOverlayState = {
	placementEnabled: boolean
	pins: ThreadPinData[]
	draftAuthor?: Author
	selectedThreadId?: string
	draftPin?: PinPosition
}

function useCommentOverlayState(
	subscribeToMessages: SubscribeToMessages,
	markersRef: RefObject<SliceMarkers>,
	layout: EventTarget,
) {
	const [overlay, setOverlay] = useState<{ state: CommentOverlayState; pinLayout: PinLayout }>()

	useLayoutEffect(() => {
		let state: CommentOverlayState
		const sliceIds = new Set<string>()
		let frame: number | undefined
		function update() {
			frame = undefined
			const pinLayout = measurePinLayout(sliceIds, markersRef.current)
			setOverlay((current) =>
				current?.state === state && sameLayout(current.pinLayout, pinLayout)
					? current
					: { state, pinLayout },
			)
		}
		function schedule() {
			if (frame === undefined && state && (state.pins.length || state.draftPin))
				frame = requestAnimationFrame(update)
		}
		const unsubscribe = subscribeToMessages(({ data }) => {
			if (!isCommentOverlayMessage(data)) return
			state = data
			sliceIds.clear()
			for (const pin of [...state.pins, state.draftPin]) {
				if (pin && hasSliceAnchor(pin)) sliceIds.add(pin.sliceId)
			}
			if (frame !== undefined) cancelAnimationFrame(frame)
			update()
		})
		layout.addEventListener("change", schedule)
		return () => {
			unsubscribe()
			layout.removeEventListener("change", schedule)
			if (frame !== undefined) cancelAnimationFrame(frame)
		}
	}, [subscribeToMessages, markersRef, layout])

	return overlay
}

function sameLayout(a: PinLayout, b: PinLayout) {
	if (a.width !== b.width || a.height !== b.height || a.slices.size !== b.slices.size) return false
	for (const [id, rect] of a.slices) {
		const other = b.slices.get(id)
		if (rect !== other && (!rect || !other || !isSameRect(rect, other))) return false
	}
	return true
}

function useScrollToThreadPin(
	pinRef: RefObject<HTMLButtonElement | null>,
	threadId: string | undefined,
	subscribeToMessages: SubscribeToMessages,
) {
	useLayoutEffect(() => {
		if (!threadId) return
		return subscribeToMessages(({ data }) => {
			if (!isScrollToPinMessage(data) || data.threadId !== threadId) return
			if (!pinRef.current) return
			if (isFullyVisible(pinRef.current)) return

			const { top, left } = pinRef.current.getBoundingClientRect()
			window.scrollTo({
				top: window.scrollY + top - window.innerHeight / 2,
				left: window.scrollX + left - window.innerWidth / 2,
				behavior: "smooth",
			})
		})
	}, [threadId, pinRef, subscribeToMessages])
}
