#!/usr/bin/env python3
"""ER diyagramı: PostgreSQL 'naseq' şemasının katalogundan (information_schema + pg_constraint) Graphviz ile çizilir.
Kullanım: python3 build_erd.py <db> <çıktı.png>   (psql erişimi gerekir)"""
import json, subprocess, sys, html
db, out = sys.argv[1], sys.argv[2]
def psql(sql):
    r = subprocess.run(['su', 'postgres', '-c', f'psql -At -d {db} -c "{sql}"'], capture_output=True, text=True, check=True)
    return json.loads(r.stdout.strip())
cols = psql("""select json_agg(x) from (select c.table_name t, c.column_name n, c.ordinal_position o, c.is_nullable nn,
  case when c.data_type='USER-DEFINED' then c.udt_name when c.data_type='character varying' then 'varchar' when c.data_type='timestamp with time zone' then 'timestamptz'
       when c.data_type='integer' then 'integer' when c.data_type='smallint' then 'smallint' else c.data_type end ty
  from information_schema.columns c join information_schema.tables t on t.table_schema=c.table_schema and t.table_name=c.table_name
  where c.table_schema='naseq' and t.table_type='BASE TABLE' order by c.table_name, c.ordinal_position) x""")
cons = psql("""select json_agg(x) from (select conrelid::regclass::text t, contype k, conname nm,
  (select json_agg(a.attname order by u.ord) from unnest(conkey) with ordinality u(attnum,ord) join pg_attribute a on a.attrelid=conrelid and a.attnum=u.attnum) cl,
  confrelid::regclass::text rt,
  (select json_agg(a.attname order by u.ord) from unnest(confkey) with ordinality u(attnum,ord) join pg_attribute a on a.attrelid=confrelid and a.attnum=u.attnum) rc
  from pg_constraint where connamespace='naseq'::regnamespace and contype in ('p','u','f')) x""")
cmt = {r['t']: r['d'] for r in psql("select json_agg(x) from (select c.relname t, obj_description(c.oid) d from pg_class c where c.relnamespace='naseq'::regnamespace and c.relkind='r') x")}
cnt = {}
for t in sorted({c['t'] for c in cols}):
    cnt[t] = int(subprocess.run(['su', 'postgres', '-c', f'psql -At -d {db} -c "select count(*) from naseq.{t}"'], capture_output=True, text=True).stdout.strip())
strip = lambda s: s.replace('naseq.', '')
pk, uq, fk = {}, {}, []
for k in cons:
    t = strip(k['t'])
    if k['k'] == 'p': pk[t] = set(k['cl'])
    elif k['k'] == 'u': uq.setdefault(t, set()).update(k['cl'] if len(k['cl']) == 1 else [])
    else: fk.append((t, k['cl'][0], strip(k['rt']), k['rc'][0]))
fkc = {(t, c) for t, c, *_ in fk}
GROUPS = [('Katalog / Catalog', '#efe8dc', ['categories', 'products', 'product_colors', 'variants', 'media']),
          ('Siparişler ve ödeme / Orders & payments', '#f1e6e8', ['orders', 'order_items', 'payments', 'payment_events', 'exchange_rates']),
          ('Kullanıcılar ve güvenlik / Users & security', '#ece6f2', ['users', 'sessions', 'otp_codes', 'audit_log', 'security_log']),
          ('Sistem / System', '#e9e9e9', ['settings', 'schema_migrations'])]
E = lambda s: html.escape(str(s))
L = ['digraph G { rankdir=TB; newrank=true; graph [fontname="DejaVu Sans", fontsize=11, nodesep=0.55, ranksep=0.9, pad=0.4, labelloc=t, fontsize=26,',
     'label=<<B>NASEQ — Entity Relationship Diagram</B><BR/><FONT POINT-SIZE="14">PostgreSQL · 17 tables · PK = primary key · FK = foreign key · UQ = unique · ● NOT NULL · crow\'s foot = many · dashed = logical link (no FK constraint)</FONT>>];',
     'node [shape=plain, fontname="DejaVu Sans"]; edge [color="#5a5148", penwidth=1.3, arrowsize=0.9];']
for gi, (gname, color, tabs) in enumerate(GROUPS):
    L.append(f'subgraph cluster_{gi} {{ label=<<B>{E(gname)}</B>>; fontsize=16; style="rounded,filled"; fillcolor="{color}"; color="#bdb5a8";')
    for t in tabs:
        rows = []
        for c in [c for c in cols if c['t'] == t]:
            n = c['n']; flag = []
            if n in pk.get(t, ()): flag.append('PK')
            if (t, n) in fkc: flag.append('FK')
            if n in uq.get(t, ()): flag.append('UQ')
            weight = ' <B>' if 'PK' in flag else ' '
            end = '</B>' if 'PK' in flag else ''
            dot = ' ●' if c['nn'] == 'NO' else ''
            rows.append(f'<TR><TD ALIGN="LEFT" PORT="{n}"><FONT POINT-SIZE="9" COLOR="#7a2b3a">{E(" ".join(flag)) or "&nbsp;"}</FONT></TD><TD ALIGN="LEFT">{weight}{E(n)}{dot}{end}</TD><TD ALIGN="LEFT"><FONT COLOR="#777777" POINT-SIZE="10">{E(c["ty"])}</FONT></TD></TR>')
        desc = (cmt.get(t) or '')[:62]
        L.append(f'"{t}" [label=<<TABLE BORDER="1" CELLBORDER="0" CELLSPACING="0" CELLPADDING="3" BGCOLOR="white"><TR><TD COLSPAN="3" BGCOLOR="#1c1a18"><FONT COLOR="white"><B>{E(t)}</B> · {cnt[t]} rows</FONT></TD></TR><TR><TD COLSPAN="3" BGCOLOR="#f7f3ea" ALIGN="LEFT"><FONT POINT-SIZE="8">{E(desc)}</FONT></TD></TR>{"".join(rows)}</TABLE>>];')
    L.append('}')
for t, c, rt, rc in fk:
    nullable = next(x['nn'] for x in cols if x['t'] == t and x['n'] == c) == 'YES'
    L.append(f'"{t}":"{c}" -> "{rt}":"{rc}" [dir=both, arrowtail=crow, arrowhead={"teeodot" if nullable else "teetee"}];')
for t, c, rt, rc in [('order_items', 'product_id', 'products', 'id'), ('order_items', 'variant_id', 'variants', 'id'), ('audit_log', 'actor_id', 'users', 'id'), ('security_log', 'user_id', 'users', 'id')]:
    L.append(f'"{t}":"{c}" -> "{rt}":"{rc}" [style=dashed, dir=both, arrowtail=crow, arrowhead=teeodot, color="#8a8176"];')
L.append('}')
open('/tmp/erd.dot', 'w').write('\n'.join(L))
subprocess.run(['dot', '-Tpng', '-Gdpi=130', '/tmp/erd.dot', '-o', out], check=True)
print('ERD:', out, len(fk), 'FK,', len(cols), 'sütun')
