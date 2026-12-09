-- =============================================================================
-- A paid bill answers the guest's bill request.
--
-- The table showed "Bill requested" for as long as the guest's bill request was
-- open, and paying the bill never closed it, so fully paid tables stayed orange
-- until someone closed the table. When the last outstanding bill of a table
-- session is paid, its open bill requests are marked completed and the table's
-- status is recalculated.
-- =============================================================================

create or replace function app.invoices_close_bill_requests() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.table_session_id is null
     or exists (
       select 1 from public.invoices i
       where i.table_session_id = new.table_session_id and i.status in ('issued', 'partially_paid')
     ) then
    return null;
  end if;
  update public.service_requests
     set status = 'completed',
         acknowledged_at = coalesce(acknowledged_at, now()),
         completed_by = auth.uid(),
         completed_at = now()
   where table_session_id = new.table_session_id and type = 'bill' and status in ('open', 'acknowledged');
  perform app.refresh_table_status(new.table_session_id);
  return null;
end;
$$;
revoke all on function app.invoices_close_bill_requests() from public, anon, authenticated;

drop trigger if exists invoices_close_bill_requests on public.invoices;
create trigger invoices_close_bill_requests
  after update of status on public.invoices
  for each row when (new.status = 'paid' and old.status is distinct from 'paid')
  execute function app.invoices_close_bill_requests();
