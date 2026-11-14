-- An approved arrival permission extends the company's flexible window;
-- it can never shorten the window and create an unintended late deduction.
do $patch$declare def text;begin
select pg_get_functiondef('attend_private.calculate(jsonb,numeric,text,text,integer)'::regprocedure)into def;
def:=replace(def,'if allowed is null then startm:=scheduled+flex;end if;','startm:=greatest(startm,scheduled+flex);');
execute def;
end$patch$;
