"""`JSON.stringify(value, null, 1)` for the Python ports of the manifest scripts.

The tracked manifests are written by Node; their Python ports must give the
same bytes, so numbers follow JavaScript's Number-to-string rules (integral
values without a fraction, decimal notation from 1e-6 to 1e21, the shortest
round-trip digits) and non-ASCII text stays as it is.
"""
import json
import math
from decimal import Decimal


def number(x):
    if isinstance(x, bool):
        return 'true' if x else 'false'
    if isinstance(x, int):
        return str(x)
    if math.isnan(x) or math.isinf(x):
        return 'null'
    if x == 0:
        return '0'
    sign = '-' if x < 0 else ''
    d = Decimal(repr(abs(x))).normalize()
    _, digits, exp = d.as_tuple()
    s = ''.join(map(str, digits))
    k = len(s)
    n = exp + k  # value = 0.s x 10^n
    if k <= n <= 21:
        return sign + s + '0' * (n - k)
    if 0 < n <= 21:
        return sign + s[:n] + '.' + s[n:]
    if -6 < n <= 0:
        return sign + '0.' + '0' * (-n) + s
    e = n - 1
    mant = s[0] + ('.' + s[1:] if k > 1 else '')
    return f"{sign}{mant}e{'+' if e > 0 else '-'}{abs(e)}"


def stringify(v, indent=1, level=0):
    pad, inner = ' ' * (indent * level), ' ' * (indent * (level + 1))
    if isinstance(v, dict):
        if not v:
            return '{}'
        items = [f'{inner}{json.dumps(str(k), ensure_ascii=False)}: {stringify(x, indent, level + 1)}' for k, x in v.items()]
        return '{\n' + ',\n'.join(items) + '\n' + pad + '}'
    if isinstance(v, (list, tuple)):
        if not v:
            return '[]'
        return '[\n' + ',\n'.join(inner + stringify(x, indent, level + 1) for x in v) + '\n' + pad + ']'
    if v is None:
        return 'null'
    if isinstance(v, (bool, int, float)):
        return number(v)
    return json.dumps(v, ensure_ascii=False)
