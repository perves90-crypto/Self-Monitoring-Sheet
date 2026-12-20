-- Secure, server-only storage for the shared Team Login recovery credential.
-- The plaintext common password is never stored in this table or in the client.
create table if not exists public.team_login_security (
  id smallint primary key default 1 check (id = 1),
  password_salt text not null,
  password_hash text not null,
  iterations integer not null default 210000 check (iterations >= 100000),
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
alter table public.team_login_security enable row level security;
revoke all on table public.team_login_security from public, anon, authenticated;
comment on table public.team_login_security is 'Private server-only PBKDF2 hash for the Admin-managed shared Team Login password. Never expose to client roles.';
