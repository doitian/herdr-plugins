// The title a web page gives itself: what a link's row shows when neither the notes nor the issue gives the link a
// text of its own. Its HTML is not parsed, only the <title> in it read.
const NAMED = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " " };

function decode(text) {
  return text.replace(/&(#x?[0-9a-f]+|\w+);/gi, (whole, name) => {
    if (name[0] !== "#") return NAMED[name.toLowerCase()] ?? whole;
    const code = name[1].toLowerCase() === "x" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
    try {
      return String.fromCodePoint(code);
    } catch {
      return whole;
    }
  });
}

export function titleOf(html) {
  const raw = String(html ?? "").match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  return raw ? decode(raw).replace(/\s+/g, " ").trim() : "";
}
