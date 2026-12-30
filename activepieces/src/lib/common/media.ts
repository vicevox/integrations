import { get, pause, post } from './client';
import type { Account } from './props';

const DEADLINE_MS = 120_000;

type Import = { id: string; status: string; media_asset_id: string | null; failure_code: string | null };
type Asset = { status: string; failure_code: string | null };

/** Lets ViceVox download the files, and gives their IDs in the media library of the account. */
export async function importMedia(key: string, accountId: string, urls: unknown): Promise<string[]> {
  const sources = (Array.isArray(urls) ? urls : []).map((url) => String(url).trim()).filter(Boolean);
  if (sources.length === 0) return [];
  const { workspace_id: workspaceId } = await get<Account>(key, `/v1/accounts/${accountId}`);
  const deadline = Date.now() + DEADLINE_MS;
  return await Promise.all(sources.map((url) => importOne(key, `/v1/workspaces/${workspaceId}`, url, deadline)));
}

async function importOne(key: string, workspace: string, url: string, deadline: number): Promise<string> {
  let job = await post<Import>(key, `${workspace}/media-imports`, { source_url: url });
  while (job.status !== 'succeeded') {
    if (['failed', 'canceled'].includes(job.status) || Date.now() > deadline) {
      throw new Error(`ViceVox could not import ${url}: ${job.failure_code ?? job.status}`);
    }
    await pause();
    job = await get<Import>(key, `${workspace}/media-imports/${job.id}`);
  }
  const id = String(job.media_asset_id);
  for (;;) {
    const asset = await get<Asset>(key, `${workspace}/media/${id}`);
    if (asset.status === 'ready') return id;
    if (asset.status === 'failed' || Date.now() > deadline) {
      throw new Error(`ViceVox could not use ${url}: ${asset.failure_code ?? asset.status}`);
    }
    await pause();
  }
}
