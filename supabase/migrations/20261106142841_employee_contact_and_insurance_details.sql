-- Contact, employee serial and separate social / medical coverage in both plans.
create or replace function attend_private.employee_profile_save(t uuid,c jsonb)returns jsonb language plpgsql security definer set search_path='' as $$
declare eid uuid:=(c->>'employeeId')::uuid;p jsonb:=c->'profile';old attend_private.employee_profiles;clean jsonb:='{}';k text;v text;d date;r text:=attend_private.role_for(t);begin
perform attend_private.employee_file_scope(t,eid);
if not attend_private.can_manage_employee_files(t)or(r='hr'and exists(select from attend_private.employees where tenant_id=t and id=eid and payload->>'role'='owner'))then raise exception 'FORBIDDEN';end if;
perform attend_private.require_json(c,array['profile','revision'],array['object','number'],'INVALID_PROFILE');
if c->>'revision'!~'^[0-9]+$'then raise exception 'INVALID_PROFILE';end if;
select *into old from attend_private.employee_profiles where tenant_id=t and employee_id=eid for update;
if coalesce(old.revision,0)<>(c->>'revision')::integer then raise exception 'STALE_EMPLOYEE';end if;
foreach k in array array['employeeNumber','department','managerId','hireDate','employmentType','probationEnd','contractStart','contractEnd','workPhone','personalPhone','personalEmail','address','nationalId','birthDate','emergencyName','emergencyPhone','bankName','bankAccount','iban','insuranceNumber','insuranceDate','socialInsuranceStatus','socialInsuranceEnd','socialRenewalDate','medicalInsuranceStatus','medicalProvider','medicalPolicyNumber','medicalStart','medicalEnd','medicalRenewalDate','nationality','qualification','emergencyRelation','hrNotes']loop
 if p?k and jsonb_typeof(p->k)is distinct from'string'then raise exception 'INVALID_PROFILE';end if;
 v:=trim(coalesce(p->>k,''));if length(v)>(case when k='hrNotes'then 2000 when k='address'then 500 else 160 end)then raise exception 'INVALID_PROFILE';end if;
 if k in('hireDate','probationEnd','contractStart','contractEnd','birthDate','insuranceDate','socialInsuranceEnd','socialRenewalDate','medicalStart','medicalEnd','medicalRenewalDate')and v<>''then
  if v!~'^20[0-9]{2}-[0-9]{2}-[0-9]{2}$'and not(k='birthDate'and v~'^(19|20)[0-9]{2}-[0-9]{2}-[0-9]{2}$')then raise exception 'INVALID_PROFILE';end if;
  begin d:=v::date;exception when others then raise exception 'INVALID_PROFILE';end;
 end if;
 if k in('socialInsuranceStatus','medicalInsuranceStatus')and v not in('','unspecified','insured','uninsured')then raise exception 'INVALID_PROFILE';end if;
 if k in('personalPhone','workPhone','emergencyPhone')then v:=translate(v,'٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹','01234567890123456789');end if;
 if k in('personalPhone','workPhone','emergencyPhone')and v<>''and(v!~'^[+0-9 ()-]+$'or length(regexp_replace(v,'[^0-9]','','g'))not between 7 and 20)then raise exception 'INVALID_PROFILE';end if;
 if k='employmentType'and v not in('','full_time','part_time','contract','intern')then raise exception 'INVALID_PROFILE';end if;
 if k='managerId'and v<>''then
  if v=eid::text or not exists(select from attend_private.employees where tenant_id=t and id::text=v and payload->'active'='true'::jsonb)then raise exception 'INVALID_PROFILE';end if;
 end if;
 if k='personalEmail'and v<>''and v!~'^[^ @]+@[^ @]+[.][^ @]+$'then raise exception 'INVALID_PROFILE';end if;
 clean:=clean||jsonb_build_object(k,v);
end loop;
if nullif(clean->>'contractEnd','')::date<nullif(clean->>'contractStart','')::date or nullif(clean->>'probationEnd','')::date<nullif(clean->>'hireDate','')::date then raise exception 'INVALID_PROFILE';end if;
if nullif(clean->>'socialInsuranceEnd','')::date<nullif(clean->>'insuranceDate','')::date or nullif(clean->>'socialRenewalDate','')::date<nullif(clean->>'insuranceDate','')::date or nullif(clean->>'medicalEnd','')::date<nullif(clean->>'medicalStart','')::date or nullif(clean->>'medicalRenewalDate','')::date<nullif(clean->>'medicalStart','')::date then raise exception 'INVALID_PROFILE';end if;
insert into attend_private.employee_profiles(tenant_id,employee_id,payload,revision)values(t,eid,clean,1)on conflict(tenant_id,employee_id)do update set payload=excluded.payload,revision=attend_private.employee_profiles.revision+1,updated_at=now();
insert into attend_private.employee_history(tenant_id,employee_id,actor_id,event,changes)values(t,eid,auth.uid(),'profile.updated',jsonb_build_object('fields',(select jsonb_agg(key)from jsonb_each(clean)where value is distinct from coalesce(old.payload,'{}')->key)));
return '{"ok":true}';end$$;

-- The basic form and extended profile commit atomically under the existing tenant lock.
-- A duplicate employee code or stale profile rolls back the entire edit.
do $patch$declare def text;anchor text;begin
 def:=pg_get_functiondef('attend_private.command(uuid,uuid,jsonb)'::regprocedure);
 anchor:='update attend_private.members set role=c->>''role'',branch_id=bid where tenant_id=t and employee_id=rid;';
 if position(anchor in def)=0 then raise exception 'EMPLOYEE_INSURANCE_ANCHOR_CHANGED';end if;
 def:=replace(def,anchor,anchor||$n$
 if c?'profile'then
  perform attend_private.require_json(c,array['profile','profileRevision'],array['object','number'],'INVALID_PROFILE');
  perform attend_private.employee_profile_save(t,jsonb_build_object('employeeId',rid,'revision',c->'profileRevision','profile',coalesce((select payload from attend_private.employee_profiles where tenant_id=t and employee_id=rid),'{}'::jsonb)||(c->'profile')));
 end if;
 $n$);
 -- Sensitive contact / insurance values must not enter the broad workspace audit.
 def:=replace(def,$f$c-'position'-'keys'-'endpoint'$f$,$n$c-'profile'-'position'-'keys'-'endpoint'$n$);
 execute def;
end$patch$;
