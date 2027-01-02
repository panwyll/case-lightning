-- The email templates seeded for each firm were written with em dashes. Our own wording no longer has any, so neither do the copies.
-- updated_at is left alone: it is how an edited template is told from a seeded one.
update template
   set subject_template = regexp_replace(subject_template, '\s*—\s*', ': ', 'g'),
       body_template    = regexp_replace(body_template, '[ \t]*—[ \t]*', ', ', 'g')
 where subject_template like '%—%' or body_template like '%—%';
