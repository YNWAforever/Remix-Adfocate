-- READ ONLY. Shows whether each 20261223* proposal can be applied to this database.
-- 'ready'            the live function is the version the proposal was written from
-- 'already applied'  the proposal is live
-- 'STOP: ...'        the live function differs, so applying would change more than intended
with expected(proposal, fn, before_md5, after_md5) as (values
  ('assistant_lease',            'public.claim_assistant_request',  'eabb3f4c21ed53bd7f4b873cd0b5dd1c', '34a024ef6e291aeb9749606cc2d1cee6'),
  ('campaign_settlement_budget', 'public.settle_campaign',          'e6de1c7638712b2964f319f1468d6cf8', 'd6dcec9e6813f1b66a570ca627c2b144'),
  ('mission_deadline_hkt',       'private.join_mission',            '09a01a6f80a974b2a3e2522d4b005a25', '02c08fc12b3ccb075066997d6d5c6f53'),
  ('mission_deadline_hkt',       'public.apply_mission',            '321cea195bc1ae99e6dbcaa3cec588d5', '3e8f02eddb03675e57cfb21b51fb01fa'),
  ('mission_deadline_hkt',       'public.resubmit_mission',         '04f101988bf2fd9cdc857e3faa69c06d', 'bfdd9ba7b89d7e3dc5755c40cc177b13'),
  ('mission_deadline_hkt',       'private.create_mission_workflow', '6b4010e0b3797edf64172a2af7bbdfe1', '52549bd54a3acb34a446390872f6eb01'),
  ('mission_deadline_hkt',       'public.redeem_gift',              'b333e7e39566328f61213da21ad6a487', '6a2fc37892aa632fe72c11c25ae734d1')
), live as (
  select n.nspname || '.' || p.proname as fn, md5(replace(p.prosrc, E'\r\n', E'\n')) as body_md5
    from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
)
select e.proposal, e.fn,
       case when l.fn is null then 'STOP: function missing'
            when l.body_md5 = e.before_md5 then 'ready'
            when l.body_md5 = e.after_md5 then 'already applied'
            when l.body_md5 = '67ad25fc26a7fd1fc7621c40476413f7' then 'STOP: XP change 20261113090001 is live'
            else 'STOP: different version' end as result,
       l.body_md5 as live_md5
  from expected e left join live l using (fn)
 order by e.proposal, e.fn;
