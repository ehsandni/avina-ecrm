#!/usr/bin/env python3
"""Apply only the validated attendance module to the then-current API image."""

import argparse
import datetime
import fcntl
import hashlib
import json
import os
import re
import shutil
import subprocess
import tempfile
import time
import urllib.request
from pathlib import Path

ROOT = Path('/opt/rubi')
WORK = ROOT / 'hr-attendance-schedule-1224'
COMPOSE = ROOT / 'compose.yaml'
os.umask(0o077)
assert Path(__file__).resolve().parent == WORK


def run(args, timeout=300):
    result = subprocess.run(args, capture_output=True, text=True, timeout=timeout)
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


def atomic(text):
    info = COMPOSE.stat()
    fd, name = tempfile.mkstemp(dir=COMPOSE.parent, prefix='.hr-schedule-')
    os.fchmod(fd, info.st_mode & 0o777)
    os.fchown(fd, info.st_uid, info.st_gid)
    with os.fdopen(fd, 'w') as stream:
        stream.write(text)
        stream.flush()
        os.fsync(stream.fileno())
    os.replace(name, COMPOSE)


def health():
    for _ in range(45):
        try:
            with urllib.request.urlopen('https://avinaofficial.ir/api/v1/health', timeout=5) as response:
                if response.status == 200:
                    return
        except OSError:
            pass
        time.sleep(2)
    raise RuntimeError('API health did not recover')


def integrations():
    api, worker = inspect('api'), inspect('worker')
    assert worker['HostConfig']['NetworkMode'] == 'container:' + api['Id']
    probe = "fetch(process.env.TELEPHONY_API_URL+'/internal/telephony-worker/pending',{headers:{authorization:'Bearer '+process.env.TELEPHONY_WORKER_SECRET},signal:AbortSignal.timeout(5000)}).then(async r=>{if(!r.ok||!Array.isArray(await r.json()))process.exitCode=1}).catch(()=>process.exitCode=1)"
    run(['docker', 'exec', 'rubi-production-worker-1', 'node', '-e', probe])
    env = dict(item.split('=', 1) for item in api['Config']['Env'] if '=' in item)
    assert env['HR_RADAN_ENABLED'] == 'true'
    assert env['HR_RADAN_BASE_URL'] == 'http://192.168.8.13:2222'
    assert env['HR_RADAN_SECONDARY_BASE_URL'] == 'http://192.168.8.15:2222'
    for unit in ['rubi-attendance-vpn-route.timer', 'rubi-issabel-vpn.service']:
        assert run(['systemctl', 'is-active', unit]).strip() == 'active'
    for unit in ['nora-attendance-bridge.socket', 'nora-attendance-jahan.socket', 'nora-attendance-sockets-recovery.timer']:
        assert subprocess.run(['systemctl', 'is-active', unit], capture_output=True, text=True).stdout.strip() == 'inactive'


parser = argparse.ArgumentParser()
parser.add_argument('--source-commit', required=True)
parser.add_argument('--after-release', type=Path)
args = parser.parse_args()
assert re.fullmatch(r'[0-9a-f]{40}', args.source_commit)

