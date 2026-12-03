begin;
create table if not exists mentor_portal.image_owners (
  id uuid primary key,
  owner text not null
);
alter table mentor_portal.image_owners enable row level security;
create unique index if not exists bookings_unique_visitor_slot
  on mentor_portal.bookings(visitor, slot);
commit;
