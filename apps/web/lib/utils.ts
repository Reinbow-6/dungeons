export { cn } from "cn"

// Only allow http(s) URLs to reach an href, so untrusted model/web/tool output
// can't smuggle a javascript: or data: scheme into a link.
export function safeHttpUrl(url: string): string | undefined {
  try {
    const { protocol } = new URL(url)
    return protocol === "http:" || protocol === "https:" ? url : undefined
  } catch {
    return undefined
  }
}

/** Converts 5e feet distances into metric meters (`30` -> `"9 m"`, `35` -> `"10,5 m"`). */
export function formatFeetAsMeters(feet: number): string {
  const meters = Math.round((feet / 5) * 1.5 * 10) / 10
  return `${String(meters).replace(".", ",")} m`
}
