-- =============================================================================
-- DineOS · 0011 · Staff invitation acceptance
-- An invited membership (status 'invited', invited_email set) is claimed by the
-- user whose CONFIRMED auth email matches. Called after sign-in.
-- =============================================================================

create or replace function public.accept_staff_invitations()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_count integer;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select lower(u.email) into v_email
  from auth.users u
  where u.id = v_uid and u.email_confirmed_at is not null;

  if v_email is null then
    return 0; -- unconfirmed email cannot claim invitations
  end if;

  update public.staff_memberships m
     set user_id = v_uid,
         status = 'active',
         activated_at = now(),
         invite_token_hash = null
   where m.status = 'invited'
     and lower(m.invited_email) = v_email
     and (m.invite_expires_at is null or m.invite_expires_at > now())
     and not exists (
       select 1 from public.staff_memberships x
       where x.restaurant_id = m.restaurant_id and x.user_id = v_uid
         and coalesce(x.branch_id, '00000000-0000-0000-0000-000000000000'::uuid)
           = coalesce(m.branch_id, '00000000-0000-0000-0000-000000000000'::uuid)
     );
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.accept_staff_invitations() from public, anon;
grant execute on function public.accept_staff_invitations() to authenticated;
