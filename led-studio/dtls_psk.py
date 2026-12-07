"""An encrypted UDP connection of the one kind a Hue bridge wants for streaming: DTLS 1.2 with a pre-shared key and
AES-128 in GCM mode (TLS_PSK_WITH_AES_128_GCM_SHA256). Python has no DTLS of its own, and LED Studio installs
nothing besides Python, so the little that is needed is written out here: AES, GCM, the TLS key derivation and
the DTLS handshake for this single cipher suite. It is a client only.

    link = Connection(address, 2100, identity=b"<the app key>", key=bytes.fromhex("<the client key>"))
    link.send(message)          # one datagram of application data
    link.close()

It is checked against OpenSSL (see the tests): the two must agree on every byte, or nothing gets through.
This protects a stream of colors on a home network. It has not been reviewed for anything more than that.
"""
import hashlib
import hmac
import os
import socket
import struct
import time

# ---------- AES-128, encryption only (GCM never decrypts with the block cipher) ----------

_SBOX = []


def _tables():
    """The S-box and the four combined round tables, worked out once."""
    p = q = 1
    box = [0] * 256
    while True:
        p = p ^ ((p << 1) & 0xFF) ^ (0x1B if p & 0x80 else 0)          # multiply p by 3
        q ^= q << 1
        q ^= q << 2
        q ^= q << 4
        q &= 0xFF
        if q & 0x80:
            q ^= 0x09                                                   # divide q by 3
        x = q ^ ((q << 1 | q >> 7) & 0xFF) ^ ((q << 2 | q >> 6) & 0xFF) ^ ((q << 3 | q >> 5) & 0xFF) ^ ((q << 4 | q >> 4) & 0xFF)
        box[p] = x ^ 0x63
        if p == 1:
            break
    box[0] = 0x63
    t0 = []
    for s in box:
        s2 = ((s << 1) ^ 0x1B) & 0xFF if s & 0x80 else s << 1
        t0.append((s2 << 24) | (s << 16) | (s << 8) | (s2 ^ s))
    rot = lambda w, n: ((w >> n) | (w << (32 - n))) & 0xFFFFFFFF
    return box, t0, [rot(w, 8) for w in t0], [rot(w, 16) for w in t0], [rot(w, 24) for w in t0]


_SBOX, _T0, _T1, _T2, _T3 = _tables()


class AES128:
    def __init__(self, key):
        if len(key) != 16:
            raise ValueError("The key must be 16 bytes.")
        w = list(struct.unpack(">4I", key))
        rcon = 1
        for i in range(4, 44):
            t = w[i - 1]
            if i % 4 == 0:
                t = ((t << 8) | (t >> 24)) & 0xFFFFFFFF
                t = (_SBOX[t >> 24] << 24) | (_SBOX[(t >> 16) & 255] << 16) | (_SBOX[(t >> 8) & 255] << 8) | _SBOX[t & 255]
                t ^= rcon << 24
                rcon = ((rcon << 1) ^ 0x1B) & 0xFF if rcon & 0x80 else rcon << 1
            w.append(w[i - 4] ^ t)
        self.w = w

    def encrypt(self, block):
        w = self.w
        a, b, c, d = struct.unpack(">4I", block)
        a ^= w[0]
        b ^= w[1]
        c ^= w[2]
        d ^= w[3]
        for r in range(4, 40, 4):
            a, b, c, d = (
                _T0[a >> 24] ^ _T1[(b >> 16) & 255] ^ _T2[(c >> 8) & 255] ^ _T3[d & 255] ^ w[r],
                _T0[b >> 24] ^ _T1[(c >> 16) & 255] ^ _T2[(d >> 8) & 255] ^ _T3[a & 255] ^ w[r + 1],
                _T0[c >> 24] ^ _T1[(d >> 16) & 255] ^ _T2[(a >> 8) & 255] ^ _T3[b & 255] ^ w[r + 2],
                _T0[d >> 24] ^ _T1[(a >> 16) & 255] ^ _T2[(b >> 8) & 255] ^ _T3[c & 255] ^ w[r + 3])
        s = _SBOX
        return struct.pack(
            ">4I",
            ((s[a >> 24] << 24) | (s[(b >> 16) & 255] << 16) | (s[(c >> 8) & 255] << 8) | s[d & 255]) ^ w[40],
            ((s[b >> 24] << 24) | (s[(c >> 16) & 255] << 16) | (s[(d >> 8) & 255] << 8) | s[a & 255]) ^ w[41],
            ((s[c >> 24] << 24) | (s[(d >> 16) & 255] << 16) | (s[(a >> 8) & 255] << 8) | s[b & 255]) ^ w[42],
            ((s[d >> 24] << 24) | (s[(a >> 16) & 255] << 16) | (s[(b >> 8) & 255] << 8) | s[c & 255]) ^ w[43])


