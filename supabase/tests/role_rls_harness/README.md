Throwaway-Postgres check of the role migrations (no Supabase needed). The stub schema models
production as confirmed on 2026-12-07: `users.role` is an enum that already has 'office'; `memberships.role` is plain text; the users
trigger and memberships SELECT-only policy exist. So the office-role migration is a no-op here (it is skipped in production).

    docker run -d --name pgt -e POSTGRES_PASSWORD=x postgres:16-alpine
    for f in tests/role_rls_harness/00_stub_schema.sql \
             migrations/20260812095000_membership_helper_fallback.sql \
             migrations/20261207085000_allow_office_role.sql migrations/20261207085000_allow_office_role.sql \
             migrations/20261207090000_role_based_write_rls.sql migrations/20261207090000_role_based_write_rls.sql \
             tests/role_rls_harness/10_role_matrix.sql; do
      docker cp supabase/$f pgt:/x.sql && docker exec pgt psql -U postgres -q -f /x.sql; done
    docker rm -f pgt

Each migration is applied twice on purpose (idempotency). Output is one PASS/FAIL line per check, for the
four roles: owner, office, engineer, viewer. The stub schema is a minimal stand-in, not the real schema;
the real-database checks are in review/fix-p1-security.md.
