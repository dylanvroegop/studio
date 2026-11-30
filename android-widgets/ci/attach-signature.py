"""Attach the public signing block only to the exact unsigned APK that Calvora verified."""
import base64
import hashlib
import json
import struct
import sys
from pathlib import Path

source, response, output = map(Path, sys.argv[1:])
apk = source.read_bytes()
proof = json.loads(response.read_text())
if hashlib.sha256(apk).hexdigest() != proof["sha256"]:
    sys.exit("De handtekening hoort bij een andere APK.")
cd, end = proof["cd"], proof["end"]
assert apk[cd:cd+4] == b"PK\x01\x02" and apk[end:end+4] == b"PK\x05\x06"
block = base64.b64decode(proof["block"], validate=True)
tail = bytearray(apk[end:])
struct.pack_into("<I", tail, 16, cd + len(block))
output.write_bytes(apk[:cd] + block + apk[cd:end] + tail)
