#!/usr/bin/env python3
"""Owner-authorized develop release; all backup entry points are prohibited."""

import fcntl
import hashlib
import json
import os
import re
import subprocess
import sys
import tarfile
import time
from pathlib import Path

os.umask(0o077)
ROOT = Path('/opt/rubi')
WORK = ROOT / 'server-develop-47642687c-1222'
assert Path(__file__).resolve().parent == WORK
manifest = json.loads((WORK / 'inputs.json').read_text())
REVISION = manifest['target']
assert re.fullmatch(r'[0-9a-f]{40}', REVISION)
assert manifest['backupPolicy'] == 'PROHIBITED_BY_OWNER'

# Reuse the installed source reconciliation, builds, canary, integration checks
# and memory-only configuration rollback. The installed parent is hash pinned.
prior = ROOT / 'server-develop-fd576bea-1128/deploy.py'
assert hashlib.sha256(prior.read_bytes()).hexdigest() == '1740a989c62e3f5b20bd4d153153e450c593ffb5227765d2b28b380800417a2e'
definitions = prior.read_text().split('\nphase=sys.argv[1]')[0]
anchor = '            for name,live_hash in names:\n'
assert definitions.count(anchor) == 1
definitions = definitions.replace(anchor, anchor + "                if name.startswith('apps/web/public/') and name not in bh and name not in th:continue\n")
definitions = definitions.replace('digest(dest.read_bytes())', 'digest(normalize(dest.read_bytes()))')
definitions = definitions.replace('--max-old-space-size=4096', '--max-old-space-size=2560')
definitions = definitions.replace('--max-old-space-size=3072', '--max-old-space-size=2560')
definitions = definitions.replace('rubi-fd576bea-1128-canary', 'rubi-develop-47642687c-1222-canary').replace('3348', '3493')
anchor = "        (CONTEXT/'Web.Dockerfile').write_text(df)"
assert definitions.count(anchor) == 1
definitions = definitions.replace(anchor, "        df = df.replace('COPY release/ ./\\n', 'COPY release/ ./\\nRUN cd apps/web && node scripts/passport-assets.mjs\\n')\n" + anchor)
ns = {'__name__': 'rubi_develop_1222'}
exec(compile(definitions, str(prior), 'exec'), ns)
ns.update(WORK=WORK, REVISION=REVISION, IMAGE='rubi-production:develop-' + REVISION[:9] + '-1222',
          CONTEXT=WORK / 'context', ARCHIVES=manifest['archives'],
          PENDING=sorted(manifest['migrationHashes']))

tests = json.loads((WORK / 'tests.json').read_text())


def prohibited(*args, **kwargs):
    raise RuntimeError('Backups are prohibited by the owner for this release')


for name in ['backup', 'checkpoint', 'encrypted', 'migrate_verified']:
    ns[name] = prohibited


def run(args, **kwargs):
    args = list(args)
    if 'pg_dump' in args or 'pg_dumpall' in args:
        prohibited()
    if args[:2] == ['docker', 'build']:
        args[2:2] = ['--network', 'none']
        kwargs.setdefault('timeout', 2400)
    else:
        kwargs.setdefault('timeout', 900)
    if 'node_modules/vitest/vitest.mjs' in args:
        app = args[args.index('--workdir') + 1].rsplit('/', 1)[-1]
        end = args.index('node_modules/vitest/vitest.mjs') + 1
        args = args[:end] + ['run', '--maxWorkers=1', '--no-file-parallelism', *tests[app]]
        args[2:2] = ['--cpus', '2', '--memory', '3600m', '--memory-swap', '4600m']
    if args[:2] == ['docker', 'compose'] and 'up' in args:
        index = args.index('up')
        args[index + 1:index + 1] = ['--no-build', '--pull', 'never']
        if args[-3:] == ['api', 'web', 'worker']:
            subprocess.run(args[:-3] + ['api', 'worker'], check=True, timeout=300)
            for _ in range(60):
                if ns['healthy']():
                    break
                time.sleep(2)
            else:
                raise RuntimeError('API not healthy before Web rollout')
            args = args[:-3] + ['web', 'seo-assistant']
    return subprocess.run(args, check=True, **kwargs)


ns['run'] = run
ns['SERVICES'] = ['api', 'web', 'worker', 'postgres', 'redis', 'document-signatures']
parent_integrations = ns['integration_ready']


