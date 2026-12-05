-- AC Track Generator: circuitos guardados por usuario.
-- Pegar en Supabase → SQL Editor → Run.

create table if not exists public.track_projects (
  user_id  uuid    not null default auth.uid() references auth.users (id) on delete cascade,
  id       text    not null,
  name     text,
  data     jsonb   not null default '{}'::jsonb,
  updated  bigint  not null,              -- milisegundos (Date.now() del dispositivo)
  deleted  boolean not null default false, -- borrado "lógico" para que se borre también en los otros dispositivos
  primary key (user_id, id)
);

alter table public.track_projects enable row level security;

-- Cada usuario sólo ve y toca sus propios circuitos.
drop policy if exists "leer mis circuitos" on public.track_projects;
create policy "leer mis circuitos" on public.track_projects
  for select using (auth.uid() = user_id);

drop policy if exists "crear mis circuitos" on public.track_projects;
create policy "crear mis circuitos" on public.track_projects
  for insert with check (auth.uid() = user_id);

drop policy if exists "editar mis circuitos" on public.track_projects;
create policy "editar mis circuitos" on public.track_projects
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "borrar mis circuitos" on public.track_projects;
create policy "borrar mis circuitos" on public.track_projects
  for delete using (auth.uid() = user_id);
