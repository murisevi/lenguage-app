import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import type { ImportUrlResponse } from '@lenguage/core';

/**
 * Server-side article fetch for the importer: the browser cannot read most news sites because of
 * CORS. Only public http(s) addresses are fetched, every redirect is checked again, and the body
 * is capped in size and time.
 */
export class ImportUrlError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 413 | 415 | 422 | 502 | 504
  ) {
    super(message);
  }
}

export interface FetchArticleOptions {
  fetchImpl?: typeof fetch;
  lookup?: (hostname: string) => Promise<string[]>;
  timeoutMs?: number;
  maxBytes?: number;
}

const MAX_REDIRECTS = 4;
const MAX_TEXT_CHARS = 30_000;

function ipv4ToInt(ip: string): number {
  return ip.split('.').reduce((acc, part) => (acc << 8) + Number(part), 0) >>> 0;
}

const PRIVATE_V4: [string, number][] = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4],
];

/** The eight 16-bit groups of a valid IPv6 address, in any of its spellings (`::`, dotted tail, zone id). */
function ipv6Groups(address: string): number[] {
  const plain = address.split('%')[0]!.replace(/(\d+\.\d+\.\d+\.\d+)$/, (dotted) => {
    const value = ipv4ToInt(dotted);
    return `${(value >>> 16).toString(16)}:${(value & 0xffff).toString(16)}`;
  });
  const parse = (part: string | undefined) => (part ? part.split(':').map((group) => parseInt(group, 16)) : []);
  const [head, tail] = plain.split('::');
  const start = parse(head);
  const end = parse(tail);
  return [...start, ...Array<number>(8 - start.length - end.length).fill(0), ...end];
}

const embeddedIpv4 = (high: number, low: number) => [high >>> 8, high & 0xff, low >>> 8, low & 0xff].join('.');

/** True unless the address is publicly routable. IPv4 addresses carried inside IPv6 are checked as IPv4. */
export function isPrivateAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) {
    const value = ipv4ToInt(address);
    return PRIVATE_V4.some(([base, bits]) => (value >>> (32 - bits)) === (ipv4ToInt(base) >>> (32 - bits)));
  }
  if (version === 6) {
    const groups = ipv6Groups(address);
    const [a, b, c] = groups as [number, number, number];
    const zeroUntil = (end: number) => groups.slice(0, end).every((group) => group === 0);
    // ::ffff:0:0/96 (IPv4-mapped) and 64:ff9b::/96 (NAT64)
    const mapped = zeroUntil(5) && groups[5] === 0xffff;
    const nat64 = a === 0x64 && b === 0xff9b && groups.slice(2, 6).every((group) => group === 0);
    if (mapped || nat64) return isPrivateAddress(embeddedIpv4(groups[6]!, groups[7]!));
    if (a === 0x2002) return isPrivateAddress(embeddedIpv4(b, c)); // 6to4
    // Teredo (2001::/32) and documentation (2001:db8::/32) never host a real article.
    if (a === 0x2001 && (b === 0 || b === 0xdb8)) return true;
    // Only 2000::/3 is assigned to public hosts: loopback, link-local, unique-local and the rest are out.
    return (a & 0xe000) !== 0x2000;
  }
  return true;
}

async function defaultLookup(hostname: string): Promise<string[]> {
  return (await dnsLookup(hostname, { all: true })).map((entry) => entry.address);
}

async function assertPublicUrl(raw: string, lookup: (hostname: string) => Promise<string[]>): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ImportUrlError('La dirección no es válida.', 400);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new ImportUrlError('Solo se pueden importar páginas http o https.', 400);
  if (url.username || url.password) throw new ImportUrlError('La dirección no puede incluir usuario ni contraseña.', 400);
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    throw new ImportUrlError('Esa dirección apunta a una red privada.', 400);
  }
  let addresses: string[];
  try {
    addresses = isIP(hostname) ? [hostname] : await lookup(hostname);
  } catch {
    throw new ImportUrlError('No se encontró el servidor de esa dirección.', 502);
  }
  if (!addresses.length || addresses.some(isPrivateAddress)) throw new ImportUrlError('Esa dirección apunta a una red privada.', 400);
  return url;
}

/**
 * Inspects the first ~4 KiB of an HTML document (decoded as latin1 so every byte maps 1:1)
 * for `<meta charset="...">` or `<meta http-equiv="content-type" content="...charset=...">`.
 */
