import { describe, expect, it } from 'vitest';
import {
  authoredDraft,
  authoredRequestId,
  privateEditorialRevision,
} from './seo-authored';

describe('versioned private editorial corrections', () => {
  const draft = authoredDraft({
    title: 'عنوان',
    slug: 'test',
    body: 'متن',
    summary: 'شرح',
    metaTitle: 'عنوان',
    metaDescription: 'شرح',
    sources: [
      {
        url: 'https://example.org/guide',
        title: 'Guide',
        quote: 'Editorial evidence',
        checkedAt: '2026-12-06T00:00:00Z',
      },
    ],
  });
  it('distinguishes the targeted version and preserves original create keys', () => {
    const target = { sourceJobId: 'original', expectedVersion: '1' };
    expect(authoredRequestId(draft, target)).not.toBe(authoredRequestId(draft));
    expect(authoredRequestId(draft, target)).not.toBe(
      authoredRequestId(draft, { ...target, expectedVersion: '2' }),
    );
    expect(authoredRequestId(draft, target)).toBe(
      authoredRequestId(draft, target),
    );
  });
  it('only accepts private, reviewable editorial resources', () => {
    const item = { data: { state: 'draft', kind: 'article' } };
    expect(() => privateEditorialRevision('review', true, item)).not.toThrow();
    for (const [state, reviewable, kind, status] of [
      ['done', true, 'article', 'draft'],
      ['review', false, 'article', 'draft'],
      ['review', true, 'article', 'published'],
      ['review', true, 'tour', 'draft'],
    ] as const)
      expect(() =>
        privateEditorialRevision(state, reviewable, {
          data: { state: status, kind },
        }),
      ).toThrow();
  });
});
