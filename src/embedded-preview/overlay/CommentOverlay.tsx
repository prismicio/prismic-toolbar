import type {
	RefObject,
	TargetedEvent,
	TargetedFocusEvent,
	TargetedKeyboardEvent,
	TargetedMouseEvent,
} from "preact"
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks"

import {
	draftPinIdentity,
	isCommentOverlayMessage,
	isScrollToPinMessage,
	parseSliceAnchor,
} from "../message-protocol"
import type {
	Author,
	PinIdentity,
	PostMessage,
	SubscribeToMessages,
	ThreadPinData,
} from "../message-protocol"
import { Avatar } from "./Avatar"
import {
	clamp,
	getPinDocumentPosition,
	getPinPoint,
	getPinRect,
	getPinRectFromPoint,
	getSliceAnchorAt,
	isFullyVisible,
	isVisible,
	measureAnchorSlice,
	measureDocument,
} from "./comment-overlay-geometry"
import type { DocumentSize, PinPlacement, Point } from "./comment-overlay-geometry"
import type { SliceMarkerRange, SliceRect } from "./slice-overlay-geometry"
import { useStableCallback } from "./useStableCallback"

interface CommentOverlayProps {
	ranges: SliceMarkerRange[]
	layout: EventTarget
	uiScale: number
	subscribeToMessages: SubscribeToMessages
	postMessage: PostMessage
}

export function CommentOverlay(props: CommentOverlayProps) {
	const { ranges, layout, uiScale, subscribeToMessages, postMessage } = props
	const state = useCommentOverlayState(subscribeToMessages)
	const { placementEnabled, pins, draftAuthor, selectedThreadId, draftPin, documentSliceIds } =
		state

	const documentSize = useDocumentSize()
	const sliceRects = useAnchorSliceRects(
		draftPin ? [...pins, draftPin] : pins,
		documentSliceIds,
		ranges,
		layout,
	)
	const getPoint = (placement: PinPlacement) =>
		getPinPoint(
			placement,
			placement.anchor && sliceRects.get(placement.anchor.sliceId),
			documentSize,
		)

	const selectedPin = getSelectedPinIdentity(state)

	useDismissOnClick(placementEnabled ? undefined : selectedPin, postMessage)

	return (
		<>
			{placementEnabled && (
				<PlacementLayer
					draftAuthor={draftAuthor}
					draftPin={draftPin}
					documentSliceIds={documentSliceIds}
					uiScale={uiScale}
					postMessage={postMessage}
				/>
			)}
			{pins.map((pin) => (
				<ThreadPin
					key={pin.threadId}
					pin={pin}
					selected={!draftPin && pin.threadId === selectedThreadId}
					subscribeToMessages={subscribeToMessages}
					point={getPoint(pin)}
					documentSize={documentSize}
					uiScale={uiScale}
					postMessage={postMessage}
				/>
			))}
			{draftPin && draftAuthor && (
				<DraftPin
					point={getPoint(draftPin)}
					author={draftAuthor}
					documentSize={documentSize}
					uiScale={uiScale}
					postMessage={postMessage}
				/>
			)}
		</>
	)
}

interface PlacementLayerProps {
	draftAuthor: Author | undefined
	draftPin: PinPlacement | undefined
	documentSliceIds: string[] | undefined
	uiScale: number
	postMessage: PostMessage
}

