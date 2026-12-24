-- Employee link by company name (like Dawami): app.hodoory.com/<slug> and hodoory.com/<slug>.
-- The slug follows the company name automatically (TRANSITION -> transition, a second one -> transition-2) until
-- the owner picks one himself. Old slugs keep pointing to the same company, and /company/?id=... still works.
create table if not exists attend_private.company_slugs(
  slug text primary key,
  tenant_id uuid not null references attend_private.tenants(id) on delete cascade,
  is_current boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists company_slugs_current on attend_private.company_slugs(tenant_id) where is_current;
alter table attend_private.company_slugs enable row level security;
revoke all on attend_private.company_slugs from public,anon,authenticated;

-- Words that are pages of the app or the website, or that would look official.
create or replace function attend_private.slug_reserved(s text)
returns boolean language sql immutable set search_path to '' as $f$
  select s = any(array['company','companies','desk','admin','account','accounts','auth','billing','careers','legal','preview','review',
    'owner-demo','tour','en','ar','contact','assets','api','next','fonts','brand','favicon','icon','sw','hodoory','support','app','www',
    'login','register','signup','plans','pricing','help','terms','privacy','about','blog','mail','status','test','demo','null','undefined',
    'transition-attendance','employee','employees','owner','platform','dashboard','settings','index'])
$f$;

-- Company name -> link word: Latin letters and digits, Arabic written in Latin letters, words joined by "-".
create or replace function attend_private.slug_base(name text)
returns text language plpgsql immutable set search_path to '' as $f$
declare s text:=lower(coalesce(name,'')); src text[]; dst text[]; i int;
begin
  s:=regexp_replace(s,'^\s*(شركة|شركه|مؤسسة|مؤسسه|مجموعة|مجموعه)\s+','');
  s:=translate(s,'أإآٱ','اااا');
  s:=regexp_replace(s,'[\u064B-\u065F\u0670\u0640]','','g');
  src:=array['ث','خ','ذ','ش','غ','ظ','ا','ب','ت','ج','ح','د','ر','ز','س','ص','ض','ط','ع','ف','ق','ك','ل','م','ن','ه','ة','و','ي','ى','ء','ئ','ؤ','٠','١','٢','٣','٤','٥','٦','٧','٨','٩','&'];
  dst:=array['th','kh','z','sh','gh','z','a','b','t','g','h','d','r','z','s','s','d','t','a','f','q','k','l','m','n','h','a','w','y','a','','y','w','0','1','2','3','4','5','6','7','8','9','-and-'];
  for i in 1..array_length(src,1) loop s:=replace(s,src[i],dst[i]); end loop;
  s:=regexp_replace(s,'[^a-z0-9]+','-','g');
  s:=regexp_replace(s,'(^-+|-+$)','','g');
  s:=left(s,40); s:=regexp_replace(s,'-+$','');
  if length(s)<2 then s:='my-company'; end if;
  return s;
end$f$;

-- Give tenant t the link `wanted` (or the first free "wanted-N"), keep its older links pointing to it.
create or replace function attend_private.slug_assign(t uuid,wanted text,custom boolean)
returns text language plpgsql security definer set search_path to '' as $f$
declare base text:=wanted; c text; i int:=1; cur text;
begin
  if base is null or base!~'^[a-z0-9]+(-[a-z0-9]+)*$' then base:='my-company'; end if;
  if attend_private.slug_reserved(base) then base:=left(base,37)||'-co'; end if;
  select slug into cur from attend_private.company_slugs where tenant_id=t and is_current;
  loop
    c:=case when i=1 then base else left(base,36)||'-'||i end;
    exit when not attend_private.slug_reserved(c) and not exists(select from attend_private.company_slugs where slug=c and tenant_id<>t);
    i:=i+1;
  end loop;
  if cur is distinct from c then
    update attend_private.company_slugs set is_current=false where tenant_id=t and is_current;
    insert into attend_private.company_slugs(slug,tenant_id,is_current) values(c,t,true)
      on conflict(slug) do update set is_current=true;
  end if;
  update attend_private.tenants set payload=payload||jsonb_build_object('slug',c,'slugCustom',custom)
    where id=t and (payload->>'slug' is distinct from c or coalesce((payload->>'slugCustom')::boolean,false) is distinct from custom);
  return c;
end$f$;
revoke all on function attend_private.slug_assign(uuid,text,boolean) from public,anon,authenticated;

create or replace function attend_private.tenant_slug_follow()
returns trigger language plpgsql security definer set search_path to '' as $f$
declare cur text;
begin
  if pg_trigger_depth()>1 then return null; end if;
  if tg_op='INSERT' or (coalesce((new.payload->>'slugCustom')::boolean,false)=false and new.payload->>'name' is distinct from old.payload->>'name') then
    perform attend_private.slug_assign(new.id,attend_private.slug_base(new.payload->>'name'),false);
  elsif new.payload->>'slug' is null then
    select slug into cur from attend_private.company_slugs where tenant_id=new.id and is_current;
    perform attend_private.slug_assign(new.id,coalesce(cur,attend_private.slug_base(new.payload->>'name')),coalesce((old.payload->>'slugCustom')::boolean,false));
  end if;
  return null;
end$f$;
revoke all on function attend_private.tenant_slug_follow() from public,anon,authenticated;
drop trigger if exists tenant_slug_follow on attend_private.tenants;
create trigger tenant_slug_follow after insert or update of payload on attend_private.tenants
  for each row execute function attend_private.tenant_slug_follow();

-- Existing companies, oldest first so the first one keeps the plain name.
do $d$ declare r record; begin
  for r in select id,payload from attend_private.tenants where not exists(select from attend_private.company_slugs s where s.tenant_id=attend_private.tenants.id) order by created_at loop
    perform attend_private.slug_assign(r.id,attend_private.slug_base(r.payload->>'name'),false);
  end loop;
end $d$;

-- Public: which company does this link belong to? (the employee sign-in page). Old links answer with the new one.
create or replace function public.hodoory_company_slug(p_slug text)
returns jsonb language sql stable security definer set search_path to '' as $f$
  select jsonb_build_object('id',s.tenant_id,'slug',(select c.slug from attend_private.company_slugs c where c.tenant_id=s.tenant_id and c.is_current))
  from attend_private.company_slugs s where s.slug=lower(left(coalesce(p_slug,''),60))
$f$;
revoke all on function public.hodoory_company_slug(text) from public;
grant execute on function public.hodoory_company_slug(text) to anon,authenticated;

-- Owner: choose the link word, or send '' to go back to following the company name.
create or replace function public.hodoory_company_link(p_tenant uuid,p_slug text)
returns jsonb language plpgsql security definer set search_path to '' as $f$
declare s text:=lower(trim(coalesce(p_slug,''))); before text; got text;
begin
  perform attend_private.require_owner(p_tenant);
  select payload->>'slug' into before from attend_private.tenants where id=p_tenant for update;
  if s='' then
    got:=attend_private.slug_assign(p_tenant,attend_private.slug_base((select payload->>'name' from attend_private.tenants where id=p_tenant)),false);
  else
    if length(s) not between 3 and 40 or s!~'^[a-z0-9]+(-[a-z0-9]+)*$' then raise exception 'SLUG_INVALID'; end if;
    if attend_private.slug_reserved(s) then raise exception 'SLUG_RESERVED'; end if;
    if exists(select from attend_private.company_slugs where slug=s and tenant_id<>p_tenant) then raise exception 'SLUG_TAKEN'; end if;
    got:=attend_private.slug_assign(p_tenant,s,true);
  end if;
  insert into attend_private.audit(tenant_id,actor_id,event,before_value,after_value)
    values(p_tenant,auth.uid(),'company.link',jsonb_build_object('slug',before),jsonb_build_object('slug',got));
  return jsonb_build_object('slug',got);
end$f$;
revoke all on function public.hodoory_company_link(uuid,text) from public,anon;
grant execute on function public.hodoory_company_link(uuid,text) to authenticated;
