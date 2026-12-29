-- DEMO rows with unreachable numbers, to test matching. Delete before launch:
--   delete from technicians where consent_method = 'demo_placeholder';
-- Add a real shop ONLY after the owner agrees to public listing.
insert into technicians (name, shop_name, phone, address, postal_code, latitude, longitude,
  categories, specialties, working_hours, consent_verified, consent_date, consent_method)
select 'Demo', 'DEMO ' || s.shop, s.phone, 'Placeholder address', '500001', 17.3850, 78.4867,
  s.cats::item_category[], s.spec,
  '{"mon":[["10:00","20:00"]],"tue":[["10:00","20:00"]],"wed":[["10:00","20:00"]],"thu":[["10:00","20:00"]],"fri":[["10:00","20:00"]],"sat":[["10:00","14:00"],["15:00","20:00"]],"sun":[]}'::jsonb,
  true, now(), 'demo_placeholder'
from (values
  ('Zip and Bag Works', '+910000000001', '{bags_luggage,clothing_textile}', array['zippers','straps']),
  ('Cobbler', '+910000000002', '{footwear,bags_luggage}', array['soles','stitching']),
  ('Tailor', '+910000000003', '{clothing_textile}', array['alterations','patching']),
  ('Appliance Service', '+910000000004', '{home_appliance}', array['mixers','fans']),
  ('Mobile Repair', '+910000000005', '{mobile_computer,electronics}', array['screens','charging ports'])
) as s(shop, phone, cats, spec);
