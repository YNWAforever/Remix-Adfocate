begin;

alter table public.campaign_participants
  add column final_approved_count bigint,
  add column final_avg_quality numeric;

create function private.stamp_campaign_publication()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.published_at := clock_timestamp();
  return new;
end;
$$;
revoke all on function private.stamp_campaign_publication() from public, anon, authenticated, service_role;

create trigger campaign_stamp_publication
  before update of status on public.campaigns
  for each row when (old.status = 'draft' and new.status = 'active')
  execute function private.stamp_campaign_publication();

create or replace function public.rank_campaign(p_campaign uuid)
returns table (creator_id uuid, rank int, approved bigint, avg_quality numeric)
language sql
stable
security definer
set search_path = public
as $$
  with campaign as (
    select id, workspace_id, starts_at, ends_at, status, published_at, settled_at, goal_target
      from public.campaigns where id = p_campaign
  ),
  historical_quality as (
    select s.creator_id, avg(s.quality_rating) as avg_quality
      from campaign cfg
      join public.campaign_participants p on p.campaign_id = cfg.id and p.workspace_id = cfg.workspace_id
      join public.mission_submissions s on s.creator_id = p.creator_id and s.workspace_id = cfg.workspace_id
      join public.campaign_missions cm
        on cm.campaign_id = cfg.id and cm.mission_id = s.mission_id
       and cm.added_at <= s.reviewed_at and (cm.removed_at is null or s.reviewed_at < cm.removed_at)
     where cfg.status = 'settled' and p.prize_rank is not null and p.final_avg_quality is null
       and s.status = 'approved' and s.reviewed_at <= cfg.settled_at
       and s.submitted_at >= cfg.starts_at and s.submitted_at < cfg.ends_at
     group by s.creator_id
  ),
  frozen as (
    select p.creator_id,
           p.prize_rank as standing,
           coalesce(p.final_approved_count, p.approved_count::bigint) as approved_count,
           coalesce(p.final_avg_quality, h.avg_quality, 0)::numeric as average_quality
      from campaign cfg
      join public.campaign_participants p
        on p.campaign_id = cfg.id and p.workspace_id = cfg.workspace_id
      left join historical_quality h on h.creator_id = p.creator_id
     where cfg.status = 'settled' and p.prize_rank is not null
  ),
  eligible as (
    select s.creator_id, s.reviewed_at, s.quality_rating, cfg.goal_target,
           row_number() over (partition by s.creator_id order by s.reviewed_at, s.id) as approval_number
      from public.mission_submissions s
      join campaign cfg on s.workspace_id = cfg.workspace_id
      join public.campaign_missions cm
        on cm.campaign_id = cfg.id
       and cm.mission_id = s.mission_id
       and cm.added_at <= s.reviewed_at
       and (cm.removed_at is null or s.reviewed_at < cm.removed_at)
     where s.status = 'approved'
       and cfg.status in ('active', 'closed')
       and (cfg.published_at is null or s.reviewed_at >= cfg.published_at)
       and s.submitted_at >= cfg.starts_at
       and s.submitted_at < cfg.ends_at
  ),
  counted as (
    select creator_id, count(*) as approved, coalesce(avg(quality_rating), 0) as avg_quality,
           min(reviewed_at) filter (where approval_number = goal_target) as goal_reached_at
      from eligible
     group by creator_id
  ),
  live as (
    select c.creator_id,
           row_number() over (
             order by c.approved desc,
                      c.avg_quality desc,
                      c.goal_reached_at asc nulls last,
                      c.creator_id asc
           )::int as standing,
           c.approved,
           c.avg_quality
      from counted c
  )
  select creator_id, standing, approved_count, average_quality from frozen
  union all
  select creator_id, standing, approved, avg_quality from live
   order by standing, creator_id;
$$;
revoke all on function public.rank_campaign(uuid) from public, anon, authenticated;
grant execute on function public.rank_campaign(uuid) to service_role;

