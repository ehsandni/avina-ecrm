import { BadRequestException, ConflictException } from '@nestjs/common';
import { stableFingerprint } from '../site-commerce/site-commerce.policy';

function invalid(field: string): never {
  throw new BadRequestException('Invalid draft field: ' + field);
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    invalid('draft');
  return value as Record<string, unknown>;
}

function field(obj: Record<string, unknown>, key: string, limit: number) {
  const value = obj[key];
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.length > limit ||
    value.includes('\0')
  )
    invalid(key);
  return value;
}

export function authoredDraft(raw: unknown) {
  const input = record(raw);
  const title = field(input, 'title', 180);
  const slug = field(input, 'slug', 160);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) invalid('slug');
  const body = field(input, 'body', 20000);
  if (/<\s*\/?\s*[a-z][^>]*>/iu.test(body)) invalid('body');
  const refs = input.sources;
  if (!Array.isArray(refs) || !refs.length || refs.length > 15)
    invalid('sources');
  const researchSources = refs.map((item, index) => {
    const source = record(item);
    const url = field(source, 'url', 1800);
    const target = URL.canParse(url) ? new URL(url) : null;
    if (target?.protocol !== 'https:' || target.username || target.password)
      invalid('url');
    const checkedAt = field(source, 'checkedAt', 40);
    if (
      !/^\d{4}-\d{2}-\d{2}T/.test(checkedAt) ||
      !Number.isFinite(Date.parse(checkedAt))
    )
      invalid('checkedAt');
    return {
      id: index + 1,
      publisher: target.hostname,
      url,
      title: field(source, 'title', 240),
      quote: field(source, 'quote', 350),
      checkedAt,
    };
  });
  return {
    title,
    slug,
    body,
    summary: field(input, 'summary', 300),
    metaTitle: field(input, 'metaTitle', 70),
    metaDescription: field(input, 'metaDescription', 160),
    researchSources,
  };
}

export function privateEditorialRevision(
  state: string,
  reviewable: unknown,
  item: { data: Record<string, unknown> },
) {
  if (
    state !== 'review' ||
    reviewable !== true ||
    item.data.state !== 'draft' ||
    !['article', 'guide'].includes(String(item.data.kind))
  ) {
    throw new ConflictException(
      'ویرایش تحریریه فقط برای پیش‌نویس خصوصی در حال بازبینی در دسترس است.',
    );
  }
}

// Repeating the same article on the same actor/site resolves to its original job.
export function authoredRequestId(
  draft: ReturnType<typeof authoredDraft>,
  target?: { sourceJobId: string; expectedVersion: string },
) {
  const hex = stableFingerprint(target ? { draft, target } : draft);
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    '8' + hex.slice(13, 16),
    'a' + hex.slice(17, 20),
    hex.slice(20, 32),
  ].join('-');
}
