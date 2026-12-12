-- 20261212090000_bilingual_names.sql
-- Missions and redemption gifts had one name, usually Chinese, so English readers saw Chinese.
-- Optional English name and description columns; readers fall back to the original when blank.

alter table public.missions
  add column if not exists title_en text,
  add column if not exists description_en text;

alter table public.redemption_gifts
  add column if not exists name_en text,
  add column if not exists description_en text;

-- Brands edit missions through PostgREST with a column-scoped UPDATE grant
-- (20260805120000_review_hardening); the English copy belongs to the same authoring surface.
grant update (title_en, description_en) on public.missions to authenticated;
