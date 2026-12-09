// ============================================================================
// history.ts — Lưu lịch sử chấm lên Vercel Blob để đổi máy / đổi trình duyệt
// vẫn thấy phiếu cũ. Mỗi phiếu là một blob JSON tại history/<id>.json.
// Client vẫn giữ localStorage làm bản đệm ngoại tuyến; API này là bản chính
// trên mây. Không dùng thêm thư viện: gọi thẳng Blob HTTP API bằng fetch với
// BLOB_READ_WRITE_TOKEN (Vercel tự cấp khi nối Blob store vào project).
// ============================================================================

export interface ServerlessRequest {
  method?: string;
  url?: string;
  headers?: Record<string, string | string[] | undefined>;
  body?: unknown;
  [Symbol.asyncIterator]?: () => AsyncIterator<Uint8Array | string>;
}

export interface ServerlessResponse {
  statusCode: number;
  setHeader: (name: string, value: string) => void;
  write?: (chunk: string) => boolean;
  end: (chunk?: string) => void;
  status?: (code: number) => ServerlessResponse;
  json?: (payload: unknown) => void;
}

const BLOB_API_URL = "https://blob.vercel-storage.com";
const HISTORY_PREFIX = "history/";

function sendJson(
  res: ServerlessResponse,
  statusCode: number,
  payload: unknown,
): void {
  if (typeof res.status === "function") {
    const statusRes = res.status(statusCode);
    if (typeof statusRes?.json === "function") {
      statusRes.json(payload);
      return;
    }
  }
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}

function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}

function blobToken(): string {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) {
    throw new Error(
      "Máy chủ chưa được cấp BLOB_READ_WRITE_TOKEN (Blob store chưa nối vào project).",
    );
  }
  return token;
}

interface BlobListItem {
  url: string;
  downloadUrl?: string;
  pathname: string;
  size: number;
  uploadedAt: string;
}

async function blobList(prefix: string): Promise<BlobListItem[]> {
  const token = blobToken();
  const items: BlobListItem[] = [];
  let cursor: string | undefined;
  // Tối đa 10 trang x 1000 blob: thừa sức cho lịch sử chấm của một giáo viên.
  for (let page = 0; page < 10; page++) {
    const params = new URLSearchParams({
      prefix,
      limit: "1000",
      mode: "expanded",
    });
    if (cursor) params.set("cursor", cursor);
    const resp = await fetch(`${BLOB_API_URL}/?${params.toString()}`, {
      headers: {
        authorization: `Bearer ${token}`,
        "x-api-version": "7",
      },
    });
    if (!resp.ok) {
      throw new Error(
        `Blob list lỗi ${resp.status}: ${(await resp.text()).slice(0, 200)}`,
      );
    }
    const data = (await resp.json()) as {
      blobs: BlobListItem[];
      cursor?: string;
      hasMore: boolean;
    };
    items.push(...(data.blobs ?? []));
    if (!data.hasMore || !data.cursor) break;
    cursor = data.cursor;
  }
  return items;
}

async function blobPutJson(pathname: string, payload: unknown): Promise<void> {
  const token = blobToken();
  const resp = await fetch(`${BLOB_API_URL}/${pathname}`, {
    method: "PUT",
    headers: {
      authorization: `Bearer ${token}`,
      "x-api-version": "7",
      "x-add-random-suffix": "0",
      "x-allow-overwrite": "1",
      "x-content-type": "application/json",
      "x-cache-control-max-age": "60",
    },
    body: JSON.stringify(payload),
  });
  if (!resp.ok) {
    throw new Error(
      `Blob put lỗi ${resp.status}: ${(await resp.text()).slice(0, 200)}`,
    );
  }
}

async function blobDelete(urls: string[]): Promise<void> {
  if (urls.length === 0) return;
  const token = blobToken();
  const resp = await fetch(`${BLOB_API_URL}/delete`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "x-api-version": "7",
      "content-type": "application/json",
    },
    body: JSON.stringify({ urls }),
  });
  if (!resp.ok) {
    throw new Error(
      `Blob delete lỗi ${resp.status}: ${(await resp.text()).slice(0, 200)}`,
    );
  }
}