create or replace function public.grant_campaign_completion_bonus(p_campaign uuid, p_creator uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_part   public.campaign_participants;
  v_ws     uuid;
  v_points int;
  v_xp     int;
  v_status text;
  v_title  text;
  v_slug   text;
  v_home   uuid;
  v_bal    int;
begin
  select workspace_id, completion_bonus_points, completion_bonus_xp, status, title, slug
    into v_ws, v_points, v_xp, v_status, v_title, v_slug
    from public.campaigns where id = p_campaign for share;
  if not found or v_status not in ('active', 'closed') then return; end if;

  select * into v_part from public.campaign_participants
    where campaign_id = p_campaign and creator_id = p_creator for update;
  if v_part.id is null or v_part.bonus_granted_at is not null then return; end if;
  if v_part.workspace_id <> v_ws then raise exception 'workspace_mismatch'; end if;

  select workspace_id into v_home from public.creators where id = p_creator;
  if v_home is null then raise exception 'creator % not found', p_creator; end if;

  if coalesce(v_points, 0) > 0 then
    insert into public.point_balances (creator_id, workspace_id, balance)
      values (p_creator, v_home, 0) on conflict (creator_id, workspace_id) do nothing;
    select balance into v_bal from public.point_balances
      where creator_id = p_creator and workspace_id = v_home for update;
    begin
      insert into public.point_transactions
        (creator_id, workspace_id, type, delta, balance_after, source_ref, description)
        values (p_creator, v_home, 'bonus', v_points, v_bal + v_points,
                'campaign_bonus:' || p_campaign || ':' || p_creator, '挑戰完成獎賞');
    exception when unique_violation then
      return;
    end;
    update public.point_balances set balance = balance + v_points, updated_at = now()
      where creator_id = p_creator and workspace_id = v_home;
  end if;

  if coalesce(v_xp, 0) > 0 then
    update public.creators set xp = xp + v_xp where id = p_creator;
  end if;

  update public.campaign_participants set bonus_granted_at = now() where id = v_part.id;

  begin
    insert into public.notifications (user_id, workspace_id, type, entity_type, entity_id, data)
      values (p_creator, v_ws, 'campaign_goal_reached', 'campaign', p_campaign,
              jsonb_build_object('campaign_title', coalesce(v_title, ''),
                                 'campaign_slug', coalesce(v_slug, ''),
                                 'points', coalesce(v_points, 0),
                                 'xp', coalesce(v_xp, 0)));
  exception when others then
    raise warning 'campaign_goal_reached notification failed for campaign % creator %', p_campaign, p_creator;
  end;
end;
$$;
revoke all on function public.grant_campaign_completion_bonus(uuid, uuid) from public, anon, authenticated;
grant execute on function public.grant_campaign_completion_bonus(uuid, uuid) to service_role;

create or replace function public.campaign_progress_on_approval()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_c record;
  v_part public.campaign_participants;
  v_approved_count integer;
begin
  if not (old.status is distinct from 'approved' and new.status = 'approved') then
    return new;
  end if;

  select c.id, c.workspace_id, c.starts_at, c.ends_at, c.published_at, c.goal_target, c.status, cm.added_at
    into v_c
    from public.campaign_missions cm
    join public.campaigns c on c.id = cm.campaign_id and c.workspace_id = cm.workspace_id
   where cm.mission_id = new.mission_id
     and cm.workspace_id = new.workspace_id
     and cm.removed_at is null
   for share of c;
  if v_c.id is null or v_c.status not in ('active', 'closed') then return new; end if;

  if new.reviewed_at is null or new.reviewed_at < v_c.added_at or new.reviewed_at < v_c.published_at
    or not (new.submitted_at >= v_c.starts_at and new.submitted_at < v_c.ends_at) then
    return new;
  end if;

  insert into public.campaign_participants (campaign_id, creator_id, workspace_id, approved_count)
    values (v_c.id, new.creator_id, v_c.workspace_id, 0)
    on conflict (campaign_id, creator_id) do nothing;
  select * into v_part from public.campaign_participants
    where campaign_id = v_c.id and creator_id = new.creator_id for update;

  select count(*) into v_approved_count
    from public.mission_submissions s
    join public.campaign_missions cm on cm.campaign_id = v_c.id
      and cm.workspace_id = s.workspace_id and cm.mission_id = s.mission_id
      and cm.added_at <= s.reviewed_at and (cm.removed_at is null or s.reviewed_at < cm.removed_at)
    where s.creator_id = new.creator_id and s.workspace_id = v_c.workspace_id
      and s.status = 'approved' and (v_c.published_at is null or s.reviewed_at >= v_c.published_at)
      and s.submitted_at >= v_c.starts_at and s.submitted_at < v_c.ends_at;

  update public.campaign_participants
     set approved_count = v_approved_count,
         last_approved_at = now(),
         first_approved_at = coalesce(first_approved_at, now()),
         goal_reached_at = case
           when v_part.bonus_granted_at is not null then v_part.goal_reached_at
           when v_approved_count >= v_c.goal_target then now()
           else null
         end
   where id = v_part.id
   returning * into v_part;

  if v_part.approved_count >= v_c.goal_target and v_part.bonus_granted_at is null then
    perform public.grant_campaign_completion_bonus(v_c.id, new.creator_id);
  end if;

  return new;
end;
$$;

create or replace function public.settle_campaign(p_campaign uuid)
returns public.campaigns
language plpgsql security definer set search_path = public
as $$
declare
  v_c        public.campaigns;
  v_tier     jsonb;
  v_prev_to  int := 0;
  v_row      record;
  v_home     uuid;
  v_pbal     int;
  v_ebal     numeric;
  v_bgt_bal  numeric;
  v_bgt_enf  boolean;
  v_cash     numeric;
  v_points   int;
  v_xp       int;
  v_ref      text;
begin
  select * into v_c from public.campaigns where id = p_campaign for update;
  if v_c.id is null then raise exception 'not_found'; end if;
  if v_c.settled_at is not null then return v_c; end if;
  if v_c.status <> 'closed' then raise exception 'wrong_state'; end if;

  for v_tier in select * from jsonb_array_elements(v_c.prize_tiers) loop
    if (v_tier->>'rank_from')::int < 1
       or (v_tier->>'rank_to')::int < (v_tier->>'rank_from')::int
       or (v_tier->>'rank_from')::int <= v_prev_to
       or coalesce((v_tier->>'cash')::numeric, 0) < 0
       or coalesce((v_tier->>'points')::int, 0) < 0
       or coalesce((v_tier->>'xp')::int, 0) < 0
    then raise exception 'invalid_prize_tiers'; end if;
    v_prev_to := (v_tier->>'rank_to')::int;
  end loop;

  for v_row in select * from public.rank_campaign(p_campaign) loop
    insert into public.campaign_participants (campaign_id, creator_id, workspace_id, approved_count)
      values (p_campaign, v_row.creator_id, v_c.workspace_id, v_row.approved)
      on conflict (campaign_id, creator_id) do nothing;
    update public.campaign_participants
       set prize_rank = v_row.rank, final_approved_count = v_row.approved, final_avg_quality = v_row.avg_quality
      where campaign_id = p_campaign and creator_id = v_row.creator_id and workspace_id = v_c.workspace_id;
  end loop;

  for v_tier in select * from jsonb_array_elements(v_c.prize_tiers) loop
    v_cash := coalesce((v_tier->>'cash')::numeric, 0);
    v_points := coalesce((v_tier->>'points')::int, 0);
    v_xp := coalesce((v_tier->>'xp')::int, 0);
    for v_row in
      select cp.id as part_id, cp.creator_id, cp.prize_rank
        from public.campaign_participants cp
       where cp.campaign_id = p_campaign
         and cp.prize_rank between (v_tier->>'rank_from')::int and (v_tier->>'rank_to')::int
         and cp.prize_granted_at is null
    loop
      v_ref := 'campaign_prize:' || p_campaign || ':' || v_row.creator_id;
      begin
        select workspace_id into v_home from public.creators where id = v_row.creator_id;

        if v_cash > 0 then
          select balance, enforced into v_bgt_bal, v_bgt_enf
            from public.workspace_budgets where workspace_id = v_c.workspace_id for update;
          if coalesce(v_bgt_enf, false) and coalesce(v_bgt_bal, 0) < v_cash then
            raise exception 'insufficient_budget';
          end if;
          if coalesce(v_bgt_enf, false) then
            update public.workspace_budgets set balance = balance - v_cash, updated_at = now()
              where workspace_id = v_c.workspace_id returning balance into v_bgt_bal;
            insert into public.workspace_budget_transactions
              (workspace_id, type, delta, balance_after, source_ref, description)
              values (v_c.workspace_id, 'debit', -v_cash, v_bgt_bal, v_ref, v_c.title);
          end if;
          insert into public.earnings_balances (creator_id, workspace_id, available)
            values (v_row.creator_id, v_home, 0) on conflict (creator_id, workspace_id) do nothing;
          select available into v_ebal from public.earnings_balances
            where creator_id = v_row.creator_id and workspace_id = v_home for update;
          insert into public.earnings_transactions
            (creator_id, workspace_id, type, amount, balance_after, source_ref, description)
            values (v_row.creator_id, v_home, 'earn', v_cash, v_ebal + v_cash, v_ref, v_c.title);
          update public.earnings_balances set available = available + v_cash, updated_at = now()
            where creator_id = v_row.creator_id and workspace_id = v_home;
        end if;

        if v_points > 0 then
          select balance, enforced into v_bgt_bal, v_bgt_enf
            from public.workspace_budgets where workspace_id = v_c.workspace_id for update;
          if coalesce(v_bgt_enf, false) and coalesce(v_bgt_bal, 0) <= 0 then
            raise exception 'insufficient_budget';
          end if;
          insert into public.point_balances (creator_id, workspace_id, balance)
            values (v_row.creator_id, v_home, 0) on conflict (creator_id, workspace_id) do nothing;
          select balance into v_pbal from public.point_balances
            where creator_id = v_row.creator_id and workspace_id = v_home for update;
          insert into public.point_transactions
            (creator_id, workspace_id, type, delta, balance_after, source_ref, description)
            values (v_row.creator_id, v_home, 'bonus', v_points, v_pbal + v_points, v_ref, v_c.title);
          update public.point_balances set balance = balance + v_points, updated_at = now()
            where creator_id = v_row.creator_id and workspace_id = v_home;
        end if;

        if v_xp > 0 then
          update public.creators set xp = xp + v_xp where id = v_row.creator_id;
        end if;

        update public.campaign_participants set prize_granted_at = now() where id = v_row.part_id;

        begin
          insert into public.notifications (user_id, workspace_id, type, entity_type, entity_id, data)
            values (v_row.creator_id, v_c.workspace_id, 'campaign_prize_awarded', 'campaign', p_campaign,
                    jsonb_build_object('campaign_title', coalesce(v_c.title, ''),
                                       'campaign_slug', coalesce(v_c.slug, ''),
                                       'rank', v_row.prize_rank, 'cash', v_cash,
                                       'points', v_points, 'xp', v_xp));
        exception when others then
          raise warning 'campaign_prize_awarded notification failed for campaign % creator %', p_campaign, v_row.creator_id;
        end;
      exception
        when unique_violation then null;
      end;
    end loop;
  end loop;

  update public.campaigns set status = 'settled', settled_at = now(), updated_at = now()
    where id = p_campaign returning * into v_c;
  return v_c;
end;
$$;
revoke all on function public.settle_campaign(uuid) from public, anon, authenticated;
grant execute on function public.settle_campaign(uuid) to service_role;

commit;
