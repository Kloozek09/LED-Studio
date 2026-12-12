"""LED Studio's HTTPS certificate and the separate, temporary key for the Twinkly Pro test.

A phone's browser lets a page use the camera only over a secure connection. The mobile view maps the lights with
the camera (mapview.js), so the server also answers on a secure port, with a certificate it makes for itself the
first time: there is no other kind for a machine on a home network, which has no public name for anyone to vouch
for. A browser cannot know such a certificate, so the first visit from each phone shows a warning to tap through;
after that the connection is encrypted like any other.

Only Python's own library is used, so the key and the certificate are built here: a 2048-bit RSA key and an X.509
certificate naming this machine's addresses on the home network, signed with its own key.
"""
import base64
import hashlib
import ipaddress
import json
import os
import secrets
import socket
import time

DAYS = 397                                  # well inside what phones accept of a certificate (Apple: 825 days at most)
SMALL = [p for p in range(3, 2000, 2) if all(p % q for q in range(3, int(p ** 0.5) + 1, 2))]


def _prime(bits):
    """A random prime of this many bits (Miller-Rabin: the chance of a wrong answer is far below one in 2^80)."""
    while True:
        n = secrets.randbits(bits) | (1 << (bits - 1)) | (1 << (bits - 2)) | 1
        if any(n % p == 0 for p in SMALL):
            continue
        d, r = n - 1, 0
        while d % 2 == 0:
            d, r = d // 2, r + 1
        for _ in range(40):
            x = pow(secrets.randbelow(n - 3) + 2, d, n)
            if x in (1, n - 1):
                continue
            for _ in range(r - 1):
                x = x * x % n
                if x == n - 1:
                    break
            else:
                break
        else:
            return n