function isValidEntryId(id: unknown): id is string {
  return (
    typeof id === "string" &&
    id.length > 0 &&
    id.length <= 120 &&
    !id.includes("/") &&
    !id.includes("..")
  );
}

async function parseJsonBody(req: ServerlessRequest): Promise<unknown> {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === "string") return JSON.parse(req.body);
    if (typeof req.body === "object") return req.body;
  }
  const iterator = req[Symbol.asyncIterator];
  if (!iterator) throw new Error("Dữ liệu gửi lên không hợp lệ.");
  const chunks: Uint8Array[] = [];
  const encoder = new TextEncoder();
  for await (const chunk of req as AsyncIterable<Uint8Array | string>) {
    chunks.push(typeof chunk === "string" ? encoder.encode(chunk) : chunk);
  }
  const totalLength = chunks.reduce((sum, c) => sum + c.byteLength, 0);
  const merged = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const raw = new TextDecoder().decode(merged).trim();
  if (!raw) throw new Error("Chưa có dữ liệu được gửi lên.");
  return JSON.parse(raw);
}

async function handleGet(res: ServerlessResponse): Promise<void> {
  const items = await blobList(HISTORY_PREFIX);
  const entries: unknown[] = [];
  // Tải nội dung từng phiếu; phiếu nào hỏng JSON thì bỏ qua, không chặn cả danh sách.
  await Promise.all(
    items.map(async (item) => {
      try {
        const resp = await fetch(item.downloadUrl ?? item.url);
        if (!resp.ok) return;
        const data: unknown = await resp.json();
        if (
          data &&
          typeof data === "object" &&
          typeof (data as { id?: unknown }).id === "string" &&
          typeof (data as { createdAt?: unknown }).createdAt === "string"
        ) {
          entries.push(data);
        }
      } catch {
        // Bỏ qua blob lỗi.
      }
    }),
  );
  entries.sort((a, b) =>
    String((b as { createdAt: string }).createdAt).localeCompare(
      String((a as { createdAt: string }).createdAt),
    ),
  );
  sendJson(res, 200, { entries });
}

async function handlePost(
  req: ServerlessRequest,
  res: ServerlessResponse,
): Promise<void> {
  const entry = (await parseJsonBody(req)) as
    | { id?: unknown; createdAt?: unknown }
    | null;
  if (!entry || !isValidEntryId(entry.id) || typeof entry.createdAt !== "string") {
    sendJson(res, 400, {
      error: "Phiếu chấm gửi lên thiếu id hoặc thời gian tạo hợp lệ.",
    });
    return;
  }
  await blobPutJson(
    `${HISTORY_PREFIX}${encodeURIComponent(entry.id)}.json`,
    entry,
  );
  sendJson(res, 200, { ok: true, id: entry.id });
}

async function handleDelete(
  req: ServerlessRequest,
  res: ServerlessResponse,
): Promise<void> {
  const url = new URL(req.url ?? "", "http://localhost");
  const id = url.searchParams.get("id");
  if (!isValidEntryId(id)) {
    sendJson(res, 400, { error: "Thiếu id phiếu cần xoá." });
    return;
  }
  const items = await blobList(
    `${HISTORY_PREFIX}${encodeURIComponent(id)}.json`,
  );
  const urls = items
    .filter((i) => i.pathname === `${HISTORY_PREFIX}${id}.json`)
    .map((i) => i.url);
  await blobDelete(urls);
  sendJson(res, 200, { ok: true, deleted: urls.length });
}

export default async function handler(
  req: ServerlessRequest,
  res: ServerlessResponse,
): Promise<void> {
  try {
    if (req.method === "GET") {
      await handleGet(res);
      return;
    }
    if (req.method === "POST") {
      await handlePost(req, res);
      return;
    }
    if (req.method === "DELETE") {
      await handleDelete(req, res);
      return;
    }
    res.setHeader("Allow", "GET, POST, DELETE");
    sendJson(res, 405, { error: "Phương thức không hợp lệ." });
  } catch (e) {
    sendJson(res, 502, { error: `Lỗi lưu trữ đám mây: ${errorMessage(e)}` });
  }
}
