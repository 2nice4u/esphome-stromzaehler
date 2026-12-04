"""Erzeugt ein gültiges SML-Testtelegramm (wie ein LK13BE) als sml.bin für test_universal.cpp."""
import struct

def tl(t, payload):            # TL-Header (Länge inkl. TL-Bytes), so viele TL-Bytes wie nötig (je 4 Bit Länge)
    k = 1
    while len(payload) + k >= 16 ** k:
        k += 1
    n = len(payload) + k
    nib = [(n >> (4 * (k - 1 - i))) & 0x0f for i in range(k)]
    out = bytes([(0x80 if k > 1 else 0) | (t << 4) | nib[0]])
    for i in range(1, k):
        out += bytes([(0x80 if i < k - 1 else 0) | nib[i]])
    return out + payload
def octet(b): return tl(0, b)
def u8(v): return tl(6, struct.pack('>B', v))
def u16(v): return tl(6, struct.pack('>H', v))
def u32(v): return tl(6, struct.pack('>I', v))
def u64(v): return tl(6, struct.pack('>Q', v))
def i8(v): return tl(5, struct.pack('>b', v))
def i32(v): return tl(5, struct.pack('>i', v))
def lst(*items): return bytes([0x70 | len(items)]) + b''.join(items)
EMPTY = b'\x01'

def crc_x25(data):
    crc = 0xffff
    for b in data:
        crc ^= b
        for _ in range(8):
            crc = (crc >> 1) ^ 0x8408 if crc & 1 else crc >> 1
    return crc ^ 0xffff

def entry(obis, unit, scaler, val):
    return lst(octet(bytes(obis)), EMPTY, EMPTY, u8(unit) if unit else EMPTY, i8(scaler), val, EMPTY)

def telegram(p_total, p1, p2, p3, e_in, server_id=b'\x0a\x01\x4c\x47\x5a\x00\x03\x12\x34\x56',
             p_unit=27, nur_unbekannt=False, escape=True):
    if nur_unbekannt:          # nur Codes, die keinem Sensor zugeordnet sind
        vals = lst(entry([1,0,96,50,1,1], 0, 0, u16(7)), entry([1,0,0,2,0,0], 0, 0, u16(3)))
    else:
        vals = lst(
            entry([1,0,1,8,0,255], 30, -1, u64(e_in)),
            entry([1,0,2,8,0,255], 30, -1, u64(19032345)),
            entry([1,0,16,7,0,255], p_unit, 0, i32(p_total)),
            entry([1,0,36,7,0,255], 27, 0, i32(p1)),
            entry([1,0,56,7,0,255], 27, 0, i32(p2)),
            entry([1,0,76,7,0,255], 27, 0, i32(p3)),
            entry([1,0,32,7,0,255], 35, -1, u16(2321)),
            entry([1,0,52,7,0,255], 35, -1, u16(2294)),
            entry([1,0,72,7,0,255], 35, -1, u16(2368)),
            entry([1,0,14,7,0,255], 44, -1, u16(500)),
        )
    body = lst(EMPTY, octet(server_id), EMPTY, EMPTY, vals, EMPTY, EMPTY)
    msg = lst(octet(b'\x00\x01'), u8(0), u8(0), lst(u16(0x0701), body), u16(0), b'\x00')
    if escape:                 # 1b1b1b1b in den Nutzdaten wird doppelt gesendet
        msg = msg.replace(b'\x1b' * 4, b'\x1b' * 8)
    f = b'\x1b\x1b\x1b\x1b\x01\x01\x01\x01' + msg
    pad = (-(len(f) + 8)) % 4
    f += b'\x00' * pad + b'\x1b\x1b\x1b\x1b\x1a' + bytes([pad])
    c = crc_x25(f)
    return f + bytes([c & 0xff, c >> 8])

if __name__ == '__main__':
    open('sml.bin', 'wb').write(telegram(1472, 412, -180, 1240, 84126789))
    # Server-ID mit 1b1b1b1b (Escape) und 20 Bytes lang (zweibytiges Längenfeld)
    open('sml_esc.bin', 'wb').write(telegram(1472, 412, -180, 1240, 84126789,
        server_id=b'\x0a\x01\x1b\x1b\x1b\x1b\x5a\x00\x03\x12\x34\x56\x78\x9a\xbc\xde\xf0\x11\x22\x33'))
    open('sml_einheit.bin', 'wb').write(telegram(1472, 412, -180, 1240, 84126789, p_unit=30))   # Leistung mit Wh
    open('sml_unbekannt.bin', 'wb').write(telegram(0, 0, 0, 0, 0, nur_unbekannt=True))
    print('sml.bin, sml_esc.bin, sml_einheit.bin, sml_unbekannt.bin geschrieben')
