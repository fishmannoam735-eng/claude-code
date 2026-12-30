import { inflateSync } from 'three/examples/jsm/libs/fflate.module.js';

// Everything the game downloads. A phone on a weak connection can drop a
// download part way, so each is tried a few times; and each is asked for only
// once, so that one begun early (`prefetch`) is simply waited for later.

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const going = new Map<string, Promise<unknown>>();
/** Who wants to know how far along a file is. */
const watchers = new Map<string, (f: number) => void>();

async function once(url: string, fresh: boolean, priority: RequestPriority): Promise<unknown> {
  // On a retry, skip any half-stored copy in the cache.
  const res = await fetch(url, fresh ? { cache: 'reload' } : { priority });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const total = Number(res.headers.get('content-length')) || 1_300_000;
  if (!res.body) return res.json();
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    watchers.get(url)?.(Math.min(got / total, 1));
  }
  // (One cut short is not whole JSON, and is asked for again.)
  return JSON.parse(await new Blob(parts as BlobPart[]).text());
}

/** Begins fetching a file that will be wanted soon; whoever asks for it then waits for this. */
export function prefetch(url: string, priority: RequestPriority = 'auto'): Promise<unknown> {
  let p = going.get(url);
  if (!p) {
    p = (async () => {
      let last: unknown;
      for (let n = 0; n < 3; n++) {
        try {
          return await once(url, n > 0, priority);
        } catch (e) {
          last = e;
          await wait(700 * (n + 1));
        }
      }
      throw last;
    })();
    p.then(() => watchers.get(url)?.(1)).catch(() => {});
    going.set(url, p);
  }
  return p;
}

/** A .json file. */
export async function getJson<T>(url: string, priority?: RequestPriority): Promise<T> {
  const p = prefetch(url, priority);
  try {
    return (await p) as T;
  } finally {
    // Not kept once it has been handed over (it is large), nor if it failed: it may be asked for again.
    if (going.get(url) === p) going.delete(url);
    watchers.delete(url);
  }
}

export function watch(url: string, f: (done: number) => void) {
  watchers.set(url, f);
}

export function fromBase64(s: string): Uint8Array<ArrayBuffer> {
  const b = atob(s);
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

/** What tools/pack.py squeezed. */
export async function getPacked(url: string, priority?: RequestPriority): Promise<Uint8Array> {
  let { z } = await getJson<{ z?: string }>(url, priority);
  // A copy the browser kept from before these files were packed: ask for the new one.
  if (!z) z = ((await once(url, true, 'auto')) as { z: string }).z;
  return inflateSync(fromBase64(z));
}

/** `current`: whether it has all this version of the game needs (a copy the browser kept may be from before). */
export async function getPackedJson<T>(url: string, priority?: RequestPriority, current?: (j: T) => boolean): Promise<T> {
  const read = (b: Uint8Array) => JSON.parse(new TextDecoder().decode(b)) as T;
  const j = read(await getPacked(url, priority));
  if (!current || current(j)) return j;
  return read(inflateSync(fromBase64(((await once(url, true, 'auto')) as { z: string }).z)));
}
