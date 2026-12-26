-- 080: nurses and families deal only through the platform
--   The nurse app never carried the family's number, but a family may type one into the address, the diagnosis or a note.
--   Any phone number inside such text is hidden from the nurse. Management still sees the text as it was written.

create or replace function pg_temp.patch(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare src text := pg_get_functiondef(p_fn);
begin
  if position(p_from in src) = 0 then raise exception '%: anchor not found: %', p_fn, left(p_from, 60); end if;
  execute replace(src, p_from, p_to);
end $$;

-- a mobile however it is spaced (010 1234 5678, +20 10..., ٠١٠...), or any run of 8 to 15 digits (landlines, foreign numbers)
create or replace function no_phone(p_text text) returns text language sql immutable set search_path = public as $$
  select regexp_replace(p_text,
    '((\+|00|٠٠)?[2٢][ .-]?)?[0٠]?[1١][ .-]?[0125٠١٢٥]([ .-]?[0-9٠-٩]){8}(?![0-9٠-٩])|\+?[0-9٠-٩]{8,15}', '[رقم مخفي]', 'g')
$$;

select pg_temp.patch('my_visits(boolean)', 'p.full_name, p.age, p.gender', 'no_phone(p.full_name), p.age, p.gender');
select pg_temp.patch('my_visits(boolean)', 'p.diagnosis, p.allergies, p.address,', 'no_phone(p.diagnosis), no_phone(p.allergies), no_phone(p.address),');
select pg_temp.patch('my_visits(boolean)', 'r.admin_note', 'no_phone(r.admin_note)');
select pg_temp.patch('my_visits(boolean)', 'p.district', 'no_phone(p.district)');
select pg_temp.patch('my_offers()', 'p.diagnosis', 'no_phone(p.diagnosis)');
select pg_temp.patch('my_offers()', 'r.admin_note', 'no_phone(r.admin_note)');
select pg_temp.patch('my_offers()', 'p.district', 'no_phone(p.district)');
select pg_temp.patch('my_open_shifts()', 'p.district', 'no_phone(p.district)');
select pg_temp.patch('my_case(uuid)', '''history'', c.history,', '''history'', no_phone(c.history),');
select pg_temp.patch('my_case(uuid)', '''surgeries_note'', c.surgeries_note', '''surgeries_note'', no_phone(c.surgeries_note)');
select pg_temp.patch('my_patient_history(uuid)', 'sr.notes', 'no_phone(sr.notes)');
select pg_temp.patch('my_patient_history(uuid)', 'h.next_nurse_todo', 'no_phone(h.next_nurse_todo)');