def integrations():
    parent_integrations()
    web, seo = ns['inspect']('web'), ns['inspect']('seo-assistant')
    assert seo['State']['Running']
    assert seo['HostConfig']['NetworkMode'] == 'container:' + web['Id']
    env = dict(v.split('=', 1) for v in ns['inspect']('api')['Config']['Env'] if '=' in v)
    assert env['HR_RADAN_BASE_URL'] == 'http://192.168.8.13:2222'
    assert env['HR_RADAN_SECONDARY_BASE_URL'] == 'http://192.168.8.15:2222'
    for unit in ['rubi-attendance-vpn-route.timer', 'rubi-issabel-vpn.service']:
        assert ns['capture'](['systemctl', 'is-active', unit]).strip() == 'active'
    for unit in ['nora-attendance-bridge.socket', 'nora-attendance-jahan.socket', 'nora-attendance-sockets-recovery.timer']:
        state = subprocess.run(['systemctl', 'is-active', unit], capture_output=True, text=True)
        assert state.stdout.strip() == 'inactive'


ns['integration_ready'] = integrations


def wait_mail_idle():
    query = "select count(*) from reservation_note_mail where status in ('QUEUED','SENDING') or (status='RETRY' and \"nextAttemptAt\"<=now()+interval '2 minutes')"
    for _ in range(60):
        count = ns['capture'](['docker', 'exec', 'rubi-production-postgres-1', 'psql', '-X', '-U', 'rubi', '-d', 'rubi', '-qAtc', query])
        if count.strip() == '0':
            return
        time.sleep(5)
    raise RuntimeError('Mail queue is active; restart deferred')


def ocr_assets():
    image = ns['IMAGE'] + '-web-candidate'
    container = ns['capture'](['docker', 'create', image]).strip()
    try:
        run(['docker', 'cp', container + ':/workspace/apps/web/public/passport-ocr', str(WORK / 'public')])
    finally:
        run(['docker', 'rm', container], stdout=subprocess.DEVNULL)
    for relative in ['passport-ocr/worker.min.js', 'passport-ocr/tesseract-core-lstm.wasm.js', 'passport-model/mrz.traineddata']:
        assert (WORK / 'public' / relative).stat().st_size > 0


def catalogue_patch():
    patch = manifest.get('cataloguePatch')
    if not patch:
        return
    assert patch['target'] == REVISION
    assert ns['filehash'](WORK / patch['archive']) == patch['archiveHash']
    record = ns['read']('prepared')
    with tarfile.open(WORK / patch['archive']) as archive:
        for name, digest in patch['files'].items():
            assert name in ['WORK_ASSIGNMENTS.md', 'apps/web/src/i18n/en-overrides.json', 'apps/api/src/common/i18n/en-catalog.json']
            member = archive.getmember(name)
            assert member.isfile()
            data = archive.extractfile(member).read().replace(b'\r\n', b'\n')
            assert hashlib.sha256(data).hexdigest() == digest
            target = ns['CONTEXT'] / 'release' / name
            assert target.resolve().is_relative_to((ns['CONTEXT'] / 'release').resolve())
            target.write_bytes(data)
            record['sourceHashes'][name] = digest
    ns['save']('prepared', record)


with (ROOT / 'avina-deploy.lock').open('a') as lock:
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    phase = sys.argv[1]
    if phase in ['prepare', 'preparebuild']:
        assert ns['inspect']('api')['Config']['Labels']['rubi.develop-revision'] == manifest['base']
        integrations()
        ns['prepare_current']()
        catalogue_patch()
    if phase in ['build', 'preparebuild']:
        ns['build_current']()
        ocr_assets()
    elif phase == 'activate':
        isolated = json.loads((WORK / 'isolated-database-verified.json').read_text())
        assert isolated['revision'] == REVISION and isolated['verified'] is True
        record = ns['read']('build-verified')
        assert record['revision'] == REVISION
        assert ns['snapshot']() == record['base']
        assert ns['filehash'](ns['COMPOSE']) == record['composeHash']
        assert ns['migrations']() == record['migrations']
        for name, digest in manifest['migrationHashes'].items():
            migration = ns['CONTEXT'] / 'release/packages/database/prisma/migrations' / name / 'migration.sql'
            assert hashlib.sha256(migration.read_bytes().replace(b'\r\n', b'\n')).hexdigest() == digest
            sql = migration.read_text()
            assert not re.search(r'(?im)^\s*(DROP|TRUNCATE|DELETE|UPDATE|ALTER)\b', sql)
        wait_mail_idle()
        ns['deploy_current']()
        integrations()
        receipt = {**ns['read']('verified'), 'backupPolicy': 'PROHIBITED_BY_OWNER', 'backupCreated': False,
                   'base': manifest['base'], 'developRevision': REVISION, 'attendanceVpnPreserved': True}
        ns['save']('release-complete', receipt)
        with (ROOT / 'DEPLOYMENT-RECORD.txt').open('a') as output:
            output.write('\nLATEST-DEVELOP-1222 ' + json.dumps(receipt) + '\n')
    elif phase not in ['prepare', 'preparebuild']:
        raise ValueError(phase)
