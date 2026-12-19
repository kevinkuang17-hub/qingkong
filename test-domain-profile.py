"""Integration test with disposable TLS material, including a simulated Traefik store."""
import base64
import json
import os
from pathlib import Path
import plistlib
import shutil
import subprocess
import tempfile


def run(*args, ok=True, data=None):
    result = subprocess.run(args, capture_output=True, input=data)
    assert (result.returncode == 0) == ok, result.stderr
    return result.stdout


root = Path(__file__).resolve().parent
with tempfile.TemporaryDirectory() as tmp:
    os.chdir(tmp)
    for f in ['ios.mjs', 'domain-profile.py', 'webclip.plist']:
        shutil.copy(root / f, f)
    os.mkdir('public')
    shutil.copy(root / 'public/touch.png', 'public/')
    Path('.env').write_text('TV_DOMAIN=tv.example\n')
    run('openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'ca.key',
        '-out', 'ca.pem', '-days', '4', '-subj', '/CN=Test')
    run('openssl', 'req', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'privkey.pem',
        '-out', 'leaf.csr', '-subj', '/CN=tv.example')
    Path('ext').write_text('basicConstraints=CA:FALSE\nkeyUsage=digitalSignature\n'
                           'extendedKeyUsage=serverAuth\nsubjectAltName=DNS:tv.example\n')
    run('openssl', 'x509', '-req', '-in', 'leaf.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key',
        '-CAcreateserial', '-out', 'fullchain.pem', '-days', '3', '-extfile', 'ext')
    cmd = ['python3', '-I', 'domain-profile.py']
    run(*cmd, 'tv.example', tmp, ok=False)
    os.environ['SSL_CERT_FILE'] = tmp + '/ca.pem'
    run(*cmd, 'tv.example', tmp)
    Path('docker').write_text('''#!/bin/sh
if [ "$1" = compose ];then echo 0123456789ab;else
printf '[{"Destination":"/acme","Source":"%s"}]' "$PWD"
fi
''')
    Path('docker').chmod(0o700)
    os.environ['PATH'] = tmp + ':' + os.environ['PATH']
    def encoded(file):
        return base64.b64encode(Path(file).read_bytes()).decode()
    cert = {'domain': {'main': 'tv.example'}, 'certificate': encoded('fullchain.pem'), 'key': encoded('privkey.pem')}
    Path('acme.json').write_text(json.dumps({'le': {'Certificates': [cert]}}))
    run(*cmd, 'tv.example')
    previous = json.loads(Path('private/mobile/profile.json').read_bytes())
    run('openssl', 'x509', '-req', '-in', 'leaf.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key',
        '-set_serial', '9876', '-out', 'fullchain.pem', '-days', '2', '-extfile', 'ext')
    cert['certificate'] = encoded('fullchain.pem')
    Path('acme.json').write_text(json.dumps({'le': {'Certificates': [cert]}}))
    run(*cmd, 'tv.example')
    good = Path('private/mobile/profile.json').read_bytes()
    assert json.loads(good)['digest'] != previous['digest']
    assert json.loads(good)['expires'] != previous['expires']
    cms = base64.b64decode(json.loads(good)['cms'])
    served = run('node', '--input-type=module', '-e',
                 'import {signedProfile} from "./ios.mjs";process.stdout.write(signedProfile("https://tv.example"))')
    assert cms == served
    xml = run('openssl', 'cms', '-verify', '-binary', '-purpose', 'sslserver', '-inform', 'DER', data=cms)
    clip, = plistlib.loads(xml)['PayloadContent']
    assert clip['URL'] == 'https://tv.example/' and clip['IsRemovable'] and clip['FullScreen']
    assert clip['PayloadType'] == 'com.apple.webClip.managed' and b'PRIVATE KEY' not in cms
    run(*cmd, 'wrong.example', tmp, ok=False)
    Path('.env').write_text('TV_DOMAIN=wrong.example\n')
    run(*cmd, 'wrong.example', tmp, ok=False)
    Path('.env').write_text('TV_DOMAIN=tv.example\n')
    os.replace('ca.key', 'privkey.pem')
    run(*cmd, 'tv.example', tmp, ok=False)
    assert Path('private/mobile/profile.json').read_bytes() == good
    print('Domain profile checks passed')
