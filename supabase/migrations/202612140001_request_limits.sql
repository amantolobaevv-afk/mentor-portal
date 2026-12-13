create table if not exists mentor_portal.request_limits (
  owner text not null,
  action text not null,
  hour bigint not null,
  count integer not null,
  primary key (owner, action)
);

alter table mentor_portal.request_limits enable row level security;
revoke all on mentor_portal.request_limits from public, anon, authenticated;
