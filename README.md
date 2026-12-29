# Fix Anything
1. Create a Supabase project. In the SQL editor run supabase/schema.sql, then supabase/seed.sql.
2. Get a Gemini key from Google AI Studio.
3. cp .env.example .env.local and fill it in.
4. npm install && npm run dev, then open http://localhost:3000
5. Test with postal code 500001 (demo shops).

## Before going public
- Delete demo rows; add real shops only with recorded consent.
- Add per-IP rate limiting and a privacy notice; delete old photos (e.g. after 30 days).
- Honour removal requests: set consent_withdrawn_at = now().

## Weekly data check (Phase 3)
select category, postal_code, count(*) from scan_logs
where not match_found and outcome in ('no_match','unsafe_no_match','manual')
group by 1,2 order by 3 desc;
