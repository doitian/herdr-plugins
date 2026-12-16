#!/usr/bin/env node
// A page's <title>, for a link the Tasks panel's Links section has no text for: `node title.mjs <url>`. Prints nothing
// and exits nonzero when the page isn't HTML, answers without a title, or doesn't answer at all. Only the first 300 KB
// are read: the title is in the head, and a page is not worth more than that to name it.
import { titleOf } from "./titles.mjs";

const url = process.argv[2] ?? "";
const MAX = 300_000;

async function read(page) {
  const reader = page.body?.getReader();
  if (!reader) return page.text();
  const decoder = new TextDecoder();
  let html = "", bytes = 0;
  while (bytes < MAX) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    html += decoder.decode(value, { stream: true });
  }
  reader.cancel().catch(() => {});
  return html;
}

try {
  if (!/^https?:\/\//i.test(url)) process.exit(1);
  const answer = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(8000) });
  const type = answer.headers.get("content-type") ?? "";
  if (!answer.ok || (type && !/html/i.test(type))) process.exit(1);
  const title = titleOf(await read(answer));
  if (title) process.stdout.write(title);
  else process.exit(1);
} catch {
  process.exit(1);
}
