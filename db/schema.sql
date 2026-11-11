-- SISU schema for Supabase (Postgres). Safe to run more than once.
-- Run it with `npm run db:setup` or paste it into Supabase → SQL Editor.

create table if not exists users (
  id integer generated always as identity primary key,
  email text not null unique,               -- always stored in lowercase
  name text not null,
  password_hash text not null,
  role text not null check (role in ('parent', 'specialist', 'admin')),
  credential text,                          -- professional license for specialists
  created_at timestamptz not null default now()
);

-- Email verification. Accounts that existed before this column count as verified (default now()),
-- then the default is dropped so new sign-ups start unverified.
alter table users add column if not exists email_verified_at timestamptz default now();
alter table users alter column email_verified_at drop default;

create table if not exists sessions (
  token_hash text primary key,
  user_id integer not null references users(id) on delete cascade,
  csrf text not null,
  expires_at timestamptz not null
);
create index if not exists sessions_user_idx on sessions(user_id);

create table if not exists password_resets (
  token_hash text primary key,
  user_id integer not null references users(id) on delete cascade,
  expires_at timestamptz not null
);
create index if not exists password_resets_user_idx on password_resets(user_id);

create table if not exists email_verifications (
  token_hash text primary key,
  user_id integer not null references users(id) on delete cascade,
  expires_at timestamptz not null
);
create index if not exists email_verifications_user_idx on email_verifications(user_id);

create table if not exists children (
  id integer generated always as identity primary key,
  parent_id integer not null references users(id) on delete cascade,
  public_id text not null unique,
  data jsonb not null,
  visible jsonb not null,
  consent_at timestamptz not null,
  consent_version text not null,
  updated_at timestamptz not null default now()
);
create index if not exists children_parent_idx on children(parent_id);

create table if not exists posts (
  id integer generated always as identity primary key,
  user_id integer not null references users(id) on delete cascade,
  title text not null,
  body text not null,
  created_at timestamptz not null default now()
);

create table if not exists comments (
  id integer generated always as identity primary key,
  post_id integer not null references posts(id) on delete cascade,
  user_id integer not null references users(id) on delete cascade,
  body text not null,
  created_at timestamptz not null default now()
);
create index if not exists comments_post_idx on comments(post_id);

create table if not exists articles (
  id integer generated always as identity primary key,
  author_id integer not null references users(id) on delete cascade,
  title text not null,
  body text not null,
  created_at timestamptz not null default now()
);

create table if not exists rate_limits (
  key text primary key,
  hits integer not null,
  reset_at timestamptz not null
);

-- Supabase exposes the public schema through its REST API. RLS with no policies blocks
-- that API completely; only the server (connected as the postgres role) can read the tables.
alter table users enable row level security;
alter table sessions enable row level security;
alter table password_resets enable row level security;
alter table email_verifications enable row level security;
alter table children enable row level security;
alter table posts enable row level security;
alter table comments enable row level security;
alter table articles enable row level security;
alter table rate_limits enable row level security;
