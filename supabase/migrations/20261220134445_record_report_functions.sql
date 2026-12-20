-- Records two report functions that were live on production but missing from the migration
-- history (applied outside migrations from supabase/reports.sql). Definitions copied exactly
-- from production on 2026-12-20; re-applying them changes nothing.
CREATE OR REPLACE FUNCTION attend_private.reports(t uuid, date_from date, date_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r text; c jsonb; s jsonb; snapshots jsonb:='[]'; mon date; reqs jsonb; loans jsonb; installments jsonb;
begin
 if auth.uid() is null then raise exception 'UNAUTHENTICATED'; end if;
 r:=attend_private.role_for(t);
 if r is null or r not in('owner','platform_owner','hr') then raise exception 'FORBIDDEN'; end if;
 if date_from is null or date_to is null or date_to<date_from or date_to-date_from>365
 or date_from<'2000-01-01'::date or date_to>'2099-12-31'::date then raise exception 'INVALID_REPORT_RANGE'; end if;
 select payload into c from attend_private.tenants where id=t;
 if not attend_private.is_live(t) and r<>'platform_owner' then raise exception 'SUBSCRIPTION_BLOCKED'; end if;
 select coalesce(jsonb_agg(q.payload||jsonb_build_object('id',q.id,'employeeId',q.employee_id) order by q.created_at,q.id),'[]') into reqs
 from attend_private.requests q where q.tenant_id=t and q.payload->>'start'<=date_to::text and q.payload->>'end'>=date_from::text;
 if c->>'plan'='premium' then
 select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'employeeId',q.employee_id,'amount',q.amount,'installments',q.installment_count,'currency',q.currency,'status',q.status,'reason',q.reason,'decision',q.decision,'firstMonth',q.first_month,'revision',q.revision,'requestedAt',q.requested_at,'disbursedAt',q.disbursed_at,'paid',coalesce((select sum(i.amount) from attend_private.loan_installments i where i.loan_id=q.id and i.tenant_id=t and i.paid_at is not null),0)) order by q.requested_at,q.id),'[]') into loans
 from attend_private.employee_loans q where q.tenant_id=t and ((q.requested_at at time zone(c->'policy'->>'timezone'))::date between date_from and date_to or exists(select from attend_private.loan_installments i where i.tenant_id=t and i.loan_id=q.id and i.month between to_char(date_from,'YYYY-MM') and to_char(date_to,'YYYY-MM')));
 select coalesce(jsonb_agg(jsonb_build_object('loanId',i.loan_id,'number',i.number,'employeeId',i.employee_id,'month',i.month,'amount',i.amount,'paidAt',i.paid_at) order by i.month,i.loan_id,i.number),'[]') into installments
 from attend_private.loan_installments i where i.tenant_id=t and i.loan_id in(select (x->>'id')::uuid from jsonb_array_elements(loans)x);
 end if;
 mon:=date_trunc('month',date_from)::date;
 while mon<=date_to loop
  s:=attend_private.workspace(t,to_char(mon,'YYYY-MM'));
  s:=s-'tickets'-'notices'-'audit'-'companies'-'supportStaff'-'supportInbox';
  s:=s||jsonb_build_object('requests',reqs,'loans',coalesce(loans,'[]'),'loanInstallments',coalesce(installments,'[]'));
  snapshots:=snapshots||jsonb_build_array(jsonb_build_object('month',to_char(mon,'YYYY-MM'),'state',s));
  mon:=(mon+interval '1 month')::date;
 end loop;
 return jsonb_build_object('from',date_from,'to',date_to,'generatedAt',now(),'snapshots',snapshots);
end $function$;
CREATE OR REPLACE FUNCTION public.hodoory_reports(p_tenant uuid, p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select attend_private.reports(p_tenant,p_from,p_to) $function$;
revoke all on function attend_private.reports(uuid,date,date) from public,anon,authenticated;
grant execute on function attend_private.reports(uuid,date,date) to authenticated;
revoke all on function public.hodoory_reports(uuid,date,date) from public,anon;
grant execute on function public.hodoory_reports(uuid,date,date) to authenticated,service_role;
