
/* ---------------------------------------------------------------------------
   5) GÖRÜNÜMLER (VIEW)
   --------------------------------------------------------------------------- */
CREATE VIEW v_catalog AS                          -- yayındaki ürünler, kategori, renk sayısı ve toplam stok
SELECT p.id, p.slug, p.name, c.slug AS category, p.price, p.compare_price,
       COUNT(DISTINCT pc.id) AS colors, COALESCE(SUM(v.stock), 0) AS total_stock
FROM products p
JOIN categories c        ON c.id = p.category_id
LEFT JOIN product_colors pc ON pc.product_id = p.id
LEFT JOIN variants v     ON v.product_id = p.id AND v.color_id = pc.id
WHERE p.status = 'published'
GROUP BY p.id, c.slug;

CREATE VIEW v_order_summary AS                    -- sipariş başına kalem sayısı, adet ve doğrulama
SELECT o.id, o.number, o.status, o.payment_method, o.payment_status, o.total,
       COUNT(oi.id) AS lines, COALESCE(SUM(oi.qty), 0) AS units,
       (o.subtotal = fn_order_items_total(o.id)) AS items_match_subtotal
FROM orders o
LEFT JOIN order_items oi ON oi.order_id = o.id
GROUP BY o.id;

CREATE VIEW v_low_stock AS                        -- stoğu 3 ve altı olan SKU'lar
SELECT p.slug AS product, pc.name AS color, v.size, v.sku, v.stock
FROM variants v
JOIN products p        ON p.id = v.product_id
JOIN product_colors pc ON pc.id = v.color_id
WHERE v.stock <= 3 AND p.status = 'published';

/* ---------------------------------------------------------------------------
   6) İŞLEM (TRANSACTION) ÖRNEĞİ — sipariş oluşturma: stok kilidi + sipariş + kalem + stok düşümü
   Tek işlemde hepsi ya da hiçbiri (atomik). FOR UPDATE aynı SKU için eşzamanlı satışı sıraya koyar.
   --------------------------------------------------------------------------- */
\echo '\n=== 6 | İşlem örneği: sipariş oluşturma (stok önce / sonra) ==='
SELECT sku, stock AS stock_before FROM variants WHERE sku = (SELECT sku FROM variants WHERE stock >= 2 ORDER BY id LIMIT 1);

BEGIN;
DO $$
DECLARE v RECORD; oid INTEGER; q INTEGER := 2;
BEGIN
  SELECT va.id AS vid, va.sku, va.size, va.product_id, p.name AS pname, pc.name AS cname,
         COALESCE(pc.price, p.price) AS price
    INTO v
    FROM variants va
    JOIN products p        ON p.id = va.product_id
    JOIN product_colors pc ON pc.id = va.color_id
   WHERE va.stock >= q
   ORDER BY va.id LIMIT 1
     FOR UPDATE OF va;
  IF NOT FOUND THEN RAISE EXCEPTION 'Stok yetersiz'; END IF;

  INSERT INTO orders (number, user_id, email, name, phone, address, zone_id, subtotal, shipping, total,
                      currency, status, payment_method, payment_status, track_token)
  VALUES ('NSQ-TX-DEMO', (SELECT id FROM users WHERE email = 'sara@example.com'), 'sara@example.com',
          'Demo Müşteri', '+900000000000', '{"city":"İstanbul","district":"Kadıköy"}', 'istanbul',
          v.price * q, 0, v.price * q, 'TRY', 'confirmed', 'cod', 'unpaid', 'DEMO-TRACK-TX')
  RETURNING id INTO oid;

  INSERT INTO order_items (order_id, product_id, variant_id, name, color, size, sku, unit_price, qty)
  VALUES (oid, v.product_id, v.vid, v.pname, v.cname, v.size, v.sku, v.price, q);

  UPDATE variants SET stock = stock - q WHERE id = v.vid;
  RAISE NOTICE 'Sipariş % oluşturuldu: sku=% adet=%', 'NSQ-TX-DEMO', v.sku, q;
END $$;
COMMIT;
SELECT sku, stock AS stock_after FROM variants WHERE sku = (SELECT sku FROM order_items WHERE order_id = (SELECT id FROM orders WHERE number = 'NSQ-TX-DEMO'));

/* ---------------------------------------------------------------------------
   7) TETİKLEYİCİ GÖSTERİMİ
   --------------------------------------------------------------------------- */
\echo '\n=== 7 | Tetikleyici: durum değişince audit_log kaydı + updated_at yenilenmesi ==='
UPDATE orders SET status = 'processing' WHERE number = 'NSQ-TX-DEMO';
SELECT action, entity, details FROM audit_log WHERE action = 'order_status_changed' ORDER BY id DESC LIMIT 1;
SELECT number, status, (updated_at >= created_at) AS updated_at_refreshed FROM orders WHERE number = 'NSQ-TX-DEMO';
