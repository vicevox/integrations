import { createHash, randomUUID } from 'crypto';
import { NodeOperationError, sleep, type IDataObject, type IExecuteFunctions } from 'n8n-workflow';

import { request } from './api';

const READY_TIMEOUT_MS = 120_000;
const POLL_PAUSE_MS = 1000;

/** Puts one binary field of an item in the media library, and answers with its ID. */
export async function uploadBinary(
	this: IExecuteFunctions,
	item: number,
	workspaceId: string,
	field: string,
	altText?: string,
): Promise<string> {
	const binary = this.helpers.assertBinaryData(item, field);
	const bytes = await this.helpers.getBinaryDataBuffer(item, field);
	const library = `/v1/workspaces/${encodeURIComponent(workspaceId)}/media`;
	const intent = await request.call(this, 'POST', library, {
		body: {
			filename: binary.fileName ?? `${field}.${binary.fileExtension ?? 'bin'}`,
			mime_type: binary.mimeType,
			bytes: bytes.length,
			checksum_sha256: createHash('sha256').update(bytes).digest('hex'),
			...(altText ? { alt_text: altText } : {}),
		},
	});
	const { id } = intent.asset as { id: string };
	if (intent.outcome === 'already_present') {
		const { restore_url: restore } = (intent.duplicate ?? {}) as { restore_url?: string };
		if (restore) await request.call(this, 'POST', restore);
	} else {
		// The storage takes no API key, so this request has no credential.
		await this.helpers.httpRequest({
			method: 'PUT',
			url: intent.upload_url as string,
			headers: intent.required_headers as IDataObject,
			body: bytes,
		});
		await request.call(this, 'POST', intent.finalize_url as string);
	}
	await untilReady.call(this, item, `${library}/${id}`);
	return id;
}

/** Lets ViceVox download a file from a public https URL, and answers with its ID. */
export async function importUrl(
	this: IExecuteFunctions,
	item: number,
	workspaceId: string,
	url: string,
	altText?: string,
): Promise<string> {
	const workspace = `/v1/workspaces/${encodeURIComponent(workspaceId)}`;
	const body = { source_url: url, ...(altText ? { alt_text: altText } : {}) };
	const headers = { 'Idempotency-Key': randomUUID() };
	let job = await request.call(this, 'POST', `${workspace}/media-imports`, { body, headers });
	const deadline = Date.now() + READY_TIMEOUT_MS;
	while (job.status !== 'succeeded') {
		if (job.status === 'failed' || job.status === 'canceled' || Date.now() > deadline) {
			const reason = job.failure_code ?? job.status;
			throw new NodeOperationError(this.getNode(), `ViceVox could not import ${url}: ${reason}`, {
				itemIndex: item,
			});
		}
		await sleep(POLL_PAUSE_MS);
		job = await request.call(this, 'GET', `${workspace}/media-imports/${job.id}`);
	}
	const id = job.media_asset_id as string;
	await untilReady.call(this, item, `${workspace}/media/${id}`);
	return id;
}

async function untilReady(this: IExecuteFunctions, item: number, path: string): Promise<void> {
	const deadline = Date.now() + READY_TIMEOUT_MS;
	for (;;) {
		const asset = await request.call(this, 'GET', path);
		if (asset.status === 'ready') return;
		if (asset.status === 'failed' || Date.now() > deadline) {
			const reason = asset.failure_code ?? 'the file was not ready in time';
			throw new NodeOperationError(this.getNode(), `ViceVox could not use the file: ${reason}`, {
				itemIndex: item,
			});
		}
		await sleep(POLL_PAUSE_MS);
	}
}