function PlacementLayer(props: PlacementLayerProps) {
	const { draftAuthor, draftPin, documentSliceIds, uiScale, postMessage } = props

	const [cursorPosition, setCursorPosition] = useState<{ left: number; top: number }>()

	function placeComment(event: TargetedMouseEvent<HTMLButtonElement>) {
		event.stopPropagation()

		if (draftPin) {
			postMessage({ type: "prismic:embedded-preview:deselect-pin", pin: draftPinIdentity })
			return
		}

		const documentSize = measureDocument()
		const { width, height } = documentSize
		if (width === 0 || height === 0) return

		// The placement layer covers the page: find what was clicked beneath it.
		const overlay = (event.currentTarget.getRootNode() as ShadowRoot).host
		const target = document
			.elementsFromPoint(event.clientX, event.clientY)
			.find((element) => element !== overlay)
		const point = { x: event.pageX, y: event.pageY }
		postMessage({
			type: "prismic:embedded-preview:place-comment",
			xRatio: clamp(point.x / width),
			yRatio: clamp(point.y / height),
			...point,
			width,
			height,
			...getSliceAnchorAt(target, point, documentSliceIds),
			rect: getPinRectFromPoint(point, uiScale, documentSize),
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
	pin: PlacedThreadPin
	selected: boolean
	subscribeToMessages: SubscribeToMessages
	point: Point
	documentSize: DocumentSize
	uiScale: number
	postMessage: PostMessage
}

function ThreadPin(props: ThreadPinProps) {
	const { pin, selected, point, documentSize, uiScale, postMessage, subscribeToMessages } = props

	const pinRef = useRef<HTMLButtonElement>(null)
	const identity = useMemo(
		() => ({ type: "thread", threadId: pin.threadId }) as const,
		[pin.threadId],
	)

	useScrollToThreadPin(pinRef, pin.threadId, point, subscribeToMessages)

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
				point={point}
				author={pin.author}
				documentSize={documentSize}
				uiScale={uiScale}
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
					point={point}
					documentSize={documentSize}
					uiScale={uiScale}
					postMessage={postMessage}
				/>
			)}
		</>
	)
}

interface DraftPinProps {
	point: Point
	author: Author
	documentSize: DocumentSize
	uiScale: number
	postMessage: PostMessage
}

function DraftPin(props: DraftPinProps) {
	const { point, author, documentSize, uiScale, postMessage } = props

	const pinRef = useRef<HTMLButtonElement>(null)

	return (
		<>
			<Pin
				pinRef={pinRef}
				point={point}
				author={author}
				documentSize={documentSize}
				uiScale={uiScale}
				aria-label="New comment"
				disabled
			/>
			<PinPositionReporter
				pinRef={pinRef}
				identity={draftPinIdentity}
				point={point}
				documentSize={documentSize}
				uiScale={uiScale}
				postMessage={postMessage}
			/>
		</>
	)
}

interface PinProps {
	pinRef: RefObject<HTMLButtonElement | null>
	point: Point
	author: Author
	documentSize: DocumentSize
	uiScale: number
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
	const { pinRef, point, author, documentSize, uiScale, dimmed, ...rest } = props

