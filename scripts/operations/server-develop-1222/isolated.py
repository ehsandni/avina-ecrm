#!/usr/bin/env python3
"""Validate migrations and changed Workbench transactions on synthetic tmpfs PG."""

import json
import os
import re
import subprocess
import time
from pathlib import Path

WORK = Path('/opt/rubi/server-develop-47642687c-1222')
REVISION = json.loads((WORK / 'inputs.json').read_text())['target']
PG = 'rubi-develop-47642687c-1222-test-pg'
IMAGE = 'rubi-production:develop-' + REVISION[:9] + '-1222'
URL = 'postgresql://nora_ci:nora_ci@127.0.0.1:5432/nora_ci?schema=public'


def run(args, log=None):
    result = subprocess.run(args, capture_output=True, text=True, timeout=600)
    if log:
        (WORK / log).write_text(result.stdout + result.stderr)
    if result.returncode:
        raise RuntimeError('Isolated verification failed: ' + (log or args[0]))
    return result.stdout


os.umask(0o077)
assert Path(__file__).resolve().parent == WORK
assert json.loads((WORK / 'build-verified.json').read_text())['revision'] == REVISION
exists = subprocess.run(['docker', 'inspect', PG], capture_output=True)
assert exists.returncode != 0, 'Test container name already exists'
try:
    run(['docker', 'run', '-d', '--name', PG, '--network', 'none',
         '--tmpfs', '/var/lib/postgresql:rw,nosuid,size=2g',
         '--label', 'rubi.release=' + REVISION,
         '-e', 'POSTGRES_USER=nora_ci', '-e', 'POSTGRES_PASSWORD=nora_ci',
         '-e', 'POSTGRES_DB=nora_ci', 'postgres:18.1-alpine'])
    for _ in range(40):
        check = subprocess.run(['docker', 'exec', PG, 'pg_isready', '-U', 'nora_ci', '-d', 'nora_ci'], capture_output=True)
        if check.returncode == 0:
            break
        time.sleep(1)
    else:
        raise RuntimeError('Synthetic PostgreSQL did not become ready')
    run(['docker', 'run', '--rm', '--network', 'container:' + PG,
         '-e', 'DATABASE_URL=' + URL, '--workdir', '/workspace/packages/database',
         '--entrypoint', 'node', IMAGE, 'node_modules/prisma/build/index.js',
         'migrate', 'deploy', '--schema', 'prisma/schema.prisma'], 'isolated-migrations.log')
    run(['docker', 'run', '--rm', '--network', 'container:' + PG,
         '--cpus', '2', '--memory', '3600m', '--memory-swap', '4600m',
         '-e', 'DATABASE_URL=' + URL, '-e', 'NODE_ENV=test',
         '-e', 'NORA_RUN_WORKBENCH_REQUEST_POSTGRES_TESTS=1',
         '--workdir', '/workspace/apps/api', '--entrypoint', 'node', IMAGE,
         'node_modules/vitest/vitest.mjs', 'run', '--maxWorkers=1', '--no-file-parallelism',
         'src/customer-affairs/workbench-hr-request.postgres.spec.ts',
         'src/customer-affairs/workbench-request.postgres.spec.ts'], 'isolated-workbench.log')
    run(['docker', 'run', '--rm', '--network', 'none', '-e', 'NODE_ENV=test',
         '--workdir', '/workspace/packages/contracts', '--entrypoint', 'node', IMAGE,
         '/workspace/apps/api/node_modules/vitest/vitest.mjs', 'run', '--maxWorkers=1',
         'src/package-pricing/standalone-hotel-sales.spec.ts'], 'isolated-contracts.log')
    run(['docker', 'run', '--rm', '--network', 'none', '-e', 'NODE_ENV=test',
         '--workdir', '/workspace/apps/web', '--entrypoint', 'node', IMAGE + '-web-candidate',
         'node_modules/vitest/vitest.mjs', 'run', '--maxWorkers=1',
         'src/i18n/coverage.spec.ts'], 'isolated-translations.log')
    summaries = {}
    for name in ['isolated-workbench.log', 'isolated-contracts.log', 'isolated-translations.log']:
        text = re.sub(r'\x1b\[[0-9;]*m', '', (WORK / name).read_text())
        summaries[name] = [line.strip() for line in text.splitlines() if re.match(r'^\s*(Test Files|Tests)\s+', line)]
    result = {'revision': REVISION, 'verified': True, 'emptyDatabaseMigrations': True,
              'database': 'isolated synthetic PostgreSQL 18 tmpfs; no production network',
              'summaries': summaries, 'backupCreated': False}
    (WORK / 'isolated-database-verified.json').write_text(json.dumps(result, indent=2))
    print(json.dumps(result))
finally:
    info = subprocess.run(['docker', 'inspect', PG], capture_output=True, text=True)
    if info.returncode == 0:
        container = json.loads(info.stdout)[0]
        assert container['Config']['Labels'].get('rubi.release') == REVISION
        run(['docker', 'rm', '-fv', PG])
