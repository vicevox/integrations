/** Sends files of this computer to the workspace, for the media of a post. */
import { createHash } from "node:crypto";
import { createReadStream, openAsBlob } from "node:fs";
import { stat } from "node:fs/promises";
import { basename, extname } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { isId } from "./accounts.js";
import { type Api, unreachable } from "./api.js";
import { secondsLeft } from "./actions.js";
import { CliError, EXIT, usageError } from "./errors.js";

const TYPES: Readonly<Record<string, string>> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".pdf": "application/pdf",
};

interface Asset {
  readonly id: string;
  readonly status: string;
  readonly failure_code: string | null;
}

type Upload =
  | {
      readonly outcome: "upload_required";
      readonly asset: Asset;
      readonly upload_url: string;
      readonly required_headers: Readonly<Record<string, string>>;
      readonly finalize_url: string;
    }
  | {
      readonly outcome: "already_present";
      readonly asset: Asset;
      readonly duplicate?: { readonly restore_url?: string | null } | null;
    };

/** The media id of `item`, which is an id already or a file to upload. */
export async function mediaId(
  api: Api,
  workspace: string,
  item: string,
  end: number,
): Promise<string> {
  if (isId(item)) return item;
  const mime_type = TYPES[extname(item).toLowerCase()];
  if (mime_type === undefined) {
    throw usageError(`${item} is no media file: use ${Object.keys(TYPES).join(", ")} or a media id`);
  }
  const file = await stat(item).catch(() => null);
  if (!file?.isFile()) throw usageError(`There is no file ${item}`);

  const hash = createHash("sha256");
  for await (const chunk of createReadStream(item)) hash.update(chunk as Buffer);
  const assets = `/v1/workspaces/${workspace}/media`;
  const upload = await api.send<Upload>("POST", assets, {
    body: {
      filename: basename(item),
      mime_type,
      bytes: file.size,
      checksum_sha256: hash.digest("hex"),
    },
  });
  let { asset } = upload;
  if (upload.outcome === "already_present") {
    const restore = upload.duplicate?.restore_url;
    if (restore) asset = await api.send<Asset>("POST", restore);
  } else {
    await put(upload.upload_url, upload.required_headers, await openAsBlob(item), item);
    asset = await api.send<Asset>("POST", upload.finalize_url);
  }
  while (asset.status !== "ready") {
    if (asset.status === "failed") {
      throw new CliError(`ViceVox cannot use ${item}: ${asset.failure_code ?? "the check failed"}`);
    }
    if (secondsLeft(end) === 0) {
      throw new CliError(`ViceVox still checks ${item}`, {
        exit: EXIT.timeout,
        next: `Run the command again with --media ${asset.id}`,
      });
    }
    await sleep(1_000);
    asset = await api.send<Asset>("GET", `${assets}/${asset.id}`);
  }
  return asset.id;
}

async function put(
  address: string,
  headers: Readonly<Record<string, string>>,
  body: Blob,
  name: string,
): Promise<void> {
  const url = new URL(address);
  let status: number;
  try {
    const response = await fetch(url, { method: "PUT", headers, body });
    await response.arrayBuffer();
    status = response.status;
  } catch (error) {
    throw unreachable(url, error);
  }
  if (status >= 300) throw new CliError(`The storage refused ${name}: HTTP ${status}`);
}
