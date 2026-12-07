-- Performance: evaluate auth.uid() once per query instead of once per row
-- (Supabase advisor auth_rls_initplan). Policy logic is unchanged.

alter policy notification_reads_insert on public.notification_reads
  with check ((user_id = (select auth.uid())) AND (EXISTS ( SELECT 1
   FROM public.notifications n
  WHERE (n.id = notification_reads.notification_id))));

alter policy notification_reads_select on public.notification_reads
  using (user_id = (select auth.uid()));

alter policy notifications_select on public.notifications
  using ((recipient_user_id = (select auth.uid())) OR ((audience_permission IS NOT NULL) AND app.has_permission(restaurant_id, audience_permission, branch_id)));

alter policy platform_admins_select on public.platform_admins
  using ((user_id = (select auth.uid())) OR app.is_platform_admin());

alter policy profiles_select on public.profiles
  using ((id = (select auth.uid())) OR app.is_platform_admin());

alter policy profiles_update on public.profiles
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

alter policy restaurants_select on public.restaurants
  using (app.is_member(id) OR (owner_user_id = (select auth.uid())) OR app.is_platform_admin());

alter policy staff_memberships_select on public.staff_memberships
  using ((user_id = (select auth.uid())) OR app.has_permission(restaurant_id, 'staff.view'::text, branch_id) OR app.is_platform_admin());

alter policy staff_shifts_insert on public.staff_shifts
  with check ((user_id = (select auth.uid())) AND app.is_member(restaurant_id, branch_id));

alter policy staff_shifts_select on public.staff_shifts
  using ((user_id = (select auth.uid())) OR app.has_permission(restaurant_id, 'staff.view'::text, branch_id) OR app.is_platform_admin());

alter policy staff_shifts_update on public.staff_shifts
  using ((user_id = (select auth.uid())) OR app.has_permission(restaurant_id, 'staff.manage'::text, branch_id))
  with check ((user_id = (select auth.uid())) OR app.has_permission(restaurant_id, 'staff.manage'::text, branch_id));

alter policy stock_movements_insert_manual on public.stock_movements
  with check ((movement_type = ANY (ARRAY['opening'::stock_movement_type, 'adjustment'::stock_movement_type, 'wastage'::stock_movement_type])) AND (created_by = (select auth.uid())) AND app.has_permission(restaurant_id, 'inventory.manage'::text, branch_id));

alter policy support_tickets_insert on public.support_tickets
  with check ((opened_by = (select auth.uid())) AND app.has_permission(restaurant_id, 'settings.manage'::text));

