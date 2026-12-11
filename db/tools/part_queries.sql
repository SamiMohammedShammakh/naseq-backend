
/* ---------------------------------------------------------------------------
   8) SORGULAR — her biri \echo ile başlar; tutarlar kuruştur, fn_money_try() TL gösterir
   --------------------------------------------------------------------------- */
\echo '\n=== Q1 | Son 5 sipariş: müşteri, kalem sayısı, adet (JOIN: orders, users, order_items) ==='
SELECT o.number, o.status, o.payment_method, fn_money_try(o.total) AS total, u.email AS customer,
       COUNT(oi.id) AS lines, SUM(oi.qty) AS units
FROM orders o
LEFT JOIN users u        ON u.id = o.user_id
JOIN order_items oi      ON oi.order_id = o.id
GROUP BY o.id, u.email
ORDER BY o.created_at DESC, o.id DESC
LIMIT 5;

\echo '\n=== Q2 | Kategori bazında ciro (iptal edilenler hariç) (JOIN x4 + GROUP BY) ==='
SELECT c.slug AS category, COUNT(DISTINCT o.id) AS orders, SUM(oi.qty) AS units,
       fn_money_try(SUM(oi.qty::BIGINT * oi.unit_price)) AS revenue
FROM order_items oi
JOIN orders o     ON o.id = oi.order_id AND o.status <> 'cancelled'
JOIN products p   ON p.id = oi.product_id
JOIN categories c ON c.id = p.category_id
GROUP BY c.id
ORDER BY SUM(oi.qty::BIGINT * oi.unit_price) DESC;

\echo '\n=== Q3 | Stok değeri kategori bazında; 20 adetten fazla stoklu kategoriler (GROUP BY + HAVING) ==='
SELECT c.slug AS category, COUNT(DISTINCT p.id) AS products, SUM(v.stock) AS stock_units,
       fn_money_try(SUM(v.stock::BIGINT * COALESCE(pc.price, p.price))) AS stock_value
FROM categories c
JOIN products p        ON p.category_id = c.id
JOIN variants v        ON v.product_id = p.id
JOIN product_colors pc ON pc.id = v.color_id
GROUP BY c.id
HAVING SUM(v.stock) > 20
ORDER BY SUM(v.stock) DESC;

\echo '\n=== Q4 | Günlük satış, kümülatif toplam ve önceki güne göre fark (CTE + SUM OVER + LAG) ==='
WITH daily AS (
  SELECT created_at::date AS day, SUM(total) AS total
  FROM orders WHERE status <> 'cancelled'
  GROUP BY 1
)
SELECT day, fn_money_try(total) AS day_total,
       fn_money_try(SUM(total) OVER (ORDER BY day)) AS running_total,
       fn_money_try(total - LAG(total) OVER (ORDER BY day)) AS change_vs_prev
FROM daily ORDER BY day;

\echo '\n=== Q5 | Her kategoride satılan adede göre ürün sıralaması (DENSE_RANK ... PARTITION BY) ==='
SELECT c.slug AS category, p.slug AS product, COALESCE(SUM(oi.qty), 0) AS units_sold,
       DENSE_RANK() OVER (PARTITION BY c.id ORDER BY COALESCE(SUM(oi.qty), 0) DESC) AS rank_in_category
FROM products p
JOIN categories c ON c.id = p.category_id
LEFT JOIN order_items oi ON oi.product_id = p.id
LEFT JOIN orders o ON o.id = oi.order_id AND o.status <> 'cancelled'
WHERE p.status = 'published'
GROUP BY c.id, p.id
ORDER BY c.sort, rank_in_category, p.slug;

\echo '\n=== Q6 | Hiç satılmamış yayındaki ürünler (ilişkili alt sorgu: NOT EXISTS) ==='
SELECT p.slug, fn_money_try(p.price) AS price
FROM products p
WHERE p.status = 'published'
  AND NOT EXISTS (SELECT 1 FROM order_items oi JOIN orders o ON o.id = oi.order_id
                  WHERE oi.product_id = p.id AND o.status <> 'cancelled')
ORDER BY p.slug;

\echo '\n=== Q7 | Ortalama sipariş tutarının üzerindeki siparişler (skaler alt sorgu) ==='
SELECT number, status, fn_money_try(total) AS total,
       fn_money_try((SELECT AVG(total)::BIGINT FROM orders WHERE status <> 'cancelled')) AS average
FROM orders
WHERE status <> 'cancelled'
  AND total > (SELECT AVG(total) FROM orders WHERE status <> 'cancelled')
ORDER BY total DESC;

\echo '\n=== Q8 | Sipariş durumlarının dağılımı ve yüzdesi (CTE + COUNT/SUM OVER) ==='
WITH s AS (SELECT status, COUNT(*) AS n FROM orders GROUP BY status)
SELECT status, n, round(n * 100.0 / SUM(n) OVER (), 1) AS pct FROM s ORDER BY n DESC, status;

\echo '\n=== Q9 | Renk popülerliği: satılan adet ve pay (SUM OVER ()) ==='
SELECT oi.color, SUM(oi.qty) AS units,
       round(SUM(oi.qty) * 100.0 / SUM(SUM(oi.qty)) OVER (), 1) AS share_pct
FROM order_items oi JOIN orders o ON o.id = oi.order_id AND o.status <> 'cancelled'
GROUP BY oi.color ORDER BY units DESC, oi.color;

