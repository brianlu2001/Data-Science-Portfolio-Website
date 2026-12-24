-- Optional: api/project-icon.ts creates this table by itself the first time an icon is cast.
-- Run it by hand only if the site's database role is not allowed to create tables.
CREATE TABLE IF NOT EXISTS project_icons (
  key varchar(255) PRIMARY KEY, project_id integer, form varchar(120) NOT NULL, path text,
  kind varchar(20) NOT NULL, tried text[] NOT NULL DEFAULT '{}', created_at timestamp NOT NULL DEFAULT NOW());
ALTER TABLE project_icons ADD COLUMN IF NOT EXISTS model text, ADD COLUMN IF NOT EXISTS still text;
CREATE UNIQUE INDEX IF NOT EXISTS project_icons_one_family ON project_icons ((split_part(regexp_replace(form, '^(cast|mark|model):', ''), '-', 1))) WHERE kind = 'drawing';
