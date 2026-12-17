import { useLayoutEffect, useState } from "preact/hooks"

import { isOverlayScaleMessage } from "../message-protocol"
import type { PostMessage, SubscribeToMessages } from "../message-protocol"
import { CommentOverlay } from "./CommentOverlay"
import { SliceOverlay } from "./SliceOverlay"
import { useShortcuts } from "./useShortcuts"
import { useSlices } from "./useSlices"

interface OverlayProps {
	postMessage: PostMessage
	subscribeToMessages: SubscribeToMessages
}

export function Overlay(props: OverlayProps) {
	const { postMessage, subscribeToMessages } = props

	const { slices, markersRef, layout } = useSlices(subscribeToMessages)
	const uiScale = useUIScale(subscribeToMessages)
	useShortcuts(postMessage)

	return (
		<div style={{ "--prismic-overlay-ui-scale": uiScale }}>
			<SliceOverlay
				slices={slices}
				layout={layout}
				postMessage={postMessage}
				subscribeToMessages={subscribeToMessages}
				uiScale={uiScale}
			/>
			<CommentOverlay
				markersRef={markersRef}
				layout={layout}
				uiScale={uiScale}
				subscribeToMessages={subscribeToMessages}
				postMessage={postMessage}
			/>
		</div>
	)
}

function useUIScale(subscribeToMessages: SubscribeToMessages) {
	const [uiScale, setUIScale] = useState(1)

	useLayoutEffect(() => {
		return subscribeToMessages(({ data }) => {
			if (isOverlayScaleMessage(data)) setUIScale(data.uiScale)
		})
	}, [subscribeToMessages])

	return uiScale
}