\echo '\n=== Q10 | Ödeme yöntemi ve ödeme durumuna göre siparişler (GROUP BY) ==='
SELECT payment_method, payment_status, COUNT(*) AS orders, fn_money_try(SUM(total)) AS total
FROM orders GROUP BY payment_method, payment_status ORDER BY payment_method, payment_status;

\echo '\n=== Q11 | Siparişler ve ödeme kayıtları (LEFT JOIN: ödeme kaydı olmayanlar da görünür) ==='
SELECT o.number, o.payment_method, p.provider, p.status AS payment_record_status
FROM orders o LEFT JOIN payments p ON p.order_id = o.id
ORDER BY o.id;

\echo '\n=== Q12 | Döviz kurları ve siparişlerin gösterim para birimi ==='
SELECT er.currency, er.rate_per_unit, er.source, to_timestamp(er.updated_at / 1000.0) AS updated,
       COUNT(o.id) AS orders_shown_in_currency
FROM exchange_rates er
LEFT JOIN orders o ON o.display_currency = er.currency
GROUP BY er.currency, er.rate_per_unit, er.source, er.updated_at
ORDER BY er.currency;

\echo '\n=== Q13 | Denetim kaydı: eylem bazında sayı (GROUP BY) ==='
SELECT action, COUNT(*) AS n, MIN(at)::date AS first_day FROM audit_log GROUP BY action ORDER BY n DESC, action;

\echo '\n=== Q14 | Görünümler: düşük stok (v_low_stock) ve sipariş kalem doğrulaması (v_order_summary) ==='
SELECT * FROM v_low_stock ORDER BY stock, product LIMIT 8;
SELECT number, lines, units, items_match_subtotal FROM v_order_summary ORDER BY id;

\echo '\n=== Q15 | Yürütme planı: katalog sorgusu (category_id, status, created_at) bileşik indeksini kullanabilir ==='
-- Not: tablo çok küçük olduğundan planlayıcı normalde sıralı tarama seçer; indeksin KULLANILABİLİRLİĞİNİ
-- göstermek için yalnızca bu işlemde enable_seqscan kapatılır.
BEGIN;
SET LOCAL enable_seqscan = off;
EXPLAIN (COSTS OFF)
SELECT id, slug FROM products WHERE category_id = 2 AND status = 'published' ORDER BY created_at DESC;
ROLLBACK;

/* ---------------------------------------------------------------------------
   9) CRUD ÖRNEKLERİ: SELECT / INSERT / UPDATE / DELETE (ROLLBACK ile; veri değişmez)
   --------------------------------------------------------------------------- */
\echo '\n=== 9 | CRUD örnekleri (categories) + bütünlük korumaları ==='
SELECT COUNT(*) AS categories_before FROM categories;
BEGIN;
INSERT INTO categories (slug, name, sort) VALUES ('test-kategori', 'Test Kategori', 99) RETURNING id, slug, name, sort;
SELECT id, slug, name, sort FROM categories WHERE slug = 'test-kategori';
UPDATE categories SET name = 'Test Kategori (güncel)', sort = 100 WHERE slug = 'test-kategori' RETURNING id, slug, name, sort;
DELETE FROM categories WHERE slug = 'test-kategori' RETURNING id, slug;

DO $$
BEGIN
  BEGIN                                    -- FOREIGN KEY: ürünü olan kategori silinemez
    DELETE FROM categories WHERE slug = 'shoes';
    RAISE NOTICE 'HATA: silme reddedilmeliydi';
  EXCEPTION WHEN foreign_key_violation THEN
    RAISE NOTICE 'FOREIGN KEY korumasi: urunu olan kategori silinemedi (shoes)';
  END;
  BEGIN                                    -- CHECK: negatif fiyat reddedilir
    INSERT INTO products (slug, category_id, name, price) VALUES ('x-negatif', 1, 'x', -1);
    RAISE NOTICE 'HATA: negatif fiyat reddedilmeliydi';
  EXCEPTION WHEN check_violation THEN
    RAISE NOTICE 'CHECK korumasi: negatif fiyat reddedildi';
  END;
  BEGIN                                    -- UNIQUE: ayni slug ikinci kez eklenemez
    INSERT INTO categories (slug, name) VALUES ('shoes', 'tekrar');
    RAISE NOTICE 'HATA: tekrar eden slug reddedilmeliydi';
  EXCEPTION WHEN unique_violation THEN
    RAISE NOTICE 'UNIQUE korumasi: tekrar eden slug reddedildi';
  END;
  BEGIN                                    -- Stok koruma tetikleyicisi
    UPDATE variants SET stock = stock - 1000 WHERE id = (SELECT MIN(id) FROM variants);
    RAISE NOTICE 'HATA: stok negatife dusmemeliydi';
  EXCEPTION WHEN check_violation THEN
    RAISE NOTICE 'Stok koruma tetikleyicisi: stok negatife dusurulemedi';
  END;
END $$;
ROLLBACK;
SELECT COUNT(*) AS categories_after_rollback FROM categories;

\echo '\n=== Tablo özeti (gerçek satır sayıları) ==='
SELECT t.table_name, (xpath('/row/n/text()', query_to_xml(format('SELECT COUNT(*) AS n FROM naseq.%I', t.table_name), FALSE, TRUE, '')))[1]::text::int AS row_count
FROM information_schema.tables t
WHERE t.table_schema = 'naseq' AND t.table_type = 'BASE TABLE'
ORDER BY t.table_name;
