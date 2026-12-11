-- Roll back the application first. These additive readers own no data.
begin;
drop function public.houseos_dashboard_requirements_v1(date,boolean);
drop function public.houseos_front_desk_document_v1();
commit;
