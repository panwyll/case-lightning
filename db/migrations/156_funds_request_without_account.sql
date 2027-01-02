-- Asking for completion money no longer has to name an account.
--
-- 079 made every request for money name bank details verified on the case, so each case began by verifying the firm's own
-- client account. Nobody does that: the letter to the client says we give our details by phone, and names no account.
-- A request that does name an account is still refused unless it was verified out of band, and so is every payment out.

create or replace function matter_event_critical_gate() returns trigger language plpgsql as $$
declare cited boolean; bd_ok boolean;
begin
  if new.type in ('bank_details_verified','bank_details_verification_failed','contracts_exchanged','completion_confirmed','client_decision_recorded') then
    if not is_firm_person(new.actor, new.tenant_id) then
      raise exception 'event % can only be recorded by a person in this firm (actor % is not one) — migration 079', new.type, new.actor using errcode = '42501';
    end if;
    if current_user = 'conveyi_automation' then
      if new.type <> 'client_decision_recorded' then
        raise exception 'event % can never be written by automation — migration 079', new.type using errcode = '42501';
      end if;
      select exists (
        select 1 from matter_event a
         where a.id::text = new.payload->>'approvedEventId' and a.matter_id = new.matter_id and a.tenant_id = new.tenant_id
           and a.type = 'note_actions_applied' and a.actor = new.actor
      ) into cited;
      if not cited then
        raise exception 'a client decision from automation must cite the note approval (approvedEventId) by the same person — migration 079' using errcode = '42501';
      end if;
    end if;
  end if;

  -- A request that names no account has none to check; one that names an account, and every payment, is checked as before.
  if new.type = 'payment_authorised' or (new.type = 'funds_requested' and new.payload->>'bankDetailsId' is not null) then
    select exists (
      select 1 from payee_bank_details b
       where b.id = new.payload->>'bankDetailsId' and b.matter_id = new.matter_id and b.tenant_id = new.tenant_id
         and b.status = 'verified' and b.verification_method is not null and b.verified_by is not null
    ) into bd_ok;
    if not bd_ok then
      raise exception 'event % must name bank details on this matter verified out of band — migration 079', new.type using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
