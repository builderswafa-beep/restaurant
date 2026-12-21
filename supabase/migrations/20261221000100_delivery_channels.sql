-- Swiggy and Zomato orders (relayed by UrbanPiper) get their own order source.
-- Kept in its own migration: a new enum value can only be used once this
-- transaction has committed.
alter type public.order_source add value if not exists 'swiggy';
alter type public.order_source add value if not exists 'zomato';
