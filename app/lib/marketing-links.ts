/** The code a tracked WhatsApp link leaves in the first message: "... (كود ad-hospital)" */
export const withCode = (text: string, code: string) => `${text} (كود ${code})`;   // Arabic only

/** Takes the code out, so the bot reads only what the customer wrote */
export function takeCode(text: string): { text: string; code: string | null } {
  const m = text.match(/\s*\(كود ([a-z0-9][a-z0-9-]{1,23})\)/i);
  return m ? { text: text.replace(m[0], "").trim(), code: m[1].toLowerCase() } : { text, code: null };
}

/** Apps that open a link only to draw its preview: they are not visitors */
export const isPreview = (agent: string) => !agent || /(?<!cu)bot\b|crawl|spider|preview|facebookexternalhit|facebookcatalog|meta-external|whatsapp\/|slurp|curl|wget|python/i.test(agent);
