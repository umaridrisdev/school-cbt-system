-- Run once as the postgres superuser, e.g.:
--   psql -U postgres -f scripts/deployment/create-database.sql
-- Change the password first. The app account owns only this database.
CREATE ROLE cbt_app LOGIN PASSWORD 'CHANGE_ME_STRONG_PASSWORD';
CREATE DATABASE school_cbt OWNER cbt_app;