# ---------- GCM ----------

class GCM:
    """AES-128-GCM with a 12-byte nonce and a 16-byte tag."""

    def __init__(self, key):
        self.aes = AES128(key)
        h = int.from_bytes(self.aes.encrypt(bytes(16)), "big")
        # For multiplying by H in the GCM field a byte at a time: table[i][b] is (b at byte i) times H.
        self.table = []
        v = h
        powers = []                                 # H times x^k for k = 0..127
        for _ in range(128):
            powers.append(v)
            v = (v >> 1) ^ (0xE1 << 120) if v & 1 else v >> 1
        for i in range(16):
            row = [0] * 256
            for b in range(1, 256):
                acc = 0
                for bit in range(8):
                    if b & (0x80 >> bit):
                        acc ^= powers[i * 8 + bit]
                row[b] = acc
            self.table.append(row)

    def _times_h(self, x):
        t = self.table
        acc = 0
        for i, b in enumerate(x.to_bytes(16, "big")):
            acc ^= t[i][b]
        return acc

    def _ghash(self, aad, text):
        y = 0
        for data in (aad, text):
            for i in range(0, len(data), 16):
                y = self._times_h(y ^ int.from_bytes(data[i:i + 16].ljust(16, b"\x00"), "big"))
        return self._times_h(y ^ ((len(aad) * 8) << 64 | (len(text) * 8)))

    def _stream(self, nonce, length):
        enc, out = self.aes.encrypt, []
        for counter in range(2, 2 + (length + 15) // 16):
            out.append(enc(nonce + counter.to_bytes(4, "big")))
        return b"".join(out)[:length]

    def seal(self, nonce, plain, aad):
        """Returns the ciphertext followed by its tag."""
        ks = self._stream(nonce, len(plain))
        text = bytes(a ^ b for a, b in zip(plain, ks))
        tag = self._ghash(aad, text) ^ int.from_bytes(self.aes.encrypt(nonce + b"\x00\x00\x00\x01"), "big")
        return text + tag.to_bytes(16, "big")

    def open(self, nonce, sealed, aad):
        """Returns the plaintext, or None if the tag does not match."""
        if len(sealed) < 16:
            return None
        text, tag = sealed[:-16], sealed[-16:]
        want = self._ghash(aad, text) ^ int.from_bytes(self.aes.encrypt(nonce + b"\x00\x00\x00\x01"), "big")
        if not hmac.compare_digest(want.to_bytes(16, "big"), tag):
            return None
        ks = self._stream(nonce, len(text))
        return bytes(a ^ b for a, b in zip(text, ks))


# ---------- the TLS 1.2 key derivation ----------

def prf(secret, label, seed, length):
    seed = label + seed
    out, a = b"", seed
    while len(out) < length:
        a = hmac.new(secret, a, hashlib.sha256).digest()
        out += hmac.new(secret, a + seed, hashlib.sha256).digest()
    return out[:length]


# ---------- DTLS 1.2, client side, PSK only ----------

VERSION = b"\xfe\xfd"                              # DTLS 1.2
SUITE = b"\x00\xa8"                                # TLS_PSK_WITH_AES_128_GCM_SHA256
CHANGE_CIPHER, ALERT, HANDSHAKE, DATA = 20, 21, 22, 23
CLIENT_HELLO, SERVER_HELLO, HELLO_VERIFY, SERVER_KEY_EXCHANGE, SERVER_HELLO_DONE, CLIENT_KEY_EXCHANGE, FINISHED = 1, 2, 3, 12, 14, 16, 20


class DTLSError(Exception):
    pass


class Connection:
    def __init__(self, host, port, identity, key, timeout=6.0):
        self.identity, self.psk = identity, key
        self.sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self.sock.connect((host, port))
        self.epoch, self.seq = 0, 0                 # for what this side sends
        self.out = self.inn = None                  # the GCM for each direction, once the keys are agreed
        self.out_iv = self.in_iv = b""
        self.open = False
        try:
            self._handshake(timeout)
        except Exception:
            self.sock.close()
            raise
        self.open = True

    # ----- records -----

    def _record(self, kind, body):
        number = struct.pack(">H", self.epoch) + self.seq.to_bytes(6, "big")
        self.seq += 1
        if self.epoch:
            nonce_tail = number                     # the 8 bytes sent with the record: epoch and sequence number
            aad = number + bytes([kind]) + VERSION + struct.pack(">H", len(body))
            body = nonce_tail + self.out.seal(self.out_iv + nonce_tail, body, aad)
        return bytes([kind]) + VERSION + number + struct.pack(">H", len(body)) + body

    def _records(self, datagram):
        """The records in one datagram, decrypted where they are encrypted: [(type, body)]."""
        found, at = [], 0
        while at + 13 <= len(datagram):
            kind = datagram[at]
            number = datagram[at + 3:at + 11]
            length = struct.unpack(">H", datagram[at + 11:at + 13])[0]
            body = datagram[at + 13:at + 13 + length]
            at += 13 + length
            if number[:2] != b"\x00\x00":
                if self.inn is None or len(body) < 24:
                    continue
                aad = number + bytes([kind]) + VERSION + struct.pack(">H", len(body) - 24)
                body = self.inn.open(self.in_iv + body[:8], body[8:], aad)
                if body is None:
                    continue                        # not from the other end, or damaged on the way: ignore it
            found.append((kind, body))
        return found

    # ----- the handshake -----

    def _message(self, kind, body, number):
        """One handshake message with its DTLS header (never split into pieces: they are all small)."""
        size = len(body).to_bytes(3, "big")
        return bytes([kind]) + size + struct.pack(">H", number) + b"\x00\x00\x00" + size + body

    def _hello(self, random, cookie):
        suites = SUITE + b"\x00\xff"                # ...and the marker that says this side knows about safe renegotiation
        return (VERSION + random + b"\x00" + bytes([len(cookie)]) + cookie
                + struct.pack(">H", len(suites)) + suites + b"\x01\x00")

    def _handshake(self, timeout):
        random = os.urandom(32)
        transcript = b""                            # every handshake message that counts towards the final check
        collected = {}                              # the server's handshake messages by their number, as they arrive
        pieces = {}                                 # ...and the pieces of the ones that came split up
        state = {"cookie": b"", "ccs": False, "done": None}

        def take(datagram):
            for kind, body in self._records(datagram):
                if kind == ALERT:
                    raise DTLSError("The other end refused the connection (alert %s)." % (body[1] if len(body) > 1 else "?"))
                if kind == CHANGE_CIPHER:
                    state["ccs"] = True
                elif kind == HANDSHAKE:
                    at = 0
                    while at + 12 <= len(body):
                        what = body[at]
                        total = int.from_bytes(body[at + 1:at + 4], "big")
                        number = struct.unpack(">H", body[at + 4:at + 6])[0]
                        offset = int.from_bytes(body[at + 6:at + 9], "big")
                        size = int.from_bytes(body[at + 9:at + 12], "big")
                        part = body[at + 12:at + 12 + size]
                        at += 12 + size
                        if total > 16384 or offset + size > total or len(part) != size or number > 16:
                            raise DTLSError("The other end sent something that makes no sense.")
                        buf = pieces.setdefault(number, [what, total, bytearray(total), set()])
                        if buf[1] != total:
                            raise DTLSError("The other end sent something that makes no sense.")
                        buf[2][offset:offset + size] = part
                        buf[3].update(range(offset, offset + size))
                        if len(buf[3]) >= total:
                            collected[number] = (what, bytes(buf[2]))

        def flight(datagrams, want, deadline, late="The other end did not answer in time."):
            """Sends, then waits until want() says the answer is complete; sends again if nothing comes."""
            wait = 1.0
            while True:
                for d in datagrams:
                    self.sock.send(d)
                until = min(deadline, time.monotonic() + wait)
                while time.monotonic() < until:
                    self.sock.settimeout(max(0.05, until - time.monotonic()))
                    try:
                        take(self.sock.recv(4096))
                    except socket.timeout:
                        break
                    except ConnectionError:
                        raise DTLSError("Nothing is listening for the connection at that address.")
                    if want():
                        return
                if time.monotonic() >= deadline:
                    raise DTLSError(late)
                wait = min(wait * 2, 4.0)

        deadline = time.monotonic() + timeout
        # 1. Hello. A server that is being careful answers with a cookie to send back, and the hello is sent again.
        hello = self._message(CLIENT_HELLO, self._hello(random, b""), 0)
        mine = 1                                    # the number of this side's next handshake message
        flight([self._record(HANDSHAKE, hello)], lambda: 0 in collected, deadline)
        first_server = 0
        if collected[0][0] == HELLO_VERIFY:
            body = collected.pop(0)[1]
            pieces.clear()
            cookie = body[3:3 + body[2]]
            hello = self._message(CLIENT_HELLO, self._hello(random, cookie), 1)
            mine = 2
            first_server = 1
            done = lambda: any(k == SERVER_HELLO_DONE for k, _ in collected.values())
            flight([self._record(HANDSHAKE, hello)], done, deadline)
        else:
            done = lambda: any(k == SERVER_HELLO_DONE for k, _ in collected.values())
            if not done():
                flight([], done, deadline)
        transcript += hello
        server_random = None
        last = max(collected)
        for number in range(first_server, last + 1):
            if number not in collected:
                raise DTLSError("Part of the other end's answer was lost.")
            kind, body = collected[number]
            transcript += self._message(kind, body, number)
            if kind == SERVER_HELLO:
                if body[:2] != VERSION:
                    raise DTLSError("The other end does not speak DTLS 1.2.")
                server_random = body[2:34]
                session = body[34]
                if body[35 + session:37 + session] != SUITE:
                    raise DTLSError("The other end chose a kind of encryption this program does not have.")
        if server_random is None:
            raise DTLSError("The other end's answer made no sense.")
        after_done = last + 1

        # 2. The keys, from the shared key and the two random numbers.
        n = struct.pack(">H", len(self.psk))
        master = prf(n + bytes(len(self.psk)) + n + self.psk, b"master secret", random + server_random, 48)
        block = prf(master, b"key expansion", server_random + random, 40)
        out, inn = GCM(block[0:16]), GCM(block[16:32])
        out_iv, in_iv = block[32:36], block[36:40]

        # 3. This side's key exchange (just the name of the key), the switch to encryption, and the final check.
        exchange = self._message(CLIENT_KEY_EXCHANGE, struct.pack(">H", len(self.identity)) + self.identity, mine)
        transcript += exchange
        first = self._record(HANDSHAKE, exchange) + self._record(CHANGE_CIPHER, b"\x01")
        self.epoch, self.seq, self.out, self.out_iv = 1, 0, out, out_iv
        self.inn, self.in_iv = inn, in_iv
        verify = prf(master, b"client finished", hashlib.sha256(transcript).digest(), 12)
        finished = self._message(FINISHED, verify, mine + 1)
        transcript += finished
        flight([first + self._record(HANDSHAKE, finished)],
               lambda: state["ccs"] and after_done in collected and collected[after_done][0] == FINISHED, deadline,
               late="The other end did not accept the key.")
        expect = prf(master, b"server finished", hashlib.sha256(transcript).digest(), 12)
        if not hmac.compare_digest(collected[after_done][1], expect):
            raise DTLSError("The other end does not have the same key.")
        self.sock.settimeout(None)

    # ----- afterwards -----

    def send(self, data):
        """Sends one datagram of application data."""
        if not self.open:
            raise DTLSError("The connection is closed.")
        self.sock.send(self._record(DATA, data))

    def close(self):
        if self.open:
            self.open = False
            try:
                self.sock.send(self._record(ALERT, b"\x01\x00"))        # "closing": so the other end stops at once
            except OSError:
                pass
        self.sock.close()
