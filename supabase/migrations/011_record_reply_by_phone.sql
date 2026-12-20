-- =========================================================
-- 011: management records a nurse's reply taken by phone (owner decision, 20 Dec 2026)
-- Until the nurse app is live (and later, when a nurse calls instead of
-- tapping), management can mark an open offer as available / not available.
-- Same effect as the nurse answering in the app; the event notes it was by phone.
-- =========================================================
create or replace function record_offer_reply(p_offer uuid, p_available boolean)
returns void language plpgsql security definer set search_path = public as $$
declare o offers;
begin
  if not is_staff() then raise exception 'Only management can record a reply'; end if;
  select * into o from offers where id = p_offer for update;
  if o.id is null then raise exception 'Offer not found'; end if;
  if o.status <> 'sent' then raise exception 'الطلب ده مش مستني رد دلوقتي'; end if;
  update offers set status = case when p_available then 'accepted'::offer_status else 'declined'::offer_status end,
                    responded_at = now() where id = p_offer;
  update requests set status = case when p_available then 'nurse_accepted'::request_status else 'new'::request_status end
    where id = o.request_id;
  insert into visit_events (request_id, type, actor_id, note)
    values (o.request_id,
            case when p_available then 'nurse_accepted'::visit_event_type else 'nurse_declined'::visit_event_type end,
            auth.uid(), 'by_phone');
end $$;
revoke all on function record_offer_reply(uuid, boolean) from public, anon;
grant execute on function record_offer_reply(uuid, boolean) to authenticated, service_role;
