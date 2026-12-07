export function commentsURL(args: {
	repositoryOrigin: string
	session: string
	documentId: string
}): string {
	const url = new URL(
		`/builder/preview/${encodeURIComponent(args.documentId)}`,
		args.repositoryOrigin,
	)
	url.searchParams.set("session", args.session)
	return url.href
}
