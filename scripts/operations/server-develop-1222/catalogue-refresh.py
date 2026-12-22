#!/usr/bin/env python3
"""Rebuild only the translation bundles on already validated candidate images."""

import fcntl
import hashlib
import json
import os
import shutil
import subprocess
import tarfile
from pathlib import Path

WORK = Path('/opt/rubi/server-develop-47642687c-1222')
PARENT = 'rubi-production:develop-47642687c-1222'
os.umask(0o077)
assert Path(__file__).resolve().parent == WORK


def run(args, **kwargs):
    kwargs.setdefault('timeout', 2400)
    return subprocess.run(args, check=True, **kwargs)


with Path('/opt/rubi/avina-deploy.lock').open('a') as lock:
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    patch = json.loads((WORK / 'catalogue-patch.json').read_text())
    record = json.loads((WORK / 'build-verified.json').read_text())
    assert record['revision'] == patch['parent']
    assert hashlib.file_digest((WORK / patch['archive']).open('rb'), 'sha256').hexdigest() == patch['archiveHash']
    expected = {'WORK_ASSIGNMENTS.md', 'apps/web/src/i18n/en-overrides.json', 'apps/api/src/common/i18n/en-catalog.json'}
    assert set(patch['files']) == expected
    context = WORK / 'catalogue-context'
    context.mkdir(mode=0o700, exist_ok=True)
    with tarfile.open(WORK / patch['archive']) as archive:
        for name, digest in patch['files'].items():
            member = archive.getmember(name)
            assert member.isfile()
            data = archive.extractfile(member).read().replace(b'\r\n', b'\n')
            assert hashlib.sha256(data).hexdigest() == digest
            for root in [context / 'overlay/workspace', WORK / 'context/release']:
                target = root / name
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(data)
            record['sourceHashes'][name] = digest
    api_catalogue = context / 'overlay/workspace/apps/api/src/common/i18n/en-catalog.json'
    dist = context / 'overlay/workspace/apps/api/dist/common/i18n/en-catalog.json'
    dist.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(api_catalogue, dist)
    static_source = WORK / 'context/previous-static'
    static_target = context / 'overlay/tmp/previous-static'
    if not static_target.exists():
        shutil.copytree(static_source, static_target, copy_function=os.link)
    else:
        assert all(os.path.samefile(source, static_target / source.relative_to(static_source)) for source in static_source.rglob('*') if source.is_file())
    revision = patch['target']
    image = 'rubi-production:develop-' + revision[:9] + '-1222'
    label = 'LABEL rubi.develop-revision="' + revision + '" rubi.source-revision="' + revision + '"\n'
    files = {
        'API.Dockerfile': 'FROM ' + PARENT + '\nCOPY overlay/workspace/ /workspace/\n' + label,
        'Worker.Dockerfile': 'FROM ' + PARENT + '-worker-candidate\n' + label,
        'Web.Dockerfile': 'FROM ' + PARENT + '-web-candidate\nCOPY overlay/ /\n'
        + 'RUN rm -rf /workspace/apps/web/.next && cd /workspace && NEXT_PUBLIC_API_BASE_URL=https://avinaofficial.ir/api/v1 NEXT_PUBLIC_CALL_CENTER_POPUPS_ENABLED=true NEXT_PUBLIC_CALL_CENTER_OUTBOUND_POPUPS_ENABLED=true NEXT_PUBLIC_ASSISTANT_AGENT_ENABLED=true NEXT_TELEMETRY_DISABLED=1 NODE_OPTIONS=--max-old-space-size=2560 node apps/web/node_modules/next/dist/bin/next build apps/web --webpack && cp -an /tmp/previous-static/. apps/web/.next/static/ && rm -rf /tmp/previous-static apps/web/.next/cache\n' + label,
    }
    tags = {'API.Dockerfile': image, 'Worker.Dockerfile': image + '-worker-candidate', 'Web.Dockerfile': image + '-web-candidate'}
    for name, contents in files.items():
        (context / name).write_text(contents)
        with (WORK / ('catalogue-' + name + '.log')).open('w') as log:
            run(['docker', 'build', '--network', 'none', '-f', str(context / name), '-t', tags[name], str(context)], stdout=log, stderr=subprocess.STDOUT)
        print('CATALOGUE_IMAGE_READY ' + tags[name], flush=True)
    record.update(revision=revision, image=image, serviceImages={'web': image + '-web-candidate', 'worker': image + '-worker-candidate'}, validationParent=patch['parent'])
    manifest = json.loads((WORK / 'inputs.json').read_text())
    manifest.update(target=revision, tree=patch['tree'], sourceArchiveRevision=patch['parent'], cataloguePatch=patch)
    (WORK / 'inputs.json').write_text(json.dumps(manifest, indent=2))
    (WORK / 'prepared.json').write_text(json.dumps(record, indent=2))
    (WORK / 'build-verified.json').write_text(json.dumps(record, indent=2))
    dockerfile = WORK / 'context/Dockerfile'
    dockerfile.write_text(dockerfile.read_text().replace(patch['parent'], revision))
    print('CATALOGUE_CANDIDATES_REBUILT', flush=True)