def _der(tag, body):
    n = len(body)
    return bytes([tag]) + (bytes([n]) if n < 128 else bytes([0x80 | len(n.to_bytes((n.bit_length() + 7) // 8, "big"))]) + n.to_bytes((n.bit_length() + 7) // 8, "big")) + body


def _int(n):
    return _der(0x02, n.to_bytes(n.bit_length() // 8 + 1, "big"))


def _seq(*parts):
    return _der(0x30, b"".join(parts))


def _oid(dotted):
    parts = [int(p) for p in dotted.split(".")]
    body = bytes([40 * parts[0] + parts[1]])
    for p in parts[2:]:
        chunk = [p & 0x7F]
        while p > 0x7F:
            p >>= 7
            chunk.append(0x80 | (p & 0x7F))
        body += bytes(reversed(chunk))
    return _der(0x06, body)


def _pem(kind, der):
    text = base64.b64encode(der).decode("ascii")
    return "-----BEGIN %s-----\n%s\n-----END %s-----\n" % (kind, "\n".join(text[i:i + 64] for i in range(0, len(text), 64)), kind)


RSA_SIGNED = _seq(_oid("1.2.840.113549.1.1.11"), _der(0x05, b""))      # sha256WithRSAEncryption


def _rsa_key():
    e = 65537
    while True:
        p, q = _prime(1024), _prime(1024)
        n, phi = p * q, (p - 1) * (q - 1)
        if p != q and n.bit_length() == 2048 and phi % e:
            break
    return n, e, pow(e, -1, phi), p, q


def _public(n, e):
    return _seq(_seq(_oid("1.2.840.113549.1.1.1"), _der(0x05, b"")), _der(0x03, b"\x00" + _seq(_int(n), _int(e))))


def _sign(body, n, d):
    digest = bytes.fromhex("3031300d060960864801650304020105000420") + hashlib.sha256(body).digest()
    padded = b"\x00\x01" + b"\xff" * (256 - 3 - len(digest)) + b"\x00" + digest
    return pow(int.from_bytes(padded, "big"), d, n).to_bytes(256, "big")


def twinkly_start():
    """A single opening message. Never use the HTTPS key or keep the temporary private key."""
    n, e, d, _, _ = _rsa_key()
    nonce = secrets.token_bytes(8)
    # Three length-delimited protobuf fields seen on Plus. A 2048-bit RSA key with
    # exponent 65537 gives a 294-byte public key and a 256-byte signature.
    return b"\x0a\x08" + nonce + b"\x12\xa6\x02" + _public(n, e) + b"\x1a\x80\x02" + _sign(nonce, n, d)


def make(names, addresses):
    """(certificate, key), both as PEM text: for these host names and addresses, signed by its own key."""
    n, e, d, p, q = _rsa_key()
    key = _seq(_int(0), _int(n), _int(e), _int(d), _int(p), _int(q), _int(d % (p - 1)), _int(d % (q - 1)), _int(pow(q, -1, p)))
    name = _seq(_der(0x31, _seq(_oid("2.5.4.3"), _der(0x0C, b"LED Studio"))))
    now = time.time()
    when = lambda t: _der(0x17, time.strftime("%y%m%d%H%M%SZ", time.gmtime(t)).encode("ascii"))
    also = b"".join(_der(0x82, h.encode("ascii")) for h in names) + b"".join(_der(0x87, ipaddress.ip_address(a).packed) for a in addresses)
    extensions = _seq(
        _seq(_oid("2.5.29.17"), _der(0x04, _seq(also))),                                    # the names it is good for
        _seq(_oid("2.5.29.19"), _der(0x04, _seq())),                                        # not one that signs others
        _seq(_oid("2.5.29.15"), _der(0x04, _der(0x03, bytes([5, 0xA0])))),                  # for signing and key exchange
        _seq(_oid("2.5.29.37"), _der(0x04, _seq(_oid("1.3.6.1.5.5.7.3.1")))))               # for a server
    body = _seq(_der(0xA0, _int(2)), _int(secrets.randbits(63) | 1), RSA_SIGNED, name, _seq(when(now - 86400), when(now + DAYS * 86400)), name,
                _public(n, e), _der(0xA3, extensions))
    signature = _sign(body, n, d)
    return _pem("CERTIFICATE", _seq(body, RSA_SIGNED, _der(0x03, b"\x00" + signature))), _pem("RSA PRIVATE KEY", key)


def _home(address):
    return ipaddress.ip_address(address).is_private and not address.startswith("127.")


def main_address():
    """The address phones reach this machine at: the one its own traffic leaves by. None if it has none just now
    (no network), or if that is an address out on the internet."""
    try:
        probe = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            probe.connect(("192.0.2.1", 9))              # nothing is sent: this only asks which address would be used
            found = probe.getsockname()[0]
        finally:
            probe.close()
        return found if _home(found) else None
    except (OSError, ValueError):
        return None


def addresses():
    """Every address this machine has on a home network (never one out on the internet): the main one first, then
    the rest, which are mostly not for phones at all (a virtual machine's switch, a container's network, a VPN)."""
    main, found = main_address(), set()
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            found.add(info[4][0])
    except OSError:
        pass
    return ([main] if main else []) + sorted(a for a in found if _home(a) and a != main)


def context(folder):
    """What a secure port needs, from the certificate kept in `folder`. (context, the addresses it names, made afresh?)

    The certificate is made now if there is none, if it is about to run out, or if it does not name the address
    phones reach this machine at. Not for any other address the machine has or gains: a phone that has been told
    to go ahead in spite of the warning is told so for this one certificate, and is warned afresh by a new one. A
    computer with virtual machines, containers or a VPN has addresses that come and go (some change at every
    start), which no phone ever uses: making a new certificate for each of those brought the warning back for
    nothing."""
    cert, key, about = (os.path.join(folder, n) for n in ("certificate.pem", "key.pem", "certificate.json"))
    mine, main, fresh = addresses(), main_address(), False
    try:
        with open(about, encoding="utf-8") as f:
            said = json.load(f)
        good = (said["until"] - time.time() > 30 * 86400 and (main is None or main in said["addresses"])
                and os.path.exists(cert) and os.path.exists(key))
    except (OSError, ValueError, KeyError, TypeError):
        said, good = {}, False
    if not good:
        os.makedirs(folder, exist_ok=True)
        # (named: the addresses it has now, the main one first, then those the last certificate named, sixteen at most)
        named = []
        for a in mine + [a for a in (said.get("addresses") or []) if isinstance(a, str)]:
            if a not in named:
                named.append(a)
        named = named[:16]
        cert_text, key_text = make(["localhost"], ["127.0.0.1"] + named)
        with open(key, "w", encoding="ascii") as f:
            f.write(key_text)
        try:
            os.chmod(key, 0o600)                         # the key is this server's alone
        except OSError:
            pass
        with open(cert, "w", encoding="ascii") as f:
            f.write(cert_text)
        said = {"addresses": named, "until": time.time() + DAYS * 86400}
        with open(about, "w", encoding="utf-8") as f:
            json.dump(said, f)
        fresh = True
    import ssl
    made = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    made.minimum_version = ssl.TLSVersion.TLSv1_2
    made.load_cert_chain(cert, key)
    return made, said["addresses"], fresh
