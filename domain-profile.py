"""Linux host only. Sign the site's fixed, removable Web Clip with its domain certificate."""
import base64
import datetime
import email.utils
import hashlib
import json
import os
from pathlib import Path
import plistlib
import re
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parent
if ROOT != Path("/etc/qingkong"):
    os.chdir(ROOT)
os.umask(0o077)


def run(*args, data=None, fds=()):
    return subprocess.run(args, input=data, pass_fds=fds, check=True, stdout=subprocess.PIPE).stdout


def credentials(host, pem_dir):
    directory = Path(pem_dir or '/etc/letsencrypt/live/' + host)
    if pem_dir or (directory / 'fullchain.pem').is_file():
        return (directory / 'fullchain.pem').read_bytes(), (directory / 'privkey.pem').read_bytes()
    edge = run('docker', 'compose', '-f', 'compose.yaml', '-f', 'compose.tls.yaml',
               'ps', '-q', 'edge').decode().strip()
    if not re.fullmatch('[0-9a-f]{12,64}', edge):
        raise ValueError('未找到运行中的 Traefik，请指定证书目录。')
    mounts = json.loads(run('docker', 'inspect', '--format', '{{json .Mounts}}', edge))
    store = next((Path(m['Source']) / 'acme.json' for m in mounts if m['Destination'] == '/acme'), None)
    if not store:
        raise ValueError('未找到 Traefik 证书卷。')
    records = json.loads(store.read_bytes())['le']['Certificates']
    for item in records or []:
        domain = item['domain']
        if host in [domain['main'], *(domain.get('sans') or [])]:
            return tuple(base64.b64decode(item[k], validate=True) for k in ('certificate', 'key'))
    raise ValueError('未找到该域名的证书，请检查域名和证书签发状态。')


def payload(host):
    env = {}
    if Path('.env').exists():
        for line in Path('.env').read_text().splitlines():
            name, _, value = line.partition('=')
            if name in ('TV_PUBLIC_URL', 'TV_DOMAIN'):
                env[name] = value.strip()
    base = env.get('TV_PUBLIC_URL') or 'https://' + env.get('TV_DOMAIN', '')
    if base.rstrip('/') != 'https://' + host:
        raise ValueError('请核对 .env 中的 TV_DOMAIN 或 TV_PUBLIC_URL。')
    identifier = '.'.join(reversed(host.split('.'))) + '.qingkong.webclip'
    icon = base64.b64encode(Path('public/touch.png').read_bytes()).decode()
    xml = ((ROOT / 'webclip.plist').read_text()
           .replace('@@SPACE@@', ' ').replace('@@BASE@@', 'https://' + host).replace('@@IDENTIFIER@@', identifier)
           .replace('@@ICON@@', icon).encode())
    config = plistlib.loads(xml)
    clip, = config['PayloadContent']
    if (config['PayloadType'] != 'Configuration' or config['PayloadRemovalDisallowed'] is not False
            or clip['PayloadType'] != 'com.apple.webClip.managed' or clip['IsRemovable'] is not True
            or clip['URL'] != 'https://' + host + '/' or clip['Icon'] != Path('public/touch.png').read_bytes()):
        raise ValueError('描述文件与站点不匹配，请检查 TV_DOMAIN 和 TV_PUBLIC_URL。')
    return xml


def sign(host, directory=None):
    if not re.fullmatch(r'(?:[a-z0-9][a-z0-9-]*\.)+[a-z]{2,63}', host):
        raise ValueError('只填 HTTPS 域名，不带协议、端口或路径。')
    xml = payload(host)
    fullchain, key = credentials(host, directory)
    certs = re.findall(b'-----BEGIN CERTIFICATE-----.*?-----END CERTIFICATE-----', fullchain, re.S)
    if not certs:
        raise ValueError('无法读取 PEM 证书。')
    def expiry(cert):
        date = run('openssl', 'x509', '-noout', '-enddate', data=cert).decode().split('=', 1)[1]
        return email.utils.parsedate_to_datetime(date)
    until = min(map(expiry, certs))
    if until <= datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(days=1):
        raise ValueError('证书即将到期，请先完成续期。')
    usage = run('openssl', 'x509', '-noout', '-ext', 'keyUsage', data=certs[0])
    if b'Digital Signature' not in usage:
        raise ValueError('域名证书不允许数字签名。')
    with tempfile.TemporaryDirectory() as tmp:
        leaf, chain = Path(tmp) / 'leaf.pem', Path(tmp) / 'chain.pem'
        leaf.write_bytes(certs[0])
        chain.write_bytes(b'\n'.join(certs[1:]))
        policy = ['-purpose', 'sslserver', '-verify_hostname', host]
        run('openssl', 'verify', *policy, *(['-untrusted', chain] if len(certs)>1 else []), leaf)
        # Key stays in anonymous memory, never in argv, Docker, or the project.
        fd = os.memfd_create('domain-key')
        with os.fdopen(fd, 'w+b') as secret:
            secret.write(key)
            secret.seek(0)
            cms = run('openssl', 'cms', '-sign', '-binary', '-nodetach', '-nosmimecap', '-md', 'sha256',
                      '-signer', leaf, '-inkey', '/proc/self/fd/'+str(fd), '-passin', 'pass:',
                      *(['-certfile', chain] if len(certs)>1 else []), '-outform', 'DER', data=xml, fds=(fd,))
        # Check integrity and domain trust; iOS evaluates profile trust separately.
        verified = run('openssl', 'cms', '-verify', '-binary', '-inform', 'DER', *policy, data=cms)
        if verified != xml:
            raise ValueError('CMS 内容校验失败。')
    out = Path('private/mobile/profile.json')
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=out.parent, mode='w', delete=False) as f:
        json.dump(dict(cms=base64.b64encode(cms).decode(), expires=until.isoformat(),
                       digest=hashlib.sha256(cms).hexdigest(), domain=host), f)
    os.replace(f.name, out)
    print('域名签名已发布', host, '证书链有效期至', until.isoformat())


if __name__ == '__main__':
    try:
        sign(*sys.argv[1:])
    except (OSError, ValueError, KeyError, TypeError, subprocess.CalledProcessError) as exc:
        sys.exit('签名失败，保留原文件。' + str(exc))
