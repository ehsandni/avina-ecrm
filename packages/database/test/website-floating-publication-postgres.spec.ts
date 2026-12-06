import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Client } from 'pg';
import { expect, it } from 'vitest';

const migration = readFileSync(
  resolve(
    __dirname,
    '../prisma/migrations/20261206094500_website_floating_publication_kind/migration.sql',
  ),
  'utf8',
);

it.skipIf(process.env.WEBSITE_PUBLICATION_POSTGRES_TEST !== '1')(
  'allows floating periods while preserving legacy publications, invalid-kind rejection and period uniqueness',
  async () => {
    const url = new URL(process.env.DATABASE_URL ?? '');
    if (
      !['127.0.0.1', 'localhost'].includes(url.hostname) ||
      url.pathname !== '/nora_ci'
    )
      throw new Error('Disposable database required');
    const db = new Client({
      connectionString: url.toString(),
      connectionTimeoutMillis: 15000,
    });
    await db.connect();
    try {
      const installed =
        await db.query(`SELECT pg_get_constraintdef(oid) AS definition
        FROM pg_constraint WHERE conrelid='public.website_publications'::regclass
        AND conname='website_publications_kind_check'`);
      expect(installed.rows[0]?.definition).toContain('floating-tour');
      await db.query(`CREATE TEMP TABLE website_publications (
        id text PRIMARY KEY, "siteCode" text NOT NULL, "branchId" text NOT NULL,
        kind varchar(20) NOT NULL, "resourceId" text NOT NULL, "periodKey" varchar(100) NOT NULL DEFAULT '',
        enabled boolean NOT NULL, version integer NOT NULL DEFAULT 1,
        "salesStopped" boolean NOT NULL DEFAULT false, presentation jsonb,
        "updatedAt" timestamptz NOT NULL DEFAULT '2026-12-01T10:00:00Z',
        CONSTRAINT website_publications_kind_check CHECK (kind IN ('ticket','tour')),
        UNIQUE ("siteCode", "branchId", kind, "resourceId", "periodKey")
      );
      INSERT INTO website_publications (id,"siteCode","branchId",kind,"resourceId",enabled,presentation)
      VALUES ('ticket','nss','branch','ticket','resource',true,'{"title":"Existing ticket"}'),
             ('tour','nss','branch','tour','resource',false,'{"title":"Existing tour"}');`);
      const saved = (
        await db.query('SELECT * FROM website_publications ORDER BY id')
      ).rows;
      const insert = `INSERT INTO website_publications
        (id,"siteCode","branchId",kind,"resourceId","periodKey",enabled)
        VALUES ($1,'nss','branch',$2,'resource',$3,false)`;
      await expect(
        db.query(insert, ['before', 'floating-tour', 'dated:2027-03-02:6']),
      ).rejects.toMatchObject({ code: '23514' });
      await db.query(migration);
      expect(
        (await db.query('SELECT * FROM website_publications ORDER BY id')).rows,
      ).toEqual(saved);
      await db.query(insert, [
        'floating-a',
        'floating-tour',
        'dated:2027-03-02:6',
      ]);
      await db.query(insert, [
        'floating-b',
        'floating-tour',
        'dated:2027-03-09:6',
      ]);
      await db.query(`UPDATE website_publications SET enabled=true,version=version+1
        WHERE id='floating-a'`);
      expect(
        (
          await db.query(
            "SELECT enabled,version FROM website_publications WHERE id='floating-a'",
          )
        ).rows,
      ).toEqual([{ enabled: true, version: 2 }]);
      await expect(
        db.query(insert, ['duplicate', 'floating-tour', 'dated:2027-03-02:6']),
      ).rejects.toMatchObject({ code: '23505' });
      await expect(
        db.query(insert, ['invalid', 'unsupported', '']),
      ).rejects.toMatchObject({ code: '23514' });
      const all = (
        await db.query('SELECT * FROM website_publications ORDER BY id')
      ).rows;
      await db.query(migration);
      expect(
        (await db.query('SELECT * FROM website_publications ORDER BY id')).rows,
      ).toEqual(all);
      expect(
        all.filter((row) => ['ticket', 'tour'].includes(row.kind)),
      ).toEqual(saved);
    } finally {
      await db.end();
    }
  },
  60000,
);
