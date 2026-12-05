export const contextTool = {
  name: 'seo_site_context',
  description:
    'Read published brand pages and public catalog facts before researching in Codex. Follow nextOffset for more pages.',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: { offset: { type: 'integer', minimum: 0 } },
  },
};
const stringField = (maxLength) => ({
  type: 'string',
  minLength: 1,
  maxLength,
});
export const draftTool = {
  name: 'seo_save_draft',
  description:
    'Save the final article written and researched in Codex verbatim for human review. Supply sources in citation order and exact excerpts. Returns a job ID; poll seo_job_status until review for result.item.resourceId and version. Reuse an identical submission on retry.',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      title: stringField(180),
      slug: { ...stringField(160), pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$' },
      summary: stringField(300),
      body: {
        ...stringField(20000),
        description:
          'Final Persian Markdown including desired internal links and citations.',
      },
      metaTitle: stringField(70),
      metaDescription: stringField(160),
      sources: {
        type: 'array',
        minItems: 1,
        maxItems: 15,
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            url: {
              type: 'string',
              format: 'uri',
              pattern: '^https://',
              maxLength: 1800,
            },
            title: stringField(240),
            quote: stringField(350),
            checkedAt: { type: 'string', format: 'date-time' },
          },
          required: ['url', 'title', 'quote', 'checkedAt'],
        },
      },
    },
    required: [
      'title',
      'slug',
      'summary',
      'body',
      'metaTitle',
      'metaDescription',
      'sources',
    ],
  },
};
