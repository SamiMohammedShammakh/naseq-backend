#!/usr/bin/env python3
"""NASEQ_Database.sql üretici: gerçek SQLite veritabanından (server/db.js migration'ları ile kurulan şema)
örnek veriyi okur ve PostgreSQL dosyasına yazar. Gizli bilgiler yer tutucularla değiştirilir.
Kullanım: python3 build_pg_sql.py <demo.db> <çıktı.sql>"""
import sqlite3, sys, json, os
src, out = sys.argv[1], sys.argv[2]
HERE = os.path.dirname(os.path.abspath(__file__))
c = sqlite3.connect(src); c.row_factory = sqlite3.Row

TS = {  # TEXT datetime('now') -> TIMESTAMPTZ (UTC)
 'schema_migrations': {'applied_at'}, 'users': {'created_at'}, 'products': {'created_at', 'updated_at'}, 'media': {'created_at'},
 'orders': {'created_at', 'updated_at'}, 'payments': {'created_at', 'updated_at'}, 'payment_events': {'received_at'},
 'audit_log': {'at'}, 'security_log': {'at'}}
JSONC = {'users': {'permissions'}, 'products': {'pending'}, 'orders': {'address'}, 'audit_log': {'details'}, 'security_log': {'details'}}
ORDER = ['schema_migrations', 'categories', 'users', 'products', 'product_colors', 'variants', 'media', 'orders', 'order_items',
         'payments', 'payment_events', 'exchange_rates', 'audit_log', 'settings']
SKIP = {'sessions', 'otp_codes', 'security_log'}   # geçici/güvenlik tabloları: örnek veriye alınmaz
IDENT = ['categories', 'users', 'products', 'product_colors', 'variants', 'media', 'orders', 'order_items', 'payments', 'payment_events', 'audit_log', 'security_log', 'otp_codes']

def q(v): return "'" + str(v).replace("'", "''") + "'"
def lit(t, col, v):
    if v is None: return 'NULL'
    if col in TS.get(t, ()):
        return q(v) .replace("'", "'", 1)[:-1] + "+00'"
    if col in JSONC.get(t, ()):
        json.loads(v); return q(v)
    if isinstance(v, (int, float)): return str(v)
    return q(v)

parts = []
for t in ORDER:
    cols = [r[1] for r in c.execute(f'pragma table_info({t})')]
    rows = c.execute(f'select * from {t} order by 1').fetchall()
    if not rows: continue
    parts.append(f'\n-- {t} ({len(rows)} satır)')
    for r in rows:
        d = dict(zip(cols, r))
        if t == 'users':
            if d['password_hash']: d['password_hash'] = 'DEMO-YER-TUTUCU-GERCEK-PAROLA-OZETI-DEGIL'
            d['totp_secret'] = None
        if t == 'orders':
            d['track_token'] = f"DEMO-TAKIP-{d['id']}"; d['idempotency_key'] = None; d['request_hash'] = None
        if t == 'payments': d['intent_id'] = f"pi_demo_{d['id']}"
        if t == 'payment_events': d['event_id'] = f"evt_demo_{d['id']}"; d['intent_id'] = f"pi_demo_{d['id']}"
        vals = ', '.join(lit(t, k, d[k]) for k in cols)
        parts.append(f"INSERT INTO {t} ({', '.join(cols)}) VALUES ({vals});")
seq = ['\n-- kimlik (IDENTITY) sayaçlarını son id değerine ayarla']
for t in IDENT:
    seq.append(f"SELECT setval(pg_get_serial_sequence('naseq.{t}', 'id'), GREATEST((SELECT COALESCE(MAX(id), 1) FROM {t}), 1));")
data = ('\n/* ---------------------------------------------------------------------------\n   4) ÖRNEK VERİ — çalışan uygulamanın demo veritabanından alınmıştır (gizli bilgiler yer tutucu)\n'
        '   --------------------------------------------------------------------------- */\n' + '\n'.join(parts) + '\n' + '\n'.join(seq) + '\n')
sql = ''.join(open(os.path.join(HERE, f), encoding='utf-8').read() for f in ['part_ddl.sql']) + data + \
      open(os.path.join(HERE, 'part_views.sql'), encoding='utf-8').read() + open(os.path.join(HERE, 'part_queries.sql'), encoding='utf-8').read()
open(out, 'w', encoding='utf-8').write(sql)
print('yazıldı:', out, len(sql.split('\n')), 'satır')
