#!/usr/bin/env python3
"""Validate the new schedule against both existing service startup variants."""

import fcntl
import hashlib
import json
import os
import re
import subprocess
from pathlib import Path

ROOT = Path('/opt/rubi')
WORK = ROOT / 'hr-attendance-schedule-1224'
os.umask(0o077)
assert Path(__file__).resolve().parent == WORK


def run(args, **kwargs):
    result = subprocess.run(args, capture_output=True, text=True, timeout=300, **kwargs)
    if result.returncode:
        raise RuntimeError('Operation failed: ' + args[0])
    return result.stdout


def inspect(service):
    return json.loads(run(['docker', 'inspect', 'rubi-production-' + service + '-1']))[0]


def snapshot():
    result = {}
    for service in ['api', 'worker', 'web', 'seo-assistant', 'postgres', 'redis', 'document-signatures']:
        value = inspect(service)
        result[service] = {
            'id': value['Id'], 'image': value['Config']['Image'], 'imageId': value['Image'],
            'envHash': hashlib.sha256(json.dumps(sorted(value['Config']['Env'])).encode()).hexdigest(),
            'mounts': sorted(value['Mounts'], key=lambda mount: mount['Destination']),
        }
    return result


def block(text, title):
    start = text.index("it('" + title + "',")
    following = re.search(r'^(?:it|describe)\(', text[start + 1:], re.M)
    end = start + 1 + following.start() if following else len(text)
    return start, end, text[start:end]


with (WORK / 'validation.lock').open('a') as lock:
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    baseline = snapshot()
    compose_hash = hashlib.sha256((ROOT / 'compose.yaml').read_bytes()).hexdigest()
    image = baseline['api']['imageId']
    source = run(['docker', 'exec', 'rubi-production-api-1', 'node', '-e',
                  "console.log(require('node:fs').readFileSync('/workspace/apps/api/src/hr/hr-radan-device.service.spec.ts','utf8'))"])
    desired = (WORK / 'hr-radan-device.service.spec.ts').read_text()
    titles = {
        'waits for the next Tehran slot at startup and cancels pending pulls on shutdown':
            'uses the next five-minute Tehran slot and cancels pending pulls on shutdown',
        'retries at the next interval after failure': 'retries at the next interval after failure',
        'recovers attendance synchronization on a later valid login without restarting the API':
            'recovers attendance synchronization on a later valid login without restarting the API',
        'never overlaps a long-running scheduled pull and stops after destruction':
            'never overlaps a long-running scheduled pull and stops after destruction',
    }
    for old_title, new_title in titles.items():
        existing_title = old_title if "it('" + old_title + "'," in source else new_title
        start, end, previous = block(source, existing_title)
        _, _, replacement = block(desired, new_title)
        source = source[:start] + replacement + source[end:]
    effective = WORK / 'live-hr-radan-device.service.spec.ts'
    effective.write_text(source)

    def candidate(command, flavor='live', log=None, compiled=False):
        args = ['docker', 'run', '--rm', '--network', 'none', '--cpus', '1',
                '--memory', '1800m', '--memory-swap', '2200m', '-e', 'NODE_ENV=test',
                '-e', 'NODE_OPTIONS=--max-old-space-size=1400',
                '--workdir', '/workspace/apps/api']
        names = ['hr-radan-sync-schedule.ts', 'hr-radan-sync-schedule.spec.ts']
        for name in names:
            args += ['-v', str(WORK / name) + ':/workspace/apps/api/src/hr/' + name + ':ro']
        service_spec = effective if flavor == 'live' else WORK / 'hr-radan-device.service.spec.ts'
        args += ['-v', str(service_spec) + ':/workspace/apps/api/src/hr/hr-radan-device.service.spec.ts:ro']
        if flavor == 'repository':
            args += ['-v', str(WORK / 'repository-hr-radan-device.service.ts') + ':/workspace/apps/api/src/hr/hr-radan-device.service.ts:ro']
        if compiled:
            args += ['-v', str(WORK / 'compiled') + ':/out', '-v', str(WORK / 'compile.cjs') + ':/compile.cjs:ro']
        result = subprocess.run(args + ['--entrypoint', 'node', image] + command,
                                capture_output=True, text=True, timeout=300)
        if log:
            (WORK / log).write_text(result.stdout + result.stderr)
        if result.returncode:
            raise RuntimeError('Candidate verification failed: ' + str(log))
        return result.stdout

    candidate(['node_modules/vitest/vitest.mjs', 'run', '--maxWorkers=1', '--no-file-parallelism',
               'src/hr/hr-radan-sync-schedule.spec.ts', 'src/hr/hr-radan-device.service.spec.ts'], log='tests-live.log')
    candidate(['node_modules/vitest/vitest.mjs', 'run', '--maxWorkers=1', '--no-file-parallelism',
               'src/hr/hr-radan-sync-schedule.spec.ts', 'src/hr/hr-radan-device.service.spec.ts'],
              flavor='repository', log='tests-repository.log')
    candidate(['node_modules/eslint/bin/eslint.js', 'src/hr/hr-radan-sync-schedule.ts',
               'src/hr/hr-radan-sync-schedule.spec.ts', 'src/hr/hr-radan-device.service.spec.ts',
               '--max-warnings=0'], log='lint.log')
    candidate(['/compile.cjs'], log='compile.log', compiled=True)
    assert snapshot() == baseline
    assert hashlib.sha256((ROOT / 'compose.yaml').read_bytes()).hexdigest() == compose_hash
    summaries = {}
    for name in ['tests-live.log', 'tests-repository.log']:
        text = re.sub(r'\x1b\[[0-9;]*m', '', (WORK / name).read_text())
        summaries[name] = [line.strip() for line in text.splitlines() if re.match(r'^\s*(Test Files|Tests)\s+', line)]
    files = ['hr-radan-sync-schedule.ts', 'hr-radan-sync-schedule.spec.ts', 'live-hr-radan-device.service.spec.ts',
             'compiled/hr-radan-sync-schedule.js', 'compiled/hr-radan-sync-schedule.js.map']
    manifest = {'stage': 'validated', 'baseline': baseline, 'composeHash': compose_hash,
                'sourceHashes': {name: hashlib.sha256((WORK / name).read_bytes()).hexdigest() for name in files},
                'checks': summaries, 'scopedLint': True, 'scopedTypecheckBuild': True, 'backupCreated': False}
    (WORK / 'validated.json').write_text(json.dumps(manifest, indent=2))
    print(json.dumps({key: value for key, value in manifest.items() if key not in ['baseline', 'sourceHashes']}))