	const { left, top } = getPinDocumentPosition(point, uiScale, documentSize)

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

type PlacedThreadPin = ThreadPinData & PinPlacement

type CommentOverlayState = {
	placementEnabled: boolean
	pins: PlacedThreadPin[]
	draftAuthor?: Author
	selectedThreadId?: string
	draftPin?: PinPlacement
	documentSliceIds?: string[]
}

function getSelectedPinIdentity(state: CommentOverlayState): PinIdentity | undefined {
	const { draftPin, draftAuthor, selectedThreadId, pins } = state

	if (draftPin && draftAuthor) return draftPinIdentity
	if (selectedThreadId === undefined) return
	if (!pins.some((pin) => pin.threadId === selectedThreadId)) return

	return { type: "thread", threadId: selectedThreadId }
}

function useCommentOverlayState(subscribeToMessages: SubscribeToMessages) {
	const [state, setState] = useState<CommentOverlayState>({
		placementEnabled: false,
		pins: [],
	})

	useLayoutEffect(() => {
		return subscribeToMessages(({ data }) => {
			if (!isCommentOverlayMessage(data)) return

			const { draftPin } = data
			setState({
				...data,
				pins: data.pins.map((pin) => ({ ...pin, anchor: parseSliceAnchor(pin) })),
				draftPin: draftPin && { ...draftPin, anchor: parseSliceAnchor(draftPin) },
			})
		})
	}, [subscribeToMessages])

	return state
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
	point: Point,
	subscribeToMessages: SubscribeToMessages,
) {
	const scrollToPin = useStableCallback(() => {
		if (!pinRef.current) return
		if (isFullyVisible(pinRef.current)) return

		window.scrollTo({
			top: Math.max(0, point.y - window.innerHeight / 2),
			left: Math.max(0, point.x - window.innerWidth / 2),
			behavior: "smooth",
		})
	})

	useLayoutEffect(() => {
		return subscribeToMessages(({ data }) => {
			if (isScrollToPinMessage(data) && data.threadId === threadId) scrollToPin()
		})
	}, [threadId, scrollToPin, subscribeToMessages])
}

interface PinPositionReporterProps {
	pinRef: RefObject<HTMLButtonElement | null>
	identity: PinIdentity
	point: Point
	documentSize: DocumentSize
	uiScale: number
	postMessage: PostMessage
}

function PinPositionReporter(props: PinPositionReporterProps) {
	const { pinRef, identity, point, documentSize, uiScale, postMessage } = props

	const reportPosition = useCallback(() => {
		if (!pinRef.current) return

		postMessage({
			type: "prismic:embedded-preview:report-selected-pin-position",
			pin: identity,
			rect: getPinRect(pinRef.current),
			visible: isVisible(pinRef.current),
		})
	}, [identity, pinRef, postMessage])

	useLayoutEffect(reportPosition, [
		reportPosition,
		point.x,
		point.y,
		documentSize.width,
		documentSize.height,
		uiScale,
	])

	useLayoutEffect(() => {
		window.addEventListener("scroll", reportPosition, true)
		window.addEventListener("resize", reportPosition)
		return () => {
			window.removeEventListener("scroll", reportPosition, true)
			window.removeEventListener("resize", reportPosition)
		}
	}, [reportPosition])

	return null
}

function useDocumentSize() {
	const [documentSize, setDocumentSize] = useState<DocumentSize>({ width: 0, height: 0 })

	useLayoutEffect(() => {
		function updateDocumentSize() {
			const nextDocumentSize = measureDocument()
			setDocumentSize((currentDocumentSize) => {
				if (
					currentDocumentSize.width === nextDocumentSize.width &&
					currentDocumentSize.height === nextDocumentSize.height
				) {
					return currentDocumentSize
				}
				return nextDocumentSize
			})
		}

		updateDocumentSize()

		const resizeObserver = new ResizeObserver(updateDocumentSize)
		resizeObserver.observe(document.documentElement)
		resizeObserver.observe(document.body)

		window.addEventListener("resize", updateDocumentSize)

		return () => {
			resizeObserver.disconnect()
			window.removeEventListener("resize", updateDocumentSize)
		}
	}, [])

	return documentSize
}

/** Measures the slices that anchor `pins`, again whenever `layout` fires. */
function useAnchorSliceRects(
	pins: PinPlacement[],
	documentSliceIds: string[] | undefined,
	ranges: SliceMarkerRange[],
	layout: EventTarget,
) {
	const [rects, setRects] = useState<ReadonlyMap<string, SliceRect>>(new Map())
	const sliceIds = [...new Set(pins.flatMap((pin) => (pin.anchor ? [pin.anchor.sliceId] : [])))]
		.filter((sliceId) => documentSliceIds?.includes(sliceId))
		.sort()
	const sliceIdsKey = JSON.stringify(sliceIds)

	useLayoutEffect(() => {
		const ids: string[] = JSON.parse(sliceIdsKey)

		function updateRects() {
			const next = new Map<string, SliceRect>()
			for (const sliceId of ids) {
				const rect = measureAnchorSlice(sliceId, ids, ranges)
				if (rect) next.set(sliceId, rect)
			}
			setRects((current) => (isSameRects(current, next) ? current : next))
		}

		updateRects()
		if (ids.length === 0) return
		layout.addEventListener("change", updateRects)
		return () => layout.removeEventListener("change", updateRects)
	}, [sliceIdsKey, ranges, layout])

	return rects
}

function isSameRects(a: ReadonlyMap<string, SliceRect>, b: ReadonlyMap<string, SliceRect>) {
	if (a.size !== b.size) return false
	for (const [sliceId, rect] of a) {
		const other = b.get(sliceId)
		if (
			!other ||
			rect.top !== other.top ||
			rect.left !== other.left ||
			rect.width !== other.width ||
			rect.height !== other.height
		)
			return false
	}
	return true
}
