import { describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import { StockService, stockQuerySchema } from '../src/modules/stock/stock.service.js';

const file = (width: number, height: number, file_type = 'video/mp4') => ({ file_type, width, height, link: `https://videos.test/${width}.mp4` });
const videos = {
  videos: [
    {
      id: 7, width: 3840, height: 2160, url: 'https://pexels.test/7', image: 'https://img.test/7.jpg', duration: 12,
      user: { name: 'Ann', url: 'https://pexels.test/ann' },
      video_files: [file(3840, 2160), file(640, 360), file(1920, 1080), { ...file(1, 1, 'hls'), width: null, height: null }],
    },
  ],
  next_page: 'https://api.pexels.com/v1/videos/search?page=2',
};
const answering = (status: number, body: unknown) =>
  vi.fn(async (_url: unknown, _init?: unknown) => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch & ReturnType<typeof vi.fn>;

describe('Stock library', () => {
  const ask = stockQuerySchema.parse({ kind: 'video', query: 'sea & sky', orientation: 'portrait' });

  it('chooses the Full HD file, keeps the answer and sends the key only to Pexels', async () => {
    const get = answering(200, videos);
    const service = new StockService(() => 'k', get);
    const found = await service.search(ask);
    expect(found.more).toBe(true);
    expect(found.items).toMatchObject([{ id: 'video_7', width: 1920, height: 1080, durationMs: 12000, author: 'Ann', pageUrl: 'https://pexels.test/7' }]);
    expect(await service.search(ask)).toBe(found);
    expect(get).toHaveBeenCalledTimes(1);
    const [url, init] = get.mock.calls[0] as [URL, { headers: Record<string, string> }];
    expect(url.href).toBe('https://api.pexels.com/v1/videos/search?query=sea+%26+sky&orientation=portrait&page=1&per_page=30');
    expect(init.headers).toEqual({ Authorization: 'k' });
    expect(JSON.stringify(found)).not.toContain('"k"');
  });

  it('shows the popular ones without a query', async () => {
    const get = answering(200, { photos: [] });
    await new StockService(() => 'k', get).search(stockQuerySchema.parse({}));
    expect((get.mock.calls[0]![0] as URL).pathname).toBe('/v1/curated');
  });

  it.each([
    [undefined, 200, {}, 'STOCK_NOT_CONFIGURED'],
    ['k', 429, {}, 'RATE_LIMIT_EXCEEDED'],
    ['k', 401, {}, 'STOCK_KEY_REFUSED'],
    ['k', 200, { videos: [{ id: 'x' }] }, 'STOCK_UNAVAILABLE'],
  ])('says what is wrong: key %s, answer %i', async (key, status, body, code) => {
    await expect(new StockService(() => key, answering(status, body)).search(ask)).rejects.toMatchObject({ code });
  });

  it('is only for people who are signed in', async () => {
    const app = await buildApp();
    expect((await app.inject('/api/v1/stock?query=sea')).statusCode).toBe(401);
    await app.close();
  });
});
