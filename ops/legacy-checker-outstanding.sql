-- The legacy checker cleanup cancelled linked rental bookings, not confirmed HOLD rows.
-- Only CT-* reserved journal records with a cancelled, unpaid booking are historical.
SELECT COUNT(*) AS n
FROM interop_holds h
LEFT JOIN rental_bookings b ON b.booking_id=h.booking_id
LEFT JOIN rental_booking_options p ON p.booking_id=h.booking_id
WHERE h.partner_id IN ('checker_a','checker_b')
AND (
  COALESCE(p.payment_status,'unpaid') <> 'unpaid'
  OR (b.booking_id IS NOT NULL AND b.status <> 'cancelled')
  OR (h.state='awaiting_payment' AND h.expires_at_ms > ?)
  OR (h.state='reserved' AND NOT (
      COALESCE(h.external_ref,'') LIKE 'CT-%'
      AND b.booking_id IS NOT NULL AND b.status='cancelled'
      AND COALESCE(p.payment_status,'unpaid')='unpaid'
  ))
  OR h.state NOT IN ('awaiting_payment','reserved','cancelled','expired')
);