export function detectMetaCharset(bytes: Uint8Array): string | undefined {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 4096));
  for (const tagMatch of head.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = new Map<string, string>();
    for (const attr of tagMatch[0].matchAll(/([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"'/]+))/g)) {
      attrs.set(attr[1]!.toLowerCase(), (attr[2] ?? attr[3] ?? attr[4] ?? '').trim());
    }
    const direct = attrs.get('charset');
    if (direct) return direct;
    if (attrs.get('http-equiv')?.toLowerCase() === 'content-type') {
      const fromContent = attrs.get('content')?.match(/\bcharset\s*=\s*["']?([\w.-]+)/i)?.[1]?.trim();
      if (fromContent) return fromContent;
    }
  }
  return undefined;
}

async function readCapped(res: Response, maxBytes: number): Promise<string> {
  const declared = Number(res.headers.get('content-length') ?? 0);
  if (declared > maxBytes) throw new ImportUrlError('La página es demasiado grande para importarla.', 413);
  const reader = res.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new ImportUrlError('La página es demasiado grande para importarla.', 413);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const contentType = res.headers.get('content-type') ?? '';
  const headerCharset = contentType.match(/\bcharset\s*=\s*["']?([\w.-]+)/i)?.[1]?.trim();
  const detectedCharset = headerCharset || (!/text\/plain/i.test(contentType) ? detectMetaCharset(bytes) : undefined) || 'utf-8';
  try {
    return new TextDecoder(detectedCharset, { fatal: false }).decode(bytes);
  } catch {
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  }
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', aelig: 'æ', AElig: 'Æ', oslash: 'ø', Oslash: 'Ø',
  aring: 'å', Aring: 'Å', eacute: 'é', Eacute: 'É', uuml: 'ü', ouml: 'ö', auml: 'ä', laquo: '«', raquo: '»',
  ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', shy: '',
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, entity: string) => {
    if (entity[0] === '#') {
      const code = entity[1]?.toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : whole;
    }
    return NAMED_ENTITIES[entity] ?? whole;
  });
}

const cleanInline = (html: string) => decodeEntities(html.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

function metaContent(html: string, property: string): string | undefined {
  const tag = html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${property}["'][^>]*>`, 'i'))?.[0];
  const content = tag?.match(/content=["']([^"']*)["']/i)?.[1];
  return content ? cleanInline(content) : undefined;
}

/** Extracts the title and the readable paragraphs (headings, paragraphs, list items) of an article page. */
export function extractArticle(html: string): { title: string; siteName?: string; paragraphs: string[] } {
  const title = metaContent(html, 'og:title') ?? cleanInline(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '');
  const siteName = metaContent(html, 'og:site_name');
  let body = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|template|iframe|form|button|nav|header|footer|aside|figure)\b[\s\S]*?<\/\1>/gi, ' ');
  body = body.match(/<article\b[\s\S]*<\/article>/i)?.[0] ?? body.match(/<main\b[\s\S]*<\/main>/i)?.[0] ?? body;

  const paragraphs: string[] = [];
  for (const match of body.matchAll(/<(h[1-3]|p|li|blockquote)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    const text = cleanInline(match[2]!);
    const isHeading = match[1]!.toLowerCase().startsWith('h');
    if (text.length >= (isHeading ? 3 : 25) && !paragraphs.includes(text)) paragraphs.push(text);
  }
  if (!paragraphs.length) {
    const text = cleanInline(body);
    if (text) paragraphs.push(text);
  }
  if (paragraphs[0] && paragraphs[0] === title) paragraphs.shift();
  return { title, siteName, paragraphs };
}

export async function fetchArticle(rawUrl: string, options: FetchArticleOptions = {}): Promise<ImportUrlResponse> {
  const { fetchImpl = fetch, lookup = defaultLookup, timeoutMs = 10_000, maxBytes = 3 * 1024 * 1024 } = options;
  const signal = AbortSignal.timeout(timeoutMs);
  let current = rawUrl;
  let res: Response | undefined;
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const url = await assertPublicUrl(current, lookup);
      res = await fetchImpl(url, {
        redirect: 'manual',
        signal,
        headers: { Accept: 'text/html,application/xhtml+xml,text/plain;q=0.8', 'User-Agent': 'Klang-importer/1.0' },
      });
      const location = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && location) {
        current = new URL(location, url).toString();
        res = undefined;
        continue;
      }
      break;
    }
  } catch (error) {
    if (error instanceof ImportUrlError) throw error;
    if (error instanceof DOMException && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      throw new ImportUrlError('La página tardó demasiado en responder.', 504);
    }
    throw new ImportUrlError('No se pudo descargar la página.', 502);
  }
  if (!res) throw new ImportUrlError('La página redirige demasiadas veces.', 502);
  if (!res.ok) throw new ImportUrlError(`La página respondió con el código ${res.status}.`, 502);
  const type = res.headers.get('content-type') ?? '';
  if (!/text\/html|application\/xhtml\+xml|text\/plain/i.test(type)) {
    throw new ImportUrlError('La dirección no es una página de texto.', 415);
  }
  const html = await readCapped(res, maxBytes);
  const { title, siteName, paragraphs } = /text\/plain/i.test(type)
    ? { title: '', siteName: undefined, paragraphs: html.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean) }
    : extractArticle(html);
  let text = '';
  for (const paragraph of paragraphs) {
    if (text.length + paragraph.length > MAX_TEXT_CHARS) break;
    text += `${text ? '\n\n' : ''}${paragraph}`;
  }
  if (!text) throw new ImportUrlError('No encontré texto legible en esa página.', 422);
  return { url: current, title, siteName, text, paragraphs: text.split('\n\n').length };
}
