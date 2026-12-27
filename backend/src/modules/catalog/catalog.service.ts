import { createHash } from 'node:crypto';
import { readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ConflictError, NotFoundError, ValidationError } from '../../core/errors.js';
import { logger } from '../../core/logger.js';
import { catalogItemSchema, type CatalogItem, type ListCatalogQuery } from './catalog.schemas.js';

/** backend/data/catalog.json, reached the same way from src/ and dist/. */
const DEFAULT_FILE = fileURLToPath(new URL('../../../data/catalog.json', import.meta.url));

/**
 * The creative library the editor app shows. The JSON file is the source of truth and is read again
 * whenever it changes, so an item added by hand or through the admin API reaches the app without a restart.
 * shortcut: one file on one server, move to a database table when the API runs on several machines.
 */
export class CatalogService {
  private items: CatalogItem[] = [];
  private version = '';
  private loadedStamp = '';

  constructor(private readonly file: string = DEFAULT_FILE) {}

  list(query: ListCatalogQuery = {}): { version: string; items: CatalogItem[] } {
    this.refresh();
    const q = query.q?.trim().toLowerCase();
    const items = this.items.filter(
      (i) =>
        (!query.kind || i.kind === query.kind) &&
        (!query.category || i.category.toLowerCase() === query.category.toLowerCase()) &&
        (!q || `${i.name} ${i.category} ${i.description}`.toLowerCase().includes(q))
    );
    return { version: this.version, items };
  }

  get(id: string): CatalogItem {
    this.refresh();
    const item = this.items.find((i) => i.id === id);
    if (!item) throw new NotFoundError(`Catalog item not found: ${id}`);
    return item;
  }

  /** Adds a new item, or replaces the one with the same id. */
  save(input: unknown): CatalogItem {
    const item = parseItem(input);
    this.refresh();
    const missing = references(item).filter((ref) => ref !== item.id && !this.items.some((i) => i.id === ref));
    if (missing.length > 0) throw new ValidationError(`Unknown catalog items: ${missing.join(', ')}`);
    const index = this.items.findIndex((i) => i.id === item.id);
    this.write(index < 0 ? [...this.items, item] : this.items.map((i) => (i.id === item.id ? item : i)));
    return item;
  }

  remove(id: string): void {
    this.get(id);
    const users = this.items.filter((i) => i.id !== id && references(i).includes(id)).map((i) => i.id);
    if (users.length > 0) throw new ConflictError(`Still used by: ${users.join(', ')}`);
    this.write(this.items.filter((i) => i.id !== id));
  }

  private refresh(): void {
    try {
      const { mtimeMs, size } = statSync(this.file);
      const stamp = `${mtimeMs}:${size}`;
      if (stamp === this.loadedStamp) return;
      const raw = readFileSync(this.file, 'utf8');
      const parsed = JSON.parse(raw) as { items: unknown[] };
      const items: CatalogItem[] = [];
      for (const entry of parsed.items) {
        const result = catalogItemSchema.safeParse(entry);
        if (result.success) items.push(result.data);
        else logger.error({ id: (entry as { id?: unknown })?.id, issues: result.error.issues }, 'Skipped an invalid catalog item');
      }
      this.items = items;
      this.version = createHash('sha256').update(raw).digest('hex').slice(0, 16);
      this.loadedStamp = stamp;
    } catch (error) {
      // A half-saved edit must not take the library down: keep serving the last good version.
      if (this.loadedStamp === '') throw error;
      logger.error({ err: error }, 'Catalog file could not be read, keeping the previous version');
    }
  }

  private write(items: CatalogItem[]): void {
    const raw = `{\n  "items": [\n${items.map((i) => `    ${JSON.stringify(i)}`).join(',\n')}\n  ]\n}\n`;
    const temporary = `${this.file}.tmp`;
    writeFileSync(temporary, raw, 'utf8');
    renameSync(temporary, this.file);
    this.loadedStamp = '';
    this.refresh();
  }
}

function parseItem(input: unknown): CatalogItem {
  const result = catalogItemSchema.safeParse(input);
  if (!result.success) throw new ValidationError('Invalid catalog item', result.error.format());
  return result.data;
}

/** Every other item this one is built from. */
export function references(item: CatalogItem): string[] {
  if (item.kind === 'title' || item.kind === 'sticker') {
    return Object.values(item.spec.animations).filter((v): v is string => Boolean(v));
  }
  if (item.kind !== 'template') return [];
  const t = item.spec;
  return [
    ...(t.look ? [t.look] : []),
    ...t.fx.map((e) => e.id),
    ...t.moves,
    ...t.transitions,
    ...t.texts.map((e) => e.title),
    ...t.stickers.map((e) => e.id),
    ...(t.vfx ?? []).map((e) => e.id),
  ];
}

export const catalogService = new CatalogService();
