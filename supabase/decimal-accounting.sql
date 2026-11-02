-- Multiply exact decimals before the final division; round money once.
create or replace function attend_private.calculate(p jsonb,salary numeric,it text,ot text,allowed int default null)returns jsonb
language plpgsql immutable set search_path='' as $$
declare startm int:=coalesce(allowed,attend_private.minute(p->>'start'));actual int:=attend_private.minute(it);late int;ded numeric:=0;units numeric:=0;overpay numeric:=0;endm int:=attend_private.minute(p->>'end');begin
late:=greatest(0,actual-startm-(p->>'grace')::int);
if p->>'lateMode'='minute'then ded:=late*(p->>'minuteRate')::numeric;
elsif p->>'lateMode'='fixed'then if late>0 then ded:=(p->>'fixedPenalty')::numeric;end if;
elsif late>0 then select(x->>'units')::numeric into units from jsonb_array_elements(p->'tiers')x where actual-startm>=(x->>'after')::int order by(x->>'after')::int desc limit 1;ded:=salary*coalesce(units,0)/(p->>'dayDivisor')::numeric;end if;
if ot<>''then if attend_private.minute(ot)<actual then raise exception 'INVALID_DEPARTURE';end if;if(p->>'overtimeEnabled')::boolean and attend_private.minute(ot)-endm>=(p->>'overtimeAfter')::int then overpay:=salary*(attend_private.minute(ot)-endm)*(p->>'overtimeFactor')::numeric/((p->>'dayDivisor')::numeric*(endm-attend_private.minute(p->>'start')));end if;end if;
return jsonb_build_object('lateMinutes',greatest(0,actual-startm),'deduction',round(ded,2),'overtime',round(overpay,2));end$$;
revoke all on function attend_private.calculate(jsonb,numeric,text,text,integer)from public,anon,authenticated;

