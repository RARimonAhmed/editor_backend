import { z } from 'zod';
import { env } from '../../config/env.js';
import { AppError, RateLimitError } from '../../core/errors.js';

export const stockQuerySchema = z.object({
  kind: z.enum(['photo', 'video']).default('photo'),
  query: z.string().trim().max(100).default(''),
  orientation: z.enum(['landscape', 'portrait', 'square']).optional(),
  page: z.coerce.number().int().min(1).max(100).default(1),
});
export type StockQuery = z.infer<typeof stockQuerySchema>;

export interface StockItem {
  id: string;
  kind: 'photo' | 'video';
  width: number;
  height: number;
  durationMs: number;
  preview: string;
  /** The file to put on the timeline: Full HD at most for videos. */
  file: string;
  author: string;
  authorUrl: string;
  /** Its page on Pexels. Their terms ask for a link. */
  pageUrl: string;
}

// Only the fields that are read. Anything else Pexels sends is left out.
const photo = z.object({
  id: z.number(), width: z.number(), height: z.number(), url: z.string().url(),
  photographer: z.string(), photographer_url: z.string().url(),
  src: z.object({ original: z.string().url(), medium: z.string().url() }),
});
const video = z.object({
  id: z.number(), width: z.number(), height: z.number(), url: z.string().url(), image: z.string().url(), duration: z.number(),
  user: z.object({ name: z.string(), url: z.string().url() }),
  video_files: z.array(
    z.object({ file_type: z.string().nullable(), width: z.number().nullable(), height: z.number().nullable(), link: z.string().url() })
  ),
});
const answer = z.object({ photos: z.array(photo).optional(), videos: z.array(video).optional(), next_page: z.string().optional() });

const KEEP_MS = 60 * 60 * 1000;

/** Photos and videos of Pexels, free to use. The key stays on the server. */
export class StockService {
  private readonly kept = new Map<string, { at: number; value: { items: StockItem[]; more: boolean } }>();

  constructor(
    private readonly key: () => string | undefined = () => env.PEXELS_API_KEY,
    private readonly get: typeof fetch = (...a) => fetch(...a)
  ) {}

  async search(q: StockQuery): Promise<{ items: StockItem[]; more: boolean }> {
    const key = this.key();
    if (!key) {
      throw new AppError('Stock media is not set up. Put a free Pexels key in PEXELS_API_KEY on the server.', 503, 'STOCK_NOT_CONFIGURED');
    }
    const url = new URL(
      q.kind === 'photo' ? (q.query ? 'search' : 'curated') : q.query ? 'videos/search' : 'videos/popular',
      'https://api.pexels.com/v1/'
    );
    if (q.query) {
      url.searchParams.set('query', q.query);
      if (q.orientation) url.searchParams.set('orientation', q.orientation);
    }
    url.searchParams.set('page', String(q.page));
    url.searchParams.set('per_page', '30');

    // The allowance is 200 questions an hour for everybody together.
    const known = this.kept.get(url.href);
    if (known && Date.now() - known.at < KEEP_MS) return known.value;

    let response: Response;
    try {
      response = await this.get(url, { headers: { Authorization: key }, signal: AbortSignal.timeout(15_000) });
    } catch {
      throw new AppError('Pexels cannot be reached', 502, 'STOCK_UNAVAILABLE');
    }
    if (response.status === 429) throw new RateLimitError('The stock library has been asked too often. Try again in an hour.');
    if (response.status === 401 || response.status === 403) throw new AppError('Pexels refused the key of the server', 502, 'STOCK_KEY_REFUSED');
    const body = response.ok ? answer.safeParse(await response.json().catch(() => null)) : null;
    if (!body?.success) throw new AppError('Pexels gave no usable answer', 502, 'STOCK_UNAVAILABLE');

    const items: StockItem[] = [];
    for (const p of body.data.photos ?? []) {
      items.push({
        id: `photo_${p.id}`, kind: 'photo', width: p.width, height: p.height, durationMs: 0, preview: p.src.medium,
        file: `${p.src.original}?auto=compress&cs=tinysrgb&w=2560`, author: p.photographer, authorUrl: p.photographer_url, pageUrl: p.url,
      });
    }
    for (const v of body.data.videos ?? []) {
      const files = v.video_files
        .flatMap((f) => (f.file_type === 'video/mp4' && f.width && f.height ? [{ width: f.width, height: f.height, link: f.link }] : []))
        .sort((a, b) => a.width * a.height - b.width * b.height);
      const best = files.filter((f) => Math.min(f.width, f.height) <= 1080).pop() ?? files[0];
      if (!best) continue;
      items.push({
        id: `video_${v.id}`, kind: 'video', width: best.width, height: best.height, durationMs: v.duration * 1000, preview: v.image,
        file: best.link, author: v.user.name, authorUrl: v.user.url, pageUrl: v.url,
      });
    }
    const value = { items, more: body.data.next_page !== undefined };
    if (this.kept.size >= 500) this.kept.delete(this.kept.keys().next().value!);
    this.kept.set(url.href, { at: Date.now(), value });
    return value;
  }
}

export const stockService = new StockService();
