#!/bin/bash
# Run on the deployment host with a certificate approved for CMS signing.
set -euo pipefail
umask 077
cert=$(realpath "${1:?用法: ./sign-profile.sh 签名证书.pem 私钥.pem 中间证书链.pem}")
key=$(realpath "${2:?缺少签名私钥路径}")
chain=$(realpath "${3:?缺少中间证书链路径}")
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'rm -f "$tmp"/{input,output,verified}; rmdir "$tmp"' EXIT
openssl x509 -in "$cert" -checkend 86400 -noout
openssl verify -purpose smimesign -untrusted "$chain" "$cert"
js='import {webClip} from "./ios.mjs";import {baseURL} from "./directory.mjs";const xml=webClip(baseURL());if(!xml)throw Error("需要 HTTPS 站点");process.stdout.write(xml)'
if command -v node >/dev/null && node -e 'if(+process.versions.node.split(".")[0]<22)process.exit(1)';then
 node --input-type=module -e "$js" > "$tmp/input"
else
 docker compose exec -T app node --input-type=module -e "$js" > "$tmp/input"
fi
openssl cms -sign -binary -nodetach -nosmimecap -md sha256 -signer "$cert" -inkey "$key" -certfile "$chain" -in "$tmp/input" -outform DER -out "$tmp/output"
openssl cms -verify -binary -inform DER -in "$tmp/output" -out "$tmp/verified"
cmp "$tmp/input" "$tmp/verified"
mkdir -p private/mobile
python3 - "$tmp/output" "$cert" "$chain" <<'PY'
import sys,os,json,base64,hashlib,tempfile,subprocess,datetime,email.utils,re
data=open(sys.argv[1],'rb').read()
def expiry(pem):
    d=subprocess.check_output(['openssl','x509','-noout','-enddate'],input=pem).decode().split('=',1)[1]
    return email.utils.parsedate_to_datetime(d).astimezone(datetime.timezone.utc)
until=min(expiry(pem) for f in sys.argv[2:] for pem in re.findall(b'-----BEGIN CERTIFICATE-----.*?-----END CERTIFICATE-----',open(f,'rb').read(),re.S))
with tempfile.NamedTemporaryFile(dir='private/mobile',mode='w',delete=False) as out:
    json.dump(dict(cms=base64.b64encode(data).decode(),expires=until.isoformat(),digest=hashlib.sha256(data).hexdigest()),out)
os.replace(out.name,'private/mobile/profile.json')
print('已发布签名描述文件，有效期至',until)
PY
