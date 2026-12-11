-- One-off content update (not a schema migration): Academy copy uses Chinese terms instead of
-- Brief, Reels and XP in the Chinese fields. Run by hand against a database seeded by
-- 0028_academy_content.sql, the same way that seed is applied (raw SQL).
-- Brief → 簡報, Reels → 短片, XP → 經驗值. English fields (title_en, excerpt_en, body_en,
-- *_en metadata) are left alone. Each statement only rewrites exact phrases from the
-- 0028 seed, so it is safe to run twice and leaves staff-edited text that no longer
-- contains those phrases unchanged.

-- Levels guide and submission guide: XP → 經驗值.
update public.academy_content
set body_zh = regexp_replace(replace(body_zh, '經驗值（XP）', '經驗值'), '\s*XP\s*', '經驗值', 'g'),
    updated_at = now()
where slug in ('leveling', 'submission') and body_zh ~ 'XP';

-- Track a3 (Instagram Reels growth): Reels → 短片.
update public.academy_content
set title_zh = replace(title_zh, 'Instagram Reels 增長術', 'Instagram 短片增長術'),
    excerpt_zh = replace(excerpt_zh, '掌握Reels剪接技巧', '掌握短片剪接技巧'),
    metadata = case
      when metadata->>'teaser_zh' like '%Reels%'
        then jsonb_set(metadata, '{teaser_zh}', to_jsonb(replace(metadata->>'teaser_zh', '掌握 Reels 剪接技巧', '掌握短片剪接技巧')))
      else metadata end,
    updated_at = now()
where slug = 'a3'
  and (title_zh like '%Reels%' or excerpt_zh like '%Reels%' or metadata->>'teaser_zh' like '%Reels%');

-- Track a8 (brand brief and compliance): Brief → 簡報.
update public.academy_content
set excerpt_zh = replace(excerpt_zh, '解讀品牌Brief', '解讀品牌簡報'),
    metadata = case
      when metadata->>'teaser_zh' like '%Brief%'
        then jsonb_set(metadata, '{teaser_zh}', to_jsonb(replace(metadata->>'teaser_zh', '品牌 Brief', '品牌簡報')))
      else metadata end,
    updated_at = now()
where slug = 'a8'
  and (excerpt_zh like '%Brief%' or metadata->>'teaser_zh' like '%Brief%');

-- Retail playbook idea list (Chinese): 3支Reels → 3支短片.
update public.academy_content
set metadata = replace(metadata::text, '3支Reels', '3支短片')::jsonb,
    updated_at = now()
where slug = 'pb-retail' and metadata::text like '%3支Reels%';
