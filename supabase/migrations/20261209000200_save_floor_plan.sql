-- Saves a branch's whole floor plan in one transaction: table placement and the
-- list of plan items (replaced as a set). Runs as the caller, so RLS applies;
-- the explicit check gives a clear error instead of silently saving nothing.
create or replace function public.save_floor_plan(p_branch uuid, p_tables jsonb, p_elements jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_restaurant uuid;
begin
  select restaurant_id into v_restaurant from public.branches where id = p_branch;
  if v_restaurant is null or not app.has_permission(v_restaurant, 'tables.manage', p_branch) then
    raise exception 'forbidden';
  end if;
  if jsonb_typeof(p_tables) is distinct from 'array' or jsonb_typeof(p_elements) is distinct from 'array'
     or jsonb_array_length(p_tables) > 500 or jsonb_array_length(p_elements) > 300 then
    raise exception 'invalid_request' using detail = 'floor_plan';
  end if;

  update public.restaurant_tables t
     set pos_x = (e ->> 'x')::numeric,
         pos_y = (e ->> 'y')::numeric,
         shape = coalesce(e ->> 'shape', 'square'),
         rotation = coalesce((e ->> 'rotation')::smallint, 0)
    from jsonb_array_elements(p_tables) e
   where t.id = (e ->> 'id')::uuid and t.branch_id = p_branch;

  delete from public.floor_plan_elements where branch_id = p_branch;
  insert into public.floor_plan_elements
    (restaurant_id, branch_id, kind, label, x, y, width, height, rotation, sort_order)
  select v_restaurant, p_branch, a.e ->> 'kind', nullif(btrim(a.e ->> 'label'), ''),
         (a.e ->> 'x')::numeric, (a.e ->> 'y')::numeric, (a.e ->> 'width')::numeric, (a.e ->> 'height')::numeric,
         coalesce((a.e ->> 'rotation')::smallint, 0), (a.ord - 1)::int
    from jsonb_array_elements(p_elements) with ordinality as a(e, ord);
end;
$$;
revoke all on function public.save_floor_plan(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.save_floor_plan(uuid, jsonb, jsonb) to authenticated;