with (ROOT / 'avina-deploy.lock').open('a') as lock:
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    if args.after_release:
        peer = args.after_release.resolve()
        assert peer.is_relative_to(ROOT.resolve())
        completed = json.loads((peer / 'release-complete.json').read_text())
        assert completed['healthy'] is True
    validated = json.loads((WORK / 'validated.json').read_text())
    if snapshot() != validated['baseline'] or hashlib.sha256(COMPOSE.read_bytes()).hexdigest() != validated['composeHash']:
        run(['python3', '-u', str(WORK / 'prepare.py')])
        validated = json.loads((WORK / 'validated.json').read_text())
    before = snapshot()
    assert before == validated['baseline']
    assert hashlib.sha256(COMPOSE.read_bytes()).hexdigest() == validated['composeHash']
    integrations()
    files = {
        'hr-radan-sync-schedule.ts': 'apps/api/src/hr/hr-radan-sync-schedule.ts',
        'hr-radan-sync-schedule.spec.ts': 'apps/api/src/hr/hr-radan-sync-schedule.spec.ts',
        'live-hr-radan-device.service.spec.ts': 'apps/api/src/hr/hr-radan-device.service.spec.ts',
        'compiled/hr-radan-sync-schedule.js': 'apps/api/dist/hr/hr-radan-sync-schedule.js',
        'compiled/hr-radan-sync-schedule.js.map': 'apps/api/dist/hr/hr-radan-sync-schedule.js.map',
    }
    context = WORK / ('image-' + before['api']['imageId'].split(':')[1][:12])
    for source, destination in files.items():
        assert hashlib.sha256((WORK / source).read_bytes()).hexdigest() == validated['sourceHashes'][source]
        target = context / 'overlay' / destination
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(WORK / source, target)
    assert {str(p.relative_to(context / 'overlay')) for p in (context / 'overlay').rglob('*') if p.is_file()} == set(files.values())
    image = 'rubi-production:hr-attendance-5-30-' + args.source_commit[:9] + '-1224-api'
    dockerfile = 'FROM ' + before['api']['imageId'] + '\nCOPY overlay/ /workspace/\n'
    dockerfile += 'LABEL rubi.attendance-schedule-revision="' + args.source_commit + '" rubi.attendance-schedule-policy="tehran-5-30-5-nightly2350-hourly"\n'
    (context / 'Dockerfile').write_text(dockerfile)
    with (WORK / 'image-build.log').open('w') as log:
        subprocess.run(['docker', 'build', '--network', 'none', '-t', image, str(context)], stdout=log, stderr=subprocess.STDOUT, timeout=900, check=True)
    original_config = json.loads(run(['docker', 'image', 'inspect', before['api']['imageId']]))[0]['Config']
    candidate_config = json.loads(run(['docker', 'image', 'inspect', image]))[0]['Config']
    for key in ['Env', 'Cmd', 'Entrypoint', 'User', 'WorkingDir', 'ExposedPorts']:
        assert original_config.get(key) == candidate_config.get(key), key
    probe = "const assert=require('node:assert/strict');const {nextRadanSyncAt}=require('/workspace/apps/api/dist/hr/hr-radan-sync-schedule.js');for(const [a,b] of [['07:59:59','08:00:00'],['08:00:00','08:05:00'],['10:00:00','10:30:00'],['15:59:59','16:00:00'],['16:00:00','16:05:00'],['18:00:00','19:00:00'],['23:00:00','23:50:00'],['23:49:59.999','23:50:00']])assert.equal(nextRadanSyncAt(new Date('2026-12-24T'+a+'+03:30')).getTime(),new Date('2026-12-24T'+b+'+03:30').getTime());console.log(JSON.stringify({clock:new Date().toISOString(),nextPolicySlot:nextRadanSyncAt(new Date()).toISOString(),timeZone:'Asia/Tehran'}));"
    policy = json.loads(run(['docker', 'run', '--rm', '--network', 'none', '--entrypoint', 'node', image, '-e', probe]))
    assert snapshot() == before
    assert hashlib.sha256(COMPOSE.read_bytes()).hexdigest() == validated['composeHash']
    original = COMPOSE.read_text()
    block = re.search(r'(^  api:\s*\n)(.*?)(?=^  [A-Za-z0-9_-]+:|\Z)', original, re.M | re.S)
    assert block
    body, count = re.subn(r'(?m)^(    image:\s*)' + re.escape(before['api']['image']) + r'\s*$', lambda match: match.group(1) + image, block.group(2))
    assert count == 1
    updated = original[:block.start(2)] + body + original[block.end(2):]
    command = ['docker', 'compose', '-p', 'rubi-production', '-f', str(COMPOSE)]
    try:
        atomic(updated)
        run(command + ['config', '--quiet'])
        run(command + ['up', '-d', '--no-deps', '--no-build', '--pull', 'never', '--force-recreate', 'api', 'worker'])
        health()
        for attempt in range(30):
            try:
                integrations()
                break
            except Exception:
                if attempt == 29:
                    raise
                time.sleep(2)
        after = snapshot()
        for service in before:
            assert after[service]['envHash'] == before[service]['envHash'], service
            assert after[service]['mounts'] == before[service]['mounts'], service
            if service not in ['api', 'worker']:
                assert after[service]['id'] == before[service]['id'], service
        assert after['worker']['imageId'] == before['worker']['imageId']
        assert all(inspect(service)['RestartCount'] == 0 for service in ['api', 'worker'])
        active = json.loads(run(['docker', 'exec', 'rubi-production-api-1', 'node', '-e', probe]))
        result = {'stage': 'deployed', 'sourceCommit': args.source_commit, 'image': image,
                  'baseImage': before['api']['image'], 'at': datetime.datetime.now(datetime.timezone.utc).isoformat(),
                  'checks': validated['checks'], 'policy': active, 'workerNamespaceVerified': True,
                  'otherServicesPreserved': True, 'backupCreated': False}
        (WORK / 'deployed.json').write_text(json.dumps(result, indent=2))
        print(json.dumps(result))
    except BaseException:
        if COMPOSE.read_text() != updated:
            raise RuntimeError('Concurrent Compose change; automatic reversal paused')
        atomic(original)
        run(command + ['up', '-d', '--no-deps', '--no-build', '--pull', 'never', '--force-recreate', 'api', 'worker'])
        health()
        raise
